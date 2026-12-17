use crate::models::GeniusLyrics;
use ego_tree::NodeRef;
use reqwest::Client;
use scraper::node::Node;
use scraper::{Html, Selector};
use serde::Deserialize;
use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};

const GENIUS_SEARCH_URL: &str = "https://api.genius.com/search";
/// Public website search endpoints used as tokenless fallback.
const GENIUS_PUBLIC_SEARCH_URLS: [&str; 2] = [
    "https://genius.com/api/search/song",
    "https://genius.com/api/search/multi",
];
const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 MusicApp/0.1";
const ACCEPT_LANGUAGE: &str = "en-US,en;q=0.9,it;q=0.8";
const JSON_ACCEPT: &str = "application/json, text/plain, */*";
const HTML_ACCEPT: &str =
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8";

#[derive(Debug, Deserialize)]
struct GeniusSearchResponse {
    response: GeniusSearchBody,
}

#[derive(Debug, Deserialize)]
struct GeniusSearchBody {
    #[serde(default)]
    hits: Vec<GeniusHitWrapper>,
}

#[derive(Debug, Deserialize)]
struct GeniusHitWrapper {
    #[serde(default)]
    result: Option<GeniusHit>,
}

#[derive(Debug, Deserialize)]
struct PublicSearchResponse {
    #[serde(default)]
    response: PublicSearchBody,
}

#[derive(Debug, Default, Deserialize)]
struct PublicSearchBody {
    #[serde(default)]
    sections: Vec<PublicSearchSection>,
}

#[derive(Debug, Deserialize)]
struct PublicSearchSection {
    #[serde(default)]
    hits: Vec<GeniusHitWrapper>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GeniusHit {
    #[allow(dead_code)]
    pub id: Option<u64>,
    pub title: String,
    #[serde(default)]
    pub artist_names: String,
    pub url: String,
    #[allow(dead_code)]
    #[serde(default)]
    pub full_title: Option<String>,
}

fn normalize_for_match(value: &str) -> String {
    value
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Accept only Genius song URLs, normalising relative/protocol-less variants.
fn normalize_genius_url(url: &str) -> Option<String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return None;
    }
    let candidate = if let Some(rest) = trimmed.strip_prefix("//") {
        format!("https://{rest}")
    } else if let Some(rest) = trimmed.strip_prefix('/') {
        format!("https://genius.com/{rest}")
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        format!("https://{rest}")
    } else {
        trimmed.to_string()
    };
    if candidate.starts_with("https://genius.com/") {
        Some(candidate)
    } else {
        None
    }
}

/// Pick the Genius result most likely to correspond to the requested song.
pub fn pick_best_hit<'a>(
    hits: &'a [GeniusHit],
    title: &str,
    artist: &str,
) -> Option<&'a GeniusHit> {
    let wanted_title = normalize_for_match(title);
    let wanted_artist = normalize_for_match(artist);

    hits.iter().max_by_key(|hit| {
        let hit_title = normalize_for_match(&hit.title);
        let hit_artist = normalize_for_match(&hit.artist_names);
        let mut score = 0i32;

        if hit_title == wanted_title {
            score += 100;
        } else if !wanted_title.is_empty()
            && (hit_title.contains(&wanted_title) || wanted_title.contains(&hit_title))
        {
            score += 55;
        }

        if !wanted_artist.is_empty() && hit_artist == wanted_artist {
            score += 80;
        } else if !wanted_artist.is_empty()
            && (hit_artist.contains(&wanted_artist) || wanted_artist.contains(&hit_artist))
        {
            score += 40;
        }

        score
    })
}

async fn search_official(
    client: &Client,
    query: &str,
    token: &str,
) -> Result<Vec<GeniusHit>, String> {
    let response = client
        .get(GENIUS_SEARCH_URL)
        .bearer_auth(token)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .header(reqwest::header::ACCEPT, JSON_ACCEPT)
        .query(&[("q", query)])
        .send()
        .await
        .map_err(|err| format!("Impossibile contattare Genius: {err}"))?;

    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED {
        return Err("Token Genius non valido o scaduto.".to_string());
    }
    if !status.is_success() {
        return Err(format!("Genius ha risposto con stato HTTP {status}."));
    }

    let payload: GeniusSearchResponse = response
        .json()
        .await
        .map_err(|err| format!("Risposta Genius non valida: {err}"))?;

    Ok(payload
        .response
        .hits
        .into_iter()
        .filter_map(|wrapper| wrapper.result)
        .filter_map(|mut hit| {
            let normalized = normalize_genius_url(&hit.url)?;
            hit.url = normalized;
            Some(hit)
        })
        .collect())
}

/// Small helper that turns a blocking `curl` invocation into an async task.
async fn curl_get(url: &str, accept: &str) -> Result<(u16, Vec<u8>), String> {
    let url = url.to_string();
    let accept = accept.to_string();
    tauri::async_runtime::spawn_blocking(move || curl_get_blocking(&url, &accept))
        .await
        .map_err(|err| format!("Errore interno durante il download da Genius: {err}"))?
}

/// Fallback downloader using the system `curl` binary.
///
/// Genius is behind Cloudflare, whose bot protection challenges the TLS
/// fingerprints of common Rust HTTP clients (including reqwest with both
/// rustls and native-tls) even when the request headers match a browser.
/// System curl is available on macOS, Linux and Windows 10+ and its TLS stack
/// is accepted by Genius, so it is used automatically when reqwest receives
/// a Cloudflare `403 challenge`.
fn curl_get_blocking(url: &str, accept: &str) -> Result<(u16, Vec<u8>), String> {
    use std::process::Command;

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let out_path = std::env::temp_dir().join(format!(
        "musicapp-genius-{}-{nanos}.tmp",
        std::process::id()
    ));
    let out_path_arg = out_path.to_string_lossy().into_owned();

    let mut command = Command::new("curl");
    command.args([
        "--silent",
        "--show-error",
        "--location",
        "--compressed",
        "--max-time",
        "35",
        "--connect-timeout",
        "12",
        "--user-agent",
        USER_AGENT,
        "--header",
        &format!("Accept: {accept}"),
        "--header",
        &format!("Accept-Language: {ACCEPT_LANGUAGE}"),
        "--header",
        "Referer: https://genius.com/",
        "--output",
        &out_path_arg,
        "--write-out",
        "%{http_code}",
        "--",
        url,
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let output = match command.output() {
        Ok(output) => output,
        Err(err) => {
            let _ = fs::remove_file(&out_path);
            return Err(format!("curl non disponibile: {err}"));
        }
    };
    let body = fs::read(&out_path).unwrap_or_default();
    let _ = fs::remove_file(&out_path);

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("curl terminato con stato {}", output.status)
        } else {
            stderr
        });
    }

    let status_text = String::from_utf8_lossy(&output.stdout);
    let status = status_text
        .trim()
        .parse::<u16>()
        .map_err(|_| "Risposta curl non valida.".to_string())?;
    Ok((status, body))
}

fn looks_like_challenge(status: u16, body: &[u8]) -> bool {
    if status == 403 || status == 429 || status == 503 {
        return true;
    }
    let head = String::from_utf8_lossy(&body[..body.len().min(4096)]);
    head.contains("cf-mitigated") || head.contains("Just a moment...")
}

/// Download a Genius resource with a realistic browser request. When reqwest
/// is challenged/fails, retry with system curl, which Cloudflare accepts.
async fn get_resource(client: &Client, url: &str, accept: &str) -> Result<(u16, Vec<u8>), String> {
    let mut reqwest_error: Option<String> = None;
    let mut reqwest_status: Option<u16> = None;

    match client
        .get(url)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .header(reqwest::header::ACCEPT, accept)
        .header(reqwest::header::ACCEPT_LANGUAGE, ACCEPT_LANGUAGE)
        .header(reqwest::header::REFERER, "https://genius.com/")
        .send()
        .await
    {
        Ok(response) => {
            let status = response.status();
            let challenged = status == reqwest::StatusCode::FORBIDDEN
                || status == reqwest::StatusCode::TOO_MANY_REQUESTS
                || response.headers().contains_key("cf-mitigated");
            if status.is_success() && !challenged {
                let bytes = response
                    .bytes()
                    .await
                    .map_err(|err| format!("Impossibile leggere la risposta Genius: {err}"))?;
                let code = status.as_u16();
                if !looks_like_challenge(code, &bytes) {
                    return Ok((code, bytes.to_vec()));
                }
            }
            reqwest_status = Some(status.as_u16());
        }
        Err(err) => reqwest_error = Some(err.to_string()),
    }

    match curl_get(url, accept).await {
        Ok((status, body)) => Ok((status, body)),
        Err(curl_error) => {
            if let Some(status) = reqwest_status {
                Err(format!(
                    "Genius ha risposto con stato HTTP {status} e il download di riserva (curl) non è riuscito: {curl_error}"
                ))
            } else {
                Err(format!(
                    "Impossibile contattare Genius: {}; tentativo con curl non riuscito: {curl_error}",
                    reqwest_error.unwrap_or_else(|| "errore sconosciuto".to_string())
                ))
            }
        }
    }
}

async fn fetch_public_hits(
    client: &Client,
    endpoint: &str,
    query: &str,
) -> Result<Vec<GeniusHit>, String> {
    let url = reqwest::Url::parse_with_params(endpoint, &[("q", query)])
        .map_err(|err| format!("URL Genius non valido: {err}"))?;
    let (status, body) = get_resource(client, url.as_str(), JSON_ACCEPT).await?;
    if !(200..300).contains(&status) {
        if status == 403 {
            return Err("Genius ha bloccato la ricerca (HTTP 403).".to_string());
        }
        return Err(format!("Genius ha risposto con stato HTTP {status}."));
    }
    let payload: PublicSearchResponse = serde_json::from_slice(&body)
        .map_err(|err| format!("Risposta Genius non valida: {err}"))?;
    Ok(public_hits_from_payload(payload))
}

/// Search the public Genius website (no API token required).
async fn search_public(client: &Client, query: &str) -> Result<Vec<GeniusHit>, String> {
    let mut last_error: Option<String> = None;
    for endpoint in GENIUS_PUBLIC_SEARCH_URLS {
        match fetch_public_hits(client, endpoint, query).await {
            Ok(hits) if !hits.is_empty() => return Ok(hits),
            Ok(_) => {}
            Err(err) => last_error = Some(err),
        }
    }
    match last_error {
        Some(err) => Err(err),
        None => Ok(Vec::new()),
    }
}

fn public_hits_from_payload(payload: PublicSearchResponse) -> Vec<GeniusHit> {
    payload
        .response
        .sections
        .into_iter()
        .flat_map(|section| section.hits)
        .filter_map(|wrapper| wrapper.result)
        .filter_map(|mut hit| {
            let normalized = normalize_genius_url(&hit.url)?;
            hit.url = normalized;
            Some(hit)
        })
        .collect()
}

/// Search Genius and scrape the full lyrics from the song page.
///
/// When a token is provided the official API is tried first; if it is empty
/// or rejected, the public Genius website search is used instead, so lyrics
/// work without configuring a token.
pub async fn fetch_genius_lyrics(
    client: &Client,
    title: &str,
    artist: &str,
    token: &str,
) -> Result<GeniusLyrics, String> {
    let token = token.trim();
    let query = format!("{} {}", title.trim(), artist.trim())
        .trim()
        .to_string();
    if query.is_empty() {
        return Err("Titolo e artista sono vuoti: impossibile cercare su Genius.".to_string());
    }

    let hits = if token.is_empty() {
        search_public(client, &query).await?
    } else {
        match search_official(client, &query, token).await {
            Ok(hits) => hits,
            Err(official_error) => match search_public(client, &query).await {
                Ok(hits) => hits,
                Err(_) => return Err(official_error),
            },
        }
    };

    if hits.is_empty() {
        return Err(format!("Nessun testo trovato su Genius per \"{query}\"."));
    }

    let best = pick_best_hit(&hits, title, artist)
        .cloned()
        .ok_or_else(|| "Nessun risultato Genius utilizzabile.".to_string())?;

    let (status, page_bytes) = get_resource(client, &best.url, HTML_ACCEPT).await?;
    if !(200..300).contains(&status) {
        if status == 403 {
            return Err("La pagina Genius ha bloccato la richiesta (HTTP 403).".to_string());
        }
        return Err(format!(
            "La pagina Genius ha risposto con stato HTTP {status}."
        ));
    }

    let html = String::from_utf8_lossy(&page_bytes);
    let lyrics = extract_lyrics_from_html(&html)
        .ok_or_else(|| "Testo non trovato nella pagina Genius.".to_string())?;

    Ok(GeniusLyrics {
        title: best.title,
        artist: best.artist_names,
        url: best.url,
        lyrics,
    })
}

/// Extract and normalize the lyrics contained in Genius HTML.
pub fn extract_lyrics_from_html(html: &str) -> Option<String> {
    let document = Html::parse_document(html);
    let selectors = [
        r#"div[data-lyrics-container="true"]"#,
        r#"div[class*="Lyrics__Container"]"#,
        "div.lyrics",
    ];

    for selector_text in selectors {
        let Ok(selector) = Selector::parse(selector_text) else {
            continue;
        };
        let containers: Vec<_> = document.select(&selector).collect();
        if containers.is_empty() {
            continue;
        }
        let mut combined = String::new();
        for container in containers {
            let mut text = String::new();
            collect_text(*container, &mut text);
            let cleaned = normalize_lyrics(&text);
            if !cleaned.is_empty() {
                if !combined.is_empty() {
                    combined.push_str("\n\n");
                }
                combined.push_str(&cleaned);
            }
        }
        if !combined.trim().is_empty() {
            return Some(combined);
        }
    }
    None
}

fn collect_text(node: NodeRef<'_, Node>, out: &mut String) {
    match node.value() {
        Node::Text(text) => out.push_str(&text.text),
        Node::Element(element) => {
            let name = element.name();
            if element
                .attrs()
                .any(|(key, _)| key.eq_ignore_ascii_case("data-exclude-from-selection"))
            {
                return;
            }
            match name {
                "br" => {
                    out.push('\n');
                    return;
                }
                "script" | "style" | "noscript" | "svg" | "button" => return,
                _ => {}
            }

            for child in node.children() {
                collect_text(child, out);
            }

            if matches!(name, "p" | "div" | "li") && !out.ends_with('\n') {
                out.push('\n');
            }
        }
        _ => {}
    }
}

fn normalize_lyrics(raw: &str) -> String {
    let raw = raw.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<String> = raw
        .split('\n')
        .map(|line| line.trim_end().to_string())
        .collect();

    while lines.first().is_some_and(|line| line.trim().is_empty()) {
        lines.remove(0);
    }
    while lines.last().is_some_and(|line| line.trim().is_empty()) {
        lines.pop();
    }

    let mut result: Vec<String> = Vec::with_capacity(lines.len());
    let mut previous_blank = false;
    for line in lines {
        let blank = line.trim().is_empty();
        if blank {
            if previous_blank {
                continue;
            }
            result.push(String::new());
            previous_blank = true;
        } else {
            result.push(line.trim().to_string());
            previous_blank = false;
        }
    }
    result.join("\n").trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_lyrics_preserving_line_breaks() {
        let html = r#"<html><body>
            <div data-lyrics-container="true">
                <div><span>[Verse 1]</span><br><span>Hello world</span><br><span>Second line &amp; more</span></div>
                <div><br></div>
                <div><span>[Chorus]</span><br><span>La la la</span></div>
            </div>
        </body></html>"#;

        let lyrics = extract_lyrics_from_html(html).expect("lyrics");
        assert!(lyrics.contains("[Verse 1]"));
        assert!(lyrics.contains("Hello world"));
        assert!(lyrics.contains("Second line & more"));
        assert!(lyrics.contains("[Chorus]"));
        assert!(lyrics.contains("La la la"));
        assert!(!lyrics.contains("<span>"));
        assert!(lyrics.contains("\n"));
        assert!(!lyrics.contains("\n\n\n"));
    }

    #[test]
    fn combines_multiple_lyrics_containers() {
        let html = r#"
            <div data-lyrics-container="true"><span>First part</span></div>
            <div data-lyrics-container="true"><span>Second part</span></div>
        "#;
        let lyrics = extract_lyrics_from_html(html).unwrap();
        assert!(lyrics.contains("First part"));
        assert!(lyrics.contains("Second part"));
    }

    #[test]
    fn falls_back_to_legacy_lyrics_markup() {
        let html = r#"<div class="Lyrics__Container-sc-123"><p>Legacy line one</p><p>Legacy line two</p></div>"#;
        let lyrics = extract_lyrics_from_html(html).unwrap();
        assert!(lyrics.contains("Legacy line one"));
        assert!(lyrics.contains("Legacy line two"));

        let old = r#"<div class="lyrics"><p>Old markup</p></div>"#;
        assert!(
            extract_lyrics_from_html(old)
                .unwrap()
                .contains("Old markup")
        );
    }

    #[test]
    fn ignores_excluded_nodes() {
        let html = r#"
            <div data-lyrics-container="true">
                <span>Keep</span>
                <div data-exclude-from-selection="true">Drop me</div>
            </div>
        "#;
        let lyrics = extract_lyrics_from_html(html).unwrap();
        assert!(lyrics.contains("Keep"));
        assert!(!lyrics.contains("Drop me"));
    }

    #[test]
    fn parses_public_search_response() {
        let payload: PublicSearchResponse = serde_json::from_str(
            r#"{
                "response": {
                    "sections": [
                        {
                            "type": "song",
                            "hits": [
                                {
                                    "type": "song",
                                    "result": {
                                        "id": 1024,
                                        "title": "Bohemian Rhapsody",
                                        "artist_names": "Queen",
                                        "full_title": "Bohemian Rhapsody by Queen",
                                        "url": "https://genius.com/Queen-bohemian-rhapsody-lyrics"
                                    }
                                }
                            ]
                        }
                    ]
                }
            }"#,
        )
        .unwrap();
        let hits = public_hits_from_payload(payload);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "Bohemian Rhapsody");
        assert_eq!(hits[0].artist_names, "Queen");
        assert!(hits[0].url.contains("bohemian-rhapsody"));
    }

    #[test]
    fn normalizes_and_filters_genius_urls() {
        assert_eq!(
            normalize_genius_url("/Queen-bohemian-rhapsody-lyrics").as_deref(),
            Some("https://genius.com/Queen-bohemian-rhapsody-lyrics")
        );
        assert_eq!(
            normalize_genius_url("http://genius.com/Queen-bohemian-rhapsody-lyrics").as_deref(),
            Some("https://genius.com/Queen-bohemian-rhapsody-lyrics")
        );
        assert_eq!(
            normalize_genius_url("https://example.com/Queen-bohemian-rhapsody-lyrics"),
            None
        );
        assert_eq!(normalize_genius_url(""), None);

        let payload: PublicSearchResponse = serde_json::from_str(
            r#"{
                "response": {
                    "sections": [
                        {
                            "hits": [
                                { "result": { "title": "A", "url": "https://example.com/a" } },
                                { "result": { "title": "B", "url": "/B-lyrics" } }
                            ]
                        }
                    ]
                }
            }"#,
        )
        .unwrap();
        let hits = public_hits_from_payload(payload);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "B");
        assert_eq!(hits[0].url, "https://genius.com/B-lyrics");
    }

    #[test]
    fn picks_closest_genius_match() {
        let hits = vec![
            GeniusHit {
                id: Some(1),
                title: "Covers".into(),
                artist_names: "Somebody".into(),
                url: "https://genius.com/1".into(),
                full_title: None,
            },
            GeniusHit {
                id: Some(2),
                title: "Bohemian Rhapsody".into(),
                artist_names: "Queen".into(),
                url: "https://genius.com/2".into(),
                full_title: None,
            },
        ];
        let best = pick_best_hit(&hits, "Bohemian Rhapsody", "Queen").unwrap();
        assert_eq!(best.id, Some(2));
    }
}

use crate::models::GeniusLyrics;
use ego_tree::NodeRef;
use reqwest::Client;
use scraper::node::Node;
use scraper::{Html, Selector};
use serde::Deserialize;

const GENIUS_SEARCH_URL: &str = "https://api.genius.com/search";
/// Public website search endpoint used as tokenless fallback.
const GENIUS_PUBLIC_SEARCH_URL: &str = "https://genius.com/api/search/song";
const USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 MusicApp/0.1";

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
        .filter(|hit| !hit.url.trim().is_empty())
        .collect())
}

/// Search the public Genius website (no API token required).
async fn search_public(client: &Client, query: &str) -> Result<Vec<GeniusHit>, String> {
    let response = client
        .get(GENIUS_PUBLIC_SEARCH_URL)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .query(&[("q", query)])
        .send()
        .await
        .map_err(|err| format!("Impossibile contattare Genius: {err}"))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!("Genius ha risposto con stato HTTP {status}."));
    }

    let payload: PublicSearchResponse = response
        .json()
        .await
        .map_err(|err| format!("Risposta Genius non valida: {err}"))?;

    Ok(public_hits_from_payload(payload))
}

fn public_hits_from_payload(payload: PublicSearchResponse) -> Vec<GeniusHit> {
    payload
        .response
        .sections
        .into_iter()
        .flat_map(|section| section.hits)
        .filter_map(|wrapper| wrapper.result)
        .filter(|hit| !hit.url.trim().is_empty())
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
    let query = format!("{} {}", title.trim(), artist.trim()).trim().to_string();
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

    let page = client
        .get(&best.url)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .send()
        .await
        .map_err(|err| format!("Impossibile scaricare la pagina Genius: {err}"))?;

    let status = page.status();
    if !status.is_success() {
        return Err(format!(
            "La pagina Genius ha risposto con stato HTTP {status}."
        ));
    }

    let html = page
        .text()
        .await
        .map_err(|err| format!("Impossibile leggere la pagina Genius: {err}"))?;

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
    let selector = Selector::parse(r#"div[data-lyrics-container="true"]"#).ok()?;

    let mut combined = String::new();
    for container in document.select(&selector) {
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

    if combined.trim().is_empty() {
        None
    } else {
        Some(combined)
    }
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

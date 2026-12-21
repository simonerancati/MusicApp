use crate::lyrics::{FetchedLyrics, normalize_lyrics};
use crate::web::{self, BROWSER_USER_AGENT, HTML_ACCEPT, ResourceRequest};
use ego_tree::NodeRef;
use reqwest::Client;
use scraper::node::Node;
use scraper::{Html, Selector};

const DEFAULT_CUSTOM_SITE_NAME: &str = "Sito personalizzato";

fn custom_site_label(site_name: &str) -> String {
    let trimmed = site_name.trim();
    if trimmed.is_empty() {
        DEFAULT_CUSTOM_SITE_NAME.to_string()
    } else {
        trimmed.to_string()
    }
}

fn encode_component(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'*' => {
                out.push(*byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn fold_char(ch: char) -> Option<char> {
    let lower = ch.to_ascii_lowercase();
    if lower.is_ascii_alphanumeric() {
        return Some(lower);
    }
    match lower {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => Some('a'),
        'æ' => Some('a'),
        'ç' => Some('c'),
        'è' | 'é' | 'ê' | 'ë' => Some('e'),
        'ì' | 'í' | 'î' | 'ï' => Some('i'),
        'ñ' => Some('n'),
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' => Some('o'),
        'œ' => Some('o'),
        'ù' | 'ú' | 'û' | 'ü' => Some('u'),
        'ý' | 'ÿ' => Some('y'),
        'ß' => Some('s'),
        _ => None,
    }
}

fn slugify(value: &str) -> String {
    let mut out = String::new();
    let mut pending_dash = false;
    for ch in value.trim().to_lowercase().chars() {
        match fold_char(ch) {
            Some(mapped) => {
                if pending_dash && !out.is_empty() {
                    out.push('-');
                }
                out.push(mapped);
                pending_dash = false;
            }
            None => {
                pending_dash = true;
            }
        }
    }
    out
}

pub fn validate_template(template: &str) -> Result<String, String> {
    let trimmed = template.trim();
    if trimmed.is_empty() {
        return Err(
            "URL del sito personalizzato non configurato. Inseriscilo in Impostazioni → Testi."
                .to_string(),
        );
    }
    if trimmed.len() > 1000 {
        return Err(
            "URL del sito personalizzato troppo lungo (massimo 1000 caratteri).".to_string(),
        );
    }
    if trimmed.chars().any(char::is_control) {
        return Err("URL del sito personalizzato contiene caratteri non validi.".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return Err(
            "L'URL del sito personalizzato deve iniziare con http:// o https://.".to_string(),
        );
    }
    let sample = trimmed
        .replace("{title_slug}", "test")
        .replace("{artist_slug}", "test")
        .replace("{title}", "test")
        .replace("{artist}", "test")
        .replace("{query}", "test");
    let parsed = reqwest::Url::parse(&sample)
        .map_err(|err| format!("URL del sito personalizzato non valido: {err}"))?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err(
            "L'URL del sito personalizzato deve essere un indirizzo http:// o https:// valido."
                .to_string(),
        );
    }
    Ok(trimmed.to_string())
}

/// Resolve a custom URL template. Placeholders are URL-encoded; `{title_slug}`
/// and `{artist_slug}` produce lowercase ASCII slugs suitable for sites like
/// Genius, Musixmatch or AZLyrics.
pub fn build_custom_url(template: &str, title: &str, artist: &str) -> Result<String, String> {
    let template = validate_template(template)?;
    let title = title.trim();
    let artist = artist.trim();
    let query = format!("{title} {artist}").trim().to_string();
    let resolved = template
        .replace("{title_slug}", &slugify(title))
        .replace("{artist_slug}", &slugify(artist))
        .replace("{title}", &encode_component(title))
        .replace("{artist}", &encode_component(artist))
        .replace("{query}", &encode_component(&query));
    let parsed = reqwest::Url::parse(&resolved)
        .map_err(|err| format!("URL del sito personalizzato non valido: {err}"))?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err(
            "L'URL del sito personalizzato deve essere un indirizzo http:// o https:// valido."
                .to_string(),
        );
    }
    Ok(parsed.to_string())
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
                "script" | "style" | "noscript" | "svg" | "button" | "nav" | "header"
                | "footer" | "aside" | "form" | "iframe" | "select" | "template" => return,
                _ => {}
            }

            for child in node.children() {
                collect_text(child, out);
            }

            if matches!(
                name,
                "p" | "div"
                    | "li"
                    | "section"
                    | "article"
                    | "blockquote"
                    | "pre"
                    | "tr"
                    | "h1"
                    | "h2"
                    | "h3"
                    | "h4"
                    | "h5"
                    | "h6"
            ) && !out.ends_with('\n')
            {
                out.push('\n');
            }
        }
        _ => {}
    }
}

fn text_for_selector(document: &Html, selector: &Selector) -> Option<String> {
    let mut combined = String::new();
    for element in document.select(selector) {
        let mut text = String::new();
        collect_text(*element, &mut text);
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

pub fn validate_selector(selector: &str) -> Result<(), String> {
    let trimmed = selector.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    Selector::parse(trimmed)
        .map(|_| ())
        .map_err(|err| format!("Selettore CSS non valido: {err:?}"))
}

pub fn extract_custom_lyrics(
    html: &str,
    selector: &str,
    site_label: &str,
) -> Result<String, String> {
    let document = Html::parse_document(html);
    let selector = selector.trim();

    if !selector.is_empty() {
        let parsed = Selector::parse(selector)
            .map_err(|err| format!("Selettore CSS non valido: {err:?}"))?;
        return text_for_selector(&document, &parsed).ok_or_else(|| {
            format!(
                "Il selettore CSS \"{selector}\" non ha trovato testo nella pagina di {site_label}."
            )
        });
    }

    const SPECIFIC_SELECTORS: [&str; 8] = [
        r#"div[data-lyrics-container="true"]"#,
        "[data-lyrics]",
        r#"div[class*="Lyrics__Container"]"#,
        "div.lyrics",
        "div#lyrics",
        "section.lyrics",
        "article.lyrics",
        "pre",
    ];
    for selector_text in SPECIFIC_SELECTORS {
        if let Ok(parsed) = Selector::parse(selector_text) {
            if let Some(lyrics) = text_for_selector(&document, &parsed) {
                return Ok(lyrics);
            }
        }
    }

    if let Ok(parsed) = Selector::parse(
        r#"div[class*="lyrics"], section[class*="lyrics"], article[class*="lyrics"]"#,
    ) {
        let best = document
            .select(&parsed)
            .filter_map(|element| {
                let mut text = String::new();
                collect_text(*element, &mut text);
                let cleaned = normalize_lyrics(&text);
                if cleaned.len() >= 20 {
                    Some(cleaned)
                } else {
                    None
                }
            })
            .max_by_key(String::len);
        if let Some(lyrics) = best {
            return Ok(lyrics);
        }
    }

    for selector_text in ["main", "article", "body"] {
        if let Ok(parsed) = Selector::parse(selector_text) {
            if let Some(lyrics) = text_for_selector(&document, &parsed) {
                return Ok(lyrics);
            }
        }
    }

    Err(format!(
        "Testo non trovato nella pagina di {site_label}. Specifica un selettore CSS nelle impostazioni."
    ))
}

pub async fn fetch_custom_lyrics(
    client: &Client,
    title: &str,
    artist: &str,
    site_name: &str,
    url_template: &str,
    selector: &str,
) -> Result<FetchedLyrics, String> {
    let label = custom_site_label(site_name);
    let url = build_custom_url(url_template, title, artist)?;
    validate_selector(selector)?;

    let referer = reqwest::Url::parse(&url).ok().and_then(|parsed| {
        let host = parsed.host_str()?;
        Some(format!("{}://{host}/", parsed.scheme()))
    });
    let mut request = ResourceRequest::new(url.clone(), label.clone())
        .with_user_agent(BROWSER_USER_AGENT)
        .with_accept(HTML_ACCEPT);
    if let Some(referer) = referer {
        request = request.with_referer(referer);
    }

    let (status, body) = web::get_resource(client, &request).await?;
    if !(200..300).contains(&status) {
        if status == 403 {
            return Err(format!("{label} ha bloccato la richiesta (HTTP 403)."));
        }
        if status == 404 {
            return Err(format!("Pagina non trovata su {label} (HTTP 404)."));
        }
        return Err(format!("{label} ha risposto con stato HTTP {status}."));
    }

    let html = String::from_utf8_lossy(&body);
    let lyrics = extract_custom_lyrics(&html, selector, &label)?;
    Ok(FetchedLyrics {
        title: title.trim().to_string(),
        artist: artist.trim().to_string(),
        url,
        lyrics,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_custom_urls_with_encoded_placeholders_and_slugs() {
        let url = build_custom_url(
            "https://example.test/lyrics/{artist_slug}/{title_slug}?q={query}&t={title}",
            "Perché (Live) & More",
            "Artista Unico",
        )
        .unwrap();
        assert!(url.starts_with("https://example.test/lyrics/artista-unico/perche-live-more?"));
        assert!(url.contains("q=Perch%C3%A9%20%28Live%29%20%26%20More%20Artista%20Unico"));
        assert!(url.contains("t=Perch%C3%A9%20%28Live%29%20%26%20More"));
    }

    #[test]
    fn validates_custom_templates_and_rejects_unsafe_schemes() {
        assert!(validate_template("https://example.test/lyrics/{title}").is_ok());
        assert!(validate_template("http://localhost:8080/{artist}/{title}").is_ok());
        assert!(validate_template("").is_err());
        assert!(validate_template("file:///etc/passwd").is_err());
        assert!(validate_template("javascript:alert(1)").is_err());
        assert!(validate_template("https://example.test/\n{title}").is_err());
        assert!(build_custom_url("ftp://example.test/{title}", "A", "B").is_err());
    }

    #[test]
    fn extracts_lyrics_using_a_css_selector() {
        let html = r#"<html><body>
            <header>Site header</header>
            <div class="song-lyrics"><p>First line</p><p>Second line</p></div>
            <footer>Footer</footer>
        </body></html>"#;
        let lyrics = extract_custom_lyrics(html, ".song-lyrics", "Example").unwrap();
        assert_eq!(lyrics, "First line\nSecond line");
    }

    #[test]
    fn reports_missing_selector_content() {
        let html = "<html><body><div class='other'>Nothing</div></body></html>";
        let error = extract_custom_lyrics(html, ".missing", "Example").unwrap_err();
        assert!(error.contains("non ha trovato testo"));
        assert!(validate_selector("div[").is_err());
    }

    #[test]
    fn falls_back_to_common_lyrics_containers_and_body() {
        let common = r#"<html><body>
            <nav>Navigation</nav>
            <div data-lyrics-container="true"><span>Common line one</span><br><span>Common line two</span></div>
            <footer>Footer</footer>
        </body></html>"#;
        assert_eq!(
            extract_custom_lyrics(common, "", "Example").unwrap(),
            "Common line one\nCommon line two"
        );

        let generic = r#"<html><body>
            <header>Header</header>
            <main><p>Generic first line</p><p>Generic second line</p></main>
            <footer>Footer</footer>
        </body></html>"#;
        let lyrics = extract_custom_lyrics(generic, "", "Example").unwrap();
        assert!(lyrics.contains("Generic first line"));
        assert!(lyrics.contains("Generic second line"));
        assert!(!lyrics.contains("Header"));
        assert!(!lyrics.contains("Footer"));
    }
}

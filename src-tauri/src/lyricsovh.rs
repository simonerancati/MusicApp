use crate::lyrics::{FetchedLyrics, normalize_lyrics};
use crate::web::{self, BROWSER_USER_AGENT, JSON_ACCEPT, ResourceRequest};
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashSet;

const LYRICS_OVH_SITE_LABEL: &str = "Lyrics.ovh";
const LYRICS_OVH_API_BASE: &str = "https://api.lyrics.ovh/v1/";
const LYRICS_OVH_SITE_URL: &str = "https://www.lyrics.ovh/";

#[derive(Debug, Deserialize)]
struct LyricsOvhResponse {
    #[serde(default)]
    lyrics: Option<String>,
    #[serde(default)]
    error: Option<String>,
}

fn dedupe(values: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    values
        .into_iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty() && seen.insert(value.to_lowercase()))
        .collect()
}

fn strip_parentheticals(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut depth = 0usize;
    for ch in value.chars() {
        match ch {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = depth.saturating_sub(1),
            _ if depth == 0 => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn strip_trailing_credit(value: &str) -> String {
    let lower = value.to_ascii_lowercase();
    for marker in [" feat. ", " feat ", " ft. ", " ft ", " featuring "] {
        if let Some(index) = lower.find(marker) {
            return value[..index].trim().to_string();
        }
    }
    value.trim().to_string()
}

fn title_variants(title: &str) -> Vec<String> {
    let original = title.trim().to_string();
    let without_parentheticals = strip_parentheticals(&original);
    let without_dash_suffix = original
        .split_once(" - ")
        .map(|(head, _)| head.trim().to_string())
        .unwrap_or_else(|| original.clone());
    let without_credit = strip_trailing_credit(&original);
    let simple = strip_trailing_credit(&strip_parentheticals(&without_dash_suffix));
    dedupe(vec![
        original,
        without_parentheticals,
        without_dash_suffix,
        without_credit,
        simple,
    ])
}

fn artist_variants(artist: &str) -> Vec<String> {
    let original = artist.trim().to_string();
    let without_credit = strip_trailing_credit(&original);
    dedupe(vec![original, without_credit])
}

fn build_url(artist: &str, title: &str) -> Result<String, String> {
    let mut url = reqwest::Url::parse(LYRICS_OVH_API_BASE)
        .map_err(|err| format!("URL Lyrics.ovh non valido: {err}"))?;
    url.path_segments_mut()
        .map_err(|_| "URL Lyrics.ovh non valido.".to_string())?
        .pop_if_empty()
        .push(artist)
        .push(title);
    Ok(url.to_string())
}

async fn fetch_candidate(
    client: &Client,
    artist: &str,
    title: &str,
) -> Result<Option<String>, String> {
    let url = build_url(artist, title)?;
    let request = ResourceRequest::new(url, LYRICS_OVH_SITE_LABEL)
        .with_user_agent(BROWSER_USER_AGENT)
        .with_accept(JSON_ACCEPT);
    let (status, body) = web::get_resource(client, &request).await?;
    if status == 404 {
        return Ok(None);
    }
    if !(200..300).contains(&status) {
        return Err(format!("Lyrics.ovh ha risposto con stato HTTP {status}."));
    }
    let payload: LyricsOvhResponse = serde_json::from_slice(&body)
        .map_err(|err| format!("Risposta Lyrics.ovh non valida: {err}"))?;
    if let Some(error) = payload.error.filter(|message| !message.trim().is_empty()) {
        if error.to_lowercase().contains("no lyrics found") {
            return Ok(None);
        }
        return Err(format!("Lyrics.ovh: {error}"));
    }
    Ok(payload
        .lyrics
        .map(|lyrics| normalize_lyrics(&lyrics))
        .filter(|lyrics| !lyrics.is_empty()))
}

pub async fn fetch_lyricsovh_lyrics(
    client: &Client,
    title: &str,
    artist: &str,
) -> Result<FetchedLyrics, String> {
    let title = title.trim();
    let artist = artist.trim();
    if title.is_empty() || artist.is_empty() {
        return Err("Titolo e artista sono obbligatori per cercare su Lyrics.ovh.".to_string());
    }

    let titles = title_variants(title);
    let artists = artist_variants(artist);
    let mut last_error: Option<String> = None;

    for artist_candidate in &artists {
        for title_candidate in &titles {
            match fetch_candidate(client, artist_candidate, title_candidate).await {
                Ok(Some(lyrics)) => {
                    return Ok(FetchedLyrics {
                        title: title.to_string(),
                        artist: artist.to_string(),
                        url: LYRICS_OVH_SITE_URL.to_string(),
                        lyrics,
                    });
                }
                Ok(None) => {}
                Err(error) => last_error = Some(error),
            }
        }
    }

    match last_error {
        Some(error) => Err(error),
        None => Err(format!(
            "Nessun testo trovato su Lyrics.ovh per \"{title}\" di \"{artist}\"."
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_encoded_api_urls() {
        let url = build_url("Queen", "Bohemian Rhapsody").unwrap();
        assert_eq!(url, "https://api.lyrics.ovh/v1/Queen/Bohemian%20Rhapsody");
        let accented = build_url("Artista & Co", "Perché?").unwrap();
        assert!(accented.contains("Artista%20&%20Co"));
        assert!(accented.contains("Perch%C3%A9%3F"));
    }

    #[test]
    fn generates_clean_title_and_artist_variants() {
        let variants = title_variants("Bohemian Rhapsody - Remastered 2011 (feat. Someone)");
        assert_eq!(
            variants[0],
            "Bohemian Rhapsody - Remastered 2011 (feat. Someone)"
        );
        assert!(variants.contains(&"Bohemian Rhapsody".to_string()));
        assert!(variants.contains(&"Bohemian Rhapsody - Remastered 2011".to_string()));

        let artists = artist_variants("Queen feat. David Bowie");
        assert_eq!(artists, vec!["Queen feat. David Bowie", "Queen"]);
    }

    #[test]
    fn parses_success_and_error_payloads() {
        let ok: LyricsOvhResponse =
            serde_json::from_str(r#"{"lyrics":"  First line\r\nSecond line  "}"#).unwrap();
        assert_eq!(
            ok.lyrics.as_deref().map(normalize_lyrics).as_deref(),
            Some("First line\nSecond line")
        );
        let err: LyricsOvhResponse =
            serde_json::from_str(r#"{"error":"No lyrics found"}"#).unwrap();
        assert_eq!(err.error.as_deref(), Some("No lyrics found"));
        assert!(err.lyrics.is_none());
    }
}

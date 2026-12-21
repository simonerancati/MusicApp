use crate::custom_lyrics;
use crate::genius;
use crate::lrclib;
use crate::lyricsovh;
use crate::models::{LyricsRequest, LyricsResult};
use crate::musixmatch;
use reqwest::Client;

/// Lyrics returned by a single provider, before adding provider metadata.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FetchedLyrics {
    pub title: String,
    pub artist: String,
    pub url: String,
    pub lyrics: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LyricsProvider {
    Genius,
    Musixmatch,
    Lrclib,
    LyricsOvh,
    Custom,
}

impl LyricsProvider {
    pub fn parse(value: &str) -> Result<Self, String> {
        match value.trim().to_ascii_lowercase().as_str() {
            "genius" => Ok(Self::Genius),
            "musixmatch" | "mxm" => Ok(Self::Musixmatch),
            "lrclib" => Ok(Self::Lrclib),
            "lyricsovh" | "lyrics.ovh" | "lyrics_ovh" => Ok(Self::LyricsOvh),
            "custom" | "customsite" | "custom-site" => Ok(Self::Custom),
            "" => Err("Nessun sito di testi selezionato.".to_string()),
            other => Err(format!("Sito di testi non supportato: \"{other}\".")),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Genius => "genius",
            Self::Musixmatch => "musixmatch",
            Self::Lrclib => "lrclib",
            Self::LyricsOvh => "lyricsovh",
            Self::Custom => "custom",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Genius => "Genius",
            Self::Musixmatch => "Musixmatch",
            Self::Lrclib => "LRCLIB",
            Self::LyricsOvh => "Lyrics.ovh",
            Self::Custom => "Sito personalizzato",
        }
    }

    pub fn builtin() -> [Self; 4] {
        [
            Self::Genius,
            Self::Musixmatch,
            Self::Lrclib,
            Self::LyricsOvh,
        ]
    }
}

/// Selected provider first, followed by the other built-in providers when
/// automatic fallback is enabled. A custom site is never added implicitly.
pub fn provider_order(selected: LyricsProvider, fallback: bool) -> Vec<LyricsProvider> {
    let mut order = vec![selected];
    if fallback {
        for provider in LyricsProvider::builtin() {
            if provider != selected {
                order.push(provider);
            }
        }
    }
    order
}

pub fn normalize_for_match(value: &str) -> String {
    value
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn contains_phrase(haystack: &str, needle: &str) -> bool {
    !needle.is_empty() && format!(" {haystack} ").contains(&format!(" {needle} "))
}

const VARIANT_QUALIFIERS: [&str; 8] = [
    "live",
    "remix",
    "karaoke",
    "cover",
    "tribute",
    "instrumental",
    "acoustic",
    "demo",
];

fn has_unwanted_qualifier(candidate: &str, wanted: &str) -> bool {
    let candidate_words: Vec<&str> = candidate.split_whitespace().collect();
    let wanted_words: Vec<&str> = wanted.split_whitespace().collect();
    VARIANT_QUALIFIERS
        .iter()
        .any(|qualifier| candidate_words.contains(qualifier) && !wanted_words.contains(qualifier))
}

/// Score a candidate title/artist pair against the requested song. Exact
/// matches rank highest, followed by phrase/partial matches. Live/remix/cover
/// variants are penalized unless the request itself carries the qualifier.
pub fn score_match(
    candidate_title: &str,
    candidate_artist: &str,
    wanted_title: &str,
    wanted_artist: &str,
) -> i32 {
    let hit_title = normalize_for_match(candidate_title);
    let hit_artist = normalize_for_match(candidate_artist);
    let wanted_title = normalize_for_match(wanted_title);
    let wanted_artist = normalize_for_match(wanted_artist);
    let mut score = 0i32;

    if !wanted_title.is_empty() {
        if hit_title == wanted_title {
            score += 100;
        } else if contains_phrase(&hit_title, &wanted_title)
            || contains_phrase(&wanted_title, &hit_title)
            || hit_title.contains(&wanted_title)
            || wanted_title.contains(&hit_title)
        {
            score += 55;
        }
    }

    if !wanted_artist.is_empty() {
        if hit_artist == wanted_artist {
            score += 80;
        } else if contains_phrase(&hit_artist, &wanted_artist)
            || contains_phrase(&wanted_artist, &hit_artist)
        {
            score += 45;
        } else if hit_artist.contains(&wanted_artist) || wanted_artist.contains(&hit_artist) {
            score += 25;
        }
    }

    if has_unwanted_qualifier(&hit_title, &wanted_title)
        || has_unwanted_qualifier(&hit_artist, &wanted_artist)
    {
        score -= 50;
    }

    score
}

pub fn normalize_lyrics(raw: &str) -> String {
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

async fn fetch_from_provider(
    client: &Client,
    provider: LyricsProvider,
    request: &LyricsRequest,
) -> Result<FetchedLyrics, String> {
    match provider {
        LyricsProvider::Genius => {
            let result = genius::fetch_genius_lyrics(
                client,
                &request.title,
                &request.artist,
                &request.genius_token,
            )
            .await?;
            Ok(FetchedLyrics {
                title: result.title,
                artist: result.artist,
                url: result.url,
                lyrics: result.lyrics,
            })
        }
        LyricsProvider::Musixmatch => {
            musixmatch::fetch_musixmatch_lyrics(
                client,
                &request.title,
                &request.artist,
                &request.musixmatch_api_key,
            )
            .await
        }
        LyricsProvider::Lrclib => {
            lrclib::fetch_lrclib_lyrics(client, &request.title, &request.artist).await
        }
        LyricsProvider::LyricsOvh => {
            lyricsovh::fetch_lyricsovh_lyrics(client, &request.title, &request.artist).await
        }
        LyricsProvider::Custom => {
            custom_lyrics::fetch_custom_lyrics(
                client,
                &request.title,
                &request.artist,
                &request.custom_site_name,
                &request.custom_url_template,
                &request.custom_selector,
            )
            .await
        }
    }
}

fn provider_name(provider: LyricsProvider, request: &LyricsRequest) -> String {
    match provider {
        LyricsProvider::Custom => {
            let name = request.custom_site_name.trim();
            if name.is_empty() {
                "Sito personalizzato".to_string()
            } else {
                name.to_string()
            }
        }
        other => other.label().to_string(),
    }
}

/// Fetch lyrics from the selected provider, optionally falling back to the
/// other built-in providers when the selected one fails.
pub async fn fetch_lyrics(
    client: &Client,
    request: &LyricsRequest,
) -> Result<LyricsResult, String> {
    if request.title.trim().is_empty() && request.artist.trim().is_empty() {
        return Err("Titolo e artista sono vuoti: impossibile cercare i testi.".to_string());
    }

    let selected = LyricsProvider::parse(&request.provider)?;
    let order = provider_order(selected, request.fallback);
    let mut errors: Vec<(LyricsProvider, String)> = Vec::new();

    for (index, provider) in order.iter().copied().enumerate() {
        match fetch_from_provider(client, provider, request).await {
            Ok(fetched) => {
                return Ok(LyricsResult {
                    provider: provider.as_str().to_string(),
                    provider_name: provider_name(provider, request),
                    title: fetched.title,
                    artist: fetched.artist,
                    url: fetched.url,
                    lyrics: fetched.lyrics,
                    fallback_used: index > 0,
                });
            }
            Err(error) => errors.push((provider, error)),
        }
    }

    if errors.len() == 1 {
        return Err(errors.remove(0).1);
    }

    let details = errors
        .into_iter()
        .map(|(provider, error)| format!("{}: {}", provider.label(), error))
        .collect::<Vec<_>>()
        .join(" | ");
    Err(format!(
        "Ricerca testi non riuscita su tutti i siti provati. {details}"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_supported_providers_and_rejects_unknown_ones() {
        assert_eq!(
            LyricsProvider::parse("genius").unwrap(),
            LyricsProvider::Genius
        );
        assert_eq!(
            LyricsProvider::parse(" Musixmatch ").unwrap(),
            LyricsProvider::Musixmatch
        );
        assert_eq!(
            LyricsProvider::parse("lrclib").unwrap(),
            LyricsProvider::Lrclib
        );
        assert_eq!(
            LyricsProvider::parse("lyrics.ovh").unwrap(),
            LyricsProvider::LyricsOvh
        );
        assert_eq!(
            LyricsProvider::parse("custom").unwrap(),
            LyricsProvider::Custom
        );
        assert!(LyricsProvider::parse("bogus").is_err());
        assert!(LyricsProvider::parse("").is_err());
    }

    #[test]
    fn builds_fallback_order_without_duplicates() {
        assert_eq!(
            provider_order(LyricsProvider::Genius, false),
            vec![LyricsProvider::Genius]
        );
        assert_eq!(
            provider_order(LyricsProvider::Musixmatch, true),
            vec![
                LyricsProvider::Musixmatch,
                LyricsProvider::Genius,
                LyricsProvider::Lrclib,
                LyricsProvider::LyricsOvh
            ]
        );
        assert_eq!(
            provider_order(LyricsProvider::Custom, true),
            vec![
                LyricsProvider::Custom,
                LyricsProvider::Genius,
                LyricsProvider::Musixmatch,
                LyricsProvider::Lrclib,
                LyricsProvider::LyricsOvh
            ]
        );
    }

    #[test]
    fn scores_exact_matches_above_partial_and_variants() {
        let exact = score_match("Someone Like You", "Adele", "Someone Like You", "Adele");
        let tribute = score_match(
            "Someone Like You",
            "Hello Adele Tribute",
            "Someone Like You",
            "Adele",
        );
        let partial_artist = score_match(
            "Someone Like You",
            "Tonight i'm Adele",
            "Someone Like You",
            "Adele",
        );
        let live = score_match(
            "Someone Like You - Live",
            "Adele",
            "Someone Like You",
            "Adele",
        );
        assert!(exact > partial_artist);
        assert!(exact > tribute);
        assert!(exact > live);
        assert!(live > 0);
    }

    #[test]
    fn normalizes_lyrics_whitespace_and_blank_lines() {
        let raw = "\r\n  First line  \r\n\r\n\r\nSecond line\t\r\n\r\n";
        assert_eq!(normalize_lyrics(raw), "First line\n\nSecond line");
    }

    #[test]
    fn keeps_qualifiers_when_the_request_has_them() {
        let live_request = score_match("Song - Live", "Artist", "Song - Live", "Artist");
        let exact_request = score_match("Song", "Artist", "Song - Live", "Artist");
        assert!(live_request > exact_request);
    }
}

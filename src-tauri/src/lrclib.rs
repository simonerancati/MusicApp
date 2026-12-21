use crate::lyrics::{FetchedLyrics, normalize_lyrics, score_match};
use crate::web::{self, APP_USER_AGENT, JSON_ACCEPT, ResourceRequest};
use reqwest::Client;
use serde::Deserialize;

const LRCLIB_SITE_LABEL: &str = "LRCLIB";
const LRCLIB_SEARCH_URL: &str = "https://lrclib.net/api/search";
const LRCLIB_LYRICS_URL: &str = "https://lrclib.net/lyrics/";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrcLibTrack {
    #[serde(default)]
    id: Option<u64>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    track_name: Option<String>,
    #[serde(default)]
    artist_name: String,
    #[serde(default)]
    album_name: Option<String>,
    #[serde(default)]
    instrumental: bool,
    #[serde(default)]
    plain_lyrics: Option<String>,
    #[serde(default)]
    synced_lyrics: Option<String>,
}

impl LrcLibTrack {
    fn display_title(&self) -> &str {
        self.track_name
            .as_deref()
            .or(self.name.as_deref())
            .unwrap_or("")
            .trim()
    }

    fn plain_or_synced_lyrics(&self) -> Option<String> {
        if self.instrumental {
            return None;
        }
        if let Some(plain) = self.plain_lyrics.as_deref() {
            let cleaned = normalize_lyrics(plain);
            if !cleaned.is_empty() {
                return Some(cleaned);
            }
        }
        self.synced_lyrics
            .as_deref()
            .map(strip_lrc_timestamps)
            .filter(|lyrics| !lyrics.is_empty())
    }
}

fn search_url(title: &str, artist: &str) -> Result<String, String> {
    let mut params: Vec<(&str, &str)> = Vec::new();
    if !title.trim().is_empty() {
        params.push(("track_name", title.trim()));
    }
    if !artist.trim().is_empty() {
        params.push(("artist_name", artist.trim()));
    }
    reqwest::Url::parse_with_params(LRCLIB_SEARCH_URL, &params)
        .map(|url| url.to_string())
        .map_err(|err| format!("URL LRCLIB non valido: {err}"))
}

fn fallback_search_url(title: &str, artist: &str) -> Result<String, String> {
    let query = format!("{} {}", title.trim(), artist.trim())
        .trim()
        .to_string();
    reqwest::Url::parse_with_params(LRCLIB_SEARCH_URL, &[("q", query.as_str())])
        .map(|url| url.to_string())
        .map_err(|err| format!("URL LRCLIB non valido: {err}"))
}

async fn fetch_candidates(client: &Client, url: &str) -> Result<Vec<LrcLibTrack>, String> {
    let request = ResourceRequest::new(url, LRCLIB_SITE_LABEL)
        .with_user_agent(APP_USER_AGENT)
        .with_accept(JSON_ACCEPT);
    let (status, body) = web::get_resource(client, &request).await?;
    if status == 404 {
        return Ok(Vec::new());
    }
    if !(200..300).contains(&status) {
        return Err(format!("LRCLIB ha risposto con stato HTTP {status}."));
    }
    serde_json::from_slice(&body).map_err(|err| format!("Risposta LRCLIB non valida: {err}"))
}

fn pick_best_track<'a>(
    candidates: &'a [LrcLibTrack],
    title: &str,
    artist: &str,
) -> Option<&'a LrcLibTrack> {
    candidates
        .iter()
        .filter(|track| track.plain_or_synced_lyrics().is_some())
        .map(|track| {
            let mut score = score_match(track.display_title(), &track.artist_name, title, artist);
            if track
                .album_name
                .as_deref()
                .is_some_and(|album| !album.trim().is_empty())
            {
                score += 2;
            }
            (score, track)
        })
        .filter(|(score, _)| *score > 0)
        .max_by_key(|(score, _)| *score)
        .map(|(_, track)| track)
}

fn strip_lrc_timestamps(raw: &str) -> String {
    let mut lines = Vec::new();
    for raw_line in raw.lines() {
        let mut line = raw_line.trim();
        while line.starts_with('[') {
            let Some(end) = line.find(']') else {
                break;
            };
            line = line[end + 1..].trim_start();
        }
        lines.push(line.to_string());
    }
    normalize_lyrics(&lines.join("\n"))
}

pub async fn fetch_lrclib_lyrics(
    client: &Client,
    title: &str,
    artist: &str,
) -> Result<FetchedLyrics, String> {
    let title = title.trim();
    let artist = artist.trim();
    let query = format!("{title} {artist}").trim().to_string();
    if query.is_empty() {
        return Err("Titolo e artista sono vuoti: impossibile cercare su LRCLIB.".to_string());
    }

    let mut candidates = if !title.is_empty() && !artist.is_empty() {
        fetch_candidates(client, &search_url(title, artist)?).await?
    } else {
        Vec::new()
    };

    if pick_best_track(&candidates, title, artist).is_none() {
        let fallback = fetch_candidates(client, &fallback_search_url(title, artist)?).await?;
        if fallback.is_empty() {
            if candidates.is_empty() {
                candidates = fallback;
            }
        } else {
            candidates.extend(fallback);
        }
    }

    let best = pick_best_track(&candidates, title, artist)
        .ok_or_else(|| format!("Nessun testo trovato su LRCLIB per \"{query}\"."))?;
    let lyrics = best
        .plain_or_synced_lyrics()
        .ok_or_else(|| "Il risultato LRCLIB non contiene un testo utilizzabile.".to_string())?;
    let url = best
        .id
        .map(|id| format!("{LRCLIB_LYRICS_URL}{id}"))
        .unwrap_or_else(|| "https://lrclib.net/".to_string());

    Ok(FetchedLyrics {
        title: best.display_title().to_string(),
        artist: best.artist_name.trim().to_string(),
        url,
        lyrics,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_candidates() -> Vec<LrcLibTrack> {
        serde_json::from_str(
            r#"[
                {
                    "id": 1,
                    "trackName": "Bohemian Rhapsody",
                    "artistName": "Queen Tribute Band",
                    "albumName": "Covers",
                    "instrumental": false,
                    "plainLyrics": "Wrong cover lyrics",
                    "syncedLyrics": null
                },
                {
                    "id": 2,
                    "trackName": "Bohemian Rhapsody",
                    "artistName": "Queen",
                    "albumName": "A Night at the Opera",
                    "instrumental": false,
                    "plainLyrics": "Is this the real life?\nIs this just fantasy?",
                    "syncedLyrics": null
                },
                {
                    "id": 3,
                    "trackName": "Bohemian Rhapsody (Live)",
                    "artistName": "Queen",
                    "albumName": "Live",
                    "instrumental": false,
                    "plainLyrics": "Live version",
                    "syncedLyrics": null
                }
            ]"#,
        )
        .unwrap()
    }

    #[test]
    fn parses_search_results_and_picks_exact_song() {
        let candidates = sample_candidates();
        let best = pick_best_track(&candidates, "Bohemian Rhapsody", "Queen").unwrap();
        assert_eq!(best.id, Some(2));
        assert_eq!(best.artist_name, "Queen");
    }

    #[test]
    fn ignores_instrumental_and_missing_lyrics() {
        let candidates: Vec<LrcLibTrack> = serde_json::from_str(
            r#"[
                {
                    "id": 10,
                    "trackName": "Song",
                    "artistName": "Artist",
                    "instrumental": true,
                    "plainLyrics": "not real lyrics"
                },
                {
                    "id": 11,
                    "trackName": "Song",
                    "artistName": "Artist",
                    "instrumental": false,
                    "plainLyrics": null,
                    "syncedLyrics": null
                }
            ]"#,
        )
        .unwrap();
        assert!(pick_best_track(&candidates, "Song", "Artist").is_none());
    }

    #[test]
    fn strips_lrc_timestamps_when_only_synced_lyrics_exist() {
        let raw = "[ar:Artist]\n[00:01.20]First line\n[00:03.50][00:04.00]Second line\n";
        assert_eq!(strip_lrc_timestamps(raw), "First line\nSecond line");
    }

    #[test]
    fn falls_back_to_synced_lyrics() {
        let track: LrcLibTrack = serde_json::from_str(
            r#"{
                "id": 5,
                "trackName": "Song",
                "artistName": "Artist",
                "instrumental": false,
                "plainLyrics": null,
                "syncedLyrics": "[00:01.00]Hello\n[00:02.00]World"
            }"#,
        )
        .unwrap();
        assert_eq!(
            track.plain_or_synced_lyrics().as_deref(),
            Some("Hello\nWorld")
        );
    }

    #[test]
    fn builds_encoded_search_urls() {
        let url = search_url("Bohemian Rhapsody", "Queen").unwrap();
        assert!(url.starts_with("https://lrclib.net/api/search?"));
        assert!(url.contains("track_name=Bohemian+Rhapsody"));
        assert!(url.contains("artist_name=Queen"));
        let fallback = fallback_search_url("Yellow", "Coldplay").unwrap();
        assert!(fallback.contains("q=Yellow+Coldplay"));
    }
}

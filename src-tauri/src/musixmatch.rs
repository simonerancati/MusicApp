use crate::lyrics::{FetchedLyrics, normalize_lyrics, score_match};
use crate::web::{self, BROWSER_USER_AGENT, ResourceRequest};
use base64::Engine;
use reqwest::Client;
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::time::{SystemTime, UNIX_EPOCH};

const MXM_SITE_LABEL: &str = "Musixmatch";
const MXM_WEB_BASE: &str = "https://www.musixmatch.com/ws/1.1/";
const MXM_API_BASE: &str = "https://api.musixmatch.com/ws/1.1/";
const MXM_WEB_APP_ID: &str = "mxm-com-v1.0";
const MXM_WEB_APP_VERSION: &str = "1.43.4";
/// Public web client key shipped in musixmatch.com's JavaScript bundle. It is
/// used only for the signed public web API; if Musixmatch rotates it, users
/// can configure an official API key as fallback.
const MXM_WEB_CLIENT_KEY: &str = "f27d192cc41faa61080eed882c261089";
const MXM_PAGE_SIZE: &str = "10";

#[derive(Debug, Deserialize)]
struct MxmResponse {
    message: MxmMessage,
}

#[derive(Debug, Deserialize)]
struct MxmMessage {
    header: MxmHeader,
    #[serde(default)]
    body: Value,
}

#[derive(Debug, Default, Deserialize)]
struct MxmHeader {
    #[serde(default)]
    status_code: i32,
    #[serde(default)]
    hint: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenBody {
    #[serde(default)]
    user_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SearchBody {
    #[serde(default)]
    track_list: Vec<TrackWrapper>,
}

#[derive(Debug, Deserialize)]
struct TrackWrapper {
    track: MxmTrack,
}

#[derive(Debug, Clone, Deserialize)]
struct MxmTrack {
    #[serde(default)]
    track_id: Option<u64>,
    #[serde(default)]
    track_name: String,
    #[serde(default)]
    artist_name: String,
    #[serde(default)]
    #[allow(dead_code)]
    album_name: Option<String>,
    #[serde(default)]
    has_lyrics: Option<i32>,
    #[serde(default)]
    restricted: Option<i32>,
    #[serde(default)]
    instrumental: Option<i32>,
    #[serde(default)]
    track_share_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct LyricsBody {
    lyrics: MxmLyrics,
}

#[derive(Debug, Deserialize)]
struct MxmLyrics {
    #[serde(default)]
    lyrics_body: Option<String>,
    #[serde(default)]
    restricted: Option<i32>,
    #[serde(default)]
    instrumental: Option<i32>,
}

fn sha256(data: &[u8]) -> [u8; 32] {
    let digest = Sha256::digest(data);
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

fn hmac_sha256(key: &[u8], message: &[u8]) -> [u8; 32] {
    const BLOCK_SIZE: usize = 64;
    let mut key_block = [0u8; BLOCK_SIZE];
    if key.len() > BLOCK_SIZE {
        key_block[..32].copy_from_slice(&sha256(key));
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }

    let mut inner = Vec::with_capacity(BLOCK_SIZE + message.len());
    let mut outer = Vec::with_capacity(BLOCK_SIZE + 32);
    for byte in key_block {
        inner.push(byte ^ 0x36);
        outer.push(byte ^ 0x5c);
    }
    inner.extend_from_slice(message);
    outer.extend_from_slice(&sha256(&inner));
    sha256(&outer)
}

fn hmac_sha256_base64(key: &[u8], message: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(hmac_sha256(key, message))
}

/// Convert Unix seconds to the UTC `YYYYMMDD` string expected by the
/// Musixmatch web signature.
fn format_utc_date(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { year + 1 } else { year };
    format!("{year:04}{month:02}{day:02}")
}

fn current_mxm_date() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0);
    format_utc_date(secs)
}

fn pseudo_guid() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id() as u128;
    let value = nanos ^ (pid << 64);
    format!(
        "{:08x}-{:04x}-4{:03x}-8{:03x}-{:012x}",
        (value >> 96) as u32,
        (value >> 80) as u16,
        (value >> 68) as u16 & 0x0fff,
        (value >> 52) as u16 & 0x0fff,
        value & 0xffff_ffff_ffff
    )
}

fn build_signed_url(path: &str, params: &[(&str, String)], date: &str) -> Result<String, String> {
    let base = format!("{MXM_WEB_BASE}{path}");
    let mut url =
        reqwest::Url::parse(&base).map_err(|err| format!("URL Musixmatch non valido: {err}"))?;
    {
        let mut pairs = url.query_pairs_mut();
        for (name, value) in params {
            pairs.append_pair(name, value);
        }
    }
    let unsigned = url.to_string();
    let signature = hmac_sha256_base64(
        MXM_WEB_CLIENT_KEY.as_bytes(),
        format!("{unsigned}{date}").as_bytes(),
    );
    url.query_pairs_mut()
        .append_pair("signature", &signature)
        .append_pair("signature_protocol", "sha256");
    Ok(url.to_string())
}

fn web_request(url: &str) -> ResourceRequest {
    ResourceRequest::new(url, MXM_SITE_LABEL)
        .with_user_agent(BROWSER_USER_AGENT)
        .with_accept("*/*")
        .with_referer("https://www.musixmatch.com/search")
        .with_header("Content-Type", "application/json")
        .with_header("Origin", "https://www.musixmatch.com")
        .with_header("Sec-Fetch-Dest", "empty")
        .with_header("Sec-Fetch-Mode", "cors")
        .with_header("Sec-Fetch-Site", "same-origin")
        .with_header(
            "sec-ch-ua",
            "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
        )
        .with_header("sec-ch-ua-mobile", "?0")
        .with_header("sec-ch-ua-platform", "\"Windows\"")
        .with_header("x-mxm-app-version", MXM_WEB_APP_VERSION)
        .with_header("Cookie", "mxm_bab=AB")
}

async fn get_mxm_json(client: &Client, url: &str) -> Result<MxmResponse, String> {
    let request = web_request(url);
    let (status, body) = web::get_resource(client, &request).await?;
    if !(200..300).contains(&status) {
        if status == 403 {
            return Err("Musixmatch ha bloccato la richiesta (HTTP 403).".to_string());
        }
        return Err(format!("Musixmatch ha risposto con stato HTTP {status}."));
    }
    serde_json::from_slice(&body).map_err(|err| format!("Risposta Musixmatch non valida: {err}"))
}

fn ensure_mxm_ok(message: &MxmMessage, context: &str) -> Result<(), String> {
    match message.header.status_code {
        200 => Ok(()),
        401 | 403 => {
            let hint = message
                .header
                .hint
                .as_deref()
                .filter(|hint| !hint.trim().is_empty())
                .map(|hint| format!(" ({hint})"))
                .unwrap_or_default();
            Err(format!(
                "Musixmatch ha rifiutato la richiesta durante {context} (status {}).{hint}",
                message.header.status_code
            ))
        }
        code => Err(format!(
            "Musixmatch ha risposto con codice {code} durante {context}."
        )),
    }
}

fn parse_tracks(message: MxmMessage) -> Result<Vec<MxmTrack>, String> {
    let body: SearchBody = serde_json::from_value(message.body)
        .map_err(|err| format!("Risposta di ricerca Musixmatch non valida: {err}"))?;
    Ok(body
        .track_list
        .into_iter()
        .map(|wrapper| wrapper.track)
        .collect())
}

fn track_has_usable_lyrics(track: &MxmTrack) -> bool {
    track.has_lyrics != Some(0) && track.restricted != Some(1) && track.instrumental != Some(1)
}

fn pick_best_track<'a>(tracks: &'a [MxmTrack], title: &str, artist: &str) -> Option<&'a MxmTrack> {
    let with_lyrics: Vec<&MxmTrack> = tracks
        .iter()
        .filter(|track| track_has_usable_lyrics(track))
        .collect();
    let candidates: Vec<&MxmTrack> = if with_lyrics.is_empty() {
        tracks.iter().collect()
    } else {
        with_lyrics
    };

    candidates
        .into_iter()
        .map(|track| {
            let mut score = score_match(&track.track_name, &track.artist_name, title, artist);
            if track.has_lyrics == Some(1) {
                score += 10;
            }
            if track.restricted == Some(1) || track.instrumental == Some(1) {
                score -= 30;
            }
            (score, track)
        })
        .filter(|(score, _)| *score > 0)
        .max_by_key(|(score, _)| *score)
        .map(|(_, track)| track)
}

fn clean_share_url(raw: Option<&str>) -> String {
    let Some(raw) = raw.map(str::trim).filter(|value| !value.is_empty()) else {
        return "https://www.musixmatch.com/".to_string();
    };
    let cut = raw.split(['?', '#']).next().unwrap_or(raw).trim();
    if cut.starts_with("https://www.musixmatch.com/") {
        cut.to_string()
    } else {
        "https://www.musixmatch.com/".to_string()
    }
}

fn build_result(track: &MxmTrack, message: MxmMessage) -> Result<FetchedLyrics, String> {
    let body: LyricsBody = serde_json::from_value(message.body)
        .map_err(|err| format!("Risposta testi Musixmatch non valida: {err}"))?;
    let lyrics = body.lyrics;
    if lyrics.restricted == Some(1) {
        return Err(
            "Il testo Musixmatch non è disponibile per restrizioni di copyright.".to_string(),
        );
    }
    if lyrics.instrumental == Some(1) {
        return Err("Il brano è strumentale: nessun testo disponibile su Musixmatch.".to_string());
    }
    let raw = lyrics
        .lyrics_body
        .as_deref()
        .map(normalize_lyrics)
        .unwrap_or_default();
    if raw.is_empty() {
        return Err("Testo non trovato su Musixmatch.".to_string());
    }
    let lower = raw.to_lowercase();
    if lower.contains("this lyrics are protected copyright")
        || lower.contains("lyrics are protected copyright")
    {
        return Err(
            "Musixmatch limita il testo per copyright; prova un altro sito o configura una chiave API."
                .to_string(),
        );
    }
    Ok(FetchedLyrics {
        title: track.track_name.trim().to_string(),
        artist: track.artist_name.trim().to_string(),
        url: clean_share_url(track.track_share_url.as_deref()),
        lyrics: raw,
    })
}

fn search_params(title: &str, artist: &str, token: Option<&str>) -> Vec<(&'static str, String)> {
    let mut params: Vec<(&'static str, String)> = vec![
        ("app_id", MXM_WEB_APP_ID.to_string()),
        ("format", "json".to_string()),
        ("q_track", title.trim().to_string()),
    ];
    if !artist.trim().is_empty() {
        params.push(("q_artist", artist.trim().to_string()));
    }
    params.push(("page_size", MXM_PAGE_SIZE.to_string()));
    params.push(("page", "1".to_string()));
    params.push(("s_track_rating", "desc".to_string()));
    if let Some(token) = token {
        params.push(("usertoken", token.to_string()));
    }
    params
}

async fn fetch_web_token(client: &Client) -> Result<String, String> {
    let date = current_mxm_date();
    let params = vec![
        ("app_id", MXM_WEB_APP_ID.to_string()),
        ("guid", pseudo_guid()),
    ];
    let url = build_signed_url("token.get", &params, &date)?;
    let response = get_mxm_json(client, &url).await?;
    ensure_mxm_ok(&response.message, "l'accesso al sito")?;
    let body: TokenBody = serde_json::from_value(response.message.body)
        .map_err(|err| format!("Risposta Musixmatch non valida: {err}"))?;
    body.user_token
        .map(|token| token.trim().to_string())
        .filter(|token| !token.is_empty())
        .ok_or_else(|| "Musixmatch non ha fornito un token di sessione.".to_string())
}

async fn fetch_web_lyrics(
    client: &Client,
    title: &str,
    artist: &str,
) -> Result<FetchedLyrics, String> {
    let date = current_mxm_date();
    let token = fetch_web_token(client).await?;

    let search_url = build_signed_url(
        "track.search",
        &search_params(title, artist, Some(&token)),
        &date,
    )?;
    let search_response = get_mxm_json(client, &search_url).await?;
    ensure_mxm_ok(&search_response.message, "la ricerca del brano")?;
    let tracks = parse_tracks(search_response.message)?;
    if tracks.is_empty() {
        return Err(format!(
            "Nessun testo trovato su Musixmatch per \"{} {}\".",
            title.trim(),
            artist.trim()
        )
        .replace("  ", " "));
    }
    let best = pick_best_track(&tracks, title, artist)
        .cloned()
        .ok_or_else(|| "Nessun risultato Musixmatch pertinente.".to_string())?;
    let track_id = best
        .track_id
        .ok_or_else(|| "Risultato Musixmatch senza identificativo.".to_string())?;

    let lyrics_params = vec![
        ("app_id", MXM_WEB_APP_ID.to_string()),
        ("format", "json".to_string()),
        ("track_id", track_id.to_string()),
        ("usertoken", token),
    ];
    let lyrics_url = build_signed_url("track.lyrics.get", &lyrics_params, &date)?;
    let lyrics_response = get_mxm_json(client, &lyrics_url).await?;
    ensure_mxm_ok(&lyrics_response.message, "il download del testo")?;
    build_result(&best, lyrics_response.message)
}

async fn get_official_json(
    client: &Client,
    path: &str,
    params: &[(&str, &str)],
) -> Result<MxmResponse, String> {
    let base = format!("{MXM_API_BASE}{path}");
    let url = reqwest::Url::parse_with_params(&base, params)
        .map_err(|err| format!("URL Musixmatch non valido: {err}"))?;
    let request = ResourceRequest::new(url.to_string(), MXM_SITE_LABEL)
        .with_user_agent(BROWSER_USER_AGENT)
        .with_accept("application/json");
    let (status, body) = web::get_resource(client, &request).await?;
    if status == 401 || status == 403 {
        return Err("Chiave API Musixmatch non valida o non autorizzata.".to_string());
    }
    if !(200..300).contains(&status) {
        return Err(format!("Musixmatch ha risposto con stato HTTP {status}."));
    }
    serde_json::from_slice(&body).map_err(|err| format!("Risposta Musixmatch non valida: {err}"))
}

async fn fetch_official_lyrics(
    client: &Client,
    title: &str,
    artist: &str,
    api_key: &str,
) -> Result<FetchedLyrics, String> {
    let mut search_params: Vec<(&str, &str)> = vec![
        ("apikey", api_key),
        ("format", "json"),
        ("q_track", title.trim()),
        ("q_artist", artist.trim()),
        ("page_size", MXM_PAGE_SIZE),
        ("page", "1"),
        ("s_track_rating", "desc"),
    ];
    if artist.trim().is_empty() {
        search_params.retain(|(name, _)| *name != "q_artist");
    }
    let search_response = get_official_json(client, "track.search", &search_params).await?;
    ensure_mxm_ok(&search_response.message, "la ricerca del brano")?;
    let tracks = parse_tracks(search_response.message)?;
    if tracks.is_empty() {
        return Err(format!(
            "Nessun testo trovato su Musixmatch per \"{} {}\".",
            title.trim(),
            artist.trim()
        )
        .replace("  ", " "));
    }
    let best = pick_best_track(&tracks, title, artist)
        .cloned()
        .ok_or_else(|| "Nessun risultato Musixmatch pertinente.".to_string())?;
    let track_id = best
        .track_id
        .ok_or_else(|| "Risultato Musixmatch senza identificativo.".to_string())?;
    let track_id_text = track_id.to_string();
    let lyrics_response = get_official_json(
        client,
        "track.lyrics.get",
        &[
            ("apikey", api_key),
            ("format", "json"),
            ("track_id", track_id_text.as_str()),
        ],
    )
    .await?;
    ensure_mxm_ok(&lyrics_response.message, "il download del testo")?;
    build_result(&best, lyrics_response.message)
}

/// Fetch lyrics from Musixmatch. When an API key is configured the official
/// API is tried first; otherwise (or if it fails) the signed public web API
/// used by musixmatch.com is tried.
pub async fn fetch_musixmatch_lyrics(
    client: &Client,
    title: &str,
    artist: &str,
    api_key: &str,
) -> Result<FetchedLyrics, String> {
    let title = title.trim();
    let artist = artist.trim();
    if title.is_empty() && artist.is_empty() {
        return Err("Titolo e artista sono vuoti: impossibile cercare su Musixmatch.".to_string());
    }

    let api_key = api_key.trim();
    if !api_key.is_empty() {
        match fetch_official_lyrics(client, title, artist, api_key).await {
            Ok(result) => return Ok(result),
            Err(official_error) => match fetch_web_lyrics(client, title, artist).await {
                Ok(result) => return Ok(result),
                Err(web_error) => {
                    return Err(format!(
                        "{official_error} (tentativo con il sito pubblico non riuscito: {web_error})"
                    ));
                }
            },
        }
    }

    fetch_web_lyrics(client, title, artist).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_sha256_matches_rfc4231_vector() {
        let mac = hmac_sha256(&[0x0b; 20], b"Hi There");
        let hex = mac
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        assert_eq!(
            hex,
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
        );
    }

    #[test]
    fn hmac_sha256_handles_keys_longer_than_block_size() {
        let key = vec![0xaa; 131];
        let mac = hmac_sha256(
            &key,
            b"Test Using Larger Than Block-Size Key - Hash Key First",
        );
        let hex = mac
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        assert_eq!(
            hex,
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
        );
    }

    #[test]
    fn formats_utc_dates_for_the_signature() {
        assert_eq!(format_utc_date(0), "19700101");
        assert_eq!(format_utc_date(1_700_000_000), "20231114");
        assert_eq!(format_utc_date(1_797_811_200), "20261221");
    }

    #[test]
    fn builds_signed_urls_matching_the_web_client() {
        let params = vec![
            ("app_id", "mxm-com-v1.0".to_string()),
            ("format", "json".to_string()),
            ("q_track", "Don't Stop Me Now".to_string()),
            ("q_artist", "Queen".to_string()),
            ("page_size", "10".to_string()),
            ("page", "1".to_string()),
            ("s_track_rating", "desc".to_string()),
            ("usertoken", "abc123".to_string()),
        ];
        let url = build_signed_url("track.search", &params, "20261221").unwrap();
        assert_eq!(
            url,
            "https://www.musixmatch.com/ws/1.1/track.search?app_id=mxm-com-v1.0&format=json&q_track=Don%27t+Stop+Me+Now&q_artist=Queen&page_size=10&page=1&s_track_rating=desc&usertoken=abc123&signature=Blv4AGi0u9VD2Ei9mCQaGqwFF6S4gMq2%2FXTlWlcT4%2FY%3D&signature_protocol=sha256"
        );
    }

    #[test]
    fn parses_search_results_and_picks_the_real_artist() {
        let response: MxmResponse = serde_json::from_str(
            r#"{
                "message": {
                    "header": {"status_code": 200},
                    "body": {
                        "track_list": [
                            {"track": {"track_id": 1, "track_name": "Someone Like You", "artist_name": "Hello Adele Tribute", "has_lyrics": 1, "restricted": 0, "instrumental": 0}},
                            {"track": {"track_id": 2, "track_name": "Someone Like You", "artist_name": "Tonight i'm Adele", "has_lyrics": 1, "restricted": 0, "instrumental": 0}},
                            {"track": {"track_id": 3, "track_name": "Someone Like You", "artist_name": "Adele", "has_lyrics": 1, "restricted": 0, "instrumental": 0, "track_share_url": "https://www.musixmatch.com/lyrics/Adele/Someone-Like-You?utm_source=api"}}
                        ]
                    }
                }
            }"#,
        )
        .unwrap();
        assert_eq!(response.message.header.status_code, 200);
        let tracks = parse_tracks(response.message).unwrap();
        let best = pick_best_track(&tracks, "Someone Like You", "Adele").unwrap();
        assert_eq!(best.track_id, Some(3));
        assert_eq!(
            clean_share_url(best.track_share_url.as_deref()),
            "https://www.musixmatch.com/lyrics/Adele/Someone-Like-You"
        );
    }

    #[test]
    fn parses_lyrics_and_rejects_restricted_or_empty_ones() {
        let track = MxmTrack {
            track_id: Some(1),
            track_name: "Song".into(),
            artist_name: "Artist".into(),
            album_name: None,
            has_lyrics: Some(1),
            restricted: Some(0),
            instrumental: Some(0),
            track_share_url: Some("https://www.musixmatch.com/lyrics/Artist/Song?x=1".into()),
        };
        let message: MxmMessage = serde_json::from_str(
            r#"{"header":{"status_code":200},"body":{"lyrics":{"lyrics_body":"  First line\r\nSecond line  ","restricted":0,"instrumental":0}}}"#,
        )
        .unwrap();
        let result = build_result(&track, message).unwrap();
        assert_eq!(result.lyrics, "First line\nSecond line");
        assert_eq!(result.url, "https://www.musixmatch.com/lyrics/Artist/Song");

        let restricted: MxmMessage = serde_json::from_str(
            r#"{"header":{"status_code":200},"body":{"lyrics":{"lyrics_body":"Secret","restricted":1,"instrumental":0}}}"#,
        )
        .unwrap();
        assert!(build_result(&track, restricted).is_err());

        let protected: MxmMessage = serde_json::from_str(
            r#"{"header":{"status_code":200},"body":{"lyrics":{"lyrics_body":"******* This Lyrics are Protected Copyright *******","restricted":0,"instrumental":0}}}"#,
        )
        .unwrap();
        assert!(build_result(&track, protected).is_err());
    }

    #[test]
    fn reports_non_success_musixmatch_status_codes() {
        let message: MxmMessage =
            serde_json::from_str(r#"{"header":{"status_code":401,"hint":"upgrade"}}"#).unwrap();
        let error = ensure_mxm_ok(&message, "la ricerca").unwrap_err();
        assert!(error.contains("401"));
        assert!(error.contains("upgrade"));
    }
}

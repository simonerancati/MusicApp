use crate::models::MetadataTrack;
use futures::stream::{self, StreamExt};
use reqwest::Client;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::collections::HashMap;
use std::time::Duration;

const API_BASE: &str = "https://api.deezer.com";
const SEARCH_URL: &str = "https://api.deezer.com/search";
const USER_AGENT: &str = "MusicApp/0.1 (Tauri)";
const MAX_ENRICHED_RESULTS: usize = 12;
const DETAIL_CONCURRENCY: usize = 4;

#[derive(Debug, Deserialize)]
struct SearchResponse {
    #[serde(default)]
    data: Vec<SearchTrack>,
}

#[derive(Debug, Clone, Deserialize)]
struct SearchTrack {
    #[serde(default)]
    id: Option<u64>,
    #[serde(default)]
    title: String,
    #[serde(default)]
    isrc: Option<String>,
    #[serde(default)]
    link: Option<String>,
    #[serde(default)]
    duration: Option<u64>,
    #[serde(default)]
    explicit_lyrics: Option<bool>,
    #[serde(default)]
    preview: Option<String>,
    #[serde(default)]
    artist: Option<NamedEntity>,
    #[serde(default)]
    album: Option<SearchAlbum>,
}

#[derive(Debug, Clone, Deserialize)]
struct NamedEntity {
    #[serde(default)]
    name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct SearchAlbum {
    #[serde(default)]
    id: Option<u64>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    link: Option<String>,
    #[serde(default)]
    cover_xl: Option<String>,
    #[serde(default)]
    cover_big: Option<String>,
    #[serde(default)]
    release_date: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TrackDetail {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    isrc: Option<String>,
    #[serde(default)]
    link: Option<String>,
    #[serde(default)]
    duration: Option<u64>,
    #[serde(default)]
    track_position: Option<u32>,
    #[serde(default)]
    disk_number: Option<u32>,
    #[serde(default)]
    release_date: Option<String>,
    #[serde(default)]
    explicit_lyrics: Option<bool>,
    #[serde(default)]
    preview: Option<String>,
    #[serde(default)]
    artist: Option<NamedEntity>,
    #[serde(default)]
    album: Option<SearchAlbum>,
}

#[derive(Debug, Deserialize)]
struct AlbumDetail {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    release_date: Option<String>,
    #[serde(default)]
    nb_tracks: Option<u32>,
    #[serde(default)]
    artist: Option<NamedEntity>,
    #[serde(default)]
    genres: Option<GenreList>,
    #[serde(default)]
    cover_xl: Option<String>,
    #[serde(default)]
    cover_big: Option<String>,
    #[serde(default)]
    link: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GenreList {
    #[serde(default)]
    data: Vec<Genre>,
}

#[derive(Debug, Deserialize)]
struct Genre {
    #[serde(default)]
    name: String,
}

fn trimmed(value: Option<String>) -> Option<String> {
    value
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

fn year_from_date(date: Option<&str>) -> Option<String> {
    let date = date?.trim();
    let year: String = date.chars().take(4).collect();
    (year.len() == 4 && year.chars().all(|c| c.is_ascii_digit())).then_some(year)
}

fn explicit_value(explicit: Option<bool>) -> Option<String> {
    explicit.map(|value| {
        if value {
            "explicit".to_string()
        } else {
            "notExplicit".to_string()
        }
    })
}

async fn get_json<T: DeserializeOwned>(client: &Client, url: reqwest::Url) -> Result<T, String> {
    let response = client
        .get(url)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|err| format!("Impossibile contattare Deezer: {err}"))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!("Deezer ha risposto con stato HTTP {status}."));
    }

    let body = response
        .text()
        .await
        .map_err(|err| format!("Impossibile leggere la risposta Deezer: {err}"))?;
    let value: Value =
        serde_json::from_str(&body).map_err(|err| format!("Risposta Deezer non valida: {err}"))?;
    if let Some(error) = value.get("error") {
        let message = error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("errore restituito dall'API");
        return Err(format!("Deezer: {message}"));
    }
    serde_json::from_value(value).map_err(|err| format!("Risposta Deezer non valida: {err}"))
}

fn base_track(raw: SearchTrack) -> Option<MetadataTrack> {
    let title = raw.title.trim().to_string();
    let artist = trimmed(raw.artist.and_then(|artist| artist.name))?;
    if title.is_empty() {
        return None;
    }

    let album = raw.album?;
    let album_title = trimmed(album.title).unwrap_or_default();
    let artwork_url = trimmed(album.cover_xl).or_else(|| trimmed(album.cover_big))?;
    let release_date = trimmed(album.release_date);
    let year = year_from_date(release_date.as_deref());

    Some(MetadataTrack {
        track_id: raw.id,
        collection_id: album.id,
        title,
        artist,
        album: album_title,
        album_artist: None,
        track_number: None,
        track_total: None,
        disc_number: None,
        disc_total: None,
        release_date,
        year,
        genre: None,
        isrc: trimmed(raw.isrc),
        explicit: explicit_value(raw.explicit_lyrics),
        artwork_url,
        track_view_url: trimmed(raw.link),
        collection_view_url: trimmed(album.link),
        preview_url: trimmed(raw.preview),
        track_time_ms: raw.duration.map(|seconds| seconds.saturating_mul(1000)),
        country: None,
    })
}

fn apply_details(
    track: &mut MetadataTrack,
    detail: Option<&TrackDetail>,
    album: Option<&AlbumDetail>,
) {
    if let Some(detail) = detail {
        if let Some(title) = trimmed(detail.title.clone()) {
            track.title = title;
        }
        if let Some(artist) = trimmed(detail.artist.as_ref().and_then(|value| value.name.clone())) {
            track.artist = artist;
        }
        if let Some(isrc) = trimmed(detail.isrc.clone()) {
            track.isrc = Some(isrc);
        }
        if let Some(link) = trimmed(detail.link.clone()) {
            track.track_view_url = Some(link);
        }
        if let Some(duration) = detail.duration {
            track.track_time_ms = Some(duration.saturating_mul(1000));
        }
        if let Some(position) = detail.track_position {
            track.track_number = Some(position);
        }
        if let Some(disc) = detail.disk_number {
            track.disc_number = Some(disc);
        }
        if let Some(explicit) = explicit_value(detail.explicit_lyrics) {
            track.explicit = Some(explicit);
        }
        if let Some(preview) = trimmed(detail.preview.clone()) {
            track.preview_url = Some(preview);
        }
        if let Some(date) = trimmed(detail.release_date.clone()) {
            track.year = year_from_date(Some(&date));
            track.release_date = Some(date);
        }
        if let Some(nested_album) = detail.album.as_ref() {
            if track.album.is_empty() {
                if let Some(title) = trimmed(nested_album.title.clone()) {
                    track.album = title;
                }
            }
            if track.artwork_url.is_empty() {
                if let Some(cover) = trimmed(nested_album.cover_xl.clone())
                    .or_else(|| trimmed(nested_album.cover_big.clone()))
                {
                    track.artwork_url = cover;
                }
            }
            if track.release_date.is_none() {
                if let Some(date) = trimmed(nested_album.release_date.clone()) {
                    track.year = year_from_date(Some(&date));
                    track.release_date = Some(date);
                }
            }
        }
    }

    if let Some(album) = album {
        if let Some(album_title) = trimmed(album.title.clone()) {
            if track.album.is_empty() {
                track.album = album_title;
            }
        }
        if let Some(album_artist) =
            trimmed(album.artist.as_ref().and_then(|value| value.name.clone()))
        {
            track.album_artist = Some(album_artist);
        }
        if let Some(total) = album.nb_tracks {
            track.track_total = Some(total);
        }
        if track.release_date.is_none() {
            if let Some(date) = trimmed(album.release_date.clone()) {
                track.year = year_from_date(Some(&date));
                track.release_date = Some(date);
            }
        }
        if let Some(genre) = album
            .genres
            .as_ref()
            .and_then(|genres| genres.data.first())
            .map(|genre| genre.name.trim())
            .filter(|name| !name.is_empty())
        {
            track.genre = Some(genre.to_string());
        }
        if let Some(cover) =
            trimmed(album.cover_xl.clone()).or_else(|| trimmed(album.cover_big.clone()))
        {
            track.artwork_url = cover;
        }
        if let Some(link) = trimmed(album.link.clone()) {
            track.collection_view_url = Some(link);
        }
    }
}

async fn fetch_track_detail(client: &Client, id: u64) -> Result<TrackDetail, String> {
    let url = reqwest::Url::parse(&format!("{API_BASE}/track/{id}"))
        .map_err(|err| format!("URL Deezer non valido: {err}"))?;
    get_json(client, url).await
}

async fn fetch_album_detail(client: &Client, id: u64) -> Result<AlbumDetail, String> {
    let url = reqwest::Url::parse(&format!("{API_BASE}/album/{id}"))
        .map_err(|err| format!("URL Deezer non valido: {err}"))?;
    get_json(client, url).await
}

/// Search Deezer's public API for songs matching `query`.
///
/// Deezer returns track positions, disc numbers, genres and album artists only
/// in detail endpoints, so the first results are enriched with `/track/{id}`
/// and `/album/{id}` calls. Detail failures are tolerated: the base search
/// result is still returned.
pub async fn search_deezer(
    client: &Client,
    query: &str,
    limit: u32,
) -> Result<Vec<MetadataTrack>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Err("Inserisci un titolo o un artista da cercare.".to_string());
    }
    let limit = limit.clamp(1, 50);
    let url =
        reqwest::Url::parse_with_params(SEARCH_URL, &[("q", query), ("limit", &limit.to_string())])
            .map_err(|err| format!("URL Deezer non valido: {err}"))?;

    let payload: SearchResponse = get_json(client, url).await?;
    let mut tracks: Vec<MetadataTrack> = payload.data.into_iter().filter_map(base_track).collect();

    let enrich_count = tracks.len().min(MAX_ENRICHED_RESULTS);
    if enrich_count == 0 {
        return Ok(tracks);
    }

    let mut album_ids: Vec<u64> = Vec::new();
    for track in tracks.iter().take(enrich_count) {
        if let Some(id) = track.collection_id {
            if !album_ids.contains(&id) {
                album_ids.push(id);
            }
        }
    }

    let album_details: HashMap<u64, AlbumDetail> = stream::iter(album_ids)
        .map(|id| async move { (id, fetch_album_detail(client, id).await.ok()) })
        .buffer_unordered(DETAIL_CONCURRENCY)
        .filter_map(|(id, detail)| async move { detail.map(|detail| (id, detail)) })
        .collect()
        .await;

    let track_ids: Vec<u64> = tracks
        .iter()
        .take(enrich_count)
        .filter_map(|track| track.track_id)
        .collect();
    let track_details: HashMap<u64, TrackDetail> = stream::iter(track_ids)
        .map(|id| async move { (id, fetch_track_detail(client, id).await.ok()) })
        .buffer_unordered(DETAIL_CONCURRENCY)
        .filter_map(|(id, detail)| async move { detail.map(|detail| (id, detail)) })
        .collect()
        .await;

    for track in tracks.iter_mut().take(enrich_count) {
        let detail = track.track_id.and_then(|id| track_details.get(&id));
        let album = track.collection_id.and_then(|id| album_details.get(&id));
        apply_details(track, detail, album);
    }

    Ok(tracks)
}

/// Rewrite a Deezer CDN cover URL to the requested square size.
///
/// Deezer cover URLs look like
/// `https://cdn-images.dzcdn.net/images/cover/<hash>/1000x1000-000000-80-0-0.jpg`.
/// The CDN accepts sizes up to 1800px (larger values answer HTTP 403).
pub fn artwork_url_for(url: &str, size: u32) -> String {
    let size = size.clamp(64, 1800);
    let Some((head, segment)) = url.rsplit_once('/') else {
        return url.to_string();
    };
    let Some(dash) = segment.find('-') else {
        return url.to_string();
    };
    let (dimensions, suffix) = segment.split_at(dash);
    let Some((width, height)) = dimensions.split_once('x') else {
        return url.to_string();
    };
    if width.is_empty()
        || height.is_empty()
        || !width.chars().all(|c| c.is_ascii_digit())
        || !height.chars().all(|c| c.is_ascii_digit())
        || !suffix.contains('.')
    {
        return url.to_string();
    }
    format!("{head}/{size}x{size}{suffix}")
}

#[allow(dead_code)]
pub fn max_timeout() -> Duration {
    Duration::from_secs(35)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_search_result_with_base_metadata() {
        let raw: SearchTrack = serde_json::from_value(serde_json::json!({
            "id": 4091937401u64,
            "title": "Bohemian Rhapsody",
            "isrc": "GBUM71029604",
            "link": "https://www.deezer.com/track/4091937401",
            "duration": 354,
            "explicit_lyrics": false,
            "preview": "https://example.test/preview.mp3",
            "artist": { "id": 412, "name": "Queen" },
            "album": {
                "id": 1007321681u64,
                "title": "A Night At The Opera",
                "link": "https://www.deezer.com/album/1007321681",
                "cover_xl": "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg"
            }
        }))
        .unwrap();

        let track = base_track(raw).expect("track");
        assert_eq!(track.title, "Bohemian Rhapsody");
        assert_eq!(track.artist, "Queen");
        assert_eq!(track.album, "A Night At The Opera");
        assert_eq!(track.track_id, Some(4091937401));
        assert_eq!(track.collection_id, Some(1007321681));
        assert_eq!(track.track_time_ms, Some(354_000));
        assert_eq!(track.explicit.as_deref(), Some("notExplicit"));
        assert_eq!(track.isrc.as_deref(), Some("GBUM71029604"));
        assert!(track.artwork_url.contains("1000x1000"));
    }

    #[test]
    fn applies_track_and_album_details() {
        let raw: SearchTrack = serde_json::from_value(serde_json::json!({
            "id": 1u64,
            "title": "Bohemian Rhapsody",
            "explicit_lyrics": false,
            "artist": { "name": "Queen" },
            "album": {
                "id": 10u64,
                "title": "A Night At The Opera",
                "cover_xl": "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg"
            }
        }))
        .unwrap();
        let mut track = base_track(raw).unwrap();

        let detail: TrackDetail = serde_json::from_value(serde_json::json!({
            "title": "Bohemian Rhapsody",
            "track_position": 11,
            "disk_number": 1,
            "release_date": "1975-11-21",
            "explicit_lyrics": true,
            "duration": 355
        }))
        .unwrap();
        let album: AlbumDetail = serde_json::from_value(serde_json::json!({
            "title": "A Night At The Opera",
            "release_date": "1975-11-21",
            "nb_tracks": 12,
            "artist": { "name": "Queen" },
            "genres": { "data": [{ "name": "Rock" }] }
        }))
        .unwrap();

        apply_details(&mut track, Some(&detail), Some(&album));
        assert_eq!(track.track_number, Some(11));
        assert_eq!(track.disc_number, Some(1));
        assert_eq!(track.track_total, Some(12));
        assert_eq!(track.year.as_deref(), Some("1975"));
        assert_eq!(track.release_date.as_deref(), Some("1975-11-21"));
        assert_eq!(track.genre.as_deref(), Some("Rock"));
        assert_eq!(track.album_artist.as_deref(), Some("Queen"));
        assert_eq!(track.explicit.as_deref(), Some("explicit"));
        assert_eq!(track.track_time_ms, Some(355_000));
    }

    #[test]
    fn rewrites_deezer_cover_urls_and_clamps_size() {
        let input = "https://cdn-images.dzcdn.net/images/cover/5718f7c81c27e0b2417e2a4c45224f8a/1000x1000-000000-80-0-0.jpg";
        assert_eq!(
            artwork_url_for(input, 1500),
            "https://cdn-images.dzcdn.net/images/cover/5718f7c81c27e0b2417e2a4c45224f8a/1500x1500-000000-80-0-0.jpg"
        );
        assert_eq!(
            artwork_url_for(input, 3000),
            "https://cdn-images.dzcdn.net/images/cover/5718f7c81c27e0b2417e2a4c45224f8a/1800x1800-000000-80-0-0.jpg"
        );
        assert_eq!(
            artwork_url_for("https://example.com/cover.jpg", 1500),
            "https://example.com/cover.jpg"
        );
    }

    #[test]
    fn skips_incomplete_results() {
        let raw: SearchTrack = serde_json::from_value(serde_json::json!({
            "id": 1u64,
            "title": "No cover",
            "artist": { "name": "Artist" },
            "album": { "id": 2u64, "title": "Album" }
        }))
        .unwrap();
        assert!(base_track(raw).is_none());
    }
}

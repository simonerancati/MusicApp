use crate::models::MetadataTrack;
use reqwest::Client;
use serde::Deserialize;

const ITUNES_SEARCH_URL: &str = "https://itunes.apple.com/search";
const USER_AGENT: &str = "MusicApp/0.1 (Tauri)";

#[derive(Debug, Deserialize)]
struct SearchResponse {
    #[serde(default)]
    results: Vec<RawTrack>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTrack {
    wrapper_type: Option<String>,
    kind: Option<String>,
    track_id: Option<u64>,
    collection_id: Option<u64>,
    track_name: Option<String>,
    artist_name: Option<String>,
    collection_name: Option<String>,
    collection_artist_name: Option<String>,
    track_number: Option<u32>,
    track_count: Option<u32>,
    disc_number: Option<u32>,
    disc_count: Option<u32>,
    release_date: Option<String>,
    primary_genre_name: Option<String>,
    isrc: Option<String>,
    track_explicitness: Option<String>,
    #[serde(rename = "artworkUrl100")]
    artwork_url100: Option<String>,
    track_view_url: Option<String>,
    collection_view_url: Option<String>,
    preview_url: Option<String>,
    track_time_millis: Option<u64>,
    country: Option<String>,
}

impl RawTrack {
    fn into_track(self) -> Option<MetadataTrack> {
        let wrapper_type = self.wrapper_type.as_deref();
        if wrapper_type.is_some_and(|kind| kind != "track") {
            return None;
        }
        let kind = self.kind.as_deref();
        if kind.is_some_and(|kind| kind != "song") {
            return None;
        }

        let title = self.track_name?.trim().to_string();
        let artist = self.artist_name?.trim().to_string();
        if title.is_empty() || artist.is_empty() {
            return None;
        }

        let album = self.collection_name.unwrap_or_default().trim().to_string();
        let artwork_url = self.artwork_url100?;
        if artwork_url.is_empty() {
            return None;
        }

        let release_date = self
            .release_date
            .map(|date| date.trim().to_string())
            .filter(|date| !date.is_empty());
        let year = release_date.as_ref().and_then(|date| {
            let candidate: String = date.chars().take(4).collect();
            candidate
                .chars()
                .all(|c| c.is_ascii_digit())
                .then_some(candidate)
        });

        Some(MetadataTrack {
            track_id: self.track_id,
            collection_id: self.collection_id,
            title,
            artist,
            album,
            album_artist: self
                .collection_artist_name
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty()),
            track_number: self.track_number,
            track_total: self.track_count,
            disc_number: self.disc_number,
            disc_total: self.disc_count,
            release_date,
            year,
            genre: self
                .primary_genre_name
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty()),
            isrc: self
                .isrc
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty()),
            explicit: self
                .track_explicitness
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty()),
            artwork_url,
            track_view_url: self.track_view_url,
            collection_view_url: self.collection_view_url,
            preview_url: self.preview_url,
            track_time_ms: self.track_time_millis,
            country: self.country,
        })
    }
}

/// Ask the public iTunes Search API for songs matching `query`.
pub async fn search_apple_music(
    client: &Client,
    query: &str,
    country: &str,
    limit: u32,
) -> Result<Vec<MetadataTrack>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Err("Inserisci un titolo o un artista da cercare.".to_string());
    }

    let country = country.trim().to_ascii_uppercase();
    let country = if country.len() == 2 {
        country
    } else {
        "IT".to_string()
    };
    let limit = limit.clamp(1, 50);

    let response = client
        .get(ITUNES_SEARCH_URL)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .query(&[
            ("term", query),
            ("entity", "song"),
            ("country", country.as_str()),
            ("limit", &limit.to_string()),
            ("media", "music"),
        ])
        .send()
        .await
        .map_err(|err| format!("Impossibile contattare Apple Music / iTunes: {err}"))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "Apple Music / iTunes ha risposto con stato HTTP {status}."
        ));
    }

    let payload: SearchResponse = response
        .json()
        .await
        .map_err(|err| format!("Risposta Apple Music / iTunes non valida: {err}"))?;

    Ok(payload
        .results
        .into_iter()
        .filter_map(RawTrack::into_track)
        .collect())
}

/// Rewrite an Apple artwork URL so that it asks for an exact square `size`×`size`
/// image using Apple's `bb` (bounding box) syntax, e.g. `1500x1500bb.jpg`.
pub fn artwork_url_for(url: &str, size: u32) -> String {
    let size = size.max(1);
    let Some(slash) = url.rfind('/') else {
        return url.to_string();
    };
    let (head, segment) = url.split_at(slash + 1);
    let Some(dot) = segment.rfind('.') else {
        return url.to_string();
    };
    let (stem, extension) = segment.split_at(dot);
    let extension = &extension[1..];
    let Some(bb_pos) = stem.find("bb") else {
        return url.to_string();
    };
    let dimensions = &stem[..bb_pos];
    let Some((width, height)) = dimensions.split_once('x') else {
        return url.to_string();
    };
    if width.is_empty()
        || height.is_empty()
        || !width.chars().all(|c| c.is_ascii_digit())
        || !height.chars().all(|c| c.is_ascii_digit())
    {
        return url.to_string();
    }

    format!("{head}{size}x{size}bb.{extension}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrites_itunes_artwork_to_requested_square() {
        let input =
            "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/15/c7/55/cover.jpg/100x100bb.jpg";
        assert_eq!(
            artwork_url_for(input, 1500),
            "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/15/c7/55/cover.jpg/1500x1500bb.jpg"
        );
    }

    #[test]
    fn leaves_unknown_artwork_url_unchanged() {
        let input = "https://example.com/cover.jpg";
        assert_eq!(artwork_url_for(input, 1500), input);
    }

    #[test]
    fn converts_raw_itunes_track() {
        let raw: RawTrack = serde_json::from_value(serde_json::json!({
            "wrapperType": "track",
            "kind": "song",
            "trackId": 42,
            "collectionId": 7,
            "trackName": "Bohemian Rhapsody",
            "artistName": "Queen",
            "collectionName": "A Night at the Opera",
            "trackNumber": 11,
            "trackCount": 12,
            "discNumber": 1,
            "discCount": 1,
            "releaseDate": "1975-11-21T12:00:00Z",
            "primaryGenreName": "Rock",
            "isrc": "GBUM71029604",
            "trackExplicitness": "notExplicit",
            "artworkUrl100": "https://example.com/100x100bb.jpg"
        }))
        .unwrap();

        let track = raw.into_track().expect("track should parse");
        assert_eq!(track.title, "Bohemian Rhapsody");
        assert_eq!(track.artist, "Queen");
        assert_eq!(track.album, "A Night at the Opera");
        assert_eq!(track.year.as_deref(), Some("1975"));
        assert_eq!(track.track_number, Some(11));
        assert_eq!(track.track_total, Some(12));
        assert_eq!(track.isrc.as_deref(), Some("GBUM71029604"));
    }

    #[test]
    fn skips_non_song_results() {
        let raw: RawTrack = serde_json::from_value(serde_json::json!({
            "wrapperType": "collection",
            "kind": "album",
            "collectionName": "Album",
            "artistName": "Artist",
            "artworkUrl100": "https://example.com/100x100bb.jpg"
        }))
        .unwrap();
        assert!(raw.into_track().is_none());
    }
}

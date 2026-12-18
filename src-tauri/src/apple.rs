use crate::models::MetadataTrack;
use reqwest::Client;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use std::collections::HashSet;

const ITUNES_SEARCH_URL: &str = "https://itunes.apple.com/search";
const ITUNES_LOOKUP_URL: &str = "https://itunes.apple.com/lookup";
const USER_AGENT: &str = "MusicApp/0.1 (Tauri)";
const DEFAULT_COUNTRY: &str = "IT";
/// Last-resort store used when the selected store returns nothing at all.
const FALLBACK_STORE: &str = "US";
const ARTIST_LOOKUP_LIMIT: u32 = 200;
const ARTIST_SEARCH_LIMIT: u32 = 10;
const MAX_SUFFIX_WORDS: usize = 4;

#[derive(Debug, Deserialize)]
struct SearchResponse {
    #[serde(default)]
    results: Vec<RawTrack>,
}

#[derive(Debug, Deserialize)]
struct ArtistSearchResponse {
    #[serde(default)]
    results: Vec<RawArtist>,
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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawArtist {
    wrapper_type: Option<String>,
    artist_id: Option<u64>,
    artist_name: Option<String>,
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

/// Title + artist pair used to recognise the wanted song among fallback
/// results (lookup songs, title-only searches).
#[derive(Debug, Clone, PartialEq, Eq)]
struct SearchHint {
    title: String,
    artist: String,
}

struct StoreSearchResult {
    tracks: Vec<MetadataTrack>,
    /// True when at least one result is known to match the wanted song.
    relevant_found: bool,
}

fn normalize_country(country: &str) -> String {
    let country = country.trim().to_ascii_uppercase();
    if country.len() == 2 {
        country
    } else {
        DEFAULT_COUNTRY.to_string()
    }
}

fn fold_accent(c: char) -> char {
    match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' => 'a',
        'ç' | 'ć' | 'č' => 'c',
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ė' | 'ę' | 'ě' => 'e',
        'ì' | 'í' | 'î' | 'ï' | 'ī' | 'į' => 'i',
        'ñ' | 'ń' | 'ň' => 'n',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' | 'ő' => 'o',
        'ù' | 'ú' | 'û' | 'ü' | 'ū' | 'ů' | 'ű' => 'u',
        'ý' | 'ÿ' => 'y',
        'ł' => 'l',
        'ś' | 'š' | 'ş' => 's',
        'ž' | 'ź' | 'ż' => 'z',
        'ğ' => 'g',
        'ı' => 'i',
        'ß' => 's',
        _ => c,
    }
}

/// Lowercase ASCII-ish match key, mirroring `normalizeForMatch` on the frontend.
fn normalize_for_match(value: &str) -> String {
    let mut result = String::new();
    let mut pending_space = false;
    for c in value.chars().flat_map(char::to_lowercase) {
        let c = fold_accent(c);
        if c.is_alphanumeric() {
            if pending_space && !result.is_empty() {
                result.push(' ');
            }
            result.push(c);
            pending_space = false;
        } else {
            pending_space = true;
        }
    }
    result
}

fn strip_leading_the(value: &str) -> String {
    value.strip_prefix("the ").unwrap_or(value).to_string()
}

fn remove_brackets(title: &str) -> String {
    let mut result = String::new();
    let mut chars = title.chars();
    while let Some(c) = chars.next() {
        if matches!(c, '(' | '[' | '{') {
            let closing = match c {
                '(' => ')',
                '[' => ']',
                _ => '}',
            };
            for inner in chars.by_ref() {
                if inner == closing {
                    break;
                }
            }
            result.push(' ');
        } else {
            result.push(c);
        }
    }
    result
}

fn strip_title_suffixes(title: &str) -> String {
    let lower = remove_brackets(title).to_lowercase();
    let qualifiers = [
        "remaster",
        "live",
        "version",
        "mix",
        "edit",
        "deluxe",
        "mono",
        "stereo",
        "anniversary",
        "bonus",
    ];
    let mut search_from = 0;
    while let Some(relative) = lower[search_from..].find(" - ") {
        let position = search_from + relative;
        let tail = &lower[position + 3..];
        if qualifiers.iter().any(|qualifier| tail.contains(qualifier)) {
            return lower[..position].to_string();
        }
        search_from = position + 3;
    }
    lower
}

/// Normalize a song title for matching, dropping bracketed/suffixed qualifiers.
fn base_title_for_match(title: &str) -> String {
    normalize_for_match(&strip_title_suffixes(title))
}

const TITLE_QUALIFIERS: [&str; 18] = [
    "live",
    "instrumental",
    "karaoke",
    "acoustic",
    "remix",
    "remixed",
    "reprise",
    "a cappella",
    "acapella",
    "muppets",
    "cover",
    "demo",
    "edit",
    "version",
    "mix",
    "session",
    "rehearsal",
    "commentary",
];

fn qualifiers_in(title: &str) -> HashSet<&'static str> {
    let lower = title.to_lowercase();
    let words: HashSet<&str> = lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    TITLE_QUALIFIERS
        .iter()
        .copied()
        .filter(|qualifier| {
            let qualifier = *qualifier;
            if qualifier.contains(' ') {
                lower.contains(qualifier)
            } else {
                words.contains(qualifier)
            }
        })
        .collect()
}

fn artist_matches(track: &MetadataTrack, wanted_artist: &str) -> bool {
    let wanted = strip_leading_the(&normalize_for_match(wanted_artist));
    if wanted.is_empty() {
        return true;
    }
    let mut candidates = vec![strip_leading_the(&normalize_for_match(&track.artist))];
    if let Some(album_artist) = &track.album_artist {
        candidates.push(strip_leading_the(&normalize_for_match(album_artist)));
    }
    candidates
        .into_iter()
        .filter(|candidate| !candidate.is_empty())
        .any(|candidate| {
            candidate == wanted
                || candidate.contains(wanted.as_str())
                || (candidate.len() >= 2 && wanted.contains(candidate.as_str()))
        })
}

fn is_relevant_track(track: &MetadataTrack, hint: &SearchHint) -> bool {
    let wanted_title = base_title_for_match(&hint.title);
    if wanted_title.is_empty() {
        return false;
    }
    if base_title_for_match(&track.title) != wanted_title {
        return false;
    }

    let wanted_qualifiers = qualifiers_in(&hint.title);
    for qualifier in qualifiers_in(&track.title) {
        if !wanted_qualifiers.contains(qualifier) {
            return false;
        }
    }

    artist_matches(track, &hint.artist)
}

fn hints_from_params(title: Option<&str>, artist: Option<&str>) -> Vec<SearchHint> {
    let title = title.map(str::trim).unwrap_or_default();
    let artist = artist.map(str::trim).unwrap_or_default();
    if title.is_empty() || artist.is_empty() {
        return Vec::new();
    }
    vec![SearchHint {
        title: title.to_string(),
        artist: artist.to_string(),
    }]
}

/// Guess title/artist splits from a free-text query such as
/// "Old Fashioned Maisie Peters" by trying the longest suffixes as artists.
fn suffix_hints(query: &str) -> Vec<SearchHint> {
    let words: Vec<&str> = query.split_whitespace().collect();
    if words.len() < 2 {
        return Vec::new();
    }
    let max_suffix = words.len().saturating_sub(1).min(MAX_SUFFIX_WORDS);
    let mut hints = Vec::new();
    for suffix_len in (1..=max_suffix).rev() {
        let split = words.len() - suffix_len;
        hints.push(SearchHint {
            title: words[..split].join(" "),
            artist: words[split..].join(" "),
        });
    }
    hints
}

fn artist_name_score(wanted: &str, candidate: &str) -> u8 {
    let wanted = strip_leading_the(wanted);
    let candidate = strip_leading_the(candidate);
    let wanted = wanted.as_str();
    let candidate = candidate.as_str();
    if candidate == wanted {
        return 3;
    }
    if candidate.len() >= 3 && (candidate.starts_with(wanted) || wanted.starts_with(candidate)) {
        return 2;
    }
    if (candidate.len() >= 3 && candidate.contains(wanted))
        || (wanted.len() >= 3 && wanted.contains(candidate))
    {
        return 1;
    }
    0
}

async fn fetch_json<T: DeserializeOwned>(
    client: &Client,
    url: &str,
    params: &[(&str, &str)],
) -> Result<T, String> {
    let response = client
        .get(url)
        .header(reqwest::header::USER_AGENT, USER_AGENT)
        .query(params)
        .send()
        .await
        .map_err(|err| format!("Impossibile contattare Apple Music / iTunes: {err}"))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "Apple Music / iTunes ha risposto con stato HTTP {status}."
        ));
    }

    response
        .json()
        .await
        .map_err(|err| format!("Risposta Apple Music / iTunes non valida: {err}"))
}

async fn search_songs(
    client: &Client,
    term: &str,
    country: &str,
    limit: u32,
) -> Result<Vec<MetadataTrack>, String> {
    let limit_text = limit.to_string();
    let payload: SearchResponse = fetch_json(
        client,
        ITUNES_SEARCH_URL,
        &[
            ("term", term),
            ("entity", "song"),
            ("country", country),
            ("limit", limit_text.as_str()),
            ("media", "music"),
        ],
    )
    .await?;
    Ok(payload
        .results
        .into_iter()
        .filter_map(RawTrack::into_track)
        .collect())
}

async fn resolve_artist_id(
    client: &Client,
    artist: &str,
    country: &str,
) -> Result<Option<u64>, String> {
    let wanted = normalize_for_match(artist);
    if wanted.is_empty() {
        return Ok(None);
    }
    let limit = ARTIST_SEARCH_LIMIT.to_string();
    let payload: ArtistSearchResponse = fetch_json(
        client,
        ITUNES_SEARCH_URL,
        &[
            ("term", artist),
            ("entity", "musicArtist"),
            ("country", country),
            ("limit", limit.as_str()),
            ("media", "music"),
        ],
    )
    .await?;

    let mut best: Option<(u8, u64)> = None;
    for raw in payload.results {
        if raw
            .wrapper_type
            .as_deref()
            .is_some_and(|value| value != "artist")
        {
            continue;
        }
        let (Some(artist_id), Some(name)) = (raw.artist_id, raw.artist_name) else {
            continue;
        };
        let score = artist_name_score(&wanted, &normalize_for_match(&name));
        if score > 0 && best.is_none_or(|(best_score, _)| score > best_score) {
            best = Some((score, artist_id));
        }
    }
    Ok(best.map(|(_, id)| id))
}

/// All songs of an artist from `lookup?id=<artistId>&entity=song` (up to 200).
/// The iTunes Search index often misses new or deep album tracks, while the
/// lookup endpoint returns the full discography.
async fn lookup_artist_songs(
    client: &Client,
    artist: &str,
    country: &str,
) -> Result<Vec<MetadataTrack>, String> {
    let Some(artist_id) = resolve_artist_id(client, artist, country).await? else {
        return Ok(Vec::new());
    };
    let id = artist_id.to_string();
    let limit = ARTIST_LOOKUP_LIMIT.to_string();
    let payload: SearchResponse = fetch_json(
        client,
        ITUNES_LOOKUP_URL,
        &[
            ("id", id.as_str()),
            ("entity", "song"),
            ("country", country),
            ("limit", limit.as_str()),
        ],
    )
    .await?;
    Ok(payload
        .results
        .into_iter()
        .filter_map(RawTrack::into_track)
        .collect())
}

/// Fallback for one guessed title/artist pair: first try the artist's full
/// discography via lookup, then (for real metadata hints) a title-only search
/// filtered by artist.
async fn fallback_for_hint(
    client: &Client,
    hint: &SearchHint,
    country: &str,
    limit: u32,
    with_title_search: bool,
) -> Vec<MetadataTrack> {
    let mut found: Vec<MetadataTrack> = lookup_artist_songs(client, &hint.artist, country)
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|track| is_relevant_track(track, hint))
        .collect();
    if found.is_empty() && with_title_search {
        if let Ok(tracks) = search_songs(client, &hint.title, country, limit).await {
            found.extend(
                tracks
                    .into_iter()
                    .filter(|track| is_relevant_track(track, hint)),
            );
        }
    }
    found
}

async fn collect_fallback(
    client: &Client,
    hints: &[SearchHint],
    country: &str,
    limit: u32,
    with_title_search: bool,
) -> Vec<MetadataTrack> {
    for hint in hints {
        let found = fallback_for_hint(client, hint, country, limit, with_title_search).await;
        if !found.is_empty() {
            return found;
        }
    }
    Vec::new()
}

fn dedupe_tracks(tracks: Vec<MetadataTrack>, limit: u32) -> Vec<MetadataTrack> {
    let max = limit.max(1) as usize;
    let mut seen = HashSet::new();
    let mut result = Vec::new();
    for track in tracks {
        let key = match track.track_id {
            Some(id) => format!("id:{id}"),
            None => format!(
                "fallback:{}|{}|{}",
                normalize_for_match(&track.title),
                normalize_for_match(&track.artist),
                normalize_for_match(&track.album)
            ),
        };
        if !seen.insert(key) {
            continue;
        }
        result.push(track);
        if result.len() >= max {
            break;
        }
    }
    result
}

async fn search_store(
    client: &Client,
    query: &str,
    country: &str,
    limit: u32,
    explicit_hints: &[SearchHint],
) -> Result<StoreSearchResult, String> {
    let primary = search_songs(client, query, country, limit).await?;
    if !primary.is_empty()
        && (explicit_hints.is_empty()
            || primary.iter().any(|track| {
                explicit_hints
                    .iter()
                    .any(|hint| is_relevant_track(track, hint))
            }))
    {
        return Ok(StoreSearchResult {
            tracks: primary,
            relevant_found: true,
        });
    }

    if !explicit_hints.is_empty() {
        let matches = collect_fallback(client, explicit_hints, country, limit, true).await;
        if !matches.is_empty() {
            return Ok(StoreSearchResult {
                tracks: matches,
                relevant_found: true,
            });
        }
    } else {
        // Manual free-text query: guess the artist from the trailing words.
        let guesses = suffix_hints(query);
        let matches = collect_fallback(client, &guesses, country, limit, false).await;
        if !matches.is_empty() {
            return Ok(StoreSearchResult {
                tracks: matches,
                relevant_found: true,
            });
        }
    }

    Ok(StoreSearchResult {
        tracks: primary,
        relevant_found: false,
    })
}

/// Ask the public iTunes Search API for songs matching `query`.
///
/// The combined `<title> <artist>` query occasionally returns no results
/// (e.g. new albums or deep cuts). When that happens the search falls back to
/// the artist's discography via `lookup` (plus a title-only search) and, as a
/// last resort, retries in the US store.
pub async fn search_apple_music(
    client: &Client,
    query: &str,
    country: &str,
    limit: u32,
) -> Result<Vec<MetadataTrack>, String> {
    search_apple_music_with_hints(client, query, country, limit, None, None).await
}

pub async fn search_apple_music_with_hints(
    client: &Client,
    query: &str,
    country: &str,
    limit: u32,
    title_hint: Option<&str>,
    artist_hint: Option<&str>,
) -> Result<Vec<MetadataTrack>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Err("Inserisci un titolo o un artista da cercare.".to_string());
    }

    let country = normalize_country(country);
    let limit = limit.clamp(1, 50);
    let explicit_hints = hints_from_params(title_hint, artist_hint);

    let selected = search_store(client, query, &country, limit, &explicit_hints).await?;
    let final_tracks = if selected.relevant_found || country == FALLBACK_STORE {
        selected.tracks
    } else {
        let fallback = search_store(client, query, FALLBACK_STORE, limit, &explicit_hints).await?;
        if fallback.relevant_found {
            fallback.tracks
        } else {
            selected.tracks
        }
    };

    Ok(dedupe_tracks(final_tracks, limit))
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

    fn make_track(title: &str, artist: &str, album: &str) -> MetadataTrack {
        MetadataTrack {
            track_id: Some(1),
            collection_id: Some(2),
            title: title.to_string(),
            artist: artist.to_string(),
            album: album.to_string(),
            album_artist: Some(artist.to_string()),
            track_number: Some(4),
            track_total: Some(15),
            disc_number: Some(1),
            disc_total: Some(1),
            release_date: Some("2026-05-15T00:00:00Z".to_string()),
            year: Some("2026".to_string()),
            genre: Some("Pop".to_string()),
            isrc: None,
            explicit: None,
            artwork_url: "https://example.com/100x100bb.jpg".to_string(),
            track_view_url: None,
            collection_view_url: None,
            preview_url: None,
            track_time_ms: None,
            country: Some("US".to_string()),
        }
    }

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

    #[test]
    fn normalizes_titles_for_fallback_matching() {
        assert_eq!(base_title_for_match("Old Fashioned"), "old fashioned");
        assert_eq!(
            base_title_for_match("Old Fashioned (Live)"),
            "old fashioned"
        );
        assert_eq!(
            base_title_for_match("Old Fashioned - Remastered 2026"),
            "old fashioned"
        );
        assert_eq!(
            base_title_for_match("Café del Mar [Radio Edit]"),
            "cafe del mar"
        );
    }

    #[test]
    fn builds_suffix_hints_from_a_manual_query() {
        let hints = suffix_hints("Old Fashioned Maisie Peters");
        assert_eq!(
            hints[0],
            SearchHint {
                title: "Old".to_string(),
                artist: "Fashioned Maisie Peters".to_string(),
            }
        );
        assert!(
            hints
                .iter()
                .any(|hint| { hint.title == "Old Fashioned" && hint.artist == "Maisie Peters" })
        );
        assert!(suffix_hints("singleword").is_empty());
    }

    #[test]
    fn accepts_hints_only_when_both_parts_exist() {
        assert!(hints_from_params(Some("  "), Some("Maisie Peters")).is_empty());
        assert!(hints_from_params(Some("Old Fashioned"), None).is_empty());
        assert_eq!(
            hints_from_params(Some(" Old Fashioned "), Some(" Maisie Peters ")),
            vec![SearchHint {
                title: "Old Fashioned".to_string(),
                artist: "Maisie Peters".to_string(),
            }]
        );
    }

    #[test]
    fn matches_fallback_results_by_title_and_artist() {
        let hint = SearchHint {
            title: "Old Fashioned".to_string(),
            artist: "Maisie Peters".to_string(),
        };
        let hit = make_track("Old Fashioned", "Maisie Peters", "Florescence");
        assert!(is_relevant_track(&hit, &hint));
        let wrong_artist = make_track(
            "Old Fashioned",
            "Panic! At the Disco",
            "Pray for the Wicked",
        );
        assert!(!is_relevant_track(&wrong_artist, &hint));
        let live = make_track("Old Fashioned (Live)", "Maisie Peters", "Live");
        assert!(!is_relevant_track(&live, &hint));

        let beatles = SearchHint {
            title: "Hey Jude".to_string(),
            artist: "The Beatles".to_string(),
        };
        assert!(is_relevant_track(
            &make_track("Hey Jude", "Beatles", "Past Masters"),
            &beatles
        ));
    }

    #[test]
    fn scores_artist_names_for_lookup_resolution() {
        assert_eq!(artist_name_score("maisie peters", "maisie peters"), 3);
        assert_eq!(artist_name_score("maisie", "maisie peters"), 2);
        assert_eq!(
            artist_name_score("maisie peters", "maisie peters official"),
            2
        );
        assert_eq!(artist_name_score("the weeknd", "weeknd"), 3);
        assert_eq!(artist_name_score("beatles", "the beatles"), 3);
        assert_eq!(artist_name_score("peters", "maisie peters"), 1);
        assert_eq!(artist_name_score("maisie peters", "someone else"), 0);
    }

    #[test]
    fn deduplicates_and_limits_fallback_tracks() {
        let mut first = make_track("Old Fashioned", "Maisie Peters", "Florescence");
        first.track_id = Some(10);
        let mut duplicate = make_track("Old Fashioned", "Maisie Peters", "Florescence");
        duplicate.track_id = Some(10);
        let mut second = make_track("Old Fashioned", "Maisie Peters", "Florescence (Deluxe)");
        second.track_id = Some(11);
        let result = dedupe_tracks(vec![first, duplicate, second], 10);
        assert_eq!(result.len(), 2);
        assert_eq!(result[0].track_id, Some(10));
        assert_eq!(result[1].track_id, Some(11));
        let limited = dedupe_tracks(
            vec![
                make_track("Old Fashioned", "Maisie Peters", "Florescence"),
                {
                    let mut other = make_track("Old Fashioned", "Maisie Peters", "Florescence");
                    other.track_id = Some(9);
                    other
                },
            ],
            1,
        );
        assert_eq!(limited.len(), 1);
    }
}

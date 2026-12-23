use serde::{Deserialize, Serialize};

/// A non-empty tag present in the file that is not shown in the editable
/// metadata fields (for example `compatible_brands`, `major_brand`, `ENCODER`
/// or `TXXX`/standard ID3v2 frames such as `TSSE`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExtraTag {
    pub key: String,
    pub value: String,
}

/// Snapshot of the tags currently stored in a music file.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TagSnapshot {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub track_number: Option<u32>,
    pub track_total: Option<u32>,
    pub disc_number: Option<u32>,
    pub disc_total: Option<u32>,
    pub year: Option<String>,
    pub genre: Option<String>,
    pub composer: Option<String>,
    pub comment: Option<String>,
    pub lyrics: Option<String>,
    pub isrc: Option<String>,
    pub has_artwork: bool,
    pub artwork_mime: Option<String>,
    pub artwork_bytes: Option<u32>,
    /// Other non-empty tags stored in the file outside the displayed fields.
    #[serde(default)]
    pub extra_tags: Vec<ExtraTag>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackFileInfo {
    pub path: String,
    pub file_name: String,
    pub extension: String,
    pub size_bytes: u64,
    pub tags: TagSnapshot,
    pub error: Option<String>,
}

/// A song candidate returned by a metadata provider (Apple Music or Deezer).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MetadataTrack {
    pub track_id: Option<u64>,
    pub collection_id: Option<u64>,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: Option<String>,
    pub track_number: Option<u32>,
    pub track_total: Option<u32>,
    pub disc_number: Option<u32>,
    pub disc_total: Option<u32>,
    pub release_date: Option<String>,
    pub year: Option<String>,
    pub genre: Option<String>,
    pub isrc: Option<String>,
    pub explicit: Option<String>,
    pub artwork_url: String,
    pub track_view_url: Option<String>,
    pub collection_view_url: Option<String>,
    pub preview_url: Option<String>,
    pub track_time_ms: Option<u64>,
    pub country: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkPayload {
    pub data_url: String,
    pub mime: String,
    pub width: u32,
    pub height: u32,
    pub source_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeniusLyrics {
    pub title: String,
    pub artist: String,
    pub url: String,
    pub lyrics: String,
}

/// Parameters for the multi-provider lyrics search.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsRequest {
    pub provider: String,
    pub title: String,
    pub artist: String,
    #[serde(default)]
    pub fallback: bool,
    #[serde(default)]
    pub genius_token: String,
    #[serde(default)]
    pub musixmatch_api_key: String,
    #[serde(default)]
    pub custom_site_name: String,
    #[serde(default)]
    pub custom_url_template: String,
    #[serde(default)]
    pub custom_selector: String,
}

/// Lyrics plus the provider that produced them.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResult {
    /// Provider identifier: genius, musixmatch, lrclib, lyricsovh or custom.
    pub provider: String,
    /// Human-readable source name (for custom sites, the configured name).
    pub provider_name: String,
    pub title: String,
    pub artist: String,
    pub url: String,
    pub lyrics: String,
    /// True when the selected provider failed and another site succeeded.
    pub fallback_used: bool,
}

/// String values as edited in the UI. Numeric fields are validated when applied.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagValues {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub track_number: Option<String>,
    pub track_total: Option<String>,
    pub disc_number: Option<String>,
    pub disc_total: Option<String>,
    pub year: Option<String>,
    pub genre: Option<String>,
    pub composer: Option<String>,
    pub comment: Option<String>,
    pub lyrics: Option<String>,
    pub isrc: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyTagsRequest {
    pub path: String,
    /// Camel-case field identifiers chosen for this file.
    pub fields: Vec<String>,
    pub values: TagValues,
    /// Data URL produced by `fetch_artwork`.
    pub artwork_data_url: Option<String>,
    /// Kept for API symmetry with the frontend; artwork is accepted at any size.
    #[allow(dead_code)]
    pub artwork_size: u32,
    /// Remove every tag that is not in `fields` (selected tags are always overwritten).
    pub remove_unselected_tags: bool,
    /// Keep a `.bak` copy of the original file before writing.
    pub backup: bool,
    /// Write the lyrics also next to the audio file as a `.lrc` file.
    pub sidecar_lyrics: bool,
    /// New file name (without directory) applied after the tags are written.
    #[serde(default)]
    pub rename_file_name: Option<String>,
    /// Also mirror the final MP3 tags into an ID3v1 tag ("tag 1").
    #[serde(default)]
    pub write_id3v1: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyResult {
    pub track: TrackFileInfo,
    pub written_fields: Vec<String>,
    pub backup_path: Option<String>,
    pub sidecar_path: Option<String>,
    /// Previous audio path when the file was renamed, `None` otherwise.
    pub previous_path: Option<String>,
    /// Whether an ID3v1 tag was written (MP3 only, when requested).
    pub id3v1_written: bool,
}

use crate::apple::search_apple_music as search_apple;
use crate::artwork::fetch_artwork as download_artwork;
use crate::genius::fetch_genius_lyrics as search_genius;
use crate::lyrics::fetch_lyrics as search_lyrics;
use crate::models::{
    ApplyResult, ApplyTagsRequest, ArtworkPayload, GeniusLyrics, LyricsRequest, LyricsResult,
    MetadataTrack, TagSnapshot, TrackFileInfo,
};
use crate::providers::{MetadataProvider, search_metadata as search_provider};
use crate::tags::{apply_tags as write_tags, is_supported_audio_path, read_track_info};
use reqwest::Client;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use tauri::State;
use walkdir::WalkDir;

pub struct ApiClient(pub Client);

fn collect_audio_paths(paths: &[String], recursive: bool) -> Result<Vec<PathBuf>, String> {
    let mut collected: BTreeSet<PathBuf> = BTreeSet::new();

    for raw_path in paths {
        let path = Path::new(raw_path);
        if !path.exists() {
            return Err(format!("Percorso non trovato: {raw_path}"));
        }

        if path.is_file() {
            if is_supported_audio_path(path) {
                collected.insert(path.to_path_buf());
            }
            continue;
        }

        if path.is_dir() {
            let max_depth = if recursive { usize::MAX } else { 1 };
            for entry in WalkDir::new(path)
                .follow_links(false)
                .max_depth(max_depth)
                .into_iter()
                .filter_map(Result::ok)
            {
                if entry.file_type().is_file() && is_supported_audio_path(entry.path()) {
                    collected.insert(entry.into_path());
                }
            }
        }
    }

    Ok(collected.into_iter().collect())
}

fn failed_track_info(path: &Path, error: String) -> TrackFileInfo {
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
        .to_string();
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    TrackFileInfo {
        path: path.to_string_lossy().into_owned(),
        file_name,
        extension,
        size_bytes: std::fs::metadata(path).map(|meta| meta.len()).unwrap_or(0),
        tags: TagSnapshot::default(),
        error: Some(error),
    }
}

#[tauri::command]
pub fn scan_music_files(paths: Vec<String>, recursive: bool) -> Result<Vec<TrackFileInfo>, String> {
    let audio_paths = collect_audio_paths(&paths, recursive)?;
    let mut result = Vec::with_capacity(audio_paths.len());

    for path in audio_paths {
        match read_track_info(&path) {
            Ok(info) => result.push(info),
            Err(err) => result.push(failed_track_info(&path, err)),
        }
    }

    Ok(result)
}

#[tauri::command]
pub fn read_track(path: String) -> Result<TrackFileInfo, String> {
    read_track_info(Path::new(&path))
}

#[tauri::command]
pub async fn search_metadata(
    provider: String,
    query: String,
    country: String,
    limit: u32,
    title: Option<String>,
    artist: Option<String>,
    client: State<'_, ApiClient>,
) -> Result<Vec<MetadataTrack>, String> {
    let provider = MetadataProvider::parse(&provider)?;
    search_provider(
        &client.0,
        provider,
        &query,
        &country,
        limit,
        title.as_deref(),
        artist.as_deref(),
    )
    .await
}

/// Kept for backwards compatibility with older frontends/scripts.
#[tauri::command]
pub async fn search_apple_music(
    query: String,
    country: String,
    limit: u32,
    client: State<'_, ApiClient>,
) -> Result<Vec<MetadataTrack>, String> {
    search_apple(&client.0, &query, &country, limit).await
}

#[tauri::command]
pub async fn fetch_artwork(
    artwork_url: String,
    size: u32,
    provider: Option<String>,
    client: State<'_, ApiClient>,
) -> Result<ArtworkPayload, String> {
    let provider = match provider
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        Some(value) => MetadataProvider::parse(value)?,
        None => MetadataProvider::detect_from_url(&artwork_url),
    };
    download_artwork(&client.0, &artwork_url, size, provider).await
}

#[tauri::command]
pub async fn fetch_genius_lyrics(
    title: String,
    artist: String,
    token: String,
    client: State<'_, ApiClient>,
) -> Result<GeniusLyrics, String> {
    search_genius(&client.0, &title, &artist, &token).await
}

#[tauri::command]
pub async fn fetch_lyrics(
    request: LyricsRequest,
    client: State<'_, ApiClient>,
) -> Result<LyricsResult, String> {
    search_lyrics(&client.0, &request).await
}

#[tauri::command]
pub fn apply_tags(request: ApplyTagsRequest) -> Result<ApplyResult, String> {
    write_tags(&request)
}

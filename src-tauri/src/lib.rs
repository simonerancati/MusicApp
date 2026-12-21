mod apple;
mod artwork;
mod commands;
mod custom_lyrics;
mod deezer;
mod genius;
mod lrclib;
mod lyrics;
mod lyricsovh;
mod models;
mod musixmatch;
mod providers;
mod tags;
mod web;

use commands::ApiClient;
use reqwest::Client;
use std::time::Duration;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http_client = Client::builder()
        .timeout(Duration::from_secs(35))
        .connect_timeout(Duration::from_secs(12))
        .build()
        .expect("failed to build HTTP client");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(ApiClient(http_client))
        .invoke_handler(tauri::generate_handler![
            commands::scan_music_files,
            commands::read_track,
            commands::search_metadata,
            commands::search_apple_music,
            commands::fetch_artwork,
            commands::fetch_genius_lyrics,
            commands::fetch_lyrics,
            commands::apply_tags,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AppleTrack,
  ApplyResult,
  ApplyTagsRequest,
  ArtworkPayload,
  GeniusLyrics,
  MetadataProvider,
  TrackFileInfo,
} from "../types";

export function errorMessage(error: unknown): string {
  if (typeof error === "string") {
    return error;
  }
  if (error instanceof Error) {
    return error.message;
  }
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return "Si è verificato un errore imprevisto.";
}

export function scanMusicFiles(paths: string[], recursive: boolean): Promise<TrackFileInfo[]> {
  return invoke<TrackFileInfo[]>("scan_music_files", { paths, recursive });
}

export function searchMetadata(
  provider: MetadataProvider,
  query: string,
  country: string,
  limit: number,
  title = "",
  artist = "",
): Promise<AppleTrack[]> {
  return invoke<AppleTrack[]>("search_metadata", {
    provider,
    query,
    country,
    limit,
    title,
    artist,
  });
}

/** Kept for callers that explicitly target Apple Music. */
export function searchAppleMusic(
  query: string,
  country: string,
  limit: number,
): Promise<AppleTrack[]> {
  return searchMetadata("apple", query, country, limit);
}

export function fetchArtwork(
  artworkUrl: string,
  size: number,
  provider?: MetadataProvider,
): Promise<ArtworkPayload> {
  return invoke<ArtworkPayload>(
    "fetch_artwork",
    provider ? { artworkUrl, size, provider } : { artworkUrl, size },
  );
}

export function fetchGeniusLyrics(
  title: string,
  artist: string,
  token: string,
): Promise<GeniusLyrics> {
  return invoke<GeniusLyrics>("fetch_genius_lyrics", { title, artist, token });
}

export function applyTags(request: ApplyTagsRequest): Promise<ApplyResult> {
  return invoke<ApplyResult>("apply_tags", { request });
}

function normalizeSelection(selection: string | string[] | null): string[] {
  if (selection == null) {
    return [];
  }
  return Array.isArray(selection) ? selection : [selection];
}

export async function pickAudioFiles(): Promise<string[]> {
  const selection = await open({
    multiple: true,
    directory: false,
    title: "Seleziona file audio",
    filters: [{ name: "Audio (MP3, FLAC)", extensions: ["mp3", "flac"] }],
  });
  return normalizeSelection(selection);
}

export async function pickMusicFolders(): Promise<string[]> {
  const selection = await open({
    multiple: true,
    directory: true,
    title: "Seleziona cartelle",
  });
  return normalizeSelection(selection);
}

export async function openExternal(url: string): Promise<void> {
  try {
    await openUrl(url);
  } catch {
    // Opening external links is best-effort.
  }
}

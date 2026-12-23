import type { AppleTrack, AppSettings, TagSnapshot, TrackFileInfo } from "../types";
import { DEFAULT_SETTINGS } from "./settings";

export function makeAppleTrack(overrides: Partial<AppleTrack> = {}): AppleTrack {
  return {
    trackId: 1,
    collectionId: 10,
    title: "Bohemian Rhapsody",
    artist: "Queen",
    album: "A Night at the Opera",
    albumArtist: null,
    trackNumber: 11,
    trackTotal: 12,
    discNumber: 1,
    discTotal: 1,
    releaseDate: "1975-11-21T12:00:00Z",
    year: "1975",
    genre: "Rock",
    isrc: "GBUM71029604",
    explicit: "notExplicit",
    artworkUrl: "https://is1-ssl.mzstatic.com/image/thumb/cover.jpg/100x100bb.jpg",
    trackViewUrl: null,
    collectionViewUrl: null,
    previewUrl: null,
    trackTimeMs: 355000,
    country: "US",
    ...overrides,
  };
}

export function makeTags(overrides: Partial<TagSnapshot> = {}): TagSnapshot {
  return {
    title: null,
    artist: null,
    album: null,
    albumArtist: null,
    trackNumber: null,
    trackTotal: null,
    discNumber: null,
    discTotal: null,
    year: null,
    genre: null,
    composer: null,
    comment: null,
    lyrics: null,
    isrc: null,
    hasArtwork: false,
    artworkMime: null,
    artworkBytes: null,
    extraTags: [],
    ...overrides,
  };
}

export function makeFileInfo(
  tags: Partial<TagSnapshot> = {},
  overrides: Partial<TrackFileInfo> = {},
): TrackFileInfo {
  return {
    path: "/music/bohemian.mp3",
    fileName: "01 - Queen - Bohemian Rhapsody.mp3",
    extension: "mp3",
    sizeBytes: 4_000_000,
    tags: makeTags(tags),
    error: null,
    ...overrides,
  };
}

export function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    fields: [...DEFAULT_SETTINGS.fields],
    ...overrides,
  };
}

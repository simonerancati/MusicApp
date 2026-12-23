export interface ExtraTag {
  key: string;
  value: string;
}

export interface TagSnapshot {
  title: string | null;
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  trackNumber: number | null;
  trackTotal: number | null;
  discNumber: number | null;
  discTotal: number | null;
  year: string | null;
  genre: string | null;
  composer: string | null;
  comment: string | null;
  lyrics: string | null;
  isrc: string | null;
  hasArtwork: boolean;
  artworkMime: string | null;
  artworkBytes: number | null;
  extraTags: ExtraTag[];
}

export interface TrackFileInfo {
  path: string;
  fileName: string;
  extension: string;
  sizeBytes: number;
  tags: TagSnapshot;
  error: string | null;
}

export type MetadataProvider = "apple" | "deezer";

export interface AppleTrack {
  trackId: number | null;
  collectionId: number | null;
  title: string;
  artist: string;
  album: string;
  albumArtist: string | null;
  trackNumber: number | null;
  trackTotal: number | null;
  discNumber: number | null;
  discTotal: number | null;
  releaseDate: string | null;
  year: string | null;
  genre: string | null;
  isrc: string | null;
  explicit: string | null;
  artworkUrl: string;
  trackViewUrl: string | null;
  collectionViewUrl: string | null;
  previewUrl: string | null;
  trackTimeMs: number | null;
  country: string | null;
}

export interface ArtworkPayload {
  dataUrl: string;
  mime: string;
  width: number;
  height: number;
  sourceUrl: string;
}

export type LyricsProvider = "genius" | "musixmatch" | "lrclib" | "lyricsovh" | "custom";

export interface LyricsRequest {
  provider: LyricsProvider;
  title: string;
  artist: string;
  fallback: boolean;
  geniusToken: string;
  musixmatchApiKey: string;
  customSiteName: string;
  customUrlTemplate: string;
  customSelector: string;
}

export interface LyricsResult {
  provider: LyricsProvider;
  providerName: string;
  title: string;
  artist: string;
  url: string;
  lyrics: string;
  fallbackUsed: boolean;
}

/** Backwards-compatible alias for the original Genius-only result type. */
export type GeniusLyrics = LyricsResult;

export interface TagValues {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  trackNumber: string;
  trackTotal: string;
  discNumber: string;
  discTotal: string;
  year: string;
  genre: string;
  composer: string;
  comment: string;
  lyrics: string;
  isrc: string;
}

export type FieldId =
  | "title"
  | "artist"
  | "album"
  | "albumArtist"
  | "trackNumber"
  | "trackTotal"
  | "discNumber"
  | "discTotal"
  | "year"
  | "genre"
  | "composer"
  | "comment"
  | "lyrics"
  | "isrc"
  | "artwork";

export type TextFieldId = Exclude<FieldId, "artwork">;

export interface ApplyTagsRequest {
  path: string;
  fields: string[];
  values: TagValues;
  artworkDataUrl: string | null;
  artworkSize: number;
  removeUnselectedTags: boolean;
  backup: boolean;
  sidecarLyrics: boolean;
  /** New file name (without directory) applied after the tags are written. */
  renameFileName: string | null;
  /** Also mirror the final MP3 tags into an ID3v1 tag. */
  writeId3v1: boolean;
}

export interface ApplyResult {
  track: TrackFileInfo;
  writtenFields: string[];
  backupPath: string | null;
  sidecarPath: string | null;
  previousPath: string | null;
  id3v1Written: boolean;
}

export type LyricsStorage = "embedded" | "sidecar" | "both";

export type FeaturingPlacement = "title" | "artist";

export type FeaturingLabel = "feat." | "ft." | "featuring";

export interface AppSettings {
  metadataProvider: MetadataProvider;
  country: string;
  searchLimit: number;
  fields: FieldId[];
  removeUnselectedTags: boolean;
  artworkSize: number;
  lyricsProvider: LyricsProvider;
  lyricsFallbackEnabled: boolean;
  geniusToken: string;
  musixmatchApiKey: string;
  customLyricsSiteName: string;
  customLyricsUrlTemplate: string;
  customLyricsSelector: string;
  lyricsStorage: LyricsStorage;
  autoFetchLyrics: boolean;
  preferExplicit: boolean;
  preferDeluxe: boolean;
  stripSingleSuffix: boolean;
  useVariousArtistsForMultiArtistAlbums: boolean;
  featuringPlacement: FeaturingPlacement;
  featuringLabel: FeaturingLabel;
  backupBeforeWrite: boolean;
  autoRenameFiles: boolean;
  renameTemplate: string;
  writeId3v1: boolean;
  recursiveScan: boolean;
  autoSearchOnSelect: boolean;
}

export interface TrackDraft {
  values: TagValues;
  selectedFields: FieldId[];
  selectedApple: AppleTrack | null;
  artwork: ArtworkPayload | null;
  lyricsSource: LyricsResult | null;
  artworkLoading: boolean;
  lyricsLoading: boolean;
  artworkError: string | null;
  lyricsError: string | null;
  autoMatchError: string | null;
  albumCandidates: AppleTrack[];
}

export interface BatchProgress {
  label: string;
  current: number;
  total: number;
  cancelable: boolean;
}

export interface SearchState {
  query: string;
  results: AppleTrack[];
  loading: boolean;
  error: string | null;
  searched: boolean;
}

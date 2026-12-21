import type {
  AppleTrack,
  FeaturingLabel,
  FeaturingPlacement,
  TagValues,
  TrackFileInfo,
} from "../types";
import { valuesFromSnapshot } from "./fields";

/** Remove Apple's " - Single" suffix from an album name (case-insensitive). */
export function normalizeAlbumName(album: string): string {
  const trimmed = album.trim();
  const stripped = trimmed.replace(/\s*[-\u2013\u2014]\s*single\s*$/i, "").trim();
  return stripped.length > 0 ? stripped : trimmed;
}

export const VARIOUS_ARTISTS = "Various Artists";

const BRACKETED_FEATURING =
  /[\(\[]\s*(featuring|feat|ft|with)\.?\s+([^\)\]]+?)\s*[\)\]]/gi;
const TRAILING_FEATURING =
  /(?:\s+[-\u2013\u2014]\s*)?\b(?:featuring|feat|ft)\.?\s+([^()\[\]]+?)\s*$/i;
const ARTIST_FEATURING = /\b(?:featuring|feat|ft)\.?(?=\s|$)/i;
const ARTIST_CREDIT_MARKER = /\s+\b(featuring|feat|ft|with)\.?\s+/gi;

export type FeaturingKind = "feat" | "with";

export interface FeaturingCredit {
  kind: FeaturingKind;
  artists: string;
}

export interface ExtractedFeaturing {
  title: string;
  credits: FeaturingCredit[];
}

export interface FeaturingOptions {
  placement: FeaturingPlacement;
  label: FeaturingLabel;
}

export const DEFAULT_FEATURING_OPTIONS: FeaturingOptions = {
  placement: "title",
  label: "feat.",
};

function cleanTitleAfterFeaturing(value: string): string {
  let title = value.replace(/\s+/g, " ").trim();
  title = title.replace(/[-\u2013\u2014]\s*$/u, "").trim();
  title = title.replace(/^[-\u2013\u2014]\s*/u, "").trim();
  title = title.replace(/[\(\[]\s*[\)\]]/g, "").trim();
  return title;
}

/**
 * Extract featuring credits from a title. Supports the common provider
 * formats `Song (feat. B, C)`, `Song [ft. B]`, `Song (with B)` and
 * `Song featuring B`, leaving the rest of the title untouched. `with` credits
 * are tagged separately so they keep the `with` notation in the artist.
 */
export function extractFeaturing(title: string): ExtractedFeaturing {
  const credits: FeaturingCredit[] = [];
  let cleaned = title.replace(
    BRACKETED_FEATURING,
    (_match, marker: string, artists: string) => {
      const kind: FeaturingKind = marker.toLowerCase() === "with" ? "with" : "feat";
      addFeaturingCredit(credits, kind, artists);
      return " ";
    },
  );
  cleaned = cleaned.replace(TRAILING_FEATURING, (_match, artists: string) => {
    addFeaturingCredit(credits, "feat", artists);
    return "";
  });
  return { title: cleanTitleAfterFeaturing(cleaned), credits };
}

function mergeFeaturingText(existing: string, incoming: string): string {
  const current = existing.trim();
  const next = incoming.trim();
  if (!current) {
    return next;
  }
  if (!next) {
    return current;
  }
  const lowerCurrent = current.toLowerCase();
  const lowerNext = next.toLowerCase();
  if (lowerCurrent.includes(lowerNext)) {
    return current;
  }
  if (lowerNext.includes(lowerCurrent)) {
    return next;
  }
  return `${current}, ${next}`;
}

function addFeaturingCredit(
  credits: FeaturingCredit[],
  kind: FeaturingKind,
  artists: string,
): void {
  const value = artists.trim();
  if (!value) {
    return;
  }
  const existing = credits.find((credit) => credit.kind === kind);
  if (existing) {
    existing.artists = mergeFeaturingText(existing.artists, value);
  } else {
    credits.push({ kind, artists: value });
  }
}

function parseArtistFeaturing(artist: string): {
  base: string;
  credits: FeaturingCredit[];
} {
  const markerRegex = new RegExp(ARTIST_CREDIT_MARKER.source, "gi");
  const first = markerRegex.exec(artist);
  if (!first) {
    return { base: artist, credits: [] };
  }
  const base = artist.slice(0, first.index).trim();
  if (!base) {
    return { base: artist, credits: [] };
  }
  const credits: FeaturingCredit[] = [];
  let match: RegExpExecArray | null = first;
  while (match) {
    const kind: FeaturingKind = match[1].toLowerCase() === "with" ? "with" : "feat";
    const start = match.index + match[0].length;
    const next = markerRegex.exec(artist);
    const end = next ? next.index : artist.length;
    const value = artist
      .slice(start, end)
      .trim()
      .replace(/^[,;]\s*/, "")
      .replace(/[,;]\s*$/, "")
      .trim();
    addFeaturingCredit(credits, kind, value);
    match = next;
  }
  return { base, credits };
}

function formatArtist(
  base: string,
  credits: FeaturingCredit[],
  label: FeaturingLabel,
): string {
  const parts = base ? [base] : [];
  for (const credit of credits) {
    const prefix = credit.kind === "with" ? "with" : label;
    parts.push(`${prefix} ${credit.artists}`);
  }
  return parts.join(" ");
}

/**
 * Apply the user's featuring preference to provider values. In `artist` mode
 * `Song (feat. B, C)` becomes title `Song` and artist `A feat. B, C`;
 * `Song (with B)` becomes `Song` and `A with B`, keeping the `with` notation.
 * The original provider behavior is kept in `title` mode.
 */
export function applyFeaturingFormatting(
  title: string,
  artist: string,
  options: FeaturingOptions = DEFAULT_FEATURING_OPTIONS,
): { title: string; artist: string } {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  if (options.placement !== "artist") {
    return { title: cleanTitle, artist: cleanArtist };
  }

  const extracted = extractFeaturing(cleanTitle);
  if (extracted.credits.length === 0 || !extracted.title) {
    return { title: cleanTitle, artist: cleanArtist };
  }

  const parsed = parseArtistFeaturing(cleanArtist);
  if (parsed.credits.length === 0 && ARTIST_FEATURING.test(cleanArtist)) {
    return { title: extracted.title, artist: cleanArtist };
  }
  const credits = parsed.credits.map((credit) => ({ ...credit }));
  for (const credit of extracted.credits) {
    addFeaturingCredit(credits, credit.kind, credit.artists);
  }
  return {
    title: extracted.title,
    artist: formatArtist(parsed.base, credits, options.label),
  };
}

/** Title with featuring credits removed, for broader fallback searches. */
export function withoutFeaturingTitle(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) {
    return "";
  }
  const cleaned = extractFeaturing(trimmed).title;
  return cleaned || trimmed;
}

/** Artist with featuring credits removed (e.g. "A feat. B" becomes "A"). */
export function withoutFeaturingArtist(artist: string): string {
  const trimmed = artist.trim();
  if (!trimmed) {
    return "";
  }
  const parsed = parseArtistFeaturing(trimmed);
  return parsed.base.trim() || trimmed;
}

/** Free-text query with bracketed or trailing featuring credits removed. */
export function withoutFeaturingQuery(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) {
    return "";
  }
  const cleaned = trimmed
    .replace(BRACKETED_FEATURING, " ")
    .replace(TRAILING_FEATURING, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || trimmed;
}

export interface FeaturingFreeSearch {
  title: string;
  artist: string;
  query: string;
}

/**
 * Build an alternative search request without featuring credits. Returns null
 * when there is nothing to remove (or the resulting query is identical), so
 * callers can safely retry only when it makes sense.
 */
export function featuringFreeSearch(
  title: string,
  artist: string,
  currentQuery: string,
): FeaturingFreeSearch | null {
  const originalQuery = currentQuery.trim();
  const trimmedTitle = title.trim();
  const trimmedArtist = artist.trim();
  const cleanTitle = withoutFeaturingTitle(trimmedTitle);
  const cleanArtist = withoutFeaturingArtist(trimmedArtist);
  const hintsChanged = cleanTitle !== trimmedTitle || cleanArtist !== trimmedArtist;
  const query = hintsChanged
    ? buildSearchQuery({ title: cleanTitle, artist: cleanArtist })
    : withoutFeaturingQuery(originalQuery);
  if (!query || query.toLowerCase() === originalQuery.toLowerCase()) {
    return null;
  }
  return {
    title: hintsChanged ? cleanTitle : trimmedTitle,
    artist: hintsChanged ? cleanArtist : trimmedArtist,
    query,
  };
}

function normalizeNameForComparison(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const VARIOUS_ARTISTS_NAMES = new Set([
  "various artists",
  "various",
  "artisti vari",
  "vari artisti",
  "artistes varies",
  "verschiedene interpreten",
  "diversos artistas",
  "artistas varios",
  "varia artisti",
]);

/** Whether an album-level artist name is a localized "Various Artists" label. */
export function isVariousArtistsName(value: string | null | undefined): boolean {
  const normalized = normalizeNameForComparison(value ?? "");
  return normalized.length > 0 && VARIOUS_ARTISTS_NAMES.has(normalized);
}

function normalizedContainsWords(haystack: string, needle: string): boolean {
  if (!needle) {
    return false;
  }
  return ` ${haystack} `.includes(` ${needle} `);
}

/**
 * Whether Apple's metadata indicates an album with multiple artists.
 * iTunes reports the album-level artist in `collectionArtistName` when it
 * differs from the track artist (e.g. "Various Artists"/"Artisti Vari" for
 * compilations, or a collaboration credit for soundtrack albums). If the album
 * artist is simply one of the artists already credited on the track (e.g.
 * "David Bowie" for a "Queen & David Bowie" track on a Bowie collection), the
 * album itself is not a multi-artist album.
 */
export function isMultiArtistAlbum(track: AppleTrack): boolean {
  const albumArtist = track.albumArtist?.trim();
  if (!albumArtist) {
    return false;
  }
  if (isVariousArtistsName(albumArtist)) {
    return true;
  }
  const albumKey = normalizeNameForComparison(albumArtist);
  const artistKey = normalizeNameForComparison(track.artist);
  if (!albumKey || !artistKey || albumKey === artistKey) {
    return false;
  }
  return !normalizedContainsWords(artistKey, albumKey);
}

/** Build the initial editable values from the metadata already stored in the file. */
export function initialValues(track: TrackFileInfo): TagValues {
  return valuesFromSnapshot(track.tags);
}

/**
 * Query string for the metadata provider, built only from the metadata already
 * inside the file (title and artist tags).
 */
export function fileSearchQuery(track: TrackFileInfo): string {
  return buildSearchQuery({
    title: track.tags.title ?? "",
    artist: track.tags.artist ?? "",
  });
}

/** Query string sent to the iTunes Search API from edited title/artist values. */
export function buildSearchQuery(
  values: Pick<TagValues, "title" | "artist">,
): string {
  const title = values.title.trim();
  const artist = values.artist.trim();
  if (title && artist) {
    return `${title} ${artist}`;
  }
  return title || artist;
}

function optionalNumber(value: number | null | undefined): string | undefined {
  return value != null ? String(value) : undefined;
}

function optionalText(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Values that a metadata provider can provide for a track. Fields the
 * provider cannot fill (composer, comment, lyrics) are intentionally omitted
 * so they keep their current value.
 */
export function appleValues(
  track: AppleTrack,
  stripSingleSuffix: boolean,
  useVariousArtistsForMultiArtistAlbums = false,
  featuring: FeaturingOptions = DEFAULT_FEATURING_OPTIONS,
): Partial<TagValues> {
  const formatted = applyFeaturingFormatting(track.title, track.artist, featuring);
  const album = stripSingleSuffix ? normalizeAlbumName(track.album) : track.album.trim();
  const releaseYear = track.year?.trim() || track.releaseDate?.trim().slice(0, 4) || "";
  const albumArtist =
    useVariousArtistsForMultiArtistAlbums && isMultiArtistAlbum(track)
      ? VARIOUS_ARTISTS
      : track.albumArtist?.trim() || track.artist.trim();
  const values: Partial<TagValues> = {
    title: formatted.title,
    artist: formatted.artist,
    album,
    albumArtist,
    isrc: optionalText(track.isrc),
    genre: optionalText(track.genre),
  };

  const trackNumber = optionalNumber(track.trackNumber);
  const trackTotal = optionalNumber(track.trackTotal);
  const discNumber = optionalNumber(track.discNumber);
  const discTotal = optionalNumber(track.discTotal);
  if (trackNumber !== undefined) values.trackNumber = trackNumber;
  if (trackTotal !== undefined) values.trackTotal = trackTotal;
  if (discNumber !== undefined) values.discNumber = discNumber;
  if (discTotal !== undefined) values.discTotal = discTotal;
  if (/^\d{4}/.test(releaseYear)) values.year = releaseYear;
  return values;
}

/** Merge Apple-provided values into an existing draft, dropping empty fields. */
export function mergeAppleValues(current: TagValues, apple: Partial<TagValues>): TagValues {
  const next: TagValues = { ...current };
  for (const key of Object.keys(apple) as (keyof TagValues)[]) {
    const value = apple[key];
    if (typeof value === "string" && value.trim().length > 0) {
      next[key] = value;
    }
  }
  return next;
}

/**
 * Rewrite an Apple Music or Deezer artwork URL to a smaller square thumbnail
 * for the results list.
 */
export function thumbnailUrl(artworkUrl: string, size = 200): string {
  const apple = artworkUrl.replace(/(\d+)x(\d+)bb(\.\w+)(\?.*)?$/, `${size}x${size}bb$3$4`);
  if (apple !== artworkUrl) {
    return apple;
  }
  return artworkUrl.replace(
    /\/(\d+)x(\d+)(-\d+-\d+-\d+-\d+\.\w+)(\?.*)?$/,
    `/${size}x${size}$3$4`,
  );
}

export function lrcPathFor(audioPath: string): string {
  const dot = audioPath.lastIndexOf(".");
  const slash = Math.max(audioPath.lastIndexOf("/"), audioPath.lastIndexOf("\\"));
  if (dot > slash) {
    return `${audioPath.slice(0, dot)}.lrc`;
  }
  return `${audioPath}.lrc`;
}

export function backupPathFor(audioPath: string): string {
  return `${audioPath}.bak`;
}

/** Replace the file name part of a path, preserving its directory separators. */
export function pathWithFileName(audioPath: string, fileName: string): string {
  const slash = Math.max(audioPath.lastIndexOf("/"), audioPath.lastIndexOf("\\"));
  return slash >= 0 ? `${audioPath.slice(0, slash + 1)}${fileName}` : fileName;
}

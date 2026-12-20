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

const BRACKETED_FEATURING = /[\(\[]\s*(?:feat|ft|featuring)\.?\s+([^\)\]]+?)\s*[\)\]]/gi;
const TRAILING_FEATURING =
  /(?:\s+[-\u2013\u2014]\s*)?\b(?:feat|ft|featuring)\.?\s+([^()\[\]]+?)\s*$/i;
const ARTIST_FEATURING = /\b(?:feat|ft|featuring)\.?(?=\s|$)/i;
const ARTIST_FEATURING_PARTS = /^(.*?)\s+\b(?:feat|ft|featuring)\.?\s+(.+)$/i;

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
 * formats `Song (feat. B, C)`, `Song [ft. B]` and `Song featuring B`, leaving
 * the rest of the title untouched.
 */
export function extractFeaturing(title: string): { title: string; featured: string } {
  const featured: string[] = [];
  let cleaned = title.replace(BRACKETED_FEATURING, (_match, artists: string) => {
    const value = artists.trim();
    if (value) {
      featured.push(value);
    }
    return " ";
  });
  cleaned = cleaned.replace(TRAILING_FEATURING, (_match, artists: string) => {
    const value = artists.trim();
    if (value) {
      featured.push(value);
    }
    return "";
  });
  return { title: cleanTitleAfterFeaturing(cleaned), featured: featured.join(", ") };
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

/**
 * Apply the user's featuring preference to provider values. In `artist` mode
 * `Song (feat. B, C)` becomes title `Song` and artist `A feat. B, C`; the
 * original provider behavior is kept in `title` mode.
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
  if (!extracted.featured || !extracted.title) {
    return { title: cleanTitle, artist: cleanArtist };
  }

  const nextTitle = extracted.title;
  const existing = cleanArtist.match(ARTIST_FEATURING_PARTS);
  if (existing) {
    const baseArtist = existing[1].trim();
    const featured = mergeFeaturingText(existing[2], extracted.featured);
    return {
      title: nextTitle,
      artist: baseArtist
        ? `${baseArtist} ${options.label} ${featured}`
        : `${options.label} ${featured}`,
    };
  }
  if (ARTIST_FEATURING.test(cleanArtist)) {
    return { title: nextTitle, artist: cleanArtist };
  }
  return {
    title: nextTitle,
    artist: cleanArtist
      ? `${cleanArtist} ${options.label} ${extracted.featured}`
      : `${options.label} ${extracted.featured}`,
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

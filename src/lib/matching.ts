import type { AppleTrack, AppSettings, TrackFileInfo } from "../types";
import { normalizeAlbumName } from "./normalize";

export function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stripLeadingThe(value: string): string {
  return value.replace(/^the\s+/, "");
}

function scoreText(
  wanted: string,
  candidate: string,
  exactWeight: number,
  partialWeight: number,
): number {
  if (!wanted || !candidate) {
    return 0;
  }
  if (wanted === candidate) {
    return exactWeight;
  }
  if (candidate.includes(wanted) || wanted.includes(candidate)) {
    return partialWeight;
  }
  return 0;
}

function artistMatches(wantedArtist: string, track: AppleTrack): boolean {
  const wanted = stripLeadingThe(normalizeForMatch(wantedArtist));
  if (!wanted) {
    return true;
  }
  const candidates = [track.artist, track.albumArtist ?? ""]
    .map((value) => stripLeadingThe(normalizeForMatch(value)))
    .filter(Boolean);
  return candidates.some(
    (candidate) =>
      candidate === wanted ||
      candidate.includes(wanted) ||
      (candidate.length >= 2 && wanted.includes(candidate)),
  );
}

const TITLE_QUALIFIERS = [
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function qualifiersIn(title: string): Set<string> {
  const lower = title.toLowerCase();
  const found = new Set<string>();
  for (const qualifier of TITLE_QUALIFIERS) {
    const pattern = new RegExp(`\\b${escapeRegExp(qualifier)}\\b`, "i");
    if (pattern.test(lower)) {
      found.add(qualifier);
    }
  }
  return found;
}

/** Normalize a song title for matching, dropping bracketed/suffixed qualifiers. */
export function baseTitleForMatch(title: string): string {
  let base = title.replace(/[([{][^)\]}]*[)\]}]+/g, " ");
  base = base.replace(
    /\s+[-\u2013\u2014]\s+.*(remaster|live|version|mix|edit|deluxe|mono|stereo|anniversary|bonus).*$/i,
    "",
  );
  return normalizeForMatch(base);
}

/** Normalize an album name for grouping different versions of the same album. */
export function baseAlbumKey(album: string): string {
  let base = normalizeAlbumName(album).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  base = base.replace(
    /\s*[([][^)\]]*(deluxe|edition|remaster|version|expanded|anniversary|special|bonus|explicit|clean|collector)[^)\]]*[)\]]/gi,
    " ",
  );
  base = base.replace(
    /\s+[-\u2013\u2014]\s+.*(deluxe|edition|remaster|expanded|anniversary|special|bonus|explicit|clean).*$/i,
    "",
  );
  base = base.replace(
    /\s+(super\s+deluxe|deluxe(\s+edition)?|expanded\s+edition|special\s+edition|bonus\s+track\s+version|collector'?s\s+edition|\d{4}\s+remaster(ed)?|remaster(ed)?)$/i,
    "",
  );
  return normalizeForMatch(base);
}

/**
 * Whether an Apple result is plausibly the same song as the target metadata.
 * Live/remix/karaoke/cover variants are excluded unless the target metadata
 * title itself carries the same qualifier.
 */
export function isRelevantAppleTrack(
  track: AppleTrack,
  title: string,
  artist: string,
): boolean {
  const wantedTitle = baseTitleForMatch(title);
  if (!wantedTitle) {
    return false;
  }
  const hitTitle = baseTitleForMatch(track.title);
  if (hitTitle !== wantedTitle) {
    return false;
  }

  const wantedQualifiers = qualifiersIn(title);
  for (const qualifier of qualifiersIn(track.title)) {
    if (!wantedQualifiers.has(qualifier)) {
      return false;
    }
  }

  return artistMatches(artist, track);
}

export function isExplicitTrack(track: AppleTrack): boolean {
  return track.explicit?.trim().toLowerCase() === "explicit";
}

/**
 * Whether the track belongs to a single release. Apple names singles
 * "<title> - Single"; providers without that suffix (e.g. Deezer) report
 * `trackTotal: 1` for one-track singles. Singles are still valid matches, but
 * albums are preferred and they are never offered in the album chooser.
 */
export function isSingleTrack(track: AppleTrack): boolean {
  if (track.trackTotal === 1) {
    return true;
  }
  return /(?:^|[\s\-\u2013\u2014(])single\)?\s*$/i.test(track.album.trim());
}

export function isCleanedTrack(track: AppleTrack): boolean {
  return track.explicit?.trim().toLowerCase() === "cleaned";
}

export function isDeluxeTrack(track: AppleTrack): boolean {
  return /deluxe/i.test(track.album) || /deluxe/i.test(track.title);
}

export function versionPreferenceScore(track: AppleTrack, settings: AppSettings): number {
  let score = 0;
  if (settings.preferExplicit) {
    if (isExplicitTrack(track)) {
      score += 80;
    } else if (isCleanedTrack(track)) {
      score -= 50;
    }
  }
  if (settings.preferDeluxe && isDeluxeTrack(track)) {
    score += 60;
  }
  return score;
}

export function scoreAppleTrack(track: AppleTrack, title: string, artist: string): number {
  const wantedTitleBase = baseTitleForMatch(title);
  const hitTitleBase = baseTitleForMatch(track.title);
  const wantedTitleRaw = normalizeForMatch(title);
  const hitTitleRaw = normalizeForMatch(track.title);
  const wantedArtist = stripLeadingThe(normalizeForMatch(artist));
  const hitArtist = stripLeadingThe(normalizeForMatch(track.artist));
  const hitCollectionArtist = stripLeadingThe(normalizeForMatch(track.albumArtist ?? ""));
  const hitAlbum = normalizeForMatch(normalizeAlbumName(track.album));

  let score = 0;
  if (wantedTitleBase && hitTitleBase === wantedTitleBase) {
    score += 120;
  } else {
    score += scoreText(wantedTitleRaw, hitTitleRaw, 100, 55);
  }
  score += scoreText(wantedArtist, hitArtist, 80, 40);
  if (wantedArtist && hitCollectionArtist === wantedArtist) {
    score += 15;
  }
  if (wantedTitleBase && hitAlbum === normalizeForMatch(normalizeAlbumName(title))) {
    score += 25;
  }
  return score;
}

/** Sort search results with the best match first, preferring albums over singles and explicit/deluxe versions. */
export function rankAppleTracks(
  tracks: AppleTrack[],
  title: string,
  artist: string,
  settings: AppSettings,
  preferredAlbum = "",
): AppleTrack[] {
  const preferredKey = preferredAlbum.trim() ? baseAlbumKey(preferredAlbum) : "";
  return tracks
    .map((track, index) => ({
      track,
      index,
      score: scoreAppleTrack(track, title, artist) + versionPreferenceScore(track, settings),
    }))
    .sort((a, b) => {
      const singleOrder = Number(isSingleTrack(a.track)) - Number(isSingleTrack(b.track));
      const preferredOrder =
        preferredKey === ""
          ? 0
          : Number(baseAlbumKey(b.track.album) === preferredKey) -
            Number(baseAlbumKey(a.track.album) === preferredKey);
      return singleOrder || preferredOrder || b.score - a.score || a.index - b.index;
    })
    .map((entry) => entry.track);
}

/** Pick the best variant within one album: explicit + deluxe when enabled. */
export function pickPreferredAppleTrack(tracks: AppleTrack[], settings: AppSettings): AppleTrack {
  let best = tracks[0];
  let bestScore = versionPreferenceScore(best, settings);
  for (const candidate of tracks.slice(1)) {
    const score = versionPreferenceScore(candidate, settings);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

export interface AlbumGroup {
  key: string;
  tracks: AppleTrack[];
}

/** Group candidate tracks by album, keeping different editions as variants. */
export function groupAppleTracksByAlbum(
  tracks: AppleTrack[],
  settings: AppSettings,
): AlbumGroup[] {
  const groups = new Map<string, AppleTrack[]>();
  for (const track of tracks) {
    const key = baseAlbumKey(track.album) || normalizeForMatch(track.album) || "album";
    const list = groups.get(key);
    if (list) {
      list.push(track);
    } else {
      groups.set(key, [track]);
    }
  }
  return Array.from(groups.entries()).map(([key, groupTracks]) => ({
    key,
    tracks: [...groupTracks].sort(
      (a, b) => versionPreferenceScore(b, settings) - versionPreferenceScore(a, settings),
    ),
  }));
}

export interface AppleCandidateAnalysis {
  relevant: AppleTrack[];
  groups: AlbumGroup[];
  choice: AppleTrack | null;
  needsChoice: boolean;
}

export interface SharedAlbumInfo {
  key: string;
  album: string;
  trackCount: number;
}

/**
 * Find albums shared by at least two tracks in a library or search batch.
 * Tracks are grouped by normalized album plus album artist (falling back to
 * the track artist), so unrelated "Greatest Hits" collections by different
 * artists do not influence each other. The returned map is keyed by path.
 */
export function findSharedAlbums(
  tracks: Pick<TrackFileInfo, "path" | "tags">[],
): Map<string, SharedAlbumInfo> {
  const groups = new Map<string, { album: string; paths: string[] }>();
  for (const track of tracks) {
    const album = track.tags.album?.trim() ?? "";
    const albumKey = baseAlbumKey(album);
    if (!album || !albumKey) {
      continue;
    }
    const artist = track.tags.albumArtist?.trim() || track.tags.artist?.trim() || "";
    const key = `${normalizeForMatch(artist)}::${albumKey}`;
    const group = groups.get(key);
    if (group) {
      group.paths.push(track.path);
    } else {
      groups.set(key, { album, paths: [track.path] });
    }
  }
  const shared = new Map<string, SharedAlbumInfo>();
  for (const [key, group] of groups) {
    if (group.paths.length < 2) {
      continue;
    }
    const info: SharedAlbumInfo = {
      key,
      album: group.album,
      trackCount: group.paths.length,
    };
    for (const path of group.paths) {
      shared.set(path, info);
    }
  }
  return shared;
}

/**
 * Decide what auto-match should do with Apple's search results:
 * - when the tracks being searched share an album, results from that album are
 *   preferred (even if other albums are also returned);
 * - albums are preferred over singles: singles are ignored as long as at
 *   least one album version exists;
 * - one album (possibly several editions): pick the preferred explicit/deluxe version;
 * - several albums: do not choose, the UI must ask the user;
 * - only singles: never open the album chooser, pick the best-ranked single.
 */
export function analyzeAppleCandidates(
  results: AppleTrack[],
  title: string,
  artist: string,
  settings: AppSettings,
  preferredAlbum = "",
): AppleCandidateAnalysis {
  const relevant = results.filter((track) => isRelevantAppleTrack(track, title, artist));
  const albums = relevant.filter((track) => !isSingleTrack(track));
  let candidates = albums.length > 0 ? albums : relevant;
  const preferredKey = preferredAlbum.trim() ? baseAlbumKey(preferredAlbum) : "";
  if (preferredKey) {
    const preferred = candidates.filter((track) => baseAlbumKey(track.album) === preferredKey);
    if (preferred.length > 0) {
      candidates = preferred;
    }
  }
  const groups = groupAppleTracksByAlbum(candidates, settings);
  if (groups.length === 0) {
    return { relevant: candidates, groups, choice: null, needsChoice: false };
  }
  if (groups.length === 1) {
    return {
      relevant: candidates,
      groups,
      choice: pickPreferredAppleTrack(groups[0].tracks, settings),
      needsChoice: false,
    };
  }
  if (albums.length === 0) {
    // Several single releases: avoid a chooser full of singles and take the
    // best-scored one directly.
    const [choice] = rankAppleTracks(candidates, title, artist, settings, preferredAlbum);
    return { relevant: candidates, groups, choice: choice ?? null, needsChoice: false };
  }
  return { relevant: candidates, groups, choice: null, needsChoice: true };
}

/** Short label describing an album variant (Explicit, Deluxe, etc.). */
export function variantLabel(track: AppleTrack): string {
  const parts: string[] = [];
  if (isDeluxeTrack(track)) parts.push("Deluxe");
  if (isExplicitTrack(track)) parts.push("Explicit");
  else if (isCleanedTrack(track)) parts.push("Clean");
  return parts.join(" · ");
}

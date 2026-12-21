import type {
  AppSettings,
  FeaturingLabel,
  FeaturingPlacement,
  FieldId,
  LyricsProvider,
  LyricsStorage,
  MetadataProvider,
} from "../types";
import { ALL_FIELD_IDS, isFieldId, normalizeFieldList } from "./fields";
import { isLyricsProvider } from "./lyrics";
import { DEFAULT_RENAME_TEMPLATE } from "./rename";

export const SETTINGS_STORAGE_KEY = "musicapp.settings.v1";

export const DEFAULT_SETTINGS: AppSettings = {
  metadataProvider: "apple",
  country: "IT",
  searchLimit: 10,
  fields: [...ALL_FIELD_IDS],
  removeUnselectedTags: true,
  artworkSize: 1500,
  lyricsProvider: "genius",
  lyricsFallbackEnabled: true,
  geniusToken: "",
  musixmatchApiKey: "",
  customLyricsSiteName: "",
  customLyricsUrlTemplate: "",
  customLyricsSelector: "",
  lyricsStorage: "embedded",
  autoFetchLyrics: true,
  preferExplicit: true,
  preferDeluxe: true,
  stripSingleSuffix: true,
  useVariousArtistsForMultiArtistAlbums: false,
  featuringPlacement: "title",
  featuringLabel: "feat.",
  backupBeforeWrite: true,
  autoRenameFiles: false,
  renameTemplate: DEFAULT_RENAME_TEMPLATE,
  writeId3v1: true,
  recursiveScan: true,
  autoSearchOnSelect: true,
};

export const COUNTRY_OPTIONS: { code: string; name: string }[] = [
  { code: "IT", name: "Italia" },
  { code: "US", name: "Stati Uniti" },
  { code: "GB", name: "Regno Unito" },
  { code: "FR", name: "Francia" },
  { code: "DE", name: "Germania" },
  { code: "ES", name: "Spagna" },
  { code: "PT", name: "Portogallo" },
  { code: "NL", name: "Paesi Bassi" },
  { code: "BE", name: "Belgio" },
  { code: "CH", name: "Svizzera" },
  { code: "AT", name: "Austria" },
  { code: "IE", name: "Irlanda" },
  { code: "SE", name: "Svezia" },
  { code: "NO", name: "Norvegia" },
  { code: "DK", name: "Danimarca" },
  { code: "FI", name: "Finlandia" },
  { code: "PL", name: "Polonia" },
  { code: "CZ", name: "Repubblica Ceca" },
  { code: "GR", name: "Grecia" },
  { code: "TR", name: "Turchia" },
  { code: "JP", name: "Giappone" },
  { code: "KR", name: "Corea del Sud" },
  { code: "CN", name: "Cina" },
  { code: "IN", name: "India" },
  { code: "BR", name: "Brasile" },
  { code: "MX", name: "Messico" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "NZ", name: "Nuova Zelanda" },
  { code: "RU", name: "Russia" },
];

export const ARTWORK_SIZE_MIN = 500;
export const ARTWORK_SIZE_MAX = 3000;
export const ARTWORK_SIZE_DEFAULT = 1500;
export const SEARCH_LIMIT_MIN = 1;
export const SEARCH_LIMIT_MAX = 50;

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function sanitizeMetadataProvider(value: unknown): MetadataProvider {
  return value === "apple" || value === "deezer"
    ? value
    : DEFAULT_SETTINGS.metadataProvider;
}

function sanitizeLyricsStorage(value: unknown): LyricsStorage {
  return value === "embedded" || value === "sidecar" || value === "both"
    ? value
    : DEFAULT_SETTINGS.lyricsStorage;
}

function sanitizeLyricsProvider(value: unknown): LyricsProvider {
  return isLyricsProvider(value) ? value : DEFAULT_SETTINGS.lyricsProvider;
}

function sanitizeText(value: unknown, fallback: string, maxLength: number): string {
  if (typeof value !== "string") {
    return fallback;
  }
  return value
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, maxLength);
}

function sanitizeFeaturingPlacement(value: unknown): FeaturingPlacement {
  return value === "artist" ? "artist" : "title";
}

function sanitizeFeaturingLabel(value: unknown): FeaturingLabel {
  if (value === "ft" || value === "ft.") {
    return "ft.";
  }
  return value === "featuring" ? "featuring" : "feat.";
}

function sanitizeCountry(value: unknown): string {
  if (typeof value !== "string") {
    return DEFAULT_SETTINGS.country;
  }
  const code = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : DEFAULT_SETTINGS.country;
}

function sanitizeFields(value: unknown): FieldId[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_SETTINGS.fields];
  }
  const valid = value.filter(isFieldId);
  return normalizeFieldList(valid);
}

function sanitizeRenameTemplate(value: unknown): string {
  if (typeof value !== "string") {
    return DEFAULT_SETTINGS.renameTemplate;
  }
  const template = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
  return template.length > 0 ? template : DEFAULT_SETTINGS.renameTemplate;
}

/** Coerce arbitrary input (e.g. parsed localStorage) into valid settings. */
export function sanitizeSettings(input: unknown): AppSettings {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const token =
    typeof raw.geniusToken === "string"
      ? raw.geniusToken.trim().slice(0, 500)
      : DEFAULT_SETTINGS.geniusToken;
  return {
    metadataProvider: sanitizeMetadataProvider(raw.metadataProvider),
    country: sanitizeCountry(raw.country),
    searchLimit: clampNumber(raw.searchLimit, DEFAULT_SETTINGS.searchLimit, SEARCH_LIMIT_MIN, SEARCH_LIMIT_MAX),
    fields: sanitizeFields(raw.fields),
    removeUnselectedTags: asBoolean(raw.removeUnselectedTags, DEFAULT_SETTINGS.removeUnselectedTags),
    artworkSize: clampNumber(raw.artworkSize, DEFAULT_SETTINGS.artworkSize, ARTWORK_SIZE_MIN, ARTWORK_SIZE_MAX),
    lyricsProvider: sanitizeLyricsProvider(raw.lyricsProvider),
    lyricsFallbackEnabled: asBoolean(
      raw.lyricsFallbackEnabled,
      DEFAULT_SETTINGS.lyricsFallbackEnabled,
    ),
    geniusToken: token,
    musixmatchApiKey: sanitizeText(
      raw.musixmatchApiKey,
      DEFAULT_SETTINGS.musixmatchApiKey,
      200,
    ),
    customLyricsSiteName: sanitizeText(
      raw.customLyricsSiteName,
      DEFAULT_SETTINGS.customLyricsSiteName,
      60,
    ),
    customLyricsUrlTemplate: sanitizeText(
      raw.customLyricsUrlTemplate,
      DEFAULT_SETTINGS.customLyricsUrlTemplate,
      1000,
    ),
    customLyricsSelector: sanitizeText(
      raw.customLyricsSelector,
      DEFAULT_SETTINGS.customLyricsSelector,
      300,
    ),
    lyricsStorage: sanitizeLyricsStorage(raw.lyricsStorage),
    autoFetchLyrics: asBoolean(raw.autoFetchLyrics, DEFAULT_SETTINGS.autoFetchLyrics),
    preferExplicit: asBoolean(raw.preferExplicit, DEFAULT_SETTINGS.preferExplicit),
    preferDeluxe: asBoolean(raw.preferDeluxe, DEFAULT_SETTINGS.preferDeluxe),
    stripSingleSuffix: asBoolean(raw.stripSingleSuffix, DEFAULT_SETTINGS.stripSingleSuffix),
    useVariousArtistsForMultiArtistAlbums: asBoolean(
      raw.useVariousArtistsForMultiArtistAlbums,
      DEFAULT_SETTINGS.useVariousArtistsForMultiArtistAlbums,
    ),
    featuringPlacement: sanitizeFeaturingPlacement(raw.featuringPlacement),
    featuringLabel: sanitizeFeaturingLabel(raw.featuringLabel),
    backupBeforeWrite: asBoolean(raw.backupBeforeWrite, DEFAULT_SETTINGS.backupBeforeWrite),
    autoRenameFiles: asBoolean(raw.autoRenameFiles, DEFAULT_SETTINGS.autoRenameFiles),
    renameTemplate: sanitizeRenameTemplate(raw.renameTemplate),
    writeId3v1: asBoolean(raw.writeId3v1, DEFAULT_SETTINGS.writeId3v1),
    recursiveScan: asBoolean(raw.recursiveScan, DEFAULT_SETTINGS.recursiveScan),
    autoSearchOnSelect: asBoolean(raw.autoSearchOnSelect, DEFAULT_SETTINGS.autoSearchOnSelect),
  };
}

type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): SettingsStorage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadSettings(storage: SettingsStorage | null = defaultStorage()): AppSettings {
  if (!storage) {
    return { ...DEFAULT_SETTINGS, fields: [...DEFAULT_SETTINGS.fields] };
  }
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS, fields: [...DEFAULT_SETTINGS.fields] };
    }
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS, fields: [...DEFAULT_SETTINGS.fields] };
  }
}

export function saveSettings(
  settings: AppSettings,
  storage: SettingsStorage | null = defaultStorage(),
): AppSettings {
  const clean = sanitizeSettings(settings);
  if (storage) {
    try {
      storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Storage can be unavailable (private mode / quota); settings stay in memory.
    }
  }
  return clean;
}

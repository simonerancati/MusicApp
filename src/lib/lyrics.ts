import type { AppSettings, LyricsProvider, LyricsRequest } from "../types";

export interface LyricsProviderOption {
  value: LyricsProvider;
  label: string;
  hint: string;
}

export const LYRICS_PROVIDER_OPTIONS: LyricsProviderOption[] = [
  {
    value: "genius",
    label: "Genius",
    hint: "Ricerca pubblica o API ufficiale con token.",
  },
  {
    value: "musixmatch",
    label: "Musixmatch",
    hint: "Sito pubblico firmato o API con chiave.",
  },
  {
    value: "lrclib",
    label: "LRCLIB",
    hint: "Database aperto, nessuna chiave richiesta.",
  },
  {
    value: "lyricsovh",
    label: "Lyrics.ovh",
    hint: "API pubblica, nessuna chiave richiesta.",
  },
  {
    value: "custom",
    label: "Sito personalizzato",
    hint: "URL e selettore CSS configurabili.",
  },
];

export const BUILTIN_LYRICS_PROVIDERS: LyricsProvider[] = [
  "genius",
  "musixmatch",
  "lrclib",
  "lyricsovh",
];

export const CUSTOM_LYRICS_SITE_PLACEHOLDERS = [
  { token: "{artist}", label: "Artista (URL-encoded)" },
  { token: "{title}", label: "Titolo (URL-encoded)" },
  { token: "{query}", label: "Titolo e artista" },
  { token: "{artist_slug}", label: "Artista in minuscolo con trattini" },
  { token: "{title_slug}", label: "Titolo in minuscolo con trattini" },
];

export function isLyricsProvider(value: unknown): value is LyricsProvider {
  return (
    value === "genius" ||
    value === "musixmatch" ||
    value === "lrclib" ||
    value === "lyricsovh" ||
    value === "custom"
  );
}

export function lyricsProviderLabel(provider: LyricsProvider): string {
  return LYRICS_PROVIDER_OPTIONS.find((option) => option.value === provider)?.label ?? "Genius";
}

/** Name shown in the UI, using the custom site's configured name when set. */
export function lyricsProviderDisplayName(
  settings: Pick<AppSettings, "lyricsProvider" | "customLyricsSiteName">,
): string {
  if (settings.lyricsProvider === "custom") {
    const name = settings.customLyricsSiteName.trim();
    return name.length > 0 ? name : "Sito personalizzato";
  }
  return lyricsProviderLabel(settings.lyricsProvider);
}

/**
 * Providers attempted in order. The selected provider always comes first; when
 * fallback is enabled the other built-in sites follow. A custom site is never
 * added implicitly.
 */
export function lyricsFallbackOrder(
  selected: LyricsProvider,
  fallbackEnabled: boolean,
): LyricsProvider[] {
  if (!fallbackEnabled) {
    return [selected];
  }
  return [selected, ...BUILTIN_LYRICS_PROVIDERS.filter((provider) => provider !== selected)];
}

export function buildLyricsRequest(
  settings: Pick<
    AppSettings,
    | "lyricsProvider"
    | "lyricsFallbackEnabled"
    | "geniusToken"
    | "musixmatchApiKey"
    | "customLyricsSiteName"
    | "customLyricsUrlTemplate"
    | "customLyricsSelector"
  >,
  title: string,
  artist: string,
): LyricsRequest {
  return {
    provider: settings.lyricsProvider,
    title,
    artist,
    fallback: settings.lyricsFallbackEnabled,
    geniusToken: settings.geniusToken.trim(),
    musixmatchApiKey: settings.musixmatchApiKey.trim(),
    customSiteName: settings.customLyricsSiteName.trim(),
    customUrlTemplate: settings.customLyricsUrlTemplate.trim(),
    customSelector: settings.customLyricsSelector.trim(),
  };
}

export function customLyricsSiteName(
  settings: Pick<AppSettings, "customLyricsSiteName">,
): string {
  const name = settings.customLyricsSiteName.trim();
  return name.length > 0 ? name : "Sito personalizzato";
}

function encodeComponent(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Return an Italian validation error, or null when the template is usable. */
export function validateCustomLyricsTemplate(template: string): string | null {
  const trimmed = template.trim();
  if (trimmed.length === 0) {
    return "Inserisci l'URL della pagina del testo.";
  }
  if (trimmed.length > 1000) {
    return "L'URL è troppo lungo (massimo 1000 caratteri).";
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return "L'URL contiene caratteri non validi.";
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return "L'URL deve iniziare con http:// o https://.";
  }
  const sample = trimmed
    .replace(/\{title_slug\}/g, "test")
    .replace(/\{artist_slug\}/g, "test")
    .replace(/\{title\}/g, "test")
    .replace(/\{artist\}/g, "test")
    .replace(/\{query\}/g, "test");
  try {
    const parsed = new URL(sample);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return "Inserisci un indirizzo http:// o https:// valido.";
    }
  } catch {
    return "L'URL non è valido.";
  }
  return null;
}

/** Resolve a custom URL template for previews, mirroring the backend rules. */
export function resolveCustomLyricsUrl(
  template: string,
  title: string,
  artist: string,
): string | null {
  if (validateCustomLyricsTemplate(template) !== null) {
    return null;
  }
  const query = `${title.trim()} ${artist.trim()}`.trim();
  const resolved = template
    .trim()
    .replace(/\{title_slug\}/g, slugify(title.trim()))
    .replace(/\{artist_slug\}/g, slugify(artist.trim()))
    .replace(/\{title\}/g, encodeComponent(title.trim()))
    .replace(/\{artist\}/g, encodeComponent(artist.trim()))
    .replace(/\{query\}/g, encodeComponent(query));
  try {
    const parsed = new URL(resolved);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isCustomLyricsConfigured(
  settings: Pick<AppSettings, "customLyricsUrlTemplate">,
): boolean {
  return validateCustomLyricsTemplate(settings.customLyricsUrlTemplate) === null;
}

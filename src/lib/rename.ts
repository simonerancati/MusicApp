import type { TagValues } from "../types";
import { emptyTagValues } from "./fields";

export const DEFAULT_RENAME_TEMPLATE = "{artist} - {album} - {title}";

export interface RenamePlaceholder {
  token: string;
  label: string;
}

export const RENAME_PLACEHOLDERS: RenamePlaceholder[] = [
  { token: "{artist}", label: "Artista" },
  { token: "{album}", label: "Album" },
  { token: "{title}", label: "Titolo" },
  { token: "{trackNumber}", label: "Numero brano" },
  { token: "{year}", label: "Anno" },
  { token: "{genre}", label: "Genere" },
];

const RENAME_FIELD_BY_TOKEN: Record<string, keyof TagValues> = {
  artist: "artist",
  album: "album",
  title: "title",
  tracknumber: "trackNumber",
  year: "year",
  genre: "genre",
};

export const SAMPLE_RENAME_VALUES: TagValues = {
  ...emptyTagValues(),
  title: "Bohemian Rhapsody",
  artist: "Queen",
  album: "A Night at the Opera",
  trackNumber: "11",
  year: "1975",
  genre: "Rock",
};

/** Substitute `{token}` placeholders with the current final tag values. */
export function renderRenameTemplate(template: string, values: TagValues): string {
  return template.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (match, token: string) => {
    const field = RENAME_FIELD_BY_TOKEN[token.toLowerCase()];
    return field ? values[field].trim() : match;
  });
}

function truncateToUtf8Bytes(value: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(value).length <= maxBytes) {
    return value;
  }
  let result = "";
  let bytes = 0;
  for (const char of value) {
    const size = encoder.encode(char).length;
    if (bytes + size > maxBytes) {
      break;
    }
    result += char;
    bytes += size;
  }
  return result;
}

const INVALID_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;

/** Make a safe filename stem (without extension) for macOS, Linux and Windows. */
export function sanitizeFileNameStem(value: string): string {
  let stem = value
    .normalize("NFC")
    .replace(INVALID_FILENAME_CHARS, "_")
    .replace(/\s+/g, " ");

  // Collapse separators left behind when a placeholder value is empty.
  stem = stem.replace(/(?:\s*-\s*){2,}/g, " - ");
  stem = stem.replace(/^[\s.\-]+|[\s.\-]+$/g, "");
  stem = stem.replace(/\s+/g, " ");
  stem = truncateToUtf8Bytes(stem, 200).replace(/[\s.\-]+$/g, "");

  if (stem === "." || stem === "..") {
    return "";
  }
  return stem;
}

/** Build the complete new file name (stem + original extension), or null if empty. */
export function buildRenameFileName(
  template: string,
  values: TagValues,
  extension: string,
): string | null {
  const stem = sanitizeFileNameStem(renderRenameTemplate(template, values));
  if (!stem) {
    return null;
  }
  const ext = extension.replace(/^\.+/, "").trim();
  return ext ? `${stem}.${ext}` : stem;
}

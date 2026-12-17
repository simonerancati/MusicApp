import type { FieldId, TagSnapshot, TagValues, TextFieldId } from "../types";

export interface FieldDef {
  id: FieldId;
  label: string;
  hint: string;
  numeric?: boolean;
  year?: boolean;
  multiline?: boolean;
}

export const FIELD_DEFS: FieldDef[] = [
  { id: "title", label: "Titolo", hint: "TIT2 / TITLE" },
  { id: "artist", label: "Artista", hint: "TPE1 / ARTIST" },
  { id: "album", label: "Album", hint: "TALB / ALBUM" },
  { id: "albumArtist", label: "Album Artist", hint: "TPE2 / ALBUMARTIST" },
  { id: "trackNumber", label: "Numero brano", hint: "TRCK / TRACKNUMBER", numeric: true },
  { id: "trackTotal", label: "Totale brani", hint: "TRCK / TRACKTOTAL", numeric: true },
  { id: "discNumber", label: "Numero disco", hint: "TPOS / DISCNUMBER", numeric: true },
  { id: "discTotal", label: "Totale dischi", hint: "TPOS / DISCTOTAL", numeric: true },
  { id: "year", label: "Anno", hint: "TDRC / DATE", year: true },
  { id: "genre", label: "Genere", hint: "TCON / GENRE" },
  { id: "composer", label: "Compositore", hint: "TCOM / COMPOSER" },
  { id: "comment", label: "Commento", hint: "COMM / COMMENT" },
  { id: "lyrics", label: "Testo", hint: "USLT / LYRICS", multiline: true },
  { id: "isrc", label: "ISRC", hint: "TSRC / ISRC" },
  { id: "artwork", label: "Copertina", hint: "APIC / METADATA_BLOCK_PICTURE" },
];

export const ALL_FIELD_IDS: FieldId[] = FIELD_DEFS.map((def) => def.id);

export const TEXT_FIELD_IDS: TextFieldId[] = FIELD_DEFS.filter(
  (def) => def.id !== "artwork",
).map((def) => def.id as TextFieldId);

const FIELD_BY_ID = new Map<FieldId, FieldDef>(FIELD_DEFS.map((def) => [def.id, def]));

export function isFieldId(value: unknown): value is FieldId {
  return typeof value === "string" && FIELD_BY_ID.has(value as FieldId);
}

export function fieldDef(id: FieldId): FieldDef {
  const def = FIELD_BY_ID.get(id);
  if (!def) {
    throw new Error(`Campo sconosciuto: ${id}`);
  }
  return def;
}

export function fieldLabel(id: FieldId): string {
  return FIELD_BY_ID.get(id)?.label ?? id;
}

export function isTextField(id: FieldId): id is TextFieldId {
  return id !== "artwork";
}

/** Read a text field from a tag snapshot as an editable string. */
export function snapshotValue(tags: TagSnapshot, field: TextFieldId): string {
  switch (field) {
    case "trackNumber":
      return tags.trackNumber != null ? String(tags.trackNumber) : "";
    case "trackTotal":
      return tags.trackTotal != null ? String(tags.trackTotal) : "";
    case "discNumber":
      return tags.discNumber != null ? String(tags.discNumber) : "";
    case "discTotal":
      return tags.discTotal != null ? String(tags.discTotal) : "";
    default:
      return tags[field] ?? "";
  }
}

export function emptyTagValues(): TagValues {
  return {
    title: "",
    artist: "",
    album: "",
    albumArtist: "",
    trackNumber: "",
    trackTotal: "",
    discNumber: "",
    discTotal: "",
    year: "",
    genre: "",
    composer: "",
    comment: "",
    lyrics: "",
    isrc: "",
  };
}

export function valuesFromSnapshot(tags: TagSnapshot): TagValues {
  return {
    title: snapshotValue(tags, "title"),
    artist: snapshotValue(tags, "artist"),
    album: snapshotValue(tags, "album"),
    albumArtist: snapshotValue(tags, "albumArtist"),
    trackNumber: snapshotValue(tags, "trackNumber"),
    trackTotal: snapshotValue(tags, "trackTotal"),
    discNumber: snapshotValue(tags, "discNumber"),
    discTotal: snapshotValue(tags, "discTotal"),
    year: snapshotValue(tags, "year"),
    genre: snapshotValue(tags, "genre"),
    composer: snapshotValue(tags, "composer"),
    comment: snapshotValue(tags, "comment"),
    lyrics: snapshotValue(tags, "lyrics"),
    isrc: snapshotValue(tags, "isrc"),
  };
}

/** Order and de-duplicate a list of field ids using the canonical field order. */
export function normalizeFieldList(fields: readonly FieldId[]): FieldId[] {
  const selected = new Set(fields);
  return ALL_FIELD_IDS.filter((id) => selected.has(id));
}

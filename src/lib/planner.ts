import type {
  AppSettings,
  ApplyTagsRequest,
  FieldId,
  TagValues,
  TrackDraft,
  TrackFileInfo,
} from "../types";
import {
  FIELD_DEFS,
  TEXT_FIELD_IDS,
  emptyTagValues,
  normalizeFieldList,
  snapshotValue,
} from "./fields";
import { formatBytes, truncateText } from "./format";
import { backupPathFor, initialValues, lrcPathFor, pathWithFileName } from "./normalize";
import { buildRenameFileName } from "./rename";
import { providerLabel } from "./providers";

export type PreviewKind = "write" | "remove" | "artwork" | "sidecar" | "rename";

export interface PreviewChange {
  field: FieldId | "lyricsSidecar" | "fileName" | "extraTag";
  label: string;
  before: string;
  after: string;
  kind: PreviewKind;
}

export interface TrackPlan {
  path: string;
  fileName: string;
  finalPath: string;
  renameTo: string | null;
  request: ApplyTagsRequest;
  changes: PreviewChange[];
  errors: string[];
  writtenCount: number;
  removedCount: number;
  backupPath: string | null;
  sidecarPath: string | null;
}

export function createDraft(track: TrackFileInfo, settings: AppSettings): TrackDraft {
  return {
    values: initialValues(track),
    selectedFields: normalizeFieldList(settings.fields),
    selectedApple: null,
    artwork: null,
    lyricsSource: null,
    artworkLoading: false,
    lyricsLoading: false,
    artworkError: null,
    lyricsError: null,
    autoMatchError: null,
    albumCandidates: [],
  };
}

/** Byte length of a data URL payload, or null when it cannot be decoded. */
function dataUrlByteLength(dataUrl: string): number | null {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) {
    return null;
  }
  const meta = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  if (/;base64$/i.test(meta)) {
    const clean = payload.replace(/\s+/g, "");
    if (!clean || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0) {
      return null;
    }
    const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
    return (clean.length * 3) / 4 - padding;
  }
  try {
    return new TextEncoder().encode(decodeURIComponent(payload)).length;
  } catch {
    return null;
  }
}

/** Whether the downloaded artwork has the same MIME type and byte size as the file's tag. */
function artworkMatchesExisting(
  track: TrackFileInfo,
  artwork: { dataUrl: string; mime: string },
): boolean {
  return (
    track.tags.hasArtwork &&
    track.tags.artworkMime === artwork.mime &&
    track.tags.artworkBytes != null &&
    track.tags.artworkBytes === dataUrlByteLength(artwork.dataUrl)
  );
}

function trimValues(values: TagValues): TagValues {
  return {
    title: values.title.trim(),
    artist: values.artist.trim(),
    album: values.album.trim(),
    albumArtist: values.albumArtist.trim(),
    trackNumber: values.trackNumber.trim(),
    trackTotal: values.trackTotal.trim(),
    discNumber: values.discNumber.trim(),
    discTotal: values.discTotal.trim(),
    year: values.year.trim(),
    genre: values.genre.trim(),
    composer: values.composer.trim(),
    comment: values.comment.trim(),
    lyrics: values.lyrics.trim(),
    isrc: values.isrc.trim(),
  };
}

/** Tags as they will be after applying: selected values written, others kept or removed. */
function effectiveTagValues(
  track: TrackFileInfo,
  values: TagValues,
  selected: Set<FieldId>,
  removeUnselectedTags: boolean,
): TagValues {
  const result = emptyTagValues();
  for (const id of TEXT_FIELD_IDS) {
    if (selected.has(id)) {
      result[id] = values[id];
    } else if (!removeUnselectedTags) {
      result[id] = snapshotValue(track.tags, id).trim();
    }
  }
  return result;
}

function validateNumberField(label: string, value: string): string | null {
  if (!/^\d+$/.test(value) || Number(value) > 4_294_967_295) {
    return `Valore non valido per ${label}: "${value}" (atteso un numero intero).`;
  }
  return null;
}

function validateYearField(value: string): string | null {
  const head = value.slice(0, 4);
  if (!/^\d{4}$/.test(head)) {
    return `Valore non valido per Anno: "${value}" (atteso un anno a 4 cifre).`;
  }
  return null;
}

/**
 * Compute the exact request that will be sent to the backend plus a preview of
 * what changes on disk, including removals and validation errors.
 */
export function buildTrackPlan(
  track: TrackFileInfo,
  draft: TrackDraft,
  settings: AppSettings,
): TrackPlan {
  const errors: string[] = [];
  if (track.error) {
    errors.push(track.error);
  }

  const selected = new Set<FieldId>(draft.selectedFields);
  const lyricsSelected = selected.has("lyrics");
  const lyricsStorage = settings.lyricsStorage;
  const sidecarFlag = lyricsSelected && lyricsStorage !== "embedded";
  const embeddedLyricsSelected = lyricsSelected && lyricsStorage !== "sidecar";

  const values = trimValues(draft.values);
  const changes: PreviewChange[] = [];
  let writtenCount = 0;
  let removedCount = 0;

  let renameTo: string | null = null;
  let finalPath = track.path;
  if (settings.autoRenameFiles) {
    const effective = effectiveTagValues(
      track,
      values,
      selected,
      settings.removeUnselectedTags,
    );
    const generated = buildRenameFileName(
      settings.renameTemplate,
      effective,
      track.extension,
    );
    if (!generated) {
      errors.push(
        "Impossibile generare il nuovo nome del file: controlla il modello di rinomina nelle impostazioni.",
      );
    } else if (generated !== track.fileName) {
      renameTo = generated;
      finalPath = pathWithFileName(track.path, generated);
      changes.push({
        field: "fileName",
        label: "Nome file",
        before: track.fileName,
        after: generated,
        kind: "rename",
      });
    }
  }

  for (const def of FIELD_DEFS) {
    if (def.id === "artwork") {
      continue;
    }
    const id = def.id;
    const oldRaw = snapshotValue(track.tags, id).trim();
    const newValue = values[id];
    const isSelected = selected.has(id);

    if (id === "lyrics" && isSelected && lyricsStorage === "sidecar") {
      if (oldRaw) {
        changes.push({
          field: "lyrics",
          label: "Testo (incorporato)",
          before: truncateText(oldRaw),
          after: "",
          kind: "remove",
        });
        removedCount += 1;
      }
      if (newValue) {
        changes.push({
          field: "lyricsSidecar",
          label: "Testo (.lrc)",
          before: "",
          after: lrcPathFor(finalPath),
          kind: "sidecar",
        });
      }
      continue;
    }

    if (isSelected) {
      if (newValue) {
        if (def.numeric) {
          const error = validateNumberField(def.label, newValue);
          if (error) errors.push(error);
        } else if (def.year) {
          const error = validateYearField(newValue);
          if (error) errors.push(error);
        }
        writtenCount += 1;
        if (oldRaw !== newValue) {
          changes.push({
            field: id,
            label: def.label,
            before: truncateText(oldRaw),
            after: truncateText(newValue),
            kind: "write",
          });
        }
      } else if (oldRaw) {
        changes.push({
          field: id,
          label: def.label,
          before: truncateText(oldRaw),
          after: "",
          kind: "remove",
        });
        removedCount += 1;
      }
    } else if (settings.removeUnselectedTags && oldRaw) {
      changes.push({
        field: id,
        label: def.label,
        before: truncateText(oldRaw),
        after: "",
        kind: "remove",
      });
      removedCount += 1;
    }

    if (id === "lyrics" && isSelected && lyricsStorage === "both" && newValue) {
      changes.push({
        field: "lyricsSidecar",
        label: "Testo (.lrc)",
        before: "",
        after: lrcPathFor(finalPath),
        kind: "sidecar",
      });
    }
  }

  const artworkSelected = selected.has("artwork");
  const artwork = draft.artwork;
  if (artworkSelected) {
    if (artwork) {
      const currentDetails = track.tags.hasArtwork
        ? [
            track.tags.artworkMime ?? "immagine",
            track.tags.artworkBytes != null ? formatBytes(track.tags.artworkBytes) : null,
          ]
            .filter(Boolean)
            .join(", ")
        : "";
      if (!artworkMatchesExisting(track, artwork)) {
        changes.push({
          field: "artwork",
          label: "Copertina",
          before: track.tags.hasArtwork ? `Copertina attuale (${currentDetails})` : "Nessuna copertina",
          after: `${artwork.width}×${artwork.height}px (${artwork.mime})`,
          kind: "artwork",
        });
      }
      writtenCount += 1;
    } else {
      errors.push(
        `Copertina selezionata ma non ancora scaricata. Scegli un risultato ${providerLabel(settings.metadataProvider)} o deseleziona il campo Copertina.`,
      );
    }
  } else if (settings.removeUnselectedTags && track.tags.hasArtwork) {
    changes.push({
      field: "artwork",
      label: "Copertina",
      before: track.tags.hasArtwork
        ? `Copertina attuale (${track.tags.artworkMime ?? "immagine"})`
        : "",
      after: "",
      kind: "remove",
    });
    removedCount += 1;
  }

  if (settings.removeUnselectedTags) {
    for (const tag of track.tags.extraTags ?? []) {
      const value = tag.value.trim();
      if (!value) {
        continue;
      }
      changes.push({
        field: "extraTag",
        label: `Altro tag: ${tag.key}`,
        before: truncateText(value),
        after: "",
        kind: "remove",
      });
      removedCount += 1;
    }
  }

  const requestFields: string[] = [];
  for (const def of FIELD_DEFS) {
    const id = def.id;
    if (id === "lyrics") {
      if (embeddedLyricsSelected) requestFields.push("lyrics");
      continue;
    }
    if (selected.has(id)) {
      requestFields.push(id);
    }
  }

  const sidecarPath = sidecarFlag && values.lyrics ? lrcPathFor(finalPath) : null;
  const backupPath = settings.backupBeforeWrite ? backupPathFor(track.path) : null;

  const request: ApplyTagsRequest = {
    path: track.path,
    fields: requestFields,
    values,
    artworkDataUrl: artworkSelected && artwork ? artwork.dataUrl : null,
    artworkSize: artworkSelected && artwork ? artwork.width : settings.artworkSize,
    removeUnselectedTags: settings.removeUnselectedTags,
    backup: settings.backupBeforeWrite,
    sidecarLyrics: sidecarFlag,
    renameFileName: renameTo,
    writeId3v1: settings.writeId3v1,
  };

  return {
    path: track.path,
    fileName: track.fileName,
    finalPath,
    renameTo,
    request,
    changes,
    errors,
    writtenCount,
    removedCount,
    backupPath,
    sidecarPath,
  };
}

export function planHasWriteChanges(plan: TrackPlan): boolean {
  return plan.changes.some((change) => change.kind !== "remove");
}

/** Flag batch plans whose rename destination collides with another plan's target. */
export function markPlanTargetConflicts(plans: TrackPlan[]): TrackPlan[] {
  const targetCounts = new Map<string, number>();
  for (const plan of plans) {
    if (plan.errors.length > 0) {
      continue;
    }
    const key = plan.finalPath.toLowerCase();
    targetCounts.set(key, (targetCounts.get(key) ?? 0) + 1);
  }
  return plans.map((plan) => {
    if (plan.errors.length > 0 || !plan.renameTo) {
      return plan;
    }
    const key = plan.finalPath.toLowerCase();
    if ((targetCounts.get(key) ?? 0) > 1) {
      return {
        ...plan,
        errors: [
          ...plan.errors,
          `Il nuovo nome file "${plan.renameTo}" è già usato da un altro brano di questa operazione.`,
        ],
      };
    }
    return plan;
  });
}

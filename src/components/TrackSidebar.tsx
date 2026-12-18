import { useEffect, useMemo, useRef, useState } from "react";
import type { AppSettings, BatchProgress, TrackDraft, TrackFileInfo } from "../types";
import { AlertIcon, SearchIcon, SparklesIcon, SpinnerIcon } from "./Icons";
import { formatBytes } from "../lib/format";
import {
  adjacentTrackPath,
  arrowNavigationDirection,
  isEditableTarget,
  type TrackNavigationDirection,
} from "../lib/navigation";
import { buildTrackPlan } from "../lib/planner";

interface TrackSidebarProps {
  tracks: TrackFileInfo[];
  activePath: string | null;
  drafts: Record<string, TrackDraft>;
  settings: AppSettings;
  busy: BatchProgress | null;
  onSelect: (path: string) => void;
  onAutoMatchAll: () => void;
}

export function TrackSidebar({
  tracks,
  activePath,
  drafts,
  settings,
  busy,
  onSelect,
  onAutoMatchAll,
}: TrackSidebarProps) {
  const [filter, setFilter] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const pendingCount = useMemo(
    () =>
      tracks.filter((track) => {
        const draft = drafts[track.path];
        return draft != null && draft.albumCandidates.length > 0 && !draft.selectedApple;
      }).length,
    [tracks, drafts],
  );

  const filtered = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) {
      return tracks;
    }
    return tracks.filter((track) => {
      const draft = drafts[track.path];
      const haystack = [
        track.fileName,
        track.tags.title ?? "",
        track.tags.artist ?? "",
        track.tags.album ?? "",
        draft?.values.title ?? "",
        draft?.values.artist ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [tracks, drafts, filter]);

  const navigateTracks = (direction: TrackNavigationDirection): boolean => {
    if (filtered.length === 0) {
      return false;
    }
    const paths = filtered.map((track) => track.path);
    const nextPath = adjacentTrackPath(paths, activePath, direction);
    if (!nextPath) {
      return false;
    }
    const nextIndex = paths.indexOf(nextPath);
    onSelect(nextPath);
    const button = listRef.current?.querySelectorAll<HTMLButtonElement>(".track-item")[nextIndex];
    button?.focus();
    button?.scrollIntoView?.({ block: "nearest" });
    return true;
  };

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const direction = arrowNavigationDirection(event);
      if (!direction || event.defaultPrevented || isEditableTarget(event.target)) {
        return;
      }
      // Never change the selected track while a modal (settings, chooser,
      // confirmation) is open.
      if (document.querySelector('[role="dialog"]')) {
        return;
      }
      if (navigateTracks(direction)) {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <div className="sidebar-title-row">
          <span className="sidebar-title">Brani</span>
          <span className="count-pill">{tracks.length}</span>
          {pendingCount > 0 && (
            <span className="count-pill count-pill-warn" title="Brani con più album tra cui scegliere">
              {pendingCount} da scegliere
            </span>
          )}
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-small sidebar-automatch"
          onClick={onAutoMatchAll}
          disabled={tracks.length === 0 || busy != null}
        >
          {busy?.cancelable ? <SpinnerIcon size={14} /> : <SparklesIcon size={15} />}
          Auto-match tutti
        </button>
        <div className="sidebar-search">
          <SearchIcon size={15} />
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Filtra brani…"
            aria-label="Filtra brani"
          />
        </div>
      </div>

      <div
        className="track-list"
        role="list"
        aria-label="Elenco brani: freccia su e giù per cambiare brano"
        ref={listRef}
      >
        {tracks.length === 0 && (
          <div className="sidebar-empty">
            <p>Nessun brano importato.</p>
            <small>Importa file MP3/FLAC o una cartella per iniziare.</small>
          </div>
        )}
        {tracks.length > 0 && filtered.length === 0 && (
          <div className="sidebar-empty">
            <p>Nessun risultato.</p>
            <small>Prova con un altro filtro.</small>
          </div>
        )}
        {filtered.map((track) => {
          const draft = drafts[track.path];
          const needsChoice =
            draft != null && draft.albumCandidates.length > 0 && !draft.selectedApple;
          const title =
            track.tags.title?.trim() || draft?.values.title.trim() || track.fileName;
          const artist =
            track.tags.artist?.trim() || draft?.values.artist.trim() || "";
          const isActive = track.path === activePath;
          const waitingForAssets =
            draft != null &&
            ((draft.artworkLoading && draft.selectedFields.includes("artwork")) ||
              (draft.lyricsLoading && draft.selectedFields.includes("lyrics")));
          const unchangedMatch =
            draft?.selectedApple != null &&
            !waitingForAssets &&
            (() => {
              const plan = buildTrackPlan(track, draft, settings);
              return plan.errors.length === 0 && plan.changes.length === 0;
            })();
          return (
            <button
              key={track.path}
              type="button"
              role="listitem"
              className={`track-item ${isActive ? "is-active" : ""}`}
              onClick={() => onSelect(track.path)}
              title={track.path}
            >
              <div className="track-item-top">
                <span className="track-title">{title}</span>
                {track.error ? (
                  <span className="badge badge-danger badge-tiny" title={track.error}>
                    <AlertIcon size={12} />
                  </span>
                ) : needsChoice ? (
                  <span className="badge badge-warning badge-tiny">Scegli</span>
                ) : draft?.autoMatchError ? (
                  <span className="badge badge-danger badge-tiny" title={draft.autoMatchError}>
                    <AlertIcon size={12} />
                  </span>
                ) : draft?.selectedApple ? (
                  unchangedMatch ? (
                    <span
                      className="badge badge-neutral badge-tiny"
                      title="Il file contiene già gli stessi dati del match selezionato"
                    >
                      Nessuna modifica
                    </span>
                  ) : (
                    <span className="badge badge-success badge-tiny">Match</span>
                  )
                ) : null}
              </div>
              <div className="track-item-sub">
                <span>{artist || "Artista sconosciuto"}</span>
                <span className="track-item-size">{formatBytes(track.sizeBytes)}</span>
              </div>
              <div className="track-item-meta">
                <span className="format-chip">{track.extension.toUpperCase()}</span>
                <span className="track-file-name">{track.fileName}</span>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

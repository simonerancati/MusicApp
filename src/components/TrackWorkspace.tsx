import type {
  AppleTrack,
  AppSettings,
  BatchProgress,
  FieldId,
  SearchState,
  TextFieldId,
  TrackDraft,
  TrackFileInfo,
} from "../types";
import { formatBytes } from "../lib/format";
import { providerLabel } from "../lib/providers";
import { MetadataForm } from "./MetadataForm";
import { LyricsCard } from "./LyricsCard";
import { ArtworkCard } from "./ArtworkCard";
import { AppleSearchPanel } from "./AppleSearchPanel";
import {
  AlertIcon,
  CheckIcon,
  DiscIcon,
  FileIcon,
  SparklesIcon,
  SpinnerIcon,
} from "./Icons";

interface TrackWorkspaceProps {
  track: TrackFileInfo;
  draft: TrackDraft;
  search: SearchState;
  settings: AppSettings;
  busy: BatchProgress | null;
  onChangeValue: (field: TextFieldId, value: string) => void;
  onToggleField: (field: FieldId) => void;
  onSelectAllFields: () => void;
  onClearFields: () => void;
  onQueryChange: (query: string) => void;
  onSearch: () => void;
  onSelectApple: (track: AppleTrack) => void;
  onAutoMatch: () => void;
  onOpenConfirm: () => void;
  onReloadArtwork: () => void;
  onFetchLyrics: () => void;
  onOpenSettings: () => void;
  onOpenAlbumChoice: () => void;
}

export function TrackWorkspace({
  track,
  draft,
  search,
  settings,
  busy,
  onChangeValue,
  onToggleField,
  onSelectAllFields,
  onClearFields,
  onQueryChange,
  onSearch,
  onSelectApple,
  onAutoMatch,
  onOpenConfirm,
  onReloadArtwork,
  onFetchLyrics,
  onOpenSettings,
  onOpenAlbumChoice,
}: TrackWorkspaceProps) {
  const displayTitle = draft.values.title.trim() || track.fileName;
  const pendingChoice = draft.albumCandidates.length > 0 && !draft.selectedApple;

  return (
    <div className="workspace">
      <header className="workspace-head">
        <div className="workspace-file">
          <div className="workspace-title-row">
            <h1 title={displayTitle}>{displayTitle}</h1>
            <span className="format-chip">{track.extension.toUpperCase()}</span>
            <span className="file-meta">{formatBytes(track.sizeBytes)}</span>
          </div>
          <div className="workspace-path" title={track.path}>
            <FileIcon size={13} />
            <span>{track.path}</span>
          </div>
        </div>
        <div className="workspace-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onAutoMatch}
            disabled={busy != null}
            title={`Cerca su ${providerLabel(settings.metadataProvider)} usando i metadati del file e applica il match migliore`}
          >
            {busy?.cancelable ? <SpinnerIcon size={15} /> : <SparklesIcon size={15} />}
            Match automatico
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onOpenConfirm}
            disabled={busy != null}
          >
            <CheckIcon size={16} />
            Applica brano
          </button>
        </div>
      </header>

      <div className="workspace-scroll">
        <div className="workspace-banners">
          {track.error && (
            <div className="inline-alert">
              <AlertIcon size={16} />
              <span>{track.error}</span>
            </div>
          )}
          {draft.autoMatchError && (
            <div className="inline-alert inline-alert-warning">
              <AlertIcon size={16} />
              <span>Match automatico: {draft.autoMatchError}</span>
            </div>
          )}
          {pendingChoice && (
            <div className="inline-alert inline-alert-choice">
              <DiscIcon size={16} />
              <span>
                Questo brano è disponibile in più album. Scegli tu quale usare.
              </span>
              <button type="button" className="btn btn-secondary btn-small" onClick={onOpenAlbumChoice}>
                Scegli album
              </button>
            </div>
          )}
        </div>

        <div className="workspace-grid">
          <div className="workspace-col">
            <MetadataForm
              track={track}
              draft={draft}
              settings={settings}
              onChangeValue={onChangeValue}
              onToggleField={onToggleField}
              onSelectAllFields={onSelectAllFields}
              onClearFields={onClearFields}
            />
            <LyricsCard
              track={track}
              draft={draft}
              settings={settings}
              onChangeLyrics={(value) => onChangeValue("lyrics", value)}
              onToggleField={() => onToggleField("lyrics")}
              onFetchLyrics={onFetchLyrics}
              onOpenSettings={onOpenSettings}
            />
          </div>
          <div className="workspace-col workspace-col-side">
            <ArtworkCard
              track={track}
              draft={draft}
              settings={settings}
              onToggleField={() => onToggleField("artwork")}
              onReload={onReloadArtwork}
            />
            <AppleSearchPanel
              draft={draft}
              search={search}
              settings={settings}
              disabled={busy != null}
              onQueryChange={onQueryChange}
              onSearch={onSearch}
              onSelect={onSelectApple}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

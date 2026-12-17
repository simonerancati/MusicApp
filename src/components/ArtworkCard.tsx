import type { AppSettings, TrackDraft, TrackFileInfo } from "../types";
import { formatBytes } from "../lib/format";
import { openExternal } from "../lib/api";
import { providerLabel, resolveProviderForUrl } from "../lib/providers";
import {
  AlertIcon,
  ExternalLinkIcon,
  ImageIcon,
  RefreshIcon,
  SpinnerIcon,
} from "./Icons";

interface ArtworkCardProps {
  track: TrackFileInfo;
  draft: TrackDraft;
  settings: AppSettings;
  onToggleField: () => void;
  onReload: () => void;
}

export function ArtworkCard({ track, draft, settings, onToggleField, onReload }: ArtworkCardProps) {
  const selected = draft.selectedFields.includes("artwork");
  const { artwork, artworkLoading, artworkError, selectedApple } = draft;
  const oldArtwork = track.tags.hasArtwork
    ? [track.tags.artworkMime ?? "immagine", formatBytes(track.tags.artworkBytes)]
        .filter(Boolean)
        .join(" · ")
    : null;
  const oldRemoved = !selected && settings.removeUnselectedTags && track.tags.hasArtwork;
  const matchedProvider = resolveProviderForUrl(
    selectedApple?.artworkUrl ?? artwork?.sourceUrl,
    settings.metadataProvider,
  );
  const matchedProviderLabel = providerLabel(matchedProvider);
  const dimensionNote =
    artwork && (artwork.width !== settings.artworkSize || artwork.height !== settings.artworkSize)
      ? `${matchedProviderLabel} ha restituito ${artwork.width}×${artwork.height}px invece di ${settings.artworkSize}×${settings.artworkSize}px: l'immagine viene mantenuta così com'è.`
      : null;

  return (
    <section className={`card artwork-card ${selected ? "" : "is-unselected"}`}>
      <header className="card-head card-head-compact">
        <label className="card-check-title">
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleField}
            aria-label="Includi Copertina"
          />
          <h2>Copertina</h2>
        </label>
        {selectedApple && (
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={onReload}
            disabled={artworkLoading}
            title={`Scarica di nuovo la copertina da ${matchedProviderLabel}`}
          >
            <RefreshIcon size={14} />
            Ricarica
          </button>
        )}
      </header>

      <div className="artwork-frame">
        {artworkLoading && (
          <div className="artwork-state">
            <SpinnerIcon size={24} />
            <span>Download copertina…</span>
          </div>
        )}
        {!artworkLoading && artwork && (
          <img className="artwork-image" src={artwork.dataUrl} alt="Copertina selezionata" />
        )}
        {!artworkLoading && !artwork && !artworkError && (
          <div className="artwork-state artwork-placeholder">
            <ImageIcon size={30} />
            <span>Nessuna copertina selezionata</span>
            <small>{`Scegli un risultato ${matchedProviderLabel} per scaricarla.`}</small>
          </div>
        )}
        {!artworkLoading && !artwork && artworkError && (
          <div className="artwork-state artwork-error">
            <AlertIcon size={24} />
            <span>Copertina non disponibile</span>
            <small>{artworkError}</small>
          </div>
        )}
      </div>

      {artwork && (
        <div className="artwork-meta">
          <span className="badge badge-success">
            {artwork.width}×{artwork.height}px
          </span>
          <span className="badge badge-neutral">{artwork.mime.replace("image/", "").toUpperCase()}</span>
          {selectedApple?.trackViewUrl && (
            <button
              type="button"
              className="link-btn"
              onClick={() => void openExternal(selectedApple.trackViewUrl as string)}
            >
              {matchedProviderLabel} <ExternalLinkIcon size={12} />
            </button>
          )}
        </div>
      )}
      {dimensionNote && <p className="artwork-note">{dimensionNote}</p>}

      {oldArtwork && (
        <div className={`old-info ${oldRemoved ? "is-removed" : ""}`}>
          <span>Nel file: {oldArtwork}</span>
          {oldRemoved && <span className="field-old-note">verrà rimossa</span>}
        </div>
      )}
      {!selected && (
        <p className="artwork-note muted">
          {settings.removeUnselectedTags
            ? "Copertina non selezionata: non verrà scritta e quella esistente verrà rimossa."
            : "Copertina non selezionata: la copertina esistente resterà invariata."}
        </p>
      )}
    </section>
  );
}

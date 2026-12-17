import { useMemo, useState } from "react";
import type { AppleTrack, AppSettings } from "../types";
import {
  groupAppleTracksByAlbum,
  isCleanedTrack,
  isDeluxeTrack,
  isExplicitTrack,
  variantLabel,
} from "../lib/matching";
import {
  VARIOUS_ARTISTS,
  isMultiArtistAlbum,
  normalizeAlbumName,
  thumbnailUrl,
} from "../lib/normalize";
import { formatDuration } from "../lib/format";
import { Modal } from "./Modal";
import { CheckIcon, DiscIcon } from "./Icons";

interface AlbumChoiceModalProps {
  fileName: string;
  songTitle: string;
  songArtist: string;
  candidates: AppleTrack[];
  settings: AppSettings;
  remaining: number;
  onChoose: (track: AppleTrack) => void;
  onSkip: () => void;
  onCloseAll: () => void;
}

export function AlbumChoiceModal({
  fileName,
  songTitle,
  songArtist,
  candidates,
  settings,
  remaining,
  onChoose,
  onSkip,
  onCloseAll,
}: AlbumChoiceModalProps) {
  const groups = useMemo(
    () => groupAppleTracksByAlbum(candidates, settings),
    [candidates, settings],
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<AppleTrack | null>(null);

  const selectGroup = (key: string, track: AppleTrack) => {
    setSelectedKey(key);
    setSelectedTrack(track);
  };

  const titleText = songTitle.trim() || fileName;
  const subtitle = (
    <>
      <strong>{titleText}</strong>
      {songArtist.trim() ? ` di ${songArtist.trim()}` : ""} è disponibile in {groups.length}{" "}
      album. Scegli quale usare per i tag.
      {remaining > 1 && (
        <span className="choice-remaining">
          {remaining - 1 === 1
            ? "Ancora 1 brano da scegliere dopo questo."
            : `Ancora ${remaining - 1} brani da scegliere dopo questo.`}
        </span>
      )}
    </>
  );

  return (
    <Modal
      title="Scegli l'album"
      subtitle={subtitle}
      icon={<DiscIcon size={20} />}
      size="xl"
      onClose={onCloseAll}
      footer={
        <>
          <span className="choice-file" title={fileName}>
            {fileName}
          </span>
          <div className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onSkip}>
            Salta questo brano
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selectedTrack}
            onClick={() => selectedTrack && onChoose(selectedTrack)}
          >
            <CheckIcon size={16} />
            Usa questo album
          </button>
        </>
      }
    >
      {groups.length === 0 && (
        <div className="search-state">
          <span>Nessun album disponibile per questo brano.</span>
        </div>
      )}
      <div className="album-choice-grid" role="radiogroup" aria-label="Album disponibili">
        {groups.map((group) => {
          const active = selectedKey === group.key;
          const shown = active && selectedTrack ? selectedTrack : group.tracks[0];
          const albumRaw = shown.album.trim();
          const albumDisplay = settings.stripSingleSuffix ? normalizeAlbumName(albumRaw) : albumRaw;
          const wasSingle =
            settings.stripSingleSuffix && albumDisplay !== albumRaw && /single/i.test(albumRaw);
          const deluxe = isDeluxeTrack(shown);
          const explicit = isExplicitTrack(shown);
          const cleaned = isCleanedTrack(shown);
          const duration = formatDuration(shown.trackTimeMs);
          return (
            <div
              key={group.key}
              className={`album-card ${active ? "is-selected" : ""}`}
              role="radio"
              aria-checked={active}
              tabIndex={0}
              onClick={() => selectGroup(group.key, group.tracks[0])}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  selectGroup(group.key, group.tracks[0]);
                }
              }}
            >
              <div className="album-card-cover">
                <img
                  src={thumbnailUrl(shown.artworkUrl, 300)}
                  alt=""
                  loading="lazy"
                  onError={(event) => {
                    event.currentTarget.style.visibility = "hidden";
                  }}
                />
                {active && (
                  <span className="album-card-check">
                    <CheckIcon size={16} />
                  </span>
                )}
              </div>
              <div className="album-card-body">
                <div className="album-card-title">{albumDisplay || "Album sconosciuto"}</div>
                <div className="album-card-artist">{shown.artist}</div>
                <div className="album-card-badges">
                  {deluxe && <span className="badge badge-accent badge-tiny">Deluxe</span>}
                  {explicit && <span className="badge badge-warning badge-tiny">Explicit</span>}
                  {cleaned && <span className="badge badge-neutral badge-tiny">Clean</span>}
                  {wasSingle && <span className="badge badge-neutral badge-tiny">Singolo</span>}
                  {settings.useVariousArtistsForMultiArtistAlbums && isMultiArtistAlbum(shown) && (
                    <span
                      className="badge badge-info badge-tiny"
                      title={`Album Artist: ${VARIOUS_ARTISTS}`}
                    >
                      {VARIOUS_ARTISTS}
                    </span>
                  )}
                </div>
                <div className="album-card-details">
                  {shown.year && <span>{shown.year}</span>}
                  {shown.trackNumber != null && (
                    <span>
                      Brano {shown.trackNumber}
                      {shown.trackTotal != null ? `/${shown.trackTotal}` : ""}
                    </span>
                  )}
                  {duration && <span>{duration}</span>}
                </div>
                {group.tracks.length > 1 && (
                  <div className="variant-row">
                    <span className="variant-label">Versione:</span>
                    <div className="variant-chips">
                      {group.tracks.map((variant, index) => {
                        const label = variantLabel(variant) || "Standard";
                        const isActiveVariant = active && selectedTrack === variant;
                        return (
                          <button
                            key={`${variant.trackId ?? variant.collectionId ?? "v"}-${index}`}
                            type="button"
                            className={`variant-chip ${isActiveVariant ? "is-active" : ""}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              selectGroup(group.key, variant);
                            }}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

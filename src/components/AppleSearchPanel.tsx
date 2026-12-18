import { useMemo, type FormEvent } from "react";
import type { AppleTrack, AppSettings, SearchState, TrackDraft } from "../types";
import {
  isCleanedTrack,
  isDeluxeTrack,
  isExplicitTrack,
  rankAppleTracks,
} from "../lib/matching";
import { normalizeAlbumName, thumbnailUrl } from "../lib/normalize";
import { providerLabel, providerUsesCountry } from "../lib/providers";
import { formatDuration } from "../lib/format";
import { AlertIcon, CheckIcon, SearchIcon, SpinnerIcon } from "./Icons";

interface AppleSearchPanelProps {
  draft: TrackDraft;
  search: SearchState;
  settings: AppSettings;
  disabled?: boolean;
  onQueryChange: (query: string) => void;
  onSearch: () => void;
  onSelect: (track: AppleTrack) => void;
}

export function AppleSearchPanel({
  draft,
  search,
  settings,
  disabled,
  onQueryChange,
  onSearch,
  onSelect,
}: AppleSearchPanelProps) {
  const ranked = useMemo(
    () =>
      rankAppleTracks(search.results, draft.values.title, draft.values.artist, settings),
    [search.results, draft.values.title, draft.values.artist, settings],
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSearch();
  };

  const provider = settings.metadataProvider;
  const label = providerLabel(provider);
  const usesCountry = providerUsesCountry(provider);

  return (
    <section className="card search-card">
      <header className="card-head card-head-compact">
        <div>
          <h2>{label}</h2>
          <p className="card-sub">
            {usesCountry ? (
              <>
                Store <strong>{settings.country}</strong> · ricerca con i metadati del file
              </>
            ) : (
              <>Catalogo internazionale · ricerca con i metadati del file</>
            )}
          </p>
        </div>
      </header>

      <form className="search-form" onSubmit={handleSubmit}>
        <div className="search-input-wrap">
          <SearchIcon size={15} />
          <input
            className="input"
            value={search.query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Titolo e artista"
            aria-label={`Cerca su ${label}`}
            spellCheck={false}
            autoComplete="off"
          />
        </div>
        <button
          type="submit"
          className="btn btn-primary btn-small"
          disabled={search.loading || disabled}
        >
          {search.loading ? <SpinnerIcon size={14} /> : <SearchIcon size={14} />}
          Cerca
        </button>
      </form>

      <div className="search-results">
        {search.loading && (
          <div className="search-state">
            <SpinnerIcon size={20} />
            <span>{`Ricerca su ${label}…`}</span>
          </div>
        )}
        {!search.loading && search.error && (
          <div className="inline-alert">
            <AlertIcon size={16} />
            <span>{search.error}</span>
          </div>
        )}
        {!search.loading && !search.error && search.searched && ranked.length === 0 && (
          <div className="search-state">
            <span>Nessun risultato trovato.</span>
            <small>
              {usesCountry
                ? "Prova a modificare la query o controlla il paese dello store."
                : "Prova a modificare la query o il titolo/artista del file."}
            </small>
          </div>
        )}
        {!search.loading && !search.error && !search.searched && ranked.length === 0 && (
          <div className="search-state">
            <span>Nessuna ricerca ancora eseguita.</span>
            <small>La query iniziale viene compilata con titolo e artista già presenti nel file.</small>
          </div>
        )}
        {ranked.length > 0 && (
          <div className="results-meta">
            {ranked.length} {ranked.length === 1 ? "risultato" : "risultati"} · album prima
            dei singoli · Explicit/Deluxe in cima
          </div>
        )}
        {ranked.map((result, index) => {
          const isSelected = draft.selectedApple === result;
          const explicit = isExplicitTrack(result);
          const cleaned = isCleanedTrack(result);
          const deluxe = isDeluxeTrack(result);
          const albumRaw = result.album.trim();
          const albumDisplay =
            settings.stripSingleSuffix ? normalizeAlbumName(albumRaw) : albumRaw;
          const wasSingle =
            settings.stripSingleSuffix && albumDisplay !== albumRaw && /single/i.test(albumRaw);
          const duration = formatDuration(result.trackTimeMs);
          return (
            <button
              key={`${result.trackId ?? result.collectionId ?? "r"}-${index}`}
              type="button"
              className={`result-item ${isSelected ? "is-selected" : ""}`}
              onClick={() => onSelect(result)}
              title={`${result.title} — ${result.artist}`}
            >
              <div className="result-cover">
                <img
                  src={thumbnailUrl(result.artworkUrl, 160)}
                  alt=""
                  loading="lazy"
                  onError={(event) => {
                    event.currentTarget.style.visibility = "hidden";
                  }}
                />
                {isSelected && (
                  <span className="result-check">
                    <CheckIcon size={14} />
                  </span>
                )}
              </div>
              <div className="result-info">
                <div className="result-title-row">
                  <strong className="result-title">{result.title}</strong>
                  {deluxe && <span className="badge badge-accent badge-tiny">Deluxe</span>}
                  {explicit && <span className="badge badge-warning badge-tiny">Explicit</span>}
                  {cleaned && <span className="badge badge-neutral badge-tiny">Clean</span>}
                </div>
                <div className="result-artist">{result.artist}</div>
                <div className="result-album">
                  <span>{albumDisplay || "Album sconosciuto"}</span>
                  {wasSingle && <span className="badge badge-neutral badge-tiny">Singolo</span>}
                </div>
                <div className="result-details">
                  {result.year && <span>{result.year}</span>}
                  {result.trackNumber != null && (
                    <span>
                      Brano {result.trackNumber}
                      {result.trackTotal != null ? `/${result.trackTotal}` : ""}
                    </span>
                  )}
                  {duration && <span>{duration}</span>}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

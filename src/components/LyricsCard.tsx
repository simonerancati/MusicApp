import type { AppSettings, TrackDraft, TrackFileInfo } from "../types";
import { lrcPathFor } from "../lib/normalize";
import { buildTrackPlan } from "../lib/planner";
import { openExternal } from "../lib/api";
import {
  lyricsFallbackOrder,
  lyricsProviderDisplayName,
  lyricsProviderLabel,
  validateCustomLyricsTemplate,
} from "../lib/lyrics";
import { AlertIcon, ExternalLinkIcon, LyricsIcon, SearchIcon, SpinnerIcon } from "./Icons";

interface LyricsCardProps {
  track: TrackFileInfo;
  draft: TrackDraft;
  settings: AppSettings;
  onChangeLyrics: (value: string) => void;
  onToggleField: () => void;
  onFetchLyrics: () => void;
  onOpenSettings: () => void;
}

export function LyricsCard({
  track,
  draft,
  settings,
  onChangeLyrics,
  onToggleField,
  onFetchLyrics,
  onOpenSettings,
}: LyricsCardProps) {
  const selected = draft.selectedFields.includes("lyrics");
  const providerName = lyricsProviderDisplayName(settings);
  const fallbackProviders = lyricsFallbackOrder(
    settings.lyricsProvider,
    settings.lyricsFallbackEnabled,
  ).slice(1);
  const fallbackLabel = fallbackProviders.map(lyricsProviderLabel).join(", ");
  const geniusTokenMissing =
    settings.lyricsProvider === "genius" && settings.geniusToken.trim().length === 0;
  const musixmatchKeyMissing =
    settings.lyricsProvider === "musixmatch" && settings.musixmatchApiKey.trim().length === 0;
  const customTemplateError =
    settings.lyricsProvider === "custom"
      ? validateCustomLyricsTemplate(settings.customLyricsUrlTemplate)
      : null;
  const lyrics = draft.values.lyrics;
  const oldLyrics = track.tags.lyrics?.trim() ?? "";
  const willRemoveOld =
    oldLyrics !== "" &&
    ((!selected && settings.removeUnselectedTags) || (selected && lyrics.trim() === ""));
  const storageLabel =
    settings.lyricsStorage === "embedded"
      ? "Incorporato nel file"
      : settings.lyricsStorage === "sidecar"
        ? "Solo file .lrc"
        : "Incorporato + .lrc";
  // Account for the automatic rename setting so the note shows the real .lrc path.
  const lrcPath = lrcPathFor(buildTrackPlan(track, draft, settings).finalPath);

  let storageNote: string;
  if (!selected) {
    storageNote = settings.removeUnselectedTags
      ? "Testo non selezionato: eventuali testi nel file verranno rimossi e non verrà scritto alcun file .lrc."
      : "Testo non selezionato: eventuali testi già presenti restano invariati.";
  } else if (settings.lyricsStorage === "embedded") {
    storageNote = "Il testo verrà incorporato nel file (USLT per MP3, LYRICS per FLAC).";
  } else if (settings.lyricsStorage === "sidecar") {
    storageNote = `Il testo verrà salvato in ${lrcPath}; la copia incorporata viene rimossa.`;
  } else {
    storageNote = `Il testo verrà incorporato nel file e salvato anche in ${lrcPath}.`;
  }

  const charCount = lyrics.trim().length;
  const lineCount = charCount > 0 ? lyrics.trim().split(/\r?\n/).length : 0;

  return (
    <section className={`card lyrics-card ${selected ? "" : "is-unselected"}`}>
      <header className="card-head">
        <div>
          <label className="card-check-title">
            <input
              type="checkbox"
              checked={selected}
              onChange={onToggleField}
              aria-label="Includi Testo"
            />
            <h2>Testo</h2>
            <span className="badge badge-neutral">{storageLabel}</span>
          </label>
          <p className="card-sub">Testi da {providerName}, modificabili manualmente.</p>
        </div>
        <div className="card-head-actions">
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={onFetchLyrics}
            disabled={draft.lyricsLoading}
          >
            {draft.lyricsLoading ? <SpinnerIcon size={14} /> : <SearchIcon size={14} />}
            Cerca su {providerName}
          </button>
        </div>
      </header>

      {geniusTokenMissing && (
        <div className="inline-alert inline-alert-info">
          <AlertIcon size={16} />
          <span>
            Nessun token Genius configurato: il testo viene cercato con la ricerca pubblica di
            Genius.com, senza bisogno di un token.
          </span>
          <button type="button" className="link-btn" onClick={onOpenSettings}>
            Apri impostazioni
          </button>
        </div>
      )}

      {musixmatchKeyMissing && (
        <div className="inline-alert inline-alert-info">
          <AlertIcon size={16} />
          <span>
            Nessuna chiave API Musixmatch configurata: MusicApp usa il sito pubblico di
            Musixmatch. Puoi aggiungere una chiave API nelle impostazioni per usare l'API
            ufficiale.
          </span>
          <button type="button" className="link-btn" onClick={onOpenSettings}>
            Apri impostazioni
          </button>
        </div>
      )}

      {customTemplateError && (
        <div className="inline-alert inline-alert-warning">
          <AlertIcon size={16} />
          <span>
            {customTemplateError}
            {fallbackProviders.length > 0
              ? " Se il sito non è pronto, il fallback proverà gli altri siti integrati."
              : ""}
          </span>
          <button type="button" className="link-btn" onClick={onOpenSettings}>
            Apri impostazioni
          </button>
        </div>
      )}

      <textarea
        className="input lyrics-textarea"
        value={lyrics}
        onChange={(event) => onChangeLyrics(event.target.value)}
        placeholder={`Il testo apparirà qui dopo la ricerca su ${providerName}, oppure incollalo manualmente.`}
        spellCheck={false}
        rows={9}
        aria-label="Testo del brano"
      />

      <div className="lyrics-status">
        <div className="lyrics-status-left">
          {draft.lyricsLoading && (
            <span className="status-line">
              <SpinnerIcon size={13} /> Ricerca testo su {providerName}…
              {fallbackLabel ? ` (poi ${fallbackLabel})` : ""}
            </span>
          )}
          {!draft.lyricsLoading && draft.lyricsError && (
            <span className="status-line status-error">
              <AlertIcon size={13} /> {draft.lyricsError}
            </span>
          )}
          {!draft.lyricsLoading && !draft.lyricsError && draft.lyricsSource && (
            <span className="status-line status-success">
              <LyricsIcon size={13} /> Fonte: {draft.lyricsSource.title} — {draft.lyricsSource.artist}
              {draft.lyricsSource.fallbackUsed && (
                <span className="badge badge-tiny badge-neutral">fallback</span>
              )}
              <button
                type="button"
                className="link-btn"
                onClick={() => void openExternal(draft.lyricsSource?.url ?? "")}
              >
                Apri su {draft.lyricsSource.providerName || providerName}{" "}
                <ExternalLinkIcon size={12} />
              </button>
            </span>
          )}
        </div>
        <span className="lyrics-count">
          {charCount > 0 ? `${charCount} caratteri · ${lineCount} righe` : "Nessun testo"}
        </span>
      </div>

      {oldLyrics && (
        <div className={`old-info ${willRemoveOld ? "is-removed" : ""}`}>
          <span>Nel file: testo presente ({oldLyrics.length} caratteri)</span>
          {willRemoveOld && <span className="field-old-note">verrà rimosso</span>}
        </div>
      )}
      <p className="artwork-note muted">{storageNote}</p>
    </section>
  );
}

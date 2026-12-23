import { useState } from "react";
import type {
  AppSettings,
  FeaturingLabel,
  FeaturingPlacement,
  FieldId,
  LyricsStorage,
} from "../types";
import type { AppUpdateState } from "../lib/updater";
import { ALL_FIELD_IDS, FIELD_DEFS, normalizeFieldList } from "../lib/fields";
import { applyFeaturingFormatting } from "../lib/normalize";
import {
  CUSTOM_LYRICS_SITE_PLACEHOLDERS,
  LYRICS_PROVIDER_OPTIONS,
  customLyricsSiteName,
  lyricsFallbackOrder,
  lyricsProviderLabel,
  resolveCustomLyricsUrl,
  validateCustomLyricsTemplate,
} from "../lib/lyrics";
import {
  ARTWORK_SIZE_DEFAULT,
  ARTWORK_SIZE_MAX,
  ARTWORK_SIZE_MIN,
  COUNTRY_OPTIONS,
  DEFAULT_SETTINGS,
  SEARCH_LIMIT_MAX,
  SEARCH_LIMIT_MIN,
  sanitizeSettings,
} from "../lib/settings";
import { openExternal } from "../lib/api";
import {
  METADATA_PROVIDER_OPTIONS,
  providerLabel,
  providerUsesCountry,
} from "../lib/providers";
import {
  RENAME_PLACEHOLDERS,
  SAMPLE_RENAME_VALUES,
  buildRenameFileName,
} from "../lib/rename";
import { Modal } from "./Modal";
import { UpdatesSection } from "./UpdatesSection";
import { ExternalLinkIcon, SettingsIcon } from "./Icons";

interface SettingsPanelProps {
  settings: AppSettings;
  onSave: (settings: AppSettings) => void;
  onClose: () => void;
  initialTab?: SettingsTab;
  appVersion?: string | null;
  updateState?: AppUpdateState;
  onCheckUpdate?: () => void;
  onInstallUpdate?: () => void;
  onRestartUpdate?: () => void;
}

export type SettingsTab =
  | "search"
  | "tags"
  | "artists"
  | "files"
  | "artwork"
  | "lyrics"
  | "updates";

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "search", label: "Ricerca" },
  { id: "tags", label: "Tag" },
  { id: "artists", label: "Artisti" },
  { id: "files", label: "File" },
  { id: "artwork", label: "Copertina" },
  { id: "lyrics", label: "Testi" },
  { id: "updates", label: "Aggiornamenti" },
];

const FEATURING_PLACEMENT_OPTIONS: {
  value: FeaturingPlacement;
  label: string;
  hint: string;
}[] = [
  {
    value: "title",
    label: "Nel titolo",
    hint: "Comportamento originale: il titolo resta quello del provider.",
  },
  {
    value: "artist",
    label: "Nell'artista",
    hint: 'Sposta "feat. …" dal titolo all\'artista, es. "A feat. B, C".',
  },
];

const FEATURING_LABEL_OPTIONS: { value: FeaturingLabel; label: string; hint: string }[] = [
  { value: "feat.", label: "feat.", hint: "A feat. B, C" },
  { value: "ft.", label: "ft.", hint: "A ft. B, C" },
  { value: "featuring", label: "featuring", hint: "A featuring B, C" },
];

const LYRICS_STORAGE_OPTIONS: { value: LyricsStorage; label: string; hint: string }[] = [
  { value: "embedded", label: "Incorporato", hint: "Tag USLT (MP3) / LYRICS (FLAC)" },
  { value: "sidecar", label: "File .lrc", hint: "Accanto al brano, senza testo nel file" },
  { value: "both", label: "Entrambi", hint: "Tag incorporato + file .lrc" },
];

export function SettingsPanel({
  settings,
  onSave,
  onClose,
  initialTab = "search",
  appVersion = null,
  updateState,
  onCheckUpdate,
  onInstallUpdate,
  onRestartUpdate,
}: SettingsPanelProps) {
  const [form, setForm] = useState<AppSettings>(() => ({
    ...settings,
    fields: [...settings.fields],
  }));
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [showToken, setShowToken] = useState(false);
  const [showMusixmatchKey, setShowMusixmatchKey] = useState(false);
  const selectedProviderLabel = providerLabel(form.metadataProvider);
  const usesCountry = providerUsesCountry(form.metadataProvider);
  const showUpdates = Boolean(
    updateState && onCheckUpdate && onInstallUpdate && onRestartUpdate,
  );
  const visibleTabs = SETTINGS_TABS.filter((tab) => tab.id !== "updates" || showUpdates);
  const featuringPreview = applyFeaturingFormatting(
    "Canzone (feat. B, C) (with D)",
    "A",
    { placement: form.featuringPlacement, label: form.featuringLabel },
  );
  const lyricsOrderLabel = lyricsFallbackOrder(
    form.lyricsProvider,
    form.lyricsFallbackEnabled,
  )
    .map((provider) =>
      provider === "custom" ? customLyricsSiteName(form) : lyricsProviderLabel(provider),
    )
    .join(" → ");
  const customTemplateError =
    form.lyricsProvider === "custom"
      ? validateCustomLyricsTemplate(form.customLyricsUrlTemplate)
      : null;
  const customPreviewUrl =
    form.lyricsProvider === "custom" && !customTemplateError
      ? resolveCustomLyricsUrl(form.customLyricsUrlTemplate, "Bohemian Rhapsody", "Queen")
      : null;
  const lyricsConfigNote =
    form.lyricsProvider === "genius"
      ? form.geniusToken.trim().length > 0
        ? "con il token Genius e, in caso di errore, con la ricerca pubblica"
        : "con la ricerca pubblica di Genius, senza token"
      : form.lyricsProvider === "musixmatch"
        ? form.musixmatchApiKey.trim().length > 0
          ? "con l'API Musixmatch e, in caso di errore, con il sito pubblico"
          : "con il sito pubblico di Musixmatch, senza chiave API"
        : form.lyricsProvider === "lrclib"
          ? "su LRCLIB, senza chiave API"
          : form.lyricsProvider === "lyricsovh"
            ? "su Lyrics.ovh, senza chiave API"
            : `su ${customLyricsSiteName(form)}`;
  const autoFetchDescription = `Dopo il match con ${selectedProviderLabel} cerca il testo ${lyricsConfigNote}.`;

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  const toggleField = (id: FieldId) => {
    setForm((previous) => {
      const has = previous.fields.includes(id);
      const next = has
        ? previous.fields.filter((field) => field !== id)
        : normalizeFieldList([...previous.fields, id]);
      return { ...previous, fields: next };
    });
  };

  const handleSave = () => {
    onSave(sanitizeSettings(form));
  };

  const renamePreview = buildRenameFileName(
    form.renameTemplate,
    SAMPLE_RENAME_VALUES,
    "mp3",
  );

  const appendPlaceholder = (token: string) => {
    setForm((previous) => {
      const current = previous.renameTemplate;
      const separator =
        current.length === 0 || /[\s\-]$/.test(current) ? "" : " - ";
      return {
        ...previous,
        renameTemplate: `${current}${separator}${token}`.slice(0, 200),
      };
    });
  };

  const resetDefaults = () => {
    setForm({ ...DEFAULT_SETTINGS, fields: [...DEFAULT_SETTINGS.fields] });
  };

  return (
    <Modal
      title="Impostazioni"
      subtitle="Personalizza ricerca, tag automatici, copertina e testi."
      icon={<SettingsIcon size={20} />}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={resetDefaults}>
            Ripristina default
          </button>
          <div className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Annulla
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            Salva impostazioni
          </button>
        </>
      }
    >
      <div className="settings-tabs" role="tablist" aria-label="Sezioni impostazioni">
        {visibleTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`settings-tab ${activeTab === tab.id ? "is-active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <section className="settings-section" hidden={activeTab !== "search"}>
        <h3>Provider dei metadati</h3>
        <div className="settings-field">
          <span>Fonte dei dati</span>
          <div className="segmented is-two">
            {METADATA_PROVIDER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`segmented-item ${form.metadataProvider === option.value ? "is-active" : ""}`}
                onClick={() => update("metadataProvider", option.value)}
              >
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
        </div>
        <p className="settings-note">
          Il provider scelto viene usato per la ricerca, il match automatico e il download della
          copertina. I testi vengono cercati sul sito configurato nella scheda Testi.
        </p>
      </section>

      <section className="settings-section" hidden={activeTab !== "search"}>
        <h3>{`Ricerca su ${selectedProviderLabel}`}</h3>
        <div className="settings-grid">
          <label className="settings-field">
            <span>Paese store (Apple Music)</span>
            <select
              className="input"
              value={form.country}
              disabled={!usesCountry}
              onChange={(event) => update("country", event.target.value)}
            >
              {COUNTRY_OPTIONS.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name} ({option.code})
                </option>
              ))}
            </select>
            <small>
              {usesCountry
                ? "Store iTunes usato per la ricerca e per il paese dei risultati."
                : "Il paese si applica solo ad Apple Music: Deezer usa il catalogo internazionale."}
            </small>
          </label>
          <div className="settings-field">
            <span>Risultati per ricerca</span>
            <div className="settings-slider-row">
              <input
                type="range"
                min={SEARCH_LIMIT_MIN}
                max={SEARCH_LIMIT_MAX}
                value={form.searchLimit}
                onChange={(event) => update("searchLimit", Number(event.target.value))}
                aria-label="Numero di risultati per ricerca"
              />
              <input
                className="input settings-number"
                type="number"
                min={SEARCH_LIMIT_MIN}
                max={SEARCH_LIMIT_MAX}
                value={form.searchLimit}
                onChange={(event) => update("searchLimit", Number(event.target.value))}
                aria-label="Numero di risultati per ricerca (valore esatto)"
              />
            </div>
            <small>Da {SEARCH_LIMIT_MIN} a {SEARCH_LIMIT_MAX} risultati.</small>
          </div>
        </div>
        <div className="settings-checks">
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.preferExplicit}
              onChange={(event) => update("preferExplicit", event.target.checked)}
            />
            <span>
              <strong>Preferisci versione Explicit</strong>
              <small>Tra più versioni dello stesso album sceglie quella Explicit.</small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.preferDeluxe}
              onChange={(event) => update("preferDeluxe", event.target.checked)}
            />
            <span>
              <strong>Preferisci edizione Deluxe</strong>
              <small>Quando disponibile, sceglie la versione Deluxe dell'album.</small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.stripSingleSuffix}
              onChange={(event) => update("stripSingleSuffix", event.target.checked)}
            />
            <span>
              <strong>Rimuovi "- Single" dall'album</strong>
              <small>Per i singoli scrive il nome dell'album senza il suffisso "- Single".</small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.useVariousArtistsForMultiArtistAlbums}
              onChange={(event) =>
                update("useVariousArtistsForMultiArtistAlbums", event.target.checked)
              }
            />
            <span>
              <strong>Usa "Various Artists" per gli album con più artisti</strong>
              <small>
                Per compilation, colonne sonore e album con artisti diversi scrive "Various
                Artists" nel campo Album Artist al posto dei nomi degli artisti. L'artista del
                brano resta quello del singolo brano.
              </small>
            </span>
          </label>
        </div>
      </section>

      <section className="settings-section" hidden={activeTab !== "tags"}>
        <div className="settings-section-head">
          <h3>Tag da compilare per default</h3>
          <div className="mini-actions">
            <button
              type="button"
              className="link-btn"
              onClick={() => update("fields", [...ALL_FIELD_IDS])}
            >
              Seleziona tutti
            </button>
            <button type="button" className="link-btn" onClick={() => update("fields", [])}>
              Nessuno
            </button>
          </div>
        </div>
        <div className="field-check-grid">
          {FIELD_DEFS.map((field) => (
            <label key={field.id} className="field-check">
              <input
                type="checkbox"
                checked={form.fields.includes(field.id)}
                onChange={() => toggleField(field.id)}
              />
              <span>
                <strong>{field.label}</strong>
                <small>{field.hint}</small>
              </span>
            </label>
          ))}
        </div>
        <div className="settings-checks">
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.removeUnselectedTags}
              onChange={(event) => update("removeUnselectedTags", event.target.checked)}
            />
            <span>
              <strong>Sovrascrivi i tag selezionati e rimuovi gli altri</strong>
              <small>
                I campi selezionati vengono sovrascritti; i campi non selezionati e tutti gli
                altri tag presenti nel file, inclusi quelli non visualizzati nei campi (per
                esempio compatible_brands, major_brand, encoder), vengono rimossi.
              </small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.backupBeforeWrite}
              onChange={(event) => update("backupBeforeWrite", event.target.checked)}
            />
            <span>
              <strong>Crea una copia di backup (.bak)</strong>
              <small>Prima di modificare un file salva una copia con estensione .bak.</small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.writeId3v1}
              onChange={(event) => update("writeId3v1", event.target.checked)}
            />
            <span>
              <strong>Copia automatica nel tag ID3v1 (tag 1) degli MP3</strong>
              <small>
                Dopo la scrittura dei tag ID3v2 ricopia titolo, artista, album, anno, numero
                brano, commento e genere nel tag ID3v1, compatibile con lettori più datati. I
                campi sono limitati a 30 caratteri, i caratteri non Latin-1 vengono sostituiti
                e copertina/testo non sono supportati da ID3v1.
              </small>
            </span>
          </label>
        </div>
      </section>

      <section className="settings-section" hidden={activeTab !== "artists"}>
        <h3>Collaborazioni (featuring)</h3>
        <div className="settings-field">
          <span>Dove scrivere i featuring</span>
          <div className="segmented is-two">
            {FEATURING_PLACEMENT_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`segmented-item ${form.featuringPlacement === option.value ? "is-active" : ""}`}
                onClick={() => update("featuringPlacement", option.value)}
              >
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="settings-field">
          <span>Etichetta featuring</span>
          <div
            className={`segmented ${form.featuringPlacement !== "artist" ? "is-disabled" : ""}`}
          >
            {FEATURING_LABEL_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`segmented-item ${form.featuringLabel === option.value ? "is-active" : ""}`}
                onClick={() => update("featuringLabel", option.value)}
                disabled={form.featuringPlacement !== "artist"}
              >
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
          <small>
            Si applica ai crediti scritti come feat./ft./featuring; i crediti{" "}
            <code>(with …)</code> mantengono invece <code>with</code>.
          </small>
        </div>
        <div className="featuring-preview" aria-live="polite">
          <div className="featuring-preview-row">
            <span>Titolo</span>
            <code>{featuringPreview.title}</code>
          </div>
          <div className="featuring-preview-row">
            <span>Artista</span>
            <code>{featuringPreview.artist}</code>
          </div>
        </div>
        <p className="settings-note">
          Esempio: <code>Canzone (feat. B, C, D)</code> con artista <code>A</code>. MusicApp
          riconosce i featuring tra parentesi o quadre e in coda al titolo (<code>feat.</code>,{" "}
          <code>ft.</code>, <code>featuring</code>) e anche <code>(with A)</code> /{" "}
          <code>[with A]</code>, che viene scritto come <code>B with A</code> mantenendo la
          notazione <code>with</code>. Se l'artista contiene già un featuring, i crediti vengono
          uniti senza duplicati.
        </p>
      </section>

      <section className="settings-section" hidden={activeTab !== "files"}>
        <h3>Rinomina automatica dei file</h3>
        <div className="settings-checks">
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.autoRenameFiles}
              onChange={(event) => update("autoRenameFiles", event.target.checked)}
            />
            <span>
              <strong>Rinomina i file dopo la scrittura dei tag</strong>
              <small>
                Il nuovo nome viene calcolato dai tag finali del brano e mostrato in anteprima
                nella conferma. L'estensione originale viene mantenuta.
              </small>
            </span>
          </label>
        </div>
        <label className="settings-field">
          <span>Modello del nome file</span>
          <input
            className="input"
            type="text"
            value={form.renameTemplate}
            onChange={(event) => update("renameTemplate", event.target.value)}
            placeholder="{artist} - {album} - {title}"
            spellCheck={false}
          />
          <small>
            Placeholder disponibili:{" "}
            <code>{"{artist}"}</code> artista, <code>{"{album}"}</code> album,{" "}
            <code>{"{title}"}</code> titolo, <code>{"{trackNumber}"}</code> numero brano,{" "}
            <code>{"{year}"}</code> anno, <code>{"{genre}"}</code> genere. I caratteri non
            validi per i nomi file vengono sostituiti con <code>_</code>.
          </small>
        </label>
        <div className="rename-tokens" aria-label="Placeholder disponibili">
          {RENAME_PLACEHOLDERS.map((placeholder) => (
            <button
              key={placeholder.token}
              type="button"
              className="rename-token"
              onClick={() => appendPlaceholder(placeholder.token)}
              title={`Aggiungi ${placeholder.label}`}
            >
              <code>{placeholder.token}</code>
              <span>{placeholder.label}</span>
            </button>
          ))}
        </div>
        <p className="settings-note rename-preview">
          Anteprima (esempio):{" "}
          <code>{renamePreview ?? "modello non valido"}</code>
        </p>
      </section>

      <section className="settings-section" hidden={activeTab !== "files"}>
        <h3>Scansione</h3>
        <div className="settings-checks">
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.recursiveScan}
              onChange={(event) => update("recursiveScan", event.target.checked)}
            />
            <span>
              <strong>Scansiona le cartelle in modo ricorsivo</strong>
              <small>Include anche le sottocartelle quando importi una cartella.</small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.autoSearchOnSelect}
              onChange={(event) => update("autoSearchOnSelect", event.target.checked)}
            />
            <span>
              <strong>{`Cerca su ${selectedProviderLabel} alla selezione del brano`}</strong>
              <small>La ricerca usa i metadati già presenti nel file (titolo e artista).</small>
            </span>
          </label>
        </div>
      </section>

      <section className="settings-section" hidden={activeTab !== "artwork"}>
        <h3>Copertina</h3>
        <div className="settings-grid">
          <div className="settings-field">
            <span>Dimensione richiesta (px)</span>
            <div className="settings-slider-row">
              <input
                type="range"
                min={ARTWORK_SIZE_MIN}
                max={ARTWORK_SIZE_MAX}
                step={100}
                value={form.artworkSize}
                onChange={(event) => update("artworkSize", Number(event.target.value))}
                aria-label="Dimensione copertina richiesta"
              />
              <input
                className="input settings-number"
                type="number"
                min={ARTWORK_SIZE_MIN}
                max={ARTWORK_SIZE_MAX}
                step={100}
                value={form.artworkSize}
                onChange={(event) => update("artworkSize", Number(event.target.value))}
                aria-label="Dimensione copertina richiesta (valore esatto)"
              />
            </div>
            <small>
              Default <strong>{ARTWORK_SIZE_DEFAULT}×{ARTWORK_SIZE_DEFAULT}</strong> (formato Apple{" "}
              <code>{ARTWORK_SIZE_DEFAULT}x{ARTWORK_SIZE_DEFAULT}bb</code>; per Deezer il CDN viene
              richiesto a <code>{ARTWORK_SIZE_DEFAULT}x{ARTWORK_SIZE_DEFAULT}</code>). Da{" "}
              {ARTWORK_SIZE_MIN} a {ARTWORK_SIZE_MAX}px.
            </small>
          </div>
        </div>
        <p className="settings-note">
          L'immagine restituita dalla richiesta viene salvata così com'è, anche se il provider
          risponde con dimensioni diverse da quelle richieste.
        </p>
      </section>

      <section className="settings-section" hidden={activeTab !== "lyrics"}>
        <div className="settings-section-head">
          <h3>Fonte dei testi</h3>
          <span className="settings-head-note">Sito usato per la ricerca automatica e manuale</span>
        </div>
        <div className="settings-field">
          <span>Sito da cui scaricare i testi</span>
          <div className="segmented lyrics-provider-grid">
            {LYRICS_PROVIDER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`segmented-item ${form.lyricsProvider === option.value ? "is-active" : ""}`}
                onClick={() => update("lyricsProvider", option.value)}
              >
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
          <small>
            Puoi scegliere tra più siti oppure indicare un sito personalizzato con URL e
            selettore CSS. Le impostazioni di ogni sito restano salvate quando ne cambi un altro.
          </small>
        </div>

        {form.lyricsProvider === "genius" && (
          <div className="settings-field">
            <div className="settings-section-head">
              <span>Token API Genius (opzionale)</span>
              <button
                type="button"
                className="link-btn"
                onClick={() => void openExternal("https://genius.com/api-clients")}
              >
                Ottieni un token Genius (opzionale) <ExternalLinkIcon size={13} />
              </button>
            </div>
            <div className="token-row">
              <input
                className="input"
                type={showToken ? "text" : "password"}
                placeholder="Incolla qui il Client Access Token"
                value={form.geniusToken}
                onChange={(event) => update("geniusToken", event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => setShowToken((visible) => !visible)}
              >
                {showToken ? "Nascondi" : "Mostra"}
              </button>
            </div>
            <small>
              Puoi lasciarlo vuoto: MusicApp cerca i brani con la ricerca pubblica di Genius.com e
              scarica il testo dalla pagina. Se inserisci un token, usa prima l'API ufficiale e in
              caso di errore torna alla ricerca pubblica.
            </small>
          </div>
        )}

        {form.lyricsProvider === "musixmatch" && (
          <div className="settings-field">
            <div className="settings-section-head">
              <span>Chiave API Musixmatch (opzionale)</span>
              <button
                type="button"
                className="link-btn"
                onClick={() => void openExternal("https://developer.musixmatch.com/")}
              >
                Ottieni una chiave API <ExternalLinkIcon size={13} />
              </button>
            </div>
            <div className="token-row">
              <input
                className="input"
                type={showMusixmatchKey ? "text" : "password"}
                placeholder="Incolla qui la chiave API Musixmatch"
                value={form.musixmatchApiKey}
                onChange={(event) => update("musixmatchApiKey", event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => setShowMusixmatchKey((visible) => !visible)}
              >
                {showMusixmatchKey ? "Nascondi" : "Mostra"}
              </button>
            </div>
            <small>
              Puoi lasciarla vuota: MusicApp usa il sito pubblico di Musixmatch con una sessione
              web temporanea. Se inserisci una chiave API, usa prima l'API ufficiale e in caso di
              errore torna al sito pubblico. Il sito pubblico può cambiare nel tempo: in tal caso
              configura una chiave API oppure attiva il fallback automatico.
            </small>
          </div>
        )}

        {form.lyricsProvider === "lrclib" && (
          <div className="settings-info-box">
            <div>
              <strong>LRCLIB</strong> è un database pubblico di testi sincronizzati e non richiede
              chiavi API. MusicApp usa i testi non sincronizzati e, se assenti, li ricava dai
              testi sincronizzati.
            </div>
            <button
              type="button"
              className="link-btn"
              onClick={() => void openExternal("https://lrclib.net/")}
            >
              Apri LRCLIB <ExternalLinkIcon size={13} />
            </button>
          </div>
        )}

        {form.lyricsProvider === "lyricsovh" && (
          <div className="settings-info-box">
            <div>
              <strong>Lyrics.ovh</strong> è un servizio pubblico di testi e non richiede chiavi
              API. MusicApp prova automaticamente anche il titolo senza parentesi o suffissi di
              edizione (ad esempio “Remastered”).
            </div>
            <button
              type="button"
              className="link-btn"
              onClick={() => void openExternal("https://www.lyrics.ovh/")}
            >
              Apri Lyrics.ovh <ExternalLinkIcon size={13} />
            </button>
          </div>
        )}

        {form.lyricsProvider === "custom" && (
          <>
            <div className="settings-grid">
              <label className="settings-field">
                <span>Nome del sito</span>
                <input
                  className="input"
                  type="text"
                  placeholder="Sito personalizzato"
                  value={form.customLyricsSiteName}
                  onChange={(event) => update("customLyricsSiteName", event.target.value)}
                  maxLength={60}
                />
                <small>Compare nei pulsanti e come fonte del testo.</small>
              </label>
              <label className="settings-field">
                <span>Selettore CSS (opzionale)</span>
                <input
                  className="input"
                  type="text"
                  placeholder="es. div.lyrics, #lyrics, .song-text"
                  value={form.customLyricsSelector}
                  onChange={(event) => update("customLyricsSelector", event.target.value)}
                  maxLength={300}
                  spellCheck={false}
                />
                <small>
                  Elemento HTML che contiene il testo. Se vuoto, MusicApp prova contenitori comuni
                  (<code>data-lyrics</code>, <code>.lyrics</code>, <code>main</code>,{" "}
                  <code>body</code>).
                </small>
              </label>
            </div>
            <label className="settings-field">
              <span>URL della pagina del testo</span>
              <input
                className={`input ${customTemplateError ? "is-invalid" : ""}`}
                type="text"
                placeholder="https://esempio.it/testi/{artist_slug}/{title_slug}"
                value={form.customLyricsUrlTemplate}
                onChange={(event) => update("customLyricsUrlTemplate", event.target.value)}
                maxLength={1000}
                spellCheck={false}
              />
              <small>
                Placeholder disponibili:{" "}
                {CUSTOM_LYRICS_SITE_PLACEHOLDERS.map((placeholder, index) => (
                  <span key={placeholder.token}>
                    {index > 0 ? ", " : ""}
                    <code>{placeholder.token}</code> {placeholder.label}
                  </span>
                ))}
                . I valori vengono codificati automaticamente nell'URL.
              </small>
            </label>
            {customTemplateError ? (
              <p className="settings-error" role="alert">
                {customTemplateError}
              </p>
            ) : customPreviewUrl ? (
              <p className="settings-note rename-preview">
                Anteprima URL (esempio Bohemian Rhapsody — Queen):{" "}
                <code>{customPreviewUrl}</code>
              </p>
            ) : null}
          </>
        )}

        <div className="settings-field">
          <span>Fallback automatico</span>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.lyricsFallbackEnabled}
              onChange={(event) => update("lyricsFallbackEnabled", event.target.checked)}
            />
            <span>
              <strong>Se il sito scelto non trova il testo, prova gli altri siti</strong>
              <small>
                Ordine di ricerca: <code>{lyricsOrderLabel}</code>. Il sito personalizzato non
                viene aggiunto automaticamente agli altri siti.
              </small>
            </span>
          </label>
        </div>

        <div className="settings-field">
          <span>Dove salvare il testo</span>
          <div className="segmented">
            {LYRICS_STORAGE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`segmented-item ${form.lyricsStorage === option.value ? "is-active" : ""}`}
                onClick={() => update("lyricsStorage", option.value)}
              >
                <strong>{option.label}</strong>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="settings-checks">
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.autoFetchLyrics}
              onChange={(event) => update("autoFetchLyrics", event.target.checked)}
            />
            <span>
              <strong>Scarica il testo automaticamente</strong>
              <small>{autoFetchDescription}</small>
            </span>
          </label>
        </div>
      </section>

      {activeTab === "updates" &&
        showUpdates &&
        updateState &&
        onCheckUpdate &&
        onInstallUpdate &&
        onRestartUpdate && (
          <UpdatesSection
            appVersion={appVersion}
            state={updateState}
            onCheck={onCheckUpdate}
            onInstall={onInstallUpdate}
            onRestart={onRestartUpdate}
          />
        )}
    </Modal>
  );
}

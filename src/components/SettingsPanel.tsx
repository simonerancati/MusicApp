import { useState } from "react";
import type { AppSettings, FieldId, LyricsStorage } from "../types";
import type { AppUpdateState } from "../lib/updater";
import { ALL_FIELD_IDS, FIELD_DEFS, normalizeFieldList } from "../lib/fields";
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
  appVersion?: string | null;
  updateState?: AppUpdateState;
  onCheckUpdate?: () => void;
  onInstallUpdate?: () => void;
  onRestartUpdate?: () => void;
}

const LYRICS_STORAGE_OPTIONS: { value: LyricsStorage; label: string; hint: string }[] = [
  { value: "embedded", label: "Incorporato", hint: "Tag USLT (MP3) / LYRICS (FLAC)" },
  { value: "sidecar", label: "File .lrc", hint: "Accanto al brano, senza testo nel file" },
  { value: "both", label: "Entrambi", hint: "Tag incorporato + file .lrc" },
];

export function SettingsPanel({
  settings,
  onSave,
  onClose,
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
  const [showToken, setShowToken] = useState(false);
  const selectedProviderLabel = providerLabel(form.metadataProvider);
  const usesCountry = providerUsesCountry(form.metadataProvider);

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
      <section className="settings-section">
        <h3>Provider dei metadati</h3>
        <div className="settings-grid">
          <label className="settings-field">
            <span>Fonte dei dati</span>
            <select
              className="input"
              value={form.metadataProvider}
              onChange={(event) =>
                update("metadataProvider", event.target.value as AppSettings["metadataProvider"])
              }
            >
              {METADATA_PROVIDER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <small>
              {METADATA_PROVIDER_OPTIONS.find((option) => option.value === form.metadataProvider)
                ?.hint ?? ""}
            </small>
          </label>
        </div>
        <p className="settings-note">
          Il provider scelto viene usato per la ricerca, il match automatico e il download della
          copertina. I testi vengono sempre cercati su Genius.
        </p>
      </section>

      <section className="settings-section">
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
          <label className="settings-field">
            <span>Risultati per ricerca</span>
            <input
              className="input"
              type="number"
              min={SEARCH_LIMIT_MIN}
              max={SEARCH_LIMIT_MAX}
              value={form.searchLimit}
              onChange={(event) => update("searchLimit", Number(event.target.value))}
            />
            <small>Da {SEARCH_LIMIT_MIN} a {SEARCH_LIMIT_MAX} risultati.</small>
          </label>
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

      <section className="settings-section">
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
                altri tag presenti nel file vengono rimossi.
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

      <section className="settings-section">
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

      <section className="settings-section">
        <h3>Copertina</h3>
        <div className="settings-grid">
          <label className="settings-field">
            <span>Dimensione richiesta (px)</span>
            <input
              className="input"
              type="number"
              min={ARTWORK_SIZE_MIN}
              max={ARTWORK_SIZE_MAX}
              step={100}
              value={form.artworkSize}
              onChange={(event) => update("artworkSize", Number(event.target.value))}
            />
            <small>
              Default <strong>{ARTWORK_SIZE_DEFAULT}×{ARTWORK_SIZE_DEFAULT}</strong> (formato Apple{" "}
              <code>{ARTWORK_SIZE_DEFAULT}x{ARTWORK_SIZE_DEFAULT}bb</code>; per Deezer il CDN viene
              richiesto a <code>{ARTWORK_SIZE_DEFAULT}x{ARTWORK_SIZE_DEFAULT}</code>). Da{" "}
              {ARTWORK_SIZE_MIN} a {ARTWORK_SIZE_MAX}px.
            </small>
          </label>
        </div>
        <p className="settings-note">
          L'immagine restituita dalla richiesta viene salvata così com'è, anche se il provider
          risponde con dimensioni diverse da quelle richieste.
        </p>
      </section>

      <section className="settings-section">
        <div className="settings-section-head">
          <h3>Testi (Genius)</h3>
          <button
            type="button"
            className="link-btn"
            onClick={() => void openExternal("https://genius.com/api-clients")}
          >
            Ottieni un token Genius (opzionale) <ExternalLinkIcon size={13} />
          </button>
        </div>
        <label className="settings-field">
          <span>Token API Genius (opzionale)</span>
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
        </label>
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
              <small>
                {`Dopo il match con ${selectedProviderLabel} cerca il testo su Genius (con il token se presente, altrimenti con la ricerca pubblica senza token).`}
              </small>
            </span>
          </label>
        </div>
      </section>

      <section className="settings-section">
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

      {updateState && onCheckUpdate && onInstallUpdate && onRestartUpdate && (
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

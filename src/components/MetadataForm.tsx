import type { AppSettings, FieldId, TextFieldId, TrackDraft, TrackFileInfo } from "../types";
import { FIELD_DEFS, snapshotValue } from "../lib/fields";
import { truncateText } from "../lib/format";
import { providerLabel } from "../lib/providers";
import { CheckIcon, CloseIcon, SparklesIcon } from "./Icons";

interface MetadataFormProps {
  track: TrackFileInfo;
  draft: TrackDraft;
  settings: AppSettings;
  onChangeValue: (field: TextFieldId, value: string) => void;
  onToggleField: (field: FieldId) => void;
  onSelectAllFields: () => void;
  onClearFields: () => void;
}

const WIDE_FIELDS = new Set<FieldId>(["title", "artist", "album", "albumArtist", "comment"]);

export function MetadataForm({
  track,
  draft,
  settings,
  onChangeValue,
  onToggleField,
  onSelectAllFields,
  onClearFields,
}: MetadataFormProps) {
  const metadataFields = FIELD_DEFS.filter((field) => field.id !== "lyrics" && field.id !== "artwork");

  return (
    <section className="card metadata-card">
      <header className="card-head">
        <div>
          <h2>Metadati</h2>
          <p className="card-sub">
            {`I valori arrivano dai tag del file o dal match ${providerLabel(settings.metadataProvider)}. Puoi modificarli prima di applicare.`}
          </p>
        </div>
        <div className="card-head-actions">
          <button type="button" className="link-btn" onClick={onSelectAllFields} title="Seleziona tutti i tag">
            <CheckIcon size={13} /> Tutti
          </button>
          <button type="button" className="link-btn" onClick={onClearFields} title="Deseleziona tutti i tag">
            <CloseIcon size={13} /> Nessuno
          </button>
        </div>
      </header>

      <div className="policy-banner">
        {settings.removeUnselectedTags ? (
          <>
            <SparklesIcon size={15} />
            <span>
              <strong>Sovrascrittura completa:</strong> i tag selezionati vengono sovrascritti, gli
              altri tag presenti nel file vengono rimossi.
            </span>
          </>
        ) : (
          <>
            <SparklesIcon size={15} />
            <span>
              <strong>Scrittura parziale:</strong> vengono aggiornati solo i tag selezionati; gli
              altri restano invariati.
            </span>
          </>
        )}
      </div>

      <div className="field-grid">
        {metadataFields.map((field) => {
          const id = field.id as TextFieldId;
          const selected = draft.selectedFields.includes(field.id);
          const oldValue = snapshotValue(track.tags, id).trim();
          const newValue = draft.values[id];
          const willRemove =
            oldValue !== "" &&
            ((!selected && settings.removeUnselectedTags) || (selected && newValue.trim() === ""));
          const wide = WIDE_FIELDS.has(field.id);
          return (
            <div
              key={field.id}
              className={`field ${wide ? "field-wide" : ""} ${selected ? "is-selected" : "is-unselected"}`}
            >
              <div className="field-head">
                <label className="field-toggle">
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => onToggleField(field.id)}
                    aria-label={`Includi ${field.label}`}
                  />
                  <span className="field-label">{field.label}</span>
                </label>
                <span className="field-tag">{field.hint}</span>
              </div>
              <input
                className="input"
                value={newValue}
                onChange={(event) => onChangeValue(id, event.target.value)}
                placeholder={oldValue ? oldValue : "Vuoto"}
                aria-label={field.label}
                inputMode={field.numeric ? "numeric" : undefined}
                spellCheck={false}
                autoComplete="off"
              />
              {oldValue && (
                <div
                  className={`field-old ${willRemove ? "is-removed" : ""}`}
                  title={oldValue}
                >
                  Attuale: {truncateText(oldValue, 72)}
                  {willRemove && <span className="field-old-note">verrà rimosso</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

import type { AppUpdateState } from "../lib/updater";
import {
  isUpdateBusy,
  updateProgressLabel,
  updateProgressPercent,
} from "../lib/updater";
import { AlertIcon, CheckIcon, RefreshIcon, SpinnerIcon } from "./Icons";

interface UpdatesSectionProps {
  appVersion: string | null;
  state: AppUpdateState;
  onCheck: () => void;
  onInstall: () => void;
  onRestart: () => void;
}

function updateVersionLabel(version: string | null): string {
  return version ? `v${version}` : "nuova versione";
}

export function UpdatesSection({
  appVersion,
  state,
  onCheck,
  onInstall,
  onRestart,
}: UpdatesSectionProps) {
  const busy = isUpdateBusy(state.status);
  const percent = updateProgressPercent(state.progress);

  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <h3>Aggiornamenti</h3>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={onCheck}
          disabled={busy || state.status === "ready"}
        >
          {state.status === "checking" ? (
            <SpinnerIcon size={14} />
          ) : (
            <RefreshIcon size={14} />
          )}
          {state.status === "checking" ? "Controllo…" : "Controlla aggiornamenti"}
        </button>
      </div>

      <div className="update-panel">
        <div className="update-version-row">
          <div>
            <span className="update-version-label">Versione installata</span>
            <code className="update-version-value">
              {appVersion ? `v${appVersion}` : "non disponibile"}
            </code>
          </div>
          {state.status === "up-to-date" && (
            <span className="update-pill is-success">
              <CheckIcon size={12} />
              Aggiornata
            </span>
          )}
          {state.status === "available" && <span className="update-pill">Nuova versione</span>}
          {state.status === "downloading" && <span className="update-pill">Download</span>}
          {state.status === "installing" && <span className="update-pill">Installazione</span>}
          {state.status === "ready" && (
            <span className="update-pill is-success">Da riavviare</span>
          )}
          {state.status === "error" && <span className="update-pill is-error">Errore</span>}
        </div>

        {state.status === "available" && (
          <div className="update-card">
            <div className="update-card-copy">
              <strong>Nuova versione disponibile: {updateVersionLabel(state.version)}</strong>
              <small>
                {state.currentVersion
                  ? `Versione attuale ${updateVersionLabel(state.currentVersion)}. L'aggiornamento viene scaricato e installato automaticamente.`
                  : "L'aggiornamento viene scaricato e installato automaticamente."}
              </small>
              {state.notes && <small className="update-notes">{state.notes}</small>}
            </div>
            <button type="button" className="btn btn-primary btn-small" onClick={onInstall}>
              <RefreshIcon size={14} />
              Installa aggiornamento
            </button>
          </div>
        )}

        {(state.status === "downloading" || state.status === "installing") && (
          <div className="update-card update-card-progress" role="status" aria-live="polite">
            <div className="update-card-head">
              <SpinnerIcon size={15} />
              <strong>
                {state.status === "installing"
                  ? `Installazione di MusicApp ${updateVersionLabel(state.version)}…`
                  : `Download di MusicApp ${updateVersionLabel(state.version)}…`}
              </strong>
            </div>
            <span className="update-progress-label">{updateProgressLabel(state.progress)}</span>
            <div className={`progress ${percent == null ? "is-indeterminate" : ""}`}>
              <div
                className="progress-bar"
                style={percent != null ? { width: `${percent}%` } : undefined}
              />
            </div>
          </div>
        )}

        {state.status === "ready" && (
          <div className="update-card is-success" role="status">
            <div className="update-card-copy">
              <strong>Aggiornamento installato</strong>
              <small>Riavvia MusicApp per usare la nuova versione.</small>
            </div>
            <button type="button" className="btn btn-primary btn-small" onClick={onRestart}>
              <RefreshIcon size={14} />
              Riavvia ora
            </button>
          </div>
        )}

        {state.status === "up-to-date" && (
          <div className="update-card is-success" role="status">
            <div className="update-card-head">
              <CheckIcon size={15} />
              <span>MusicApp è aggiornata all'ultima versione disponibile.</span>
            </div>
          </div>
        )}

        {state.status === "error" && (
          <div className="update-card is-error" role="alert">
            <div className="update-card-head">
              <AlertIcon size={15} />
              <strong>Aggiornamento non riuscito</strong>
            </div>
            <small>{state.error ?? "Si è verificato un errore imprevisto."}</small>
          </div>
        )}
      </div>

      <p className="settings-note">
        All'avvio MusicApp controlla automaticamente se su GitHub è pubblicata una versione più
        recente e verifica la firma digitale dell'aggiornamento prima di installarlo. Su Windows
        l'installer si chiude e riavvia l'app; su macOS e Linux usa «Riavvia ora» al termine.
      </p>
    </section>
  );
}

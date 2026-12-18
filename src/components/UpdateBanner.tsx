import type { AppUpdateState } from "../lib/updater";
import { updateProgressLabel, updateProgressPercent } from "../lib/updater";
import { AlertIcon, CheckIcon, CloseIcon, RefreshIcon, SparklesIcon, SpinnerIcon } from "./Icons";

interface UpdateBannerProps {
  state: AppUpdateState;
  onInstall: () => void;
  onRestart: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}

function versionLabel(version: string | null): string {
  return version ? `v${version}` : "";
}

export function UpdateBanner({
  state,
  onInstall,
  onRestart,
  onRetry,
  onDismiss,
}: UpdateBannerProps) {
  const { status } = state;

  if (status === "available") {
    return (
      <div className="update-banner" role="status">
        <span className="update-banner-icon">
          <SparklesIcon size={18} />
        </span>
        <div className="update-banner-body">
          <strong>Aggiornamento disponibile: {versionLabel(state.version)}</strong>
          <span>
            {state.currentVersion
              ? `Versione attuale ${versionLabel(state.currentVersion)}. Scarica e installa l'ultima versione pubblicata su GitHub.`
              : "Scarica e installa l'ultima versione pubblicata su GitHub."}
          </span>
        </div>
        <div className="update-banner-actions">
          <button type="button" className="btn btn-primary btn-small" onClick={onInstall}>
            <RefreshIcon size={14} />
            Aggiorna ora
          </button>
          <button
            type="button"
            className="icon-btn update-banner-close"
            onClick={onDismiss}
            aria-label="Chiudi notifica aggiornamento"
            title="Più tardi"
          >
            <CloseIcon size={15} />
          </button>
        </div>
      </div>
    );
  }

  if (status === "downloading" || status === "installing") {
    const percent = updateProgressPercent(state.progress);
    return (
      <div className="update-banner update-banner-progress" role="status" aria-live="polite">
        <span className="update-banner-icon">
          <SpinnerIcon size={18} />
        </span>
        <div className="update-banner-body">
          <strong>
            {status === "installing"
              ? `Installazione di MusicApp ${versionLabel(state.version)}…`
              : `Download di MusicApp ${versionLabel(state.version)}…`}
          </strong>
          <span>{updateProgressLabel(state.progress)}</span>
          <div className={`progress ${percent == null ? "is-indeterminate" : ""}`}>
            <div
              className="progress-bar"
              style={percent != null ? { width: `${percent}%` } : undefined}
            />
          </div>
        </div>
      </div>
    );
  }

  if (status === "ready") {
    return (
      <div className="update-banner update-banner-ready" role="status">
        <span className="update-banner-icon">
          <CheckIcon size={18} />
        </span>
        <div className="update-banner-body">
          <strong>Aggiornamento installato</strong>
          <span>
            {state.version
              ? `MusicApp ${versionLabel(state.version)} è pronto. Riavvia per usare la nuova versione.`
              : "Riavvia MusicApp per usare la nuova versione."}
          </span>
        </div>
        <div className="update-banner-actions">
          <button type="button" className="btn btn-primary btn-small" onClick={onRestart}>
            <RefreshIcon size={14} />
            Riavvia ora
          </button>
          <button
            type="button"
            className="icon-btn update-banner-close"
            onClick={onDismiss}
            aria-label="Chiudi notifica aggiornamento"
            title="Più tardi"
          >
            <CloseIcon size={15} />
          </button>
        </div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="update-banner update-banner-error" role="alert">
        <span className="update-banner-icon">
          <AlertIcon size={18} />
        </span>
        <div className="update-banner-body">
          <strong>Aggiornamento non riuscito</strong>
          <span>{state.error ?? "Si è verificato un errore durante l'aggiornamento."}</span>
        </div>
        <div className="update-banner-actions">
          <button type="button" className="btn btn-secondary btn-small" onClick={onRetry}>
            <RefreshIcon size={14} />
            Riprova
          </button>
          <button
            type="button"
            className="icon-btn update-banner-close"
            onClick={onDismiss}
            aria-label="Chiudi notifica aggiornamento"
          >
            <CloseIcon size={15} />
          </button>
        </div>
      </div>
    );
  }

  return null;
}

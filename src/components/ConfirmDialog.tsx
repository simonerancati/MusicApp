import type { AppSettings } from "../types";
import type { PreviewChange, TrackPlan } from "../lib/planner";
import { Modal } from "./Modal";
import { AlertIcon, CheckIcon } from "./Icons";

interface ConfirmDialogProps {
  plans: TrackPlan[];
  mode: "current" | "all";
  settings: AppSettings;
  onConfirm: (plans: TrackPlan[]) => void;
  onClose: () => void;
}

function ChangeRow({ change }: { change: PreviewChange }) {
  const isRemove = change.kind === "remove";
  const isSidecar = change.kind === "sidecar";
  const isRename = change.kind === "rename";
  return (
    <li className={`change-row change-${change.kind}`}>
      <span className="change-label">{change.label}</span>
      <div className="change-values">
        {change.before && (
          <span className={`change-before ${isRemove ? "is-removed" : ""}`}>{change.before}</span>
        )}
        {change.before && change.after && <span className="change-arrow">→</span>}
        {change.after && <span className="change-after">{change.after}</span>}
        {isRemove && <span className="badge badge-danger badge-tiny">rimosso</span>}
        {isSidecar && <span className="badge badge-info badge-tiny">file .lrc</span>}
        {isRename && <span className="badge badge-info badge-tiny">rinomina</span>}
      </div>
    </li>
  );
}

export function ConfirmDialog({ plans, mode, settings, onConfirm, onClose }: ConfirmDialogProps) {
  const valid = plans.filter((plan) => plan.errors.length === 0);
  const invalid = plans.filter((plan) => plan.errors.length > 0);
  const title = mode === "current" ? "Conferma scrittura" : "Conferma scrittura su tutti i brani";
  const subtitle =
    valid.length === 1
      ? "Controlla le modifiche prima di scrivere i tag nel file."
      : `Controlla le modifiche ai ${valid.length} file prima di scrivere.`;

  return (
    <Modal
      title={title}
      subtitle={subtitle}
      icon={<CheckIcon size={20} />}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <div className="confirm-policy">
            {settings.removeUnselectedTags ? (
              <span>Tag selezionati sovrascritti · tag non selezionati rimossi</span>
            ) : (
              <span>Tag selezionati sovrascritti · altri tag mantenuti</span>
            )}
            {settings.backupBeforeWrite && <span> · backup .bak attivo</span>}
            {settings.autoRenameFiles && <span> · rinomina automatica attiva</span>}
            {settings.writeId3v1 && <span> · ID3v1 (tag 1) per MP3</span>}
          </div>
          <div className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Annulla
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={valid.length === 0}
            onClick={() => onConfirm(valid)}
          >
            <CheckIcon size={16} />
            {valid.length === 1 ? "Scrivi nel file" : `Scrivi ${valid.length} brani`}
          </button>
        </>
      }
    >
      {invalid.length > 0 && (
        <div className="inline-alert inline-alert-warning">
          <AlertIcon size={16} />
          <span>
            {invalid.length === 1
              ? "1 brano presenta errori e verrà saltato."
              : `${invalid.length} brani presentano errori e verranno saltati.`}
          </span>
        </div>
      )}

      <div className="confirm-list">
        {plans.map((plan) => (
          <div
            key={plan.path}
            className={`confirm-plan ${plan.errors.length > 0 ? "has-errors" : ""}`}
          >
            <div className="confirm-plan-head">
              <div className="confirm-plan-title">
                <strong>{plan.fileName}</strong>
                <span className="confirm-plan-path" title={plan.path}>
                  {plan.path}
                </span>
              </div>
              <div className="confirm-plan-badges">
                {!plan.errors.length &&
                  plan.changes.length === 0 &&
                  plan.writtenCount === 0 &&
                  !plan.sidecarPath && <span className="badge badge-neutral">Nessuna modifica</span>}
                {plan.writtenCount > 0 && (
                  <span className="badge badge-success">
                    {plan.writtenCount} {plan.writtenCount === 1 ? "tag" : "tag"}
                  </span>
                )}
                {plan.removedCount > 0 && (
                  <span className="badge badge-danger">{plan.removedCount} rimossi</span>
                )}
                {plan.sidecarPath && <span className="badge badge-info">.lrc</span>}
                {plan.renameTo && <span className="badge badge-info">rinomina</span>}
                {plan.request.writeId3v1 &&
                  plan.request.path.toLowerCase().endsWith(".mp3") && (
                    <span className="badge badge-neutral">ID3v1</span>
                  )}
              </div>
            </div>

            {plan.errors.length > 0 && (
              <ul className="plan-errors">
                {plan.errors.map((error, index) => (
                  <li key={index}>
                    <AlertIcon size={14} /> {error}
                  </li>
                ))}
              </ul>
            )}

            {plan.changes.length > 0 && (
              <ul className="change-list">
                {plan.changes.map((change, index) => (
                  <ChangeRow key={`${change.field}-${index}`} change={change} />
                ))}
              </ul>
            )}

            {plan.renameTo && (
              <div className="plan-note" title={plan.finalPath}>
                Nuovo percorso: <code>{plan.finalPath}</code>
              </div>
            )}

            {plan.backupPath && (
              <div className="plan-note" title={plan.backupPath}>
                Backup: <code>{plan.backupPath}</code>
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}

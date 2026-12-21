import type { MetadataProvider } from "../types";
import { providerLabel } from "../lib/providers";
import { FileIcon, FolderIcon, MusicNoteIcon, SparklesIcon } from "./Icons";

interface EmptyStateProps {
  provider: MetadataProvider;
  lyricsProvider?: string;
  onImportFiles: () => void;
  onImportFolders: () => void;
  disabled?: boolean;
}

export function EmptyState({
  provider,
  lyricsProvider = "Genius",
  onImportFiles,
  onImportFolders,
  disabled,
}: EmptyStateProps) {
  return (
    <div className="empty-state">
      <div className="empty-art">
        <MusicNoteIcon size={54} />
      </div>
      <h1>Automatic tagging per la tua musica</h1>
      <p>
        {`Importa file MP3 o FLAC: MusicApp legge i metadati già presenti nel file, cerca il brano su ${providerLabel(provider)}, scarica la copertina e trova il testo su ${lyricsProvider}. Controlli tu ogni modifica prima di scrivere.`}
      </p>
      <div className="empty-actions">
        <button type="button" className="btn btn-primary btn-large" onClick={onImportFiles} disabled={disabled}>
          <FileIcon size={18} />
          Importa file
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-large"
          onClick={onImportFolders}
          disabled={disabled}
        >
          <FolderIcon size={18} />
          Importa cartella
        </button>
      </div>
      <ol className="empty-steps">
        <li>
          <span className="step-num">1</span>
          <div>
            <strong>Importa</strong>
            <small>File singoli o intere cartelle (MP3 e FLAC).</small>
          </div>
        </li>
        <li>
          <span className="step-num">2</span>
          <div>
            <strong>Cerca e abbina</strong>
            <small>
              <SparklesIcon size={13} /> Match automatico con i metadati del file, Explicit/Deluxe
              preferiti. Se il brano è in più album, scegli tu.
            </small>
          </div>
        </li>
        <li>
          <span className="step-num">3</span>
          <div>
            <strong>Anteprima e scrivi</strong>
            <small>Controlla le modifiche nella conferma, poi applica al brano o a tutti.</small>
          </div>
        </li>
      </ol>
    </div>
  );
}

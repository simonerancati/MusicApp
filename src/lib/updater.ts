import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { formatBytes } from "./format";

export type AppUpdate = Update;

export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "installing"
  | "ready"
  | "up-to-date"
  | "error";

export interface UpdateProgressState {
  downloaded: number;
  total: number | null;
}

export interface UpdateDownloadProgress extends UpdateProgressState {
  installing: boolean;
}

export interface AppUpdateState {
  status: UpdateStatus;
  currentVersion: string | null;
  version: string | null;
  notes: string | null;
  progress: UpdateProgressState;
  error: string | null;
  manual: boolean;
}

export function createInitialUpdateState(): AppUpdateState {
  return {
    status: "idle",
    currentVersion: null,
    version: null,
    notes: null,
    progress: { downloaded: 0, total: null },
    error: null,
    manual: false,
  };
}

export function isUpdateSupported(): boolean {
  return isTauri();
}

export function isUpdateBusy(status: UpdateStatus): boolean {
  return status === "checking" || status === "downloading" || status === "installing";
}

export function updateProgressPercent(progress: UpdateProgressState): number | null {
  if (progress.total == null || progress.total <= 0) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round((progress.downloaded / progress.total) * 100)));
}

export function updateProgressLabel(progress: UpdateProgressState): string {
  const percent = updateProgressPercent(progress);
  if (percent == null) {
    return progress.downloaded > 0
      ? `${formatBytes(progress.downloaded)} scaricati`
      : "Avvio del download…";
  }
  return `${percent}% (${formatBytes(progress.downloaded)} / ${formatBytes(progress.total)})`;
}

export async function loadCurrentVersion(): Promise<string | null> {
  if (!isTauri()) {
    return null;
  }
  try {
    return await getVersion();
  } catch {
    return null;
  }
}

export async function checkForAppUpdate(): Promise<Update | null> {
  if (!isTauri()) {
    return null;
  }
  return check({ timeout: 20_000 });
}

export async function closeAppUpdate(update: Update): Promise<void> {
  try {
    await update.close();
  } catch {
    // Releasing the backend resource is best-effort.
  }
}

export async function installAppUpdate(
  update: Update,
  onProgress: (progress: UpdateDownloadProgress) => void,
): Promise<void> {
  const progress: UpdateProgressState = { downloaded: 0, total: null };
  await update.downloadAndInstall((event: DownloadEvent) => {
    if (event.event === "Started") {
      progress.total = event.data.contentLength ?? null;
      onProgress({ ...progress, installing: false });
      return;
    }
    if (event.event === "Progress") {
      progress.downloaded += event.data.chunkLength;
      onProgress({ ...progress, installing: false });
      return;
    }
    if (progress.total != null) {
      progress.downloaded = Math.max(progress.downloaded, progress.total);
    }
    onProgress({ ...progress, installing: true });
  });
}

export async function relaunchApp(): Promise<void> {
  await relaunch();
}

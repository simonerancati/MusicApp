import { describe, expect, it } from "vitest";
import {
  createInitialUpdateState,
  installAppUpdate,
  isUpdateBusy,
  updateProgressLabel,
  updateProgressPercent,
  type AppUpdate,
  type UpdateDownloadProgress,
} from "./updater";

describe("updater helpers", () => {
  it("creates an idle initial state", () => {
    expect(createInitialUpdateState()).toEqual({
      status: "idle",
      currentVersion: null,
      version: null,
      notes: null,
      progress: { downloaded: 0, total: null },
      error: null,
      manual: false,
    });
  });

  it("identifies busy update statuses", () => {
    expect(isUpdateBusy("checking")).toBe(true);
    expect(isUpdateBusy("downloading")).toBe(true);
    expect(isUpdateBusy("installing")).toBe(true);
    expect(isUpdateBusy("available")).toBe(false);
    expect(isUpdateBusy("ready")).toBe(false);
    expect(isUpdateBusy("error")).toBe(false);
  });

  it("formats update download progress with and without a total", () => {
    expect(updateProgressPercent({ downloaded: 0, total: null })).toBeNull();
    expect(updateProgressPercent({ downloaded: 500, total: 0 })).toBeNull();
    expect(updateProgressPercent({ downloaded: 512, total: 1000 })).toBe(51);
    expect(updateProgressPercent({ downloaded: 2000, total: 1000 })).toBe(100);
    expect(updateProgressLabel({ downloaded: 0, total: null })).toBe("Avvio del download…");
    expect(updateProgressLabel({ downloaded: 2048, total: null })).toBe("2.0 KB scaricati");
    expect(updateProgressLabel({ downloaded: 512, total: 1000 })).toBe("51% (512 B / 1000 B)");
  });

  it("tracks chunk progress and switches to installing after download finishes", async () => {
    const events: UpdateDownloadProgress[] = [];
    const fakeUpdate = {
      downloadAndInstall: async (callback: (event: unknown) => void) => {
        callback({ event: "Started", data: { contentLength: 1000 } });
        callback({ event: "Progress", data: { chunkLength: 400 } });
        callback({ event: "Progress", data: { chunkLength: 600 } });
        callback({ event: "Finished" });
      },
    } as unknown as AppUpdate;

    await installAppUpdate(fakeUpdate, (progress) => events.push(progress));

    expect(events).toEqual([
      { downloaded: 0, total: 1000, installing: false },
      { downloaded: 400, total: 1000, installing: false },
      { downloaded: 1000, total: 1000, installing: false },
      { downloaded: 1000, total: 1000, installing: true },
    ]);
  });
});

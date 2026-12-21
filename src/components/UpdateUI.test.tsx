import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { UpdateBanner } from "./UpdateBanner";
import { UpdatesSection } from "./UpdatesSection";
import { SettingsPanel } from "./SettingsPanel";
import { createInitialUpdateState, type AppUpdateState } from "../lib/updater";
import { makeSettings } from "../lib/testFixtures";

const noop = () => {};

function makeUpdateState(overrides: Partial<AppUpdateState> = {}): AppUpdateState {
  return {
    ...createInitialUpdateState(),
    currentVersion: "0.1.0+120",
    version: "0.1.0+121",
    ...overrides,
  };
}

describe("UpdateBanner", () => {
  it("prompts to install an available update", () => {
    const html = renderToString(
      <UpdateBanner
        state={makeUpdateState({ status: "available" })}
        onInstall={noop}
        onRestart={noop}
        onRetry={noop}
        onDismiss={noop}
      />,
    );
    expect(html).toContain("Aggiornamento disponibile:");
    expect(html).toContain("v0.1.0+121");
    expect(html).toContain("Versione attuale v0.1.0+120");
    expect(html).toContain("Aggiorna ora");
  });

  it("shows download progress and the install phase", () => {
    const downloading = renderToString(
      <UpdateBanner
        state={makeUpdateState({
          status: "downloading",
          progress: { downloaded: 512, total: 1000 },
        })}
        onInstall={noop}
        onRestart={noop}
        onRetry={noop}
        onDismiss={noop}
      />,
    );
    expect(downloading).toContain("Download di MusicApp v0.1.0+121…");
    expect(downloading).toContain("51% (512 B / 1000 B)");
    expect(downloading).toContain("width:51%");

    const installing = renderToString(
      <UpdateBanner
        state={makeUpdateState({
          status: "installing",
          progress: { downloaded: 1000, total: 1000 },
        })}
        onInstall={noop}
        onRestart={noop}
        onRetry={noop}
        onDismiss={noop}
      />,
    );
    expect(installing).toContain("Installazione di MusicApp v0.1.0+121…");
  });

  it("offers a restart after installation and hides idle/up-to-date states", () => {
    const ready = renderToString(
      <UpdateBanner
        state={makeUpdateState({ status: "ready" })}
        onInstall={noop}
        onRestart={noop}
        onRetry={noop}
        onDismiss={noop}
      />,
    );
    expect(ready).toContain("Aggiornamento installato");
    expect(ready).toContain("Riavvia ora");

    expect(
      renderToString(
        <UpdateBanner
          state={makeUpdateState({ status: "up-to-date" })}
          onInstall={noop}
          onRestart={noop}
          onRetry={noop}
          onDismiss={noop}
        />,
      ),
    ).toBe("");
  });
});

describe("SettingsPanel featuring settings", () => {
  it("shows the featuring placement controls, tabs and live preview", () => {
    const html = renderToString(
      <SettingsPanel
        settings={makeSettings({ featuringPlacement: "artist", featuringLabel: "feat." })}
        onSave={noop}
        onClose={noop}
        initialTab="artists"
      />,
    );
    expect(html).toContain("Collaborazioni (featuring)");
    expect(html).toContain("Dove scrivere i featuring");
    expect(html).toContain("Etichetta featuring");
    expect(html).toContain("A feat. B, C with D");
    expect(html).toContain("Ricerca");
    expect(html).toContain("Artisti");
  });
});

describe("UpdatesSection", () => {
  it("shows the installed version and update controls in settings", () => {
    const html = renderToString(
      <UpdatesSection
        appVersion="0.1.0+120"
        state={makeUpdateState({ status: "available", notes: "Correzioni varie." })}
        onCheck={noop}
        onInstall={noop}
        onRestart={noop}
      />,
    );
    expect(html).toContain("Aggiornamenti");
    expect(html).toContain("Versione installata");
    expect(html).toContain("v0.1.0+120");
    expect(html).toContain("Nuova versione disponibile:");
    expect(html).toContain("v0.1.0+121");
    expect(html).toContain("Correzioni varie.");
    expect(html).toContain("Installa aggiornamento");
    expect(html).toContain("Controlla aggiornamenti");

    const settingsHtml = renderToString(
      <SettingsPanel
        settings={makeSettings()}
        onSave={noop}
        onClose={noop}
        initialTab="updates"
        appVersion="0.1.0+120"
        updateState={makeUpdateState({ status: "up-to-date" })}
        onCheckUpdate={noop}
        onInstallUpdate={noop}
        onRestartUpdate={noop}
      />,
    );
    expect(settingsHtml).toContain("Aggiornamenti");
    expect(settingsHtml).toContain("Aggiornata");
  });
});

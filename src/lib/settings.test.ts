import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  sanitizeSettings,
  saveSettings,
} from "./settings";
import { ALL_FIELD_IDS } from "./fields";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("settings", () => {
  it("has sane defaults", () => {
    expect(DEFAULT_SETTINGS.metadataProvider).toBe("apple");
    expect(DEFAULT_SETTINGS.country).toBe("IT");
    expect(DEFAULT_SETTINGS.artworkSize).toBe(1500);
    expect(DEFAULT_SETTINGS.removeUnselectedTags).toBe(true);
    expect(DEFAULT_SETTINGS.stripSingleSuffix).toBe(true);
    expect(DEFAULT_SETTINGS.preferExplicit).toBe(true);
    expect(DEFAULT_SETTINGS.preferDeluxe).toBe(true);
    expect(DEFAULT_SETTINGS.useVariousArtistsForMultiArtistAlbums).toBe(false);
    expect(DEFAULT_SETTINGS.featuringPlacement).toBe("title");
    expect(DEFAULT_SETTINGS.featuringLabel).toBe("feat.");
    expect(DEFAULT_SETTINGS.lyricsProvider).toBe("genius");
    expect(DEFAULT_SETTINGS.lyricsFallbackEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.musixmatchApiKey).toBe("");
    expect(DEFAULT_SETTINGS.customLyricsSiteName).toBe("");
    expect(DEFAULT_SETTINGS.customLyricsUrlTemplate).toBe("");
    expect(DEFAULT_SETTINGS.customLyricsSelector).toBe("");
    expect(DEFAULT_SETTINGS.autoRenameFiles).toBe(false);
    expect(DEFAULT_SETTINGS.renameTemplate).toBe("{artist} - {album} - {title}");
    expect(DEFAULT_SETTINGS.writeId3v1).toBe(true);
    expect(DEFAULT_SETTINGS.fields).toEqual(ALL_FIELD_IDS);
  });

  it("sanitizes arbitrary input", () => {
    const clean = sanitizeSettings({
      metadataProvider: "deezer",
      country: "us",
      searchLimit: 999,
      artworkSize: 10,
      fields: ["title", "bogus", "title", "artwork"],
      removeUnselectedTags: "yes",
      lyricsStorage: "nope",
      geniusToken: "  abc  ",
      lyricsProvider: "musixmatch",
      lyricsFallbackEnabled: false,
      musixmatchApiKey: "  key\u0000  ",
      customLyricsSiteName: "  Testi & Co\u0007 ",
      customLyricsUrlTemplate: " https://example.test/{artist}/{title} ",
      customLyricsSelector: "  div.lyrics  ",
      preferExplicit: false,
      preferDeluxe: false,
      useVariousArtistsForMultiArtistAlbums: true,
      featuringPlacement: "artist",
      featuringLabel: "featuring",
      autoRenameFiles: true,
      renameTemplate: "  {title}\u0000 - {artist}  ",
      writeId3v1: false,
    });
    expect(clean.metadataProvider).toBe("deezer");
    expect(clean.country).toBe("US");
    expect(clean.searchLimit).toBe(50);
    expect(clean.artworkSize).toBe(500);
    expect(clean.fields).toEqual(["title", "artwork"]);
    expect(clean.removeUnselectedTags).toBe(true);
    expect(clean.lyricsStorage).toBe("embedded");
    expect(clean.geniusToken).toBe("abc");
    expect(clean.lyricsProvider).toBe("musixmatch");
    expect(clean.lyricsFallbackEnabled).toBe(false);
    expect(clean.musixmatchApiKey).toBe("key");
    expect(clean.customLyricsSiteName).toBe("Testi & Co");
    expect(clean.customLyricsUrlTemplate).toBe("https://example.test/{artist}/{title}");
    expect(clean.customLyricsSelector).toBe("div.lyrics");
    expect(clean.preferExplicit).toBe(false);
    expect(clean.preferDeluxe).toBe(false);
    expect(clean.useVariousArtistsForMultiArtistAlbums).toBe(true);
    expect(clean.featuringPlacement).toBe("artist");
    expect(clean.featuringLabel).toBe("featuring");
    expect(clean.autoRenameFiles).toBe(true);
    expect(clean.renameTemplate).toBe("{title} - {artist}");
    expect(clean.writeId3v1).toBe(false);
  });

  it("falls back to the default rename template when blank", () => {
    expect(sanitizeSettings({ renameTemplate: "   " }).renameTemplate).toBe(
      "{artist} - {album} - {title}",
    );
    expect(sanitizeSettings({ renameTemplate: 42 }).renameTemplate).toBe(
      "{artist} - {album} - {title}",
    );
  });

  it("rejects malformed country codes and preserves an explicit empty field list", () => {
    const clean = sanitizeSettings({ country: "italy", fields: [] });
    expect(clean.country).toBe("IT");
    expect(clean.fields).toEqual([]);
  });

  it("defaults the metadata provider to Apple Music for older or invalid settings", () => {
    expect(sanitizeSettings({}).metadataProvider).toBe("apple");
    expect(sanitizeSettings({ metadataProvider: "spotify" }).metadataProvider).toBe("apple");
    expect(sanitizeSettings({ metadataProvider: "deezer" }).metadataProvider).toBe("deezer");
  });

  it("sanitizes featuring preferences", () => {
    expect(sanitizeSettings({}).featuringPlacement).toBe("title");
    expect(sanitizeSettings({}).featuringLabel).toBe("feat.");
    expect(
      sanitizeSettings({ featuringPlacement: "artist", featuringLabel: "ft" }).featuringLabel,
    ).toBe("ft.");
    expect(
      sanitizeSettings({ featuringPlacement: "artist", featuringLabel: "ft." }).featuringLabel,
    ).toBe("ft.");
    expect(
      sanitizeSettings({ featuringPlacement: "nope", featuringLabel: "nope" }),
    ).toMatchObject({ featuringPlacement: "title", featuringLabel: "feat." });
  });

  it("sanitizes lyrics provider settings and defaults invalid values", () => {
    expect(sanitizeSettings({}).lyricsProvider).toBe("genius");
    expect(sanitizeSettings({}).lyricsFallbackEnabled).toBe(true);
    expect(sanitizeSettings({ lyricsProvider: "spotify" }).lyricsProvider).toBe("genius");
    expect(sanitizeSettings({ lyricsProvider: "lrclib" }).lyricsProvider).toBe("lrclib");
    expect(sanitizeSettings({ lyricsProvider: "lyricsovh" }).lyricsProvider).toBe("lyricsovh");
    expect(sanitizeSettings({ lyricsProvider: "custom" }).lyricsProvider).toBe("custom");
    expect(sanitizeSettings({ lyricsFallbackEnabled: "no" }).lyricsFallbackEnabled).toBe(true);
    expect(
      sanitizeSettings({
        customLyricsUrlTemplate: `https://example.test/${"x".repeat(1200)}`,
      }).customLyricsUrlTemplate.length,
    ).toBe(1000);
  });

  it("returns defaults when nothing is stored or JSON is corrupted", () => {
    const storage = memoryStorage();
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    storage.setItem(SETTINGS_STORAGE_KEY, "{broken");
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it("saves sanitized settings and loads them back", () => {
    const storage = memoryStorage();
    const saved = saveSettings(
      {
        ...DEFAULT_SETTINGS,
        metadataProvider: "deezer",
        country: "gb",
        searchLimit: 5,
        fields: ["artist", "title"],
        lyricsStorage: "both",
        backupBeforeWrite: false,
        autoRenameFiles: true,
        renameTemplate: "{artist} - {title}",
        writeId3v1: false,
      },
      storage,
    );
    expect(saved.metadataProvider).toBe("deezer");
    expect(saved.country).toBe("GB");
    expect(saved.fields).toEqual(["title", "artist"]);
    expect(saved.lyricsStorage).toBe("both");
    const loaded = loadSettings(storage);
    expect(loaded).toEqual(saved);
    expect(loaded.backupBeforeWrite).toBe(false);
    expect(loaded.autoRenameFiles).toBe(true);
    expect(loaded.renameTemplate).toBe("{artist} - {title}");
    expect(loaded.writeId3v1).toBe(false);
  });
});

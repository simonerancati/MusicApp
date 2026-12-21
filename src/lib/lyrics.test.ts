import { describe, expect, it } from "vitest";
import {
  BUILTIN_LYRICS_PROVIDERS,
  buildLyricsRequest,
  customLyricsSiteName,
  isCustomLyricsConfigured,
  isLyricsProvider,
  lyricsFallbackOrder,
  lyricsProviderDisplayName,
  lyricsProviderLabel,
  resolveCustomLyricsUrl,
  validateCustomLyricsTemplate,
} from "./lyrics";
import { makeSettings } from "./testFixtures";

describe("lyrics provider helpers", () => {
  it("recognizes the supported providers", () => {
    for (const provider of ["genius", "musixmatch", "lrclib", "lyricsovh", "custom"]) {
      expect(isLyricsProvider(provider)).toBe(true);
    }
    expect(isLyricsProvider("spotify")).toBe(false);
    expect(isLyricsProvider(null)).toBe(false);
    expect(lyricsProviderLabel("genius")).toBe("Genius");
    expect(lyricsProviderLabel("musixmatch")).toBe("Musixmatch");
    expect(lyricsProviderLabel("lrclib")).toBe("LRCLIB");
    expect(lyricsProviderLabel("lyricsovh")).toBe("Lyrics.ovh");
    expect(BUILTIN_LYRICS_PROVIDERS).toEqual([
      "genius",
      "musixmatch",
      "lrclib",
      "lyricsovh",
    ]);
  });

  it("shows the configured name for a custom site", () => {
    expect(
      lyricsProviderDisplayName(
        makeSettings({ lyricsProvider: "custom", customLyricsSiteName: "  Testi Italia " }),
      ),
    ).toBe("Testi Italia");
    expect(
      lyricsProviderDisplayName(
        makeSettings({ lyricsProvider: "custom", customLyricsSiteName: "   " }),
      ),
    ).toBe("Sito personalizzato");
    expect(customLyricsSiteName(makeSettings({ customLyricsSiteName: "" }))).toBe(
      "Sito personalizzato",
    );
    expect(lyricsProviderDisplayName(makeSettings({ lyricsProvider: "musixmatch" }))).toBe(
      "Musixmatch",
    );
  });

  it("builds fallback orders with the selected provider first", () => {
    expect(lyricsFallbackOrder("genius", false)).toEqual(["genius"]);
    expect(lyricsFallbackOrder("genius", true)).toEqual([
      "genius",
      "musixmatch",
      "lrclib",
      "lyricsovh",
    ]);
    expect(lyricsFallbackOrder("musixmatch", true)).toEqual([
      "musixmatch",
      "genius",
      "lrclib",
      "lyricsovh",
    ]);
    expect(lyricsFallbackOrder("custom", true)).toEqual([
      "custom",
      "genius",
      "musixmatch",
      "lrclib",
      "lyricsovh",
    ]);
  });

  it("maps settings into a backend lyrics request", () => {
    const request = buildLyricsRequest(
      makeSettings({
        lyricsProvider: "custom",
        lyricsFallbackEnabled: false,
        geniusToken: "  genius-token ",
        musixmatchApiKey: " mxm-key ",
        customLyricsSiteName: " Testi ",
        customLyricsUrlTemplate: " https://example.test/{title} ",
        customLyricsSelector: " .lyrics ",
      }),
      "Bohemian Rhapsody",
      "Queen",
    );
    expect(request).toEqual({
      provider: "custom",
      title: "Bohemian Rhapsody",
      artist: "Queen",
      fallback: false,
      geniusToken: "genius-token",
      musixmatchApiKey: "mxm-key",
      customSiteName: "Testi",
      customUrlTemplate: "https://example.test/{title}",
      customSelector: ".lyrics",
    });
  });
});

describe("custom lyrics site configuration", () => {
  it("validates http and https templates", () => {
    expect(validateCustomLyricsTemplate("https://example.test/lyrics/{title}")).toBeNull();
    expect(validateCustomLyricsTemplate("http://localhost:8080/{artist}/{title}")).toBeNull();
    expect(validateCustomLyricsTemplate("")).toContain("Inserisci");
    expect(validateCustomLyricsTemplate("file:///etc/passwd")).toContain("http://");
    expect(validateCustomLyricsTemplate("javascript:alert(1)")).toContain("http://");
    expect(validateCustomLyricsTemplate("https://example.test/\n{title}")).toContain(
      "caratteri non validi",
    );
    expect(validateCustomLyricsTemplate("https://")).not.toBeNull();
    expect(
      validateCustomLyricsTemplate(`https://example.test/${"x".repeat(1001)}`),
    ).toContain("troppo lungo");
    expect(isCustomLyricsConfigured(makeSettings({ customLyricsUrlTemplate: "" }))).toBe(false);
    expect(
      isCustomLyricsConfigured(
        makeSettings({ customLyricsUrlTemplate: "https://example.test/{title}" }),
      ),
    ).toBe(true);
  });

  it("resolves placeholders with URL encoding and slugs", () => {
    const url = resolveCustomLyricsUrl(
      "https://example.test/lyrics/{artist_slug}/{title_slug}?q={query}&t={title}",
      "Perché (Live) & More",
      "Artista Unico",
    );
    expect(url).not.toBeNull();
    expect(url).toContain("https://example.test/lyrics/artista-unico/perche-live-more?");
    expect(url).toContain("q=Perch%C3%A9%20%28Live%29%20%26%20More%20Artista%20Unico");
    expect(url).toContain("t=Perch%C3%A9%20%28Live%29%20%26%20More");
    expect(resolveCustomLyricsUrl("file:///etc/{title}", "Song", "Artist")).toBeNull();
    expect(resolveCustomLyricsUrl("https://example.test/{artist}", "Song", "A & B")).toContain(
      "https://example.test/A%20%26%20B",
    );
  });
});

import { describe, expect, it } from "vitest";
import {
  VARIOUS_ARTISTS,
  appleValues,
  applyFeaturingFormatting,
  backupPathFor,
  extractFeaturing,
  featuringFreeSearch,
  fileSearchQuery,
  initialValues,
  isMultiArtistAlbum,
  lrcPathFor,
  mergeAppleValues,
  normalizeAlbumName,
  pathWithFileName,
  thumbnailUrl,
  withoutFeaturingArtist,
  withoutFeaturingQuery,
  withoutFeaturingTitle,
} from "./normalize";
import { emptyTagValues } from "./fields";
import { makeAppleTrack, makeFileInfo } from "./testFixtures";

describe("normalizeAlbumName", () => {
  it("strips Apple's single suffix", () => {
    expect(normalizeAlbumName("Bohemian Rhapsody - Single")).toBe("Bohemian Rhapsody");
    expect(normalizeAlbumName("Song – Single")).toBe("Song");
    expect(normalizeAlbumName("Song — SINGLE")).toBe("Song");
    expect(normalizeAlbumName("  Song - Single  ")).toBe("Song");
  });

  it("keeps normal album names untouched", () => {
    expect(normalizeAlbumName("A Night at the Opera")).toBe("A Night at the Opera");
    expect(normalizeAlbumName("Single Ladies")).toBe("Single Ladies");
  });
});

describe("initialValues and search query", () => {
  it("uses only metadata already in the file", () => {
    const untagged = makeFileInfo();
    const values = initialValues(untagged);
    expect(values.title).toBe("");
    expect(values.artist).toBe("");
    expect(fileSearchQuery(untagged)).toBe("");
  });

  it("fills initial values from embedded tags and builds the query from them", () => {
    const info = makeFileInfo({ title: "Bohemian Rhapsody", artist: "Queen", genre: "Rock" });
    const values = initialValues(info);
    expect(values.title).toBe("Bohemian Rhapsody");
    expect(values.artist).toBe("Queen");
    expect(values.genre).toBe("Rock");
    expect(fileSearchQuery(info)).toBe("Bohemian Rhapsody Queen");
  });

  it("builds the query when only one tag is present", () => {
    expect(fileSearchQuery(makeFileInfo({ title: "Bohemian Rhapsody" }))).toBe(
      "Bohemian Rhapsody",
    );
    expect(fileSearchQuery(makeFileInfo({ artist: "Queen" }))).toBe("Queen");
  });
});

describe("appleValues", () => {
  it("maps Apple fields and strips - Single", () => {
    const apple = appleValues(makeAppleTrack({ album: "Bohemian Rhapsody - Single" }), true);
    expect(apple.title).toBe("Bohemian Rhapsody");
    expect(apple.artist).toBe("Queen");
    expect(apple.album).toBe("Bohemian Rhapsody");
    expect(apple.albumArtist).toBe("Queen");
    expect(apple.trackNumber).toBe("11");
    expect(apple.trackTotal).toBe("12");
    expect(apple.discNumber).toBe("1");
    expect(apple.year).toBe("1975");
    expect(apple.genre).toBe("Rock");
    expect(apple.isrc).toBe("GBUM71029604");
    expect(apple.composer).toBeUndefined();
    expect(apple.comment).toBeUndefined();
    expect(apple.lyrics).toBeUndefined();
  });

  it("keeps the single suffix when disabled and falls back to releaseDate", () => {
    const apple = appleValues(
      makeAppleTrack({ album: "Song - Single", year: null, releaseDate: "2021-04-02T00:00:00Z" }),
      false,
    );
    expect(apple.album).toBe("Song - Single");
    expect(apple.year).toBe("2021");
  });

  it("uses Various Artists for multi-artist albums only when enabled", () => {
    const compilation = makeAppleTrack({
      album: "Suicide Squad: The Album",
      artist: "twenty one pilots",
      albumArtist: "Various Artists",
    });
    expect(appleValues(compilation, true).albumArtist).toBe("Various Artists");
    expect(isMultiArtistAlbum(compilation)).toBe(true);

    const soundtrack = makeAppleTrack({
      album: "A Star Is Born Soundtrack",
      artist: "Lady Gaga",
      albumArtist: "Lady Gaga & Bradley Cooper",
    });
    expect(appleValues(soundtrack, true, true).albumArtist).toBe(VARIOUS_ARTISTS);
    expect(appleValues(soundtrack, true, true).artist).toBe("Lady Gaga");
    expect(appleValues(soundtrack, true, false).albumArtist).toBe("Lady Gaga & Bradley Cooper");
    expect(isMultiArtistAlbum(soundtrack)).toBe(true);

    const localized = makeAppleTrack({
      artist: "Artist",
      albumArtist: "Artisti Vari",
    });
    expect(isMultiArtistAlbum(localized)).toBe(true);
    expect(appleValues(localized, true, true).albumArtist).toBe(VARIOUS_ARTISTS);
  });

  it("does not treat single-artist albums with featured tracks as various artists", () => {
    const bowieCollection = makeAppleTrack({
      artist: "Queen & David Bowie",
      albumArtist: "David Bowie",
      album: "Legacy",
    });
    expect(isMultiArtistAlbum(bowieCollection)).toBe(false);
    expect(appleValues(bowieCollection, true, true).albumArtist).toBe("David Bowie");

    const normal = makeAppleTrack({ artist: "Queen", albumArtist: "Queen" });
    expect(isMultiArtistAlbum(normal)).toBe(false);
    expect(isMultiArtistAlbum(makeAppleTrack({ albumArtist: null }))).toBe(false);
  });

  it("merges into existing values without wiping composer or lyrics", () => {
    const current = { ...emptyTagValues(), composer: "Freddie", lyrics: "Existing lyrics" };
    const merged = mergeAppleValues(current, {
      title: "New",
      album: "",
      artist: undefined,
    });
    expect(merged.title).toBe("New");
    expect(merged.composer).toBe("Freddie");
    expect(merged.lyrics).toBe("Existing lyrics");
  });
});

describe("featuring formatting", () => {
  it("extracts bracketed and trailing featuring credits", () => {
    expect(extractFeaturing("Canzone (feat. B, C, D)")).toEqual({
      title: "Canzone",
      credits: [{ kind: "feat", artists: "B, C, D" }],
    });
    expect(extractFeaturing("Canzone [ft. B]")).toEqual({
      title: "Canzone",
      credits: [{ kind: "feat", artists: "B" }],
    });
    expect(extractFeaturing("Canzone featuring B & C")).toEqual({
      title: "Canzone",
      credits: [{ kind: "feat", artists: "B & C" }],
    });
    expect(extractFeaturing("Canzone (Live) [feat. B]")).toEqual({
      title: "Canzone (Live)",
      credits: [{ kind: "feat", artists: "B" }],
    });
    expect(extractFeaturing("Canzone (feat. B) - Remastered")).toEqual({
      title: "Canzone - Remastered",
      credits: [{ kind: "feat", artists: "B" }],
    });
    expect(extractFeaturing("Canzone")).toEqual({ title: "Canzone", credits: [] });
  });

  it("recognizes with credits while preserving their notation", () => {
    expect(extractFeaturing("Canzone (with B)")).toEqual({
      title: "Canzone",
      credits: [{ kind: "with", artists: "B" }],
    });
    expect(extractFeaturing("Canzone [With B, C]")).toEqual({
      title: "Canzone",
      credits: [{ kind: "with", artists: "B, C" }],
    });
    expect(
      applyFeaturingFormatting("Canzone (with B, C)", "A", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone", artist: "A with B, C" });
    expect(
      applyFeaturingFormatting("Canzone [with B]", "A", {
        placement: "artist",
        label: "ft.",
      }),
    ).toEqual({ title: "Canzone", artist: "A with B" });
  });

  it("does not treat an unbracketed 'with' as featuring", () => {
    expect(
      applyFeaturingFormatting("Stay with Me", "A", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Stay with Me", artist: "A" });
  });

  it("keeps the original title when featuring stays in the title", () => {
    expect(
      applyFeaturingFormatting("Canzone (feat. B, C)", "A", {
        placement: "title",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone (feat. B, C)", artist: "A" });
    expect(
      applyFeaturingFormatting("Canzone (with B)", "A", {
        placement: "title",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone (with B)", artist: "A" });
  });

  it("moves featuring to the artist with the chosen label", () => {
    expect(
      applyFeaturingFormatting("Canzone (feat. B, C, D)", "A", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone", artist: "A feat. B, C, D" });
    expect(
      applyFeaturingFormatting("Canzone [ft. B]", "A", {
        placement: "artist",
        label: "ft.",
      }),
    ).toEqual({ title: "Canzone", artist: "A ft. B" });
    expect(
      applyFeaturingFormatting("Canzone featuring B", "A", {
        placement: "artist",
        label: "featuring",
      }),
    ).toEqual({ title: "Canzone", artist: "A featuring B" });
  });

  it("preserves other title qualifiers and avoids empty titles", () => {
    expect(
      applyFeaturingFormatting("Canzone (Live) [feat. B]", "A", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone (Live)", artist: "A feat. B" });
    expect(
      applyFeaturingFormatting("(feat. B)", "A", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "(feat. B)", artist: "A" });
    expect(
      applyFeaturingFormatting("(with B)", "A", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "(with B)", artist: "A" });
  });

  it("does not duplicate an existing featuring credit", () => {
    expect(
      applyFeaturingFormatting("Canzone (feat. B)", "A feat. B", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone", artist: "A feat. B" });
    expect(
      applyFeaturingFormatting("Canzone (feat. C)", "A feat. B", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone", artist: "A feat. B, C" });
    expect(
      applyFeaturingFormatting("Canzone (with B)", "A with B", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone", artist: "A with B" });
    expect(
      applyFeaturingFormatting("Canzone (with C)", "A with B", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone", artist: "A with B, C" });
  });

  it("combines with credits with existing feat credits", () => {
    expect(
      applyFeaturingFormatting("Canzone (with C)", "A feat. B", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone", artist: "A feat. B with C" });
    expect(
      applyFeaturingFormatting("Canzone (feat. C)", "A with B", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone", artist: "A with B feat. C" });
    expect(
      applyFeaturingFormatting("Canzone (feat. B) (with C)", "A", {
        placement: "artist",
        label: "feat.",
      }),
    ).toEqual({ title: "Canzone", artist: "A feat. B with C" });
  });

  it("uses the artist preference when mapping provider values", () => {
    const apple = appleValues(
      makeAppleTrack({ title: "Canzone (feat. B, C)", artist: "A" }),
      true,
      false,
      { placement: "artist", label: "feat." },
    );
    expect(apple.title).toBe("Canzone");
    expect(apple.artist).toBe("A feat. B, C");
    expect(apple.albumArtist).toBe("A");
  });
});

describe("featuring-free fallback searches", () => {
  it("removes featuring credits from titles, artists and queries", () => {
    expect(withoutFeaturingTitle("Canzone (feat. B, C)")).toBe("Canzone");
    expect(withoutFeaturingTitle("Canzone - feat. B")).toBe("Canzone");
    expect(withoutFeaturingTitle("Canzone (with B)")).toBe("Canzone");
    expect(withoutFeaturingTitle("Canzone (Live) [feat. B]")).toBe("Canzone (Live)");
    expect(withoutFeaturingTitle("Canzone")).toBe("Canzone");
    expect(withoutFeaturingArtist("A feat. B, C")).toBe("A");
    expect(withoutFeaturingArtist("A with B")).toBe("A");
    expect(withoutFeaturingArtist("A & B")).toBe("A & B");
    expect(withoutFeaturingQuery("Canzone (feat. B) A")).toBe("Canzone A");
    expect(withoutFeaturingQuery("Canzone A feat. B")).toBe("Canzone A");
    expect(withoutFeaturingQuery("Canzone A")).toBe("Canzone A");
  });

  it("builds a cleaned search only when featuring credits are present", () => {
    expect(
      featuringFreeSearch("Canzone (feat. B)", "A feat. C", "Canzone (feat. B) A feat. C"),
    ).toEqual({ title: "Canzone", artist: "A", query: "Canzone A" });
    expect(
      featuringFreeSearch("Canzone", "A feat. C", "Canzone A feat. C"),
    ).toEqual({ title: "Canzone", artist: "A", query: "Canzone A" });
    expect(featuringFreeSearch("Canzone", "A", "Canzone A")).toBeNull();
    expect(
      featuringFreeSearch("", "", "Canzone (feat. B) A"),
    ).toEqual({ title: "", artist: "", query: "Canzone A" });
    expect(featuringFreeSearch("", "", "Canzone A")).toBeNull();
  });
});

describe("path and thumbnail helpers", () => {
  it("rewrites artwork thumbnails", () => {
    expect(thumbnailUrl("https://x.test/a.jpg/100x100bb.jpg", 200)).toBe(
      "https://x.test/a.jpg/200x200bb.jpg",
    );
    expect(thumbnailUrl("https://x.test/a.jpg/100x100bb.jpg")).toBe(
      "https://x.test/a.jpg/200x200bb.jpg",
    );
  });

  it("rewrites Deezer cover thumbnails and leaves unknown URLs unchanged", () => {
    expect(
      thumbnailUrl(
        "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg",
        160,
      ),
    ).toBe("https://cdn-images.dzcdn.net/images/cover/abc/160x160-000000-80-0-0.jpg");
    expect(thumbnailUrl("https://example.test/cover.jpg", 300)).toBe(
      "https://example.test/cover.jpg",
    );
  });

  it("creates lrc and backup paths", () => {
    expect(lrcPathFor("/music/song.mp3")).toBe("/music/song.lrc");
    expect(lrcPathFor("/music/song")).toBe("/music/song.lrc");
    expect(backupPathFor("/music/song.flac")).toBe("/music/song.flac.bak");
  });

  it("replaces only the file name part of a path", () => {
    expect(pathWithFileName("/music/album/song.mp3", "New Name.mp3")).toBe(
      "/music/album/New Name.mp3",
    );
    expect(pathWithFileName("C:\\Music\\song.mp3", "New.mp3")).toBe(
      "C:\\Music\\New.mp3",
    );
    expect(pathWithFileName("song.mp3", "New.mp3")).toBe("New.mp3");
  });
});

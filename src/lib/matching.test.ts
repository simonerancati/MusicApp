import { describe, expect, it } from "vitest";
import {
  analyzeAppleCandidates,
  baseAlbumKey,
  baseTitleForMatch,
  findSharedAlbums,
  groupAppleTracksByAlbum,
  isCleanedTrack,
  isDeluxeTrack,
  isExplicitTrack,
  isRelevantAppleTrack,
  isSingleTrack,
  pickPreferredAppleTrack,
  rankAppleTracks,
  variantLabel,
  versionPreferenceScore,
} from "./matching";
import { makeAppleTrack, makeFileInfo, makeSettings } from "./testFixtures";

const settings = makeSettings();

describe("base title and album normalization", () => {
  it("strips qualifiers from song titles for matching", () => {
    expect(baseTitleForMatch("Bohemian Rhapsody (Live in Budapest)")).toBe("bohemian rhapsody");
    expect(baseTitleForMatch("Bohemian Rhapsody - Remastered 2011")).toBe("bohemian rhapsody");
    expect(baseTitleForMatch("Bohemian Rhapsody")).toBe("bohemian rhapsody");
  });

  it("groups different editions of the same album", () => {
    expect(baseAlbumKey("A Night At The Opera (Deluxe Edition)")).toBe("a night at the opera");
    expect(baseAlbumKey("A Night At The Opera")).toBe("a night at the opera");
    expect(baseAlbumKey("After Hours (Deluxe)")).toBe("after hours");
    expect(baseAlbumKey("Bohemian Rhapsody - Single")).toBe("bohemian rhapsody");
    expect(baseAlbumKey("The Platinum Collection")).not.toBe(baseAlbumKey("A Night At The Opera"));
    expect(baseAlbumKey("Suicide Squad: The Album (Collector's Edition)")).toBe(
      "suicide squad the album",
    );
  });
});

describe("relevance filtering", () => {
  it("accepts the same title and artist", () => {
    expect(isRelevantAppleTrack(makeAppleTrack(), "Bohemian Rhapsody", "Queen")).toBe(true);
  });

  it("handles leading The, featured artists and remaster tags", () => {
    expect(
      isRelevantAppleTrack(
        makeAppleTrack({ artist: "Beatles", title: "Hey Jude" }),
        "Hey Jude - Remastered 2009",
        "The Beatles",
      ),
    ).toBe(true);
    expect(
      isRelevantAppleTrack(
        makeAppleTrack({ artist: "The Weeknd & ROSALÍA", title: "Blinding Lights" }),
        "Blinding Lights",
        "The Weeknd",
      ),
    ).toBe(true);
  });

  it("rejects different artists and live/remix variants for a plain title", () => {
    expect(
      isRelevantAppleTrack(
        makeAppleTrack({ artist: "Panic! At The Disco", album: "Suicide Squad: The Album" }),
        "Bohemian Rhapsody",
        "Queen",
      ),
    ).toBe(false);
    expect(
      isRelevantAppleTrack(
        makeAppleTrack({ title: "Bohemian Rhapsody (Live in Budapest)" }),
        "Bohemian Rhapsody",
        "Queen",
      ),
    ).toBe(false);
    expect(
      isRelevantAppleTrack(
        makeAppleTrack({ title: "Blinding Lights (Remix)", artist: "The Weeknd & ROSALÍA" }),
        "Blinding Lights",
        "The Weeknd",
      ),
    ).toBe(false);
  });

  it("keeps a live version when the file metadata itself says live", () => {
    expect(
      isRelevantAppleTrack(
        makeAppleTrack({ title: "Bohemian Rhapsody (Live at Wembley)" }),
        "Bohemian Rhapsody (Live)",
        "Queen",
      ),
    ).toBe(true);
  });

  it("rejects unrelated titles", () => {
    expect(isRelevantAppleTrack(makeAppleTrack({ title: "We Will Rock You" }), "Bohemian Rhapsody", "Queen")).toBe(
      false,
    );
    expect(isRelevantAppleTrack(makeAppleTrack(), "", "Queen")).toBe(false);
  });
});

describe("explicit and deluxe preferences", () => {
  it("detects explicit, cleaned and deluxe tracks", () => {
    expect(isExplicitTrack(makeAppleTrack({ explicit: "explicit" }))).toBe(true);
    expect(isCleanedTrack(makeAppleTrack({ explicit: "cleaned" }))).toBe(true);
    expect(isDeluxeTrack(makeAppleTrack({ album: "After Hours (Deluxe)" }))).toBe(true);
    expect(isDeluxeTrack(makeAppleTrack({ album: "After Hours" }))).toBe(false);
    expect(variantLabel(makeAppleTrack({ explicit: "explicit", album: "After Hours (Deluxe)" }))).toBe(
      "Deluxe · Explicit",
    );
  });

  it("prefers explicit and deluxe via settings", () => {
    const standard = makeAppleTrack({ collectionId: 1, album: "After Hours", explicit: "notExplicit" });
    const cleanDeluxe = makeAppleTrack({
      collectionId: 2,
      album: "After Hours (Deluxe)",
      explicit: "cleaned",
    });
    const explicit = makeAppleTrack({ collectionId: 3, album: "After Hours", explicit: "explicit" });
    const explicitDeluxe = makeAppleTrack({
      collectionId: 4,
      album: "After Hours (Deluxe)",
      explicit: "explicit",
    });
    const on = makeSettings({ preferExplicit: true, preferDeluxe: true });
    expect(versionPreferenceScore(explicitDeluxe, on)).toBeGreaterThan(
      versionPreferenceScore(explicit, on),
    );
    expect(versionPreferenceScore(explicit, on)).toBeGreaterThan(
      versionPreferenceScore(cleanDeluxe, on),
    );
    expect(pickPreferredAppleTrack([standard, cleanDeluxe, explicit, explicitDeluxe], on)).toBe(
      explicitDeluxe,
    );
    const off = makeSettings({ preferExplicit: false, preferDeluxe: false });
    expect(versionPreferenceScore(explicitDeluxe, off)).toBe(0);
    expect(pickPreferredAppleTrack([standard, explicitDeluxe], off)).toBe(standard);
  });

  it("ranks explicit deluxe first in search results", () => {
    const standard = makeAppleTrack({ collectionId: 1, album: "After Hours", explicit: "notExplicit" });
    const explicitDeluxe = makeAppleTrack({
      collectionId: 2,
      album: "After Hours (Deluxe)",
      explicit: "explicit",
    });
    const ranked = rankAppleTracks([standard, explicitDeluxe], "Blinding Lights", "The Weeknd", settings);
    expect(ranked[0]).toBe(explicitDeluxe);
  });
});

describe("albums versus singles", () => {
  it("detects Apple-style single releases by album name", () => {
    expect(isSingleTrack(makeAppleTrack({ album: "Old Fashioned - Single" }))).toBe(true);
    expect(isSingleTrack(makeAppleTrack({ album: "Old Fashioned (Single)" }))).toBe(true);
    expect(isSingleTrack(makeAppleTrack({ album: "Florescence" }))).toBe(false);
    expect(isSingleTrack(makeAppleTrack({ album: "Single Ladies" }))).toBe(false);
    expect(isSingleTrack(makeAppleTrack({ album: "Worst of You", trackTotal: 1 }))).toBe(true);
    expect(isSingleTrack(makeAppleTrack({ album: "Florescence", trackTotal: 15 }))).toBe(false);
  });

  it("lists albums before singles in search results", () => {
    const single = makeAppleTrack({
      trackId: 1,
      collectionId: 1,
      album: "Bohemian Rhapsody - Single",
    });
    const album = makeAppleTrack({ trackId: 2, collectionId: 2, album: "A Night At The Opera" });
    const ranked = rankAppleTracks([single, album], "Bohemian Rhapsody", "Queen", settings);
    expect(ranked[0]).toBe(album);
    expect(ranked[1]).toBe(single);
  });

  it("auto-matches the album and ignores the single when both exist", () => {
    const single = makeAppleTrack({
      collectionId: 10,
      album: "Bohemian Rhapsody - Single",
    });
    const album = makeAppleTrack({ collectionId: 11, album: "A Night At The Opera" });
    const analysis = analyzeAppleCandidates(
      [single, album],
      "Bohemian Rhapsody",
      "Queen",
      settings,
    );
    expect(analysis.needsChoice).toBe(false);
    expect(analysis.choice?.collectionId).toBe(11);
    expect(analysis.relevant.every((track) => !isSingleTrack(track))).toBe(true);
  });

  it("never opens the chooser for singles only and picks the best one", () => {
    const plain = makeAppleTrack({ collectionId: 20, album: "Greatest Hits - Single" });
    const explicit = makeAppleTrack({
      collectionId: 21,
      album: "Bohemian Rhapsody - Single",
      explicit: "explicit",
    });
    const analysis = analyzeAppleCandidates(
      [plain, explicit],
      "Bohemian Rhapsody",
      "Queen",
      makeSettings({ preferExplicit: true }),
    );
    expect(analysis.groups).toHaveLength(2);
    expect(analysis.needsChoice).toBe(false);
    expect(analysis.choice?.collectionId).toBe(21);
  });
});

describe("album grouping and auto-match analysis", () => {
  const albums = [
    makeAppleTrack({ collectionId: 1, album: "A Night At The Opera", explicit: "notExplicit" }),
    makeAppleTrack({
      collectionId: 2,
      album: "A Night At The Opera (Deluxe Edition)",
      explicit: "explicit",
    }),
    makeAppleTrack({ collectionId: 3, album: "Greatest Hits" }),
    makeAppleTrack({ collectionId: 4, album: "Bohemian Rhapsody (The Original Soundtrack)" }),
  ];

  it("groups editions of the same album and keeps distinct albums apart", () => {
    const groups = groupAppleTracksByAlbum(albums, settings);
    expect(groups).toHaveLength(3);
    expect(groups[0].tracks).toHaveLength(2);
    expect(groups[0].tracks[0].collectionId).toBe(2);
  });

  it("auto-selects the explicit deluxe when the song belongs to one album", () => {
    const analysis = analyzeAppleCandidates(
      albums.slice(0, 2),
      "Bohemian Rhapsody",
      "Queen",
      settings,
    );
    expect(analysis.needsChoice).toBe(false);
    expect(analysis.choice?.collectionId).toBe(2);
  });

  it("asks the user when the song appears on several albums", () => {
    const analysis = analyzeAppleCandidates(albums, "Bohemian Rhapsody", "Queen", settings);
    expect(analysis.needsChoice).toBe(true);
    expect(analysis.choice).toBeNull();
    expect(analysis.groups).toHaveLength(3);
  });

  it("ignores live versions and covers when analysing", () => {
    const results = [
      makeAppleTrack({ collectionId: 5, title: "Bohemian Rhapsody (Live Aid)", album: "Live Aid" }),
      makeAppleTrack({ collectionId: 6, album: "A Night At The Opera" }),
      makeAppleTrack({ collectionId: 7, artist: "Pentatonix", album: "PTX" }),
    ];
    const analysis = analyzeAppleCandidates(results, "Bohemian Rhapsody", "Queen", settings);
    expect(analysis.relevant).toHaveLength(1);
    expect(analysis.needsChoice).toBe(false);
    expect(analysis.choice?.collectionId).toBe(6);
  });

  it("reports no match when nothing is relevant", () => {
    const analysis = analyzeAppleCandidates(
      [makeAppleTrack({ artist: "Someone Else", title: "Other Song" })],
      "Bohemian Rhapsody",
      "Queen",
      settings,
    );
    expect(analysis.choice).toBeNull();
    expect(analysis.needsChoice).toBe(false);
    expect(analysis.relevant).toHaveLength(0);
  });

  it("prefers the album shared by the tracks being searched", () => {
    const results = [
      makeAppleTrack({ collectionId: 1, album: "Greatest Hits" }),
      makeAppleTrack({ collectionId: 2, album: "A Night at the Opera" }),
      makeAppleTrack({ collectionId: 3, album: "Live at Wembley" }),
    ];
    const withoutPreference = analyzeAppleCandidates(
      results,
      "Bohemian Rhapsody",
      "Queen",
      settings,
    );
    expect(withoutPreference.needsChoice).toBe(true);
    const analysis = analyzeAppleCandidates(
      results,
      "Bohemian Rhapsody",
      "Queen",
      settings,
      "A Night at the Opera",
    );
    expect(analysis.needsChoice).toBe(false);
    expect(analysis.choice?.collectionId).toBe(2);
    expect(analysis.relevant.every((track) => track.album === "A Night at the Opera")).toBe(true);
  });

  it("prefers the shared album even when its editions differ", () => {
    const results = [
      makeAppleTrack({ collectionId: 1, album: "Greatest Hits" }),
      makeAppleTrack({
        collectionId: 2,
        album: "A Night at the Opera",
        explicit: "notExplicit",
      }),
      makeAppleTrack({
        collectionId: 3,
        album: "A Night at the Opera (Deluxe Edition)",
        explicit: "explicit",
      }),
    ];
    const analysis = analyzeAppleCandidates(
      results,
      "Bohemian Rhapsody",
      "Queen",
      makeSettings({ preferExplicit: true, preferDeluxe: true }),
      "A Night at the Opera",
    );
    expect(analysis.needsChoice).toBe(false);
    expect(analysis.choice?.collectionId).toBe(3);
  });

  it("falls back to the normal chooser when the shared album is not in the results", () => {
    const results = [
      makeAppleTrack({ collectionId: 1, album: "Greatest Hits" }),
      makeAppleTrack({ collectionId: 2, album: "Live at Wembley" }),
    ];
    const analysis = analyzeAppleCandidates(
      results,
      "Bohemian Rhapsody",
      "Queen",
      settings,
      "A Night at the Opera",
    );
    expect(analysis.needsChoice).toBe(true);
    expect(analysis.groups).toHaveLength(2);
  });
});

describe("shared album detection", () => {
  it("groups tracks with the same album and album artist", () => {
    const first = makeFileInfo(
      { title: "Bohemian Rhapsody", artist: "Queen", album: "A Night at the Opera" },
      { path: "/music/01.mp3" },
    );
    const second = makeFileInfo(
      { title: "Love of My Life", artist: "Queen", album: "A Night at the Opera (Deluxe)" },
      { path: "/music/02.mp3" },
    );
    const other = makeFileInfo(
      { title: "Dancing Queen", artist: "ABBA", album: "Arrival" },
      { path: "/music/03.mp3" },
    );
    const shared = findSharedAlbums([first, second, other]);
    expect(shared.get(first.path)).toMatchObject({
      album: "A Night at the Opera",
      trackCount: 2,
    });
    expect(shared.get(second.path)?.key).toBe(shared.get(first.path)?.key);
    expect(shared.has(other.path)).toBe(false);
  });

  it("does not group different artists with the same generic album title", () => {
    const queen = makeFileInfo(
      { title: "Bohemian Rhapsody", artist: "Queen", album: "Greatest Hits" },
      { path: "/music/queen.mp3" },
    );
    const abba = makeFileInfo(
      { title: "Dancing Queen", artist: "ABBA", album: "Greatest Hits" },
      { path: "/music/abba.mp3" },
    );
    expect(findSharedAlbums([queen, abba]).size).toBe(0);
  });

  it("uses the album artist for compilation tracks", () => {
    const first = makeFileInfo(
      {
        title: "Song One",
        artist: "Artist A",
        album: "Hits",
        albumArtist: "Various Artists",
      },
      { path: "/music/a.mp3" },
    );
    const second = makeFileInfo(
      {
        title: "Song Two",
        artist: "Artist B",
        album: "Hits",
        albumArtist: "Various Artists",
      },
      { path: "/music/b.mp3" },
    );
    const shared = findSharedAlbums([first, second]);
    expect(shared.get(first.path)?.trackCount).toBe(2);
    expect(shared.get(second.path)?.album).toBe("Hits");
  });

  it("ignores single tracks and tracks without an album tag", () => {
    const untagged = makeFileInfo({ title: "Song" }, { path: "/music/1.mp3" });
    const other = makeFileInfo({ title: "Other" }, { path: "/music/2.mp3" });
    expect(findSharedAlbums([untagged, other]).size).toBe(0);
    const album = makeFileInfo(
      { title: "Song", artist: "A", album: "Album" },
      { path: "/music/3.mp3" },
    );
    expect(findSharedAlbums([album]).size).toBe(0);
  });

  it("ranks the preferred album first in search results", () => {
    const greatest = makeAppleTrack({ trackId: 1, collectionId: 1, album: "Greatest Hits" });
    const opera = makeAppleTrack({
      trackId: 2,
      collectionId: 2,
      album: "A Night at the Opera",
    });
    const ranked = rankAppleTracks(
      [greatest, opera],
      "Bohemian Rhapsody",
      "Queen",
      settings,
      "A Night at the Opera",
    );
    expect(ranked[0]).toBe(opera);
  });
});

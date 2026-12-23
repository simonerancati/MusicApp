import { describe, expect, it } from "vitest";
import type { ArtworkPayload, TrackDraft } from "../types";
import { buildTrackPlan, createDraft, markPlanTargetConflicts } from "./planner";
import { emptyTagValues } from "./fields";
import { makeFileInfo, makeSettings } from "./testFixtures";

function artwork(size = 1500): ArtworkPayload {
  return {
    dataUrl: "data:image/jpeg;base64,AAAA",
    mime: "image/jpeg",
    width: size,
    height: size,
    sourceUrl: "https://example.test/cover.jpg",
  };
}

function draftFor(
  track = makeFileInfo({ title: "Old title", artist: "Old artist", album: "Old album" }),
  settings = makeSettings(),
): TrackDraft {
  const draft = createDraft(track, settings);
  draft.values = {
    ...emptyTagValues(),
    title: "New title",
    artist: "New artist",
    album: "New album",
    genre: "Rock",
  };
  draft.selectedFields = ["title", "artist", "album"];
  return draft;
}

describe("createDraft", () => {
  it("starts from embedded tags and default selected fields", () => {
    const track = makeFileInfo({ title: "Tag title", artist: "Tag artist" });
    const settings = makeSettings({ fields: ["title", "artwork"] });
    const draft = createDraft(track, settings);
    expect(draft.values.title).toBe("Tag title");
    expect(draft.values.artist).toBe("Tag artist");
    expect(draft.selectedFields).toEqual(["title", "artwork"]);
    expect(draft.albumCandidates).toEqual([]);
  });
});

describe("buildTrackPlan metadata", () => {
  it("previews writes for selected fields and removals of other tags", () => {
    const track = makeFileInfo({
      title: "Old title",
      artist: "Old artist",
      album: "Old album",
      genre: "Pop",
      composer: "Someone",
      hasArtwork: true,
      artworkMime: "image/png",
      artworkBytes: 1234,
    });
    const draft = draftFor(track);
    const plan = buildTrackPlan(track, draft, makeSettings());

    expect(plan.errors).toEqual([]);
    expect(plan.request.fields).toEqual(["title", "artist", "album"]);
    expect(plan.request.removeUnselectedTags).toBe(true);
    expect(plan.request.values.title).toBe("New title");
    expect(plan.request.values.genre).toBe("Rock");

    const writes = plan.changes.filter((change) => change.kind === "write");
    expect(writes.map((change) => change.field)).toEqual(["title", "artist", "album"]);
    const removes = plan.changes.filter((change) => change.kind === "remove");
    expect(removes.map((change) => change.field).sort()).toEqual(["artwork", "composer", "genre"]);
    expect(plan.writtenCount).toBe(3);
    expect(plan.removedCount).toBe(3);
  });

  it("preserves unselected fields when removeUnselectedTags is off", () => {
    const track = makeFileInfo({ title: "Old title", genre: "Pop", hasArtwork: true });
    const draft = draftFor(track);
    const settings = makeSettings({ removeUnselectedTags: false });
    const plan = buildTrackPlan(track, draft, settings);
    expect(plan.changes.some((change) => change.field === "genre")).toBe(false);
    expect(plan.changes.some((change) => change.kind === "remove")).toBe(false);
    expect(plan.request.removeUnselectedTags).toBe(false);
  });

  it("previews removal of non-empty hidden tags when overwriting all other tags", () => {
    const track = makeFileInfo({
      title: "Song",
      extraTags: [
        { key: "compatible_brands", value: "M4A " },
        { key: "major_brand", value: "isom" },
        { key: "empty_hidden", value: "   " },
      ],
    });
    const settings = makeSettings({ fields: ["title"], removeUnselectedTags: true });
    const plan = buildTrackPlan(track, createDraft(track, settings), settings);

    expect(plan.errors).toEqual([]);
    const hiddenRemovals = plan.changes.filter(
      (change) => change.field === "extraTag" && change.kind === "remove",
    );
    expect(hiddenRemovals).toEqual([
      expect.objectContaining({ label: "Altro tag: compatible_brands", before: "M4A", after: "" }),
      expect.objectContaining({ label: "Altro tag: major_brand", before: "isom", after: "" }),
    ]);
    expect(plan.removedCount).toBe(2);
  });

  it("keeps hidden tags out of the preview when partial writing is selected", () => {
    const track = makeFileInfo({
      title: "Song",
      extraTags: [{ key: "compatible_brands", value: "M4A" }],
    });
    const settings = makeSettings({ fields: ["title"], removeUnselectedTags: false });
    const plan = buildTrackPlan(track, createDraft(track, settings), settings);

    expect(plan.changes).toEqual([]);
    expect(plan.removedCount).toBe(0);
    expect(plan.request.removeUnselectedTags).toBe(false);
  });

  it("removes a selected field whose value is empty", () => {
    const track = makeFileInfo({ title: "Old title", artist: "Old artist" });
    const draft = draftFor(track);
    draft.values.title = "   ";
    const plan = buildTrackPlan(track, draft, makeSettings({ removeUnselectedTags: false }));
    expect(plan.changes).toContainEqual(
      expect.objectContaining({ field: "title", kind: "remove", before: "Old title" }),
    );
    expect(plan.request.fields).toEqual(["title", "artist", "album"]);
  });

  it("does not list unchanged values as changes but still includes them in the request", () => {
    const track = makeFileInfo({ title: "New title", artist: "New artist", album: "New album" });
    const draft = draftFor(track);
    const plan = buildTrackPlan(track, draft, makeSettings({ removeUnselectedTags: false }));
    expect(plan.changes).toEqual([]);
    expect(plan.writtenCount).toBe(3);
    expect(plan.request.fields).toEqual(["title", "artist", "album"]);
  });

  it("reports numeric and year validation errors", () => {
    const track = makeFileInfo({});
    const draft = draftFor(track);
    draft.selectedFields = ["trackNumber", "year"];
    draft.values.trackNumber = "abc";
    draft.values.year = "75";
    const plan = buildTrackPlan(track, draft, makeSettings());
    expect(plan.errors).toHaveLength(2);
    expect(plan.errors[0]).toContain("Numero brano");
    expect(plan.errors[1]).toContain("Anno");
  });

  it("accepts a 4-digit year and strips values in the request", () => {
    const track = makeFileInfo({});
    const draft = draftFor(track);
    draft.selectedFields = ["title", "year"];
    draft.values.title = "  Spaced  ";
    draft.values.year = "1975";
    const plan = buildTrackPlan(track, draft, makeSettings());
    expect(plan.errors).toEqual([]);
    expect(plan.request.values.title).toBe("Spaced");
    expect(plan.request.values.year).toBe("1975");
  });

  it("flags a broken file read as an error", () => {
    const track = makeFileInfo({}, { error: "Impossibile leggere i tag" });
    const plan = buildTrackPlan(track, draftFor(track), makeSettings());
    expect(plan.errors).toContain("Impossibile leggere i tag");
  });
});

describe("buildTrackPlan lyrics storage", () => {
  function lyricsDraft(track = makeFileInfo({ title: "Song", lyrics: "Old embedded lyrics" })) {
    const draft = createDraft(track, makeSettings());
    draft.selectedFields = ["title", "lyrics"];
    draft.values.lyrics = "New lyrics";
    return { track, draft };
  }

  it("embeds lyrics by default", () => {
    const { track, draft } = lyricsDraft();
    const plan = buildTrackPlan(track, draft, makeSettings({ lyricsStorage: "embedded" }));
    expect(plan.request.fields).toContain("lyrics");
    expect(plan.request.sidecarLyrics).toBe(false);
    expect(plan.changes.some((change) => change.kind === "sidecar")).toBe(false);
    expect(plan.changes).toContainEqual(
      expect.objectContaining({ field: "lyrics", after: "New lyrics", kind: "write" }),
    );
  });

  it("writes only the .lrc file in sidecar mode and removes embedded lyrics", () => {
    const { track, draft } = lyricsDraft();
    const plan = buildTrackPlan(track, draft, makeSettings({ lyricsStorage: "sidecar", removeUnselectedTags: false }));
    expect(plan.request.fields).not.toContain("lyrics");
    expect(plan.request.sidecarLyrics).toBe(true);
    expect(plan.request.values.lyrics).toBe("New lyrics");
    expect(plan.sidecarPath).toBe("/music/bohemian.lrc");
    expect(plan.changes).toContainEqual(
      expect.objectContaining({ field: "lyrics", kind: "remove", label: "Testo (incorporato)" }),
    );
    expect(plan.changes).toContainEqual(
      expect.objectContaining({ field: "lyricsSidecar", kind: "sidecar" }),
    );
  });

  it("writes both embedded lyrics and .lrc in both mode", () => {
    const { track, draft } = lyricsDraft();
    const plan = buildTrackPlan(track, draft, makeSettings({ lyricsStorage: "both" }));
    expect(plan.request.fields).toContain("lyrics");
    expect(plan.request.sidecarLyrics).toBe(true);
    expect(plan.request.fields).toEqual(["title", "lyrics"]);
    expect(plan.changes.filter((change) => change.kind === "sidecar")).toHaveLength(1);
    expect(plan.changes.some((change) => change.field === "lyrics" && change.kind === "write")).toBe(
      true,
    );
  });

  it("removes embedded lyrics in sidecar mode when the lyrics field is empty", () => {
    const { track, draft } = lyricsDraft();
    draft.values.lyrics = "";
    const plan = buildTrackPlan(track, draft, makeSettings({ lyricsStorage: "sidecar" }));
    expect(plan.request.sidecarLyrics).toBe(true);
    expect(plan.sidecarPath).toBeNull();
    expect(plan.request.fields).not.toContain("lyrics");
    expect(plan.changes.some((change) => change.kind === "sidecar")).toBe(false);
  });
});

describe("buildTrackPlan artwork", () => {
  it("uses the downloaded artwork and its real dimensions", () => {
    const track = makeFileInfo({ title: "Song" });
    const draft = draftFor(track);
    draft.selectedFields = ["title", "artwork"];
    draft.artwork = artwork(1480);
    const plan = buildTrackPlan(track, draft, makeSettings());
    expect(plan.errors).toEqual([]);
    expect(plan.request.artworkDataUrl).toBe("data:image/jpeg;base64,AAAA");
    expect(plan.request.artworkSize).toBe(1480);
    expect(plan.changes).toContainEqual(
      expect.objectContaining({
        field: "artwork",
        kind: "artwork",
        after: "1480×1480px (image/jpeg)",
      }),
    );
  });

  it("does not list artwork as a change when MIME and byte size match the existing tag", () => {
    const track = makeFileInfo({
      title: "Song",
      hasArtwork: true,
      artworkMime: "image/jpeg",
      artworkBytes: 3,
    });
    const draft = draftFor(track);
    draft.selectedFields = ["artwork"];
    draft.artwork = {
      dataUrl: "data:image/jpeg;base64,AAAA",
      mime: "image/jpeg",
      width: 1500,
      height: 1500,
      sourceUrl: "https://example.test/cover.jpg",
    };
    const plan = buildTrackPlan(track, draft, makeSettings({ removeUnselectedTags: false }));
    expect(plan.errors).toEqual([]);
    expect(plan.changes).toEqual([]);
  });

  it("errors when artwork is selected but missing", () => {
    const track = makeFileInfo({ title: "Song" });
    const draft = draftFor(track);
    draft.selectedFields = ["title", "artwork"];
    draft.artwork = null;
    const plan = buildTrackPlan(track, draft, makeSettings());
    expect(plan.errors).toHaveLength(1);
    expect(plan.errors[0]).toContain("Copertina");
  });

  it("removes existing artwork when unselected and removeUnselectedTags is on", () => {
    const track = makeFileInfo({ title: "Song", hasArtwork: true, artworkMime: "image/png" });
    const draft = draftFor(track);
    const plan = buildTrackPlan(track, draft, makeSettings({ removeUnselectedTags: true }));
    expect(plan.changes).toContainEqual(
      expect.objectContaining({ field: "artwork", kind: "remove" }),
    );
    expect(plan.removedCount).toBe(1);
  });

  it("keeps existing artwork when unselected and removeUnselectedTags is off", () => {
    const track = makeFileInfo({ title: "Song", hasArtwork: true, artworkMime: "image/png" });
    const draft = draftFor(track);
    const plan = buildTrackPlan(track, draft, makeSettings({ removeUnselectedTags: false }));
    expect(plan.changes.some((change) => change.field === "artwork")).toBe(false);
    expect(plan.request.artworkDataUrl).toBeNull();
  });
});

describe("buildTrackPlan backup and removal metadata", () => {
  it("exposes backup path when backup is enabled", () => {
    const track = makeFileInfo({ title: "Song" });
    const draft = draftFor(track);
    const plan = buildTrackPlan(track, draft, makeSettings({ backupBeforeWrite: true }));
    expect(plan.backupPath).toBe("/music/bohemian.mp3.bak");
    expect(plan.request.backup).toBe(true);
  });

  it("has no backup path when backup is disabled", () => {
    const track = makeFileInfo({ title: "Song" });
    const draft = draftFor(track);
    const plan = buildTrackPlan(track, draft, makeSettings({ backupBeforeWrite: false }));
    expect(plan.backupPath).toBeNull();
    expect(plan.request.backup).toBe(false);
  });
});

describe("buildTrackPlan rename and ID3v1", () => {
  it("previews and requests an automatic rename from the final values", () => {
    const track = makeFileInfo(
      { title: "Old title", artist: "Old artist", album: "Old album" },
      { path: "/music/01 - old.mp3", fileName: "01 - old.mp3" },
    );
    const draft = draftFor(track);
    const settings = makeSettings({ autoRenameFiles: true, backupBeforeWrite: true });
    const plan = buildTrackPlan(track, draft, settings);

    expect(plan.errors).toEqual([]);
    expect(plan.renameTo).toBe("New artist - New album - New title.mp3");
    expect(plan.finalPath).toBe("/music/New artist - New album - New title.mp3");
    expect(plan.request.renameFileName).toBe("New artist - New album - New title.mp3");
    expect(plan.changes).toContainEqual(
      expect.objectContaining({
        field: "fileName",
        kind: "rename",
        before: "01 - old.mp3",
        after: "New artist - New album - New title.mp3",
      }),
    );
    // Backup remains next to the original file.
    expect(plan.backupPath).toBe("/music/01 - old.mp3.bak");
    expect(plan.request.writeId3v1).toBe(true);
  });

  it("uses preserved tags in the rename template when removal is disabled", () => {
    const track = makeFileInfo({
      title: "Old title",
      artist: "Old artist",
      album: "Old album",
    });
    const draft = draftFor(track);
    draft.selectedFields = ["title"];
    draft.values.title = "New title";
    const plan = buildTrackPlan(
      track,
      draft,
      makeSettings({ autoRenameFiles: true, removeUnselectedTags: false }),
    );
    expect(plan.renameTo).toBe("Old artist - Old album - New title.mp3");
    expect(plan.request.writeId3v1).toBe(true);
  });

  it("points the sidecar preview to the renamed file", () => {
    const track = makeFileInfo(
      { title: "Old title", lyrics: "Old lyrics" },
      { path: "/music/old.mp3", fileName: "old.mp3" },
    );
    const draft = draftFor(track);
    draft.values.lyrics = "New lyrics";
    draft.selectedFields = ["title", "artist", "album", "lyrics"];
    const plan = buildTrackPlan(
      track,
      draft,
      makeSettings({ autoRenameFiles: true, lyricsStorage: "both" }),
    );
    expect(plan.sidecarPath).toBe("/music/New artist - New album - New title.lrc");
    expect(plan.request.sidecarLyrics).toBe(true);
    expect(plan.request.fields).toContain("lyrics");
  });

  it("does not rename when the generated name is unchanged", () => {
    const track = makeFileInfo(
      { title: "New title", artist: "New artist", album: "New album" },
      {
        path: "/music/New artist - New album - New title.mp3",
        fileName: "New artist - New album - New title.mp3",
      },
    );
    const draft = draftFor(track);
    const plan = buildTrackPlan(track, draft, makeSettings({ autoRenameFiles: true }));
    expect(plan.renameTo).toBeNull();
    expect(plan.finalPath).toBe(track.path);
    expect(plan.request.renameFileName).toBeNull();
    expect(plan.changes.some((change) => change.kind === "rename")).toBe(false);
  });

  it("reports an error when the template cannot produce a file name", () => {
    const track = makeFileInfo({});
    const draft = draftFor(track);
    draft.selectedFields = ["title"];
    draft.values.title = "";
    draft.values.artist = "";
    draft.values.album = "";
    const plan = buildTrackPlan(track, draft, makeSettings({ autoRenameFiles: true }));
    expect(plan.errors.some((error) => error.includes("nome del file"))).toBe(true);
    expect(plan.renameTo).toBeNull();
  });

  it("allows disabling ID3v1 writing", () => {
    const track = makeFileInfo({ title: "Song" });
    const plan = buildTrackPlan(
      track,
      draftFor(track),
      makeSettings({ writeId3v1: false }),
    );
    expect(plan.request.writeId3v1).toBe(false);
  });

  it("flags two plans that would rename to the same target", () => {
    const settings = makeSettings({ autoRenameFiles: true });
    const first = makeFileInfo(
      { title: "Same", artist: "Artist", album: "Album" },
      { path: "/music/a.mp3", fileName: "a.mp3" },
    );
    const second = makeFileInfo(
      { title: "Same", artist: "Artist", album: "Album" },
      { path: "/music/b.mp3", fileName: "b.mp3" },
    );
    const plans = [first, second].map((track) =>
      buildTrackPlan(track, draftFor(track, settings), settings),
    );
    const marked = markPlanTargetConflicts(plans);
    expect(marked[0].errors.some((error) => error.includes("già usato"))).toBe(true);
    expect(marked[1].errors.some((error) => error.includes("già usato"))).toBe(true);
  });
});

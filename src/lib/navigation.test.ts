import { describe, expect, it } from "vitest";
import { adjacentTrackPath, arrowNavigationDirection } from "./navigation";

const paths = ["/music/a.mp3", "/music/b.mp3", "/music/c.mp3"];

describe("sidebar keyboard navigation", () => {
  it("moves to the previous and next track from the active one", () => {
    expect(adjacentTrackPath(paths, "/music/a.mp3", "next")).toBe("/music/b.mp3");
    expect(adjacentTrackPath(paths, "/music/b.mp3", "next")).toBe("/music/c.mp3");
    expect(adjacentTrackPath(paths, "/music/b.mp3", "previous")).toBe("/music/a.mp3");
    expect(adjacentTrackPath(paths, "/music/c.mp3", "previous")).toBe("/music/b.mp3");
  });

  it("stops at the start and the end of the list", () => {
    expect(adjacentTrackPath(paths, "/music/a.mp3", "previous")).toBeNull();
    expect(adjacentTrackPath(paths, "/music/c.mp3", "next")).toBeNull();
  });

  it("starts from the first or last track when none is active", () => {
    expect(adjacentTrackPath(paths, null, "next")).toBe("/music/a.mp3");
    expect(adjacentTrackPath(paths, null, "previous")).toBe("/music/c.mp3");
    expect(adjacentTrackPath(paths, "/music/missing.mp3", "next")).toBe("/music/a.mp3");
  });

  it("handles an empty list", () => {
    expect(adjacentTrackPath([], null, "next")).toBeNull();
    expect(adjacentTrackPath([], "/music/a.mp3", "previous")).toBeNull();
  });

  it("maps only plain ArrowUp/ArrowDown keys to navigation", () => {
    expect(arrowNavigationDirection({ key: "ArrowDown", altKey: false, ctrlKey: false, metaKey: false })).toBe("next");
    expect(arrowNavigationDirection({ key: "ArrowUp", altKey: false, ctrlKey: false, metaKey: false })).toBe("previous");
    expect(arrowNavigationDirection({ key: "ArrowUp", altKey: true, ctrlKey: false, metaKey: false })).toBeNull();
    expect(arrowNavigationDirection({ key: "ArrowLeft", altKey: false, ctrlKey: false, metaKey: false })).toBeNull();
    expect(arrowNavigationDirection({ key: "Enter", altKey: false, ctrlKey: false, metaKey: false })).toBeNull();
  });
});

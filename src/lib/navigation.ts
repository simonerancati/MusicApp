import type { KeyboardEvent } from "react";

export type TrackNavigationDirection = "previous" | "next";

/**
 * Return the path of the track before/after `activePath` in the visible list.
 * When nothing is active yet, ArrowDown starts at the first track and ArrowUp
 * at the last one. Returns null at the edges (no wrap-around).
 */
export function adjacentTrackPath(
  paths: readonly string[],
  activePath: string | null,
  direction: TrackNavigationDirection,
): string | null {
  if (paths.length === 0) {
    return null;
  }
  const index = activePath ? paths.indexOf(activePath) : -1;
  if (index === -1) {
    return direction === "next" ? paths[0] : paths[paths.length - 1];
  }
  const nextIndex = direction === "next" ? index + 1 : index - 1;
  if (nextIndex < 0 || nextIndex >= paths.length) {
    return null;
  }
  return paths[nextIndex];
}

/** Whether a keyboard event comes from a field where arrow keys edit text/caret. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  return target.closest("input, textarea, select, [contenteditable='true']") != null;
}

/** Direction for the ArrowUp/ArrowDown keys, or null for any other key. */
export function arrowNavigationDirection(
  event: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey">,
): TrackNavigationDirection | null {
  if (event.altKey || event.ctrlKey || event.metaKey) {
    return null;
  }
  if (event.key === "ArrowDown") {
    return "next";
  }
  if (event.key === "ArrowUp") {
    return "previous";
  }
  return null;
}

import { describe, expect, it } from "vitest";
import { emptyTagValues } from "./fields";
import {
  DEFAULT_RENAME_TEMPLATE,
  SAMPLE_RENAME_VALUES,
  buildRenameFileName,
  renderRenameTemplate,
  sanitizeFileNameStem,
} from "./rename";

function values(overrides: Partial<ReturnType<typeof emptyTagValues>>) {
  return { ...emptyTagValues(), ...overrides };
}

describe("renderRenameTemplate", () => {
  it("substitutes all supported placeholders", () => {
    expect(
      renderRenameTemplate(
        "{artist} - {album} - {title} ({year}) #{trackNumber} [{genre}]",
        SAMPLE_RENAME_VALUES,
      ),
    ).toBe("Queen - A Night at the Opera - Bohemian Rhapsody (1975) #11 [Rock]");
  });

  it("is case-insensitive for placeholder names and leaves unknown tokens", () => {
    expect(renderRenameTemplate("{ARTIST} - {Title} {unknown}", SAMPLE_RENAME_VALUES)).toBe(
      "Queen - Bohemian Rhapsody {unknown}",
    );
  });
});

describe("sanitizeFileNameStem", () => {
  it("replaces invalid characters for macOS, Linux and Windows", () => {
    expect(sanitizeFileNameStem('A/B:C*D?E"F<G>H|I')).toBe("A_B_C_D_E_F_G_H_I");
    expect(sanitizeFileNameStem("  many   spaces  ")).toBe("many spaces");
  });

  it("collapses separators left by empty placeholders and trims edges", () => {
    expect(sanitizeFileNameStem("Artist -  - Title")).toBe("Artist - Title");
    expect(sanitizeFileNameStem(" - - Title - ")).toBe("Title");
    expect(sanitizeFileNameStem("...")).toBe("");
  });
});

describe("buildRenameFileName", () => {
  it("builds the default Artist - Album - Title name and keeps the extension", () => {
    expect(DEFAULT_RENAME_TEMPLATE).toBe("{artist} - {album} - {title}");
    expect(
      buildRenameFileName(DEFAULT_RENAME_TEMPLATE, SAMPLE_RENAME_VALUES, "mp3"),
    ).toBe("Queen - A Night at the Opera - Bohemian Rhapsody.mp3");
    expect(
      buildRenameFileName(DEFAULT_RENAME_TEMPLATE, SAMPLE_RENAME_VALUES, ".flac"),
    ).toBe("Queen - A Night at the Opera - Bohemian Rhapsody.flac");
  });

  it("omits missing fields and sanitizes the result", () => {
    expect(
      buildRenameFileName(
        DEFAULT_RENAME_TEMPLATE,
        values({ artist: "AC/DC", album: "", title: "Back: In Black?" }),
        "mp3",
      ),
    ).toBe("AC_DC - Back_ In Black_.mp3");
  });

  it("returns null when no file name can be generated", () => {
    expect(
      buildRenameFileName(DEFAULT_RENAME_TEMPLATE, emptyTagValues(), "mp3"),
    ).toBeNull();
    expect(buildRenameFileName("  - {artist} - ", emptyTagValues(), "mp3")).toBeNull();
  });

  it("supports custom templates and track numbers", () => {
    expect(
      buildRenameFileName(
        "{trackNumber} - {title}",
        values({ trackNumber: "3", title: "Song" }),
        "flac",
      ),
    ).toBe("3 - Song.flac");
  });
});

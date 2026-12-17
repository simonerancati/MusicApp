import { describe, expect, it } from "vitest";
import {
  detectProviderFromUrl,
  providerLabel,
  providerUsesCountry,
  resolveProviderForUrl,
} from "./providers";

describe("metadata providers", () => {
  it("exposes human-readable labels and country usage", () => {
    expect(providerLabel("apple")).toBe("Apple Music");
    expect(providerLabel("deezer")).toBe("Deezer");
    expect(providerUsesCountry("apple")).toBe(true);
    expect(providerUsesCountry("deezer")).toBe(false);
  });

  it("detects providers from artwork and track URLs", () => {
    expect(
      detectProviderFromUrl(
        "https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg",
      ),
    ).toBe("deezer");
    expect(detectProviderFromUrl("https://www.deezer.com/track/123")).toBe("deezer");
    expect(detectProviderFromUrl("https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg")).toBe(
      "apple",
    );
    expect(detectProviderFromUrl("https://example.test/cover.jpg")).toBeNull();
    expect(detectProviderFromUrl(null)).toBeNull();
  });

  it("falls back to the selected provider for unknown URLs", () => {
    expect(resolveProviderForUrl("https://example.test/cover.jpg", "deezer")).toBe("deezer");
    expect(
      resolveProviderForUrl("https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg", "deezer"),
    ).toBe("apple");
  });
});

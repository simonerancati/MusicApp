import type { MetadataProvider } from "../types";

export interface MetadataProviderOption {
  value: MetadataProvider;
  label: string;
  hint: string;
}

export const METADATA_PROVIDER_OPTIONS: MetadataProviderOption[] = [
  {
    value: "apple",
    label: "Apple Music",
    hint: "Catalogo iTunes/Apple Music, con store per paese.",
  },
  {
    value: "deezer",
    label: "Deezer",
    hint: "Catalogo internazionale Deezer, senza chiavi API né paese.",
  },
];

export function providerLabel(provider: MetadataProvider): string {
  return (
    METADATA_PROVIDER_OPTIONS.find((option) => option.value === provider)?.label ?? "Apple Music"
  );
}

/** Whether the provider search depends on the selected country store. */
export function providerUsesCountry(provider: MetadataProvider): boolean {
  return provider === "apple";
}

/** Infer the metadata provider from a track/artwork URL, if recognizable. */
export function detectProviderFromUrl(url: string | null | undefined): MetadataProvider | null {
  const candidate = (url ?? "").toLowerCase();
  if (candidate.includes("dzcdn.net") || candidate.includes("deezer.com")) {
    return "deezer";
  }
  if (
    candidate.includes("mzstatic.com") ||
    candidate.includes("itunes.apple.com") ||
    candidate.includes("music.apple.com")
  ) {
    return "apple";
  }
  return null;
}

/**
 * Resolve the provider that owns an artwork URL, falling back to the selected
 * setting when the URL is not from a known provider.
 */
export function resolveProviderForUrl(
  url: string | null | undefined,
  fallback: MetadataProvider,
): MetadataProvider {
  return detectProviderFromUrl(url) ?? fallback;
}

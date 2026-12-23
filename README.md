# MusicApp

Desktop app (Tauri v2 + React + TypeScript) that completes the tags of **MP3** and
**FLAC** files using metadata and cover art from a configurable provider —
**Apple Music** (public iTunes Search API, default) or **Deezer** (public Deezer
API) — and lyrics from **Genius.com**, **Musixmatch**, **LRCLIB**, **Lyrics.ovh**
or a **custom site** you configure.

Every change is previewed and confirmed before anything is written to disk.

## Features

- **Import** single MP3/FLAC files or whole folders (recursive scan optional).
- **Search queries come from the file's existing tags** (title + artist), never
  from the filename. An untagged file must be matched manually.
- **Metadata provider**: choose **Apple Music** or **Deezer** in Settings. The
  selected provider is used for search, auto-match, album choosing and cover art
  download. Apple Music uses the selected store country and filters results by
  relevance; Deezer uses its international catalogue and enriches the first
  results with track details (track/disc numbers, release date, album artist,
  genre, track total).
- **Sidebar keyboard navigation**: `↑` / `↓` select the previous/next track of
  the filtered sidebar list (no page scrolling), focus the new track and scroll
  it into view. Arrow keys keep their normal behavior while typing in input
  fields and while a dialog is open.
- **Auto-match** ranks relevant provider results by:
  - **shared album**: when several tracks being searched (or already in the
    library) belong to the same album, results from that album are preferred so
    the songs are matched to the common album instead of opening a chooser;
  - **albums before singles** (album releases are always listed first in search
    results and preferred by auto-match);
  - title/artist similarity (accent- and case-insensitive);
  - exclusion of live/remix/karaoke/cover variants unless the file metadata
    itself carries that qualifier;
  - **Explicit** preference (configurable);
  - **Deluxe edition** preference (configurable).
- **Featuring-free search fallback**: if a tag contains featuring credits (for
  example `Song (feat. B)` or `A feat. B`) and the first search returns no
  results (or no pertinent result during auto-match), MusicApp retries with the
  title and main artist without featuring credits.
- **Apple Music search fallback**: if Apple's combined `title artist` search
  returns no pertinent result (some new releases and deep album tracks are not
  in the search index), MusicApp retries with the artist's discography via the
  iTunes `lookup` endpoint (plus a title-only search), and as a last resort
  repeats the search in the US store. Manual free-text queries are split by
  trying the trailing words as the artist name.
- **Multiple albums for the same song?** Auto-match never guesses: it queues the
  track in an **album chooser** grouped by album (editions of the same album are
  variants of one card, best variant pre-selected). You pick the album; skipped
  tracks can be reopened from the track banner. **Singles are never offered in
  the album chooser**: when only singles exist for a track, auto-match picks the
  best-ranked single directly.
- **Singles**: Apple's `- Single` / `– Single` suffix is stripped from the album
  name (configurable).
- **Various Artists**: optional setting to write `Various Artists` in the Album
  Artist tag for compilation/soundtrack/multi-artist albums (localized album
  artist names such as `Artisti Vari` are also normalised to `Various Artists`).
  The track's own Artist tag stays the performer of the individual track.
- **Featuring credits**: by default provider titles are kept unchanged
  (`Song (feat. B)`). An option in Settings moves featuring credits from the
  title to the Artist tag (`Song` + `A feat. B, C`), with a configurable label
  (`feat.`, `ft.`, `featuring`). Credits in brackets or at the end of the
  title (`feat.`, `ft.`, `featuring`) are extracted and merged with any
  featuring already present in the artist without duplicates; Album Artist
  stays the main artist. `(with A)` / `[with A]` is also recognized and keeps
  the `with` notation in the artist (`A with B`) instead of the configured
  `feat.` label.
- **Cover art** is fetched from the selected provider using its own URL format:
  Apple Music `{size}x{size}bb` (default `1500x1500bb`) or Deezer CDN
  `{size}x{size}-000000-80-0-0.jpg` (Deezer sizes are clamped to the CDN limit
  of 1800px). The image returned by the provider is stored **as-is**, even when
  its dimensions differ from the requested size; the actual width×height is
  shown in the UI and preview.
- **Lyrics** can be downloaded from several sites, chosen in Settings → Testi:
  - **Genius** — public website search by default; an optional Genius API
    Client Access Token enables the official API first with public search as
    fallback;
  - **Musixmatch** — public website flow by default; an optional Musixmatch API
    key enables the official API first with the public site as fallback;
  - **LRCLIB** — open lyrics database, no API key required;
  - **Lyrics.ovh** — public API, no API key required;
  - **Custom site** — configurable name, URL template (`{title}`, `{artist}`,
    `{query}`, `{title_slug}`, `{artist_slug}`) and optional CSS selector.
  The selected site is tried first; an optional **automatic fallback** then
  tries the other built-in sites (a custom site is never added implicitly).
  When a site challenges a direct HTTP client request, MusicApp automatically
  retries with the system `curl` binary, so lyrics still load on macOS, Linux
  and Windows 10+. Storage is configurable:
  - embedded in the file (ID3v2 `USLT` for MP3, `LYRICS` for FLAC);
  - sidecar `.lrc` file next to the track;
  - both.
- **Per-track field selection**: choose which tags to auto-fill/overwrite.
- **Existing tags policy**: selected fields are overwritten; when
  *“Sovrascrivi i tag selezionati e rimuovi gli altri”* is enabled (default),
  all other tags and pictures already in the file are removed. Otherwise only
  selected fields are touched.
- **Hidden/extra tags**: every non-empty tag stored in the file outside the
  editable fields (for example `compatible_brands`, `major_brand`, `ENCODER`,
  `TSSE`, unmapped `TXXX`/`WXXX` frames, `TPUB`/`TCOP`/`TDRL` and arbitrary
  FLAC Vorbis comments) is listed read-only under **Altri tag nel file** in the
  metadata panel, with a badge showing whether it will be removed or kept.
  Empty values and artwork/picture frames are not listed. With full overwrite
  these tags are included in the confirmation preview and removed; with
  partial writing they are preserved.
- **Automatic ID3v1 copy (MP3)**: when enabled (default), after writing ID3v2
  tags the same final values are mirrored into an ID3v1 (“tag 1”) tag: title,
  artist, album, year, track number, comment and genre. ID3v1 is limited to 30
  characters per text field, stores text in Latin-1 (other characters are
  replaced with `?`), always writes V1.1, and cannot hold artwork, lyrics,
  composer, ISRC, totals, etc.
- **Automatic file rename**: optional setting (default off) to rename each
  tagged file using the tags that will actually be written. The default
  template is `{artist} - {album} - {title}` (e.g.
  `Queen - A Night at the Opera - Bohemian Rhapsody.mp3`) and can be customised
  in Settings with placeholders `{artist}`, `{album}`, `{title}`,
  `{trackNumber}`, `{year}`, `{genre}`. Invalid filename characters are
  replaced with `_`, empty placeholders are collapsed, the original extension
  is kept, existing destination files are never overwritten and batch
  collisions are flagged in the preview. Existing `.lrc` sidecars follow the
  renamed audio file.
- **In-app updates**: on startup the desktop app checks the latest GitHub
  Release, shows a non-blocking banner when a newer version exists, downloads
  and installs it with progress, then offers to restart. Settings shows the
  installed version and a manual **Controlla aggiornamenti** button. Updates are
  verified with a minisign public key embedded in the app.
- **Sidebar status**: each track shows `Scegli` when an album must be chosen, a
  warning/error when auto-match fails, `Match` when a match is selected, and
  **`Nessuna modifica`** when the file already contains the same metadata (and
  comparable artwork) as the selected match, so no changes would be written.
- **Preview & confirmation** dialog before writing shows every write, removal,
  artwork change, `.lrc` sidecar, rename (old → new file name and final path)
  and backup path; plans with errors are skipped in batch apply.
- **Backup** (`.bak` copy next to the original file) is created before writing
  when enabled (default). The backup keeps the original file name even when the
  audio file is renamed afterwards.
- Batch operations: *Match automatico* per track, *Auto-match tutti*, and
  *Applica tutti* with progress and cancellation for auto-match.

## Requirements

- Node.js 20+ and npm
- Rust (stable) and the [Tauri v2 system prerequisites](https://v2.tauri.app/start/prerequisites/)
  for your OS (on macOS: Xcode Command Line Tools)
- A system `curl` binary for the lyrics fallback downloader (preinstalled on
  macOS and Linux, included in Windows 10 1803+)
- Lyrics need no API key: Genius and Musixmatch work through their public
  websites, LRCLIB and Lyrics.ovh through their public APIs. A Genius token
  and/or Musixmatch API key are optional and only enable the official APIs.
  Deezer needs no API key or token.

An `.npmrc` with `legacy-peer-deps=true` is included so `npm install` resolves
the React 19 / Vitest 4 peer dependency graph on npm 9.

## Development

```bash
npm install
npm run tauri dev      # run the desktop app in development
npm run tauri build    # build a release bundle
```

Useful checks:

```bash
npm test                                   # frontend unit + render tests (Vitest)
npm run build                              # tsc + vite build
cargo test --manifest-path src-tauri/Cargo.toml --lib   # Rust backend tests
```

## GitHub Actions releases (every push)

`.github/workflows/release.yml` runs on **every push**:

1. **Test & prepare** (Ubuntu): installs the Linux Tauri dependencies, runs the
   frontend tests (`npm test`), builds the frontend **once** (`npm run build`),
   uploads `dist` as the `frontend-dist` artifact and runs the Rust tests
   (`cargo test --lib`). The same job computes the release versions:
   - `base_version` from `src-tauri/tauri.conf.json` (used in tag and asset
     names);
   - `app_version` as `<base_version>+<run_number>` (the SemVer version
     embedded in the app and used by the updater);
   - `cli_version` from the pinned `@tauri-apps/cli` dev dependency.
2. **Build** (after tests pass, in parallel):
   - **macOS universal**: adds `aarch64-apple-darwin` and
     `x86_64-apple-darwin` and builds `universal-apple-darwin`, packaged as
     `MusicApp-<version>-macos-universal.zip` plus the updater
     `.app.tar.gz` and its `.sig`.
   - **Windows x64**: builds NSIS and MSI installers plus a portable
     `MusicApp-<version>-windows-x64-portable.exe`, together with the installer
     `.sig` files.
   - **Linux x86_64**: builds `.deb` and `.AppImage` packages plus their `.sig`
     files.
   Each native job downloads the prepared `frontend-dist` artifact and passes
   `src-tauri/tauri.ci.conf.json`, which clears `beforeBuildCommand`; no
   `npm ci` or frontend rebuild is repeated on the three runners. The pinned
   Tauri CLI is invoked through `npx --yes @tauri-apps/cli@<version>`.
3. **Release**: downloads every `*-artifacts` bundle, generates `latest.json`
   with `scripts/generate-latest-json.mjs`, and creates/updates a GitHub Release
   tagged `v<version>-build.<run_number>` containing all installers, updater
   packages, signatures and the manifest.

The workflow needs `contents: write` (configured in the file) and uses the
repository's `GITHUB_TOKEN`. A new release is published for every pushed commit.

### Updater signing secret

Updater artifacts must be signed, so the build jobs require the repository
secret **`TAURI_SIGNING_PRIVATE_KEY`**:

1. The matching public key is already embedded in
   `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
2. Add the **contents** of the private key file as the
   `TAURI_SIGNING_PRIVATE_KEY` secret
   (*Settings → Secrets and variables → Actions → New repository secret*).
3. If the private key is password-protected, add the password as
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; for an unencrypted key the secret can
   be left empty.
4. Never commit the private key. Rotating the key pair requires shipping a new
   app version that embeds the new public key before publishing updates signed
   with it.

The build fails with a clear error when the signing secret is missing, instead
of silently publishing artifacts that cannot be verified.

### Automatic updates

The updater endpoint is the static GitHub Release manifest:

```text
https://github.com/simonerancati/MusicApp/releases/latest/download/latest.json
```

`latest.json` lists the signed artifact for each platform
(`darwin-aarch64`, `darwin-x86_64`, `windows-x86_64-nsis`,
`windows-x86_64-msi`, `windows-x86_64`, `linux-x86_64-appimage`,
`linux-x86_64-deb`). Because every push publishes a new release, the updater
sees `0.1.0+<run_number>` and can move from one build to the next even when the
human-maintained version (`0.1.0`) has not changed. Build metadata is numeric
and below the Windows MSI limit.

On startup the app checks the manifest silently (offline or rate-limited checks
are ignored). A newer release shows a banner with version, notes, download
progress and **Aggiorna ora**; after installation the app asks to restart.
Settings → **Aggiornamenti** shows the installed version and allows a manual
check. The signature of every downloaded artifact is verified against the
embedded public key before installation. Windows uses the passive NSIS/MSI
installer; Linux replaces the AppImage or installs the `.deb` with `dpkg`;
macOS replaces the `.app` bundle.

## macOS app

The updated macOS **universal** bundle (Apple Silicon + Intel, macOS 11 or
later) is produced by the GitHub Actions workflow on every push and attached to
the GitHub Release as `MusicApp-<version>-macos-universal.zip`. The CI bundle is
ad-hoc signed (not notarized with an Apple Developer ID). If macOS blocks the
first launch because the app was downloaded from the internet, right-click
`MusicApp.app` → **Apri**, or allow it from *Impostazioni di Sistema → Privacy
e sicurezza*, or remove the quarantine attribute:

```bash
xattr -dr com.apple.quarantine /Applications/MusicApp.app
```

To build from source on a Mac with Xcode Command Line Tools:

```bash
npm install
npm run tauri build
```

The resulting bundle is written to
`src-tauri/target/release/bundle/macos/MusicApp.app`.

## Linux app

Linux **x86_64** packages (`.deb` and `.AppImage`) are produced by the GitHub
Actions workflow on every push and attached to the GitHub Release:

- `MusicApp-<version>-linux-x86_64.deb` — Debian/Ubuntu package
  (`sudo apt install ./MusicApp-<version>-linux-x86_64.deb`)
- `MusicApp-<version>-linux-x86_64.AppImage` — portable application
  (`chmod +x` then run; requires WebKitGTK 4.1 and GTK 3)

## Using the app

1. **Import** files or a folder. Each file is read with its existing tags.
2. Selecting a track fills the editor from the embedded tags and, if enabled,
   runs a search on the selected provider using **title + artist from the
   tags**. If Apple Music finds nothing, the app automatically retries with the
   artist's discography and a title-only search before giving up.
3. Pick a provider result, or press **Match automatico**:
   - when several tracks share the same album, results from that album are
     preferred;
   - one album group → the preferred version (Explicit / Deluxe when enabled)
     is applied and artwork is downloaded;
   - several album groups → the **album chooser** opens (a queue in batch
     auto-match); singles are excluded from the chooser;
   - only singles → the best-ranked single is applied without opening a chooser;
   - featuring credits in the tags are removed automatically for a second search
     attempt if the first one finds nothing;
   - no relevant result or missing title tag → a clear message is shown instead
     of guessing.
4. Fetch lyrics manually from the lyrics panel, or let them be fetched
   automatically after a match from the site selected in Settings → Testi.
5. Review or edit values and field checkboxes, then press **Applica brano** or
   **Applica tutti**. The metadata panel also lists non-empty hidden tags under
   **Altri tag nel file**; the confirmation dialog lists writes, removals
   (including hidden tags removed by full overwrite), artwork, sidecar lyrics,
   automatic rename and backup path. Confirm to write.
6. After writing, the track snapshot reloads from the file (and from the new
   path if it was renamed). A second apply will not rename it again unless the
   template result changes.

## Settings

Stored in `localStorage` under `musicapp.settings.v1`. The Settings dialog is
organised in tabs (Ricerca, Tag, Artisti, File, Copertina, Testi,
Aggiornamenti) with segmented controls and sliders for numeric options.

| Setting | Default | Purpose |
| --- | --- | --- |
| Metadata provider | `Apple Music` | Data source for search and artwork: `Apple Music` or `Deezer`. |
| Store country | `IT` | iTunes Search API `country` parameter (only used by Apple Music). |
| Results per search | `10` | Number of provider results (1–50). |
| Prefer Explicit | on | Prefer `explicit` over `cleaned`/`notExplicit` when variants of the same album exist and in search ranking. |
| Prefer Deluxe | on | Prefer Deluxe/expanded editions of the same album when available. |
| Strip “- Single” | on | Remove Apple's `- Single` suffix from album names. |
| Various Artists for multi-artist albums | off | Write `Various Artists` as Album Artist for compilations/soundtracks/multi-artist albums. |
| Featuring placement | `title` | `title` keeps credits in the title; `artist` moves them to the Artist tag (e.g. `A feat. B, C`). |
| Featuring label | `feat.` | Label used for `feat.`/`ft.`/`featuring` credits when they are written in the artist: `feat.`, `ft.` or `featuring`. `with` credits keep `with` (e.g. `A with B`). |
| Default fields | all 15 | Tags selected by default for each new track. |
| Overwrite + remove others | on | Remove unselected tags and all other tags/pictures in the file, including hidden tags listed under **Altri tag nel file** (shown in the confirmation preview). |
| Backup before write | on | Write a `.bak` copy of the audio file before changing it. |
| ID3v1 copy (MP3) | on | Mirror the final tags into the legacy ID3v1 (“tag 1”) tag of MP3 files. |
| Auto-rename files | off | Rename the audio file after tags are written. |
| Rename template | `{artist} - {album} - {title}` | File name template; placeholders `{artist}`, `{album}`, `{title}`, `{trackNumber}`, `{year}`, `{genre}`. |
| Artwork size | `1500` | Requested square size (500–3000). Used as `{size}x{size}bb` for Apple Music and `{size}x{size}-…jpg` for Deezer (max 1800px). Returned image is kept as-is regardless of dimensions. |
| Lyrics provider | `Genius` | Site used for automatic and manual lyrics search: `Genius`, `Musixmatch`, `LRCLIB`, `Lyrics.ovh` or `Sito personalizzato`. |
| Lyrics fallback | on | If the selected site fails, try the other built-in sites in order (the custom site is never added automatically). |
| Genius token | empty | Optional Genius API Client Access Token. |
| Musixmatch API key | empty | Optional Musixmatch API key; without it the public Musixmatch website flow is used. |
| Custom site name | empty | Display name shown in buttons and as lyrics source (defaults to `Sito personalizzato`). |
| Custom site URL | empty | URL template with `{title}`, `{artist}`, `{query}`, `{title_slug}`, `{artist_slug}`; only `http://` and `https://` are allowed. |
| Custom site CSS selector | empty | Optional selector for the element containing the lyrics; common containers are tried automatically when empty. |
| Lyrics storage | Embedded | Embedded, `.lrc` sidecar, or both. In sidecar-only mode embedded lyrics are removed. |
| Auto-fetch lyrics | on | After a match from the selected provider, search the configured lyrics site automatically (with optional fallback). |
| Recursive scan | on | Include subfolders when importing folders. |
| Search on select | on | Run a search on the selected provider (from file tags) when a track is selected. |

### Lyrics providers

- **Genius** works even with an empty token field: MusicApp queries Genius's
  public website search (`https://genius.com/api/search/song?q=…`), picks the
  best match and scrapes the lyrics from the song page. To use the official
  API, create a client at <https://genius.com/api-clients> and copy its
  **Client Access Token** into Settings → Testi (Genius). If a configured token
  is rejected, the app falls back to the public search.
- **Musixmatch** uses the public signed web flow of musixmatch.com by default
  (temporary session token, `track.search` and `track.lyrics.get`, strict
  artist/title scoring to avoid covers). If you have a Musixmatch developer
  key, enter it in Settings → Testi (Musixmatch) to try the official API first;
  on error the public flow is used.
- **LRCLIB** queries `https://lrclib.net/api/search` and uses plain lyrics,
  deriving them from synced LRC lyrics when plain ones are missing.
- **Lyrics.ovh** queries `https://api.lyrics.ovh/v1/{artist}/{title}`,
  automatically retrying cleaned title variants (without parentheticals,
  edition suffixes or featuring credits).
- **Custom site** resolves your URL template with URL-encoded placeholders
  (`{title}`, `{artist}`, `{query}`) or lowercase slugs (`{title_slug}`,
  `{artist_slug}`), downloads the page and extracts the lyrics from your CSS
  selector. If the selector is empty, common containers (`data-lyrics`,
  `.lyrics`, `main`, `body`, …) are tried. Only `http://` and `https://` URLs
  are accepted.

Genius and Musixmatch are protected by Cloudflare: some native HTTP/TLS client
fingerprints are answered with `403 Forbidden` even with browser headers. When
the in-app request is blocked, MusicApp retries the same URL with the system
`curl` binary (no shell is involved; arguments are passed directly) and parses
the response normally. Tokens and keys are stored locally in `localStorage`.
The lyrics panel shows which site produced the text, marks when a fallback site
was used and links to the source page.

### Sidecar lyrics format

`.lrc` files are written next to the audio file (same basename) with a short
LRC header followed by the plain lyrics:

```
[ti:Title]
[ar:Artist]
[al:Album]

lyrics text…
```

### ID3v1 details

ID3v1 is written only for MP3 files and only when the setting is enabled. It
copies the final tag values after the ID3v2 write:
title/artist/album (max 30 Latin-1 bytes each), year, comment (max 28 bytes plus
the V1.1 track marker), track number and genre (mapped to the ID3v1 genre list
when the genre name matches). ID3v2 remains the primary tag with full Unicode,
artwork, lyrics and all other fields.

## Architecture

- `src-tauri/src/`
  - `apple.rs` — iTunes Search/Lookup API client (combined search, artist-discography and title-only fallbacks, cross-store retry, `{size}x{size}bb` artwork URL rewrite).
  - `deezer.rs` — public Deezer API client (`/search`), track/album detail enrichment and Deezer CDN artwork URL rewrite.
  - `providers.rs` — provider selection/dispatch for search and artwork URLs.
  - `artwork.rs` — provider-aware artwork download (raw bytes kept as returned), data-URL helpers, JPEG/PNG validation.
  - `genius.rs` — Genius search (official API when a token is set, public website search fallback) + song-page lyrics scraping (`div[data-lyrics-container]`), with automatic `curl` fallback when Cloudflare blocks reqwest.
  - `musixmatch.rs` — Musixmatch official API (optional key) and signed public web flow (`token.get`, `track.search`, `track.lyrics.get`) with browser headers and `curl` fallback.
  - `lrclib.rs` — LRCLIB search client with exact-match scoring, plain lyrics and LRC timestamp stripping.
  - `lyricsovh.rs` — Lyrics.ovh client with title/artist variant retries.
  - `custom_lyrics.rs` — custom site URL template validation/resolution, CSS-selector extraction and generic HTML fallback.
  - `lyrics.rs` — multi-provider lyrics orchestrator (selected provider first, optional fallback through built-in sites).
  - `web.rs` — shared browser-like HTTP helper with automatic system-`curl` retry on challenges/network errors.
  - `tags.rs` — lofty-based MP3/FLAC tag reading/writing, hidden/extra tag exposure (raw ID3v2 frames and Vorbis comments), ID3v1 copy, safe rename, backup, `.lrc` sidecar, unselected-tag and companion-tag removal.
  - `commands.rs` — Tauri commands: `scan_music_files`, `read_track`, `search_metadata`, `search_apple_music` (legacy), `fetch_artwork`, `fetch_genius_lyrics` (legacy), `fetch_lyrics`, `apply_tags`.
  - `models.rs` — serde models shared with the frontend (camelCase).
- `src/`
  - `App.tsx` — application state, import, search (featuring-free retry), auto-match queues (shared-album preference), lyrics/artwork fetching, apply flow and path updates after rename.
  - `lib/normalize.ts` — tag-based query, provider value mapping, `- Single` normalization, Various Artists detection, featuring helpers, thumbnail/path helpers.
  - `lib/matching.ts` — relevance filtering, explicit/deluxe preference, album-over-single preference, shared album detection/preference, album grouping and auto-match analysis.
  - `lib/lyrics.ts` — lyrics provider options/order, custom site validation/URL preview and request building.
  - `lib/providers.ts` — provider labels, options and URL-based provider detection.
  - `lib/navigation.ts` — sidebar keyboard navigation helper (`↑`/`↓` previous/next track, guards text fields).
  - `lib/rename.ts` — rename template rendering and filename sanitisation/truncation.
  - `lib/planner.ts` — builds the exact `ApplyTagsRequest` plus preview changes/errors/removals/rename conflicts, including unchanged-artwork detection used by the sidebar.
  - `lib/fields.ts`, `lib/settings.ts`, `lib/api.ts`, `lib/format.ts` — field definitions, persisted settings, Tauri wrappers, formatting.
  - `components/` — sidebar, workspace, metadata form, artwork/lyrics/search panels, settings, album chooser, confirmation dialog.

## Notes and limitations

- Only `.mp3` and `.flac` are supported; other files are ignored during scanning.
- Hidden tags are displayed as read-only text for ID3v2 text/URL/user frames, timestamps, POPM, key/value and ownership frames, and FLAC/Vorbis comments. Blank values and artwork frames are not listed; binary/private frames are not rendered as text, but all hidden frames are still removed by full overwrite.
- Lyrics scraping depends on site markup; if Genius, Musixmatch or a custom page changes, extraction may need updating. Genius public search, the Musixmatch public web flow, LRCLIB and Lyrics.ovh are unofficial/public endpoints and can change or rate-limit requests.
- Automatic rename rejects invalid names, extension changes and existing destination files; batch rename collisions are blocked in the preview. A failed rename after tags were written leaves the file at its original path (the error is shown in the result toast).
- Apple Music results depend on the selected store country and on the public iTunes Search API. Deezer results depend on the public Deezer API and CDN; some fields (composer, comment, lyrics) are never provided by metadata providers and are kept from the file.
- The app sends network requests only to `itunes.apple.com`, Apple's artwork CDN (`mzstatic.com`), `api.deezer.com`, Deezer's artwork CDN (`dzcdn.net`), `api.genius.com` and `genius.com`, `musixmatch.com` and `api.musixmatch.com`, `lrclib.net`, `api.lyrics.ovh` / `lyrics.ovh`, and the custom lyrics site you configure (plus the `curl` fallback when blocked).
- Updated macOS, Windows and Linux x86_64 builds are produced by the GitHub Actions workflow on every push; no prebuilt bundles are stored in the repository.

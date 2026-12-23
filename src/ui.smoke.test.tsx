import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import App from "./App";
import { SettingsPanel } from "./components/SettingsPanel";
import { TrackSidebar } from "./components/TrackSidebar";
import { TrackWorkspace } from "./components/TrackWorkspace";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { AlbumChoiceModal } from "./components/AlbumChoiceModal";
import { LyricsCard } from "./components/LyricsCard";
import { makeAppleTrack, makeFileInfo, makeSettings } from "./lib/testFixtures";
import { buildTrackPlan, createDraft } from "./lib/planner";
import { fileSearchQuery } from "./lib/normalize";
import type { SearchState } from "./types";

const noop = () => {};

function sampleSearch(overrides: Partial<SearchState> = {}): SearchState {
  return { query: "", results: [], loading: false, error: null, searched: false, ...overrides };
}

describe("UI render smoke tests", () => {
  it("renders the empty application shell", () => {
    const html = renderToString(<App />);
    expect(html).toContain("MusicApp");
    expect(html).toContain("Automatic tagging");
    expect(html).toContain("Importa file");
    expect(html).toContain("Imposta");
  });

  it("renders the settings modal with preference controls", () => {
    const html = renderToString(
      <SettingsPanel settings={makeSettings()} onSave={noop} onClose={noop} />,
    );
    expect(html).toContain("Impostazioni");
    expect(html).toContain("Preferisci versione Explicit");
    expect(html).toContain("Preferisci edizione Deluxe");
    expect(html).toContain("Rimuovi");
    expect(html).toContain("1500");
    expect(html).toContain("Token API Genius (opzionale)");
    expect(html).toContain("Dove salvare il testo");
    expect(html).toContain("Various Artists");
    expect(html).toContain("ID3v1");
    expect(html).toContain("Rinomina automatica dei file");
    expect(html).toContain("Queen - A Night at the Opera - Bohemian Rhapsody.mp3");
    expect(html).toContain("Provider dei metadati");
    expect(html).toContain("Fonte dei dati");
    expect(html).toContain("Apple Music");
    expect(html).toContain("Deezer");
    expect(html).toContain("Fonte dei testi");
    expect(html).toContain("Musixmatch");
    expect(html).toContain("LRCLIB");
    expect(html).toContain("Lyrics.ovh");
    expect(html).toContain("Sito personalizzato");
    expect(html).toContain("Fallback automatico");
  });

  it("renders provider-specific labels when Deezer is selected", () => {
    const settings = makeSettings({ metadataProvider: "deezer" });
    const settingsHtml = renderToString(
      <SettingsPanel settings={settings} onSave={noop} onClose={noop} />,
    );
    expect(settingsHtml).toContain("Ricerca su Deezer");
    expect(settingsHtml).toContain("catalogo internazionale");
    expect(settingsHtml).toContain("Dopo il match con Deezer");

    const track = makeFileInfo({ title: "Bohemian Rhapsody", artist: "Queen" });
    const draft = createDraft(track, settings);
    const workspaceHtml = renderToString(
      <TrackWorkspace
        track={track}
        draft={draft}
        search={sampleSearch({ query: fileSearchQuery(track) })}
        settings={settings}
        busy={null}
        onChangeValue={noop}
        onToggleField={noop}
        onSelectAllFields={noop}
        onClearFields={noop}
        onQueryChange={noop}
        onSearch={noop}
        onSelectApple={noop}
        onAutoMatch={noop}
        onOpenConfirm={noop}
        onReloadArtwork={noop}
        onFetchLyrics={noop}
        onOpenSettings={noop}
        onOpenAlbumChoice={noop}
      />,
    );
    expect(workspaceHtml).toContain("Catalogo internazionale");
    expect(workspaceHtml).toContain("match Deezer");
    expect(workspaceHtml).not.toContain("Apple Music");
  });

  it("renders the sidebar with tracks and pending album choices", () => {
    const settings = makeSettings();
    const track = makeFileInfo({ title: "Bohemian Rhapsody", artist: "Queen" });
    const draft = createDraft(track, settings);
    draft.albumCandidates = [makeAppleTrack()];
    const html = renderToString(
      <TrackSidebar
        tracks={[track]}
        activePath={track.path}
        drafts={{ [track.path]: draft }}
        settings={settings}
        busy={null}
        onSelect={noop}
        onAutoMatchAll={noop}
      />,
    );
    expect(html).toContain("Bohemian Rhapsody");
    expect(html).toContain("Queen");
    expect(html).toContain("Scegli");
    expect(html).toContain("Auto-match tutti");
    expect(html).toContain("freccia su e giù");
  });

  it("shows when a matched file has no changes left to apply", () => {
    const settings = makeSettings();
    const track = makeFileInfo({
      title: "Bohemian Rhapsody",
      artist: "Queen",
      album: "A Night at the Opera",
      albumArtist: "Queen",
      trackNumber: 11,
      trackTotal: 12,
      discNumber: 1,
      discTotal: 1,
      year: "1975",
      genre: "Rock",
      isrc: "GBUM71029604",
      hasArtwork: true,
      artworkMime: "image/jpeg",
      artworkBytes: 3,
    });
    const draft = createDraft(track, settings);
    draft.selectedApple = makeAppleTrack();
    draft.artwork = {
      dataUrl: "data:image/jpeg;base64,AAAA",
      mime: "image/jpeg",
      width: 1500,
      height: 1500,
      sourceUrl: "https://example.test/cover.jpg",
    };
    const unchangedHtml = renderToString(
      <TrackSidebar
        tracks={[track]}
        activePath={track.path}
        drafts={{ [track.path]: draft }}
        settings={settings}
        busy={null}
        onSelect={noop}
        onAutoMatchAll={noop}
      />,
    );
    expect(unchangedHtml).toContain("Nessuna modifica");
    expect(unchangedHtml).not.toContain(">Match<");

    draft.values = { ...draft.values, title: "Different title" };
    const changedHtml = renderToString(
      <TrackSidebar
        tracks={[track]}
        activePath={track.path}
        drafts={{ [track.path]: draft }}
        settings={settings}
        busy={null}
        onSelect={noop}
        onAutoMatchAll={noop}
      />,
    );
    expect(changedHtml).toContain(">Match<");
    expect(changedHtml).not.toContain("Nessuna modifica");
  });

  it("renders the workspace with metadata, artwork, lyrics and search panels", () => {
    const settings = makeSettings({ geniusToken: "" });
    const track = makeFileInfo({ title: "Bohemian Rhapsody", artist: "Queen" });
    const draft = createDraft(track, settings);
    draft.selectedApple = makeAppleTrack();
    draft.artwork = {
      dataUrl: "data:image/jpeg;base64,AAAA",
      mime: "image/jpeg",
      width: 1480,
      height: 1480,
      sourceUrl: "https://example.test/cover.jpg",
    };
    const html = renderToString(
      <TrackWorkspace
        track={track}
        draft={draft}
        search={sampleSearch({ query: fileSearchQuery(track) })}
        settings={settings}
        busy={null}
        onChangeValue={noop}
        onToggleField={noop}
        onSelectAllFields={noop}
        onClearFields={noop}
        onQueryChange={noop}
        onSearch={noop}
        onSelectApple={noop}
        onAutoMatch={noop}
        onOpenConfirm={noop}
        onReloadArtwork={noop}
        onFetchLyrics={noop}
        onOpenSettings={noop}
        onOpenAlbumChoice={noop}
      />,
    );
    expect(html).toContain("Metadati");
    expect(html).toContain("Copertina");
    expect(html).toContain("1480×1480px");
    expect(html).toContain("Apple Music");
    expect(html).toContain("ricerca pubblica");
    expect(html).not.toContain("Token Genius mancante");
    expect(html).toContain("Applica brano");
    expect(html).toContain("Match automatico");
  });

  it("shows non-empty hidden tags and their removal status in the metadata form", () => {
    const track = makeFileInfo({
      title: "Bohemian Rhapsody",
      extraTags: [
        { key: "compatible_brands", value: "M4A " },
        { key: "major_brand", value: "isom" },
        { key: "empty_hidden", value: "   " },
      ],
    });
    const renderWorkspace = (removeUnselectedTags: boolean) => {
      const settings = makeSettings({ removeUnselectedTags });
      return renderToString(
        <TrackWorkspace
          track={track}
          draft={createDraft(track, settings)}
          search={sampleSearch()}
          settings={settings}
          busy={null}
          onChangeValue={noop}
          onToggleField={noop}
          onSelectAllFields={noop}
          onClearFields={noop}
          onQueryChange={noop}
          onSearch={noop}
          onSelectApple={noop}
          onAutoMatch={noop}
          onOpenConfirm={noop}
          onReloadArtwork={noop}
          onFetchLyrics={noop}
          onOpenSettings={noop}
          onOpenAlbumChoice={noop}
        />,
      );
    };

    const overwriteHtml = renderWorkspace(true);
    expect(overwriteHtml).toContain("Altri tag nel file");
    expect(overwriteHtml).toContain("compatible_brands");
    expect(overwriteHtml).toContain("major_brand");
    expect(overwriteHtml).toContain("M4A");
    expect(overwriteHtml).toContain("isom");
    expect(overwriteHtml).toContain("verrà rimosso");
    expect(overwriteHtml).not.toContain("empty_hidden");

    const partialHtml = renderWorkspace(false);
    expect(partialHtml).toContain("Altri tag nel file");
    expect(partialHtml).toContain("mantenuto");
    expect(partialHtml).not.toContain("verrà rimosso");
  });

  it("previews hidden-tag removals in the confirmation dialog", () => {
    const text = (html: string) => html.replace(/<!-- -->/g, "");
    const settings = makeSettings({ fields: ["title"], removeUnselectedTags: true });
    const track = makeFileInfo({
      title: "Song",
      extraTags: [
        { key: "compatible_brands", value: "M4A" },
        { key: "major_brand", value: "isom" },
      ],
    });
    const plan = buildTrackPlan(track, createDraft(track, settings), settings);
    const html = renderToString(
      <ConfirmDialog
        plans={[plan]}
        mode="current"
        settings={settings}
        onConfirm={noop}
        onClose={noop}
      />,
    );
    expect(text(html)).toContain("2 rimossi");
    expect(text(html)).toContain("Altro tag: compatible_brands");
    expect(text(html)).toContain("Altro tag: major_brand");
    expect(text(html)).toContain("M4A");
    expect(text(html)).toContain("isom");
    expect(text(html)).toContain("rimosso");
  });

  it("renders lyrics UI for other built-in providers and custom sites", () => {
    // React inserts comment nodes between adjacent text/interpolation nodes.
    const text = (html: string) => html.replace(/<!-- -->/g, "");
    const track = makeFileInfo({ title: "Bohemian Rhapsody", artist: "Queen" });
    const musixmatch = makeSettings({
      lyricsProvider: "musixmatch",
      musixmatchApiKey: "",
    });
    const musixmatchHtml = renderToString(
      <LyricsCard
        track={track}
        draft={createDraft(track, musixmatch)}
        settings={musixmatch}
        onChangeLyrics={noop}
        onToggleField={noop}
        onFetchLyrics={noop}
        onOpenSettings={noop}
      />,
    );
    expect(text(musixmatchHtml)).toContain("Cerca su Musixmatch");
    expect(text(musixmatchHtml)).toContain("Testi da Musixmatch");
    expect(musixmatchHtml).toContain("Nessuna chiave API Musixmatch configurata");
    expect(musixmatchHtml).not.toContain("token Genius");

    const custom = makeSettings({
      lyricsProvider: "custom",
      customLyricsSiteName: "Testi Italia",
      customLyricsUrlTemplate: "file:///tmp/{title}",
    });
    const customDraft = createDraft(track, custom);
    const customHtml = renderToString(
      <LyricsCard
        track={track}
        draft={customDraft}
        settings={custom}
        onChangeLyrics={noop}
        onToggleField={noop}
        onFetchLyrics={noop}
        onOpenSettings={noop}
      />,
    );
    expect(text(customHtml)).toContain("Cerca su Testi Italia");
    expect(customHtml).toContain("deve iniziare con http:// o https://");

    const fallback = makeSettings({ lyricsProvider: "genius", lyricsFallbackEnabled: true });
    const fallbackDraft = createDraft(track, fallback);
    fallbackDraft.values.lyrics = "First line";
    fallbackDraft.lyricsSource = {
      provider: "lrclib",
      providerName: "LRCLIB",
      title: "Bohemian Rhapsody",
      artist: "Queen",
      url: "https://lrclib.net/lyrics/1",
      lyrics: "First line",
      fallbackUsed: true,
    };
    const fallbackHtml = renderToString(
      <LyricsCard
        track={track}
        draft={fallbackDraft}
        settings={fallback}
        onChangeLyrics={noop}
        onToggleField={noop}
        onFetchLyrics={noop}
        onOpenSettings={noop}
      />,
    );
    expect(text(fallbackHtml)).toContain("Fonte: Bohemian Rhapsody — Queen");
    expect(fallbackHtml).toContain("fallback");
    expect(text(fallbackHtml)).toContain("Apri su LRCLIB");
  });

  it("renders the confirmation preview with writes, removals, artwork and backup", () => {
    const settings = makeSettings();
    const track = makeFileInfo({
      title: "Old title",
      artist: "Old artist",
      genre: "Pop",
      hasArtwork: true,
      artworkMime: "image/png",
      artworkBytes: 2048,
    });
    const draft = createDraft(track, settings);
    draft.values = { ...draft.values, title: "New title", artist: "New artist" };
    draft.selectedFields = ["title", "artist", "artwork"];
    draft.artwork = {
      dataUrl: "data:image/jpeg;base64,AAAA",
      mime: "image/jpeg",
      width: 1500,
      height: 1500,
      sourceUrl: "https://example.test/cover.jpg",
    };
    const plan = buildTrackPlan(track, draft, settings);
    const html = renderToString(
      <ConfirmDialog
        plans={[plan]}
        mode="current"
        settings={settings}
        onConfirm={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain("Conferma scrittura");
    expect(html).toContain("New title");
    expect(html).toContain("rimosso");
    expect(html).toContain("1500×1500px");
    expect(html).toContain("backup .bak attivo");
    expect(html).toContain("Scrivi nel file");
  });

  it("renders rename and ID3v1 details in the confirmation preview", () => {
    const settings = makeSettings({ autoRenameFiles: true });
    const track = makeFileInfo({}, { path: "/music/01 - old.mp3", fileName: "01 - old.mp3" });
    const draft = createDraft(track, settings);
    draft.values = {
      ...draft.values,
      title: "New title",
      artist: "New artist",
      album: "New album",
    };
    draft.selectedFields = ["title", "artist", "album"];
    const plan = buildTrackPlan(track, draft, settings);
    const html = renderToString(
      <ConfirmDialog
        plans={[plan]}
        mode="current"
        settings={settings}
        onConfirm={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain("New artist - New album - New title.mp3");
    expect(html).toContain("Nuovo percorso");
    expect(html).toContain("rinomina");
    expect(html).toContain("ID3v1");
    expect(html).toContain("rinomina automatica attiva");
  });

  it("renders the album chooser with grouped editions", () => {
    const candidates = [
      makeAppleTrack({ collectionId: 1, album: "A Night At The Opera", explicit: "notExplicit" }),
      makeAppleTrack({
        collectionId: 2,
        album: "A Night At The Opera (Deluxe Edition)",
        explicit: "explicit",
      }),
      makeAppleTrack({ collectionId: 3, album: "Greatest Hits" }),
      makeAppleTrack({ collectionId: 4, album: "Live at Wembley" }),
    ];
    const html = renderToString(
      <AlbumChoiceModal
        fileName="01 - Queen - Bohemian Rhapsody.mp3"
        songTitle="Bohemian Rhapsody"
        songArtist="Queen"
        candidates={candidates}
        settings={makeSettings()}
        remaining={2}
        onChoose={noop}
        onSkip={noop}
        onCloseAll={noop}
      />,
    );
    expect(html).toContain("Scegli l");
    expect(html).toContain("A Night At The Opera (Deluxe Edition)");
    expect(html).toContain("Greatest Hits");
    expect(html).toContain("Live at Wembley");
    expect(html).toContain("Deluxe");
    expect(html).toContain("Explicit");
    expect(html).toContain("Usa questo album");
    expect(html).toContain("Salta questo brano");
    expect(html).toContain("Ancora 1 brano da scegliere dopo questo.");
  });

  it("never lists single releases in the album chooser", () => {
    const candidates = [
      makeAppleTrack({ collectionId: 1, album: "A Night At The Opera" }),
      makeAppleTrack({ collectionId: 2, album: "Single Release - Single" }),
      makeAppleTrack({ collectionId: 3, album: "Single Release (Single)" }),
    ];
    const html = renderToString(
      <AlbumChoiceModal
        fileName="01 - Queen - Bohemian Rhapsody.mp3"
        songTitle="Bohemian Rhapsody"
        songArtist="Queen"
        candidates={candidates}
        settings={makeSettings()}
        remaining={1}
        onChoose={noop}
        onSkip={noop}
        onCloseAll={noop}
      />,
    );
    expect(html).toContain("A Night At The Opera");
    expect(html).not.toContain("Single Release");
    expect(html).not.toContain("Singolo");
  });
});

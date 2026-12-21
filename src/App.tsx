import { useEffect, useRef, useState } from "react";
import type {
  AppleTrack,
  AppSettings,
  BatchProgress,
  FieldId,
  SearchState,
  TextFieldId,
  TrackDraft,
  TrackFileInfo,
} from "./types";
import { ALL_FIELD_IDS, normalizeFieldList } from "./lib/fields";
import { loadSettings, saveSettings } from "./lib/settings";
import { analyzeAppleCandidates, findSharedAlbums, rankAppleTracks } from "./lib/matching";
import {
  appleValues,
  buildSearchQuery,
  featuringFreeSearch,
  fileSearchQuery,
  mergeAppleValues,
} from "./lib/normalize";
import { providerLabel, resolveProviderForUrl } from "./lib/providers";
import { buildLyricsRequest, lyricsProviderDisplayName } from "./lib/lyrics";
import {
  buildTrackPlan,
  createDraft,
  markPlanTargetConflicts,
  type TrackPlan,
} from "./lib/planner";
import {
  applyTags,
  errorMessage,
  fetchArtwork,
  fetchLyrics,
  pickAudioFiles,
  pickMusicFolders,
  scanMusicFiles,
  searchMetadata,
} from "./lib/api";
import {
  checkForAppUpdate,
  closeAppUpdate,
  createInitialUpdateState,
  installAppUpdate,
  isUpdateBusy,
  isUpdateSupported,
  loadCurrentVersion,
  relaunchApp,
  type AppUpdate,
  type AppUpdateState,
} from "./lib/updater";
import { TrackSidebar } from "./components/TrackSidebar";
import { TrackWorkspace } from "./components/TrackWorkspace";
import { EmptyState } from "./components/EmptyState";
import { SettingsPanel } from "./components/SettingsPanel";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { AlbumChoiceModal } from "./components/AlbumChoiceModal";
import { UpdateBanner } from "./components/UpdateBanner";
import {
  CheckIcon,
  CloseIcon,
  FileIcon,
  FolderIcon,
  MusicNoteIcon,
  SettingsIcon,
  SpinnerIcon,
} from "./components/Icons";

type ToastKind = "success" | "error" | "info";

interface ToastState {
  kind: ToastKind;
  message: string;
}

function emptySearchState(query = ""): SearchState {
  return { query, results: [], loading: false, error: null, searched: false };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const settingsRef = useRef(settings);

  const [tracks, setTracks] = useState<TrackFileInfo[]>([]);
  const tracksRef = useRef<TrackFileInfo[]>([]);
  const [drafts, setDrafts] = useState<Record<string, TrackDraft>>({});
  const draftsRef = useRef<Record<string, TrackDraft>>({});
  const [searchStates, setSearchStates] = useState<Record<string, SearchState>>({});
  const searchStatesRef = useRef<Record<string, SearchState>>({});
  const searchRequestRef = useRef<Record<string, number>>({});
  const lyricsRequestRef = useRef<Record<string, number>>({});

  const [activePath, setActivePath] = useState<string | null>(null);
  const activePathRef = useRef<string | null>(null);

  const [showSettings, setShowSettings] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    mode: "current" | "all";
    plans: TrackPlan[];
  } | null>(null);
  const [choiceQueue, setChoiceQueue] = useState<string[]>([]);
  const choiceQueueRef = useRef<string[]>([]);

  const [busy, setBusy] = useState<BatchProgress | null>(null);
  const busyRef = useRef(false);
  const cancelBatchRef = useRef(false);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [updateState, setUpdateState] = useState<AppUpdateState>(() =>
    createInitialUpdateState(),
  );
  const updateStateRef = useRef(updateState);
  const pendingUpdateRef = useRef<AppUpdate | null>(null);
  const updateCheckSeqRef = useRef(0);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current != null) {
        window.clearTimeout(toastTimerRef.current);
      }
      updateCheckSeqRef.current += 1;
      if (pendingUpdateRef.current) {
        void closeAppUpdate(pendingUpdateRef.current);
        pendingUpdateRef.current = null;
      }
    };
  }, []);

  const showToast = (message: string, kind: ToastKind = "info") => {
    setToast({ kind, message });
    if (toastTimerRef.current != null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5200);
  };

  const patchUpdateState = (
    patch: Partial<AppUpdateState> | ((previous: AppUpdateState) => AppUpdateState),
  ) => {
    const next =
      typeof patch === "function" ? patch(updateStateRef.current) : { ...updateStateRef.current, ...patch };
    updateStateRef.current = next;
    setUpdateState(next);
  };

  const runUpdateCheck = async (manual: boolean) => {
    if (!isUpdateSupported()) {
      if (manual) {
        showToast("Gli aggiornamenti automatici sono disponibili solo nell'app desktop.", "info");
      }
      return;
    }
    if (isUpdateBusy(updateStateRef.current.status)) {
      return;
    }
    const sequence = ++updateCheckSeqRef.current;
    if (pendingUpdateRef.current) {
      void closeAppUpdate(pendingUpdateRef.current);
      pendingUpdateRef.current = null;
    }
    setUpdateDismissed(false);
    patchUpdateState({
      status: "checking",
      version: null,
      notes: null,
      error: null,
      manual,
      progress: { downloaded: 0, total: null },
    });
    try {
      const update = await checkForAppUpdate();
      if (sequence !== updateCheckSeqRef.current) {
        if (update) {
          void closeAppUpdate(update);
        }
        return;
      }
      if (!update) {
        patchUpdateState({
          status: "up-to-date",
          version: null,
          notes: null,
          error: null,
          progress: { downloaded: 0, total: null },
        });
        if (manual) {
          showToast("MusicApp è aggiornata all'ultima versione disponibile.", "success");
        }
        return;
      }
      pendingUpdateRef.current = update;
      patchUpdateState({
        status: "available",
        version: update.version,
        notes: update.body ?? null,
        error: null,
        progress: { downloaded: 0, total: null },
      });
      if (manual) {
        showToast(`Nuova versione disponibile: v${update.version}.`, "info");
      }
    } catch (error) {
      if (sequence !== updateCheckSeqRef.current) {
        return;
      }
      const message = errorMessage(error);
      if (manual) {
        patchUpdateState({
          status: "error",
          error: message,
          manual: true,
          progress: { downloaded: 0, total: null },
        });
        showToast(message, "error");
      } else {
        // Startup checks are silent (offline, rate-limited, etc.).
        patchUpdateState({ status: "idle", error: null, manual: false });
      }
    }
  };

  const handleCheckUpdate = () => {
    void runUpdateCheck(true);
  };

  const handleInstallUpdate = async () => {
    const pending = pendingUpdateRef.current;
    if (!pending) {
      void runUpdateCheck(true);
      return;
    }
    if (isUpdateBusy(updateStateRef.current.status)) {
      return;
    }
    setUpdateDismissed(false);
    patchUpdateState({
      status: "downloading",
      error: null,
      manual: true,
      progress: { downloaded: 0, total: null },
    });
    try {
      await installAppUpdate(pending, (progress) => {
        patchUpdateState((previous) => ({
          ...previous,
          status: progress.installing ? "installing" : "downloading",
          progress: { downloaded: progress.downloaded, total: progress.total },
        }));
      });
      pendingUpdateRef.current = null;
      patchUpdateState((previous) => ({
        ...previous,
        status: "ready",
        error: null,
        progress: {
          downloaded: previous.progress.downloaded,
          total: previous.progress.total ?? previous.progress.downloaded,
        },
      }));
      showToast("Aggiornamento installato. Riavvia MusicApp per completare.", "success");
    } catch (error) {
      const message = errorMessage(error);
      patchUpdateState({
        status: "error",
        error: message,
        manual: true,
        progress: { downloaded: 0, total: null },
      });
      showToast(message, "error");
    }
  };

  const handleRestartUpdate = async () => {
    try {
      await relaunchApp();
    } catch (error) {
      showToast(errorMessage(error), "error");
    }
  };

  useEffect(() => {
    if (!isUpdateSupported()) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const version = await loadCurrentVersion();
      if (!cancelled && version) {
        setAppVersion(version);
        patchUpdateState({ currentVersion: version });
      }
      if (!cancelled) {
        await runUpdateCheck(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Startup check runs once; callbacks only use refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateBusy = (next: BatchProgress | null) => {
    busyRef.current = next != null;
    setBusy(next);
  };

  const bumpProgress = (current: number) => {
    setBusy((previous) => (previous ? { ...previous, current } : previous));
  };

  const updateTracks = (updater: (previous: TrackFileInfo[]) => TrackFileInfo[]) => {
    const next = updater(tracksRef.current);
    tracksRef.current = next;
    setTracks(next);
  };

  const getDraft = (track: TrackFileInfo): TrackDraft => {
    const existing = draftsRef.current[track.path];
    if (existing) {
      return existing;
    }
    const created = createDraft(track, settingsRef.current);
    draftsRef.current = { ...draftsRef.current, [track.path]: created };
    setDrafts(draftsRef.current);
    return created;
  };

  const patchDraft = (
    path: string,
    patch: Partial<TrackDraft> | ((draft: TrackDraft) => TrackDraft),
  ) => {
    const current = draftsRef.current[path];
    if (!current) {
      return;
    }
    const updated = typeof patch === "function" ? patch(current) : { ...current, ...patch };
    draftsRef.current = { ...draftsRef.current, [path]: updated };
    setDrafts(draftsRef.current);
  };

  const setSearchFor = (path: string, state: SearchState) => {
    searchStatesRef.current = { ...searchStatesRef.current, [path]: state };
    setSearchStates(searchStatesRef.current);
  };

  const nextRequestId = (
    store: { current: Record<string, number> },
    path: string,
  ): number => {
    const next = (store.current[path] ?? 0) + 1;
    store.current[path] = next;
    return next;
  };

  const runSearch = async (path: string, query: string) => {
    const trimmed = query.trim();
    if (!trimmed) {
      const previous = searchStatesRef.current[path];
      setSearchFor(path, {
        ...(previous ?? emptySearchState(query)),
        query,
        loading: false,
        error: "Inserisci titolo o artista per cercare.",
        searched: false,
      });
      return;
    }
    const requestId = nextRequestId(searchRequestRef, path);
    const previous = searchStatesRef.current[path];
    setSearchFor(path, {
      query,
      results: previous?.results ?? [],
      loading: true,
      error: null,
      searched: true,
    });
    try {
      const cfg = settingsRef.current;
      const draft = draftsRef.current[path];
      const track = tracksRef.current.find((candidate) => candidate.path === path);
      const title = draft?.values.title.trim() || track?.tags.title?.trim() || "";
      const artist = draft?.values.artist.trim() || track?.tags.artist?.trim() || "";
      // Only use title/artist hints when the query is the auto-built
      // "title artist" one; a manually typed query is split by the backend.
      const autoQuery = buildSearchQuery({ title, artist });
      const useHints = trimmed.toLowerCase() === autoQuery.toLowerCase();
      const searchWith = (searchQuery: string, hintTitle: string, hintArtist: string) =>
        searchMetadata(
          cfg.metadataProvider,
          searchQuery,
          cfg.country,
          cfg.searchLimit,
          hintTitle,
          hintArtist,
        );
      let effectiveTitle = useHints ? title : "";
      let effectiveArtist = useHints ? artist : "";
      let results = await searchWith(trimmed, effectiveTitle, effectiveArtist);
      if (searchRequestRef.current[path] !== requestId) {
        return;
      }
      if (results.length === 0) {
        // A featuring credit in the tags can hide otherwise valid results:
        // retry once with the song title/artist without featuring credits.
        const fallback = featuringFreeSearch(effectiveTitle, effectiveArtist, trimmed);
        if (fallback) {
          const fallbackResults = await searchWith(
            fallback.query,
            fallback.title,
            fallback.artist,
          );
          if (searchRequestRef.current[path] !== requestId) {
            return;
          }
          results = fallbackResults;
          effectiveTitle = fallback.title;
          effectiveArtist = fallback.artist;
        }
      }
      const sharedAlbum = findSharedAlbums(tracksRef.current).get(path);
      if (sharedAlbum && results.length > 1) {
        results = rankAppleTracks(
          results,
          effectiveTitle || title,
          effectiveArtist || artist,
          cfg,
          sharedAlbum.album,
        );
      }
      const current = searchStatesRef.current[path];
      if (!current || current.query !== query || !current.loading) {
        return;
      }
      setSearchFor(path, { ...current, results, loading: false, error: null, searched: true });
    } catch (error) {
      if (searchRequestRef.current[path] !== requestId) {
        return;
      }
      const current = searchStatesRef.current[path];
      if (!current || current.query !== query || !current.loading) {
        return;
      }
      setSearchFor(path, {
        ...current,
        results: [],
        loading: false,
        error: errorMessage(error),
        searched: true,
      });
    }
  };

  const focusTrack = (path: string, options?: { autoSearch?: boolean }) => {
    const track = tracksRef.current.find((candidate) => candidate.path === path);
    if (!track) {
      return;
    }
    activePathRef.current = path;
    setActivePath(path);
    getDraft(track);
    const existingSearch = searchStatesRef.current[path];
    if (!existingSearch) {
      const query = fileSearchQuery(track);
      setSearchFor(path, emptySearchState(query));
      if (options?.autoSearch !== false && settingsRef.current.autoSearchOnSelect && query) {
        void runSearch(path, query);
      }
    }
  };

  const openChoiceQueue = (paths: string[]) => {
    choiceQueueRef.current = paths;
    setChoiceQueue(paths);
    if (paths.length > 0) {
      focusTrack(paths[0], { autoSearch: false });
    }
  };

  const popChoice = (path: string) => {
    if (choiceQueueRef.current[0] !== path) {
      return;
    }
    const nextQueue = choiceQueueRef.current.slice(1);
    choiceQueueRef.current = nextQueue;
    setChoiceQueue(nextQueue);
    if (nextQueue.length > 0) {
      focusTrack(nextQueue[0], { autoSearch: false });
    }
  };

  const fillFromApple = async (path: string, appleTrack: AppleTrack): Promise<void> => {
    const track = tracksRef.current.find((candidate) => candidate.path === path);
    if (!track) {
      return;
    }
    const current = getDraft(track);
    const cfg = settingsRef.current;
    const mergedValues = mergeAppleValues(
      current.values,
      appleValues(
        appleTrack,
        cfg.stripSingleSuffix,
        cfg.useVariousArtistsForMultiArtistAlbums,
        {
          placement: cfg.featuringPlacement,
          label: cfg.featuringLabel,
        },
      ),
    );
    const lyricsRequest = buildLyricsRequest(
      cfg,
      mergedValues.title,
      mergedValues.artist,
    );
    const shouldFetchLyrics = cfg.autoFetchLyrics;
    const lyricsRequestId = nextRequestId(lyricsRequestRef, path);

    patchDraft(path, {
      values: mergedValues,
      selectedApple: appleTrack,
      artwork: null,
      artworkLoading: true,
      artworkError: null,
      lyricsSource: null,
      lyricsError: null,
      lyricsLoading: shouldFetchLyrics,
      autoMatchError: null,
      albumCandidates: [],
    });

    const artworkProvider = resolveProviderForUrl(
      appleTrack.artworkUrl,
      cfg.metadataProvider,
    );
    const artworkPromise = fetchArtwork(
      appleTrack.artworkUrl,
      cfg.artworkSize,
      artworkProvider,
    )
      .then((payload) => {
        const draft = draftsRef.current[path];
        if (draft && draft.selectedApple === appleTrack) {
          patchDraft(path, { artwork: payload, artworkLoading: false, artworkError: null });
        }
      })
      .catch((error) => {
        const draft = draftsRef.current[path];
        if (draft && draft.selectedApple === appleTrack) {
          patchDraft(path, {
            artwork: null,
            artworkLoading: false,
            artworkError: errorMessage(error),
          });
        }
      });

    let lyricsPromise: Promise<void> = Promise.resolve();
    if (shouldFetchLyrics) {
      lyricsPromise = fetchLyrics(lyricsRequest)
        .then((result) => {
          if (lyricsRequestRef.current[path] !== lyricsRequestId) {
            return;
          }
          const draft = draftsRef.current[path];
          if (draft && draft.selectedApple === appleTrack) {
            patchDraft(path, {
              values: { ...draft.values, lyrics: result.lyrics },
              lyricsSource: result,
              lyricsLoading: false,
              lyricsError: null,
            });
          }
        })
        .catch((error) => {
          if (lyricsRequestRef.current[path] !== lyricsRequestId) {
            return;
          }
          const draft = draftsRef.current[path];
          if (draft && draft.selectedApple === appleTrack) {
            patchDraft(path, {
              lyricsLoading: false,
              lyricsError: errorMessage(error),
            });
          }
        });
    }

    await Promise.all([artworkPromise, lyricsPromise]);
  };

  const fetchLyricsManually = async (path: string) => {
    const track = tracksRef.current.find((candidate) => candidate.path === path);
    if (!track) {
      return;
    }
    const draft = getDraft(track);
    const cfg = settingsRef.current;
    const title = draft.values.title.trim();
    const artist = draft.values.artist.trim();
    if (!title && !artist) {
      patchDraft(path, {
        lyricsError: `Titolo e artista sono vuoti: inseriscili o scegli un match ${providerLabel(cfg.metadataProvider)}.`,
      });
      return;
    }
    const requestId = nextRequestId(lyricsRequestRef, path);
    patchDraft(path, { lyricsLoading: true, lyricsError: null });
    try {
      const result = await fetchLyrics(buildLyricsRequest(cfg, title, artist));
      if (lyricsRequestRef.current[path] !== requestId) {
        return;
      }
      const current = draftsRef.current[path];
      if (!current) {
        return;
      }
      if (current.values.title.trim() !== title || current.values.artist.trim() !== artist) {
        patchDraft(path, { lyricsLoading: false });
        return;
      }
      patchDraft(path, {
        values: { ...current.values, lyrics: result.lyrics },
        lyricsSource: result,
        lyricsLoading: false,
        lyricsError: null,
      });
    } catch (error) {
      if (lyricsRequestRef.current[path] !== requestId) {
        return;
      }
      const current = draftsRef.current[path];
      if (!current) {
        return;
      }
      if (current.values.title.trim() === title && current.values.artist.trim() === artist) {
        patchDraft(path, { lyricsLoading: false, lyricsError: errorMessage(error) });
      } else {
        patchDraft(path, { lyricsLoading: false });
      }
    }
  };

  const reloadArtwork = async (path: string) => {
    const track = tracksRef.current.find((candidate) => candidate.path === path);
    if (!track) {
      return;
    }
    const draft = getDraft(track);
    const appleTrack = draft.selectedApple;
    if (!appleTrack) {
      return;
    }
    patchDraft(path, { artworkLoading: true, artworkError: null });
    try {
      const cfg = settingsRef.current;
      const payload = await fetchArtwork(
        appleTrack.artworkUrl,
        cfg.artworkSize,
        resolveProviderForUrl(appleTrack.artworkUrl, cfg.metadataProvider),
      );
      const current = draftsRef.current[path];
      if (current && current.selectedApple === appleTrack) {
        patchDraft(path, { artwork: payload, artworkLoading: false, artworkError: null });
      }
    } catch (error) {
      const current = draftsRef.current[path];
      if (current && current.selectedApple === appleTrack) {
        patchDraft(path, {
          artwork: null,
          artworkLoading: false,
          artworkError: errorMessage(error),
        });
      }
    }
  };

  const analyseAndApply = async (
    path: string,
    track: TrackFileInfo,
    results: AppleTrack[],
    matchTitle = track.tags.title?.trim() ?? "",
    matchArtist = track.tags.artist?.trim() ?? "",
    preferredAlbum = "",
  ): Promise<"matched" | "choice" | "none"> => {
    const analysis = analyzeAppleCandidates(
      results,
      matchTitle,
      matchArtist,
      settingsRef.current,
      preferredAlbum,
    );
    if (analysis.needsChoice) {
      patchDraft(path, {
        albumCandidates: analysis.relevant,
        selectedApple: null,
        autoMatchError: null,
      });
      return "choice";
    }
    if (analysis.choice) {
      await fillFromApple(path, analysis.choice);
      return "matched";
    }
    patchDraft(path, {
      albumCandidates: [],
      autoMatchError: `Nessun risultato ${providerLabel(settingsRef.current.metadataProvider)} pertinente per questo brano.`,
    });
    return "none";
  };

  const autoMatchTracks = async (paths: string[], label: string) => {
    if (busyRef.current || paths.length === 0) {
      return;
    }
    cancelBatchRef.current = false;
    updateBusy({ label, current: 0, total: paths.length, cancelable: true });
    const sharedAlbums = findSharedAlbums(tracksRef.current);
    const ambiguous: string[] = [];
    let matched = 0;
    let failed = 0;
    let cancelled = false;

    for (let index = 0; index < paths.length; index++) {
      if (cancelBatchRef.current) {
        cancelled = true;
        break;
      }
      const path = paths[index];
      const track = tracksRef.current.find((candidate) => candidate.path === path);
      if (!track) {
        bumpProgress(index + 1);
        continue;
      }
      getDraft(track);
      const title = track.tags.title?.trim() ?? "";
      const artist = track.tags.artist?.trim() ?? "";
      const preferredAlbum = sharedAlbums.get(path)?.album ?? "";
      const query = fileSearchQuery(track);
      patchDraft(path, { autoMatchError: null });
      if (!title) {
        patchDraft(path, {
          autoMatchError:
            "Il file non contiene il titolo nei metadati: impossibile cercare automaticamente.",
        });
        setSearchFor(path, emptySearchState(query));
        failed += 1;
        bumpProgress(index + 1);
        continue;
      }

      setSearchFor(path, {
        query,
        results: [],
        loading: true,
        error: null,
        searched: true,
      });

      try {
        const cfg = settingsRef.current;
        const results = await searchMetadata(
          cfg.metadataProvider,
          query,
          cfg.country,
          cfg.searchLimit,
          title,
          artist,
        );
        const currentSearch = searchStatesRef.current[path];
        if (currentSearch && currentSearch.query === query) {
          setSearchFor(path, { query, results, loading: false, error: null, searched: true });
        }
        let outcome = await analyseAndApply(
          path,
          track,
          results,
          title,
          artist,
          preferredAlbum,
        );
        if (outcome === "none") {
          // No pertinent result with the featuring credit in the tags: retry
          // with the plain song title and main artist.
          const fallback = featuringFreeSearch(title, artist, query);
          if (fallback) {
            const fallbackResults = await searchMetadata(
              cfg.metadataProvider,
              fallback.query,
              cfg.country,
              cfg.searchLimit,
              fallback.title,
              fallback.artist,
            );
            if (fallbackResults.length > 0) {
              const latestSearch = searchStatesRef.current[path];
              if (latestSearch && latestSearch.query === query) {
                setSearchFor(path, {
                  query,
                  results: fallbackResults,
                  loading: false,
                  error: null,
                  searched: true,
                });
              }
            }
            outcome = await analyseAndApply(
              path,
              track,
              fallbackResults,
              fallback.title,
              fallback.artist,
              preferredAlbum,
            );
          }
        }
        if (outcome === "matched") {
          matched += 1;
        } else if (outcome === "choice") {
          ambiguous.push(path);
        } else {
          failed += 1;
        }
      } catch (error) {
        const message = errorMessage(error);
        setSearchFor(path, {
          query,
          results: [],
          loading: false,
          error: message,
          searched: true,
        });
        patchDraft(path, { autoMatchError: message });
        failed += 1;
      }

      bumpProgress(index + 1);
      if (index < paths.length - 1 && !cancelBatchRef.current) {
        await delay(180);
      }
    }

    updateBusy(null);

    if (ambiguous.length > 0) {
      openChoiceQueue(ambiguous);
    }

    if (cancelled) {
      showToast("Auto-match interrotto.", "info");
    } else if (paths.length > 1) {
      const parts = [`${matched} abbinati`];
      if (ambiguous.length > 0) {
        parts.push(`${ambiguous.length} da scegliere`);
      }
      if (failed > 0) {
        parts.push(`${failed} senza match`);
      }
      showToast(
        `Auto-match completato: ${parts.join(", ")}.`,
        failed > 0 && matched === 0 && ambiguous.length === 0 ? "error" : "success",
      );
    } else if (matched === 1) {
      showToast(
        `Match ${providerLabel(settingsRef.current.metadataProvider)} applicato.`,
        "success",
      );
    } else if (ambiguous.length === 0 && failed === 1) {
      const message = draftsRef.current[paths[0]]?.autoMatchError;
      showToast(message ?? "Nessun match automatico trovato.", "error");
    }
  };

  const handleImport = async (kind: "files" | "folders") => {
    if (busyRef.current) {
      return;
    }
    try {
      const paths = kind === "files" ? await pickAudioFiles() : await pickMusicFolders();
      if (paths.length === 0) {
        return;
      }
      updateBusy({ label: "Scansione file audio…", current: 0, total: 0, cancelable: false });
      const scanned = await scanMusicFiles(paths, settingsRef.current.recursiveScan);
      updateBusy(null);
      if (scanned.length === 0) {
        showToast("Nessun file MP3 o FLAC trovato nei percorsi selezionati.", "info");
        return;
      }
      const existing = new Map(tracksRef.current.map((track) => [track.path, track]));
      let added = 0;
      for (const track of scanned) {
        if (!existing.has(track.path)) {
          added += 1;
        }
        existing.set(track.path, track);
      }
      const merged = Array.from(existing.values());
      updateTracks(() => merged);
      const updatedExisting = scanned.length - added;
      showToast(
        updatedExisting > 0
          ? `${added} nuovi file, ${updatedExisting} già presenti aggiornati.`
          : `${scanned.length} ${scanned.length === 1 ? "file pronto" : "file pronti"}.`,
        "success",
      );
      const currentActive = activePathRef.current;
      if (!currentActive || !merged.some((track) => track.path === currentActive)) {
        focusTrack(scanned[0].path);
      }
    } catch (error) {
      updateBusy(null);
      showToast(errorMessage(error), "error");
    }
  };

  const handleSaveSettings = (next: AppSettings) => {
    const clean = saveSettings(next);
    settingsRef.current = clean;
    setSettings(clean);
    setShowSettings(false);
    showToast("Impostazioni salvate.", "success");
  };

  const handleChangeValue = (path: string, field: TextFieldId, value: string) => {
    patchDraft(path, (draft) => ({
      ...draft,
      values: { ...draft.values, [field]: value },
    }));
  };

  const handleToggleField = (path: string, field: FieldId) => {
    patchDraft(path, (draft) => ({
      ...draft,
      selectedFields: draft.selectedFields.includes(field)
        ? draft.selectedFields.filter((id) => id !== field)
        : normalizeFieldList([...draft.selectedFields, field]),
    }));
  };

  const handleSelectAllFields = (path: string) => {
    patchDraft(path, { selectedFields: [...ALL_FIELD_IDS] });
  };

  const handleQueryChange = (path: string, query: string) => {
    const current = searchStatesRef.current[path];
    if (!current) {
      setSearchFor(path, emptySearchState(query));
      return;
    }
    if (current.query !== query) {
      nextRequestId(searchRequestRef, path);
    }
    setSearchFor(path, {
      ...current,
      query,
      loading: current.query === query ? current.loading : false,
    });
  };

  const handleSearch = (path: string) => {
    patchDraft(path, { autoMatchError: null });
    const state = searchStatesRef.current[path];
    void runSearch(path, state?.query ?? "");
  };

  const handleOpenConfirmCurrent = () => {
    const path = activePathRef.current;
    if (!path) {
      return;
    }
    const track = tracksRef.current.find((candidate) => candidate.path === path);
    if (!track) {
      return;
    }
    const plan = buildTrackPlan(track, getDraft(track), settingsRef.current);
    setConfirmState({ mode: "current", plans: markPlanTargetConflicts([plan]) });
  };

  const handleOpenConfirmAll = () => {
    if (tracksRef.current.length === 0) {
      return;
    }
    const cfg = settingsRef.current;
    const plans = markPlanTargetConflicts(
      tracksRef.current.map((track) => buildTrackPlan(track, getDraft(track), cfg)),
    );
    setConfirmState({ mode: "all", plans });
  };

  const handleConfirmApply = async (plans: TrackPlan[]) => {
    setConfirmState(null);
    if (plans.length === 0) {
      return;
    }
    cancelBatchRef.current = false;
    updateBusy({ label: "Scrittura tag…", current: 0, total: plans.length, cancelable: false });
    let applied = 0;
    const failures: string[] = [];

    for (let index = 0; index < plans.length; index++) {
      const plan = plans[index];
      try {
        const result = await applyTags(plan.request);
        const oldPath = plan.path;
        const newPath = result.track.path;
        applied += 1;
        updateTracks((previous) =>
          previous.map((track) => (track.path === oldPath ? result.track : track)),
        );
        const cfg = settingsRef.current;
        const previousDraft = draftsRef.current[oldPath];
        const freshDraft = createDraft(result.track, cfg);
        if (previousDraft) {
          // Keep the user's per-track choices and fetched assets consistent with
          // what was just written so a second apply does not fail on artwork.
          freshDraft.selectedFields = previousDraft.selectedFields;
          freshDraft.selectedApple = previousDraft.selectedApple;
          freshDraft.lyricsSource = previousDraft.lyricsSource;
          freshDraft.artwork = plan.request.artworkDataUrl ? previousDraft.artwork : null;
        }
        // Keep sidecar-only lyrics visible in the editor after applying.
        if (!plan.request.fields.includes("lyrics") && plan.request.sidecarLyrics) {
          freshDraft.values.lyrics = plan.request.values.lyrics;
        }
        // Invalidate responses still in flight for the pre-apply path/draft.
        nextRequestId(searchRequestRef, oldPath);
        nextRequestId(lyricsRequestRef, oldPath);
        nextRequestId(searchRequestRef, newPath);
        nextRequestId(lyricsRequestRef, newPath);

        const nextDrafts = { ...draftsRef.current };
        if (oldPath !== newPath) {
          delete nextDrafts[oldPath];
        }
        nextDrafts[newPath] = freshDraft;
        draftsRef.current = nextDrafts;
        setDrafts(nextDrafts);

        if (oldPath !== newPath) {
          const nextSearchStates = { ...searchStatesRef.current };
          delete nextSearchStates[oldPath];
          nextSearchStates[newPath] = emptySearchState(fileSearchQuery(result.track));
          searchStatesRef.current = nextSearchStates;
          setSearchStates(nextSearchStates);

          if (activePathRef.current === oldPath) {
            activePathRef.current = newPath;
            setActivePath(newPath);
          }
          if (choiceQueueRef.current.includes(oldPath)) {
            const nextQueue = choiceQueueRef.current.map((queued) =>
              queued === oldPath ? newPath : queued,
            );
            choiceQueueRef.current = nextQueue;
            setChoiceQueue(nextQueue);
          }
        } else {
          setSearchFor(newPath, emptySearchState(fileSearchQuery(result.track)));
        }
      } catch (error) {
        failures.push(`${plan.fileName}: ${errorMessage(error)}`);
      }
      bumpProgress(index + 1);
    }

    updateBusy(null);

    if (failures.length === 0) {
      showToast(
        applied === 1 ? "Tag scritti con successo." : `${applied} file aggiornati con successo.`,
        "success",
      );
    } else if (applied === 0) {
      showToast(`Nessun file aggiornato. ${failures[0]}`, "error");
    } else {
      showToast(
        `${applied} file aggiornati, ${failures.length} non riusciti. ${failures[0]}`,
        "error",
      );
    }
  };

  const handleChooseAlbum = (path: string, appleTrack: AppleTrack) => {
    popChoice(path);
    void fillFromApple(path, appleTrack);
  };

  const handleAutoMatchCurrent = () => {
    const path = activePathRef.current;
    if (path) {
      void autoMatchTracks([path], "Match automatico…");
    }
  };

  const handleAutoMatchAll = () => {
    const paths = tracksRef.current.map((track) => track.path);
    if (paths.length > 0) {
      void autoMatchTracks(paths, "Auto-match di tutti i brani…");
    }
  };

  const activeTrack = activePath
    ? (tracks.find((track) => track.path === activePath) ?? null)
    : null;
  const activeDraft = activeTrack
    ? (drafts[activeTrack.path] ?? createDraft(activeTrack, settings))
    : null;
  const activeSearch = activeTrack
    ? (searchStates[activeTrack.path] ?? emptySearchState(fileSearchQuery(activeTrack)))
    : null;

  const choicePath = choiceQueue[0] ?? null;
  const choiceTrack = choicePath
    ? (tracks.find((track) => track.path === choicePath) ?? null)
    : null;
  const choiceDraft = choicePath
    ? (drafts[choicePath] ?? (choiceTrack ? createDraft(choiceTrack, settings) : null))
    : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <MusicNoteIcon size={21} />
          </div>
          <div>
            <div className="brand-name">MusicApp</div>
            <div className="brand-sub">
              {providerLabel(settings.metadataProvider)} ·{" "}
              {lyricsProviderDisplayName(settings)}
            </div>
          </div>
        </div>
        <div className="spacer" />
        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={() => void handleImport("files")}
            disabled={busy != null}
          >
            <FileIcon size={15} />
            Importa file
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={() => void handleImport("folders")}
            disabled={busy != null}
          >
            <FolderIcon size={15} />
            Importa cartella
          </button>
          <span className="topbar-divider" />
          <button
            type="button"
            className="btn btn-secondary btn-small btn-apply-all"
            onClick={handleOpenConfirmAll}
            disabled={tracks.length === 0 || busy != null}
          >
            <CheckIcon size={15} />
            Applica tutti{tracks.length > 0 ? ` (${tracks.length})` : ""}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setShowSettings(true)}
            aria-label="Impostazioni"
            title="Impostazioni"
          >
            <SettingsIcon size={19} />
          </button>
        </div>
      </header>

      {!updateDismissed && (
        <UpdateBanner
          state={updateState}
          onInstall={() => void handleInstallUpdate()}
          onRestart={() => void handleRestartUpdate()}
          onRetry={handleCheckUpdate}
          onDismiss={() => setUpdateDismissed(true)}
        />
      )}

      <div className="app-body">
        <TrackSidebar
          tracks={tracks}
          activePath={activePath}
          drafts={drafts}
          settings={settings}
          busy={busy}
          onSelect={(path) => focusTrack(path)}
          onAutoMatchAll={handleAutoMatchAll}
        />

        <main className="main">
          {activeTrack && activeDraft && activeSearch ? (
            <TrackWorkspace
              track={activeTrack}
              draft={activeDraft}
              search={activeSearch}
              settings={settings}
              busy={busy}
              onChangeValue={(field, value) => handleChangeValue(activeTrack.path, field, value)}
              onToggleField={(field) => handleToggleField(activeTrack.path, field)}
              onSelectAllFields={() => handleSelectAllFields(activeTrack.path)}
              onClearFields={() => patchDraft(activeTrack.path, { selectedFields: [] })}
              onQueryChange={(query) => handleQueryChange(activeTrack.path, query)}
              onSearch={() => handleSearch(activeTrack.path)}
              onSelectApple={(appleTrack) => void fillFromApple(activeTrack.path, appleTrack)}
              onAutoMatch={handleAutoMatchCurrent}
              onOpenConfirm={handleOpenConfirmCurrent}
              onReloadArtwork={() => void reloadArtwork(activeTrack.path)}
              onFetchLyrics={() => void fetchLyricsManually(activeTrack.path)}
              onOpenSettings={() => setShowSettings(true)}
              onOpenAlbumChoice={() => openChoiceQueue([activeTrack.path])}
            />
          ) : (
            <EmptyState
              provider={settings.metadataProvider}
              lyricsProvider={lyricsProviderDisplayName(settings)}
              onImportFiles={() => void handleImport("files")}
              onImportFolders={() => void handleImport("folders")}
              disabled={busy != null}
            />
          )}
        </main>
      </div>

      {busy && (
        <div className="busy-card" role="status" aria-live="polite">
          <div className="busy-row">
            <SpinnerIcon size={18} />
            <div className="busy-text">
              <strong>{busy.label}</strong>
              {busy.total > 0 && (
                <span>
                  {busy.current} / {busy.total}
                </span>
              )}
            </div>
            {busy.cancelable && (
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => {
                  cancelBatchRef.current = true;
                }}
              >
                Annulla
              </button>
            )}
          </div>
          <div className={`progress ${busy.total === 0 ? "is-indeterminate" : ""}`}>
            <div
              className="progress-bar"
              style={
                busy.total > 0
                  ? { width: `${Math.round((busy.current / busy.total) * 100)}%` }
                  : undefined
              }
            />
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status">
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Chiudi notifica">
            <CloseIcon size={14} />
          </button>
        </div>
      )}

      {showSettings && (
        <SettingsPanel
          settings={settings}
          onSave={handleSaveSettings}
          onClose={() => setShowSettings(false)}
          appVersion={appVersion}
          updateState={updateState}
          onCheckUpdate={handleCheckUpdate}
          onInstallUpdate={() => void handleInstallUpdate()}
          onRestartUpdate={() => void handleRestartUpdate()}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          plans={confirmState.plans}
          mode={confirmState.mode}
          settings={settings}
          onConfirm={(plans) => void handleConfirmApply(plans)}
          onClose={() => setConfirmState(null)}
        />
      )}

      {choiceTrack && choiceDraft && choiceDraft.albumCandidates.length > 0 && (
        <AlbumChoiceModal
          key={choiceTrack.path}
          fileName={choiceTrack.fileName}
          songTitle={choiceTrack.tags.title?.trim() || choiceDraft.values.title}
          songArtist={choiceTrack.tags.artist?.trim() || choiceDraft.values.artist}
          candidates={choiceDraft.albumCandidates}
          settings={settings}
          remaining={choiceQueue.length}
          onChoose={(appleTrack) => handleChooseAlbum(choiceTrack.path, appleTrack)}
          onSkip={() => popChoice(choiceTrack.path)}
          onCloseAll={() => {
            choiceQueueRef.current = [];
            setChoiceQueue([]);
          }}
        />
      )}
    </div>
  );
}

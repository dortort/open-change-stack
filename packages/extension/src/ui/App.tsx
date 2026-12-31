import type { ChangeStackArtifactV1, Finding, TransportEnvelope } from "@open-changestack/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type FileLinesResult, fetchFileLines } from "../content/file-contents.ts";
import { type LoadOutcome, loadWorkspace } from "../content/loader.ts";
import { formatRoute, parseRoute } from "../content/router.ts";
import { rpc } from "../content/rpc-client.ts";
import { clearDrafts, writeDrafts } from "../shared/drafts.ts";
import { buildRefIndex, resolveFindingTarget } from "../shared/ref-tokens.ts";
import { draftToThread } from "../shared/review-mapping.ts";
import type { AuthStatus, ReviewThread } from "../shared/rpc.ts";
import { type Draft, draftsKey, type PrCoords, UI_KEY, viewedKey } from "../shared/storage-keys.ts";
import { writeViewed } from "../shared/viewed.ts";
import { AskAiPanel, type AskAiTarget } from "./AskAiPanel.tsx";
import { CenterPane } from "./CenterPane.tsx";
import { useCloseTopEscapeLayer, useEscapeLayer } from "./components/escape-layer.tsx";
import { Button } from "./components/ui/button.tsx";
import { type ComposerTarget, DraftComposer } from "./DraftComposer.tsx";
import { ErrorPanel } from "./ErrorPanel.tsx";
import { LayerRail } from "./LayerRail.tsx";
import { askAiCode, askAiSelection, buildModel, type DisplayLayer } from "./model.ts";
import { OverviewView } from "./OverviewView.tsx";
import { PanelTabs } from "./PanelTabs.tsx";
import { RefIndexContext } from "./ref-context.tsx";
import { SearchPalette } from "./SearchPalette.tsx";
import { StaleBanner } from "./StaleBanner.tsx";
import { type ReviewEvent, SubmitBar } from "./SubmitBar.tsx";
import { ThreadList } from "./ThreadList.tsx";
import { type ThreadComment, ThreadPanel } from "./ThreadPanel.tsx";
import { useShortcuts } from "./useShortcuts.ts";
import { WorkspaceHeader } from "./WorkspaceHeader.tsx";
import {
  type WorkspaceActions,
  WorkspaceActionsContext,
  type WorkspaceEnv,
  WorkspaceEnvContext,
} from "./workspace-context.tsx";

type MergedItem = { kind: "finding"; finding: Finding } | { kind: "thread"; thread: ReviewThread; layerId: string };

function mergedItemKey(item: MergedItem): string {
  return item.kind === "finding" ? `finding:${item.finding.id}` : `thread:${item.thread.id}`;
}

interface AppProps {
  coords: PrCoords;
  envelope: TransportEnvelope;
  artifact: ChangeStackArtifactV1;
  initialAuth: AuthStatus;
  onExit: () => void;
}

type Overlay = "search" | "composer" | "askai" | null;

export function App({ coords, envelope, artifact, initialAuth, onExit }: AppProps): React.JSX.Element {
  const [auth, setAuth] = useState<AuthStatus>(initialAuth);
  const [outcome, setOutcome] = useState<LoadOutcome | null>(null);

  const load = useCallback(async () => {
    const statusRes = await rpc({ type: "auth.status" });
    const nextAuth = statusRes.ok ? statusRes.data : initialAuth;
    setAuth(nextAuth);
    setOutcome(await loadWorkspace(coords, envelope, artifact, nextAuth));
  }, [coords, envelope, artifact, initialAuth]);

  useEffect(() => {
    void load();
  }, [load]);

  if (outcome === null) {
    return <div className="ocs-center">Loading Change Stack…</div>;
  }
  if (outcome.kind === "none") {
    return <div className="ocs-center">No Change Stack payload for this pull request.</div>;
  }
  if (outcome.kind === "error") {
    return (
      <>
        <WorkspaceHeaderShell auth={auth} onSignedIn={load} onExit={onExit} />
        <ErrorPanel message={outcome.message} signIn={outcome.signIn} onSignedIn={load} />
      </>
    );
  }
  return <Workspace data={outcome.data} auth={auth} onSignedIn={load} onExit={onExit} />;
}

function WorkspaceHeaderShell(props: {
  auth: AuthStatus;
  onSignedIn: () => void;
  onExit: () => void;
}): React.JSX.Element {
  return <WorkspaceHeader auth={props.auth} onSignedIn={props.onSignedIn} onExit={props.onExit} />;
}

interface WorkspaceProps {
  data: Extract<LoadOutcome, { kind: "ready" }>["data"];
  auth: AuthStatus;
  onSignedIn: () => void;
  onExit: () => void;
}

function Workspace({ data, auth, onSignedIn, onExit }: WorkspaceProps): React.JSX.Element {
  const { artifact } = data;
  const sha = artifact.snapshot.head_sha;
  const model = useMemo(() => buildModel(data), [data]);
  const refIndex = useMemo(() => buildRefIndex(model), [model]);
  const closeTopEscapeLayer = useCloseTopEscapeLayer();

  const [hash, setHash] = useState(location.hash);
  const [viewed, setViewed] = useState<ReadonlySet<string>>(new Set(data.initialViewed));
  const [drafts, setDrafts] = useState<Draft[]>(data.initialDrafts);
  const [expandedMoves, setExpandedMoves] = useState<ReadonlySet<string>>(new Set());
  const [focusMode, setFocusMode] = useState(false);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [composerTarget, setComposerTarget] = useState<ComposerTarget | null>(null);
  const [askTarget, setAskTarget] = useState<AskAiTarget | null>(null);
  const [event, setEvent] = useState<ReviewEvent>("COMMENT");
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activeHunkId, setActiveHunkId] = useState<string | null>(null);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [findingSelectSeq, setFindingSelectSeq] = useState(0);
  const [selectedThread, setSelectedThread] = useState<ReviewThread | null>(null);
  const [resolvedOverrides, setResolvedOverrides] = useState<Record<string, boolean>>({});
  const [postedReplies, setPostedReplies] = useState<Record<string, ThreadComment[]>>({});

  const centerRef = useRef<HTMLDivElement>(null);
  const draftsRef = useRef<Draft[]>(data.initialDrafts);
  useEffect(() => {
    draftsRef.current = drafts;
  }, [drafts]);

  const route = useMemo(() => parseRoute(hash), [hash]);
  const activeLayer: DisplayLayer | null = useMemo(() => {
    if (route && route.view === "layer") return model.layers.find((l) => l.id === route.layerId) ?? null;
    return null;
  }, [route, model]);
  const routeHunk = route && route.view === "layer" ? route.hunk : null;
  const routeSha = route ? route.sha : null;

  const validIds = useMemo(() => new Set(model.layers.flatMap((l) => l.hunks.map((h) => h.hunkId))), [model]);

  useEffect(() => {
    const onHashChange = (): void => setHash(location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    void (async () => {
      const record = await chrome.storage.local.get(UI_KEY);
      const ui = record[UI_KEY] as { focusMode?: boolean } | undefined;
      if (ui?.focusMode) setFocusMode(true);
    })();
  }, []);

  const navigate = useCallback((nextRoute: Parameters<typeof formatRoute>[0], replace: boolean): void => {
    const url = location.pathname + location.search + formatRoute(nextRoute);
    if (replace) history.replaceState(null, "", url);
    else history.pushState(null, "", url);
    setHash(formatRoute(nextRoute));
  }, []);

  const scrollToHunk = useCallback((hunkId: string): void => {
    let attempts = 0;
    const tryScroll = (): void => {
      const root = centerRef.current;
      const el = root?.querySelector<HTMLElement>(`[data-ocs-hunk="${CSS.escape(hunkId)}"]`) ?? null;
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        el.setAttribute("data-pulse", "1");
        setTimeout(() => el.removeAttribute("data-pulse"), 1200);
        return;
      }
      if (attempts++ < 2) requestAnimationFrame(tryScroll);
    };
    tryScroll();
  }, []);
  const goToLayer = useCallback(
    (layerId: string, hunk: string | null = null): void => {
      const next: Parameters<typeof formatRoute>[0] = { view: "layer", layerId, sha, hunk };
      const current = parseRoute(location.hash);
      if (current?.view === "layer" && current.layerId === layerId && current.hunk === hunk) {
        const sameSnapshot = current.sha === null || sha.startsWith(current.sha);
        if (!sameSnapshot) navigate(next, false);
        if (hunk) {
          setActiveHunkId(hunk);
          scrollToHunk(hunk);
        }
        return;
      }
      navigate(next, false);
    },
    [navigate, sha, scrollToHunk],
  );

  useEffect(() => {
    if (!activeLayer) {
      setActiveHunkId(null);
      return;
    }
    const first = activeLayer.hunks[0]?.hunkId ?? null;
    const target = routeHunk && activeLayer.hunks.some((h) => h.hunkId === routeHunk) ? routeHunk : first;
    setActiveHunkId(target);
    if (routeHunk && target === routeHunk) {
      requestAnimationFrame(() => scrollToHunk(routeHunk));
    }
  }, [activeLayer, routeHunk, scrollToHunk]);

  useEffect(() => {
    void writeViewed(viewedKey(data.coords), [...viewed], validIds);
  }, [viewed, validIds, data.coords]);

  const persistDrafts = useCallback(
    (next: Draft[]): void => {
      setDrafts(next);
      void writeDrafts(draftsKey(data.coords, sha), next);
    },
    [data.coords, sha],
  );

  const toggleHunkViewed = useCallback((hunkId: string): void => {
    setViewed((prev) => {
      const next = new Set(prev);
      if (next.has(hunkId)) next.delete(hunkId);
      else next.add(hunkId);
      return next;
    });
  }, []);

  const toggleLayerViewed = useCallback(
    (layerId: string): void => {
      const layer = model.layers.find((l) => l.id === layerId);
      if (!layer) return;
      const ids = layer.hunks.map((h) => h.hunkId);
      setViewed((prev) => {
        const allViewed = ids.every((id) => prev.has(id));
        const next = new Set(prev);
        for (const id of ids) {
          if (allViewed) next.delete(id);
          else next.add(id);
        }
        return next;
      });
    },
    [model],
  );

  const setHunksViewed = useCallback((hunkIds: readonly string[], viewed: boolean): void => {
    setViewed((prev) => {
      const next = new Set(prev);
      for (const id of hunkIds) {
        if (viewed) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const addDraftFromComposer = useCallback(
    (target: ComposerTarget, body: string, suggestion: string | null): void => {
      const draft: Draft = {
        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        hunkId: target.hunkId,
        layerId: target.layerId,
        path: target.path,
        side: target.side,
        startLine: target.startLine,
        endLine: target.endLine,
        body,
        suggestion,
        findingId: null,
        createdAt: new Date().toISOString(),
      };
      persistDrafts([...drafts, draft]);
      setOverlay(null);
      setComposerTarget(null);
      setSubmitResult(null);
    },
    [drafts, persistDrafts],
  );

  const queueFinding = useCallback(
    (finding: Finding): void => {
      const draft: Draft = {
        id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        hunkId: "",
        layerId: finding.layer_id,
        path: finding.location.file,
        side: finding.location.side,
        startLine: finding.location.start_line,
        endLine: finding.location.end_line,
        body: `${finding.title}\n\n${finding.explanation}`,
        suggestion: finding.suggestion_code ?? null,
        findingId: finding.id,
        createdAt: new Date().toISOString(),
      };
      persistDrafts([...drafts, draft]);
      setSubmitResult(null);
    },
    [drafts, persistDrafts],
  );

  const findingTarget = useCallback(
    (finding: Finding): { layerId: string; hunkId: string | null } => resolveFindingTarget(model, finding),
    [model],
  );

  const composerTargetForHunk = useCallback((layer: DisplayLayer, hunkId: string): ComposerTarget | null => {
    const dh = layer.hunks.find((h) => h.hunkId === hunkId);
    if (!dh?.hunk) return null;
    const c = dh.hunk.coords;
    if (dh.hunk.additions === 0) {
      const line = c.oldStart + c.oldLines - 1;
      return { hunkId, layerId: layer.id, path: dh.file, side: "LEFT", startLine: line, endLine: line };
    }
    const line = c.newStart + c.newLines - 1;
    return { hunkId, layerId: layer.id, path: dh.file, side: "RIGHT", startLine: line, endLine: line };
  }, []);

  const openComposer = useCallback((): void => {
    if (!activeLayer || !activeHunkId) return;
    const target = composerTargetForHunk(activeLayer, activeHunkId);
    if (!target) return;
    setComposerTarget(target);
    setOverlay("composer");
  }, [activeLayer, activeHunkId, composerTargetForHunk]);

  const commentOnHunk = useCallback(
    (hunkId: string): void => {
      if (!activeLayer) return;
      const target = composerTargetForHunk(activeLayer, hunkId);
      if (!target) return;
      setComposerTarget(target);
      setOverlay("composer");
    },
    [activeLayer, composerTargetForHunk],
  );

  const focusHunk = useCallback(
    (hunkId: string): void => {
      if (!activeLayer) return;
      navigate({ view: "layer", layerId: activeLayer.id, sha, hunk: hunkId }, true);
      setActiveHunkId(hunkId);
      scrollToHunk(hunkId);
    },
    [activeLayer, navigate, sha, scrollToHunk],
  );

  const fetchFileLinesBound = useCallback(
    (path: string): Promise<FileLinesResult> =>
      data.liveHeadSha === null
        ? Promise.resolve({ ok: false, reason: "unavailable" })
        : fetchFileLines(data.coords, data.liveHeadSha, path),
    [data.coords, data.liveHeadSha],
  );

  const openAskAi = useCallback((): void => {
    if (!activeLayer || !activeHunkId) return;
    const dh = activeLayer.hunks.find((h) => h.hunkId === activeHunkId);
    if (!dh?.hunk) return;
    const sel = askAiSelection(dh.hunk);
    setAskTarget({
      layer: { title: activeLayer.title, rationale: activeLayer.rationale },
      selection: {
        path: dh.file,
        side: sel.side,
        startLine: sel.startLine,
        endLine: sel.endLine,
        code: askAiCode(dh.hunk),
      },
    });
    setOverlay("askai");
  }, [activeLayer, activeHunkId]);

  const moveHunk = useCallback(
    (delta: number): void => {
      if (!activeLayer || activeLayer.hunks.length === 0) return;
      const ids = activeLayer.hunks.map((h) => h.hunkId);
      const idx = activeHunkId ? ids.indexOf(activeHunkId) : -1;
      const next = Math.min(Math.max(idx + delta, 0), ids.length - 1);
      const nextId = ids[next];
      if (nextId) {
        setActiveHunkId(nextId);
        navigate({ view: "layer", layerId: activeLayer.id, sha, hunk: nextId }, true);
        scrollToHunk(nextId);
      }
    },
    [activeLayer, activeHunkId, navigate, sha, scrollToHunk],
  );

  const moveLayer = useCallback(
    (delta: number): void => {
      const idx = activeLayer ? model.layers.findIndex((l) => l.id === activeLayer.id) : -1;
      const next = Math.min(Math.max(idx + delta, 0), model.layers.length - 1);
      const target = model.layers[next];
      if (target) goToLayer(target.id);
    },
    [activeLayer, model, goToLayer],
  );

  const toggleViewedAdvance = useCallback((): void => {
    if (!activeLayer || !activeHunkId) return;
    toggleHunkViewed(activeHunkId);
    const order = model.layers;
    const layerIdx = order.findIndex((l) => l.id === activeLayer.id);
    const justViewed = new Set(viewed);
    justViewed.add(activeHunkId);
    for (let li = layerIdx; li < order.length; li++) {
      const layer = order[li];
      if (!layer) continue;
      for (const h of layer.hunks) {
        if (h.hunkId === activeHunkId && li === layerIdx) continue;
        if (!justViewed.has(h.hunkId)) {
          if (layer.id !== activeLayer.id) goToLayer(layer.id, h.hunkId);
          else {
            setActiveHunkId(h.hunkId);
            navigate({ view: "layer", layerId: activeLayer.id, sha, hunk: h.hunkId }, true);
            scrollToHunk(h.hunkId);
          }
          return;
        }
      }
    }
  }, [activeLayer, activeHunkId, toggleHunkViewed, model, viewed, goToLayer, navigate, sha, scrollToHunk]);

  const mergedItems = useMemo<MergedItem[]>(() => {
    const orderOf = (layerId: string): number => model.layers.find((l) => l.id === layerId)?.order ?? 1e9;
    type Item = MergedItem;
    const primary: Array<{ sortLayer: number; path: string; line: number; findingFirst: number; item: Item }> = [];
    for (const f of artifact.findings) {
      primary.push({
        sortLayer: orderOf(f.layer_id),
        path: f.location.file,
        line: f.location.start_line,
        findingFirst: 0,
        item: { kind: "finding", finding: f },
      });
    }
    const isResolved = (t: ReviewThread): boolean => resolvedOverrides[t.id] ?? t.isResolved;
    for (const mt of data.mappedThreads) {
      if (mt.layerId === null || isResolved(mt.thread) || mt.thread.line === null) continue;
      primary.push({
        sortLayer: orderOf(mt.layerId),
        path: mt.thread.path,
        line: mt.thread.line,
        findingFirst: 1,
        item: { kind: "thread", thread: mt.thread, layerId: mt.layerId },
      });
    }
    primary.sort(
      (a, b) =>
        a.sortLayer - b.sortLayer || a.path.localeCompare(b.path) || a.line - b.line || a.findingFirst - b.findingFirst,
    );
    const outdated: Array<{ item: Item }> = data.mappedThreads
      .filter((mt) => mt.layerId === null && !isResolved(mt.thread))
      .sort(
        (a, b) =>
          a.thread.path.localeCompare(b.thread.path) ||
          (a.thread.comments[0]?.createdAt ?? "").localeCompare(b.thread.comments[0]?.createdAt ?? ""),
      )
      .map((mt) => ({ item: { kind: "thread", thread: mt.thread, layerId: "" } as Item }));
    return [...primary.map((p) => p.item), ...outdated.map((o) => o.item)];
  }, [artifact.findings, data.mappedThreads, model, resolvedOverrides]);

  const panelThreads = useMemo(() => {
    const isResolved = (t: ReviewThread): boolean => resolvedOverrides[t.id] ?? t.isResolved;
    const onLayer = data.mappedThreads
      .filter(
        (mt) => mt.layerId !== null && activeLayer !== null && mt.layerId === activeLayer.id && !isResolved(mt.thread),
      )
      .sort((a, b) => a.thread.path.localeCompare(b.thread.path) || (a.thread.line ?? 0) - (b.thread.line ?? 0));
    const outdated = data.mappedThreads
      .filter((mt) => mt.layerId === null && !isResolved(mt.thread))
      .sort(
        (a, b) =>
          a.thread.path.localeCompare(b.thread.path) ||
          (a.thread.comments[0]?.createdAt ?? "").localeCompare(b.thread.comments[0]?.createdAt ?? ""),
      );
    return [...onLayer, ...outdated];
  }, [data.mappedThreads, resolvedOverrides, activeLayer]);

  const selectThread = useCallback((thread: ReviewThread): void => {
    setSelectedFindingId(null);
    setSelectedThread(thread);
  }, []);

  const onResolvedChange = useCallback((threadId: string, isResolved: boolean): void => {
    setResolvedOverrides((prev) => ({ ...prev, [threadId]: isResolved }));
  }, []);

  const onReplyPosted = useCallback((threadId: string, comment: ThreadComment): void => {
    setPostedReplies((prev) => ({ ...prev, [threadId]: [...(prev[threadId] ?? []), comment] }));
  }, []);

  const selectedItemKey =
    selectedFindingId !== null
      ? `finding:${selectedFindingId}`
      : selectedThread !== null
        ? `thread:${selectedThread.id}`
        : null;
  const selectedAnchorRef = useRef(-1);

  useEffect(() => {
    if (selectedItemKey === null) return;
    const idx = mergedItems.findIndex((i) => mergedItemKey(i) === selectedItemKey);
    if (idx >= 0) selectedAnchorRef.current = idx;
  }, [mergedItems, selectedItemKey]);

  const moveItem = useCallback(
    (delta: number): void => {
      if (mergedItems.length === 0) return;
      const idx = selectedItemKey !== null ? mergedItems.findIndex((i) => mergedItemKey(i) === selectedItemKey) : -1;
      let target: number;
      if (idx >= 0) {
        target = Math.min(Math.max(idx + delta, 0), mergedItems.length - 1);
      } else if (selectedAnchorRef.current >= 0) {
        const anchor = selectedAnchorRef.current;
        target = delta > 0 ? Math.min(anchor, mergedItems.length - 1) : Math.max(anchor - 1, 0);
      } else {
        target = delta > 0 ? 0 : mergedItems.length - 1;
      }
      const item = mergedItems[target];
      if (!item) return;
      selectedAnchorRef.current = target;
      if (item.kind === "finding") {
        setSelectedThread(null);
        setSelectedFindingId(item.finding.id);
        setFindingSelectSeq((s) => s + 1);
        const t = findingTarget(item.finding);
        goToLayer(t.layerId, t.hunkId);
      } else {
        setSelectedFindingId(null);
        setSelectedThread(item.thread);
        if (item.layerId) goToLayer(item.layerId);
      }
    },
    [mergedItems, selectedItemKey, goToLayer, findingTarget],
  );

  const toggleFocus = useCallback((): void => {
    setFocusMode((prev) => {
      const next = !prev;
      void chrome.storage.local.set({ [UI_KEY]: { focusMode: next } });
      return next;
    });
  }, []);

  const closeAppOverlay = useCallback((): void => {
    setOverlay(null);
    setComposerTarget(null);
    setAskTarget(null);
  }, []);
  useEscapeLayer(overlay !== null, closeAppOverlay);

  const onEscape = useCallback(
    (fromEditable: boolean): boolean => {
      if (closeTopEscapeLayer()) return true;
      if (fromEditable) return false;
      onExit();
      return true;
    },
    [closeTopEscapeLayer, onExit],
  );

  useShortcuts(
    useMemo(
      () => ({
        nextHunk: () => moveHunk(1),
        prevHunk: () => moveHunk(-1),
        nextLayer: () => moveLayer(1),
        prevLayer: () => moveLayer(-1),
        nextItem: () => moveItem(1),
        prevItem: () => moveItem(-1),
        toggleViewed: toggleViewedAdvance,
        openComposer,
        openSearch: () => setOverlay("search"),
        toggleFocus,
        escape: onEscape,
      }),
      [moveHunk, moveLayer, moveItem, toggleViewedAdvance, openComposer, toggleFocus, onEscape],
    ),
    true,
  );

  const submit = useCallback(async (): Promise<void> => {
    if (!data.pullRequestId || drafts.length === 0) return;
    const submitted = drafts;
    setSubmitting(true);
    setSubmitError(null);
    const res = await rpc({
      type: "gh.submitReview",
      pullRequestId: data.pullRequestId,
      commitOID: sha,
      event,
      body: "",
      threads: submitted.map(draftToThread),
    });
    setSubmitting(false);
    if (res.ok) {
      const submittedIds = new Set(submitted.map((d) => d.id));
      const remaining = draftsRef.current.filter((d) => !submittedIds.has(d.id));
      setDrafts(remaining);
      const key = draftsKey(data.coords, sha);
      if (remaining.length === 0) await clearDrafts(key);
      else await writeDrafts(key, remaining);
      setSubmitResult(`Submitted ${submitted.length} thread(s)`);
    } else {
      setSubmitError(res.error.message);
    }
  }, [data.pullRequestId, data.coords, drafts, sha, event]);

  const staleMessage = data.stale
    ? `This walkthrough was generated for ${sha.slice(0, 7)}; the pull request now points at ${(data.liveHeadSha ?? "").slice(0, 7)}.`
    : routeSha && !sha.startsWith(routeSha)
      ? `This link points to snapshot ${routeSha.slice(0, 7)}.`
      : null;

  const submitDisabled = drafts.length === 0 || data.stale || !auth.signedIn || !data.pullRequestId;

  const workspaceEnv = useMemo<WorkspaceEnv>(
    () => ({
      coords: data.coords,
      liveHeadSha: data.liveHeadSha,
      filesByPath: model.filesByPath,
      layerOfHunk: model.layerOfHunk,
      fetchFileLines: fetchFileLinesBound,
    }),
    [data.coords, data.liveHeadSha, model, fetchFileLinesBound],
  );

  const workspaceActions = useMemo<WorkspaceActions>(
    () => ({
      openLayer: (layerId, hunkId = null) => goToLayer(layerId, hunkId),
      focusHunk,
      scrollToHunk,
      commentOnHunk,
      setHunksViewed,
    }),
    [goToLayer, focusHunk, scrollToHunk, commentOnHunk, setHunksViewed],
  );

  return (
    <WorkspaceEnvContext.Provider value={workspaceEnv}>
      <WorkspaceActionsContext.Provider value={workspaceActions}>
        <RefIndexContext.Provider value={refIndex}>
          <div className="ocs-workspace" data-focus={focusMode ? "1" : undefined}>
            <WorkspaceHeader
              auth={auth}
              focusMode={focusMode}
              onSignedIn={onSignedIn}
              onToggleFocus={toggleFocus}
              onOpenSearch={() => setOverlay("search")}
              onExit={onExit}
            />
            <LayerRail
              cohorts={model.cohorts}
              layers={model.layers}
              activeLayerId={activeLayer?.id ?? null}
              viewed={viewed}
              onSelectLayer={goToLayer}
              onToggleLayerViewed={toggleLayerViewed}
            />
            {activeLayer ? (
              <CenterPane
                containerRef={centerRef}
                layer={activeLayer}
                viewed={viewed}
                activeHunkId={activeHunkId}
                routedHunkId={routeHunk}
                expandedMoves={expandedMoves}
                onToggleHunkViewed={toggleHunkViewed}
                onCommentHunk={commentOnHunk}
                onToggleMove={(id) =>
                  setExpandedMoves((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
                onNodeHunk={scrollToHunk}
              />
            ) : (
              <div className="ocs-center" data-testid="ocs-center" ref={centerRef}>
                {staleMessage ? <StaleBanner message={staleMessage} /> : null}
                <OverviewView artifact={artifact} layers={model.layers} onOpenLayer={goToLayer} />
              </div>
            )}
            <div className="ocs-panel" data-testid="ocs-panel">
              {staleMessage && activeLayer ? <StaleBanner message={staleMessage} /> : null}
              <PanelTabs
                activeLayer={activeLayer}
                layers={model.layers}
                overviewFindings={model.findings ?? []}
                activeHunkId={activeHunkId}
                selectedFindingId={selectedFindingId}
                findingSelectSeq={findingSelectSeq}
                onQueue={queueFinding}
                onOpenLayer={(layerId, hunkId) => goToLayer(layerId, hunkId)}
                resolveTarget={findingTarget}
              />
              <ThreadList items={panelThreads} selectedId={selectedThread?.id ?? null} onSelect={selectThread} />
              {selectedThread ? (
                <ThreadPanel
                  key={selectedThread.id}
                  thread={{
                    ...selectedThread,
                    comments: [...selectedThread.comments, ...(postedReplies[selectedThread.id] ?? [])],
                  }}
                  resolved={resolvedOverrides[selectedThread.id] ?? selectedThread.isResolved}
                  viewerLogin={auth.login}
                  onResolvedChange={onResolvedChange}
                  onReplyPosted={onReplyPosted}
                />
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                onClick={openAskAi}
                disabled={!activeLayer}
                data-testid="ocs-askai-open"
              >
                Ask AI about this hunk
              </Button>
              <SubmitBar
                draftCount={drafts.length}
                event={event}
                onEventChange={setEvent}
                disabled={submitDisabled}
                submitting={submitting}
                resultMessage={drafts.length === 0 ? submitResult : null}
                onSubmit={submit}
              />
              {submitError ? <div className="ocs-banner ocs-banner-error">{submitError}</div> : null}
            </div>
            {overlay === "search" ? (
              <SearchPalette
                docs={data.searchDocs}
                onClose={() => setOverlay(null)}
                onSelect={(doc) => {
                  setOverlay(null);
                  if (doc.kind === "finding") {
                    const findingId = doc.id.replace(/^finding:/, "");
                    setSelectedFindingId(findingId);
                    setFindingSelectSeq((s) => s + 1);
                    const finding = artifact.findings.find((f) => f.id === findingId);
                    if (finding) {
                      const t = findingTarget(finding);
                      goToLayer(t.layerId, t.hunkId);
                    } else {
                      goToLayer(doc.layerId);
                    }
                  } else if (doc.hunkId) {
                    goToLayer(doc.layerId, doc.hunkId);
                  } else {
                    goToLayer(doc.layerId);
                  }
                }}
              />
            ) : null}
            {overlay === "composer" && composerTarget ? (
              <DraftComposer
                target={composerTarget}
                onClose={() => {
                  setOverlay(null);
                  setComposerTarget(null);
                }}
                onAdd={(body, suggestion) => addDraftFromComposer(composerTarget, body, suggestion)}
              />
            ) : null}
            {overlay === "askai" && askTarget ? (
              <AskAiPanel target={askTarget} onClose={() => setOverlay(null)} />
            ) : null}
          </div>
        </RefIndexContext.Provider>
      </WorkspaceActionsContext.Provider>
    </WorkspaceEnvContext.Provider>
  );
}

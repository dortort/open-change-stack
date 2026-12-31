import type { Finding } from "@open-changestack/schema";
import { useEffect, useRef, useState } from "react";
import { FindingsPanel } from "./FindingsPanel.tsx";
import { HunkPanel } from "./HunkPanel.tsx";
import type { DisplayLayer } from "./model.ts";

type ResolveTarget = (finding: Finding) => { layerId: string; hunkId: string | null };

interface PanelTabsProps {
  activeLayer: DisplayLayer | null;
  layers: DisplayLayer[];
  overviewFindings: Finding[];
  activeHunkId: string | null;
  selectedFindingId: string | null;
  findingSelectSeq: number;
  onQueue: (finding: Finding) => void;
  onOpenLayer: (layerId: string, hunkId: string | null) => void;
  resolveTarget: ResolveTarget;
}

type Tab = "findings" | "hunks";

function LayerTabs({
  layer,
  layers,
  activeHunkId,
  selectedFindingId,
  findingSelectSeq,
  onQueue,
  onOpenLayer,
  resolveTarget,
}: {
  layer: DisplayLayer;
  layers: DisplayLayer[];
  activeHunkId: string | null;
  selectedFindingId: string | null;
  findingSelectSeq: number;
  onQueue: (finding: Finding) => void;
  onOpenLayer: (layerId: string, hunkId: string | null) => void;
  resolveTarget: ResolveTarget;
}): React.JSX.Element {
  const [tab, setTab] = useState<Tab>(layer.findings.length > 0 ? "findings" : "hunks");
  // biome-ignore lint/correctness/useExhaustiveDependencies: findingSelectSeq re-fires this on every selection, including reselecting the same finding
  useEffect(() => {
    if (selectedFindingId !== null && layer.findings.some((f) => f.id === selectedFindingId)) setTab("findings");
  }, [findingSelectSeq, selectedFindingId, layer.findings]);
  const findingsRef = useRef<HTMLButtonElement>(null);
  const hunksRef = useRef<HTMLButtonElement>(null);

  const focusTab = (next: Tab): void => {
    setTab(next);
    (next === "findings" ? findingsRef : hunksRef).current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      focusTab(tab === "findings" ? "hunks" : "findings");
    }
  };

  return (
    <div>
      <div role="tablist" aria-label="Layer panel" className="ocs-tabs" onKeyDown={onKeyDown}>
        <button
          ref={findingsRef}
          type="button"
          role="tab"
          id="ocs-tab-findings"
          aria-controls="ocs-tabpanel-findings"
          aria-selected={tab === "findings"}
          tabIndex={tab === "findings" ? 0 : -1}
          className="ocs-tab ocs-focus"
          data-testid="ocs-panel-tab-findings"
          data-active={tab === "findings" ? "1" : undefined}
          onClick={() => setTab("findings")}
        >
          Findings ({layer.findings.length})
        </button>
        <button
          ref={hunksRef}
          type="button"
          role="tab"
          id="ocs-tab-hunks"
          aria-controls="ocs-tabpanel-hunks"
          aria-selected={tab === "hunks"}
          tabIndex={tab === "hunks" ? 0 : -1}
          className="ocs-tab ocs-focus"
          data-testid="ocs-panel-tab-hunks"
          data-active={tab === "hunks" ? "1" : undefined}
          onClick={() => setTab("hunks")}
        >
          Hunks ({layer.hunks.length})
        </button>
      </div>
      {tab === "findings" ? (
        <div role="tabpanel" id="ocs-tabpanel-findings" aria-labelledby="ocs-tab-findings" className="mt-2">
          <FindingsPanel
            findings={layer.findings}
            scope="layer"
            layers={layers}
            selectedFindingId={selectedFindingId}
            onQueue={onQueue}
            onOpenLayer={onOpenLayer}
            resolveTarget={resolveTarget}
          />
        </div>
      ) : (
        <div role="tabpanel" id="ocs-tabpanel-hunks" aria-labelledby="ocs-tab-hunks" className="mt-2">
          <HunkPanel layer={layer} activeHunkId={activeHunkId} />
        </div>
      )}
    </div>
  );
}

export function PanelTabs({
  activeLayer,
  layers,
  overviewFindings,
  activeHunkId,
  selectedFindingId,
  findingSelectSeq,
  onQueue,
  onOpenLayer,
  resolveTarget,
}: PanelTabsProps): React.JSX.Element {
  if (activeLayer === null) {
    return (
      <FindingsPanel
        findings={overviewFindings}
        scope="pr"
        layers={layers}
        selectedFindingId={selectedFindingId}
        onQueue={onQueue}
        onOpenLayer={onOpenLayer}
        resolveTarget={resolveTarget}
      />
    );
  }
  return (
    <LayerTabs
      key={activeLayer.id}
      layer={activeLayer}
      layers={layers}
      activeHunkId={activeHunkId}
      selectedFindingId={selectedFindingId}
      findingSelectSeq={findingSelectSeq}
      onQueue={onQueue}
      onOpenLayer={onOpenLayer}
      resolveTarget={resolveTarget}
    />
  );
}

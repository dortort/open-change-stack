import type { Diagram } from "@open-changestack/schema";
import { ChevronDown, ChevronUp, Maximize2, Scan, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { sanitizeSvg } from "../shared/sanitize.ts";
import { useEscapeLayer } from "./components/escape-layer.tsx";
import { Button } from "./components/ui/button.tsx";
import { InlineText } from "./InlineText.tsx";
import { bindGraphNodes, bindSequenceNodes } from "./mermaid-node.ts";
import { Overlay } from "./Overlay.tsx";

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const STEP = 1.25;

const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export function fitZoomFor(viewportWidth: number, naturalWidth: number): number {
  if (naturalWidth === 0 || viewportWidth === 0) return 1;
  return clampZoom(Math.min(1, viewportWidth / naturalWidth));
}

let mermaidReady: Promise<typeof import("mermaid").default> | null = null;

async function getMermaid(): Promise<typeof import("mermaid").default> {
  if (!mermaidReady) {
    mermaidReady = import("mermaid").then((mod) => {
      mod.default.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        htmlLabels: false,
        flowchart: { htmlLabels: false, useMaxWidth: false },
        sequence: { useMaxWidth: false },
        state: { useMaxWidth: false },
        er: { useMaxWidth: false },
        class: { useMaxWidth: false },
        themeVariables: {
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
          fontSize: "13px",
        },
      });
      return mod.default;
    });
  }
  return mermaidReady;
}

let renderSeq = 0;

function naturalFromSvg(svg: SVGSVGElement): { width: number; height: number } {
  const viewBox = svg.getAttribute("viewBox");
  if (viewBox) {
    const parts = viewBox.split(/[\s,]+/).map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
      return { width: parts[2] as number, height: parts[3] as number };
    }
  }
  return { width: svg.clientWidth || 600, height: svg.clientHeight || 400 };
}

interface DiagramViewProps {
  diagram: Diagram;
  onNodeHunk: (hunkId: string) => void;
}

export function DiagramView({ diagram, onNodeHunk }: DiagramViewProps): React.JSX.Element | null {
  const [rendered, setRendered] = useState<{ renderId: string } | null>(null);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [collapsed, setCollapsed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const svgElRef = useRef<SVGSVGElement | null>(null);
  const inlineViewportRef = useRef<HTMLDivElement>(null);
  const inlineCanvasRef = useRef<HTMLDivElement>(null);
  const overlayViewportRef = useRef<HTMLDivElement>(null);
  const overlayCanvasRef = useRef<HTMLDivElement>(null);

  const handleNodeRef = useRef<(hunkId: string) => void>(() => {});
  handleNodeRef.current = (hunkId: string): void => {
    if (fullscreen) setFullscreen(false);
    onNodeHunk(hunkId);
  };

  useEffect(() => {
    let cancelled = false;
    setRendered(null);
    svgElRef.current = null;
    (async () => {
      try {
        const mermaid = await getMermaid();
        const renderId = `ocs-mmd-${renderSeq++}`;
        const holder = document.createElement("div");
        holder.style.position = "absolute";
        holder.style.left = "-9999px";
        holder.style.top = "0";
        document.body.appendChild(holder);
        try {
          const { svg } = await mermaid.render(renderId, diagram.mermaid, holder);
          if (cancelled) return;
          const tmp = document.createElement("div");
          tmp.innerHTML = sanitizeSvg(svg);
          const el = tmp.querySelector("svg");
          if (!el) {
            setRendered(null);
            return;
          }
          const nat = naturalFromSvg(el as SVGSVGElement);
          el.setAttribute("width", String(nat.width));
          el.setAttribute("height", String(nat.height));
          (el as SVGSVGElement).style.maxWidth = "none";
          (el as SVGSVGElement).style.display = "block";
          svgElRef.current = el as SVGSVGElement;
          setNatural(nat);
          setRendered({ renderId });
        } finally {
          holder.remove();
        }
      } catch {
        if (!cancelled) setRendered(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [diagram.mermaid]);

  const fitZoom = useCallback((): number => {
    const vp = fullscreen ? overlayViewportRef.current : inlineViewportRef.current;
    const w = vp?.clientWidth ?? 0;
    if (!natural) return 1;
    return fitZoomFor(w, natural.width);
  }, [fullscreen, natural]);

  useLayoutEffect(() => {
    if (natural) setZoom(fitZoom());
  }, [natural, fitZoom]);

  useLayoutEffect(() => {
    const svg = svgElRef.current;
    if (!svg || !rendered) return;
    const target = fullscreen ? overlayCanvasRef.current : inlineCanvasRef.current;
    if (target && svg.parentNode !== target) target.appendChild(svg);
  }, [fullscreen, rendered]);

  useEffect(() => {
    const svg = svgElRef.current;
    if (!svg || !rendered) return;
    const onNode = (hunkId: string): void => handleNodeRef.current(hunkId);
    const cleanup =
      diagram.type === "sequence"
        ? bindSequenceNodes(svg, diagram.node_links, diagram.mermaid, onNode)
        : bindGraphNodes(svg, diagram, rendered.renderId, onNode);
    return cleanup;
  }, [rendered, diagram]);

  const close = useCallback(() => setFullscreen(false), []);
  useEscapeLayer(fullscreen, close);

  const zoomIn = useCallback(() => setZoom((z) => clampZoom(z * STEP)), []);
  const zoomOut = useCallback(() => setZoom((z) => clampZoom(z / STEP)), []);
  const fit = useCallback(() => setZoom(fitZoom()), [fitZoom]);

  if (rendered === null) return null;

  const canvasStyle: React.CSSProperties | undefined = natural
    ? {
        transform: `scale(${zoom})`,
        transformOrigin: "0 0",
        width: natural.width * zoom,
        height: natural.height * zoom,
      }
    : undefined;

  const toolbar = (inOverlay: boolean): React.JSX.Element => (
    <div className="ocs-diagram-toolbar">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Zoom in"
        title="Zoom in"
        data-testid="ocs-diagram-zoom-in"
        onClick={zoomIn}
      >
        <ZoomIn />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Zoom out"
        title="Zoom out"
        data-testid="ocs-diagram-zoom-out"
        onClick={zoomOut}
      >
        <ZoomOut />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Fit to width"
        title="Fit to width"
        data-testid="ocs-diagram-fit"
        onClick={fit}
      >
        <Scan />
      </Button>
      {inOverlay ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close diagram"
          title="Close diagram"
          data-testid="ocs-diagram-close"
          onClick={close}
        >
          <X />
        </Button>
      ) : (
        <>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open full screen"
            title="Open full screen"
            data-testid="ocs-diagram-fullscreen"
            onClick={() => setFullscreen(true)}
          >
            <Maximize2 />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={collapsed ? "Expand diagram" : "Collapse diagram"}
            title={collapsed ? "Expand diagram" : "Collapse diagram"}
            aria-expanded={!collapsed}
            data-testid="ocs-diagram-collapse"
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? <ChevronDown /> : <ChevronUp />}
          </Button>
        </>
      )}
    </div>
  );

  return (
    <div className="ocs-diagram" data-testid="ocs-diagram">
      <div className="ocs-diagram-head">
        <span className="ocs-diagram-title" data-testid="ocs-diagram-title">
          <InlineText text={diagram.title} />
        </span>
        {toolbar(false)}
      </div>
      <div className="ocs-diagram-viewport" ref={inlineViewportRef} hidden={collapsed}>
        <div className="ocs-diagram-canvas" ref={inlineCanvasRef} style={fullscreen ? undefined : canvasStyle} />
        {fullscreen ? <div className="ocs-diagram-placeholder">Shown in full screen</div> : null}
      </div>
      {fullscreen ? (
        <Overlay testId="ocs-diagram-overlay" onClose={close} className="ocs-diagram-overlay-card">
          <div className="ocs-diagram-overlay-head">
            <span className="ocs-diagram-title">
              <InlineText text={diagram.title} />
            </span>
            {toolbar(true)}
          </div>
          <div className="ocs-diagram-viewport ocs-diagram-viewport-full" ref={overlayViewportRef}>
            <div className="ocs-diagram-canvas" ref={overlayCanvasRef} style={canvasStyle} />
          </div>
        </Overlay>
      ) : null}
    </div>
  );
}

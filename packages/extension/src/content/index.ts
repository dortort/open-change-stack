import type { ChangeStackArtifactV1, TransportEnvelope } from "@open-changestack/schema";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { AuthStatus } from "../shared/rpc.ts";
import type { PrCoords } from "../shared/storage-keys.ts";
import { App } from "../ui/App.tsx";
import { Providers } from "../ui/components/Providers.tsx";
import { EnvelopeErrorView } from "../ui/EnvelopeErrorView.tsx";
import { findTabBar } from "./github-dom.ts";
import { createHost, type HostHandle } from "./host.ts";
import { decodeEnvelope, ENVELOPE_UNAVAILABLE_MESSAGE, findEnvelope } from "./loader.ts";
import { rpc } from "./rpc-client.ts";
import { injectTab, removeTab, setTabActive } from "./tab.ts";

const ROUTE_RE = /^\/([^/]+)\/([^/]+)\/pull\/(\d+)(?:\/.*)?$/;

function coordsFor(pathname: string): PrCoords | null {
  const match = ROUTE_RE.exec(pathname);
  if (!match) return null;
  return { owner: match[1] as string, repo: match[2] as string, number: Number(match[3]) };
}

function isWorkspaceHash(): boolean {
  return location.hash.startsWith("#changestack");
}

export class PrController {
  private readonly coords: PrCoords;
  private readonly trustDom: boolean;
  private envelope: TransportEnvelope | null = null;
  private artifact: ChangeStackArtifactV1 | null = null;
  private tabSha: string | null = null;
  private mode: "none" | "ready" | "error" = "none";
  private host: HostHandle | null = null;
  private root: Root | null = null;
  private booted = false;
  private opening = false;
  private disposed = false;
  private readonly reposition = (): void => this.positionHost();

  constructor(coords: PrCoords, trustDom = true) {
    this.coords = coords;
    this.trustDom = trustDom;
  }

  sameAs(coords: PrCoords): boolean {
    return (
      this.coords.owner === coords.owner && this.coords.repo === coords.repo && this.coords.number === coords.number
    );
  }

  async start(): Promise<void> {
    if (this.booted) return;
    this.booted = true;
    const envelope = await findEnvelope(this.coords, { skipDom: !this.trustDom });
    if (this.disposed || !envelope) return;
    this.envelope = envelope;
    const result = await decodeEnvelope(this.coords, envelope);
    if (this.disposed) return;
    if (result.kind === "ok") {
      this.artifact = result.artifact;
      this.mode = "ready";
      this.tabSha = result.artifact.snapshot.head_sha;
      injectTab(this.tabSha);
      if (isWorkspaceHash()) void this.open();
    } else if (result.kind === "unavailable") {
      this.mode = "error";
      this.tabSha = envelope.sha;
      injectTab(this.tabSha);
      if (isWorkspaceHash()) void this.openError();
    }
  }

  ensureTab(): void {
    if (this.disposed) return;
    if (this.tabSha && findTabBar() && !document.querySelector("a[data-ocs-tab]")) {
      injectTab(this.tabSha);
      if (this.host) setTabActive(true);
    }
  }

  handBackTab(): void {
    if (this.disposed) return;
    setTabActive(false);
  }

  reassertTab(): void {
    if (this.disposed || !this.host) return;
    setTabActive(true);
  }

  onHashChange(): void {
    if (this.disposed || this.mode === "none") return;
    if (isWorkspaceHash()) {
      if (this.host) return;
      if (this.mode === "ready") void this.open();
      else void this.reopenInErrorMode();
    } else if (this.host) {
      this.close();
    }
  }

  private positionHost(): void {
    if (!this.host) return;
    const bar = findTabBar();
    const top = bar ? bar.getBoundingClientRect().bottom : 0;
    this.host.setTop(top);
  }

  private async open(): Promise<void> {
    if (this.disposed || this.host || this.opening || !this.envelope || !this.artifact) return;
    this.opening = true;
    try {
      const authResult = await rpc({ type: "auth.status" });
      if (this.disposed || !isWorkspaceHash()) return;
      const auth: AuthStatus = authResult.ok
        ? authResult.data
        : { signedIn: false, login: null, scopes: [], kind: null };
      findTabBar()?.scrollIntoView({ block: "start" });
      this.host = createHost();
      this.positionHost();
      window.addEventListener("resize", this.reposition);
      window.addEventListener("scroll", this.reposition, { passive: true });
      setTabActive(true);
      this.root = createRoot(this.host.mount);
      this.root.render(
        createElement(
          Providers,
          { container: this.host.portal },
          createElement(App, {
            coords: this.coords,
            envelope: this.envelope,
            artifact: this.artifact,
            initialAuth: auth,
            onExit: () => this.exit(),
          }),
        ),
      );
    } finally {
      this.opening = false;
    }
  }

  private async openError(): Promise<void> {
    if (this.disposed || this.host || this.opening || !this.envelope) return;
    this.opening = true;
    try {
      const authResult = await rpc({ type: "auth.status" });
      if (this.disposed || !isWorkspaceHash()) return;
      const auth: AuthStatus = authResult.ok
        ? authResult.data
        : { signedIn: false, login: null, scopes: [], kind: null };
      findTabBar()?.scrollIntoView({ block: "start" });
      this.host = createHost();
      this.positionHost();
      window.addEventListener("resize", this.reposition);
      window.addEventListener("scroll", this.reposition, { passive: true });
      setTabActive(true);
      this.root = createRoot(this.host.mount);
      this.root.render(
        createElement(
          Providers,
          { container: this.host.portal },
          createElement(EnvelopeErrorView, {
            message: ENVELOPE_UNAVAILABLE_MESSAGE,
            initialAuth: auth,
            onRetry: () => this.retryDecode(),
            onExit: () => this.exit(),
          }),
        ),
      );
    } finally {
      this.opening = false;
    }
  }

  private async reopenInErrorMode(): Promise<void> {
    if (this.disposed || this.host) return;
    const recovered = await this.retryDecode();
    if (this.disposed || recovered || this.mode !== "error" || this.host) return;
    void this.openError();
  }

  private async retryDecode(): Promise<boolean> {
    if (this.disposed || !this.envelope) return false;
    const result = await decodeEnvelope(this.coords, this.envelope);
    if (this.disposed) return false;
    if (result.kind === "ok") {
      this.artifact = result.artifact;
      this.mode = "ready";
      this.tabSha = result.artifact.snapshot.head_sha;
      injectTab(this.tabSha);
      this.close();
      if (isWorkspaceHash()) void this.open();
      return true;
    }
    if (result.kind === "invalid") {
      this.mode = "none";
      this.envelope = null;
      this.artifact = null;
      this.tabSha = null;
      this.close();
      removeTab();
      return false;
    }
    return false;
  }

  private close(): void {
    window.removeEventListener("resize", this.reposition);
    window.removeEventListener("scroll", this.reposition);
    this.root?.unmount();
    this.root = null;
    this.host?.destroy();
    this.host = null;
    setTabActive(false);
  }

  private exit(): void {
    history.pushState(null, "", location.pathname + location.search);
    this.close();
  }

  dispose(): void {
    this.disposed = true;
    this.close();
    removeTab();
    this.booted = false;
  }
}

let controller: PrController | null = null;
let initialSync = true;

function syncRoute(): void {
  const trustDom = initialSync;
  initialSync = false;
  const coords = coordsFor(location.pathname);
  if (!coords) {
    controller?.dispose();
    controller = null;
    return;
  }
  if (controller?.sameAs(coords)) {
    controller.ensureTab();
    controller.onHashChange();
    return;
  }
  controller?.dispose();
  controller = new PrController(coords, trustDom);
  void controller.start();
}

function boot(): void {
  const w = window as unknown as { __ocsBooted?: boolean };
  if (w.__ocsBooted) return;
  w.__ocsBooted = true;

  syncRoute();

  for (const event of ["turbo:load", "turbo:render", "popstate"]) {
    window.addEventListener(event, () => syncRoute());
  }
  window.addEventListener("pagehide", () => controller?.handBackTab());
  window.addEventListener("pageshow", (event) => {
    if (!(event as PageTransitionEvent).persisted) return;
    controller?.reassertTab();
    syncRoute();
  });
  window.addEventListener("hashchange", () => {
    if (controller) controller.onHashChange();
    else syncRoute();
  });
  const nav = (window as unknown as { navigation?: EventTarget }).navigation;
  if (nav) nav.addEventListener("navigatesuccess", () => syncRoute());

  let debounce: ReturnType<typeof setTimeout> | null = null;
  const observer = new MutationObserver(() => {
    if (debounce) return;
    debounce = setTimeout(() => {
      debounce = null;
      syncRoute();
    }, 100);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

boot();

import { BRAND_MARK_PATH, BRAND_MARK_VIEWBOX } from "../shared/brand-mark.ts";
import { findTabBar } from "./github-dom.ts";

export const TAB_ATTR = "data-ocs-tab";
const TAB_TEXT = "Change Stack";
const SVG_NS = "http://www.w3.org/2000/svg";
const ICON_NAME_CLASS = "octicon-change-stack";
const FALLBACK_ICON_STYLE = "margin-right:8px;vertical-align:text-bottom";

export function findTab(): HTMLAnchorElement | null {
  return document.querySelector<HTMLAnchorElement>(`a[${TAB_ATTR}]`);
}

export function tabHref(sha: string): string {
  return `#changestack/overview?sha=${sha}`;
}

function isSelected(tab: Element): boolean {
  const current = tab.getAttribute("aria-current");
  if (current !== null && current !== "false") return true;
  return tab.getAttribute("aria-selected") === "true";
}

function nativeTabs(bar: Element): HTMLAnchorElement[] {
  return Array.from(bar.querySelectorAll<HTMLAnchorElement>("a")).filter((a) => !a.hasAttribute(TAB_ATTR));
}

function tabIcon(reference: Element | null): SVGSVGElement {
  const icon = document.createElementNS(SVG_NS, "svg");
  const native = reference?.querySelector("svg");
  const nativeClasses = native?.getAttribute("class")?.split(/\s+/).filter(Boolean) ?? [];
  const classes = nativeClasses.filter((c) => !c.startsWith("octicon-"));
  if (!classes.includes("octicon")) classes.unshift("octicon");
  classes.splice(classes.indexOf("octicon") + 1, 0, ICON_NAME_CLASS);
  icon.setAttribute("class", classes.join(" "));
  const style = native ? native.getAttribute("style") : FALLBACK_ICON_STYLE;
  if (style) icon.setAttribute("style", style);
  for (const attr of ["display", "overflow"]) {
    const value = native?.getAttribute(attr);
    if (value) icon.setAttribute(attr, value);
  }
  icon.setAttribute("viewBox", BRAND_MARK_VIEWBOX);
  icon.setAttribute("width", "16");
  icon.setAttribute("height", "16");
  icon.setAttribute("fill", "currentColor");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", BRAND_MARK_PATH);
  icon.appendChild(path);
  return icon;
}

export function injectTab(sha: string): HTMLAnchorElement | null {
  const bar = findTabBar();
  if (!bar) return null;
  const existing = findTab();
  if (existing) {
    existing.setAttribute("href", tabHref(sha));
    return existing;
  }

  const tabs = nativeTabs(bar);
  const lastTab = tabs.at(-1) ?? null;

  const tab = document.createElement("a");
  tab.setAttribute(TAB_ATTR, "");
  tab.setAttribute("href", tabHref(sha));
  const reference = tabs.find((t) => !isSelected(t)) ?? lastTab;
  if (reference) tab.className = reference.className;
  if (reference?.getAttribute("role") === "tab") tab.setAttribute("role", "tab");
  tab.append(tabIcon(reference), TAB_TEXT);

  const container = lastTab?.parentElement ?? bar;
  container.appendChild(tab);
  return tab;
}

export function removeTab(): void {
  findTab()?.remove();
}

const HANDOFF_ATTRS = ["class", "aria-current", "aria-selected"] as const;
type HandoffAttr = (typeof HANDOFF_ATTRS)[number];
type AttrValues = Record<HandoffAttr, string | null>;

interface NativeHandoff {
  tab: HTMLAnchorElement | null;
  bar: Element | null;
  markers: string[];
  ariaSelectedMarked: boolean;
  original: AttrValues;
  left: AttrValues;
}

interface InjectedSelection {
  tab: HTMLAnchorElement;
  prev: AttrValues;
}

let handoff: NativeHandoff | null = null;
let injected: InjectedSelection | null = null;

function readAttrs(el: Element): AttrValues {
  return {
    class: el.getAttribute("class"),
    "aria-current": el.getAttribute("aria-current"),
    "aria-selected": el.getAttribute("aria-selected"),
  };
}

function selectedMarkerClasses(bar: Element, selected: Element): string[] {
  const unselected = new Set<string>();
  for (const t of nativeTabs(bar)) {
    if (t === selected || isSelected(t)) continue;
    for (const c of t.className.split(/\s+/)) if (c) unselected.add(c);
  }
  return selected.className.split(/\s+/).filter((c) => c && !unselected.has(c));
}

function createHandoff(bar: Element): NativeHandoff {
  const selected = nativeTabs(bar).find((t) => isSelected(t)) ?? null;
  if (!selected) {
    const empty: AttrValues = { class: null, "aria-current": null, "aria-selected": null };
    return { tab: null, bar, markers: [], ariaSelectedMarked: false, original: empty, left: empty };
  }
  const markers = selectedMarkerClasses(bar, selected);
  const original = readAttrs(selected);
  const ariaSelectedMarked = selected.getAttribute("aria-selected") === "true";
  for (const c of markers) selected.classList.remove(c);
  const ariaCurrent = selected.getAttribute("aria-current");
  if (ariaCurrent !== null && ariaCurrent !== "false") selected.setAttribute("aria-current", "false");
  if (ariaSelectedMarked) selected.setAttribute("aria-selected", "false");
  return { tab: selected, bar, markers, ariaSelectedMarked, original, left: readAttrs(selected) };
}

function activateInjected(tab: HTMLAnchorElement): void {
  if (!injected || injected.tab !== tab) injected = { tab, prev: readAttrs(tab) };
  for (const c of handoff?.markers ?? []) tab.classList.add(c);
  tab.setAttribute("aria-current", "page");
  if (handoff?.ariaSelectedMarked) tab.setAttribute("aria-selected", "true");
  tab.setAttribute("data-ocs-active", "1");
}

function writeBackNative(): void {
  const h = handoff;
  if (!h?.tab?.isConnected) return;
  const el = h.tab;
  for (const name of HANDOFF_ATTRS) if (el.getAttribute(name) !== h.left[name]) return;
  if (h.bar) for (const t of nativeTabs(h.bar)) if (t !== el && isSelected(t)) return;
  for (const name of HANDOFF_ATTRS) {
    const value = h.original[name];
    if (value !== null && el.getAttribute(name) !== value) el.setAttribute(name, value);
  }
}

function deactivateInjected(): void {
  const s = injected;
  injected = null;
  if (!s) return;
  s.tab.removeAttribute("data-ocs-active");
  for (const name of HANDOFF_ATTRS) {
    const value = s.prev[name];
    if (value === null) s.tab.removeAttribute(name);
    else s.tab.setAttribute(name, value);
  }
}

export function setTabActive(active: boolean): void {
  if (active) {
    const tab = findTab();
    if (!tab) return;
    if (!handoff) {
      const bar = findTabBar();
      if (bar) handoff = createHandoff(bar);
    }
    activateInjected(tab);
    return;
  }
  writeBackNative();
  handoff = null;
  deactivateInjected();
}

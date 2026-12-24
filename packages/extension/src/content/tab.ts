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
  return current !== null && current !== "false";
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
  tab.append(tabIcon(reference), TAB_TEXT);

  const container = lastTab?.parentElement ?? bar;
  container.appendChild(tab);
  return tab;
}

export function removeTab(): void {
  findTab()?.remove();
}

export function setTabActive(active: boolean): void {
  const tab = findTab();
  if (!tab) return;
  if (active) {
    tab.setAttribute("data-ocs-active", "1");
    tab.setAttribute("aria-current", "page");
  } else {
    tab.removeAttribute("data-ocs-active");
    tab.removeAttribute("aria-current");
  }
}

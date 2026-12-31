import diffCss from "../ui/diff/diff.css?inline";
import mermaidCss from "../ui/mermaid-theme.css?inline";
import appCss from "../ui/styles.css?inline";

export const HOST_ID = "ocs-root";

const AT_PROPERTY_RE = /@property\s+[^{]+\{[^}]*\}/g;

function splitAtProperty(css: string): { props: string; rest: string } {
  const props = css.match(AT_PROPERTY_RE)?.join("\n") ?? "";
  const rest = css.replace(AT_PROPERTY_RE, "");
  return { props, rest };
}

let propertySheet: CSSStyleSheet | null = null;

function ensurePropertySheet(props: string): void {
  if (propertySheet || props.trim().length === 0) return;
  propertySheet = new CSSStyleSheet();
  propertySheet.replaceSync(props);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, propertySheet];
}

function resolveColorMode(): "light" | "dark" {
  const el = document.documentElement;
  const mode = el.getAttribute("data-color-mode");
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  const prefersDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  return prefersDark ? "dark" : "light";
}

export interface HostHandle {
  root: HTMLDivElement;
  shadow: ShadowRoot;
  mount: HTMLDivElement;
  portal: HTMLDivElement;
  setTop(top: number): void;
  destroy(): void;
}

export function createHost(): HostHandle {
  const root = document.createElement("div");
  root.id = HOST_ID;
  root.style.position = "fixed";
  root.style.left = "0";
  root.style.right = "0";
  root.style.bottom = "0";
  root.style.top = "0";
  root.style.zIndex = "100";
  root.setAttribute("data-color-mode", resolveColorMode());

  const shadow = root.attachShadow({ mode: "open" });

  const { props, rest } = splitAtProperty(`${appCss}\n${mermaidCss}\n${diffCss}`);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(rest);
  shadow.adoptedStyleSheets = [sheet];
  ensurePropertySheet(props);

  const mount = document.createElement("div");
  mount.style.height = "100%";
  mount.style.width = "100%";
  mount.style.position = "relative";
  shadow.appendChild(mount);

  // Radix portals render into this shadow-root container, so the page still gains only #ocs-root and the tab link (I4).
  const portal = document.createElement("div");
  shadow.appendChild(portal);

  document.body.appendChild(root);

  const syncMode = (): void => root.setAttribute("data-color-mode", resolveColorMode());
  const attrObserver = new MutationObserver(syncMode);
  attrObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-color-mode", "data-light-theme", "data-dark-theme"],
  });
  const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
  media?.addEventListener("change", syncMode);

  return {
    root,
    shadow,
    mount,
    portal,
    setTop(top: number): void {
      root.style.top = `${Math.max(0, Math.round(top))}px`;
    },
    destroy(): void {
      attrObserver.disconnect();
      media?.removeEventListener("change", syncMode);
      root.remove();
    },
  };
}

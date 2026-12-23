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

export interface HostHandle {
  root: HTMLDivElement;
  shadow: ShadowRoot;
  mount: HTMLDivElement;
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

  const shadow = root.attachShadow({ mode: "open" });

  const { props, rest } = splitAtProperty(`${appCss}\n${mermaidCss}`);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(rest);
  shadow.adoptedStyleSheets = [sheet];
  ensurePropertySheet(props);

  const mount = document.createElement("div");
  mount.style.height = "100%";
  mount.style.width = "100%";
  shadow.appendChild(mount);
  document.body.appendChild(root);

  return {
    root,
    shadow,
    mount,
    setTop(top: number): void {
      root.style.top = `${Math.max(0, Math.round(top))}px`;
    },
    destroy(): void {
      root.remove();
    },
  };
}

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { InlineText } from "../src/ui/InlineText.tsx";

let root: Root | null = null;
let container: HTMLElement | null = null;

function render(text: string): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(createElement(InlineText, { text }));
  });
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = "";
});

describe("InlineText", () => {
  it("renders a balanced span as a <code> element and the rest as plain text", () => {
    render("set `license` field");
    const codes = container?.querySelectorAll("code") ?? [];
    expect(codes).toHaveLength(1);
    expect(codes[0]?.textContent).toBe("license");
    expect(container?.textContent).toBe("set license field");
  });

  it("renders text with no span without any <code>", () => {
    render("plain path src/index.ts no spans");
    expect(container?.querySelectorAll("code")).toHaveLength(0);
    expect(container?.textContent).toBe("plain path src/index.ts no spans");
  });

  it("keeps HTML, mentions, links and schemes inert inside a span", () => {
    render("a `<script>alert(1)</script> @user [x](javascript:alert) ://evil` b");
    expect(container?.querySelector("script")).toBeNull();
    expect(container?.querySelector("a")).toBeNull();
    const code = container?.querySelector("code");
    expect(code?.textContent).toBe("<script>alert(1)</script> @user [x](javascript:alert) ://evil");
    expect(container?.innerHTML).not.toContain("<script>");
  });

  it("renders HTML in the surrounding plain text as inert text too", () => {
    render("before <img src=x onerror=alert(1)> after");
    expect(container?.querySelector("img")).toBeNull();
    expect(container?.textContent).toBe("before <img src=x onerror=alert(1)> after");
  });

  it("does not render an unbalanced or empty backtick as code", () => {
    render("a `` b `unbalanced");
    expect(container?.querySelectorAll("code")).toHaveLength(0);
    expect(container?.textContent).toBe("a `` b `unbalanced");
  });
});

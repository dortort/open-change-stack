import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { findTab, injectTab, setTabActive, tabHref } from "../src/content/tab.ts";

const here = dirname(fileURLToPath(import.meta.url));

function fixtureNav(): void {
  const html = readFileSync(join(here, "..", "e2e", "fixtures", "pr-page.html"), "utf8");
  const match = /<nav class="TabNav__qHkBGx" aria-label="Pull request navigation"[\s\S]*?<\/nav>/.exec(html);
  if (!match) throw new Error("no pull request navigation in pr-page.html");
  document.body.innerHTML = match[0];
}

function selectedLikeTabs(): HTMLAnchorElement[] {
  return Array.from(document.querySelectorAll<HTMLAnchorElement>("a")).filter((a) => {
    const current = a.getAttribute("aria-current");
    if (current !== null && current !== "false") return true;
    if (a.getAttribute("aria-selected") === "true") return true;
    return a.className.split(/\s+/).some((t) => t.toLowerCase().includes("selected"));
  });
}

const UNSELECTED_CLASS = "TabNavLink__LGP-9p position-relative flex-shrink-0 text-normal overrideLineHeight__GtbvBn";
const SELECTED_CLASS = `TabNavLink__LGP-9p selected__NLIm71 ${UNSELECTED_CLASS.split(" ").slice(1).join(" ")}`;

function currentMarkup(): void {
  document.body.innerHTML = `
    <nav class="TabNav__qHkBGx" aria-label="Pull request navigation">
      <div class="TabNavList__wLlQxB">
        <a aria-current="page" class="${SELECTED_CLASS}" href="/o/r/pull/7">Conversation</a>
        <a class="${UNSELECTED_CLASS}" href="/o/r/pull/7/commits">Commits</a>
        <a class="${UNSELECTED_CLASS}" href="/o/r/pull/7/checks">Checks</a>
        <a class="${UNSELECTED_CLASS}" href="/o/r/pull/7/files" id="prs-files-anchor-tab">Files changed</a>
      </div>
    </nav>`;
}

function legacyMarkup(barAttrs: string): void {
  document.body.innerHTML = `
    <div ${barAttrs}>
      <a aria-current="page" class="tabnav-tab selected" href="/o/r/pull/7">Conversation</a>
      <a class="tabnav-tab" href="/o/r/pull/7/commits">Commits</a>
      <a class="tabnav-tab" href="/o/r/pull/7/files">Files changed</a>
    </div>`;
}

function filesTab(): HTMLAnchorElement {
  const tabs = Array.from(document.querySelectorAll<HTMLAnchorElement>("a")).filter(
    (a) => !a.hasAttribute("data-ocs-tab"),
  );
  const last = tabs.at(-1);
  if (!last) throw new Error("no native tabs in fixture");
  return last;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("injectTab against the current markup (tabs inside a list element)", () => {
  it("injects into the native tab list, not the nav wrapper", () => {
    currentMarkup();
    const list = filesTab().parentElement;
    const tab = injectTab("sha_a");
    expect(tab).not.toBeNull();
    expect(tab?.parentElement).toBe(list);
    expect(tab?.parentElement?.className).toContain("TabNavList");
  });

  it("places the tab last, after the Files changed tab", () => {
    currentMarkup();
    const files = filesTab();
    const tab = injectTab("sha_a");
    expect(files.parentElement?.lastElementChild).toBe(tab);
    expect(tab?.previousElementSibling).toBe(files);
  });

  it("mirrors an unselected native tab and copies no selected state", () => {
    currentMarkup();
    const tab = injectTab("sha_a");
    expect(tab?.className).toBe(UNSELECTED_CLASS);
    expect(tab?.classList.contains("selected__NLIm71")).toBe(false);
    expect(tab?.hasAttribute("aria-current")).toBe(false);
  });

  it("re-injects idempotently, updating the href in place", () => {
    currentMarkup();
    const list = filesTab().parentElement;
    const first = injectTab("sha_a");
    const second = injectTab("sha_b");
    expect(second).toBe(first);
    expect(document.querySelectorAll("a[data-ocs-tab]")).toHaveLength(1);
    expect(findTab()?.getAttribute("href")).toBe(tabHref("sha_b"));
    expect(findTab()?.parentElement).toBe(list);
  });
});

describe("injectTab against the legacy markup (tabs directly in the bar)", () => {
  for (const barAttrs of ['class="tabnav-tabs"', 'aria-label="Pull request tabs"']) {
    it(`injects as the last tab of the bar, mirroring an unselected tab, for ${barAttrs}`, () => {
      legacyMarkup(barAttrs);
      const files = filesTab();
      const bar = files.parentElement;
      const tab = injectTab("sha_a");
      expect(tab?.parentElement).toBe(bar);
      expect(bar?.lastElementChild).toBe(tab);
      expect(tab?.previousElementSibling).toBe(files);
      expect(tab?.className).toBe("tabnav-tab");
      expect(tab?.classList.contains("selected")).toBe(false);
      expect(tab?.hasAttribute("aria-current")).toBe(false);
    });
  }
});

const OCTICON_CLASS = "octicon octicon-git-commit fg-muted mr-2 d-none d-sm-inline-block";
const OCTICON_STYLE = "vertical-align:text-bottom";

function markupWithOcticons(): void {
  const icon = (name: string): string =>
    `<svg aria-hidden="true" focusable="false" class="octicon octicon-${name} fg-muted mr-2 d-none d-sm-inline-block" viewBox="0 0 16 16" width="16" height="16" fill="currentColor" display="inline-block" overflow="visible" style="${OCTICON_STYLE}"><path d="M0 0h16v16H0z"></path></svg>`;
  document.body.innerHTML = `
    <nav aria-label="Pull request navigation">
      <div>
        <a aria-current="page" class="${SELECTED_CLASS}" href="/o/r/pull/7">${icon("comment-discussion")}Conversation</a>
        <a class="${UNSELECTED_CLASS}" href="/o/r/pull/7/commits">${icon("git-commit")}Commits</a>
        <a class="${UNSELECTED_CLASS}" href="/o/r/pull/7/files">${icon("file-diff")}Files changed</a>
      </div>
    </nav>`;
}

function tabIcon(): SVGSVGElement | null {
  return findTab()?.querySelector("svg") ?? null;
}

describe("the tab's brand glyph", () => {
  it("leads the label with one decorative glyph and keeps the text 'Change Stack'", () => {
    currentMarkup();
    const tab = injectTab("sha_a");
    const icons = tab?.querySelectorAll("svg") ?? [];
    expect(icons).toHaveLength(1);
    expect(tab?.firstChild).toBe(icons[0]);
    expect(tab?.textContent).toBe("Change Stack");
    const icon = tabIcon();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("focusable")).toBe("false");
    expect(icon?.getAttribute("fill")).toBe("currentColor");
    expect(icon?.getAttribute("viewBox")).toBe("0 0 16 16");
    expect(icon?.querySelector("path")?.getAttribute("d")).toBeTruthy();
  });

  it("mirrors the reference tab's octicon classes and style under its own icon name", () => {
    markupWithOcticons();
    injectTab("sha_a");
    const icon = tabIcon();
    expect(icon?.getAttribute("class")).toBe(OCTICON_CLASS.replace("octicon-git-commit", "octicon-change-stack"));
    expect(icon?.getAttribute("style")).toBe(OCTICON_STYLE);
    expect(icon?.getAttribute("display")).toBe("inline-block");
    expect(icon?.getAttribute("overflow")).toBe("visible");
  });

  it("falls back to its own spacing when native tabs carry no octicon", () => {
    legacyMarkup('class="tabnav-tabs"');
    injectTab("sha_a");
    const icon = tabIcon();
    expect(icon?.getAttribute("class")).toBe("octicon octicon-change-stack");
    expect(icon?.getAttribute("style")).toContain("margin-right");
  });

  it("does not add a second glyph when re-injecting", () => {
    markupWithOcticons();
    injectTab("sha_a");
    injectTab("sha_b");
    expect(findTab()?.querySelectorAll("svg")).toHaveLength(1);
  });
});

function nativeOuterHtml(): string[] {
  return Array.from(document.querySelectorAll<HTMLAnchorElement>("a"))
    .filter((a) => !a.hasAttribute("data-ocs-tab"))
    .map((a) => a.outerHTML);
}

function selectedTab(): HTMLAnchorElement {
  const selected = Array.from(document.querySelectorAll<HTMLAnchorElement>("a")).find(
    (a) => !a.hasAttribute("data-ocs-tab") && a.getAttribute("aria-current") === "page",
  );
  if (!selected) throw new Error("no selected native tab in fixture");
  return selected;
}

describe("setTabActive hands the selected native tab off to the injected tab (AA69)", () => {
  it("strips the selected markers from the native tab and moves them to the injected tab, restoring exactly on close", () => {
    fixtureNav();
    const native = selectedTab();
    const nativeOuter = native.outerHTML;
    const othersBefore = nativeOuterHtml();
    const tab = injectTab("sha_a");
    if (!tab) throw new Error("no injected tab");
    const injectedBefore = tab.outerHTML;

    setTabActive(true);
    expect(native.classList.contains("selected__NLIm71")).toBe(false);
    expect(native.hasAttribute("aria-current")).toBe(false);
    expect(tab.classList.contains("selected__NLIm71")).toBe(true);
    expect(tab.getAttribute("aria-current")).toBe("page");
    expect(selectedLikeTabs()).toEqual([tab]);

    setTabActive(false);
    expect(native.outerHTML).toBe(nativeOuter);
    expect(nativeOuterHtml()).toEqual(othersBefore);
    expect(tab.outerHTML).toBe(injectedBefore);
  });

  it("keeps GitHub's live changes to other attributes and restores only the three selection attributes", () => {
    fixtureNav();
    const native = selectedTab();
    const originalClass = native.getAttribute("class");
    const originalHref = native.getAttribute("href");
    injectTab("sha_a");

    setTabActive(true);
    native.setAttribute("href", "/o/r/pull/7/files");
    native.setAttribute("data-x", "live");

    setTabActive(false);
    expect(native.getAttribute("class")).toBe(originalClass);
    expect(native.getAttribute("aria-current")).toBe("page");
    expect(native.hasAttribute("aria-selected")).toBe(false);
    expect(native.getAttribute("href")).toBe("/o/r/pull/7/files");
    expect(native.getAttribute("data-x")).toBe("live");
    expect(originalHref).not.toBe("/o/r/pull/7/files");
  });

  it("restores a tab whose aria-current was present and aria-selected was absent without adding aria-selected", () => {
    fixtureNav();
    const native = selectedTab();
    expect(native.hasAttribute("aria-selected")).toBe(false);
    injectTab("sha_a");

    setTabActive(true);
    setTabActive(false);
    expect(native.getAttribute("aria-current")).toBe("page");
    expect(native.hasAttribute("aria-selected")).toBe(false);
  });

  it("restores a tab selected by aria-selected with aria-current absent, leaving aria-current absent", () => {
    document.body.innerHTML = `
      <nav aria-label="Pull request navigation">
        <div>
          <a role="tab" aria-selected="true" class="tab is-selected" href="/o/r/pull/7">Conversation</a>
          <a role="tab" aria-selected="false" class="tab" href="/o/r/pull/7/files">Files changed</a>
        </div>
      </nav>`;
    const native = document.querySelector('a[href="/o/r/pull/7"]') as HTMLAnchorElement;
    const nativeOuter = native.outerHTML;
    const tab = injectTab("sha_a");
    if (!tab) throw new Error("no injected tab");

    setTabActive(true);
    expect(native.hasAttribute("aria-selected")).toBe(false);
    expect(native.classList.contains("is-selected")).toBe(false);
    expect(native.hasAttribute("aria-current")).toBe(false);
    expect(selectedLikeTabs()).toEqual([tab]);

    setTabActive(false);
    expect(native.outerHTML).toBe(nativeOuter);
    expect(native.hasAttribute("aria-current")).toBe(false);
  });

  it("works against the legacy markup, handing off the selected tab", () => {
    legacyMarkup('class="tabnav-tabs"');
    const native = selectedTab();
    const nativeOuter = native.outerHTML;
    const tab = injectTab("sha_a");
    if (!tab) throw new Error("no injected tab");
    const injectedBefore = tab.outerHTML;

    setTabActive(true);
    expect(native.classList.contains("selected")).toBe(false);
    expect(native.hasAttribute("aria-current")).toBe(false);
    expect(tab.classList.contains("selected")).toBe(true);
    expect(tab.getAttribute("aria-current")).toBe("page");
    expect(selectedLikeTabs()).toEqual([tab]);

    setTabActive(false);
    expect(native.outerHTML).toBe(nativeOuter);
    expect(tab.outerHTML).toBe(injectedBefore);
  });

  it("survives repeated open/close and re-open after close", () => {
    fixtureNav();
    const native = selectedTab();
    const nativeOuter = native.outerHTML;
    const tab = injectTab("sha_a");
    if (!tab) throw new Error("no injected tab");
    const injectedBefore = tab.outerHTML;

    for (let i = 0; i < 3; i++) {
      setTabActive(true);
      expect(native.hasAttribute("aria-current")).toBe(false);
      expect(selectedLikeTabs()).toEqual([tab]);
      setTabActive(false);
      expect(native.outerHTML).toBe(nativeOuter);
      expect(tab.outerHTML).toBe(injectedBefore);
    }
  });

  it("writes nothing when GitHub disconnected the recorded native tab before close (re-render)", () => {
    fixtureNav();
    const native = selectedTab();
    const tab = injectTab("sha_a");
    if (!tab) throw new Error("no injected tab");

    setTabActive(true);
    expect(native.hasAttribute("aria-current")).toBe(false);

    const list = native.parentElement as HTMLElement;
    const replacement = native.cloneNode(true) as HTMLAnchorElement;
    list.replaceChild(replacement, native);
    const replacementOuter = replacement.outerHTML;

    expect(() => setTabActive(false)).not.toThrow();
    expect(replacement.outerHTML).toBe(replacementOuter);
    expect(native.isConnected).toBe(false);
  });

  it("acts as the teardown restore path: deactivating after open returns the native tab exactly", () => {
    fixtureNav();
    const native = selectedTab();
    const nativeOuter = native.outerHTML;
    injectTab("sha_a");

    setTabActive(true);
    expect(native.hasAttribute("aria-current")).toBe(false);

    setTabActive(false);
    expect(native.outerHTML).toBe(nativeOuter);
  });

  it("clears stale activation state when GitHub removes the injected tab before close", () => {
    fixtureNav();
    const native = selectedTab();
    const nativeOuter = native.outerHTML;
    const first = injectTab("sha_a");
    if (!first) throw new Error("no injected tab");
    setTabActive(true);
    expect(first.classList.contains("selected__NLIm71")).toBe(true);
    expect(native.hasAttribute("aria-current")).toBe(false);

    first.remove();
    setTabActive(false);
    expect(native.outerHTML).toBe(nativeOuter);

    const fresh = injectTab("sha_b");
    if (!fresh) throw new Error("no fresh injected tab");
    const freshBefore = fresh.outerHTML;
    setTabActive(true);
    expect(fresh.getAttribute("aria-current")).toBe("page");
    expect(fresh.classList.contains("selected__NLIm71")).toBe(true);
    expect(selectedLikeTabs()).toEqual([fresh]);

    setTabActive(false);
    expect(fresh.outerHTML).toBe(freshBefore);
    expect(native.outerHTML).toBe(nativeOuter);
  });
});

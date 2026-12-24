import { afterEach, describe, expect, it } from "vitest";
import { findTab, injectTab, tabHref } from "../src/content/tab.ts";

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

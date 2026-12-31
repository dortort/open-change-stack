import { act, createElement, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DIFF_UI_KEY } from "../src/shared/storage-keys.ts";
import { type DiffModeState, useDiffMode } from "../src/ui/diff/useDiffMode.ts";
import { clearChrome, type FakeChrome, installChrome } from "./helpers/chrome.ts";

let fake: FakeChrome;
let root: Root | null = null;
let container: HTMLElement | null = null;
const originalMatchMedia = globalThis.matchMedia;

function setMatchMedia(matches: boolean): void {
  (globalThis as { matchMedia?: unknown }).matchMedia = (query: string): MediaQueryList =>
    ({
      matches,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList;
}

const Probe: FunctionComponent<{ capture: (s: DiffModeState) => void }> = ({ capture }) => {
  capture(useDiffMode());
  return null;
};

async function renderHook(): Promise<{ state: () => DiffModeState }> {
  let current: DiffModeState | null = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(createElement(Probe, { capture: (s) => (current = s) }));
  });
  return {
    state: () => {
      if (!current) throw new Error("hook not rendered");
      return current;
    },
  };
}

beforeEach(() => {
  fake = installChrome();
  setMatchMedia(false);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  document.body.innerHTML = "";
  clearChrome();
  if (originalMatchMedia) (globalThis as { matchMedia?: unknown }).matchMedia = originalMatchMedia;
});

describe("useDiffMode", () => {
  it("defaults to unified when nothing is stored", async () => {
    const h = await renderHook();
    expect(h.state().mode).toBe("unified");
    expect(h.state().effectiveMode).toBe("unified");
    expect(h.state().narrow).toBe(false);
  });

  it("persists the chosen mode and reads it back", async () => {
    const h = await renderHook();
    await act(async () => {
      h.state().setMode("split");
    });
    expect(h.state().mode).toBe("split");
    expect(fake.storage.local.store.get(DIFF_UI_KEY)).toEqual({ mode: "split" });

    act(() => {
      root?.unmount();
    });
    root = null;
    const reopened = await renderHook();
    expect(reopened.state().mode).toBe("split");
  });

  it("stays on the default when storage throws", async () => {
    fake.storage.local.failGet = true;
    const h = await renderHook();
    expect(h.state().mode).toBe("unified");
    fake.storage.local.failSet = true;
    await act(async () => {
      h.state().setMode("split");
    });
    expect(h.state().mode).toBe("split");
  });

  it("ignores a late initial read after the user picks a mode", async () => {
    let resolveGet: (value: Record<string, unknown>) => void = () => {};
    fake.storage.local.get = () =>
      new Promise<Record<string, unknown>>((resolve) => {
        resolveGet = resolve;
      });
    const h = await renderHook();
    expect(h.state().mode).toBe("unified");
    await act(async () => {
      h.state().setMode("split");
    });
    expect(h.state().mode).toBe("split");
    await act(async () => {
      resolveGet({ [DIFF_UI_KEY]: { mode: "unified" } });
    });
    expect(h.state().mode).toBe("split");
  });

  it("forces unified below the narrow breakpoint", async () => {
    setMatchMedia(true);
    const h = await renderHook();
    await act(async () => {
      h.state().setMode("split");
    });
    expect(h.state().mode).toBe("split");
    expect(h.state().narrow).toBe(true);
    expect(h.state().effectiveMode).toBe("unified");
  });
});

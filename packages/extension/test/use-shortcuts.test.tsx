import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ShortcutHandlers, useShortcuts } from "../src/ui/useShortcuts.ts";

function makeHandlers() {
  return {
    nextHunk: vi.fn<() => void>(),
    prevHunk: vi.fn<() => void>(),
    nextLayer: vi.fn<() => void>(),
    prevLayer: vi.fn<() => void>(),
    nextItem: vi.fn<() => void>(),
    prevItem: vi.fn<() => void>(),
    toggleViewed: vi.fn<() => void>(),
    openComposer: vi.fn<() => void>(),
    openSearch: vi.fn<() => void>(),
    toggleFocus: vi.fn<() => void>(),
    escape: vi.fn<(fromEditable: boolean) => boolean>(() => true),
  } satisfies ShortcutHandlers;
}

function Harness({ handlers }: { handlers: ShortcutHandlers }): null {
  useShortcuts(handlers, true);
  return null;
}

let root: Root | null = null;
let container: HTMLElement | null = null;

function mount(handlers: ShortcutHandlers): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(createElement(Harness, { handlers }));
  });
}

function dispatch(target: EventTarget, init: KeyboardEventInit): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, composed: true, cancelable: true, ...init }));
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

describe("useShortcuts editable suppression (contract 5.7, AA31)", () => {
  it("still closes overlays on Esc inside a text field but suppresses other shortcuts", () => {
    const handlers = makeHandlers();
    mount(handlers);
    const input = document.createElement("input");
    document.body.appendChild(input);

    dispatch(input, { key: "Escape" });
    dispatch(input, { key: "k", metaKey: true });
    dispatch(input, { key: "k", ctrlKey: true });
    dispatch(input, { key: "j" });

    expect(handlers.escape).toHaveBeenCalledTimes(1);
    expect(handlers.escape).toHaveBeenCalledWith(true);
    expect(handlers.openSearch).not.toHaveBeenCalled();
    expect(handlers.nextHunk).not.toHaveBeenCalled();
  });

  it("closes overlays on Esc from a textarea and a contenteditable element", () => {
    const handlers = makeHandlers();
    mount(handlers);
    const textarea = document.createElement("textarea");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(textarea, editable);

    dispatch(textarea, { key: "Escape" });
    dispatch(editable, { key: "Escape" });
    dispatch(editable, { key: "k", metaKey: true });

    expect(handlers.escape).toHaveBeenCalledTimes(2);
    expect(handlers.escape).toHaveBeenNthCalledWith(1, true);
    expect(handlers.escape).toHaveBeenNthCalledWith(2, true);
    expect(handlers.openSearch).not.toHaveBeenCalled();
  });

  it("does not suppress shortcuts when a non-text input is focused (AA52)", () => {
    const handlers = makeHandlers();
    mount(handlers);
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    const radio = document.createElement("input");
    radio.type = "radio";
    const button = document.createElement("button");
    document.body.append(checkbox, radio, button);

    dispatch(checkbox, { key: "j" });
    dispatch(checkbox, { key: "v" });
    dispatch(checkbox, { key: "k", metaKey: true });
    dispatch(radio, { key: "k" });
    dispatch(button, { key: "f" });
    dispatch(checkbox, { key: "Escape" });

    expect(handlers.nextHunk).toHaveBeenCalledTimes(1);
    expect(handlers.toggleViewed).toHaveBeenCalledTimes(1);
    expect(handlers.openSearch).toHaveBeenCalledTimes(1);
    expect(handlers.prevHunk).toHaveBeenCalledTimes(1);
    expect(handlers.toggleFocus).toHaveBeenCalledTimes(1);
    expect(handlers.escape).toHaveBeenCalledWith(false);
  });

  it("still suppresses shortcuts when a text input is focused", () => {
    const handlers = makeHandlers();
    mount(handlers);
    const text = document.createElement("input");
    text.type = "text";
    document.body.appendChild(text);

    dispatch(text, { key: "j" });
    dispatch(text, { key: "v" });

    expect(handlers.nextHunk).not.toHaveBeenCalled();
    expect(handlers.toggleViewed).not.toHaveBeenCalled();
  });

  it("still handles Esc, Cmd/Ctrl+K and letter keys outside editable elements", () => {
    const handlers = makeHandlers();
    mount(handlers);
    const div = document.createElement("div");
    document.body.appendChild(div);

    dispatch(div, { key: "Escape" });
    dispatch(div, { key: "k", metaKey: true });
    dispatch(div, { key: "j" });

    expect(handlers.escape).toHaveBeenCalledTimes(1);
    expect(handlers.escape).toHaveBeenCalledWith(false);
    expect(handlers.openSearch).toHaveBeenCalledTimes(1);
    expect(handlers.nextHunk).toHaveBeenCalledTimes(1);
  });
});

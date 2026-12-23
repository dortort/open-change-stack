import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EscapeLayerProvider, useCloseTopEscapeLayer, useEscapeLayer } from "../src/ui/components/escape-layer.tsx";

let closeTop: (() => boolean) | null = null;

function Consumer(): null {
  closeTop = useCloseTopEscapeLayer();
  return null;
}

function Layer({ open, onClose }: { open: boolean; onClose: () => void }): null {
  useEscapeLayer(open, onClose);
  return null;
}

let root: Root | null = null;
let container: HTMLElement | null = null;

function render(aOpen: boolean, bOpen: boolean, closeA: () => void, closeB: () => void): void {
  act(() => {
    root?.render(
      createElement(
        EscapeLayerProvider,
        null,
        createElement(Consumer, null),
        createElement(Layer, { open: aOpen, onClose: closeA }),
        createElement(Layer, { open: bOpen, onClose: closeB }),
      ),
    );
  });
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  closeTop = null;
});

describe("EscapeLayer registry", () => {
  it("closes the most-recently-opened layer first, then falls through when empty", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const closeA = vi.fn();
    const closeB = vi.fn();

    render(true, true, closeA, closeB);
    // top of the stack is B (registered last)
    expect(closeTop?.()).toBe(true);
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(closeA).not.toHaveBeenCalled();

    // B closed → it unregisters; next closeTop reaches A
    render(true, false, closeA, closeB);
    expect(closeTop?.()).toBe(true);
    expect(closeA).toHaveBeenCalledTimes(1);

    // both closed → nothing left to close
    render(false, false, closeA, closeB);
    expect(closeTop?.()).toBe(false);
  });

  it("returns false with no provider", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(createElement(Consumer, null));
    });
    expect(closeTop?.()).toBe(false);
  });
});

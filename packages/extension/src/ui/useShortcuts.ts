import { useEffect } from "react";

export interface ShortcutHandlers {
  nextHunk: () => void;
  prevHunk: () => void;
  nextLayer: () => void;
  prevLayer: () => void;
  nextItem: () => void;
  prevItem: () => void;
  toggleViewed: () => void;
  openComposer: () => void;
  openSearch: () => void;
  toggleFocus: () => void;
  escape: (fromEditable: boolean) => boolean;
}

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
  "range",
  "color",
  "image",
]);

function isEditable(target: EventTarget | undefined): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !NON_TEXT_INPUT_TYPES.has((target as HTMLInputElement).type);
  return false;
}

export function useShortcuts(handlers: ShortcutHandlers, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const handle = (fn: () => void): void => {
        event.preventDefault();
        event.stopPropagation();
        fn();
      };

      // Esc reaches the handler even from an editable element so it can close an open overlay (AA31)
      if (event.key === "Escape") {
        if (handlers.escape(isEditable(event.composedPath()[0]))) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }

      if (isEditable(event.composedPath()[0])) return;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        handle(handlers.openSearch);
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;

      switch (event.key) {
        case "J":
          if (event.shiftKey) handle(handlers.nextItem);
          break;
        case "K":
          if (event.shiftKey) handle(handlers.prevItem);
          break;
        case "j":
          handle(handlers.nextHunk);
          break;
        case "k":
          handle(handlers.prevHunk);
          break;
        case "[":
          handle(handlers.prevLayer);
          break;
        case "]":
          handle(handlers.nextLayer);
          break;
        case "v":
          handle(handlers.toggleViewed);
          break;
        case "c":
          handle(handlers.openComposer);
          break;
        case "f":
          handle(handlers.toggleFocus);
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [handlers, enabled]);
}

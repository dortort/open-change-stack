import { useCallback, useEffect, useRef, useState } from "react";
import { DIFF_UI_KEY, type StoredDiffUi } from "../../shared/storage-keys.ts";

export type DiffMode = "unified" | "split";

const NARROW_QUERY = "(max-width: 899px)";

export interface DiffModeState {
  mode: DiffMode;
  effectiveMode: DiffMode;
  narrow: boolean;
  setMode: (mode: DiffMode) => void;
}

function readNarrow(): boolean {
  if (typeof matchMedia !== "function") return false;
  try {
    return matchMedia(NARROW_QUERY).matches;
  } catch {
    return false;
  }
}

export function useDiffMode(): DiffModeState {
  const [mode, setStoredMode] = useState<DiffMode>("unified");
  const [narrow, setNarrow] = useState<boolean>(readNarrow);
  const userSetRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const record = await chrome.storage.local.get(DIFF_UI_KEY);
        const stored = record[DIFF_UI_KEY] as StoredDiffUi | undefined;
        if (!cancelled && !userSetRef.current && (stored?.mode === "split" || stored?.mode === "unified")) {
          setStoredMode(stored.mode);
        }
      } catch {
        // storage unavailable; keep the default
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    let mql: MediaQueryList;
    try {
      mql = matchMedia(NARROW_QUERY);
    } catch {
      return;
    }
    const onChange = (): void => setNarrow(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  const setMode = useCallback((next: DiffMode): void => {
    userSetRef.current = true;
    setStoredMode(next);
    try {
      const result = chrome.storage.local.set({ [DIFF_UI_KEY]: { mode: next } satisfies StoredDiffUi });
      if (result && typeof (result as Promise<void>).catch === "function") {
        (result as Promise<void>).catch(() => {});
      }
    } catch {
      // storage unavailable; the in-memory choice still applies
    }
  }, []);

  return { mode, narrow, effectiveMode: narrow ? "unified" : mode, setMode };
}

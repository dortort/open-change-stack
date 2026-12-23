export function isLayerViewed(hunkIds: readonly string[], viewed: ReadonlySet<string>): boolean {
  return hunkIds.length > 0 && hunkIds.every((id) => viewed.has(id));
}

export function pruneViewed(ids: readonly string[], validIds: ReadonlySet<string>): string[] {
  return [...new Set(ids)].filter((id) => validIds.has(id));
}

export async function readViewed(key: string): Promise<string[]> {
  for (const area of [chrome.storage.sync, chrome.storage.local]) {
    try {
      const record = await area.get(key);
      const value = record[key];
      if (Array.isArray(value)) return value as string[];
    } catch {
      // fall through to the next area
    }
  }
  return [];
}

export async function writeViewed(key: string, ids: readonly string[], validIds: ReadonlySet<string>): Promise<void> {
  const pruned = pruneViewed(ids, validIds);
  try {
    await chrome.storage.sync.set({ [key]: pruned });
    return;
  } catch {
    // sync unavailable (quota or disabled); fall back to local
  }
  try {
    await chrome.storage.local.set({ [key]: pruned });
  } catch {
    // give up silently; viewed state is best-effort
  }
}

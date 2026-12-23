export function isLayerViewed(hunkIds: readonly string[], viewed: ReadonlySet<string>): boolean {
  return hunkIds.length > 0 && hunkIds.every((id) => viewed.has(id));
}

export function pruneViewed(ids: readonly string[], validIds: ReadonlySet<string>): string[] {
  return [...new Set(ids)].filter((id) => validIds.has(id));
}

export async function readViewed(key: string): Promise<string[]> {
  // local only holds a value when the latest write fell back from sync, so it is the newest copy.
  try {
    const record = await chrome.storage.local.get(key);
    const value = record[key];
    if (Array.isArray(value)) return value as string[];
  } catch {
    // local unavailable; fall through to sync
  }
  try {
    const record = await chrome.storage.sync.get(key);
    const value = record[key];
    if (Array.isArray(value)) return value as string[];
  } catch {
    // sync unavailable too
  }
  return [];
}

async function removeQuietly(area: chrome.storage.StorageArea, key: string): Promise<void> {
  try {
    await area.remove(key);
  } catch {
    // best-effort cleanup of the now-stale copy
  }
}

export async function writeViewed(key: string, ids: readonly string[], validIds: ReadonlySet<string>): Promise<void> {
  const pruned = pruneViewed(ids, validIds);
  try {
    await chrome.storage.sync.set({ [key]: pruned });
    // sync is now authoritative; drop any stale local fallback so reads prefer sync
    await removeQuietly(chrome.storage.local, key);
    return;
  } catch {
    // sync unavailable (quota or disabled); fall back to local
  }
  try {
    await chrome.storage.local.set({ [key]: pruned });
    // the local copy is now the newest; drop the stale sync copy so it cannot win a read
    await removeQuietly(chrome.storage.sync, key);
  } catch {
    // give up silently; viewed state is best-effort
  }
}

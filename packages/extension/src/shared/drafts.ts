import type { Draft } from "./storage-keys.ts";

export async function readDrafts(key: string): Promise<Draft[]> {
  try {
    const record = await chrome.storage.local.get(key);
    const value = record[key];
    if (Array.isArray(value)) return value as Draft[];
  } catch {
    // storage unavailable
  }
  return [];
}

export async function writeDrafts(key: string, drafts: Draft[]): Promise<void> {
  await chrome.storage.local.set({ [key]: drafts });
}

export async function clearDrafts(key: string): Promise<void> {
  await chrome.storage.local.remove(key);
}

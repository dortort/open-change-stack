import {
  type ChangeStackArtifactV1,
  CLIENT_REMAINING_LAYER_ID,
  type DiffManifest,
  type Layer,
  type LayerHunkRef,
  type ParsedHunk,
} from "@open-changestack/schema";
import type { ReviewThread } from "./rpc.ts";

export interface HydratedRef {
  ref: LayerHunkRef;
  live: ParsedHunk | null;
}

export interface HydratedLayer {
  layer: Layer;
  refs: HydratedRef[];
}

export interface HydrationResult {
  layers: HydratedLayer[];
  remaining: ParsedHunk[];
  staleIds: string[];
}

export function hydrate(artifact: ChangeStackArtifactV1, live: DiffManifest): HydrationResult {
  const referenced = new Set<string>();
  const layers: HydratedLayer[] = artifact.layers.map((layer) => ({
    layer,
    refs: layer.hunks.map((ref) => {
      referenced.add(ref.hunk_id);
      return { ref, live: live.get(ref.hunk_id) ?? null };
    }),
  }));

  const remaining: ParsedHunk[] = [];
  for (const hunk of live.values()) {
    if (!referenced.has(hunk.id)) remaining.push(hunk);
  }

  const stale = new Set<string>();
  for (const id of referenced) {
    if (!live.has(id)) stale.add(id);
  }
  const staleIds = [...stale].sort();

  return { layers, remaining, staleIds };
}

export interface MappedThread {
  thread: ReviewThread;
  layerId: string | null;
  hunkId: string | null;
}

export function hunkContains(hunk: ParsedHunk, side: "LEFT" | "RIGHT", line: number): boolean {
  if (side === "RIGHT") {
    const start = hunk.coords.newStart;
    const end = start + hunk.coords.newLines - 1;
    return hunk.coords.newLines > 0 && line >= start && line <= end;
  }
  const start = hunk.coords.oldStart;
  const end = start + hunk.coords.oldLines - 1;
  return hunk.coords.oldLines > 0 && line >= start && line <= end;
}

export function mapThreads(threads: ReviewThread[], h: HydrationResult, live: DiffManifest): MappedThread[] {
  return threads.map((thread) => {
    if (thread.line === null || thread.isOutdated) {
      return { thread, layerId: null, hunkId: null };
    }
    let found: ParsedHunk | null = null;
    for (const hunk of live.values()) {
      if (hunk.path === thread.path && hunkContains(hunk, thread.diffSide, thread.line)) {
        found = hunk;
        break;
      }
    }
    if (found === null) {
      return { thread, layerId: null, hunkId: null };
    }
    const owner = h.layers.find((hl) => hl.refs.some((r) => r.ref.hunk_id === found.id));
    const layerId = owner ? owner.layer.id : CLIENT_REMAINING_LAYER_ID;
    return { thread, layerId, hunkId: found.id };
  });
}

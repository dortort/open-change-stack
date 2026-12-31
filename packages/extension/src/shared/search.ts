import type { ChangeStackArtifactV1 } from "@open-changestack/schema";
import { CLIENT_REMAINING_LAYER_ID } from "@open-changestack/schema";
import MiniSearch from "minisearch";
import type { HydrationResult } from "./hydrate.ts";

export type SearchKind = "layer" | "finding" | "file";

export interface SearchDoc {
  id: string;
  kind: SearchKind;
  title: string;
  text: string;
  layerId: string;
  hunkId?: string;
}

export function buildSearchDocs(artifact: ChangeStackArtifactV1, hydration: HydrationResult): SearchDoc[] {
  const docs: SearchDoc[] = [];
  const fileOrder: string[] = [];
  const fileAgg = new Map<string, { layerId: string; hunkId: string; notes: string[] }>();

  const addFile = (path: string, layerId: string, hunkId: string, note: string | null): void => {
    let agg = fileAgg.get(path);
    if (!agg) {
      agg = { layerId, hunkId, notes: [] };
      fileAgg.set(path, agg);
      fileOrder.push(path);
    }
    if (note) agg.notes.push(note);
  };

  for (const { layer, refs } of hydration.layers) {
    docs.push({
      id: `layer:${layer.id}`,
      kind: "layer",
      title: layer.title,
      text: layer.rationale,
      layerId: layer.id,
    });
    for (const { ref } of refs) addFile(ref.file, layer.id, ref.hunk_id, ref.note ?? null);
  }

  for (const hunk of hydration.remaining) {
    addFile(hunk.path, CLIENT_REMAINING_LAYER_ID, hunk.id, null);
  }

  for (const path of fileOrder) {
    const agg = fileAgg.get(path) as { layerId: string; hunkId: string; notes: string[] };
    docs.push({
      id: `file:${path}`,
      kind: "file",
      title: path,
      text: [path, ...agg.notes].join(" "),
      layerId: agg.layerId,
      hunkId: agg.hunkId,
    });
  }

  for (const finding of artifact.findings) {
    docs.push({
      id: `finding:${finding.id}`,
      kind: "finding",
      title: finding.title,
      text: finding.explanation,
      layerId: finding.layer_id,
    });
  }

  return docs;
}

export function createSearchIndex(docs: SearchDoc[]): MiniSearch<SearchDoc> {
  const index = new MiniSearch<SearchDoc>({
    fields: ["title", "text"],
    storeFields: ["id", "kind", "title", "text", "layerId", "hunkId"],
    idField: "id",
  });
  index.addAll(docs);
  return index;
}

export function searchDocs(index: MiniSearch<SearchDoc>, query: string): SearchDoc[] {
  if (query.trim() === "") return [];
  return index.search(query, { prefix: true, fuzzy: 0.2, boost: { title: 2 } }) as unknown as SearchDoc[];
}

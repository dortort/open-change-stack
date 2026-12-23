export interface HunkCoords {
  path: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
}

export async function computeHunkId(c: HunkCoords): Promise<string> {
  const canonical = `${c.path}:${c.oldStart},${c.oldLines}->${c.newStart},${c.newLines}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `h_${hex.slice(0, 12)}`;
}

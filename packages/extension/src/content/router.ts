export type Route =
  | { view: "overview"; sha: string | null }
  | { view: "layer"; layerId: string; sha: string | null; hunk: string | null };

const SHA_RE = /^[0-9a-f]{7,40}$/;
const HUNK_RE = /^h_[0-9a-f]{12}$/;

export function parseRoute(hash: string): Route | null {
  let h = hash.startsWith("#") ? hash.slice(1) : hash;
  if (h !== "changestack" && !h.startsWith("changestack/") && !h.startsWith("changestack?")) {
    return null;
  }
  h = h.slice("changestack".length);
  let pathPart = h;
  let queryPart = "";
  const qIdx = h.indexOf("?");
  if (qIdx >= 0) {
    pathPart = h.slice(0, qIdx);
    queryPart = h.slice(qIdx + 1);
  }
  const params = new URLSearchParams(queryPart);
  const shaRaw = params.get("sha");
  const shaLower = shaRaw === null ? null : shaRaw.toLowerCase();
  const sha = shaLower !== null && SHA_RE.test(shaLower) ? shaLower : null;
  const hunkRaw = params.get("hunk");
  const hunkLower = hunkRaw === null ? null : hunkRaw.toLowerCase();
  const hunk = hunkLower !== null && HUNK_RE.test(hunkLower) ? hunkLower : null;

  if (pathPart.startsWith("/layer/")) {
    const enc = pathPart.slice("/layer/".length);
    if (enc.length > 0) {
      let layerId = enc;
      try {
        layerId = decodeURIComponent(enc);
      } catch {
        layerId = enc;
      }
      return { view: "layer", layerId, sha, hunk };
    }
  }
  return { view: "overview", sha };
}

export function formatRoute(r: Route): string {
  if (r.view === "overview") {
    return r.sha ? `#changestack/overview?sha=${r.sha.toLowerCase()}` : "#changestack/overview";
  }
  let out = `#changestack/layer/${encodeURIComponent(r.layerId)}`;
  const qs: string[] = [];
  if (r.sha) qs.push(`sha=${r.sha.toLowerCase()}`);
  if (r.hunk) qs.push(`hunk=${r.hunk.toLowerCase()}`);
  if (qs.length > 0) out += `?${qs.join("&")}`;
  return out;
}

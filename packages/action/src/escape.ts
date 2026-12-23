export function escapeInline(s: string): string {
  let r = s.replace(/[\r\n\t]/g, " ");
  r = r.replaceAll("\\", "\\\\");
  r = r.replaceAll("&", "&amp;");
  r = r.replaceAll("<", "&lt;");
  r = r.replaceAll(">", "&gt;");
  r = r.replaceAll("@", "@&#8203;");
  r = r.replaceAll("`", "\\`");
  r = r.replaceAll("[", "\\[");
  r = r.replaceAll("]", "\\]");
  r = r.replaceAll("!", "\\!");
  r = r.replaceAll("://", ":/&#8203;/");
  r = r.replaceAll("*", "\\*");
  r = r.replaceAll("_", "\\_");
  r = r.replaceAll("~", "\\~");
  return r;
}

export function escapeTableCell(s: string): string {
  return escapeInline(s).replaceAll("|", "\\|");
}

const LEADING_BLOCK_MARKER = /^(#|-|\+|=|\d+[.)])/;

export function escapeBlock(s: string): string {
  const lines = s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((raw) => {
      let line = raw.replace(/^\s+/, "");
      line = escapeInline(line);
      line = line.replaceAll("|", "\\|");
      if (LEADING_BLOCK_MARKER.test(line)) line = `\\${line}`;
      return line;
    });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

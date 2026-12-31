export interface CodeSpanToken {
  type: "text" | "code";
  value: string;
}

const MAX_SPAN_LEN = 200;

export function tokenizeCodeSpans(input: string): CodeSpanToken[] {
  const tokens: CodeSpanToken[] = [];
  const n = input.length;
  let text = "";
  const flush = (): void => {
    if (text.length > 0) {
      tokens.push({ type: "text", value: text });
      text = "";
    }
  };
  let i = 0;
  while (i < n) {
    if (input[i] === "`" && input[i - 1] !== "`") {
      const start = i + 1;
      let j = start;
      while (j < n && input[j] !== "`" && input[j] !== "\n" && input[j] !== "\r") j++;
      const len = j - start;
      if (j < n && input[j] === "`" && len >= 1 && len <= MAX_SPAN_LEN && input[j + 1] !== "`") {
        flush();
        tokens.push({ type: "code", value: input.slice(start, j) });
        i = j + 1;
        continue;
      }
    }
    text += input[i];
    i++;
  }
  flush();
  return tokens;
}

function escapeInlineText(s: string): string {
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

const collapseTabs = (c: string): string => c.replaceAll("\t", " ");
const escapeCodeCell = (c: string): string => collapseTabs(c).replaceAll("|", "\\|");

function renderWithSpans(s: string, escapePlain: (t: string) => string, escapeCode: (c: string) => string): string {
  return tokenizeCodeSpans(s)
    .map((tok) => (tok.type === "code" ? `\`${escapeCode(tok.value)}\`` : escapePlain(tok.value)))
    .join("");
}

export function escapeInline(s: string): string {
  return renderWithSpans(s, escapeInlineText, collapseTabs);
}

export function escapeTableCell(s: string): string {
  return renderWithSpans(s, (t) => escapeInlineText(t).replaceAll("|", "\\|"), escapeCodeCell);
}

const LEADING_BLOCK_MARKER = /^(#|-|\+|=|\d+[.)])/;

export function escapeLeadingBlockMarker(line: string): string {
  return LEADING_BLOCK_MARKER.test(line) ? `\\${line}` : line;
}

export function escapeBlock(s: string): string {
  const lines = s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((raw) => {
      const stripped = raw.replace(/^\s+/, "");
      const line = renderWithSpans(stripped, (t) => escapeInlineText(t).replaceAll("|", "\\|"), collapseTabs);
      return escapeLeadingBlockMarker(line);
    });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

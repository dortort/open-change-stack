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

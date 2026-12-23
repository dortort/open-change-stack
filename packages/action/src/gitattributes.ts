import picomatch from "picomatch";

interface AttributeRule {
  value: boolean;
  isMatch: (path: string) => boolean;
}

function basename(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? path : path.slice(idx + 1);
}

function linguistValue(token: string): boolean | null {
  if (token === "linguist-generated" || token === "linguist-generated=true") return true;
  if (token === "-linguist-generated" || token === "linguist-generated=false") return false;
  return null;
}

export function linguistGeneratedMatcher(gitattributes: string | null): (path: string) => boolean {
  const rules: AttributeRule[] = [];
  if (gitattributes !== null) {
    for (const rawLine of gitattributes.split("\n")) {
      const line = rawLine.trim();
      if (line === "" || line.startsWith("#")) continue;
      const tokens = line.split(/\s+/);
      const pattern = tokens[0];
      if (pattern === undefined || pattern === "") continue;

      let value: boolean | null = null;
      for (const token of tokens.slice(1)) {
        const v = linguistValue(token);
        if (v !== null) value = v;
      }
      if (value === null) continue;

      if (pattern.includes("/")) {
        const anchored = pattern.replace(/^\//, "");
        const matcher = picomatch(anchored, { dot: true });
        rules.push({ value, isMatch: (path) => matcher(path) });
      } else {
        const matcher = picomatch(pattern, { dot: true });
        rules.push({ value, isMatch: (path) => matcher(basename(path)) });
      }
    }
  }

  return (path: string): boolean => {
    let result = false;
    for (const rule of rules) {
      if (rule.isMatch(path)) result = rule.value;
    }
    return result;
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeLargeDiff(o: { files: number; hunksPerFile: number; linesPerHunk: number; seed: number }): string {
  const rng = mulberry32(o.seed);
  const parts: string[] = [];
  for (let i = 0; i < o.files; i++) {
    const path = `src/gen/f${i}.ts`;
    parts.push(`diff --git a/${path} b/${path}`);
    parts.push("index 1111111..2222222 100644");
    parts.push(`--- a/${path}`);
    parts.push(`+++ b/${path}`);
    for (let j = 0; j < o.hunksPerFile; j++) {
      const start = j * (o.linesPerHunk + 8) + 1;
      parts.push(`@@ -${start},0 +${start},${o.linesPerHunk} @@`);
      for (let k = 0; k < o.linesPerHunk; k++) {
        const name = Math.floor(rng() * 0xffffffff).toString(36);
        const value = Math.floor(rng() * 100000);
        parts.push(`+export const id_${name}_${i}_${j}_${k} = ${value};`);
      }
    }
  }
  return `${parts.join("\n")}\n`;
}

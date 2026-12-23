import { cp, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import commonjs from "@rollup/plugin-commonjs";
import json from "@rollup/plugin-json";
import nodeResolve from "@rollup/plugin-node-resolve";
import esbuild from "rollup-plugin-esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const grammarsSrc = join(here, "..", "analyzer", "grammars");
const distDir = join(here, "dist");

function copyGrammars() {
  return {
    name: "copy-grammars",
    async writeBundle() {
      const dest = join(distDir, "grammars");
      await mkdir(dest, { recursive: true });
      await cp(grammarsSrc, dest, { recursive: true });
    },
  };
}

export default {
  input: join(here, "src", "main.ts"),
  output: {
    dir: distDir,
    format: "es",
    entryFileNames: "index.mjs",
    chunkFileNames: "chunks/[name]-[hash].mjs",
    banner: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  external: [/^node:/],
  plugins: [
    nodeResolve({ preferBuiltins: true, exportConditions: ["node", "import", "default"] }),
    commonjs(),
    json(),
    esbuild({ target: "node24" }),
    copyGrammars(),
  ],
};

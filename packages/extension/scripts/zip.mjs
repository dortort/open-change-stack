import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(packageDir, "manifest.json"), "utf8"));
const distDir = join(packageDir, "dist");
const outName = `open-change-stack-extension-v${manifest.version}.zip`;
const outPath = join(process.cwd(), outName);

rmSync(outPath, { force: true });
execFileSync("zip", ["-r", "-q", outPath, "."], { cwd: distDir, stdio: "inherit" });
process.stdout.write(`${outPath}\n`);

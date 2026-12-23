import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import * as esbuild from "esbuild";
import {
  type ChangeStackArtifactV1,
  ChangeStackArtifactV1Schema,
  computeHunkId,
  decodeArtifact,
  encodeArtifact,
  type HunkCoords,
  parseUnifiedDiff,
} from "../src/index.ts";

declare global {
  interface Window {
    OCS: typeof import("../src/index.ts");
  }
}

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "..", "..", "test-support", "fixtures");

const GOLDEN: HunkCoords[] = [
  { path: "src/limiter/store.ts", oldStart: 72, oldLines: 18, newStart: 72, newLines: 31 },
  { path: "src/limiter/store.ts", oldStart: 0, oldLines: 0, newStart: 1, newLines: 12 },
  { path: "docs/café menu.md", oldStart: 3, oldLines: 1, newStart: 3, newLines: 2 },
];

let bundle = "";
let diffText = "";
let goldenIds: string[] = [];
let gatewayIds: string[] = [];
let parsedSample: ChangeStackArtifactV1;
let nodeEncoded = "";

test.beforeAll(async () => {
  const built = await esbuild.build({
    entryPoints: [join(here, "..", "src", "index.ts")],
    bundle: true,
    format: "iife",
    globalName: "OCS",
    platform: "browser",
    write: false,
  });
  bundle = built.outputFiles[0]?.text ?? "";

  goldenIds = await Promise.all(GOLDEN.map((c) => computeHunkId(c)));
  diffText = readFileSync(join(fixtures, "gateway.diff"), "utf8");
  const parsed = await parseUnifiedDiff(diffText);
  gatewayIds = [...parsed.manifest.keys()];
  parsedSample = ChangeStackArtifactV1Schema.parse(
    JSON.parse(readFileSync(join(fixtures, "sample.artifact.json"), "utf8")),
  );
  nodeEncoded = (await encodeArtifact(parsedSample)).data;
});

test("T1 hunk ids and codec agree between Node and Chromium", async ({ page }) => {
  await page.route("https://parity.test/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><html><body></body></html>" }),
  );
  await page.goto("https://parity.test/");
  await page.addScriptTag({ content: bundle });

  const browserGolden = await page.evaluate(
    (coords) => Promise.all(coords.map((c) => window.OCS.computeHunkId(c))),
    GOLDEN,
  );
  expect(browserGolden).toEqual(goldenIds);

  const browserGateway = await page.evaluate(async (text) => {
    const parsed = await window.OCS.parseUnifiedDiff(text);
    return [...parsed.manifest.keys()];
  }, diffText);
  expect(browserGateway).toEqual(gatewayIds);

  const decodedInBrowser = await page.evaluate((data) => window.OCS.decodeArtifact(data), nodeEncoded);
  expect(decodedInBrowser).toEqual(parsedSample);

  const encodedInBrowser = await page.evaluate(
    async (artifact) => (await window.OCS.encodeArtifact(artifact)).data,
    parsedSample,
  );
  const decodedInNode = await decodeArtifact(encodedInBrowser);
  expect(decodedInNode).toEqual(parsedSample);
});

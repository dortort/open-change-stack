import { encodeArtifact } from "@open-changestack/schema";
import { expect, HEAD_SHA, PR_URL, pageWithRefEnvelope, routeGitHub, sampleArtifact, test } from "./support.ts";

test("a git-ref payload that fails once shows Retry, and a click loads the workspace", async ({ context }) => {
  const artifact = sampleArtifact();
  const enc = await encodeArtifact(artifact);
  await routeGitHub(context, {
    prPageHtml: pageWithRefEnvelope(artifact, "blobsha123"),
    blobContent: enc.data,
    blobFailuresBeforeSuccess: 1,
  });

  const page = await context.newPage();
  await page.goto(`${PR_URL}#changestack/overview?sha=${HEAD_SHA}`);

  const retry = page.locator('[data-testid="ocs-retry"]');
  await expect(retry).toBeVisible();
  await expect(page.locator('[data-testid="ocs-overview"]')).toHaveCount(0);

  await retry.click();

  await expect(page.locator('[data-testid="ocs-overview"]')).toBeVisible();
  await expect(retry).toHaveCount(0);
});

import { expect, HEAD_SHA, PR_NODE_ID, PR_URL, routeGitHub, test } from "./support.ts";

interface SubmittedThread {
  path: string;
  body: string;
  line: number;
  side: "LEFT" | "RIGHT";
  startLine?: number;
  startSide?: "LEFT" | "RIGHT";
}

async function nativeDom(page: import("@playwright/test").Page): Promise<string> {
  return page.evaluate(() => {
    const clone = document.body.cloneNode(true) as HTMLElement;
    for (const el of clone.querySelectorAll("[data-ocs-tab], #ocs-root")) el.remove();
    return clone.innerHTML;
  });
}

const FINDING_TITLE = "Burst allowance is never replenished per window";
const FINDING_EXPLANATION =
  "consumeToken compares the running count against maxRequests plus burst but never resets the counter per window, so a client can sustain the elevated rate indefinitely rather than only bursting briefly.";

test("T4 + I4: sign in, queue a suggestion, submit atomically, native DOM untouched", async ({
  context,
  serviceWorker,
}) => {
  const graphqlCalls: Array<{ op: string; variables: Record<string, unknown>; token: string | null }> = [];
  await routeGitHub(context, {
    onGraphql: (op, variables, token) => graphqlCalls.push({ op, variables, token }),
  });

  // simulate a configured OAuth client id (release builds embed one; test builds do not)
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({ config: { clientId: "Iv1.e2eclientid", scope: "repo" } }),
  );

  const page = await context.newPage();
  // snapshot the served page as the browser built it, before the extension injects at document_idle
  await page.addInitScript(() => {
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        (window as unknown as { __ocsBaseline: string }).__ocsBaseline = document.body.innerHTML;
      },
      { once: true },
    );
  });
  await page.goto(PR_URL);
  await expect(page.locator("a[data-ocs-tab]")).toHaveCount(1);
  const baseline = await page.evaluate(() => (window as unknown as { __ocsBaseline: string }).__ocsBaseline);
  expect(baseline).toBeTruthy();

  // open the workspace on the layer that carries a finding
  await page.goto(`${PR_URL}#changestack/layer/layer-core?sha=${HEAD_SHA}`);
  await expect(page.locator(`[data-testid="ocs-finding-finding-burst"]`)).toBeVisible();
  // signed out: submit disabled, sign-in offered in the header
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeDisabled();
  await expect(page.locator('[data-testid="ocs-signin"]').first()).toBeVisible();

  // Device Flow
  await page.getByText("Sign in with GitHub").click();
  await expect(page.locator('[data-testid="ocs-user-code"]')).toHaveText("WDJB-MJHT");
  await page.locator('[data-testid="ocs-copy-code"]').click();
  await expect(page.locator('[data-testid="ocs-copy-code"]')).toHaveText("Copied");
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toBe("WDJB-MJHT");

  // poll completes to signed-in and the workspace reloads
  await expect(page.getByText("Signed in as octocat")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-testid="ocs-finding-finding-burst"]')).toBeVisible();

  // still disabled with zero drafts
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeDisabled();

  // queue the finding as a suggestion draft (no suggestion fence: the finding has no suggestion_code)
  await page.locator(`[data-testid="ocs-queue-finding-burst"]`).click();
  await expect(page.locator('[data-testid="ocs-draft-count"]')).toHaveText("Drafts: 1");

  // add a second draft through the composer that carries a real suggestion fence
  let composerSide: "LEFT" | "RIGHT" | null = null;
  let composerPath = "";
  let composerLine = 0;
  for (const hunkId of ["h_e3c6f286966c", "h_7e49996fa0d9"]) {
    await page.locator(`[data-testid="ocs-hunk-${hunkId}"]`).getByText("Comment").click();
    const header = await page.locator('[data-testid="ocs-composer"] strong').first().textContent();
    const m = /Comment on (.+?) \((LEFT|RIGHT) (\d+)/.exec(header ?? "");
    if (m?.[2] === "RIGHT") {
      composerSide = "RIGHT";
      composerPath = m[1] ?? "";
      composerLine = Number(m[3]);
      break;
    }
    await page.locator('[data-testid="ocs-composer"]').getByText("Cancel").click();
  }
  expect(composerSide).toBe("RIGHT");

  await page.locator('[data-testid="ocs-composer-body"]').fill("needs a guard here");
  await page.locator('[data-testid="ocs-composer-suggestion"]').fill("if (x) return;");
  await page.locator('[data-testid="ocs-composer-add"]').click();
  await expect(page.locator('[data-testid="ocs-draft-count"]')).toHaveText("Drafts: 2");
  await expect(page.locator('[data-testid="ocs-submit"]')).toBeEnabled();

  const domOpen = await nativeDom(page);

  // submit the atomic review
  await page.locator(`[data-testid="ocs-submit"]`).click();
  await expect(page.locator('[data-testid="ocs-submit"]')).toHaveText("Submitted 2 thread(s)");
  await expect(page.locator('[data-testid="ocs-draft-count"]')).toHaveText("Drafts: 0");

  const submits = graphqlCalls.filter((c) => c.op === "SubmitChangeStackReview");
  expect(submits).toHaveLength(1);
  const call = submits[0];
  if (!call) throw new Error("no submit call");
  expect(call.token).toBe("gho_test_token");
  expect(call.variables.pullRequestId).toBe(PR_NODE_ID);
  expect(call.variables.commitOID).toBe(HEAD_SHA);
  expect(call.variables.event).toBe("COMMENT");

  const threads = call.variables.threads as SubmittedThread[];
  expect(threads).toHaveLength(2);

  const findingThread = threads.find((t) => t.path === "src/limiter/store.ts" && t.line === 10);
  expect(findingThread).toEqual({
    path: "src/limiter/store.ts",
    body: `${FINDING_TITLE}\n\n${FINDING_EXPLANATION}`,
    line: 10,
    side: "RIGHT",
  });

  const suggestionThread = threads.find((t) => t.body.includes("```suggestion"));
  expect(suggestionThread).toEqual({
    path: composerPath,
    body: "needs a guard here\n\n```suggestion\nif (x) return;\n```",
    line: composerLine,
    side: "RIGHT",
  });

  // exit and confirm the native DOM matches the pre-injection baseline across the lifecycle
  await page.keyboard.press("Escape");
  await expect(page.locator("#ocs-root")).toHaveCount(0);
  const domClosedAfter = await nativeDom(page);
  expect(domOpen).toBe(baseline);
  expect(domClosedAfter).toBe(baseline);
});

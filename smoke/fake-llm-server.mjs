import { writeFileSync } from "node:fs";
import { createFakeLlm } from "../packages/test-support/src/fake-llm.ts";

function build(req) {
  const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const system = messages.find((m) => m.role === "system")?.content ?? "";
  const user = messages.map((m) => (typeof m.content === "string" ? m.content : "")).join("\n");
  const registry = user.slice(user.indexOf("<hunk_registry>"), user.indexOf("</hunk_registry>"));
  const ids = [...new Set((registry || user).match(/h_[0-9a-f]{12}/g) ?? [])];
  const isMap = typeof system === "string" && system.includes("Summarize every hunk listed in");
  if (isMap) {
    return JSON.stringify({
      hunk_summaries: ids.map((id) => ({ hunk_id: id, summary: `Smoke summary for ${id}`, concern: "smoke" })),
      findings: [],
    });
  }
  return JSON.stringify({
    overview: {
      headline: "Smoke live-run change stack",
      narrative: "A throwaway change used to exercise the Action end to end against real GitHub.",
      risk_level: "low",
      affected_modules: ["smoke"],
      breaking_risks: [],
    },
    cohorts: [{ id: "cohort-smoke", order: 1, title: "Smoke", intent: "Throwaway smoke-test change." }],
    layers: [
      {
        id: "layer-smoke",
        cohort_id: "cohort-smoke",
        order: 1,
        title: "Smoke layer",
        rationale: "Covers every hunk in the scratch change.",
        risk: "low",
        diagram: null,
        hunks: ids.map((id) => ({ hunk_id: id, note: null, focus_lines: null })),
      },
    ],
    findings: [],
  });
}

const llm = createFakeLlm({ responses: Array.from({ length: 50 }, () => build) });
const server = await llm.listen();
writeFileSync(new URL("./.fake-llm-url", import.meta.url), server.url);
console.log(`fake llm listening at ${server.url}`);

function shutdown() {
  server.close().then(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

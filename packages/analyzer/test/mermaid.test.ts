import type { Diagram } from "@open-changestack/schema";
import { beforeAll, describe, expect, test } from "vitest";
import { createMermaidEvaluator, type MermaidEvaluator } from "../src/verifier/mermaid.ts";

let mermaid: MermaidEvaluator;

beforeAll(async () => {
  mermaid = await createMermaidEvaluator();
});

function diagram(type: Diagram["type"], text: string): Diagram {
  return { type, title: "D", mermaid: text, node_links: {} };
}

describe("mermaid evaluator: legitimate constructs are kept", () => {
  test("state diagram pseudo-states <<choice>>, <<fork>>, <<join>>", async () => {
    const text = [
      "stateDiagram-v2",
      "  state choose <<choice>>",
      "  state forkState <<fork>>",
      "  state joinState <<join>>",
      "  [*] --> choose",
      "  choose --> forkState",
      "  forkState --> joinState",
      "  joinState --> [*]",
    ].join("\n");
    expect(await mermaid.evaluate(diagram("state", text))).toBe(true);
  });

  test("a <br/> line break inside a flowchart label", async () => {
    const text = 'flowchart TD\n  A["first line<br/>second line"] --> B';
    expect(await mermaid.evaluate(diagram("flowchart", text))).toBe(true);
  });

  test("a <br> line break inside a flowchart label", async () => {
    const text = 'flowchart TD\n  A["first line<br>second line"] --> B';
    expect(await mermaid.evaluate(diagram("flowchart", text))).toBe(true);
  });
});

describe("mermaid evaluator: injection still fails closed", () => {
  const injections: Array<[string, string]> = [
    ["script tag", "flowchart TD\n  A[<script>alert(1)</script>] --> B"],
    ["img onerror", "flowchart TD\n  A[<img src=x onerror=alert(1)>] --> B"],
    ["closing html tag", "flowchart TD\n  A --> B\n  </div>"],
    ["iframe", "flowchart TD\n  A[<iframe src=evil>] --> B"],
    ["stereotype-like tag with attributes", "flowchart TD\n  A[<<img src=x>>] --> B"],
  ];
  for (const [name, text] of injections) {
    test(name, async () => {
      expect(await mermaid.evaluate(diagram("flowchart", text))).toBe(false);
    });
  }
});

describe("mermaid evaluator: sequence diagrams", () => {
  test("a realistic sequence diagram with alias, alt/else/end and activation passes", async () => {
    const text = [
      "sequenceDiagram",
      "  participant C as Client",
      "  participant S as Server",
      "  C->>S: request",
      "  activate S",
      "  alt accepted",
      "    S-->>C: 200 OK",
      "  else rejected",
      "    S-->>C: 500 error",
      "  end",
      "  deactivate S",
    ].join("\n");
    expect(await mermaid.evaluate(diagram("sequence", text))).toBe(true);
  });

  test('a message label containing "Map<string>" is nulled (HTML ban)', async () => {
    const text = "sequenceDiagram\n  A->>B: returns Map<string>";
    expect(await mermaid.evaluate(diagram("sequence", text))).toBe(false);
  });

  test("a sequence link directive line is nulled", async () => {
    const text = "sequenceDiagram\n  A->>B: x\n  link A: Docs @ https://x";
    expect(await mermaid.evaluate(diagram("sequence", text))).toBe(false);
  });

  test("an ER relationship whose entity is named LINK is kept (link ban is sequence-only)", async () => {
    const text = "erDiagram\n  LINK ||--o{ ITEM : owns";
    expect(await mermaid.evaluate(diagram("er", text))).toBe(true);
  });
});

describe("mermaid evaluator: a tag name inside << >> is not exempt", () => {
  const tags = ["script", "style", "iframe", "svg", "img", "object"];
  for (const tag of tags) {
    test(`<<${tag}>> in a flowchart label is nulled`, async () => {
      expect(await mermaid.evaluate(diagram("flowchart", `flowchart TD\n  A["<<${tag}>>"] --> B`))).toBe(false);
    });
    test(`<<${tag}>> in a state line is nulled`, async () => {
      expect(await mermaid.evaluate(diagram("state", `stateDiagram-v2\n  state s <<${tag}>>\n  [*] --> s`))).toBe(
        false,
      );
    });
  }
});

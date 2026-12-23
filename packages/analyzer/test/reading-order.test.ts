import { describe, expect, test } from "vitest";
import { kahnReadingOrder, pathCategory } from "../src/ast/reading-order.ts";

describe("pathCategory", () => {
  test("classifies by directory keyword", () => {
    expect(pathCategory("src/models/user.ts")).toBe(0);
    expect(pathCategory("db/migrations/001.sql")).toBe(0);
    expect(pathCategory("src/core/engine.ts")).toBe(1);
    expect(pathCategory("src/lib/util.ts")).toBe(1);
    expect(pathCategory("src/api/routes.ts")).toBe(2);
    expect(pathCategory("src/middleware/auth.ts")).toBe(2);
    expect(pathCategory("src/ui/App.tsx")).toBe(3);
    expect(pathCategory("src/components/Button.tsx")).toBe(3);
    expect(pathCategory("tests/rate.spec.ts")).toBe(4);
    expect(pathCategory("src/foo.test.ts")).toBe(4);
    expect(pathCategory("src/__tests__/foo.ts")).toBe(4);
    expect(pathCategory("src/limiter/store.ts")).toBe(5);
  });

  test("test paths win over other categories", () => {
    expect(pathCategory("src/api/__tests__/routes.ts")).toBe(4);
  });
});

describe("kahnReadingOrder", () => {
  test("imported files come before importers", () => {
    const order = kahnReadingOrder(
      ["src/api/handler.ts", "src/models/user.ts"],
      [["src/api/handler.ts", "src/models/user.ts"]],
    );
    expect(order).toEqual(["src/models/user.ts", "src/api/handler.ts"]);
  });

  test("ready-queue ties break by category then path", () => {
    const order = kahnReadingOrder(["src/ui/z.tsx", "src/models/a.ts", "src/core/b.ts"], []);
    expect(order).toEqual(["src/models/a.ts", "src/core/b.ts", "src/ui/z.tsx"]);
  });

  test("a cycle is broken by lowest in-degree then category/path", () => {
    const order = kahnReadingOrder(
      ["src/core/a.ts", "src/core/b.ts"],
      [
        ["src/core/a.ts", "src/core/b.ts"],
        ["src/core/b.ts", "src/core/a.ts"],
      ],
    );
    expect(order).toHaveLength(2);
    expect(new Set(order)).toEqual(new Set(["src/core/a.ts", "src/core/b.ts"]));
    expect(order[0]).toBe("src/core/a.ts");
  });

  test("chain orders deepest dependency first", () => {
    const order = kahnReadingOrder(
      ["a.ts", "b.ts", "c.ts"],
      [
        ["a.ts", "b.ts"],
        ["b.ts", "c.ts"],
      ],
    );
    expect(order).toEqual(["c.ts", "b.ts", "a.ts"]);
  });
});

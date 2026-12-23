import { classify } from "./classify.ts";

export function process(items, factor, threshold, skipped) {
  if (!Array.isArray(items)) {
    throw new Error("items must be an array");
  }
  console.log(`processing ${items.length} items`);
  const results = classify(items, factor, threshold, skipped);
  const total = results.reduce((sum, r) => sum + r.weight, 0);
  console.log(`kept ${results.length} of ${items.length} items`);
  return { results, total, skipped };
}

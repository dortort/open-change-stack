import { classify } from "./classify.ts";

export function process(items, factor, threshold, skipped) {
  return classify(items, factor, threshold, skipped);
}

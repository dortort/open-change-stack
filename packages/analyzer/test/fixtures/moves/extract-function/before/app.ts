export function process(items, factor, threshold, skipped) {
  if (!Array.isArray(items)) {
    throw new Error("items must be an array");
  }
  console.log(`processing ${items.length} items`);
  const results = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const weight = item.score * factor;
    if (weight > threshold) {
      results.push({ id: item.id, weight });
    } else {
      skipped.push(item.id);
    }
  }
  const total = results.reduce((sum, r) => sum + r.weight, 0);
  console.log(`kept ${results.length} of ${items.length} items`);
  return { results, total, skipped };
}

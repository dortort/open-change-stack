function extractedCompute(items, factor, threshold, skipped) {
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
  const total = results.reduce((acc, r) => acc + r.weight, 0);
  const average = total / Math.max(results.length, 1);
  return { results, total, average, skipped };
}

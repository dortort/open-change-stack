function summarize(entries, factor, threshold, skipped) {
  const results = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const weight = entry.score * factor;
    if (weight > threshold) {
      results.push({ id: entry.id, weight });
    } else {
      skipped.push(entry.id);
    }
  }
  const total = results.reduce((acc, r) => acc + r.weight, 0);
  const average = total / Math.max(results.length, 1);
  return { results, total, average, skipped };
}

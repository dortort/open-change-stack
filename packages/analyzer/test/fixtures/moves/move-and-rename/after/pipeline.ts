export function transform(entries, factor, threshold) {
  const output = [];
  for (let i = 0; i < entries.length; i++) {
    const row = entries[i];
    const weight = row.score * factor;
    if (weight > threshold) {
      output.push(row.id);
    }
  }
  return output;
}

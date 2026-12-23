export function transform(entries, factor, threshold) {
  const output = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const weight = entry.score * factor;
    if (weight > threshold) {
      output.push(entry.id);
    }
  }
  return output;
}

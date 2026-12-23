export function build(raw) {
  const parsed = parseInput(raw);
  const trimmed = trimWhitespace(parsed);
  const tokens = tokenize(trimmed);
  const filtered = dropComments(tokens);
  const grouped = groupByLine(filtered);
  const counted = countColumns(grouped);
  const scaled = scaleWeights(counted);
  const ranked = rankByWeight(scaled);
  const limited = takeTopItems(ranked);
  const labeled = attachLabels(limited);
  const encoded = encodePayload(labeled);
  const result = finalizeResult(encoded);
  return result;
}

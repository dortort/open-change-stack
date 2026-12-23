class Reducer:
        def compute(self, items, factor, threshold):
                results = []
                skipped = []
                for item in items:
                        weight = item.score * factor
                        if weight > threshold:
                                results.append((item.id, weight))
                        else:
                                skipped.append(item.id)
                total = sum(w for _, w in results)
                average = total / max(len(results), 1)
                return results, total, average, skipped

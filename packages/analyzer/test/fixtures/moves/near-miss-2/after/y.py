def summarize_report(dataset, window, limit):
    buckets = group_by(dataset.rows, window)
    headline = buckets[0].label if buckets else None
    trend = compute_trend(buckets, limit)
    dataset.headline = headline
    dataset.trend = trend
    dataset.generated = True
    return dataset

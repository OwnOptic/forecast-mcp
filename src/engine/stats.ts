/**
 * Summary statistics over a sample of simulation outcomes.
 */

export interface HistogramBucket {
  /** Inclusive lower edge of the bucket. */
  start: number;
  /** Exclusive upper edge of the bucket (inclusive for the final bucket). */
  end: number;
  /** Number of samples that fell into this bucket. */
  count: number;
}

export interface SummaryStats {
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  /** Percentiles keyed by the integer percentile (e.g. 50, 80, 90, 95). */
  percentiles: Record<string, number>;
  histogram: HistogramBucket[];
}

/** Arithmetic mean. */
export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/** Sample standard deviation (n-1 denominator). */
export function stdDev(values: number[], knownMean?: number): number {
  if (values.length < 2) return 0;
  const m = knownMean ?? mean(values);
  let acc = 0;
  for (const v of values) acc += (v - m) * (v - m);
  return Math.sqrt(acc / (values.length - 1));
}

/**
 * Percentile via linear interpolation on a sorted array.
 * `p` is expressed as a percentage in [0, 100].
 */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  const frac = rank - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

/** Bucket the samples into `bins` equal-width buckets across [min, max]. */
export function histogram(values: number[], bins = 20): HistogramBucket[] {
  if (values.length === 0) return [];
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (max === min) {
    return [{ start: min, end: max, count: values.length }];
  }
  const width = (max - min) / bins;
  const buckets: HistogramBucket[] = Array.from({ length: bins }, (_, i) => ({
    start: min + i * width,
    end: min + (i + 1) * width,
    count: 0,
  }));
  for (const v of values) {
    let idx = Math.floor((v - min) / width);
    if (idx >= bins) idx = bins - 1; // include the max in the final bucket
    if (idx < 0) idx = 0;
    buckets[idx].count += 1;
  }
  return buckets;
}

/**
 * Compute the full summary for a sample. The requested percentiles default to
 * the ones project forecasters care about most.
 */
export function summarize(
  values: number[],
  percentiles: number[] = [10, 50, 80, 90, 95],
  bins = 20
): SummaryStats {
  const sorted = [...values].sort((a, b) => a - b);
  const m = mean(values);
  const pct: Record<string, number> = {};
  for (const p of percentiles) {
    pct[String(p)] = percentile(sorted, p);
  }
  return {
    mean: m,
    stdDev: stdDev(values, m),
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    percentiles: pct,
    histogram: histogram(sorted, bins),
  };
}

/** Fraction of samples less than or equal to `target` (i.e. probability of meeting it). */
export function probabilityAtMost(values: number[], target: number): number {
  if (values.length === 0) return 0;
  let count = 0;
  for (const v of values) if (v <= target) count += 1;
  return count / values.length;
}

/**
 * Pearson correlation coefficient between two equal-length series.
 * Used by sensitivity analysis to rank how strongly each task's draws move the total.
 */
export function correlation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const mx = mean(xs);
  const my = mean(ys);
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    cov += dx * dy;
    vx += dx * dx;
    vy += dy * dy;
  }
  if (vx === 0 || vy === 0) return 0;
  return cov / Math.sqrt(vx * vy);
}

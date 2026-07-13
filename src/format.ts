/**
 * Human-readable text summaries. Every tool returns a compact text block
 * alongside its structured content so the forecast reads well in any client.
 */

import type { HistogramBucket, SummaryStats } from "./engine/stats.js";

const BLOCKS = ["", "▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

/** Round to a sensible number of significant figures for display. */
export function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return String(n);
  const abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e6 || abs < 1e-3)) return n.toExponential(2);
  return Number(n.toFixed(digits)).toString();
}

/** A single-line sparkline of the histogram counts. */
export function sparkline(buckets: HistogramBucket[]): string {
  if (buckets.length === 0) return "";
  const max = Math.max(...buckets.map((b) => b.count));
  if (max === 0) return "";
  return buckets
    .map((b) => {
      const level = Math.round((b.count / max) * (BLOCKS.length - 1));
      return BLOCKS[Math.max(0, level)];
    })
    .join("");
}

/** Percentile table as aligned text, e.g. "P50: 12.3  P80: 15.1". */
export function percentileTable(
  percentiles: Record<string, number>,
  unit: string
): string {
  return Object.entries(percentiles)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([p, v]) => `  P${p.padStart(2, " ")}: ${fmt(v)} ${unit}`)
    .join("\n");
}

/**
 * Format a full simulation summary (used by forecast_duration / forecast_cost).
 */
export function formatForecast(
  title: string,
  stats: SummaryStats,
  unit: string,
  opts: {
    iterations: number;
    distribution: string;
    seed: number;
    target?: number;
    probabilityWithinTarget?: number;
  }
): string {
  const lines: string[] = [];
  lines.push(title);
  lines.push(
    `${opts.iterations.toLocaleString("en-US")} simulations - ${opts.distribution} distribution - seed ${opts.seed}`
  );
  lines.push("");
  lines.push(`Mean: ${fmt(stats.mean)} ${unit}   Std dev: ${fmt(stats.stdDev)} ${unit}`);
  lines.push(`Range: ${fmt(stats.min)} to ${fmt(stats.max)} ${unit}`);
  lines.push("");
  lines.push("Percentiles (probability the total is at or below):");
  lines.push(percentileTable(stats.percentiles, unit));
  lines.push("");
  lines.push(`Distribution shape: ${sparkline(stats.histogram)}`);
  lines.push(`  (left = ${fmt(stats.min)} ${unit}, right = ${fmt(stats.max)} ${unit})`);
  if (opts.target !== undefined && opts.probabilityWithinTarget !== undefined) {
    lines.push("");
    const pct = (opts.probabilityWithinTarget * 100).toFixed(1);
    lines.push(
      `Probability of finishing within ${fmt(opts.target)} ${unit}: ${pct}%`
    );
  }
  return lines.join("\n");
}

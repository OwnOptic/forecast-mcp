/**
 * Core Monte Carlo simulation loop shared by the duration and cost forecasts.
 *
 * Each iteration draws one value per line item and sums them to a project
 * total. We keep the per-item draws so sensitivity analysis can measure how
 * strongly each item drives the total.
 */

import { mulberry32, DEFAULT_SEED } from "./prng.js";
import {
  sample,
  type DistributionName,
  type ThreePoint,
} from "./distributions.js";

export interface SimItem extends ThreePoint {
  name: string;
  /** Per-item override; falls back to the run-level default distribution. */
  distribution?: DistributionName;
}

export interface SimulateOptions {
  iterations: number;
  seed: number;
  /** Default distribution applied to items that do not specify their own. */
  distribution: DistributionName;
}

export interface SimulateResult {
  /** Project total for each iteration. */
  totals: number[];
  /** Per-item draws, indexed [itemIndex][iteration]. */
  perItem: number[][];
  itemNames: string[];
  iterations: number;
  seed: number;
}

/**
 * Run the simulation over a list of items. Uses a single seeded RNG stream so
 * the whole run is reproducible from the seed alone.
 */
export function simulate(
  items: SimItem[],
  options: SimulateOptions
): SimulateResult {
  const { iterations, seed, distribution } = options;
  const rng = mulberry32(seed ?? DEFAULT_SEED);
  const totals = new Array<number>(iterations);
  const perItem: number[][] = items.map(() => new Array<number>(iterations));

  for (let iter = 0; iter < iterations; iter++) {
    let total = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const dist = item.distribution ?? distribution;
      const draw = sample(rng, dist, item);
      perItem[i][iter] = draw;
      total += draw;
    }
    totals[iter] = total;
  }

  return {
    totals,
    perItem,
    itemNames: items.map((it) => it.name),
    iterations,
    seed,
  };
}

/**
 * Throughput (flow-based) simulation answering "how many periods until the
 * backlog is done?". Each period we sample a throughput value from the supplied
 * historical samples (bootstrap resampling) and burn down the backlog. An
 * optional split rate models scope creep: each completed item can spawn new work.
 */
export interface CompletionOptions {
  throughputSamples: number[];
  backlogMin: number;
  backlogMax: number;
  iterations: number;
  seed: number;
  /** Expected number of new items created per completed item (0 = no scope creep). */
  splitRate: number;
  /** Safety cap so a pathological run cannot loop forever. */
  maxPeriods: number;
}

export interface CompletionResult {
  /** Number of periods to clear the backlog, for each iteration. */
  periods: number[];
  iterations: number;
  seed: number;
  /** True if any iteration hit the maxPeriods safety cap. */
  hitCap: boolean;
}

export function simulateCompletion(
  options: CompletionOptions
): CompletionResult {
  const {
    throughputSamples,
    backlogMin,
    backlogMax,
    iterations,
    seed,
    splitRate,
    maxPeriods,
  } = options;
  const rng = mulberry32(seed ?? DEFAULT_SEED);
  const periods = new Array<number>(iterations);
  const n = throughputSamples.length;
  let hitCap = false;

  for (let iter = 0; iter < iterations; iter++) {
    // Sample a starting backlog uniformly from the supplied range.
    let remaining =
      backlogMin + rng.next() * Math.max(backlogMax - backlogMin, 0);
    let p = 0;
    while (remaining > 0 && p < maxPeriods) {
      const done = throughputSamples[Math.floor(rng.next() * n)];
      const completed = Math.min(done, remaining);
      remaining -= done;
      // Scope creep: completed work can generate new work.
      if (splitRate > 0) remaining += completed * splitRate;
      p += 1;
    }
    if (p >= maxPeriods && remaining > 0) hitCap = true;
    periods[iter] = p;
  }

  return { periods, iterations, seed, hitCap };
}

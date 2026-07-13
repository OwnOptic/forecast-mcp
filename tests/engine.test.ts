import { describe, it, expect } from "vitest";
import { mulberry32 } from "../dist/engine/prng.js";
import {
  samplePert,
  sampleTriangular,
  sampleUniform,
} from "../dist/engine/distributions.js";
import {
  percentile,
  mean,
  stdDev,
  summarize,
  probabilityAtMost,
  correlation,
} from "../dist/engine/stats.js";
import {
  pertMean,
  pertStdDev,
  pertEstimate,
  normalInverse,
} from "../dist/engine/pert.js";
import { simulate, simulateCompletion } from "../dist/engine/simulate.js";

describe("prng", () => {
  it("is deterministic for a given seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = [a.next(), a.next(), a.next()];
    const seqB = [b.next(), b.next(), b.next()];
    expect(seqA).toEqual(seqB);
  });

  it("produces different streams for different seeds", () => {
    const a = mulberry32(1).next();
    const b = mulberry32(2).next();
    expect(a).not.toEqual(b);
  });

  it("stays within [0, 1)", () => {
    const r = mulberry32(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("stats", () => {
  it("computes interpolated percentiles", () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(sorted, 50)).toBeCloseTo(5.5, 6);
    expect(percentile(sorted, 0)).toBe(1);
    expect(percentile(sorted, 100)).toBe(10);
  });

  it("computes mean and sample std dev", () => {
    const v = [2, 4, 4, 4, 5, 5, 7, 9];
    expect(mean(v)).toBeCloseTo(5, 6);
    expect(stdDev(v)).toBeCloseTo(2.138, 2);
  });

  it("computes probability at most", () => {
    expect(probabilityAtMost([1, 2, 3, 4], 2)).toBeCloseTo(0.5, 6);
  });

  it("correlates a series perfectly with itself", () => {
    const xs = [1, 2, 3, 4, 5];
    expect(correlation(xs, xs)).toBeCloseTo(1, 6);
  });

  it("summarize returns monotonic percentiles", () => {
    const values = Array.from({ length: 1000 }, (_, i) => i);
    const s = summarize(values, [10, 50, 80, 90, 95]);
    expect(s.percentiles["10"]).toBeLessThanOrEqual(s.percentiles["50"]);
    expect(s.percentiles["50"]).toBeLessThanOrEqual(s.percentiles["80"]);
    expect(s.percentiles["80"]).toBeLessThanOrEqual(s.percentiles["90"]);
    expect(s.percentiles["90"]).toBeLessThanOrEqual(s.percentiles["95"]);
  });
});

describe("pert (analytical)", () => {
  it("computes the classic mean and std dev", () => {
    const p = { optimistic: 2, mostLikely: 4, pessimistic: 12 };
    expect(pertMean(p)).toBeCloseTo(5, 6); // (2 + 16 + 12) / 6
    expect(pertStdDev(p)).toBeCloseTo(10 / 6, 6);
  });

  it("rolls up project mean and variance across independent tasks", () => {
    const r = pertEstimate([
      { name: "a", optimistic: 2, mostLikely: 4, pessimistic: 12 },
      { name: "b", optimistic: 1, mostLikely: 2, pessimistic: 3 },
    ]);
    expect(r.projectMean).toBeCloseTo(5 + 2, 6);
    // variance = (10/6)^2 + (2/6)^2
    expect(r.projectVariance).toBeCloseTo((10 / 6) ** 2 + (2 / 6) ** 2, 6);
  });

  it("inverts the normal CDF at known points", () => {
    expect(normalInverse(0.5)).toBeCloseTo(0, 6);
    expect(normalInverse(0.975)).toBeCloseTo(1.959963, 4);
    expect(normalInverse(0.025)).toBeCloseTo(-1.959963, 4);
  });
});

describe("distributions", () => {
  it("triangular stays within bounds and centers near the mode", () => {
    const rng = mulberry32(42);
    const p = { optimistic: 0, mostLikely: 3, pessimistic: 10 };
    const draws = Array.from({ length: 20000 }, () => sampleTriangular(rng, p));
    expect(Math.min(...draws)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...draws)).toBeLessThanOrEqual(10);
    // Triangular mean = (a + c + b) / 3 = 13/3 ~ 4.33
    expect(mean(draws)).toBeCloseTo(13 / 3, 1);
  });

  it("pert mean approaches the analytical PERT mean", () => {
    const rng = mulberry32(123);
    const p = { optimistic: 2, mostLikely: 5, pessimistic: 12 };
    const draws = Array.from({ length: 40000 }, () => samplePert(rng, p));
    expect(mean(draws)).toBeCloseTo(pertMean(p), 1); // ~5.67
  });

  it("uniform mean sits at the midpoint", () => {
    const rng = mulberry32(9);
    const p = { optimistic: 4, mostLikely: 6, pessimistic: 10 };
    const draws = Array.from({ length: 20000 }, () => sampleUniform(rng, p));
    expect(mean(draws)).toBeCloseTo(7, 1);
  });
});

describe("simulate", () => {
  const tasks = [
    { name: "design", optimistic: 2, mostLikely: 4, pessimistic: 8 },
    { name: "build", optimistic: 5, mostLikely: 10, pessimistic: 20 },
    { name: "test", optimistic: 1, mostLikely: 3, pessimistic: 9 },
  ];

  it("is reproducible for a fixed seed", () => {
    const a = simulate(tasks, { iterations: 5000, seed: 42, distribution: "pert" });
    const b = simulate(tasks, { iterations: 5000, seed: 42, distribution: "pert" });
    expect(a.totals[0]).toEqual(b.totals[0]);
    expect(a.totals[4999]).toEqual(b.totals[4999]);
  });

  it("simulated mean agrees with the analytical PERT mean", () => {
    const sim = simulate(tasks, {
      iterations: 40000,
      seed: 42,
      distribution: "pert",
    });
    const analytical = pertEstimate(tasks).projectMean;
    expect(mean(sim.totals)).toBeCloseTo(analytical, 0); // within ~0.5
  });

  it("keeps per-item draws aligned with the totals", () => {
    const sim = simulate(tasks, { iterations: 100, seed: 1, distribution: "pert" });
    for (let i = 0; i < 100; i++) {
      const rowSum = sim.perItem.reduce((acc, col) => acc + col[i], 0);
      expect(rowSum).toBeCloseTo(sim.totals[i], 6);
    }
  });
});

describe("simulateCompletion", () => {
  it("forecasts a sensible number of periods", () => {
    // 20 items, ~5 per period -> around 4 periods.
    const res = simulateCompletion({
      throughputSamples: [4, 5, 6, 5, 4, 6],
      backlogMin: 20,
      backlogMax: 20,
      iterations: 20000,
      seed: 42,
      splitRate: 0,
      maxPeriods: 1000,
    });
    expect(mean(res.periods)).toBeGreaterThan(3);
    expect(mean(res.periods)).toBeLessThan(6);
    expect(res.hitCap).toBe(false);
  });

  it("flags runaway scope creep with the cap", () => {
    const res = simulateCompletion({
      throughputSamples: [1],
      backlogMin: 10,
      backlogMax: 10,
      iterations: 100,
      seed: 42,
      splitRate: 2, // each done item spawns 2 more -> never finishes
      maxPeriods: 200,
    });
    expect(res.hitCap).toBe(true);
  });
});

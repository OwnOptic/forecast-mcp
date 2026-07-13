/**
 * Analytical three-point (PERT) estimation.
 *
 * Unlike the Monte Carlo engine this is a closed-form calculation, so it is
 * instant and fully deterministic. It is useful for a quick answer and as an
 * independent cross-check on the simulation (their means should agree closely).
 */

import type { ThreePoint } from "./distributions.js";

export interface PertItemResult {
  name: string;
  mean: number;
  stdDev: number;
  variance: number;
}

export interface PertResult {
  items: PertItemResult[];
  /** Sum of item means. */
  projectMean: number;
  /** sqrt of the sum of item variances (assumes item independence). */
  projectStdDev: number;
  projectVariance: number;
  /** Value achievable at each requested confidence level, via normal approximation. */
  confidenceLevels: Record<string, number>;
}

/** PERT expected value: (o + 4m + p) / 6. */
export function pertMean(p: ThreePoint): number {
  return (p.optimistic + 4 * p.mostLikely + p.pessimistic) / 6;
}

/** PERT standard deviation: (p - o) / 6. */
export function pertStdDev(p: ThreePoint): number {
  return (p.pessimistic - p.optimistic) / 6;
}

export interface PertItem extends ThreePoint {
  name: string;
}

export function pertEstimate(
  items: PertItem[],
  confidence: number[] = [50, 80, 90, 95]
): PertResult {
  const results: PertItemResult[] = items.map((it) => {
    const m = pertMean(it);
    const sd = pertStdDev(it);
    return { name: it.name, mean: m, stdDev: sd, variance: sd * sd };
  });

  const projectMean = results.reduce((acc, r) => acc + r.mean, 0);
  const projectVariance = results.reduce((acc, r) => acc + r.variance, 0);
  const projectStdDev = Math.sqrt(projectVariance);

  const confidenceLevels: Record<string, number> = {};
  for (const c of confidence) {
    const z = normalInverse(c / 100);
    confidenceLevels[String(c)] = projectMean + z * projectStdDev;
  }

  return {
    items: results,
    projectMean,
    projectStdDev,
    projectVariance,
    confidenceLevels,
  };
}

/**
 * Inverse of the standard normal CDF (probit function).
 * Peter Acklam's rational approximation; absolute error < 1.15e-9.
 */
export function normalInverse(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;

  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];

  const plow = 0.02425;
  const phigh = 1 - plow;
  let q: number;
  let r: number;

  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p <= phigh) {
    q = p - 0.5;
    r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) *
        q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return (
    -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

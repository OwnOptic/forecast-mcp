/**
 * Probability distributions used to model uncertain durations and costs.
 *
 * Every sampler takes an {@link Rng} so draws are reproducible. All samplers
 * accept a three-point estimate (optimistic / mostLikely / pessimistic) except
 * where a distribution is naturally parameterised differently; in those cases
 * we map the three points onto the distribution's parameters.
 */

import type { Rng } from "./prng.js";

export type DistributionName =
  | "pert"
  | "triangular"
  | "normal"
  | "lognormal"
  | "uniform";

export interface ThreePoint {
  optimistic: number;
  mostLikely: number;
  pessimistic: number;
}

/**
 * Triangular distribution sampled via inverse-CDF.
 * min = optimistic, mode = mostLikely, max = pessimistic.
 */
export function sampleTriangular(rng: Rng, p: ThreePoint): number {
  const { optimistic: a, mostLikely: c, pessimistic: b } = p;
  if (b <= a) return a;
  const u = rng.next();
  const fc = (c - a) / (b - a);
  if (u < fc) {
    return a + Math.sqrt(u * (b - a) * (c - a));
  }
  return b - Math.sqrt((1 - u) * (b - a) * (b - c));
}

/**
 * PERT (beta-PERT) distribution. This is the de-facto project-management
 * default: it weights the most-likely value more heavily than a triangular
 * distribution and produces a smoother, more realistic shape.
 *
 * We convert the three points into Beta(alpha, beta) shape parameters using the
 * classic PERT transform (lambda = 4), then sample the Beta via two Gamma draws.
 */
export function samplePert(rng: Rng, p: ThreePoint, lambda = 4): number {
  const { optimistic: a, mostLikely: m, pessimistic: b } = p;
  if (b <= a) return a;
  const range = b - a;
  const mean = (a + lambda * m + b) / (lambda + 2);

  // Guard the degenerate cases where the mode sits on a boundary.
  let alpha: number;
  let beta: number;
  if (mean === m) {
    alpha = 1 + lambda / 2;
    beta = 1 + lambda / 2;
  } else {
    alpha = ((mean - a) * (2 * m - a - b)) / ((m - mean) * range);
    beta = (alpha * (b - mean)) / (mean - a);
  }
  // Keep shape parameters valid even for extreme inputs.
  alpha = Math.max(alpha, 1e-6);
  beta = Math.max(beta, 1e-6);

  const x = sampleBeta(rng, alpha, beta);
  return a + x * range;
}

/** Beta(alpha, beta) via the ratio of two Gamma draws. Returns a value in [0, 1]. */
export function sampleBeta(rng: Rng, alpha: number, beta: number): number {
  const g1 = sampleGamma(rng, alpha);
  const g2 = sampleGamma(rng, beta);
  const sum = g1 + g2;
  return sum === 0 ? 0.5 : g1 / sum;
}

/**
 * Gamma(shape, 1) via the Marsaglia-Tsang method. Handles shape < 1 by boosting.
 */
export function sampleGamma(rng: Rng, shape: number): number {
  if (shape < 1) {
    const u = rng.next();
    return sampleGamma(rng, shape + 1) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const x = sampleStandardNormal(rng);
    const v0 = 1 + c * x;
    if (v0 <= 0) continue;
    const v = v0 * v0 * v0;
    const u = rng.next();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/** Standard normal via Box-Muller. */
export function sampleStandardNormal(rng: Rng): number {
  let u1 = rng.next();
  const u2 = rng.next();
  if (u1 < 1e-12) u1 = 1e-12; // avoid log(0)
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Normal distribution. We treat mostLikely as the mean and derive the standard
 * deviation from the PERT range rule sigma = (pessimistic - optimistic) / 6,
 * so a three-point estimate maps cleanly onto a bell curve. Values are clamped
 * to be non-negative (durations and costs cannot be negative).
 */
export function sampleNormal(rng: Rng, p: ThreePoint): number {
  const mean = p.mostLikely;
  const sigma = Math.max((p.pessimistic - p.optimistic) / 6, 0);
  const value = mean + sigma * sampleStandardNormal(rng);
  return Math.max(value, 0);
}

/**
 * Lognormal distribution: a right-skewed shape that models "usually on time,
 * occasionally very late" tasks well. We fit the underlying normal so that its
 * median is mostLikely and the 5th/95th percentiles align with the optimistic
 * and pessimistic bounds.
 */
export function sampleLognormal(rng: Rng, p: ThreePoint): number {
  const median = Math.max(p.mostLikely, 1e-9);
  const hi = Math.max(p.pessimistic, median);
  const lo = Math.max(p.optimistic, 1e-9);
  const mu = Math.log(median);
  // 1.645 is the z-score for the 95th percentile.
  const sigma = Math.max((Math.log(hi) - Math.log(lo)) / (2 * 1.645), 0);
  return Math.exp(mu + sigma * sampleStandardNormal(rng));
}

/** Continuous uniform on [optimistic, pessimistic]. */
export function sampleUniform(rng: Rng, p: ThreePoint): number {
  return p.optimistic + rng.next() * (p.pessimistic - p.optimistic);
}

/** Dispatch a single draw for the named distribution. */
export function sample(
  rng: Rng,
  distribution: DistributionName,
  p: ThreePoint
): number {
  switch (distribution) {
    case "pert":
      return samplePert(rng, p);
    case "triangular":
      return sampleTriangular(rng, p);
    case "normal":
      return sampleNormal(rng, p);
    case "lognormal":
      return sampleLognormal(rng, p);
    case "uniform":
      return sampleUniform(rng, p);
  }
}

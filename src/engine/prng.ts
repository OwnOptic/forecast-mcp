/**
 * Seedable pseudo-random number generator.
 *
 * Monte Carlo results must be reproducible so that the same inputs always
 * produce the same forecast. We use the small, fast, well-distributed
 * mulberry32 generator rather than Math.random (which cannot be seeded).
 */

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
}

/**
 * Create a deterministic RNG from a 32-bit integer seed.
 * The same seed always yields the same sequence.
 */
export function mulberry32(seed: number): Rng {
  // Coerce to a 32-bit unsigned integer so string/float seeds behave sanely.
  let a = seed >>> 0;
  return {
    next(): number {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/** The default seed used when a caller does not supply one, so outputs are reproducible by default. */
export const DEFAULT_SEED = 42;

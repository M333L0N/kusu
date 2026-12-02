// Generador de tableros. Lo usa scripts/build-bank.ts para construir el banco local;
// el juego no genera tableros en tiempo real.
import { PEERS, bit } from './core.ts';
import { hasUniqueSolution } from './solver.ts';
import { solvable, type Level } from './logic.ts';

export type Rng = () => number;

/** PRNG determinista (mulberry32) para que el banco sea reproducible. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function randomSolvedGrid(rng: Rng): number[] {
  const g = new Array(81).fill(0);
  const fill = (i: number): boolean => {
    if (i === 81) return true;
    let used = 0;
    for (const p of PEERS[i]) if (g[p]) used |= bit(g[p]);
    for (const d of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], rng)) {
      if (used & bit(d)) continue;
      g[i] = d;
      if (fill(i + 1)) return true;
    }
    g[i] = 0;
    return false;
  };
  fill(0);
  return g;
}

/**
 * Quita pistas por parejas simétricas (rotación de 180°, como en las revistas)
 * mientras el tablero conserve solución única.
 * - `maxLevel`: solo acepta quitas que dejen el tablero resoluble con las técnicas de ese nivel.
 * - `minGivens`: se detiene al llegar a ese número de pistas.
 */
export function carvePuzzle(
  solution: readonly number[],
  rng: Rng,
  opts: { maxLevel?: Level; minGivens?: number } = {},
): number[] {
  const g = solution.slice();
  let givens = 81;
  const order = shuffle(Array.from({ length: 41 }, (_, i) => i), rng);
  for (const i of order) {
    const j = 80 - i;
    const removed = i === j ? 1 : 2;
    if (opts.minGivens && givens - removed < opts.minGivens) continue;
    const a = g[i];
    const b = g[j];
    g[i] = 0;
    g[j] = 0;
    const ok = hasUniqueSolution(g) && (!opts.maxLevel || solvable(g, opts.maxLevel));
    if (ok) givens -= removed;
    else {
      g[i] = a;
      g[j] = b;
    }
  }
  return g;
}

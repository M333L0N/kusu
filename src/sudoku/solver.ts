// Solucionador por backtracking con máscaras de bits (MRV). Sirve para contar soluciones.
import { ALL, PEERS, bit } from './core.ts';

/**
 * Cuenta soluciones hasta `limit` (2 basta para saber si es única).
 * Devuelve también la primera solución encontrada.
 */
export function countSolutions(
  grid: readonly number[],
  limit = 2,
): { count: number; solution: number[] | null } {
  const g = grid.slice();
  // Validación rápida: sin repetidos entre las pistas.
  for (let i = 0; i < 81; i++) {
    if (!g[i]) continue;
    for (const p of PEERS[i]) if (g[p] === g[i]) return { count: 0, solution: null };
  }
  let count = 0;
  let solution: number[] | null = null;

  const candidates = (i: number) => {
    let used = 0;
    for (const p of PEERS[i]) if (g[p]) used |= bit(g[p]);
    return ALL & ~used;
  };

  const search = (): boolean => {
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const m = candidates(i);
      let c = 0;
      for (let x = m; x; x &= x - 1) c++;
      if (c === 0) return false;
      if (c < bestCount) {
        best = i;
        bestMask = m;
        bestCount = c;
        if (c === 1) break;
      }
    }
    if (best === -1) {
      count++;
      if (!solution) solution = g.slice();
      return count >= limit;
    }
    for (let d = 1; d <= 9; d++) {
      if (!(bestMask & bit(d))) continue;
      g[best] = d;
      if (search()) return true;
    }
    g[best] = 0;
    return false;
  };

  search();
  return { count, solution };
}

export const hasUniqueSolution = (grid: readonly number[]) => countSolutions(grid, 2).count === 1;

// Niveles de dificultad: conjunto de técnicas (en logic.ts, TECHNIQUE_LEVEL) y
// umbrales de esfuerzo para filtrar casos atípicos dentro de cada nivel.
// Los umbrales se fijaron mirando la distribución real del conjunto de candidatos
// (ver `npm run bank`, que la imprime) y se documentan en el README.
import type { GradeResult, Level } from './logic.ts';

export type Difficulty = 'facil' | 'medio' | 'dificil' | 'avanzado' | 'experto';

export const DIFFICULTIES: Difficulty[] = ['facil', 'medio', 'dificil', 'avanzado', 'experto'];

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  facil: 'Fácil',
  medio: 'Medio',
  dificil: 'Difícil',
  avanzado: 'Avanzado',
  experto: 'Experto',
};

export const DIFFICULTY_LEVEL: Record<Difficulty, Level> = { facil: 1, medio: 2, dificil: 3, avanzado: 4, experto: 5 };
export const LEVEL_DIFFICULTY: Record<Level, Difficulty> = { 1: 'facil', 2: 'medio', 3: 'dificil', 4: 'avanzado', 5: 'experto' };

export interface LevelRule {
  /** Rango de pistas iniciales. */
  givens: [number, number];
  /** Media mínima de colocaciones disponibles en cada momento (holgura para el jugador). */
  minAvgOptions?: number;
  /** Rondas en que hace falta una técnica de Medio (único lugar en línea o único candidato). */
  mediumSteps?: [number, number];
  /** Rondas de eliminación (invariantes ante transformaciones). */
  maxEliminations: number;
  /** Mayor racha de rondas de eliminación antes de colocar. */
  maxStreak: number;
}

export const LEVEL_RULES: Record<Level, LevelRule> = {
  // Fácil: holgura (varias casillas colocables a la vez) y pistas abundantes.
  1: { givens: [30, 38], minAvgOptions: 3.5, maxEliminations: 0, maxStreak: 0 },
  // Medio: al menos 2 rondas en que solo sirven las técnicas nuevas (p50 = 2); se
  // descartan los que apenas las necesitan (1 ronda, casi Fácil) y el extremo (9).
  2: { givens: [24, 34], mediumSteps: [2, 8], maxEliminations: 0, maxStreak: 0 },
  // Difícil: pocas eliminaciones (p50 = 1, p90 = 3) y racha corta (p90 = 2).
  3: { givens: [24, 32], mediumSteps: [2, 99], maxEliminations: 3, maxStreak: 2 },
  // Avanzado: secuencias más largas (p90: 5 rondas, racha 4); se cortan los extremos (8).
  4: { givens: [24, 34], maxEliminations: 6, maxStreak: 5 },
  // Experto: p90: 6 rondas, racha 4; se cortan los extremos (12 rondas, racha 9).
  5: { givens: [24, 34], maxEliminations: 8, maxStreak: 6 },
};

export const mediumSteps = (r: GradeResult) => (r.counts['hidden-single-line'] ?? 0) + (r.counts['naked-single'] ?? 0);

/** ¿Cumple el tablero los umbrales de esfuerzo de su nivel? (el nivel ya debe coincidir) */
export function fitsRule(r: GradeResult, givens: number, level: Level): boolean {
  const rule = LEVEL_RULES[level];
  if (r.level !== level) return false;
  if (givens < rule.givens[0] || givens > rule.givens[1]) return false;
  if (rule.minAvgOptions && r.avgOptions < rule.minAvgOptions) return false;
  const m = mediumSteps(r);
  if (rule.mediumSteps && (m < rule.mediumSteps[0] || m > rule.mediumSteps[1])) return false;
  return r.eliminations <= rule.maxEliminations && r.maxStreak <= rule.maxStreak;
}

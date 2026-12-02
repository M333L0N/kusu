// Verifica el banco de tableros:
//  - unicidad por búsqueda exhaustiva (backtracking completo hasta encontrar 2 soluciones),
//  - las pistas son coherentes con la solución guardada,
//  - el resolutor lógico llega a esa solución sin adivinar, con las técnicas del nivel
//    anunciado y no con las del nivel anterior,
//  - las métricas cumplen los umbrales del nivel,
//  - transformaciones aleatorias: misma unicidad, mismo nivel y mismos umbrales.
//   npm run verify
import { readFileSync } from 'node:fs';
import { parseGrid } from '../src/sudoku/core.ts';
import { classify, grade, type Level } from '../src/sudoku/logic.ts';
import { DIFFICULTY_LABEL, DIFFICULTY_LEVEL, type Difficulty, fitsRule } from '../src/sudoku/levels.ts';
import { countSolutions } from '../src/sudoku/solver.ts';
import { applyTransform, randomTransform } from '../src/sudoku/transform.ts';
import { mulberry32 } from '../src/sudoku/generate.ts';

const TRANSFORMS = Number(process.argv[2] ?? 4);
const bank = JSON.parse(readFileSync(new URL('../src/data/bank.json', import.meta.url), 'utf8')) as Record<
  Difficulty,
  { p: string; s: string }[]
>;
const rng = mulberry32(7);
let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.error('✗ ' + msg);
};

for (const [key, list] of Object.entries(bank) as [Difficulty, { p: string; s: string }[]][]) {
  const level = DIFFICULTY_LEVEL[key];
  let maxE = 0;
  let maxK = 0;
  for (const [n, { p, s }] of list.entries()) {
    const id = `${key}#${n}`;
    const puzzle = parseGrid(p);
    const solution = parseGrid(s);
    const givens = puzzle.filter(Boolean).length;
    if (puzzle.some((v, i) => v && v !== solution[i])) fail(`${id}: pista distinta de la solución`);
    const res = countSolutions(puzzle, 2);
    if (res.count !== 1) fail(`${id}: ${res.count} soluciones`);
    else if (res.solution!.join('') !== s) fail(`${id}: solución distinta`);

    const r = classify(puzzle);
    if (r.level !== level) fail(`${id}: nivel ${r.level}, anunciado ${level}`);
    if (!r.solved || r.grid.join('') !== s) fail(`${id}: la ruta lógica no llega a la solución`);
    if (level > 1 && grade(puzzle, (level - 1) as Level).solved) fail(`${id}: se resuelve con un nivel inferior`);
    if (!fitsRule(r, givens, level)) fail(`${id}: fuera de los umbrales del nivel`);

    for (let k = 0; k < TRANSFORMS; k++) {
      const t = randomTransform(rng);
      const tp = applyTransform(puzzle, t);
      const ts = applyTransform(solution, t);
      const tr = countSolutions(tp, 2);
      if (tr.count !== 1 || tr.solution!.join('') !== ts.join('')) fail(`${id}: una transformación rompe la unicidad`);
      const g = classify(tp);
      if (g.level !== level) fail(`${id}: una transformación cambia el nivel (${g.level})`);
      const sig = (x: typeof g) => JSON.stringify([x.eliminations, x.maxStreak, x.avgOptions.toFixed(6), x.counts]);
      if (sig(g) !== sig(r)) fail(`${id}: una transformación cambia las métricas de esfuerzo`);
      else if (!fitsRule(g, givens, level))
        fail(`${id}: una transformación supera los umbrales (elim ${g.eliminations}, racha ${g.maxStreak})`);
      maxE = Math.max(maxE, g.eliminations);
      maxK = Math.max(maxK, g.maxStreak);
    }
  }
  console.log(
    `${DIFFICULTY_LABEL[key].padEnd(9)} ${list.length} tableros · con transformaciones: elim ≤ ${maxE}, racha ≤ ${maxK}`,
  );
}

if (failures) {
  console.error(`\n${failures} problemas encontrados`);
  process.exit(1);
}
console.log(
  `\n✓ Solución única (búsqueda exhaustiva), ruta lógica sin adivinar, nivel y métricas idénticos en ${TRANSFORMS} transformaciones por tablero.`,
);

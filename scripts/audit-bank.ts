// Audita un banco de tableros con el resolutor actual: nivel nuevo, técnica más
// difícil, eliminaciones, racha máxima, opciones de colocación y pistas.
//   node scripts/audit-bank.ts [ruta-del-banco.json]
import { readFileSync } from 'node:fs';
import { parseGrid } from '../src/sudoku/core.ts';
import { TECHNIQUES, classify, type Technique } from '../src/sudoku/logic.ts';

const LEVEL_NAME = ['—', 'Fácil', 'Medio', 'Difícil', 'Avanzado', 'Experto'];
const path = process.argv[2] ?? new URL('../src/data/bank.json', import.meta.url);
const bank = JSON.parse(readFileSync(path, 'utf8')) as Record<string, { p: string }[]>;
const labels = Object.keys(bank);

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const fmt = (xs: number[]) => (xs.length ? `${Math.min(...xs)}–${Math.max(...xs)} (mediana ${pct(xs, 0.5)})` : '—');

const matrix: Record<string, number[]> = {};
const byLevel: Record<number, { givens: number[]; elim: number[]; streak: number[]; opts: number[]; hardest: Record<string, number> }> = {};
for (const label of labels) {
  matrix[label] = [0, 0, 0, 0, 0, 0];
  for (const { p } of bank[label]) {
    const g = parseGrid(p);
    const r = classify(g);
    matrix[label][r.level]++;
    const L = (byLevel[r.level] ??= { givens: [], elim: [], streak: [], opts: [], hardest: {} });
    L.givens.push(g.filter(Boolean).length);
    L.elim.push(r.eliminations);
    L.streak.push(r.maxStreak);
    L.opts.push(Math.round(r.avgOptions * 10) / 10);
    const h = r.hardest ?? '—';
    L.hardest[h] = (L.hardest[h] ?? 0) + 1;
  }
}

console.log(`Banco: ${path}\n`);
console.log('Etiqueta actual → nivel según el resolutor');
console.log('              ' + LEVEL_NAME.slice(1).map((n) => n.padStart(9)).join('') + '  sin resolver');
for (const label of labels)
  console.log(
    label.padEnd(14) + matrix[label].slice(1).map((n) => String(n).padStart(9)).join('') + String(matrix[label][0]).padStart(13),
  );

console.log('\nMétricas por nivel (resolutor restringido al conjunto de técnicas del nivel)');
for (const lvl of Object.keys(byLevel).map(Number).sort()) {
  const L = byLevel[lvl];
  console.log(`\n${LEVEL_NAME[lvl]} · ${L.givens.length} tableros`);
  console.log(`  pistas iniciales      ${fmt(L.givens)}`);
  console.log(`  rondas de eliminación ${fmt(L.elim)}`);
  console.log(`  racha máxima          ${fmt(L.streak)}`);
  console.log(`  opciones medias       ${fmt(L.opts)}`);
  const order = (t: string) => (TECHNIQUES.includes(t as Technique) ? TECHNIQUES.indexOf(t as Technique) : -1);
  console.log(
    '  técnica más difícil   ' +
      Object.entries(L.hardest)
        .sort((a, b) => order(a[0]) - order(b[0]))
        .map(([t, n]) => `${t} ${n}`)
        .join(', '),
  );
}

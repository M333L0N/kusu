// Construye src/data/bank.json con 5 niveles.
//   npm run bank
//
// 1. Reúne candidatos: los 180 tableros originales (scripts/data/bank-v1.json) y
//    tableros generados de forma reproducible (semilla fija):
//    - "fácil": se quitan pistas mientras siga resoluble con técnicas de Fácil,
//    - "medio": igual con técnicas de Medio,
//    - "libre": tablero mínimo sin restricción; si sale Experto o fuera del motor,
//      se prueban variantes con una pareja de pistas devuelta (así aparecen Avanzados).
// 2. Clasifica cada candidato en el primer nivel cuyo conjunto de técnicas lo resuelve.
// 3. Imprime la distribución real de métricas por nivel.
// 4. Filtra con los umbrales de src/sudoku/levels.ts usando el peor caso entre
//    8 transformaciones, y elige variedad por muestreo del punto más lejano.
// 5. Verifica unicidad por búsqueda exhaustiva antes de escribir.
import { readFileSync, writeFileSync } from 'node:fs';
import { gridToString, parseGrid } from '../src/sudoku/core.ts';
import { carvePuzzle, mulberry32, randomSolvedGrid, shuffle } from '../src/sudoku/generate.ts';
import { TECHNIQUES, classify, type GradeResult, type Level } from '../src/sudoku/logic.ts';
import { DIFFICULTIES, DIFFICULTY_LABEL, LEVEL_DIFFICULTY, LEVEL_RULES, fitsRule, mediumSteps } from '../src/sudoku/levels.ts';
import { countSolutions } from '../src/sudoku/solver.ts';
import { applyTransform, randomTransform } from '../src/sudoku/transform.ts';

const PER_LEVEL = 60;
const POOL_FACTOR = 3; // candidatos válidos por plaza antes de elegir
const MAX_REUSE = 40; // máximo de tableros originales por nivel (deja sitio a la variedad)
const MAX_ATTEMPTS = 40000;
const rng = mulberry32(20261202);

interface Candidate {
  p: number[];
  s: number[];
  key: string;
  r: GradeResult;
  givens: number;
  src: 'v1' | 'gen';
}

const pool: Record<Level, Candidate[]> = { 1: [], 2: [], 3: [], 4: [], 5: [] };
const seen = new Set<string>();
let unsolved = 0;

function consider(p: number[], s: number[], src: Candidate['src']): GradeResult | null {
  const key = gridToString(p);
  if (seen.has(key)) return null;
  seen.add(key);
  const r = classify(p);
  if (r.level === 0) {
    unsolved++;
    return r;
  }
  pool[r.level].push({ p, s, key, r, givens: p.filter(Boolean).length, src });
  return r;
}

const eligible = (l: Level) => pool[l].filter((c) => fitsRule(c.r, c.givens, l)).length;
const enough = (l: Level) => eligible(l) >= PER_LEVEL * POOL_FACTOR;

// ---- 1. Candidatos --------------------------------------------------------

const v1 = JSON.parse(readFileSync(new URL('./data/bank-v1.json', import.meta.url), 'utf8')) as Record<
  string,
  { p: string; s: string }[]
>;
for (const list of Object.values(v1)) for (const { p, s } of list) consider(parseGrid(p), parseGrid(s), 'v1');

const started = Date.now();
let attempts = 0;
while (![1, 2, 3, 4, 5].every((l) => enough(l as Level)) && attempts < MAX_ATTEMPTS) {
  attempts++;
  const s = randomSolvedGrid(rng);
  const mode = attempts % 4;
  if (mode === 0) {
    if (enough(1)) continue;
    consider(carvePuzzle(s, rng, { maxLevel: 1, minGivens: 30 + Math.floor(rng() * 7) }), s, 'gen');
  } else if (mode === 1) {
    if (enough(2)) continue;
    consider(carvePuzzle(s, rng, { maxLevel: 2, minGivens: 24 + Math.floor(rng() * 6) }), s, 'gen');
  } else {
    const p = carvePuzzle(s, rng);
    const r = consider(p, s, 'gen');
    // Devolver una pareja simétrica de pistas a un tablero muy difícil lo baja de nivel.
    if (r && (r.level === 5 || r.level === 0) && !(enough(4) && enough(5))) {
      const pairs = shuffle(
        Array.from({ length: 41 }, (_, i) => i).filter((i) => !p[i]),
        rng,
      ).slice(0, 14);
      let got4 = enough(4);
      let got5 = r.level === 5 || enough(5);
      for (const i of pairs) {
        if (got4 && got5) break;
        const q = p.slice();
        q[i] = s[i];
        q[80 - i] = s[80 - i];
        const lvl = classify(q).level;
        if ((lvl === 4 && !got4) || (lvl === 5 && !got5)) {
          consider(q, s, 'gen');
          if (lvl === 4) got4 = true;
          else got5 = true;
        }
      }
    }
  }
  if (attempts % 500 === 0)
    console.log(
      `${attempts} intentos · válidos ` + [1, 2, 3, 4, 5].map((l) => `${DIFFICULTY_LABEL[LEVEL_DIFFICULTY[l as Level]]} ${eligible(l as Level)}`).join(' · '),
    );
}
console.log(`\nCandidatos reunidos en ${((Date.now() - started) / 1000).toFixed(0)} s (${attempts} intentos, ${unsolved} fuera del motor)`);

// ---- 2. Distribución real -------------------------------------------------

const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const dist = (xs: number[]) => `p10 ${pct(xs, 0.1)} · p50 ${pct(xs, 0.5)} · p90 ${pct(xs, 0.9)} · máx ${Math.max(...xs)}`;
console.log('\nDistribución de candidatos por nivel');
for (const l of [1, 2, 3, 4, 5] as Level[]) {
  const C = pool[l];
  if (!C.length) continue;
  console.log(`\n${DIFFICULTY_LABEL[LEVEL_DIFFICULTY[l]]}: ${C.length} candidatos (${eligible(l)} dentro de umbrales)`);
  console.log(`  pistas               ${dist(C.map((c) => c.givens))}`);
  console.log(`  rondas de eliminación ${dist(C.map((c) => c.r.eliminations))}`);
  console.log(`  racha máxima         ${dist(C.map((c) => c.r.maxStreak))}`);
  console.log(`  opciones medias      ${dist(C.map((c) => Math.round(c.r.avgOptions * 10) / 10))}`);
  console.log(`  rondas de Medio      ${dist(C.map((c) => mediumSteps(c.r)))}`);
  console.log(`  umbrales             ${JSON.stringify(LEVEL_RULES[l])}`);
}

// ---- 3. Selección con variedad --------------------------------------------

/** Comprobación: 8 transformaciones deben dar el mismo nivel y las mismas métricas. */
function worstCase(c: Candidate, level: Level) {
  let seed = 0;
  for (const ch of c.key) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) | 0;
  const trng = mulberry32(seed);
  let e = c.r.eliminations;
  let k = c.r.maxStreak;
  for (let t = 0; t < 8; t++) {
    const r = classify(applyTransform(c.p, randomTransform(trng)));
    if (!fitsRule(r, c.givens, level)) return null;
    e = Math.max(e, r.eliminations);
    k = Math.max(k, r.maxStreak);
  }
  return { e, k };
}

function features(c: Candidate): number[] {
  const hardest = TECHNIQUES.map((t) => (t === c.r.hardest ? 1.5 : 0));
  return [c.givens / 4, c.r.eliminations / 3, c.r.maxStreak / 2, c.r.avgOptions / 1.5, mediumSteps(c.r) / 3, ...hardest];
}
const dist2 = (a: number[], b: number[]) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);

type Entry = { p: string; s: string; h: string; e: number; k: number; o: number; m: number; src: string };
const bank = {} as Record<(typeof DIFFICULTIES)[number], Entry[]>;

for (const l of [1, 2, 3, 4, 5] as Level[]) {
  const cands = pool[l].filter((c) => fitsRule(c.r, c.givens, l));
  const feats = new Map(cands.map((c) => [c, features(c)]));
  const chosen: { c: Candidate; e: number; k: number }[] = [];
  const minD = new Map(cands.map((c) => [c, Infinity]));
  let reused = 0;
  const remaining = new Set(cands);
  while (chosen.length < PER_LEVEL && remaining.size) {
    // El más lejano a lo ya elegido; los originales tienen preferencia hasta el tope.
    let best: Candidate | null = null;
    let bestScore = -1;
    for (const c of remaining) {
      if (c.src === 'v1' && reused >= MAX_REUSE) continue;
      const bonus = c.src === 'v1' ? 1.5 : 1;
      const score = (chosen.length ? minD.get(c)! : 1) * bonus;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) break;
    remaining.delete(best);
    const w = worstCase(best, l);
    if (!w) continue;
    chosen.push({ c: best, ...w });
    if (best.src === 'v1') reused++;
    const f = feats.get(best)!;
    for (const c of remaining) minD.set(c, Math.min(minD.get(c)!, dist2(f, feats.get(c)!)));
  }
  if (chosen.length < PER_LEVEL) throw new Error(`Solo ${chosen.length} tableros para el nivel ${l}`);

  bank[LEVEL_DIFFICULTY[l]] = chosen
    .map(({ c, e, k }) => ({
      p: c.key,
      s: c.s.join(''),
      h: c.r.hardest ?? '',
      e,
      k,
      o: Math.round(c.r.avgOptions * 10) / 10,
      m: mediumSteps(c.r),
      src: c.src,
    }))
    .sort((a, b) => a.e - b.e || b.o - a.o);
  console.log(`${DIFFICULTY_LABEL[LEVEL_DIFFICULTY[l]]}: ${chosen.length} elegidos (${reused} del banco original)`);
}

// ---- 4. Verificación final de unicidad (búsqueda exhaustiva) --------------

for (const [key, list] of Object.entries(bank)) {
  for (const { p, s } of list) {
    const res = countSolutions(parseGrid(p), 2);
    if (res.count !== 1 || res.solution!.join('') !== s) throw new Error(`Tablero no único en ${key}: ${p}`);
  }
}

writeFileSync(new URL('../src/data/bank.json', import.meta.url), JSON.stringify(bank) + '\n');
console.log(`\nListo en ${((Date.now() - started) / 1000).toFixed(0)} s.`);

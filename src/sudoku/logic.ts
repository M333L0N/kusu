// Resolutor "humano". En cada estado busca la deducción más sencilla disponible,
// la aplica y vuelve a empezar desde la más sencilla. Cada paso queda descrito
// (técnica, casillas, dígitos, eliminaciones y premisas) para poder calificar
// tableros y para explicar pistas al jugador.
import { ALL, BOXES, COLS, PEERS, ROWS, UNITS, bit, boxOf, colOf, popcount, rowOf, sees } from './core.ts';

export type Level = 1 | 2 | 3 | 4 | 5;

export type Technique =
  | 'full-house'
  | 'hidden-single-box'
  | 'hidden-single-line'
  | 'naked-single'
  | 'pointing'
  | 'claiming'
  | 'naked-pair'
  | 'hidden-pair'
  | 'naked-triple'
  | 'hidden-triple'
  | 'x-wing'
  | 'xy-wing'
  | 'xyz-wing'
  | 'swordfish'
  | 'naked-quad'
  | 'hidden-quad';

/**
 * Nivel mínimo en que cada técnica está permitida.
 * 1 Fácil · 2 Medio · 3 Difícil · 4 Avanzado · 5 Experto
 */
export const TECHNIQUE_LEVEL: Record<Technique, Level> = {
  'full-house': 1,
  'hidden-single-box': 1,
  'hidden-single-line': 2,
  'naked-single': 2,
  pointing: 3,
  claiming: 3,
  'naked-pair': 3,
  'hidden-pair': 4,
  'naked-triple': 4,
  'hidden-triple': 4,
  'x-wing': 5,
  'xy-wing': 5,
  'xyz-wing': 5,
  swordfish: 5,
  // Cuartetos: un cuarteto en una unidad con ≤7 casillas libres equivale a un par o
  // trío complementario (que se encuentra antes). Solo aportan algo en unidades con
  // 8–9 casillas libres, donde son tan difíciles de ver como un pez: van en Experto.
  'naked-quad': 5,
  'hidden-quad': 5,
};

export const TECHNIQUE_NAME: Record<Technique, string> = {
  'full-house': 'Último número de una región',
  'hidden-single-box': 'Único lugar en un bloque',
  'hidden-single-line': 'Único lugar en una fila o columna',
  'naked-single': 'Único candidato',
  pointing: 'Candidatos bloqueados (apuntando)',
  claiming: 'Candidatos bloqueados (reclamando)',
  'naked-pair': 'Par desnudo',
  'hidden-pair': 'Par oculto',
  'naked-triple': 'Trío desnudo',
  'hidden-triple': 'Trío oculto',
  'x-wing': 'X-Wing',
  'xy-wing': 'XY-Wing',
  'xyz-wing': 'XYZ-Wing',
  swordfish: 'Swordfish',
  'naked-quad': 'Cuarteto desnudo',
  'hidden-quad': 'Cuarteto oculto',
};

export const isPlacement = (t: Technique) => TECHNIQUE_LEVEL[t] <= 2;

export interface Pair {
  cell: number;
  digit: number;
}

export interface Step {
  technique: Technique;
  /** Colocación (técnicas de nivel 1–2). */
  place?: Pair;
  /** Candidatos eliminados (técnicas de nivel 3+). */
  elims: Pair[];
  /** Unidades implicadas (índices de UNITS). Para peces: líneas base. */
  units: number[];
  /** Peces: líneas que cubren. */
  cover?: number[];
  digits: number[];
  /** Casillas que forman el patrón. */
  cells: number[];
  /** Ausencias de candidatos en las que se apoya la deducción. */
  premises: Pair[];
}

// ---- Tablero con candidatos ----------------------------------------------

export class Board {
  g: number[];
  c: number[];
  constructor(values: readonly number[]) {
    this.g = values.slice();
    this.c = new Array(81).fill(0);
    for (let i = 0; i < 81; i++) {
      if (this.g[i]) continue;
      let used = 0;
      for (const p of PEERS[i]) if (this.g[p]) used |= bit(this.g[p]);
      this.c[i] = ALL & ~used;
    }
  }
  place(i: number, d: number) {
    this.g[i] = d;
    this.c[i] = 0;
    for (const p of PEERS[i]) this.c[p] &= ~bit(d);
  }
  solved() {
    return this.g.every((v) => v !== 0);
  }
  broken() {
    for (let i = 0; i < 81; i++) if (!this.g[i] && !this.c[i]) return true;
    for (const unit of UNITS) {
      let seen = 0;
      let reach = 0;
      for (const i of unit) {
        if (this.g[i]) {
          if (seen & bit(this.g[i])) return true;
          seen |= bit(this.g[i]);
        } else reach |= this.c[i];
      }
      if ((seen | reach) !== ALL) return true;
    }
    return false;
  }
}

export function applyStep(b: Board, s: Step) {
  if (s.place) b.place(s.place.cell, s.place.digit);
  for (const e of s.elims) b.c[e.cell] &= ~bit(e.digit);
}

// ---- Utilidades -----------------------------------------------------------

function combinations<T>(items: T[], k: number): T[][] {
  const out: T[][] = [];
  const pick = (start: number, acc: T[]) => {
    if (acc.length === k) {
      out.push(acc.slice());
      return;
    }
    for (let j = start; j < items.length; j++) {
      acc.push(items[j]);
      pick(j + 1, acc);
      acc.pop();
    }
  };
  pick(0, []);
  return out;
}

const digitsIn = (m: number) => {
  const out: number[] = [];
  for (let d = 1; d <= 9; d++) if (m & bit(d)) out.push(d);
  return out;
};

/** Eliminaciones de `mask` en `cells` (solo donde hay candidato). */
function elimsOf(b: Board, cells: Iterable<number>, mask: number): Pair[] {
  const out: Pair[] = [];
  for (const i of cells) {
    if (b.g[i]) continue;
    for (const d of digitsIn(b.c[i] & mask)) out.push({ cell: i, digit: d });
  }
  return out;
}

/** Premisas "el dígito d no está en estas casillas libres". */
const absent = (b: Board, cells: Iterable<number>, digits: number[]): Pair[] => {
  const out: Pair[] = [];
  for (const i of cells) if (!b.g[i]) for (const d of digits) out.push({ cell: i, digit: d });
  return out;
};

const placedIn = (b: Board, unit: number[]) => unit.reduce((m, i) => (b.g[i] ? m | bit(b.g[i]) : m), 0);

// ---- Técnicas de colocación ----------------------------------------------

function* fullHouse(b: Board): Generator<Step> {
  for (let u = 0; u < 27; u++) {
    const empty = UNITS[u].filter((i) => !b.g[i]);
    if (empty.length !== 1) continue;
    const x = empty[0];
    const m = ALL & ~placedIn(b, UNITS[u]);
    if (popcount(m) !== 1 || !(b.c[x] & m)) continue;
    const d = 32 - Math.clz32(m);
    yield { technique: 'full-house', place: { cell: x, digit: d }, elims: [], units: [u], digits: [d], cells: [x], premises: [] };
  }
}

function* hiddenSingle(b: Board, from: number, to: number, technique: Technique): Generator<Step> {
  for (let u = from; u < to; u++) {
    const unit = UNITS[u];
    const placed = placedIn(b, unit);
    for (let d = 1; d <= 9; d++) {
      if (placed & bit(d)) continue;
      let where = -1;
      let n = 0;
      for (const i of unit) {
        if (b.c[i] & bit(d)) {
          n++;
          where = i;
        }
      }
      if (n !== 1) continue;
      const others = unit.filter((i) => i !== where);
      yield {
        technique,
        place: { cell: where, digit: d },
        elims: [],
        units: [u],
        digits: [d],
        cells: [where],
        premises: absent(b, others, [d]),
      };
    }
  }
}

function* nakedSingle(b: Board): Generator<Step> {
  for (let i = 0; i < 81; i++) {
    if (b.g[i] || popcount(b.c[i]) !== 1) continue;
    const d = 32 - Math.clz32(b.c[i]);
    yield {
      technique: 'naked-single',
      place: { cell: i, digit: d },
      elims: [],
      units: [18 + boxOf(i)],
      digits: [d],
      cells: [i],
      premises: digitsIn(ALL & ~bit(d)).map((e) => ({ cell: i, digit: e })),
    };
  }
}

// ---- Técnicas de eliminación ---------------------------------------------

function* pointing(b: Board): Generator<Step> {
  for (let k = 0; k < 9; k++) {
    const box = BOXES[k];
    for (let d = 1; d <= 9; d++) {
      const cells = box.filter((i) => b.c[i] & bit(d));
      if (cells.length < 2) continue;
      for (const [lineOf, lines, base] of [
        [rowOf, ROWS, 0],
        [colOf, COLS, 9],
      ] as const) {
        const l = lineOf(cells[0]);
        if (!cells.every((i) => lineOf(i) === l)) continue;
        const elims = elimsOf(b, lines[l].filter((i) => boxOf(i) !== k), bit(d));
        if (!elims.length) continue;
        yield {
          technique: 'pointing',
          elims,
          units: [18 + k, base + l],
          digits: [d],
          cells,
          premises: absent(b, box.filter((i) => lineOf(i) !== l), [d]),
        };
      }
    }
  }
}

function* claiming(b: Board): Generator<Step> {
  for (let u = 0; u < 18; u++) {
    const line = UNITS[u];
    for (let d = 1; d <= 9; d++) {
      const cells = line.filter((i) => b.c[i] & bit(d));
      if (cells.length < 2) continue;
      const k = boxOf(cells[0]);
      if (!cells.every((i) => boxOf(i) === k)) continue;
      const elims = elimsOf(b, BOXES[k].filter((i) => !line.includes(i)), bit(d));
      if (!elims.length) continue;
      yield {
        technique: 'claiming',
        elims,
        units: [u, 18 + k],
        digits: [d],
        cells,
        premises: absent(b, line.filter((i) => boxOf(i) !== k), [d]),
      };
    }
  }
}

function* nakedSubset(b: Board, size: number, technique: Technique): Generator<Step> {
  for (let u = 0; u < 27; u++) {
    const unit = UNITS[u];
    const open = unit.filter((i) => !b.g[i] && popcount(b.c[i]) >= 2 && popcount(b.c[i]) <= size);
    if (open.length < size) continue;
    for (const combo of combinations(open, size)) {
      let union = 0;
      for (const i of combo) union |= b.c[i];
      if (popcount(union) !== size) continue;
      const elims = elimsOf(b, unit.filter((i) => !combo.includes(i)), union);
      if (!elims.length) continue;
      yield {
        technique,
        elims,
        units: [u],
        digits: digitsIn(union),
        cells: combo,
        premises: absent(b, combo, digitsIn(ALL & ~union)),
      };
    }
  }
}

function* hiddenSubset(b: Board, size: number, technique: Technique): Generator<Step> {
  for (let u = 0; u < 27; u++) {
    const unit = UNITS[u];
    const digits: number[] = [];
    const pos: Record<number, number[]> = {};
    for (let d = 1; d <= 9; d++) {
      const cells = unit.filter((i) => b.c[i] & bit(d));
      if (cells.length >= 2 && cells.length <= size) {
        digits.push(d);
        pos[d] = cells;
      }
    }
    if (digits.length < size) continue;
    for (const combo of combinations(digits, size)) {
      const cells = new Set<number>();
      for (const d of combo) pos[d].forEach((i) => cells.add(i));
      if (cells.size !== size) continue;
      const keep = combo.reduce((m, d) => m | bit(d), 0);
      const elims = elimsOf(b, cells, ALL & ~keep);
      if (!elims.length) continue;
      const list = [...cells].sort((a, c) => a - c);
      yield {
        technique,
        elims,
        units: [u],
        digits: combo,
        cells: list,
        premises: absent(b, unit.filter((i) => !cells.has(i)), combo),
      };
    }
  }
}

/** X-Wing (2) y Swordfish (3), con filas o columnas como base. */
function* fish(b: Board, size: number, technique: Technique): Generator<Step> {
  for (let d = 1; d <= 9; d++) {
    const m = bit(d);
    for (const [base, cover, coverIdx, baseOffset, coverOffset] of [
      [ROWS, COLS, colOf, 0, 9],
      [COLS, ROWS, rowOf, 9, 0],
    ] as const) {
      const lines: { k: number; idx: number[] }[] = [];
      base.forEach((line, k) => {
        const cells = line.filter((i) => b.c[i] & m);
        if (cells.length >= 2 && cells.length <= size) lines.push({ k, idx: cells.map(coverIdx) });
      });
      if (lines.length < size) continue;
      for (const combo of combinations(lines, size)) {
        const coverSet = new Set<number>();
        combo.forEach((l) => l.idx.forEach((x) => coverSet.add(x)));
        if (coverSet.size !== size) continue;
        const baseCells = new Set(combo.flatMap((l) => base[l.k]));
        const targets = [...coverSet].flatMap((x) => cover[x]).filter((i) => !baseCells.has(i));
        const elims = elimsOf(b, targets, m);
        if (!elims.length) continue;
        const coverList = [...coverSet].sort((a, c) => a - c);
        yield {
          technique,
          elims,
          units: combo.map((l) => baseOffset + l.k),
          cover: coverList.map((x) => coverOffset + x),
          digits: [d],
          cells: [...baseCells].filter((i) => b.c[i] & m),
          premises: absent(
            b,
            [...baseCells].filter((i) => !coverSet.has(coverIdx(i))),
            [d],
          ),
        };
      }
    }
  }
}

function* xyWing(b: Board): Generator<Step> {
  const bivalue: number[] = [];
  for (let i = 0; i < 81; i++) if (!b.g[i] && popcount(b.c[i]) === 2) bivalue.push(i);
  for (const pivot of bivalue) {
    const pm = b.c[pivot];
    const wings = bivalue.filter((w) => w !== pivot && sees(pivot, w) && popcount(b.c[w] & pm) === 1);
    for (let x = 0; x < wings.length; x++) {
      for (let y = x + 1; y < wings.length; y++) {
        const a = wings[x];
        const c = wings[y];
        if ((b.c[a] & pm) === (b.c[c] & pm)) continue;
        const z = b.c[a] & ~pm;
        if (z !== (b.c[c] & ~pm) || popcount(z) !== 1) continue;
        const targets: number[] = [];
        for (let i = 0; i < 81; i++) if (i !== a && i !== c && i !== pivot && sees(i, a) && sees(i, c)) targets.push(i);
        const elims = elimsOf(b, targets, z);
        if (!elims.length) continue;
        yield {
          technique: 'xy-wing',
          elims,
          units: [],
          digits: [32 - Math.clz32(z)],
          cells: [pivot, a, c],
          premises: [pivot, a, c].flatMap((i) => absent(b, [i], digitsIn(ALL & ~b.c[i]))),
        };
      }
    }
  }
}

function* xyzWing(b: Board): Generator<Step> {
  for (let pivot = 0; pivot < 81; pivot++) {
    if (b.g[pivot] || popcount(b.c[pivot]) !== 3) continue;
    const pm = b.c[pivot];
    const wings = PEERS[pivot].filter((w) => !b.g[w] && popcount(b.c[w]) === 2 && (b.c[w] & ~pm) === 0);
    for (let x = 0; x < wings.length; x++) {
      for (let y = x + 1; y < wings.length; y++) {
        const a = wings[x];
        const c = wings[y];
        if (b.c[a] === b.c[c]) continue;
        const z = b.c[a] & b.c[c];
        if (popcount(z) !== 1) continue;
        const targets = PEERS[pivot].filter((i) => i !== a && i !== c && sees(i, a) && sees(i, c));
        const elims = elimsOf(b, targets, z);
        if (!elims.length) continue;
        yield {
          technique: 'xyz-wing',
          elims,
          units: [],
          digits: [32 - Math.clz32(z)],
          cells: [pivot, a, c],
          premises: [pivot, a, c].flatMap((i) => absent(b, [i], digitsIn(ALL & ~b.c[i]))),
        };
      }
    }
  }
}

/** De la más sencilla a la más compleja. */
const FINDERS: [Technique, (b: Board) => Generator<Step>][] = [
  ['full-house', fullHouse],
  ['hidden-single-box', (b) => hiddenSingle(b, 18, 27, 'hidden-single-box')],
  ['hidden-single-line', (b) => hiddenSingle(b, 0, 18, 'hidden-single-line')],
  ['naked-single', nakedSingle],
  ['pointing', pointing],
  ['claiming', claiming],
  ['naked-pair', (b) => nakedSubset(b, 2, 'naked-pair')],
  ['hidden-pair', (b) => hiddenSubset(b, 2, 'hidden-pair')],
  ['naked-triple', (b) => nakedSubset(b, 3, 'naked-triple')],
  ['hidden-triple', (b) => hiddenSubset(b, 3, 'hidden-triple')],
  ['x-wing', (b) => fish(b, 2, 'x-wing')],
  ['xy-wing', xyWing],
  ['xyz-wing', xyzWing],
  ['swordfish', (b) => fish(b, 3, 'swordfish')],
  ['naked-quad', (b) => nakedSubset(b, 4, 'naked-quad')],
  ['hidden-quad', (b) => hiddenSubset(b, 4, 'hidden-quad')],
];

export const TECHNIQUES: Technique[] = FINDERS.map(([t]) => t);

/** La deducción más sencilla disponible (una sola instancia) con técnicas de nivel ≤ maxLevel. */
export function findStep(b: Board, maxLevel: Level = 5): Step | null {
  for (const [t, fn] of FINDERS) {
    if (TECHNIQUE_LEVEL[t] > maxLevel) continue;
    const first = fn(b).next();
    if (!first.done) return first.value;
  }
  return null;
}

/** Todas las instancias de la técnica más sencilla disponible. */
export function findRound(b: Board, maxLevel: Level = 5): Step[] {
  for (const [t, fn] of FINDERS) {
    if (TECHNIQUE_LEVEL[t] > maxLevel) continue;
    const all = [...fn(b)];
    if (all.length) return all;
  }
  return [];
}

/** Cuántas casillas distintas se pueden colocar ahora mismo con las colocaciones permitidas. */
function placementOptions(b: Board, maxLevel: Level): number {
  const cells = new Set<number>();
  const lineSingles = maxLevel >= 2;
  for (let u = 0; u < 27; u++) {
    const empty = UNITS[u].filter((i) => !b.g[i]);
    if (empty.length === 1) cells.add(empty[0]);
    if (u < 18 && !lineSingles) continue;
    for (let d = 1; d <= 9; d++) {
      const where = empty.filter((i) => b.c[i] & bit(d));
      if (where.length === 1) cells.add(where[0]);
    }
  }
  if (lineSingles) for (let i = 0; i < 81; i++) if (!b.g[i] && popcount(b.c[i]) === 1) cells.add(i);
  return cells.size;
}

// ---- Calificación ---------------------------------------------------------
//
// Se resuelve por rondas: en cada ronda se aplican a la vez TODAS las instancias de la
// técnica más sencilla disponible y luego se vuelve a empezar por la más sencilla.
// Así el recorrido no depende del orden en que se exploran filas y columnas, y las
// métricas son idénticas para cualquier transformación del tablero (simetrías,
// permutación de dígitos), que es justo lo que hace el juego al servir un tablero.

export interface GradeResult {
  solved: boolean;
  /** Nivel de la técnica más difícil usada (0 si no se resolvió). */
  level: 0 | Level;
  hardest: Technique | null;
  techniques: Technique[];
  /** Rondas en las que se usó cada técnica. */
  counts: Partial<Record<Technique, number>>;
  placementRounds: number;
  /** Veces que hubo que recurrir a técnicas de eliminación (rondas de nivel 3+). */
  eliminations: number;
  /** Mayor racha de rondas de eliminación seguidas antes de poder colocar un número. */
  maxStreak: number;
  /** Media y mínimo de casillas colocables en cada ronda de colocación. */
  avgOptions: number;
  minOptions: number;
  grid: number[];
}

export function grade(grid: readonly number[], maxLevel: Level = 5): GradeResult {
  const b = new Board(grid);
  const counts: Partial<Record<Technique, number>> = {};
  let level: Level = 1;
  let placementRounds = 0;
  let eliminations = 0;
  let streak = 0;
  let maxStreak = 0;
  let optionsSum = 0;
  let minOptions = Infinity;
  while (!b.solved()) {
    if (b.broken()) break;
    const round = findRound(b, maxLevel);
    if (!round.length) break;
    const t = round[0].technique;
    if (round[0].place) {
      const opts = placementOptions(b, maxLevel);
      optionsSum += opts;
      minOptions = Math.min(minOptions, opts);
      placementRounds++;
      streak = 0;
      for (const s of round) if (!b.g[s.place!.cell]) b.place(s.place!.cell, s.place!.digit);
    } else {
      eliminations++;
      streak++;
      maxStreak = Math.max(maxStreak, streak);
      for (const s of round) applyStep(b, s);
    }
    counts[t] = (counts[t] ?? 0) + 1;
    level = Math.max(level, TECHNIQUE_LEVEL[t]) as Level;
  }
  const solved = b.solved() && !b.broken();
  const techniques = TECHNIQUES.filter((t) => counts[t]);
  return {
    solved,
    level: solved ? level : 0,
    hardest: techniques.length ? techniques[techniques.length - 1] : null,
    techniques,
    counts,
    placementRounds,
    eliminations,
    maxStreak,
    avgOptions: placementRounds ? optionsSum / placementRounds : 0,
    minOptions: placementRounds ? minOptions : 0,
    grid: b.g,
  };
}

/** Resoluble con las técnicas de nivel ≤ maxLevel (más rápido que `grade`: una instancia por paso). */
export function solvable(grid: readonly number[], maxLevel: Level): boolean {
  const b = new Board(grid);
  while (!b.solved()) {
    if (b.broken()) return false;
    const s = findStep(b, maxLevel);
    if (!s) return false;
    applyStep(b, s);
  }
  return !b.broken();
}

/**
 * Clasifica en el primer nivel cuyo conjunto de técnicas resuelve el tablero.
 * Las métricas corresponden a la resolución con ese conjunto.
 */
export function classify(grid: readonly number[]): GradeResult {
  for (let l = 1 as Level; l <= 5; l = (l + 1) as Level) {
    const r = grade(grid, l);
    if (r.solved) return { ...r, level: l };
  }
  return grade(grid, 5);
}

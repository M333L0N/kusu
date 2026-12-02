// Pistas en dos pasos, calculadas desde el estado actual con el mismo resolutor
// que califica los tableros.
//  1. Orientar: una zona y qué buscar.
//  2. Explicar la deducción concreta y resaltar las casillas relevantes.
// Las notas del jugador no se usan para deducir (pueden estar incompletas): los
// candidatos se calculan a partir de los números escritos.
import { ALL, BOXES, PEERS, UNITS, bit, boxOf, colOf, rowOf } from './core.ts';
import { Board, TECHNIQUE_NAME, applyStep, findStep, type Pair, type Step, type Technique } from './logic.ts';

export interface HintView {
  text: string;
  /** Zona general (fondo suave). */
  zone: number[];
  /** Casillas que justifican la deducción. */
  focus: number[];
  /** Casilla donde va el número (o la entrada incorrecta). */
  target: number | null;
  /** Casillas donde se descarta algún candidato. */
  elim: number[];
}

export interface Hint {
  kind: 'deduction' | 'error' | 'none';
  technique?: Technique;
  first: HintView & { action: string };
  second: HintView;
  placement?: Pair;
  /** Pasos de eliminación necesarios antes de la colocación. */
  chain?: Step[];
}

export interface HintInput {
  givens: readonly number[];
  values: readonly number[];
  solution: readonly number[];
  notes?: readonly number[];
  /** Casillas editadas, de la más reciente a la más antigua (para elegir qué error señalar). */
  recent?: readonly number[];
}

// ---- Redacción ------------------------------------------------------------

const BOX_NAME = [
  'superior izquierdo',
  'superior central',
  'superior derecho',
  'central izquierdo',
  'central',
  'central derecho',
  'inferior izquierdo',
  'inferior central',
  'inferior derecho',
];

const isBox = (u: number) => u >= 18;
export const unitName = (u: number) =>
  u < 9 ? `la fila ${u + 1}` : u < 18 ? `la columna ${u - 8}` : u === 22 ? 'el bloque central' : `el bloque ${BOX_NAME[u - 18]}`;
const en = (u: number) => `en ${unitName(u)}`;
const de = (u: number) => (isBox(u) ? `del ${unitName(u).slice(3)}` : `de ${unitName(u)}`);
const a = (u: number) => (isBox(u) ? `al ${unitName(u).slice(3)}` : `a ${unitName(u)}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const cellShort = (i: number) => `F${rowOf(i) + 1}C${colOf(i) + 1}`;
export const cellLong = (i: number) => `la casilla de la fila ${rowOf(i) + 1}, columna ${colOf(i) + 1}`;

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}
const cells = (xs: number[]) => list([...new Set(xs)].sort((p, q) => p - q).map(cellShort));
const digits = (ds: number[]) => list([...ds].sort().map(String));
const NUM = ['', 'una', 'dos', 'tres', 'cuatro'];

function unitsList(us: number[]): string {
  const rows = us.filter((u) => u < 9).map((u) => u + 1);
  const cols = us.filter((u) => u >= 9 && u < 18).map((u) => u - 8);
  if (rows.length) return `las filas ${list(rows.map(String))}`;
  return `las columnas ${list(cols.map(String))}`;
}

function elimText(pairs: Pair[]): string {
  const byDigit = new Map<number, number[]>();
  for (const p of pairs) byDigit.set(p.digit, [...(byDigit.get(p.digit) ?? []), p.cell]);
  return list([...byDigit].sort((x, y) => x[0] - y[0]).map(([d, cs]) => `el ${d} en ${cells(cs)}`));
}

const key = (p: Pair) => p.cell * 10 + p.digit;
const unitCells = (us: number[]) => [...new Set(us.flatMap((u) => UNITS[u]))];

/** Candidatos de una casilla del patrón, deducidos de sus premisas. */
function candsOf(s: Step, cell: number): number[] {
  const out = s.premises.filter((p) => p.cell === cell).reduce((m, p) => m & ~bit(p.digit), ALL);
  const ds: number[] = [];
  for (let d = 1; d <= 9; d++) if (out & bit(d)) ds.push(d);
  return ds;
}

// ---- Cálculo --------------------------------------------------------------

export function computeHint(input: HintInput): Hint | null {
  const { givens, values, solution } = input;
  if (values.every((v, i) => v === solution[i])) return null;

  // 1. Entradas incorrectas: con ellas no se puede terminar. Se ofrece señalarlas primero.
  const wrong = values.flatMap((v, i) => (v && !givens[i] && v !== solution[i] ? [i] : []));
  if (wrong.length) {
    const x = input.recent?.find((i) => wrong.includes(i)) ?? wrong[0];
    const more = wrong.length - 1;
    return {
      kind: 'error',
      first: {
        text:
          wrong.length === 1
            ? 'Hay un número que no encaja con la solución, y con él no se puede terminar el tablero. ¿Quieres que lo señale antes de seguir?'
            : `Hay ${wrong.length} números que no encajan con la solución, y con ellos no se puede terminar el tablero. ¿Quieres que te señale uno antes de seguir?`,
        action: 'Señalarlo',
        zone: [],
        focus: [],
        target: null,
        elim: [],
      },
      second: {
        text:
          `El ${values[x]} de ${cellLong(x)} no es correcto. Bórralo y vuelve a pedir una pista si la necesitas.` +
          (more ? ` Hay ${more === 1 ? 'otro número incorrecto' : `${more} números incorrectos más`}.` : ''),
        zone: [],
        focus: [],
        target: x,
        elim: [],
      },
    };
  }

  // 2. Siguiente deducción: pasos de eliminación hasta la primera colocación.
  const start = new Board(values);
  const b = new Board(values);
  const chain: Step[] = [];
  let placement: Step | null = null;
  for (let guard = 0; guard < 300 && !placement; guard++) {
    const s = findStep(b, 5);
    if (!s) break;
    if (s.place) placement = s;
    else {
      chain.push(s);
      applyStep(b, s);
    }
  }
  if (!placement) {
    const none: HintView = { text: 'No encuentro una deducción con las técnicas disponibles.', zone: [], focus: [], target: null, elim: [] };
    return { kind: 'none', first: { ...none, action: '' }, second: none };
  }

  // 3. Quedarse solo con las eliminaciones de las que depende la colocación.
  const elimBy = new Map<number, number>();
  chain.forEach((s, i) => s.elims.forEach((e) => elimBy.has(key(e)) || elimBy.set(key(e), i)));
  const needed = new Set(placement.premises.map(key).filter((k) => elimBy.has(k)));
  const used: boolean[] = chain.map(() => false);
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!chain[i].elims.some((e) => needed.has(key(e)))) continue;
    used[i] = true;
    for (const p of chain[i].premises) if ((elimBy.get(key(p)) ?? Infinity) < i) needed.add(key(p));
  }
  const relevant = chain.filter((_, i) => used[i]);

  // Testigo "libre": un número ya escrito que impide el dígito en esa casilla.
  const witness = (cell: number, d: number) => PEERS[cell].find((p) => start.g[p] === d) ?? -1;

  const lines: string[] = [];
  const focus = new Set<number>();
  const elim = new Set<number>();
  for (const s of relevant) {
    const shown = s.elims.filter((e) => needed.has(key(e)));
    shown.forEach((e) => elim.add(e.cell));
    s.cells.forEach((c) => focus.add(c));
    lines.push(explainElimination(s, shown));
  }

  const { cell: x, digit: d } = placement.place!;
  const placeLine = explainPlacement(placement, start, witness, needed, focus, relevant.length);
  lines.push(relevant.length ? `Con eso, ${placeLine.charAt(0).toLowerCase()}${placeLine.slice(1)}` : placeLine);
  const notes = input.notes?.[x] ?? 0;
  if (notes && !(notes & bit(d))) lines.push(`Ojo: tus notas de esa casilla no incluyen el ${d}.`);
  lines.push(`Puedes escribir el ${d} en ${cellShort(x)}.`);

  const opener = relevant[0] ?? placement;
  const zone1 = orientZone(opener);
  return {
    kind: 'deduction',
    technique: opener.technique,
    placement: placement.place,
    chain: relevant,
    first: {
      text:
        orientText(opener) +
        (relevant.length
          ? ' Es el primer paso: después podrás colocar un número. Anotar los candidatos de esa zona ayuda a verlo.'
          : ''),
      action: 'Ver la jugada',
      zone: zone1,
      focus: [],
      target: null,
      elim: [],
    },
    second: {
      text: lines.join(' '),
      zone: placementZone(placement),
      focus: [...focus].filter((c) => c !== x),
      target: x,
      elim: [...elim].filter((c) => c !== x),
    },
  };
}

// ---- Paso 1: orientar -----------------------------------------------------

function orientZone(s: Step): number[] {
  switch (s.technique) {
    case 'naked-single':
      return BOXES[boxOf(s.place!.cell)];
    case 'xy-wing':
    case 'xyz-wing':
      return unitCells([rowOf(s.cells[0]), 9 + colOf(s.cells[0]), 18 + boxOf(s.cells[0])]);
    case 'pointing':
    case 'claiming':
      return UNITS[s.units[0]];
    default:
      return unitCells(s.units);
  }
}

function orientText(s: Step): string {
  const d = s.digits[0];
  const n = s.cells.length;
  switch (s.technique) {
    case 'full-house':
      return `Mira ${unitName(s.units[0])}: le falta un solo número.`;
    case 'hidden-single-box':
    case 'hidden-single-line':
      return `Busca dónde puede ir el ${d} ${en(s.units[0])}.`;
    case 'naked-single':
      return `${cap(en(18 + boxOf(s.place!.cell)))} hay una casilla que solo admite un número. Revisa qué números ve cada casilla libre en su fila, columna y bloque.`;
    case 'pointing':
      return `Fíjate dónde puede ir el ${d} ${en(s.units[0])}: todas sus posiciones posibles quedan en una misma línea.`;
    case 'claiming':
      return `Fíjate dónde puede ir el ${d} ${en(s.units[0])}: solo puede ir dentro de un mismo bloque.`;
    case 'naked-pair':
    case 'naked-triple':
    case 'naked-quad':
      return `${cap(en(s.units[0]))} hay ${NUM[n]} casillas que solo admiten los mismos ${NUM[n]} números.`;
    case 'hidden-pair':
    case 'hidden-triple':
    case 'hidden-quad':
      return `${cap(en(s.units[0]))} hay ${NUM[s.digits.length]} números que solo caben en las mismas ${NUM[s.digits.length]} casillas.`;
    case 'x-wing':
    case 'swordfish':
      return `Mira dónde puede ir el ${d} en ${unitsList(s.units)}: sus posiciones se alinean (${TECHNIQUE_NAME[s.technique]}).`;
    case 'xy-wing':
    case 'xyz-wing':
      return `Busca un ${TECHNIQUE_NAME[s.technique]} que parte de ${cellShort(s.cells[0])}, una casilla con ${NUM[candsOf(s, s.cells[0]).length]} candidatos.`;
  }
}

// ---- Paso 2: explicar -----------------------------------------------------

function explainElimination(s: Step, shown: Pair[]): string {
  const d = s.digits[0];
  const where = elimText(shown);
  switch (s.technique) {
    case 'pointing':
      return `${cap(en(s.units[0]))}, el ${d} solo puede ir en ${unitName(s.units[1])} (${cells(s.cells)}), así que no puede estar en el resto ${de(s.units[1])}: se descarta ${where}.`;
    case 'claiming':
      return `${cap(en(s.units[0]))}, el ${d} solo puede ir dentro ${de(s.units[1])} (${cells(s.cells)}), así que se descarta en las demás casillas de ese bloque: ${where}.`;
    case 'naked-pair':
    case 'naked-triple':
    case 'naked-quad':
      return `${cap(en(s.units[0]))}, las casillas ${cells(s.cells)} solo admiten ${digits(s.digits)}. Esos ${NUM[s.digits.length]} números tienen que quedar en esas casillas, así que se descartan en el resto ${de(s.units[0])}: ${where}.`;
    case 'hidden-pair':
    case 'hidden-triple':
    case 'hidden-quad':
      return `${cap(en(s.units[0]))}, los números ${digits(s.digits)} solo caben en ${cells(s.cells)}. Esas casillas quedan reservadas para ellos, así que pierden sus otros candidatos: se descarta ${where}.`;
    case 'x-wing':
    case 'swordfish': {
      const lines = s.units[0] < 9 ? 'filas' : 'columnas';
      return `En ${unitsList(s.units)}, el ${d} solo puede ir en ${unitsList(s.cover!)} (${TECHNIQUE_NAME[s.technique]}). Cada una de esas ${lines} necesita su ${d} en una de ellas, así que el ${d} no puede estar en otro lugar ${s.cover!.length === 2 ? 'de esas dos' : 'de esas tres'} ${lines === 'filas' ? 'columnas' : 'filas'}: se descarta ${where}.`;
    }
    case 'xy-wing': {
      const [p, w1, w2] = s.cells;
      const pc = candsOf(s, p);
      const z = d;
      const x1 = candsOf(s, w1).find((v) => v !== z)!;
      const x2 = candsOf(s, w2).find((v) => v !== z)!;
      return `${cellShort(p)} solo admite ${digits(pc)}. Si es ${x1}, ${cellShort(w1)} tiene que ser ${z}; si es ${x2}, lo será ${cellShort(w2)}. En cualquier caso una de las dos es ${z} (XY-Wing), así que se descarta ${where}, que ve a ambas.`;
    }
    case 'xyz-wing': {
      const [p, w1, w2] = s.cells;
      return `${cellShort(p)} admite ${digits(candsOf(s, p))}; ${cellShort(w1)} admite ${digits(candsOf(s, w1))} y ${cellShort(w2)} admite ${digits(candsOf(s, w2))}. Sea cual sea el valor de ${cellShort(p)}, una de las tres será ${d} (XYZ-Wing), así que se descarta ${where}, que ve a las tres.`;
    }
    default:
      return '';
  }
}

function explainPlacement(
  s: Step,
  start: Board,
  witness: (cell: number, d: number) => number,
  needed: Set<number>,
  focus: Set<number>,
  steps: number,
): string {
  const { cell: x, digit: d } = s.place!;
  const prev = steps > 1 ? 'lo descartamos en los pasos anteriores' : 'lo descartamos en el paso anterior';
  switch (s.technique) {
    case 'full-house':
      UNITS[s.units[0]].forEach((c) => c !== x && focus.add(c));
      return `${cap(a(s.units[0]))} solo le falta el ${d}: va en ${cellLong(x)}.`;
    case 'hidden-single-box':
    case 'hidden-single-line': {
      const u = s.units[0];
      const others = UNITS[u].filter((c) => c !== x && !start.g[c]);
      const free: number[] = [];
      const chained: number[] = [];
      for (const c of others) {
        const w = witness(c, d);
        if (w >= 0 && !needed.has(c * 10 + d)) {
          free.push(c);
          focus.add(w);
        } else chained.push(c);
      }
      let text = `${cap(en(u))}, el ${d} solo cabe en ${cellLong(x)}`;
      if (free.length) text += `: las demás casillas libres ya ven un ${d} en su fila, columna o bloque`;
      if (chained.length) text += `${free.length ? ', y' : ':'} en ${cells(chained)} ${prev}`;
      return text + '.';
    }
    case 'naked-single': {
      const free: number[] = [];
      const chained: number[] = [];
      for (let e = 1; e <= 9; e++) {
        if (e === d) continue;
        const w = witness(x, e);
        if (w >= 0 && !needed.has(x * 10 + e)) {
          free.push(e);
          focus.add(w);
        } else chained.push(e);
      }
      let text = `${cap(cellLong(x))} solo admite el ${d}`;
      if (free.length) text += `: ya ve ${digits(free)} en su fila, columna o bloque`;
      if (chained.length) text += `${free.length ? ', y' : ':'} ${chained.length === 1 ? `el ${chained[0]} ${prev}` : `los números ${digits(chained)} ${prev.replace('lo ', 'los ')}`}`;
      return text + '.';
    }
    default:
      return '';
  }
}

function placementZone(s: Step): number[] {
  if (s.technique === 'naked-single') return BOXES[boxOf(s.place!.cell)];
  return UNITS[s.units[0]];
}


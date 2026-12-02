// Estructuras básicas del tablero: índices 0..80, fila = i / 9, columna = i % 9.

export const ALL = 0x1ff; // bits 0..8 → dígitos 1..9

export const rowOf = (i: number) => Math.floor(i / 9);
export const colOf = (i: number) => i % 9;
export const boxOf = (i: number) => Math.floor(rowOf(i) / 3) * 3 + Math.floor(colOf(i) / 3);

export const bit = (d: number) => 1 << (d - 1);

export function popcount(m: number): number {
  let c = 0;
  while (m) {
    m &= m - 1;
    c++;
  }
  return c;
}

/** Dígitos (1..9) presentes en una máscara. */
export function digitsOf(m: number): number[] {
  const out: number[] = [];
  for (let d = 1; d <= 9; d++) if (m & bit(d)) out.push(d);
  return out;
}

const rows: number[][] = [];
const cols: number[][] = [];
const boxes: number[][] = [];
for (let k = 0; k < 9; k++) {
  rows.push(Array.from({ length: 9 }, (_, j) => k * 9 + j));
  cols.push(Array.from({ length: 9 }, (_, j) => j * 9 + k));
  const r0 = Math.floor(k / 3) * 3;
  const c0 = (k % 3) * 3;
  boxes.push(Array.from({ length: 9 }, (_, j) => (r0 + Math.floor(j / 3)) * 9 + c0 + (j % 3)));
}
export const ROWS = rows;
export const COLS = cols;
export const BOXES = boxes;
/** 27 unidades: 9 filas, 9 columnas, 9 bloques. */
export const UNITS: number[][] = [...rows, ...cols, ...boxes];

/** Las 20 casillas que comparten fila, columna o bloque con cada casilla. */
export const PEERS: number[][] = Array.from({ length: 81 }, (_, i) => {
  const set = new Set<number>([...rows[rowOf(i)], ...cols[colOf(i)], ...boxes[boxOf(i)]]);
  set.delete(i);
  return [...set];
});

export const sees = (a: number, b: number) =>
  a !== b && (rowOf(a) === rowOf(b) || colOf(a) === colOf(b) || boxOf(a) === boxOf(b));

export function parseGrid(s: string): number[] {
  if (s.length !== 81) throw new Error(`Tablero inválido (${s.length} caracteres)`);
  return [...s].map((ch) => (ch >= '1' && ch <= '9' ? Number(ch) : 0));
}

export const gridToString = (g: readonly number[]) => g.map((v) => (v ? String(v) : '.')).join('');

/** Casillas que participan en una repetición dentro de alguna fila, columna o bloque. */
export function findConflicts(values: readonly number[]): Set<number> {
  const out = new Set<number>();
  for (const unit of UNITS) {
    const seen = new Map<number, number[]>();
    for (const i of unit) {
      const v = values[i];
      if (!v) continue;
      const list = seen.get(v);
      if (list) list.push(i);
      else seen.set(v, [i]);
    }
    for (const list of seen.values()) if (list.length > 1) list.forEach((i) => out.add(i));
  }
  return out;
}

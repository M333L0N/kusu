// Estado de la partida y acciones. Funciones puras sobre un objeto mutable,
// independientes del DOM para poder probarlas.
import bank from '../data/bank.json';
import { PEERS, bit, colOf, findConflicts, parseGrid, rowOf } from '../sudoku/core.ts';
import { applyTransform, randomTransform } from '../sudoku/transform.ts';
import { classify } from '../sudoku/logic.ts';
import { DIFFICULTIES, DIFFICULTY_LABEL, LEVEL_DIFFICULTY, type Difficulty } from '../sudoku/levels.ts';

export { DIFFICULTIES, DIFFICULTY_LABEL, type Difficulty };

/** Estado previo de una casilla, para deshacer. */
export interface CellSnapshot {
  i: number;
  v: number;
  n: number;
}

export interface GameState {
  /** 1: formato original (3 niveles). 2: cinco niveles; mismo contenido. */
  version: 2;
  difficulty: Difficulty;
  /** Índice en el banco (-1 si viene de una partida migrada). */
  puzzleId: number;
  givens: number[];
  solution: number[];
  values: number[];
  /** Máscara de notas por casilla (bit d-1 → dígito d). */
  notes: number[];
  history: CellSnapshot[][];
  selected: number;
  notesMode: boolean;
  completed: boolean;
}

const MAX_HISTORY = 400;
const BANK = bank as unknown as Record<Difficulty, { p: string; s: string }[]>;

export function newGame(difficulty: Difficulty, rng: () => number = Math.random, avoidId?: number): GameState {
  const list = BANK[difficulty];
  let id = Math.floor(rng() * list.length);
  if (id === avoidId && list.length > 1) id = (id + 1) % list.length;
  const t = randomTransform(rng);
  const givens = applyTransform(parseGrid(list[id].p), t);
  const solution = applyTransform(parseGrid(list[id].s), t);
  return {
    version: 2,
    difficulty,
    puzzleId: id,
    givens,
    solution,
    values: givens.slice(),
    notes: new Array(81).fill(0),
    history: [],
    selected: 40,
    notesMode: false,
    completed: false,
  };
}

export const isGiven = (s: GameState, i: number) => s.givens[i] !== 0;

/** Hay progreso que se perdería si se reemplaza la partida. */
export function hasProgress(s: GameState): boolean {
  if (s.completed) return false;
  for (let i = 0; i < 81; i++) if ((!s.givens[i] && s.values[i]) || s.notes[i]) return true;
  return false;
}

function commit(s: GameState, changes: CellSnapshot[]) {
  if (!changes.length) return;
  s.history.push(changes);
  if (s.history.length > MAX_HISTORY) s.history.splice(0, s.history.length - MAX_HISTORY);
}

function checkCompleted(s: GameState) {
  s.completed = s.values.every((v, i) => v === s.solution[i]);
}

export function select(s: GameState, i: number) {
  if (i >= 0 && i < 81) s.selected = i;
}

export function moveSelection(s: GameState, dr: number, dc: number) {
  const r = Math.min(8, Math.max(0, rowOf(s.selected) + dr));
  const c = Math.min(8, Math.max(0, colOf(s.selected) + dc));
  s.selected = r * 9 + c;
}

/** Escribe un número o alterna una nota según el modo. Devuelve true si cambió algo. */
export function input(s: GameState, d: number, asNote = s.notesMode): boolean {
  const i = s.selected;
  if (s.completed || isGiven(s, i) || d < 1 || d > 9) return false;

  if (asNote) {
    if (s.values[i]) return false; // no se anotan casillas con número
    commit(s, [{ i, v: s.values[i], n: s.notes[i] }]);
    s.notes[i] ^= bit(d);
    return true;
  }

  if (s.values[i] === d) return false;
  const changes: CellSnapshot[] = [{ i, v: s.values[i], n: s.notes[i] }];
  s.values[i] = d;
  s.notes[i] = 0;
  // Limpia esa nota en fila, columna y bloque (como en Sudoku.com).
  for (const p of PEERS[i]) {
    if (s.notes[p] & bit(d)) {
      changes.push({ i: p, v: s.values[p], n: s.notes[p] });
      s.notes[p] &= ~bit(d);
    }
  }
  commit(s, changes);
  checkCompleted(s);
  return true;
}

export function erase(s: GameState): boolean {
  const i = s.selected;
  if (s.completed || isGiven(s, i) || (!s.values[i] && !s.notes[i])) return false;
  commit(s, [{ i, v: s.values[i], n: s.notes[i] }]);
  if (s.values[i]) s.values[i] = 0;
  else s.notes[i] = 0;
  return true;
}

export function undo(s: GameState): boolean {
  if (s.completed) return false;
  const changes = s.history.pop();
  if (!changes) return false;
  for (let k = changes.length - 1; k >= 0; k--) {
    const { i, v, n } = changes[k];
    s.values[i] = v;
    s.notes[i] = n;
  }
  s.selected = changes[0].i;
  return true;
}

export function toggleNotesMode(s: GameState) {
  s.notesMode = !s.notesMode;
}

export const conflicts = (s: GameState) => findConflicts(s.values);

/** Cuántas veces está colocado cada dígito (índice 1..9). */
export function digitCounts(s: GameState): number[] {
  const out = new Array(10).fill(0);
  for (const v of s.values) if (v) out[v]++;
  return out;
}

// ---- Persistencia ----------------------------------------------------------

export const STORAGE_KEY = 'kusu:partida:v1';

const isGrid = (a: unknown, max: number) =>
  Array.isArray(a) && a.length === 81 && a.every((x) => Number.isInteger(x) && x >= 0 && x <= max);

/** Valida un estado leído de localStorage; devuelve null si no sirve. */
const isSnapshot = (c: unknown): c is CellSnapshot => {
  const x = c as CellSnapshot;
  return !!x && Number.isInteger(x.i) && x.i >= 0 && x.i < 81 && Number.isInteger(x.v) && x.v >= 0 && x.v <= 9 && Number.isInteger(x.n) && x.n >= 0 && x.n <= 0x1ff;
};

/**
 * Valida un estado leído de localStorage; devuelve null si no sirve.
 * Acepta el formato original (versión 1, tres niveles): conserva tablero, notas,
 * historial de Deshacer y selección, y recalcula la dificultad con el resolutor
 * actual para que la etiqueta corresponda a la escala de cinco niveles.
 */
export function deserialize(raw: string | null): GameState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Omit<GameState, 'version'> & { version: number; difficulty: string };
    if (s.version !== 1 && s.version !== 2) return null;
    if (!isGrid(s.givens, 9) || !isGrid(s.solution, 9) || !isGrid(s.values, 9) || !isGrid(s.notes, 0x1ff))
      return null;
    if (s.givens.some((v, i) => v && (s.values[i] !== v || s.solution[i] !== v))) return null;
    if (s.version === 1) {
      if (!['facil', 'medio', 'dificil'].includes(s.difficulty)) return null;
      const level = classify(s.givens).level;
      s.difficulty = level ? LEVEL_DIFFICULTY[level] : 'experto';
      s.puzzleId = -1;
      s.version = 2;
    } else if (!DIFFICULTIES.includes(s.difficulty as Difficulty)) return null;
    s.history = Array.isArray(s.history)
      ? s.history.filter((h) => Array.isArray(h) && h.length > 0 && h.every(isSnapshot))
      : [];
    if (!Number.isInteger(s.puzzleId)) s.puzzleId = -1;
    s.selected = Number.isInteger(s.selected) && s.selected >= 0 && s.selected < 81 ? s.selected : 40;
    s.notesMode = !!s.notesMode;
    s.completed = s.values.every((v, i) => v === s.solution[i]);
    return s as GameState;
  } catch {
    return null;
  }
}

/** Casillas editadas, de la más reciente a la más antigua (sin repetir). */
export function recentCells(s: GameState): number[] {
  const out: number[] = [];
  for (let k = s.history.length - 1; k >= 0; k--) {
    const i = s.history[k][0].i;
    if (!out.includes(i)) out.push(i);
  }
  return out;
}

export const serialize = (s: GameState) => JSON.stringify(s);

export function loadGame(storage: Storage | undefined = safeStorage()): GameState | null {
  try {
    return deserialize(storage?.getItem(STORAGE_KEY) ?? null);
  } catch {
    return null;
  }
}

export function saveGame(s: GameState, storage: Storage | undefined = safeStorage()) {
  try {
    storage?.setItem(STORAGE_KEY, serialize(s));
  } catch {
    /* almacenamiento lleno o bloqueado: el juego sigue funcionando */
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

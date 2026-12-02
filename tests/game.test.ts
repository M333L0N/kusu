import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import bank from '../src/data/bank.json';
import { bit, parseGrid } from '../src/sudoku/core.ts';
import { countSolutions } from '../src/sudoku/solver.ts';
import { classify, grade, type Level } from '../src/sudoku/logic.ts';
import { computeHint } from '../src/sudoku/hint.ts';
import { DIFFICULTIES, DIFFICULTY_LEVEL, LEVEL_RULES, fitsRule, type Difficulty } from '../src/sudoku/levels.ts';
import { applyTransform, randomTransform } from '../src/sudoku/transform.ts';
import { mulberry32 } from '../src/sudoku/generate.ts';
import {
  type GameState,
  conflicts,
  deserialize,
  erase,
  hasProgress,
  input,
  loadGame,
  newGame,
  recentCells,
  saveGame,
  select,
  serialize,
  undo,
} from '../src/game/state.ts';

type Entry = { p: string; s: string };
const BANK = bank as unknown as Record<Difficulty, Entry[]>;
const emptyCells = (s: GameState) => s.givens.flatMap((v, i) => (v ? [] : [i]));

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

describe('banco de tableros', () => {
  it('tiene 5 niveles, solución única y el nivel anunciado', () => {
    expect(Object.keys(BANK)).toEqual(DIFFICULTIES);
    for (const d of DIFFICULTIES) {
      const level = DIFFICULTY_LEVEL[d];
      expect(BANK[d].length).toBeGreaterThanOrEqual(50);
      for (const { p, s } of BANK[d]) {
        const g = parseGrid(p);
        const res = countSolutions(g, 2);
        expect(res.count).toBe(1);
        expect(res.solution!.join('')).toBe(s);
        const r = classify(g);
        expect(r.level).toBe(level);
        expect(fitsRule(r, g.filter(Boolean).length, level)).toBe(true);
      }
    }
  });

  it('ningún Medio (ni Fácil) necesita eliminar candidatos, tampoco transformado', () => {
    const rng = mulberry32(11);
    for (const d of ['facil', 'medio'] as const) {
      for (const { p, s } of BANK[d]) {
        for (const t of [null, randomTransform(rng)]) {
          const g = t ? applyTransform(parseGrid(p), t) : parseGrid(p);
          const r = grade(g, 2); // solo colocaciones directas
          expect(r.solved).toBe(true);
          expect(r.eliminations).toBe(0);
          expect(r.grid).toEqual(t ? applyTransform(parseGrid(s), t) : parseGrid(s));
        }
      }
    }
  });

  it('Fácil se resuelve solo con regiones completas y únicos lugares en bloques', () => {
    for (const { p } of BANK.facil) {
      const r = grade(parseGrid(p), 1);
      expect(r.solved).toBe(true);
      expect(r.techniques.every((t) => t === 'full-house' || t === 'hidden-single-box')).toBe(true);
    }
  });

  it('Medio no se resuelve con técnicas de Fácil; Difícil necesita eliminar', () => {
    for (const { p } of BANK.medio) expect(grade(parseGrid(p), 1).solved).toBe(false);
    for (const { p } of BANK.dificil) {
      expect(grade(parseGrid(p), 2).solved).toBe(false);
      expect(grade(parseGrid(p), 3).eliminations).toBeGreaterThan(0);
    }
  });

  it('las partidas nuevas (transformadas) conservan unicidad y nivel', () => {
    const rng = mulberry32(1);
    for (const d of DIFFICULTIES) {
      for (let k = 0; k < 8; k++) {
        const g = newGame(d, rng);
        const res = countSolutions(g.givens, 2);
        expect(res.count).toBe(1);
        expect(res.solution).toEqual(g.solution);
        expect(classify(g.givens).level).toBe(DIFFICULTY_LEVEL[d]);
      }
    }
  });

  it('los umbrales documentados son coherentes', () => {
    for (const l of [1, 2, 3, 4, 5] as Level[]) expect(LEVEL_RULES[l].givens[0]).toBeLessThanOrEqual(LEVEL_RULES[l].givens[1]);
    expect(LEVEL_RULES[2].maxEliminations).toBe(0);
  });
});

describe('jugadas', () => {
  it('las pistas originales son inmutables', () => {
    const s = newGame('facil', mulberry32(2));
    const given = s.givens.findIndex(Boolean);
    select(s, given);
    expect(input(s, (s.givens[given] % 9) + 1)).toBe(false);
    expect(input(s, 1, true)).toBe(false);
    expect(erase(s)).toBe(false);
    expect(s.values[given]).toBe(s.givens[given]);
  });

  it('Deshacer restaura las notas, incluidas las limpiadas automáticamente', () => {
    const s = newGame('medio', mulberry32(3));
    const [a, b] = emptyCells(s);
    select(s, a);
    input(s, 1, true);
    input(s, 2, true);
    input(s, 5, true);
    select(s, b);
    input(s, 5, true);
    expect(s.notes[a]).toBe(bit(1) | bit(2) | bit(5));

    select(s, a);
    input(s, 2, true);
    undo(s);
    expect(s.notes[a]).toBe(bit(1) | bit(2) | bit(5));

    select(s, a);
    const notesBefore = s.notes.slice();
    input(s, 5);
    expect(s.notes[a]).toBe(0);
    undo(s);
    expect(s.values[a]).toBe(0);
    expect(s.notes).toEqual(notesBefore);

    select(s, a);
    erase(s);
    undo(s);
    expect(s.notes[a]).toBe(bit(1) | bit(2) | bit(5));
  });

  it('señala repetidos sin usar la solución', () => {
    const s = newGame('facil', mulberry32(4));
    const empty = emptyCells(s)[0];
    const row = Math.floor(empty / 9);
    const givenInRow = s.givens.findIndex((v, i) => v && Math.floor(i / 9) === row);
    select(s, empty);
    input(s, s.givens[givenInRow]);
    const bad = conflicts(s);
    expect(bad.has(empty)).toBe(true);
    expect(bad.has(givenInRow)).toBe(true);
  });

  it('detecta el tablero completo', () => {
    const s = newGame('facil', mulberry32(5));
    for (const i of emptyCells(s)) {
      select(s, i);
      input(s, s.solution[i]);
    }
    expect(s.completed).toBe(true);
    expect(hasProgress(s)).toBe(false);
  });
});

describe('pistas', () => {
  const hintFor = (s: GameState) =>
    computeHint({ givens: s.givens, values: s.values, solution: s.solution, notes: s.notes, recent: recentCells(s) });

  it('siguiendo solo las pistas se resuelve cada nivel, y cada número sugerido es correcto', () => {
    for (const d of DIFFICULTIES) {
      for (const { p, s } of BANK[d].slice(0, 6)) {
        const givens = parseGrid(p);
        const sol = parseGrid(s);
        const values = givens.slice();
        let maxChain = 0;
        for (let guard = 0; guard < 81; guard++) {
          const h = computeHint({ givens, values, solution: sol });
          if (!h) break;
          expect(h.kind).toBe('deduction');
          expect(sol[h.placement!.cell]).toBe(h.placement!.digit);
          expect(h.second.target).toBe(h.placement!.cell);
          expect(h.first.zone.length).toBeGreaterThan(0);
          maxChain = Math.max(maxChain, h.chain!.length);
          values[h.placement!.cell] = h.placement!.digit;
        }
        expect(values.join('')).toBe(s);
        // Fácil y Medio: solo colocaciones directas. Desde Difícil aparece al menos una eliminación.
        if (DIFFICULTY_LEVEL[d] <= 2) expect(maxChain).toBe(0);
        else expect(maxChain).toBeGreaterThan(0);
      }
    }
  });

  it('funciona con notas incompletas o equivocadas: no se apoya en ellas', () => {
    const s = newGame('dificil', mulberry32(21));
    const clean = hintFor(s)!;
    // Notas parciales y sin el número correcto en varias casillas, incluida la casilla objetivo.
    for (const i of emptyCells(s).slice(0, 30)) {
      s.notes[i] = bit(((s.solution[i] % 9) + 1)) | bit(((s.solution[i] + 1) % 9) + 1);
    }
    const target = clean.placement!.cell;
    s.notes[target] = bit(((s.solution[target] % 9) + 1));
    const withNotes = hintFor(s)!;
    expect(withNotes.kind).toBe('deduction');
    expect(withNotes.placement).toEqual(clean.placement);
    expect(withNotes.second.text).toContain('tus notas de esa casilla no incluyen');
    expect(s.solution[withNotes.placement!.cell]).toBe(withNotes.placement!.digit);
  });

  it('ofrece señalar una entrada incorrecta antes de sugerir otra jugada (la más reciente)', () => {
    const s = newGame('medio', mulberry32(22));
    const [a, b] = emptyCells(s);
    select(s, a);
    input(s, (s.solution[a] % 9) + 1);
    select(s, b);
    input(s, (s.solution[b] % 9) + 1);
    const h = hintFor(s)!;
    expect(h.kind).toBe('error');
    expect(h.first.action).toBe('Señalarlo');
    expect(h.first.target).toBeNull(); // el paso 1 no lo revela
    expect(h.second.target).toBe(b);
    // Tras corregirlas, vuelve a sugerir jugadas.
    select(s, b);
    erase(s);
    select(s, a);
    erase(s);
    expect(hintFor(s)!.kind).toBe('deduction');
  });

  it('los números correctos del jugador se usan como pistas adicionales', () => {
    const s = newGame('experto', mulberry32(23));
    for (const i of emptyCells(s).slice(0, 25)) {
      select(s, i);
      input(s, s.solution[i]);
    }
    const h = hintFor(s)!;
    expect(h.kind).toBe('deduction');
    expect(s.values[h.placement!.cell]).toBe(0);
    expect(s.solution[h.placement!.cell]).toBe(h.placement!.digit);
  });
});

describe('persistencia', () => {
  it('la partida, las notas, la dificultad y el historial sobreviven a guardar/cargar', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    const s = newGame('avanzado', mulberry32(6));
    const [a, b] = emptyCells(s);
    select(s, a);
    input(s, s.solution[a]);
    select(s, b);
    input(s, 3, true);
    input(s, 7, true);
    s.notesMode = true;
    saveGame(s, storage);

    const loaded = loadGame(storage)!;
    expect(loaded.version).toBe(2);
    expect(loaded.difficulty).toBe('avanzado');
    expect(loaded.values).toEqual(s.values);
    expect(loaded.notes).toEqual(s.notes);
    expect(loaded.selected).toBe(b);
    expect(loaded.notesMode).toBe(true);
    undo(loaded);
    expect(loaded.notes[b]).toBe(bit(3));
  });

  it('retoma una partida guardada con el formato anterior (v1), con notas e historial', () => {
    const raw = readFileSync(new URL('./fixtures/partida-v1.json', import.meta.url), 'utf8');
    const old = JSON.parse(raw);
    expect(old.version).toBe(1);

    const storage = new MemoryStorage() as unknown as Storage;
    storage.setItem('kusu:partida:v1', raw);
    const s = loadGame(storage)!;
    expect(s).not.toBeNull();
    expect(s.version).toBe(2);
    expect(DIFFICULTIES).toContain(s.difficulty);
    expect(DIFFICULTY_LEVEL[s.difficulty]).toBe(classify(s.givens).level);
    expect(s.values).toEqual(old.values);
    expect(s.notes).toEqual(old.notes);
    expect(s.history).toEqual(old.history);
    expect(s.selected).toBe(old.selected);
    expect(s.notesMode).toBe(old.notesMode);
    expect(hasProgress(s)).toBe(true);

    // Deshacer sigue funcionando y restaura notas del historial antiguo.
    const steps = s.history.length;
    while (undo(s));
    expect(steps).toBeGreaterThan(0);
    expect(s.values).toEqual(old.givens);
    expect(s.notes.every((n: number) => n === 0)).toBe(true);

    // Las pistas funcionan sobre la partida migrada y se guarda en el formato nuevo.
    const h = computeHint({ givens: s.givens, values: s.values, solution: s.solution });
    expect(h?.kind).toBe('deduction');
    saveGame(s, storage);
    expect(deserialize(storage.getItem('kusu:partida:v1'))!.difficulty).toBe(s.difficulty);
  });

  it('descarta datos corruptos', () => {
    expect(deserialize('{no es json')).toBeNull();
    const s = newGame('facil', mulberry32(7));
    const tampered = JSON.parse(serialize(s));
    tampered.values[s.givens.findIndex(Boolean)] = 0;
    expect(deserialize(JSON.stringify(tampered))).toBeNull();
    expect(deserialize(JSON.stringify({ ...JSON.parse(serialize(s)), difficulty: 'imposible' }))).toBeNull();
  });
});

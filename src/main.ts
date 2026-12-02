import './style.css';
import { boxOf, colOf, rowOf } from './sudoku/core.ts';
import { computeHint, type Hint, type HintView } from './sudoku/hint.ts';
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  type Difficulty,
  type GameState,
  conflicts,
  digitCounts,
  erase,
  hasProgress,
  input,
  isGiven,
  loadGame,
  moveSelection,
  newGame,
  recentCells,
  saveGame,
  select,
  toggleNotesMode,
  undo,
} from './game/state.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let state: GameState = loadGame() ?? newGame('facil');
saveGame(state);

// ---- Construcción del DOM (una vez) ---------------------------------------

const boardEl = $('board');
const cells: { el: HTMLDivElement; value: HTMLSpanElement; notes: HTMLSpanElement[] }[] = [];

for (let b = 0; b < 9; b++) {
  const box = document.createElement('div');
  box.className = 'box';
  boardEl.append(box);
}
for (let i = 0; i < 81; i++) {
  const el = document.createElement('div');
  el.className = 'cell';
  el.setAttribute('role', 'gridcell');
  el.dataset.index = String(i);
  el.style.setProperty('--wave', String(rowOf(i) + colOf(i)));
  const value = document.createElement('span');
  value.className = 'value';
  const notesWrap = document.createElement('span');
  notesWrap.className = 'notes';
  notesWrap.setAttribute('aria-hidden', 'true');
  const notes: HTMLSpanElement[] = [];
  for (let d = 1; d <= 9; d++) {
    const n = document.createElement('span');
    n.textContent = String(d);
    notesWrap.append(n);
    notes.push(n);
  }
  el.append(value, notesWrap);
  cells.push({ el, value, notes });
}
// Los bloques se rellenan en orden de lectura para que cada casilla quede en su lugar.
for (let i = 0; i < 81; i++) boardEl.children[boxOf(i)].append(cells[i].el);

boardEl.addEventListener('pointerdown', (e) => {
  const cell = (e.target as HTMLElement).closest<HTMLElement>('.cell');
  if (!cell) return;
  e.preventDefault(); // evita selección de texto y robo de foco
  select(state, Number(cell.dataset.index));
  saveGame(state);
  update();
});

const diffEl = $('difficulty');
const diffButtons = DIFFICULTIES.map((d) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('role', 'radio');
  btn.textContent = DIFFICULTY_LABEL[d];
  btn.addEventListener('click', () => {
    if (d !== state.difficulty || state.completed) requestNewGame(d);
  });
  diffEl.append(btn);
  return btn;
});
// En pantallas estrechas, la dificultad es un desplegable compacto.
const diffSelect = $<HTMLSelectElement>('difficulty-select');
for (const d of DIFFICULTIES) diffSelect.add(new Option(DIFFICULTY_LABEL[d], d));
diffSelect.addEventListener('change', async () => {
  const d = diffSelect.value as Difficulty;
  if (d !== state.difficulty || state.completed) await requestNewGame(d);
  diffSelect.value = state.difficulty;
});

const numpadEl = $('numpad');
const numButtons: HTMLButtonElement[] = [];
for (let d = 1; d <= 9; d++) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'num';
  btn.style.setProperty('--slot-row', String(Math.floor((d - 1) / 3) + 1));
  btn.style.setProperty('--slot-col', String(((d - 1) % 3) + 1));
  btn.innerHTML = `<span class="num-digit">${d}</span><span class="num-left"></span>`;
  btn.addEventListener('pointerdown', (e) => e.preventDefault()); // conserva el foco del documento
  btn.addEventListener('click', () => act(() => input(state, d)));
  numpadEl.append(btn);
  numButtons.push(btn);
}

$('undo').addEventListener('click', () => act(() => undo(state)));
$('erase').addEventListener('click', () => act(() => erase(state)));
$('notes').addEventListener('click', () => act(() => (toggleNotesMode(state), true)));
$('hint-btn').addEventListener('click', requestHint);
$('hint-next').addEventListener('click', requestHint);
$('hint-close').addEventListener('click', closeHint);
$('new-game').addEventListener('click', () => requestNewGame(state.difficulty));
$('status-new').addEventListener('click', () => requestNewGame(state.difficulty));

// ---- Teclado --------------------------------------------------------------

const confirmEl = $<HTMLDialogElement>('confirm');

document.addEventListener('keydown', (e) => {
  if (confirmEl.open) return;
  const mod = e.ctrlKey || e.metaKey;

  if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
    e.preventDefault();
    act(() => undo(state));
    return;
  }
  if (mod || e.altKey) return;

  // Dígitos: fila superior y teclado numérico (también con Bloq Num desactivado,
  // cuando el navegador los reporta como flechas: el código de tecla manda).
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  const digit = m ? Number(m[1]) : /^[0-9]$/.test(e.key) ? Number(e.key) : -1;
  if (digit >= 1) {
    e.preventDefault();
    act(() => input(state, digit, e.shiftKey ? true : state.notesMode));
    return;
  }
  const arrows: Record<string, [number, number]> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
  };
  if (arrows[e.key]) {
    e.preventDefault();
    moveSelection(state, ...arrows[e.key]);
    saveGame(state);
    update();
    return;
  }

  if (digit === 0 || e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    act(() => erase(state));
    return;
  }
  if (e.key === 'n' || e.key === 'N') {
    e.preventDefault();
    act(() => (toggleNotesMode(state), true));
    return;
  }
  if (e.key === 'u' || e.key === 'U') {
    act(() => undo(state));
    return;
  }
  if (e.key === 'p' || e.key === 'P') {
    e.preventDefault();
    requestHint();
    return;
  }
  if (e.key === 'Escape' && hint) closeHint();
});

// ---- Acciones -------------------------------------------------------------

function act(fn: () => boolean) {
  const wasCompleted = state.completed;
  if (fn()) saveGame(state);
  if (hint && hint.key !== valuesKey()) hint = null; // el tablero cambió: la pista ya no vale
  update();
  if (!wasCompleted && state.completed) celebrate();
}

async function requestNewGame(difficulty: Difficulty) {
  if (hasProgress(state)) {
    const ok = await confirmDialog(
      difficulty === state.difficulty ? '¿Empezar otra partida?' : `¿Cambiar a ${DIFFICULTY_LABEL[difficulty]}?`,
      difficulty === state.difficulty
        ? 'Se cargará un tablero nuevo y perderás el progreso del actual.'
        : `Se cargará un tablero ${DIFFICULTY_LABEL[difficulty].toLowerCase()} y perderás el progreso del actual.`,
      'Empezar nueva',
    );
    if (!ok) return;
  }
  state = newGame(difficulty, Math.random, difficulty === state.difficulty ? state.puzzleId : undefined);
  saveGame(state);
  hint = null;
  boardEl.classList.remove('is-solved');
  update();
}

function confirmDialog(title: string, text: string, okLabel: string): Promise<boolean> {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-ok').textContent = okLabel;
  confirmEl.returnValue = '';
  confirmEl.showModal();
  return new Promise((resolve) => {
    confirmEl.addEventListener('close', () => resolve(confirmEl.returnValue === 'ok'), { once: true });
  });
}
// Clic fuera del cuadro = cancelar.
confirmEl.addEventListener('click', (e) => {
  if (e.target === confirmEl) confirmEl.close('cancel');
});

function celebrate() {
  boardEl.classList.remove('is-solved');
  void boardEl.offsetWidth; // reinicia la animación
  boardEl.classList.add('is-solved');
}

// ---- Pistas ---------------------------------------------------------------
//
// Paso 1: orienta (zona y qué buscar). Paso 2: explica la deducción y resalta las
// casillas. Se calcula desde los números escritos (no desde las notas) y se
// invalida en cuanto cambia algún número del tablero.

let hint: { data: Hint; step: 1 | 2; key: string } | null = null;
const valuesKey = () => state.values.join('');

function requestHint() {
  if (state.completed || confirmEl.open) return;
  if (hint && hint.key !== valuesKey()) hint = null;
  if (!hint) {
    const data = computeHint({
      givens: state.givens,
      values: state.values,
      solution: state.solution,
      notes: state.notes,
      recent: recentCells(state),
    });
    if (!data) return;
    hint = { data, step: 1, key: valuesKey() };
  } else if (hint.step === 1 && hint.data.kind !== 'none') hint.step = 2;
  update();
}

function closeHint() {
  hint = null;
  update();
}

// ---- Render ---------------------------------------------------------------

function update() {
  const s = state;
  const sel = s.selected;
  const sr = rowOf(sel);
  const sc = colOf(sel);
  const sb = boxOf(sel);
  const selValue = s.values[sel];
  const bad = conflicts(s);
  const view: HintView | null = hint ? (hint.step === 1 ? hint.data.first : hint.data.second) : null;
  const zone = new Set(view?.zone);
  const focus = new Set(view?.focus);
  const elim = new Set(view?.elim);

  for (let i = 0; i < 81; i++) {
    const { el, value, notes } = cells[i];
    const v = s.values[i];
    const given = isGiven(s, i);
    const peer = i !== sel && (rowOf(i) === sr || colOf(i) === sc || boxOf(i) === sb);
    const same = selValue !== 0 && v === selValue && i !== sel;

    el.classList.toggle('is-given', given);
    el.classList.toggle('is-user', !given && v !== 0);
    el.classList.toggle('is-peer', peer && !same);
    el.classList.toggle('is-same', same);
    el.classList.toggle('is-selected', i === sel);
    el.classList.toggle('is-conflict', bad.has(i));
    el.classList.toggle('has-notes', !v && s.notes[i] !== 0);
    el.classList.toggle('hint-zone', zone.has(i));
    el.classList.toggle('hint-focus', focus.has(i));
    el.classList.toggle('hint-elim', elim.has(i));
    el.classList.toggle('hint-target', view?.target === i);
    value.textContent = v ? String(v) : '';

    const mask = v ? 0 : s.notes[i];
    for (let d = 1; d <= 9; d++) {
      const on = (mask & (1 << (d - 1))) !== 0;
      notes[d - 1].classList.toggle('on', on);
      notes[d - 1].classList.toggle('match', on && d === selValue);
    }

    const label = `Fila ${rowOf(i) + 1}, columna ${colOf(i) + 1}: ${
      v ? `${v}${given ? ', pista' : ''}${bad.has(i) ? ', repetido' : ''}` : mask ? `notas ${digitsLabel(mask)}` : 'vacía'
    }`;
    el.setAttribute('aria-label', label);
    el.setAttribute('aria-selected', String(i === sel));
  }

  boardEl.classList.toggle('is-notes', s.notesMode);
  boardEl.classList.toggle('is-complete', s.completed);

  diffButtons.forEach((btn, k) => {
    const on = DIFFICULTIES[k] === s.difficulty;
    btn.setAttribute('aria-checked', String(on));
    btn.classList.toggle('is-active', on);
  });
  diffSelect.value = s.difficulty;

  const counts = digitCounts(s);
  numButtons.forEach((btn, k) => {
    const d = k + 1;
    const left = Math.max(0, 9 - counts[d]);
    (btn.lastElementChild as HTMLElement).textContent = left ? String(left) : '';
    btn.classList.toggle('is-done', left === 0);
    btn.classList.toggle('is-match', selValue === d);
    btn.setAttribute(
      'aria-label',
      `${s.notesMode ? 'Anotar' : 'Escribir'} ${d}${left ? `, faltan ${left}` : ', completo'}`,
    );
  });
  numpadEl.classList.toggle('is-notes', s.notesMode);

  const notesBtn = $('notes');
  notesBtn.setAttribute('aria-pressed', String(s.notesMode));
  notesBtn.classList.toggle('is-on', s.notesMode);
  $('mode').innerHTML = s.notesMode
    ? '<b>Anotando</b> candidatos<span class="mode-key"> · <kbd>N</kbd> para volver a números</span>'
    : 'Escribiendo números<span class="mode-key"> · <kbd>N</kbd> para anotar</span>';
  document.body.classList.toggle('notes-mode', s.notesMode);

  ($('undo') as HTMLButtonElement).disabled = s.history.length === 0 || s.completed;
  ($('erase') as HTMLButtonElement).disabled = s.completed || isGiven(s, sel) || (!s.values[sel] && !s.notes[sel]);

  const hintBtn = $<HTMLButtonElement>('hint-btn');
  hintBtn.disabled = s.completed;
  hintBtn.classList.toggle('is-on', !!hint);
  hintBtn.setAttribute('aria-expanded', String(!!hint));
  const card = $('hint');
  card.hidden = !hint;
  document.body.classList.toggle('hint-open', !!hint);
  if (hint && view) {
    card.classList.toggle('is-error', hint.data.kind === 'error');
    $('hint-step').textContent = hint.data.kind === 'none' ? '' : `${hint.step} de 2`;
    $('hint-text').textContent = view.text;
    const next = $<HTMLButtonElement>('hint-next');
    next.hidden = hint.step === 2 || hint.data.kind === 'none';
    next.textContent = hint.data.first.action;
  }

  const status = $('status');
  status.hidden = !s.completed;
  if (s.completed) $('status-text').textContent = `Completaste un tablero ${DIFFICULTY_LABEL[s.difficulty].toLowerCase()}.`;
  $('new-game').hidden = s.completed;
}

function digitsLabel(mask: number) {
  const out: number[] = [];
  for (let d = 1; d <= 9; d++) if (mask & (1 << (d - 1))) out.push(d);
  return out.join(', ');
}

update();

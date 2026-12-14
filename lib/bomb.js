// Bomb generator + rule engine.
// This file is the "truth": it builds each bomb and works out the correct answer.
// The AI expert never decides if a move is right; the functions here do.

export const WIRE_COLORS = ['red', 'blue', 'yellow', 'white', 'black'];
export const BUTTON_COLORS = ['red', 'blue', 'yellow', 'white'];
export const BUTTON_LABELS = ['ABORT', 'HOLD', 'PRESS', 'DETONATE'];
export const STRIP_COLORS = ['blue', 'yellow', 'white', 'red'];

export const SYMBOLS = {
  star: '⭐', moon: '🌙', anchor: '⚓', key: '🔑', snake: '🐍', bell: '🔔', clover: '🍀',
  fire: '🔥', diamond: '💎', umbrella: '☂️', owl: '🦉', gear: '⚙️', scissors: '✂️',
  music: '🎵', skull: '☠️', lightning: '⚡', eye: '👁️', flag: '🚩', sun: '☀️',
};

export const KEYPAD_COLUMNS = {
  A: ['star', 'moon', 'anchor', 'key', 'snake', 'bell', 'clover'],
  B: ['fire', 'star', 'diamond', 'umbrella', 'key', 'owl', 'gear'],
  C: ['scissors', 'music', 'clover', 'diamond', 'skull', 'lightning', 'moon'],
  D: ['eye', 'lightning', 'owl', 'flag', 'anchor', 'music', 'sun'],
};

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const shuffle = (a) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

// ---------- Wires ----------
// Returns the index (0 = top wire) that must be cut.
export function solveWires(w) {
  const n = w.length;
  const count = (c) => w.filter((x) => x === c).length;
  const last = n - 1;
  if (n === 3) {
    if (w.every((x) => x === w[0])) return 0;
    if (count('red') === 0) return 1;
    if (w[0] === 'blue') return last;
    return w.lastIndexOf('red');
  }
  if (n === 4) {
    if (count('yellow') >= 2) return w.indexOf('yellow');
    if (w[last] === 'black') return 1;
    if (count('blue') === 0) return 2;
    return w.lastIndexOf('blue');
  }
  if (n === 5) {
    if (count('white') === 1) return w.indexOf('white');
    if (w[0] === w[last]) return 3;
    if (count('red') > count('blue')) return w.indexOf('red');
    return 2;
  }
  // 6 wires
  if (count('yellow') === 0) return 4;
  if (count('blue') >= 3) return w.lastIndexOf('blue');
  if (w[1] === 'red') return 1;
  return 0;
}

function makeWires(min, max) {
  const n = randInt(min, max);
  const colors = Array.from({ length: n }, () => pick(WIRE_COLORS));
  return { colors, cut: [], solution: solveWires(colors), solved: false };
}

// ---------- Button ----------
// Returns 'press' (quick press) or 'hold'.
export function solveButton(color, label) {
  if (color === 'red' && label === 'HOLD') return 'press';
  if (label === 'ABORT') return 'hold';
  if (color === 'blue') return 'hold';
  if (label === 'DETONATE') return 'press';
  if (color === 'yellow') return 'hold';
  return 'press';
}

// Digit that must be on the timer when releasing a held button.
export function releaseDigit(strip) {
  if (strip === 'blue') return '4';
  if (strip === 'yellow') return '5';
  return '1';
}

function makeButton() {
  const color = pick(BUTTON_COLORS);
  const label = pick(BUTTON_LABELS);
  return { color, label, strip: pick(STRIP_COLORS), solution: solveButton(color, label), holding: false, solved: false };
}

// ---------- Keypad ----------
function makeKeypad() {
  const cols = Object.entries(KEYPAD_COLUMNS);
  for (let tries = 0; tries < 200; tries++) {
    const [colName, col] = pick(cols);
    const chosen = shuffle(col).slice(0, 4);
    // Make sure no other column also holds all 4 symbols (keeps the answer unique).
    const ambiguous = cols.some(([name, c]) => name !== colName && chosen.every((s) => c.includes(s)));
    if (ambiguous) continue;
    const solution = [...chosen].sort((a, b) => col.indexOf(a) - col.indexOf(b));
    return { symbols: chosen, solution, pressed: [], solved: false, column: colName };
  }
  throw new Error('could not build keypad');
}

// ---------- Whole bomb ----------
export function makeBomb(level) {
  const bomb = {};
  if (level.modules.includes('wires')) bomb.wires = makeWires(level.wires[0], level.wires[1]);
  if (level.modules.includes('button')) bomb.button = makeButton();
  if (level.modules.includes('keypad')) bomb.keypad = makeKeypad();
  return bomb;
}

export function bombSolved(bomb) {
  return Object.values(bomb).every((m) => m.solved);
}

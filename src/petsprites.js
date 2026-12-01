// Front-facing chibi pets in a cute sticker style: big round head, floppy or pointy ears,
// square eyes, blush, thick outline, sitting body. 16x16 pixels = 8 terminal rows.
// Original designs for PixelOps.

export const CHIBI_W = 16;
export const CHIBI_H = 16;

const INK = '#2a1f2d';

const SPRITES = {
  dog: {
    colors: { T: '#ecb882', W: '#fff6ea', E: '#8e4a2a', b: '#ffa3b5', c: '#d9783e', g: '#c9c9cf', s: '#c98a55' },
    fur: 'T',
    rows: [
      '......kkkk......',
      '....kkTWWTkk....',
      '...kTTTWWTTTk...',
      '.kkETTTWWTTTEkk.',
      'kEEETTTWWTTTEEEk',
      'kEEEkkTWWTkkEEEk',
      'kEEbkkTWWTkkbEEk',
      'kEEkTWWkkWWTkEEk',
      '.kEkTWWkkWWTkEk.',
      '..kk.kTWWTk.kk..',
      '....kcccccck....',
      '...kTTkWWkTTk...',
      '...kTskWWksTk...',
      '...kTTkWWkTTk...',
      '...kggkkkkggk...',
      '....kkk..kkk....',
    ],
    step: ['...kTTkkkkggk...', '...kggk..kkk....'],
    eyes: { row: 5, xs: [4, 10] },
  },
  cat: {
    colors: { C: '#f4a85e', r: '#d9823c', W: '#fff6ea', p: '#ffb8c8', b: '#ffa3b5', n: '#ff7a8a' },
    fur: 'C',
    rows: [
      '.kk..........kk.',
      '.kpk........kpk.',
      '.kppkkkkkkkkppk.',
      '.kCCCrCrrCrCCCk.',
      'kCCCCCCCCCCCCCCk',
      'kCCCkkCCCCkkCCCk',
      'kCCbkkCCCCkkbCCk',
      'kCCCCCCnnCCCCCCk',
      '.kCCCCWkkWCCCCk.',
      '..kkCWWWWWWCkk..',
      '...kCCWWWWCCk...',
      '...kCCWWWWCCk...',
      '..kCCrWWWWrCCk..',
      '..kCCCWWWWCCCk..',
      '..kWWkkWWkkWWk..',
      '...kkk.kk.kkk...',
    ],
    step: ['..kCCkkWWkkWWk..', '..kWWk.kk.kkk...'],
    eyes: { row: 5, xs: [4, 10] },
  },
  bunny: {
    colors: { B: '#fbf6f0', p: '#ffb8c8', b: '#ffa3b5', n: '#ff7a8a' },
    fur: 'B',
    rows: [
      '....kk....kk....',
      '...kBBk..kBBk...',
      '...kBpk..kpBk...',
      '...kBpk..kpBk...',
      '...kBpkkkkpBk...',
      '..kBBBBBBBBBBk..',
      '.kBBBBBBBBBBBBk.',
      '.kBBkkBBBBkkBBk.',
      '.kBbkkBBBBkkbBk.',
      '.kBBBBBnnBBBBBk.',
      '..kBBBBkkBBBBk..',
      '...kkBBBBBBkk...',
      '...kBBBBBBBBk...',
      '...kBBBBBBBBk...',
      '...kpBkkkkBpk...',
      '....kkk..kkk....',
    ],
    step: ['...kBBkkkkBpk...', '...kpBk..kkk....'],
    eyes: { row: 7, xs: [4, 10] },
  },
};

export const PET_KINDS = Object.keys(SPRITES);

// Petite pets for tight spots like the Claude Code status line: a whole tiny pet,
// 11x8 = 4 terminal rows.
export const COMPACT_W = 11;
export const COMPACT_H = 8;
const COMPACT = {
  dog: {
    rows: [
      '..kkkkkkk..',
      '.kETTWTTEk.',
      'kEEkTWTkEEk',
      'kEbTWkWTbEk',
      '.kkkcccckk.',
      '..kTkWkTk..',
      '..kgkkkgk..',
      '..kk...kk..',
    ],
    step: ['..kTkkkgk..', '..kk...kgk.'],
    eyes: { row: 2, xs: [3, 7], h: 1 },
  },
  cat: {
    rows: [
      'kk.......kk',
      'kpkkkkkkkpk',
      'kCCkCCCkCCk',
      'kCbCCnCCbCk',
      '.kkCWWWCkk.',
      '..kCWWWCk..',
      '..kWkkkWk..',
      '..kk...kk..',
    ],
    step: ['..kCkkkWk..', '..kk...kWk.'],
    eyes: { row: 2, xs: [3, 7], h: 1 },
  },
  bunny: {
    rows: [
      '..kk...kk..',
      '..kpk.kpk..',
      '.kkpkkkpkk.',
      'kBBBBBBBBBk',
      'kBBkBBBkBBk',
      'kBbBBnBBbBk',
      '.kkBBBBBkk.',
      '..kpkkkpk..',
    ],
    step: ['..kpkkkBk..', '..kk...kpk.'],
    eyes: { row: 4, xs: [3, 7], h: 1 },
  },
};

// Side view for running (facing right; mirrored to run left): a short chibi body and a
// two-beat gallop, legs stretched out then gathered underneath. 12x8.
export const SIDE_W = 12;
const SIDE = {
  dog: [
    [
      '......kkkk..',
      'k....kEETTk.',
      'kk...kEETkWk',
      '.kTkkkEETWWk',
      '..kTTTTTcTk.',
      '..kTWWWWTTk.',
      '.kTk....kTk.',
      'kgk......kgk',
    ],
    [
      '......kkkk..',
      'k....kEETTk.',
      'kk...kEETkWk',
      '.kTkkkEETWWk',
      '..kTTTTTcTk.',
      '..kTWWWWTTk.',
      '...kTkkTk...',
      '...kgkkgk...',
    ],
  ],
  cat: [
    [
      '......k..k..',
      'k....kpkkpk.',
      'kk...kCCCkCk',
      '.kCkkkCrCCnk',
      '..kCrCrCCCk.',
      '..kCWWWWCCk.',
      '.kCk....kCk.',
      'kWk......kWk',
    ],
    [
      '......k..k..',
      'k....kpkkpk.',
      'kk...kCCCkCk',
      '.kCkkkCrCCnk',
      '..kCrCrCCCk.',
      '..kCWWWWCCk.',
      '...kCkkCk...',
      '...kWkkWk...',
    ],
  ],
  bunny: [
    [
      '......k.k...',
      '.....kpkpk..',
      '.....kBkBk..',
      '....kBBBBBk.',
      '.kk.kBBBkBBk',
      'kBBkBBBBBBnk',
      '.kkBBBBBBBk.',
      '...kpkkkpk..',
    ],
    [
      '......k.k...',
      '.....kpkpk..',
      '.....kBkBk..',
      '....kBBBBBk.',
      '.kk.kBBBkBBk',
      'kBBkBBBBBBnk',
      '.kkBBBBBBBk.',
      '.kpk....kpk.',
    ],
  ],
};

// Runs sideways; returns false when there is no side view for this kind.
export function drawSidePet(cv, kind, x0, y0, { dir = 1, frame = 0 } = {}) {
  const frames = SIDE[kind];
  if (!frames) return false;
  const s = SPRITES[kind];
  const legend = { k: INK, ...s.colors };
  const rows = frames[frame % frames.length];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = legend[row[x]];
      if (c) cv.set(x0 + (dir < 0 ? row.length - 1 - x : x), y0 + y, c);
    }
  });
  return true;
}

// The compact pet: legs step while walking, same blink and closed-eye sleep as the full pet.
export function drawCompactPet(cv, kind, x0, y0, { pose = 'sit', frame = 0 } = {}) {
  const s = SPRITES[kind] || SPRITES.cat;
  const c = COMPACT[kind] || COMPACT.cat;
  const rows = [...c.rows];
  if (pose === 'walk' && frame % 2) rows.splice(rows.length - 2, 2, ...c.step);
  drawRows(cv, rows, { k: INK, ...s.colors }, x0, y0);
  // Licking: a little pink tongue under the nose, flicking to the side every other beat.
  if (pose === 'lick') {
    const nx = Math.floor(COMPACT_W / 2);
    cv.set(x0 + nx + (frame % 2 ? 1 : 0), y0 + 4, '#ff7a8a');
  }
  if (pose === 'sleep' || frame % 13 === 0) closeEyes(cv, c.eyes, s.colors[s.fur], x0, y0);
}

function drawRows(cv, rows, legend, x0, y0) {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = legend[row[x]];
      if (c) cv.set(x0 + x, y0 + y, c);
    }
  });
}

function closeEyes(cv, { row, xs, h = 2 }, fur, x0, y0) {
  if (h === 1) {
    for (const ex of xs) { cv.set(x0 + ex, y0 + row, fur); cv.set(x0 + ex, y0 + row + 1, INK); }
    return;
  }
  for (const ex of xs) {
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) cv.set(x0 + ex + dx, y0 + row + dy, fur);
    cv.set(x0 + ex, y0 + row + 1, INK);
    cv.set(x0 + ex + 1, y0 + row + 1, INK);
  }
}

// Draws a pet with its top-left at (x0, y0). pose: 'sit' | 'walk' | 'sleep'.
// frame drives the walk step and an occasional blink.
export function drawChibiPet(cv, kind, x0, y0, { pose = 'sit', frame = 0 } = {}) {
  const s = SPRITES[kind] || SPRITES.cat;
  const legend = { k: INK, ...s.colors };
  const rows = [...s.rows];
  if (pose === 'walk' && frame % 2) rows.splice(rows.length - 2, 2, ...s.step);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = legend[row[x]];
      if (c) cv.set(x0 + x, y0 + y, c);
    }
  });
  // Closed eyes (asleep, or a blink now and then): fur over the 2x2 eyes, then a lash line.
  if (pose === 'sleep' || frame % 13 === 0) {
    const { row, xs } = s.eyes;
    for (const ex of xs) {
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) cv.set(x0 + ex + dx, y0 + row + dy, legend[s.fur]);
      cv.set(x0 + ex, y0 + row + 1, INK);
      cv.set(x0 + ex + 1, y0 + row + 1, INK);
    }
  }
}

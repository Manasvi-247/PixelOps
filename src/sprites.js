// Layered pixel sprites. Every character is composed from parts (hair, face, outfit,
// accessory, desk buddy) so any wardrobe combination works, then outlined.

import { C, SKIN, HAIR_COLORS, EYE_COLORS, OUTFIT_COLORS, STATE_COLORS, shade } from './palette.js';

export const TILE_W = 24;
export const TILE_H = 26;
export const MINI_W = 12;

export class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.p = new Array(w * h).fill(null);
  }
  set(x, y, c) {
    if (!c) return;
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.p[y * this.w + x] = c;
  }
  get(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    return this.p[y * this.w + x];
  }
  span(y, x1, x2, c) {
    for (let x = x1; x <= x2; x++) this.set(x, y, c);
  }
  // Draws a template; '.' and unknown characters are transparent. Returns the drawn points.
  stamp(rows, x0, y0, legend) {
    const pts = [];
    rows.forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) {
        const c = legend[row[dx]];
        if (!c) continue;
        this.set(x0 + dx, y0 + dy, c);
        pts.push([x0 + dx, y0 + dy]);
      }
    });
    return pts;
  }
  outline(color) {
    const add = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y)) continue;
        if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) add.push(x, y);
      }
    }
    for (let i = 0; i < add.length; i += 2) this.set(add[i], add[i + 1], color);
  }
}

// ---------------------------------------------------------------- templates

const HEAD = [[7, 7, 16], [8, 6, 17], [9, 5, 18], [10, 5, 18], [11, 5, 18], [12, 5, 18], [13, 5, 18],
  [14, 5, 18], [15, 5, 18], [16, 6, 17], [17, 8, 15], [18, 11, 12]];

const TORSO = [[18, 8, 10], [18, 13, 15], [19, 6, 17], [20, 5, 18], [21, 5, 18], [22, 5, 18]];

const BOB_TOP = [
  '.....HHHHHHHH.....',
  '...HHHHHHHHHHHH...',
  '..HHHHHHHHHHHHHH..',
  '.HHHHHHHHHHHHHHHH.',
  '.HHHHHHHHHHHHHHHH.',
  '.HHHHHHHHHHHHHHHH.',
  '.HHHHHHHHHHHHHHHH.',
  '.HHHHH.HHHH.HHHHH.',
];
const BOB_SIDES = [
  '.HH............HH.',
  '.HH............HH.',
  '.HH............HH.',
  '.HH............HH.',
  '.HH............HH.',
  '.HHH..........HHH.',
  '..HH..........HH..',
];

const HAIR = {
  bob: { x0: 3, y0: 3, front: [...BOB_TOP, ...BOB_SIDES] },
  long: {
    x0: 3, y0: 3, front: [...BOB_TOP, ...BOB_SIDES],
    back: { x0: 3, y0: 11, rows: Array(12).fill('BBB............BBB') },
  },
  pigtails: {
    x0: 3, y0: 3,
    front: [...BOB_TOP, '.HH............HH.', '.HH............HH.', '.HH............HH.', '..H............H..'],
    extra: [
      { x0: 0, y0: 8, rows: ['..RR', '.HHH', 'HHHH', 'HHHH', 'HHHH', 'HHHH', '.HH.'] },
      { x0: 20, y0: 8, rows: ['RR..', 'HHH.', 'HHHH', 'HHHH', 'HHHH', 'HHHH', '.HH.'] },
    ],
  },
  spiky: {
    x0: 3, y0: 2,
    front: [
      '....H...H....H....',
      '...HH..HHH..HHH...',
      '..HHHHHHHHHHHHHH..',
      '.HHHHHHHHHHHHHHHH.',
      '.HHHHHHHHHHHHHHHH.',
      '.HHHHHHHHHHHHHHHH.',
      '.HHHHHHHHHHHHHHHH.',
      '.HHHHHHHHHHHHHHHH.',
      '.H.HH.HHH.HH.HH.H.',
      '.H..............H.',
      '.H..............H.',
    ],
  },
  bun: {
    x0: 3, y0: 0,
    front: [
      '.......HHHH.......',
      '......HHHHHH......',
      '......HHHHHH......',
      '......RRRRRR......',
      '...HHHHHHHHHHHH...',
      '..HHHHHHHHHHHHHH..',
      '.HHHHHHHHHHHHHHHH.',
      '.HHHHHHHHHHHHHHHH.',
      '.HHHHHHHHHHHHHHHH.',
      '.HHHHHHHHHHHHHHHH.',
      '.HHHHH.HHHH.HHHHH.',
      '.HH............HH.',
      '.HH............HH.',
      '..H............H..',
    ],
  },
  buzz: {
    x0: 3, y0: 5,
    front: [
      '...HHHHHHHHHHHH...',
      '..HHHHHHHHHHHHHH..',
      '..HHHHHHHHHHHHHH..',
      '..HHHHHHHHHHHHHH..',
      '..HHH........HHH..',
      '..H............H..',
    ],
  },
};

const ACCESSORY = {
  glasses: (cv, k, dy) => {
    const g = '#3a2f45';
    for (const x0 of [7, 13]) {
      cv.span(11 + dy, x0, x0 + 3, g);
      cv.span(15 + dy, x0, x0 + 3, g);
      for (let y = 11; y <= 15; y++) { cv.set(x0, y + dy, g); cv.set(x0 + 3, y + dy, g); }
    }
    cv.span(12 + dy, 11, 12, g);
  },
  headphones: (cv, k, dy) => cv.stamp([
    '.....bbbbbbbb.....',
    '...bb........bb...',
    '..b............b..',
    '.b..............b.',
    '.b..............b.',
    '.b..............b.',
    '.b..............b.',
    'ccc............ccc',
    'ccc............ccc',
    'ccc............ccc',
    'ccc............ccc',
    '.c..............c.',
  ], 3, 2 + dy, { b: '#4a4f5c', c: shade(k.outfit, 0.15) }),
  catears: (cv, k, dy) => cv.stamp([
    'H............H',
    'HH..........HH',
    'HpH........HpH',
    'HppH......HppH',
  ], 5, 1 + dy, { H: k.hair, p: '#ffb3c6' }),
  bow: (cv, k, dy) => cv.stamp(['RR.RR', 'RRrRR', 'RR.RR'], 14, 3 + dy, { R: '#ff5c8a', r: '#d63a6a' }),
  beanie: (cv, k, dy) => cv.stamp([
    '.......ww.......',
    '.....KKKKKK.....',
    '...KKKKKKKKKK...',
    '..KKKKKKKKKKKK..',
    '.KKKKKKKKKKKKKK.',
    '.KKKKKKKKKKKKKK.',
    'kkkkkkkkkkkkkkkk',
    'kkkkkkkkkkkkkkkk',
  ], 4, 1 + dy, { w: C.white, K: k.outfit, k: shade(k.outfit, -0.22) }),
  flower: (cv, k, dy) => cv.stamp(['.p.', 'pyp', '.p.'], 16, 4 + dy, { p: '#ff9ccf', y: C.gold }),
  crown: (cv, k, dy) => cv.stamp([
    'G...GG...G',
    'GG.GGGG.GG',
    'GGGGrrGGGG',
    'GGGGGGGGGG',
  ], 7, 0 + dy, { G: C.gold, r: C.red }),
  wizard: (cv, k, dy) => cv.stamp([
    '.......PP.......',
    '......PPPP......',
    '.....PPsPPP.....',
    '....PPPPPPPP....',
    '...PPPPPPPPPP...',
    '..PPPPPPPPPPPP..',
    'pppppppppppppppp',
  ], 4, 0 + dy, { P: '#7b5cd6', p: '#5a3fb0', s: C.gold }),
};

const CAT_COLORS = ['#f0a050', '#a0a4ac', '#3a3440', '#f4efe6'];

const BUDDY = {
  cat: (cv, a, f) => {
    const col = CAT_COLORS[(a.seed || 0) % CAT_COLORS.length];
    const eye = col === '#3a3440' ? C.gold : C.ink;
    const shut = a.state === 'sleeping' || (f % 53) < 2;
    cv.stamp(['C...C', 'CCCCC', shut ? 'CCCCC' : 'CeCeC', 'CCpCC', 'CCCCC'], 19, 18,
      { C: col, e: eye, p: '#ff9cb0' });
  },
  plant: (cv, a, f) => {
    const sway = (f >> 3) % 2;
    cv.stamp(['..g..', '.gGg.', 'gG.Gg'], 19 + sway, 17, { g: '#5cc77a', G: '#3d9e5c' });
    cv.stamp(['..G..', '.PPP.', '.PPP.'], 19, 20, { G: '#3d9e5c', P: '#d9774a' });
  },
  mug: (cv, a, f) => {
    cv.stamp(['MMMM.', 'MMMMH', 'rrrrH', 'MMMM.'], 19, 19, { M: '#f4efe6', H: '#f4efe6', r: '#ff8fc0' });
    const s = (f >> 2) % 3;
    cv.set(20, 18 - s, C.steam);
    cv.set(21, 16 + ((s + 1) % 3) - 1, C.steam);
  },
  duck: (cv, a, f) => {
    const hop = (f % 24) < 2 ? -1 : 0;
    cv.stamp(['.YY..', '.YeYO', 'YYYY.', 'YYYYY', '.YYY.'], 19, 18 + hop, { Y: '#ffd84d', e: C.ink, O: '#ff9a3c' });
  },
  ghost: (cv, a, f) => {
    const bob = (f >> 2) % 2;
    cv.stamp(['.www.', 'wwwww', 'wewew', 'wwwww', 'w.w.w'], 19, 15 + bob, { w: '#eef0ff', e: C.ink });
  },
};

const GLYPHS = {
  '!': ['..G..', '..G..', '..G..', '.....', '..G..'],
  '?': ['.GGG.', '....G', '..GG.', '.....', '..G..'],
  heart: ['.....', '.G.G.', 'GGGGG', '.GGG.', '..G..'],
  arrow: ['.....', '...G.', 'GGGGG', '...G.', '.....'],
  dots1: ['.....', '.....', 'G....', '.....', '.....'],
  dots2: ['.....', '.....', 'G.G..', '.....', '.....'],
  dots3: ['.....', '.....', 'G.G.G', '.....', '.....'],
};

const BUBBLE = ['.FFFFF.', 'FFFFFFF', 'FFFFFFF', 'FFFFFFF', 'FFFFFFF', 'FFFFFFF', '.FFFFF.', '.F.....'];

function bubble(cv, x, y, fill, glyph, ink) {
  cv.stamp(BUBBLE, x, y, { F: fill });
  cv.stamp(GLYPHS[glyph], x + 1, y + 1, { G: ink });
}

// ---------------------------------------------------------------- characters

function palette(look) {
  const hair = HAIR_COLORS[look.hairColor] || HAIR_COLORS.brown;
  return {
    hair,
    hairDark: shade(hair, -0.18),
    hairLight: shade(hair, 0.32),
    skin: SKIN[look.skin] || SKIN.light,
    eye: EYE_COLORS[look.eyes] || EYE_COLORS.brown,
    outfit: OUTFIT_COLORS[look.outfitColor] || OUTFIT_COLORS.sky,
  };
}

function drawOutfit(cv, look, k, dy) {
  const o = k.outfit;
  const base = { overalls: C.shirt, suit: shade(o, -0.35), spacesuit: '#eef2f7' }[look.outfit] || o;
  k.sleeve = base;
  for (const [y, x1, x2] of TORSO) cv.span(y + dy, x1, x2, base);
  const at = (pts, c) => pts.forEach(([x, y]) => cv.set(x, y + dy, c));
  switch (look.outfit) {
    case 'tee':
      at([[11, 19], [12, 19]], k.skin);
      break;
    case 'hoodie':
      at([[10, 19], [13, 19], [10, 20], [13, 20]], C.white);
      break;
    case 'overalls':
      at([[8, 18], [8, 19], [15, 18], [15, 19]], o);
      for (let y = 20; y <= 22; y++) cv.span(y + dy, 8, 15, o);
      at([[8, 20], [15, 20]], C.gold);
      break;
    case 'sweater':
      cv.span(20 + dy, 5, 18, shade(o, 0.35));
      cv.span(22 + dy, 5, 18, shade(o, 0.35));
      cv.span(19 + dy, 10, 13, shade(o, -0.2));
      break;
    case 'suit':
      at([[10, 18], [13, 18], [10, 19], [13, 19]], C.white);
      at([[11, 19], [12, 19], [11, 20], [12, 20]], C.red);
      break;
    case 'spacesuit':
      cv.span(19 + dy, 8, 15, '#9aa3b2');
      at([[6, 21], [7, 21]], o);
      at([[16, 21]], '#5cdc7a');
      at([[17, 21]], C.red);
      break;
  }
}

function drawFace(cv, k, a, f, dy) {
  const st = a.state;
  const y = 12 + dy;
  const blink = ((f + (a.seed || 0)) % 37) < 2;
  let mode = 'open';
  if (st === 'sleeping') mode = 'sleep';
  else if (st === 'done') mode = 'happy';
  else if (a.mood === 'dizzy') mode = 'dizzy';
  else if (blink) mode = 'blink';
  else if (st === 'thinking') mode = 'up';
  for (const ex of [8, 14]) {
    if (mode === 'open' || mode === 'up') {
      const yy = mode === 'up' ? y - 1 : y;
      cv.set(ex, yy, C.white); cv.set(ex + 1, yy, C.ink);
      cv.set(ex, yy + 1, C.ink); cv.set(ex + 1, yy + 1, C.ink);
      cv.set(ex, yy + 2, k.eye); cv.set(ex + 1, yy + 2, k.eye);
    } else if (mode === 'blink') {
      cv.set(ex, y + 2, C.ink); cv.set(ex + 1, y + 2, C.ink);
    } else if (mode === 'happy') {
      cv.set(ex, y, C.ink); cv.set(ex + 1, y, C.ink);
      cv.set(ex - 1, y + 1, C.ink); cv.set(ex + 2, y + 1, C.ink);
    } else if (mode === 'sleep') {
      cv.set(ex - 1, y + 1, C.ink); cv.set(ex, y + 2, C.ink);
      cv.set(ex + 1, y + 2, C.ink); cv.set(ex + 2, y + 1, C.ink);
    } else if (mode === 'dizzy') {
      cv.set(ex - 1, y, C.ink); cv.set(ex + 2, y, C.ink);
      cv.set(ex, y + 1, C.ink); cv.set(ex + 1, y + 1, C.ink);
      cv.set(ex - 1, y + 2, C.ink); cv.set(ex + 2, y + 2, C.ink);
    }
  }
  for (const [x, yy] of [[7, 15], [8, 15], [15, 15], [16, 15]]) cv.set(x, yy + dy, C.blush);
  if (st === 'sleeping') {
    cv.set(12, 16 + dy, C.mouth);
  } else if (a.looping) {
    // A small wailing "o".
    cv.set(11, 16 + dy, C.mouth); cv.set(12, 16 + dy, C.mouth);
    cv.set(11, 17 + dy, C.ink); cv.set(12, 17 + dy, C.ink);
  } else if (st === 'done' || st === 'asking' || st === 'approval') {
    cv.set(11, 16 + dy, C.mouth); cv.set(12, 16 + dy, C.mouth);
    cv.set(11, 17 + dy, C.tongue); cv.set(12, 17 + dy, C.tongue);
  } else if (a.mood) {
    cv.set(10, 17 + dy, C.mouth); cv.set(11, 16 + dy, C.mouth); cv.set(12, 17 + dy, C.mouth); cv.set(13, 16 + dy, C.mouth);
  } else {
    cv.set(11, 16 + dy, C.mouth); cv.set(12, 16 + dy, C.mouth);
  }
}

function drawHair(cv, look, k, dy, layer) {
  const hs = HAIR[look.hair] || HAIR.bob;
  const legend = { H: k.hair, B: k.hairDark, R: shade(k.outfit, 0.1) };
  if (layer === 'back') {
    if (hs.back) cv.stamp(hs.back.rows, hs.back.x0, hs.back.y0 + dy, legend);
    return;
  }
  const pts = cv.stamp(hs.front, hs.x0, hs.y0 + dy, legend);
  for (const e of hs.extra || []) cv.stamp(e.rows, e.x0, e.y0 + dy, legend);
  // Shine along the top-left edge of the hair.
  const has = new Set(pts.map(([x, y]) => x * 100 + y));
  for (const [x, y] of pts) {
    if (x >= 6 && x <= 10 && y - dy <= 9 && !has.has(x * 100 + y - 1)) cv.set(x, y, k.hairLight);
  }
}

function drawArms(cv, k, a, f, dy) {
  const st = a.state;
  const wave = st === 'approval' || st === 'asking';
  const stretch = st === 'done' && (a.since || 0) < 4000;
  const typing = st === 'typing' || st === 'running';
  const up = (f >> 1) % 2;
  if (a.looping) {
    // Both hands clutching the sides of the head: "oh no, I'm so stuck".
    // Elbows stick out sideways, forearms come back in, hands rest on top of the head.
    const arm = [[5, 19], [4, 18], [3, 17], [3, 16], [2, 15], [2, 14], [2, 13], [2, 12], [3, 11], [3, 10], [4, 9]];
    const hand = [[4, 7], [5, 7], [4, 8], [5, 8], [6, 7]];
    for (const m of [0, 1]) {
      const mx = (x) => (m ? 23 - x : x);
      for (const [x, y] of arm) cv.set(mx(x), y + dy, k.sleeve);
      for (const [x, y] of hand) cv.set(mx(x), y + dy, k.skin);
    }
    return;
  }
  if (wave || stretch) {
    cv.set(4, 18 + dy, k.sleeve); cv.set(4, 19 + dy, k.sleeve); cv.set(5, 19 + dy, k.sleeve);
    const hx = wave && up ? 3 : 4;
    cv.set(hx, 16 + dy, k.skin); cv.set(hx, 17 + dy, k.skin);
  } else {
    cv.set(7, typing && f % 2 ? 21 : 22, k.skin);
  }
  if (stretch) {
    cv.set(19, 18 + dy, k.sleeve); cv.set(19, 19 + dy, k.sleeve); cv.set(18, 19 + dy, k.sleeve);
    cv.set(19, 16 + dy, k.skin); cv.set(19, 17 + dy, k.skin);
  } else {
    cv.set(16, typing && !(f % 2) ? 21 : 22, k.skin);
  }
}

function drawProp(cv, a, f) {
  const st = a.state;
  if (st === 'reading') {
    cv.stamp(['oooooooo', 'oCCCCCCo', 'oCwwwwCo', 'oCCCCCCo'], 8, 19,
      { o: C.laptopRim, C: '#4fb6d8', w: C.white });
    cv.set(9 + (f % 6), 18, C.white);
    return;
  }
  let glow = STATE_COLORS[st] || C.grey;
  if (st === 'sleeping') glow = '#3a3f4a';
  if ((st === 'approval' || a.conflicts?.length) && f % 4 < 2) glow = st === 'approval' ? '#8a7020' : '#7a2a2a';
  if (a.conflicts?.length && st !== 'approval' && f % 4 >= 2) glow = '#ff5050';
  cv.stamp(['.oooooo.', 'oLLggLLo', 'oLLLLLLo'], 8, 20, { o: C.laptopRim, L: C.laptop, g: glow });
}

function drawDesk(cv, w) {
  cv.span(23, 0, w - 1, C.deskTop);
  cv.span(24, 0, w - 1, C.deskFront);
  cv.span(25, 0, w - 1, C.deskDark);
}

function drawEffects(cv, a, f, dy) {
  const st = a.state;
  const bounce = (f >> 1) % 2;
  if (st === 'approval') bubble(cv, 16, 1 + bounce, C.gold, '!', C.ink);
  else if (st === 'asking') bubble(cv, 16, 1 + bounce, '#6fb3ff', '?', C.white);
  else if (a.conflicts?.length) bubble(cv, 16, 1 + bounce, '#ff6b6b', '!', C.white);
  else if (st === 'done' && (a.since || 0) < 20000) bubble(cv, 16, 1, C.white, 'heart', '#ff5c8a');
  else if (st === 'thinking') bubble(cv, 16, 1, C.white, `dots${1 + ((f >> 2) % 3)}`, C.dim);
  else if (st === 'delegating') bubble(cv, 16, 1, C.white, 'arrow', '#9b6cf0');
  if (st === 'sleeping') {
    const p = (f >> 2) % 6;
    cv.stamp(['zzz', '.z.', 'zzz'], 20, 5 - p, { z: '#9cc8ff' });
    if (p > 2) cv.set(19, 8 - (p - 3), '#9cc8ff');
  }
  if (a.mood === 'sweat' || a.mood === 'dizzy') {
    const d = (f >> 1) % 3;
    cv.set(21, 9 + d + dy, C.drop);
    cv.set(20, 10 + d + dy, C.drop); cv.set(21, 10 + d + dy, C.drop);
  }
  if (a.mood === 'dizzy') {
    for (let i = 0; i < 3; i++) {
      const ang = f * 0.5 + i * 2.094;
      cv.set(11.5 + Math.cos(ang) * 8, 4 + Math.sin(ang) * 1.6 + dy, C.gold);
    }
  }
}

// Full-size character at a desk: TILE_W x TILE_H pixels.
export function drawAgent(cv, look, a) {
  const k = palette(look);
  const f = a.frame + (a.seed || 0);
  let dy = 0;
  if (a.state === 'sleeping') dy = 1;
  else if (a.looping) dy = (f >> 1) % 2;
  else if (a.state === 'idle' || a.state === 'thinking' || a.state === 'done') dy = (f >> 3) % 2;
  drawHair(cv, look, k, dy, 'back');
  if (look.outfit === 'hoodie') {
    const hood = shade(k.outfit, -0.2);
    cv.span(17 + dy, 6, 8, hood); cv.span(17 + dy, 15, 17, hood);
    cv.span(18 + dy, 6, 7, hood); cv.span(18 + dy, 16, 17, hood);
  }
  for (const [y, x1, x2] of HEAD) cv.span(y + dy, x1, x2, k.skin);
  drawOutfit(cv, look, k, dy);
  drawFace(cv, k, a, f, dy);
  drawHair(cv, look, k, dy, 'front');
  ACCESSORY[look.accessory]?.(cv, k, dy);
  drawArms(cv, k, a, f, dy);
  drawProp(cv, a, f);
  drawDesk(cv, TILE_W);
  BUDDY[look.buddy]?.(cv, a, f);
  drawEffects(cv, a, f, dy);
  cv.outline(C.outline);
}

// Small subagent at a small desk: MINI_W x TILE_H pixels.
export function drawMini(cv, look, a) {
  const k = palette(look);
  const f = a.frame + (a.seed || 0);
  const dy = a.state === 'sleeping' ? 1 : 0;
  for (const [y, x1, x2] of [[12, 3, 8], [13, 2, 9], [14, 2, 9], [15, 2, 9], [16, 2, 9], [17, 3, 8]]) cv.span(y + dy, x1, x2, k.skin);
  cv.stamp(['...HHHH...', '.HHHHHHHH.', 'HHHHHHHHHH', 'HH......HH', 'H........H'], 1, 10 + dy, { H: k.hair });
  const shut = a.state === 'sleeping' || a.state === 'done' || ((f % 41) < 2);
  if (shut) { cv.span(15 + dy, 3, 4, C.ink); cv.span(15 + dy, 7, 8, C.ink); } else { cv.set(4, 15 + dy, C.ink); cv.set(7, 15 + dy, C.ink); }
  cv.set(3, 16 + dy, C.blush); cv.set(8, 16 + dy, C.blush);
  cv.span(17 + dy, 5, 6, C.mouth);
  cv.span(18 + dy, 3, 8, k.outfit);
  for (let y = 19; y <= 22; y++) cv.span(y + dy, 2, 9, k.outfit);
  const glow = a.state === 'sleeping' ? '#3a3f4a' : STATE_COLORS[a.state] || C.grey;
  cv.stamp(['.oooo.', 'oLggLo', 'oLLLLo'], 3, 20, { o: C.laptopRim, L: C.laptop, g: glow });
  drawDesk(cv, MINI_W);
  const bounce = (f >> 1) % 2;
  if (a.state === 'approval') bubble(cv, 4, 2 + bounce, C.gold, '!', C.ink);
  else if (a.state === 'asking') bubble(cv, 4, 2 + bounce, '#6fb3ff', '?', C.white);
  else if (a.state === 'thinking') bubble(cv, 4, 2, C.white, `dots${1 + ((f >> 2) % 3)}`, C.dim);
  cv.outline(C.outline);
}

// Tiny 6x4 face for the compact list.
export function drawFaceIcon(cv, look, a) {
  const k = palette(look);
  const shut = a.state === 'sleeping';
  cv.stamp(['.HHHH.', 'HHHHHH', shut ? 'SkSSkS' : 'SeSSeS', 'pSSSSp'], 0, 0,
    { H: k.hair, S: k.skin, e: C.ink, k: k.skin, p: C.blush });
  if (shut) { cv.set(1, 2, C.ink); cv.set(4, 2, C.ink); }
}

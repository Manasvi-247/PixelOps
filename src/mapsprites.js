// Top-down sprites for the office map: small characters built from the same look as the
// room view (hair, skin, outfit, accessory hints), pets, and furniture that is drawn
// straight onto the floor plan canvas.

import { Canvas, palette, outfitBase } from './sprites.js';
import { C, shade } from './palette.js';
import { COATS, legend } from './pets.js';

export const CHAR_W = 11; // with outline; the body is 7 px wide
export const CHAR_H = 14; // with outline; two rows on top are for hats
export const MINI_CW = 7;
export const MINI_CH = 10;
const PANTS = '#4a4f6a';
const SHOES = '#2e2a35';

// ---------------------------------------------------------------- characters

// Hair over the head, rows 0..8 of the 9-wide body box, per facing. Faces show through '.'.
const HAIR = {
  bob: {
    down: ['', '', '..HHHHH..', '.HHHHHHH.', '.HhHHHhH.', '.H.....H.', '.H.....H.'],
    up: ['', '', '..HHHHH..', '.HHHHHHH.', '.HHHHHHH.', '.HhHHHhH.', '..HHHHH..'],
    side: ['', '', '..HHHHH..', '.HHHHHHH.', '.HHHHHhH.', '.HHH.....', '..HH.....'],
  },
  long: {
    down: ['', '', '..HHHHH..', '.HHHHHHH.', '.HhHHHhH.', '.H.....H.', '.H.....H.', '.H.....H.', '.h.....h.'],
    up: ['', '', '..HHHHH..', '.HHHHHHH.', '.HHHHHHH.', '.HHHHHHH.', '.HhHHHhH.', '..HHHHH..', '..hHHHh..'],
    side: ['', '', '..HHHHH..', '.HHHHHHH.', '.HHHHHhH.', '.HHH.....', '.HHH.....', '.HH......', '.h.......'],
  },
  pigtails: {
    down: ['', '', '..HHHHH..', 'RHHHHHHHR', 'HHhHHHhHH', 'HH.....HH', 'h.......h'],
    up: ['', '', '..HHHHH..', 'RHHHHHHHR', 'HHHHHHHHH', 'HHhHHHhHH', 'h.HHHHH.h'],
    side: ['', '', '..HHHHH..', 'RHHHHHHH.', 'HHHHHHhH.', 'HHHH.....', 'h.HH.....'],
  },
  spiky: {
    down: ['', '.H.H.H.H.', '..HHHHH..', '.HHHHHHH.', '.HhHhHhH.', '.H.....H.'],
    up: ['', '.H.H.H.H.', '..HHHHH..', '.HHHHHHH.', '.HHHHHHH.', '.HhHhHhH.', '..HHHHH..'],
    side: ['', '..H.H.H..', '.HHHHHH..', '.HHHHHHH.', '.HHHHHhH.', '.HHH.....', '..H......'],
  },
  bun: {
    down: ['...HHH...', '...RRR...', '..HHHHH..', '.HHHHHHH.', '.HhHHHhH.', '.H.....H.', '.H.....H.'],
    up: ['...HHH...', '...RRR...', '..HHHHH..', '.HHHHHHH.', '.HHHHHHH.', '.HhHHHhH.', '..HHHHH..'],
    side: ['.HH......', '.RR......', '..HHHHH..', '.HHHHHHH.', '.HHHHHhH.', '.HHH.....', '..HH.....'],
  },
  buzz: {
    down: ['', '', '..HHHHH..', '.HHHHHHH.', '.h.....h.'],
    up: ['', '', '..HHHHH..', '.HHHHHHH.', '.HHHHHHH.', '.hHHHHHh.'],
    side: ['', '', '..HHHHH..', '.HHHHHHH.', '.HHH.....', '.h.......'],
  },
  ponytail: {
    down: ['', '', '..HHHHH..', '.HHHHHHHR', '.HhHHHhHH', '.H.....HH', '.H......h'],
    up: ['', '', '..HHHHH..', '.HHHHHHH.', '.HHHHHHH.', '.HhHRHhH.', '..HHHHH..', '....H....', '....h....'],
    side: ['', '', '..HHHHH..', 'RHHHHHHH.', 'HHHHHHhH.', 'HHHH.....', 'h.H......'],
  },
  afro: {
    down: ['', '..HHHHH..', '.HHHHHHH.', 'HHHHHHHHH', 'HHhHHHhHH', 'HH.....HH', '.H.....H.'],
    up: ['', '..HHHHH..', '.HHHHHHH.', 'HHHHHHHHH', 'HHHHHHHHH', 'HHhHHHhHH', '.HHHHHHH.'],
    side: ['', '..HHHHH..', '.HHHHHHH.', 'HHHHHHHH.', 'HHHHHHhH.', 'HHHH.....', '.HH......'],
  },
  curly: {
    down: ['', '', '.HH.HH.H.', 'HHHHHHHHH', '.HhHhHhH.', 'HH.....HH', '.H.....H.'],
    up: ['', '', '.HH.HH.H.', 'HHHHHHHHH', '.HHHHHHH.', 'HHhHhHhHH', '.HHHHHHH.'],
    side: ['', '', '.HH.HH...', 'HHHHHHHH.', 'HHHHHhHH.', 'HHH......', '.HH......'],
  },
};

const FACE = {
  down: ['', '', '..SSSSS..', '.SSSSSSS.', '.SSSSSSS.', '.SSESESS.', '..bSSSb..'],
  side: ['', '', '..SSSSS..', '.SSSSSSS.', '.SSSSSSS.', '.SSSSSES.', '..SSSSb..'],
  up: ['', '', '..SSSSS..', '.SSSSSSS.', '.SSSSSSS.', '.SSSSSSS.', '..SSSSS..'],
};

// Rows 7..11: torso, arms and legs. step 0/1 are the two walk frames.
function body(dir, pose, step) {
  if (pose === 'sit' || pose === 'nap') {
    return dir === 'side' ? ['...OOO...', '...OOA...', '...OOO...', '...LLLL..'] : ['..OOOOO..', '.AOOOOOA.', '..OOOOO..', '..LLLLL..'];
  }
  if (dir === 'side') {
    const arm = pose === 'walk' && step ? '...AOO...' : '...OOA...';
    const legs = pose === 'walk' ? (step ? ['....L....', '....FF...'] : ['...L.L...', '..F...F..']) : ['...L.L...', '...F.F...'];
    return ['...OOO...', arm, '...OOO...', ...legs];
  }
  const legs = pose === 'walk' ? (step ? ['..LL.LL..', '.....FF..'] : ['..LL.LL..', '..FF.....']) : ['..LL.LL..', '..FF.FF..'];
  return ['..OOOOO..', '.AOOOOOA.', '..OOOOO..', ...legs];
}

// Tiny hats and face hints, drawn after the hair (front / side only for face items).
const ACC = {
  glasses: (put, dir) => dir === 'down' && put(['', '', '', '', '', '..kEkEk..'], { k: '#3a2f45' }),
  sunglasses: (put, dir) => dir === 'down' && put(['', '', '', '', '', '..kkkkk..'], { k: '#26202e' }),
  headphones: (put, dir, k) => put(dir === 'side' ? ['', '', '...ggg...', '', '', '...cc....'] : ['', '', '..ggggg..', '', '', 'c.......c'], { g: '#4a4f5c', c: shade(k.outfit, 0.15) }),
  catears: (put, dir, k) => put(['', '.H.....H.', '.p.....p.'].map((r) => (dir === 'side' ? r.slice(0, 5) + '....' : r)), { H: k.hair, p: '#ffb3c6' }),
  bunnyears: (put, dir) => put(dir === 'side' ? ['..W.W....', '..W.W....'] : ['..W...W..', '..W...W..'], { W: '#f8f4f0' }),
  bow: (put, dir) => dir !== 'up' && put(['', '......RR.', '.......R.'], { R: '#ff5c8a' }),
  beanie: (put, dir, k) => put(['', '....w....', '..KKKKK..', '.kkkkkkk.'], { w: C.white, K: k.outfit, k: shade(k.outfit, -0.22) }),
  flower: (put, dir) => dir !== 'up' && put(['', '', '', '.......p.', '......pyp'], { p: '#ff9ccf', y: C.gold }),
  crown: (put) => put(['', '..G.G.G..', '..GGGGG..'], { G: C.gold }),
  wizard: (put) => put(['....P....', '...PsP...', '.ppppppp.'], { P: '#7b5cd6', p: '#5a3fb0', s: C.gold }),
  santahat: (put) => put(['', '..RRRR.w.', '.RRRRRRw.', '.wwwwwww.'], { R: '#e8484f', w: C.white }),
  antlers: (put, dir) => put(dir === 'side' ? ['..A.A....', '...AA....'] : ['A.A...A.A', '.AA...AA.'], { A: '#9a6638' }),
  witchhat: (put) => put(['....KK...', '...KKK...', '.kkkkkkk.'], { K: '#5a4180', k: '#45306a' }),
  partyhat: (put) => put(['....o....', '...PyP...', '..PPPPP..'], { P: '#ff6fae', y: C.gold, o: '#7cc8ff' }),
  halo: (put) => put(['..GGGGG..'], { G: '#ffe066' }),
};

// Outfit details on the torso (rows 7..9), front view.
function outfitMarks(cv, look, k, dy, dir) {
  const at = (x, y, c) => cv.set(1 + x, 1 + y + dy, c);
  if (dir !== 'down') return;
  if (look.outfit === 'suit') { at(4, 7, C.white); at(4, 8, C.red); }
  else if (look.outfit === 'hoodie') { at(3, 8, C.white); at(5, 8, C.white); }
  else if (look.outfit === 'overalls') { at(3, 7, k.outfit); at(5, 7, k.outfit); for (let x = 2; x <= 6; x++) at(x, 9, k.outfit); }
  else if (look.outfit === 'sweater') for (let x = 2; x <= 6; x++) at(x, 8, shade(k.outfit, 0.35));
  else if (look.outfit === 'spacesuit') at(4, 8, k.outfit);
  else if (look.outfit === 'santa') for (let x = 2; x <= 6; x++) at(x, 9, C.white);
}

// o: { dir: down|up|left|right, pose: walk|stand|sit|nap, step, hold, wave, blink, mood }
export function mapChar(look, o = {}) {
  const k = palette(look);
  const cv = new Canvas(CHAR_W, CHAR_H);
  const dir = o.dir === 'left' || o.dir === 'right' ? 'side' : o.dir === 'up' ? 'up' : 'down';
  const pose = o.pose || 'stand';
  const dy = pose === 'walk' && o.step ? 1 : 0;
  const base = outfitBase(look, k.outfit);
  const pants = look.outfit === 'overalls' ? k.outfit : look.outfit === 'spacesuit' ? '#c9ccd4' : look.outfit === 'santa' ? '#e8484f' : PANTS;
  const closed = pose === 'nap' || o.blink;
  const lg = {
    H: k.hair, h: k.hairDark, R: shade(k.outfit, 0.1), S: k.skin, E: closed ? shade(k.skin, -0.35) : C.ink, b: C.blush,
    O: base, A: k.skin, L: pants, F: SHOES,
  };
  const put = (rows, legend, y0 = 0) => cv.stamp(rows, 1, 1 + y0 + dy, legend);
  const hs = HAIR[look.hair] || HAIR.bob;
  put(FACE[dir], lg);
  put(hs[dir], lg);
  const torso = body(dir, pose, o.step);
  if (o.hold) { torso[1] = dir === 'side' ? '...OOO...' : '..OOOOO..'; }
  put(torso, lg, 7);
  outfitMarks(cv, look, k, dy, dir);
  if (o.hold) {
    // Both hands on the head: sleeves up the sides, hands at the temples.
    for (const x of dir === 'side' ? [2, 6] : [0, 8]) { cv.set(1 + x, 1 + 5 + dy, k.skin); cv.set(1 + x, 1 + 6 + dy, base); cv.set(1 + x, 1 + 7 + dy, base); }
  } else if (o.wave && dir === 'down') {
    const up = o.step ? 1 : 0;
    cv.p[(1 + 8 + dy) * CHAR_W + 8] = null;
    cv.set(1 + 8, 1 + 4 + up + dy, k.skin);
    cv.set(1 + 8, 1 + 5 + up + dy, base);
    cv.set(1 + 8, 1 + 6 + up + dy, base);
  }
  if (dir === 'down' && (o.mouth || o.hold)) cv.set(1 + 4, 1 + 6 + dy, C.mouth);
  ACC[look.accessory]?.((rows, legend) => put(rows, legend), dir, k);
  if (o.dir === 'left') flip(cv);
  cv.outline(C.outline);
  return cv;
}

// Subagents: a smaller character (5 px wide) with the same colours.
export function mapMini(look, o = {}) {
  const k = palette(look);
  const cv = new Canvas(MINI_CW, MINI_CH);
  const dir = o.dir === 'left' || o.dir === 'right' ? 'side' : o.dir === 'up' ? 'up' : 'down';
  const step = o.pose === 'walk' && o.step;
  const head = {
    down: ['.HHH.', 'HHHHH', 'HESEH', '.SSS.'],
    up: ['.HHH.', 'HHHHH', 'HHHHH', '.HHH.'],
    side: ['.HHH.', 'HHHHH', 'HHSES', '.SSS.'],
  }[dir];
  const sit = o.pose === 'sit' || o.pose === 'nap';
  const rows = [...head, '.OOO.', 'AOOOA', sit ? '.LLL.' : step ? 'L...L' : '.L.L.'];
  const lg = { H: k.hair, S: k.skin, E: o.pose === 'nap' ? shade(k.skin, -0.35) : C.ink, O: k.outfit, A: k.skin, L: PANTS };
  cv.stamp(rows, 1, 1 + (step ? 1 : 0), lg);
  if (o.dir === 'left') flip(cv);
  cv.outline(C.outline);
  return cv;
}

function flip(cv) {
  for (let y = 0; y < cv.h; y++) {
    const row = cv.p.slice(y * cv.w, (y + 1) * cv.w).reverse();
    for (let x = 0; x < cv.w; x++) cv.p[y * cv.w + x] = row[x];
  }
}

// ---------------------------------------------------------------- bubbles

const GLYPH = {
  '!': ['.G.', '.G.', '...', '.G.'],
  '?': ['GG.', '..G', '.G.', '.G.'],
  heart: ['...', 'G.G', 'GGG', '.G.'],
  arrow: ['...', 'G..', 'GG.', 'G..'],
  dots1: ['...', '...', 'G..', '...'],
  dots2: ['...', '...', 'G.G', '...'],
  dots3: ['...', '...', 'GGG', '...'],
};

// A 5x6 speech bubble with a 3x4 glyph, plus an outline (7x8 in total).
export function bubble(kind, fill, ink) {
  const cv = new Canvas(7, 8);
  cv.stamp(['.FFF.', 'FFFFF', 'FFFFF', 'FFFFF', 'FFFFF', '.FFF.'], 1, 1, { F: fill });
  cv.stamp(GLYPH[kind], 2, 2, { G: ink });
  cv.outline(C.outline);
  return cv;
}

// ---------------------------------------------------------------- pets

// Right-facing small pets for the map; legends come from pets.js coats.
const PETS = {
  cat: {
    walk: [['......C.C', 'T.....CCC', '.T....CeC', '.CCCCCCC.', '.C.C..C.C'], ['......C.C', '.T....CCC', 'T.....CeC', '.CCCCCCC.', '..CC...CC']],
    sit: ['....C.C.', '....CCC.', 'T...CeC.', '.T.CCCC.', '..CCCCC.'],
    sleep: ['...C.C...', '.CCCCCCT.', 'CCCCCCCTT'],
  },
  dog: {
    walk: [['......DDD', 'T....EDeD', '.T...EDDn', '.DDDDDDD.', '.D.D..D.D'], ['......DDD', '.T...EDeD', 'T....EDDn', '.DDDDDDD.', '..DD...DD']],
    sit: ['....DDD.', '...EDeD.', 'T..EDDn.', '.TDDDDD.', '..DDDDD.'],
    sleep: ['......DD.', '.DDDDEDDn', 'TDDDDDDD.'],
  },
  bunny: {
    walk: [['.....E.E.', '.....E.E.', '....BBBB.', '....BeBp.', '.BBBBBB..', 'wBB..BB..'], ['....E.E..', '.....E.E.', '....BBBB.', '....BeBp.', '.BBBBBB..', 'w.BBBB...']],
    sit: ['....E.E.', '....E.E.', '....BBBB', '....BeBp', '..BBBBB.', 'wBBBBBB.'],
    sleep: ['..EE.....', '.BBBEEE..', 'BBBBBBBBw'],
  },
};

export function mapPet(kind, coat, o = {}) {
  const s = PETS[kind] || PETS.cat;
  const rows = o.mode === 'sleep' ? s.sleep : o.mode === 'sit' ? s.sit : s.walk[o.step ? 1 : 0];
  const coats = COATS[kind] || COATS.cat;
  const lg = legend(kind, coats[coat % coats.length]);
  const w = Math.max(...rows.map((r) => r.length));
  const cv = new Canvas(w + 2, 8);
  const y0 = cv.h - 1 - rows.length;
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const c = row[dx] !== '.' && lg[row[dx]];
      if (c) cv.set(1 + (o.dir < 0 ? w - 1 - dx : dx), y0 + dy, c);
    }
  });
  cv.outline(C.outline);
  return cv;
}

// ---------------------------------------------------------------- furniture

// Each takes the plan canvas, a top-left pixel position and the theme's map palette.
export const FURNITURE = {
  // 12x6 desk: top surface and a darker front edge.
  desk(cv, x, y, pal) {
    for (let yy = 0; yy < 4; yy++) cv.span(y + yy, x, x + 11, yy === 0 ? shade(pal.desk[0], 0.2) : pal.desk[0]);
    cv.span(y + 4, x, x + 11, pal.desk[1]);
    cv.span(y + 5, x + 1, x + 10, shade(pal.desk[1], -0.25));
    cv.set(x + 1, y + 5, null);
    cv.set(x + 10, y + 5, null);
    for (const lx of [x, x + 11]) cv.set(lx, y + 5, shade(pal.desk[1], -0.35));
  },
  // 7x5 monitor facing the viewer, glowing in the state colour, on a small stand.
  monitor(cv, x, y, glow, f, off) {
    const rim = '#3a3f4e';
    cv.span(y, x, x + 6, rim);
    cv.span(y + 1, x, x + 6, rim);
    cv.span(y + 2, x, x + 6, rim);
    cv.span(y + 1, x + 1, x + 5, glow);
    cv.span(y + 2, x + 1, x + 5, off ? glow : shade(glow, -0.2));
    if (off) cv.set(x + 1, y + 1, '#5a6278');
    else if ((f >> 2) % 2) cv.set(x + 1 + ((f >> 3) % 4), y + 1, shade(glow, 0.5));
    cv.span(y + 3, x + 1, x + 5, rim);
    cv.set(x + 3, y + 4, rim);
  },
  // 7x6 office chair seen from the front: a backrest over a seat.
  chair(cv, x, y, color) {
    cv.span(y, x + 1, x + 5, shade(color, 0.15));
    for (let yy = 1; yy < 4; yy++) cv.span(y + yy, x + 1, x + 5, color);
    cv.span(y + 4, x, x + 6, shade(color, -0.15));
    cv.span(y + 5, x + 1, x + 5, shade(color, -0.3));
  },
  // 12x7 bed: frame and pillow behind the sleeper, blanket in front of it.
  bedBack(cv, x, y, pal) {
    const frame = shade(pal.table[0], -0.1);
    for (let yy = 0; yy < 7; yy++) cv.span(y + yy, x, x + 11, frame);
    for (let yy = 1; yy < 6; yy++) cv.span(y + yy, x + 1, x + 10, '#f4f1ee');
    cv.span(y + 1, x + 3, x + 8, '#ffffff');
    cv.span(y + 2, x + 3, x + 8, '#e6e2dc');
  },
  bedFront(cv, x, y, pal) {
    const blanket = shade(pal.sofa[0], 0.25);
    for (let yy = 4; yy < 6; yy++) cv.span(y + yy, x + 1, x + 10, blanket);
    cv.span(y + 4, x + 1, x + 10, shade(blanket, 0.2));
    cv.span(y + 6, x, x + 11, shade(pal.table[0], -0.3));
  },
  // A table w x h px with a lighter top and a darker front.
  table(cv, x, y, w, h, pal) {
    for (let yy = 0; yy < h - 2; yy++) cv.span(y + yy, x, x + w - 1, yy === 0 ? shade(pal.table[0], 0.2) : pal.table[0]);
    cv.span(y + h - 2, x, x + w - 1, pal.table[1]);
    cv.span(y + h - 1, x + 1, x + 2, shade(pal.table[1], -0.3));
    cv.span(y + h - 1, x + w - 3, x + w - 2, shade(pal.table[1], -0.3));
  },
  // 20x9 sofa, split in a back (drawn behind sitters) and a front with arms.
  sofaBack(cv, x, y, pal) {
    const [c, d] = pal.sofa;
    cv.span(y, x + 2, x + 17, shade(c, 0.15));
    for (let yy = 1; yy < 5; yy++) cv.span(y + yy, x + 1, x + 18, c);
    cv.span(y + 5, x + 3, x + 16, shade(c, 0.1));
    cv.span(y + 6, x + 3, x + 16, shade(c, 0.1));
    cv.set(x + 10, y + 2, d); cv.set(x + 10, y + 3, d);
  },
  sofaFront(cv, x, y, pal) {
    const [c, d] = pal.sofa;
    for (const ax of [x, x + 17]) for (let yy = 2; yy < 8; yy++) cv.span(y + yy, ax, ax + 2, yy === 2 ? shade(c, 0.15) : c);
    cv.span(y + 7, x + 3, x + 16, d);
    cv.span(y + 8, x + 1, x + 18, shade(d, -0.3));
  },
  coffeeTable(cv, x, y, pal, f) {
    FURNITURE.table(cv, x, y, 12, 5, pal);
    cv.stamp(['ww', 'wr'], x + 3, y + 1, { w: C.white, r: '#ff8fc0' });
    cv.set(x + 3 + ((f >> 3) % 2), y - 1, C.steam);
    cv.span(y + 1, x + 7, x + 9, '#6fb3ff');
  },
  plant(cv, x, y, f) {
    const s = (f >> 3) % 2;
    cv.stamp(['.g.g..', 'gGgGg.', '.gGgGg', 'gGgGg.', '..G...'], x + s * 0, y, { g: '#5cc77a', G: '#3d9e5c' });
    cv.stamp(['.PPPP.', '.pppp.', '..PP..'], x, y + 5, { P: '#d9774a', p: '#b85f38' });
  },
  cooler(cv, x, y) {
    cv.stamp(['.bbb.', '.bbb.', 'wwwww', 'wgwww', 'wwwww', 'wwwww', 'ddddd'], x, y, { b: '#7cc8ff', w: '#e6ecf5', g: '#6b7282', d: '#9aa3b2' });
  },
  mat(cv, x, y, w, h, color) {
    for (let yy = 0; yy < h; yy++) cv.span(y + yy, x, x + w - 1, yy === 0 || yy === h - 1 ? shade(color, -0.25) : color);
    for (let yy = 1; yy < h - 1; yy++) { cv.set(x, y + yy, shade(color, -0.25)); cv.set(x + w - 1, y + yy, shade(color, -0.25)); }
    cv.set(x + (w >> 1), y + 1, shade(color, -0.4));
    cv.set(x + (w >> 1), y + 3, shade(color, -0.4));
  },
};

// Things hung on a wall face (6 px of usable height below the cap).
export const WALL_DECOR = {
  bookshelf: { w: 10, draw(cv, x, y) {
    for (let yy = 0; yy < 7; yy++) cv.span(y + yy, x, x + 9, '#7a5236');
    const books = ['#ef5b5b', '#6fb3ff', '#ffd65c', '#6fdcb0', '#c3a6ff', '#ff8fc0'];
    for (const sy of [1, 4]) for (let i = 1; i < 9; i++) { cv.set(x + i, y + sy, books[(i + sy) % books.length]); cv.set(x + i, y + sy + 1, books[(i + sy) % books.length]); }
  } },
  clock: { w: 5, draw(cv, x, y, f) {
    cv.stamp(['.fff.', 'fwkwf', 'fwkkf', 'fwwwf', '.fff.'], x, y + 1, { f: '#ff8fc0', w: C.white, k: C.ink });
    if ((f >> 3) % 2) cv.set(x + 3, y + 2, C.ink);
  } },
  window: { w: 10, draw(cv, x, y, f, theme) {
    const sky = theme === 'night' ? '#1a2350' : theme === 'space' ? '#0d1028' : '#8fd0ff';
    for (let yy = 0; yy < 6; yy++) cv.span(y + yy, x, x + 9, '#e8dccb');
    for (let yy = 1; yy < 5; yy++) cv.span(y + yy, x + 1, x + 8, sky);
    for (let yy = 1; yy < 5; yy++) cv.set(x + 5, y + yy, '#e8dccb');
    if (theme === 'night') cv.stamp(['mm', 'm.'], x + 2, y + 1, { m: '#fff3c4' });
    else if (theme === 'space') { cv.set(x + 2, y + 2, C.white); cv.set(x + 7, y + 3, '#9aa4e0'); }
    else cv.span(y + 2, x + 1 + ((f >> 4) % 3), x + 3 + ((f >> 4) % 3), C.white);
  } },
  picture: { w: 6, draw(cv, x, y) {
    cv.stamp(['ffffff', 'fsssyf', 'fsggsf', 'fggggf', 'ffffff'], x, y + 1, { f: '#c99a66', s: '#8fd0ff', y: '#ffe27a', g: '#5cc77a' });
  } },
  poster: { w: 5, draw(cv, x, y) {
    cv.stamp(['ppppp', 'pwwwp', 'pwrwp', 'pwwwp', 'ppppp'], x, y + 1, { p: '#c3a6ff', w: '#fff4f0', r: '#ff6b6b' });
  } },
  whiteboard: { w: 12, draw(cv, x, y) {
    for (let yy = 0; yy < 6; yy++) cv.span(y + yy, x, x + 11, '#9aa3b2');
    for (let yy = 1; yy < 5; yy++) cv.span(y + yy, x + 1, x + 10, '#f4f6fa');
    cv.span(y + 2, x + 2, x + 6, '#6fb3ff');
    cv.span(y + 3, x + 2, x + 8, '#ff8fc0');
    cv.set(x + 9, y + 2, '#6ee7a0');
  } },
  coats: { w: 7, draw(cv, x, y) {
    cv.span(y + 1, x, x + 6, '#7a5236');
    cv.stamp(['r...b', 'rr.bb', 'rr.bb'], x + 1, y + 2, { r: '#ef5b5b', b: '#6fb3ff' });
  } },
};

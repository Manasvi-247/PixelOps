// Room themes: desk colours, a pixel background, decorations placed in free floor
// space, and text colours that stay readable on that background.

import { Canvas } from './sprites.js';
import { C } from './palette.js';

const GREY = '#8b90a0';
const DIM = '#4a4f5c';

// Cheap stable hash of a pixel position, for stars and wallpaper.
export function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

// ---------------------------------------------------------------- backgrounds

function spaceBg(x, hy, f) {
  const h = hash(x, hy);
  if (h % 53 === 0) {
    const tw = ((f >> 2) + (h >>> 8)) % 9;
    if (tw === 0) return '#ffffff';
    return ['#7d86c0', '#9aa4e0', '#6a7099'][(h >>> 4) % 3];
  }
  if (h % 997 === 1) return '#ffe9a8';
  return '#0d1028';
}

function nightBg(x, hy) {
  // Dark blue wallpaper with a faint diamond pattern.
  if ((x + hy) % 8 === 0 && hy % 4 === 0) return '#222b52';
  return '#181f3d';
}

function cafeBg(x, hy, f) {
  // String of warm bulbs hanging along the top row, then wooden wall planks.
  if (hy === 2) return x % 6 === 3 ? '#2a1c15' : '#5c4334';
  if (hy === 3 && x % 6 === 3) {
    const on = (Math.floor(x / 6) + (f >> 3)) % 5 !== 0;
    return on ? ['#ffd27a', '#ffb36b', '#ffe6a8'][Math.floor(x / 6) % 3] : '#8a6a3e';
  }
  if (x % 9 === 0) return '#33231c';
  return '#3d2a21';
}

// ---------------------------------------------------------------- decorations

// Each draws onto a canvas of its own w x h (in pixels) and is outlined after.
// `at` anchors it: ceil hangs from the top row, floor stands on the bottom, wall floats.
const DECOR = {
  plant: {
    at: 'floor', w: 9, h: 12,
    draw(cv, f) {
      const s = (f >> 3) % 2;
      cv.stamp([
        '..g...g..',
        '.gGg.gGg.',
        'gGgGgGgGg',
        '.gGgGgGg.',
        'gGg.G.gGg',
        '.g..G..g.',
        '....G....',
      ], 0, s ? 0 : 1, { g: '#5cc77a', G: '#3d9e5c' });
      cv.stamp(['.PPPPPPP.', '.ppppppp.', '..PPPPP..', '..PPPPP..', '...PPP...'], 0, 7, { P: '#d9774a', p: '#f0a070' });
    },
  },
  window: {
    at: 'wall', w: 14, h: 12,
    draw(cv, f) {
      const frame = '#e8dccb';
      for (let y = 0; y < 12; y++) cv.span(y, 0, 13, frame);
      for (let y = 1; y < 11; y++) cv.span(y, 1, 12, y < 6 ? '#8fd0ff' : '#b8e4ff');
      cv.span(5, 1, 12, frame);
      for (let y = 1; y < 11; y++) cv.set(7, y, frame);
      const cx = 2 + ((f >> 4) % 4);
      cv.stamp(['.ww.', 'wwww'], cx, 2, { w: '#ffffff' });
      cv.stamp(['.yy', 'yyy'], 9, 7, { y: '#ffe27a' });
    },
  },
  clock: {
    at: 'wall', w: 8, h: 8,
    draw(cv, f) {
      cv.stamp(['..ffff..', '.fwwwwf.', 'fwwkwwwf', 'fwwkwwwf', 'fwwkkwwf', 'fwwwwwwf', '.fwwwwf.', '..ffff..'], 0, 0,
        { f: '#ff8fc0', w: '#ffffff', k: C.ink });
      if ((f >> 3) % 2) cv.set(5, 4, C.ink);
    },
  },
  menu: {
    at: 'wall', w: 14, h: 12,
    draw(cv) {
      for (let y = 0; y < 12; y++) cv.span(y, 0, 13, '#8a5a36');
      for (let y = 1; y < 11; y++) cv.span(y, 1, 12, '#2d3a33');
      cv.span(2, 3, 10, '#f4efe6');
      cv.span(4, 2, 7, '#c8d4cc'); cv.set(11, 4, '#ffd27a');
      cv.span(6, 2, 8, '#c8d4cc'); cv.set(11, 6, '#ffd27a');
      cv.span(8, 2, 6, '#c8d4cc'); cv.set(11, 8, '#ff9ccf');
    },
  },
  coffee: {
    at: 'wall', w: 12, h: 14,
    draw(cv, f) {
      const s = (f >> 2) % 3;
      cv.set(4 + (s === 1 ? 1 : 0), s === 2 ? 0 : 1, C.steam);
      cv.set(6 - (s === 1 ? 1 : 0), 0, C.steam);
      cv.stamp([
        '.MMMMMMMMMM.',
        'MMMMMMMMMMMM',
        'MmmmmmmmmMrM',
        'MMMMMMMMMMMM',
        'MMMhhhhMMgMM',
        'MM..hh..MMMM',
        'MM.....  MMM',
        'MM.cccc.MMMM',
        'MM.cccc.MMMM',
        'MMMMMMMMMMMM',
        'dddddddddddd',
        'bbbbbbbbbbbb',
      ], 0, 2, { b: '#8a5a36', M: '#c9ccd4', m: '#a3a8b4', r: '#ff6b6b', h: '#6b7282', g: (f >> 3) % 2 ? '#6ee7a0' : '#2f8a5a', c: '#f4efe6', d: '#7a8090' });
      cv.set(5, 9, '#6b3f2a'); cv.set(4, 9, '#6b3f2a');
    },
  },
  cake: {
    at: 'wall', w: 10, h: 10,
    draw(cv) {
      cv.stamp([
        '....c.....',
        '...www....',
        '..wwwww...',
        '.pppppppp.',
        '.yyyyyyyy.',
        '.pppppppp.',
        '.yyyyyyyy.',
        'gggggggggg',
        '...gggg...',
        'bbbbbbbbbb',
      ], 0, 0, { b: '#8a5a36', c: C.red, w: '#fff4f0', p: '#ff9ccf', y: '#ffe6b0', g: '#c9ccd4' });
    },
  },
  pendant: {
    at: 'ceil', w: 8, h: 10,
    draw(cv, f) {
      for (let y = 0; y < 4; y++) cv.set(3, y, '#2a1c15');
      cv.stamp(['..SSSS..', '.SSSSSS.', 'SSSSSSSS'], 0, 4, { S: '#e0a050' });
      const on = (f % 31) > 0;
      cv.stamp(['..LLLL..', '...LL...'], 0, 7, { L: on ? '#fff0b0' : '#c8a060' });
    },
  },
  planet: {
    at: 'wall', w: 14, h: 12,
    draw(cv, f) {
      cv.stamp(['....pppppp....', '..pppPPpppqp..', '.ppPPppppppqp.', '.pPpppppqqppp.', 'ppppppppqqqppp',
        'pppppppppppppp', '.ppqqppppppppp.', '.pqqqpppppppp.', '..pppppppppp..', '....pppppp....'], 0, 1,
      { p: '#c98bff', P: '#efd8ff', q: '#9a5fd8' });
      // A tilted ring in front of the planet.
      cv.stamp(['rr............', '.rrr..........', '...rrrr.......', '......rrrrr...', '..........rrrr'], 0, 4, { r: '#ffd27a' });
      if ((f >> 3) % 2) cv.set(13, 0, '#ffffff');
    },
  },
  moon: {
    at: 'wall', w: 8, h: 8,
    draw(cv) {
      cv.stamp(['..mmmm..', '.mmmmmm.', 'mmmcmmmm', 'mmmmmmcm', 'mcmmmmmm', 'mmmmmcmm', '.mmmmmm.', '..mmmm..'], 0, 0,
        { m: '#d8dde5', c: '#a8aebb' });
    },
  },
  rocket: {
    at: 'wall', w: 8, h: 14,
    draw(cv, f) {
      cv.stamp(['...rr...', '..rwwr..', '..wwww..', '..wbbw..', '..wbbw..', '..wwww..', '.rwwwwr.', 'rrwwwwrr', 'r.wwww.r', '...rr...'], 0, 0,
        { r: '#ff6b6b', w: '#eef0ff', b: '#7cc8ff' });
      const fl = (f >> 1) % 2;
      cv.stamp(fl ? ['..oyyo..', '...oo...', '...o....'] : ['...yy...', '..oyyo..', '....o...'], 0, 10, { y: '#ffe27a', o: '#ff9a4d' });
    },
  },
  moonWindow: {
    at: 'wall', w: 12, h: 12,
    draw(cv, f) {
      const frame = '#4a5788';
      for (let y = 0; y < 12; y++) cv.span(y, 0, 11, frame);
      for (let y = 1; y < 10; y++) cv.span(y, 1, 10, '#0d1430');
      cv.stamp(['.mmm', 'mmm.', 'mm..', 'mmm.', '.mmm'], 6, 2, { m: '#fff3c4' });
      const tw = (f >> 2) % 4;
      cv.set(2, 2, tw === 0 ? '#ffffff' : '#8a96c8');
      cv.set(3, 7, tw === 2 ? '#ffffff' : '#8a96c8');
      cv.set(9, 8, '#8a96c8');
      cv.span(10, 0, 11, '#6a78b0');
      cv.span(11, 0, 11, '#38426e');
    },
  },
  floorLamp: {
    at: 'floor', w: 8, h: 16,
    draw(cv, f) {
      const glow = (f % 37) < 1 ? '#e0b860' : '#ffe08a';
      cv.stamp(['.SSSSSS.', 'SSSSSSSS', '.gggggg.'], 0, 0, { S: '#e8a860', g: glow });
      for (let y = 3; y < 15; y++) cv.set(3, y, '#5a6080');
      cv.span(15, 1, 6, '#5a6080');
    },
  },
  bookshelf: {
    at: 'floor', w: 12, h: 12,
    draw(cv) {
      for (let y = 0; y < 12; y++) cv.span(y, 0, 11, '#7a5236');
      const books = ['#ef5b5b', '#6fb3ff', '#ffd65c', '#6fdcb0', '#c3a6ff', '#ff8fc0', '#ffb454', '#6fb3ff'];
      for (const sy of [1, 6]) for (let x = 1; x < 11; x++) {
        const c = books[(x * 3 + sy) % books.length];
        const t = (x + sy) % 4 === 0 ? 1 : 0;
        for (let y = sy + t; y < sy + 4; y++) cv.set(x, y, c);
      }
    },
  },
};

// ---------------------------------------------------------------- themes

export const THEMES = {
  office: {
    name: 'office', label: 'Office',
    desk: {},
    bg: null,
    accent: '#ff8fc0',
    decor: ['window', 'plant', 'clock', 'bookshelf'],
    room: { wall: '#e6d3b8', trim: '#a88462', side: '#8c6e52', plate: '#ff8fc0', hall: null },
    map: {
      wood: ['#cfa577', '#c49a6c', '#b88e61'], tile: ['#e6e1d6', '#dad4c7'], carpet: ['#7b95c9', '#7088bc', '#5f78ab'],
      hall: ['#ebe5d9', '#e0d9cb'], wall: '#efe4d2', wallCap: '#6e5a48', wallBase: '#b49c80', wallSide: '#8c7764',
      desk: ['#ece6dc', '#b8ae9e'], sofa: ['#e0645c', '#b8433d'], table: ['#b07444', '#8a5530'], mat: '#ffd23f', door: '#9a6638', outside: '#2a2530',
    },
  },
  cafe: {
    name: 'cafe', label: 'Café',
    desk: { top: '#c98a52', front: '#9a5e34', dark: '#6e3f22' },
    bg: cafeBg, base: '#3d2a21', bar: '#2a1c15', accent: '#ffb86b', text: '#f6eadb',
    ink: { [GREY]: '#bfa58e', [DIM]: '#6a5040' },
    decor: ['pendant', 'menu', 'pendant', 'coffee', 'cake', 'plant', 'plant'],
    room: { wall: '#a8683e', trim: '#5c3a22', side: '#6e4428', plate: '#ffb86b', hall: '#241812' },
    map: {
      wood: ['#b08460', '#a67b58', '#9a7150'], tile: ['#eadcc2', '#dfcfb2'], carpet: ['#7d9a76', '#738f6c', '#678262'],
      hall: ['#e8d9bd', '#ddcbab'], wall: '#b8704a', wallCap: '#3d2a21', wallBase: '#7a4a2a', wallSide: '#5c3a22',
      desk: ['#ead8bc', '#bfa37c'], sofa: ['#c0705a', '#9a5442'], table: ['#6e4428', '#4a2c18'], mat: '#ffb86b', door: '#5c3a22', outside: '#1c120d',
    },
  },
  space: {
    name: 'space', label: 'Space station',
    desk: { top: '#b8c2d6', front: '#7d879c', dark: '#4f5668', lights: ['#6ee7a0', '#ff6b6b', '#7cc8ff'] },
    bg: spaceBg, base: '#0d1028', bar: '#070917', accent: '#7ad7ff', text: '#e6ecff',
    ink: { [GREY]: '#8e97c4', [DIM]: '#3a4270' },
    decor: ['planet', 'rocket', 'moon'],
    room: { wall: '#7d879c', trim: '#4f5668', side: '#5d6578', plate: '#7ad7ff', hall: '#05060f' },
    map: {
      wood: ['#565f73', '#515a6d', '#4b5466'], tile: ['#636c80', '#5d6679'], carpet: ['#584a7e', '#524475', '#4b3e6c'],
      hall: ['#5f687c', '#586175'], wall: '#3a4260', wallCap: '#1a1e33', wallBase: '#59628a', wallSide: '#2a3048',
      desk: ['#d6dce8', '#99a3b8'], sofa: ['#3fb8c4', '#2a8a94'], table: ['#9aa3b2', '#6b7282'], mat: '#7ad7ff', door: '#59628a', outside: '#0d1028',
    },
  },
  night: {
    name: 'night', label: 'Night shift',
    desk: { top: '#8a6a58', front: '#6a4c3e', dark: '#4a3328', lamp: '#ffe08a', lampShade: '#e8a860' },
    bg: nightBg, base: '#181f3d', bar: '#0f142b', accent: '#9fb4ff', text: '#dfe6ff',
    ink: { [GREY]: '#8e9ac4', [DIM]: '#3a4470' },
    decor: ['moonWindow', 'floorLamp', 'plant', 'moonWindow', 'plant'],
    room: { wall: '#4a5788', trim: '#2a3260', side: '#38426e', plate: '#9fb4ff', hall: '#0a0e20' },
    map: {
      wood: ['#5e4c5e', '#584758', '#524252'], tile: ['#474d6a', '#424863'], carpet: ['#38487a', '#344373', '#303e6b'],
      hall: ['#454b68', '#3f4560'], wall: '#323c6e', wallCap: '#141a36', wallBase: '#28305a', wallSide: '#1f2650',
      desk: ['#c9b49c', '#957f68'], sofa: ['#9a5a8a', '#7a4070'], table: ['#6a4c3e', '#4a3328'], mat: '#ffe08a', door: '#4a3328', outside: '#0a0e20',
    },
  },
};

export const THEME_NAMES = Object.keys(THEMES);

export function getTheme(name) {
  return THEMES[String(name || '').toLowerCase()] || THEMES.office;
}

export function isTheme(name) {
  return Object.hasOwn(THEMES, String(name || '').toLowerCase());
}

export function nextTheme(name, step = 1) {
  const i = THEME_NAMES.indexOf(getTheme(name).name);
  return THEME_NAMES[(i + step + THEME_NAMES.length) % THEME_NAMES.length];
}

// ---------------------------------------------------------------- placement

// Marks cells taken by tile blocks (pixels + text) plus a one-cell margin.
export function occupancy(cols, rows, blocks, blockH) {
  const busy = Array.from({ length: rows }, () => new Array(cols).fill(false));
  const mark = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, y0); y <= Math.min(rows - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(cols - 1, x1); x++) busy[y][x] = true;
  };
  mark(0, 0, cols - 1, 1);
  mark(0, rows - 2, cols - 1, rows - 1);
  for (const b of blocks) for (const it of b.items) mark(it.x - 1, b.top, it.x + it.w, b.top + blockH - 1);
  return { busy, mark };
}

function fits(busy, x, y, w, h) {
  if (y < 0 || x < 0 || y + h > busy.length || x + w > busy[0].length) return false;
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (busy[yy][xx]) return false;
  return true;
}

// Finds a spot for each decoration, preferring the right and top of the free space.
// Returns [{ name, x, y }] in cells; deterministic for a given layout.
// `area` ({ x0, y0, x1, y1 } in cells) keeps every decoration inside it (a room's floor).
export function placeDecor(names, cols, rows, blocks, blockH, keep = null, area = null) {
  const { busy, mark } = occupancy(cols, rows, blocks, blockH);
  if (keep) mark(keep.x0, keep.y0, keep.x1, keep.y1);
  if (area) {
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (x < area.x0 || x > area.x1 || y < area.y0 || y > area.y1) busy[y][x] = true;
    }
  }
  const out = [];
  for (const name of names) {
    const d = DECOR[name];
    if (!d) continue;
    const w = d.w + 2;
    const h = Math.ceil((d.h + 2) / 2);
    let ys = [];
    for (let y = area ? area.y0 : 2; y + h <= rows - 2; y++) ys.push(y);
    if (d.at === 'ceil') ys = ys.slice(0, 1);
    if (d.at === 'floor') ys.reverse();
    let spot = null;
    for (const y of ys) {
      for (let x = cols - w - 1; x >= 1 && !spot; x--) if (fits(busy, x - 1, y, w + 2, h) || (area && fits(busy, x, y, w, h))) spot = { name, x, y };
      if (spot) break;
    }
    if (!spot) continue;
    mark(spot.x - 2, spot.y, spot.x + w + 1, spot.y + h - 1);
    out.push(spot);
  }
  return out;
}

export function drawDecor(scr, spots, frame) {
  for (const s of spots) {
    const d = DECOR[s.name];
    const cv = new Canvas(d.w + 2, d.h + 2);
    const inner = new Canvas(d.w, d.h);
    d.draw(inner, frame + s.x);
    for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) cv.set(x + 1, y + 1, inner.get(x, y));
    cv.outline(C.outline);
    for (let y = 0; y < cv.h; y++) for (let x = 0; x < cv.w; x++) {
      const c = cv.get(x, y);
      const cell = scr.cell(s.x + x, s.y + (y >> 1));
      if (c && cell && cell.ch === null) scr.px(s.x + x, s.y * 2 + y, c);
    }
  }
}

// ---------------------------------------------------------------- painting

// Fills every empty pixel with the theme's background (no-op for office), so it
// can run after the room is drawn. The top and bottom rows get a solid bar.
// `outside(x, y)` (optional) marks cells between rooms, which get the theme's hall colour.
export function paintBackground(scr, theme, frame, outside = null) {
  if (!theme.bg) return;
  const hall = theme.room?.hall;
  for (let y = 0; y < scr.rows; y++) {
    const bar = y === 0 || y === scr.rows - 1;
    for (let x = 0; x < scr.cols; x++) {
      const c = scr.cell(x, y);
      if (c.ch !== null) continue;
      const out = !bar && hall && outside?.(x, y);
      if (!c.t) c.t = bar ? theme.bar : out ? hall : theme.bg(x, y * 2, frame);
      if (!c.b) c.b = bar ? theme.bar : out ? hall : theme.bg(x, y * 2 + 1, frame);
    }
  }
}

// Gives text cells the theme's background and readable colours.
export function finishText(scr, theme) {
  if (!theme.bg) return;
  for (let y = 0; y < scr.rows; y++) {
    const bar = y === 0 || y === scr.rows - 1;
    for (let x = 0; x < scr.cols; x++) {
      const c = scr.cell(x, y);
      if (c.ch === null) continue;
      if (!c.bg) c.bg = bar ? theme.bar : theme.base;
      if (!c.fg) c.fg = theme.text;
      else if (theme.ink?.[c.fg]) c.fg = theme.ink[c.fg];
    }
  }
}

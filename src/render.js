// Terminal drawing: a cell buffer that holds half-block pixels and text, plus the
// room, list, dress-up and recap views.

import { Canvas, drawAgent, drawMini, drawFaceIcon, drawCompact, drawCompactMini, TILE_W, TILE_H, MINI_W, SMALL_W, SMALL_H, SMALL_MINI_W } from './sprites.js';
import { hexToRgb, STATE_COLORS, STATE_LABELS } from './palette.js';
import { SLOTS, lockedAt, encodeLook } from './looks.js';
import { counts, historyBuckets } from './sessions.js';
import { DEFAULTS } from './config.js';
import { getTheme, paintBackground, placeDecor, drawDecor, finishText } from './themes.js';
import { petLanes, petWorld, drawPets, PET_W, PET_H } from './pets.js';

const RESET = '\x1b[0m';

export class Screen {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.cells = Array.from({ length: cols * rows }, () => ({ t: null, b: null, ch: null, fg: null, bg: null, bold: false }));
  }
  cell(x, y) {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return null;
    return this.cells[y * this.cols + x];
  }
  px(x, hy, c) {
    const cell = this.cell(x, hy >> 1);
    if (!cell) return;
    if (hy & 1) cell.b = c; else cell.t = c;
    cell.ch = null;
  }
  blit(cv, col, row, scale = 1) {
    for (let y = 0; y < cv.h; y++) {
      for (let x = 0; x < cv.w; x++) {
        const c = cv.get(x, y);
        if (!c) continue;
        if (scale === 1) this.px(col + x, row * 2 + y, c);
        else for (let sx = 0; sx < 2; sx++) for (let sy = 0; sy < 2; sy++) this.px(col + x * 2 + sx, row * 2 + y * 2 + sy, c);
      }
    }
  }
  text(x, y, str, fg = null, bg = null, bold = false) {
    let i = 0;
    for (const ch of String(str)) {
      const cell = this.cell(x + i++, y);
      if (!cell) continue;
      Object.assign(cell, { ch, fg, bg, bold, t: null, b: null });
    }
    return i;
  }
  fill(x, y, w, bg) {
    for (let i = 0; i < w; i++) this.text(x + i, y, ' ', null, bg);
  }
  lines() {
    const out = [];
    for (let y = 0; y < this.rows; y++) {
      let s = '';
      let fg = undefined, bg = undefined, bold = false;
      const setFg = (c) => { if (c === fg) return; fg = c; s += c ? `\x1b[38;2;${hexToRgb(c).join(';')}m` : '\x1b[39m'; };
      const setBg = (c) => { if (c === bg) return; bg = c; s += c ? `\x1b[48;2;${hexToRgb(c).join(';')}m` : '\x1b[49m'; };
      for (let x = 0; x < this.cols; x++) {
        const c = this.cells[y * this.cols + x];
        if (c.ch !== null) {
          if (c.bold !== bold) { bold = c.bold; s += bold ? '\x1b[1m' : '\x1b[22m'; }
          setFg(c.fg); setBg(c.bg); s += c.ch;
          continue;
        }
        if (bold) { bold = false; s += '\x1b[22m'; }
        if (c.t && c.b) {
          // A solid cell is a coloured space: the background fills the whole cell, including
          // any extra line spacing, where a █ glyph would leave a dark seam.
          if (c.t === c.b) { setBg(c.t); s += ' '; } else { setFg(c.t); setBg(c.b); s += '▀'; }
        } else if (c.t) { setBg(null); setFg(c.t); s += '▀'; }
        else if (c.b) { setBg(null); setFg(c.b); s += '▄'; }
        else { setBg(null); s += ' '; }
      }
      out.push(s + RESET);
    }
    return out;
  }
}

// ---------------------------------------------------------------- helpers

const GREY = '#8b90a0';
const DARK = '#1b1622';
const PINK = '#ff8fc0';
const YELLOW = '#ffd23f';
const RED = '#ff6b6b';
const GREEN = '#6ee7a0';
const LOOP = '#ff9a4d';

export function ago(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function clip(s, n) {
  s = String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  return s.length > n ? s.slice(0, Math.max(0, n - 1)) + '…' : s;
}

export function tokens(n) {
  n = n || 0;
  if (n < 1000) return String(n);
  if (n < 1e6) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)}k`;
  return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
}

export function ctxColor(pct, cfg = DEFAULTS) {
  if (pct >= cfg.contextHighPct) return RED;
  if (pct >= cfg.contextWarnPct) return YELLOW;
  return GREEN;
}

// "ctx ▰▰▰▱▱ 62%": always the same width so the columns after it line up.
export function meterText(pct, cells = 5, prefix = true) {
  const head = prefix ? 'ctx ' : '';
  if (pct == null) return `${head}${'▱'.repeat(cells)}  –`;
  const k = Math.max(0, Math.min(cells, Math.round((pct / 100) * cells)));
  return `${head}${'▰'.repeat(k)}${'▱'.repeat(cells - k)}${pct >= 100 ? '' : ' '}${String(pct).padStart(2)}%`;
}

function drawMeter(scr, x, y, a, cfg, cells = 5, prefix = true) {
  const color = a.ctxPct == null ? GREY : ctxColor(a.ctxPct, cfg);
  return scr.text(x, y, meterText(a.ctxPct, cells, prefix), color);
}

// One coloured cell per time bucket; '·' where there is no data yet.
function drawStrip(scr, x, y, a, n, cfg, now) {
  const b = historyBuckets(a.history, now, cfg.historyMinutes * 60000, n);
  b.forEach((st, i) => scr.text(x + i, y, st ? '▆' : '·', st ? STATE_COLORS[st] || GREY : '#4a4f5c'));
  return n;
}

export function header(scr, agents, ui) {
  const c = counts(agents);
  let x = scr.text(0, 0, ' PixelOps ', DARK, getTheme(ui.theme).accent, true) + 1;
  x += scr.text(x, 0, `● ${c.working} working`, STATE_COLORS.typing) + 2;
  x += scr.text(x, 0, `! ${c.needs} need${c.needs === 1 ? 's' : ''} you`, c.needs ? DARK : GREY, c.needs ? YELLOW : null, !!c.needs) + 2;
  if (c.looping) x += scr.text(x, 0, `↻ ${c.looping} looping`, DARK, LOOP, true) + 2;
  x += scr.text(x, 0, `♥ ${c.done} done`, PINK) + 2;
  x += scr.text(x, 0, `z ${c.asleep} asleep`, GREY) + 2;
  // An update notice takes the right corner over the hooks hint.
  const update = ui.update === 'local' ? 'PixelOps was updated · R to restart'
    : ui.npmLatest ? `PixelOps ${ui.npmLatest} is out · npm i -g pixelops` : '';
  let right = update || (ui.demo ? 'demo mode' : ui.hooks ? 'hooks on' : 'hooks off · pixelops install-hooks');
  // On a narrow screen the notice shortens, and it always wins over the counts.
  if (update && x + right.length + 1 >= scr.cols) right = ui.update === 'local' ? ' updated · R ' : ` ${ui.npmLatest} out `;
  if (update) scr.text(Math.max(0, scr.cols - right.length - 1), 0, right, DARK, YELLOW, true);
  else if (x + right.length + 1 < scr.cols) scr.text(scr.cols - right.length - 1, 0, right, GREY);
}

export const NEXT_VIEW = { room: 'map', map: 'list', list: 'room' };

export function conflictLine(agents) {
  const conflicts = [];
  for (const a of agents) for (const k of a.conflicts || []) if (a.name < k.with) conflicts.push(`${a.name} and ${k.with} are both editing ${k.file.split('/').pop()}`);
  return conflicts.length ? `! ${[...new Set(conflicts)].join('  ·  ')}` : '';
}

export function footer(scr, ui, agents) {
  const conflicts = conflictLine(agents);
  if (conflicts) scr.text(1, scr.rows - 2, clip(conflicts, scr.cols - 2), RED, null, true);
  const view = ui.view === 'map' || ui.view === 'list' ? ui.view : 'room';
  const keys = `←→↑↓ select   enter jump   d dress up   v ${NEXT_VIEW[view]}   +/- zoom   c settings   T theme   r recap   n notify ${ui.notify ? 'on' : 'off'}   q quit`;
  scr.text(1, scr.rows - 1, clip(ui.flash || keys, scr.cols - 2), ui.flash ? YELLOW : GREY);
}

// ---------------------------------------------------------------- room view

// Tile sizes: normal is the full desk, small a compact sprite with two text rows.
export const SIZES = {
  normal: { name: 'normal', w: TILE_W, mw: MINI_W, h: TILE_H, text: 4 },
  small: { name: 'small', w: SMALL_W, mw: SMALL_MINI_W, h: SMALL_H, text: 2 },
};
export const sizeOf = (name) => SIZES[name] || SIZES.normal;
export const blockHeight = (sz) => sz.h / 2 + sz.text + 1;

// Flows tiles left to right from x0, wrapping before `right`.
function flow(entries, x0, right, sz) {
  const rows = [];
  let cur = [];
  let x = x0;
  for (const { a, i } of entries) {
    const w = a.isSub ? sz.mw : sz.w;
    if (cur.length && x + w > right) { rows.push(cur); cur = []; x = x0; }
    cur.push({ a, i, x, w });
    x += w + 2;
  }
  if (cur.length) rows.push(cur);
  return rows;
}

export function layoutRoom(agents, cols, size) {
  return flow(agents.map((a, i) => ({ a, i })), 1, cols, sizeOf(size));
}

// The room an agent works in: its git repo (or project folder). Subagents follow their parent.
export const roomKey = (a) => a.repo || a.projectKey || '';

export function roomName(key, cfg = DEFAULTS) {
  const names = cfg.roomNames || {};
  const base = String(key).split(/[\\/]/).filter(Boolean).pop() || 'room';
  return names[key] || names[base] || base;
}

// Groups agents into rooms in order of first appearance: [{ key, name, entries: [{ a, i }] }].
export function groupRooms(agents, cfg = DEFAULTS) {
  if (cfg.roomsBy === 'none') return [{ key: '', name: null, entries: agents.map((a, i) => ({ a, i })) }];
  const rooms = new Map();
  const parentRoom = new Map();
  agents.forEach((a, i) => {
    const key = a.isSub && parentRoom.has(a.parentKey) ? parentRoom.get(a.parentKey) : roomKey(a);
    if (!a.isSub) parentRoom.set(a.key, key);
    if (!rooms.has(key)) rooms.set(key, { key, name: roomName(key, cfg), entries: [] });
    rooms.get(key).entries.push({ a, i });
  });
  return [...rooms.values()];
}

// Rooms as framed panels that flow left to right and wrap into shelves. Coordinates are
// virtual cells: y 0 is the first shelf. Each room is { x, y, w, h, name, rows }, and
// items are every tile with its block's `top`. minH stretches the shelves to fill a screen.
export function layoutRooms(agents, cols, opts = {}) {
  const cfg = opts.cfg || DEFAULTS;
  const sz = sizeOf(opts.size);
  const bh = blockHeight(sz);
  const groups = groupRooms(agents, { ...cfg, roomsBy: 'project' });
  const natural = (g) => Math.max(g.entries.reduce((s, { a }) => s + (a.isSub ? sz.mw : sz.w) + 2, 0) + 2, g.name.length + 8);
  const shelves = [];
  let cur = null;
  for (const g of groups) {
    const w = Math.min(cols, natural(g));
    if (!cur || cur.used + w > cols) shelves.push((cur = { used: 0, rooms: [] }));
    cur.rooms.push({ g, w });
    cur.used += w;
  }
  const rooms = [];
  const items = [];
  let y = 0;
  shelves.forEach((s) => {
    // Share the spare width out so each shelf spans the screen.
    const spare = cols - s.used;
    let x = 0;
    const built = s.rooms.map(({ g, w }, k) => {
      const rw = w + Math.floor(spare / s.rooms.length) + (k < spare % s.rooms.length ? 1 : 0);
      const rows = flow(g.entries, x + 2, x + rw - 2, sz);
      const room = { key: g.key, name: g.name, x, y, w: rw, h: rows.length * bh + 2, rows, shelf: shelves.indexOf(s) };
      x += rw;
      return room;
    });
    s.h = Math.max(...built.map((r) => r.h));
    for (const r of built) r.h = s.h;
    rooms.push(...built);
    y += s.h;
  });
  // Spare rows go to the last shelf so pets get a floor to walk on.
  const extra = (opts.minH || 0) - y;
  if (extra > 0 && rooms.length) {
    const last = rooms[rooms.length - 1].shelf;
    for (const r of rooms) if (r.shelf === last) r.h += extra;
    y += extra;
  }
  for (const r of rooms) {
    r.rows.forEach((row, k) => {
      const top = r.y + 1 + k * bh;
      for (const it of row) items.push({ ...it, top, room: r });
    });
  }
  return { rooms, items, height: y, bh, sz };
}

function drawTile(scr, it, top, ui, lookFor, sz = SIZES.normal) {
  const { a, x, w } = it;
  const cfg = ui.cfg || DEFAULTS;
  const cv = new Canvas(w, sz.h);
  const anim = { ...a, frame: ui.frame, desk: getTheme(ui.theme).desk };
  if (sz.name === 'small') {
    if (a.isSub) drawCompactMini(cv, lookFor(a), anim); else drawCompact(cv, lookFor(a), anim);
  } else if (a.isSub) drawMini(cv, lookFor(a), anim); else drawAgent(cv, lookFor(a), anim);
  scr.blit(cv, x, top);
  const ty = top + sz.h / 2;
  const selected = it.i === ui.sel;
  const color = STATE_COLORS[a.state] || GREY;
  const name = clip(a.name, w - 1);
  if (selected) { scr.fill(x, ty, w, color); scr.text(x, ty, '▸' + name, DARK, color, true); }
  else scr.text(x, ty, name, null, null, true);
  if (sz.name === 'small') return smallStatus(scr, x, ty + 1, w, a, cfg);
  if (a.isSub) {
    scr.text(x, ty + 1, clip(STATE_LABELS[a.state], w), color);
    if (a.looping) scr.text(x, ty + 2, '↻ looping', LOOP, null, true);
    else scr.text(x, ty + 2, clip(a.detail, w), GREY);
    drawMeter(scr, x, ty + 3, a, cfg, 4, false);
    return;
  }
  const label = STATE_LABELS[a.state];
  const n = scr.text(x, ty + 1, `● ${label}`, color, null, a.needsYou);
  if (a.detail) scr.text(x + n + 1, ty + 1, clip(a.detail, w - n - 1), GREY);
  let extra = a.state === 'done' ? `finished ${ago(a.since)} ago` : `for ${ago(a.since)}`;
  if (a.mood === 'dizzy' && !a.looping) extra += ' · dizzy';
  else if (a.mood === 'sweat') extra += ' · sweating';
  let m = scr.text(x, ty + 2, clip(extra, w), GREY);
  if (a.looping && m + 10 <= w) m += 1 + scr.text(x + m + 1, ty + 2, '↻ looping', LOOP, null, true);
  if (a.conflicts?.length && m + 9 <= w) scr.text(x + m + 1, ty + 2, '! shared', RED, null, true);
  // Fourth row: context meter, then the history strip (or output tokens).
  const mw = drawMeter(scr, x, ty + 3, a, cfg);
  const rest = w - 14;
  if (ui.history) drawStrip(scr, x + 14, ty + 3, a, rest, cfg, ui.now || Date.now());
  else if (a.outTokens) scr.text(x + mw + 1, ty + 3, clip(`· ${tokens(a.outTokens)} out`, w - mw - 1), GREY);
}

// Short state words for the small size, so a label and a 3-cell meter fit in 14 columns.
export const SHORT_LABELS = {
  typing: 'typing', reading: 'reading', running: 'running', thinking: 'thinking', delegating: 'helpers',
  asking: 'question', approval: 'approve!', done: 'done', idle: 'idle', sleeping: 'asleep',
};

// Second row in the small size: "● typing ▰▰▱", or the loop / shared warning.
function smallStatus(scr, x, y, w, a, cfg) {
  const color = STATE_COLORS[a.state] || GREY;
  const cells = (n) => {
    const k = a.ctxPct == null ? 0 : Math.max(0, Math.min(n, Math.round((a.ctxPct / 100) * n)));
    return '▰'.repeat(k) + '▱'.repeat(n - k);
  };
  if (a.isSub) {
    scr.text(x, y, '●', a.looping ? LOOP : color);
    scr.text(x + 2, y, cells(Math.min(3, w - 2)), a.ctxPct == null ? GREY : ctxColor(a.ctxPct, cfg));
    return;
  }
  // The sprite already shows a shared file with a red bubble, so the row keeps the state.
  let label = `● ${SHORT_LABELS[a.state] || a.state}`;
  let c = color;
  if (a.looping) { label = '↻ looping'; c = LOOP; }
  const n = scr.text(x, y, clip(label, w - 4), c, null, a.needsYou || a.looping);
  const m = Math.min(3, w - n - 1);
  if (m > 0) scr.text(x + w - m, y, cells(m), a.ctxPct == null ? GREY : ctxColor(a.ctxPct, cfg));
}

export function drawRoom(scr, agents, ui, lookFor) {
  header(scr, agents, ui);
  if (!agents.length) { emptyRoom(scr, ui); return decorateRoom(scr, agents, ui, []); }
  if ((ui.cfg || DEFAULTS).roomsBy === 'none') return drawGrid(scr, agents, ui, lookFor);
  drawRooms(scr, agents, ui, lookFor);
}

// roomsBy 'none': the classic single grid of desks.
function drawGrid(scr, agents, ui, lookFor) {
  const sz = sizeOf(ui.size);
  const bh = blockHeight(sz);
  const rows = layoutRoom(agents, scr.cols, sz.name);
  const avail = scr.rows - 4;
  const fit = Math.max(1, Math.floor(avail / bh));
  const selRow = rows.findIndex((r) => r.some((it) => it.i === ui.sel));
  if (selRow >= 0) {
    if (selRow < ui.scroll) ui.scroll = selRow;
    if (selRow >= ui.scroll + fit) ui.scroll = selRow - fit + 1;
  }
  ui.scroll = Math.max(0, Math.min(ui.scroll, Math.max(0, rows.length - fit)));
  rows.slice(ui.scroll, ui.scroll + fit).forEach((row, r) => {
    const top = 2 + r * bh;
    row.forEach((it, j) => {
      drawTile(scr, it, top, ui, lookFor, sz);
      const next = row[j + 1];
      if (next?.a.isSub) scr.text(it.x + it.w, top + sz.h / 2 - 3, '┄┄', GREY);
    });
  });
  const hidden = rows.length - fit - ui.scroll;
  if (hidden > 0) scr.text(scr.cols - 14, scr.rows - 2, `↓ ${hidden} more row${hidden > 1 ? 's' : ''}`, GREY);
  footer(scr, ui, agents);
  decorateRoom(scr, agents, ui, rows.slice(ui.scroll, ui.scroll + fit), sz);
}

// The size the room view actually uses: with autoSize on, normal tiles shrink to small
// when the rooms would not fit on screen, so no room is left looking empty below the fold.
export function roomSize(agents, cols, viewH, ui) {
  const cfg = ui.cfg || DEFAULTS;
  if (cfg.autoSize === false || sizeOf(ui.size).name === 'small' || cfg.roomsBy === 'none') return ui.size;
  return layoutRooms(agents, cols, { cfg, size: ui.size }).height > viewH ? 'small' : ui.size;
}

// Every tile with its screen position for the current layout (arrow-key navigation).
export function roomItems(agents, cols, rows, ui) {
  const cfg = ui.cfg || DEFAULTS;
  ui = { ...ui, size: roomSize(agents, cols, rows - 3, ui) };
  const sz = sizeOf(ui.size);
  if (cfg.roomsBy === 'none') {
    const bh = blockHeight(sz);
    return layoutRoom(agents, cols, sz.name).flatMap((row, r) => row.map((it) => ({ ...it, top: r * bh })));
  }
  return layoutRooms(agents, cols, { cfg, size: sz.name, minH: rows - 3 }).items;
}

// Framed rooms grouped by project, scrolled so the selected agent stays visible.
function drawRooms(scr, agents, ui, lookFor) {
  const cfg = ui.cfg || DEFAULTS;
  const theme = getTheme(ui.theme);
  const viewH = scr.rows - 3;
  const L = layoutRooms(agents, scr.cols, { cfg, size: roomSize(agents, scr.cols, viewH, ui), minH: viewH });
  const { sz, bh } = L;
  const sel = L.items.find((it) => it.i === ui.sel);
  if (sel) {
    if (sel.top - 1 < ui.scroll) ui.scroll = sel.top - 1;
    if (sel.top + bh + 1 > ui.scroll + viewH) ui.scroll = sel.top + bh + 1 - viewH;
  }
  ui.scroll = Math.max(0, Math.min(ui.scroll, L.height - viewH));
  const y0 = 1;
  const y1 = scr.rows - 3;
  const sy = (vy) => vy - ui.scroll + 1;
  const visible = L.items.filter((it) => sy(it.top) >= y0 && sy(it.top) + bh - 1 <= y1);
  const rooms = L.rooms.filter((r) => sy(r.y) <= y1 && sy(r.y + r.h - 1) >= y0);
  for (const it of visible) drawTile(scr, it, sy(it.top), ui, lookFor, sz);
  for (const it of visible) {
    const next = L.items[L.items.indexOf(it) + 1];
    if (next?.a.isSub && next.top === it.top && visible.includes(next)) scr.text(it.x + it.w, sy(it.top) + sz.h / 2 - 3, '┄┄', GREY);
  }
  for (const r of rooms) drawRoomFrame(scr, r, sy(r.y), theme, y0, y1);
  const below = L.items.filter((it) => sy(it.top) + bh - 1 > y1).length;
  const above = L.items.filter((it) => sy(it.top) < y0).length;
  if (below) scr.text(scr.cols - 12, scr.rows - 2, `↓ ${below} more`, GREY);
  else if (above) scr.text(scr.cols - 12, scr.rows - 2, `↑ ${above} more`, GREY);
  footer(scr, ui, agents);
  decorateRooms(scr, agents, ui, rooms, visible, sy, L);
}

// A room's walls: a wall strip with the name plate on top, side walls and a skirting line.
function drawRoomFrame(scr, r, top, theme, y0, y1) {
  const pal = theme.room || THEME_ROOM;
  const put = (x, hy, c) => {
    const row = hy >> 1;
    const cell = scr.cell(x, row);
    if (row < y0 || row > y1 || !cell || cell.ch !== null) return;
    scr.px(x, hy, c);
  };
  const bottom = top + r.h - 1;
  for (let x = r.x; x < r.x + r.w; x++) {
    put(x, top * 2, pal.wall);
    put(x, top * 2 + 1, pal.trim);
    put(x, bottom * 2, pal.trim);
  }
  for (let y = top + 1; y < bottom; y++) {
    for (const x of [r.x, r.x + r.w - 1]) { put(x, y * 2, pal.side); put(x, y * 2 + 1, pal.side); }
  }
  for (const x of [r.x, r.x + r.w - 1]) put(x, bottom * 2 + 1, pal.side);
  if (top >= y0 && top <= y1 && r.name) scr.text(r.x + 2, top, clip(` ${r.name} `, r.w - 4), DARK, pal.plate, true);
}

const THEME_ROOM = { wall: '#e6d3b8', trim: '#a88462', side: '#8c6e52', plate: '#ff8fc0', hall: null };

// Decorations and pets inside the visible rooms, then the theme background.
function decorateRooms(scr, agents, ui, rooms, visible, sy, L) {
  const theme = getTheme(ui.theme);
  const { sz, bh } = L;
  const y0 = 1;
  const y1 = scr.rows - 3;
  const blocks = visible.map((it) => ({ top: sy(it.top), items: [it] }));
  const inner = (r) => ({ x0: r.x + 1, y0: Math.max(y0, sy(r.y) + 1), x1: r.x + r.w - 2, y1: Math.min(y1, sy(r.y + r.h - 1) - 1) });
  if (ui.decor !== false) {
    rooms.forEach((r, k) => {
      const names = theme.decor.slice(k % theme.decor.length).concat(theme.decor.slice(0, k % theme.decor.length));
      drawDecor(scr, placeDecor(names, scr.cols, scr.rows, blocks, bh, null, inner(r)), ui.frame);
    });
  }
  if (ui.pets) {
    const lanes = roomLanes(rooms, visible, sy, sz, bh, y0, y1);
    if (lanes.length) {
      ui.pets.update(ui.frame, roomPetWorld(lanes, rooms, visible, agents));
      drawPets(scr, ui.pets, lanes, ui.frame);
    }
  }
  const box = rooms.map((r) => ({ x0: r.x, x1: r.x + r.w - 1, y0: sy(r.y), y1: sy(r.y + r.h - 1) }));
  paintBackground(scr, theme, ui.frame, (x, y) => !box.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1));
  finishText(scr, theme);
}

// Pet lanes inside rooms: in front of each row of desks (normal size only) and along
// the free floor at the bottom of a room. Keys are unique per room.
function roomLanes(rooms, visible, sy, sz, bh, y0, y1) {
  const lanes = [];
  rooms.forEach((r, k) => {
    const left = r.x + 1;
    const right = r.x + r.w - 1 - PET_W;
    if (right < left) return;
    const mine = visible.filter((it) => it.room === r);
    const tops = [...new Set(mine.map((it) => it.top))];
    if (sz.name !== 'small') {
      for (const t of tops) {
        const end = Math.max(...mine.filter((it) => it.top === t).map((it) => it.x + it.w));
        const x1 = Math.min(right, end - PET_W + 3);
        if (x1 >= left) lanes.push({ key: `desk:${k}:${t}`, y: sy(t) * 2 + sz.h - 1, top: sy(t) * 2, x0: left, x1, room: k, row: t });
      }
    }
    const lastTop = r.rows.length ? r.y + 1 + (r.rows.length - 1) * bh : r.y;
    const free = Math.max(sy(lastTop + bh - 1), sy(r.y) + 1, y0) * 2;
    const y = Math.min(sy(r.y + r.h - 1), y1 + 1) * 2 - 1;
    if (y - PET_H + 1 >= free && (y >> 1) <= y1) lanes.push({ key: `floor:${k}`, y, top: free, x0: left, x1: right, room: k, floor: true });
  });
  return lanes;
}

// Where pets go: beside agents that need you (in front of their desk, or on their room's floor).
function roomPetWorld(lanes, rooms, visible, agents) {
  const floors = lanes.filter((l) => l.floor);
  const home = (floors[floors.length - 1] || lanes[lanes.length - 1]).key;
  const targets = [];
  for (const it of visible) {
    if (!(it.a.needsYou || it.a.looping) || it.a.isSub) continue;
    const k = rooms.indexOf(it.room);
    const desk = lanes.find((l) => l.room === k && l.row === it.top);
    const floor = floors.find((l) => l.room === k);
    if (desk) targets.push({ lane: desk.key, x: Math.max(desk.x0, Math.min(desk.x1, it.x - 4)), dir: 1 });
    else if (floor) targets.push({ lane: floor.key, x: Math.min(floor.x1, Math.max(floor.x0, it.x + it.w - PET_W + 1)), dir: -1 });
  }
  const asleep = !agents.length || agents.every((a) => a.state === 'sleeping');
  const h = lanes.find((l) => l.key === home);
  const room = floors.length ? Infinity : Math.max(1, Math.floor((h.x1 - h.x0 + PET_W) / (PET_W * 3)));
  return { lanes, home, targets, asleep, room, petCount: 1 };
}

// Theme and pets, drawn last: decorations go in free space, the background only
// fills empty pixels, and pets skip text. `visible` are the tile rows on screen.
function decorateRoom(scr, agents, ui, visible, sz = SIZES.normal) {
  const theme = getTheme(ui.theme);
  const bh = blockHeight(sz);
  const blocks = visible.map((items, r) => ({ top: 2 + r * bh, items }));
  if (!agents.length) blocks.push({ top: Math.max(2, Math.floor((scr.rows - 18) / 2)), items: [{ x: Math.floor((scr.cols - 52) / 2), w: 52 }] });
  if (ui.decor !== false) drawDecor(scr, placeDecor(theme.decor, scr.cols, scr.rows, blocks, bh), ui.frame);
  const lanes = ui.pets ? petLanes(blocks, scr.cols, scr.rows, bh, sz.h) : [];
  if (lanes.length) {
    ui.pets.update(ui.frame, petWorld(blocks, lanes, agents));
    drawPets(scr, ui.pets, lanes, ui.frame);
  }
  paintBackground(scr, theme, ui.frame);
  finishText(scr, theme);
}

function emptyRoom(scr, ui) {
  const cv = new Canvas(TILE_W, TILE_H);
  drawAgent(cv, { hair: 'bob', hairColor: 'pink', skin: 'light', eyes: 'violet', outfit: 'hoodie', outfitColor: 'mint', accessory: 'none', buddy: 'cat' }, { state: 'sleeping', frame: ui.frame, seed: 0, desk: getTheme(ui.theme).desk });
  const x = Math.max(0, Math.floor((scr.cols - TILE_W) / 2));
  const y = Math.max(2, Math.floor((scr.rows - 18) / 2));
  scr.blit(cv, x, y);
  const msg = 'No Claude Code sessions in the last hour.';
  const tip = 'Start one in any terminal, or try  pixelops --demo';
  scr.text(Math.max(0, Math.floor((scr.cols - msg.length) / 2)), y + 14, msg, null, null, true);
  scr.text(Math.max(0, Math.floor((scr.cols - tip.length) / 2)), y + 15, tip, GREY);
  footer(scr, ui, []);
}

// ---------------------------------------------------------------- list view

export function drawList(scr, agents, ui, lookFor) {
  header(scr, agents, ui);
  if (!agents.length) return emptyRoom(scr, ui);
  const cfg = ui.cfg || DEFAULTS;
  const per = 2;
  const fit = Math.max(1, Math.floor((scr.rows - 4) / per));
  if (ui.sel < ui.scroll) ui.scroll = ui.sel;
  if (ui.sel >= ui.scroll + fit) ui.scroll = ui.sel - fit + 1;
  agents.slice(ui.scroll, ui.scroll + fit).forEach((a, k) => {
    const i = ui.scroll + k;
    const y = 2 + k * per;
    const indent = a.isSub ? 3 : 0;
    if (a.isSub) scr.text(1, y, '↳', GREY);
    const cv = new Canvas(6, 4);
    drawFaceIcon(cv, lookFor(a), { ...a, frame: ui.frame });
    scr.blit(cv, 1 + indent, y);
    const color = STATE_COLORS[a.state] || GREY;
    const x = 8 + indent;
    const nameW = Math.min(28, scr.cols - x - 20);
    if (i === ui.sel) scr.fill(x - 1, y, nameW + 2, color);
    scr.text(x, y, clip(a.name, nameW), i === ui.sel ? DARK : null, i === ui.sel ? color : null, true);
    const badge = ` ${STATE_LABELS[a.state]} `;
    const bx = x + nameW + 2;
    scr.text(bx, y, badge, DARK, color, true);
    scr.text(bx + badge.length + 1, y, clip(a.detail, scr.cols - bx - badge.length - 2), GREY);
    let sub = a.state === 'done' ? `finished ${ago(a.since)} ago` : `for ${ago(a.since)}`;
    if (a.project && !a.isSub) sub = `${a.project.replace(process.env.HOME || '~', '~')} · ${sub}`;
    if (a.runMs) sub += ` · up ${ago(a.runMs)}`;
    if (a.outTokens) sub += ` · ${tokens(a.outTokens)} out`;
    if (a.mood && !a.looping) sub += a.mood === 'dizzy' ? ' · dizzy' : ' · sweating';
    // Right side of the second row: context meter and history strip, aligned in columns.
    const stripW = ui.history && scr.cols >= 70 ? 10 : 0;
    const mx = scr.cols - 1 - (stripW ? stripW + 1 : 0) - 13;
    const room = mx > x + 20;
    let n = scr.text(x, y + 1, clip(sub, (room ? mx - 1 : scr.cols - 1) - x - (a.looping ? 10 : 0)), GREY);
    if (a.looping) n += 1 + scr.text(x + n + 1, y + 1, '↻ looping', LOOP, null, true);
    if (a.conflicts?.length) {
      const msg = `! shares ${a.conflicts[0].file.split('/').pop()}`;
      scr.text(x + n + 1, y + 1, clip(msg, (room ? mx - 1 : scr.cols - 1) - x - n - 1), RED, null, true);
    }
    if (!room) return;
    drawMeter(scr, mx, y + 1, a, cfg);
    if (stripW) drawStrip(scr, scr.cols - 1 - stripW, y + 1, a, stripW, cfg, ui.now || Date.now());
  });
  footer(scr, ui, agents);
}

// ---------------------------------------------------------------- dress-up

const PREVIEW_STATES = ['typing', 'thinking', 'reading', 'approval', 'done', 'sleeping'];

export function drawDressUp(scr, d, ui) {
  scr.text(0, 0, ' PixelOps · dress up ', DARK, PINK, true);
  scr.text(23, 0, clip(d.name, scr.cols - 25), null, null, true);
  const state = PREVIEW_STATES[Math.floor(ui.frame / 20) % PREVIEW_STATES.length];
  const scale = scr.cols >= 90 && scr.rows >= 30 ? 2 : 1;
  const cv = new Canvas(TILE_W, TILE_H);
  drawAgent(cv, d.look, { state, frame: ui.frame, seed: 0, since: (ui.frame % 20) * 125 });
  scr.blit(cv, 2, 2, scale);
  const pw = TILE_W * scale;
  const ph = (TILE_H / 2) * scale;
  const lbl = `preview: ${STATE_LABELS[state]}`;
  scr.text(2 + Math.max(0, Math.floor((pw - lbl.length) / 2)), 3 + ph, lbl, STATE_COLORS[state]);
  const x = 2 + pw + 4;
  SLOTS.forEach((slot, i) => {
    const y = 3 + i * 2;
    const value = d.look[slot.key];
    const need = lockedAt(slot.key, value);
    const locked = need > d.turns;
    const sel = i === d.slot;
    scr.text(x, y, slot.label.padEnd(14), sel ? PINK : GREY, null, sel);
    const val = `‹ ${value} ›`;
    if (sel) scr.text(x + 15, y, val, DARK, PINK, true); else scr.text(x + 15, y, val);
    if (locked) scr.text(x + 16 + val.length, y, `locked · ${need} turns`, YELLOW);
  });
  // Two help lines; a flash message (look codes, import errors) wraps over both.
  const w = scr.cols - x - 1;
  const y0 = 3 + SLOTS.length * 2;
  const help = ui.flash ? wrap2(ui.flash, w) : ['↑↓ choose  ←→ change  r random  a who', 'c copy code  p paste  s save  esc back'];
  help.forEach((line, i) => scr.text(x, y0 + i, clip(line, w), ui.flash ? YELLOW : GREY));
  const n = scr.text(x, y0 + 2, 'Look code ', GREY);
  scr.text(x + n, y0 + 2, clip(encodeLook(d.look), w - n), PINK, null, true);
  const where = d.scope === 'agent' ? `Saves for ${d.name} only · a: whole project` : `Saves for every agent in ${d.key.replace(process.env.HOME || '~', '~')} · a: this agent only`;
  scr.text(x, y0 + 3, clip(where, w), GREY);
}

// Splits text into at most two lines of width w, at a space when possible.
function wrap2(s, w) {
  if (s.length <= w) return [s];
  const cut = s.lastIndexOf(' ', w);
  const at = cut > w / 2 ? cut : w;
  return [s.slice(0, at), s.slice(at).trim()];
}

// ---------------------------------------------------------------- recap

export function drawRecap(scr, stats, ui) {
  const w = Math.min(56, scr.cols - 4);
  const lines = [];
  if (!stats) lines.push(['Counting your history…', GREY]);
  else {
    const t = stats.today;
    lines.push(['Today', PINK, true]);
    lines.push([`  ${t.turns} turns finished`]);
    lines.push([`  ${t.minutes} active minutes`]);
    lines.push([`  ${t.files} files edited`]);
    lines.push(['']);
    lines.push(['All time', PINK, true]);
    lines.push([`  ${stats.totals.turns} turns · ${stats.totals.days} active days · ${stats.streak} day streak`]);
    lines.push(['']);
    lines.push(['Wardrobe unlocks', PINK, true]);
    for (const u of stats.unlocks) {
      const done = stats.totals.turns >= u.turns;
      const bar = done ? '' : ` ${progress(stats.totals.turns / u.turns, 12)} ${stats.totals.turns}/${u.turns}`;
      lines.push([`  ${done ? '★' : '·'} ${u.label}${done ? ' (unlocked)' : bar}`, done ? YELLOW : GREY]);
    }
  }
  lines.push(['']);
  lines.push(['r or esc to close', GREY]);
  const h = lines.length + 2;
  const x0 = Math.max(0, Math.floor((scr.cols - w) / 2));
  const y0 = Math.max(1, Math.floor((scr.rows - h) / 2));
  const box = '#2a2433';
  for (let y = 0; y < h; y++) scr.fill(x0, y0 + y, w, box);
  scr.text(x0 + 2, y0, ' Daily recap ', DARK, PINK, true);
  lines.forEach(([s, c, b], i) => scr.text(x0 + 2, y0 + 1 + i, clip(s, w - 4), c || '#f4f1ee', box, !!b));
}

function progress(p, n) {
  const k = Math.max(0, Math.min(n, Math.round(p * n)));
  return '█'.repeat(k) + '░'.repeat(n - k);
}

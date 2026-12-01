// Terminal drawing: a cell buffer that holds half-block pixels and text, plus the
// room, list, dress-up and recap views.

import { Canvas, drawAgent, drawMini, drawFaceIcon, TILE_W, TILE_H, MINI_W } from './sprites.js';
import { hexToRgb, STATE_COLORS, STATE_LABELS } from './palette.js';
import { SLOTS, lockedAt, encodeLook } from './looks.js';
import { counts, historyBuckets } from './sessions.js';
import { DEFAULTS } from './config.js';
import { getTheme, paintBackground, placeDecor, drawDecor, finishText } from './themes.js';
import { petLanes, petWorld, drawPets } from './pets.js';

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

function header(scr, agents, ui) {
  const c = counts(agents);
  let x = scr.text(0, 0, ' PixelOps ', DARK, getTheme(ui.theme).accent, true) + 1;
  x += scr.text(x, 0, `● ${c.working} working`, STATE_COLORS.typing) + 2;
  x += scr.text(x, 0, `! ${c.needs} need${c.needs === 1 ? 's' : ''} you`, c.needs ? DARK : GREY, c.needs ? YELLOW : null, !!c.needs) + 2;
  if (c.looping) x += scr.text(x, 0, `↻ ${c.looping} looping`, DARK, LOOP, true) + 2;
  x += scr.text(x, 0, `♥ ${c.done} done`, PINK) + 2;
  x += scr.text(x, 0, `z ${c.asleep} asleep`, GREY) + 2;
  const right = ui.demo ? 'demo mode' : ui.hooks ? 'hooks on' : 'hooks off · pixelops install-hooks';
  if (x + right.length + 1 < scr.cols) scr.text(scr.cols - right.length - 1, 0, right, GREY);
}

function footer(scr, ui, agents) {
  const conflicts = [];
  for (const a of agents) for (const k of a.conflicts || []) if (a.name < k.with) conflicts.push(`${a.name} and ${k.with} are both editing ${k.file.split('/').pop()}`);
  if (conflicts.length) scr.text(1, scr.rows - 2, clip(`! ${[...new Set(conflicts)].join('  ·  ')}`, scr.cols - 2), RED, null, true);
  const keys = `←→↑↓ select   enter jump   d dress up   v ${ui.view === 'room' ? 'list' : 'room'}   c settings   T theme   r recap   n notify ${ui.notify ? 'on' : 'off'}   q quit`;
  scr.text(1, scr.rows - 1, clip(ui.flash || keys, scr.cols - 2), ui.flash ? YELLOW : GREY);
}

// ---------------------------------------------------------------- room view

const TEXT_ROWS = 4;
const BLOCK_H = TILE_H / 2 + TEXT_ROWS + 1;

export function layoutRoom(agents, cols) {
  const rows = [];
  let cur = [];
  let x = 1;
  agents.forEach((a, i) => {
    const w = a.isSub ? MINI_W : TILE_W;
    if (cur.length && x + w > cols) { rows.push(cur); cur = []; x = 1; }
    cur.push({ a, i, x, w });
    x += w + 2;
  });
  if (cur.length) rows.push(cur);
  return rows;
}

function drawTile(scr, it, top, ui, lookFor) {
  const { a, x, w } = it;
  const cfg = ui.cfg || DEFAULTS;
  const cv = new Canvas(w, TILE_H);
  const anim = { ...a, frame: ui.frame, desk: getTheme(ui.theme).desk };
  if (a.isSub) drawMini(cv, lookFor(a), anim); else drawAgent(cv, lookFor(a), anim);
  scr.blit(cv, x, top);
  const ty = top + TILE_H / 2;
  const selected = it.i === ui.sel;
  const color = STATE_COLORS[a.state] || GREY;
  const name = clip(a.name, w - 1);
  if (selected) { scr.fill(x, ty, w, color); scr.text(x, ty, '▸' + name, DARK, color, true); }
  else scr.text(x, ty, name, null, null, true);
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

export function drawRoom(scr, agents, ui, lookFor) {
  header(scr, agents, ui);
  if (!agents.length) { emptyRoom(scr, ui); return decorateRoom(scr, agents, ui, []); }
  const rows = layoutRoom(agents, scr.cols);
  const avail = scr.rows - 4;
  const fit = Math.max(1, Math.floor(avail / BLOCK_H));
  const selRow = rows.findIndex((r) => r.some((it) => it.i === ui.sel));
  if (selRow >= 0) {
    if (selRow < ui.scroll) ui.scroll = selRow;
    if (selRow >= ui.scroll + fit) ui.scroll = selRow - fit + 1;
  }
  ui.scroll = Math.max(0, Math.min(ui.scroll, Math.max(0, rows.length - fit)));
  rows.slice(ui.scroll, ui.scroll + fit).forEach((row, r) => {
    const top = 2 + r * BLOCK_H;
    row.forEach((it, j) => {
      drawTile(scr, it, top, ui, lookFor);
      const next = row[j + 1];
      if (next?.a.isSub) scr.text(it.x + it.w, top + 10, '┄┄', GREY);
    });
  });
  const hidden = rows.length - fit - ui.scroll;
  if (hidden > 0) scr.text(scr.cols - 14, scr.rows - 2, `↓ ${hidden} more row${hidden > 1 ? 's' : ''}`, GREY);
  footer(scr, ui, agents);
  decorateRoom(scr, agents, ui, rows.slice(ui.scroll, ui.scroll + fit));
}

// Theme and pets, drawn last: decorations go in free space, the background only
// fills empty pixels, and pets skip text. `visible` are the tile rows on screen.
function decorateRoom(scr, agents, ui, visible) {
  const theme = getTheme(ui.theme);
  const blocks = visible.map((items, r) => ({ top: 2 + r * BLOCK_H, items }));
  if (!agents.length) blocks.push({ top: Math.max(2, Math.floor((scr.rows - 18) / 2)), items: [{ x: Math.floor((scr.cols - 52) / 2), w: 52 }] });
  if (ui.decor !== false) drawDecor(scr, placeDecor(theme.decor, scr.cols, scr.rows, blocks, BLOCK_H), ui.frame);
  const lanes = ui.pets ? petLanes(blocks, scr.cols, scr.rows, BLOCK_H, TILE_H) : [];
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
  const help = ui.flash ? wrap2(ui.flash, w) : ['↑↓ choose  ←→ change  r random', 'c copy code  p paste  s save  esc back'];
  help.forEach((line, i) => scr.text(x, y0 + i, clip(line, w), ui.flash ? YELLOW : GREY));
  const n = scr.text(x, y0 + 2, 'Look code ', GREY);
  scr.text(x + n, y0 + 2, clip(encodeLook(d.look), w - n), PINK, null, true);
  scr.text(x, y0 + 3, clip(`Saved for every session in ${d.key.replace(process.env.HOME || '~', '~')}`, w), GREY);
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

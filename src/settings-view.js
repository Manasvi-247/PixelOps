// The settings modal: a centered box of grouped settings with the selected one's help.

import { clip } from './render.js';
import { DEFAULTS, CONFIG_PATH } from './config.js';
import { getPath, same, formatValue, editable } from './settings.js';

const BOX = '#2a2433';
const TEXT = '#f4f1ee';
const GREY = '#8b90a0';
const DARK = '#1b1622';
const PINK = '#ff8fc0';
const YELLOW = '#ffd23f';
const MINT = '#6ee7a0';

// Display lines: a header per group, then one line per setting (i = entry index).
function listLines(ed) {
  const out = [];
  let group = null;
  ed.entries.forEach((e, i) => {
    if (e.group !== group) {
      if (group) out.push({ blank: true });
      group = e.group;
      out.push({ header: group });
    }
    out.push({ i, e });
  });
  return out;
}

function valueText(ed, e) {
  const v = getPath(ed.draft, e.key);
  if (e.type === 'bool') return v ? 'on' : 'off';
  if (e.type === 'list' || e.type === 'map') return formatValue(v);
  if (!editable(e)) return JSON.stringify(v) ?? '–';
  return formatValue(v, e);
}

function wrap(s, w, max) {
  const out = [];
  let line = '';
  for (const word of s.split(' ')) {
    if (line && line.length + 1 + word.length > w) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  if (out.length > max) out.length = max;
  return out;
}

export function drawSettings(scr, ed, ui) {
  const w = Math.max(20, Math.min(76, scr.cols - 4));
  const lines = listLines(ed);
  const chrome = 8; // title, gap, rule, 2 help, path, keys, bottom pad
  const h = Math.max(chrome + 3, Math.min(lines.length + chrome, scr.rows - 2));
  const listH = h - chrome;
  const x0 = Math.max(0, Math.floor((scr.cols - w) / 2));
  const y0 = Math.max(1, Math.floor((scr.rows - h) / 2));
  for (let y = 0; y < h; y++) scr.fill(x0, y0 + y, w, BOX);

  const n = scr.text(x0 + 2, y0, ' Settings ', DARK, PINK, true);
  if (ed.dirty.size) scr.text(x0 + 3 + n, y0, `● ${ed.dirty.size} unsaved`, YELLOW, BOX, true);

  // Keep the selected line (and its group header when possible) in view.
  const selLine = lines.findIndex((l) => l.i === ed.sel);
  const want = lines[selLine - 1]?.header ? selLine - 1 : selLine;
  if (want < ed.scroll) ed.scroll = want;
  if (selLine >= ed.scroll + listH) ed.scroll = selLine - listH + 1;
  ed.scroll = Math.max(0, Math.min(ed.scroll, lines.length - listH));

  const inner = w - 4;
  const labelW = Math.min(24, Math.floor(inner * 0.4));
  lines.slice(ed.scroll, ed.scroll + listH).forEach((l, r) => {
    const y = y0 + 2 + r;
    const x = x0 + 2;
    if (l.header) return scr.text(x, y, l.header, PINK, BOX, true);
    if (l.blank) return;
    const { e } = l;
    const sel = l.i === ed.sel;
    const v = getPath(ed.draft, e.key);
    const changed = !same(v, getPath(DEFAULTS, e.key));
    const dirty = ed.dirty.has(e.key);
    scr.text(x, y, clip(`${sel ? '▸' : ' '} ${e.label}`, labelW).padEnd(labelW), sel ? PINK : TEXT, BOX, sel);
    const vx = x + labelW + 1;
    const room = inner - labelW - 1;
    let val = valueText(ed, e);
    if (editable(e)) val = sel ? `‹ ${val} ›` : `  ${val}  `;
    else val = `  ${val}`;
    val = clip(val, Math.max(4, room - (editable(e) ? 0 : 14)));
    const vc = editable(e) ? (e.type === 'bool' ? (v ? MINT : GREY) : TEXT) : GREY;
    let m = sel && editable(e) ? scr.text(vx, y, val, DARK, PINK, true) : scr.text(vx, y, val, vc, BOX, dirty);
    if (!editable(e)) m += scr.text(vx + m + 1, y, '· edit in file', GREY, BOX) + 1;
    const notes = [];
    if (dirty) notes.push('*');
    if (changed && editable(e)) notes.push(`(default ${formatValue(getPath(DEFAULTS, e.key))})`);
    if (ed.overridden.has(e.key)) notes.push('(flag wins)');
    const note = notes.join(' ');
    if (note && vx + m + 1 + note.length <= x0 + w - 2) scr.text(vx + m + 1, y, note, dirty ? YELLOW : GREY, BOX);
  });

  // Help for the selected setting.
  const e = ed.entries[ed.sel];
  const by = y0 + 3 + listH;
  let range = e.key;
  if (e.type === 'int') range += ` · ${e.min}–${e.max}${e.unit ? ` ${e.unit}` : ''}, step ${e.step}`;
  if (e.type === 'enum') range += ` · ${e.options.join(' ')}`;
  scr.text(x0 + 2, by - 1, '─'.repeat(inner), '#4a4f5c', BOX);
  scr.text(x0 + 3, by - 1, clip(` ${range} `, inner - 12), GREY, BOX);
  if (ed.scroll > 0) scr.text(x0 + w - 9, y0 + 1, ' ↑ more ', GREY, BOX);
  if (ed.scroll + listH < lines.length) scr.text(x0 + w - 9, by - 1, ' ↓ more ', GREY, BOX);
  wrap(e.help, inner, 2).forEach((s, i) => scr.text(x0 + 2, by + i, clip(s, inner), TEXT, BOX));
  scr.text(x0 + 2, by + 2, clip(CONFIG_PATH.replace(process.env.HOME || '\0', '~'), inner), GREY, BOX);
  const keys = '↑↓ move  ←→ change  s save  x default  e edit file  esc close';
  const msg = ed.msg || ui.flash;
  scr.text(x0 + 2, by + 3, clip(msg || keys, inner), msg ? YELLOW : GREY, BOX, !!ed.msg);
}

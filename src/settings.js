// Settings: a schema for every config key, value parsing and validation, saving only
// what changed, the in-app editor state, `pixelops config`, opening the file in an
// editor and watching it for live reload.

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DEFAULTS, CONFIG_DIR, CONFIG_PATH, merge, saveRaw, resolveConfig, legacyPet, PET_KINDS } from './config.js';
import { THEME_NAMES } from './themes.js';

export const SOUNDS = ['Basso', 'Blow', 'Bottle', 'Frog', 'Funk', 'Glass', 'Hero', 'Morse', 'Ping', 'Pop', 'Purr', 'Sosumi', 'Submarine', 'Tink'];
export const GROUPS = ['Alerts', 'Agents', 'Moods & loops', 'Context', 'Display', 'Room', 'Wardrobe', 'Jump', 'Timing', 'Other'];
const HIDDEN = new Set(['dir', 'looks']);
const LEGACY = new Set(['pets', 'petsMax', 'demoPets']);

const int = (min, max, step = 1) => ({ type: 'int', min, max, step });
const ALERT_KINDS = { needsYou: 'needs you', done: 'done', loop: 'loop' };

// One entry per setting. Keys with a dot live inside an object (notify.done).
export const SCHEMA = [
  ...Object.entries(ALERT_KINDS).map(([k, l]) => ({ key: `notify.${k}`, label: `Notify: ${l}`, group: 'Alerts', type: 'bool', help: `Desktop notification when an agent ${k === 'needsYou' ? 'needs approval or asks a question' : k === 'done' ? 'finishes its turn' : 'gets stuck in a loop'}.` })),
  ...Object.entries(ALERT_KINDS).map(([k, l]) => ({ key: `sound.${k}`, label: `Sound: ${l}`, group: 'Alerts', type: 'bool', help: `Play a chime for "${l}" alerts.` })),
  ...Object.entries(ALERT_KINDS).map(([k, l]) => ({ key: `soundNames.${k}`, label: `Chime: ${l}`, group: 'Alerts', type: 'enum', options: SOUNDS, help: `macOS system sound for "${l}" alerts. Changing it plays a preview.` })),
  { key: 'approvalWaitSec', label: 'Approval wait', group: 'Alerts', ...int(1, 120), unit: 's', help: 'Seconds a tool call can make no progress before the agent shows "needs approval".' },
  { key: 'approvalExemptTools', label: 'Approval exempt tools', group: 'Alerts', type: 'list', help: 'Tools that may run long without counting as "needs approval" (e.g. Bash).' },
  { key: 'sleepAfterMin', label: 'Sleep after', group: 'Agents', ...int(1, 240), unit: 'min', help: 'Minutes without activity before an agent falls asleep.' },
  { key: 'leaveAfterMin', label: 'Leave room after', group: 'Agents', ...int(5, 1440, 5), unit: 'min', help: 'Minutes an idle session stays in the room. Also --window <min>.' },
  { key: 'includeSubagents', label: 'Show subagents', group: 'Agents', type: 'bool', help: 'Show Agent / Task subagents at small desks beside their parent.' },
  { key: 'subagentLingerSec', label: 'Subagent linger', group: 'Agents', ...int(0, 3600, 10), unit: 's', help: 'Seconds a finished subagent stays at its desk.' },
  { key: 'conflictWindowMin', label: 'Shared-file window', group: 'Agents', ...int(1, 240), unit: 'min', help: 'Two sessions editing the same file within this many minutes get a "! shared" warning.' },
  { key: 'moodSweatAfter', label: 'Sweat after', group: 'Moods & loops', ...int(1, 50), unit: 'fails', help: 'Failed tool calls in a row before the character starts sweating.' },
  { key: 'moodDizzyAfter', label: 'Dizzy after', group: 'Moods & loops', ...int(1, 50), unit: 'fails', help: 'Failed tool calls in a row before the character gets dizzy.' },
  { key: 'loopRepeatAfter', label: 'Loop after repeats', group: 'Moods & loops', ...int(2, 50), help: 'Identical tool calls in a row before the agent counts as stuck in a loop.' },
  { key: 'loopFailRepeatAfter', label: 'Loop after Bash fails', group: 'Moods & loops', ...int(2, 50), help: 'The same failing Bash command this many times in a row counts as a loop.' },
  { key: 'loopExemptTools', label: 'Loop exempt tools', group: 'Moods & loops', type: 'list', help: 'Tools that are expected to repeat (e.g. polling a background shell).' },
  { key: 'contextLimit', label: 'Context window', group: 'Context', ...int(10000, 10000000, 10000), unit: 'tokens', help: 'Default context window size used for the ctx meter.' },
  { key: 'contextLimitLarge', label: 'Large context window', group: 'Context', ...int(100000, 10000000, 100000), unit: 'tokens', help: 'Window for "[1m]" models or sessions that went past the default window.' },
  { key: 'contextLimits', label: 'Per-model windows', group: 'Context', type: 'map', help: 'Maps part of a model id to its window size, e.g. {"claude-x": 500000}. Edit in the file.' },
  { key: 'contextWarnPct', label: 'Context warn at', group: 'Context', ...int(1, 100, 5), unit: '%', help: 'The ctx meter turns yellow at this percentage.' },
  { key: 'contextHighPct', label: 'Context high at', group: 'Context', ...int(1, 100, 5), unit: '%', help: 'The ctx meter turns red at this percentage.' },
  { key: 'view', label: 'Start view', group: 'Display', type: 'enum', options: ['room', 'map', 'list'], help: 'View to open in: the pixel rooms, the office map or the compact list. Press v to switch.' },
  { key: 'size', label: 'Character size', group: 'Display', type: 'enum', options: ['normal', 'small'], help: 'small fits about twice as many agents in the room view. Press + / - to switch.' },
  { key: 'updateCheck', label: 'Check for updates', group: 'Other', type: 'bool', help: 'Check npm once a day and show a banner when a newer PixelOps is out.' },
  { key: 'autoSize', label: 'Auto small size', group: 'Display', type: 'bool', help: 'Use small characters automatically when the rooms would not fit on screen.' },
  { key: 'mapZoom', label: 'Map zoom', group: 'Display', ...int(1, 2), unit: 'x', help: '1 shows the whole office; 2 doubles the pixels and follows the selected agent. Press + / - in the map.' },
  { key: 'saveSize', label: 'Remember size', group: 'Display', type: 'bool', help: 'Save the size and map zoom to config.json when you press + or -.' },
  { key: 'showHistory', label: 'History strip', group: 'Display', type: 'bool', help: 'Show the state history strip next to the ctx meter. Press t to toggle.' },
  { key: 'historyMinutes', label: 'History span', group: 'Display', ...int(1, 120), unit: 'min', help: 'Minutes of history the strip covers.' },
  { key: 'historyMax', label: 'History max changes', group: 'Display', ...int(10, 5000, 10), help: 'How many state changes are kept per agent.' },
  { key: 'fps', label: 'Frames per second', group: 'Display', ...int(1, 30), help: 'Animation speed. Lower uses less CPU.' },
  { key: 'theme', label: 'Room theme', group: 'Room', type: 'enum', options: THEME_NAMES, help: `Room and map look: ${THEME_NAMES.join(', ')}. Press T to cycle.` },
  { key: 'saveTheme', label: 'Remember theme', group: 'Room', type: 'bool', help: 'Save the theme to config.json when you press T.' },
  { key: 'themeDecor', label: 'Decorations', group: 'Room', type: 'bool', help: 'Windows, plants, clocks and other decorations in free space.' },
  { key: 'roomsBy', label: 'Rooms', group: 'Room', type: 'enum', options: ['project', 'none'], help: 'project: one framed room per repo or project folder. none: a single grid of desks.' },
  { key: 'roomNames', label: 'Room names', group: 'Room', type: 'file', help: 'Custom room names by folder path or folder name, e.g. {"terminal": "PixelOps HQ"}. Edit in the file.' },
  { key: 'mapRoomLabels', label: 'Map room labels', group: 'Room', type: 'bool', help: 'Show "Work", "Meeting", "Lounge · done & asleep" and "Hall · needs you" on the office map walls.' },
  { key: 'mapRoomNames', label: 'Map room names', group: 'Room', type: 'file', help: 'Rename the map room labels by id (work, meeting, lounge, hall), e.g. {"lounge": "Chill zone"}. Edit in the file.' },
  { key: 'pet', label: 'Pet', group: 'Room', type: 'enum', options: [...PET_KINDS, 'none'], help: 'The pet that wanders the rooms and the office map. Also --pet <kind>.' },
  { key: 'demoThemeCycleSec', label: 'Demo theme cycle', group: 'Room', ...int(0, 600, 5), unit: 's', help: 'In --demo, switch themes this often until you press T. 0 turns it off.' },
  { key: 'seasonal', label: 'Seasonal hats', group: 'Wardrobe', type: 'bool', help: 'Characters without a saved look wear seasonal hats (santa hats in December...).' },
  { key: 'seasons', label: 'Seasons', group: 'Wardrobe', type: 'file', help: 'Date ranges and hats for seasonal mode. Edit in the file.' },
  { key: 'clipboardTimeoutMs', label: 'Clipboard timeout', group: 'Wardrobe', ...int(100, 10000, 100), unit: 'ms', help: 'How long copying or pasting a look code may take.' },
  { key: 'jump.enabled', label: 'Jump with enter', group: 'Jump', type: 'bool', help: 'Press enter on an agent to switch to its terminal.' },
  { key: 'jump.terminals', label: 'Jump terminals', group: 'Jump', type: 'list', help: 'Where enter may switch tabs: tmux, iterm, terminal.' },
  { key: 'jump.activateFallback', label: 'Bring other apps forward', group: 'Jump', type: 'bool', help: 'For terminals without a tab API (Cursor, VS Code, Ghostty) bring the app to the front.' },
  { key: 'jump.timeoutMs', label: 'Jump lookup timeout', group: 'Jump', ...int(500, 20000, 500), unit: 'ms', help: 'Time limit for each lookup command when jumping.' },
  { key: 'pollMs', label: 'Poll interval', group: 'Timing', ...int(100, 10000, 100), unit: 'ms', help: 'How often transcripts are checked for new lines.' },
  { key: 'scanMs', label: 'Rescan interval', group: 'Timing', ...int(500, 60000, 500), unit: 'ms', help: 'How often folders are rescanned for new sessions.' },
];
const BY_KEY = new Map(SCHEMA.map((e) => [e.key, e]));

// ---------------------------------------------------------------- paths

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function getPath(obj, key) {
  return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function setPath(obj, key, value) {
  const parts = key.split('.');
  let o = obj;
  for (const p of parts.slice(0, -1)) o = isObj(o[p]) ? o[p] : (o[p] = {});
  o[parts[parts.length - 1]] = value;
  return obj;
}

// Removes a key and any parent objects it leaves empty.
export function deletePath(obj, key) {
  const parts = key.split('.');
  const chain = [obj];
  for (const p of parts.slice(0, -1)) {
    const next = chain[chain.length - 1]?.[p];
    if (!isObj(next)) return false;
    chain.push(next);
  }
  const last = chain[chain.length - 1];
  if (!(parts[parts.length - 1] in last)) return false;
  delete last[parts[parts.length - 1]];
  for (let i = chain.length - 1; i > 0; i--) if (!Object.keys(chain[i]).length) delete chain[i - 1][parts[i - 1]];
  return true;
}

export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

// Every setting, in group order. DEFAULTS keys without a schema entry (added by newer
// features) get an inferred entry: booleans stay editable, anything else is edit-in-file.
export function allEntries(defaults = DEFAULTS) {
  const out = [...SCHEMA];
  const add = (key, v) => {
    if (BY_KEY.has(key)) return;
    out.push({ key, label: key, group: 'Other', type: typeof v === 'boolean' ? 'bool' : 'file', help: 'No description yet. Edit it in config.json.' });
  };
  for (const [k, v] of Object.entries(defaults)) {
    if (HIDDEN.has(k) || BY_KEY.has(k)) continue;
    const kids = isObj(v) ? Object.entries(v) : [];
    if (kids.length && kids.every(([, x]) => !isObj(x))) kids.forEach(([kk, x]) => add(`${k}.${kk}`, x));
    else add(k, v);
  }
  return out.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
}

export function findEntry(key) {
  return allEntries().find((e) => e.key === key) || null;
}

export const editable = (e) => e.type === 'bool' || e.type === 'int' || e.type === 'enum';

// ---------------------------------------------------------------- values

export function formatValue(v, e = {}) {
  if (Array.isArray(v)) return v.length ? v.map((x) => (isObj(x) || Array.isArray(x) ? JSON.stringify(x) : x)).join(', ') : '(none)';
  if (isObj(v)) return Object.keys(v).length ? Object.entries(v).map(([k, x]) => `${k}: ${isObj(x) || Array.isArray(x) ? JSON.stringify(x) : x}`).join(', ') : '(none)';
  if (e.type === 'int' && e.unit) return `${v} ${e.unit}`;
  return String(v);
}

const defNote = (v) => `(default ${formatValue(v).replace(/^\((.*)\)$/, '$1')})`;

const fail = (msg) => { throw new Error(msg); };

// Turns a command-line string into a value for the setting, or throws a friendly error.
export function parseValue(e, str) {
  const s = String(str).trim();
  const def = getPath(DEFAULTS, e.key);
  switch (e.type) {
    case 'bool': {
      const t = s.toLowerCase();
      if (['true', 'on', 'yes', '1'].includes(t)) return true;
      if (['false', 'off', 'no', '0'].includes(t)) return false;
      return fail(`${e.key} is on/off: use true or false (got "${s}")`);
    }
    case 'int': {
      const n = Number(s.replace(/[_,]/g, ''));
      if (!s || !Number.isInteger(n)) fail(`${e.key} needs a whole number (got "${s}")`);
      return checkValue(e, n);
    }
    case 'enum': {
      const hit = e.options.find((o) => o.toLowerCase() === s.toLowerCase());
      return hit ?? fail(`${e.key} must be one of: ${e.options.join(', ')} (got "${s}")`);
    }
    case 'list': {
      let v = s.startsWith('[') ? tryJson(s, e.key) : s.split(',').map((x) => x.trim()).filter(Boolean);
      return checkValue(e, v);
    }
    case 'map': return checkValue(e, tryJson(s || '{}', e.key));
    default: {
      // Inferred entry: accept JSON, or a plain string when the default is a string.
      let v;
      try { v = JSON.parse(s); } catch { v = s; }
      if (def !== undefined && typeof v !== typeof def) fail(`${e.key} needs a ${Array.isArray(def) ? 'list' : typeof def} like ${JSON.stringify(def)}`);
      return v;
    }
  }
}

function tryJson(s, key) {
  try { return JSON.parse(s); } catch (err) { return fail(`${key}: invalid JSON (${err.message})`); }
}

// Throws if the value is the wrong shape for the setting; returns it otherwise.
export function checkValue(e, v) {
  if (e.type === 'bool' && typeof v !== 'boolean') fail(`${e.key} must be true or false`);
  if (e.type === 'int') {
    if (!Number.isInteger(v)) fail(`${e.key} must be a whole number`);
    if (v < e.min || v > e.max) fail(`${e.key} must be between ${e.min} and ${e.max} (got ${v})`);
  }
  if (e.type === 'enum' && !e.options.includes(v)) fail(`${e.key} must be one of: ${e.options.join(', ')}`);
  if (e.type === 'list' && (!Array.isArray(v) || !v.every((x) => typeof x === 'string'))) fail(`${e.key} must be a list of names, e.g. Bash,BashOutput`);
  if (e.type === 'map' && (!isObj(v) || !Object.values(v).every((x) => Number.isInteger(x) && x > 0))) fail(`${e.key} must map model ids to window sizes, e.g. {"claude-x": 500000}`);
  return v;
}

// Problems with values from the file, as messages.
export function problems(cfg) {
  const out = [];
  for (const e of SCHEMA) {
    try { checkValue(e, getPath(cfg, e.key)); } catch (err) { out.push(err.message); }
  }
  return out;
}

// Replaces invalid values with defaults so a typo in the file can't break the app.
export function sanitize(cfg) {
  const out = clone(cfg);
  for (const e of SCHEMA) {
    try { checkValue(e, getPath(out, e.key)); } catch { setPath(out, e.key, clone(getPath(DEFAULTS, e.key))); }
  }
  return out;
}

// ---------------------------------------------------------------- the file

// The effective config for file contents: defaults, then the file, then CLI flags.
export function configFrom(raw, overrides = {}) {
  return sanitize(resolveConfig(raw, overrides));
}

// Like readRaw, but tells a missing file ({}) apart from broken JSON (throws).
export function readRawStrict(file = CONFIG_PATH) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
  if (!text.trim()) return {};
  const raw = JSON.parse(text);
  if (!isObj(raw)) throw new Error('the top level must be a JSON object { ... }');
  return raw;
}

// Applies edited values onto the user's file contents. Changed keys equal to the default
// are removed; everything else in the file (looks, unknown keys) is kept as is.
export function applyEdits(raw, values) {
  const out = clone(raw) || {};
  for (const [key, v] of Object.entries(values)) {
    if (same(v, getPath(DEFAULTS, key))) deletePath(out, key);
    else setPath(out, key, clone(v));
  }
  return out;
}

export function ensureFile() {
  if (fs.existsSync(CONFIG_PATH)) return false;
  saveRaw({});
  return true;
}

// ---------------------------------------------------------------- in-app editor

// Editor state for the settings modal. base: the file's values over the defaults.
export function openEditor(raw, overrides = {}) {
  const base = resolveConfig(raw);
  const entries = allEntries();
  return {
    entries, sel: 0, scroll: 0, base, draft: clone(base), dirty: new Set(), confirm: false, msg: '',
    overridden: new Set(entries.filter((e) => getPath(overrides, e.key) !== undefined).map((e) => e.key)),
  };
}

function markDirty(ed, key) {
  if (same(getPath(ed.draft, key), getPath(ed.base, key))) ed.dirty.delete(key);
  else ed.dirty.add(key);
}

// Changes the selected value by one step (dir -1 / +1). Returns false for read-only rows.
export function stepValue(ed, dir) {
  const e = ed.entries[ed.sel];
  const v = getPath(ed.draft, e.key);
  if (e.type === 'bool') setPath(ed.draft, e.key, !v);
  else if (e.type === 'int') setPath(ed.draft, e.key, Math.max(e.min, Math.min(e.max, (Number.isInteger(v) ? v : getPath(DEFAULTS, e.key)) + dir * e.step)));
  else if (e.type === 'enum') {
    const i = e.options.indexOf(v);
    setPath(ed.draft, e.key, e.options[(i + dir + e.options.length) % e.options.length]);
  } else return false;
  markDirty(ed, e.key);
  return true;
}

export function resetValue(ed) {
  const e = ed.entries[ed.sel];
  setPath(ed.draft, e.key, clone(getPath(DEFAULTS, e.key)));
  markDirty(ed, e.key);
}

export function editedValues(ed) {
  return Object.fromEntries([...ed.dirty].map((k) => [k, getPath(ed.draft, k)]));
}

// Handles one key in the modal. Returns what the app should do:
// null | 'close' | 'save' | 'edit' | 'quit' | { preview: soundName } | { flash: text }.
export function editorKey(ed, k) {
  const e = ed.entries[ed.sel];
  if (k === '\x03') return 'quit';
  if (k === '\x1b' || k === 'c' || k === 'q') {
    if (!ed.dirty.size || ed.confirm) return 'close';
    ed.confirm = true;
    ed.msg = 'Unsaved changes: s to save, esc again to discard';
    return null;
  }
  ed.confirm = false;
  ed.msg = '';
  const n = ed.entries.length;
  if (k === '\x1b[A' || k === 'k') ed.sel = (ed.sel + n - 1) % n;
  else if (k === '\x1b[B' || k === 'j') ed.sel = (ed.sel + 1) % n;
  else if (k === '\x1b[D' || k === 'h' || k === '\x1b[C' || k === 'l' || ((k === '\r' || k === ' ') && e.type === 'bool')) {
    if (!stepValue(ed, k === '\x1b[D' || k === 'h' ? -1 : 1)) return { flash: `${e.key} is edited in the file: press e` };
    if (e.key.startsWith('soundNames.')) return { preview: getPath(ed.draft, e.key) };
  } else if (k === 'x') {
    resetValue(ed);
    if (e.key.startsWith('soundNames.')) return { preview: getPath(ed.draft, e.key) };
  } else if (k === 's') return 'save';
  else if (k === 'e') return 'edit';
  return null;
}

export function playSound(name) {
  if (process.platform !== 'darwin' || !SOUNDS.includes(name)) return;
  try {
    const p = spawn('afplay', [`/System/Library/Sounds/${name}.aiff`], { stdio: 'ignore', detached: true });
    p.on('error', () => {});
    p.unref();
  } catch {}
}

// ---------------------------------------------------------------- opening an editor

const GUI = new Set(['code', 'cursor', 'codium', 'windsurf', 'subl', 'zed', 'mate', 'atom', 'bbedit', 'gedit', 'kate', 'gvim', 'mvim', 'open', 'xdg-open', 'idea', 'webstorm', 'TextEdit']);

function onPath(bin, env) {
  for (const dir of String(env.PATH || '').split(path.delimiter)) {
    try { fs.accessSync(path.join(dir, bin), fs.constants.X_OK); return true; } catch {}
  }
  return false;
}

// Which editor to use: $VISUAL / $EDITOR, else cursor / code, else the OS opener.
export function editorCommand(env = process.env, platform = process.platform) {
  const set = (env.VISUAL || env.EDITOR || '').trim();
  if (set) {
    const [cmd, ...args] = set.split(/\s+/);
    return { cmd, args, gui: GUI.has(path.basename(cmd)) };
  }
  for (const c of ['cursor', 'code']) if (onPath(c, env)) return { cmd: c, args: [], gui: true };
  if (platform === 'darwin') return { cmd: 'open', args: ['-t'], gui: true };
  if (platform === 'linux') return { cmd: 'xdg-open', args: [], gui: true };
  return null;
}

// From the app (raw mode, alt screen): only GUI editors can be launched.
// Returns a message for the flash line.
export function openInBackground() {
  ensureFile();
  const ed = editorCommand();
  if (!ed) return 'No editor found: set $EDITOR';
  if (!ed.gui) return `${ed.cmd} is a terminal editor: run  pixelops config --edit  in another terminal`;
  try {
    const p = spawn(ed.cmd, [...ed.args, CONFIG_PATH], { stdio: 'ignore', detached: true });
    p.on('error', () => {});
    p.unref();
  } catch (err) {
    return `Could not open ${ed.cmd}: ${err.message}`;
  }
  return `Opening config.json in ${ed.cmd}…`;
}

// ---------------------------------------------------------------- live reload

// Watches config.json (via its folder, so editors that replace the file still count),
// with an mtime check every 2s as a fallback. onChange gets { raw } or { error }.
// Call sync() after saving yourself so your own write isn't reported.
export function watchConfig(onChange, { interval = 2000 } = {}) {
  const read = () => { try { return fs.readFileSync(CONFIG_PATH, 'utf8'); } catch { return null; } };
  let last = read();
  let watcher = null;
  let debounce = null;
  const check = () => {
    const now = read();
    if (now === last) return;
    last = now;
    try { onChange({ raw: readRawStrict() }); } catch (err) { onChange({ error: err.message }); }
  };
  const attach = () => {
    if (watcher) return;
    try {
      watcher = fs.watch(CONFIG_DIR, (ev, file) => {
        if (file && file !== path.basename(CONFIG_PATH)) return;
        clearTimeout(debounce);
        debounce = setTimeout(check, 100);
      });
      watcher.on('error', () => { watcher?.close(); watcher = null; });
    } catch { watcher = null; }
  };
  attach();
  const timer = setInterval(() => { attach(); check(); }, interval);
  timer.unref?.();
  return {
    sync: () => { last = read(); },
    check,
    close: () => { clearInterval(timer); clearTimeout(debounce); watcher?.close(); },
  };
}

// ---------------------------------------------------------------- pixelops config

const tilde = (p) => (process.env.HOME ? p.replace(process.env.HOME, '~') : p);

export function listing(raw, overrides = {}) {
  const cfg = resolveConfig(raw, overrides);
  const exists = fs.existsSync(CONFIG_PATH);
  const lines = [`Config file: ${CONFIG_PATH}${exists ? '' : '  (not created yet: all defaults)'}`];
  const entries = allEntries();
  const w = Math.max(...entries.map((e) => e.key.length)) + 2;
  let group = null;
  for (const e of entries) {
    if (e.group !== group) { group = e.group; lines.push('', group); }
    const v = getPath(cfg, e.key);
    const def = getPath(DEFAULTS, e.key);
    const note = same(v, def) ? '' : `  ${defNote(def)}`;
    lines.push(`  ${e.key.padEnd(w)}${formatValue(v)}${note}`);
  }
  const looks = Object.keys(cfg.looks || {}).length;
  lines.push('', 'Other', `  ${'looks'.padEnd(w)}${looks} saved look${looks === 1 ? '' : 's'}  (dress up with d)`);
  if (cfg.dir !== DEFAULTS.dir) lines.push(`  ${'dir'.padEnd(w)}${tilde(cfg.dir)}`);
  const unknown = Object.keys(raw).filter((k) => !(k in DEFAULTS) && !LEGACY.has(k));
  if (unknown.length) lines.push('', `Unknown keys in the file (ignored): ${unknown.join(', ')}`);
  if (raw.pets !== undefined && raw.pet === undefined) lines.push('', `Old "pets" setting: using ${legacyPet(raw.pets)} as the pet. Set "pet" to replace it.`);
  const bad = problems(cfg);
  if (bad.length) lines.push('', 'Problems (defaults are used instead):', ...bad.map((m) => `  ! ${m}`));
  lines.push('', 'Change one: pixelops config set <key> <value>   ·   in the app: press c');
  return lines.join('\n');
}

const CONFIG_HELP = `Usage
  pixelops config                   show every setting (differences from the default are marked)
  pixelops config --json            the effective config as JSON
  pixelops config get <key>         print one value (dot paths: sound.done)
  pixelops config set <key> <value> change one value (numbers, true/false, lists as a,b or JSON)
  pixelops config reset <key>       remove a key from the file so the default applies
  pixelops config --edit            open config.json in $VISUAL / $EDITOR
  pixelops config path              print the file path`;

function suggest(key) {
  const k = key.toLowerCase();
  const all = allEntries().map((e) => e.key);
  const hit = all.find((e) => e.toLowerCase().includes(k) || k.includes(e.toLowerCase()))
    || all.find((e) => k.length > 3 && e.toLowerCase().startsWith(k.slice(0, 4)));
  return hit ? ` Did you mean ${hit}?` : ' Run `pixelops config` to see all settings.';
}

function loadOrDie(log) {
  try { return readRawStrict(); } catch (err) {
    log.error(`config.json has an error: ${err.message}\n  ${CONFIG_PATH}\nFix it with: pixelops config --edit`);
    return null;
  }
}

// `pixelops config ...`. Returns the exit code.
export function runConfig(argv, { overrides = {}, log = console } = {}) {
  const flags = new Set(argv.filter((a) => /^--?[a-z]/i.test(a) && !/^-\d/.test(a)));
  const args = argv.filter((a) => !flags.has(a));
  const sub = flags.has('--edit') || flags.has('-e') ? 'edit' : args[0] || (flags.has('--help') || flags.has('-h') ? 'help' : 'show');
  const key = args[1];
  const done = (code, msg) => { if (msg) (code ? log.error : log.log)(msg); return code; };

  if (sub === 'help') return done(0, CONFIG_HELP);
  if (sub === 'path') return done(0, CONFIG_PATH);
  if (sub === 'edit') {
    if (ensureFile()) log.log(`Created ${CONFIG_PATH}`);
    const ed = editorCommand();
    if (!ed) return done(1, `No editor found. Set $EDITOR, or edit ${CONFIG_PATH}`);
    const r = spawnSync(ed.cmd, [...ed.args, CONFIG_PATH], { stdio: 'inherit' });
    if (r.error) return done(1, `Could not run ${ed.cmd}: ${r.error.message}`);
    return r.status || 0;
  }

  const raw = loadOrDie(log);
  if (!raw) return 1;
  if (sub === 'show') {
    if (flags.has('--json')) return done(0, JSON.stringify(resolveConfig(raw, overrides), null, 2));
    return done(0, listing(raw, overrides));
  }
  if (!['get', 'set', 'reset', 'unset'].includes(sub)) return done(1, `Unknown config command: ${sub}\n\n${CONFIG_HELP}`);
  if (!key) return done(1, `Which setting? e.g. pixelops config ${sub} approvalWaitSec${sub === 'set' ? ' 10' : ''}`);

  const cfg = resolveConfig(raw);
  const e = findEntry(key);
  if (sub === 'get') {
    const v = getPath(cfg, key);
    if (v === undefined) return done(1, `Unknown setting "${key}".${suggest(key)}`);
    return done(0, typeof v === 'string' ? v : JSON.stringify(v, null, isObj(v) ? 2 : 0));
  }
  if (sub === 'set') {
    if (!e) return done(1, `Unknown setting "${key}".${suggest(key)}`);
    if (args.length < 3) return done(1, `Missing value: pixelops config set ${key} <value>`);
    let v;
    try { v = parseValue(e, args.slice(2).join(' ')); } catch (err) { return done(1, err.message); }
    saveRaw(applyEdits(raw, { [key]: v }));
    const def = getPath(DEFAULTS, key);
    return done(0, `${key} = ${formatValue(v)}${same(v, def) ? '  (the default, removed from the file)' : `  ${defNote(def)}`}`);
  }
  // reset
  const next = clone(raw);
  if (!deletePath(next, key)) {
    if (getPath(cfg, key) === undefined) return done(1, `Unknown setting "${key}".${suggest(key)}`);
    return done(0, `${key} is not set in the file; it already uses the default (${formatValue(getPath(DEFAULTS, key))})`);
  }
  saveRaw(next);
  const def = getPath(DEFAULTS, key);
  return done(0, `${key} reset to the default${def === undefined ? '' : ` (${formatValue(def)})`}`);
}

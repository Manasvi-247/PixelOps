// User configuration: defaults, loading, saving. Every limit PixelOps uses lives here.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HOME = os.homedir();
export const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude');
export const CONFIG_DIR = process.env.PIXELOPS_CONFIG_DIR
  || path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, '.config'), 'pixelops');
export const CONFIG_PATH = path.join(CONFIG_DIR, 'config.json');
export const DATA_DIR = process.env.PIXELOPS_DATA_DIR || path.join(HOME, '.pixelops');
export const EVENTS_PATH = path.join(DATA_DIR, 'events.jsonl');

export const DEFAULTS = {
  dir: path.join(CLAUDE_DIR, 'projects'),
  view: 'room',
  approvalWaitSec: 6,
  approvalExemptTools: ['Bash', 'BashOutput', 'Agent', 'Task'],
  sleepAfterMin: 10,
  leaveAfterMin: 60,
  subagentLingerSec: 10,
  conflictWindowMin: 15,
  moodSweatAfter: 3,
  moodDizzyAfter: 5,
  contextLimit: 200000,
  contextLimitLarge: 1000000,
  contextLimits: {},
  contextWarnPct: 60,
  contextHighPct: 85,
  loopRepeatAfter: 5,
  loopFailRepeatAfter: 3,
  loopExemptTools: ['BashOutput'],
  showHistory: true,
  historyMinutes: 10,
  historyMax: 200,
  pollMs: 500,
  scanMs: 5000,
  fps: 8,
  includeSubagents: true,
  notify: { needsYou: true, done: true, loop: true },
  sound: { needsYou: true, done: false, loop: true },
  soundNames: { needsYou: 'Ping', done: 'Glass', loop: 'Basso' },
  looks: {},
  jump: { enabled: true, terminals: ['tmux', 'iterm', 'terminal'], activateFallback: true, timeoutMs: 3000 },
  // Seasonal accessories for characters without a saved look. Dates are 'MM-DD',
  // inclusive; the first matching season wins and a range may wrap the new year.
  seasonal: true,
  seasons: [
    { from: '12-31', to: '01-01', accessories: ['partyhat'] },
    { from: '12-01', to: '12-30', accessories: ['santahat', 'antlers'] },
    { from: '10-24', to: '10-31', accessories: ['witchhat'] },
    { from: '03-20', to: '04-20', accessories: ['bunnyears'] },
  ],
  clipboardTimeoutMs: 1000,
  theme: 'office',
  saveTheme: true,
  themeDecor: true,
  // Room view: one framed room per project ('project') or a single grid ('none').
  roomsBy: 'project',
  roomNames: {},
  // 'small' fits about twice as many agents; mapZoom 2 doubles the office map's pixels.
  size: 'normal',
  autoSize: true,
  mapZoom: 1,
  // Office map room labels: shown on the walls, renamed by room id (work, meeting, lounge, hall).
  mapRoomLabels: true,
  mapRoomNames: {},
  saveSize: true,
  pet: 'cat',
  // Check npm once a day and show a banner when a newer PixelOps is out.
  updateCheck: true,
  demoThemeCycleSec: 30,
};

export const PET_KINDS = ['cat', 'dog', 'bunny'];

// Older configs had a `pets` list ({ count, kinds }, 'cat,dog', a number...): its first
// kind becomes the one pet.
export function legacyPet(v) {
  if (v == null || v === false || v === 'none' || v === 0) return 'none';
  if (typeof v === 'number') return v > 0 ? 'cat' : 'none';
  if (typeof v === 'string') return legacyPet(v.split(',').map((x) => x.trim()).filter(Boolean));
  if (Array.isArray(v)) return v.map((k) => String(k).toLowerCase()).find((k) => PET_KINDS.includes(k)) || 'none';
  if (typeof v === 'object') return Number(v.count ?? 1) > 0 ? legacyPet(v.kinds?.length ? v.kinds : ['cat']) : 'none';
  return 'cat';
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function merge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) out[k] = isObj(v) && isObj(a[k]) ? merge(a[k], v) : v;
  return out;
}

export function readRaw() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch {
    return {};
  }
}

// Defaults, then the file, then flags; an old `pets` list fills in `pet` when it is unset.
export function resolveConfig(raw = {}, overrides = {}) {
  const cfg = merge(merge(DEFAULTS, raw), overrides);
  if (raw.pet === undefined && raw.pets !== undefined && overrides.pet === undefined) cfg.pet = legacyPet(raw.pets);
  return cfg;
}

export function loadConfig(overrides = {}) {
  const raw = readRaw();
  return { cfg: resolveConfig(raw, overrides), raw };
}

export function saveRaw(raw) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(raw, null, 2) + '\n');
}

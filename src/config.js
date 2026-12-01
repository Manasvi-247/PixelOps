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
  pets: ['cat'],
  petsMax: 6,
  demoPets: ['cat', 'dog', 'bunny'],
  demoThemeCycleSec: 30,
};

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

export function loadConfig(overrides = {}) {
  const raw = readRaw();
  return { cfg: merge(merge(DEFAULTS, raw), overrides), raw };
}

export function saveRaw(raw) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(raw, null, 2) + '\n');
}

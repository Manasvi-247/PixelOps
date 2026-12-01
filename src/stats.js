// Daily recap and unlock progress, computed from transcripts and cached per file.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { DATA_DIR } from './config.js';
import { UNLOCKS } from './looks.js';

const CACHE = path.join(DATA_DIR, 'stats-cache.json');
const SUMMARY = path.join(DATA_DIR, 'stats.json');
const EDIT = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const LABELS = {
  'accessory:crown': 'Crown',
  'accessory:wizard': 'Wizard hat',
  'outfit:spacesuit': 'Space suit',
  'buddy:ghost': 'Ghost buddy',
  'buddy:frog': 'Frog buddy',
  'accessory:halo': 'Halo',
};

export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readdir(p) {
  try { return fs.readdirSync(p); } catch { return []; }
}

async function scanFile(file) {
  const days = {};
  const seen = new Set();
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.includes('"timestamp"')) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    const ts = Date.parse(e.timestamp);
    if (!ts) continue;
    const d = (days[dayKey(ts)] ??= { turns: 0, files: {}, mins: {} });
    d.mins[Math.floor(ts / 60000)] = 1;
    if (e.type !== 'assistant' || !e.message) continue;
    const m = e.message;
    if (m.stop_reason === 'end_turn' && !seen.has(m.id)) {
      seen.add(m.id);
      d.turns++;
    }
    for (const c of Array.isArray(m.content) ? m.content : []) {
      const fp = c?.input?.file_path || c?.input?.notebook_path;
      if (c?.type === 'tool_use' && EDIT.has(c.name) && fp) d.files[fp] = 1;
    }
  }
  const out = {};
  for (const [k, d] of Object.entries(days)) out[k] = { turns: d.turns, files: Object.keys(d.files), minutes: Object.keys(d.mins).length };
  return out;
}

export function unlockList() {
  return Object.entries(UNLOCKS).map(([key, turns]) => ({ key, turns, label: LABELS[key] || key })).sort((a, b) => a.turns - b.turns);
}

// Last known total, available instantly for the dress-up screen.
export function cachedTotalTurns() {
  try {
    return JSON.parse(fs.readFileSync(SUMMARY, 'utf8')).totals.turns || 0;
  } catch {
    return 0;
  }
}

export async function computeStats(cfg) {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch {}
  const prev = cache.files || {};
  const files = {};
  for (const proj of readdir(cfg.dir)) {
    const pdir = path.join(cfg.dir, proj);
    for (const f of readdir(pdir)) {
      if (!f.endsWith('.jsonl')) continue;
      const file = path.join(pdir, f);
      let st;
      try { st = fs.statSync(file); } catch { continue; }
      const c = prev[file];
      if (c && c.mtime === st.mtimeMs && c.size === st.size) files[file] = c;
      else files[file] = { mtime: st.mtimeMs, size: st.size, days: await scanFile(file) };
    }
  }
  const byDay = {};
  for (const { days } of Object.values(files)) {
    for (const [k, d] of Object.entries(days)) {
      const t = (byDay[k] ??= { turns: 0, files: new Set(), minutes: 0 });
      t.turns += d.turns;
      t.minutes += d.minutes;
      d.files.forEach((x) => t.files.add(x));
    }
  }
  const today = byDay[dayKey(Date.now())] || { turns: 0, files: new Set(), minutes: 0 };
  const totals = { turns: 0, minutes: 0, days: 0 };
  for (const d of Object.values(byDay)) {
    totals.turns += d.turns;
    totals.minutes += d.minutes;
    if (d.turns) totals.days++;
  }
  let streak = 0;
  for (let t = Date.now(); byDay[dayKey(t)]?.turns; t -= 86400000) streak++;
  const stats = {
    today: { turns: today.turns, minutes: today.minutes, files: today.files.size },
    totals,
    streak,
    unlocks: unlockList(),
  };
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CACHE, JSON.stringify({ version: 1, files }));
    fs.writeFileSync(SUMMARY, JSON.stringify({ updated: Date.now(), today: stats.today, totals, streak }, null, 2));
  } catch {}
  return stats;
}

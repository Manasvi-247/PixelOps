// `pixelops statusline`: a one-line Claude Code status line with a pet that moves a
// little every time Claude Code refreshes it, next to a summary of your agents.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from './config.js';
import { Tracker, counts } from './sessions.js';
import { drawCompactPet, drawSidePet, COMPACT_W, COMPACT_H, SIDE_W } from './petsprites.js';
import { Canvas } from './sprites.js';
import { Screen } from './render.js';
import { SETTINGS, readSettings, writeSettings, confirm } from './hooks.js';

const STATE = path.join(DATA_DIR, 'statusline-pet.json');
const PETS = { cat: '🐈', dog: '🐕', bunny: '🐇' };
const C = { dim: '\x1b[2m', reset: '\x1b[0m', green: '\x1b[32m', yellow: '\x1b[33m', pink: '\x1b[35m', red: '\x1b[31m', orange: '\x1b[38;5;208m' };

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; }
}

function writeState(s) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE, JSON.stringify(s));
  } catch {}
}

// Moves the pet one step per refresh, at most every stepMs. Pure, for tests.
// One beat of the pet's routine (Claude Code refreshes about once a second):
// run sideways across the track, stop and face you, lick twice, turn, run back.
// Pure, for tests.
export function stepPet(prev, { width, mood, now, stepMs = 700, rand = Math.random, end = width - 1, stride = 1 }) {
  const p = {
    x: Number.isInteger(prev.x) ? Math.max(0, Math.min(width - 1, prev.x)) : 0,
    dir: prev.dir === -1 ? -1 : 1,
    at: prev.at || 0,
    pose: prev.pose || 'run',
    t: prev.t || 0,
  };
  if (mood === 'sleep') return { ...p, pose: 'sleep', t: 0 };
  if (now - p.at < stepMs) return p;
  p.at = now;
  p.t++;
  if (mood === 'alert') {
    // Run to the end of the track, next to the "needs you" count, and sit facing you.
    p.dir = p.x <= end ? 1 : -1;
    p.x = p.dir > 0 ? Math.min(end, p.x + stride) : Math.max(end, p.x - stride);
    if (p.x === end) return { ...p, pose: 'sit', t: 0 };
    return { ...p, pose: 'run' };
  }
  switch (p.pose) {
    case 'look':
      return { ...p, pose: 'lick', t: 0 };
    case 'lick':
      // Two licks, then turn around and run the other way.
      return p.t >= 2 ? { ...p, pose: 'run', dir: -p.dir, t: 0 } : p;
    case 'run': {
      const next = p.x + p.dir * stride;
      const atEdge = next <= 0 || next >= width - 1;
      p.x = Math.max(0, Math.min(width - 1, next));
      // Stop at the edge, or now and then halfway, to look at you.
      if (atEdge || (p.t > 2 && rand() < 0.15)) return { ...p, pose: 'look', t: 0 };
      return p;
    }
    default:
      // Waking up or done waiting: off it goes.
      return { ...p, pose: 'run', t: 0 };
  }
}

export function renderPet(p, width, kind, { color = true } = {}) {
  const pet = PETS[kind] || PETS.cat;
  const dot = color ? `${C.dim}·${C.reset}` : '·';
  // Emoji are two columns wide, so the track holds width cells plus the pet.
  const cells = Array.from({ length: width }, () => dot);
  let face = pet;
  if (p.pose === 'sleep') face = `${pet}💤`;
  else if (p.pose === 'sit' && p.mood === 'alert') face = `${pet}❗`;
  else if (p.pose === 'lick') face = `${pet}👅`;
  cells[p.x] = face;
  return cells.join('');
}

// The petite pet as four terminal rows of half-block pixels. Running uses the side view
// (legs alternating each beat); looking, licking, sitting and napping face you.
export function renderPixelPets(pets, width) {
  const cv = new Canvas(width + SIDE_W, COMPACT_H);
  pets.forEach((p) => {
    const x = Math.max(0, Math.min(width, p.x));
    const frame = (p.frame || 0) + (p.t || 0);
    if (p.pose === 'run' && drawSidePet(cv, p.kind, x, 0, { dir: p.dir, frame: p.t || 0 })) return;
    const pose = p.pose === 'run' ? 'walk' : p.pose === 'look' ? 'sit' : p.pose;
    drawCompactPet(cv, p.kind, x + Math.floor((SIDE_W - COMPACT_W) / 2), 0, { pose, frame });
  });
  const scr = new Screen(cv.w, COMPACT_H / 2);
  scr.blit(cv, 0, 0);
  return scr.lines();
}

function renderTrack(pets, mood, width, color) {
  const dot = color ? `${C.dim}·${C.reset}` : '·';
  const cells = Array.from({ length: width }, () => dot);
  for (const p of pets) cells[Math.max(0, Math.min(width - 1, p.x))] = renderPet({ ...p, mood, x: 0 }, 1, p.kind, { color });
  return cells.join('');
}

export function summary(agents, { color = true } = {}) {
  const c = counts(agents);
  const paint = (code, s) => (color ? `${code}${s}${C.reset}` : s);
  const parts = [paint(C.green, `◉ ${c.working} working`)];
  if (c.needs) {
    const who = agents.filter((a) => !a.isSub && a.needsYou).map((a) => a.name).slice(0, 2).join(', ');
    parts.push(paint(C.yellow, `! ${c.needs} need${c.needs === 1 ? 's' : ''} you${who ? ` (${who})` : ''}`));
  }
  if (c.looping) parts.push(paint(C.orange, `↻ ${c.looping} looping`));
  const helpers = agents.filter((a) => a.isSub && a.state !== 'done' && a.state !== 'sleeping').length;
  if (helpers) parts.push(paint(C.dim, `${helpers} helper${helpers === 1 ? '' : 's'}`));
  if (c.done) parts.push(paint(C.pink, `♥ ${c.done} done`));
  return parts.join(color ? `${C.dim} · ${C.reset}` : ' · ');
}

function readStdin(ms) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    let data = '';
    const t = setTimeout(() => resolve(data), ms);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { data += d; });
    process.stdin.on('end', () => { clearTimeout(t); resolve(data); });
    process.stdin.on('error', () => { clearTimeout(t); resolve(data); });
  });
}

// The configured pet: `pet`, or the first kind in an older `pets` value.
export function petKind(cfg) {
  if (typeof cfg.pet === 'string') return cfg.pet;
  const v = cfg.pets;
  const first = Array.isArray(v) ? v[0] : typeof v === 'string' ? v.split(',')[0] : v?.kinds?.[0];
  return ['cat', 'dog', 'bunny', 'none'].includes(String(first).trim()) ? String(first).trim() : 'cat';
}

export async function runStatusline(cfg, opts = {}) {
  // Never leave the status line blank: fall back to a plain message on any error.
  try {
    await drawStatusline(cfg, opts);
  } catch (e) {
    process.stdout.write(`PixelOps: ${e?.message || e}\n`);
  }
}

async function drawStatusline(cfg, { plain = false } = {}) {
  // Claude Code sends session JSON on stdin; we only need to drain it.
  await readStdin(200);
  const sl = cfg.statusline || {};
  const color = !plain && !process.env.NO_COLOR;
  let agents = [];
  try { agents = new Tracker(cfg).poll(); } catch {}
  const c = counts(agents);
  const mains = agents.filter((a) => !a.isSub);
  const mood = c.needs || c.looping ? 'alert' : mains.length && mains.every((a) => a.state === 'sleeping') ? 'sleep' : 'walk';
  // The same pets, in the same coats, as the room (PetPark uses seed 7).
  // One pet, the same one as in the room (`pet`, or the first of an older `pets` list).
  const kind = petKind(cfg);
  const kinds = kind === 'none' ? [] : [kind];
  const pixel = sl.style !== 'emoji' && color;
  const gap = pixel ? SIDE_W + 2 : 3;
  const width = Math.max(4, Math.min(120, sl.width || (pixel ? 30 : 12) + gap * Math.max(0, kinds.length - 1)));
  const saved = readState();
  const prev = Array.isArray(saved.pets) ? saved.pets : [saved];
  const now = Date.now();
  const pets = kinds.map((kind, i) => ({
    ...stepPet(prev[i] || { x: i * gap }, { width, mood, now, stepMs: sl.stepMs || 700, end: Math.max(0, width - 1 - i * gap), stride: pixel ? sl.stride || 3 : 1 }),
    kind, coat: sl.coat ?? (7 + i * 5) % 7,
  }));
  writeState({ pets: pets.map(({ x, dir, at, pose, t }) => ({ x, dir, at, pose, t })) });
  const text = summary(agents, { color });
  if (sl.showPet === false || !pets.length) return process.stdout.write(`${text}\n`);
  if (!pixel) {
    return process.stdout.write(`${renderTrack(pets, mood, width, color)}  ${text}\n`);
  }
  // Pixel pets: a few rows tall, with the summary beside the middle row.
  const lines = renderPixelPets(pets.map((p) => ({ ...p, mood, frame: Math.floor(now / 250) })), width);
  const mid = Math.floor((lines.length - 1) / 2);
  // Claude Code trims leading spaces from each row, which would shift the rows apart and
  // pin the pet to the left. A braille blank (U+2800) looks empty but is not whitespace.
  process.stdout.write(lines.map((l, i) => `\u2800${i === mid ? `${l}  ${text}` : l}`).join('\n') + '\n');
}

// ---------------------------------------------------------------- install


const BIN = fileURLToPath(new URL('../bin/pixelops.js', import.meta.url));
const isOurs = (sl) => typeof sl?.command === 'string' && sl.command.includes('pixelops') && /statusline\s*$/.test(sl.command);

export function statuslineCommand() {
  // Plain `node` survives Node upgrades (a Cellar path has the version in it).
  return `node "${BIN}" statusline`;
}

export async function installStatusline({ yes = false } = {}) {
  if (/[\\/]_npx[\\/]/.test(BIN)) {
    console.log('PixelOps is running from the npx cache, which can be cleared at any time.');
    console.log('Install it first so the status line keeps working:\n\n    npm i -g pixelops\n    pixelops install-statusline\n');
    return;
  }
  const s = readSettings();
  // refreshInterval (seconds) re-runs it on a timer, so the pets walk even when the session is quiet.
  const next = { type: 'command', command: statuslineCommand(), refreshInterval: 1 };
  if (isOurs(s.statusLine) && s.statusLine.command === next.command && s.statusLine.refreshInterval === next.refreshInterval) {
    console.log('The PixelOps status line is already installed.');
    return;
  }
  if (s.statusLine && !isOurs(s.statusLine)) {
    console.log(`You already have a status line:\n\n    ${JSON.stringify(s.statusLine)}\n\nInstalling replaces it (the old settings are backed up).\n`);
  }
  console.log(`This sets the Claude Code status line in ${SETTINGS} to:\n\n    ${next.command}\n`);
  console.log('It shows a pet that walks a step each time the status line refreshes, and a summary');
  console.log('of your agents. It only reads transcripts; it never changes what Claude does.\n');
  if (!yes && !(await confirm('Install? [y/N] '))) {
    console.log('Cancelled, nothing changed.');
    return;
  }
  writeSettings({ ...s, statusLine: next });
  console.log(`Installed. A backup of the old file is at ${SETTINGS}.pixelops-backup`);
  console.log('It shows up in Claude Code from the next refresh or session.');
}

export function uninstallStatusline() {
  const s = readSettings();
  if (!isOurs(s.statusLine)) {
    console.log('No PixelOps status line found.');
    return;
  }
  delete s.statusLine;
  writeSettings(s);
  console.log(`Removed the PixelOps status line from ${SETTINGS}.`);
}

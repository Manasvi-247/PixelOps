// Sharing looks: clipboard helpers and the `pixelops look` command.

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, saveRaw, DEFAULTS } from './config.js';
import { SLOTS, encodeLook, decodeLook, findCode, resolveLook, lockedItems } from './looks.js';
import { Canvas, drawAgent, TILE_W, TILE_H } from './sprites.js';
import { Screen } from './render.js';
import { STATE_LABELS } from './palette.js';
import { cachedTotalTurns } from './stats.js';

const COPY = [['pbcopy', []], ['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']], ['clip.exe', []]];
const PASTE = [['pbpaste', []], ['wl-paste', ['--no-newline']], ['xclip', ['-selection', 'clipboard', '-o']], ['xsel', ['--clipboard', '--output']]];

function run(cmd, args, opts) {
  try {
    return spawnSync(cmd, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], ...opts });
  } catch {
    return null;
  }
}

// Copies text with the first clipboard tool that works. Returns false if none did.
export function copyText(text, timeout = DEFAULTS.clipboardTimeoutMs) {
  for (const [cmd, args] of COPY) {
    const r = run(cmd, args, { input: text, timeout });
    if (r && !r.error && r.status === 0) return true;
  }
  return false;
}

// Reads the clipboard, or returns null when no clipboard tool works.
export function pasteText(timeout = DEFAULTS.clipboardTimeoutMs) {
  for (const [cmd, args] of PASTE) {
    const r = run(cmd, args, { timeout });
    if (r && !r.error && r.status === 0) return r.stdout;
  }
  return null;
}

// ---------------------------------------------------------------- CLI

const PREVIEW = ['typing', 'approval', 'done', 'sleeping'];

// The look in a few states side by side, as half-block lines.
export function previewLines(look, states = PREVIEW) {
  const gap = 2;
  const scr = new Screen(states.length * (TILE_W + gap), TILE_H / 2 + 1);
  states.forEach((state, i) => {
    const cv = new Canvas(TILE_W, TILE_H);
    drawAgent(cv, look, { state, frame: 3, seed: 0, since: 1000 });
    const x = i * (TILE_W + gap);
    scr.blit(cv, x, 0);
    const lbl = STATE_LABELS[state];
    scr.text(x + Math.max(0, Math.floor((TILE_W - lbl.length) / 2)), TILE_H / 2, lbl, '#8b90a0');
  });
  return scr.lines();
}

function describe(look) {
  return SLOTS.map((s) => `  ${s.label.padEnd(14)} ${look[s.key]}`).join('\n');
}

function projectKey(p) {
  return path.resolve(p).replace(/(.)\/+$/, '$1');
}

export function runLook(args, flags) {
  const { cfg, raw } = loadConfig();
  if (flags.export) {
    const key = projectKey(flags.export);
    console.log(encodeLook(resolveLook(cfg, key)));
    if (!cfg.looks?.[key]) console.error(`(${key} has no saved look yet, so this is its default look)`);
    return;
  }
  const code = args[0] && (findCode(args[0]) || args[0]);
  if (!code) {
    console.error('Usage: pixelops look <code> [--apply <project-path>]  or  pixelops look --export <project-path>');
    process.exit(1);
  }
  let look;
  try {
    look = decodeLook(code);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  console.log(previewLines(look).join('\n'));
  console.log(`\n${encodeLook(look)}\n${describe(look)}`);
  const locked = lockedItems(look, cachedTotalTurns());
  for (const l of locked) console.log(`  · ${l.value} unlocks after ${l.need} finished turns (preview only)`);
  if (!flags.apply) return;
  if (locked.length) {
    console.error(`\nNot saved: ${locked.map((l) => l.value).join(', ')} ${locked.length > 1 ? 'are' : 'is'} still locked.`);
    process.exit(1);
  }
  const key = projectKey(flags.apply);
  saveRaw({ ...raw, looks: { ...(raw.looks || {}), [key]: look } });
  console.log(`\nSaved this look for every session in ${key}`);
}

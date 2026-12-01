// Optional Claude Code hooks for exact "needs approval" and "done" signals.
// The hook command only appends one line to ~/.pixelops/events.jsonl.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { CLAUDE_DIR, DATA_DIR, EVENTS_PATH } from './config.js';

export const SETTINGS = path.join(CLAUDE_DIR, 'settings.json');
const BIN = fileURLToPath(new URL('../bin/pixelops.js', import.meta.url));
const EVENTS = ['Notification', 'Stop'];

export function hookCommand() {
  return `"${process.execPath}" "${BIN}" hook`;
}

const isOurs = (h) => typeof h?.command === 'string' && h.command.includes('pixelops') && /\bhook"?$/.test(h.command.trim());
const groupIsOurs = (g) => (g?.hooks || []).some(isOurs);

export function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw new Error(`Could not read ${SETTINGS}: ${e.message}`);
  }
}

export function writeSettings(s) {
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  if (fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, SETTINGS + '.pixelops-backup');
  fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2) + '\n');
}

export function hooksInstalled() {
  try {
    const s = readSettings();
    return EVENTS.every((ev) => (s.hooks?.[ev] || []).some(groupIsOurs));
  } catch {
    return false;
  }
}

export function confirm(question) {
  if (!process.stdin.isTTY) return Promise.resolve(false);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(/^y(es)?$/i.test(a.trim())); }));
}

export async function installHooks({ yes = false } = {}) {
  const s = readSettings();
  const cmd = hookCommand();
  s.hooks ??= {};
  const added = [];
  for (const ev of EVENTS) {
    const groups = (s.hooks[ev] ??= []);
    if (groups.some(groupIsOurs)) continue;
    groups.push({ hooks: [{ type: 'command', command: cmd, timeout: 5 }] });
    added.push(ev);
  }
  if (!added.length) {
    console.log('PixelOps hooks are already installed.');
    return;
  }
  console.log(`This adds ${added.join(' and ')} hooks to ${SETTINGS}:\n\n    ${cmd}\n`);
  console.log(`The hook appends one line to ${EVENTS_PATH} when Claude asks for approval`);
  console.log('or finishes a turn. It never blocks or changes what Claude does.\n');
  if (!yes && !(await confirm('Install? [y/N] '))) {
    console.log('Cancelled, nothing changed.');
    return;
  }
  writeSettings(s);
  console.log(`Installed. A backup of the old file is at ${SETTINGS}.pixelops-backup`);
  console.log('Sessions started from now on report exact approval and done states.');
}

export function uninstallHooks() {
  const s = readSettings();
  let removed = 0;
  for (const ev of Object.keys(s.hooks || {})) {
    const before = s.hooks[ev].length;
    s.hooks[ev] = s.hooks[ev].filter((g) => !groupIsOurs(g));
    removed += before - s.hooks[ev].length;
    if (!s.hooks[ev].length) delete s.hooks[ev];
  }
  if (!removed) {
    console.log('No PixelOps hooks found.');
    return;
  }
  writeSettings(s);
  console.log(`Removed ${removed} PixelOps hook${removed > 1 ? 's' : ''} from ${SETTINGS}.`);
}

function readStdin(ms) {
  return new Promise((resolve) => {
    let data = '';
    const done = () => resolve(data);
    const t = setTimeout(done, ms);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.on('end', () => { clearTimeout(t); done(); });
    process.stdin.on('error', () => { clearTimeout(t); done(); });
  });
}

// Entry point for `pixelops hook`, called by Claude Code. Must never fail loudly.
export async function runHook() {
  try {
    const input = await readStdin(2000);
    let d = {};
    try { d = JSON.parse(input); } catch {}
    const name = d.hook_event_name || '';
    let event = name === 'Stop' ? 'done' : name === 'SubagentStop' ? 'subagent-done' : 'notice';
    if (name === 'Notification') {
      const type = d.notification_type || '';
      const msg = d.message || '';
      if (type === 'permission_prompt' || /permission/i.test(msg)) event = 'approval';
      else if (type === 'idle_prompt' || /waiting for your input/i.test(msg)) event = 'waiting';
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    try {
      const st = fs.statSync(EVENTS_PATH);
      if (st.size > 2 * 1024 * 1024) {
        const keep = fs.readFileSync(EVENTS_PATH).subarray(-256 * 1024);
        fs.writeFileSync(EVENTS_PATH, keep.subarray(keep.indexOf(10) + 1));
      }
    } catch {}
    const line = { ts: Date.now(), event, session: d.session_id, transcript: d.transcript_path, cwd: d.cwd, message: d.message };
    fs.appendFileSync(EVENTS_PATH, JSON.stringify(line) + '\n');
  } catch {}
  process.exit(0);
}

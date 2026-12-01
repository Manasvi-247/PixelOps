// Jump to an agent: find the terminal a Claude Code session runs in and bring it to the front.
// Lookups are async shell-outs with timeouts. Nothing here throws: every path ends in a message.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { CLAUDE_DIR } from './config.js';

// Runs a command and resolves to its stdout, or null on any failure or timeout.
export function run(cmd, args, timeout = 3000) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, out) => resolve(err ? null : String(out)));
    } catch {
      resolve(null);
    }
  });
}

// ---------------------------------------------------------------- parsing

// "1-02:03:04", "02:03:04" or "03:04" to seconds.
export function parseEtime(s) {
  const m = String(s || '').match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!m) return Infinity;
  const [, d = 0, h = 0, mi, se] = m;
  return ((+d * 24 + +h) * 60 + +mi) * 60 + +se;
}

// No terminal: "??" on macOS, "?" on Linux.
export const normTty = (t) => (!t || /^\?+$/.test(t) ? '' : String(t).replace(/^\/dev\//, ''));

// Output of `ps -A -o pid=,ppid=,tty=,etime=,args=`.
export function parsePs(out) {
  const procs = [];
  for (const line of String(out || '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    procs.push({ pid: +m[1], ppid: +m[2], tty: normTty(m[3]), age: parseEtime(m[4]), args: m[5] });
  }
  return procs;
}

// The `claude` CLI: a binary named claude, or node/bun running Claude Code's cli.
export function isClaudeCmd(args) {
  const s = String(args || '');
  const first = s.split(/\s+/)[0];
  const exe = s.split(/\s+-/)[0].trim();
  if (path.basename(first) === 'claude' || path.basename(exe) === 'claude') return true;
  const runner = path.basename(first);
  if (runner !== 'node' && runner !== 'bun') return false;
  const script = s.split(/\s+/)[1] || '';
  return /@anthropic-ai\/claude-code|claude-code\/cli\.m?js|\/claude$/.test(script);
}

// Session id passed on the command line, if any.
export function sessionIdFromArgs(args) {
  const m = String(args || '').match(/(?:^|\s)(?:--resume|-r|--session-id)(?:=|\s+)([\w-]{6,})/i);
  return m ? m[1] : '';
}

// `lsof -a -d cwd -Fn -p 1,2` prints p<pid> / f<fd> / n<path> lines.
export function parseLsof(out) {
  const cwds = new Map();
  let pid = 0;
  for (const line of String(out || '').split('\n')) {
    if (line[0] === 'p') pid = +line.slice(1);
    else if (line[0] === 'n' && pid) cwds.set(pid, line.slice(1));
  }
  return cwds;
}

// `tmux list-panes -a -F '#{pane_tty} #{session_name}:#{window_index}.#{pane_index}'`
export function parseTmuxPanes(out) {
  const panes = new Map();
  for (const line of String(out || '').split('\n')) {
    const i = line.indexOf(' ');
    if (i > 0) panes.set(normTty(line.slice(0, i)), line.slice(i + 1).trim());
  }
  return panes;
}

// `tmux list-clients -F '#{client_pid} #{client_tty} #{session_name}'`
export function parseTmuxClients(out) {
  const clients = [];
  for (const line of String(out || '').split('\n')) {
    const m = line.match(/^(\d+)\s+(\S+)\s+(.+)$/);
    if (m) clients.push({ pid: +m[1], tty: normTty(m[2]), session: m[3].trim() });
  }
  return clients;
}

// Claude Code writes ~/.claude/sessions/<pid>.json with sessionId, cwd and entrypoint.
export function readSessionFiles(dir = path.join(CLAUDE_DIR, 'sessions')) {
  const byPid = new Map();
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return byPid; }
  for (const f of names) {
    if (!/^\d+\.json$/.test(f)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (j.pid) byPid.set(+j.pid, { sessionId: j.sessionId || '', cwd: j.cwd || '', entrypoint: j.entrypoint || '' });
    } catch {}
  }
  return byPid;
}

// ---------------------------------------------------------------- choosing

const trimSlash = (p) => String(p || '').replace(/\/+$/, '');
const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };

export function samePath(a, b) {
  if (!a || !b) return false;
  return trimSlash(a) === trimSlash(b) || trimSlash(real(a)) === trimSlash(real(b));
}

const newest = (ps) => ps.reduce((b, p) => (p.age < b.age ? p : b));

// procs: [{ pid, tty, cwd, args, age, sessionId }]. Exact session id wins, then cwd.
export function pickProcess(view, procs) {
  const id = view.id || '';
  const byId = procs.filter((p) => id && (p.sessionId === id || sessionIdFromArgs(p.args) === id));
  if (byId.length) return { proc: newest(byId), ambiguous: false, count: byId.length, how: 'session' };
  const here = procs.filter((p) => samePath(p.cwd, view.project));
  if (!here.length) return null;
  if (here.length === 1) return { proc: here[0], ambiguous: false, count: 1, how: 'cwd' };
  // Processes that are known to run another session are poorer guesses.
  const unknown = here.filter((p) => !p.sessionId && !sessionIdFromArgs(p.args));
  const pool = unknown.length ? unknown : here;
  return { proc: newest(pool), ambiguous: pool.length > 1 || !unknown.length, count: here.length, how: 'cwd' };
}

// Apps we recognise in the parent chain. key matches the `jump.terminals` config names.
export const APPS = [
  { key: 'iterm', name: 'iTerm2', re: /iTerm\.app|iTerm2/ },
  { key: 'terminal', name: 'Terminal', re: /Terminal\.app\/|^\/?Terminal$/ },
  { key: 'ghostty', name: 'Ghostty', re: /Ghostty\.app|(^|\/)ghostty(\s|$)/ },
  { key: 'cursor', name: 'Cursor', re: /Cursor\.app|Cursor Helper/ },
  { key: 'vscode', name: 'VS Code', re: /Visual Studio Code|Code Helper|(^|\/)code(\s|$)/ },
  { key: 'wezterm', name: 'WezTerm', re: /WezTerm|wezterm-gui/ },
  { key: 'kitty', name: 'kitty', re: /kitty\.app|(^|\/)kitty(\s|$)/ },
  { key: 'alacritty', name: 'Alacritty', re: /Alacritty|(^|\/)alacritty(\s|$)/ },
  { key: 'warp', name: 'Warp', re: /Warp\.app/ },
  { key: 'jetbrains', name: 'JetBrains IDE', re: /JetBrains|IntelliJ|PyCharm|WebStorm|GoLand/ },
  { key: 'desktop', name: 'the Claude desktop app', re: /\/Claude\.app\// },
  { key: 'tmux', name: 'tmux', re: /(^|\/)tmux(:|\s|$)/ },
  { key: 'linux-term', name: 'your terminal', re: /gnome-terminal|konsole|xterm|tilix|terminator|foot(\s|$)/ },
];

// The .app path of the matched process or of an ancestor of the same app (helpers lack it).
function bundleOf(app, p, byPid) {
  for (let i = 0; p && i < 40; i++) {
    const m = app.re.test(p.args) && p.args.match(/^(.*?\.app)\//);
    if (m) return m[1];
    p = byPid.get(p.ppid);
  }
  return '';
}

// Walks up from the process's parent to the first known app.
export function detectApp(pid, procs) {
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  let p = byPid.get(byPid.get(pid)?.ppid);
  for (let i = 0; p && i < 40; i++) {
    const app = APPS.find((a) => a.re.test(p.args));
    if (app) return { ...app, pid: p.pid, bundle: bundleOf(app, p, byPid) };
    p = byPid.get(p.ppid);
  }
  return null;
}

// ---------------------------------------------------------------- AppleScript

const q = (s) => JSON.stringify(String(s));
const devTty = (t) => `/dev/${normTty(t)}`;

export function itermScript(tty) {
  return [
    'tell application "iTerm2"',
    '  repeat with w in windows',
    '    repeat with t in tabs of w',
    '      repeat with s in sessions of t',
    `        if tty of s is ${q(devTty(tty))} then`,
    '          select w',
    '          select t',
    '          select s',
    '          activate',
    '          return "ok"',
    '        end if',
    '      end repeat',
    '    end repeat',
    '  end repeat',
    'end tell',
    'return "missing"',
  ].join('\n');
}

export function terminalScript(tty) {
  return [
    'tell application "Terminal"',
    '  repeat with w in windows',
    '    repeat with t in tabs of w',
    `      if tty of t is ${q(devTty(tty))} then`,
    '        set selected tab of w to t',
    '        set index of w to 1',
    '        set frontmost of w to true',
    '        activate',
    '        return "ok"',
    '      end if',
    '    end repeat',
    '  end repeat',
    'end tell',
    'return "missing"',
  ].join('\n');
}

// Read-only: every tty the app has open, one per line. Only run when the app is already running.
export function ttyListScript(key) {
  if (key === 'iterm') return 'tell application "iTerm2" to get tty of sessions of tabs of windows';
  return 'tell application "Terminal" to get tty of tabs of windows';
}

// ---------------------------------------------------------------- locate and focus

async function cwdsOf(pids, timeout) {
  if (!pids.length) return new Map();
  if (process.platform === 'linux') {
    const out = new Map();
    for (const pid of pids) try { out.set(pid, fs.readlinkSync(`/proc/${pid}/cwd`)); } catch {}
    return out;
  }
  return parseLsof(await run('lsof', ['-a', '-d', 'cwd', '-Fn', '-p', pids.join(',')], timeout));
}

// Every running Claude Code process with its cwd, session id (if known) and tty.
export async function claudeProcesses(cfg = {}) {
  const timeout = cfg.jump?.timeoutMs || 3000;
  const procs = parsePs(await run('ps', ['-A', '-o', 'pid=,ppid=,tty=,etime=,args='], timeout));
  const files = readSessionFiles();
  const claude = procs.filter((p) => isClaudeCmd(p.args) || (files.has(p.pid) && /claude/i.test(p.args)));
  const need = claude.filter((p) => !files.get(p.pid)?.cwd).map((p) => p.pid);
  const cwds = await cwdsOf(need, timeout);
  const list = claude.map((p) => {
    const f = files.get(p.pid) || {};
    return { ...p, cwd: f.cwd || cwds.get(p.pid) || '', sessionId: f.sessionId || '', entrypoint: f.entrypoint || '' };
  });
  return { procs, claude: list };
}

async function tmuxInfo(timeout) {
  const panes = await run('tmux', ['list-panes', '-a', '-F', '#{pane_tty} #{session_name}:#{window_index}.#{pane_index}'], timeout);
  if (panes === null) return null;
  const clients = await run('tmux', ['list-clients', '-F', '#{client_pid} #{client_tty} #{session_name}'], timeout);
  return { panes: parseTmuxPanes(panes), clients: parseTmuxClients(clients) };
}

// Where a view's session runs: { proc, ambiguous, app, tmux }, or null.
export async function locate(view, cfg = {}, found = null) {
  const timeout = cfg.jump?.timeoutMs || 3000;
  const { procs, claude } = found || await claudeProcesses(cfg);
  const pick = pickProcess(view, claude);
  if (!pick) return null;
  const { proc } = pick;
  const loc = { ...pick, app: detectApp(proc.pid, procs), tmux: null, client: null };
  if (proc.entrypoint === 'claude-desktop') loc.app = APPS.find((a) => a.key === 'desktop');
  const terms = cfg.jump?.terminals || [];
  if (proc.tty && terms.includes('tmux')) {
    const t = await tmuxInfo(timeout);
    const target = t?.panes.get(proc.tty);
    if (target) {
      loc.tmux = target;
      const session = target.split(':')[0];
      const client = t.clients.find((c) => c.session === session);
      if (client) loc.client = { ...client, app: detectApp(client.pid, procs) };
    }
  }
  return loc;
}

// A one-line description of where a session runs, for `pixelops jump` and dry runs.
export function describe(loc) {
  if (!loc) return 'no running process found';
  const { proc, app, tmux } = loc;
  const parts = [`pid ${proc.pid}`];
  if (proc.tty) parts.push(proc.tty);
  if (tmux) parts.push(`tmux ${tmux}`);
  parts.push(app ? app.name : proc.tty ? 'unknown terminal' : 'no terminal');
  if (loc.ambiguous) parts.push(`ambiguous: ${loc.count} share this folder`);
  return parts.join(' · ');
}

// Focuses a tty in iTerm2 or Terminal.app. Resolves true when the tab was found.
async function focusApp(app, tty, cfg) {
  const terms = cfg.jump?.terminals || [];
  if (!app || !tty || process.platform !== 'darwin' || !terms.includes(app.key)) return false;
  if (app.key !== 'iterm' && app.key !== 'terminal') return false;
  const script = app.key === 'iterm' ? itermScript(tty) : terminalScript(tty);
  const out = await run('osascript', ['-e', script], cfg.jump?.timeoutMs || 3000);
  return (out || '').trim() === 'ok';
}

async function activate(app, cfg) {
  if (!app || cfg.jump?.activateFallback === false || process.platform !== 'darwin') return;
  const names = { desktop: 'Claude', vscode: 'Visual Studio Code', jetbrains: '' };
  const name = app.bundle || (app.key in names ? names[app.key] : app.name);
  if (name) await run('open', ['-a', name], cfg.jump?.timeoutMs || 3000);
}

async function focusTmux(loc, cfg) {
  const timeout = cfg.jump?.timeoutMs || 3000;
  const t = loc.tmux;
  if (process.env.TMUX) {
    await run('tmux', ['select-window', '-t', t], timeout);
    await run('tmux', ['select-pane', '-t', t], timeout);
    return (await run('tmux', ['switch-client', '-t', t], timeout)) !== null;
  }
  await run('tmux', ['select-window', '-t', t], timeout);
  await run('tmux', ['select-pane', '-t', t], timeout);
  if (!loc.client) return false;
  await run('tmux', ['switch-client', '-c', `/dev/${loc.client.tty}`, '-t', t], timeout);
  if (!(await focusApp(loc.client.app, loc.client.tty, cfg))) await activate(loc.client.app, cfg);
  return true;
}

// Jumps to the session's terminal. Resolves to { ok, message, loc }. Never rejects.
export async function jumpTo(view, cfg = {}, { dryRun = false } = {}) {
  try {
    const name = view.name || 'agent';
    const loc = await locate(view, cfg);
    if (!loc) return { ok: false, message: `${name}: no running Claude Code process in ${view.project || 'its folder'}`, loc };
    const note = loc.ambiguous ? ` (${loc.count} sessions in this folder, picked the newest)` : '';
    if (dryRun) return { ok: true, message: `${name}: ${describe(loc)}`, loc };
    const { proc, app } = loc;
    if (app?.key === 'desktop') {
      await activate(app, cfg);
      return { ok: false, message: `${name} runs in the Claude desktop app; switch to it there${note}`, loc };
    }
    if (!proc.tty) {
      await activate(app, cfg);
      return { ok: false, message: `${name} has no terminal (${app ? app.name : 'IDE or SDK'}); switch to it manually${note}`, loc };
    }
    if (loc.tmux && (cfg.jump?.terminals || []).includes('tmux')) {
      const done = await focusTmux(loc, cfg);
      if (done) return { ok: true, message: `Jumped to ${name} in tmux ${loc.tmux}${note}`, loc };
      return { ok: true, message: `${name} is in tmux ${loc.tmux}; selected it, attach with tmux attach -t ${loc.tmux.split(':')[0]}${note}`, loc };
    }
    if (await focusApp(app, proc.tty, cfg)) return { ok: true, message: `Jumped to ${name} in ${app.name} (${proc.tty})${note}`, loc };
    await activate(app, cfg);
    const where = app ? app.name : 'an unknown terminal';
    return { ok: false, message: `${name} runs in ${where} (${proc.tty}); switch to it manually${note}`, loc };
  } catch (e) {
    return { ok: false, message: `Jump failed: ${e.message}`, loc: null };
  }
}

// ---------------------------------------------------------------- CLI

// Finds an agent by exact name, session id prefix, then name prefix or substring.
export function findAgent(agents, query) {
  const q2 = String(query || '').toLowerCase();
  if (!q2) return null;
  const main = agents.filter((a) => !a.isSub);
  return main.find((a) => a.name.toLowerCase() === q2)
    || main.find((a) => String(a.id).toLowerCase().startsWith(q2))
    || main.find((a) => a.name.toLowerCase().startsWith(q2))
    || main.find((a) => a.name.toLowerCase().includes(q2))
    || null;
}

// `pixelops jump [name-or-id] [--dry-run]`. With no name, lists where every session runs.
export async function runJump(cfg, query, { dryRun = false } = {}) {
  const { Tracker } = await import('./sessions.js');
  const agents = new Tracker(cfg).poll().filter((a) => !a.isSub);
  if (!query) {
    if (!agents.length) return console.log('No active Claude Code sessions.');
    const found = await claudeProcesses(cfg);
    for (const a of agents) {
      const loc = await locate(a, cfg, found);
      console.log(`${a.name.slice(0, 27).padEnd(28)} ${String(a.id).slice(0, 8)}  ${describe(loc)}`);
    }
    return;
  }
  const a = findAgent(agents, query);
  if (!a) {
    console.error(`No session matches "${query}". Run \`pixelops jump\` to list them.`);
    process.exitCode = 1;
    return;
  }
  const r = await jumpTo(a, cfg, { dryRun });
  console.log(r.message);
  if (!r.ok) process.exitCode = 1;
}

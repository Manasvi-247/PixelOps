import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const j = await import('../src/jump.js');

// Shapes taken from a real macOS machine (Cursor terminal + Claude desktop) plus iTerm2 and tmux.
const PS = `
    1     0 ??         10-01:00:00 /sbin/launchd
15918     1 ??          5-00:00:00 /private/var/folders/x/T/AppTranslocation/ABC/d/Cursor.app/Contents/MacOS/Cursor
53557 15918 ??          5-00:00:00 Cursor Helper: terminal pty-host
11361 53557 ttys004        02:00:00 /bin/zsh
11384 11361 ttys004        01:56:59 claude
15000 53557 ttys006        01:30:00 /bin/zsh
15250 15000 ttys006        01:25:03 claude --resume ea8c2afc-8ba6-438e-9bb4-f645d9f67db7
33717     1 ??          7-00:00:00 /Applications/Claude.app/Contents/MacOS/Claude
63905 33717 ??          6-16:00:00 /Applications/Claude.app/Contents/Helpers/disclaimer --pgroup -- /Users/me/Library/Application Support/Claude/claude-code/2.1/claude.app/Contents/MacOS/claude --output-format stream-json
63906 63905 ??          6-16:00:00 /Users/me/Library/Application Support/Claude/claude-code/2.1/claude.app/Contents/MacOS/claude --output-format stream-json
  700     1 ??          3-00:00:00 /Applications/iTerm.app/Contents/MacOS/iTerm2
  701   700 ttys008        00:10:00 /usr/bin/login -fp me
  702   701 ttys008        00:10:00 -zsh
  703   702 ttys008           05:00 node /usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js
  800     1 ??          3-00:00:00 /System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal
  801   800 ttys009        00:10:00 login -pf me
  802   801 ttys009        00:10:00 -zsh
  803   802 ttys009           00:42 claude
13387 64108 ??          5-00:00:00 /bin/zsh -c source /Users/me/.claude/shell-snapshots/snap.sh && claude --help
`;

test('parses ps output and etime', () => {
  const procs = j.parsePs(PS);
  assert.equal(procs.length, 19);
  const c = procs.find((p) => p.pid === 11384);
  assert.deepEqual({ ppid: c.ppid, tty: c.tty, age: c.age, args: c.args }, { ppid: 11361, tty: 'ttys004', age: 7019, args: 'claude' });
  assert.equal(procs.find((p) => p.pid === 1).tty, '');
  assert.equal(j.parseEtime('1-00:00:01'), 86401);
  assert.equal(j.parseEtime('00:42'), 42);
  assert.equal(j.parseEtime('junk'), Infinity);
  assert.equal(j.normTty('/dev/pts/3'), 'pts/3');
  assert.equal(j.normTty('?'), '');
});

test('recognises the claude CLI and not shells that mention it', () => {
  const claude = j.parsePs(PS).filter((p) => j.isClaudeCmd(p.args)).map((p) => p.pid);
  assert.deepEqual(claude, [11384, 15250, 63906, 703, 803]);
  assert.equal(j.isClaudeCmd('node /opt/bin/claude'), true);
  assert.equal(j.isClaudeCmd('node server.js'), false);
});

test('reads session ids from args', () => {
  assert.equal(j.sessionIdFromArgs('claude --resume ea8c2afc-8ba6'), 'ea8c2afc-8ba6');
  assert.equal(j.sessionIdFromArgs('claude -r=abcdef12'), 'abcdef12');
  assert.equal(j.sessionIdFromArgs('claude --session-id 0123456789'), '0123456789');
  assert.equal(j.sessionIdFromArgs('claude'), '');
});

test('parses lsof cwd output', () => {
  const out = 'p11384\nfcwd\nn/Users/me/bounty\np15250\nfcwd\nn/Users/me/bounty/terminal\n';
  assert.deepEqual([...j.parseLsof(out)], [[11384, '/Users/me/bounty'], [15250, '/Users/me/bounty/terminal']]);
  assert.equal(j.parseLsof('').size, 0);
});

test('parses tmux panes and clients', () => {
  const panes = j.parseTmuxPanes('/dev/ttys010 work:1.0\n/dev/pts/4 my session:2.1\n');
  assert.equal(panes.get('ttys010'), 'work:1.0');
  assert.equal(panes.get('pts/4'), 'my session:2.1');
  const clients = j.parseTmuxClients('900 /dev/ttys011 work\n');
  assert.deepEqual(clients, [{ pid: 900, tty: 'ttys011', session: 'work' }]);
});

test('reads ~/.claude/sessions pid files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelops-jump-'));
  fs.writeFileSync(path.join(dir, '11384.json'), JSON.stringify({ pid: 11384, sessionId: 'af35', cwd: '/b', entrypoint: 'cli' }));
  fs.writeFileSync(path.join(dir, '15.json'), '{broken');
  fs.writeFileSync(path.join(dir, '11384.abc.key'), 'secret');
  const m = j.readSessionFiles(dir);
  assert.deepEqual([...m], [[11384, { sessionId: 'af35', cwd: '/b', entrypoint: 'cli' }]]);
  assert.equal(j.readSessionFiles(path.join(dir, 'nope')).size, 0);
});

test('picks the process for a session', () => {
  const procs = [
    { pid: 1, cwd: '/code/api', args: 'claude', age: 500, sessionId: '' },
    { pid: 2, cwd: '/code/api/', args: 'claude', age: 100, sessionId: '' },
    { pid: 3, cwd: '/code/api', args: 'claude --resume 5e55-3333', age: 50, sessionId: '' },
    { pid: 4, cwd: '/code/web', args: 'claude', age: 10, sessionId: 'web-1' },
  ];
  // Exact session id from args or from the pid file.
  assert.equal(j.pickProcess({ id: '5e55-3333', project: '/code/api' }, procs).proc.pid, 3);
  assert.equal(j.pickProcess({ id: 'web-1', project: '/elsewhere' }, procs).proc.pid, 4);
  // By cwd: skip the one known to run another session, take the newest, flag it.
  const p = j.pickProcess({ id: 'other', project: '/code/api' }, procs);
  assert.equal(p.proc.pid, 2);
  assert.equal(p.ambiguous, true);
  assert.equal(p.count, 3);
  // A single cwd match is not ambiguous.
  const one = j.pickProcess({ id: 'x', project: '/code/web' }, procs.slice(3).map((q) => ({ ...q, sessionId: '' })));
  assert.deepEqual([one.proc.pid, one.ambiguous], [4, false]);
  assert.equal(j.pickProcess({ id: 'x', project: '/none' }, procs), null);
});

test('detects the app from the parent chain', () => {
  const procs = j.parsePs(PS);
  const cursor = j.detectApp(11384, procs);
  assert.equal(cursor.key, 'cursor');
  assert.equal(cursor.bundle, '/private/var/folders/x/T/AppTranslocation/ABC/d/Cursor.app');
  assert.equal(j.detectApp(703, procs).key, 'iterm');
  assert.equal(j.detectApp(803, procs).key, 'terminal');
  assert.equal(j.detectApp(63906, procs).key, 'desktop');
  assert.equal(j.detectApp(999, procs), null);
});

test('builds AppleScript that matches the tty', () => {
  const it = j.itermScript('ttys008');
  assert.match(it, /tell application "iTerm2"/);
  assert.match(it, /if tty of s is "\/dev\/ttys008" then/);
  assert.match(it, /select s/);
  const te = j.terminalScript('/dev/ttys009');
  assert.match(te, /tell application "Terminal"/);
  assert.match(te, /if tty of t is "\/dev\/ttys009" then/);
  assert.match(te, /set selected tab of w to t/);
  assert.match(te, /return "missing"/);
  assert.match(j.ttyListScript('iterm'), /tty of sessions/);
});

test('describes a location', () => {
  const loc = { proc: { pid: 5, tty: 'ttys004' }, app: { name: 'Cursor' }, tmux: null, ambiguous: true, count: 2 };
  assert.equal(j.describe(loc), 'pid 5 · ttys004 · Cursor · ambiguous: 2 share this folder');
  assert.equal(j.describe({ proc: { pid: 6, tty: '' }, app: null }), 'pid 6 · no terminal');
  assert.equal(j.describe(null), 'no running process found');
});

test('finds an agent by name or session id prefix', () => {
  const agents = [
    { name: 'api-server', id: 'aaaa1111', isSub: false },
    { name: 'web dashboard', id: 'bbbb2222', isSub: false },
    { name: 'api-server helper', id: 'cccc', isSub: true },
  ];
  assert.equal(j.findAgent(agents, 'API-server').id, 'aaaa1111');
  assert.equal(j.findAgent(agents, 'bbbb').name, 'web dashboard');
  assert.equal(j.findAgent(agents, 'web').id, 'bbbb2222');
  assert.equal(j.findAgent(agents, 'dash').id, 'bbbb2222');
  assert.equal(j.findAgent(agents, 'helper'), null);
  assert.equal(j.findAgent(agents, ''), null);
});

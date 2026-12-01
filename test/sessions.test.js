import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelops-'));
process.env.PIXELOPS_DATA_DIR = path.join(tmp, 'data');
const { Tracker } = await import('../src/sessions.js');
const { DEFAULTS, merge } = await import('../src/config.js');

const cfg = merge(DEFAULTS, { dir: path.join(tmp, 'projects'), scanMs: 0 });
const proj = path.join(cfg.dir, '-code-api');
fs.mkdirSync(proj, { recursive: true });
const file = path.join(proj, 'sess-1.jsonl');
const now = new Date().toISOString();
const write = (...entries) => fs.appendFileSync(file, entries.map((e) => JSON.stringify({ timestamp: now, cwd: '/code/api', ...e }) + '\n').join(''));
const toolUse = (id, name, input) => ({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content: is_error ? 'Exit code 1' : 'ok' }] } });
const state = (t) => t.poll().find((a) => a.id === 'sess-1');

test('a prompt means thinking', () => {
  write({ type: 'user', message: { content: 'fix the login bug' } });
  assert.equal(state(new Tracker(cfg)).state, 'thinking');
});

test('an open Edit means typing, with the file name as detail', () => {
  write(toolUse('t1', 'Edit', { file_path: '/code/api/auth.ts' }));
  const a = state(new Tracker(cfg));
  assert.equal(a.state, 'typing');
  assert.equal(a.detail, 'auth.ts');
  assert.deepEqual(a.files, ['/code/api/auth.ts']);
});

test('a stalled tool call becomes needs approval, but Bash is exempt', () => {
  const past = new Date(Date.now() - 60000);
  fs.utimesSync(file, past, past);
  assert.equal(state(new Tracker(cfg)).state, 'approval');
  write(result('t1'), toolUse('t2', 'Bash', { command: 'npm test', description: 'Run tests' }));
  fs.utimesSync(file, past, past);
  const a = state(new Tracker(cfg));
  assert.equal(a.state, 'running');
  assert.equal(a.detail, 'Run tests');
});

test('repeated failures set the mood', () => {
  write(result('t2', true), toolUse('t3', 'Bash', {}), result('t3', true), toolUse('t4', 'Bash', {}), result('t4', true));
  assert.equal(state(new Tracker(cfg)).mood, 'sweat');
});

test('an ended turn means done, and the ai title names the agent', () => {
  write({ type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Fixed.' }] } }, { type: 'ai-title', aiTitle: 'Fix login bug' });
  const a = state(new Tracker(cfg));
  assert.equal(a.state, 'done');
  assert.equal(a.name, 'Fix login bug');
});

test('two sessions editing the same file are flagged', () => {
  const other = path.join(proj, 'sess-2.jsonl');
  fs.writeFileSync(other, JSON.stringify({ timestamp: now, cwd: '/code/web', ...toolUse('x1', 'Write', { file_path: '/code/api/auth.ts' }) }) + '\n');
  const a = state(new Tracker(cfg));
  assert.equal(a.conflicts.length, 1);
  assert.equal(a.conflicts[0].file, '/code/api/auth.ts');
});

test('hook approval events override the heuristic', () => {
  fs.mkdirSync(process.env.PIXELOPS_DATA_DIR, { recursive: true });
  const f3 = path.join(proj, 'sess-3.jsonl');
  fs.writeFileSync(f3, JSON.stringify({ timestamp: now, ...toolUse('b1', 'Bash', { command: 'rm -rf build' }) }) + '\n');
  fs.writeFileSync(path.join(process.env.PIXELOPS_DATA_DIR, 'events.jsonl'), JSON.stringify({ ts: Date.now() + 1000, event: 'approval', session: 'sess-3' }) + '\n');
  const a = new Tracker(cfg).poll().find((x) => x.id === 'sess-3');
  assert.equal(a.state, 'approval');
});

test('a tool result that merely mentions an interruption is a normal result', () => {
  write(toolUse('r1', 'Read', { file_path: '/code/api/sessions.js' }));
  write({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'r1', content: 'if (/interrupted by user/.test(text)) {' }] } });
  assert.equal(state(new Tracker(cfg)).state, 'thinking');
});

test('a subagent that is still thinking stays visible after the done-linger', () => {
  const sdir = path.join(proj, 'sess-1', 'subagents');
  fs.mkdirSync(sdir, { recursive: true });
  const sf = path.join(sdir, 'agent-x.jsonl');
  fs.writeFileSync(sf, JSON.stringify({ timestamp: now, type: 'user', message: { content: 'go' } }) + '\n');
  const past = new Date(Date.now() - 120000);
  fs.utimesSync(sf, past, past);
  const sub = new Tracker(cfg).poll().find((a) => a.id === 'agent-x');
  assert.equal(sub?.state, 'thinking');
});

test('an agent keeps its project (and look) when it cds elsewhere', () => {
  const f = path.join(proj, 'sess-cd.jsonl');
  const line = (cwd, e) => JSON.stringify({ timestamp: now, cwd, ...e }) + '\n';
  fs.writeFileSync(f, line('/code/shop', { type: 'user', message: { content: 'start' } }));
  fs.appendFileSync(f, line('/code/shop/api', toolUse('c1', 'Bash', { command: 'cd api && ls' })));
  const a = new Tracker(cfg).poll().find((x) => x.id === 'sess-cd');
  assert.equal(a.projectKey, '/code/shop');
  assert.equal(a.project, '/code/shop/api');
});

test('agents that share a project get different default looks, and their own saved look wins', async () => {
  const { makeLookFor } = await import('../src/app.js');
  const twinA = { id: 'a1', projectKey: '/code/shop', project: '/code/shop', twin: 0, isSub: false };
  const twinB = { id: 'b2', projectKey: '/code/shop', project: '/code/shop', twin: 1, isSub: false };
  const plain = makeLookFor({ ...cfg, seasonal: false, looks: {} });
  assert.notDeepEqual(plain(twinA), plain(twinB));
  const mine = { hair: 'afro', hairColor: 'pink', skin: 'tan', eyes: 'blue', outfit: 'suit', outfitColor: 'mint', accessory: 'bow', buddy: 'cat' };
  const saved = makeLookFor({ ...cfg, seasonal: false, looks: { 'agent:b2': mine } });
  assert.equal(saved(twinB).outfit, 'suit');
  assert.notEqual(saved(twinA).hair === 'afro' && saved(twinA).outfit === 'suit', true);
  const sub = { id: 'agent-x', parentId: 'b2', projectKey: '/code/shop', project: '/code/shop', twin: 1, isSub: true };
  assert.equal(saved(sub).outfit, 'suit');
});

test('a conversation continued in a new transcript file shows once', () => {
  const oldF = path.join(proj, 'old-sess.jsonl');
  const newF = path.join(proj, 'new-sess.jsonl');
  fs.writeFileSync(oldF, JSON.stringify({ timestamp: now, cwd: '/code/api', sessionId: 'old-sess', type: 'user', message: { content: 'hi' } }) + '\n');
  fs.writeFileSync(newF, JSON.stringify({ timestamp: now, cwd: '/code/api', sessionId: 'old-sess', type: 'user', message: { content: 'go on' } }) + '\n');
  const ids = new Tracker(cfg).poll().map((a) => a.id);
  assert.ok(ids.includes('new-sess'));
  assert.ok(!ids.includes('old-sess'));
  fs.rmSync(oldF); fs.rmSync(newF);
});

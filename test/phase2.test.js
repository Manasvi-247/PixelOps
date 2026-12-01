import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelops-p2-'));
process.env.PIXELOPS_DATA_DIR = path.join(tmp, 'data');
const { Tracker, contextLimit, historyBuckets } = await import('../src/sessions.js');
const { DEFAULTS, merge } = await import('../src/config.js');
const { formatLine } = await import('../src/line.js');
const { meterText, tokens } = await import('../src/render.js');

const cfg = merge(DEFAULTS, { dir: path.join(tmp, 'projects'), scanMs: 0 });
const proj = path.join(cfg.dir, '-code-api');
fs.mkdirSync(proj, { recursive: true });

let n = 0;
function session(name, entries) {
  const file = path.join(proj, `${name}.jsonl`);
  fs.writeFileSync(file, entries.map((e) => JSON.stringify({ timestamp: new Date().toISOString(), cwd: '/code/api', ...e }) + '\n').join(''));
  return new Tracker(cfg).poll().find((a) => a.id === name);
}
const usage = (id, model, u, extra = {}) => ({ type: 'assistant', message: { id, model, stop_reason: 'tool_use', usage: u, content: [{ type: 'text', text: 'hi' }], ...extra } });
const call = (name, input) => ({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `c${++n}`, name, input }] } });
const result = (is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `c${n}`, is_error, content: is_error ? 'Exit code 1' : 'ok' }] } });

// ---------------------------------------------------------------- context and tokens

test('context use is input + cache creation + cache read of the latest message', () => {
  const a = session('ctx-1', [
    { type: 'user', message: { content: 'go' }, timestamp: new Date(Date.now() - 3600000).toISOString() },
    usage('m1', 'claude-opus-4', { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 20000, output_tokens: 300 }),
    usage('m2', 'claude-opus-4', { input_tokens: 5, cache_creation_input_tokens: 500, cache_read_input_tokens: 99495, output_tokens: 200 }),
  ]);
  assert.equal(a.ctxUsed, 100000);
  assert.equal(a.ctxLimit, 200000);
  assert.equal(a.ctxPct, 50);
  assert.equal(a.model, 'claude-opus-4');
  assert.equal(a.outTokens, 500);
  assert.ok(a.runMs >= 3600000 - 5000, 'running time starts at the earliest timestamp');
});

test('repeated lines of one message count output tokens once, synthetic messages are ignored', () => {
  const u = { input_tokens: 1, cache_read_input_tokens: 999, output_tokens: 40 };
  const a = session('ctx-2', [
    usage('m1', 'claude-x', u), usage('m1', 'claude-x', u), usage('m1', 'claude-x', { ...u, output_tokens: 60 }),
    usage('s1', '<synthetic>', { input_tokens: 0, output_tokens: 0 }),
  ]);
  assert.equal(a.outTokens, 60);
  assert.equal(a.ctxUsed, 1000);
});

test('the context limit is 1M for [1m] models, big usage, or a per-model override', () => {
  assert.equal(contextLimit('claude-opus-4', 1000, cfg), 200000);
  assert.equal(contextLimit('claude-opus-4[1m]', 1000, cfg), 1000000);
  assert.equal(contextLimit('claude-opus-4', 250000, cfg), 1000000);
  assert.equal(contextLimit('claude-sonnet-9', 1000, { ...cfg, contextLimits: { sonnet: 400000 } }), 400000);
  assert.equal(contextLimit('', 0, { ...cfg, contextLimit: 100000 }), 100000);
});

test('meter and token formatting', () => {
  assert.equal(meterText(62), 'ctx ▰▰▰▱▱ 62%');
  assert.equal(meterText(5), 'ctx ▱▱▱▱▱  5%');
  assert.equal(meterText(100).length, meterText(62).length);
  assert.equal(tokens(950), '950');
  assert.equal(tokens(12345), '12k');
  assert.equal(tokens(1000000), '1M');
});

// ---------------------------------------------------------------- loops

test('the same call repeated loopRepeatAfter times in a row is a loop', () => {
  const same = () => [call('Read', { file_path: '/code/api/a.ts' }), result()];
  const four = session('loop-1', [].concat(...Array.from({ length: 4 }, same)));
  assert.equal(four.looping, false);
  const five = session('loop-1', [].concat(...Array.from({ length: 5 }, same)));
  assert.equal(five.looping, true);
  assert.equal(five.mood, 'dizzy');
  assert.equal(five.loopCount, 5);
  assert.match(five.loopWhat, /^Read: a\.ts/);
});

test('a different call or a new prompt breaks the loop', () => {
  const same = () => [call('Grep', { pattern: 'x' }), result()];
  const broken = session('loop-2', [...[].concat(...Array.from({ length: 3 }, same)), call('Edit', { file_path: '/a' }), result(), ...[].concat(...Array.from({ length: 3 }, same))]);
  assert.equal(broken.looping, false);
  const prompted = session('loop-3', [...[].concat(...Array.from({ length: 5 }, same)), { type: 'user', message: { content: 'stop that' } }]);
  assert.equal(prompted.looping, false);
});

test('the same failing Bash command loops sooner, even with a new description', () => {
  const fail = (i) => [call('Bash', { command: 'npm test', description: `try ${i}` }), result(true)];
  const a = session('loop-4', [].concat(fail(1), fail(2), fail(3)));
  assert.equal(a.looping, true);
  const ok = (i) => [call('Bash', { command: 'npm test', description: `try ${i}` }), result(false)];
  assert.equal(session('loop-5', [].concat(ok(1), ok(2), ok(3))).looping, false);
});

test('exempt tools never loop', () => {
  const poll = () => [call('BashOutput', { bash_id: 'b1' }), result()];
  assert.equal(session('loop-6', [].concat(...Array.from({ length: 8 }, poll))).looping, false);
});

// ---------------------------------------------------------------- history

test('history buckets pick the dominant state per time slice', () => {
  const now = 600000;
  const hist = [{ state: 'typing', at: 100000 }, { state: 'running', at: 340000 }, { state: 'done', at: 590000 }];
  const b = historyBuckets(hist, now, 600000, 6);
  assert.deepEqual(b, [null, 'typing', 'typing', 'running', 'running', 'running']);
});

test('the tracker records state changes per session', () => {
  const t = new Tracker(cfg);
  const file = path.join(proj, 'hist-1.jsonl');
  fs.writeFileSync(file, JSON.stringify({ timestamp: new Date().toISOString(), type: 'user', message: { content: 'go' } }) + '\n');
  assert.deepEqual(t.poll().find((a) => a.id === 'hist-1').history.map((h) => h.state), ['thinking']);
  fs.appendFileSync(file, JSON.stringify({ timestamp: new Date().toISOString(), ...call('Edit', { file_path: '/x' }) }) + '\n');
  assert.deepEqual(t.poll().find((a) => a.id === 'hist-1').history.map((h) => h.state), ['thinking', 'typing']);
});

// ---------------------------------------------------------------- status line

const fake = (state, extra = {}) => ({ isSub: false, state, needsYou: state === 'approval' || state === 'asking', ...extra });
const agents = [fake('typing'), fake('running'), fake('thinking', { looping: true }), fake('approval'), fake('done'), fake('done'), fake('sleeping'), { ...fake('typing'), isSub: true }];

test('--line counts main sessions', () => {
  assert.equal(formatLine(agents, 'plain'), '◉ 3 working · ! 1 needs you · ↻ 1 looping · ♥ 2 done');
  assert.equal(formatLine([fake('done')], 'plain'), '◉ 0 working · ! 0 need you · ♥ 1 done');
});

test('--line colour modes', () => {
  const tmuxLine = formatLine(agents, 'tmux');
  assert.match(tmuxLine, /#\[fg=#[0-9a-f]{6}\]◉ 3 working#\[default\]/);
  assert.ok(!tmuxLine.includes('\x1b'));
  const ansi = formatLine(agents, 'ansi');
  assert.match(ansi, /\x1b\[38;2;\d+;\d+;\d+m◉ 3 working/);
  assert.equal(ansi.replace(/\x1b\[[0-9;]*m/g, ''), formatLine(agents, 'plain'));
});

test('pixelops --line runs a single poll and exits', () => {
  const bin = new URL('../bin/pixelops.js', import.meta.url).pathname;
  const env = { ...process.env, PIXELOPS_CONFIG_DIR: path.join(tmp, 'cfg'), PIXELOPS_DATA_DIR: path.join(tmp, 'data') };
  const out = execFileSync(process.execPath, [bin, '--line', '--plain', '--dir', path.join(tmp, 'empty')], { env, encoding: 'utf8' });
  assert.equal(out, '◉ 0 working · ! 0 need you · ♥ 0 done\n');
  const out2 = execFileSync(process.execPath, [bin, 'line', '--tmux', '--dir', path.join(tmp, 'empty')], { env, encoding: 'utf8' });
  assert.ok(out2.includes('#[fg='));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Never touch the real ~/.config/pixelops: point the config at a temp folder first.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelops-settings-'));
process.env.PIXELOPS_CONFIG_DIR = path.join(tmp, 'config');
process.env.PIXELOPS_DATA_DIR = path.join(tmp, 'data');
const { DEFAULTS, CONFIG_PATH, saveRaw } = await import('../src/config.js');
const S = await import('../src/settings.js');

assert.ok(CONFIG_PATH.startsWith(tmp), 'config must live in the temp dir');

const write = (obj) => saveRaw(obj);
const read = () => JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const reset = () => fs.rmSync(CONFIG_PATH, { force: true });
const quiet = () => {
  const out = { log: [], error: [] };
  return { out, log: { log: (m) => out.log.push(m), error: (m) => out.error.push(m) } };
};
const config = (...argv) => {
  const { out, log } = quiet();
  const code = S.runConfig(argv, { log });
  return { code, ...out };
};

// ---------------------------------------------------------------- schema

test('every DEFAULTS key except dir and looks has a schema entry', () => {
  const keys = new Set(S.SCHEMA.map((e) => e.key));
  for (const [k, v] of Object.entries(DEFAULTS)) {
    if (k === 'dir' || k === 'looks') continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) {
      for (const kk of Object.keys(v)) assert.ok(keys.has(`${k}.${kk}`), `missing schema for ${k}.${kk}`);
    } else assert.ok(keys.has(k), `missing schema for ${k}`);
  }
});

test('schema entries are well formed and every default is valid', () => {
  for (const e of S.SCHEMA) {
    assert.ok(e.label && e.help && S.GROUPS.includes(e.group), e.key);
    assert.ok(['bool', 'int', 'enum', 'list', 'map', 'file'].includes(e.type), e.key);
    if (e.type === 'int') assert.ok(e.min <= e.max && e.step > 0, e.key);
    if (e.type === 'enum') assert.ok(e.options.length > 1, e.key);
    assert.doesNotThrow(() => S.checkValue(e, S.getPath(DEFAULTS, e.key)), e.key);
  }
  assert.deepEqual(S.SCHEMA.find((e) => e.key === 'soundNames.done').options, S.SOUNDS);
});

test('keys added to DEFAULTS later still show up instead of crashing', () => {
  const extra = { ...DEFAULTS, mood: 'cozy', confetti: true, jump: { ...DEFAULTS.jump, app: 'iterm' }, gizmo: { w: 1 } };
  const entries = S.allEntries(extra);
  const by = Object.fromEntries(entries.map((e) => [e.key, e]));
  assert.equal(by.mood.type, 'file');
  assert.equal(by.confetti.type, 'bool');
  assert.equal(by['jump.enabled'].type, 'bool');
  assert.equal(by['jump.app'].type, 'file');
  assert.equal(by['gizmo.w'].group, 'Other');
  assert.equal(entries[entries.length - 1].group, 'Other');
});

// ---------------------------------------------------------------- parsing

test('parseValue understands booleans, numbers, enums and lists', () => {
  const e = (k) => S.findEntry(k);
  assert.equal(S.parseValue(e('sound.done'), 'on'), true);
  assert.equal(S.parseValue(e('sound.done'), 'FALSE'), false);
  assert.equal(S.parseValue(e('approvalWaitSec'), '10'), 10);
  assert.equal(S.parseValue(e('contextLimit'), '300_000'), 300000);
  assert.equal(S.parseValue(e('soundNames.loop'), 'frog'), 'Frog');
  assert.equal(S.parseValue(e('view'), 'List'), 'list');
  assert.deepEqual(S.parseValue(e('loopExemptTools'), 'BashOutput, Read'), ['BashOutput', 'Read']);
  assert.deepEqual(S.parseValue(e('loopExemptTools'), '["A","B"]'), ['A', 'B']);
  assert.deepEqual(S.parseValue(e('loopExemptTools'), '[]'), []);
  assert.deepEqual(S.parseValue(e('contextLimits'), '{"claude-x": 500000}'), { 'claude-x': 500000 });
});

test('parseValue rejects bad values with friendly errors', () => {
  const e = (k) => S.findEntry(k);
  assert.throws(() => S.parseValue(e('approvalWaitSec'), '500'), /between 1 and 120/);
  assert.throws(() => S.parseValue(e('approvalWaitSec'), '2.5'), /whole number/);
  assert.throws(() => S.parseValue(e('fps'), 'fast'), /whole number/);
  assert.throws(() => S.parseValue(e('sound.done'), 'maybe'), /true or false/);
  assert.throws(() => S.parseValue(e('soundNames.done'), 'Bell'), /one of: Basso/);
  assert.throws(() => S.parseValue(e('contextLimits'), '{"x": -1}'), /window sizes/);
  assert.throws(() => S.parseValue(e('contextLimits'), '{oops'), /invalid JSON/);
});

// ---------------------------------------------------------------- pixelops config

test('config set / get / reset write only what differs from the defaults', () => {
  reset();
  write({ looks: { '/code/api': { hair: 'bun' } }, mystery: 1 });
  assert.equal(config('set', 'approvalWaitSec', '10').code, 0);
  assert.equal(config('set', 'sound.done', 'true').code, 0);
  assert.equal(config('set', 'sound.loop', 'true').code, 0); // the default: not written
  assert.deepEqual(read(), { looks: { '/code/api': { hair: 'bun' } }, mystery: 1, approvalWaitSec: 10, sound: { done: true } });
  assert.deepEqual(config('get', 'approvalWaitSec').log, ['10']);
  assert.deepEqual(config('get', 'soundNames.loop').log, ['Basso']);

  const bad = config('set', 'approvalWaitSec', '0');
  assert.equal(bad.code, 1);
  assert.match(bad.error[0], /between 1 and 120/);
  const unknown = config('set', 'approvalwait', '3');
  assert.equal(unknown.code, 1);
  assert.match(unknown.error[0], /Did you mean approvalWaitSec/);
  assert.equal(read().approvalWaitSec, 10);

  assert.equal(config('reset', 'sound.done').code, 0);
  assert.equal(read().sound, undefined, 'empty parent objects are removed');
  assert.match(config('reset', 'fps').log[0], /already uses the default/);
  assert.deepEqual(read().looks, { '/code/api': { hair: 'bun' } });
  assert.equal(read().mystery, 1);
});

test('config listing marks changed values and hides looks', () => {
  reset();
  write({ approvalWaitSec: 10, looks: { a: {}, b: {} } });
  const { code, log } = config();
  assert.equal(code, 0);
  const text = log.join('\n');
  assert.match(text, /approvalWaitSec\s+10\s+\(default 6\)/);
  assert.match(text, /sleepAfterMin\s+10\n/);
  assert.match(text, /2 saved looks/);
  assert.doesNotMatch(text, /hair/);
  const json = JSON.parse(config('--json').log[0]);
  assert.equal(json.approvalWaitSec, 10);
  assert.equal(json.fps, DEFAULTS.fps);
});

test('config commands refuse to touch a broken file', () => {
  fs.writeFileSync(CONFIG_PATH, '{ "fps": 3,, }');
  const r = config('set', 'fps', '4');
  assert.equal(r.code, 1);
  assert.match(r.error[0], /config.json has an error/);
  assert.equal(fs.readFileSync(CONFIG_PATH, 'utf8'), '{ "fps": 3,, }');
});

// ---------------------------------------------------------------- the modal's editor

test('saving from the editor keeps looks and unknown keys and writes only changes', () => {
  reset();
  const raw = { looks: { '/x': { hair: 'bob' } }, futureKey: { a: 1 }, sleepAfterMin: 10, fps: 12 };
  write(raw);
  const ed = S.openEditor(raw);
  const go = (key) => { ed.sel = ed.entries.findIndex((e) => e.key === key); };
  go('approvalWaitSec'); S.editorKey(ed, '\x1b[C'); S.editorKey(ed, '\x1b[C');
  go('sound.done'); S.editorKey(ed, '\r');
  go('fps'); S.editorKey(ed, 'x'); // back to the default: removed from the file
  go('view'); for (let i = 0; i < 3; i++) S.editorKey(ed, '\x1b[C'); // room, map, list: cycled back, not dirty
  assert.deepEqual([...ed.dirty].sort(), ['approvalWaitSec', 'fps', 'sound.done']);
  saveRaw(S.applyEdits(S.readRawStrict(), S.editedValues(ed)));
  assert.deepEqual(read(), { looks: { '/x': { hair: 'bob' } }, futureKey: { a: 1 }, sleepAfterMin: 10, approvalWaitSec: 8, sound: { done: true } });
});

test('editor steps stay in range, cycles enums and asks before discarding', () => {
  const ed = S.openEditor({ approvalWaitSec: 120 });
  ed.sel = ed.entries.findIndex((e) => e.key === 'approvalWaitSec');
  S.editorKey(ed, '\x1b[C');
  assert.equal(ed.draft.approvalWaitSec, 120);
  S.editorKey(ed, '\x1b[D');
  assert.equal(ed.draft.approvalWaitSec, 119);
  ed.sel = ed.entries.findIndex((e) => e.key === 'soundNames.done');
  assert.deepEqual(S.editorKey(ed, '\x1b[C'), { preview: 'Hero' });
  ed.sel = ed.entries.findIndex((e) => e.key === 'loopExemptTools');
  assert.match(S.editorKey(ed, '\x1b[C').flash, /edited in the file/);
  assert.equal(S.editorKey(ed, '\x1b'), null);
  assert.match(ed.msg, /Unsaved changes/);
  assert.equal(S.editorKey(ed, '\x1b'), 'close');
  assert.equal(S.editorKey(S.openEditor({}), '\x1b'), 'close');
  assert.equal(S.editorKey(ed, 's'), 'save');
});

// ---------------------------------------------------------------- live reload

test('reload picks up changes and keeps the old config on invalid JSON', async () => {
  reset();
  write({ fps: 10 });
  const events = [];
  const w = S.watchConfig((ev) => events.push(ev), { interval: 60000 });
  let cfg = S.configFrom(S.readRawStrict(), { leaveAfterMin: 5 });
  const apply = (ev) => { if (!ev.error) cfg = S.configFrom(ev.raw, { leaveAfterMin: 5 }); };
  try {
    write({ fps: 12, leaveAfterMin: 99 });
    w.check();
    assert.equal(events.length, 1);
    apply(events[0]);
    assert.equal(cfg.fps, 12);
    assert.equal(cfg.leaveAfterMin, 5, 'CLI overrides stay on top');

    fs.writeFileSync(CONFIG_PATH, '{ "fps": 3, ');
    w.check();
    assert.equal(events.length, 2);
    assert.match(events[1].error, /JSON/);
    apply(events[1]);
    assert.equal(cfg.fps, 12, 'old config kept');

    w.check();
    assert.equal(events.length, 2, 'no repeat event for unchanged content');
    write({ fps: 0 });
    w.sync(); // our own save: no event
    w.check();
    assert.equal(events.length, 2);
    assert.equal(S.configFrom(S.readRawStrict()).fps, DEFAULTS.fps, 'invalid values fall back to defaults');
  } finally {
    w.close();
  }
});

test('the editor command prefers $VISUAL/$EDITOR, then the OS opener', () => {
  assert.deepEqual(S.editorCommand({ EDITOR: 'code -w' }, 'darwin'), { cmd: 'code', args: ['-w'], gui: true });
  assert.equal(S.editorCommand({ VISUAL: 'vim', EDITOR: 'code' }, 'darwin').gui, false);
  assert.deepEqual(S.editorCommand({ PATH: '' }, 'darwin'), { cmd: 'open', args: ['-t'], gui: true });
  assert.equal(S.editorCommand({ PATH: '' }, 'linux').cmd, 'xdg-open');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  SLOTS, UNLOCKS, CODE_TABLES, CODE_VERSION, defaultLook, resolveLook, encodeLook, decodeLook,
  findCode, lockedItems, seasonalAccessory,
} from '../src/looks.js';
import { DEFAULTS } from '../src/config.js';
import { Canvas, drawAgent, TILE_W, TILE_H } from '../src/sprites.js';

const base = defaultLook('test');
const at = (s) => new Date(`${s}T12:00:00`);
const seasonal = { ...DEFAULTS, looks: {} };

// ---------------------------------------------------------------- share codes

test('every option of every slot survives a code round-trip', () => {
  for (const slot of SLOTS) {
    for (const value of slot.options) {
      const look = { ...base, [slot.key]: value };
      const code = encodeLook(look);
      assert.match(code, /^px1-[0-9a-z]{9}$/);
      assert.deepEqual(decodeLook(code), look, `${slot.key}=${value}`);
    }
  }
});

test('the latest code table lists every current option, so nothing is unshareable', () => {
  const table = CODE_TABLES[CODE_VERSION];
  for (const slot of SLOTS) for (const o of slot.options) assert.ok(table[slot.key].includes(o), `${slot.key}:${o} missing from code table`);
});

test('codes are case-insensitive and can be found inside pasted text', () => {
  const look = { ...base, accessory: 'santahat', outfit: 'santa' };
  const code = encodeLook(look);
  assert.deepEqual(decodeLook(`  ${code.toUpperCase()}\n`), look);
  assert.equal(findCode(`try my look: ${code} :)`), code);
  assert.equal(findCode('nothing here'), null);
});

test('invalid codes give a friendly error', () => {
  const good = encodeLook(base);
  const typo = good.slice(0, -1) + (good.endsWith('0') ? '1' : '0');
  const cases = [
    ['', /not a look code/],
    ['hello', /not a look code/],
    ['px1-', /not a look code/],
    ['px1-abc!', /not a look code/],
    ['px99-000000000', /newer than this PixelOps/],
    ['px1-0000', /wrong length/],
    [good + '0', /wrong length/],
    [typo, /typo/],
    ['px1-z00000000', /typo|unknown/],
  ];
  for (const [code, re] of cases) assert.throws(() => decodeLook(code), re, code);
  // A correct checksum over an out-of-range index is still rejected.
  const digits = [35, 0, 0, 0, 0, 0, 0, 0];
  const sum = digits.reduce((s, d, i) => s + (i + 1) * d, 0) % 36;
  assert.throws(() => decodeLook(`px1-${digits.map((d) => d.toString(36)).join('')}${sum.toString(36)}`), /unknown hair/);
});

test('locked items in a code can be decoded but are reported as locked', () => {
  const look = decodeLook(encodeLook({ ...base, accessory: 'halo', buddy: 'frog' }));
  assert.equal(look.accessory, 'halo');
  assert.deepEqual(lockedItems(look, 0).map((l) => l.value).sort(), ['frog', 'halo']);
  assert.deepEqual(lockedItems(look, UNLOCKS['accessory:halo']), []);
});

// ---------------------------------------------------------------- default looks

test('default looks only use classic options, so they stay stable across updates', () => {
  for (let i = 0; i < 300; i++) {
    const look = defaultLook(`/code/p${i}`);
    for (const slot of SLOTS) assert.ok(slot.options.indexOf(look[slot.key]) < slot.classic, `${slot.key}=${look[slot.key]}`);
  }
  // Known values from v0.2.1.
  assert.deepEqual(defaultLook('/a/b'), { hair: 'bun', hairColor: 'black', skin: 'light', eyes: 'brown', outfit: 'hoodie', outfitColor: 'mint', accessory: 'beanie', buddy: 'mug' });
});

test('the random button can pick new items but never seasonal outfits or locked items', () => {
  for (let i = 0; i < 300; i++) {
    const look = defaultLook(`r${i}`, true);
    assert.ok(!['santa', 'pumpkin', 'raincoat'].includes(look.outfit));
    assert.deepEqual(lockedItems(look, 0), []);
  }
});

// ---------------------------------------------------------------- seasons

test('seasonal accessories follow the date', () => {
  const acc = (d, seed = 'x') => seasonalAccessory(seasonal, seed, at(d));
  assert.ok(['santahat', 'antlers'].includes(acc('2026-12-01')));
  assert.ok(['santahat', 'antlers'].includes(acc('2026-12-24')));
  assert.equal(acc('2026-12-31'), 'partyhat');
  assert.equal(acc('2027-01-01'), 'partyhat');
  assert.equal(acc('2027-01-02'), null);
  assert.equal(acc('2026-10-31'), 'witchhat');
  assert.equal(acc('2026-10-23'), null);
  assert.equal(acc('2026-04-05'), 'bunnyears');
  assert.equal(acc('2026-07-14'), null);
  // Both christmas options show up across projects, and each project is stable.
  const picks = new Set(Array.from({ length: 40 }, (_, i) => acc('2026-12-10', `p${i}`)));
  assert.deepEqual([...picks].sort(), ['antlers', 'santahat']);
  assert.equal(acc('2026-12-10', 'p1'), acc('2026-12-20', 'p1'));
});

test('seasonal accessories can be turned off or customised, and skip saved looks', () => {
  assert.equal(seasonalAccessory({ ...seasonal, seasonal: false }, 'x', at('2026-12-10')), null);
  const custom = { ...seasonal, seasons: [{ from: '07-01', to: '07-31', accessories: ['sunglasses', 'nope'] }] };
  assert.equal(seasonalAccessory(custom, 'x', at('2026-07-14')), 'sunglasses');
  assert.equal(seasonalAccessory({ ...seasonal, seasons: [{ from: '07-01' }] }, 'x', at('2026-07-14')), null);
  const saved = { ...seasonal, looks: { '/code/a': { ...base, accessory: 'glasses' } } };
  assert.equal(resolveLook(saved, '/code/a', at('2026-12-10')).accessory, 'glasses');
  assert.ok(['santahat', 'antlers'].includes(resolveLook(saved, '/code/b', at('2026-12-10')).accessory));
  assert.equal(resolveLook(saved, '/code/b', at('2026-07-10')).accessory, defaultLook('/code/b').accessory);
});

// ---------------------------------------------------------------- sprites

test('every wardrobe item draws without errors and changes the sprite', () => {
  const plain = { ...base, hair: 'buzz', accessory: 'none', buddy: 'none', outfit: 'tee' };
  const draw = (look) => {
    const cv = new Canvas(TILE_W, TILE_H);
    drawAgent(cv, look, { state: 'typing', frame: 3, seed: 0 });
    return cv.p.join();
  };
  const ref = draw(plain);
  for (const slot of SLOTS.filter((s) => ['hair', 'outfit', 'accessory', 'buddy'].includes(s.key))) {
    for (const o of slot.options) {
      if (o === plain[slot.key] || o === 'none') continue;
      assert.notEqual(draw({ ...plain, [slot.key]: o }), ref, `${slot.key}=${o}`);
    }
  }
});

// ---------------------------------------------------------------- CLI

test('pixelops look previews, applies and exports codes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelops-look-'));
  const env = { ...process.env, PIXELOPS_CONFIG_DIR: path.join(tmp, 'cfg'), PIXELOPS_DATA_DIR: path.join(tmp, 'data') };
  const bin = new URL('../bin/pixelops.js', import.meta.url).pathname;
  const run = (...args) => execFileSync(process.execPath, [bin, 'look', ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const look = { ...base, outfit: 'pumpkin', accessory: 'witchhat', buddy: 'cactus' };
  const code = encodeLook(look);
  const out = run(code);
  assert.match(out, /▀|▄/);
  assert.match(out, /witchhat/);
  run(code, '--apply', path.join(tmp, 'proj') + '/');
  const cfg = JSON.parse(fs.readFileSync(path.join(tmp, 'cfg', 'config.json'), 'utf8'));
  assert.deepEqual(cfg.looks[path.join(tmp, 'proj')], look);
  assert.equal(run('--export', path.join(tmp, 'proj')).trim(), code);
  assert.throws(() => run('not-a-code'), (e) => /not a look code/.test(e.stderr));
  const locked = encodeLook({ ...look, accessory: 'halo' });
  assert.throws(() => run(locked, '--apply', path.join(tmp, 'other')), (e) => /still locked/.test(e.stderr));
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'cfg', 'config.json'), 'utf8')).looks[path.join(tmp, 'other')], undefined);
});

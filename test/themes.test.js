import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelops-themes-'));
process.env.PIXELOPS_CONFIG_DIR = path.join(tmp, 'config');
process.env.PIXELOPS_DATA_DIR = path.join(tmp, 'data');
const { THEMES, THEME_NAMES, getTheme, isTheme, nextTheme, placeDecor, occupancy } = await import('../src/themes.js');
const { PetPark, parsePets, petLanes, petWorld, petTop, textRows, stepPet, PET_W, PET_H } = await import('../src/pets.js');
const { Screen, drawRoom, layoutRoom } = await import('../src/render.js');
const { TILE_H } = await import('../src/sprites.js');
const { DEFAULTS, legacyPet, resolveConfig } = await import('../src/config.js');

const BLOCK_H = TILE_H / 2 + 5;

// ---------------------------------------------------------------- themes

test('theme lookup falls back to office and ignores case', () => {
  assert.deepEqual(THEME_NAMES, ['office', 'cafe', 'space', 'night']);
  assert.equal(getTheme('SPACE').name, 'space');
  assert.equal(getTheme('nope').name, 'office');
  assert.equal(getTheme(undefined).name, 'office');
  assert.ok(isTheme('Night'));
  assert.ok(!isTheme('toString'));
  assert.equal(DEFAULTS.theme, 'office');
});

test('T cycles through every theme and wraps around', () => {
  let t = 'office';
  const seen = [];
  for (let i = 0; i < THEME_NAMES.length; i++) { t = nextTheme(t); seen.push(t); }
  assert.deepEqual(seen, ['cafe', 'space', 'night', 'office']);
  assert.equal(nextTheme('office', -1), 'night');
  assert.equal(nextTheme('bogus'), 'cafe');
});

test('themes with backgrounds define readable text colours', () => {
  for (const t of Object.values(THEMES)) {
    assert.ok(t.accent && t.desk && Array.isArray(t.decor), t.name);
    if (!t.bg) continue;
    for (const k of ['base', 'bar', 'text']) assert.match(t[k], /^#[0-9a-f]{6}$/, `${t.name}.${k}`);
    assert.match(t.bg(3, 9, 0), /^#[0-9a-f]{6}$/);
  }
  assert.equal(THEMES.office.bg, null, 'office keeps the terminal background');
});

test('decorations never overlap tiles, the header or the footer', () => {
  const agents = Array.from({ length: 5 }, (_, i) => ({ name: `a${i}`, isSub: i === 1 }));
  const rows = layoutRoom(agents, 110);
  const blocks = rows.map((items, r) => ({ top: 2 + r * BLOCK_H, items }));
  for (const name of THEME_NAMES) {
    const spots = placeDecor(getTheme(name).decor, 110, 44, blocks, BLOCK_H);
    assert.ok(spots.length > 0, name);
    const { busy } = occupancy(110, 44, blocks, BLOCK_H);
    for (const s of spots) {
      assert.ok(s.y >= 2 && s.x >= 1, `${name} ${s.name}`);
      assert.ok(!busy[s.y][s.x], `${name} ${s.name} on a tile`);
    }
  }
});

test('office does not paint the terminal background', () => {
  const scr = new Screen(80, 30);
  const ui = { view: 'room', mode: 'room', sel: 0, scroll: 0, frame: 1, cfg: DEFAULTS, theme: 'office', decor: false };
  drawRoom(scr, [], ui, () => ({}));
  const painted = scr.cells.filter((c) => c.ch === null && (c.t || c.b)).length;
  assert.ok(painted < 400, 'only the sleepy character is drawn');
  const scr2 = new Screen(80, 30);
  drawRoom(scr2, [], { ...ui, theme: 'space' }, () => ({}));
  assert.ok(scr2.cells.every((c) => c.ch !== null ? c.bg : c.t && c.b), 'space fills every cell');
});

// ---------------------------------------------------------------- pets

test('pet config accepts lists, counts and none', () => {
  assert.deepEqual(parsePets(['cat', 'dog', 'dragon']), ['cat', 'dog']);
  assert.deepEqual(parsePets({ count: 3, kinds: ['bunny', 'cat'] }), ['bunny', 'cat', 'bunny']);
  assert.deepEqual(parsePets('cat, dog'), ['cat', 'dog']);
  assert.deepEqual(parsePets('none'), []);
  assert.deepEqual(parsePets([]), []);
  assert.deepEqual(parsePets(2), ['cat', 'cat']);
  assert.equal(parsePets(['cat', 'cat', 'cat'], 2).length, 2);
  assert.equal(DEFAULTS.pet, 'cat');
});

test('old pets lists become the one pet: their first kind', () => {
  assert.equal(legacyPet(['dog', 'cat']), 'dog');
  assert.equal(legacyPet({ count: 3, kinds: ['bunny', 'cat'] }), 'bunny');
  assert.equal(legacyPet({ count: 0, kinds: ['bunny'] }), 'none');
  assert.equal(legacyPet('dragon, cat'), 'cat');
  assert.equal(legacyPet('none'), 'none');
  assert.equal(legacyPet([]), 'none');
  assert.equal(legacyPet(2), 'cat');
  assert.equal(resolveConfig({ pets: ['bunny', 'dog'] }).pet, 'bunny');
  assert.equal(resolveConfig({ pets: ['bunny'], pet: 'dog' }).pet, 'dog');
  assert.equal(resolveConfig({ pets: ['bunny'] }, { pet: 'cat' }).pet, 'cat');
  assert.equal(resolveConfig({}).pet, 'cat');
});

function room(n, cols, rowsN, needy = []) {
  const agents = Array.from({ length: n }, (_, i) => ({ name: `a${i}`, state: 'typing', isSub: false, needsYou: needy.includes(i) }));
  const fit = Math.max(1, Math.floor((rowsN - 4) / BLOCK_H));
  const blocks = layoutRoom(agents, cols).slice(0, fit).map((items, r) => ({ top: 2 + r * BLOCK_H, items }));
  return { agents, blocks };
}

test('lanes stay inside the room and above tile text', () => {
  for (const [n, cols, rowsN] of [[1, 80, 30], [8, 110, 44], [12, 100, 40], [3, 60, 24], [0, 90, 30]]) {
    const { blocks } = room(n, cols, rowsN);
    const lanes = petLanes(blocks, cols, rowsN, BLOCK_H, TILE_H);
    assert.ok(lanes.length > 0, `${n} agents in ${cols}x${rowsN}`);
    const text = new Set(textRows(blocks, TILE_H, 4));
    for (const l of lanes) {
      assert.ok(l.x0 >= 0 && l.x1 + PET_W <= cols, 'inside horizontally');
      const top = l.y - PET_H + 1;
      assert.ok(l.top >= 2 && top >= l.top, 'below the header');
      assert.ok(l.y >> 1 <= rowsN - 3, 'above the footer');
      for (let hy = l.top; hy <= l.y; hy++) assert.ok(!text.has(hy >> 1), `lane ${l.key} crosses text row ${hy >> 1}`);
    }
  }
});

test('pets wander for a long time without leaving their lanes', () => {
  for (const needy of [[], [2], [0, 5]]) {
    const cols = 110, rowsN = 44;
    const { agents, blocks } = room(8, cols, rowsN, needy);
    const lanes = petLanes(blocks, cols, rowsN, BLOCK_H, TILE_H);
    const world = petWorld(blocks, lanes, agents);
    const park = new PetPark(['cat', 'dog', 'bunny'], 3);
    const text = new Set(textRows(blocks, TILE_H, 4));
    for (let f = 0; f < 3000; f++) {
      park.update(f, world);
      for (const p of park.pets) {
        const lane = lanes.find((l) => l.key === p.lane);
        assert.ok(lane, `pet on a known lane: ${p.lane}`);
        assert.ok(p.x >= lane.x0 && p.x <= lane.x1, `x ${p.x} inside ${lane.key}`);
        const top = petTop(p, lane, f);
        for (let hy = top; hy < top + PET_H; hy++) {
          assert.ok(hy >= 2 && hy >> 1 <= rowsN - 3, 'inside the room');
          assert.ok(!text.has(hy >> 1), `${p.kind} over text row ${hy >> 1} at frame ${f}`);
        }
      }
    }
  }
});

test('a pet goes to an agent that needs you and sits there', () => {
  const { agents, blocks } = room(8, 110, 44, [2]);
  const lanes = petLanes(blocks, 110, 44, BLOCK_H, TILE_H);
  const world = petWorld(blocks, lanes, agents);
  assert.equal(world.targets.length, 1);
  const park = new PetPark(['cat', 'dog'], 1);
  for (let f = 0; f < 400; f++) park.update(f, world);
  const cat = park.pets[0];
  assert.equal(cat.lane, world.targets[0].lane);
  assert.equal(cat.mode, 'sit');
  assert.ok(cat.alert);
});

test('pets nap when everyone is asleep, and motion is deterministic', () => {
  const { agents, blocks } = room(3, 110, 44);
  const lanes = petLanes(blocks, 110, 44, BLOCK_H, TILE_H);
  const sleepy = petWorld(blocks, lanes, agents.map((a) => ({ ...a, state: 'sleeping' })));
  const park = new PetPark(['cat', 'bunny'], 9);
  for (let f = 0; f < 30; f++) park.update(f, sleepy);
  assert.ok(park.pets.every((p) => p.mode === 'sleep'));
  const run = () => {
    const pk = new PetPark(['cat', 'dog'], 5);
    const w = petWorld(blocks, lanes, agents);
    for (let f = 0; f < 500; f++) pk.update(f, w);
    return pk.pets.map((p) => [p.x, p.mode, p.lane]);
  };
  assert.deepEqual(run(), run());
});

test('a single step never moves a pet more than one pixel', () => {
  const { agents, blocks } = room(4, 110, 44);
  const lanes = petLanes(blocks, 110, 44, BLOCK_H, TILE_H);
  const world = { ...petWorld(blocks, lanes, agents), petCount: 1 };
  const p = { kind: 'cat', i: 0, coat: 0, rng: 42, x: null, lane: null, dir: 1, mode: 'walk', tx: 0, until: 0, hop: null };
  let last = null;
  for (let f = 0; f < 600; f++) {
    stepPet(p, world, f);
    if (last !== null) assert.ok(Math.abs(p.x - last) <= 1);
    last = p.x;
  }
});

test('pets never overwrite text on screen', () => {
  const { agents } = room(8, 110, 44, [1, 6]);
  const full = agents.map((a, i) => ({ ...a, key: `k${i}`, state: a.needsYou ? 'approval' : 'typing', detail: 'file.ts', since: 0, history: [], ctxPct: 50 }));
  const ui = { view: 'room', mode: 'room', sel: 0, scroll: 0, frame: 0, cfg: DEFAULTS, theme: 'night', history: false, pets: new PetPark(['cat', 'dog', 'bunny'], 2) };
  const look = { hair: 'bob', hairColor: 'pink', skin: 'light', eyes: 'blue', outfit: 'tee', outfitColor: 'mint', accessory: 'none', buddy: 'none' };
  for (let f = 0; f < 200; f += 7) {
    ui.frame = f;
    const scr = new Screen(110, 44);
    drawRoom(scr, full, ui, () => look);
    for (let i = 0; i < 8; i++) {
      const name = `a${i}`;
      const row = scr.cells.map((c) => c.ch ?? '\0').join('');
      assert.ok(row.includes(name), `${name} still visible at frame ${f}`);
    }
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelops-map-'));
process.env.PIXELOPS_CONFIG_DIR = path.join(tmp, 'config');
process.env.PIXELOPS_DATA_DIR = path.join(tmp, 'data');
const M = await import('../src/map.js');
const { Screen, groupRooms, layoutRooms, roomItems, SIZES } = await import('../src/render.js');
const { DEFAULTS } = await import('../src/config.js');
const { Demo } = await import('../src/demo.js');
const app = await import('../src/app.js');
const S = await import('../src/settings.js');

const STATES = ['typing', 'reading', 'running', 'thinking', 'delegating', 'asking', 'approval', 'done', 'idle', 'sleeping'];
const agent = (i, state, extra = {}) => ({
  key: `k${i}`, name: `agent ${i}`, state, isSub: false, needsYou: state === 'asking' || state === 'approval', looping: false,
  projectKey: `/code/p${i % 3}`, seed: i, conflicts: [], ...extra,
});

// ---------------------------------------------------------------- plan and paths

const specFor = (agents) => M.officeSpec(agents, DEFAULTS);
const planFor = (agents, vw = 40, vh = 30) => M.buildPlan(specFor(agents), vw, vh);
const mixed = () => {
  const agents = STATES.map((s, i) => agent(i, s));
  agents.push(agent(20, 'running', { looping: true }));
  agents.push({ ...agent(21, 'running'), isSub: true, parentKey: 'k4' }, { ...agent(22, 'thinking'), isSub: true, parentKey: 'k4' });
  return agents;
};

test('the office is sized to the agents: a desk each plus a spare, and no more', () => {
  for (const n of [0, 1, 2, 5, 9]) {
    const agents = Array.from({ length: n }, (_, i) => agent(i, 'typing'));
    const p = planFor(agents);
    assert.equal(p.desks.length, Math.max(2, n + 1), `${n} agents`);
    assert.deepEqual(Object.keys(p.rooms).sort(), ['hall', 'lounge', 'meeting', 'work']);
    for (const d of p.desks) assert.ok(M.walkable(p, d.seat.x, d.seat.y), 'seats are walkable');
    for (const d of p.doors) for (let y = d.y; y < d.y + d.h; y++) for (let x = d.x; x < d.x + d.w; x++) assert.ok(M.walkable(p, x, y), 'doors are open');
  }
  const small = planFor([agent(0, 'done'), agent(1, 'sleeping')], 60, 40);
  assert.ok(small.tw <= 24 && small.th <= 20, `two agents get a small office (${small.tw}x${small.th}), not one stretched to the screen`);
  const big = planFor(Array.from({ length: 12 }, (_, i) => agent(i, 'typing')), 60, 40);
  assert.ok(big.tw > small.tw || big.th > small.th, 'more agents, more office');
});

test('desks are grouped by project, each group under its own sign', () => {
  const agents = [
    agent(0, 'typing', { repo: '/code/shop' }), agent(1, 'typing', { repo: '/code/blog' }),
    agent(2, 'reading', { repo: '/code/shop' }), agent(3, 'idle', { repo: '/code/shop' }),
  ];
  const p = planFor(agents);
  assert.deepEqual(p.signs.map((s) => s.name), ['shop', 'blog']);
  const shop = p.desks.filter((d) => d.cluster === '/code/shop');
  assert.equal(shop.length, 3);
  assert.equal(p.desks.filter((d) => d.cluster === '').length, 1, 'one spare desk');
  for (const s of p.signs) {
    for (const d of p.desks.filter((q) => q.cluster === s.key)) assert.ok(d.x >= s.x0 && d.x + 2 <= s.x1, 'the sign spans its desks');
  }
  const office = new M.Office();
  M.planGoals(p, agents, office);
  for (const a of agents) assert.equal(p.desks[office.desks.get(a.key)].cluster, a.repo, `${a.key} sits with its project`);
  const texts = M.wallTexts(p, 1);
  for (const t of texts) for (const u of texts) if (t !== u && t.y === u.y) assert.ok(t.x1 <= u.x0 || u.x1 <= t.x0, 'wall texts do not overlap');
});

test('room labels on the walls can be renamed or hidden', () => {
  const p = planFor([agent(0, 'typing')], 40, 30);
  const labels = (cfg) => M.wallTexts(p, 2, { ...DEFAULTS, ...cfg }).filter((t) => t.kind === 'label').map((t) => t.text);
  assert.ok(labels({}).includes('Meeting'));
  assert.ok(labels({ mapRoomNames: { lounge: 'Chill zone' } }).includes('Chill zone'));
  assert.deepEqual(labels({ mapRoomLabels: false }), []);
});

test('paths stay on walkable tiles, move one tile at a time and go through doors', () => {
  const p = planFor(mixed());
  const spots = [
    ...p.desks.map((d) => d.seat), ...p.desks.flatMap((d) => [...d.pace, ...d.loop]),
    ...p.meeting.seats, ...p.sofas.flatMap((s) => s.seats), ...p.beds, ...p.wait.slice(0, 4), p.spawn, p.petSpot,
  ];
  for (const a of spots) assert.ok(M.walkable(p, a.x, a.y), `spot ${a.x},${a.y} is walkable`);
  for (const a of spots) {
    for (const b of spots) {
      const route = M.findPath(p, a, b);
      assert.ok(route, `no path ${a.x},${a.y} -> ${b.x},${b.y}`);
      let prev = a;
      for (const t of route) {
        assert.ok(M.walkable(p, t.x, t.y));
        assert.equal(Math.abs(t.x - prev.x) + Math.abs(t.y - prev.y), 1, 'one step at a time');
        prev = t;
      }
      const from = M.roomAt(p, a.x, a.y);
      const to = M.roomAt(p, b.x, b.y);
      if (from && to && from !== to) assert.ok(route.some((t) => M.isDoor(p, t.x, t.y)), `${from} -> ${to} goes through a door`);
    }
  }
  assert.deepEqual(M.findPath(p, p.spawn, p.spawn), []);
  const desk = p.desks[0];
  assert.equal(M.findPath(p, p.spawn, { x: desk.x, y: desk.y }), null, 'desks are not walkable');
  for (const s of [...p.desks.map((d) => d.seat), ...p.beds, ...p.sofas.flatMap((q) => q.seats)]) {
    assert.ok(!M.walkable(p, s.x, s.y, true), 'the pet walks around seats and beds');
  }
  for (const t of p.petFloor) assert.ok(M.walkable(p, t.x, t.y, true));
  assert.ok(M.findPath(p, p.petFloor[0], p.petSpot, true), 'the pet reaches the mat');
});

// ---------------------------------------------------------------- goals

test('every agent gets its own walkable spot that fits its state', () => {
  const agents = mixed();
  agents.push(agent(30, 'done'), agent(31, 'done'), agent(32, 'sleeping'), agent(33, 'approval'));
  const p = planFor(agents);
  const office = new M.Office();
  const goals = M.planGoals(p, agents, office);
  assert.equal(goals.size, agents.length);
  for (const a of agents) {
    const g = goals.get(a.key);
    for (const t of g.route) assert.ok(M.walkable(p, t.x, t.y), `${a.state}: ${t.x},${t.y}`);
    const r = M.roomAt(p, g.route[0].x, g.route[0].y);
    const want = a.isSub || a.state === 'delegating' ? 'meeting' : a.needsYou ? 'hall' : a.state === 'done' || a.state === 'sleeping' ? 'lounge' : 'work';
    assert.equal(r, want, `${a.key} ${a.state} goes to the ${want}`);
  }
  const desks = [...office.desks.values()];
  assert.equal(new Set(desks).size, desks.length, 'one desk each');
  const spots = agents.map((a) => goals.get(a.key)).filter((g) => g.route.length === 1).map((g) => `${g.route[0].x},${g.route[0].y}`);
  assert.equal(new Set(spots).size, spots.length, 'nobody shares a spot');
  const done = agents.filter((a) => a.state === 'done').map((a) => goals.get(a.key));
  assert.ok(done.every((g) => g.sofa), 'everyone done gets a sofa seat');
  const asleep = agents.filter((a) => a.state === 'sleeping').map((a) => goals.get(a.key));
  assert.ok(asleep.every((g) => g.bed), 'everyone asleep gets a bed');
  assert.equal(goals.get('k3').route.length, 2, 'thinking paces between two spots');
  assert.equal(goals.get('k20').route.length, 4, 'looping walks in a small circle');
});

test('bubbles stay below the wall and name tags avoid other characters', () => {
  const b = { x: 20, y: 9, w: 11, h: 12, top: 8 };
  const at = M.bubbleAt(b);
  assert.ok(at.y >= b.top, 'no bubble on the wall strip');
  assert.ok(at.x >= b.x + b.w - 1, 'it moves beside the head instead');
  const free = M.bubbleAt({ ...b, y: 30 });
  assert.ok(free.y + free.h <= 30 + 1 && free.y >= 8, 'above the head when there is room');
  const toScreen = (px, py) => ({ col: px, row: Math.floor((2 + py) / 2) });
  const inMap = (col, row, w) => row >= 1 && row < 40 && col >= 0 && col + w <= 80;
  const me = { x: 30, y: 30, w: 11, h: 12 };
  const above = { x: 26, y: 18, w: 11, h: 12 };
  const tag = M.tagPlace('helper', me, [above], toScreen, inMap);
  assert.ok(tag && inMap(tag.col, tag.row, 6));
  const box = { r0: toScreen(0, above.y).row, r1: toScreen(0, above.y + above.h).row };
  assert.ok(!(tag.row >= box.r0 && tag.row <= box.r1 && tag.col < above.x + above.w && tag.col + 6 > above.x), 'tag does not cover the neighbour');
});

test('positions stay on walkable tiles and inside the plan for a long demo run', () => {
  const demo = new Demo(DEFAULTS);
  const ui = { mapZoom: 1, sel: 0, frame: 0 };
  for (const [cols, rows] of [[110, 44], [70, 24]]) {
    ui.office = null;
    for (let f = 0; f < 1500; f += 1) {
      const agents = demo.poll(demo.start + f * 125);
      M.prepareOffice(ui, agents, cols, rows);
      ui.office.update(f, agents, ['cat']);
      const p = ui.office.plan;
      for (const e of [...ui.office.agents.values(), ...ui.office.pets]) {
        assert.ok(e.x >= 0 && e.y >= 0 && e.x < p.tw * M.T && e.y < p.th * M.T, 'inside the plan');
        assert.ok(M.walkable(p, Math.floor(e.x / M.T), Math.floor(e.y / M.T)), `on the floor at frame ${f}`);
      }
    }
    assert.ok(ui.office.agents.size >= 7);
  }
});

test('agents walk smoothly: at most two pixels a frame, and they arrive', () => {
  let agents = [agent(0, 'typing')];
  const p = planFor([...agents, agent(1, 'done'), agent(2, 'done')]);
  const office = new M.Office();
  office.setPlan(p, 'test');
  office.update(0, agents);
  const e = office.agents.get('k0');
  const seat = p.desks[0].seat;
  assert.deepEqual([e.x, e.y], [seat.x * M.T + 2, seat.y * M.T + 3], 'first frame: already at the desk');
  agents = [agent(0, 'done')];
  let last = [e.x, e.y];
  for (let f = 1; f < 200; f++) {
    office.update(f, agents);
    assert.ok(Math.abs(e.x - last[0]) + Math.abs(e.y - last[1]) <= 2);
    last = [e.x, e.y];
  }
  assert.equal(M.roomAt(p, Math.floor(e.x / M.T), Math.floor(e.y / M.T)), 'lounge');
  office.update(200, []);
  for (let f = 201; f < 400; f++) office.update(f, []);
  assert.equal(office.agents.size, 0, 'a session that ends walks out of the front door');
});

test('the map draws at small, medium and large sizes with both zooms', () => {
  const demo = new Demo(DEFAULTS);
  const agents = demo.poll(demo.start + 1000);
  const look = { hair: 'bob', hairColor: 'pink', skin: 'light', eyes: 'blue', outfit: 'tee', outfitColor: 'mint', accessory: 'crown', buddy: 'none' };
  for (const [cols, rows] of [[70, 24], [110, 44], [160, 50]]) {
    for (const mapZoom of [1, 2]) {
      const ui = { view: 'map', mode: 'room', sel: 2, scroll: 0, frame: 0, cfg: DEFAULTS, theme: 'night', mapZoom, pets: app.makePet('dog') };
      let scr;
      for (let f = 0; f < 20; f++) { ui.frame = f; scr = app.frameScreen(cols, rows, agents, ui, () => look); }
      const text = scr.cells.map((c) => c.ch ?? '').join('');
      assert.ok(text.includes(agents[2].name.slice(0, 8)), `${cols}x${rows} zoom ${mapZoom} names the selected agent`);
      if (cols >= M.ROSTER_MIN_COLS) assert.ok(text.includes('Agents'), 'roster');
      assert.ok(text.includes('+/- zoom'));
    }
  }
});

// ---------------------------------------------------------------- rooms in the room view

test('rooms group agents by repo or project, subagents stay with their parent', () => {
  const agents = [
    { key: 'a', name: 'a', projectKey: '/code/shop/api', repo: '/code/shop' },
    { key: 'b', name: 'b', projectKey: '/code/blog' },
    { key: 's', name: 's', isSub: true, parentKey: 'a', projectKey: '/elsewhere' },
    { key: 'c', name: 'c', projectKey: '/code/shop/web', repo: '/code/shop' },
  ];
  const rooms = groupRooms(agents, DEFAULTS);
  assert.deepEqual(rooms.map((r) => r.name), ['shop', 'blog']);
  assert.deepEqual(rooms[0].entries.map((e) => e.a.key), ['a', 's', 'c']);
  assert.deepEqual(groupRooms(agents, { ...DEFAULTS, roomNames: { shop: 'Shop HQ' } }).map((r) => r.name), ['Shop HQ', 'blog']);
  assert.equal(groupRooms(agents, { ...DEFAULTS, roomsBy: 'none' }).length, 1);
});

test('rooms flow across the screen without overlapping, tiles stay inside their room', () => {
  const agents = Array.from({ length: 9 }, (_, i) => agent(i, 'typing', { repo: `/code/r${i % 4}` }));
  for (const cols of [80, 110, 160]) {
    const L = layoutRooms(agents, cols, { cfg: DEFAULTS, minH: 41 });
    for (const r of L.rooms) assert.ok(r.x >= 0 && r.x + r.w <= cols, 'room inside the screen');
    for (const a of L.rooms) for (const b of L.rooms) {
      if (a === b) continue;
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, 'rooms do not overlap');
    }
    for (const it of L.items) {
      const r = it.room;
      assert.ok(it.x > r.x && it.x + it.w < r.x + r.w && it.top > r.y && it.top + L.bh <= r.y + r.h, 'tile inside its room');
    }
    assert.ok(L.height >= 41, 'shelves stretch to the screen');
  }
});

test('small size makes tiles narrower so more agents fit in a row', () => {
  const agents = Array.from({ length: 12 }, (_, i) => agent(i, 'typing', { repo: '/code/one' }));
  const normal = layoutRooms(agents, 110, { cfg: DEFAULTS });
  const small = layoutRooms(agents, 110, { cfg: DEFAULTS, size: 'small' });
  assert.equal(normal.items[0].w, SIZES.normal.w);
  assert.equal(small.items[0].w, SIZES.small.w);
  const perRow = (L) => L.items.filter((it) => it.top === L.items[0].top).length;
  assert.ok(perRow(small) >= perRow(normal) * 1.5, `${perRow(small)} vs ${perRow(normal)}`);
  assert.ok(small.height < normal.height);
  const ui = { cfg: DEFAULTS, size: 'small' };
  assert.equal(roomItems(agents, 110, 44, ui)[0].w, SIZES.small.w);
});

test('+ and - switch size in the room view and zoom in the map', () => {
  const ui = { view: 'room', size: 'normal', mapZoom: 1 };
  assert.deepEqual(app.zoom(ui, -1), { key: 'size', value: 'small', label: 'Size: small' });
  assert.equal(app.zoom(ui, -1), null, 'already small');
  assert.equal(app.zoom(ui, 1).value, 'normal');
  ui.view = 'map';
  assert.equal(app.zoom(ui, 1).value, 2);
  assert.equal(ui.mapZoom, 2);
  assert.equal(app.zoom(ui, -1).value, 1);
  ui.view = 'list';
  assert.equal(app.zoom(ui, 1), null);
  const vp1 = M.mapViewport(110, 44, 1);
  const vp2 = M.mapViewport(110, 44, 2);
  assert.equal(vp2.pw, Math.floor(vp1.cols / 2));
});

test('arrow keys in the room view move to the nearest tile above or below', () => {
  const items = [{ i: 0, x: 2, top: 1 }, { i: 1, x: 28, top: 1 }, { i: 2, x: 2, top: 19 }, { i: 3, x: 30, top: 19 }];
  assert.equal(app.nextInRoom(items, 1, 'down'), 3);
  assert.equal(app.nextInRoom(items, 2, 'up'), 0);
  assert.equal(app.nextInRoom(items, 0, 'up'), 0);
});

// ---------------------------------------------------------------- live config

test('live config changes apply theme, decorations, pet, size and view', () => {
  const old = { ...DEFAULTS };
  const ui = { theme: 'office', decor: true, pets: app.makePet('cat'), size: 'normal', view: 'room', scroll: 3, mapZoom: 1 };
  const next = { ...DEFAULTS, theme: 'cafe', themeDecor: false, pet: 'bunny', size: 'small', view: 'map', mapZoom: 2, fps: 12 };
  const r = app.applyConfig(ui, old, next);
  assert.equal(ui.theme, 'cafe');
  assert.equal(ui.decor, false);
  assert.deepEqual(ui.pets.pets.map((p) => p.kind), ['bunny']);
  assert.equal(ui.size, 'small');
  assert.equal(ui.view, 'map');
  assert.equal(ui.mapZoom, 2);
  assert.equal(ui.scroll, 0);
  assert.ok(r.timers);
  app.applyConfig(ui, next, { ...next, pet: 'none' });
  assert.equal(ui.pets, null);
});

test('the settings box cycles the pet and offers every view and theme', () => {
  const ed = S.openEditor({});
  ed.sel = ed.entries.findIndex((e) => e.key === 'pet');
  const seen = [];
  for (let i = 0; i < 4; i++) { S.editorKey(ed, '\x1b[C'); seen.push(ed.draft.pet); }
  assert.deepEqual(seen, ['dog', 'bunny', 'none', 'cat']);
  assert.deepEqual(S.findEntry('view').options, ['room', 'map', 'list']);
  assert.deepEqual(S.findEntry('theme').options, ['office', 'cafe', 'space', 'night']);
  assert.equal(S.configFrom({ pets: { count: 2, kinds: ['dog'] } }).pet, 'dog', 'old pets configs keep working');
  assert.equal(S.parseValue(S.findEntry('pet'), 'Bunny'), 'bunny');
});

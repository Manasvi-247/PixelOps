// The office map: a top-down floor plan (work room, meeting room, lounge, entrance hall)
// drawn with half-block pixels. The office is sized to the agents and centred. Desks in
// the work room are grouped by project, each group under a sign. Characters walk
// between spots that follow their state, using BFS on a walkable tile grid; their
// positions live in an Office kept on the ui.

import { Canvas, drawFaceIcon } from './sprites.js';
import { STATE_COLORS, STATE_LABELS, shade } from './palette.js';
import { getTheme, paintBackground, finishText } from './themes.js';
import { mapChar, mapMini, mapPet, bubble, FURNITURE, WALL_DECOR } from './mapsprites.js';
import { header, footer, clip, ctxColor, conflictLine, SHORT_LABELS, roomKey, roomName } from './render.js';
import { DEFAULTS } from './config.js';

export const T = 4; // pixels per tile
const GREY = '#8b90a0';
const DARK = '#1b1622';
const UNIT_W = 4; // desk 3 tiles + a 1-tile gap
const UNIT_H = 4; // seat, desk (2), aisle
const BOTTOM_H = 6; // floor rows of the meeting room, lounge and hall
export const ROSTER_MIN_COLS = 90;
const ROSTER_W = 24;
export const ROOM_LABELS = { work: 'Work', meeting: 'Meeting', lounge: 'Lounge · done & asleep', hall: 'Hall · needs you' };

// ---------------------------------------------------------------- floor plan

// Tile kinds in plan.grid.
const WALL = 1, FACE = 2, FLOOR = 3, DOOR = 4;

// What the office has to hold. clusters: desks per project [{ key, name, desks }].
// Counts only grow while the number of agents stays the same, so the furniture does
// not move every time someone changes state.
export function officeSpec(agents, cfg = DEFAULTS, prev = null) {
  const mains = agents.filter((a) => !a.isSub);
  const clusters = [];
  for (const a of mains) {
    const key = roomKey(a);
    let c = clusters.find((q) => q.key === key);
    if (!c) clusters.push((c = { key, name: roomName(key, cfg), desks: 0 }));
    c.desks++;
  }
  // One spare desk, and at least two desks in all.
  const spare = Math.max(1, 2 - mains.length);
  clusters.push({ key: '', name: '', desks: spare });
  const need = {
    count: mains.length,
    sofas: Math.max(1, Math.ceil(mains.filter((a) => a.state === 'done').length / 2)),
    beds: Math.max(1, mains.filter((a) => a.state === 'sleeping').length),
    meet: agents.filter((a) => a.isSub || a.state === 'delegating').length,
    wait: mains.filter((a) => a.needsYou).length,
  };
  if (prev && prev.count === need.count && JSON.stringify(prev.clusters) === JSON.stringify(clusters)) {
    for (const k of ['sofas', 'beds', 'meet', 'wait']) need[k] = Math.max(need[k], prev[k]);
  }
  return { ...need, clusters };
}

// Builds the plan for a spec and a viewport `vw` tiles wide (desks wrap into more rows
// when one row would not fit). Top band: the work room. Bottom band: meeting room |
// lounge | hall, with doors between rooms and a front door in the hall. Tiles throughout.
export function buildPlan(spec, vw = 40, vh = 30) {
  const clusters = spec.clusters.filter((c) => c.desks > 0);
  // Clusters are one tile apart; the spare desk (no sign) sits right next to the last one.
  const gaps = clusters.length - 1 - (clusters[clusters.length - 1]?.key === '' && clusters.length > 1 ? 1 : 0);
  const workW = (rows) => 2 + clusters.reduce((s, c) => s + Math.ceil(c.desks / rows) * UNIT_W - 1, 0) + gaps + (clusters.length - 1 - gaps);
  const north = Math.max(2, spec.meet - 2);
  const tableW = 3 * north - 2;
  const meetW = Math.max(6, tableW + 2);
  let loungeW = Math.max(6, spec.sofas * 6, spec.beds * 3 + 1);
  const hallW = Math.max(4, spec.wait > 1 ? 3 * Math.ceil(spec.wait / 2) + 2 : 4);
  const bottomW = meetW + loungeW + hallW + 2;
  // Desk rows: the fewest that make the office fit the screen best.
  const over = (r) => Math.max(0, Math.max(workW(r), bottomW) + 2 - vw) + Math.max(0, 2 + r * UNIT_H + 2 + 2 + BOTTOM_H + 1 - vh);
  let deskRows = 1;
  for (let r = 2; r <= 6; r++) if (over(r) < over(deskRows)) deskRows = r;
  const inner = Math.max(workW(deskRows), bottomW);
  loungeW += inner - bottomW;
  const tw = inner + 2;
  const workH = 1 + deskRows * UNIT_H + 1;
  const by = 2 + workH; // interior wall rows by, by + 1
  const y0 = by + 2; // first floor row of the bottom rooms
  const th = y0 + BOTTOM_H + 1;
  const grid = new Uint8Array(tw * th).fill(WALL);
  const kind = new Array(tw * th).fill(null);
  const set = (x, y, v, k) => { grid[y * tw + x] = v; if (k !== undefined) kind[y * tw + x] = k; };
  for (let x = 0; x < tw; x++) { set(x, 0, FACE); set(x, 1, FACE); set(x, by, FACE); set(x, by + 1, FACE); }
  const room = (name, x0, ry0, w, h, tex) => {
    for (let y = ry0; y < ry0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, FLOOR, tex);
    return { name, x0, y0: ry0, x1: x0 + w - 1, y1: ry0 + h - 1 };
  };
  const rooms = {
    work: room('work', 1, 2, inner, workH, 'wood'),
    meeting: room('meeting', 1, y0, meetW, BOTTOM_H, 'tile'),
    lounge: room('lounge', meetW + 2, y0, loungeW, BOTTOM_H, 'carpet'),
    hall: room('hall', meetW + loungeW + 3, y0, hallW, BOTTOM_H, 'hall'),
  };
  const { meeting: M, lounge: L, hall: H, work: W } = rooms;
  const blocked = new Set(); // furniture: nobody walks here
  const props = new Set(); // seats and beds: agents use them, pets walk around them
  const block = (x, y) => blocked.add(y * tw + x);
  const prop = (x, y) => props.add(y * tw + x);
  const doors = [];
  const door = (x, y, w, h, tex) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, DOOR, tex);
    doors.push({ x, y, w, h });
  };
  const frontX = H.x0 + Math.floor((hallW - 2) / 2);
  door(M.x0 + 1, by, 2, 2, 'tile');
  door(L.x0 + 1, by, 2, 2, 'carpet');
  door(frontX, by, 2, 2, 'hall');
  door(M.x1 + 1, th - 3, 1, 2, 'tile');
  door(L.x1 + 1, th - 3, 1, 2, 'carpet');
  const front = { x: frontX, y: th - 1, w: 2 };

  // Work room: project clusters side by side, each `cols` desks wide and deskRows deep.
  const used = workW(deskRows) - 2;
  let x = W.x0 + 1 + Math.floor((inner - 2 - used) / 2);
  const deskList = [];
  const signs = [];
  for (const c of clusters) {
    const cols = Math.ceil(c.desks / deskRows);
    let n = 0;
    for (let r = 0; r < deskRows && n < c.desks; r++) {
      for (let k = 0; k < cols && n < c.desks; k++, n++) {
        const dx = x + k * UNIT_W;
        const sy = W.y0 + 1 + r * UNIT_H;
        for (let xx = dx; xx < dx + 3; xx++) { block(xx, sy + 1); block(xx, sy + 2); }
        const seat = { x: dx + 1, y: sy };
        prop(seat.x, seat.y);
        const aisle = sy + 3;
        deskList.push({
          x: dx, y: sy + 1, seat, cluster: c.key,
          pace: [{ x: dx, y: aisle }, { x: dx + 2, y: aisle }],
          loop: [{ x: dx, y: aisle }, { x: dx + 2, y: aisle }, { x: dx + 2, y: aisle + 1 }, { x: dx, y: aisle + 1 }],
        });
      }
    }
    if (c.name) signs.push({ key: c.key, name: c.name, x0: x, x1: x + cols * UNIT_W - 2 });
    x += cols * UNIT_W;
  }
  // Meeting table: seats behind it (facing you) and one on each side.
  const tx = M.x0 + Math.floor((meetW - tableW) / 2);
  const ty = M.y0 + 2;
  for (let yy = ty; yy < ty + 2; yy++) for (let xx = tx; xx < tx + tableW; xx++) block(xx, yy);
  const meetSeats = [];
  for (let i = 0; i < north; i++) meetSeats.push({ x: tx + i * 3, y: ty - 1, face: 'down' });
  meetSeats.push({ x: tx - 1, y: ty, face: 'right' }, { x: tx + tableW, y: ty, face: 'left' });
  for (const s of meetSeats) prop(s.x, s.y);
  // Lounge: sofas against the wall, beds along the bottom; a coffee table beside the
  // sofas when there is room for it.
  const sofas = [];
  const table = loungeW >= spec.sofas * 6 + 4 ? { x: 0, y: L.y0 + 2 } : null;
  const groupW = spec.sofas * 6 - 1 + (table ? 4 : 0);
  const sofaX0 = L.x0 + Math.floor((loungeW - groupW) / 2);
  for (let i = 0; i < spec.sofas; i++) {
    const sx = sofaX0 + i * 6;
    const sy = L.y0 + 1;
    for (let xx = sx; xx < sx + 5; xx++) block(xx, sy);
    block(sx, sy + 1); block(sx + 4, sy + 1);
    const seats = [{ x: sx + 1, y: sy + 1 }, { x: sx + 3, y: sy + 1 }];
    seats.forEach((q) => prop(q.x, q.y));
    sofas.push({ x: sx, y: sy, seats });
  }
  if (table) {
    table.x = sofaX0 + spec.sofas * 6;
    for (let xx = table.x; xx < table.x + 3; xx++) block(xx, table.y);
  }
  const beds = [];
  const bedX0 = L.x0 + Math.floor((loungeW - (spec.beds * 3 - 1)) / 2);
  for (let i = 0; i < spec.beds; i++) {
    const b = { x: bedX0 + i * 3 + 1, y: L.y1 };
    prop(b.x, b.y);
    block(b.x - 1, b.y);
    beds.push(b);
  }
  // Plants in the top corners of the work room, a water cooler in the hall.
  const plants = [];
  for (const px of [W.x0, W.x1]) { block(px, W.y0); block(px, W.y0 + 1); plants.push({ x: px, y: W.y0 }); }
  const cooler = { x: H.x1, y: H.y0 };
  block(cooler.x, cooler.y); block(cooler.x, cooler.y + 1);

  const plan = {
    tw, th, by, grid, kind, rooms, doors, front, desks: deskList, deskRows, signs,
    meeting: { table: { x: tx, y: ty, w: tableW, h: 2 }, seats: meetSeats },
    sofas, beds, table, plants, cooler, blocked, props,
  };
  plan.walk = new Uint8Array(tw * th);
  plan.petWalk = new Uint8Array(tw * th);
  for (let i = 0; i < tw * th; i++) {
    const open = (grid[i] === FLOOR || grid[i] === DOOR) && !blocked.has(i);
    plan.walk[i] = open ? 1 : 0;
    plan.petWalk[i] = open && !props.has(i) ? 1 : 0;
  }
  const mat = { x: frontX, y: H.y1 };
  const floorOf = (r, from) => spotsIn(plan, r, from).filter((s) => !props.has(s.y * tw + s.x));
  plan.wait = spread([mat, ...floorOf(H, mat)]);
  const waiting = plan.wait.slice(0, Math.max(1, Math.min(2, spec.wait)));
  plan.petSpot = floorOf(H, mat).find((s) => waiting.every((w) => Math.abs(w.x - s.x) >= 3 || Math.abs(w.y - s.y) >= 3)) || mat;
  plan.meeting.extra = spread(floorOf(M, { x: tx + 1, y: ty + 2 }), meetSeats);
  plan.lounge = spread(floorOf(L, { x: L.x0 + Math.floor(loungeW / 2), y: L.y0 + 4 }), [...sofas.flatMap((s) => s.seats), ...beds]);
  plan.petFloor = [];
  for (let i = 0; i < tw * th; i++) if (plan.petWalk[i] && grid[i] === FLOOR) plan.petFloor.push({ x: i % tw, y: Math.floor(i / tw) });
  plan.spawn = mat;
  return plan;
}

// Orders spots so the first ones are at least three tiles apart (people do not stand
// inside each other), then the rest; spots in `avoid` (seats) are dropped.
function spread(spots, avoid = []) {
  const same = (a, b) => a.x === b.x && a.y === b.y;
  const list = spots.filter((s, i) => !avoid.some((v) => same(v, s)) && spots.findIndex((o) => same(o, s)) === i);
  const near = (a, b) => Math.abs(a.x - b.x) < 3 && Math.abs(a.y - b.y) < 3;
  const first = [];
  for (const s of list) if (![...first, ...avoid].some((o) => near(o, s))) first.push(s);
  return [...first, ...list.filter((s) => !first.includes(s))];
}

// Walkable tiles of a room, nearest to `from` first.
function spotsIn(plan, r, from) {
  const out = [];
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (plan.walk[y * plan.tw + x]) out.push({ x, y });
  const d = (s) => Math.abs(s.x - from.x) + 2 * Math.abs(s.y - from.y);
  return out.sort((a, b) => d(a) - d(b) || a.y - b.y || a.x - b.x);
}

const gridOf = (plan, pet) => (pet ? plan.petWalk : plan.walk);
export const walkable = (plan, x, y, pet = false) => x >= 0 && y >= 0 && x < plan.tw && y < plan.th && gridOf(plan, pet)[y * plan.tw + x] === 1;

export function roomAt(plan, x, y) {
  for (const r of Object.values(plan.rooms)) if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return r.name;
  return null;
}

export const isDoor = (plan, x, y) => plan.grid[y * plan.tw + x] === DOOR;

// Breadth-first search over walkable tiles (the pet's grid when `pet`). Returns the
// tiles after `a` up to `b`, [] when already there, or null when `b` cannot be reached.
export function findPath(plan, a, b, pet = false) {
  if (!walkable(plan, b.x, b.y, pet)) return null;
  if (a.x === b.x && a.y === b.y) return [];
  const { tw } = plan;
  const prev = new Int32Array(tw * plan.th).fill(-1);
  const start = a.y * tw + a.x;
  const goal = b.y * tw + b.x;
  prev[start] = start;
  const queue = [start];
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi];
    if (cur === goal) break;
    const x = cur % tw;
    const y = (cur - x) / tw;
    for (const [nx, ny] of [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]]) {
      if (!walkable(plan, nx, ny, pet)) continue;
      const n = ny * tw + nx;
      if (prev[n] !== -1) continue;
      prev[n] = cur;
      queue.push(n);
    }
  }
  if (prev[goal] === -1) return null;
  const out = [];
  for (let c = goal; c !== start; c = prev[c]) out.push({ x: c % tw, y: Math.floor(c / tw) });
  return out.reverse();
}

// Nearest walkable tile to (x, y), searching outwards.
export function nearestWalkable(plan, x, y, pet = false) {
  x = Math.max(0, Math.min(plan.tw - 1, x));
  y = Math.max(0, Math.min(plan.th - 1, y));
  for (let r = 0; r < plan.tw + plan.th; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) + Math.abs(dy) !== r) continue;
      if (walkable(plan, x + dx, y + dy, pet)) return { x: x + dx, y: y + dy };
    }
  }
  return plan.spawn;
}

// ---------------------------------------------------------------- goals

const DESK_STATES = new Set(['typing', 'reading', 'running']);

// Gives each main agent a desk in its project's cluster (kept while it stays).
function assignDesks(plan, agents, office) {
  const live = new Map(agents.filter((a) => !a.isSub).map((a) => [a.key, a]));
  for (const [k, i] of office.desks) {
    const a = live.get(k);
    if (!a || !plan.desks[i] || plan.desks[i].cluster !== roomKey(a)) office.desks.delete(k);
  }
  const taken = new Set(office.desks.values());
  for (const a of live.values()) {
    if (office.desks.has(a.key)) continue;
    let i = plan.desks.findIndex((d, j) => !taken.has(j) && d.cluster === roomKey(a));
    if (i < 0) i = plan.desks.findIndex((d, j) => !taken.has(j));
    if (i < 0) i = 0;
    office.desks.set(a.key, i);
    taken.add(i);
  }
}

// Where every agent should be: { key: { route: [tiles], pose, face, pause, area } }.
// Shared seats are handed out in agent order, keeping last frame's seat when it is
// still free; no two agents get the same spot.
export function planGoals(plan, agents, office) {
  const goals = new Map();
  assignDesks(plan, agents, office);
  const pools = {
    meeting: [...plan.meeting.seats.map((s) => ({ ...s, seat: true })), ...plan.meeting.extra],
    sofa: [...plan.sofas.flatMap((s) => s.seats.map((q) => ({ ...q, seat: 'sofa', face: 'down' }))), ...plan.lounge],
    bed: [...plan.beds.map((b) => ({ ...b, seat: 'bed', face: 'down' })), ...plan.lounge],
    wait: plan.wait,
  };
  const usedSpots = new Set();
  const id = (s) => `${s.x},${s.y}`;
  const claim = (a, pool) => {
    const prev = office.agents.get(a.key)?.spot;
    const list = pools[pool];
    let s = prev && list.find((q) => id(q) === prev && !usedSpots.has(id(q)));
    if (!s) s = list.find((q) => !usedSpots.has(id(q))) || list[list.length - 1];
    usedSpots.add(id(s));
    return s;
  };
  // Agents already in a seat keep it, so newcomers do not steal it.
  const order = [...agents].sort((x, y) => (office.agents.get(y.key)?.spot ? 1 : 0) - (office.agents.get(x.key)?.spot ? 1 : 0));
  for (const a of order) {
    const desk = plan.desks[office.desks.get(a.key)] || plan.desks[0];
    let g;
    if (a.isSub || a.state === 'delegating') {
      const s = claim(a, 'meeting');
      g = { route: [s], pose: s.seat ? 'sit' : 'stand', face: s.face || 'up', area: 'meeting', spot: id(s) };
    } else if (a.needsYou) {
      const s = claim(a, 'wait');
      g = { route: [s], pose: 'stand', face: 'down', area: 'wait', spot: id(s) };
    } else if (a.looping) {
      g = { route: desk.loop, pose: 'walk', face: 'down', pause: 0, area: 'desk' };
    } else if (a.state === 'done') {
      const s = claim(a, 'sofa');
      g = { route: [s], pose: s.seat ? 'sit' : 'stand', face: 'down', area: 'lounge', spot: id(s), sofa: !!s.seat };
    } else if (a.state === 'sleeping') {
      const s = claim(a, 'bed');
      g = { route: [s], pose: 'nap', face: 'down', area: 'lounge', spot: id(s), bed: !!s.seat };
    } else if (a.state === 'thinking') {
      g = { route: desk.pace, pose: 'stand', face: 'down', pause: 6, area: 'desk' };
    } else {
      g = { route: [desk.seat], pose: DESK_STATES.has(a.state) ? 'sit' : 'stand', face: 'down', area: 'desk', desk: true };
    }
    goals.set(a.key, g);
  }
  return goals;
}

// ---------------------------------------------------------------- the office

const tileFoot = (t) => ({ x: t.x * T + 2, y: t.y * T + 3 });
const tileOf = (e) => ({ x: Math.floor(e.x / T), y: Math.floor(e.y / T) });

// mulberry32, state kept on the object.
function rand(o) {
  o.rng = (o.rng + 0x6d2b79f5) | 0;
  let t = o.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Persistent positions for the map, kept on ui.office between frames.
export class Office {
  constructor(seed = 7) {
    this.agents = new Map(); // key -> entity
    this.desks = new Map(); // key -> desk index
    this.pets = [];
    this.plan = null;
    this.planKey = '';
    this.spec = null;
    this.frame = null;
    this.seed = seed;
    this.started = false;
    this.cam = null;
  }

  // Swaps in a new plan, keeping everyone on a walkable tile.
  setPlan(plan, key) {
    if (key === this.planKey) return;
    this.plan = plan;
    this.planKey = key;
    for (const e of this.agents.values()) {
      const t = tileOf(e);
      Object.assign(e, tileFoot(walkable(plan, t.x, t.y) ? t : nearestWalkable(plan, t.x, t.y)), { path: [], goalKey: '' });
    }
    for (const p of this.pets) {
      const t = tileOf(p);
      Object.assign(p, tileFoot(walkable(plan, t.x, t.y, true) ? t : nearestWalkable(plan, t.x, t.y, true)), { path: [], target: null });
    }
  }

  // Steps the world to `frame` (catching up at most 40 frames).
  update(frame, agents, petKinds = []) {
    const plan = this.plan;
    if (this.frame === null || frame < this.frame || frame - this.frame > 40) this.frame = frame - 1;
    const byKey = new Map(agents.map((a) => [a.key, a]));
    // Newcomers appear at their spot on the first frame, later ones come in the front door.
    for (const a of agents) {
      if (this.agents.has(a.key)) continue;
      this.agents.set(a.key, { key: a.key, ...tileFoot(plan.spawn), path: [], goalKey: '', ri: 0, wait: 0, dir: 'up', moving: false, fresh: !this.started });
    }
    for (const [k, e] of this.agents) {
      if (byKey.has(k)) { e.a = byKey.get(k); e.leaving = false; } else e.leaving = true;
    }
    this.syncPets(petKinds);
    while (this.frame < frame) {
      this.frame++;
      const goals = planGoals(plan, agents, this);
      for (const e of this.agents.values()) {
        if (e.leaving) { this.leave(e); continue; }
        const g = goals.get(e.key);
        if (e.fresh) Object.assign(e, tileFoot(g.route[0]), { fresh: false });
        this.step(e, g);
      }
      for (const p of this.pets) this.stepPet(p, agents);
    }
    this.started = true;
  }

  leave(e) {
    const door = this.plan.spawn;
    const t = tileOf(e);
    if (t.x === door.x && t.y === door.y && !e.path.length) { this.agents.delete(e.key); return; }
    this.step(e, { route: [door], pose: 'walk', face: 'down' });
  }

  // Follows a goal route: walk to route[ri], wait `pause` frames, then the next point.
  step(e, g) {
    const key = g.route.map((t) => `${t.x},${t.y}`).join(';');
    if (key !== e.goalKey) {
      e.goalKey = key;
      e.ri = 0;
      e.wait = 0;
      e.path = findPath(this.plan, tileOf(e), g.route[0]) || [];
    }
    e.goal = g;
    e.spot = g.spot;
    if (!e.path.length && g.route.length > 1) {
      if (e.wait < (g.pause || 0)) e.wait++;
      else {
        e.ri = (e.ri + 1) % g.route.length;
        e.path = findPath(this.plan, tileOf(e), g.route[e.ri]) || [];
        e.wait = 0;
      }
    }
    e.moving = move(e, e.path, e.path.length > 6 ? 2 : 1);
  }

  syncPets(kinds) {
    if (this.pets.length === kinds.length && this.pets.every((p, i) => p.kind === kinds[i])) return;
    this.pets = kinds.map((kind, i) => {
      const start = this.plan.lounge.find((s) => walkable(this.plan, s.x, s.y, true)) || this.plan.petSpot;
      return { kind, i, coat: (this.seed + i * 5) % 7, rng: (this.seed * 1013 + i * 7919) | 0, ...tileFoot(start), path: [], mode: 'sit', until: 0, dir: 1, alert: false };
    });
  }

  // Pets wander the office floor around the furniture, sit by the mat when someone
  // needs you and nap in the lounge when everyone is asleep.
  stepPet(p, agents) {
    const plan = this.plan;
    const f = this.frame;
    const needy = agents.some((a) => a.needsYou && !a.isSub);
    const asleep = !agents.length || agents.every((a) => a.state === 'sleeping');
    let target = null;
    let rest = null;
    if (needy) { target = plan.petSpot; rest = 'sit'; }
    else if (asleep) { target = plan.lounge.find((s) => walkable(plan, s.x, s.y, true)); rest = 'sleep'; }
    p.alert = !!(target && rest === 'sit');
    if (target) {
      if (p.target !== `${target.x},${target.y}`) { p.target = `${target.x},${target.y}`; p.path = findPath(plan, tileOf(p), target, true) || []; }
      if (!p.path.length) { p.mode = rest; return; }
    } else {
      if (p.target && p.target !== 'wander') { p.target = 'wander'; p.path = []; p.mode = 'walk'; p.until = f; }
      if (p.mode !== 'walk' && f < p.until) return;
      if (!p.path.length) {
        if (p.mode === 'walk' && f > p.until) {
          const r = rand(p);
          if (r < 0.45) { p.mode = 'sit'; p.until = f + 16 + Math.floor(rand(p) * 40); return; }
          if (r < 0.6) { p.mode = 'sleep'; p.until = f + 60 + Math.floor(rand(p) * 80); return; }
        }
        const goal = plan.petFloor[Math.floor(rand(p) * plan.petFloor.length)];
        p.path = findPath(plan, tileOf(p), goal, true) || [];
        p.mode = 'walk';
        p.until = f;
      }
    }
    p.mode = 'walk';
    const before = p.x;
    if (p.kind !== 'bunny' || f % 3 < 2) move(p, p.path, 1);
    if (p.x !== before) p.dir = p.x > before ? 1 : -1;
  }
}

// Moves an entity along its tile path by up to `speed` pixels. Returns true if it moved.
function move(e, path, speed) {
  if (!path.length) return false;
  let left = speed;
  while (left > 0 && path.length) {
    const t = tileFoot(path[0]);
    const dx = t.x - e.x;
    const dy = t.y - e.y;
    if (!dx && !dy) { path.shift(); continue; }
    if (dx) { const s = Math.sign(dx) * Math.min(left, Math.abs(dx)); e.x += s; left -= Math.abs(s); e.dir = dx > 0 ? 'right' : 'left'; }
    else { const s = Math.sign(dy) * Math.min(left, Math.abs(dy)); e.y += s; left -= Math.abs(s); e.dir = dy > 0 ? 'down' : 'up'; }
    if (e.x === t.x && e.y === t.y) path.shift();
  }
  return true;
}

// ---------------------------------------------------------------- drawing

const baseCache = new Map();

// Static layers of the plan: quiet floors, walls, doors, the front door and its mat.
function drawBase(plan, theme) {
  const pal = theme.map;
  const cv = new Canvas(plan.tw * T, plan.th * T);
  const { tw, th } = plan;
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    const g = plan.grid[ty * tw + tx];
    const kind = plan.kind[ty * tw + tx];
    for (let py = 0; py < T; py++) for (let px = 0; px < T; px++) {
      const x = tx * T + px;
      const y = ty * T + py;
      let c;
      if (g === FLOOR || g === DOOR) c = floorPx(kind, x, y, pal);
      else if (g === FACE) c = facePx(plan, ty, py, pal);
      else c = sidePx(plan, ty, px, py, pal);
      cv.set(x, y, c);
    }
  }
  for (const d of plan.doors) {
    if (d.h === 2 && d.w === 2) for (const x of [d.x * T - 1, (d.x + d.w) * T]) for (let y = d.y * T; y < (d.y + 2) * T; y++) cv.set(x, y, pal.wallCap);
  }
  const fd = plan.front;
  for (let y = fd.y * T; y < fd.y * T + T; y++) cv.span(y, fd.x * T, fd.x * T + fd.w * T - 1, y === fd.y * T ? shade(pal.door, 0.3) : pal.door);
  cv.set(fd.x * T + fd.w * T - 3, fd.y * T + 2, '#ffd23f');
  FURNITURE.mat(cv, fd.x * T, (fd.y - 1) * T, fd.w * T, T, pal.mat);
  // A soft rug under each sofa group.
  for (const s of plan.sofas) {
    const rx = s.x * T - 1, ry = (s.y + 1) * T, rw = 5 * T + 2, rh = 3 * T + 1;
    for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) {
      const edge = y === ry || y === ry + rh - 1 || x === rx || x === rx + rw - 1;
      cv.set(x, y, shade(pal.carpet[0], edge ? 0.14 : 0.07));
    }
  }
  return cv;
}

// Floors are deliberately quiet so characters and furniture stand out.
function floorPx(kind, x, y, pal) {
  if (kind === 'wood') {
    const base = pal.wood[0];
    const row = Math.floor(y / 4);
    if (y % 4 === 3) return shade(base, -0.06);
    if ((x + row * 9) % 20 === 0) return shade(base, -0.05);
    return row % 2 ? base : shade(base, -0.02);
  }
  if (kind === 'tile') return x % 4 === 3 || y % 4 === 3 ? shade(pal.tile[0], -0.05) : pal.tile[0];
  if (kind === 'carpet') return (x * 7 + y * 13) % 23 === 0 ? shade(pal.carpet[0], -0.06) : pal.carpet[0];
  if (kind === 'hall') return (Math.floor(x / 2) + Math.floor(y / 2)) % 2 ? pal.hall[0] : pal.hall[1];
  return pal.wood[0];
}

// A wall face: a dark cap, the wall, then a skirting line at the bottom.
function facePx(plan, ty, py, pal) {
  const top = ty === 0 || ty === plan.by;
  const y = (top ? 0 : T) + py;
  if (y < 2) return pal.wallCap;
  if (y === 2 * T - 1) return pal.wallBase;
  return y === 2 ? shade(pal.wall, 0.12) : pal.wall;
}

// Side and outer walls: a cap with darker edges.
function sidePx(plan, ty, px, py, pal) {
  if (ty === plan.th - 1) return py === 0 ? pal.wallBase : pal.wallCap;
  return px === 0 || px === T - 1 ? pal.wallCap : pal.wallSide;
}

// Text on the walls (project signs and room labels) in plan pixels at zoom z: x0..x1 on
// the wall strip whose top is `y`.
// `cfg.mapRoomNames` renames the room labels and `cfg.mapRoomLabels: false` hides them.
export function wallTexts(plan, z = 1, cfg = DEFAULTS) {
  const out = [];
  const { work, meeting, lounge, hall } = plan.rooms;
  for (const s of plan.signs) {
    const span = s.x1 * T + T - s.x0 * T;
    const name = clip(s.name, span * z - 2);
    if (name.length < 2) continue;
    const w = (name.length + 2) / z;
    const x0 = s.x0 * T + Math.max(0, Math.floor((span - w) / 2));
    out.push({ kind: 'sign', text: ` ${name} `, x0, x1: x0 + w, y: 0 });
  }
  if (cfg.mapRoomLabels === false) return out;
  const custom = cfg.mapRoomNames && typeof cfg.mapRoomNames === 'object' ? cfg.mapRoomNames : {};
  const label = (r, right) => {
    const room = (r.x1 - r.x0 + 1) * T - 2;
    const short = { lounge: 'Lounge', hall: 'Hall' }[r.name];
    let text = String(custom[r.name] ?? ROOM_LABELS[r.name]);
    if (!custom[r.name] && short && text.length / z > room) text = short;
    text = clip(text, Math.floor(room * z));
    const w = text.length / z;
    if (!text || w > room) return;
    const y = r === work ? 0 : plan.by * T;
    const x0 = right ? (r.x1 + 1) * T - 1 - w : r.x0 * T + 1;
    if (out.some((o) => o.y === y && x0 < o.x1 + 1 && x0 + w > o.x0 - 1)) return;
    out.push({ kind: 'label', text, x0, x1: x0 + w, y });
  };
  label(work, true);
  label(meeting);
  label(lounge);
  label(hall);
  return out;
}

// Wall decorations in the gaps the wall texts leave free.
function wallDecor(plan, texts) {
  const out = [];
  const place = (names, r, y) => {
    let x = r.x0 * T + 2;
    const right = (r.x1 + 1) * T - 2;
    for (const n of names) {
      const d = WALL_DECOR[n];
      while (x + d.w <= right && texts.some((t) => t.y === (y === 2 ? 0 : plan.by * T) && x < t.x1 + 2 && x + d.w > t.x0 - 2)) x++;
      if (x + d.w > right) break;
      out.push({ n, x, y });
      x += d.w + 6;
    }
  };
  const { work, meeting, lounge, hall } = plan.rooms;
  place(['window', 'bookshelf', 'clock', 'window', 'bookshelf'], work, 2);
  place(['whiteboard'], meeting, plan.by * T + 2);
  place(['picture', 'window'], lounge, plan.by * T + 2);
  place(['clock'], hall, plan.by * T + 2);
  return out;
}

const SEAT_STATES = new Set(['sit', 'nap']);

// The top pixel row of the floor of the room a tile is in (bubbles stay below it).
function floorTop(plan, x, y) {
  const r = roomAt(plan, x, y);
  return r ? plan.rooms[r].y0 * T : 0;
}

// Draws the office into a canvas the size of the plan: furniture and characters sorted
// by their feet so nearer things cover farther ones, then bubbles on top. Returns the
// canvas and the character boxes (for name tags).
export function renderOffice(office, ui, lookFor, themeName, z = 1) {
  const plan = office.plan;
  const theme = getTheme(themeName);
  const pal = theme.map;
  const f = ui.frame;
  const ck = `${office.planKey}|${theme.name}`;
  if (!baseCache.has(ck)) { if (baseCache.size > 8) baseCache.clear(); baseCache.set(ck, drawBase(plan, theme)); }
  const base = baseCache.get(ck);
  const cv = new Canvas(base.w, base.h);
  cv.p = base.p.slice();
  for (const d of wallDecor(plan, wallTexts(plan, z, ui.cfg || DEFAULTS))) WALL_DECOR[d.n].draw(cv, d.x, d.y, f, theme.name);

  const items = [];
  const add = (key, draw) => items.push({ key, draw });
  // Desks: a light desktop, a monitor glowing in its owner's state colour, a chair.
  const owner = new Map([...office.desks].map(([k, i]) => [i, office.agents.get(k)]));
  const chair = chairColor(theme);
  plan.desks.forEach((d, i) => {
    const e = owner.get(i);
    const a = e?.a;
    const home = e && !e.leaving && e.goal?.area === 'desk';
    const off = !a || !home;
    const glow = off ? '#2a3040' : a.state === 'idle' ? shade(STATE_COLORS.idle, -0.2) : STATE_COLORS[a.state] || GREY;
    const x = d.x * T;
    const y = d.y * T + 2;
    add(d.seat.y * T + 1, () => FURNITURE.chair(cv, x + 2, d.seat.y * T - 2, chair));
    add(d.y * T + 7.5, () => { FURNITURE.desk(cv, x, y, pal); FURNITURE.monitor(cv, x + 2, y - 2, glow, f + i * 3, off); });
  });
  const m = plan.meeting;
  for (const s of m.seats) add(s.y * T + 1, () => FURNITURE.chair(cv, s.x * T - 1, s.y * T - 2, chair));
  add((m.table.y + m.table.h) * T - 0.5, () => FURNITURE.table(cv, m.table.x * T, m.table.y * T + 1, m.table.w * T, 2 * T - 1, pal));
  for (const s of plan.sofas) {
    add((s.y + 1) * T + 1, () => FURNITURE.sofaBack(cv, s.x * T, s.y * T + 1, pal));
    add((s.y + 2) * T - 0.5, () => FURNITURE.sofaFront(cv, s.x * T, s.y * T + 1, pal));
  }
  if (plan.table) add((plan.table.y + 1) * T, () => FURNITURE.coffeeTable(cv, plan.table.x * T, plan.table.y * T, pal, f));
  for (const b of plan.beds) {
    add(b.y * T + 1, () => FURNITURE.bedBack(cv, (b.x - 1) * T, b.y * T - 3, pal));
    add(b.y * T + 3.5, () => FURNITURE.bedFront(cv, (b.x - 1) * T, b.y * T - 3, pal));
  }
  for (const p of plan.plants) add((p.y + 2) * T - 1, () => FURNITURE.plant(cv, p.x * T - 1, p.y * T, f));
  add((plan.cooler.y + 2) * T - 1, () => FURNITURE.cooler(cv, plan.cooler.x * T - 1, plan.cooler.y * T));

  // Characters.
  const people = [];
  const sel = ui.selKey;
  for (const e of office.agents.values()) {
    if (!e.a) continue;
    const a = e.a;
    const g = e.goal || {};
    const arrived = !e.path.length && !e.moving;
    let pose = e.moving ? 'walk' : g.pose || 'stand';
    if (pose === 'walk' && !e.moving) pose = 'stand';
    const sitting = arrived && SEAT_STATES.has(pose);
    const dir = e.moving ? e.dir : arrived ? g.face || 'down' : e.dir;
    const look = lookFor(a);
    const opts = {
      dir, pose: sitting ? pose : e.moving ? 'walk' : 'stand', step: e.moving ? ((e.x + e.y) >> 1) % 2 : a.needsYou ? (f >> 1) % 2 : 0,
      hold: a.looping && !e.leaving, wave: a.needsYou && arrived, mouth: a.needsYou || a.state === 'done',
      blink: ((f + (a.seed || 0)) % 41) < 2,
    };
    const spr = a.isSub ? mapMini(look, opts) : mapChar(look, opts);
    // Sitting characters sink into their seat so the desk, sofa or blanket hides their legs.
    const sink = sitting ? (g.bed ? 3 : g.sofa ? 2 : g.desk ? 1 : a.isSub ? 1 : 3) : 0;
    const sx = e.x - (spr.w >> 1);
    const sy = e.y - spr.h + 2 + sink;
    if (e.key === sel) add(e.y - 0.6, () => ring(cv, e.x, e.y, theme.accent, f));
    // In bed only the head and shoulders show above the blanket.
    const clipY = sitting && g.bed ? e.y - 1 : Infinity;
    add(e.y, () => paste(cv, spr, sx, sy, clipY));
    people.push({ e, a, x: sx, y: sy + (a.isSub ? 1 : 2), w: spr.w, h: spr.h - (a.isSub ? 1 : 2), top: floorTop(plan, Math.floor(e.x / T), Math.floor(e.y / T)) });
  }
  const extras = [];
  for (const p of office.pets) {
    const spr = mapPet(p.kind, p.coat, { mode: p.mode, step: ((p.x >> 1) + (p.y >> 1)) % 2, dir: p.dir });
    add(p.y + 0.2, () => paste(cv, spr, p.x - (spr.w >> 1), p.y - spr.h + 2));
    const top = floorTop(plan, Math.floor(p.x / T), Math.floor(p.y / T));
    if (p.alert && (f >> 2) % 2) extras.push(() => paste(cv, bubble('heart', '#ffffff', '#ff5c8a'), p.x + 1, Math.max(top, p.y - spr.h - 5)));
    if (p.mode === 'sleep') extras.push(() => zz(cv, p.x + 3, Math.max(top + 2, p.y - 8), f, true));
  }
  items.sort((p, q) => p.key - q.key).forEach((it) => it.draw());
  for (const b of people) drawBubble(cv, b, f);
  for (const x of extras) x();
  return { cv, people };
}

const chairColor = (theme) => ({ space: '#5d6a8a', night: '#4a5788', cafe: '#8a5a3a' }[theme.name] || '#6f84b8');

// Pastes a sprite's pixels onto the canvas.
function paste(cv, spr, x, y, maxY = Infinity) {
  for (let yy = 0; yy < spr.h && y + yy <= maxY; yy++) for (let xx = 0; xx < spr.w; xx++) {
    const c = spr.p[yy * spr.w + xx];
    if (c) cv.set(x + xx, y + yy, c);
  }
}

// A pulsing oval under the selected character's feet.
function ring(cv, x, y, color, f) {
  const c = (f >> 2) % 2 ? color : shade(color, -0.25);
  for (let dx = -3; dx <= 3; dx++) cv.set(x + dx, y + 2, c);
  for (const dx of [-5, -4, 4, 5]) cv.set(x + dx, y + 1, c);
  for (let dx = -3; dx <= 3; dx++) cv.set(x + dx, y - 1, shade(c, 0.3));
  for (const dx of [-4, 4]) cv.set(x + dx, y, c);
}

// Two little z's drifting up (one for pets).
function zz(cv, x, y, f, small = false) {
  const p = (f >> 2) % 4;
  const z = (zx, zy) => cv.stamp(['zzz', '.z.', 'zzz'], zx, zy, { z: '#9cc8ff' });
  z(x + (p > 1 ? 1 : 0), y - (p >> 1));
  if (!small && p > 0) z(x + 3, y - 4 - (p >> 1));
}

// The state bubble above a character, kept below the wall of its room: when there is no
// room above the head it sits beside it instead.
export function bubbleAt(b, bh = 8, bounce = 0) {
  let bx = b.x + b.w - 5;
  let by = b.y - 7 + bounce;
  if (by < b.top) { by = b.top; bx = b.x + b.w - 1; }
  return { x: bx, y: by, w: 7, h: bh };
}

function drawBubble(cv, b, f) {
  const { a, e } = b;
  if (e.leaving) return;
  const st = a.state;
  let spr = null;
  if (st === 'approval') spr = bubble('!', '#ffd23f', '#1f1830');
  else if (st === 'asking') spr = bubble('?', '#6fb3ff', '#ffffff');
  else if (a.looping) spr = null;
  else if (st === 'done') spr = bubble('heart', '#ffffff', '#ff5c8a');
  else if (st === 'thinking') spr = bubble(`dots${1 + ((f >> 2) % 3)}`, '#ffffff', '#6b7080');
  else if (st === 'delegating' && !a.isSub) spr = bubble('arrow', '#ffffff', '#9b6cf0');
  const at = bubbleAt(b, 8, a.needsYou ? (f >> 1) % 2 : 0);
  if (spr) paste(cv, spr, at.x, at.y);
  if (st === 'sleeping') zz(cv, at.x + 1, Math.max(b.top + 4, at.y + 4), f);
  if (a.looping) {
    for (let i = 0; i < 3; i++) {
      const ang = f * 0.6 + i * 2.094;
      cv.set(b.x + (b.w >> 1) + Math.round(Math.cos(ang) * 4), Math.max(b.top, b.y + 1 + Math.round(Math.sin(ang) * 1.5)), '#ffd23f');
    }
  }
  if (a.mood === 'sweat' && !a.looping) cv.set(b.x + b.w - 2, b.y + 3 + ((f >> 1) % 2), '#7cc8ff');
}

// ---------------------------------------------------------------- the view

// Map viewport: the screen area for the plan (cells) and its size in plan pixels.
export function mapViewport(cols, rows, zoom = 1, roster = cols >= ROSTER_MIN_COLS) {
  const mapCols = roster ? cols - ROSTER_W - 1 : cols;
  const cellRows = Math.max(1, rows - 3);
  const z = zoom === 2 ? 2 : 1;
  return { x: 0, y: 1, cols: mapCols, rows: cellRows, z, pw: Math.floor(mapCols / z), ph: Math.floor((cellRows * 2) / z), roster };
}

// Makes sure ui.office has a plan sized to these agents (rebuilt when they change).
export function prepareOffice(ui, agents, cols, rows) {
  const vp = mapViewport(cols, rows, ui.mapZoom);
  if (!ui.office) ui.office = new Office(7);
  const office = ui.office;
  const spec = officeSpec(agents, ui.cfg || DEFAULTS, office.spec);
  office.spec = spec;
  const vw = Math.floor(vp.pw / T);
  const vh = Math.floor(vp.ph / T);
  const key = `${vw}x${vh}:${JSON.stringify(spec)}`;
  if (key !== office.planKey) office.setPlan(buildPlan(spec, vw, vh), key);
  return vp;
}

export function drawMap(scr, agents, ui, lookFor) {
  header(scr, agents, ui);
  const vp = prepareOffice(ui, agents, scr.cols, scr.rows);
  const office = ui.office;
  const theme = getTheme(ui.theme);
  const sel = agents[ui.sel];
  ui.selKey = sel?.key;
  const kinds = ui.pets ? ui.pets.pets.map((p) => p.kind).slice(0, 1) : [];
  office.update(ui.frame, agents, kinds);
  const { cv, people } = renderOffice(office, ui, lookFor, ui.theme, vp.z);

  // Camera: centre an office that fits, else follow the selected agent.
  const e = sel && office.agents.get(sel.key);
  const cam = (size, view, at, prev) => {
    if (size <= view) return -Math.floor((view - size) / 2);
    const want = Math.max(0, Math.min(size - view, Math.round(at - view / 2)));
    if (prev == null || Math.abs(prev - want) > view) return want;
    return prev + Math.sign(want - prev) * Math.min(Math.abs(want - prev), 3);
  };
  const c = office.cam || {};
  const same = c.z === vp.z && c.w === cv.w && c.h === cv.h;
  const cx = cam(cv.w, vp.pw, e ? e.x : cv.w / 2, same ? c.x : null);
  const cy = cam(cv.h, vp.ph, e ? e.y - 6 : cv.h / 2, same ? c.y : null);
  office.cam = { x: cx, y: cy, z: vp.z, w: cv.w, h: cv.h };
  const outside = theme.map.outside;
  for (let y = 0; y < vp.ph; y++) for (let x = 0; x < vp.pw; x++) {
    const col = cv.get(cx + x, cy + y) || outside;
    for (let sy = 0; sy < vp.z; sy++) for (let sx = 0; sx < vp.z; sx++) scr.px(vp.x + x * vp.z + sx, vp.y * 2 + y * vp.z + sy, col);
  }
  const toScreen = (px, py) => ({ col: vp.x + (px - cx) * vp.z, row: Math.floor((vp.y * 2 + (py - cy) * vp.z) / 2) });
  const inMap = (col, row, w) => row >= vp.y && row < vp.y + vp.rows && col >= vp.x && col + w <= vp.x + vp.cols;
  // Project signs and room labels on the walls.
  const texts = [];
  for (const t of wallTexts(office.plan, vp.z, ui.cfg || DEFAULTS)) {
    const p = toScreen(t.x0, t.y + 3);
    const col = Math.round(p.col);
    if (!inMap(col, p.row, t.text.length)) continue;
    texts.push({ row: p.row, c0: col, c1: col + t.text.length });
    if (t.kind === 'sign') scr.text(col, p.row, t.text, DARK, theme.accent, true);
    else scr.text(col, p.row, t.text, shade(theme.map.wall, -0.45), theme.map.wall);
  }
  nameTag(scr, sel, people, vp, toScreen, inMap, texts);
  if (vp.roster) drawRoster(scr, agents, ui, lookFor, vp, theme);
  footer(scr, ui, agents);
  if (!vp.roster || !conflictLine(agents)) infoLine(scr, sel, ui, vp);
  paintBackground(scr, theme, ui.frame);
  finishText(scr, theme);
}

// The selected agent's name: above its head when that covers nobody, else below its
// feet, kept inside the map.
export function tagPlace(name, me, others, toScreen, inMap, texts = []) {
  const box = (b) => {
    const a = toScreen(b.x, b.y);
    const z = toScreen(b.x + b.w, b.y + b.h);
    return { c0: a.col, c1: z.col, r0: a.row, r1: z.row };
  };
  const mine = box(me);
  const mid = Math.round((mine.c0 + mine.c1) / 2 - name.length / 2);
  const hits = (row, col) => others.some((o) => { const b = box(o); return row >= b.r0 && row <= b.r1 && col < b.c1 && col + name.length > b.c0; })
    || texts.some((t) => t.row === row && col < t.c1 + 1 && col + name.length > t.c0 - 1);
  for (const row of [mine.r0 - 1, mine.r1 + 1, mine.r1 + 2]) {
    for (const shift of [0, -name.length, name.length]) {
      let col = mid + shift;
      if (!inMap(col, row, name.length)) col = Math.max(0, col);
      if (inMap(col, row, name.length) && !hits(row, col)) return { row, col };
    }
  }
  return null;
}

function nameTag(scr, a, people, vp, toScreen, inMap, texts) {
  const me = a && people.find((p) => p.a.key === a.key);
  if (!me) return;
  const name = clip(a.name, 16);
  const clampIn = (col, row, w) => inMap(Math.min(Math.max(col, vp.x), vp.x + vp.cols - w), row, w);
  const at = tagPlace(name, me, people.filter((p) => p !== me), toScreen, (col, row, w) => inMap(col, row, w) || clampIn(col, row, w), texts);
  if (!at) return;
  const col = Math.min(Math.max(at.col, vp.x), vp.x + vp.cols - name.length);
  const color = STATE_COLORS[a.state] || GREY;
  scr.text(col, at.row, name, DARK, color, true);
}

// The selected agent in one line at the bottom of the map.
function infoLine(scr, a, ui, vp) {
  if (!a) return;
  const y = scr.rows - 2;
  const w = vp.roster ? vp.cols : scr.cols;
  scr.fill(0, y, w, null);
  const color = STATE_COLORS[a.state] || GREY;
  let x = 1 + scr.text(1, y, `▸ ${a.name}`, color, null, true);
  x += 1 + scr.text(x + 1, y, STATE_LABELS[a.state], color, null, a.needsYou);
  if (a.looping) x += 1 + scr.text(x + 1, y, '↻ looping', '#ff9a4d', null, true);
  if (a.detail) x += 1 + scr.text(x + 1, y, clip(a.detail, Math.max(0, w - x - 12)), GREY);
  if (a.ctxPct != null && x + 10 < w) scr.text(x + 2, y, `ctx ${a.ctxPct}%`, ctxColor(a.ctxPct, ui.cfg || DEFAULTS));
}

// Roster on the right: face, name, state and context for everyone, selection highlighted.
function drawRoster(scr, agents, ui, lookFor, vp, theme) {
  const x0 = vp.cols + 1;
  const w = scr.cols - x0;
  for (let y = 1; y < scr.rows - 2; y++) scr.fill(x0 - 1, y, w + 1, null);
  for (let y = 1; y < scr.rows - 2; y++) { scr.px(x0 - 1, y * 2, theme.map.wallCap); scr.px(x0 - 1, y * 2 + 1, theme.map.wallCap); }
  scr.text(x0 + 1, 1, ` Agents ${agents.filter((a) => !a.isSub).length} `, DARK, theme.accent, true);
  const per = 2;
  const top = 3;
  const fit = Math.max(1, Math.floor((scr.rows - 3 - top) / per));
  ui.rosterScroll = ui.rosterScroll || 0;
  if (ui.sel < ui.rosterScroll) ui.rosterScroll = ui.sel;
  if (ui.sel >= ui.rosterScroll + fit) ui.rosterScroll = ui.sel - fit + 1;
  ui.rosterScroll = Math.max(0, Math.min(ui.rosterScroll, Math.max(0, agents.length - fit)));
  agents.slice(ui.rosterScroll, ui.rosterScroll + fit).forEach((a, k) => {
    const i = ui.rosterScroll + k;
    const y = top + k * per;
    const ind = a.isSub ? 2 : 0;
    const cv = new Canvas(6, 4);
    drawFaceIcon(cv, lookFor(a), { ...a, frame: ui.frame });
    for (let py = 0; py < 4; py++) for (let px = 0; px < 6; px++) { const c = cv.get(px, py); if (c) scr.px(x0 + 1 + ind + px, y * 2 + py, c); }
    const color = STATE_COLORS[a.state] || GREY;
    const nx = x0 + 8 + ind;
    const nw = w - 9 - ind;
    if (i === ui.sel) { scr.fill(nx - 1, y, nw + 1, color); scr.text(nx, y, clip(a.name, nw), DARK, color, true); }
    else scr.text(nx, y, clip(a.name, nw), null, null, true);
    const label = a.looping ? '↻ looping' : `● ${SHORT_LABELS[a.state] || a.state}`;
    const pct = a.ctxPct == null ? '' : `${a.ctxPct}%`;
    scr.text(nx, y + 1, clip(label, nw - pct.length - 1), a.looping ? '#ff9a4d' : color, null, a.needsYou || a.looping);
    if (pct) scr.text(x0 + w - pct.length - 1, y + 1, pct, ctxColor(a.ctxPct, ui.cfg || DEFAULTS));
  });
  const more = agents.length - fit - ui.rosterScroll;
  if (more > 0) scr.text(x0 + 1, scr.rows - 3, `↓ ${more} more`, GREY);
}

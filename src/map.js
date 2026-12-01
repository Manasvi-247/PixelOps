// The office map: a top-down floor plan (work room, meeting room, lounge, entrance hall)
// drawn with half-block pixels. Characters walk between spots that follow their state,
// using BFS on a walkable tile grid; their positions live in an Office kept on the ui.

import { Canvas, drawFaceIcon } from './sprites.js';
import { STATE_COLORS, STATE_LABELS, shade } from './palette.js';
import { getTheme, paintBackground, finishText } from './themes.js';
import { mapChar, mapMini, mapPet, bubble, FURNITURE, WALL_DECOR } from './mapsprites.js';
import { header, footer, clip, ctxColor, conflictLine, SHORT_LABELS } from './render.js';
import { DEFAULTS } from './config.js';

export const T = 4; // pixels per tile
const GREY = '#8b90a0';
const DARK = '#1b1622';
const UNIT_W = 4; // desk 3 tiles + a 1-tile gap
const UNIT_H = 4; // seat, desk (2), aisle
export const ROSTER_MIN_COLS = 90;
const ROSTER_W = 24;

// ---------------------------------------------------------------- floor plan

// Tile kinds in plan.grid.
const WALL = 1, FACE = 2, FLOOR = 3, DOOR = 4;

// Builds the plan for a viewport of vw x vh tiles with room for `desks` desks.
// Top band: the work room. Bottom band: meeting room | lounge | hall, with doors between
// rooms and a front door in the hall. Every coordinate is in tiles.
export const desksPerRow = (vw) => Math.max(1, Math.floor((Math.max(21, vw) - 4) / UNIT_W));

export function buildPlan(vw, vh, desks = 1) {
  const tw = Math.max(21, vw);
  const workW = tw - 2;
  const perRow = desksPerRow(vw);
  const deskRows = Math.max(1, Math.ceil(Math.max(1, desks) / perRow));
  const minWorkH = deskRows * UNIT_H + 1;
  const minBottomH = 5;
  const minTh = 2 + minWorkH + 2 + minBottomH + 1;
  const th = Math.max(minTh, vh);
  const extra = th - minTh;
  const workH = minWorkH + Math.floor(extra / 2);
  const bottomH = minBottomH + extra - Math.floor(extra / 2);
  const by = 2 + workH; // interior wall rows by, by + 1
  const y0 = by + 2; // first floor row of the bottom rooms
  const grid = new Uint8Array(tw * th).fill(WALL);
  const kind = new Array(tw * th).fill(null); // floor texture per tile
  const set = (x, y, v, k) => { grid[y * tw + x] = v; if (k !== undefined) kind[y * tw + x] = k; };
  for (let x = 0; x < tw; x++) { set(x, 0, FACE); set(x, 1, FACE); set(x, by, FACE); set(x, by + 1, FACE); }

  // Bottom band widths: meeting >= 7, lounge >= 6, hall >= 4; spare goes mostly to the lounge.
  const inner = tw - 4;
  const spare = inner - 17;
  const meetW = 7 + Math.floor(spare / 4);
  const hallW = 4 + Math.floor(spare / 4);
  const loungeW = inner - meetW - hallW;
  const room = (name, x0, ry0, w, h, tex) => {
    for (let y = ry0; y < ry0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, FLOOR, tex);
    return { name, x0, y0: ry0, x1: x0 + w - 1, y1: ry0 + h - 1 };
  };
  const rooms = {
    work: room('work', 1, 2, workW, workH, 'wood'),
    meeting: room('meeting', 1, y0, meetW, bottomH, 'tile'),
    lounge: room('lounge', meetW + 2, y0, loungeW, bottomH, 'carpet'),
    hall: room('hall', meetW + loungeW + 3, y0, hallW, bottomH, 'hall'),
  };
  const { meeting: M, lounge: L, hall: H, work: W } = rooms;
  const blocked = new Set();
  const block = (x, y) => blocked.add(y * tw + x);
  const doors = [];
  const door = (x, y, w, h, tex) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, DOOR, tex);
    doors.push({ x, y, w, h });
  };
  // Doors: work to meeting and hall, meeting and hall to the lounge, the lounge to work if wide.
  door(M.x0 + 1, by, 2, 2, 'tile');
  door(H.x0 + Math.max(0, Math.floor((hallW - 2) / 2)), by, 2, 2, 'hall');
  door(M.x1 + 1, th - 3, 1, 2, 'tile');
  door(L.x1 + 1, th - 3, 1, 2, 'carpet');
  const sofaN = Math.max(1, Math.floor((loungeW - (loungeW >= 9 ? 2 : 0)) / 6));
  const sofaX0 = L.x0 + (loungeW >= 9 ? 2 : 0) + Math.floor((loungeW - (loungeW >= 9 ? 2 : 0) - sofaN * 6 + 1) / 2);
  if (loungeW >= 9) door(L.x0, by, 2, 2, 'carpet');
  const frontX = H.x0 + Math.max(0, Math.floor((hallW - 2) / 2));
  const front = { x: frontX, y: th - 1, w: 2 };

  // Work room desks, centred, one unit per desk.
  const used = perRow * UNIT_W - 1;
  const dx0 = W.x0 + Math.max(1, Math.floor((workW - used) / 2));
  const deskList = [];
  for (let r = 0; r < deskRows; r++) {
    for (let c = 0; c < perRow; c++) {
      const x = dx0 + c * UNIT_W;
      const sy = W.y0 + r * UNIT_H;
      for (let xx = x; xx < x + 3; xx++) { block(xx, sy + 1); block(xx, sy + 2); }
      const seat = { x: x + 1, y: sy };
      const aisle = sy + 3;
      deskList.push({
        x, y: sy + 1, seat,
        pace: [{ x: x, y: aisle }, { x: x + 2, y: aisle }],
        loop: [{ x: x, y: aisle }, { x: x + 2, y: aisle }, { x: x + 2, y: aisle + 1 }, { x: x, y: aisle + 1 }],
      });
    }
  }
  // Meeting table: 5 x 2 tiles with three seats behind it and one on each side.
  const tx = M.x0 + Math.floor((meetW - 5) / 2);
  const ty = M.y0 + 2;
  for (let yy = ty; yy < ty + 2; yy++) for (let xx = tx; xx < tx + 5; xx++) block(xx, yy);
  const meetSeats = [
    { x: tx, y: ty - 1, face: 'down' }, { x: tx + 2, y: ty - 1, face: 'down' }, { x: tx + 4, y: ty - 1, face: 'down' },
    { x: tx - 1, y: ty, face: 'right' }, { x: tx + 5, y: ty, face: 'left' },
  ].filter((s) => s.x >= M.x0 && s.x <= M.x1);
  // Lounge: sofas against the wall, a coffee table in front of each.
  const sofas = [];
  for (let i = 0; i < sofaN; i++) {
    const sx = sofaX0 + i * 6;
    if (sx + 4 > L.x1) break;
    for (let xx = sx; xx < sx + 5; xx++) block(xx, L.y0);
    block(sx, L.y0 + 1); block(sx + 4, L.y0 + 1);
    const table = { x: sx + 1, y: L.y0 + 3 };
    for (let xx = sx + 1; xx < sx + 4; xx++) block(xx, table.y);
    sofas.push({ x: sx, y: L.y0, seats: [{ x: sx + 1, y: L.y0 + 1 }, { x: sx + 3, y: L.y0 + 1 }], table });
  }
  // Plants in corners that no door or path needs.
  const plants = [];
  const plant = (x, y) => { if (grid[y * tw + x] === FLOOR && !blocked.has(y * tw + x)) { block(x, y); plants.push({ x, y }); } };
  plant(W.x1, W.y0);
  plant(W.x0, W.y0);
  plant(L.x1, L.y1);
  if (hallW >= 5) plant(H.x1, H.y0);
  // Waiting spots: on the mat in front of the door, then filling the hall.
  const wait = [{ x: frontX, y: H.y1 }, { x: frontX + 1, y: H.y1 }];
  const plan = {
    tw, th, by, grid, kind, rooms, doors, front, desks: deskList, perRow, deskRows,
    meeting: { table: { x: tx, y: ty, w: 5, h: 2 }, seats: meetSeats },
    sofas, plants, blocked,
  };
  plan.walk = new Uint8Array(tw * th);
  for (let i = 0; i < tw * th; i++) plan.walk[i] = (grid[i] === FLOOR || grid[i] === DOOR) && !blocked.has(i) ? 1 : 0;
  plan.wait = spread([wait[0], ...spotsIn(plan, H, wait[0])]);
  plan.petSpot = spotsIn(plan, H, wait[0]).find((s) => plan.wait.slice(0, 2).every((w) => Math.abs(w.x - s.x) >= 2 || Math.abs(w.y - s.y) >= 2)) || plan.spawn;
  plan.meeting.extra = spread(spotsIn(plan, M, { x: tx + 2, y: ty + 2 }), meetSeats);
  plan.lounge = spread(spotsIn(plan, L, { x: L.x0 + Math.floor(loungeW / 2), y: L.y1 }), sofas.flatMap((so) => so.seats));
  plan.spawn = { x: frontX, y: H.y1 };
  return plan;
}

// Orders spots so the first ones are at least two tiles apart (people do not stand inside
// each other), then the rest; spots in `avoid` (seats) are dropped.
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
  return out.sort((a, b) => Math.abs(a.x - from.x) + Math.abs(a.y - from.y) - Math.abs(b.x - from.x) - Math.abs(b.y - from.y) || a.y - b.y || a.x - b.x);
}

export const walkable = (plan, x, y) => x >= 0 && y >= 0 && x < plan.tw && y < plan.th && plan.walk[y * plan.tw + x] === 1;

export function roomAt(plan, x, y) {
  for (const r of Object.values(plan.rooms)) if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return r.name;
  return null;
}

export const isDoor = (plan, x, y) => plan.grid[y * plan.tw + x] === DOOR;

// Breadth-first search over walkable tiles. Returns the tiles after `a` up to `b`,
// [] when already there, or null when `b` cannot be reached.
export function findPath(plan, a, b) {
  if (!walkable(plan, b.x, b.y)) return null;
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
      if (!walkable(plan, nx, ny)) continue;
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
export function nearestWalkable(plan, x, y) {
  x = Math.max(0, Math.min(plan.tw - 1, x));
  y = Math.max(0, Math.min(plan.th - 1, y));
  for (let r = 0; r < plan.tw + plan.th; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) + Math.abs(dy) !== r) continue;
      if (walkable(plan, x + dx, y + dy)) return { x: x + dx, y: y + dy };
    }
  }
  return plan.spawn;
}

// ---------------------------------------------------------------- goals

const DESK_STATES = new Set(['typing', 'reading', 'running']);

// Where every agent should be: { key: { route: [tiles], pose, face, pause, area } }.
// Desks stay with an agent while it is in the office; shared seats are handed out in
// agent order, keeping last frame's seat when it is still free.
export function planGoals(plan, agents, office, frame = 0) {
  const goals = new Map();
  const live = new Set(agents.filter((a) => !a.isSub).map((a) => a.key));
  for (const [k, i] of office.desks) if (!live.has(k) || i >= plan.desks.length) office.desks.delete(k);
  const taken = new Set(office.desks.values());
  for (const a of agents) {
    if (a.isSub || office.desks.has(a.key)) continue;
    let i = 0;
    while (taken.has(i)) i++;
    office.desks.set(a.key, i);
    taken.add(i);
  }
  const pools = {
    meeting: [...plan.meeting.seats.map((s) => ({ ...s, seat: true })), ...plan.meeting.extra],
    sofa: [...plan.sofas.flatMap((s) => s.seats.map((q) => ({ ...q, seat: true, face: 'down' }))), ...plan.lounge],
    wait: plan.wait,
  };
  const usedSpots = new Set();
  const claim = (a, pool) => {
    const prev = office.agents.get(a.key)?.spot;
    const list = pools[pool];
    const id = (s) => `${s.x},${s.y}`;
    let s = prev && list.find((q) => id(q) === prev && !usedSpots.has(id(q)));
    if (!s) s = list.find((q) => !usedSpots.has(id(q))) || list[list.length - 1];
    usedSpots.add(id(s));
    return s;
  };
  // Seats first go to the agents already sitting in them, so newcomers do not steal them.
  const order = [...agents].sort((x, y) => (office.agents.get(y.key)?.spot ? 1 : 0) - (office.agents.get(x.key)?.spot ? 1 : 0));
  for (const a of order) {
    const desk = plan.desks[office.desks.get(a.key)] || plan.desks[0];
    let g;
    if (a.isSub || a.state === 'delegating') {
      const s = claim(a, 'meeting');
      g = { route: [s], pose: s.seat ? 'sit' : 'stand', face: s.face || 'up', area: 'meeting', spot: `${s.x},${s.y}` };
    } else if (a.needsYou) {
      const s = claim(a, 'wait');
      g = { route: [s], pose: 'stand', face: 'down', area: 'wait', spot: `${s.x},${s.y}` };
    } else if (a.looping) {
      g = { route: desk.loop, pose: 'walk', face: 'down', pause: 0, area: 'desk' };
    } else if (a.state === 'done' || a.state === 'sleeping') {
      const s = claim(a, 'sofa');
      const nap = a.state === 'sleeping';
      g = { route: [s], pose: s.seat ? (nap ? 'nap' : 'sit') : nap ? 'nap' : 'stand', face: 'down', area: 'lounge', spot: `${s.x},${s.y}`, sofa: !!s.seat };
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
    for (const e of [...this.agents.values(), ...this.pets]) {
      const t = tileOf(e);
      const n = walkable(plan, t.x, t.y) ? t : nearestWalkable(plan, t.x, t.y);
      Object.assign(e, tileFoot(n), { path: [], goalKey: '' });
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
      this.agents.set(a.key, { key: a.key, x: 0, y: 0, path: [], goalKey: '', ri: 0, wait: 0, dir: 'down', moving: false, fresh: !this.started });
      Object.assign(this.agents.get(a.key), tileFoot(plan.spawn));
    }
    for (const [k, e] of this.agents) {
      if (byKey.has(k)) { e.a = byKey.get(k); e.leaving = false; } else e.leaving = true;
    }
    this.syncPets(petKinds);
    while (this.frame < frame) {
      this.frame++;
      const goals = planGoals(plan, agents, this, this.frame);
      for (const e of this.agents.values()) {
        if (e.leaving) { this.leave(e); continue; }
        const g = goals.get(e.key);
        if (e.fresh) { Object.assign(e, tileFoot(g.route[0]), { fresh: false }); }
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
      const start = this.plan.lounge[i % this.plan.lounge.length] || this.plan.spawn;
      return { kind, i, coat: (this.seed + i * 5) % 7, rng: (this.seed * 1013 + i * 7919) | 0, ...tileFoot(start), path: [], mode: 'sit', until: 0, dir: 1, alert: false };
    });
  }

  // Pets wander the whole office, sit by the waiting mat when someone needs you and
  // nap in the lounge when everyone is asleep.
  stepPet(p, agents) {
    const plan = this.plan;
    const f = this.frame;
    const needy = agents.some((a) => a.needsYou && !a.isSub);
    const asleep = !agents.length || agents.every((a) => a.state === 'sleeping');
    let target = null;
    let rest = null;
    if (needy && p.i === 0) { target = plan.petSpot; rest = 'sit'; }
    else if (asleep) { target = plan.lounge[p.i % plan.lounge.length]; rest = 'sleep'; }
    p.alert = !!(target && rest === 'sit');
    if (target) {
      const t = tileOf(p);
      if (p.target !== `${target.x},${target.y}`) { p.target = `${target.x},${target.y}`; p.path = findPath(plan, t, target) || []; }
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
        const spots = [plan.lounge, plan.wait, plan.meeting.extra][Math.floor(rand(p) * 3)].concat(plan.desks.map((d) => d.pace[0]));
        const goal = spots[Math.floor(rand(p) * spots.length)];
        p.path = findPath(plan, tileOf(p), goal) || [];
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

// Static layers of the plan: floors, walls, doors, the wall decorations' frames.
function drawBase(plan, theme, f) {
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
      else if (g === FACE) c = facePx(plan, tx, ty, py, pal);
      else c = sidePx(plan, tx, ty, px, py, pal);
      cv.set(x, y, c);
    }
  }
  // Door frames on the interior wall, a front door and its mat.
  for (const d of plan.doors) {
    if (d.h === 2 && d.w === 2) for (const x of [d.x * T - 1, (d.x + d.w) * T]) for (let y = d.y * T; y < (d.y + 2) * T; y++) cv.set(x, y, pal.wallCap);
  }
  const fd = plan.front;
  for (let y = fd.y * T; y < fd.y * T + T; y++) cv.span(y, fd.x * T, fd.x * T + fd.w * T - 1, y === fd.y * T ? shade(pal.door, 0.3) : pal.door);
  cv.set(fd.x * T + fd.w * T - 3, fd.y * T + 2, '#ffd23f');
  FURNITURE.mat(cv, fd.x * T - 1, (fd.y - 1) * T, fd.w * T + 2, T, pal.mat);
  // Rugs under the sofas.
  for (const s of plan.sofas) {
    const rx = s.x * T - 2, ry = (s.y + 1) * T, rw = 5 * T + 4, rh = 3 * T + 2;
    for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) {
      const edge = y === ry || y === ry + rh - 1 || x === rx || x === rx + rw - 1;
      if (cv.get(x, y)) cv.set(x, y, edge ? shade(pal.carpet[0], 0.25) : (x + y) % 4 === 0 ? shade(pal.carpet[0], 0.18) : shade(pal.carpet[0], 0.08));
    }
  }
  return cv;
}

function floorPx(kind, x, y, pal) {
  if (kind === 'wood') {
    // Planks 3 px tall with staggered joints.
    const row = Math.floor(y / 3);
    if (y % 3 === 2) return pal.wood[2];
    if ((x + row * 7) % 16 === 0) return pal.wood[2];
    return row % 2 ? pal.wood[0] : pal.wood[1];
  }
  if (kind === 'tile') return (Math.floor(x / T) + Math.floor(y / T)) % 2 ? pal.tile[0] : pal.tile[1];
  if (kind === 'carpet') return (x * 3 + y * 5) % 7 === 0 ? pal.carpet[1] : pal.carpet[0];
  if (kind === 'hall') return (Math.floor(x / 3) + Math.floor(y / 3)) % 2 ? pal.hall[0] : pal.hall[1];
  return pal.wood[0];
}

// A wall face: a dark cap, the wall, then a skirting line at the bottom.
function facePx(plan, tx, ty, py, pal) {
  const top = ty === 0 || ty === plan.by;
  const y = (top ? 0 : T) + py;
  if (y < 2) return pal.wallCap;
  if (y === 2 * T - 1) return pal.wallBase;
  return y === 2 ? shade(pal.wall, 0.12) : pal.wall;
}

// Side and outer walls: a cap with darker edges.
function sidePx(plan, tx, ty, px, py, pal) {
  if (ty === plan.th - 1) return py === 0 ? pal.wallBase : pal.wallCap;
  return px === 0 || px === T - 1 ? pal.wallCap : pal.wallSide;
}

// Wall decorations by room: shelves, windows and a clock in the work room, a whiteboard
// in the meeting room, pictures in the lounge, coats in the hall.
function wallDecor(plan) {
  const out = [];
  const place = (names, r, y) => {
    const w = r.x1 - r.x0 + 1;
    let x = r.x0 * T + 2;
    const right = (r.x1 + 1) * T - 2;
    const gap = Math.max(2, Math.floor((w * T - 4 - names.reduce((s, n) => s + WALL_DECOR[n].w, 0)) / Math.max(1, names.length)));
    for (const n of names) {
      const d = WALL_DECOR[n];
      if (x + d.w > right) break;
      out.push({ n, x, y });
      x += d.w + gap;
    }
  };
  const { work, meeting, lounge, hall } = plan.rooms;
  const per = Math.max(2, Math.floor((work.x1 - work.x0) * T / 18));
  const cycle = ['bookshelf', 'window', 'clock', 'window', 'bookshelf', 'poster', 'window', 'picture'];
  place(cycle.slice(0, per), work, 2);
  place(['whiteboard'], meeting, plan.by * T + 2);
  place(['picture', 'window', 'picture', 'poster'], lounge, plan.by * T + 2);
  place(['coats', 'clock'], hall, plan.by * T + 2);
  return out;
}

const SEAT_STATES = new Set(['sit', 'nap']);

// Draws the office into a canvas the size of the plan: furniture and characters sorted
// by their feet so nearer things cover farther ones, then bubbles on top.
export function renderOffice(office, ui, lookFor, themeName) {
  const plan = office.plan;
  const theme = getTheme(themeName);
  const pal = theme.map;
  const f = ui.frame;
  const ck = `${office.planKey}|${theme.name}`;
  if (!baseCache.has(ck)) { if (baseCache.size > 8) baseCache.clear(); baseCache.set(ck, drawBase(plan, theme, f)); }
  const base = baseCache.get(ck);
  const cv = new Canvas(base.w, base.h);
  cv.p = base.p.slice();
  for (const d of wallDecor(plan)) WALL_DECOR[d.n].draw(cv, d.x, d.y, f, theme.name);

  const items = [];
  const add = (key, draw) => items.push({ key, draw });
  // Desks with their monitors and chairs; a desk glows in its owner's state colour.
  const owner = new Map([...office.desks].map(([k, i]) => [i, office.agents.get(k)]));
  plan.desks.forEach((d, i) => {
    const e = owner.get(i);
    const a = e?.a;
    const home = e && !e.leaving && e.goal?.area === 'desk';
    const off = !a || e.leaving || !home;
    const glow = off ? '#2a3040' : a.state === 'idle' ? shade(STATE_COLORS.idle, -0.2) : STATE_COLORS[a.state] || GREY;
    const x = d.x * T;
    const y = d.y * T + 2;
    add(d.seat.y * T + 2, () => FURNITURE.chair(cv, x + 2, d.seat.y * T, chairColor(theme)));
    add(d.y * T + 7.5, () => { FURNITURE.desk(cv, x, y, pal); FURNITURE.monitor(cv, x + 2, y - 2, glow, f + i * 3, off); });
  });
  // Meeting table and its chairs.
  const m = plan.meeting;
  for (const s of m.seats) add(s.y * T + 2, () => FURNITURE.chair(cv, s.x * T - 1, s.y * T, chairColor(theme)));
  add((m.table.y + m.table.h) * T - 0.5, () => FURNITURE.table(cv, m.table.x * T, m.table.y * T + 1, m.table.w * T, 2 * T - 1, pal));
  // Sofas in two layers around their sitters, coffee tables, plants.
  for (const s of plan.sofas) {
    add((s.y + 1) * T + 1, () => FURNITURE.sofaBack(cv, s.x * T, s.y * T + 1, pal));
    add((s.y + 2) * T - 0.5, () => FURNITURE.sofaFront(cv, s.x * T, s.y * T + 1, pal));
    add((s.table.y + 1) * T, () => FURNITURE.coffeeTable(cv, s.table.x * T, s.table.y * T, pal, f));
  }
  for (const p of plan.plants) add((p.y + 1) * T - 1, () => FURNITURE.plant(cv, p.x * T - 1, p.y * T - 4, f));
  if (plan.rooms.hall.x1 - plan.rooms.hall.x0 >= 4) {
    const h = plan.rooms.hall;
    add((h.y0 + 1) * T, () => FURNITURE.cooler(cv, h.x0 * T, h.y0 * T - 3));
  }

  // Characters.
  const bubbles = [];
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
    const step = e.moving ? ((e.x + e.y) >> 1) % 2 : 0;
    const look = lookFor(a);
    const opts = {
      dir, pose: sitting ? pose : e.moving ? 'walk' : 'stand', step: e.moving ? step : a.needsYou ? (f >> 1) % 2 : 0,
      hold: a.looping && !e.leaving, wave: a.needsYou && arrived, mouth: a.needsYou || a.state === 'done',
      blink: ((f + (a.seed || 0)) % 41) < 2,
    };
    const spr = a.isSub ? mapMini(look, opts) : mapChar(look, opts);
    // Sitting characters sink into their seat so the desk or sofa hides their legs.
    const sink = sitting ? (g.sofa ? 2 : g.desk ? 1 : a.isSub ? 1 : 3) : 0;
    const sx = e.x - (spr.w >> 1);
    const sy = e.y - spr.h + 2 + sink + (pose === 'nap' && !a.isSub ? 1 : 0);
    if (e.key === sel) add(e.y - 0.6, () => ring(cv, e.x, e.y, theme.accent, f));
    add(e.y, () => paste(cv, spr, sx, sy));
    bubbles.push({ e, a, x: sx, y: sy, w: spr.w });
  }
  for (const p of office.pets) {
    const spr = mapPet(p.kind, p.coat, { mode: p.mode, step: ((p.x >> 1) + (p.y >> 1)) % 2, dir: p.dir });
    add(p.y + 0.2, () => paste(cv, spr, p.x - (spr.w >> 1), p.y - spr.h + 2));
    if (p.alert && (f >> 2) % 2) bubbles.push({ heart: true, x: p.x + 2, y: p.y - spr.h });
    if (p.mode === 'sleep') bubbles.push({ zz: true, x: p.x + 3, y: p.y - 8, f });
  }
  items.sort((p, q) => p.key - q.key).forEach((it) => it.draw());
  for (const b of bubbles) drawBubble(cv, b, f);
  return cv;
}

// Two little z's drifting up (one for small pets).
function zz(cv, x, y, f, small = false) {
  const p = (f >> 2) % 4;
  const z = (zx, zy) => cv.stamp(['zzz', '.z.', 'zzz'], zx, zy, { z: '#9cc8ff' });
  z(x + (p > 1 ? 1 : 0), y - (p >> 1));
  if (!small && p > 0) z(x + 3, y - 4 - (p >> 1));
}

const chairColor = (theme) => ({ space: '#5d6a8a', night: '#4a5788', cafe: '#8a5a3a' }[theme.name] || '#6f84b8');

// Pastes a sprite's pixels onto the canvas.
function paste(cv, spr, x, y) {
  for (let yy = 0; yy < spr.h; yy++) for (let xx = 0; xx < spr.w; xx++) {
    const c = spr.p[yy * spr.w + xx];
    if (c) cv.set(x + xx, y + yy, c);
  }
}

// A pulsing oval under the selected character's feet.
function ring(cv, x, y, color, f) {
  const c = (f >> 2) % 2 ? color : shade(color, -0.25);
  for (let dx = -3; dx <= 3; dx++) { cv.set(x + dx, y + 2, c); }
  for (const dx of [-5, -4, 4, 5]) cv.set(x + dx, y + 1, c);
  for (let dx = -3; dx <= 3; dx++) cv.set(x + dx, y - 1, shade(c, 0.3));
  for (const dx of [-4, 4]) cv.set(x + dx, y, c);
}

function drawBubble(cv, b, f) {
  if (b.heart) { paste(cv, bubble('heart', '#ffffff', '#ff5c8a'), b.x, b.y - 4); return; }
  if (b.zz) { zz(cv, b.x, b.y, f, true); return; }
  const { a, e } = b;
  if (e.leaving) return;
  const bx = b.x + b.w - 5;
  const bounce = (f >> 1) % 2;
  let spr = null;
  const st = a.state;
  if (st === 'approval') spr = bubble('!', '#ffd23f', '#1f1830');
  else if (st === 'asking') spr = bubble('?', '#6fb3ff', '#ffffff');
  else if (a.looping) spr = null;
  else if (st === 'done') spr = bubble('heart', '#ffffff', '#ff5c8a');
  else if (st === 'thinking') spr = bubble(`dots${1 + ((f >> 2) % 3)}`, '#ffffff', '#6b7080');
  else if (st === 'delegating' && !a.isSub) spr = bubble('arrow', '#ffffff', '#9b6cf0');
  if (spr) paste(cv, spr, bx, b.y - 6 + (a.needsYou ? bounce : 0));
  if (st === 'sleeping') zz(cv, bx + 1, b.y - 2, f);
  if (a.looping) {
    for (let i = 0; i < 3; i++) {
      const ang = f * 0.6 + i * 2.094;
      cv.set(b.x + (b.w >> 1) + Math.round(Math.cos(ang) * 4), b.y + 2 + Math.round(Math.sin(ang) * 1.5), '#ffd23f');
    }
  }
  if (a.mood === 'sweat' && !a.looping) cv.set(b.x + b.w - 2, b.y + 4 + ((f >> 1) % 2), '#7cc8ff');
}

// ---------------------------------------------------------------- the view

// Map viewport: the screen area for the plan (cells) and its size in plan pixels.
export function mapViewport(cols, rows, zoom = 1, roster = cols >= ROSTER_MIN_COLS) {
  const mapCols = roster ? cols - ROSTER_W - 1 : cols;
  const top = 1;
  const cellRows = Math.max(1, rows - 3);
  const z = zoom === 2 ? 2 : 1;
  return { x: 0, y: top, cols: mapCols, rows: cellRows, z, pw: Math.floor(mapCols / z), ph: Math.floor((cellRows * 2) / z), roster };
}

// Makes sure ui.office has a plan for this screen and these agents.
export function prepareOffice(ui, agents, cols, rows) {
  const vp = mapViewport(cols, rows, ui.mapZoom);
  if (!ui.office) ui.office = new Office(7);
  const office = ui.office;
  const mains = agents.filter((a) => !a.isSub).length;
  const vw = Math.floor(vp.pw / T);
  const vh = Math.floor(vp.ph / T);
  // Desks only grow with whole rows, so a new agent rarely moves the furniture.
  const perRow = desksPerRow(vw);
  const desks = Math.max(mains, Math.max(...office.desks.values(), -1) + 1, 1);
  const rowsNeeded = Math.ceil(desks / perRow);
  const key = `${vw}x${vh}:${rowsNeeded}`;
  if (key !== office.planKey) office.setPlan(buildPlan(vw, vh, rowsNeeded * perRow), key);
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
  const cv = renderOffice(office, ui, lookFor, ui.theme);

  // Camera: centre a small plan, else follow the selected agent.
  const e = sel && office.agents.get(sel.key);
  const cam = (size, view, at, prev) => {
    if (size <= view) return -Math.floor((view - size) / 2);
    const want = Math.max(0, Math.min(size - view, Math.round(at - view / 2)));
    if (prev == null || Math.abs(prev - want) > view) return want;
    return prev + Math.sign(want - prev) * Math.min(Math.abs(want - prev), 3);
  };
  const c = office.cam || {};
  const cx = cam(cv.w, vp.pw, e ? e.x : cv.w / 2, c.z === vp.z ? c.x : null);
  const cy = cam(cv.h, vp.ph, e ? e.y - 6 : cv.h / 2, c.z === vp.z ? c.y : null);
  office.cam = { x: cx, y: cy, z: vp.z };
  const outside = theme.map.outside;
  for (let y = 0; y < vp.ph; y++) for (let x = 0; x < vp.pw; x++) {
    const col = cv.get(cx + x, cy + y) || outside;
    for (let sy = 0; sy < vp.z; sy++) for (let sx = 0; sx < vp.z; sx++) scr.px(vp.x + x * vp.z + sx, vp.y * 2 + y * vp.z + sy, col);
  }
  nameTags(scr, agents, ui, office, vp, cx, cy);
  if (vp.roster) drawRoster(scr, agents, ui, lookFor, vp, theme);
  footer(scr, ui, agents);
  if (!vp.roster || !conflictLine(agents)) infoLine(scr, sel, ui, vp);
  paintBackground(scr, theme, ui.frame);
  finishText(scr, theme);
}

// Name tags under characters: the selected one always, everyone when zoomed in and the
// tags do not overlap.
function nameTags(scr, agents, ui, office, vp, cx, cy) {
  const taken = [];
  const list = agents.map((a, i) => ({ a, i, e: office.agents.get(a.key) })).filter((t) => t.e);
  list.sort((p, q) => (q.i === ui.sel) - (p.i === ui.sel));
  for (const { a, i, e } of list) {
    if (i !== ui.sel && vp.z === 1) continue;
    const name = clip(a.name, vp.z === 2 ? 14 : 16);
    const row = Math.floor((vp.y * 2 + (e.y - cy + 4) * vp.z) / 2);
    const x = Math.round(vp.x + (e.x - cx) * vp.z - name.length / 2);
    const x0 = Math.max(vp.x, Math.min(vp.x + vp.cols - name.length, x));
    if (row < vp.y || row >= vp.y + vp.rows) continue;
    if (taken.some((t) => t.row === row && x0 < t.x1 + 1 && x0 + name.length > t.x0 - 1)) continue;
    taken.push({ row, x0, x1: x0 + name.length });
    const sel = i === ui.sel;
    const color = STATE_COLORS[a.state] || GREY;
    scr.text(x0, row, name, sel ? DARK : '#f4f1ee', sel ? color : '#2a2433', sel);
  }
}

// The selected agent in one line at the bottom of the map.
function infoLine(scr, a, ui, vp) {
  if (!a) return;
  const y = scr.rows - 2;
  scr.fill(0, y, vp.roster ? vp.cols : scr.cols, null);
  const color = STATE_COLORS[a.state] || GREY;
  let x = 1 + scr.text(1, y, `▸ ${a.name}`, color, null, true);
  x += 1 + scr.text(x + 1, y, STATE_LABELS[a.state], color, null, a.needsYou);
  if (a.looping) x += 1 + scr.text(x + 1, y, '↻ looping', '#ff9a4d', null, true);
  if (a.detail) x += 1 + scr.text(x + 1, y, clip(a.detail, Math.max(0, (vp.roster ? vp.cols : scr.cols) - x - 12)), GREY);
  if (a.ctxPct != null && x + 10 < (vp.roster ? vp.cols : scr.cols)) scr.text(x + 2, y, `ctx ${a.ctxPct}%`, ctxColor(a.ctxPct, ui.cfg || DEFAULTS));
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

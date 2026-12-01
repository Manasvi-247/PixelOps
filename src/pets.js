// Pets that wander the room: lanes they can walk on, a small seeded state machine,
// and outlined walk / sit / sleep sprites. Pets never draw over text cells.

import { Canvas } from './sprites.js';
import { C } from './palette.js';

export const PET_KINDS = ['cat', 'dog', 'bunny'];
export const PET_W = 13; // sprite width including the outline
export const PET_H = 9; // sprite height including the outline
export const HOP = 2; // highest hop, in pixels

// ---------------------------------------------------------------- sprites

// Facing right. Rows are bottom-aligned into PET_H - 2 pixels.
const SPRITES = {
  cat: {
    walk: [
      ['T.....C...C', 'T.....CCCCC', '.T....CeCeC', '.CCCCCCCpCC', '.CCCwwwCCC.', '.C.C...C.C.'],
      ['T.....C...C', '.T....CCCCC', '.T....CeCeC', '.CCCCCCCpCC', '.CCCwwwCCC.', '..CC...CC..'],
    ],
    sit: ['....C...C..', '....CCCCC..', '....CeCeC..', 'T...CCpCC..', 'T..CCCCCC..', '.TCCCCwCC..', '..CCCwwCC..'],
    sleep: ['...C.C.....', '..CCCCC....', '.CkkCkkCCC.', '.CCCCCCCCCT', 'CCCCCCCCCTT'],
  },
  dog: {
    walk: [
      ['.......DDD.', 'T.....EDeDD', 'T.....EDDDn', '.DDDDDDDDt.', '.DDDwwwDD..', '.D.D...D.D.'],
      ['.......DDD.', '.T....EDeDD', 'T.....EDDDn', '.DDDDDDDDt.', '.DDDwwwDD..', '..DD...DD..'],
    ],
    sit: ['.....DDD...', '....EDeDD..', '....EDDDn..', 'T...DDDDt..', '.T.DDDDDD..', '..DDDDwDD..', '..DDDwwDD..'],
    sleep: ['.......DDD.', '......EkkDD', 'T.....EDDDn', '.TDDDDDDDD.', '.DDDDDDwwww'],
  },
  bunny: {
    walk: [
      ['.....E.E.', '.....E.E.', '....BBBBB', '....BeBBp', '.BBBBBBB.', 'wBBBBBBB.', '.BB...BB.'],
      ['....E.E..', '.....E.E.', '....BBBBB', '....BeBBp', '.BBBBBBB.', 'wBBBBBBB.', '..BB.BB..'],
    ],
    sit: ['.....E.E.', '.....E.E.', '....BBBBB', '....BeBBp', '..BBBBBB.', 'wBBBBBBB.', '.BBBBBBB.'],
    sleep: ['..........', '..EE......', '.BBBEEE...', '.BkBBBBBB.', 'BBBBBBBBBw'],
  },
};

export const COATS = {
  cat: [{ C: '#f0a050', w: '#fff0dc' }, { C: '#a0a4ac', w: '#e4e6ea' }, { C: '#3a3440', w: '#6a6070', e: C.gold }, { C: '#f4efe6', w: '#ffffff' }],
  dog: [{ D: '#d9a066', E: '#8a5a3a', w: '#fff0dc' }, { D: '#f4efe6', E: '#c08a5a', w: '#ffffff' }, { D: '#7a5236', E: '#4a3020', w: '#c89a70' }],
  bunny: [{ B: '#f4efe6', E: '#ffb8c8', w: '#ffffff' }, { B: '#c8a888', E: '#ffb8c8', w: '#fff4e8' }, { B: '#a0a4ac', E: '#ffb8c8', w: '#ffffff' }],
};

export function legend(kind, coat) {
  return { T: coat.C || coat.D || coat.B, e: coat.e || C.ink, k: C.ink, p: '#ff9cb0', n: C.ink, t: '#ff7a8a', ...coat };
}

// Builds the outlined sprite canvas for a pet in a pose.
export function petSprite(p, frame) {
  const s = SPRITES[p.kind] || SPRITES.cat;
  let rows;
  if (p.mode === 'sleep') rows = s.sleep;
  else if (p.mode === 'sit') rows = s.sit;
  else if (p.mode === 'walk') rows = s.walk[(p.x >> 1) % s.walk.length];
  else rows = s.walk[0];
  const cv = new Canvas(PET_W, PET_H);
  const w = Math.max(...rows.map((r) => r.length));
  const y0 = PET_H - 1 - rows.length;
  const flip = p.dir < 0;
  const coats = COATS[p.kind] || COATS.cat;
  const lg = legend(p.kind, coats[p.coat % coats.length]);
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const c = lg[row[dx]];
      if (c && row[dx] !== '.') cv.set(1 + (flip ? w - 1 - dx : dx), y0 + dy, c);
    }
  });
  if (p.mode === 'sleep' && ((frame >> 2) % 4) > 0) cv.set(flip ? 2 : PET_W - 3, 0, '#9cc8ff');
  if (p.mode === 'sit' && p.alert && ((frame >> 2) % 2)) cv.set(flip ? 1 : PET_W - 2, 0, '#ff8fc0');
  cv.outline(C.outline);
  return cv;
}

// ---------------------------------------------------------------- config

// Accepts ['cat', 'dog'], { count, kinds }, a number, 'cat,dog', 'none' or [].
export function parsePets(v, max = 6) {
  if (v == null || v === false || v === 'none') return [];
  if (typeof v === 'number') return Array(Math.max(0, Math.min(max, v))).fill('cat');
  if (typeof v === 'string') return parsePets(v.split(',').map((s) => s.trim()).filter(Boolean), max);
  if (Array.isArray(v)) return v.map((k) => String(k).toLowerCase()).filter((k) => PET_KINDS.includes(k)).slice(0, max);
  if (typeof v === 'object') {
    const kinds = parsePets(v.kinds?.length ? v.kinds : ['cat'], max);
    const n = Math.max(0, Math.min(max, Number(v.count ?? kinds.length) || 0));
    return kinds.length ? Array.from({ length: n }, (_, i) => kinds[i % kinds.length]) : [];
  }
  return [];
}

// ---------------------------------------------------------------- lanes

// Lanes are horizontal strips pets walk on: `y` is the sprite's bottom pixel row
// (half-block rows), `top` the highest pixel a hop may reach, x0..x1 the range
// of its left edge. `blocks` are the visible
// tile rows: { top, items: [{ x, w, a }] }. Desk lanes run along the front of the
// desks (above the tile text); the floor lane uses free rows under the last block.
export function petLanes(blocks, cols, rows, blockH, tileH) {
  const lanes = [];
  const x1 = cols - PET_W - 1;
  if (x1 < 1) return lanes;
  blocks.forEach((b, r) => {
    const end = Math.max(...b.items.map((it) => it.x + it.w));
    lanes.push({ key: `desk:${r}`, y: b.top * 2 + tileH - 1, top: b.top * 2, x0: 0, x1: Math.max(0, Math.min(x1, end - PET_W + 3)) });
  });
  const free = blocks.length ? (blocks[blocks.length - 1].top + blockH - 1) * 2 : 4;
  const y = (rows - 2) * 2 - 1;
  if (y - PET_H + 1 >= free) lanes.push({ key: 'floor', y, top: free, x0: 1, x1 });
  return lanes;
}

// Pixel rows of text in each block (for tests and sanity checks).
export function textRows(blocks, tileH, n) {
  const out = [];
  for (const b of blocks) for (let i = 0; i < n; i++) out.push(b.top + tileH / 2 + i);
  return out;
}

// ---------------------------------------------------------------- motion

// mulberry32: small seeded RNG whose state lives on the pet.
export function rand(p) {
  p.rng = (p.rng + 0x6d2b79f5) | 0;
  let t = p.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const between = (p, a, b) => a + Math.floor(rand(p) * (b - a + 1));
const clampX = (x, l) => Math.max(l.x0, Math.min(l.x1, x));

export class PetPark {
  constructor(kinds, seed = 7) {
    this.pets = kinds.map((kind, i) => ({
      kind, i, coat: (seed + i * 5) % 7, rng: (seed * 1013 + i * 7919) | 0,
      x: null, lane: null, dir: i % 2 ? -1 : 1, mode: 'walk', tx: 0, until: 0, hop: null, alert: false,
    }));
    this.frame = null;
  }

  // world: { lanes, home, targets: [{ lane, x, dir }], asleep }
  update(frame, world) {
    if (!world.lanes.length) return;
    if (this.frame === null || frame < this.frame || frame - this.frame > 40) this.frame = frame - 1;
    while (this.frame < frame) {
      this.frame++;
      const w = { ...world, petCount: this.pets.length };
      for (const p of this.pets) {
        p.hidden = p.i >= (world.room ?? Infinity);
        if (!p.hidden) stepPet(p, w, this.frame);
      }
    }
  }
}

function startHop(p, lane, x, frame) {
  p.hop = { to: lane.key, x, t: 0 };
  p.mode = 'hop';
  p.until = frame;
}

function wanderNext(p, lane, frame) {
  const r = rand(p);
  if (r < 0.35) { p.mode = 'sit'; p.until = frame + between(p, 16, 48); }
  else if (r < 0.47) { p.mode = 'sleep'; p.until = frame + between(p, 60, 140); }
  else if (r < 0.62 || p.kind === 'bunny') { p.mode = 'jump'; p.until = frame + 6; }
  else { p.mode = 'walk'; p.tx = between(p, lane.x0, lane.x1); }
}

// One frame of a pet's life. Pure apart from mutating p.
export function stepPet(p, world, frame) {
  const lanes = new Map(world.lanes.map((l) => [l.key, l]));
  const home = lanes.get(world.home) || world.lanes[world.lanes.length - 1];
  if (!lanes.has(p.lane)) {
    p.lane = home.key;
    // Spread the pets out across the lane at first.
    if (p.x === null) { p.x = home.x0 + Math.floor(((p.i + rand(p)) / (world.petCount || 1)) * (home.x1 - home.x0)); p.tx = p.x; }
    p.hop = null;
    if (p.mode === 'hop') p.mode = 'walk';
  }
  let lane = lanes.get(p.lane);
  p.x = clampX(p.x, lane);
  p.alert = false;

  // Lane change: three frames up on the old lane, three landing on the new one.
  if (p.mode === 'hop' && p.hop) {
    p.hop.t++;
    if (p.hop.t === 3 && lanes.has(p.hop.to)) { p.lane = p.hop.to; p.x = clampX(p.hop.x, lanes.get(p.lane)); }
    if (p.hop.t >= 6) { p.hop = null; p.mode = 'walk'; p.tx = p.x; }
    return p;
  }

  if (world.asleep) {
    if (p.mode !== 'sleep') { p.mode = 'sleep'; }
    p.until = frame + 20;
    return p;
  }

  // Keep one pet wandering when there are several.
  const sent = Math.max(1, world.petCount - 1);
  const target = p.i < sent ? world.targets[p.i] : null;
  if (target) {
    const tl = lanes.get(target.lane);
    if (tl && target.lane !== p.lane) { startHop(p, tl, target.x, frame); return p; }
    const tx = clampX(target.x, lane);
    if (Math.abs(p.x - tx) <= 0) { p.mode = 'sit'; p.dir = target.dir; p.alert = true; p.until = frame + 8; return p; }
    p.mode = 'walk';
    p.dir = tx > p.x ? 1 : -1;
    p.x += p.dir;
    return p;
  }

  // Back home once nobody needs us.
  if (p.lane !== home.key) { startHop(p, home, p.x, frame); return p; }
  if (p.mode === 'walk') {
    if (p.x === p.tx) { wanderNext(p, lane, frame); return p; }
    p.dir = p.tx > p.x ? 1 : -1;
    if (p.kind !== 'bunny' || frame % 4 < 2) p.x += p.dir;
    return p;
  }
  if (frame >= p.until) { p.mode = 'walk'; p.tx = between(p, lane.x0, lane.x1); }
  return p;
}

// Vertical offset (pixels up) for hops and bunny bounces.
export function lift(p, frame) {
  if (p.mode === 'hop' && p.hop) return [1, 2, 2, 2, 1, 0][p.hop.t] ?? 0;
  if (p.mode === 'jump') return [0, 1, 2, 2, 1, 0][(frame % 6)];
  if (p.mode === 'walk' && p.kind === 'bunny') return frame % 4 < 2 ? 1 : 0;
  return 0;
}

// Where each pet sits for the world: needy agents get a pet beside their desk.
export function petWorld(blocks, lanes, agents) {
  const floor = lanes.find((l) => l.key === 'floor');
  const home = floor ? 'floor' : lanes.length ? lanes[lanes.length - 1].key : null;
  const targets = [];
  blocks.forEach((b, r) => {
    for (const it of b.items) {
      if (!it.a || !(it.a.needsYou || it.a.looping) || it.a.isSub) continue;
      const last = r === blocks.length - 1;
      // Under the desk on the floor if it is right there, else in front of the desk.
      if (floor && last) targets.push({ lane: 'floor', x: it.x + it.w - PET_W + 1, dir: -1 });
      else targets.push({ lane: `desk:${r}`, x: it.x - 4, dir: 1 });
    }
  });
  const asleep = !agents.length || agents.every((a) => a.state === 'sleeping');
  // With no free floor, only as many pets as fit in front of the desks come out.
  const h = lanes.find((l) => l.key === home);
  const room = floor ? Infinity : h ? Math.max(1, Math.floor((h.x1 - h.x0 + PET_W) / (PET_W * 3))) : 0;
  return { lanes, home, targets, asleep, room, petCount: 1 };
}

// Top pixel row of a pet's sprite, hops limited to the lane's headroom.
export function petTop(p, lane, frame) {
  const base = lane.y - PET_H + 1;
  return base - Math.max(0, Math.min(lift(p, frame), base - lane.top));
}

// Draws the pets, never over text cells, the header or the footer.
export function drawPets(scr, park, lanes, frame) {
  const byKey = new Map(lanes.map((l) => [l.key, l]));
  for (const p of park.pets) {
    const lane = byKey.get(p.lane);
    if (!lane || p.x === null || p.hidden) continue;
    const cv = petSprite(p, frame);
    const top = petTop(p, lane, frame);
    for (let y = 0; y < cv.h; y++) {
      for (let x = 0; x < cv.w; x++) {
        const c = cv.get(x, y);
        const hy = top + y;
        const row = hy >> 1;
        const cell = scr.cell(p.x + x, row);
        if (!c || !cell || cell.ch !== null || row < 1 || row > scr.rows - 3) continue;
        scr.px(p.x + x, hy, c);
      }
    }
  }
}

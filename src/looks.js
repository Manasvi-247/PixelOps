// Wardrobe slots, unlockable items, stable per-project default looks, seasonal
// accessories and shareable look codes.

import { HAIR_STYLES, HAIR_COLORS, SKIN, EYE_COLORS, OUTFITS, OUTFIT_COLORS, ACCESSORIES, BUDDIES } from './palette.js';

// classic: how many of the first options existed in v0.2. Default looks only pick from
// those, so projects you never dressed keep the same character after an update.
export const SLOTS = [
  { key: 'hair', label: 'Hair style', options: HAIR_STYLES, classic: 6 },
  { key: 'hairColor', label: 'Hair colour', options: Object.keys(HAIR_COLORS), classic: 9 },
  { key: 'skin', label: 'Skin tone', options: Object.keys(SKIN), classic: 5 },
  { key: 'eyes', label: 'Eye colour', options: Object.keys(EYE_COLORS), classic: 4 },
  { key: 'outfit', label: 'Outfit', options: OUTFITS, classic: 6 },
  { key: 'outfitColor', label: 'Outfit colour', options: Object.keys(OUTFIT_COLORS), classic: 10 },
  { key: 'accessory', label: 'Accessory', options: ACCESSORIES, classic: 9 },
  { key: 'buddy', label: 'Desk buddy', options: BUDDIES, classic: 6 },
];

// Finished turns needed to unlock an item.
export const UNLOCKS = {
  'accessory:crown': 10,
  'accessory:wizard': 50,
  'outfit:spacesuit': 100,
  'buddy:ghost': 250,
  'buddy:frog': 25,
  'accessory:halo': 500,
};

export function lockedAt(slot, value) {
  return UNLOCKS[`${slot}:${value}`] || 0;
}

export function isUnlocked(slot, value, totalTurns) {
  return totalTurns >= lockedAt(slot, value);
}

export function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function rng(seed) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return s / 4294967296;
  };
}

// Seasonal outfits never show up by chance; you pick them in the dress-up screen.
const NOT_RANDOM = new Set(['outfit:santa', 'outfit:pumpkin', 'outfit:raincoat']);

// A random but stable look for a project, never using locked items. With all=false it
// only uses the classic options, so default looks stay the same across versions.
export function defaultLook(seedStr, all = false) {
  const r = rng(hash(seedStr || 'pixelops'));
  const look = {};
  for (const slot of SLOTS) {
    const pool = all ? slot.options.filter((o) => !NOT_RANDOM.has(`${slot.key}:${o}`)) : slot.options.slice(0, slot.classic);
    const free = pool.filter((o) => !lockedAt(slot.key, o));
    look[slot.key] = free[Math.floor(r() * free.length)];
  }
  // Keep accessories and buddies a little rarer so rooms do not look cluttered.
  if (r() < 0.35) look.accessory = 'none';
  if (r() < 0.25) look.buddy = 'none';
  return look;
}

// Seasonal accessories go only on characters without a saved look.
export function resolveLook(cfg, projectKey, now = new Date()) {
  const saved = cfg.looks?.[projectKey];
  const look = { ...defaultLook(projectKey), ...(saved || {}) };
  const acc = saved ? null : seasonalAccessory(cfg, projectKey, now);
  if (acc) look.accessory = acc;
  return look;
}

// ---------------------------------------------------------------- seasons

// 'MM-DD' strings compare correctly as text; a range with from > to wraps the new year.
function inSeason(md, s) {
  return s.from <= s.to ? md >= s.from && md <= s.to : md >= s.from || md <= s.to;
}

// The accessory a character without a saved look wears on this date, or null.
export function seasonalAccessory(cfg, seedStr, now = new Date()) {
  if (!cfg.seasonal || !Array.isArray(cfg.seasons)) return null;
  const md = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  for (const s of cfg.seasons) {
    if (!s || typeof s.from !== 'string' || typeof s.to !== 'string' || !inSeason(md, s)) continue;
    const opts = (s.accessories || []).filter((a) => ACCESSORIES.includes(a));
    if (opts.length) return opts[hash(`season:${seedStr || ''}`) % opts.length];
  }
  return null;
}

// ---------------------------------------------------------------- share codes

// A look code is 'px' + version + '-' + one base36 digit per slot + one checksum digit,
// e.g. px1-54034502j. Digits index the frozen option list of that version, so codes
// keep working when options are added. Lists are append-only: to add options, add a
// new version that extends the latest one and never edit an old version.
const V1 = {
  hair: ['bob', 'long', 'pigtails', 'spiky', 'bun', 'buzz', 'ponytail', 'afro', 'curly'],
  hairColor: ['brown', 'black', 'blonde', 'ginger', 'pink', 'lavender', 'mint', 'sky', 'white'],
  skin: ['porcelain', 'light', 'tan', 'brown', 'deep'],
  eyes: ['brown', 'blue', 'green', 'violet'],
  outfit: ['hoodie', 'tee', 'overalls', 'sweater', 'suit', 'spacesuit', 'santa', 'pumpkin', 'raincoat'],
  outfitColor: ['red', 'orange', 'yellow', 'mint', 'teal', 'sky', 'navy', 'purple', 'pink', 'grey'],
  accessory: ['none', 'glasses', 'headphones', 'catears', 'bow', 'beanie', 'flower', 'crown', 'wizard',
    'santahat', 'antlers', 'witchhat', 'bunnyears', 'partyhat', 'sunglasses', 'halo'],
  buddy: ['none', 'cat', 'plant', 'mug', 'duck', 'ghost', 'bunny', 'frog', 'cactus'],
};
export const CODE_TABLES = { 1: V1 };
export const CODE_VERSION = 1;
const SLOT_ORDER = ['hair', 'hairColor', 'skin', 'eyes', 'outfit', 'outfitColor', 'accessory', 'buddy'];

const checksum = (digits) => digits.reduce((sum, d, i) => sum + (i + 1) * d, 0) % 36;

export function encodeLook(look) {
  const table = CODE_TABLES[CODE_VERSION];
  const digits = SLOT_ORDER.map((key) => Math.max(0, table[key].indexOf(look[key])));
  return `px${CODE_VERSION}-${[...digits, checksum(digits)].map((d) => d.toString(36)).join('')}`;
}

// Finds the first code-like word in any text (handy for pasted messages).
export function findCode(text) {
  return String(text ?? '').match(/px\d+-[0-9a-z]+/i)?.[0] || null;
}

// Returns a full look, or throws an Error with a friendly message.
export function decodeLook(code) {
  const str = String(code ?? '').trim().toLowerCase();
  const m = str.match(/^px(\d+)-([0-9a-z]+)$/);
  if (!m) throw new Error(`"${clipText(code)}" is not a look code. Codes look like ${encodeLook(defaultLook('pixelops'))}.`);
  const table = CODE_TABLES[m[1]];
  if (!table) throw new Error(`Look code version ${m[1]} is newer than this PixelOps. Update with npm i -g pixelops@latest.`);
  const digits = [...m[2]].map((ch) => parseInt(ch, 36));
  if (digits.length !== SLOT_ORDER.length + 1) throw new Error(`That look code has the wrong length. Check that you copied all of it.`);
  if (checksum(digits.slice(0, -1)) !== digits[digits.length - 1]) throw new Error('That look code has a typo in it (the checksum does not match).');
  const look = {};
  SLOT_ORDER.forEach((key, i) => {
    const value = table[key][digits[i]];
    if (!value || !SLOTS.find((s) => s.key === key).options.includes(value)) throw new Error(`That look code has an unknown ${key}.`);
    look[key] = value;
  });
  return look;
}

function clipText(s) {
  s = String(s ?? '').trim();
  return s.length > 24 ? s.slice(0, 23) + '…' : s;
}

// Slots whose value is still locked at this many finished turns.
export function lockedItems(look, turns) {
  return SLOTS.filter((s) => !isUnlocked(s.key, look[s.key], turns)).map((s) => ({ slot: s.key, value: look[s.key], need: lockedAt(s.key, look[s.key]) }));
}

// Config key for a look saved for one agent (its session id) rather than a whole project.
export function agentLookKey(id) {
  return `agent:${id}`;
}

export function subagentLook(parentLook) {
  const colors = Object.keys(HAIR_COLORS);
  const i = colors.indexOf(parentLook.hairColor);
  return { ...parentLook, hairColor: colors[(i + 3) % colors.length] };
}

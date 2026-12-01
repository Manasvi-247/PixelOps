// Wardrobe slots, unlockable items and stable per-project default looks.

import { HAIR_STYLES, HAIR_COLORS, SKIN, EYE_COLORS, OUTFITS, OUTFIT_COLORS, ACCESSORIES, BUDDIES } from './palette.js';

export const SLOTS = [
  { key: 'hair', label: 'Hair style', options: HAIR_STYLES },
  { key: 'hairColor', label: 'Hair colour', options: Object.keys(HAIR_COLORS) },
  { key: 'skin', label: 'Skin tone', options: Object.keys(SKIN) },
  { key: 'eyes', label: 'Eye colour', options: Object.keys(EYE_COLORS) },
  { key: 'outfit', label: 'Outfit', options: OUTFITS },
  { key: 'outfitColor', label: 'Outfit colour', options: Object.keys(OUTFIT_COLORS) },
  { key: 'accessory', label: 'Accessory', options: ACCESSORIES },
  { key: 'buddy', label: 'Desk buddy', options: BUDDIES },
];

// Finished turns needed to unlock an item.
export const UNLOCKS = {
  'accessory:crown': 10,
  'accessory:wizard': 50,
  'outfit:spacesuit': 100,
  'buddy:ghost': 250,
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

// A random but stable look for a project, never using locked items.
export function defaultLook(seedStr) {
  const r = rng(hash(seedStr || 'pixelops'));
  const look = {};
  for (const slot of SLOTS) {
    const free = slot.options.filter((o) => !lockedAt(slot.key, o));
    look[slot.key] = free[Math.floor(r() * free.length)];
  }
  // Keep accessories and buddies a little rarer so rooms do not look cluttered.
  if (r() < 0.35) look.accessory = 'none';
  if (r() < 0.25) look.buddy = 'none';
  return look;
}

export function resolveLook(cfg, projectKey) {
  return { ...defaultLook(projectKey), ...(cfg.looks?.[projectKey] || {}) };
}

export function subagentLook(parentLook) {
  const colors = Object.keys(HAIR_COLORS);
  const i = colors.indexOf(parentLook.hairColor);
  return { ...parentLook, hairColor: colors[(i + 3) % colors.length] };
}

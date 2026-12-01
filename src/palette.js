// Colours and wardrobe option lists shared by the sprites, views and dress-up screen.

export const C = {
  outline: '#2a1f2d',
  ink: '#1f1830',
  white: '#ffffff',
  blush: '#ff8fa3',
  mouth: '#b8435a',
  tongue: '#ff7a8a',
  deskTop: '#d39a66',
  deskFront: '#b07444',
  deskDark: '#8f5735',
  laptop: '#d4d9e0',
  laptopRim: '#6b7282',
  shirt: '#f4f1ee',
  gold: '#ffd23f',
  red: '#e8484f',
  drop: '#7cc8ff',
  steam: '#d8dde5',
  grey: '#9aa0a8',
  dim: '#6b7080',
};

export const SKIN = {
  porcelain: '#ffe3cf',
  light: '#f7cfae',
  tan: '#e2aa80',
  brown: '#b47a52',
  deep: '#7a4c33',
};

export const HAIR_COLORS = {
  brown: '#7a4a2a',
  black: '#2e2a35',
  blonde: '#f2cf6b',
  ginger: '#e0703a',
  pink: '#ff9ccf',
  lavender: '#b79cff',
  mint: '#7fe0c0',
  sky: '#7cc4ff',
  white: '#f4f1ee',
};

export const EYE_COLORS = {
  brown: '#7a4630',
  blue: '#3a7bd5',
  green: '#3aa66b',
  violet: '#8a4fd8',
};

export const OUTFIT_COLORS = {
  red: '#ef5b5b',
  orange: '#ff9a4d',
  yellow: '#ffd65c',
  mint: '#6fdcb0',
  teal: '#3fb8c4',
  sky: '#6fb3ff',
  navy: '#3b4f8a',
  purple: '#9b72e8',
  pink: '#ff8fc0',
  grey: '#9aa0a8',
};

// Append new options at the end: looks.js keeps the original lists for stable default looks.
export const HAIR_STYLES = ['bob', 'long', 'pigtails', 'spiky', 'bun', 'buzz', 'ponytail', 'afro', 'curly'];
export const OUTFITS = ['hoodie', 'tee', 'overalls', 'sweater', 'suit', 'spacesuit', 'santa', 'pumpkin', 'raincoat'];
export const ACCESSORIES = ['none', 'glasses', 'headphones', 'catears', 'bow', 'beanie', 'flower', 'crown', 'wizard',
  'santahat', 'antlers', 'witchhat', 'bunnyears', 'partyhat', 'sunglasses', 'halo'];
export const BUDDIES = ['none', 'cat', 'plant', 'mug', 'duck', 'ghost', 'bunny', 'frog', 'cactus'];

export const STATE_COLORS = {
  typing: '#6ee7a0',
  reading: '#67d8ef',
  running: '#ffb454',
  thinking: '#c3a6ff',
  delegating: '#b48cff',
  asking: '#6fb3ff',
  approval: '#ffd23f',
  done: '#ff8fc0',
  idle: '#9aa0a8',
  sleeping: '#6b7080',
};

export const STATE_LABELS = {
  typing: 'typing',
  reading: 'reading',
  running: 'running',
  thinking: 'thinking',
  delegating: 'delegating',
  asking: 'has a question',
  approval: 'needs approval',
  done: 'done',
  idle: 'idle',
  sleeping: 'asleep',
};

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

// amt < 0 darkens towards black, amt > 0 lightens towards white.
export function shade(hex, amt) {
  const rgb = hexToRgb(hex).map((v) => (amt < 0 ? v * (1 + amt) : v + (255 - v) * amt));
  return '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}

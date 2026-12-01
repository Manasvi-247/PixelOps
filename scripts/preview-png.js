// Renders a sheet of characters to a PNG (no dependencies). Usage: node scripts/preview-png.js out.png
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Canvas, drawAgent, drawMini, TILE_W, TILE_H, MINI_W } from '../src/sprites.js';
import { hexToRgb } from '../src/palette.js';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); }
export function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const looks = [
  { hair: 'pigtails', hairColor: 'pink', skin: 'light', eyes: 'violet', outfit: 'hoodie', outfitColor: 'mint', accessory: 'none', buddy: 'cat' },
  { hair: 'spiky', hairColor: 'black', skin: 'tan', eyes: 'brown', outfit: 'suit', outfitColor: 'navy', accessory: 'glasses', buddy: 'mug' },
  { hair: 'bun', hairColor: 'ginger', skin: 'porcelain', eyes: 'green', outfit: 'overalls', outfitColor: 'sky', accessory: 'flower', buddy: 'plant' },
  { hair: 'long', hairColor: 'lavender', skin: 'brown', eyes: 'blue', outfit: 'sweater', outfitColor: 'pink', accessory: 'headphones', buddy: 'duck' },
  { hair: 'buzz', hairColor: 'blonde', skin: 'deep', eyes: 'brown', outfit: 'tee', outfitColor: 'orange', accessory: 'catears', buddy: 'none' },
  { hair: 'bob', hairColor: 'mint', skin: 'light', eyes: 'blue', outfit: 'spacesuit', outfitColor: 'purple', accessory: 'crown', buddy: 'ghost' },
  { hair: 'bob', hairColor: 'sky', skin: 'tan', eyes: 'green', outfit: 'hoodie', outfitColor: 'red', accessory: 'beanie', buddy: 'cat' },
  { hair: 'long', hairColor: 'white', skin: 'porcelain', eyes: 'violet', outfit: 'tee', outfitColor: 'teal', accessory: 'wizard', buddy: 'none' },
  // Seasonal wardrobe and newer items.
  { hair: 'bob', hairColor: 'brown', skin: 'light', eyes: 'green', outfit: 'santa', outfitColor: 'red', accessory: 'santahat', buddy: 'bunny' },
  { hair: 'buzz', hairColor: 'brown', skin: 'brown', eyes: 'brown', outfit: 'sweater', outfitColor: 'red', accessory: 'antlers', buddy: 'mug' },
  { hair: 'long', hairColor: 'black', skin: 'porcelain', eyes: 'violet', outfit: 'pumpkin', outfitColor: 'orange', accessory: 'witchhat', buddy: 'cactus' },
  { hair: 'ponytail', hairColor: 'ginger', skin: 'tan', eyes: 'blue', outfit: 'raincoat', outfitColor: 'yellow', accessory: 'none', buddy: 'frog' },
  { hair: 'curly', hairColor: 'blonde', skin: 'light', eyes: 'blue', outfit: 'overalls', outfitColor: 'mint', accessory: 'bunnyears', buddy: 'bunny' },
  { hair: 'bun', hairColor: 'lavender', skin: 'deep', eyes: 'green', outfit: 'tee', outfitColor: 'pink', accessory: 'partyhat', buddy: 'duck' },
  { hair: 'afro', hairColor: 'sky', skin: 'light', eyes: 'brown', outfit: 'suit', outfitColor: 'grey', accessory: 'sunglasses', buddy: 'cactus' },
  { hair: 'curly', hairColor: 'white', skin: 'tan', eyes: 'violet', outfit: 'hoodie', outfitColor: 'sky', accessory: 'halo', buddy: 'frog' },
];
const states = [['typing'], ['reading'], ['thinking'], ['approval'], ['asking'], ['done'], ['sleeping'], ['running', 'sweat'], ['running', 'dizzy'], ['running', 'dizzy', true], ['delegating']];
const S = Number(process.argv[3] || 6), pad = 4;
const cols = states.length + 1, W = (TILE_W + pad) * cols * S, H = (TILE_H + pad) * looks.length * S;
const rgb = Buffer.alloc(W * H * 3);
const bg = hexToRgb('#f6f1ea');
for (let i = 0; i < W * H; i++) { rgb[i * 3] = bg[0]; rgb[i * 3 + 1] = bg[1]; rgb[i * 3 + 2] = bg[2]; }
const put = (cv, ox, oy) => { for (let y = 0; y < cv.h; y++) for (let x = 0; x < cv.w; x++) { const c = cv.get(x, y); if (!c) continue; const [r, g, b] = hexToRgb(c); for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) { const i = ((oy + y) * S + sy) * W + (ox + x) * S + sx; rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b; } } };
looks.forEach((look, r) => {
  states.forEach(([state, mood, looping], c) => {
    const cv = new Canvas(TILE_W, TILE_H);
    drawAgent(cv, look, { state, mood, looping, frame: 3, seed: 0, since: 1000 });
    put(cv, c * (TILE_W + pad) + 2, r * (TILE_H + pad) + 2);
  });
  const m = new Canvas(MINI_W, TILE_H);
  drawMini(m, look, { state: r % 2 ? 'thinking' : 'running', frame: 3, seed: 0 });
  put(m, states.length * (TILE_W + pad) + 2, r * (TILE_H + pad) + 2);
});
fs.writeFileSync(process.argv[2] || 'preview.png', png(W, H, rgb));

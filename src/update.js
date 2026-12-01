// Update banner: notices when PixelOps' own code changed on disk while it runs (restart
// with R), and when npm has a newer release (checked at most once a day).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR } from './config.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CACHE = path.join(DATA_DIR, 'update-check.json');

// The newest modification time of PixelOps' own files.
export function codeStamp(root = ROOT) {
  let max = 0;
  const files = ['package.json', 'bin/pixelops.js'];
  try {
    for (const f of fs.readdirSync(path.join(root, 'src'))) if (f.endsWith('.js')) files.push(path.join('src', f));
  } catch {}
  for (const f of files) {
    try { max = Math.max(max, fs.statSync(path.join(root, f)).mtimeMs); } catch {}
  }
  return max;
}

// True when version a is newer than version b (plain x.y.z).
export function isNewer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

// The latest version on npm when it is newer than `current`, else null. Never throws.
export async function npmUpdate(current, { maxAgeMs = 86400000, timeoutMs = 3000, now = Date.now() } = {}) {
  let latest = null;
  try {
    const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
    if (now - c.at < maxAgeMs) latest = c.latest;
  } catch {}
  if (!latest) {
    try {
      const res = await fetch('https://registry.npmjs.org/pixelops/latest', { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) return null;
      latest = (await res.json()).version;
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CACHE, JSON.stringify({ at: now, latest }));
    } catch {
      return null;
    }
  }
  return latest && isNewer(latest, current) ? latest : null;
}

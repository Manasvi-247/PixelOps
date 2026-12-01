// Fake agents that cycle through every state, for trying PixelOps without sessions.

import { arrange } from './sessions.js';

const CAST = [
  { name: 'api-server', project: '/Users/you/code/api', cycle: ['typing', 'reading', 'running', 'thinking', 'delegating'], detail: ['auth.ts', 'routes.ts', 'npm test', '', 'write tests'], files: ['/Users/you/code/shared/auth.ts'] },
  { name: 'web dashboard', project: '/Users/you/code/web', cycle: ['reading', 'typing', 'thinking'], detail: ['Header.tsx', 'auth.ts', ''], files: ['/Users/you/code/shared/auth.ts'] },
  { name: 'infra', project: '/Users/you/code/infra', cycle: ['approval'], detail: ['Bash: terraform apply'] },
  { name: 'docs site', project: '/Users/you/code/docs', cycle: ['done', 'done', 'typing'], detail: ['', '', 'README.md'] },
  { name: 'ml pipeline', project: '/Users/you/code/ml', cycle: ['running'], detail: ['pytest -x'], mood: 'sweat' },
  { name: 'mobile app', project: '/Users/you/code/mobile', cycle: ['asking', 'thinking'], detail: ['Which screen first?', ''] },
  { name: 'old experiment', project: '/Users/you/code/scratch', cycle: ['sleeping'], detail: [''] },
];

const LOOKS = {
  '/Users/you/code/api': { hair: 'pigtails', hairColor: 'pink', skin: 'light', eyes: 'violet', outfit: 'hoodie', outfitColor: 'mint', accessory: 'none', buddy: 'cat' },
  '/Users/you/code/web': { hair: 'spiky', hairColor: 'black', skin: 'tan', eyes: 'brown', outfit: 'suit', outfitColor: 'navy', accessory: 'glasses', buddy: 'mug' },
  '/Users/you/code/infra': { hair: 'bun', hairColor: 'ginger', skin: 'porcelain', eyes: 'green', outfit: 'overalls', outfitColor: 'sky', accessory: 'flower', buddy: 'plant' },
  '/Users/you/code/docs': { hair: 'long', hairColor: 'lavender', skin: 'brown', eyes: 'blue', outfit: 'sweater', outfitColor: 'pink', accessory: 'headphones', buddy: 'duck' },
  '/Users/you/code/ml': { hair: 'buzz', hairColor: 'blonde', skin: 'deep', eyes: 'brown', outfit: 'tee', outfitColor: 'orange', accessory: 'catears', buddy: 'none' },
  '/Users/you/code/mobile': { hair: 'bob', hairColor: 'mint', skin: 'light', eyes: 'blue', outfit: 'hoodie', outfitColor: 'purple', accessory: 'bow', buddy: 'ghost' },
  '/Users/you/code/scratch': { hair: 'bob', hairColor: 'sky', skin: 'tan', eyes: 'green', outfit: 'hoodie', outfitColor: 'red', accessory: 'beanie', buddy: 'cat' },
};

export const DEMO_LOOKS = LOOKS;

export class Demo {
  constructor() {
    this.start = Date.now();
  }
  poll(now = Date.now()) {
    const step = Math.floor((now - this.start) / 7000);
    const into = (now - this.start) % 7000;
    const views = CAST.map((c, i) => {
      const k = (step + i) % c.cycle.length;
      const state = c.cycle[k];
      return {
        key: `demo-${i}`, id: `demo-${i}`, parentKey: null, isSub: false,
        name: c.name, project: c.project, projectKey: c.project,
        state, detail: c.detail[k] || '', mood: c.mood || null,
        files: c.files || [], lastActivity: now, order: i, seed: i * 13,
        needsYou: state === 'approval' || state === 'asking', conflicts: [],
        since: state === 'sleeping' ? 1500000 : into + (c.cycle.length === 1 ? 42000 : 0),
      };
    });
    const sub = (step % 5) < 3;
    if (sub) {
      views.push({
        key: 'demo-sub', id: 'demo-sub', parentKey: 'demo-0', isSub: true, name: 'write tests',
        project: '/Users/you/code/api', projectKey: '/Users/you/code/api', state: ['running', 'typing', 'thinking'][step % 3],
        detail: ['vitest', 'auth.test.ts', ''][step % 3], mood: null, files: [], lastActivity: now, order: 99, seed: 5,
        needsYou: false, conflicts: [], since: into,
      });
    }
    return arrange(views);
  }
}

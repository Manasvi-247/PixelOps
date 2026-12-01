// Fake agents that cycle through every state, for trying PixelOps without sessions.

import { arrange } from './sessions.js';

// ctx: context used (tokens of a 200k window unless limit is set); up: minutes running.
// past: the states of the last ten minutes, one per minute, oldest first.
// repo groups agents into rooms (shop, platform, side-projects); cycles visit every state.
const SHOP = '/Users/you/code/shop';
const PLATFORM = '/Users/you/code/platform';
const SIDE = '/Users/you/code/side-projects';
const CAST = [
  { name: 'api-server', project: '/Users/you/code/api', repo: SHOP, cycle: ['delegating', 'delegating', 'typing', 'reading', 'running', 'thinking'], detail: ['write tests', 'write tests', 'auth.ts', 'routes.ts', 'npm test', ''], files: ['/Users/you/code/shared/auth.ts'], ctx: 74000, out: 18400, up: 48, past: 'tttrrnhhtr' },
  { name: 'web dashboard', project: '/Users/you/code/web', repo: SHOP, cycle: ['reading', 'typing', 'thinking', 'done'], detail: ['Header.tsx', 'auth.ts', '', ''], files: ['/Users/you/code/shared/auth.ts'], ctx: 131000, out: 41200, up: 95, past: 'rrhttthrrt' },
  { name: 'infra', project: '/Users/you/code/infra', repo: PLATFORM, cycle: ['running', 'idle', 'approval', 'approval'], detail: ['terraform plan', '', 'Bash: terraform apply', 'Bash: terraform apply'], ctx: 22000, out: 3100, up: 12, past: '...hnnhnaaa' },
  { name: 'docs site', project: '/Users/you/code/docs', repo: SIDE, cycle: ['done', 'done', 'typing'], detail: ['', '', 'README.md'], ctx: 186000, out: 66000, up: 140, past: 'ttthtddddd' },
  { name: 'ml pipeline', project: '/Users/you/code/ml', repo: PLATFORM, cycle: ['running'], detail: ['pytest -x'], mood: 'sweat', loop: 'Bash: pytest -x', ctx: 412000, limit: 1000000, out: 97000, up: 210, past: 'ttnnnnnnnn' },
  { name: 'mobile app', project: '/Users/you/code/mobile', repo: SHOP, cycle: ['thinking', 'reading', 'asking'], detail: ['', 'App.tsx', 'Which screen first?'], ctx: 9000, out: 800, up: 4, past: '......hrhq' },
  { name: 'old experiment', project: '/Users/you/code/scratch', repo: SIDE, cycle: ['sleeping'], detail: [''], ctx: 58000, out: 12000, up: 80, past: 'zzzzzzzzzz' },
];
const PAST = { t: 'typing', r: 'reading', n: 'running', h: 'thinking', a: 'approval', q: 'asking', d: 'done', z: 'sleeping' };

function past(code, now) {
  const out = [];
  [...code].forEach((ch, i) => {
    const state = PAST[ch];
    if (state && out[out.length - 1]?.state !== state) out.push({ state, at: now - (10 - i) * 60000 });
  });
  return out;
}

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
      // ml pipeline alternates between sweating and a stuck loop.
      const looping = !!c.loop && step % 2 === 0;
      const limit = c.limit || 200000;
      const history = past(c.past, now);
      if (history[history.length - 1]?.state !== state) history.push({ state, at: now - into });
      return {
        key: `demo-${i}`, id: `demo-${i}`, parentKey: null, isSub: false,
        name: c.name, project: c.project, projectKey: c.project, repo: c.repo,
        state, detail: c.detail[k] || '', mood: looping ? 'dizzy' : c.mood || null,
        looping, loopCount: looping ? 6 : 0, loopWhat: looping ? c.loop : '',
        model: c.limit ? 'claude-demo[1m]' : 'claude-demo', ctxUsed: c.ctx, ctxLimit: limit,
        ctxPct: Math.round((c.ctx / limit) * 100), outTokens: c.out, runMs: c.up * 60000, history,
        files: c.files || [], lastActivity: now, order: i, seed: i * 13,
        needsYou: state === 'approval' || state === 'asking', conflicts: [],
        since: state === 'sleeping' ? 1500000 : into + (c.cycle.length === 1 ? 42000 : 0),
      };
    });
    // api-server's helpers sit with it while it delegates.
    if (views[0].state === 'delegating') {
      const helper = (k, name, states, details, ctx) => ({
        key: `demo-sub${k}`, id: `demo-sub${k}`, parentKey: 'demo-0', isSub: true, name,
        project: CAST[0].project, projectKey: CAST[0].project, repo: CAST[0].repo, state: states[step % states.length],
        detail: details[step % details.length], mood: null, files: [], lastActivity: now, order: 99 + k, seed: 5 + k,
        needsYou: false, conflicts: [], since: into, looping: false,
        ctxUsed: ctx, ctxLimit: 200000, ctxPct: Math.round((ctx / 200000) * 100), outTokens: 5200, runMs: 180000, history: past('.......nth', now),
      });
      views.push(helper(0, 'write tests', ['running', 'typing', 'thinking'], ['vitest', 'auth.test.ts', ''], 36000));
      views.push(helper(1, 'review docs', ['reading', 'thinking'], ['README.md', ''], 12000));
    }
    return arrange(views);
  }
}

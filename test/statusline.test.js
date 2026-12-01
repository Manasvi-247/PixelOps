import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepPet, renderPet, summary } from '../src/statusline.js';

test('the pet runs sideways, stops to look and lick, then runs back the other way', () => {
  const step = (p, now) => stepPet(p, { width: 7, mood: 'walk', now, stride: 3, rand: () => 0.9 });
  let p = { x: 0, dir: 1, at: 0, pose: 'run' };
  p = step(p, 1000);
  assert.deepEqual([p.pose, p.x, p.dir], ['run', 3, 1]);
  p = step(p, 2000);
  assert.deepEqual([p.pose, p.x], ['look', 6]);
  p = step(p, 3000);
  assert.equal(p.pose, 'lick');
  p = step(p, 4000);
  assert.equal(p.pose, 'lick');
  p = step(p, 5000);
  assert.deepEqual([p.pose, p.dir], ['run', -1]);
  p = step(p, 6000);
  assert.deepEqual([p.pose, p.x], ['run', 3]);
});

test('refreshes faster than stepMs do not move the pet', () => {
  const p = stepPet({ x: 2, dir: 1, at: 1000, pose: 'run' }, { width: 8, mood: 'walk', now: 1200, stepMs: 700 });
  assert.equal(p.x, 2);
});

test('the pet runs to the end when someone needs you, sits, and naps when all sleep', () => {
  let p = { x: 0, dir: -1, at: 0, pose: 'run' };
  for (let t = 1; t <= 10; t++) p = stepPet(p, { width: 6, mood: 'alert', now: t * 1000 });
  assert.equal(p.x, 5);
  assert.equal(p.pose, 'sit');
  assert.equal(stepPet(p, { width: 6, mood: 'sleep', now: 99999 }).pose, 'sleep');
  assert.equal(stepPet({ ...p, pose: 'sleep' }, { width: 6, mood: 'walk', now: 200000 }).pose, 'run');
});

test('rendering keeps the track width and shows the pet', () => {
  const s = renderPet({ x: 2, pose: 'walk' }, 6, 'dog', { color: false });
  assert.equal(s, '··🐕···');
  assert.ok(renderPet({ x: 0, pose: 'sleep' }, 4, 'cat', { color: false }).includes('💤'));
});

test('summary names who needs you', () => {
  const agents = [
    { name: 'api', needsYou: true, state: 'approval' },
    { name: 'web', state: 'typing' },
    { name: 'docs', state: 'done' },
  ];
  assert.equal(summary(agents, { color: false }), '◉ 1 working · ! 1 needs you (api) · ♥ 1 done');
});

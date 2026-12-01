import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isNewer, codeStamp } from '../src/update.js';

test('version comparison', () => {
  assert.equal(isNewer('0.3.1', '0.3.0'), true);
  assert.equal(isNewer('0.10.0', '0.9.9'), true);
  assert.equal(isNewer('0.3.0', '0.3.0'), false);
  assert.equal(isNewer('0.2.9', '0.3.0'), false);
});

test('the code stamp moves when a source file changes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pixelops-upd-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  fs.writeFileSync(path.join(root, 'src', 'a.js'), '1');
  const old = new Date(Date.now() - 60000);
  for (const f of ['package.json', 'src/a.js']) fs.utimesSync(path.join(root, f), old, old);
  const before = codeStamp(root);
  fs.writeFileSync(path.join(root, 'src', 'a.js'), '2');
  assert.ok(codeStamp(root) > before);
});

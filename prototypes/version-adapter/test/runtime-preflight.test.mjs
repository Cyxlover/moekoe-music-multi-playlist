import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validateEntry } from './runtime-preflight.mjs';
test('rejects a copied runtime whose package selects another entry before launch', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'moekoe-entry-test-'));
  const realTmp = await fs.realpath(os.tmpdir());
  const realDir = await fs.realpath(dir);
  assert.equal(path.dirname(realDir).toLowerCase(), realTmp.toLowerCase());
  assert.ok(path.basename(realDir).startsWith('moekoe-entry-test-'));
  try {
    await fs.writeFile(path.join(dir, 'index.cjs'), 'verified');
    await fs.writeFile(path.join(dir, 'other.cjs'), 'unexpected');
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ main: 'other.cjs' }));
    await assert.rejects(validateEntry(dir, Buffer.from('verified')), /entry/i);
  } finally {
    assert.equal(await fs.realpath(dir), realDir, 'Refusing cleanup after fixture path changed');
    await fs.rm(realDir, { recursive: true, force: true });
  }
});

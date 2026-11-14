import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
export async function validateEntry(app, expected) {
  const pkg = JSON.parse((await fs.readFile(path.join(app, 'package.json'), 'utf8')).replace(/^\uFEFF/, ''));
  const entry = path.join(app, 'index.cjs');
  assert.equal(typeof pkg.main, 'string', 'Invalid runtime entry');
  assert.equal(path.resolve(app, pkg.main).toLowerCase(), entry.toLowerCase(), 'Unexpected runtime entry');
  assert.equal((await fs.realpath(entry)).toLowerCase(), entry.toLowerCase(), 'Runtime entry must not be redirected');
  assert.deepEqual(await fs.readFile(entry), expected, 'Refresh the isolated test entry before running');
}

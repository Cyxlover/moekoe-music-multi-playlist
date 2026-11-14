import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
test('runtime preparation rejects a junction into the source before copying', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'moekoe-junction-test-'));
  const realTmp = await fs.realpath(os.tmpdir());
  const realBase = await fs.realpath(base);
  assert.equal(path.dirname(realBase).toLowerCase(), realTmp.toLowerCase());
  assert.ok(path.basename(realBase).startsWith('moekoe-junction-test-'));
  const junction = path.join(base, 'redirect');
  try {
    const source = path.join(base, 'source'); await fs.mkdir(source);
    await fs.copyFile(process.env.MOEKOE_TEST_ELECTRON, path.join(source, 'MoeKoe Music.exe'));
    await fs.mkdir(path.join(source, 'locales'));
    await fs.symlink(source, junction, 'junction');
    const destination = path.join(junction, 'must-not-exist');
    const run = spawnSync('pwsh.exe', ['-NoProfile', '-File', 'test/prepare-runtime.ps1', '-InstalledDirectory', source, '-Destination', destination], { encoding: 'utf8' });
    assert.notEqual(run.status, 0, 'junction destination must be rejected');
    assert.match(run.stderr, /reparse point/i);
    await assert.rejects(fs.access(path.join(source, 'must-not-exist')), { code: 'ENOENT' });
  } finally {
    await fs.unlink(junction).catch(error => { if (error.code !== 'ENOENT') throw error; });
    assert.equal(await fs.realpath(base), realBase, 'Refusing cleanup after fixture path changed');
    await fs.rm(realBase, { recursive: true, force: true });
  }
});

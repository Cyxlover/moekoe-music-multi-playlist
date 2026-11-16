// Copy only the pinned renderer to an already-isolated temporary profile.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

// The archive remains byte-for-byte identical; synthetic setup lives in a separate preload.
export async function createAsarFixture(archiveBytes, profile, sandboxPath) {
  const resources = path.join(profile, 'renderer', 'target', 'resources');
  await fs.mkdir(resources, { recursive: true });
  const archive = path.join(resources, 'app.asar');
  await fs.writeFile(archive, archiveBytes);
  if (crypto.createHash('sha256').update(await fs.readFile(archive)).digest('hex') !== 'f7aa9df0e31b7174bbaaa43c4a0935607073abce5e8c373b9273ba7f3deaab59') throw new Error('Fixture archive fingerprint mismatch');
  const preload = path.join(profile, 'synthetic-preload.cjs');
  await fs.writeFile(preload, "const { webFrame } = require('electron'); const fs = require('node:fs'); void webFrame.executeJavaScript(fs.readFileSync(process.env.MOEKOE_SYNTHETIC_SCRIPT, 'utf8'));\n");
  return { root: path.join(archive, 'dist'), preload, sandboxPath };
}

// Read one pinned archive entry without modifying the archive, so a session can load the real
// host preload instead of a synthetic stand-in.
export async function writeAsarEntry(archiveBytes, parts, destination) {
  const header = JSON.parse(archiveBytes.subarray(16, 16 + archiveBytes.readUInt32LE(12)).toString('utf8'));
  const base = 8 + archiveBytes.readUInt32LE(4);
  let node = header;
  for (const part of parts) {
    const next = node.files?.[part];
    if (!next) throw new Error(`Archive entry missing: ${parts.join('/')}`);
    node = next;
  }
  if (node.files || node.unpacked || node.link || !Number.isSafeInteger(node.size)) throw new Error('Unsupported archive entry');
  const start = base + Number(node.offset), end = start + node.size;
  if (!Number.isSafeInteger(start) || start < base || end > archiveBytes.length) throw new Error('Invalid archive range');
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, archiveBytes.subarray(start, end));
  return { path: destination, sha256: crypto.createHash('sha256').update(archiveBytes.subarray(start, end)).digest('hex'), bytes: node.size };
}

// Silent PCM fixture, the same bytes serve.mjs answers for /fixture-tone.wav. A file:// page cannot
// reach the HTTP fixture server, so the playback scenario needs the tone next to index.html.
function toneFile(samples = 22050 * 8) {
  const tone = Buffer.alloc(44 + samples, 128);
  tone.write('RIFF', 0); tone.writeUInt32LE(tone.length - 8, 4); tone.write('WAVEfmt ', 8);
  tone.writeUInt32LE(16, 16); tone.writeUInt16LE(1, 20); tone.writeUInt16LE(1, 22);
  tone.writeUInt32LE(22050, 24); tone.writeUInt32LE(22050, 28); tone.writeUInt16LE(1, 32); tone.writeUInt16LE(8, 34);
  tone.write('data', 36); tone.writeUInt32LE(samples, 40);
  return tone;
}

export async function createFileFixture(archiveBytes, profile, sandboxPath, productionShape = false, playback = false) {
  const header = JSON.parse(archiveBytes.subarray(16, 16 + archiveBytes.readUInt32LE(12)).toString('utf8'));
  const root = productionShape ? path.join(profile, 'renderer', 'target', 'resources', 'app.asar', 'dist') : path.join(profile, 'renderer', 'moekoe-fixture');
  const base = 8 + archiveBytes.readUInt32LE(4);
  async function copyTree(node, parts = []) {
    for (const [name, item] of Object.entries(node.files || {})) {
      if (name === '.' || name === '..' || /[\\/]/.test(name)) throw new Error('Invalid archive entry');
      const next = [...parts, name], destination = path.join(root, ...next);
      if (item.files) { await copyTree(item, next); continue; }
      if (item.unpacked || item.link || !Number.isSafeInteger(item.size)) throw new Error('Unsupported archive entry');
      const start = base + Number(item.offset), end = start + item.size;
      if (!Number.isSafeInteger(start) || start < base || end > archiveBytes.length) throw new Error('Invalid archive range');
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.writeFile(destination, archiveBytes.subarray(start, end));
    }
  }
  await copyTree(header.files.dist);
  const js = await fs.readFile(path.join(root, 'assets', 'index-8oha73DT.js'));
  if (crypto.createHash('sha256').update(js).digest('hex') !== '5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee') throw new Error('Renderer fingerprint mismatch');
  await fs.copyFile(sandboxPath, path.join(root, 'sandbox.js'));
  // 页面世界要靠 adapter.mjs 拿到宿主句柄（队列/播放器）。adapter.mjs 自己 import 了
  // list-store.mjs，两份必须一起放进夹具，否则动态 import 会在解析依赖时失败。
  await fs.copyFile(path.join(path.dirname(sandboxPath), 'adapter.mjs'), path.join(root, 'adapter.mjs'));
  await fs.copyFile(path.join(path.dirname(sandboxPath), 'list-store.mjs'), path.join(root, 'list-store.mjs'));
  const index = path.join(root, 'index.html');
  const html = await fs.readFile(index, 'utf8');
  if (!html.includes('<head>')) throw new Error('Unexpected fixture HTML');
  // media-src 只在播放入口打开时放宽到 'self'，与其它的 file 场景保持一致。
  if (playback) await fs.writeFile(path.join(root, 'fixture-tone.wav'), toneFile());
  const media = playback ? "'self'" : "'none'";
  await fs.writeFile(index, html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src ${media}; object-src 'none'"><script src="./sandbox.js"></script>`));
  return root;
}

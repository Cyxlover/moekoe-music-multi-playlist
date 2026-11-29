// PROTOTYPE: serves an in-memory copy of the installed renderer; never writes it.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ownDir = path.dirname(fileURLToPath(import.meta.url));
const archive = process.env.MOEKOE_PROTOTYPE_ASAR || 'E:\\酷狗音乐概念版\\MoeKoe Music\\resources\\app.asar';
const archiveBytes = fs.readFileSync(archive);
const archiveHash = crypto.createHash('sha256').update(archiveBytes).digest('hex');
const expectedArchive = 'f7aa9df0e31b7174bbaaa43c4a0935607073abce5e8c373b9273ba7f3deaab59';
if (archiveHash !== expectedArchive) throw new Error('Unverified installed build: archive fingerprint differs');
const headerSize = archiveBytes.readUInt32LE(4);
const header = JSON.parse(archiveBytes.subarray(16, 16 + archiveBytes.readUInt32LE(12)).toString('utf8'));
function readArchive(name) {
  let item = header;
  for (const part of name.split('/')) item = item?.files?.[part];
  if (!item || item.files || item.unpacked || item.link) return null;
  const offset = 8 + headerSize + Number(item.offset);
  return archiveBytes.subarray(offset, offset + item.size);
}
const packageInfo = JSON.parse(readArchive('package.json'));
const originalIndex = readArchive('dist/index.html').toString('utf8');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.jpg': 'image/jpeg' };
const localFiles = new Set(['harness.html', 'harness.mjs', 'sandbox.js', 'adapter.mjs', 'list-store.mjs', 'menu-probe.mjs', 'style.css']);
const requests = new Map();
const held = new Set(); let cancelledHolds = 0;
// Silent PCM fixture. It is served locally only for the explicit playback probe.
// The long variant exists so a scenario can send a native entry press well before the fixture
// would end on its own, which keeps "the press started this song" distinguishable from "the
// previous song ended".
const samples = 26460;
const tone = Buffer.alloc(44 + samples, 128);
const longSamples = 22050 * 8;
const longTone = Buffer.alloc(44 + longSamples, 128);
tone.write('RIFF', 0); tone.writeUInt32LE(tone.length - 8, 4); tone.write('WAVEfmt ', 8);
tone.writeUInt32LE(16, 16); tone.writeUInt16LE(1, 20); tone.writeUInt16LE(1, 22);
tone.writeUInt32LE(22050, 24); tone.writeUInt32LE(22050, 28); tone.writeUInt16LE(1, 32); tone.writeUInt16LE(8, 34);
tone.write('data', 36); tone.writeUInt32LE(samples, 40);
longTone.write('RIFF', 0); longTone.writeUInt32LE(longTone.length - 8, 4); longTone.write('WAVEfmt ', 8);
longTone.writeUInt32LE(16, 16); longTone.writeUInt16LE(1, 20); longTone.writeUInt16LE(1, 22);
longTone.writeUInt32LE(22050, 24); longTone.writeUInt32LE(22050, 28); longTone.writeUInt16LE(1, 32); longTone.writeUInt16LE(8, 34);
longTone.write('data', 36); longTone.writeUInt32LE(longSamples, 40);
const mediumTone = Buffer.alloc(44 + 2 * samples, 128);
tone.copy(mediumTone, 0, 0, 44);
mediumTone.writeUInt32LE(mediumTone.length - 8, 4);
mediumTone.writeUInt32LE(mediumTone.length - 44, 40);
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const requestedName = decodeURIComponent(url.pathname);
  const name = requestedName.startsWith('/fixture/assets/') ? requestedName.slice('/fixture'.length) : requestedName;
  res.setHeader('Cache-Control', 'no-store');
  const media = (name === '/fixture/' || name === '/fixture/index.html') && url.searchParams.get('playback') === '1' ? "'self' blob:" : "'none'";
  res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src ${media}; frame-src 'self'; object-src 'none'; base-uri 'self'`);
  if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
  if (name === '/fixture-hold') {
    held.add(res);
    res.on('close', () => { if (held.delete(res)) cancelledHolds++; });
    return;
  }
  if (name === '/fixture-hold-status') {
    res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ held: held.size, cancelled: cancelledHolds }));
  }
  if (name === '/fixture-release') {
    const count = held.size;
    for (const response of held) response.end('released');
    held.clear(); res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ released: count, cancelled: cancelledHolds }));
  }
  if (name === '/fixture-tone.wav' && ['A', 'B', 'C', 'D', 'CLOUD_X'].includes(url.searchParams.get('track'))) {
    const length = url.searchParams.get('tone');
    const body = length === 'long' ? longTone : length === 'medium' ? mediumTone : tone;
    res.setHeader('Content-Type', 'audio/wav'); res.setHeader('Content-Length', body.length); return res.end(body);
  }
  if (name === '/build.json') {
    res.setHeader('Content-Type', mime['.json']);
    return res.end(JSON.stringify({ version: packageInfo.version, archiveHash, expectedScript: 'index-8oha73DT.js', expectedScriptHash: '5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee', fixture: true }));
  }
  if (name === '/fixture/' || name === '/fixture/index.html') {
    res.setHeader('Content-Type', mime['.html']);
    return res.end(originalIndex.replace('<head>', '<head><script src="/sandbox.js"></script>'));
  }
  const ownName = name === '/' ? 'harness.html' : name.slice(1);
  if (localFiles.has(ownName)) {
    res.setHeader('Content-Type', mime[path.extname(ownName)] || 'application/octet-stream');
    return res.end(fs.readFileSync(path.join(ownDir, ownName)));
  }
  if (name.startsWith('/assets/') && !name.includes('..') && !name.includes('\\')) {
    const bytes = readArchive(`dist${name}`);
    if (bytes) {
      res.setHeader('Content-Type', mime[path.extname(name)] || 'application/octet-stream');
      return res.end(bytes);
    }
  }
  requests.set(name, (requests.get(name) || 0) + 1);
  res.writeHead(404); res.end('Sandbox resource not present');
});
server.listen(Number(process.env.PORT || 41873), '127.0.0.1', () => {
  console.log(JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/`, version: packageInfo.version, archiveHash, source: 'installed renderer, synthetic state, no media/network' }));
});
process.on('SIGINT', () => server.close(() => process.exit(0)));

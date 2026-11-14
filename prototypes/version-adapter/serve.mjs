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
const localFiles = new Set(['harness.html', 'harness.mjs', 'sandbox.js', 'adapter.mjs', 'menu-probe.mjs', 'style.css']);
const requests = new Map();
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const requestedName = decodeURIComponent(url.pathname);
  const name = requestedName.startsWith('/fixture/assets/') ? requestedName.slice('/fixture'.length) : requestedName;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'none'; frame-src 'self'; object-src 'none'; base-uri 'self'");
  if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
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

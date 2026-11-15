// 生成可交付的本地安装 ZIP。只做打包：内容全部来自 mv3-writable/，不改任何运行时文件。
//
// 为什么手写 ZIP 而不用 Compress-Archive / zip 命令：那两个工具会把当前时间、本机路径分隔符
// 和平台相关的属性写进条目，同一个源目录两次打包的 SHA-256 不一样，证据就没法复核。
// 这里把时间戳固定成常量、条目名一律用 '/'、属性固定成 0644，压缩用 zlib deflate(level 9)，
// 于是同样的源文件永远得到同样的字节。
//
// 用法：node build-package.mjs --out <仓库外的目录>
// 默认输出到 <系统临时目录>/moekoe-package；拒绝写到仓库里（票面要求 ZIP 不进仓库）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ownDir = path.dirname(fileURLToPath(import.meta.url));

// 顶层目录名：宿主用它当 extensions/ 下的目录名，并且会执行 replace(/-main$/, '')，
// 所以这里不能以 -main 结尾。它与 manifest 的 plugin_id 解耦：plugin_id 是插件身份，目录名只是落盘位置。
export const PACKAGE_DIR_NAME = 'moekoe-multi-playlist';

// ZIP 里允许出现的文件，正好是运行时需要的五个。构建脚本、桥接模板、测试与文档一律不进包。
export const PACKAGE_ENTRIES = [
  'manifest.json',
  'worker.js',
  'lists-bundle.js',
  'isolated.js',
  'capability-main.js',
];

// 固定时间戳：2026-01-01 00:00:00（DOS 时间格式），只为让输出可复现，不代表真实构建时间。
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
const VERSION_NEEDED = 20;
const VERSION_MADE_BY = (3 << 8) | 20; // unix + 2.0
const EXTERNAL_ATTRS = (0o100644 << 16) >>> 0;

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[i] = value;
  }
  return table;
})();

export function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

/**
 * 把 [{ name, data }] 打成 ZIP。name 必须已经是「顶层目录/文件名」的完整条目名。
 * 条目按名字排序后再写，保证输出与调用顺序无关。
 */
export function buildZip(entries) {
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of sorted) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(VERSION_NEEDED, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 名字
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, deflated);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(VERSION_MADE_BY, 4);
    central.writeUInt16LE(VERSION_NEEDED, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(deflated.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(EXTERNAL_ATTRS, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);

    offset += local.length + nameBytes.length + deflated.length;
  }

  const localPart = Buffer.concat(locals);
  const centralPart = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(sorted.length, 8);
  end.writeUInt16LE(sorted.length, 10);
  end.writeUInt32LE(centralPart.length, 12);
  end.writeUInt32LE(localPart.length, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([localPart, centralPart, end]);
}

/** 读文本文件并统一成 LF：工作树开了 core.autocrlf=true，直接读会带上 CRLF，哈希就不可复现了。 */
function readNormalized(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const normalized = text.replace(/\r\n/g, '\n');
  if (normalized.includes('\r')) throw new Error(`${path.basename(filePath)} 里有孤立的 CR，行尾不干净`);
  return normalized;
}

/** manifest 里引用的运行时资源，用来和 PACKAGE_ENTRIES 对账，防止 manifest 改了包没跟上。 */
export function collectManifestRefs(manifest) {
  const refs = new Set();
  const add = (value) => {
    if (typeof value === 'string' && value.trim()) refs.add(value.trim().replace(/\\/g, '/'));
  };
  add(manifest.background?.service_worker);
  for (const script of manifest.background?.scripts ?? []) add(script);
  for (const item of manifest.content_scripts ?? []) {
    for (const script of item.js ?? []) add(script);
    for (const style of item.css ?? []) add(style);
  }
  for (const value of Object.values(manifest.icons ?? {})) add(value);
  add(manifest.action?.default_popup);
  add(manifest.options_page);
  add(manifest.options_ui?.page);
  for (const item of manifest.web_accessible_resources ?? []) {
    for (const resource of item.resources ?? []) if (!resource.includes('*')) add(resource);
  }
  return [...refs];
}

/** 用 mv3-writable/ 的当前内容构建整包，返回内存里的 ZIP 与逐条摘要（不落盘）。 */
export function createPackage({ root = ownDir, dirName = PACKAGE_DIR_NAME } = {}) {
  const sourceDir = path.join(root, 'mv3-writable');
  const manifestText = readNormalized(path.join(sourceDir, 'manifest.json'));
  const manifest = JSON.parse(manifestText);

  const referenced = collectManifestRefs(manifest);
  const missing = PACKAGE_ENTRIES.filter(
    (name) => name !== 'manifest.json' && !referenced.includes(name),
  );
  const extra = referenced.filter((name) => !PACKAGE_ENTRIES.includes(name));
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(
      `manifest 引用的资源与打包清单不一致：漏打包 [${missing.join(', ')}]，多出来 [${extra.join(', ')}]`,
    );
  }

  const entries = PACKAGE_ENTRIES.map((name) => {
    const data =
      name === 'manifest.json'
        ? Buffer.from(manifestText, 'utf8')
        : Buffer.from(readNormalized(path.join(sourceDir, name)), 'utf8');
    return { name: `${dirName}/${name}`, data };
  });
  const buffer = buildZip(entries);
  return {
    buffer,
    entries,
    manifest,
    topDir: dirName,
    bytes: buffer.length,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    zipName: `${dirName}-${manifest.version}.zip`,
  };
}

function assertOutsideRepo(target) {
  const repoRoot = path.resolve(ownDir, '../..');
  const relative = path.relative(repoRoot, path.resolve(target));
  if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
    throw new Error(`ZIP 必须生成在仓库外（票面要求仓库里不提交二进制），拒绝写到 ${target}`);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const outIndex = argv.indexOf('--out');
  const outDir = outIndex >= 0 ? argv[outIndex + 1] : path.join(os.tmpdir(), 'moekoe-package');
  if (!outDir) throw new Error('--out 后面要跟一个目录');
  assertOutsideRepo(outDir);

  const pkg = createPackage({ root: ownDir });
  // 自检：构建出来的包必须能过校验，否则不写盘。
  const { verifyPackage } = await import('./verify-package.mjs');
  const check = verifyPackage(pkg.buffer);
  if (!check.ok) {
    console.error(JSON.stringify({ ok: false, errors: check.errors }, null, 2));
    process.exitCode = 1;
    return;
  }

  fs.mkdirSync(outDir, { recursive: true });
  const zipPath = path.join(outDir, pkg.zipName);
  fs.writeFileSync(zipPath, pkg.buffer);
  console.log(
    JSON.stringify(
      {
        zip: zipPath,
        bytes: pkg.bytes,
        sha256: pkg.sha256,
        topDir: pkg.topDir,
        entries: pkg.entries.map((entry) => ({
          name: entry.name,
          bytes: entry.data.length,
          sha256: crypto.createHash('sha256').update(entry.data).digest('hex'),
        })),
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}

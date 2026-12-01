// 校验安装 ZIP：宿主装插件时只看「恰好一层目录 + manifest.json」，其余一律靠这里兜住。
//
// 用法：node verify-package.mjs <zip 路径>
// 也可以被测试直接调用：verifyPackage(bufferOrPath) -> { ok, errors, warnings, topDir, entries, manifest }
//
// 报错信息是给人看的，也是证据文档要原文引用的，所以每条都点名具体条目或具体字段。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

// 顶层目录名：宿主用它当 extensions/ 下的目录名，并且会执行 replace(/-main$/, '')，
// 所以不能以 -main 结尾。机制上它与 manifest 的 plugin_id 是两件事（plugin_id 是插件身份，
// 目录名只是落盘位置）；本包刻意让两者取同一个字符串，便于在管理器 UI 与安装目录之间对上号，
// 但校验时分别校验，谁改了一个都不会被另一个默默盖住。
export const PACKAGE_DIR_NAME = 'moekoe-multi-playlist';

// ZIP 里允许出现的文件，只包含运行时所需资源。构建脚本、桥接模板、测试与文档一律不进包。
// panel.css 排在 manifest.json 之后：它是 manifest 的 isolated 条目用 "css" 声明注入的，
// 与 manifest 一样属于「描述插件自身」的文件，而四个脚本是运行逻辑。
export const PACKAGE_ENTRIES = [
  'manifest.json',
  'panel.css',
  'icon.png',
  'worker.js',
  'lists-bundle.js',
  'isolated.js',
  'capability-main.js',
];

/** 票面写死的元数据。校验脚本和测试共用同一份，避免各写各的。 */
export const EXPECTED = {
  manifestVersion: 3,
  name: '多播放列表',
  version: JSON.parse(fs.readFileSync(new URL('./mv3-writable/manifest.json', import.meta.url), 'utf8')).version,
  pluginId: 'moekoe-multi-playlist',
  permissions: ['storage'],
};

// manifest 里不许出现的键：远程代码、远程资源、更新入口、宿主本地进程能力。
const FORBIDDEN_MANIFEST_KEYS = [
  ['host_permissions', 'manifest 不得声明 host_permissions（本版不需要任何主机权限）'],
  ['web_accessible_resources', 'manifest 不得声明 web_accessible_resources（本版不向页面暴露资源）'],
  ['moekoe_native_hosts', 'manifest 不得声明 moekoe_native_hosts（会触发宿主本地进程校验）'],
  ['content_security_policy', 'manifest 不得声明 content_security_policy（远程代码或放宽 CSP）'],
  ['update_url', 'manifest 不得声明 update_url（远程更新入口）'],
  ['externally_connectable', 'manifest 不得声明 externally_connectable（外部页面可直连）'],
];

// 运行时文件里不该出现的扩展名。命中这些多半是把构建输入、文档或另一平台的产物打进来了。
const FORBIDDEN_EXTENSIONS = new Set([
  '.txt', '.mjs', '.cjs', '.md', '.map', '.log', '.zip', '.7z', '.rar',
  '.exe', '.dll', '.msi', '.ps1', '.bat', '.cmd', '.sh', '.py',
  '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.woff', '.woff2', '.ttf',
  '.wav', '.mp3', '.json5', '.yml', '.yaml', '.toml', '.lock', '.wasm',
]);

// 账号痕迹：本插件只读写自己的 chrome.storage，不该带任何凭证、手机号或账号标识。
const CREDENTIAL_PATTERNS = [
  [/\bBearer\s+\S{8,}/, 'Bearer 令牌'],
  [/\bauthorization\s*[:=]/i, 'authorization 头'],
  [/\bset-cookie\s*:/i, 'set-cookie 头'],
  [/\bcookie\s*[:=]\s*['"]/i, 'cookie 值'],
  [/\bpassword\s*[:=]\s*['"]/i, 'password 字段'],
  [/(?<!\d)1[3-9]\d{9}(?!\d)/, '手机号'],
  [/[\w.+-]+@[\w-]+\.(?:com|cn|net|org)\b/i, '邮箱'],
  [/\b(?:dfid|kugouid|userid)\s*[:=]\s*['"]?\d{5,}/i, '账号标识'],
];

const REMOTE_URL = /https?:\/\//i;

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let value = i;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[i] = value;
  }
  return table;
})();

/** 打包脚本写头、校验脚本核对头，用的是同一份实现。 */
export function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

/** 从尾巴往前找 EOCD；找不到说明这根本不是 ZIP。 */
function findEndOfCentralDirectory(buffer) {
  const floor = Math.max(0, buffer.length - 0xffff - 22);
  for (let index = buffer.length - 22; index >= floor; index--) {
    if (buffer.readUInt32LE(index) !== 0x06054b50) continue;
    if (index + 22 + buffer.readUInt16LE(index + 20) === buffer.length) return index;
  }
  return -1;
}

/**
 * 解出中央目录里的每个条目，并把数据取出来（顺带校验 CRC）。
 * 结构性问题写进 errors 并返回 null；条目级问题（CRC 坏了）写进 errors 但继续返回能解出的部分。
 */
function readZip(buffer, errors) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    errors.push('包不是有效的 ZIP：文件太短，找不到 EOCD 结束记录');
    return null;
  }
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) {
    errors.push('包不是有效的 ZIP：找不到 EOCD 结束记录');
    return null;
  }
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (centralOffset + centralSize > buffer.length) {
    errors.push('包不是有效的 ZIP：中央目录越界');
    return null;
  }

  const entries = [];
  let cursor = centralOffset;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      errors.push(`ZIP 结构损坏：第 ${index + 1} 个中央目录条目的签名不对`);
      return null;
    }
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const size = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    cursor += 46 + nameLength + extraLength + commentLength;

    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      errors.push(`ZIP 结构损坏：${name} 的本地文件头缺失或签名不对`);
      continue;
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const raw = buffer.subarray(dataStart, dataStart + compressedSize);
    let data;
    try {
      data = method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw);
    } catch (error) {
      errors.push(`ZIP 结构损坏：${name} 的 CRC/解压校验失败（${error.message}）`);
      continue;
    }
    if (data.length !== size) {
      errors.push(`ZIP 结构损坏：${name} 的 CRC/解压校验失败（解出 ${data.length} 字节，声明 ${size} 字节）`);
      continue;
    }
    if (crc32(data) !== crc) {
      errors.push(`ZIP 结构损坏：${name} 的 CRC/解压校验失败（CRC 不匹配）`);
      continue;
    }
    entries.push({ name, method, size, data, sha256: sha256(data) });
  }
  if (entries.length !== count) {
    errors.push(`ZIP 结构损坏：中央目录声明 ${count} 个条目，实际解出 ${entries.length} 个`);
  }
  return entries;
}

/** 校验一个 ZIP（Buffer 或路径）。返回全部错误，不只报第一条。 */
export function verifyPackage(input) {
  const errors = [];
  const warnings = [];
  let buffer = input;
  if (typeof input === 'string') {
    if (!fs.existsSync(input)) {
      return { ok: false, errors: [`找不到 ZIP 文件：${input}`], warnings, entries: [], manifest: null, topDir: null };
    }
    buffer = fs.readFileSync(input);
  }

  const entries = readZip(buffer, errors);
  if (!entries) {
    return { ok: false, errors, warnings, entries: [], manifest: null, topDir: null, bytes: buffer.length };
  }

  const summary = entries.map((entry) => ({ name: entry.name, size: entry.size, sha256: entry.sha256 }));
  const fail = (message) => errors.push(message);

  if (entries.length === 0) {
    fail('ZIP 内没有任何条目');
    return { ok: false, errors, warnings, entries: summary, manifest: null, topDir: null, bytes: buffer.length };
  }

  // 1. 条目名本身是否安全、是否是宿主认识的两层结构。
  const seen = new Map();
  for (const entry of entries) {
    const name = entry.name;
    if (name.includes('\\')) {
      fail(`ZIP 条目名使用反斜杠：${name}（Windows 压缩工具的常见产物，宿主按 / 切分，会认不出目录）`);
    }
    if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || /(^|\/)\.\.(\/|$)/.test(name) || name.includes('\0')) {
      fail(`ZIP 条目名含绝对路径或 .. 路径穿越：${name}`);
    }
    if (name.endsWith('/')) {
      fail(`ZIP 内存在目录条目：${name}（本包只放文件条目）`);
      continue;
    }
    const lower = name.toLowerCase();
    if (seen.has(lower)) fail(`ZIP 条目名仅大小写不同：${seen.get(lower)} / ${name}（Windows 上是同一个文件）`);
    else seen.set(lower, name);
  }

  const names = entries.map((entry) => entry.name);
  const duplicated = names.filter((name, index) => names.indexOf(name) !== index);
  for (const name of new Set(duplicated)) fail(`ZIP 条目名重复：${name}`);

  const levels = entries.filter((entry) => !entry.name.endsWith('/'));
  for (const entry of levels) {
    if (entry.name.split('/').length !== 2) {
      fail(`ZIP 条目不是「一层插件目录 + 文件名」两层结构：${entry.name}（宿主只认 parts.length === 2 且 parts[1] === manifest.json）`);
    }
  }

  const topDirs = [...new Set(names.map((name) => name.split('/')[0]))];
  if (topDirs.length > 1) fail(`ZIP 顶层目录不唯一：${topDirs.join('、')}（宿主只安装第一个含 manifest.json 的目录）`);
  const topDir = topDirs.length === 1 ? topDirs[0] : null;
  if (topDir && topDir.endsWith('-main')) {
    fail(`ZIP 顶层目录名以 -main 结尾：${topDir}（宿主会执行 replace(/-main$/, '')，安装目录名会变成别的）`);
  }

  // 2. manifest.json 必须是顶层那一个，且能解析。
  const manifestEntry = entries.find((entry) => entry.name === `${topDir}/manifest.json`);
  if (!manifestEntry) {
    fail(`缺少顶层 manifest.json：宿主要求条目名恰好是「${topDir ?? '<插件目录>'}/manifest.json」`);
    return { ok: false, errors, warnings, entries: summary, manifest: null, topDir, bytes: buffer.length };
  }
  let manifest;
  try {
    manifest = JSON.parse(manifestEntry.data.toString('utf8'));
  } catch (error) {
    fail(`manifest.json 不是合法 JSON：${error.message}`);
    return { ok: false, errors, warnings, entries: summary, manifest: null, topDir, bytes: buffer.length };
  }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    fail('manifest.json 不是合法 JSON：顶层必须是对象');
    return { ok: false, errors, warnings, entries: summary, manifest: null, topDir, bytes: buffer.length };
  }

  // 3. 宿主校验器与票面共同要求的字段。
  const missingFields = ['manifest_version', 'name', 'version'].filter((field) => !manifest[field]);
  if (missingFields.length > 0) fail(`manifest.json 缺少必需字段：${missingFields.join('、')}`);
  if (manifest.manifest_version !== EXPECTED.manifestVersion) {
    fail(`manifest_version 必须是 3，实际：${JSON.stringify(manifest.manifest_version)}（宿主会直接拒绝）`);
  }
  if (manifest.name !== EXPECTED.name) {
    fail(`manifest 的 name 必须是「${EXPECTED.name}」，实际：${JSON.stringify(manifest.name)}`);
  }
  if (manifest.version !== EXPECTED.version) {
    fail(`manifest 的 version 必须是 ${EXPECTED.version}，实际：${JSON.stringify(manifest.version)}`);
  }
  if (manifest.plugin_id !== EXPECTED.pluginId) {
    fail(`manifest 的 plugin_id 必须是 ${EXPECTED.pluginId}，实际：${JSON.stringify(manifest.plugin_id)}`);
  }
  if (typeof manifest.description !== 'string' || manifest.description.trim() === '') {
    fail('manifest 缺少中文 description（管理器插件列表显示的就是它）');
  } else if (!/[\u4e00-\u9fa5]/.test(manifest.description)) {
    fail('manifest 的 description 不是中文（管理器插件列表显示的就是它）');
  }
  if (!Array.isArray(manifest.permissions) || manifest.permissions.length !== 1 || manifest.permissions[0] !== 'storage') {
    fail(`permissions 必须恰好是 ["storage"]，实际：${JSON.stringify(manifest.permissions)}`);
  }
  for (const [key, message] of FORBIDDEN_MANIFEST_KEYS) {
    if (manifest[key] !== undefined) fail(message);
  }

  if (manifest.icons?.['128'] !== 'icon.png') fail('manifest 的 128 像素图标必须指向 icon.png');

  // 4. manifest 引用的每个资源都要在包里。
  const present = new Set(names.map((name) => name.split('/').slice(1).join('/')));
  const refs = new Set();
  const addRef = (value) => {
    if (typeof value === 'string' && value.trim()) refs.add(value.trim().replace(/\\/g, '/'));
  };
  addRef(manifest.background?.service_worker);
  for (const script of manifest.background?.scripts ?? []) addRef(script);
  for (const item of manifest.content_scripts ?? []) {
    for (const script of item.js ?? []) addRef(script);
    for (const style of item.css ?? []) addRef(style);
  }
  for (const value of Object.values(manifest.icons ?? {})) addRef(value);
  addRef(manifest.action?.default_popup);
  addRef(manifest.options_page);
  addRef(manifest.options_ui?.page);
  for (const item of manifest.web_accessible_resources ?? []) {
    for (const resource of item.resources ?? []) if (!resource.includes('*')) addRef(resource);
  }
  for (const ref of [...refs].sort()) {
    if (!present.has(ref)) fail(`manifest 引用的资源不在包内：${ref}`);
  }

  // 5. 只允许运行时文件；构建脚本、文档、另一平台产物都不行。
  for (const entry of entries) {
    const relative = entry.name.split('/').slice(1).join('/');
    const extension = path.extname(relative).toLowerCase();
    if (FORBIDDEN_EXTENSIONS.has(extension)) {
      fail(`ZIP 内出现不允许的扩展名：${entry.name}（${extension} 不是运行时文件）`);
      continue;
    }
    if (!PACKAGE_ENTRIES.includes(relative)) {
      fail(`ZIP 内出现不允许的文件：${relative}（只允许 ${PACKAGE_ENTRIES.join('、')}）`);
    }
    if (entry.size === 0) fail(`ZIP 内出现零字节文件：${entry.name}`);
    if (relative === 'icon.png' && (
      entry.data.length < 33
      || entry.data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
      || entry.data.toString('ascii', 12, 16) !== 'IHDR'
      || entry.data.readUInt32BE(16) !== 128
      || entry.data.readUInt32BE(20) !== 128
    )) {
      fail('icon.png 必须是 128 × 128 的 PNG');
    }
  }
  for (const name of PACKAGE_ENTRIES) {
    if (!present.has(name)) fail(`ZIP 缺少必需文件：${name}`);
  }

  // 6. 内容层面：不带凭证痕迹，不引远程脚本。
  for (const entry of entries) {
    if (!/\.(?:js|json)$/i.test(entry.name)) continue;
    const text = entry.data.toString('utf8');
    for (const [pattern, label] of CREDENTIAL_PATTERNS) {
      if (pattern.test(text)) fail(`文件内容含疑似账号或凭据痕迹：${entry.name} 命中「${label}」`);
    }
    if (/\.js$/i.test(entry.name) && REMOTE_URL.test(text)) {
      fail(`文件内容含远程 URL：${entry.name}（本版不得引入远程脚本或远程资源）`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    entries: summary,
    manifest,
    topDir,
    bytes: buffer.length,
  };
}

async function main() {
  const target = process.argv[2];
  if (!target) {
    console.error('用法：node verify-package.mjs <zip 路径>');
    process.exitCode = 2;
    return;
  }
  const result = verifyPackage(target);
  console.log(
    JSON.stringify(
      {
        zip: path.resolve(target),
        ok: result.ok,
        bytes: result.bytes,
        topDir: result.topDir,
        entries: result.entries,
        errors: result.errors,
      },
      null,
      2,
    ),
  );
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}

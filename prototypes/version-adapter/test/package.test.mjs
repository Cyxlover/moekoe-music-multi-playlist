// 打包校验的测试：一份「正常包」必须通过，每一种坏包必须被点名报错。
// 票面只要求四种坏包（多一层目录、缺 manifest、引用资源缺失、混入 .txt/.mjs），
// 其余用例是同一类错误的其他入口，见 docs/validation/ticket-7b-package-and-readme.md 的说明。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildZip, createPackage } from '../build-package.mjs';
import { EXPECTED, PACKAGE_DIR_NAME, PACKAGE_ENTRIES, verifyPackage } from '../verify-package.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const writable = path.join(root, 'mv3-writable');
const lf = (text) => text.replace(/\r\n/g, '\n');

// 正常包只构建一次：内容不变，重复构建的字节一致性由专门用例盯着。
const good = createPackage({ root });

/** 取出正常包的条目，供坏包用例按需破坏。 */
function goodEntries() {
  return good.entries.map((entry) => ({ name: entry.name, data: Buffer.from(entry.data) }));
}

function withEntry(entries, name, data) {
  return [...entries, { name, data: Buffer.isBuffer(data) ? data : Buffer.from(data) }];
}

function withoutEntry(entries, name) {
  return entries.filter((entry) => entry.name !== name);
}

function replaceEntry(entries, name, data) {
  return entries.map((entry) =>
    entry.name === name ? { name, data: Buffer.isBuffer(data) ? data : Buffer.from(data) } : entry,
  );
}

/** 断言校验失败，并且报错里有这句话。 */
function assertRejects(zip, expected) {
  const result = verifyPackage(zip);
  assert.equal(result.ok, false, `本该失败却通过了：${expected}`);
  const joined = result.errors.join('\n');
  assert.ok(
    joined.includes(expected),
    `报错里没有「${expected}」，实际报错：\n${joined}`,
  );
  return result;
}

test('正常包通过校验：七个条目、一层顶层目录、manifest 在顶层', () => {
  const result = verifyPackage(good.buffer);
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  assert.equal(result.topDir, PACKAGE_DIR_NAME);
  assert.deepEqual(
    result.entries.map((entry) => entry.name.split('/')[1]).sort(),
    [...PACKAGE_ENTRIES].sort(),
  );
  for (const entry of result.entries) {
    assert.equal(entry.name.split('/').length, 2, `条目不是两层：${entry.name}`);
  }
});

// 票 #13：面板样式表必须进包，并且必须是 isolated content_script 声明的那一份
// （浏览器注入，不受页面 CSP 的 script-src 'self' 限制）。少一个文件宿主会静默不注入。
test('运行时文件里有面板样式表 panel.css', () => {
  assert.equal(PACKAGE_ENTRIES.length, 7);
  assert.deepEqual(PACKAGE_ENTRIES, [
    'manifest.json',
    'panel.css',
    'icon.png',
    'worker.js',
    'lists-bundle.js',
    'isolated.js',
    'capability-main.js',
  ]);
  assert.deepEqual(good.entries.map((entry) => entry.name.split('/')[1]).sort(), [...PACKAGE_ENTRIES].sort());
  assert.deepEqual(good.manifest.content_scripts[1].css, ['panel.css']);
  // 缺文件与多文件两条错因都要点名 panel.css，不能只说「条目不对」。
  assertRejects(buildZip(withoutEntry(goodEntries(), `${PACKAGE_DIR_NAME}/panel.css`)), 'ZIP 缺少必需文件：panel.css');
  assertRejects(
    buildZip(withEntry(goodEntries(), `${PACKAGE_DIR_NAME}/panel.extra.css`, 'aside{color:red}')),
    'ZIP 内出现不允许的文件：panel.extra.css',
  );
});

test('两次构建字节完全一致（ZIP 可复现）', () => {
  const first = createPackage({ root });
  const second = createPackage({ root });
  assert.equal(first.sha256, second.sha256);
  assert.equal(first.buffer.length, second.buffer.length);
  assert.ok(first.buffer.equals(second.buffer));
});

test('ZIP 内文件字节等于 git blob 的 LF 字节（工作树 CRLF 不进包）', () => {
  for (const entry of good.entries) {
    const fileName = entry.name.split('/')[1];
    if (fileName === 'icon.png') {
      assert.deepEqual(entry.data, fs.readFileSync(path.join(writable, fileName)));
      assert.deepEqual(entry.data, fs.readFileSync(path.join(root, '../../public', fileName)));
      continue;
    }
    const onDisk = fs.readFileSync(path.join(writable, fileName), 'utf8');
    assert.equal(entry.data.toString('utf8'), lf(onDisk), `${entry.name} 与磁盘内容不一致`);
    assert.ok(!entry.data.toString('utf8').includes('\r'), `${entry.name} 里混进了 CR`);
  }
});

test('manifest 元数据符合票面要求，matches 保持 7a 原样', () => {
  const manifest = good.manifest;
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, EXPECTED.name);
  assert.equal(manifest.version, EXPECTED.version);
  assert.equal(typeof manifest.description, 'string');
  assert.match(manifest.description, /[\u4e00-\u9fa5]/, 'description 必须是中文');
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.deepEqual(manifest.icons, { 128: 'icon.png' });
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.equal(manifest.moekoe_native_hosts, undefined, '声明了 moekoe_native_hosts 会触发宿主额外校验');
  assert.equal(manifest.minversion, '1.7.2');
  // v1.0.0 交付物不带 prototype 字样；且与顶层目录名保持一致，便于在管理器 UI 与安装目录之间对上号。
  assert.equal(manifest.plugin_id, PACKAGE_DIR_NAME);
  const matches = ['http://127.0.0.1/*', 'file:///*/resources/app.asar/dist/index.html*'];
  assert.deepEqual(manifest.content_scripts.map((item) => item.matches), [matches, matches]);
});

test('顶层目录名不以 -main 结尾（宿主会剥掉这个后缀）', () => {
  assert.ok(!PACKAGE_DIR_NAME.endsWith('-main'));
  assert.equal(good.topDir, PACKAGE_DIR_NAME);
});

test('生成的运行时文件与源文件一致（防止 ZIP 装旧代码）', () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'moekoe-freshness-'));
  try {
    fs.mkdirSync(path.join(scratch, 'mv3-writable'), { recursive: true });
    for (const name of fs.readdirSync(root)) {
      if (name.endsWith('.mjs')) fs.copyFileSync(path.join(root, name), path.join(scratch, name));
    }
    for (const name of fs.readdirSync(writable)) {
      fs.copyFileSync(path.join(writable, name), path.join(scratch, 'mv3-writable', name));
    }
    for (const script of ['build-worker.mjs', 'build-isolated.mjs', 'build-main.mjs']) {
      const result = spawnSync(process.execPath, [path.join(scratch, 'mv3-writable', script)], {
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, `${script} 失败：${result.stderr}`);
    }
    for (const name of ['worker.js', 'lists-bundle.js', 'isolated.js', 'capability-main.js']) {
      const rebuilt = lf(fs.readFileSync(path.join(scratch, 'mv3-writable', name), 'utf8'));
      const tracked = lf(fs.readFileSync(path.join(writable, name), 'utf8'));
      assert.equal(rebuilt, tracked, `${name} 与源文件不一致：改源文件后要重跑对应的 build`);
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test('多一层目录：manifest 埋在子目录里，宿主找不到', () => {
  const entries = goodEntries().map((entry) => ({
    name: `${PACKAGE_DIR_NAME}/inner/${entry.name.split('/')[1]}`,
    data: entry.data,
  }));
  assertRejects(buildZip(entries), '两层结构');
});

test('缺 manifest.json', () => {
  assertRejects(buildZip(withoutEntry(goodEntries(), `${PACKAGE_DIR_NAME}/manifest.json`)), '缺少顶层 manifest.json');
});

test('manifest 引用的资源不在包内', () => {
  const entries = goodEntries().map((entry) =>
    entry.name.endsWith('/manifest.json')
      ? {
          name: entry.name,
          data: Buffer.from(
            JSON.stringify({ ...good.manifest, background: { service_worker: 'missing-worker.js' } }, null, 2),
          ),
        }
      : entry,
  );
  assertRejects(buildZip(entries), 'manifest 引用的资源不在包内：missing-worker.js');
});

test('混入 .txt（capability-bridge.txt 是构建输入，不是运行时文件）', () => {
  assertRejects(
    buildZip(withEntry(goodEntries(), `${PACKAGE_DIR_NAME}/capability-bridge.txt`, 'bridge')),
    '不允许的扩展名',
  );
});

test('混入 .mjs（build-*.mjs 是构建脚本）', () => {
  assertRejects(
    buildZip(withEntry(goodEntries(), `${PACKAGE_DIR_NAME}/build-worker.mjs`, '// build')),
    '不允许的扩展名',
  );
});

test('混入多余 .js（不在允许清单里）', () => {
  assertRejects(
    buildZip(withEntry(goodEntries(), `${PACKAGE_DIR_NAME}/extra.js`, 'console.log(1);')),
    '不允许的文件：extra.js',
  );
});

test('manifest_version 不是 3', () => {
  const entries = replaceEntry(
    goodEntries(),
    `${PACKAGE_DIR_NAME}/manifest.json`,
    JSON.stringify({ ...good.manifest, manifest_version: 2 }, null, 2),
  );
  assertRejects(buildZip(entries), 'manifest_version 必须是 3');
});

test('零字节文件', () => {
  assertRejects(
    buildZip(replaceEntry(goodEntries(), `${PACKAGE_DIR_NAME}/isolated.js`, Buffer.alloc(0))),
    '零字节文件',
  );
});

test('路径穿越条目（宿主直接 path.join 解压，会写到插件目录之外）', () => {
  assertRejects(
    buildZip(withEntry(goodEntries(), `${PACKAGE_DIR_NAME}/../evil.js`, 'x')),
    '路径穿越',
  );
});

test('绝对路径条目', () => {
  assertRejects(buildZip(withEntry(goodEntries(), '/evil.js', 'x')), '绝对路径');
});

test('反斜杠条目名（Windows 压缩工具的常见产物）', () => {
  const entries = goodEntries().map((entry) => ({
    name: entry.name.replace('/', '\\'),
    data: entry.data,
  }));
  assertRejects(buildZip(entries), '反斜杠');
});

test('条目名重复', () => {
  assertRejects(
    buildZip(withEntry(goodEntries(), `${PACKAGE_DIR_NAME}/worker.js`, 'duplicate')),
    '条目名重复',
  );
});

test('条目名仅大小写不同（Windows 上是同一个文件）', () => {
  assertRejects(
    buildZip(withEntry(goodEntries(), `${PACKAGE_DIR_NAME}/Worker.js`, 'case')),
    '仅大小写不同',
  );
});

test('两个顶层目录', () => {
  assertRejects(
    buildZip(withEntry(goodEntries(), 'another-plugin/manifest.json', '{}')),
    '顶层目录不唯一',
  );
});

test('顶层目录以 -main 结尾', () => {
  const entries = goodEntries().map((entry) => ({
    name: `${PACKAGE_DIR_NAME}-main/${entry.name.split('/')[1]}`,
    data: entry.data,
  }));
  assertRejects(buildZip(entries), '以 -main 结尾');
});

test('声明 host_permissions', () => {
  const entries = replaceEntry(
    goodEntries(),
    `${PACKAGE_DIR_NAME}/manifest.json`,
    JSON.stringify({ ...good.manifest, host_permissions: ['<all_urls>'] }, null, 2),
  );
  assertRejects(buildZip(entries), '不得声明 host_permissions');
});

test('声明 web_accessible_resources', () => {
  const entries = replaceEntry(
    goodEntries(),
    `${PACKAGE_DIR_NAME}/manifest.json`,
    JSON.stringify({ ...good.manifest, web_accessible_resources: [{ resources: ['*.js'], matches: ['<all_urls>'] }] }, null, 2),
  );
  assertRejects(buildZip(entries), '不得声明 web_accessible_resources');
});

test('声明 moekoe_native_hosts（会触发宿主额外校验）', () => {
  const entries = replaceEntry(
    goodEntries(),
    `${PACKAGE_DIR_NAME}/manifest.json`,
    JSON.stringify({ ...good.manifest, moekoe_native_hosts: [{ name: 'x' }] }, null, 2),
  );
  assertRejects(buildZip(entries), 'moekoe_native_hosts');
});

test('permissions 多于 storage', () => {
  const entries = replaceEntry(
    goodEntries(),
    `${PACKAGE_DIR_NAME}/manifest.json`,
    JSON.stringify({ ...good.manifest, permissions: ['storage', 'tabs'] }, null, 2),
  );
  assertRejects(buildZip(entries), 'permissions 必须恰好是');
});

test('缺中文 description', () => {
  const manifest = { ...good.manifest };
  delete manifest.description;
  const entries = replaceEntry(
    goodEntries(),
    `${PACKAGE_DIR_NAME}/manifest.json`,
    JSON.stringify(manifest, null, 2),
  );
  assertRejects(buildZip(entries), '中文 description');
});

test('name 或 version 与票面不符', () => {
  const entries = replaceEntry(
    goodEntries(),
    `${PACKAGE_DIR_NAME}/manifest.json`,
    JSON.stringify({ ...good.manifest, name: 'MoeKoe writable bridge prototype', version: '0.0.1' }, null, 2),
  );
  assertRejects(buildZip(entries), 'name 必须是');
  assertRejects(buildZip(entries), 'version 必须是');
});

test('manifest 不是合法 JSON', () => {
  assertRejects(
    buildZip(replaceEntry(goodEntries(), `${PACKAGE_DIR_NAME}/manifest.json`, '{ "name": ')),
    '不是合法 JSON',
  );
});

test('文件里混进疑似账号痕迹', () => {
  assertRejects(
    buildZip(replaceEntry(goodEntries(), `${PACKAGE_DIR_NAME}/worker.js`, 'const h = "Bearer abcdef1234567890";')),
    '账号或凭据痕迹',
  );
});

test('文件里出现远程 URL（本版不允许远程脚本）', () => {
  assertRejects(
    buildZip(replaceEntry(goodEntries(), `${PACKAGE_DIR_NAME}/isolated.js`, 'importScripts("https://example.com/x.js");')),
    '远程 URL',
  );
});

test('输入不是 ZIP', () => {
  assertRejects(Buffer.from('this is not a zip file at all'), '不是有效的 ZIP');
});

test('ZIP 内容被改坏（CRC 不匹配）', () => {
  const broken = Buffer.from(good.buffer);
  // 改本地头之后的第一段压缩数据：CRC 校验必须失败。
  const localStart = 30 + Buffer.byteLength(`${PACKAGE_DIR_NAME}/capability-main.js`);
  broken[localStart + 8] = broken[localStart + 8] ^ 0xff;
  assertRejects(broken, 'CRC');
});

test('目录条目（部分压缩工具会加）', () => {
  assertRejects(buildZip(withEntry(goodEntries(), `${PACKAGE_DIR_NAME}/`, '')), '目录条目');
});

test('空 ZIP', () => {
  assertRejects(buildZip([]), '没有任何条目');
});

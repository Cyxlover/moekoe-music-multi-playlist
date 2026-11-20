// 票 #13：面板必须是真实可用的浮层，而不是裸 <aside> 挂在 body 末尾。
//
// 这里只盯隔离里能证明的三件事：样式表走 manifest 注入（CSP 安全路径）、
// 结构契约（类名 / 收起 / 把手 / children 位置不变）、打包产物真的带上样式表。
// 布局、可见性、是否遮住宿主控件只能在真实客户端证明，现场数字与移交见
// docs/validation/ticket-7c-panel-styles.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createLists } from '../isolated-lists.mjs';
import { accountFor, emptyRoot } from '../list-store.mjs';
import { createPackage } from '../build-package.mjs';
import { PACKAGE_ENTRIES, verifyPackage } from '../verify-package.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const writable = path.join(root, 'mv3-writable');
const PANEL = fs.readFileSync(path.join(writable, 'isolated.js'), 'utf8');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(writable, 'manifest.json'), 'utf8'));
const MATCHES = ['http://127.0.0.1/*', 'file:///*/resources/app.asar/dist/index.html*'];

/** panel.css 必须存在且非空：manifest 声明了它，缺了宿主会静默不注入。 */
function stylesheet() {
  const file = path.join(writable, 'panel.css');
  assert.ok(fs.existsSync(file), 'panel.css 必须存在（manifest 的 css 注入靠它）');
  const css = fs.readFileSync(file, 'utf8');
  assert.ok(css.trim().length > 0, 'panel.css 不许是空文件');
  return css;
}

/** 极简规则切分：panel.css 是手写的扁平规则（@media 里的规则也按选择器单独捞出来）。 */
function rules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = re.exec(clean)) !== null) {
    const declarations = {};
    for (const chunk of match[2].split(';')) {
      const at = chunk.indexOf(':');
      if (at < 0) continue;
      const name = chunk.slice(0, at).trim();
      if (name) declarations[name] = chunk.slice(at + 1).trim();
    }
    for (const selector of match[1].split(',')) {
      const trimmed = selector.trim().replace(/\s+/g, ' ');
      if (trimmed && !trimmed.startsWith('@')) found.push({ selector: trimmed, declarations });
    }
  }
  return found;
}

/** 某个选择器上的全部声明；同一选择器出现多次时后面的覆盖前面的（与层叠一致）。 */
function styleOf(css, selector) {
  const found = rules(css).filter((rule) => rule.selector === selector);
  assert.ok(found.length > 0, `panel.css 里没有选择器「${selector}」`);
  return Object.assign({}, ...found.map((rule) => rule.declarations));
}

// 最小 DOM：与 test/isolated-panel.test.mjs 同一套路（真 Worker 当存储、假 MAIN 能力层当宿主），
// 只保留成功路径——这个文件不关心失败语义。
function node(tag) {
  const made = {
    tagName: tag, dataset: {}, textContent: '', value: '', children: [], removed: false,
    append(...kids) { made.children.push(...kids); },
    replaceChildren(...kids) { made.children = kids; },
    addEventListener(name, fn) { made['on' + name] = fn; },
    click() { return made.onclick?.({}); },
    remove() { made.removed = true; }
  };
  return made;
}

async function mounted({ queue = [{ hash: 'A', name: 'A' }], seed } = {}) {
  const key = 'moekoe-multi-playlist:lists';
  const store = seed === undefined ? {} : { [key]: structuredClone(seed) };
  const listeners = [];
  const requests = [];
  globalThis.chrome = {
    runtime: {
      id: 'moekoe-extension-id',
      onMessage: { addListener: (fn) => listeners.push(fn) },
      sendMessage: (message) => new Promise((resolve) => {
        listeners[0](message, { id: 'moekoe-extension-id' }, resolve);
      })
    },
    storage: {
      local: {
        get: async (name) => (name in store ? { [name]: structuredClone(store[name]) } : {}),
        set: async (value) => { Object.assign(store, structuredClone(value)); }
      }
    }
  };
  await import(`${pathToFileURL(path.join(writable, 'worker.js')).href}?v=${Math.random()}`);

  const box = node('aside');
  const panelListeners = {};
  const window = {
    addEventListener: (name, fn) => { panelListeners[name] = fn; },
    removeEventListener: (name) => { delete panelListeners[name]; },
    postMessage: (message, origin) => requests.push({ message, origin })
  };
  const document = {
    // 真实页面有 <html>；这里故意不给 style / getComputedStyle：主色读不到时必须走中性降级。
    documentElement: node('html'),
    querySelector: () => null,
    createElement: (tag) => (tag === 'aside' ? box : node(tag)),
    addEventListener() {},
    removeEventListener() {},
    body: { append() {} }
  };
  vm.runInNewContext(PANEL, {
    window, document, location: { hostname: '127.0.0.1', pathname: '/fixture/', origin: 'http://127.0.0.1' },
    chrome: globalThis.chrome, crypto: { randomUUID: () => String(requests.length + 1) },
    setTimeout: () => 0, clearTimeout: () => {}, __moekoeLists: { createLists }
  });

  const answer = () => {
    while (requests.length) {
      const { message } = requests.shift();
      const snapshot = { ok: true, accountId: '900000001', queue: queue.map((song) => ({ ...song })), current: null, playing: false };
      const result = message.action === 'snapshot' ? snapshot : { ...snapshot };
      panelListeners.message({ source: window, origin: 'http://127.0.0.1', data: { channel: 'moekoe-capability-response', id: message.id, result } });
    }
  };
  for (let round = 0; round < 12; round += 1) {
    answer();
    await new Promise((resolve) => setImmediate(resolve));
  }
  return { box, store };
}

test('manifest 用 isolated 条目的 css 字段注入 panel.css（硬要求 7：CSP 安全路径）', () => {
  const entries = MANIFEST.content_scripts;
  assert.equal(entries.length, 2, '仍然只有 MAIN 与 ISOLATED 两条 content_scripts');
  const [main, isolated] = entries;
  assert.deepEqual(isolated.js, ['lists-bundle.js', 'isolated.js']);
  assert.deepEqual(isolated.css, ['panel.css'], 'isolated 条目必须声明 css: ["panel.css"]');
  assert.equal(isolated.world, undefined, 'isolated 条目不写 world（默认就是 ISOLATED）');
  assert.equal(isolated.run_at, 'document_idle');
  // 两条 matches 一个字都不许改（硬要求 10）。
  assert.deepEqual(entries.map((item) => item.matches), [MATCHES, MATCHES]);
  assert.deepEqual(main.js, ['capability-main.js']);
  assert.equal(main.world, 'MAIN');
  assert.equal(main.css, undefined, 'MAIN 层不需要样式');
  assert.ok(stylesheet().length > 0, 'panel.css 要真的存在且非空');
});

test('panel.css 让面板脱离文档流并给自己封顶（硬要求 1/5）', () => {
  const css = stylesheet();
  const panel = styleOf(css, 'aside[data-moekoe-writable]');
  assert.equal(panel.position, 'fixed', '必须是浮层：装插件前后 document.body.scrollHeight 差 0');
  assert.equal(panel['box-sizing'], 'border-box');
  assert.equal(panel.all, 'initial', '先清掉宿主对 aside 与继承文本样式的影响');
  assert.match(panel['max-height'], /^min\(70vh, 640px\)$/, '面板自身封顶，不随歌曲数增长');
  assert.match(panel.width, /min\(360px, calc\(100vw - 40px\)\)/);
  assert.equal(panel.right, '20px');
  assert.equal(panel.bottom, '96px', '避开宿主底部播放控制条');
  assert.ok(Number(panel['z-index']) > 0);

  const songs = styleOf(css, 'aside[data-moekoe-writable] .moekoe-panel__songs');
  assert.equal(songs['overflow-y'], 'auto', '歌曲区要独立滚动');
  assert.match(songs['max-height'], /^min\(\d+vh, \d+px\)$/i, '歌曲区自己也要有上限');
  assert.equal(songs['min-height'], '0', '可缩容器里不给 0 就缩不下去');
});

test('panel.css 有边框/背景/圆角/间距/字号/悬停与焦点反馈，且不硬编码粉色（硬要求 4）', () => {
  const css = stylesheet();
  const panel = styleOf(css, 'aside[data-moekoe-writable]');
  assert.match(panel.border, /^1px solid /);
  assert.match(panel.background, /^#[0-9a-f]{6}$/i);
  assert.match(panel.color, /^#[0-9a-f]{6}$/i, '正文颜色不靠主色承载，对比度才稳');
  assert.ok(panel['border-radius']);
  assert.ok(panel.padding);
  assert.match(panel.font, /\b\d+px\b/, '要有明确字号');

  const flat = rules(css);
  assert.ok(flat.some((rule) => rule.selector.endsWith(':hover')), '要有悬停反馈');
  assert.ok(flat.some((rule) => /:focus-visible|:focus(?!-)/.test(rule.selector)), '要有焦点反馈');

  // 不硬编码某个用户的主题色（本机 themeColor=pink 只是设置之一）：主色一律走可覆盖的自定义属性。
  assert.ok(!/#(?:ffc0cb|ffb6c1|ff69b4|f48fb1|ff85c0|eb2f96|e91e63)/i.test(css), 'panel.css 不许写死粉色');
  assert.ok(!/\bpink\b/i.test(css), 'panel.css 不许出现 pink');
  assert.ok(css.includes('var(--moekoe-panel-accent, '), '主色必须带中性降级：var(--moekoe-panel-accent, …)');
});

test('面板带样式类，收起后只剩把手，再点能展开（硬要求 2/3）', async () => {
  const { box } = await mounted();
  assert.match(String(box.className), /\bmoekoe-panel\b/, 'aside 要带面板类名');
  assert.equal(box.dataset.moekoeWritable, '');
  assert.equal(box.dataset.collapsed, 'false', '默认展开：第一屏就能看到面板本体');
  // 结构契约：children[2] 是列表行、children[3] 是歌曲行（既有测试与 mv3 夹具都按位置取）。
  assert.equal(box.children[2].className, 'moekoe-panel__lists');
  assert.equal(box.children[3].className, 'moekoe-panel__songs');
  const collapse = box.children.find((kid) => kid.className === 'moekoe-panel__collapse');
  const handle = box.children.find((kid) => kid.className === 'moekoe-panel__handle');
  assert.ok(collapse, '要有收起按钮');
  assert.ok(handle, '要有收起后的入口把手');
  assert.equal(collapse.textContent, '收起');
  assert.equal(handle.textContent, '播放列表');
  await collapse.click();
  assert.equal(box.dataset.collapsed, 'true', '收起后只剩把手');
  await handle.click();
  assert.equal(box.dataset.collapsed, 'false', '点把手要能展开');
});

test('491 首全渲染时歌曲区仍是独立滚动容器（高度不随歌曲数线性增长，硬要求 5）', async () => {
  const seeded = emptyRoot();
  const account = accountFor(seeded, '900000001');
  for (let index = 0; index < 491; index += 1) {
    account.lists[0].items.push({ source: 'online', id: 'h' + index, hash: 'h' + index, name: '歌 ' + index });
  }
  seeded.imported = { done: true, accountId: '900000001' };
  seeded.active = { accountId: '900000001', generation: 1 };

  const { box } = await mounted({ seed: seeded });
  const songs = box.children[3];
  assert.equal(songs.children.length, 491, '491 首都要画出来（面板不分页），所以只能靠容器滚动');

  const css = stylesheet();
  const container = styleOf(css, 'aside[data-moekoe-writable] .moekoe-panel__songs');
  assert.equal(container['overflow-y'], 'auto', '歌曲区独立滚动');
  assert.notEqual(container['max-height'], 'auto');
  assert.notEqual(container['max-height'], 'none');
  assert.notEqual(styleOf(css, 'aside[data-moekoe-writable]')['max-height'], 'auto');
});

test('打包产物是六个条目，panel.css 在包内且字节等于 git blob', () => {
  const built = createPackage({ root });
  assert.equal(PACKAGE_ENTRIES.length, 6, '运行时文件从五个变六个');
  assert.ok(PACKAGE_ENTRIES.includes('panel.css'));
  assert.deepEqual(
    built.entries.map((entry) => entry.name.split('/')[1]).sort(),
    ['capability-main.js', 'isolated.js', 'lists-bundle.js', 'manifest.json', 'panel.css', 'worker.js'],
  );
  const entry = built.entries.find((item) => item.name.endsWith('/panel.css'));
  assert.ok(entry, 'panel.css 必须在包里');
  assert.ok(entry.data.length > 0);

  // 包里的字节必须等于 git blob（LF）：core.autocrlf=true，工作树是 CRLF，磁盘哈希对不上不算数。
  const expected = spawnSync('git', ['hash-object', '--', path.join('mv3-writable', 'panel.css')], { cwd: root, encoding: 'utf8' });
  assert.equal(expected.status, 0, '取不到 git blob：' + expected.stderr);
  const packed = spawnSync('git', ['hash-object', '--stdin'], { input: entry.data, encoding: 'utf8' });
  assert.equal(packed.status, 0, '算不出包内 blob：' + packed.stderr);
  assert.equal(packed.stdout.trim(), expected.stdout.trim(), '包里的 panel.css 与 git blob 不一致');
  assert.deepEqual(verifyPackage(built.buffer).errors, []);
});

test('样式只从 manifest 注入：面板自己不插 <style>，主色只写一个自定义属性', () => {
  assert.ok(!/createElement\(\s*['"]style['"]/.test(PANEL), '面板不许自己插 <style>（页面 CSP 可能拒绝）');
  assert.ok(!/document\.head\.append/.test(PANEL));
  assert.ok(PANEL.includes('getComputedStyle'), '主色优先从宿主的 CSS 变量读');
  assert.ok(PANEL.includes('--moekoe-panel-accent'), '主色要落成一个可覆盖的自定义属性');
  // 除了那个自定义属性，不写内联样式：面板外观全部来自 panel.css。
  assert.deepEqual(PANEL.match(/\.style\.\w+/g) ?? [], ['.style.setProperty'], '只允许 setProperty 写自定义属性');
});

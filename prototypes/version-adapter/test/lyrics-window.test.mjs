// #35：歌词窗口 = 宿主的第二个 BrowserWindow，加载**同一个** dist/index.html，只多一个 hash。
//
// electron/appServices.js:239-240
//   lyricsWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: 'lyrics' });
// → URL 是 file:///…/resources/app.asar/dist/index.html#lyrics。
//
// #8 为查询串把 matches 写成 `file:///*/resources/app.asar/dist/index.html*`，末尾的 `*` 同时也放过了
// `#lyrics`，所以 MAIN 世界的能力层也会被注入到歌词窗口。那个窗口是 #/lyrics 路由、PlayerControl
// 没挂载：能力调用只会一直超时，而 MAIN 侧还持有私有的 Vue/Pinia 对象，更不该在那个窗口里动手。
//
// 这里测的是**生成物** mv3-writable/capability-main.js（真 MAIN 脚本装进 vm），不是模板本身。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { bootBridge, mainSource, bridgeTemplate } from './bridge-harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(await readFile(path.join(here, '..', 'mv3-writable', 'manifest.json'), 'utf8'));

test('the lyrics window never reaches connectHost and the bridge stays silent', async () => {
  const bridge = bootBridge({ hash: '#lyrics' });
  // connectHost 在 IIFE 闭包里换不掉，但它读宿主结构只会走 document.querySelectorAll('[id="app"]')，
  // 所以「没被调用」在这里有唯一的可观察痕迹：一次查询都没有。
  assert.deepEqual(bridge.queries, [], '歌词窗口里 connectHost 一次都不许被调用');
  // 连 message 监听都不许注册：注册了就会应答，也会把 panic 留给超时。
  assert.deepEqual(bridge.listeners.message ?? [], [], '桥不许在歌词窗口里注册 message 监听');
  await assert.rejects(bridge.ask('snapshot'), /桥没有回应/, '歌词窗口里桥不该有任何回应');
  // 一个宿主入口都没碰：追加/点播/暂停统统没发生。
  assert.deepEqual(bridge.calls, [], '一个宿主入口都不许碰');
  assert.deepEqual(bridge.plays, []);
  assert.deepEqual(bridge.pauses, []);
  assert.deepEqual(bridge.outbox, [], '也不许往外发任何消息');
});

test('the #/lyrics form is silent too', async () => {
  const bridge = bootBridge({ hash: '#/lyrics' });
  assert.deepEqual(bridge.queries, []);
  assert.deepEqual(bridge.listeners.message ?? [], []);
  await assert.rejects(bridge.ask('snapshot'), /桥没有回应/);
});

test('the main window still answers and genuinely reads the host', async () => {
  // 反向约束：守卫不能顺手把正常页面也判掉。空 hash 与查询串 hash 都必须照旧工作。
  for (const hash of ['', '#/?x=1', '#/home']) {
    const bridge = bootBridge({ hash, queue: [{ hash: 'A', name: 'A' }] });
    const answer = await bridge.ask('snapshot');
    assert.equal(answer.ok, true, `hash=${JSON.stringify(hash)} 时主窗口必须应答：${answer.error}`);
    assert.ok(bridge.queries.includes('[id="app"]'), `hash=${JSON.stringify(hash)} 时 connectHost 必须真的被调用`);
  }
});

test('connectHost refuses a lyrics document even when a caller bypasses the bridge', async () => {
  // 纵深防御：#35 要求两个世界都判。桥的顶层守卫是「连监听都不装」，connectHost 这一道是
  // 「就算将来有别的调用方绕过桥，也不许在歌词窗口里碰私有对象」—— 这里直接把它叫起来。
  const { connectHost, BUILD } = await import('../adapter.mjs');
  const document = {
    location: { origin: 'file://', protocol: 'file:', pathname: '/x/resources/app.asar/dist/index.html', hash: '#lyrics' },
    querySelectorAll: selector => { queries.push(selector); return []; }
  };
  const queries = [];
  assert.throws(() => connectHost(document, { hash: BUILD.sha256 }), /歌词窗口不提供适配宿主/, 'connectHost 必须自己拒绝歌词窗口');
  assert.deepEqual(queries, [], '拒绝要发生在读宿主结构之前');
});

test('the generated bridge carries the lyrics gate and the manifest keeps the query-string wildcard', async () => {
  // 生成物必须自己带着这道判断：守卫写在模板里、由 build-main.mjs 拼进来，人肉改生成物是被禁止的。
  assert.ok(bridgeTemplate.includes('lyrics'), 'capability-bridge.txt 缺少歌词窗口判断');
  assert.ok(mainSource.includes('lyrics'), '生成物 capability-main.js 缺少歌词窗口判断（忘了重跑 build-main.mjs？）');
  // #35 第 4 条：不许用「把 matches 改窄」来绕过——末尾的 `*` 是 #8 为查询串加的，
  // 删掉它主窗口（index.html?playback=…）就不再注入。
  for (const entry of manifest.content_scripts) {
    const file = entry.matches.filter(pattern => pattern.startsWith('file:'));
    assert.deepEqual(file, ['file:///*/resources/app.asar/dist/index.html*'], `matches 被改窄了：${JSON.stringify(entry.matches)}`);
  }
});

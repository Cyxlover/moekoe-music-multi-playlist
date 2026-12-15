import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBridge } from './bridge-harness.mjs';

// 票 #32（7v）决定（用户 2026-11-17 明确否决了「每动作都验一次整包」）：
// 整个前端的指纹**每个 document 只验一次**，页面重载自然失效——不做基于时间的节流。
//
// 为什么这件事值得钉住：verifyBuild 每次都要把 dist 里那个 853,914 字节的
// index-8oha73DT.js 取回来重算 SHA-256（capability-bridge.txt 的 bytes()）。
// 面板每点一下、每次预热取图、每次观测队列都要走一遍能力往返，于是「打开一个 491 首的列表」
// 除了 49 张封面之外还要把这 850 KB 下载几十次。审计表第 7 行记的就是这条。
//
// 这些断言跑的是**生成物** mv3-writable/capability-main.js，夹具只替换浏览器 API
// （XHR 会记下每一次 send()，见 bridge-harness.mjs），不替换 adapter 的任何函数。
const settle = async () => { for (let i = 0; i < 5; i += 1) await new Promise(resolve => setImmediate(resolve)); };
const SONG = { hash: 'FC2FBAE20F74C10E3326E2F5DC823678', name: '伤心太平洋' };
const noCover = async () => ({ status: 200, body: { status: 1, error_code: 0, data: [{ info: { image: '' } }] } });

test('the whole bundle is fetched once per document, however many actions run', async () => {
  const bridge = bootBridge({ kugouapi: noCover });
  await settle();
  // 桥一装好就会为了「在线右键菜单」验一次整包（menuTick），那一次就是这份 document 的结论。
  const atBoot = bridge.fetches.length;
  assert.equal(atBoot, 1, '启动时验一次整包：这是允许的唯一一次');
  assert.equal((await bridge.ask('snapshot', {})).ok, true);
  assert.equal((await bridge.ask('snapshot', {})).ok, true);
  // 取图走的是同一条前置校验，也必须复用这份结论。
  assert.equal((await bridge.ask('cover', SONG)).ok, true);
  assert.equal(bridge.fetches.length, atBoot, '同一 document 里后续动作一律复用已验过的结论');
});

test('a failed verification is never remembered as a result', async () => {
  // failFetch：让第一次取字节回 500（真机上就是「前端包读不到」）。
  // 失败绝不能被当成结论记住，否则一次网络抖动等于整页永久拒绝适配。
  const bridge = bootBridge({ failFetch: 1 });
  await settle();
  assert.equal(bridge.fetches.length, 1, '启动那次取字节失败');
  assert.equal((await bridge.ask('snapshot', {})).ok, true, '失败之后下一次必须重新验，并且能成功');
  assert.equal(bridge.fetches.length, 2);
  assert.equal((await bridge.ask('snapshot', {})).ok, true);
  assert.equal(bridge.fetches.length, 2, '成功之后才允许记住');
});

test('two actions that start together share one fetch', async () => {
  // 观测（queueTick）与菜单（menuTick）是两条独立的异步路径，可能同时发现「还没验过」。
  // 各验一次就等于白下载两遍 850 KB，所以并发的请求要合到同一个在飞的校验上。
  const bridge = bootBridge();
  await settle();
  const before = bridge.fetches.length;
  const [first, second] = await Promise.all([bridge.ask('snapshot', {}), bridge.ask('snapshot', {})]);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(bridge.fetches.length, before, '同时在飞的两次动作只许验一次');
});

test('a same-directory future build is checked by capabilities, per source', async () => {
  const b = bootBridge({ future: true });
  assert.equal((await b.ask('snapshot', {})).ok, true);
  delete b.player.addCloudMusicToQueue;
  assert.equal((await b.ask('play', { ...SONG, id: SONG.hash, source: 'cloud' })).ok, false);
  assert.equal((await b.ask('play', { ...SONG, id: SONG.hash, source: 'online' })).ok, true);
  assert.equal(b.fetches.length, 1);
});
test('a changed queue or missing pause blocks writes, without simulating an empty queue', async () => {
  for (const badQueue of [true, false]) {
    const b = bootBridge({ future: true, queue: badQueue ? [{}] : [] });
    if (!badQueue) delete b.player.pause;
    const state = await b.ask('snapshot', {});
    assert.equal(state.kind, 'read-only');
    assert.equal(state.accountId, '900000001');
    assert.equal(state.queue, undefined);
    assert.equal((await b.ask('play', { ...SONG, id: SONG.hash, source: 'online' })).ok, false);
    assert.equal(b.plays.length, 0);
  }
});

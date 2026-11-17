import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBridge } from './bridge-harness.mjs';

// 桥跑在 vm 的另一个 realm 里，回来的对象原型与本文件不同，deepStrictEqual 会因此失败；
// 统一先过一遍 JSON，比较的是形状与取值，不是 realm。
const plain = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

// MAIN 世界的封面取图（票 #27 / 7s）：唯一可用通道是 /privilege/lite。
// 这些断言跑的是 mv3-writable/capability-main.js 这份**生成物**（build-main.mjs 拼出来的），
// 所以既钉住桥的行为，也钉住「规则确实来自 cover-store.mjs」这条依赖。
//
// 真机实测（docs/validation/ticket-7s-cover-fetch.md §1）：
// - 参数必须写进 query string，第二个参数必须给空对象 {}；payload 形式实测 502 / error_code -1；
// - 假 hash 也「成功」：200 / body.status 1 / dataLen 1，只是 info.image 是空的；
// - 正常响应 38–150 ms，慢时能到 3245 ms。

const TEMPLATE = 'http://imge.kugou.com/stdmusic/{size}/20250125/20250125121812555268.jpg';
const URL_480 = 'http://imge.kugou.com/stdmusic/480/20250125/20250125121812555268.jpg';
const HASH = 'FC2FBAE20F74C10E3326E2F5DC823678';
const SONG = { hash: HASH, name: '伤心太平洋' };
const wrap = (body, status = 200) => ({ status, body, cookie: [], headers: {} });
const hit = () => wrap({ status: 1, error_code: 0, data: [{ hash: HASH, singername: '任贤齐', albumname: '毕业旅行', info: { image: TEMPLATE } }] });

test('a cover request carries the hash in the query string and an empty object', async () => {
  const bridge = bootBridge({ kugouapi: async () => hit() });
  const result = await bridge.ask('cover', SONG);
  assert.deepEqual(plain(bridge.requests), [{ route: `/privilege/lite?hash=${HASH}`, payload: {} }]);
  assert.deepEqual(plain(result), { ok: true, hash: HASH, kind: 'cover', url: URL_480, author: '任贤齐', album: '毕业旅行' });
  // 这条路径一次宿主入口都不许碰：取封面不改队列、不改当前曲、不碰 store（验收第 7 条的前半）。
  assert.deepEqual(plain(bridge.calls), []);
  assert.deepEqual(plain(bridge.plays), []);
});

test('a hit is reported as a cover and the cache key is the requested hash', async () => {
  // 真机两次实测：响应里的 hash 是请求 hash 的原样回显，但缓存键由请求时的 hash 决定，
  // 不看回显——归并策略是宿主的事，写串缓存就是我们的错。
  const bridge = bootBridge({ kugouapi: async () => wrap({ status: 1, data: [{ hash: 'SOMETHING-ELSE', info: { image: TEMPLATE } }] }) });
  const result = await bridge.ask('cover', SONG);
  assert.equal(result.hash, HASH);
  assert.equal(result.kind, 'cover');
});

test('a fake hash that comes back 200 with an empty image is a miss, never a cover', async () => {
  // 真机实测：假 hash 回 status 200 / body.status 1 / dataLen 1，只有 info.image 是空的。
  const bridge = bootBridge({ kugouapi: async () => wrap({ status: 1, error_code: 0, data: [{ hash: 'AAAAAAAABBBBBBBBCCCCCCCCDDDDDDDD', info: { image: '' } }] }) });
  const result = await bridge.ask('cover', SONG);
  assert.deepEqual(plain(result), { ok: true, hash: HASH, kind: 'missing' });
  assert.equal(result.url, undefined, '没封面就不许给出地址');
});

test('a request failure is reported as failed, never as "no cover"', async () => {
  // 502 / error_code -1 是真机 payload 形式实测回来的形状。
  const bad = bootBridge({ kugouapi: async () => wrap({ error_code: -1 }, 502) });
  assert.equal((await bad.ask('cover', SONG)).kind, 'failed');
  // 网络异常（请求本身抛）也一样：桥如实报 ok:false，页面据此不写负缓存。
  const thrown = bootBridge({ kugouapi: async () => { throw new Error('NETWORK_DOWN'); } });
  const result = await thrown.ask('cover', SONG);
  assert.equal(result.ok, false);
  assert.match(result.error, /NETWORK_DOWN/);
  assert.equal(result.kind, undefined);
  // 宿主没给 kugouapi（例如改版后的客户端）：同样不写负缓存，也不碰宿主。
  const missing = bootBridge();
  const absent = await missing.ask('cover', SONG);
  assert.equal(absent.ok, false);
  assert.match(absent.error, /kugouapi unavailable/);
  assert.deepEqual(plain(missing.requests), []);
});

test('a malformed cover payload is refused before any request is made', async () => {
  const bridge = bootBridge({ kugouapi: async () => hit() });
  for (const payload of [null, {}, { hash: HASH }, { hash: HASH, name: 'x', extra: 1 }, { hash: '', name: 'x' }, { hash: 7, name: 'x' }]) {
    const result = await bridge.ask('cover', payload);
    assert.equal(result.ok, false, JSON.stringify(payload));
    assert.match(result.error, /unsupported payload/, JSON.stringify(payload));
  }
  assert.deepEqual(bridge.requests, []);
});

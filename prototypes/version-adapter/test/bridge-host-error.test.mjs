// 票 #42（规范轴报告第 3 条）：`connectHost` 抛错必须是「有答复的失败」，不是「没有答复」。
//
// `capability-bridge.txt` 的 `perform()` 里，`const host = connectHost(document, proof)` 原本写在
// `try` 之外（`:178`，`try` 在 `:179`）。它一抛，`perform()` 就返回一个 rejected promise，
// `receive()` 里的 `await perform(...)` 把这个 rejection 整条丢掉：页面一个
// `moekoe-capability-response` 都不发，隔离侧只能等满 5 秒，拿到的是 `bridge timeout`，
// 面板上写「与页面通信超时，请刷新页面后重试」。
//
// 而真实的失败是「宿主结构变了」（定位不到挂载根 / 播放器形状变化 / 缺少已验证的 Store），
// 刷新页面不会让它变好——用户照着提示做一次，再看到同一句话。所以这条必须走
// perform 的 catch，原样把原因交回隔离侧（`isolated.js` 的 `reasonOf` 只剥结构字符，中文原样显示）。
//
// 这里跑的是**生成物** `mv3-writable/capability-main.js`：让 `[id="app"]` 一个都不返回，
// `adapter.mjs:60` 就会抛「无法唯一定位挂载根」。夹具只改 document 查询，不换 adapter 的函数。
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBridge } from './bridge-harness.mjs';

test('a host shape change comes back as a readable failure instead of a dead bridge', async () => {
  // roots: [] —— 页面里没有挂载根（宿主改版、或注入落在还没挂载的时刻）。
  const bridge = bootBridge({ roots: [] });
  const started = Date.now();
  const answer = await bridge.ask('snapshot', {});
  const elapsed = Date.now() - started;

  assert.equal(answer.ok, false, '定位不到挂载根时不许当成成功');
  // 原因要原样回到隔离侧：隔离层据此显示中文，而不是把 'bridge timeout' 翻成「请刷新页面」。
  assert.equal(answer.error, '无法唯一定位挂载根', '失败原因必须回到隔离侧');
  // 桥自己的应答是同步的（没有网络、没有定时器），离 5 秒预算差着三个数量级。
  // 这条断言是「有答复」与「干等超时」的分界线：红的时候根本收不到答复。
  assert.ok(elapsed < 900, `不许等满超时（实测 ${elapsed} ms）`);
  // 定位不到宿主时一个宿主入口都不许碰，也不许往外发多余消息。
  assert.deepEqual(bridge.plays, [], '一个宿主入口都不许碰');
  assert.deepEqual(bridge.calls, []);
  assert.deepEqual(bridge.pauses, []);
  assert.equal(bridge.outbox.length, 1, '一问一答：只许有这一个应答');
});

test('the same guard holds for every action, not just snapshot', async () => {
  // 每条动作都先过 connectHost（cover 除外：取图不碰宿主对象，所以它在 connectHost 之前就返回了）。
  // 修好之后这一组全是「有答复的失败」，修好之前全是超时。
  for (const [action, payload] of [
    ['append', { hash: 'A', name: 'a', source: 'online' }],
    ['play', { hash: 'A', name: 'a', source: 'online' }],
    ['pause', {}],
    ['context', {}]
  ]) {
    const bridge = bootBridge({ roots: [] });
    const answer = await bridge.ask(action, payload);
    assert.equal(answer.ok, false, `${action} 不许当成成功`);
    assert.equal(answer.error, '无法唯一定位挂载根', `${action} 的失败原因必须回到隔离侧`);
  }
});

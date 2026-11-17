// #39：插件对宿主对象的包装必须可还原。
//
// 规格（docs/requirements/multi-playlist-issue-spec.md 故事 76）：「作为用户，我希望重载和退出时
// 移除插件自己的菜单、监听及包装，以便不产生重复入口或残留影响。」同文件：「清理仅移除本插件
// 拥有的监听、观察器、菜单和函数包装」。
//
// 这里测的是 MAIN 能力层真正装上的那个包装：用 test/bridge-harness.mjs 跑真的 capability-main.js，
// 宿主的 ContextMenu 组件由测试提供，因此「包装有没有被还原」是在宿主对象上按引用观察的，
// 不是看插件自己回报了什么。
import assert from 'node:assert/strict';
import test from 'node:test';

import { bootBridge } from './bridge-harness.mjs';

// 宿主每个页面各挂一个 ContextMenu 实例（Home、DiscoverNewSongContent、PlaylistDetail、Search
// 都各自 q(kA, {ref_key:'contextMenuRef', ...})），路由切换时旧实例卸载、新实例挂上。
const menu = (label, calls) => {
  const openContextMenu = (event, song) => {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    calls.push({ menu: label, hash: song && (song.hash || song.FileHash) });
  };
  return { type: { __name: 'ContextMenu' }, exposed: { openContextMenu }, subTree: null, label, original: openContextMenu };
};

const context = (event = { preventDefault() {}, clientX: 10, clientY: 20 }, song = { FileHash: 'HASH_A', OriSongName: 'A - 歌手' }) => ({ event, song });

// 触发 pagehide：夹具的 window.removeEventListener 有真实语义，所以要在清理前把 handler 取出来，
// 这样「清理之后再来一次」也是同一次卸载，而不是伪造一个新事件。
const hide = harness => {
  const handlers = (harness.listeners.pagehide || []).slice();
  assert.equal(handlers.length, 1, 'pagehide 只挂一个清理函数');
  for (const handler of handlers) handler({});
  return handlers[0];
};

test('pagehide puts the host function back by reference instead of leaving our wrapper on it', async () => {
  const calls = [];
  const host = menu('A', calls);
  const harness = bootBridge({ contextMenus: [host] });

  await harness.ask('context', null);
  const wrapped = host.exposed.openContextMenu;
  assert.notEqual(wrapped, host.original, '菜单打开时宿主对象上应当是插件包装');

  hide(harness);

  assert.equal(host.exposed.openContextMenu, host.original, '清理后必须按引用还原成宿主原函数');
});

test('cleanup never overwrites a function the host put back by itself', async () => {
  const calls = [];
  const host = menu('A', calls);
  const harness = bootBridge({ contextMenus: [host] });

  await harness.ask('context', null);
  assert.notEqual(host.exposed.openContextMenu, host.original);

  // 宿主自己换回了新函数（例如组件重新暴露了方法）。插件不许把我们的包装又盖回去。
  const hostReplacement = () => {};
  host.exposed.openContextMenu = hostReplacement;

  hide(harness);

  assert.equal(host.exposed.openContextMenu, hostReplacement, '宿主已替换该属性时清理不动它');
});

test('cleanup can run again without throwing', async () => {
  const calls = [];
  const host = menu('A', calls);
  const harness = bootBridge({ contextMenus: [host] });

  await harness.ask('context', null);
  const handler = hide(harness);

  assert.doesNotThrow(() => handler({}), '重复 pagehide 不许抛错');
  assert.doesNotThrow(() => handler({}), '卸载之后再卸载也不许抛错');
  assert.equal(host.exposed.openContextMenu, host.original, '重复清理之后仍然是宿主原函数');
});

test('cleanup also drops the message listener it installed', async () => {
  const calls = [];
  const host = menu('A', calls);
  const harness = bootBridge({ contextMenus: [host] });

  await harness.ask('context', null);
  assert.equal((harness.listeners.message || []).length, 1, '桥挂了一个消息监听');

  hide(harness);

  assert.equal((harness.listeners.message || []).length, 0, '清理之后不再有消息监听');
});

test('a function the host swapped in gets wrapped afresh instead of losing capture', async () => {
  const calls = [];
  const host = menu('A', calls);
  const harness = bootBridge({ contextMenus: [host] });

  await harness.ask('context', null);

  // 组件自己换了个新函数（重新 expose）。旧记录里的「原函数」已经不是宿主现在用的那个，
  // 继续把调用转给它就是错的；应当围着当前函数重新装。
  const hostReplacement = (event, song) => {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    calls.push({ menu: '宿主新函数', hash: song && (song.hash || song.FileHash) });
  };
  host.exposed.openContextMenu = hostReplacement;

  // 下一次菜单打开前，桥的 context 动作会按当前组件树重装（真实流程就是 menuTick → context）。
  await harness.ask('context', null);
  assert.notEqual(host.exposed.openContextMenu, hostReplacement, '按宿主当前函数重新装上了包装');

  const seen = context({}, { FileHash: 'HASH_SWAPPED', OriSongName: '新函数 - 歌手' });
  host.exposed.openContextMenu(seen.event, seen.song);

  const answer = await harness.ask('context', null);
  assert.equal(answer.context.hash, 'HASH_SWAPPED', '捕获仍然有效');
  assert.deepEqual(calls, [{ menu: '宿主新函数', hash: 'HASH_SWAPPED' }], '调用转给了宿主当前函数，不是旧函数');

  hide(harness);
  assert.equal(host.exposed.openContextMenu, hostReplacement, '还原成宿主当前函数，不是已不用的旧函数');
});

test('a route change rebinds the wrapper to the page that is actually on screen and releases the old one', async () => {
  const calls = [];
  const oldPage = menu('旧页面', calls);
  const newPage = menu('新页面', calls);
  const harness = bootBridge({ contextMenus: [oldPage] });

  await harness.ask('context', null);
  assert.notEqual(oldPage.exposed.openContextMenu, oldPage.original, '旧页面先被包装');

  // 路由切换：旧页面卸载、新页面挂上。宿主的组件树里现在只有新实例。
  harness.setMenus([newPage]);

  await harness.ask('context', null);

  assert.equal(oldPage.exposed.openContextMenu, oldPage.original, '离开的页面必须被还原，不能留着包装');
  assert.notEqual(newPage.exposed.openContextMenu, newPage.original, '当前页面必须被包装');

  const seen = context({}, { FileHash: 'HASH_NEW', OriSongName: '新歌 - 歌手' });
  newPage.exposed.openContextMenu(seen.event, seen.song);
  const answer = await harness.ask('context', null);

  // 上下文对象来自桥的沙箱（另一个 realm），逐字段比而不是 deepEqual——deepStrictEqual 连原型一起比。
  assert.equal(answer.context.hash, 'HASH_NEW', '捕获的应当是当前页面这一首');
  assert.equal(answer.context.name, '新歌 - 歌手');
  assert.deepEqual(calls, [{ menu: '新页面', hash: 'HASH_NEW' }], '宿主原方法照常被调用，参数没有变');
});

test('pagehide after a route change restores every page it ever wrapped', async () => {
  const calls = [];
  const oldPage = menu('旧页面', calls);
  const newPage = menu('新页面', calls);
  const harness = bootBridge({ contextMenus: [oldPage] });

  await harness.ask('context', null);
  harness.setMenus([newPage]);
  await harness.ask('context', null);

  hide(harness);

  assert.equal(oldPage.exposed.openContextMenu, oldPage.original);
  assert.equal(newPage.exposed.openContextMenu, newPage.original, '当前页面的包装也要还原');
});

test('the wrapper still passes the host arguments through untouched', async () => {
  const calls = [];
  const host = menu('A', calls);
  const harness = bootBridge({ contextMenus: [host] });

  await harness.ask('context', null);

  const event = { preventDefault() {}, clientX: 3, clientY: 4 };
  const song = { FileHash: 'HASH_A', OriSongName: 'A - 歌手' };
  const returned = host.exposed.openContextMenu(event, song, 7);

  assert.equal(calls.length, 1, '宿主原方法被调用一次');
  assert.equal(calls[0].hash, 'HASH_A');
  assert.equal(returned, undefined, '返回值原样透传');
});

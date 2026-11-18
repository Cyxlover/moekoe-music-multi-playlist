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

// #49（7x9）：路由切换后这一页的**第一次右键必定没有插件项**，第二次 100% 正常。
//
// 真机证据是 `capture.calls` 的增量：第一击 +0、第二击 +1 —— 而 `calls` 只可能由我们包装过的
// openContextMenu 增加，所以第一击是「宿主这次右键根本没经过包装」，不是「包装调用了但载荷没 hash」。
//
// 根因：安装时机只有两条——① 隔离层在菜单**已经开出来之后**才来问身份（context 动作）；
// ② 500 ms 轮询，而它在第一次装成功后就 clearInterval 停表了。换路由后新页面挂的是新实例，
// 轮询已停，于是新实例要等到「菜单已开出来」才被装 → 第一击必然丢。
//
// 修法（本票）：document 上挂**捕获阶段**的 contextmenu，在宿主自己的处理函数（冒泡）之前
// 同步把当前页面的实例包上。下面这条用例钉的就是这个分界：捕获阶段跑完之后、宿主处理之前，
// 方法必须已经是包装过的，捕获的必须是这一次右键那一首。
test('the first right-click after a route change is already wrapped before the host handles it', async () => {
  const calls = [];
  const oldPage = menu('旧页面', calls);
  const newPage = menu('新页面', calls);
  const harness = bootBridge({ contextMenus: [oldPage] });

  // 旧页面用「问一次身份」把它装好——这一步模拟换路由之前的一切正常。
  await harness.ask('context', null);
  assert.notEqual(oldPage.exposed.openContextMenu, oldPage.original, '旧页面先被包装');

  // 换路由：旧实例卸载、新实例挂上。轮询此时早已停表（第一次装成功就停了）。
  harness.setMenus([newPage]);

  // 这一次右键的捕获阶段：桥应当在这里就把新实例包上，不等隔离层来问身份。
  const event = harness.fireContextMenu();

  assert.notEqual(
    newPage.exposed.openContextMenu,
    newPage.original,
    '捕获阶段结束时，宿主随后要调用的必须已经是插件包装（否则这一击就是 +0 calls）'
  );

  // 宿主随后在自己的处理函数里调用它（原来的语义、原来的参数）。
  const song = { FileHash: 'HASH_FIRST', OriSongName: '第一击那首 - 歌手' };
  newPage.exposed.openContextMenu(event, song);

  // 隔离层这时才来问身份：拿到的必须是这一次右键那一首，不是上一页留下的。
  const answer = await harness.ask('context', null);
  assert.equal(answer.context.hash, 'HASH_FIRST', '第一击的身份必须在这一次右键里就捕获到');
  assert.equal(answer.context.name, '第一击那首 - 歌手');
  assert.deepEqual(calls, [{ menu: '新页面', hash: 'HASH_FIRST' }], '宿主原方法照常被调用一次');
});

test('the capture listener is dropped by the same cleanup that restores the wrapper', async () => {
  const calls = [];
  const host = menu('A', calls);
  const harness = bootBridge({ contextMenus: [host] });

  await harness.ask('context', null);
  assert.equal((harness.docListeners.contextmenu || []).length, 1, '桥在 document 上挂了一个捕获监听');

  hide(harness);

  assert.equal((harness.docListeners.contextmenu || []).length, 0, '清理之后不再有捕获监听');
  assert.equal(host.exposed.openContextMenu, host.original, '包装同时按引用还原');
});

test('a right-click with no reachable host never breaks the hosting menu', async () => {
  // 宿主还没装配好（连接不上）：捕获阶段必须静默返回，不许抛错、不许拦下这次右键。
  const harness = bootBridge({ contextMenus: [], roots: [] });
  const event = { type: 'contextmenu', defaultPrevented: false, prevented: 0, preventDefault() { this.prevented += 1; } };

  assert.doesNotThrow(() => harness.fireContextMenu(event), '拿不到宿主时捕获监听不许抛错');
  assert.equal(event.prevented, 0, '插件不许拦下宿主自己的右键菜单');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { activeComponents, connectHost, accountLists, describeSong, BUILD } from '../adapter.mjs';

function fixture() {
  const listeners = new Set();
  const info = { userid: 900000001 };
  Object.defineProperty(info, 'token', { get() { throw new Error('Credential read is forbidden'); }, enumerable: true });
  const auth = { UserInfo: info, $subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
  const raw = [{ hash: 'same', name: 'same title' }, { hash: 'same', fileid: 4, isCloud: true }, { hash: 'local-a', cacheKey: 'folder/a', isLocal: true }];
  const queue = { getQueue: () => raw };
  const player = { type: { __name: 'PlayerControl' }, exposed: { pause() {}, addSongToQueue() {}, addLocalMusicToQueue() {}, addCloudMusicToQueue() {}, playing: { __v_isRef: true, value: false } } };
  const app = { config: { globalProperties: { $pinia: { _s: new Map([['MoeData', auth], ['MusicQueue', queue]]) } } } };
  const root = { isConnected: true, __vue_app__: app, _vnode: { component: { appContext: { app }, subTree: { children: [{ component: player }] } } } };
  const document = { querySelectorAll: () => [root] };
  return { document, auth, raw, root, player, listeners, change(id) { auth.UserInfo = id == null ? null : { userid: id }; for (const fn of listeners) fn(); } };
}

test('account identity reads only userid, never enumerates credential-bearing state', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 });
  assert.equal(adapter.account().id, '900000001');
  assert.equal(adapter.rawQueue().length, 3);
  adapter.dispose();
});
test('account generation invalidates stale writes and retains five separate in-memory lists', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  const old = lists.lease(); lists.add(0, { hash: 'a' }, old);
  f.change(900000002);
  assert.deepEqual(lists.counts(), [0, 0, 0, 0, 0]);
  assert.throws(() => lists.add(0, { hash: 'stale' }, old), /过期操作/);
  f.change(900000001);
  assert.deepEqual(lists.counts(), [1, 0, 0, 0, 0]);
  f.change(null);
  assert.equal(adapter.account().id, null);
  assert.throws(() => lists.counts(), /未登录/);
});
test('snapshots do not expose the backing queue array', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 });
  adapter.rawQueue().pop();
  assert.equal(f.raw.length, 3);
});
test('a cross-source hash conflict leaves the selected list unchanged until explicitly resolved', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  lists.add(0, f.raw[0], lists.lease());
  lists.add(0, f.raw[0], lists.lease());
  assert.throws(() => lists.add(0, f.raw[1], lists.lease()), /来源冲突/);
  assert.deepEqual(lists.add(0, f.raw[0], lists.lease()), { length: 1, added: false, hint: '已存在' });
  assert.deepEqual(lists.counts(), [1, 0, 0, 0, 0]);
  lists.add(1, f.raw[1], lists.lease());
  assert.deepEqual(lists.counts(), [1, 1, 0, 0, 0]);
  assert.equal(describeSong(f.raw[1]).source, 'cloud');
});
test('unverified build or ambiguous active player is rejected', () => {
  const f = fixture();
  assert.throws(() => connectHost(f.document, { hash: 'different' }), /构建验证/);
  f.root._vnode.component.subTree.children.push({ component: { ...f.player } });
  assert.throws(() => connectHost(f.document, { hash: BUILD.sha256 }), /唯一定位活动播放器/);
});
test('deactivated cached players and inactive suspense branches are ignored', () => {
  const f = fixture();
  f.root._vnode.component.subTree.children.push({ component: { ...f.player, isDeactivated: true } });
  const list = activeComponents({ suspense: { activeBranch: f.root._vnode, pendingBranch: { component: f.player } } });
  assert.equal(list.filter(c => c.type?.__name === 'PlayerControl').length, 1);
});
test('component traversal tolerates cycles and rejects unbounded graphs', () => {
  const cycle = { children: [] }; cycle.children.push(cycle);
  assert.deepEqual(activeComponents(cycle), []);
  assert.throws(() => activeComponents({ children: [{}, {}, {}] }, 2), /边界/);
});
test('dispose removes subscriptions and invalidates all reads', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 });
  assert.equal(f.listeners.size, 1);
  adapter.dispose(); adapter.dispose();
  assert.equal(f.listeners.size, 0);
  assert.throws(() => adapter.account(), /失效/);
});
test('invalid source identity and list index are rejected', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  assert.throws(() => describeSong({ name: 'ambiguous title' }), /身份/);
  assert.throws(() => lists.add(5, { hash: 'a' }, lists.lease()), /编号/);
});
test('a missing host hash does not silently bypass conflict detection', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  assert.throws(() => lists.add(0, { isLocal: true, cacheKey: 'folder/a' }, lists.lease()), /宿主 hash/);
  assert.deepEqual(lists.counts(), [0, 0, 0, 0, 0]);
});

// 规格 12：恢复按钮从记录歌曲开头开始，无记录从第一首，空列表只提示（不打断当前播放）。
test('restore starts from the recorded song, else the first song, and only hints on an empty list', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  assert.deepEqual(lists.restore(0), { kind: 'empty', hint: '列表为空' });
  lists.add(0, { hash: 'one' }, lists.lease());
  lists.add(0, { hash: 'two' }, lists.lease());
  assert.deepEqual(lists.restore(0), { kind: 'first', item: { source: 'online', id: 'one', hash: 'one', name: '' } });
  lists.note(0, { hash: 'two' }, lists.lease());
  assert.deepEqual(lists.restore(0), { kind: 'record', item: { source: 'online', id: 'two', hash: 'two', name: '' } });
  assert.equal(lists.restore(0).startAtSeconds, undefined);
});

// 规格 12/17：记录跟随歌曲身份而非旧索引，排序与移除都不得改变记录指向的歌曲。
test('a record follows song identity through reorder and removal rather than an old index', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  for (const hash of ['one', 'two', 'three']) lists.add(0, { hash }, lists.lease());
  lists.note(0, { hash: 'two' }, lists.lease());
  lists.move(0, { hash: 'three' }, 0, lists.lease());
  assert.deepEqual(lists.items(0).map(item => item.id), ['three', 'one', 'two']);
  assert.deepEqual(lists.recordOf(0), { source: 'online', id: 'two', hash: 'two', name: '' });
  // 记录曲被删：优先原后一首。
  assert.deepEqual(lists.remove(0, { hash: 'two' }, lists.lease()), { removed: 'two', record: 'one' });
  // 移除未记录的歌曲保留记录。
  lists.note(0, { hash: 'one' }, lists.lease());
  assert.deepEqual(lists.remove(0, { hash: 'three' }, lists.lease()), { removed: 'three', record: 'one' });
});

// 规格 17：记录曲被删时优先原后一首，否则剩余前一首，空则清记录。
test('removing the recorded song falls back to the following song, else the previous one, else null', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  for (const hash of ['one', 'two', 'three']) lists.add(0, { hash }, lists.lease());
  lists.note(0, { hash: 'two' }, lists.lease());
  assert.deepEqual(lists.remove(0, { hash: 'two' }, lists.lease()), { removed: 'two', record: 'three' });
  lists.note(0, { hash: 'three' }, lists.lease());
  assert.deepEqual(lists.remove(0, { hash: 'three' }, lists.lease()), { removed: 'three', record: 'one' });
  lists.note(0, { hash: 'one' }, lists.lease());
  assert.deepEqual(lists.clear(0, lists.lease()), { items: 0, record: null });
  assert.deepEqual(lists.items(0), []);
  assert.deepEqual(lists.restore(0), { kind: 'empty', hint: '列表为空' });
});

// 规格 13：追加不改目标记录；同来源已存在只提示不移动，当前曲不重播。
test('adding to a list never moves an existing song or changes its playback record', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  for (const hash of ['one', 'two', 'three']) lists.add(0, { hash }, lists.lease());
  lists.note(0, { hash: 'two' }, lists.lease());
  assert.deepEqual(lists.add(0, { hash: 'one' }, lists.lease()), { length: 3, added: false, hint: '已存在' });
  assert.deepEqual(lists.items(0).map(item => item.id), ['one', 'two', 'three']);
  assert.equal(lists.recordOf(0).id, 'two');
});

// 账号代次：所有会改状态的操作都拒绝过期租约，不写入新账号。
test('every list mutation rejects a stale account lease', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  lists.add(0, { hash: 'one' }, lists.lease());
  lists.note(0, { hash: 'one' }, lists.lease());
  const stale = lists.lease();
  f.change(900000009);
  for (const run of [
    () => lists.note(0, { hash: 'one' }, stale),
    () => lists.move(0, { hash: 'one' }, 0, stale),
    () => lists.remove(0, { hash: 'one' }, stale),
    () => lists.clear(0, stale),
  ]) assert.throws(run, /过期操作/);
  assert.deepEqual(lists.counts(), [0, 0, 0, 0, 0]);
});

test('clearing needs the confirmation the user accepted and changes nothing before it', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  const lease = lists.lease();
  lists.add(2, { hash: 'a' }, lease); lists.add(2, { hash: 'b' }, lease); lists.note(2, { hash: 'b' }, lease);
  const request = lists.requestClear(2, lease);
  assert.equal(request.items, 2);
  assert.equal(request.index, 2);
  assert.deepEqual(lists.items(2).map(song => song.hash), ['a', 'b']);
  assert.equal(lists.recordOf(2).hash, 'b');
  assert.deepEqual(lists.confirmClear(request.token, lease), { index: 2, items: 0, record: null });
  assert.deepEqual(lists.items(2), []);
  assert.equal(lists.recordOf(2), null);
  assert.deepEqual(lists.counts(), [0, 0, 0, 0, 0]);
});

test('a clear confirmation is single use and dies with the account generation', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  const lease = lists.lease();
  lists.add(0, { hash: 'a' }, lease);
  const request = lists.requestClear(0, lease);
  lists.confirmClear(request.token, lease);
  assert.throws(() => lists.confirmClear(request.token, lease), /确认已失效/);
  lists.add(1, { hash: 'b' }, lease);
  const other = lists.requestClear(1, lease);
  f.change(900000002);
  f.change(900000001);
  assert.throws(() => lists.confirmClear(other.token, lists.lease()), /确认已失效/);
  assert.deepEqual(lists.items(1).map(song => song.hash), ['b']);
});

test('a deferred play intent is voided by a confirmed clear before it reaches the host', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  const lease = lists.lease();
  lists.add(0, { hash: 'a' }, lease); lists.add(0, { hash: 'b' }, lease);
  const intent = lists.beginPlay(0, lease);
  assert.equal(lists.commitPlay(intent.token, lease), true);
  const deferred = lists.beginPlay(0, lease);
  const request = lists.requestClear(0, lease);
  lists.confirmClear(request.token, lease);
  assert.throws(() => lists.commitPlay(deferred.token, lease), /播放意图已失效/);
});

test('a play intent cannot be replayed and dies with the account generation', () => {
  const f = fixture(), adapter = connectHost(f.document, { hash: BUILD.sha256 }), lists = accountLists(adapter);
  const lease = lists.lease();
  lists.add(1, { hash: 'a' }, lease);
  const intent = lists.beginPlay(1, lease);
  lists.commitPlay(intent.token, lease);
  assert.throws(() => lists.commitPlay(intent.token, lease), /播放意图已失效/);
  const other = lists.beginPlay(1, lease);
  f.change(900000002);
  assert.throws(() => lists.commitPlay(other.token, lists.lease()), /播放意图已失效/);
});

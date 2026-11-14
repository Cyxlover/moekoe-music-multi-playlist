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
  assert.equal(lists.add(0, f.raw[0], lists.lease()), 1);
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

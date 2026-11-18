import test from 'node:test';
import assert from 'node:assert/strict';
import { planAdd, resolveConflict, CONFLICT_CHOICES, addItem, moveItem, removeItem } from '../list-store.mjs';
import { accountLists } from '../adapter.mjs';

const online = (hash, name = hash) => ({ source: 'online', id: hash, hash, name });
const cloud = (hash, id = 'cloud-' + hash) => ({ source: 'cloud', id, hash, name: hash });
const local = (hash, id = 'local-' + hash) => ({ source: 'local', id, hash, name: hash });

// 规格 13/10：任意目标列表统一追加末尾；同来源重复只提示不移动；同 hash 跨来源必须由用户明确选择。
test('an append plan separates a plain append, a same-source duplicate and a cross-source conflict', () => {
  const items = [online('A')];
  assert.deepEqual(planAdd(items, online('B')), { kind: 'append' });
  assert.deepEqual(planAdd(items, online('A')), { kind: 'duplicate' });
  assert.deepEqual(planAdd(items, cloud('A')), { kind: 'conflict', existing: online('A'), at: 0 });
  assert.deepEqual(items, [online('A')], '计划阶段绝不改动列表');
});

test('the three conflict choices only do what they say and never silently rewrite the list', () => {
  assert.deepEqual(CONFLICT_CHOICES, ['keep', 'replace', 'cancel']);

  const kept = [cloud('A'), online('B')];
  const keep = resolveConflict(kept, online('A'), 'keep');
  assert.equal(keep.status, 'kept');
  assert.deepEqual(kept, [cloud('A'), online('B')], '保留原来源：一个字段都不动');

  const cancelled = [cloud('A'), online('B')];
  assert.equal(resolveConflict(cancelled, online('A'), 'cancel').status, 'cancelled');
  assert.deepEqual(cancelled, [cloud('A'), online('B')], '取消：同样一个字段都不动');

  const replaced = [online('B'), cloud('A'), online('C')];
  const outcome = resolveConflict(replaced, online('A'), 'replace');
  assert.equal(outcome.status, 'replaced');
  assert.equal(outcome.at, 1, '改用新来源是原位替换，不挪位置');
  assert.deepEqual(replaced.map(item => item.source + ':' + item.id), ['online:B', 'online:A', 'online:C']);
  assert.deepEqual(outcome.previous, cloud('A'), '把被替换的来源交回去，好在记录里跟着换身份');
});

// 「改用新来源」如果会造出同一来源的两条同 hash 条目，等同静默删掉一条：拒绝，并让用户先自己移除。
test('replacing a conflict refuses when the new source is already in the same list', () => {
  const items = [cloud('A'), online('A', 'other-id')];
  assert.throws(() => resolveConflict(items, online('A', 'other-id'), 'replace'), /同来源重复/);
  assert.equal(items.length, 2);
});

test('a conflict choice is rejected when there is nothing to resolve, or when it is not a real choice', () => {
  assert.throws(() => resolveConflict([online('A')], online('A'), 'keep'), /没有需要处理的来源冲突/);
  assert.throws(() => resolveConflict([online('A')], online('B'), 'keep'), /没有需要处理的来源冲突/);
  assert.throws(() => resolveConflict([cloud('A')], online('A'), 'overwrite'), /未知的冲突选择/);
});

test('a list may hold different versions from different sources as long as the hash differs', () => {
  const items = [online('A'), local('A-local'), cloud('A-cloud')];
  assert.deepEqual(planAdd(items, online('A-local')), { kind: 'conflict', existing: local('A-local'), at: 1 });
  assert.deepEqual(planAdd(items, online('Z')), { kind: 'append' });
  assert.equal(addItem(items, online('Z')).added, true);
  assert.deepEqual(items.map(item => item.hash), ['A', 'A-local', 'A-cloud', 'Z']);
});

// 同一个 hash 在**不同**列表里可以各用各的来源：冲突只对目标列表成立。
test('the same hash can live in two lists with different sources', () => {
  const one = [cloud('A')];
  const two = [online('A')];
  assert.deepEqual(planAdd(two, online('A')), { kind: 'duplicate' });
  assert.deepEqual(planAdd(one, cloud('A')), { kind: 'duplicate' });
  assert.equal(one[0].source, 'cloud');
  assert.equal(two[0].source, 'online');
});

// 排序与移除的既有规则在本票不改：记录跟身份走，不跟下标走。
test('reorder and removal keep following song identity, not array position', () => {
  const items = [online('A'), online('B'), online('C')];
  assert.deepEqual(moveItem(items, online('C'), 0), ['C', 'A', 'B']);
  assert.deepEqual(removeItem(items, online('B'), online('B')), { removed: 'B', record: online('A') });
});

// ---- 会话层：菜单点选落到「往某列表末尾追加」这一步 ----
function hostStub({ queue = [], id = '900000001' } = {}) {
  let account = { id, generation: 0 };
  const listeners = new Set();
  return {
    player: new Proxy({}, { get: () => () => {} }),
    queue,
    account: () => ({ ...account }),
    onAccount(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    rawQueue: () => queue.slice(),
    switchTo(next) { account = { id: next, generation: account.generation + 1 }; for (const fn of listeners) fn({ ...account }); }
  };
}

test('appending from the menu only ever touches the target list', () => {
  const host = hostStub({ queue: [{ hash: 'HOST', name: 'HOST' }] });
  const lists = accountLists(host);
  lists.ready();
  lists.add(1, { hash: 'B' }, lists.lease());
  lists.note(1, { hash: 'B' }, lists.lease());
  lists.browse(3, lists.lease());
  const before = lists.view();

  const appended = lists.append(2, { hash: 'X', name: 'X' }, lists.lease());
  assert.equal(appended.status, 'appended');
  assert.equal(appended.length, 1);

  const after = lists.view();
  assert.deepEqual(lists.items(2).map(item => item.hash), ['X'], '追加到末尾');
  assert.equal(after.current, before.current, '不切换当前列表');
  assert.equal(after.browsing, before.browsing, '不改浏览列表');
  assert.deepEqual(after.lists.map(list => list.count), [0, 1, 1, 0, 0]);
  assert.equal(after.lists[1].record, 'B', '目标之外列表的记录原样');
});

test('appending a song already in the target list only reports it and moves nothing', () => {
  const lists = accountLists(hostStub());
  lists.ready();
  lists.add(2, { hash: 'A' }, lists.lease());
  lists.add(2, { hash: 'B' }, lists.lease());
  const before = lists.items(2);
  const outcome = lists.append(2, { hash: 'A' }, lists.lease());
  assert.equal(outcome.status, 'duplicate');
  assert.equal(outcome.hint, '已存在');
  assert.deepEqual(lists.items(2), before, '已存在就一动不动');
});

test('appending a cross-source hash reports the conflict instead of writing', () => {
  const lists = accountLists(hostStub());
  lists.ready();
  lists.add(0, { hash: 'A' }, lists.lease());
  const conflict = lists.append(0, { isCloud: true, fileid: 'cloud-a', hash: 'A' }, lists.lease());
  assert.equal(conflict.status, 'conflict');
  assert.deepEqual(conflict.existing, { source: 'online', id: 'A', hash: 'A', name: '' });
  assert.equal(conflict.at, 0);
  assert.deepEqual(lists.items(0).map(item => item.source + ':' + item.id), ['online:A'], '冲突不写、不删、不替换');
});

test('resolving a conflict with replace keeps the position and moves the record with the identity', () => {
  const lists = accountLists(hostStub());
  lists.ready();
  lists.add(0, { hash: 'A' }, lists.lease());
  lists.add(0, { hash: 'B' }, lists.lease());
  lists.note(0, { hash: 'A' }, lists.lease());

  // 云盘身份取 hash：#2 的源码核对显示队列里的云盘条目只有 `{id,hash,name,author,img,timeLength,url,isCloud}`
  // （没有 fileid/kv_id，那两个字段只出现在云盘页列表对象），而宿主播放云盘正是按 hash 走 `/user/cloud/url`。
  // 所以这里即使给了一个 fileid，身份仍然是 hash —— 见 docs/validation/ticket-5-local-and-cloud-restore.md。
  const outcome = lists.resolve(0, { isCloud: true, fileid: 'cloud-a', hash: 'A' }, lists.lease(), 'replace');
  assert.equal(outcome.status, 'replaced');
  assert.deepEqual(lists.items(0).map(item => item.source + ':' + item.id), ['cloud:A', 'online:B']);
  assert.deepEqual(lists.recordOf(0), { source: 'cloud', id: 'A', hash: 'A', name: '' }, '记录跟着同一首歌的新身份');
});

test('resolving with keep or cancel leaves the list and the record untouched', () => {
  for (const choice of ['keep', 'cancel']) {
    const lists = accountLists(hostStub());
    lists.ready();
    lists.add(0, { hash: 'A' }, lists.lease());
    lists.note(0, { hash: 'A' }, lists.lease());
    const outcome = lists.resolve(0, { isCloud: true, fileid: 'cloud-a', hash: 'A' }, lists.lease(), choice);
    assert.equal(outcome.status, choice === 'keep' ? 'kept' : 'cancelled');
    assert.deepEqual(lists.items(0).map(item => item.source + ':' + item.id), ['online:A']);
    assert.equal(lists.recordOf(0).source, 'online');
  }
});

// 菜单上下文绑定账号代次：账号换了之后，旧菜单里的点选必须被拒绝，而不是写进新账号。
test('a menu context captured before an account switch is refused', () => {
  const host = hostStub();
  const lists = accountLists(host);
  lists.ready();
  const captured = lists.lease();
  host.switchTo('900000002');
  assert.throws(() => lists.append(0, { hash: 'X' }, captured), /过期操作/);
  assert.deepEqual(lists.counts(), [0, 0, 0, 0, 0], '被拒绝的选择没有写进任何列表');
});

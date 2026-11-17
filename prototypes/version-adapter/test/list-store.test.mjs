import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCHEMA_VERSION, LIST_COUNT, LIMITS, DEFAULT_NAMES,
  emptyRoot, emptyAccount, emptyLists, parseRoot, accountFor, importQueue,
  entryShape, accountShape, rootShape, addItem, moveItem, removeItem, restorePlan, renameList,
  adoptPlan, queueKey, classifyQueue
} from '../list-store.mjs';

// 规格 11：持久化只保存可重建的描述。这份测试固定 schema 的形状、版本号和拒绝规则，
// 让 Worker 与页面会话共用同一份定义，避免两处各自漂移。

const item = (hash, source = 'online') => ({ source, id: hash, hash, name: hash });

test('a store that has never been written asks for the first import instead of guessing', () => {
  assert.deepEqual(parseRoot(undefined), { status: 'empty' });
  assert.deepEqual(parseRoot(null), { status: 'empty' });
});

test('a fresh root carries the format version and one five-list account factory', () => {
  const root = emptyRoot();
  assert.equal(root.version, SCHEMA_VERSION);
  assert.deepEqual(root.imported, { done: false, accountId: null });
  assert.deepEqual(root.accounts, {});
  const account = emptyAccount();
  assert.equal(account.lists.length, LIST_COUNT);
  assert.deepEqual(account.lists.map(list => list.name), DEFAULT_NAMES);
  assert.deepEqual(account.lists.map(list => list.items.length), [0, 0, 0, 0, 0]);
  assert.deepEqual(account.records, [null, null, null, null, null]);
  assert.equal(account.current, 0);
  assert.equal(account.browsing, 0);
  assert.deepEqual(rootShape(root), root);
});

test('a document from a later format version is reported, never migrated in place', () => {
  const future = { ...emptyRoot(), version: SCHEMA_VERSION + 1 };
  assert.deepEqual(parseRoot(future), { status: 'unknown-version', version: SCHEMA_VERSION + 1 });
  const older = { ...emptyRoot(), version: 0 };
  assert.deepEqual(parseRoot(older), { status: 'unknown-version', version: 0 });
});

test('damaged data is reported as corrupt without being rewritten', () => {
  const account = emptyAccount();
  const cases = {
    'not an object': 'state',
    'missing imported': { version: SCHEMA_VERSION, accounts: {}, active: { accountId: null, generation: 0 } },
    'unknown source': { ...emptyRoot(), accounts: { 900000001: { ...account, lists: [{ name: 'x', items: [{ source: 'elsewhere', id: 'A', hash: 'A', name: 'A' }] }, ...emptyLists().slice(1)] } } },
    'extra entry field': { ...emptyRoot(), accounts: { 900000001: { ...account, lists: [{ name: 'x', items: [{ ...item('A'), file: 'handle' }] }, ...emptyLists().slice(1)] } } },
    'too many items': { ...emptyRoot(), accounts: { 900000001: { ...account, lists: [{ name: 'x', items: Array.from({ length: LIMITS.items + 1 }, (_v, i) => item('h' + i)) }, ...emptyLists().slice(1)] } } },
    'blank list name': { ...emptyRoot(), accounts: { 900000001: { ...account, lists: [{ name: '', items: [] }, ...emptyLists().slice(1)] } } },
    'six lists': { ...emptyRoot(), accounts: { 900000001: { ...account, lists: [...emptyLists(), { name: 'extra', items: [] }] } } },
    'current out of range': { ...emptyRoot(), accounts: { 900000001: { ...account, current: 5 } } },
    'account id is not a host id': { ...emptyRoot(), accounts: { nickname: account } },
    'record with no identity': { ...emptyRoot(), accounts: { 900000001: { ...account, records: [{ source: 'online', hash: 'A' }, null, null, null, null] } } }
  };
  for (const [name, raw] of Object.entries(cases)) {
    const parsed = parseRoot(raw);
    assert.equal(parsed.status, 'corrupt', `${name} must be corrupt, got ${JSON.stringify(parsed)}`);
    assert.equal(typeof parsed.reason, 'string', name);
    assert.ok(parsed.reason.length > 0, name);
  }
});

test('only fields a later session can rebuild are accepted on a stored entry', () => {
  assert.deepEqual(entryShape({ source: 'online', id: 'A', hash: 'A', name: 'A' }), { source: 'online', id: 'A', hash: 'A', name: 'A' });
  for (const bad of [
    { source: 'online', id: 'A', hash: 'A', name: 'A', file: { name: 'song.mp3' } },
    { source: 'online', id: 'A', hash: 'A', name: 'A', url: 'blob:http://127.0.0.1/temporary' },
    { source: 'local', id: 'folder/a', hash: '', name: 'A' },
    { source: 'online', id: 'A', hash: 'A' },
    { source: 'online', id: 'A', hash: 7, name: 'A' },
    { source: 'online', id: 'A', hash: 'x'.repeat(LIMITS.hash + 1), name: 'A' },
    { source: 'cloud', id: 'c', hash: 'h', name: 'x'.repeat(LIMITS.name + 1) },
    null, 'A', []
  ]) assert.equal(entryShape(bad), null, JSON.stringify(bad));
});

test('the first import puts the whole host queue into list one exactly once', () => {
  const root = emptyRoot();
  const backlog = [item('A'), item('B'), item('C')];
  const first = importQueue(root, '900000001', backlog);
  assert.deepEqual(first, { imported: true, count: 3, truncated: 0, hint: null });
  assert.deepEqual(root.imported, { done: true, accountId: '900000001' });
  assert.deepEqual(accountFor(root, '900000001').lists[0].items.map(it => it.id), ['A', 'B', 'C']);
  assert.deepEqual(accountFor(root, '900000001').lists.slice(1).map(list => list.items.length), [0, 0, 0, 0]);

  const again = importQueue(root, '900000001', backlog);
  assert.deepEqual(again, { imported: false, count: 0, truncated: 0, hint: null }, 'a second enable must not import again');
  assert.equal(accountFor(root, '900000001').lists[0].items.length, 3);
});

test('a later account starts empty and never inherits the first account lists', () => {
  const root = emptyRoot();
  importQueue(root, '900000001', [item('A')]);
  const second = accountFor(root, '900000002');
  assert.deepEqual(second.lists.map(list => list.items.length), [0, 0, 0, 0, 0]);
  assert.equal(second.current, 0);
  assert.equal(second.browsing, 0);
  assert.equal(accountFor(root, '900000001').lists[0].items.length, 1);
  // 账号数据按可靠账号 ID 分区，键集合里只有数字 ID。
  assert.deepEqual(Object.keys(root.accounts).sort(), ['900000001', '900000002']);
});

test('the stored account keeps current and browsing apart', () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  importQueue(root, '900000001', [item('A'), item('B')]);
  account.browsing = 3;
  assert.equal(accountFor(root, '900000001').browsing, 3);
  assert.equal(accountFor(root, '900000001').current, 0);
  assert.deepEqual(rootShape(root).accounts['900000001'].browsing, 3);
});

test('a stored account round-trips through shape validation unchanged', () => {
  const root = emptyRoot();
  importQueue(root, '900000001', [item('A'), item('b', 'cloud')]);
  const stored = accountFor(root, '900000001');
  assert.deepEqual(accountShape(structuredClone(stored)), stored);
});

test('a cross-source hash conflict is refused instead of replacing the stored song', () => {
  const items = [item('A')];
  assert.throws(() => addItem(items, item('A', 'cloud')), /来源冲突/);
  assert.deepEqual(addItem(items, item('A')), { length: 1, added: false, hint: '已存在' });
  assert.deepEqual(items, [item('A')]);
});

test('a reorder moves one song and rejects a target outside the list', () => {
  const items = [item('A'), item('B'), item('C')];
  assert.deepEqual(moveItem(items, item('C'), 0), ['C', 'A', 'B']);
  assert.throws(() => moveItem(items, item('C'), 9), /目标位置无效/);
  assert.throws(() => moveItem(items, item('missing'), 0), /歌曲不在列表中/);
});

test('removing the recorded song falls back to the song after it, else before it', () => {
  const items = [item('A'), item('B'), item('C')];
  assert.deepEqual(removeItem(items, item('B'), item('B')), { removed: 'B', record: item('C') });
  const rest = [item('A'), item('B')];
  assert.deepEqual(removeItem(rest, item('B'), item('B')), { removed: 'B', record: item('A') });
  const only = [item('A')];
  assert.deepEqual(removeItem(only, null, item('A')), { removed: 'A', record: null });
});

test('a restore plan prefers the record, then the first song, then a hint', () => {
  assert.deepEqual(restorePlan([], null), { kind: 'empty', hint: '列表为空' });
  assert.deepEqual(restorePlan([item('A')], null), { kind: 'first', item: item('A') });
  assert.deepEqual(restorePlan([item('A'), item('B')], item('B')), { kind: 'record', item: item('B') });
  assert.deepEqual(restorePlan([item('A')], item('gone')), { kind: 'first', item: item('A') });
});

test('a list name is bounded and never blank', () => {
  const lists = emptyLists();
  assert.equal(renameList(lists, 1, '通勤'), '通勤');
  assert.equal(lists[1].name, '通勤');
  assert.throws(() => renameList(lists, 1, '   '), /名称/);
  assert.throws(() => renameList(lists, 1, 'x'.repeat(LIMITS.name + 1)), /名称/);
  assert.throws(() => renameList(lists, 9, 'x'), /编号/);
  assert.equal(lists[1].name, '通勤');
});

// 队列整体替换的判定必须只用可观测状态：两次快照的条目身份与顺序。
// 不看「调用了哪个函数」，也不看调用次数——所以这里全部只用条目数组进、条目数组出。
test('a queue key names the exact identity and order of every entry', () => {
  assert.equal(queueKey([]), '', '空队列有一个稳定的键');
  assert.equal(queueKey([item('A'), item('B')]), queueKey([item('A'), item('B')]), '同样的身份与顺序给同样的键');
  assert.notEqual(queueKey([item('A'), item('B')]), queueKey([item('B'), item('A')]), '顺序变了就是另一个键');
  assert.notEqual(queueKey([item('A')]), queueKey([item('A', 'cloud')]), '来源变了就是另一个键');
  assert.equal(queueKey(null), '', '拿不到队列时不猜，按空处理');
});

test('a queue that only gained one song is an insertion, never a replacement', () => {
  const before = [item('A'), item('B')];
  assert.deepEqual(classifyQueue(before, [item('A'), item('B')]), { kind: 'same' });
  assert.deepEqual(classifyQueue(before, [item('A'), item('B'), item('C')]), { kind: 'insert', item: item('C') }, '追加一首');
  assert.deepEqual(classifyQueue(before, [item('C'), item('A'), item('B')]), { kind: 'insert', item: item('C') }, '插到最前也算单曲插入');
  assert.deepEqual(classifyQueue(before, [item('A'), item('C'), item('B')]), { kind: 'insert', item: item('C') }, '下一首播放插到中间也算单曲插入');
  assert.deepEqual(classifyQueue(before, [item('A'), item('C'), item('B'), item('D')]), { kind: 'replace' }, '一次多出两首就不是单曲插入，宁可多问一次也不自动写');
});

test('a queue whose contents were replaced is reported as a replacement', () => {
  const before = [item('A'), item('B'), item('C'), item('D')];
  assert.deepEqual(classifyQueue(before, [item('D')]), { kind: 'replace' }, '播放全部只带入一首：这是替换，不是删除');
  assert.deepEqual(classifyQueue(before, [item('X'), item('Y'), item('Z'), item('W')]), { kind: 'replace' }, '整份换成别的歌');
  assert.deepEqual(classifyQueue(before, [item('A'), item('B'), item('X'), item('D')]), { kind: 'replace' }, '换掉其中一首仍是替换');
  assert.deepEqual(classifyQueue(before, [item('A'), item('X'), item('B'), item('C'), item('D')]), { kind: 'insert', item: item('X') }, '只多一首不论插在哪都是插入，不是替换');
  assert.deepEqual(classifyQueue(before, []), { kind: 'empty' }, '队列清空没有可同步的内容');
  assert.deepEqual(classifyQueue([], [item('A')]), { kind: 'insert', item: item('A') }, '从空队列起播一首是插入');
});

test('a pure reorder keeps the same songs and is not a replacement', () => {
  const before = [item('A'), item('B'), item('C')];
  assert.deepEqual(classifyQueue(before, [item('C'), item('A'), item('B')]), { kind: 'reorder' }, '同一批歌换了顺序：宿主自己会转队列，不算换了一份内容');
});

test('an adoption plan replaces the whole list and rebuilds the record by identity', () => {
  const list = { name: '通勤', items: [item('A'), item('B'), item('C')] };
  const plan = adoptPlan(list, [item('X'), item('C'), item('Y')], { record: item('C') });
  assert.equal(plan.kind, 'adopt');
  assert.deepEqual(plan.items, [item('X'), item('C'), item('Y')], '整份覆盖，不是追加也不是合并');
  assert.deepEqual(plan.record, item('C'), '原记录曲还在新队列里：继续指向它');

  const gone = adoptPlan({ name: '通勤', items: [item('A'), item('B'), item('C')] }, [item('X'), item('Y'), item('Z')], { record: item('C') });
  assert.equal(gone.record, null, '原记录曲不在了且没有任何幸存者：清空记录，绝不指向索引相同但歌不同的那一首');

  const survivor = adoptPlan({ name: '通勤', items: [item('A'), item('B'), item('C'), item('D')] }, [item('D'), item('Z')], { record: item('C') });
  assert.deepEqual(survivor.record, item('D'), '原记录曲不在了：优先用它后面那首幸存者，没有才用前面那首');

  const before = adoptPlan({ name: '通勤', items: [item('A'), item('B'), item('C')] }, [item('Z'), item('A')], { record: item('C') });
  assert.deepEqual(before.record, item('A'), '后面没有幸存者时退到前面那首');

  const none = adoptPlan({ name: '通勤', items: [item('A'), item('B')] }, [item('X')], {});
  assert.equal(none.record, null, '本来就没有记录：不因为同步而凭空造一条');
});

test('an adoption plan refuses a queue over the limit whole instead of truncating it', () => {
  const entries = [];
  for (let index = 0; index < LIMITS.items + 1; index += 1) entries.push(item(`Q${index}`));
  assert.deepEqual(adoptPlan({ name: '通勤', items: [] }, entries, {}), { kind: 'too-many', count: LIMITS.items + 1, limit: LIMITS.items, skipped: 0 }, '超限整份拒绝');

  const exact = adoptPlan({ name: '通勤', items: [] }, entries.slice(0, LIMITS.items), {});
  assert.equal(exact.kind, 'adopt', '正好 500 首可以同步');
  assert.equal(exact.items.length, LIMITS.items, '上限本身不算超限');
});

test('an adoption plan deduplicates the same identity before counting', () => {
  const plan = adoptPlan({ name: '通勤', items: [] }, [item('A'), item('A'), item('B')], {});
  assert.equal(plan.kind, 'adopt');
  assert.deepEqual(plan.items, [item('A'), item('B')], '同一首出现两次只留一条，顺序取第一次出现的位置');
  assert.equal(plan.count, 2);
});

test('an adoption plan refuses to silently merge a cross-source hash collision', () => {
  const list = { name: '通勤', items: [] };
  const queue = [item('A', 'online'), item('A', 'cloud'), item('B')];
  assert.deepEqual(adoptPlan(list, queue, {}), { kind: 'conflict', hash: 'A', sources: ['online', 'cloud'], skipped: 0 }, '同 hash 跨来源必须让用户明确选一个来源');

  const kept = adoptPlan(list, queue, { sources: { A: 'cloud' } });
  assert.equal(kept.kind, 'adopt', '选了来源之后才成计划');
  assert.deepEqual(kept.items, [item('A', 'cloud'), item('B')], '只采用用户选的那一种来源');

  assert.deepEqual(adoptPlan(list, queue, { sources: { A: 'local' } }), { kind: 'conflict', hash: 'A', sources: ['online', 'cloud'], skipped: 0 }, '选了队列里没有的来源不算解决冲突');
});

// LIMITS.items 是本实现自定的容量保护。钉死它的行为：满了就整份拒绝，
// 绝不静默截断——截断会让用户以为歌存进去了，实际丢了。
test('a list longer than the item limit is refused whole and never truncated', () => {
  const items = [];
  for (let index = 0; index < LIMITS.items; index += 1) addItem(items, item(`S${index}`));
  assert.equal(items.length, LIMITS.items);
  assert.equal(accountShape({ ...emptyAccount(), lists: [{ name: '满', items }, ...emptyLists().slice(1)] }).lists[0].items.length, LIMITS.items);

  const overflow = addItem(items, item('ONE_TOO_MANY'));
  assert.deepEqual(overflow, { length: LIMITS.items + 1, added: true }, '内存里照常追加，不做静默丢弃');
  assert.equal(items.length, LIMITS.items + 1, '这里再确认一次：没有被截断');
  assert.equal(
    accountShape({ ...emptyAccount(), lists: [{ name: '满', items }, ...emptyLists().slice(1)] }),
    null,
    '超限必须整份拒绝，由 Worker 拒绝写入'
  );
});

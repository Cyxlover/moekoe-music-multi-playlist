import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// 两个值写在测试里是对的：存储键与格式版本号是持久化契约，改动必须有意识地改测试。
const STORAGE_KEY = 'moekoe-multi-playlist:lists';
const FORMAT_VERSION = 1;

// Loads the real Worker with a stubbed extension API, so the rules that decide who may write
// and what may be written are exercised directly rather than inferred from the page.
async function loadWorker({ id = 'moekoe-extension-id', data = {} } = {}) {
  const store = { ...data };
  const listeners = [];
  const writes = [];
  // 真实 chrome.storage 会抛（配额满、磁盘错误、扩展被卸载）。用可注入的故障位，
  // 才能断言「写失败不会被报成已保存」「读失败不会凭空变成一份空文档」（验收 11）。
  const faults = { set: null, get: null };
  globalThis.chrome = {
    runtime: { id, onMessage: { addListener: fn => listeners.push(fn) } },
    storage: {
      local: {
        get: async key => {
          if (faults.get) throw new Error(faults.get);
          return key in store ? { [key]: store[key] } : {};
        },
        set: async value => {
          if (faults.set) throw new Error(faults.set);
          writes.push(structuredClone(value)); Object.assign(store, structuredClone(value));
        }
      }
    }
  };
  const module = await import(`${pathToFileURL(path.join(here, '..', 'mv3-writable', 'worker.js')).href}?v=${Math.random()}`);
  const send = (message, sender = { id }) => new Promise((resolve, reject) => {
    const handled = listeners[0](message, sender, resolve);
    if (handled !== true) reject(new Error('worker did not handle the message'));
  });
  return { send, store, writes, module, faults };
}

const limits = { lists: 5, items: 1000, hash: 128, name: 200, id: 128 };
const item = (hash, source = 'online') => ({ source, id: hash, hash, name: hash });

test('a sender that is not this extension is ignored', async () => {
  const worker = await loadWorker();
  await assert.rejects(worker.send({ action: 'open', accountId: '900000001' }, { id: 'some-other-extension' }), /did not handle/);
  assert.deepEqual(worker.writes, []);
});

test('the storage key and the namespace are the worker own, never the caller', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  assert.equal(opened.ok, true);
  const keys = worker.writes.flatMap(entry => Object.keys(entry));
  assert.deepEqual([...new Set(keys)], [STORAGE_KEY]);
  // A page-supplied key or namespace must not reach storage at all.
  await worker.send({ action: 'save', accountId: '900000001', generation: opened.generation, lists: [[]], key: 'attacker', namespace: 'attacker' });
  assert.deepEqual([...new Set(worker.writes.flatMap(entry => Object.keys(entry)))], [STORAGE_KEY]);
});

test('a save with a stale generation is refused and changes nothing', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  const first = await worker.send({ action: 'save', accountId: '900000001', generation: opened.generation, lists: [[item('A')]] });
  assert.equal(first.ok, true);
  const before = structuredClone(worker.store);
  const stale = await worker.send({ action: 'save', accountId: '900000001', generation: opened.generation - 1, lists: [[item('B')]] });
  assert.equal(stale.ok, false);
  assert.match(stale.error, /代次已过期/);
  assert.deepEqual(worker.store, before);
});

test('a save for another account is refused', async () => {
  const worker = await loadWorker();
  await worker.send({ action: 'open', accountId: '900000001' });
  const other = await worker.send({ action: 'save', accountId: '900000002', generation: 1, lists: [[item('A')]] });
  assert.equal(other.ok, false);
  assert.match(other.error, /账号已切换/);
});

test('data outside the declared bounds and shapes is refused', async () => {
  const worker = await loadWorker();
  const { generation } = await worker.send({ action: 'open', accountId: '900000001' });
  const cases = [
    ['unknown source', [[{ source: 'elsewhere', id: 'A', hash: 'A', name: 'A' }]]],
    ['extra field', [[{ ...item('A'), extra: 1 }]]],
    ['non-string hash', [[{ source: 'online', id: 'A', hash: 7, name: 'A' }]]],
    ['over the hash limit', [[{ source: 'online', id: 'A', hash: 'x'.repeat(limits.hash + 1), name: 'A' }]]],
    ['more lists than allowed', Array.from({ length: limits.lists + 1 }, () => [])],
    ['more items than allowed', [Array.from({ length: limits.items + 1 }, (_value, index) => ({ source: 'online', id: `i${index}`, hash: `h${index}`, name: 'x' }))]],
    ['not an array', 'lists']
  ];
  for (const [name, lists] of cases) {
    const outcome = await worker.send({ action: 'save', accountId: '900000001', generation, lists });
    assert.equal(outcome.ok, false, `${name} must be refused`);
    assert.match(outcome.error, /形状|限制/, name);
  }
});

test('an unknown action is refused instead of guessed at', async () => {
  const worker = await loadWorker();
  const outcome = await worker.send({ action: 'writeAnything', accountId: '900000001' });
  assert.equal(outcome.ok, false);
  assert.match(outcome.error, /未知动作/);
});

test('a list stores exactly 1000 songs and rejects the 1001st without data loss', async () => {
  const worker = await loadWorker();
  const accountId = '900000001';
  const { generation } = await worker.send({ action: 'open', accountId });
  const items = Array.from({ length: 1000 }, (_, index) => item('song-' + index));
  const saved = await worker.send({ action: 'save', accountId, generation, lists: [items] });
  assert.equal(saved.ok, true, saved.error);
  const tooMany = await worker.send({ action: 'save', accountId, generation, lists: [[...items, item('extra')]] });
  assert.equal(tooMany.ok, false);
  const reopened = await worker.send({ action: 'open', accountId });
  assert.deepEqual(reopened.lists[0], items);
});

test('a new account id starts a fresh generation and does not inherit the old lists', async () => {
  const worker = await loadWorker();
  const first = await worker.send({ action: 'open', accountId: '900000001' });
  await worker.send({ action: 'save', accountId: '900000001', generation: first.generation, lists: [[item('A')]] });
  const second = await worker.send({ action: 'open', accountId: '900000002' });
  assert.equal(second.generation, first.generation + 1);
  assert.deepEqual(second.lists, Array.from({ length: limits.lists }, () => []));
  const staleWrite = await worker.send({ action: 'save', accountId: '900000002', generation: first.generation, lists: [[item('A')]] });
  assert.equal(staleWrite.ok, false);
});

// #2 的原型在开新账号时整体覆盖了存储，把上一个账号的列表删掉了。这条测试固定修复。
test('opening a second account keeps the first account document instead of replacing it', async () => {
  const worker = await loadWorker();
  const first = await worker.send({ action: 'open', accountId: '900000001' });
  const saved = await worker.send({ action: 'save', accountId: '900000001', generation: first.generation, lists: [[item('A'), item('B')]] });
  assert.equal(saved.ok, true);
  const second = await worker.send({ action: 'open', accountId: '900000002' });
  assert.equal(second.ok, true);
  assert.deepEqual(Object.keys(worker.store[STORAGE_KEY].accounts).sort(), ['900000001', '900000002']);
  assert.equal(worker.store[STORAGE_KEY].accounts['900000001'].lists[0].items.length, 2);
  assert.deepEqual(worker.store[STORAGE_KEY].accounts['900000002'].lists[0].items, []);
});

test('the stored document carries the format version and the five list names', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  const stored = worker.store[STORAGE_KEY];
  assert.equal(stored.version, FORMAT_VERSION);
  assert.deepEqual(stored.imported, { done: false, accountId: null });
  assert.deepEqual(stored.active, { accountId: '900000001', generation: opened.generation });
  assert.equal(stored.accounts['900000001'].lists.length, limits.lists);
  assert.deepEqual(stored.accounts['900000001'].lists.map(list => list.name), ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5']);
});

test('the first import marker is written once and reported back, so no later open imports again', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  assert.deepEqual(opened.imported, { done: false, accountId: null });
  const saved = await worker.send({
    action: 'save',
    accountId: '900000001',
    generation: opened.generation,
    account: { ...opened.account, lists: [{ name: '列表 1', items: [item('A')] }, ...opened.account.lists.slice(1)] },
    imported: { done: true, accountId: '900000001' }
  });
  assert.equal(saved.ok, true);
  const again = await worker.send({ action: 'open', accountId: '900000001' });
  assert.deepEqual(again.imported, { done: true, accountId: '900000001' });
  assert.equal(again.lists[0].length, 1);
});

test('an import marker that names no account is refused', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  for (const imported of [{ done: true, accountId: null }, { done: 'yes', accountId: '900000001' }, { done: true, accountId: 'nickname' }, { done: false }]) {
    const outcome = await worker.send({ action: 'save', accountId: '900000001', generation: opened.generation, lists: [[]], imported });
    assert.equal(outcome.ok, false, JSON.stringify(imported));
    assert.match(outcome.error, /形状|限制/);
  }
});

test('stored data from another format version is reported and never overwritten', async () => {
  const future = { version: FORMAT_VERSION + 1, imported: { done: false, accountId: null }, active: { accountId: null, generation: 0 }, accounts: {} };
  const worker = await loadWorker({ data: { [STORAGE_KEY]: structuredClone(future) } });
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  assert.equal(opened.ok, false);
  assert.equal(opened.kind, 'unknown-version');
  assert.match(opened.error, /版本未知/);
  const saved = await worker.send({ action: 'save', accountId: '900000001', generation: 1, lists: [[item('A')]] });
  assert.equal(saved.ok, false);
  assert.deepEqual(worker.writes, []);
  assert.deepEqual(worker.store[STORAGE_KEY], future);
});

test('damaged stored data is reported and never repaired in place', async () => {
  const corrupt = { version: FORMAT_VERSION, imported: { done: false, accountId: null }, active: { accountId: null, generation: 0 }, accounts: { '900000001': { current: 9 } } };
  const worker = await loadWorker({ data: { [STORAGE_KEY]: structuredClone(corrupt) } });
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  assert.equal(opened.ok, false);
  assert.equal(opened.kind, 'corrupt');
  assert.equal(typeof opened.reason, 'string');
  assert.deepEqual(worker.writes, []);
  assert.deepEqual(worker.store[STORAGE_KEY], corrupt);
});

test('an account document carrying a file, a handle or a temporary address is refused outright', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  const withFile = structuredClone(opened.account);
  withFile.lists[0].items = [{ source: 'local', id: 'folder/a', hash: 'LOCAL_A', name: 'a', file: { path: 'C:/a.mp3' } }];
  const outcome = await worker.send({ action: 'save', accountId: '900000001', generation: opened.generation, account: withFile });
  assert.equal(outcome.ok, false);
  assert.match(outcome.error, /形状|限制/);
  assert.deepEqual(worker.store[STORAGE_KEY].accounts['900000001'].lists[0].items, []);
});

// 存储本身出错时：写入失败必须如实回报失败，读取失败必须如实回报失败，
// 两者都不许变成「已保存」或「一份空列表」（验收 11）。
test('a storage write that throws is reported as a failed save and leaves no partial data', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  assert.equal(opened.ok, true);
  const before = structuredClone(worker.store);
  const writesBefore = worker.writes.length;
  worker.faults.set = 'QUOTA_BYTES quota exceeded';
  const saved = await worker.send({ action: 'save', accountId: '900000001', generation: opened.generation, lists: [[item('A')], [], [], [], []] });
  assert.equal(saved.ok, false, '存储写入失败不许回报成功');
  assert.match(saved.error, /QUOTA_BYTES/);
  assert.deepEqual(worker.store, before, '失败的写入不许留下半份数据');
  assert.equal(worker.writes.length, writesBefore, '失败的写入不许进到写入记录');
});

test('a storage read that throws is reported and never turns into an empty list set', async () => {
  const worker = await loadWorker();
  worker.faults.get = 'storage read failed';
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  assert.equal(opened.ok, false);
  assert.match(opened.error, /storage read failed/);
  assert.equal(opened.account, undefined, '读失败时不许交出一份编造的账号文档');
  assert.deepEqual(worker.writes, [], '读失败时不许凭空写一份空文档');
  const saved = await worker.send({ action: 'save', accountId: '900000001', generation: 1, lists: [[item('A')], [], [], [], []] });
  assert.equal(saved.ok, false);
  assert.deepEqual(worker.writes, []);
});

// 已存数据里可能混进凭据：错误必须只报固定的原因，不回显原始载荷（验收 11）。
test('an unreadable payload is never echoed back, so no credential can leak through the error', async () => {
  const corrupt = {
    version: FORMAT_VERSION,
    imported: { done: false, accountId: null },
    active: { accountId: null, generation: 0 },
    accounts: { '900000001': { current: 0, token: 'SECRET-TOKEN-123', cookie: 'SESSION=abc' } }
  };
  const worker = await loadWorker({ data: { [STORAGE_KEY]: structuredClone(corrupt) } });
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  assert.equal(opened.ok, false);
  assert.equal(opened.kind, 'corrupt');
  const text = JSON.stringify(opened);
  assert.equal(text.includes('SECRET-TOKEN-123'), false);
  assert.equal(text.includes('SESSION=abc'), false);
  assert.deepEqual(worker.store[STORAGE_KEY], corrupt, '读不懂的数据不许被覆盖');
  assert.deepEqual(worker.writes, []);
});

// 重载、重启、重复探活都会用同一个账号再 open 一次：这不该被当成账号切换，
// 否则代次会白白推进，正在用的租约和写入全部作废。
test('opening the same account again keeps its generation and its stored lists', async () => {
  const worker = await loadWorker();
  const first = await worker.send({ action: 'open', accountId: '900000001' });
  await worker.send({ action: 'save', accountId: '900000001', generation: first.generation, lists: [[item('A')], [], [], [], []] });
  const again = await worker.send({ action: 'open', accountId: '900000001' });
  assert.equal(again.generation, first.generation);
  assert.deepEqual(again.lists[0].map(entry => entry.hash), ['A']);
  // 同一个代次仍然可以写，说明没有被打成过期。
  const write = await worker.send({ action: 'save', accountId: '900000001', generation: again.generation, lists: [[item('A'), item('B')], [], [], [], []] });
  assert.equal(write.ok, true);
});
// ── 封面缓存（票 #27 / 7s） ─────────────────────────────────────────────
// 封面是纯派生缓存，但存储键必须与列表数据严格分开：列表文档的 schema 一个字段都不加
// （SCHEMA_VERSION 不动），缓存坏了也只丢一次网络请求。
const COVERS_KEY = 'moekoe-multi-playlist:covers';
const IMG = 'https://imge.kugou.com/stdmusic/480/20250125/20250125121812555268.jpg';

test('the cover cache lives under its own storage key and never touches the list document', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  const listsBefore = structuredClone(worker.store[STORAGE_KEY]);
  const writesBefore = worker.writes.length;
  const empty = await worker.send({ action: 'covers', accountId: '900000001' });
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.covers, {});
  assert.equal(worker.writes.length, writesBefore, '读空缓存不许写任何东西');
  const put = await worker.send({ action: 'cover-put', accountId: '900000001', hash: 'FC2FBAE2', url: IMG, at: 1000 });
  assert.equal(put.ok, true);
  assert.deepEqual(worker.store[COVERS_KEY], { FC2FBAE2: { url: IMG, at: 1000 } });
  assert.deepEqual(worker.store[STORAGE_KEY], listsBefore, '写封面不许动列表文档');
  assert.equal(worker.store[STORAGE_KEY].version, FORMAT_VERSION);
  assert.equal(opened.ok, true);
});

test('a negative cover entry is a null url plus the singer the host returned', async () => {
  const worker = await loadWorker();
  await worker.send({ action: 'cover-put', accountId: '900000001', hash: 'A', url: null, at: 1000 });
  await worker.send({ action: 'cover-put', accountId: '900000001', hash: 'B', url: IMG, at: 2000, singer: '刘嘉亮' });
  const read = await worker.send({ action: 'covers', accountId: '900000001', now: 2500 });
  assert.equal(read.ok, true);
  assert.deepEqual(read.covers, { A: { url: null, at: 1000 }, B: { url: IMG, at: 2000, singer: '刘嘉亮' } });
});

test('a cover write with a bad hash, url or singer is refused and changes nothing', async () => {
  const worker = await loadWorker();
  await worker.send({ action: 'cover-put', accountId: '900000001', hash: 'A', url: IMG, at: 1000 });
  const before = structuredClone(worker.store[COVERS_KEY]);
  const cases = [
    ['empty hash', { hash: '', url: IMG, at: 2000 }],
    ['over the hash limit', { hash: 'x'.repeat(limits.hash + 1), url: IMG, at: 2000 }],
    ['empty url', { hash: 'B', url: '', at: 2000 }],
    ['url over the limit', { hash: 'B', url: `https://x/${'y'.repeat(600)}`, at: 2000 }],
    ['blank singer', { hash: 'B', url: IMG, at: 2000, singer: '   ' }],
    ['negative at', { hash: 'B', url: IMG, at: -1 }],
    ['non-integer at', { hash: 'B', url: IMG, at: 1.5 }]
  ];
  for (const [name, payload] of cases) {
    const outcome = await worker.send({ action: 'cover-put', accountId: '900000001', ...payload });
    assert.equal(outcome.ok, false, name);
    assert.match(outcome.error, /形状|限制/, name);
  }
  assert.deepEqual(worker.store[COVERS_KEY], before);
});

test('expired cover entries are dropped on the next write, not served forever', async () => {
  const worker = await loadWorker();
  const DAY = 24 * 3600 * 1000;
  await worker.send({ action: 'cover-put', accountId: '900000001', hash: 'HIT', url: IMG, at: 0 });
  await worker.send({ action: 'cover-put', accountId: '900000001', hash: 'MISS', url: null, at: 0 });
  const later = await worker.send({ action: 'cover-put', accountId: '900000001', hash: 'NEW', url: IMG, at: 40 * DAY });
  assert.equal(later.ok, true);
  assert.deepEqual(Object.keys(worker.store[COVERS_KEY]).sort(), ['NEW']);
});

test('damaged cover data is reported, and a write resets it instead of refusing forever', async () => {
  const worker = await loadWorker({ data: { [COVERS_KEY]: { A: { url: 7, at: 1 } } } });
  const read = await worker.send({ action: 'covers', accountId: '900000001' });
  assert.equal(read.ok, false);
  assert.equal(read.kind, 'corrupt');
  assert.equal(typeof read.reason, 'string');
  const put = await worker.send({ action: 'cover-put', accountId: '900000001', hash: 'B', url: IMG, at: 1000 });
  assert.equal(put.ok, true);
  assert.equal(put.reset, true, '缓存坏了要重建，不能因为一份坏缓存永久拒写');
  assert.deepEqual(worker.store[COVERS_KEY], { B: { url: IMG, at: 1000 } });
});

test('a failed cover write is reported and leaves no partial cache', async () => {
  const worker = await loadWorker();
  const writesBefore = worker.writes.length;
  worker.faults.set = 'QUOTA_BYTES quota exceeded';
  const put = await worker.send({ action: 'cover-put', accountId: '900000001', hash: 'A', url: IMG, at: 1000 });
  assert.equal(put.ok, false);
  assert.match(put.error, /QUOTA_BYTES/);
  assert.equal(worker.writes.length, writesBefore);
  assert.equal(worker.store[COVERS_KEY], undefined);
});

test('the cover actions go through the same account gate as everything else', async () => {
  const worker = await loadWorker();
  for (const message of [{ action: 'covers' }, { action: 'covers', accountId: 'nickname' }, { action: 'cover-put', accountId: '', hash: 'A', url: IMG, at: 1 }]) {
    const outcome = await worker.send(message);
    assert.equal(outcome.ok, false, JSON.stringify(message));
    assert.match(outcome.error, /账号标识无效/);
  }
  assert.deepEqual(worker.writes, []);
});
test('backup preserves all five lists, rejects stale, corrupt and cross-account restores', async () => {
  const { send, store, faults } = await loadWorker();
  const accountId = '123';
  const ask = (action, fields = {}) => send({ action, accountId, ...fields });
  const { account, generation } = await ask('open');
  const item = { source: 'online', id: 'a', hash: 'a', name: 'A' };
  account.lists[3].items.push(item);
  account.records[3] = item;
  assert.ok((await ask('save', { account, generation })).ok);
  const original = (await ask('export')).backup;
  account.lists[3].items = [];
  account.records[3] = null;
  await ask('save', { account, generation });
  account.browsing = 2;
  await ask('save', { account, generation });
  const { backup } = await ask('previous');
  assert.deepEqual(backup, original);
  const restore = value => ask('restore', { backup: value, generation, expected: account });
  const before = structuredClone(store);
  assert.equal((await restore({ ...backup, accountId: '456' })).ok, false);
  const duplicate = structuredClone(backup);
  duplicate.account.lists[3].items.push(item);
  assert.equal((await restore(duplicate)).ok, false);
  faults.set = 'quota';
  assert.equal((await restore(backup)).ok, false);
  assert.deepEqual(store, before);
  faults.set = null;
  assert.ok((await restore(backup)).ok);
  assert.equal((await ask('save', { account, generation })).ok, false);
  assert.deepEqual((await ask('export')).backup, original);
  assert.deepEqual((await ask('previous')).backup.account, account);
});
test('a read-only export never initializes a missing account', async () => {
  const { send, writes } = await loadWorker();
  assert.equal((await send({ action: 'export', accountId: '123' })).ok, false);
  assert.deepEqual(writes, []);
});

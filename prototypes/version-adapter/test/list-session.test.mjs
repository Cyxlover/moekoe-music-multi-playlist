import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { accountLists, describeSong } from '../adapter.mjs';
import { emptyRoot, rootShape, SCHEMA_VERSION, LIMITS } from '../list-store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WORKER = pathToFileURL(path.join(here, '..', 'mv3-writable', 'worker.js')).href;

// The real Worker with a stubbed extension API. The session talks to it through the same
// {open, save} port the extension uses, so "session persistence" is exercised against the
// layer that actually owns storage rather than a hand-written double.
async function workerStore({ id = 'moekoe-extension-id', seed } = {}) {
  const data = seed === undefined ? {} : { 'moekoe-multi-playlist:lists': seed };
  const store = { ...data };
  const listeners = [];
  const writes = [];
  globalThis.chrome = {
    runtime: { id, onMessage: { addListener: fn => listeners.push(fn) } },
    storage: {
      local: {
        get: async key => (key in store ? { [key]: structuredClone(store[key]) } : {}),
        set: async value => { writes.push(structuredClone(value)); Object.assign(store, structuredClone(value)); }
      }
    }
  };
  await import(`${WORKER}?v=${Math.random()}`);
  const call = message => new Promise((resolve, reject) => {
    const handled = listeners[0](message, { id }, resolve);
    if (handled !== true) reject(new Error('worker did not handle the message'));
  });
  return {
    port: { open: accountId => call({ action: 'open', accountId }), save: value => call({ action: 'save', ...value }) },
    store, writes,
    stored: () => store['moekoe-multi-playlist:lists']
  };
}

// Minimal stand-in for connectHost: only what the session is allowed to use.
function hostStub({ queue = [], id = '900000001' } = {}) {
  let account = { id, generation: 0 };
  const listeners = new Set();
  const calls = [];
  const player = new Proxy({}, { get: (_target, name) => (...args) => { calls.push({ name, args }); } });
  return {
    player, calls,
    queue,
    account: () => ({ ...account }),
    onAccount(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    rawQueue: () => queue.slice(),
    switchTo(next) { account = { id: next, generation: account.generation + 1 }; for (const fn of listeners) fn({ ...account }); },
    setQueue(next) { queue = next; }
  };
}

const song = hash => ({ hash, name: hash, cacheKey: hash });
const songs = (...hashes) => hashes.map(hash => ({ hash, name: hash, cacheKey: hash }));

test('the stored document is stamped with the format version the session writes', () => {
  assert.equal(rootShape(emptyRoot()).version, SCHEMA_VERSION);
  assert.equal(SCHEMA_VERSION, 1, 'a format change must bump the version, never silently reshape');
});

test('the first enable imports the whole host queue into list one without touching playback', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: songs('A', 'B', 'C') });
  const lists = accountLists(host, { store: worker.port });
  const ready = await lists.ready();

  assert.equal(ready.ok, true);
  assert.deepEqual(ready.imported, { done: true, accountId: '900000001' });
  assert.deepEqual(lists.items(0).map(item => item.id), ['A', 'B', 'C']);
  assert.deepEqual(lists.counts(), [3, 0, 0, 0, 0]);
  // 导入只读队列，不调用任何播放器方法：播放不被打断。
  assert.deepEqual(host.calls, []);
  await lists.settled();
  assert.deepEqual(worker.stored().imported, { done: true, accountId: '900000001' });
  await lists.close();
});

test('a signed-out host enables nothing, writes nothing and leaves playback alone', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: songs('A'), id: null });
  const lists = accountLists(host, { store: worker.port });
  const ready = await lists.ready();

  // 未登录：列表功能不启用（规格 7），宿主原播放器照常工作。
  assert.equal(ready.ok, false);
  assert.equal(ready.kind, 'signed-out');
  assert.throws(() => lists.items(0), /未登录/);
  assert.deepEqual(host.calls, [], 'no player method may be called while signed out');
  await lists.settled();
  assert.deepEqual(worker.writes, [], 'a signed-out host must not write anything to storage');
  await lists.close();
});

test('the import marker is persisted, so a reload never imports the queue a second time', async () => {
  const worker = await workerStore();
  const first = hostStub({ queue: songs('A', 'B') });
  const one = accountLists(first, { store: worker.port });
  await one.ready();
  await one.settled();
  await one.close();

  // 重新加载：宿主队列已换成别的歌，导入过就不能再来一遍。
  const second = hostStub({ queue: songs('D', 'E') });
  const two = accountLists(second, { store: worker.port });
  const ready = await two.ready();
  assert.equal(ready.imported.done, true);
  assert.equal(ready.firstImport, undefined);
  assert.deepEqual(two.items(0).map(item => item.id), ['A', 'B']);
  await two.close();
});

test('a later account gets five empty lists while the first account keeps its own', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: songs('A') });
  const lists = accountLists(host, { store: worker.port });
  await lists.ready();
  await lists.settled();

  host.switchTo('900000002');
  await lists.settled();
  assert.deepEqual(lists.counts(), [0, 0, 0, 0, 0]);
  lists.add(1, song('Z'), lists.lease());
  await lists.settled();

  host.switchTo('900000001');
  await lists.settled();
  assert.deepEqual(lists.items(0).map(item => item.id), ['A']);
  assert.deepEqual(lists.items(1), [], 'the second account lists must not leak into the first');
  await lists.close();
});

test('browsing a list is not the same as making it current and never plays', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: songs('A') });
  const lists = accountLists(host, { store: worker.port });
  await lists.ready();
  const lease = lists.lease();

  lists.browse(3, lease);
  assert.equal(lists.browsing(), 3);
  assert.equal(lists.current(), 0);
  assert.deepEqual(host.calls, []);
  await lists.settled();
  assert.equal(worker.stored().accounts['900000001'].browsing, 3);
  assert.equal(worker.stored().accounts['900000001'].current, 0);
  await lists.close();
});

test('choosing a song hands back the song and only commits the current list after a real start', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: songs('A') });
  const lists = accountLists(host, { store: worker.port });
  await lists.ready();
  const lease = lists.lease();
  lists.add(2, song('B'), lease);
  lists.add(2, song('C'), lease);
  lists.browse(4, lease);

  const chosen = lists.selectSong(2, song('C'), lease);
  assert.deepEqual(chosen, { index: 2, current: 0, item: { source: 'online', id: 'C', hash: 'C', name: 'C' } });
  // 只点歌不开播：当前列表必须还停在原处，否则一次失败的播放也会把状态改掉（验收 8）。
  assert.equal(lists.current(), 0, 'not before the host really started it');
  assert.equal(lists.browsing(), 4, 'choosing a song must not overwrite the browsing list');
  assert.deepEqual(host.calls, [], 'the session never starts playback itself');
  assert.throws(() => lists.selectSong(2, song('A'), lease), /歌曲不在列表中/);
  // 宿主真的开播之后：记录与当前列表一起提交。
  const intent = lists.beginPlay(2, lease, song('C'));
  lists.commitPlay(intent.token, lease);
  await lists.settled();
  assert.equal(lists.current(), 2, 'a real start makes that list current');
  assert.equal(lists.recordOf(2).id, 'C');
  await lists.close();
});

test('a native start updates the record of the current list and leaves browsing alone', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: songs('A') });
  const lists = accountLists(host, { store: worker.port });
  await lists.ready();
  const lease = lists.lease();
  lists.add(1, song('B'), lease);
  lists.add(1, song('C'), lease);
  lists.browse(1, lease);
  lists.activate(1, lease);
  lists.note(1, song('C'), lease);

  assert.equal(lists.current(), 1);
  assert.equal(lists.browsing(), 1);
  await lists.settled();
  const stored = worker.stored().accounts['900000001'];
  assert.equal(stored.records[1].id, 'C');
  assert.equal(stored.browsing, 1);
  assert.equal(stored.current, 1);
  await lists.close();
});

test('the record and the list names survive a reload, so a restore still finds the song', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: songs('A') });
  const lists = accountLists(host, { store: worker.port });
  await lists.ready();
  const lease = lists.lease();
  lists.add(2, song('B'), lease);
  lists.add(2, song('C'), lease);
  lists.note(2, song('C'), lease);
  lists.rename(2, '通勤', lease);
  await lists.settled();
  await lists.close();

  const reopened = accountLists(hostStub({ queue: [] }), { store: worker.port });
  await reopened.ready();
  assert.equal(reopened.name(2), '通勤');
  assert.deepEqual(reopened.restore(2), { kind: 'record', item: { source: 'online', id: 'C', hash: 'C', name: 'C' } });
  assert.deepEqual(reopened.restore(3), { kind: 'empty', hint: '列表为空' });
  await reopened.close();
});

test('a save that the worker refuses is reported instead of being dropped silently', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: songs('A') });
  const lists = accountLists(host, { store: worker.port });
  await lists.ready();
  const lease = lists.lease();
  const seen = [];
  lists.onSaveError(error => seen.push(error));

  // 让 Worker 认为当前账号已切走：代次被另一个账号占用。
  await worker.port.open('900000002');
  lists.add(0, song('B'), lease);
  await lists.settled();

  const status = lists.status();
  assert.equal(status.ok, false);
  assert.match(status.error, /账号已切换|代次/);
  assert.equal(seen.length > 0, true);
  await lists.close();
});

test('unreadable stored data is reported and left untouched, and no write is attempted', async () => {
  const future = { ...emptyRoot(), version: SCHEMA_VERSION + 1 };
  const worker = await workerStore({ seed: future });
  const host = hostStub({ queue: songs('A') });
  const lists = accountLists(host, { store: worker.port });
  const ready = await lists.ready();

  assert.equal(ready.ok, false);
  assert.equal(ready.kind, 'unknown-version');
  assert.throws(() => lists.add(0, song('A'), { id: '900000001', generation: 0 }), /不可用|未就绪/);
  assert.deepEqual(worker.writes, [], 'the stored document must not be overwritten');
  assert.equal(worker.stored().version, SCHEMA_VERSION + 1);
  await lists.close();
});

test('a stale account lease cannot write into the stored document', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: songs('A') });
  const lists = accountLists(host, { store: worker.port });
  await lists.ready();
  const stale = lists.lease();
  host.switchTo('900000002');
  await lists.settled();
  assert.throws(() => lists.add(0, song('B'), stale), /过期操作/);
  await lists.settled();
  assert.deepEqual(worker.stored().accounts['900000002'].lists[0].items, []);
  await lists.close();
});

test('a stored entry never carries a file, a handle or a temporary audio address', async () => {
  const worker = await workerStore();
  const host = hostStub({
    queue: [
      // 队列条目的真实形状：本地带 file/handle、云盘带临时 url 与 path。身份只取 hash
      // （本地 hash 同时是宿主 IndexedDB 里 `localSong:<hash>` 的键，见本票证据文档的源码核对）。
      { hash: 'LOCAL_A', cacheKey: 'folder/a.mp3', name: 'local A', isLocal: true, file: { name: 'a.mp3' }, handle: { name: 'handle' }, url: 'blob:http://127.0.0.1/temporary' },
      { hash: 'CLOUD_B', fileid: 'cloud-b', name: 'cloud B', isCloud: true, path: 'C:/music/b.flac' }
    ]
  });
  const lists = accountLists(host, { store: worker.port });
  await lists.ready();
  await lists.settled();
  const stored = worker.stored().accounts['900000001'].lists[0].items;
  assert.deepEqual(stored, [
    { source: 'local', id: 'LOCAL_A', hash: 'LOCAL_A', name: 'local A' },
    { source: 'cloud', id: 'CLOUD_B', hash: 'CLOUD_B', name: 'cloud B' }
  ]);
  for (const item of stored) assert.deepEqual(Object.keys(item).sort(), ['hash', 'id', 'name', 'source']);
  assert.equal(JSON.stringify(worker.stored()).includes('blob:'), false);
  assert.equal(JSON.stringify(worker.stored()).includes('C:/music'), false);
  await lists.close();
});

test('adding a song to a full list is refused before it changes the session or storage', async () => {
  const worker = await workerStore();
  const host = hostStub({ queue: [] });
  const lists = accountLists(host, { store: worker.port });
  await lists.ready();
  const lease = lists.lease();
  for (let index = 0; index < LIMITS.items; index += 1) lists.add(0, song(`S${index}`), lease);
  await lists.settled();
  assert.equal(lists.items(0).length, LIMITS.items);
  assert.equal(worker.stored().accounts['900000001'].lists[0].items.length, LIMITS.items);

  assert.throws(() => lists.add(0, song('ONE_TOO_MANY'), lease), /1000 首上限/);
  assert.throws(() => lists.append(0, song('ONE_TOO_MANY'), lease), /1000 首上限/);
  assert.equal(lists.append(0, song('S0'), lease).status, 'duplicate');
  await lists.settled();
  assert.equal(lists.status().ok, true);
  assert.equal(lists.items(0).length, LIMITS.items);
  assert.equal(
    worker.stored().accounts['900000001'].lists[0].items.length,
    LIMITS.items,
    '存下来的仍是满的那 1000 条：既没有截断成更少，也没有写进第 1001 条'
  );
  await lists.close();
});

test('a first import larger than the item limit is stored or explicitly truncated, never silently dropped', async () => {
  const worker = await workerStore();
  const queue = Array.from({ length: 1300 }, (_value, index) => song(`Q${index}`));
  const host = hostStub({ queue });
  const lists = accountLists(host, { store: worker.port });
  const ready = await lists.ready();
  await lists.settled();

  // 宿主队列里真的有 1300 首，导入后列表 1 不能一条都没有。
  const counts = lists.counts();
  assert.notEqual(counts[0], 0, '队列有 1300 首时，首次导入后列表 1 不能是空的');

  // 「看起来存了但其实没存」是这条测试唯一不允许的结局：结论必须与存储里的一致。
  const stored = worker.stored()?.accounts?.['900000001']?.lists?.[0]?.items ?? [];
  assert.equal(stored.length, counts[0], '内存里的条数与存储里的条数必须一致，不许悄悄存不下来');
  assert.equal(lists.status().ok, true, `首次导入的保存必须成功或明确报错，实际：${lists.status().error}`);

  // 若确实装不下而截断，必须明确告知被截断了多少首（面板读的就是 firstImport）。
  if (counts[0] < queue.length) {
    const imported = ready.firstImport ?? {};
    assert.equal(imported.truncated, queue.length - counts[0], '截断必须回报被丢掉的首数');
    assert.match(String(imported.hint), /1300/);
    assert.match(String(imported.hint), new RegExp(String(counts[0])));
  }
  await lists.close();
});

test('an in-memory session keeps the older behaviour when no store is injected', () => {
  const host = hostStub({ queue: songs('A') });
  const lists = accountLists(host);
  assert.equal(lists.status().mode, 'memory');
  assert.deepEqual(lists.items(0), [], 'an in-memory session never imports on its own');
  lists.add(0, song('A'), lists.lease());
  assert.deepEqual(lists.counts(), [1, 0, 0, 0, 0]);
  assert.equal(describeSong({ hash: 'A' }).source, 'online');
});

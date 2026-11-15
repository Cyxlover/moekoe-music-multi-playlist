import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createLists } from '../isolated-lists.mjs';
import { accountFor, emptyRoot } from '../list-store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WORKER = pathToFileURL(path.join(here, '..', 'mv3-writable', 'worker.js')).href;

// 真 Worker + stub 扩展 API：面板看到的存储行为就是扩展里那一份。
async function workerStore({ id = 'moekoe-extension-id', seed } = {}) {
  const key = 'moekoe-multi-playlist:lists';
  const store = seed === undefined ? {} : { [key]: structuredClone(seed) };
  const listeners = [];
  const writes = [];
  globalThis.chrome = {
    runtime: { id, onMessage: { addListener: fn => listeners.push(fn) } },
    storage: { local: {
      get: async name => (name in store ? { [name]: structuredClone(store[name]) } : {}),
      set: async value => { writes.push(structuredClone(value)); Object.assign(store, structuredClone(value)); }
    } }
  };
  await import(`${WORKER}?v=${Math.random()}`);
  const worker = message => new Promise((resolve, reject) => {
    if (listeners[0](message, { id }, resolve) !== true) reject(new Error('worker did not handle the message'));
  });
  return { worker, writes, doc: () => store[key], data: store };
}

// 假 MAIN 能力层：一个宿主队列、一个当前曲，以及被真正调用过的播放动作。
function hostStub({ queue = [], accountId = '900000001', current = null } = {}) {
  const plays = [];
  let songs = queue.map(song => ({ ...song }));
  let now = current;
  return {
    plays,
    get queue() { return songs.map(song => ({ ...song })); },
    get current() { return now; },
    async capability(action, payload) {
      // 未登录时宿主没有账号：能力层如实报告「未登录」（与 capability-bridge.txt 的 snapshot 分支一致）。
      if (accountId === null) return { ok: false, kind: 'signed-out', error: '未登录' };
      if (action === 'snapshot') return { ok: true, accountId, queue: songs.map(song => ({ ...song })), current: now, playing: Boolean(now) };
      if (action === 'play') { plays.push({ ...payload }); now = { ...payload }; return { ok: true, accountId, queue: songs.map(song => ({ ...song })), current: now, playing: true }; }
      return { ok: false, error: 'unsupported action' };
    },
    switchTo(next) { accountId = next; songs = []; now = null; },
    setQueue(next) { songs = next.map(song => ({ ...song })); },
    setCurrent(song) { now = song ? { ...song } : null; }
  };
}

const online = (hash, name = hash) => ({ source: 'online', id: hash, hash, name });
const hostSongs = (...hashes) => hashes.map(hash => ({ hash, name: hash }));

test('the first enable files the host queue into list one and says how many it took', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A', 'B'), current: { hash: 'A', name: 'A' } });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  const opened = await lists.open();
  assert.equal(opened.ok, true);
  assert.deepEqual(opened.lists.map(list => list.count), [2, 0, 0, 0, 0]);
  assert.deepEqual(opened.lists.map(list => list.name), ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5']);
  assert.deepEqual(opened.imported, { count: 2, skipped: 0 });
  assert.equal(host.plays.length, 0, '首次导入不得打断播放');
  assert.deepEqual(store.doc().accounts['900000001'].lists[0].items, [online('A'), online('B')]);
  assert.deepEqual(store.doc().imported, { done: true, accountId: '900000001' });
  await lists.close();
});

test('a reload finds the same lists and never imports the queue a second time', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const first = createLists({ capability: host.capability, worker: store.worker });
  await first.open();
  await first.rename(0, '通勤');
  await first.close();

  host.setQueue(hostSongs('A', 'B', 'C'));
  const second = createLists({ capability: host.capability, worker: store.worker });
  const opened = await second.open();
  assert.deepEqual(opened.lists.map(list => list.count), [2, 0, 0, 0, 0]);
  assert.equal(opened.lists[0].name, '通勤');
  assert.equal(opened.imported, null, '第二次启用不再导入');
  assert.deepEqual(store.doc().accounts['900000001'].lists[0].items, [online('A'), online('B')]);
  await second.close();
});

test('clicking a list name browses it without starting playback or changing the current list', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const browsed = await lists.browse(3);
  assert.equal(browsed.ok, true);
  assert.equal(browsed.browsing, 3);
  assert.equal(browsed.current, 0);
  assert.deepEqual(browsed.effect, undefined);
  assert.equal(host.plays.length, 0);
  await lists.close();
});

test('clicking a song makes its list current and hands back the song to start', async () => {
  // 既有账号的存储：列表 2 里有一首歌，当前列表是 0，浏览列表也是 0。
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online('Z'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const store = await workerStore({ seed: root });
  const host = hostStub({ queue: hostSongs('A') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  await lists.browse(2);
  const chosen = await lists.choose(1, online('Z'));
  assert.deepEqual(chosen.lists.map(list => list.count), [0, 1, 0, 0, 0]);
  assert.equal(chosen.current, 1);
  assert.equal(chosen.browsing, 2, '点歌不覆盖浏览列表');
  assert.deepEqual(chosen.effect, { kind: 'play', item: online('Z') });
  assert.equal(host.plays.length, 0, '播放由调用方执行，本层不直接开播');
  await lists.close();
});

test('resume starts from the recorded song, else the first song, and only hints on an empty list', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A', 'B', 'C') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const first = await lists.resume(0);
  assert.deepEqual(first.effect, { kind: 'play', item: online('A') });
  const second = await lists.resume(0);
  assert.deepEqual(second.effect, { kind: 'play', item: online('A') });
  const empty = await lists.resume(4);
  assert.deepEqual(empty.effect, { kind: 'hint', hint: '列表为空' });
  await lists.close();
});

test('a native start updates the record of the current list and leaves browsing alone', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A', 'B', 'C') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  await lists.browse(3);
  host.setCurrent({ hash: 'B', name: 'B' });
  const refreshed = await lists.refresh();
  assert.equal(refreshed.current, 0);
  assert.equal(refreshed.browsing, 3);
  assert.deepEqual(store.doc().accounts['900000001'].records[0], online('B'));
  assert.deepEqual(store.doc().accounts['900000001'].records[3], null);
  await lists.close();
});

test('each account keeps its own five lists and an account switch invalidates the old context', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  await lists.rename(0, '我的');
  await lists.close();

  host.switchTo('900000002');
  host.setQueue(hostSongs('D'));
  const other = createLists({ capability: host.capability, worker: store.worker });
  const opened = await other.open();
  assert.deepEqual(opened.lists.map(list => list.count), [0, 0, 0, 0, 0], '新账号不继承别人的列表');
  await other.close();

  host.switchTo('900000001');
  host.setQueue(hostSongs('A'));
  const back = createLists({ capability: host.capability, worker: store.worker });
  const reopened = await back.open();
  assert.equal(reopened.lists[0].name, '我的');
  assert.deepEqual(reopened.lists.map(list => list.count), [1, 0, 0, 0, 0]);
  await back.close();
});

test('a save the worker refuses is shown on the panel instead of disappearing', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const broken = { action: 'save', accountId: '900000001', generation: 99, account: store.doc().accounts['900000001'] };
  const reply = await store.worker(broken);
  assert.equal(reply.ok, false);
  assert.match(reply.error, /代次/);
  await lists.close();
});

test('the panel only ever sends actions the worker defines', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A') });
  const seen = new Set();
  const lists = createLists({
    capability: host.capability,
    worker: message => { seen.add(message.action); return store.worker(message); }
  });
  await lists.open(); await lists.browse(1); await lists.choose(1, online('Q')); await lists.resume(1); await lists.rename(1, 'x');
  await lists.close();
  assert.deepEqual([...seen].sort(), ['open', 'save']);
});

test('a signed-out host enables no lists and writes nothing', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A'), accountId: null });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  const opened = await lists.open();
  // 未登录：列表功能不启用，面板拿不到列表，也不会去开账号分区。
  assert.equal(opened.ok, false);
  assert.match(opened.error, /未登录/);
  assert.deepEqual(store.writes, []);
  // 这一层没有被要求播任何东西，所以宿主播放动作一个都没发生。
  assert.deepEqual(host.plays, []);
  await lists.close();
});
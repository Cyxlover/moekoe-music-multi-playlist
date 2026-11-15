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
  const pauses = [];
  let songs = queue.map(song => ({ ...song }));
  let now = current;
  let playing = Boolean(current);
  return {
    plays,
    pauses,
    get queue() { return songs.map(song => ({ ...song })); },
    get current() { return now; },
    get playing() { return playing; },
    async capability(action, payload) {
      // 未登录时宿主没有账号：能力层如实报告「未登录」（与 capability-bridge.txt 的 snapshot 分支一致）。
      if (accountId === null) return { ok: false, kind: 'signed-out', error: '未登录' };
      if (action === 'snapshot') return { ok: true, accountId, queue: songs.map(song => ({ ...song })), current: now, playing };
      if (action === 'play') { plays.push({ ...payload }); now = { ...payload }; playing = true; return { ok: true, accountId, queue: songs.map(song => ({ ...song })), current: now, playing: true }; }
      // pause：宿主 pause 之后 currentSong 仍留着上一首，只有 playing 变假（与 #2 观察一致）。
      if (action === 'pause') { pauses.push(true); playing = false; return { ok: true, playing: false }; }
      return { ok: false, error: 'unsupported action' };
    },
    switchTo(next) { accountId = next; songs = []; now = null; playing = false; },
    setQueue(next) { songs = next.map(song => ({ ...song })); },
    setCurrent(song) { now = song ? { ...song } : null; playing = Boolean(now); }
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
  assert.deepEqual({ ...chosen.effect, token: undefined }, { kind: 'play', item: online('Z'), token: undefined });
  // 记录不在这里写：先拿令牌，等宿主真的开播再提交（验收 3/5/7）。
  assert.equal(chosen.lists[1].record, null, '还没开播就落记录等于把没播的歌写进记录');
  const committed = await lists.commitPlayEffect(chosen.effect.token);
  assert.equal(committed.ok, true);
  assert.equal(committed.lists[1].record, 'Z');
  assert.equal(host.plays.length, 0, '播放由调用方执行，本层不直接开播');
  await lists.close();
});

test('resume starts from the recorded song, else the first song, and only hints on an empty list', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A', 'B', 'C') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const first = await lists.resume(0);
  assert.deepEqual({ ...first.effect, token: undefined }, { kind: 'play', item: online('A'), token: undefined });
  // 记录在宿主真的开播之后才提交，之后再次从上次歌曲播放拿到的仍是同一首。
  await lists.commitPlayEffect(first.effect.token);
  const second = await lists.resume(0);
  assert.deepEqual({ ...second.effect, token: undefined }, { kind: 'play', item: online('A'), token: undefined });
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
test('a menu pick appends to a non-current list and leaves playback completely alone', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A', 'B'), current: { hash: 'A', name: 'A' } });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  const opened = await lists.open();
  assert.equal(opened.current, 0);
  const lease = lists.lease();
  const after = await lists.addTo(2, { hash: 'X', name: 'X 歌名' }, lease);
  assert.equal(after.ok, true);
  assert.deepEqual(after.outcome, { status: 'appended', length: 1 });
  // 目标列表末尾追加，当前/浏览列表与各自记录都不动。
  assert.deepEqual(after.lists.map(list => list.count), [2, 0, 1, 0, 0]);
  assert.equal(after.current, 0);
  assert.equal(after.browsing, 0);
  assert.equal(after.lists[0].record, opened.lists[0].record);
  assert.equal(after.lists[2].record, null);
  // 真正的观察点：宿主既没换歌，也没暂停、没重播。
  assert.deepEqual(host.plays, []);
  assert.deepEqual(host.pauses, []);
  assert.equal(host.current.hash, 'A');
  assert.equal(host.playing, true);
  assert.deepEqual(store.doc().accounts['900000001'].lists[2].items, [online('X', 'X 歌名')]);
  await lists.close();
});

test('picking a song the target list already has only says so and moves nothing', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A'), current: { hash: 'A', name: 'A' } });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const lease = lists.lease();
  await lists.addTo(1, { hash: 'X', name: 'X' }, lease);
  const again = await lists.addTo(1, { hash: 'X', name: 'X' }, lease);
  assert.equal(again.outcome.status, 'duplicate');
  assert.match(again.outcome.hint, /已存在/);
  assert.deepEqual(again.lists.map(list => list.count), [1, 1, 0, 0, 0]);
  assert.deepEqual(host.plays, []);
  assert.deepEqual(store.doc().accounts['900000001'].lists[1].items, [online('X')]);
  await lists.close();
});

test('a same-hash song from another source asks first and only writes the choice it is given', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A'), current: { hash: 'A', name: 'A' } });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const lease = lists.lease();
  await lists.addTo(3, { hash: 'X', name: 'X 在线' }, lease);
  const conflicted = await lists.addTo(3, { hash: 'X', fileid: 'cloud-x', isCloud: true, name: 'X 云盘' }, lease);
  assert.equal(conflicted.ok, true);
  assert.equal(conflicted.outcome.kind, 'conflict');
  assert.equal(conflicted.outcome.existing.source, 'online');
  // 问的时候一个字段都不写：列表里还是原来那条。
  assert.deepEqual(store.doc().accounts['900000001'].lists[3].items, [online('X', 'X 在线')]);
  const replaced = await lists.addTo(3, { hash: 'X', fileid: 'cloud-x', isCloud: true, name: 'X 云盘' }, lease, 'replace');
  assert.equal(replaced.outcome.status, 'replaced');
  assert.deepEqual(replaced.lists.map(list => list.count), [1, 0, 0, 1, 0]);
  // 换成云盘来源后身份是 hash（队列里的云盘条目没有 fileid，见本票证据文档的源码核对）。
  assert.deepEqual(store.doc().accounts['900000001'].lists[3].items, [{ source: 'cloud', id: 'X', hash: 'X', name: 'X 云盘' }]);
  assert.deepEqual(host.plays, [], '冲突处理也不许动播放');
  await lists.close();
});

test('a pick from a menu opened before an account switch is refused and writes nothing', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A'), current: { hash: 'A', name: 'A' } });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const staleLease = lists.lease();
  // 菜单还开着的时候换了账号，而且新账号的列表已经加载好了：
  // 这时唯一挡在旧菜单与 B 账号列表之间的就是捕获时的租约（验收 6）。
  host.switchTo('900000002');
  host.setQueue(hostSongs('D'));
  await lists.refresh();
  const refused = await lists.addTo(0, { hash: 'X', name: 'X' }, staleLease);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /过期操作/);
  // B 账号的分区是 refresh 打开的，空的就是空的：旧菜单那首歌没写进去，A 的列表也没被波及。
  const fresh = store.doc().accounts['900000002'];
  assert.deepEqual(fresh.lists.map(list => list.items.length), [0, 0, 0, 0, 0]);
  assert.deepEqual(fresh.records, [null, null, null, null, null]);
  assert.deepEqual(store.doc().accounts['900000001'].lists.map(list => list.items.length), [1, 0, 0, 0, 0]);
  assert.deepEqual(host.plays, []);
  await lists.close();
});

test('clearing the current list stops the host first; clearing another list does not', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A', 'B'), current: { hash: 'A', name: 'A' } });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const lease = lists.lease();
  await lists.addTo(1, { hash: 'X', name: 'X' }, lease);

  // 清别的列表：宿主照常播，条目与记录清掉，当前列表不受影响。
  const askedOther = await lists.requestClear(1);
  const other = await lists.confirmClear(askedOther.request.token, 1);
  assert.equal(other.stopped, false);
  assert.deepEqual(host.pauses, []);
  assert.equal(host.playing, true);
  assert.equal(host.current.hash, 'A');
  assert.deepEqual(other.lists.map(list => list.count), [2, 0, 0, 0, 0]);
  assert.equal(other.lists[0].record, 'A');

  // 清当前列表：先让宿主停下，再清条目与记录。
  const askedCurrent = await lists.requestClear(0);
  const current = await lists.confirmClear(askedCurrent.request.token, 0);
  assert.equal(current.stopped, true);
  assert.deepEqual(host.pauses, [true]);
  assert.equal(host.playing, false);
  assert.deepEqual(current.lists.map(list => list.count), [0, 0, 0, 0, 0]);
  assert.deepEqual(current.lists[0].record, null);
  assert.deepEqual(store.doc().accounts['900000001'].records, [null, null, null, null, null]);
  await lists.close();
});

test('a clear that was never confirmed changes nothing', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: hostSongs('A', 'B'), current: { hash: 'A', name: 'A' } });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  await lists.requestClear(0);
  const after = await lists.refresh();
  assert.deepEqual(after.lists.map(list => list.count), [2, 0, 0, 0, 0]);
  assert.deepEqual(host.pauses, []);
  assert.equal(host.playing, true);
  await lists.close();
});
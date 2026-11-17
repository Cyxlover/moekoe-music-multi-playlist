import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createLists } from '../isolated-lists.mjs';
import { describeSong } from '../adapter.mjs';
import { accountFor, emptyRoot } from '../list-store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WORKER = pathToFileURL(path.join(here, '..', 'mv3-writable', 'worker.js')).href;

// 真 Worker + stub 扩展 API：面板看到的存储行为就是扩展里那一份。
// 传 data 就是复用同一份存储字节、另起一个 Worker 实例（重启/Worker 被回收后重新拉起）。
async function workerStore({ id = 'moekoe-extension-id', seed, data } = {}) {
  const key = 'moekoe-multi-playlist:lists';
  const store = data ?? (seed === undefined ? {} : { [key]: structuredClone(seed) });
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
  // 与真能力层一致：快照里的队列是**来源描述**（capability-bridge 的 summary 对每首歌跑了 describeSong），
  // 不是宿主原始对象。假宿主必须照这个契约给数据，否则测出来的就是假的来源识别。
  const described = () => songs.map(song => describeSong(song));
  return {
    plays,
    pauses,
    get queue() { return songs.map(song => ({ ...song })); },
    get current() { return now; },
    get playing() { return playing; },
    async capability(action, payload) {
      // 未登录时宿主没有账号：能力层如实报告「未登录」（与 capability-bridge.txt 的 snapshot 分支一致）。
      if (accountId === null) return { ok: false, kind: 'signed-out', error: '未登录' };
      if (action === 'snapshot') return { ok: true, accountId, queue: described(), current: now, playing };
      if (action === 'play') { plays.push({ ...payload }); now = { ...payload }; playing = true; return { ok: true, accountId, queue: described(), current: now, playing: true }; }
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

test('clicking a song hands back the song to start and only makes its list current once the host really started it', async () => {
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
  // 还没开播：当前列表不变——失败的播放不许提交当前列表变更（验收 8）。
  assert.equal(chosen.current, 0, '资源还没真的播起来就不能算切到该列表');
  assert.equal(chosen.browsing, 2, '点歌不覆盖浏览列表');
  assert.deepEqual({ ...chosen.effect, token: undefined }, { kind: 'play', item: online('Z'), token: undefined });
  // 记录不在这里写：先拿令牌，等宿主真的开播再提交（验收 3/5/7）。
  assert.equal(chosen.lists[1].record, null, '还没开播就落记录等于把没播的歌写进记录');
  const committed = await lists.commitPlayEffect(chosen.effect.token);
  assert.equal(committed.ok, true);
  assert.equal(committed.lists[1].record, 'Z');
  // 真开播之后记录与当前列表一起落。
  assert.equal(committed.current, 1, '宿主真的开播了才把该列表设为当前列表');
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
  // 打开会话会顺手读一次封面缓存（#27 的 covers），除此之外动作集合没变：
  // 面板能说的话仍然只有这些，Worker 里没有的动作一个都发不出来。
  assert.deepEqual([...seen].sort(), ['covers', 'open', 'save']);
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

// 第三种来源：本地（isLocal）与云盘（isCloud）。夹具里的 file 与临时地址都是**合成载荷**，
// 只用来验证「按来源识别、只存身份」这一层；真实文件系统授权与真实云盘鉴权不在本层能力内。
const localSong = (hash, name = hash) => ({ hash, name, isLocal: true, file: { size: 1 } });
const cloudSong = (hash, name = hash) => ({ hash, name, isCloud: true, url: 'blob:http://127.0.0.1/temporary' });

test('a mixed host queue keeps each song own source and stores nothing but its identity', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: [{ hash: 'A', name: 'A' }, localSong('local_FIXTURE', '本地条目'), cloudSong('CLOUD_X', '云盘 X')] });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  const opened = await lists.open();
  assert.deepEqual(opened.imported, { count: 3, skipped: 0 });
  const items = store.doc().accounts['900000001'].lists[0].items;
  assert.deepEqual(items, [
    { source: 'online', id: 'A', hash: 'A', name: 'A' },
    { source: 'local', id: 'local_FIXTURE', hash: 'local_FIXTURE', name: '本地条目' },
    { source: 'cloud', id: 'CLOUD_X', hash: 'CLOUD_X', name: '云盘 X' }
  ]);
  // 键集合恰好是 hash/id/name/source：File、句柄、临时地址没有一条混进持久化（验收 4）。
  for (const item of items) assert.deepEqual(Object.keys(item).sort(), ['hash', 'id', 'name', 'source']);
  const stored = JSON.stringify(store.doc());
  assert.equal(stored.includes('blob:'), false, stored);
  assert.equal(/"(file|handle|url|blob)"\s*:/.test(stored), false, stored);
  await lists.close();
});

test('the record is a local identity, so the same local song resumes after a reload', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: [{ hash: 'A', name: 'A' }, localSong('local_FIXTURE', '本地条目'), cloudSong('CLOUD_X', '云盘 X')] });
  const first = createLists({ capability: host.capability, worker: store.worker });
  await first.open();
  const picked = await first.choose(0, { source: 'local', id: 'local_FIXTURE', hash: 'local_FIXTURE', name: '本地条目' });
  assert.equal(picked.effect.item.source, 'local');
  // 宿主还没开播：记录必须是空的，不能把没播的歌写进记录。
  assert.equal(picked.lists[0].record, null);
  const committed = await first.commitPlayEffect(picked.effect.token);
  assert.equal(committed.ok, true);
  assert.equal(committed.lists[0].record, 'local_FIXTURE');
  await first.close();

  // 重载：新的面板实例读同一份存储，恢复用的是身份而不是下标。
  const second = createLists({ capability: host.capability, worker: store.worker });
  await second.open();
  const resumed = await second.resume(0);
  assert.deepEqual(resumed.effect.item, { source: 'local', id: 'local_FIXTURE', hash: 'local_FIXTURE', name: '本地条目' });
  assert.equal(resumed.effect.item.hash, 'local_FIXTURE', '恢复的必须还是那条本地条目');
  await second.close();
});

test('the record is a cloud identity and a cloud entry resumes as the cloud entry', async () => {
  const store = await workerStore();
  // 同 hash 的在线 A 与云盘 A 同时在队列里：记录只能落在用户点的那一个来源上。
  const host = hostStub({ queue: [{ hash: 'A', name: 'A' }, cloudSong('A', '云盘 A'), cloudSong('CLOUD_X', '云盘 X')] });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const picked = await lists.choose(0, { source: 'cloud', id: 'A', hash: 'A', name: '云盘 A' });
  assert.equal(picked.effect.item.source, 'cloud');
  const committed = await lists.commitPlayEffect(picked.effect.token);
  assert.equal(committed.lists[0].record, 'A');
  assert.equal(store.doc().accounts['900000001'].records[0].source, 'cloud', '记录必须带来源，否则重启后没法区分同 hash 的在线版本');
  const resumed = await lists.resume(0);
  assert.deepEqual(resumed.effect.item, { source: 'cloud', id: 'A', hash: 'A', name: '云盘 A' });
  await lists.close();
});

// 模拟路径：本层不接触能力层，所以"播放失败"只能用「不提交」来代表。
// 真 ok:false 的端到端断言在 test/isolated-panel.test.mjs 的
// `a local entry whose file is gone keeps its place and the panel says why it did not play`
// （真 isolated.js + 真 worker.js + 能力层真回 ok:false，且记录逐字节不变）。
test('a play that is never committed leaves the previous record in place (simulated failure: nothing calls commit)', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: [{ hash: 'A', name: 'A' }, localSong('local_FIXTURE', '本地条目')] });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  // 先真的播一首在线歌并提交记录。
  const first = await lists.choose(0, online('A'));
  await lists.commitPlayEffect(first.effect.token);
  assert.equal(store.doc().accounts['900000001'].records[0].id, 'A');
  // 再点本地条目，但不提交（代表能力层回了 ok:false，面板因此不 commit）。
  const second = await lists.choose(0, { source: 'local', id: 'local_FIXTURE', hash: 'local_FIXTURE', name: '本地条目' });
  assert.equal(second.lists[0].record, 'A', '点下去还没播成之前，记录仍停在上一首');
  // 条目没有被删：两首都在。
  assert.deepEqual(second.lists[0].count, 2);
  assert.deepEqual(store.doc().accounts['900000001'].lists[0].items.map(item => item.source), ['online', 'local']);
  await lists.close();
});

// 云盘解析绑定账号代次：解析在途时账号换了，回来的结果不许写进新账号的任何地方。
// 本层能钉住的是「不写入」：播放令牌只对 begin 时的账号与代次有效，commit 会过期失败。
test('a cloud play started on one account can never write its record into the next account', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: [{ hash: 'A', name: 'A' }, cloudSong('CLOUD_X', '云盘 X')] });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const chosen = await lists.choose(0, { source: 'cloud', id: 'CLOUD_X', hash: 'CLOUD_X', name: '云盘 X' });
  assert.equal(chosen.effect.kind, 'play');
  assert.equal(chosen.effect.item.source, 'cloud');
  assert.equal(chosen.lists[0].record, null, '解析还没回来，记录不写');
  // 解析在途期间账号换了（真夹具里就是 /user/cloud/url 还挂着的时候切了账号）。
  host.switchTo('900000002');
  const committed = await lists.commitPlayEffect(chosen.effect.token);
  assert.equal(committed.ok, false);
  assert.match(committed.error, /账号/);
  // 新账号里一个记录都没有，旧账号没有被改写。新账号此刻连存档都没建立 —— 旧结果没碰过它。
  const doc = store.doc();
  assert.equal(doc.accounts['900000002'], undefined, '旧账号的结果没有给新账号建任何东西');
  assert.deepEqual(doc.accounts['900000001'].records, [null, null, null, null, null]);
  assert.deepEqual(doc.accounts['900000001'].lists[0].items.map(item => item.id), ['A', 'CLOUD_X']);
  // 新账号正式打开之后，仍然是五个空列表、五条空记录：迟到的结果没有落进来。
  await lists.refresh();
  const after = store.doc();
  assert.deepEqual(after.accounts['900000002'].records, [null, null, null, null, null]);
  assert.deepEqual(after.accounts['900000002'].lists.map(list => list.items.length), [0, 0, 0, 0, 0]);
  await lists.close();
});

test('adding an online song while a local song is current appends at the end and leaves the record alone', async () => {
  const store = await workerStore();
  const current = localSong('local_FIXTURE', '本地条目');
  const host = hostStub({ queue: [{ hash: 'A', name: 'A' }, current], current: { hash: 'local_FIXTURE', name: '本地条目', isLocal: true } });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  // 先让「当前曲是这一条本地歌」成为记录（宿主真的开播之后才提交）。
  const playing = await lists.choose(0, { source: 'local', id: 'local_FIXTURE', hash: 'local_FIXTURE', name: '本地条目' });
  await lists.commitPlayEffect(playing.effect.token);
  assert.equal(store.doc().accounts['900000001'].records[0].id, 'local_FIXTURE');
  const lease = lists.lease();
  const appended = await lists.addTo(0, online('X'), lease);
  assert.equal(appended.outcome.status, 'appended');
  // 只加末尾：不立刻开播、不切列表、不动记录、不动宿主队列（规格 8/13）。
  assert.deepEqual(host.plays, []);
  assert.equal(host.current.hash, 'local_FIXTURE');
  assert.equal(host.queue.length, 2);
  assert.equal(appended.lists[0].count, 3);
  assert.equal(appended.current, 0);
  assert.equal(appended.lists[0].record, 'local_FIXTURE');
  assert.deepEqual(store.doc().accounts['900000001'].lists[0].items.map(item => item.id), ['A', 'local_FIXTURE', 'X']);
  await lists.close();
});

test('reordering a mixed list keeps every source and the record', async () => {
  const store = await workerStore();
  const host = hostStub({ queue: [{ hash: 'A', name: 'A' }, localSong('local_FIXTURE', '本地条目'), cloudSong('CLOUD_X', '云盘 X')] });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const cloud = { source: 'cloud', id: 'CLOUD_X', hash: 'CLOUD_X', name: '云盘 X' };
  const picked = await lists.choose(0, cloud);
  const committed = await lists.commitPlayEffect(picked.effect.token);
  assert.equal(committed.lists[0].record, 'CLOUD_X');
  // 把云盘条目拖到第一位：条目身份、来源、记录都不许变。
  const moved = await lists.reorder(0, cloud, 0);
  assert.equal(moved.ok, true);
  const items = store.doc().accounts['900000001'].lists[0].items;
  assert.deepEqual(items.map(item => [item.source, item.id]), [['cloud', 'CLOUD_X'], ['online', 'A'], ['local', 'local_FIXTURE']]);
  assert.equal(store.doc().accounts['900000001'].records[0].id, 'CLOUD_X');
  assert.equal(store.doc().accounts['900000001'].records[0].source, 'cloud');
  assert.deepEqual(host.plays.length, 0, '排序不许碰播放');
  await lists.close();
});
// ---- 本票（#6）：重启 / 会话恢复（验收 2）----
// 「重启」= 新页面 + 新的 Worker 实例：页面里的持久化状态全没了，只有 chrome.storage 里的字节还在。
// 这里用同一份存储字节另起一个 Worker 模块实例（workerStore({ data })）+ 新的 createLists 来复现，
// 比页面重载更强：页面重载时 Worker 往往还活着，而 Worker 重启后连内存里的 INSTANCE 都换了。
test('a restart restores names, songs, order, records, the current list and the browsing list without playing', async () => {
  const seed = () => {
    const root = emptyRoot();
    const account = accountFor(root, '900000001');
    account.lists[0].items.push(online('A1'), online('A2'));
    account.lists[1].items.push(online('B'), online('C'));
    account.lists[2].items.push(online('D'));
    account.lists[3].items.push(online('E'), online('F'), online('G'));
    account.records[0] = online('A2');
    account.records[1] = online('C');
    account.records[3] = online('F');
    account.current = 3;
    account.browsing = 1;
    root.imported = { done: true, accountId: '900000001' };
    root.active = { accountId: '900000001', generation: 4 };
    return root;
  };
  const first = await workerStore({ seed: seed() });
  const hostOne = hostStub({ queue: hostSongs('A'), current: { hash: 'A', name: 'A' } });
  const listsOne = createLists({ capability: hostOne.capability, worker: first.worker });
  await listsOne.open();
  // 用户在面板上做的事：改名、浏览、点歌（真开播后提交）。
  await listsOne.rename(1, '通勤');
  await listsOne.rename(3, '夜跑');
  await listsOne.browse(1);
  const picked = await listsOne.choose(2, online('D'));
  assert.equal(picked.ok, true);
  const committed = await listsOne.commitPlayEffect(picked.effect.token);
  assert.equal(committed.current, 2, '真开播之后才把列表 3 设为当前列表');
  await listsOne.close();

  // 重启：同一份存储字节，新 Worker 实例、新会话。
  const second = await workerStore({ data: first.data });
  const hostTwo = hostStub({ queue: hostSongs('A'), current: { hash: 'A', name: 'A' } });
  const listsTwo = createLists({ capability: hostTwo.capability, worker: second.worker });
  const opened = await listsTwo.open();
  assert.equal(opened.ok, true);
  assert.deepEqual(opened.lists.map(list => list.name), ['列表 1', '通勤', '列表 3', '夜跑', '列表 5'], '五个列表的名称都要回来');
  assert.deepEqual(opened.lists.map(list => list.count), [2, 2, 1, 3, 0], '歌曲与它们的顺序都要回来');
  assert.equal(opened.current, 2, '当前列表要回来');
  assert.equal(opened.browsing, 1, '浏览列表要回来');
  // 每个列表各自的记录都要回来（记录跟身份，不跟索引）。
  assert.deepEqual(opened.lists.map(list => list.record), ['A2', 'C', 'D', 'F', null]);
  // 浏览列表的内容按原顺序整份交回，条目字段逐字节不变。
  assert.deepEqual(opened.items, [online('B'), online('C')]);
  const restored = second.doc().accounts['900000001'];
  assert.deepEqual(restored.lists[3].items.map(item => item.id), ['E', 'F', 'G']);
  assert.deepEqual(restored.lists[0].items.map(item => item.id), ['A1', 'A2']);
  // 插件自己不许因为恢复而开播，也不许暂停宿主；宿主自己在放什么，插件只读。
  assert.deepEqual(hostTwo.plays, [], '恢复过程插件不主动开播（验收 2）');
  assert.deepEqual(hostTwo.pauses, [], '恢复过程也不许暂停宿主');
  assert.equal(opened.imported, null, '已经导入过就不再导入一次');
  // 同一账号重启不推进代次：旧页面留下的过期租约不会因为重启而“复活”。
  const third = await workerStore({ data: first.data });
  const listsThree = createLists({ capability: hostTwo.capability, worker: third.worker });
  const reopened = await listsThree.open();
  assert.equal(reopened.ok, true);
  assert.equal(second.doc().active.generation, 4, '同一账号重复打开不推进代次');
  assert.deepEqual(reopened.lists.map(list => list.count), [2, 2, 1, 3, 0]);
  await listsTwo.close();
  await listsThree.close();
});

// ── 宿主队列整体替换（票 14）────────────────────────────────────────────────
// 用户已决定：宿主把队列整份换掉时弹选取器让用户挑一个列表，选定的那个被新队列整份覆盖；
// 不选就什么都不写。所以这一组用例都要盯两件事：判得准（只认条目的身份与顺序），写得少（只动那一个）。
const adoptable = () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A'), online('B'));
  account.lists[1].items.push(online('C'));
  account.lists[2].items.push(online('D'), online('E'), online('F'));
  account.lists[3].items.push(online('G'));
  account.lists[4].items.push(online('H'), online('I'));
  account.records[2] = online('E');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 2 };
  return root;
};

const counts = doc => doc.accounts['900000001'].lists.map(list => list.items.length);

test('a native play-all offers the picker and writes nothing before the user confirms', async () => {
  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const before = structuredClone(store.doc());
  host.setQueue(hostSongs('X', 'Y', 'Z'));
  const offered = await lists.queueOffer();
  assert.equal(offered.ok, true);
  assert.equal(typeof offered.offer.key, 'string', '整体替换要给选取器一个队列指纹，供取消后不再重弹');
  assert.equal(offered.offer.count, 3, '选取器要说明会被覆盖成几首');
  assert.deepEqual(offered.lists.map(list => list.name), ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5'], '选取器要列出五个列表的实际名称');
  assert.deepEqual(store.doc(), before, '只弹出、没确认：五个列表的条目与记录逐字节不变');
  assert.deepEqual(host.plays, [], '弹出选取器不是播放操作');
  await lists.close();
});

test('only the list the user picked is overwritten, and both cursors stay exactly where they were', async () => {
  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B'), current: { hash: 'A', name: 'A' } });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  await lists.browse(4);
  const offered = await lists.queueOffer();
  host.setQueue(hostSongs('X', 'Y'));
  const next = await lists.queueOffer();
  assert.equal(offered.ok, true);
  assert.equal(typeof next.offer.key, 'string');
  const adopted = await lists.adoptQueue(2, next.offer.lease, next.offer.key);
  assert.equal(adopted.ok, true);
  assert.deepEqual(adopted.outcome, { status: 'adopted', count: 2, record: null });
  const doc = store.doc().accounts['900000001'];
  assert.deepEqual(doc.lists[2].items.map(item => item.id), ['X', 'Y'], '被选中的列表被新队列整份覆盖');
  assert.deepEqual(counts(store.doc()), [2, 1, 2, 1, 2], '其余四个列表一个元素都不许动');
  assert.deepEqual(doc.lists[0].items.map(item => item.id), ['A', 'B']);
  assert.equal(adopted.current, 0, '同步是数据操作：选中的列表不因为这次选择变成当前列表');
  assert.equal(adopted.browsing, 4, '浏览列表也不许改');
  assert.deepEqual(host.plays, [], '同步不是播放');
  assert.deepEqual(host.pauses, [], '同步也不打断正在放的东西');
  assert.equal(adopted.offer, null, '处理完就不再挂着选取器');
  await lists.close();
});

test('cancelling a replacement writes nothing and the same replacement is never asked twice', async () => {
  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const before = structuredClone(store.doc());
  host.setQueue(hostSongs('X', 'Y'));
  const first = await lists.queueOffer();
  const again = await lists.queueOffer();
  assert.equal(again.offer.key, first.offer.key, '用户还没回答时，同一次替换的选取器一直挂着，不会自己消失');
  const cancelled = await lists.dismissQueue(first.offer.key);
  // 和其它方法一样交回完整视图（面板把每次结果都当新 view 用，缺字段就画不出来）。
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.dismissed, true, '取消要被记下来');
  assert.equal(cancelled.offer, null, '收起之后没有待办');
  assert.deepEqual(cancelled.lists.map(list => list.count), [2, 1, 3, 1, 2], '取消不改任何列表');
  assert.deepEqual(store.doc(), before, '取消了就什么都不写：五个列表与记录逐字节不变');
  const after = await lists.queueOffer();
  assert.equal(after.offer, null, '用户取消过的这一次替换不许反复弹');
  await lists.close();
});

// #21 / 票 7l：会话层的同一段窗口。dismissQueue(key) 要先走一轮 attach/settled 才把「已问过」
// 记进 adapter（asked），而面板一收起选取器就立刻再观测一次。后发的观测应答若先落地，
// noteQueue 看到的是「同一份队列、还没问过」，于是把同一份 offer 重新挂了回来 ——
// 面板那边 adoptOffer 已被 Esc 清空，就照开不误，#21 的「弹窗自己回来」正是这么来的。
// 用可以扣住 snapshot 应答的桩把两条应答的先后钉死：让观测抢在取消之前落地。
test('a queue reply that lands after dismissQueue with the same key does not hang the picker back up', async () => {
  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const heldSnapshots = [];
  let hold = false;
  const capability = (action, payload) => {
    if (hold && action === 'snapshot') return new Promise(resolve => heldSnapshots.push(() => resolve(host.capability(action, payload))));
    return host.capability(action, payload);
  };
  const lists = createLists({ capability, worker: store.worker });
  await lists.open();
  const before = structuredClone(store.doc());
  host.setQueue(hostSongs('X', 'Y'));
  const first = await lists.queueOffer();
  assert.equal(typeof first.offer.key, 'string', '先有一份真替换挂着');
  // 用户按 Esc：面板立刻发 dismiss，收起又触发一次观测。两条都在飞。
  hold = true;
  const dismissing = lists.dismissQueue(first.offer.key);
  const offering = lists.queueOffer();
  const batch = heldSnapshots.splice(0, heldSnapshots.length);
  assert.equal(batch.length, 2, '取消与观测各有一条应答在飞');
  // 后发的观测先落地，取消的标记还在路上 —— 真机上就差这几个微任务。
  for (const settle of batch.reverse()) settle();
  hold = false;
  const dismissed = await dismissing;
  const late = await offering;
  assert.equal(dismissed.dismissed, true, '取消确实被记下来了');
  assert.equal(late.offer, null, '取消之后才落地的同一份 offer 不许重新挂回来');
  const again = await lists.queueOffer();
  assert.equal(again.offer, null, '同一次替换以后也不再问');
  assert.deepEqual(store.doc(), before, '取消的整条路径上一个字节都不写');
  await lists.close();
});

// #21 / 票 7l 的钉子：作废标记按 queueKey 记，而且它的清理点只在「换账号」这一条路上
// （`attach()` 里 `if (snapshot.accountId !== accountId)` 分支内的 `cancelledKeys.clear()`）。
// 谁把 clear 挪出那个分支、挪到每次 attach 都会跑的位置，这条就会红：同账号连续观测会把
// 刚记下的 key 抹掉，迟到的观测应答于是又能把同一份 offer 挂回来，真机上的弹窗自己回来就复发。
test('在同一次登录里反复观测不会抹掉「已取消」的记账，只有换账号才重新问', async () => {
  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const held = [];
  let hold = false;
  const capability = (action, payload) => (hold && action === 'snapshot'
    ? new Promise(resolve => held.push(() => resolve(host.capability(action, payload))))
    : host.capability(action, payload));
  const lists = createLists({ capability, worker: store.worker });
  await lists.open();
  const before = structuredClone(store.doc());
  host.setQueue(hostSongs('X', 'Y'));
  const first = await lists.queueOffer();
  assert.equal(typeof first.offer.key, 'string', '先有一份真替换挂着');
  hold = true;
  const dismissing = lists.dismissQueue(first.offer.key);
  const offering = lists.queueOffer();
  const batch = held.splice(0, held.length);
  assert.equal(batch.length, 2, '取消与观测各有一条应答在飞');
  for (const settle of batch.reverse()) settle();
  hold = false;
  await dismissing;
  assert.equal((await offering).offer, null, '取消之后才落地的同一份 offer 不许挂回来');
  // 同账号再观测两次：每次都走一遍 attach，但 cancelledKeys 不该被清掉。
  assert.equal((await lists.queueOffer()).offer, null, '第二次观测也不许把作废的那份挂回来');
  assert.equal((await lists.queueOffer()).offer, null, '第三次观测同理');
  assert.deepEqual(store.doc(), before, '整条路径一个字节都不写');
  // 换账号：新账号的队列是另一回事，旧 key 压不住它 —— clear 只该在这个时机发生。
  host.switchTo('900000002');
  assert.equal((await lists.queueOffer()).offer, null, '新账号的第一份队列只用来对齐，没有「变化」可问');
  host.setQueue(hostSongs('P', 'Q'));
  const other = await lists.queueOffer();
  assert.equal(typeof other.offer?.key, 'string', '换了账号，新队列仍然要问');
  assert.notEqual(other.offer.key, first.offer.key, '问的是新账号那份，不是被取消的那份');
  await lists.close();
});

test('a queue that only gained one song never opens the picker', async () => {  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const before = structuredClone(store.doc());
  host.setQueue(hostSongs('A', 'B', 'C'));
  const seen = await lists.queueOffer();
  assert.equal(seen.offer, null, '单曲插入不是整体替换：不弹、不问');
  assert.deepEqual(store.doc(), before, '单曲插入一个字节都不写');
  await lists.close();
});

test('a play the plugin itself started never looks like a replacement', async () => {
  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B', 'C') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  const offerBefore = await lists.queueOffer();
  assert.equal(offerBefore.offer, null, '刚打开时没有替换可问');
  const picked = await lists.choose(0, online('B'));
  assert.equal(picked.ok, true, '列表 1 里确实有这首');
  // 与 isolated.js 一样：真正开播是内容脚本拿 effect 去调能力层，本层只发令牌。
  await host.capability('play', picked.effect.item);
  await lists.commitPlayEffect(picked.effect.token);
  const after = await lists.queueOffer();
  assert.equal(after.offer, null, '插件自己发起的播放不许被误判成宿主换队列');
  assert.equal(host.plays.length, 1, '这一次播放确实发生了，不是「什么都没发生所以没弹」');
  await lists.close();
});

test('a replacement seen before an account switch is dropped and its confirmation is refused', async () => {
  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  host.setQueue(hostSongs('X', 'Y'));
  const offered = await lists.queueOffer();
  assert.equal(typeof offered.offer.key, 'string');
  const before = structuredClone(store.doc());
  host.switchTo('900000002');
  const refused = await lists.adoptQueue(0, offered.offer.lease, offered.offer.key);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /过期操作/, '换账号之后旧账号的确认必须被拒');
  const doc = store.doc();
  assert.deepEqual(doc.accounts['900000001'], before.accounts['900000001'], '旧账号的列表一个字节都不许动');
  assert.deepEqual(counts(doc), [2, 1, 3, 1, 2], '新账号也没被写进旧队列');
  await lists.close();
});

test('a queue over the limit is offered with its count and can never be adopted whole', async () => {
  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  host.setQueue(Array.from({ length: 501 }, (_, index) => ({ hash: `m${index}`, name: `m${index}` })));
  const offered = await lists.queueOffer();
  assert.deepEqual(offered.offer.tooMany, { count: 501, limit: 500 }, '选取器要照原话说明超过上限、无法同步');
  const refused = await lists.adoptQueue(0, offered.offer.lease, offered.offer.key);
  assert.equal(refused.ok, true);
  assert.deepEqual(refused.outcome, { status: 'too-many', count: 501, limit: 500 });
  assert.deepEqual(counts(store.doc()), [2, 1, 3, 1, 2], '整份拒绝，绝不截断成 500 首');
  assert.equal(typeof refused.offer.key, 'string', '超限时选取器留在原地，让用户换个列表或取消');
  await lists.close();
});

test('a cross-source hash inside the new queue needs a source choice before anything is written', async () => {
  const store = await workerStore({ seed: adoptable() });
  const host = hostStub({ queue: hostSongs('A', 'B') });
  const lists = createLists({ capability: host.capability, worker: store.worker });
  await lists.open();
  host.setQueue([
    { hash: 'dup', name: '在线那首' },
    { hash: 'dup', fileid: 7, isCloud: true, name: '云盘那首' }
  ]);
  const offered = await lists.queueOffer();
  assert.deepEqual(offered.offer.conflict, { hash: 'dup', sources: ['online', 'cloud'] }, '同 hash 跨来源不许静默合并');
  const unclear = await lists.adoptQueue(0, offered.offer.lease, offered.offer.key);
  assert.equal(unclear.outcome.status, 'conflict');
  assert.deepEqual(counts(store.doc()), [2, 1, 3, 1, 2], '没选来源之前一个字节都不写');
  const chosen = await lists.adoptQueue(0, offered.offer.lease, offered.offer.key, { sources: { dup: 'cloud' } });
  assert.equal(chosen.outcome.status, 'adopted');
  assert.deepEqual(
    store.doc().accounts['900000001'].lists[0].items,
    [{ source: 'cloud', id: 'dup', hash: 'dup', name: '云盘那首' }],
    '用户选定来源之后才落地，且只采用那一个来源'
  );
  await lists.close();
});

// 回归：观测宿主队列必须只读。面板靠 MutationObserver 反复观测（宿主自己重画也会触发），
// 若观测链路顺手把「宿主此刻播的歌」写进记录，记录就会随宿主实时漂移：
// 同一个页面刷新前后记录的会是不同的歌，用户什么都没做却看到记录变了。
test('observing the host queue never writes a record, however often it happens', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A'), online('B'), online('D'));
  account.records[0] = online('A');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 2 };
  const store = await workerStore({ seed: root });
  const host = hostStub({ queue: hostSongs('A', 'B', 'D'), current: { hash: 'A', name: 'A' } });
  const lists = createLists({ capability: host.capability, worker: store.worker });

  const opened = await lists.open();
  assert.equal(opened.ok, true, '先要能打开');
  assert.deepEqual(opened.lists.map(list => list.record), ['A', null, null, null, null], '打开时记录就是 A');

  // 打开之后的一次空档：宿主自己换了两次曲（A → D → B），中间面板观测了许多次。
  const before = structuredClone(store.doc());
  const writesBefore = store.writes.length;
  host.setCurrent({ hash: 'D', name: 'D' });
  const first = await lists.queueOffer();
  host.setCurrent({ hash: 'B', name: 'B' });
  const second = await lists.queueOffer();
  await lists.queueOffer();

  assert.equal(first.offer, null, '只是换曲，不是整份替换，不该弹选取器');
  assert.equal(second.offer, null, '第二次观测同样不弹');
  assert.deepEqual(
    store.doc().accounts['900000001'].records.map(record => (record ? record.id : null)),
    ['A', null, null, null, null],
    '观测不是写操作：宿主换了曲，记录一格都不许动'
  );
  assert.equal(store.writes.length, writesBefore, '观测不该产生任何存储写入');
  assert.deepEqual(store.doc(), before, '观测前后五个列表、记录、游标逐字节相同');
  assert.equal(host.plays.length, 0, '观测也不许碰播放');
  assert.equal(host.pauses.length, 0, '观测也不许暂停宿主');
  await lists.close();
});

// ---- 票 #27（7s）：后台预热 ----
// 预热的规则是「一次一张、隔 350ms、最多 50 张、切列表/换账号/卸载即停」。
// 这些是调度规则，只有把时钟拿到手里才看得清：真等 350ms 的话 50 张要 17 秒，
// 而面板夹具的假时钟是一步到底的，看不出串行。
function fakeClock() {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const log = [];
  let queue = [];
  globalThis.setTimeout = (fn, ms) => { const entry = { fn, ms }; log.push(ms); queue.push(entry); return entry; };
  globalThis.clearTimeout = entry => { queue = queue.filter(item => item !== entry); };
  return {
    log,
    // 每轮：先让微任务跑到底（取图应答、缓存写入都是微任务），再触发这一轮排下的延时。
    async step(rounds) {
      for (let i = 0; i < rounds; i += 1) {
        // 先把微任务跑到底：取图应答、缓存写入、Worker 往返全是微任务，静默排空它们才会排下一次延时。
        for (let hop = 0; hop < 12; hop += 1) await Promise.resolve();
        const batch = queue.splice(0, queue.length);
        for (const entry of batch) entry.fn();
      }
    },
    restore() { globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; }
  };
}

// 一份带两个列表的存档：列表 2 有 52 首、列表 3 有两首，用来观察上限与切换即停。
async function prewarmSeed() {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  const many = Array.from({ length: 52 }, (_, index) => 'P' + String(index + 1).padStart(2, '0'));
  for (const hash of many) account.lists[1].items.push(online(hash));
  for (const hash of ['Q1', 'Q2']) account.lists[2].items.push(online(hash));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const store = await workerStore({ seed: root });
  const asked = [];
  let inFlight = 0;
  let peak = 0;
  const host = hostStub({ queue: hostSongs('A') });
  const capability = async (action, payload) => {
    if (action !== 'cover') return host.capability(action, payload);
    asked.push(payload.hash);
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    try { await Promise.resolve(); return { ok: true, hash: payload.hash, kind: 'missing' }; } finally { inFlight -= 1; }
  };
  return { store, asked, peak: () => peak, capability };
}

test('prewarming takes one cover at a time, 350ms apart, and never more than 50 a round', async () => {
  const clock = fakeClock();
  try {
    const { store, asked, peak, capability } = await prewarmSeed();
    const lists = createLists({ capability, worker: store.worker });
    await lists.open();
    await lists.browse(1);
    lists.prewarm();
    await clock.step(400);
    assert.equal(asked.length, 50, '一轮最多 50 张');
    assert.equal(asked[0], 'P01', '按列表顺序从第一首开始');
    assert.equal(peak(), 1, '同时只允许一条取图在途（串行）');
    assert.equal(clock.log.filter(ms => ms === 350).length >= 49, true, '每取一张都排了一次 350ms 的间隔');
    await lists.close();
  } finally { clock.restore(); }
});

test('switching lists stops the old prewarm round at once and starts the new one', async () => {
  const clock = fakeClock();
  try {
    const { store, asked, capability } = await prewarmSeed();
    const lists = createLists({ capability, worker: store.worker });
    await lists.open();
    await lists.browse(1);
    lists.prewarm();
    await clock.step(4);
    const beforeSwitch = asked.length;
    assert.equal(beforeSwitch > 0 && beforeSwitch < 50, true, '先让它真的跑起来：' + beforeSwitch);
    // Q1/Q2 在列表 3（下标 2）；切过去就是换了一轮上下文。
    await lists.browse(2);
    lists.prewarm();
    await clock.step(20);
    assert.equal(asked.includes('P51') || asked.includes('P52'), false, '切列表后旧那一轮的尾巴不许再取');
    assert.deepEqual(asked.slice(beforeSwitch).sort(), ['Q1', 'Q2'], '新列表整轮重新开始');
    await lists.close();
  } finally { clock.restore(); }
});

// 合并时被抓到的缺陷：预热把本地/云盘条目也拿去取封面。
// 后果：白占每轮 50 个名额、白写 7 天负缓存、挤掉 2000 条上限里在线歌的位置。
const local = (hash, name = hash) => ({ source: 'local', id: hash, hash, name });
const cloud = (hash, name = hash) => ({ source: 'cloud', id: hash, hash, name });

test('prewarming skips songs that can never have a cover: local and cloud entries', async () => {
  const clock = fakeClock();
  try {
    const root = emptyRoot();
    const account = accountFor(root, '900000001');
    account.lists[1].items.push(local('LOCAL_A', '本地 A'), cloud('CLOUD_B', '云盘 B'), online('ONLINE_C'));
    root.imported = { done: true, accountId: '900000001' };
    root.active = { accountId: '900000001', generation: 1 };
    const store = await workerStore({ seed: root });
    const asked = [];
    const host = hostStub({ queue: hostSongs('A') });
    const capability = async (action, payload) => {
      if (action !== 'cover') return host.capability(action, payload);
      asked.push(payload.hash);
      return { ok: true, hash: payload.hash, kind: 'missing' };
    };
    const lists = createLists({ capability, worker: store.worker });
    await lists.open();
    await lists.browse(1);
    lists.prewarm();
    await clock.step(20);
    assert.deepEqual(asked, ['ONLINE_C'], '只有在线歌值得取封面，本地/云盘一条都不许问');
    const covers = store.data['moekoe-multi-playlist:covers'];
    assert.equal(covers?.LOCAL_A, undefined, '本地歌不许在缓存里留记录');
    assert.equal(covers?.CLOUD_B, undefined, '云盘歌不许在缓存里留记录');
    await lists.close();
  } finally { clock.restore(); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { bootBridge } from './bridge-harness.mjs';
import { createLists } from '../isolated-lists.mjs';

// Synthetic data in the verified 1.7.2 queue shape, NOT a capture of the user's
// recording of 青苹果乐园. No account, media URL, or network access is involved.
const apple = { id: 1, hash: '11111111111111111111111111111111', name: '青苹果乐园', author: '隔离样本歌手', img: 'https://img.example/apple/480.jpg' };
const control = { id: 2, hash: 'FC2FBAE20F74C10E3326E2F5DC823678', name: '伤心太平洋', author: '任贤齐', img: 'https://img.example/control/480.jpg' };
const workerSource = await readFile(new URL('../mv3-writable/worker.js', import.meta.url), 'utf8');

function storage(data = {}) {
  let listener;
  const id = 'metadata-isolated-test';
  vm.runInNewContext(workerSource, { chrome: {
    runtime: { id, onMessage: { addListener(fn) { listener = fn; } } },
    storage: { local: {
      get: async key => Object.hasOwn(data, key) ? { [key]: structuredClone(data[key]) } : {},
      set: async value => Object.assign(data, structuredClone(value))
    } }
  }, structuredClone, console });
  return {
    data,
    worker: message => new Promise(resolve => listener(message, { id }, resolve))
  };
}

async function play(lists, bridge, item) {
  const selected = await lists.choose(0, { source: 'online', id: item.hash, hash: item.hash, name: item.name });
  assert.equal(selected.ok, true, selected.error);
  assert.equal(selected.effect.item.hash, item.hash);
  const found = await lists.cover(item.hash, item.name, 'online');
  const result = await bridge.ask('play', {
    ...selected.effect.item,
    ...(found?.url ? { img: found.url } : {}),
    ...(found?.singer ? { author: found.singer } : {})
  });
  assert.equal(result.ok, true, result.error);
  // This is what the owning PlayerControl source renders, rather than a test
  // of whether our helper merely returned without throwing.
  assert.deepEqual(
    { author: bridge.player.currentSong.author, img: bridge.player.currentSong.img },
    { author: item.author, img: item.img },
    `${item.name}: 播放栏歌手和封面应与原生队列一致`
  );
}

async function adoptAndRestart(tracks, lookup) {
  const previous = { hash: 'PREVIOUS', name: '原来的歌' };
  const queue = [previous];
  const bridge = bootBridge({ queue, currentSong: previous, kugouapi: lookup });
  const store = storage();
  const lists = createLists({ worker: store.worker, capability: bridge.ask });
  assert.equal((await lists.open()).ok, true);
  // 1.7.2 的 addPlaylistToQueue 以批量条目的 cover/author 生成队列 img/author。
  queue.splice(0, queue.length, ...tracks.map(track => ({ ...track })));
  const { offer } = await lists.queueOffer();
  assert.equal(offer.count, tracks.length);
  assert.equal(store.data['moekoe-multi-playlist:covers'], undefined, '仅打开选取器不写缓存');
  const accepted = await lists.adoptQueue(0, offer.lease, offer.key);
  assert.equal(accepted.outcome.status, 'adopted');
  assert.equal(bridge.calls.length, 0, '承接不能触发播放');
  assert.equal(bridge.requests.length, 0, '承接只读原生元数据，不请求歌曲数据');
  assert.deepEqual(accepted.items.map(item => Object.keys(item).sort()), tracks.map(() => ['hash', 'id', 'name', 'source']));
  await play(lists, bridge, control); // Normal control: still in native queue.
  await lists.close();

  const otherQueue = [{ ...control }];
  const restarted = bootBridge({ queue: otherQueue, currentSong: control, kugouapi: lookup });
  const reopened = createLists({ worker: storage(store.data).worker, capability: restarted.ask });
  assert.equal((await reopened.open()).ok, true);
  return { reopened, restarted };
}

test('播放全部 → 列表 1 承接 → 原队列被替换后，点播仍保留原生歌手和封面', async () => {
  const { reopened, restarted } = await adoptAndRestart([apple, control], () => ({ status: 200, body: { status: 1, data: [{ info: { image: '' } }] } }));
  await play(reopened, restarted, apple);
  assert.equal(restarted.requests.length, 0, '已承接的完整元数据不需要再发网络请求');
  await reopened.close();
});

test('承接时只有原生歌手，重新点播按 hash 补查封面并保留原生歌手', async () => {
  const partial = { ...apple, img: './assets/images/ico.png' };
  const { reopened, restarted } = await adoptAndRestart([partial, control], () => ({
    status: 200,
    body: { status: 1, data: [{ singername: '查询接口的不同写法', info: { image: apple.img } }] }
  }));
  await play(reopened, restarted, apple);
  assert.deepEqual(restarted.requests.map(({ route }) => route), [`/privilege/lite?hash=${apple.hash}`]);
  await reopened.close();
});

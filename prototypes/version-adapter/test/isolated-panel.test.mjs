import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createLists } from '../isolated-lists.mjs';
import { LOCAL_FAILURES, describeSong } from '../adapter.mjs';
import { accountFor, emptyRoot } from '../list-store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WORKER = pathToFileURL(path.join(here, '..', 'mv3-writable', 'worker.js')).href;
const PANEL = await readFile(new URL('../mv3-writable/isolated.js', import.meta.url), 'utf8');

// 最小 DOM：只提供面板真正用到的节点能力，点击回调就是用户点击。
function node(tag) {
  const made = {
    tagName: tag, dataset: {}, textContent: '', value: '', children: [], removed: false,
    append(...kids) { made.children.push(...kids); },
    replaceChildren(...kids) { made.children = kids; },
    addEventListener(name, fn) { made['on' + name] = fn; },
    click() { return made.onclick?.({}); },
    remove() { made.removed = true; }
  };
  return made;
}
const all = root => { const hits = []; const walk = item => { if (!item.children) return; hits.push(item); item.children.forEach(walk); }; walk(root); return hits; };
const named = (root, text, tag) => all(root).filter(item => (!tag || item.tagName === tag) && String(item.textContent).includes(text));

// 真 Worker 当存储，假 MAIN 能力层当宿主：面板两端都是真的，只有宿主是桩。
async function panel({ id = 'moekoe-extension-id', seed, host, refuseSave = false, failPlay = null, holdSave = false } = {}) {
  const key = 'moekoe-multi-playlist:lists';
  const store = seed === undefined ? {} : { [key]: structuredClone(seed) };
  const listeners = [];
  const plays = [];
  const pauses = [];
  // 被扣住的写入应答（holdSave）：测试自己决定什么时候、以什么结果结算。
  const held = [];
  // 面板对 Worker 说的每一句话都记下来：用来区分「永久失败只问一次」和「一直在轮询」。
  const messages = [];
  const songs = (host?.queue ?? []).map(song => ({ ...song }));
  let now = host?.current ? { ...host.current } : null;
  globalThis.chrome = {
    runtime: {
      id,
      onMessage: { addListener: fn => listeners.push(fn) },
      // refuseSave 让真 Worker 的写入被存储层拒绝（配额/权限这类真实失败），用来观察面板怎么报。
      // holdSave 把写入应答扣在手里：模拟「保存很慢」，用来观察延迟保存与账号代次的先后（验收 5）。
      sendMessage: message => new Promise(resolve => {
        messages.push(message);
        const finish = result => resolve(refuseSave && message.action === 'save' && result?.ok === true ? { ok: false, error: '配额已满：拒绝写入' } : result);
        if (holdSave && message.action === 'save') { held.push({ message, finish }); return; }
        listeners[0](message, { id }, finish);
      })
    },
    storage: { local: {
      get: async name => (name in store ? { [name]: structuredClone(store[name]) } : {}),
      set: async value => { Object.assign(store, structuredClone(value)); }
    } }
  };
  await import(`${WORKER}?v=${Math.random()}`);

  const requests = [];
  const panelListeners = {};
  const box = node('aside');
  const window = {
    addEventListener: (name, fn) => { panelListeners[name] = fn; },
    removeEventListener: name => { delete panelListeners[name]; },
    postMessage: (message, origin) => requests.push({ message, origin })
  };
  const document = {
    querySelector: () => null,
    createElement: tag => (tag === 'aside' ? box : node(tag)),
    body: { append() {} }
  };
  vm.runInNewContext(PANEL, {
    window, document, location: { hostname: '127.0.0.1', pathname: '/fixture/', origin: 'http://127.0.0.1' },
    chrome: globalThis.chrome, crypto: { randomUUID: () => String(requests.length + 1) },
    setTimeout: () => 0, clearTimeout: () => {}, __moekoeLists: { createLists }
  });

  // MAIN 能力层只回答 snapshot/play/pause，并把真实播放记录下来。
  // `current` 与真实能力层一样是 describeSong 出的来源描述（source/id/hash/name），不是宿主原对象；
  // 来源判定直接用被测代码本身，桩里不另写一份，否则本地/云盘的来源就测不出来了。
  const described = song => !song ? null : song.source ? { ...song } : describeSong(song);
  const answer = () => {
    while (requests.length) {
      const { message } = requests.shift();
      const result = message.action === 'snapshot'
        // 退出登录后宿主自己也这么回：snapshot 明确说未登录；pause 仍然照常执行并记录。
        ? (host?.signedOut
          ? { ok: false, kind: 'signed-out', error: '未登录' }
          : { ok: true, accountId: host?.accountId ?? '900000001', queue: songs.map(song => ({ ...song })), current: described(now), playing: Boolean(now) })
        : message.action === 'play'
          ? (failPlay
            ? { ok: false, ...failPlay }
            : (plays.push({ ...message.payload }), now = { ...message.payload }, { ok: true, accountId: host?.accountId ?? '900000001', queue: songs.map(song => ({ ...song })), current: described(now), playing: true }))
          : message.action === 'pause'
            ? (pauses.push(true), now = null, { ok: true, accountId: host?.accountId ?? '900000001', queue: songs.map(song => ({ ...song })), current: null, playing: false })
            : { ok: false, error: 'unsupported action' };
      panelListeners.message({ source: window, origin: 'http://127.0.0.1', data: { channel: 'moekoe-capability-response', id: message.id, result } });
    }
  };
  const flush = async () => { for (let i = 0; i < 12; i += 1) { answer(); await new Promise(resolve => setImmediate(resolve)); } };
  await flush();
  return {
    box, plays, pauses, flush, requests, messages, doc: () => store[key], refuseSave, host, held,
    // 结算最早一次被扣住的写入；返回它的消息，方便测试断言「扣住的是哪一次」。
    release: (result = { ok: true }) => { const item = held.shift(); if (!item) return null; item.finish(result); return item.message; }
  };
}

const online = (hash, name = hash) => ({ source: 'online', id: hash, hash, name });
const local = (hash, name = hash) => ({ source: 'local', id: hash, hash, name });
const cloud = (hash, name = hash) => ({ source: 'cloud', id: hash, hash, name });
const view = box => { try { return JSON.parse(box.dataset.view); } catch { return null; } };

test('the panel lists five lists and shows the imported queue of the browsed one', async () => {
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }], current: { hash: 'A', name: 'A' } } });
  const ready = JSON.parse(ui.box.dataset.ready);
  assert.deepEqual(ready.lists.map(list => list.count), [2, 0, 0, 0, 0]);
  assert.equal(ready.imported.count, 2);
  assert.equal(named(ui.box, '已把当前队列导入列表 1：2 首').length > 0, true, '首次导入要说明');
  assert.deepEqual(ui.plays, [], '首次导入不得打断播放');
});

test('clicking a list name browses it without starting a song or changing the current list', async () => {
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  const [third] = named(ui.box, '列表 3');
  await third.click(); await ui.flush();
  const painted = view(ui.box);
  assert.equal(painted.browsing, 2);
  assert.equal(painted.current, 0);
  assert.equal(painted.effect, null);
  assert.deepEqual(ui.plays, []);
});

test('clicking a song in the browsed list makes it current and actually starts that song', async () => {
  // 既有账号：列表 2 里有一首歌，当前列表 0。
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online('Z'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  const [second] = named(ui.box, '列表 2');
  await second.click(); await ui.flush();
  const [song] = named(ui.box, 'Z', 'button');
  await song.click(); await ui.flush();
  const painted = view(ui.box);
  assert.equal(painted.current, 1, '点歌才把该列表设为当前列表');
  assert.equal(painted.browsing, 1);
  assert.deepEqual(ui.plays, [{ source: 'online', id: 'Z', hash: 'Z', name: 'Z' }], '点歌要真的开播这一首');
  assert.deepEqual(painted.effect, { kind: 'play', hash: 'Z' });
  assert.equal(ui.doc().accounts['900000001'].current, 1);
});

test('a save the worker refuses is shown on the panel', async () => {
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }] } });
  const input = all(ui.box).find(item => item.tagName === 'input');
  input.value = '通勤';
  // 让 Worker 之后只回代次过期：模拟账号切换后旧菜单上下文的写入。
  globalThis.chrome.runtime.sendMessage = message => Promise.resolve(message.action === 'save'
    ? { ok: false, error: '代次已过期：拒绝写入' }
    : { ok: true, accountId: '900000001', account: null, lists: null });
  const [rename] = named(ui.box, '重命名当前浏览的列表');
  await rename.click(); await ui.flush();
  assert.equal(named(ui.box, '保存失败：代次已过期：拒绝写入').length > 0, true, '保存失败必须显示');
  assert.equal(view(ui.box).save, '代次已过期：拒绝写入');
});

// 存储里的数据读不懂（损坏/版本未知）时，「等登录」的轮询会永远转下去：
// 面板既不说原因，也不停下，用户只会以为列表是空的。必须停下来并说明原因（验收 11）。
test('damaged stored data stops the panel with a reason instead of waiting for a login forever', async () => {
  const corrupt = {
    version: 1,
    imported: { done: false, accountId: null },
    active: { accountId: null, generation: 0 },
    accounts: { '900000001': { current: 9 } }
  };
  const ui = await panel({ seed: corrupt, host: { queue: [{ hash: 'A', name: 'A' }] } });
  await ui.flush();
  const ready = JSON.parse(ui.box.dataset.ready);
  assert.equal(ready.ok, false);
  assert.equal(ready.kind, 'corrupt');
  assert.match(ready.error, /损坏/);
  assert.equal(ui.box.dataset.waiting, undefined, '永久失败不许还停在等待登录');
  assert.equal(ui.box.dataset.failed, 'corrupt');
  assert.equal(listRows(ui.box).length, 0, '不许画出五个空列表冒充「没有歌」');
  assert.equal(songRows(ui.box).length, 0);
  assert.equal(named(ui.box, '列表读取失败：已存数据损坏：拒绝写入').length, 1, '原因必须写在面板上');
  assert.ok(ui.messages.filter(message => message.action === 'open').length <= 2, '永久失败不许继续轮询（首次登录最多两次：快照一次、adapter 切账号一次）');
  assert.deepEqual(ui.doc(), corrupt, '读不懂的数据不许被覆盖');
});

test('an unknown stored format also stops the panel and keeps the file untouched', async () => {
  const future = { version: 99, imported: { done: false, accountId: null }, active: { accountId: null, generation: 0 }, accounts: {} };
  const ui = await panel({ seed: future, host: { queue: [{ hash: 'A', name: 'A' }] } });
  await ui.flush();
  const ready = JSON.parse(ui.box.dataset.ready);
  assert.equal(ready.ok, false);
  assert.equal(ready.kind, 'unknown-version');
  assert.equal(ui.box.dataset.failed, 'unknown-version');
  assert.ok(ui.messages.filter(message => message.action === 'open').length <= 2, '版本未知也不许继续轮询');
  assert.deepEqual(ui.doc(), future);
});

// 列表行、歌曲行都靠位置取：box.append(label, hint, rows, songs, …) 的顺序就是面板结构。
const listRows = box => box.children[2].children;
const songRows = box => box.children[3].children;const exact = (root, text, tag) => all(root).filter(item => (!tag || item.tagName === tag) && item.textContent === text);

test('dragging a song in the panel saves the new order and never touches playback', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online('X'), online('Y'), online('Z'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  const [second] = named(ui.box, '列表 2');
  await second.click(); await ui.flush();
  const rows = songRows(ui.box);
  assert.equal(rows.length, 3);
  // 拖动第 1 首到第 3 首的位置：dragstart 记来源，drop 交给会话（不碰播放）。
  rows[0].children[0].ondragstart({});
  rows[2].children[0].ondrop({ preventDefault() {} });
  await ui.flush();
  assert.deepEqual(ui.doc().accounts['900000001'].lists[1].items.map(item => item.id), ['Y', 'Z', 'X']);
  assert.deepEqual(songRows(ui.box).map(row => row.children[0].textContent), ['• Y', '• Z', '• X']);
  assert.deepEqual(ui.plays, [], '拖动排序不能开播');
  assert.deepEqual(ui.pauses, [], '拖动排序不能暂停');
});

test('the playing entry has no per-song delete, and removing another entry keeps the music playing', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A'), online('B'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  const rows = songRows(ui.box);
  assert.equal(rows.length, 2);
  // 正在播放的那一条：只有标记，没有单曲删除按钮（规格 17）。
  assert.equal(named(rows[0], '（正在播放）').length, 1);
  assert.equal(exact(rows[0], '移除', 'button').length, 0, '当前播放条目不能有删除按钮');
  assert.equal(named(rows[0], '正在播放', 'span').length, 1);
  assert.equal(exact(rows[1], '移除', 'button').length, 1);
  await exact(rows[1], '移除', 'button')[0].click();
  await ui.flush();
  assert.deepEqual(ui.doc().accounts['900000001'].lists[0].items.map(item => item.id), ['A']);
  assert.deepEqual(ui.pauses, [], '移除其他条目不能打断当前播放');
  assert.deepEqual(ui.plays, [], '移除条目不播放任何东西');
  assert.equal(view(ui.box).playing, true, '当前曲还在放');
});

test('clearing the current list takes two clicks, stops playback and leaves the mode alone', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A'), online('B'));
  account.records[0] = online('A');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  const mode = '3';
  const [clear] = exact(listRows(ui.box)[0], '清空', 'button');
  await clear.click(); await ui.flush();
  // 第一下只是把按钮变成确认，数据一点没动，音乐也没停。
  assert.equal(exact(listRows(ui.box)[0], '确认清空', 'button').length, 1);
  assert.deepEqual(ui.doc().accounts['900000001'].lists[0].items.map(item => item.id), ['A', 'B']);
  assert.deepEqual(ui.pauses, []);
  await exact(listRows(ui.box)[0], '确认清空', 'button')[0].click();
  await ui.flush();
  assert.deepEqual(ui.doc().accounts['900000001'].lists[0].items, []);
  assert.equal(ui.doc().accounts['900000001'].records[0], null);
  assert.deepEqual(ui.pauses, [true], '清空当前列表必须先让宿主停下');
  assert.equal(ui.doc().mode, undefined, '清空不得往存档里塞播放模式');
  assert.equal(mode, '3');
});

test('clearing another list leaves the current music untouched', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A'));
  account.records[0] = online('A');
  account.lists[2].items.push(online('C'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  await exact(listRows(ui.box)[2], '清空', 'button')[0].click(); await ui.flush();
  await exact(listRows(ui.box)[2], '确认清空', 'button')[0].click(); await ui.flush();
  assert.deepEqual(ui.doc().accounts['900000001'].lists[2].items, []);
  assert.deepEqual(ui.doc().accounts['900000001'].lists[0].items.map(item => item.id), ['A']);
  assert.equal(ui.doc().accounts['900000001'].records[0].id, 'A');
  assert.deepEqual(ui.pauses, [], '清空其他列表不影响当前音乐');
  assert.equal(view(ui.box).playing, true);
});

// ---- 本票（#5）：队列里的本地与云盘条目 ----

test('a local entry is played through the local source, never through the online one', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(local('LOCAL_A', '本地 A'));
  account.records[1] = local('LOCAL_A', '本地 A');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  const [listTwo] = named(ui.box, '列表 2', 'button');
  await listTwo.click(); await ui.flush();
  await named(songRows(ui.box)[0], '• 本地 A', 'button')[0].click(); await ui.flush();
  // 交给能力层的是来源描述，source 必须是 local：能力层据此选宿主入口，不靠歌名猜。
  assert.deepEqual(ui.plays, [{ source: 'local', id: 'LOCAL_A', hash: 'LOCAL_A', name: '本地 A' }]);
  assert.deepEqual(view(ui.box).effect, { kind: 'play', hash: 'LOCAL_A' });
  assert.equal(view(ui.box).current, 1, '点歌才把该列表设为当前列表');
});

test('a cloud entry is played through the cloud source and stays distinct from the same online hash', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(cloud('X', 'X 云盘'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  // 宿主队列里同 hash 的在线歌还在，点云盘条目也不许落到在线来源上。
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'X', name: 'X online' }], current: { hash: 'X', name: 'X online' } } });
  const [listTwo] = named(ui.box, '列表 2', 'button');
  await listTwo.click(); await ui.flush();
  await named(songRows(ui.box)[0], '• X 云盘', 'button')[0].click(); await ui.flush();
  assert.deepEqual(ui.plays, [{ source: 'cloud', id: 'X', hash: 'X', name: 'X 云盘' }]);
  assert.deepEqual(view(ui.box).effect, { kind: 'play', hash: 'X' });
});

test('a local entry whose file is gone keeps its place and the panel says why it did not play', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(local('LOCAL_MISSING', '丢了的本地歌'), online('B', 'B'));
  // 这一条已经有播放记录：失败后它必须逐字节不变（写入一首没播成的歌会把这里换掉）。
  account.records[1] = online('B', 'B');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({
    seed: root,
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } },
    // 能力层真的这么回 ok:false：预检没过就不会碰宿主（见 capability-bridge.txt 的 local 分支）。
    failPlay: { kind: 'no-record', error: '本地文件记录已不存在：宿主找不到这首歌的文件，请从本地音乐重新加入队列' }
  });
  const [listTwo] = named(ui.box, '列表 2', 'button');
  await listTwo.click(); await ui.flush();
  const recordsBefore = JSON.stringify(ui.doc().accounts['900000001'].records);
  const itemsBefore = JSON.stringify(ui.doc().accounts['900000001'].lists[1].items);
  await named(songRows(ui.box)[0], '• 丢了的本地歌', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  assert.equal(painted.effect.kind, 'failed');
  assert.equal(painted.effect.error.includes('本地文件记录已不存在'), true, '失败原因要原样带给用户');
  assert.equal(painted.hint.startsWith('播放失败：'), true, '面板要把原因显示出来');
  assert.deepEqual(ui.plays, [], '预检没过就一个宿主调用都不发');
  // 条目必须原地保留，不能因为播放失败被删掉。
  assert.deepEqual(ui.doc().accounts['900000001'].lists[1].items.map(item => item.id), ['LOCAL_MISSING', 'B']);
  assert.equal(JSON.stringify(ui.doc().accounts['900000001'].lists[1].items), itemsBefore, '失败不得改动条目内容或顺序');
  // 真 ok:false 路径：记录一个字节都不许变（仍是 B，不会被换成没播成的那首）。
  assert.equal(JSON.stringify(ui.doc().accounts['900000001'].records), recordsBefore, '失败不得写记录');
  assert.equal(ui.doc().accounts['900000001'].records[1].id, 'B', '原记录仍在');
  assert.equal(view(ui.box).playing, true, '当前音乐没有被这次失败打断（桩里没收到 pause）');
  assert.deepEqual(ui.pauses, []);
});

// ---- 本票（#6）：三种失败来源 ----
// 三种来源的失败形状不一样：在线/云盘是宿主自己抛错（能力层 catch 后只有 error、没有 kind），
// 本地是插件预检拦下（有 kind、有固定文案）。三者的后果必须完全一样：
// 条目原地保留、来源身份不变、记录不被污染、当前列表不被提交、原来在放的歌不被打断。
async function failureKeepsEverything({ item, failPlay, expectedReason, expectedError }) {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(item, online('B', 'B'));
  // 这一条已经有播放记录：失败后它必须逐字节不变。
  account.records[1] = online('B', 'B');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({
    seed: root,
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } },
    failPlay
  });
  const [listTwo] = named(ui.box, '列表 2', 'button');
  await listTwo.click(); await ui.flush();
  const doc = () => ui.doc().accounts['900000001'];
  const before = { items: JSON.stringify(doc().lists[1].items), records: JSON.stringify(doc().records), current: doc().current };
  await named(songRows(ui.box)[0], '• ' + item.name, 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  assert.equal(painted.effect.kind, 'failed');
  assert.equal(painted.effect.reason, expectedReason, '失败种类要如实上报（宿主抛错就没有 kind）');
  assert.equal(painted.effect.error, expectedError, '失败原因原样带给用户');
  assert.equal(named(ui.box, '播放失败：' + expectedError).length > 0, true, '面板必须显示原因（验收 8）');
  assert.equal(JSON.stringify(doc().lists[1].items), before.items, '失败不得删条目、不得改顺序（验收 7）');
  assert.deepEqual(doc().lists[1].items[0], item, '条目的来源身份逐字段不变（验收 7）');
  assert.equal(JSON.stringify(doc().records), before.records, '失败不得写播放记录（验收 8）');
  assert.equal(doc().records[1].id, 'B', '原记录仍在');
  assert.equal(doc().current, before.current, '失败的播放不提交当前列表变更（验收 8）');
  assert.equal(painted.current, before.current, '界面上也不能显示成已经切过去了');
  assert.equal(painted.playing, true, '尽量保留原来的播放（验收 8）');
  assert.deepEqual(ui.pauses, [], '失败不打断当前音乐');
  assert.deepEqual(ui.plays, [], '失败不算一次开播');
  return ui;
}

test('an online entry whose request fails keeps its place, its record and the current list', async () => {
  // 断网/接口错误：宿主自己抛错，能力层只回 error 文本，没有 kind —— 这是能力的真实形状。
  await failureKeepsEverything({
    item: online('ONLINE_OFFLINE', '断网的在线歌'),
    failPlay: { error: '在线接口不可用：宿主请求失败（net::ERR_INTERNET_DISCONNECTED）' },
    expectedReason: null,
    expectedError: '在线接口不可用：宿主请求失败（net::ERR_INTERNET_DISCONNECTED）'
  });
});

test('a local entry whose folder permission was revoked keeps its place and names the permission', async () => {
  // 权限失效：插件预检拦下（localPlayGuard 的 no-permission 分支），一个宿主调用都不发。
  const ui = await failureKeepsEverything({
    item: local('LOCAL_DENIED', '没权限的本地歌'),
    failPlay: { kind: 'no-permission', error: LOCAL_FAILURES['no-permission'] },
    expectedReason: 'no-permission',
    expectedError: LOCAL_FAILURES['no-permission']
  });
  assert.deepEqual(ui.plays, [], '预检没过就不该碰宿主');
});

test('a cloud entry that cannot be resolved after login expiry keeps its place and its source', async () => {
  await failureKeepsEverything({
    item: cloud('CLOUD_EXPIRED', '云盘失效的歌'),
    failPlay: { error: '云盘解析失败：登录状态已失效，请重新登录' },
    expectedReason: null,
    expectedError: '云盘解析失败：登录状态已失效，请重新登录'
  });
});

// ---- 本票（#6）：账号代次与失败归属 ----

test('a save failure of the old account is not reported on the new account', async () => {
  // 存储层拒绝写入（配额/权限这类真实失败）：旧账号的失败消息不能跟着账号一起搬到新账号上。
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }], accountId: '900000001' }, refuseSave: true });
  const [third] = named(ui.box, '列表 3', 'button');
  await third.click(); await ui.flush();
  assert.equal(view(ui.box).save, '配额已满：拒绝写入', '保存失败必须显式显示（验收 11）');
  ui.host.accountId = '900000002';
  await named(ui.box, '刷新', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  assert.equal(painted.accountId, '900000002');
  assert.equal(painted.save, null, '旧账号的保存失败不得显示在新账号上（验收 5）');
});

test('a save that is still in flight when the account switches never lands on the new account', async () => {
  // 延迟保存：写入应答被扣住不放，此时账号已经切走（验收 5「延迟保存受账号代次约束」）。
  const ui = await panel({
    seed: seeded(),
    host: { queue: [{ hash: 'A', name: 'A' }], accountId: '900000001', current: { hash: 'A', name: 'A' } },
    holdSave: true
  });
  // 先把启用时的写入放行（挂载本身要等它），再让「改名」这一次留在途。
  while (ui.held.length) { ui.release({ ok: true }); await ui.flush(); }
  const [third] = named(ui.box, '列表 3', 'button');
  await third.click(); await ui.flush();
  assert.equal(ui.held.length, 1, '这次改动应该有一次保存在途');
  ui.host.accountId = '900000002';
  await named(ui.box, '刷新', 'button')[0].click(); await ui.flush();
  // 保存在途时不许越过它去加载新账号：写入是串行的，切换排在它后面（这次刷新还没结算）。
  assert.equal(ui.held.length, 1, '切换账号不得越过在途的写入');
  const heldMessage = ui.release({ ok: false, error: '配额已满：拒绝写入' });
  assert.equal(heldMessage.accountId, '900000001', '扣住的必须是旧账号的写入');
  await ui.flush();
  await ui.flush();
  // 新账号自己的写入（第一次启用会导入宿主队列）也要放行，否则面板会停在等它。
  while (ui.held.length) { ui.release({ ok: true }); await ui.flush(); }
  await named(ui.box, '刷新', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  // 旧账号的失败只归旧账号；新账号不许继承这条错误（验收 5/11）。
  assert.equal(painted.accountId, '900000002');
  assert.equal(painted.save, null, '延迟结算的旧账号失败不得显示在新账号上');
  assert.equal(ui.doc().accounts['900000001'].browsing, 0, '被拒的写入确实没有落盘：不虚报已保存（验收 11）');
  assert.equal(ui.doc().accounts['900000002'].browsing, 0);
  assert.deepEqual(ui.plays, [], '切换与失败都不得开始播放');
});

const seeded = () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A', 'A'));
  account.lists[1].items.push(online('B', 'B'), online('C', 'C'));
  account.records[1] = online('B', 'B');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  return root;
};

test('switching accounts saves the old account, pauses the host and gives the new account five empty lists', async () => {
  const ui = await panel({ seed: seeded(), host: { queue: [{ hash: 'A', name: 'A' }], accountId: '900000001', current: { hash: 'A', name: 'A' } } });
  // 切走之前改一次：浏览列表 3。这次改动必须先落进旧账号，不能随代次一起丢掉。
  const [third] = named(ui.box, '列表 3', 'button');
  await third.click(); await ui.flush();
  ui.host.accountId = '900000002';
  await named(ui.box, '刷新', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  // ① 旧账号最后一次改动已持久化
  assert.equal(ui.doc().accounts['900000001'].browsing, 2, '切走前的浏览位置要留在旧账号里');
  assert.deepEqual(ui.doc().accounts['900000001'].lists[1].items.map(item => item.id), ['B', 'C'], '旧账号的条目一首都不许丢');
  // ② 宿主收到暂停（且只在这一刻收到）
  assert.deepEqual(ui.pauses, [true], '切换账号要暂停宿主播放');
  // ③ 新账号拿到的是空的五列表
  assert.equal(painted.accountId, '900000002');
  assert.deepEqual(painted.lists.map(list => list.count), [0, 0, 0, 0, 0], '新账号不继承旧账号的列表');
  assert.deepEqual(painted.lists.map(list => list.name), ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5']);
  // ④ 登录/切换本身不产生播放
  assert.deepEqual(ui.plays, [], '切换账号后插件不得自动开始播放');
});

test('a refresh without an account change never pauses playback', async () => {
  const ui = await panel({ seed: seeded(), host: { queue: [{ hash: 'A', name: 'A' }], accountId: '900000001', current: { hash: 'A', name: 'A' } } });
  await named(ui.box, '刷新', 'button')[0].click(); await ui.flush();
  await named(ui.box, '列表 2', 'button')[0].click(); await ui.flush();
  assert.deepEqual(ui.pauses, [], '账号没变就不许暂停');
  assert.deepEqual(ui.plays, []);
});

test('signing out pauses playback once and never creates a visitor list set', async () => {
  const ui = await panel({ seed: seeded(), host: { queue: [{ hash: 'A', name: 'A' }], accountId: '900000001', current: { hash: 'A', name: 'A' } } });
  const stored = JSON.stringify(ui.doc());
  ui.host.signedOut = true;
  await named(ui.box, '刷新', 'button')[0].click(); await ui.flush();
  assert.deepEqual(ui.pauses, [true], '退出登录要暂停宿主播放');
  assert.equal(JSON.stringify(ui.doc()), stored, '未登录不得写存储、不得建访客列表集');
  assert.deepEqual(Object.keys(ui.doc().accounts), ['900000001'], '只保留真正登录过的账号');
  assert.equal(view(ui.box).ok, false);
  assert.equal(view(ui.box).error, '未登录');
  assert.deepEqual(ui.plays, []);
});

// ---- 本票（#6）：同一页面里的重复注入 ----

// 同一隔离世界上下文里把 content script 跑两遍：模拟插件重载、宿主重复注入。
// 这里只有真 Worker 与假 DOM，不拿普通网页当「真实扩展生命周期已通过」（见证据文档 §6）。
async function injectTwice({ seed, signedOut = false } = {}) {
  const key = 'moekoe-multi-playlist:lists';
  const store = seed === undefined ? {} : { [key]: structuredClone(seed) };
  const workerListeners = [];
  globalThis.chrome = {
    runtime: {
      id: 'moekoe-extension-id',
      onMessage: { addListener: fn => workerListeners.push(fn) },
      sendMessage: message => new Promise(resolve => { workerListeners[0](message, { id: 'moekoe-extension-id' }, resolve); })
    },
    storage: { local: {
      get: async name => (name in store ? { [name]: structuredClone(store[name]) } : {}),
      set: async value => { Object.assign(store, structuredClone(value)); }
    } }
  };
  await import(`${WORKER}?v=${Math.random()}`);

  const requests = [];
  const messageListeners = [];
  const body = { children: [], append(item) { body.children.push(item); } };
  const document = {
    querySelector: selector => (selector === '[data-moekoe-writable]'
      ? body.children.find(item => 'moekoeWritable' in item.dataset) ?? null
      : null),
    querySelectorAll: () => [],
    createElement: tag => node(tag),
    body,
    documentElement: node('html')
  };
  const window = {
    addEventListener: (name, fn) => { if (name === 'message') messageListeners.push(fn); },
    removeEventListener: (name, fn) => { const at = messageListeners.indexOf(fn); if (at >= 0) messageListeners.splice(at, 1); },
    postMessage: message => requests.push(message)
  };
  let observers = 0;
  let observing = 0;
  class MutationObserver { constructor() { observers += 1; } observe() { observing += 1; } disconnect() {} }
  const context = vm.createContext({
    window, document, MutationObserver,
    location: { hostname: '127.0.0.1', pathname: '/fixture/', origin: 'http://127.0.0.1' },
    chrome: globalThis.chrome, crypto: { randomUUID: () => String(requests.length + 1) },
    setTimeout: () => 0, clearTimeout: () => {}, __moekoeLists: { createLists }
  });
  const flush = async () => {
    for (let i = 0; i < 12; i += 1) {
      while (requests.length) {
        const message = requests.shift();
        const result = message.action === 'snapshot'
          ? (signedOut
            ? { ok: false, kind: 'signed-out', error: '未登录' }
            : { ok: true, accountId: '900000001', queue: [{ hash: 'A', name: 'A' }], current: null, playing: false })
          : { ok: true, accountId: '900000001', queue: [{ hash: 'A', name: 'A' }], current: null, playing: false };
        for (const fn of [...messageListeners]) fn({ source: window, origin: 'http://127.0.0.1', data: { channel: 'moekoe-capability-response', id: message.id, result } });
      }
      await new Promise(resolve => setImmediate(resolve));
    }
  };
  vm.runInContext(PANEL, context);
  await flush();
  vm.runInContext(PANEL, context);
  await flush();
  return { body, messageListeners, observers, observing, store };
}

test('injecting the content script twice into one page leaves exactly one panel, one message listener and one observer', async () => {
  const page = await injectTwice();
  assert.equal(page.body.children.length, 1, '同一页面只允许一个面板');
  assert.equal(page.messageListeners.length, 1, '只允许一份 message 监听');
  assert.equal(page.observers, 1, '只允许一个 MutationObserver');
  assert.equal(page.observing, 1, '只允许 observe 一次');
});

test('a second injection that arrives while the first is still waiting for sign-in adds nothing', async () => {
  const page = await injectTwice({ signedOut: true });
  assert.equal(page.body.children.length, 0, '未登录时页面上不该出现面板');
  assert.equal(page.messageListeners.length, 1, '等待登录期间也不许叠第二份监听');
  assert.equal(page.observers, 1, '观察器只能由那一份注入创建一次');
  assert.equal(page.observing, 0, '还没挂载就不该开始观察');
});

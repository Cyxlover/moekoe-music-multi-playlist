// #19（7j）：钉住 #18（7i）播放确认里三条「宁可判失败」的防御分支。
//
// 7i 把「宿主答应了」与「真的出声了」分开：确认阶段要求快照报告 playing === true，**且**播放位置
// （能力层从宿主持久化的 audio.currentTime 只读取得）在两次采样之间严格推进、跨度 ≥600ms；位置读不
// 出来就不算证据。三处防御都在 prototypes/version-adapter/mv3-writable/isolated.js 的 confirmStarted
// 里，逐条对应本文件的三条用例：
//
//   1. `at = typeof snapshot.position === 'number' && isFinite(...) ? snapshot.position : null`
//      → 读不到位置（缺字段 / null / NaN）必须判失败，不许当成 0（当成 0 就等于「位置有了」）。
//   2. `PLAY_CONFIRM_SPAN_MS = 600`
//      → 跨度不到 600ms 的一次小推进不算开播，不许在 600ms 之前放行。
//   3. `if (base === null || at < base.at) { base = { at, waited }; continue; }`
//      → 位置回退（换歌归零、用户拖动进度条、宿主 seek）必须**重取基准**，不许拿回退前的位置当基准。
//
// 这三条都不改产品代码，只在仓库外副本上做变异验证能否变红（见 #19 报告的变异 diff）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createLists } from '../isolated-lists.mjs';
import { describeSong } from '../adapter.mjs';
import { accountFor, emptyRoot } from '../list-store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WORKER = pathToFileURL(path.join(here, '..', 'mv3-writable', 'worker.js')).href;
const PANEL = await readFile(new URL('../mv3-writable/isolated.js', import.meta.url), 'utf8');

// 最小 DOM：与 isolated-panel.test.mjs 的夹具同形（只提供面板真正用到的节点能力，点击回调就是用户点击）。
function node(tag) {
  const made = {
    tagName: tag, dataset: {}, textContent: '', value: '', children: [], removed: false,
    attributes: {}, hidden: false, disabled: false, type: '',
    append(...kids) { made.children.push(...kids); },
    replaceChildren(...kids) { made.children = kids; },
    addEventListener(name, fn) { made['on' + name] = fn; },
    setAttribute(name, value) { made.attributes[name] = String(value); },
    getAttribute(name) { return name in made.attributes ? made.attributes[name] : null; },
    removeAttribute(name) { delete made.attributes[name]; },
    click() { return made.onclick?.({}); },
    remove() { made.removed = true; }
  };
  return made;
}
const all = root => { const hits = []; const walk = item => { if (!item.children) return; hits.push(item); item.children.forEach(walk); }; walk(root); return hits; };
const named = (root, text, tag) => all(root).filter(item => (!tag || item.tagName === tag) && String(item.textContent).includes(text));
const songRows = box => box.children[3].children;

// 真 Worker 当存储，假 MAIN 能力层当宿主；面板两端都是真的，只有宿主是桩。
// 与 isolated-panel.test.mjs 的 stallPlay 夹具同一个形状（current 已改、playing 报 true），只是把
// 「播放位置」交给测试编排：
//   positions —— 播放调用被宿主接受之后，确认窗口里每一次快照依次取一个值；用完后一直返回最后一个值
//   （= 位置停住）。'missing' 表示这次快照**根本不带** position 字段，null 表示字段在但读不出来。
//   播放前的快照一律报 0（宿主还没开始这首歌），因此不消耗 positions。
async function panel({ id = 'moekoe-extension-id', seed, host, positions = [0] } = {}) {
  const key = 'moekoe-multi-playlist:lists';
  const store = seed === undefined ? {} : { [key]: structuredClone(seed) };
  const listeners = [];
  const plays = [];
  const pauses = [];
  const messages = [];
  const songs = (host?.queue ?? []).map(song => ({ ...song }));
  let now = host?.current ? { ...host.current } : null;
  let playingNow = Boolean(now);
  // 确认窗口开始前，宿主对这首歌报的位置就是 0；开始之后由 positions 决定。
  let confirming = false;
  let planIndex = 0;
  let snapshotsInConfirm = 0;
  const positionNow = () => {
    if (!confirming) return 0;
    snapshotsInConfirm += 1;
    const value = positions[Math.min(planIndex, positions.length - 1)];
    planIndex += 1;
    return value;
  };
  globalThis.chrome = {
    runtime: {
      id,
      onMessage: { addListener: fn => listeners.push(fn) },
      sendMessage: message => new Promise(resolve => {
        messages.push(message);
        listeners[0](message, { id }, resolve);
      })
    },
    storage: { local: {
      get: async name => (name in store ? { [name]: structuredClone(store[name]) } : {}),
      set: async value => { Object.assign(store, structuredClone(value)); }
    } }
  };
  await import(`${WORKER}?v=${Math.random()}`);

  // 可推进的假时钟：flush() 每轮把已经排队的**短**延时回调跑掉，被测代码才能走完整个确认窗口。
  // 桥自己的 5s 超时（正好 5000ms）不许被推进，否则会把在途请求 reject 成假失败。
  const timers = new Map();
  let timerId = 0;
  const BRIDGE_TIMEOUT_MS = 5000;
  const runTimers = () => {
    const due = [...timers.entries()].filter(([, item]) => item.ms < BRIDGE_TIMEOUT_MS);
    for (const [id, item] of due) { timers.delete(id); item.fn(); }
  };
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
  let observed = null;
  class MutationObserver { constructor(fn) { observed = fn; } observe() {} disconnect() {} }
  vm.runInNewContext(PANEL, {
    window, document, MutationObserver,
    location: { hostname: '127.0.0.1', pathname: '/fixture/', origin: 'http://127.0.0.1' },
    chrome: globalThis.chrome, crypto: { randomUUID: () => String(requests.length + 1) },
    setTimeout: (fn, ms = 0) => { timerId += 1; timers.set(timerId, { fn, ms }); return timerId; },
    clearTimeout: id => { timers.delete(id); }, __moekoeLists: { createLists }
  });

  const described = song => !song ? null : song.source ? { ...song } : describeSong(song);
  const describedQueue = () => songs.map(song => described(song));
  // 快照的形状与真 capability-main.js 一样：队列与 current 都是来源描述；position 可以缺、可以是 null。
  const snapshot = () => {
    const at = positionNow();
    const result = { ok: true, accountId: host?.accountId ?? '900000001', queue: describedQueue(), current: described(now), playing: playingNow };
    if (at !== 'missing') result.position = at;
    return result;
  };
  const answer = () => {
    while (requests.length) {
      const { message } = requests.shift();
      const result = message.action === 'snapshot'
        ? snapshot()
        : message.action === 'play'
          // 宿主收下了调用，把 current 改成了目标歌、playing 也报 true —— 之后会不会真的出声，
          // 由 positions 决定。这正是 #18 要拦下的形状：光看这两项根本不算证据。
          ? (plays.push({ ...message.payload }), now = { ...message.payload }, playingNow = true, confirming = true, planIndex = 0,
            { ok: true, accountId: host?.accountId ?? '900000001', queue: describedQueue(), current: described(now), playing: true })
          : message.action === 'activate-list-queue'
            ? (songs.splice(0, songs.length, ...message.payload.items), { ok: true, queue: describedQueue() })
          : message.action === 'pause'
            ? (pauses.push(true), now = null, playingNow = false, confirming = false, { ok: true, accountId: host?.accountId ?? '900000001', queue: describedQueue(), current: null, playing: false })
            : { ok: false, error: 'unsupported action' };
      panelListeners.message({ source: window, origin: 'http://127.0.0.1', data: { channel: 'moekoe-capability-response', id: message.id, result } });
    }
  };
  const flush = async () => {
    for (let i = 0; i < 80; i += 1) {
      answer();
      await new Promise(resolve => setImmediate(resolve));
      runTimers();
    }
    answer();
  };
  await flush();
  return {
    box, plays, pauses, flush, requests, messages, doc: () => store[key], songs,
    // 确认窗口里一共采样了几次：用来断言「没在 600ms 跨度之前就结束」。
    confirmSamples: () => snapshotsInConfirm,
    async tick() { if (observed) observed([]); await flush(); }
  };
}

const online = (hash, name = hash) => ({ source: 'online', id: hash, hash, name });
const view = box => { try { return JSON.parse(box.dataset.view); } catch { return null; } };

// 三条用例共用的现场：列表 2 里有 B，记录里 B 已经在放、当前列表是列表 1；宿主正在放 A。
// 点一下列表 2 里的 B：若确认失败，存档与宿主队列都必须一个字节都不变。
const seeded = () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online('B', 'B'));
  account.records[1] = online('B', 'B');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  return root;
};

// 点 B，返回 { ui, painted, before, doc }：before 是点击前存档与宿主队列的字节快照。
const clickB = async (positions) => {
  const ui = await panel({
    seed: seeded(),
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } },
    positions
  });
  const [listTwo] = named(ui.box, '列表 2', 'button');
  await listTwo.click(); await ui.flush();
  const doc = () => ui.doc().accounts['900000001'];
  const before = {
    items: JSON.stringify(doc().lists[1].items),
    records: JSON.stringify(doc().records),
    current: doc().current,
    stored: JSON.stringify(ui.doc()),
    hostQueue: JSON.stringify(ui.songs)
  };
  assert.equal(songRows(ui.box).length, 1, '列表 2 里就那一首 B');
  await named(songRows(ui.box)[0], '• B', 'button')[0].click(); await ui.flush();
  return { ui, painted: view(ui.box), before, doc };
};

// 三条用例都要证明的「失败即零写入」：条目、记录、当前列表、整份存档、宿主队列逐字节不变；
// 不许靠暂停掩盖没开播；原来在放的歌不许被打断。
const assertNothingWritten = ({ ui, painted, before, doc }) => {
  assert.equal(painted.effect.kind, 'failed', '宿主没真的出声就不许报成功');
  assert.equal(painted.effect.reason, 'not-started', '失败种类要说明是「没开播」，不是宿主抛错');
  assert.match(painted.effect.error, /播放位置/, '要说清楚是哪一步没成：播放位置没有推进');
  assert.equal(named(ui.box, '播放失败：' + painted.effect.error).length > 0, true, '面板要把这句中文显示出来');
  assert.equal(JSON.stringify(ui.doc()), before.stored, '整个存档逐字节不变');
  assert.equal(JSON.stringify(doc().lists[1].items), before.items, '条目逐字节不变');
  assert.equal(JSON.stringify(doc().records), before.records, '记录逐字节不变');
  assert.equal(doc().current, before.current, '失败的播放不提交当前列表变更');
  assert.equal(painted.current, before.current, '界面上也不能显示成已经切过去了');
  assert.equal(JSON.stringify(ui.songs), before.hostQueue, '宿主队列也不许被这次失败改动');
  assert.deepEqual(ui.pauses, [], '不许靠暂停掩盖没开播');
  assert.equal(painted.playing, true, '原来在放的歌不许被这次失败打断');
};

// 用例 1：位置读不到（缺字段 / null）绝不是「位置有了」。
test('a playback position that cannot be read never counts as started playback', async () => {
  // 前三次快照：一次缺 position 字段、一次是 null、一次又缺字段；之后读到一个**一动不动**的位置。
  // 整段里一次「推进」都没有：读不到的不算证据，读到的不动也不是证据。
  //
  // 注意这条不能只写成「全都读不到」：若把 null 改成 0（变异 M1），全 null 的场景会得到 base={0,0} 后
  // 一直 0，位置依旧不推进、照样判失败，这条就钉不住它。必须让「读不到」与「读得到但不动」
  // 交替出现，M1 才会拿 0 当基准、让后面那个读到的不动位置变成一次「推进」而误判成功。
  const context = await clickB(['missing', null, 'missing', 3]);
  assert.equal(context.ui.plays.length, 1, '这一首要真的被交给宿主一次');
  // 零写入那一组里第一条断言就是「必须 failed」：把 null 当成 0 时，这里会红成 actual 'play'。
  assertNothingWritten(context);
  assert.equal(context.painted.effect.error, '宿主没有真正开始播放：播放位置没有推进');
  assert.equal(context.painted.hint, '播放失败：宿主没有真正开始播放：播放位置没有推进');
});

// 用例 2：小步推进、总跨度不到 600ms —— 不许当成开播。
test('a position that only creeps forward under the 600ms span is not started playback', async () => {
  // 位置每拍只前进 0.2s（200ms 量级）：1.0 → 1.2 → 1.4，累计 400ms 就退回起点 1.0 并停住。
  // 这是「缓冲卡住」的形状：总共只走过 400ms，跨不住 600ms 的确认跨度，必须判失败；
  // 也不许拿最早那一次 200ms 的前进来提前放行。
  const context = await clickB([1, 1.2, 1.4, 1]);
  assert.equal(context.ui.plays.length, 1, '这一首要真的被交给宿主一次');
  // 600ms 跨度 = 4 次采样（attempt 0 起每拍 200ms）；不到第 4 次就结束，说明提前放行了。
  assert.equal(context.ui.confirmSamples() >= 4, true, '必须在跨过 600ms 之后才允许判成功');
  assertNothingWritten(context);
});

// 用例 3：位置回退必须重取基准，不许拿回退前的高位置当基准。
test('a position that falls back must re-base the span instead of borrowing the old baseline', async () => {
  // 5.0 → 回退 2.0（保持一拍）→ 中途跳到旧基准之上的 5.4（一拍）→ 又回到 2.0 并停住。
  // 以回退后的 2.0 为新基准，那次 5.4 只在新基准之上待了一拍，跨度 400ms < 600ms，不构成推进；
  // 若拿回退前的 5.0 当基准，5.4 会比旧基准高、并且距第一次采样已满 600ms，就会被误判成开播。
  const context = await clickB([5, 2, 2, 5.4, 2]);
  assert.equal(context.ui.plays.length, 1, '这一首要真的被交给宿主一次');
  assert.equal(context.ui.confirmSamples() >= 4, true, '回退后要重新攒满 600ms 的跨度');
  assertNothingWritten(context);
});

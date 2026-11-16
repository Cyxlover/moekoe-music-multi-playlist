// #15 缺陷 2：跨世界桥（MAIN 能力层）自己写死了 hash 上限 64，而会话层用 list-store 的 128。
// 真实本地 hash 形如 `local_<folderId>:<相对路径>`，实测 62–120 字符（#11 §10.8），
// 于是 65–128 字符的合法条目在桥上被判 `unsupported payload`，到不了会话层。
//
// 这里测的是**生成物** mv3-writable/capability-main.js，不是模板：桥的数字由构建期从
// list-store.mjs 注入，所以只有跑真生成物才能证明「两处数值一致」不是靠人肉同步。
// 宿主是假的（只实现 adapter.mjs 真正会读的那几个字段），但 capability-main.js 本身是原样的。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { LIMITS } from '../list-store.mjs';
import { BUILD } from '../adapter.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const writable = path.join(here, '..', 'mv3-writable');
const mainSource = await fs.readFile(path.join(writable, 'capability-main.js'), 'utf8');
const bridgeTemplate = await fs.readFile(path.join(writable, 'capability-bridge.txt'), 'utf8');

// #11 §10.8 记录的本地 hash 形状（`local_<folderId>:<相对路径>`，实测 62–120 字符）；
// 这个样本 66 字符，必须 > 64，否则这条用例证明不了缺陷本身。
const REAL_LOCAL_HASH = 'local_1732345678901-ab12cd34ef56:《丁 咔》/专辑/1-《丁 咔》-1080P 高清-AVC.aac';

const hexBytes = hex => Uint8Array.from(hex.match(/../g).map(byte => parseInt(byte, 16)));

// 把真的 capability-main.js 装进一个 vm，只替换浏览器 API（XHR / crypto / 定时器）与宿主对象。
// 不能替换 adapter 的任何函数：那样测的就不是生成物了。
function bootBridge({ queue = [] } = {}) {
  const plays = [];
  const pauses = [];
  const outbox = [];
  const listeners = {};

  const player = {
    currentSong: { hash: 'NOT-THE-TARGET', name: '原本在放的' },
    playing: true,
    pause: async () => { pauses.push(true); player.playing = false; },
    addSongToQueue: async (hash, name) => {
      plays.push({ source: 'online', hash });
      player.currentSong = { hash, name };
      player.playing = true;
    },
    addLocalMusicToQueue: async target => {
      plays.push({ source: 'local', hash: target.hash });
      player.currentSong = { isLocal: true, hash: target.hash, name: target.name };
      player.playing = true;
    },
    addCloudMusicToQueue: async (hash, name) => {
      plays.push({ source: 'cloud', hash });
      player.currentSong = { isCloud: true, hash, name };
      player.playing = true;
    }
  };
  const playerComponent = { type: { __name: 'PlayerControl' }, exposed: player, subTree: null };
  const auth = { UserInfo: { userid: '900000001' }, $subscribe: () => () => {} };
  const stores = new Map([['MoeData', auth], ['MusicQueue', { getQueue: () => queue }]]);
  const app = { config: { globalProperties: { $pinia: { _s: stores } } } };
  const appRoot = {
    isConnected: true,
    __vue_app__: app,
    _vnode: { component: { appContext: { app }, subTree: { component: playerComponent } } }
  };

  const origin = 'http://127.0.0.1';
  const window = {
    addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
    removeEventListener: () => {},
    postMessage: message => outbox.push(message)
  };
  const document = {
    location: { origin, protocol: 'http:', pathname: '/index.html' },
    querySelectorAll: selector => selector === 'script[type="module"][src]'
      ? [{ src: `${origin}/${BUILD.script}` }]
      : [appRoot]
  };

  const sandbox = {
    window, document,
    location: { hostname: '127.0.0.1', protocol: 'http:', pathname: '/index.html', origin },
    // 桥每次动作都会先验前端指纹；验的是本机安装包里那个前端，夹具拿不到它的字节，
    // 所以让 digest 直接返回 BUILD.sha256 —— 被替换的只有「读文件算哈希」这一件事。
    crypto: { subtle: { digest: async () => hexBytes(BUILD.sha256).buffer } },
    XMLHttpRequest: class { open() {} send() { this.status = 200; this.response = new ArrayBuffer(8); this.onload(); } },
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    URL, console
  };
  vm.runInNewContext(mainSource, sandbox, { filename: 'capability-main.js' });

  let seq = 0;
  const ask = (action, payload) => new Promise((resolve, reject) => {
    seq += 1;
    const id = `${String(seq).padStart(8, '0')}-0000-4000-8000-000000000000`.slice(0, 36);
    const timer = setTimeout(() => reject(new Error('桥没有回应')), 1000);
    const index = outbox.length;
    for (const fn of listeners.message || []) fn({ source: window, origin, data: { channel: 'moekoe-capability-request', action, id, payload } });
    const poll = () => {
      const hit = outbox.slice(index).find(message => message.id === id);
      if (hit) { clearTimeout(timer); resolve(hit.result); } else setImmediate(poll);
    };
    poll();
  });
  return { ask, plays, pauses };
}

const online = (hash, name = hash) => ({ source: 'online', id: hash, hash, name });
const local = (hash, name = hash) => ({ source: 'local', id: hash, hash, name });

test('a 65-128 character hash passes the bridge and reaches the host play entry', async () => {
  // 先钉住夹具前提：这条 hash 用旧上限 64 一定过不去，否则本用例证明不了缺陷。
  assert.ok(REAL_LOCAL_HASH.length > 64 && REAL_LOCAL_HASH.length <= 128, `夹具 hash 长度 ${REAL_LOCAL_HASH.length} 不在 65..128`);

  const localBridge = bootBridge({ queue: [{ isLocal: true, hash: REAL_LOCAL_HASH, name: '丁 咔', file: { size: 1024 } }] });
  const played = await localBridge.ask('play', local(REAL_LOCAL_HASH, '丁 咔'));
  // ok + current 就是会话层 isolated.js 的 perform 消费的形状：它据此再确认一次身份才提交。
  assert.equal(played.ok, true, played.error);
  assert.deepEqual(localBridge.plays, [{ source: 'local', hash: REAL_LOCAL_HASH }]);
  assert.equal(played.current.hash, REAL_LOCAL_HASH);
  assert.equal(played.current.source, 'local');

  // 上限本身是合法的：正好 128 字符也要能过桥（旧的 64 会把它拒掉）。
  const full = 'a'.repeat(LIMITS.hash);
  const onlineBridge = bootBridge();
  const accepted = await onlineBridge.ask('play', online(full));
  assert.equal(accepted.ok, true, accepted.error);
  assert.deepEqual(onlineBridge.plays, [{ source: 'online', hash: full }]);
});

test('a hash one character over the limit is refused and the message names the real limit', async () => {
  const over = 'a'.repeat(LIMITS.hash + 1);
  const bridge = bootBridge();
  const refused = await bridge.ask('play', online(over));
  assert.equal(refused.ok, false);
  assert.match(refused.error, new RegExp(String(LIMITS.hash)), `报错没写出实际上限：${refused.error}`);
  // 桥拒绝就必须一个宿主入口都不碰：这不是「先试一下再说」。
  assert.deepEqual(bridge.plays, []);
});

test('the hash limit has one source: list-store.mjs, injected into the generated bridge', async () => {
  // 生成物里的三个上限必须与 list-store 完全一致（hash 是这次的缺陷，另两个顺带锁住）。
  const found = mainSource.match(/const LIMITS = (?:Object\.freeze\()?\{ name: (\d+), hash: (\d+), id: (\d+) \}\)?;/);
  assert.ok(found, '生成的桥里找不到 LIMITS 定义');
  assert.deepEqual(
    { name: Number(found[1]), hash: Number(found[2]), id: Number(found[3]) },
    { name: LIMITS.name, hash: LIMITS.hash, id: LIMITS.id }
  );
  // 模板里不许再写死数字：上限只有一个事实来源，靠构建期注入。
  assert.match(bridgeTemplate, /__MOEKOE_LIMITS__/, 'capability-bridge.txt 缺少构建期占位符');
  assert.ok(!/hash: \d+/.test(bridgeTemplate), 'capability-bridge.txt 里还有写死的 hash 上限');
});

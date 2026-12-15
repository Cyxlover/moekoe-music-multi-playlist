// 把**真的** mv3-writable/capability-main.js 装进一个 vm，只替换浏览器 API（XHR / crypto /
// 定时器）与宿主对象。不能替换 adapter 的任何函数：那样测的就不是生成物了。
//
// 供 capability-limits.test.mjs（#15）与 playback-metadata.test.mjs（#22）共用：
// 两个文件都必须跑 `node mv3-writable/build-main.mjs` 之后的那份生成物，所以只读一次文件。
// `calls` 记录每次宿主入口的**完整实参**（含 undefined），用来钉住点播/追加交给宿主的
// 歌手与封面；`plays` 保持只有 {source, hash} 的旧形状，既有断言原样可用。
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { BUILD } from '../adapter.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const writable = path.join(here, '..', 'mv3-writable');
export const mainSource = await fs.readFile(path.join(writable, 'capability-main.js'), 'utf8');
export const bridgeTemplate = await fs.readFile(path.join(writable, 'capability-bridge.txt'), 'utf8');

const hexBytes = hex => Uint8Array.from(hex.match(/../g).map(byte => parseInt(byte, 16)));

// `contextMenus` 是页面各自挂的 ContextMenu 组件暴露对象（宿主每个页面挂一个实例，见
// docs/validation/ticket-4-online-menu-and-lists.md 的组件实例化点）。测试可以用
// `setMenus()` 换掉整组实例，模拟 SPA 路由切换后旧实例卸载、新实例挂上。
// `roots` 是 `[id="app"]` 的查询结果（票 #42）：默认就是那一个装配好的挂载根。
// 传 `[]` 或两个根，就能让 connectHost 真的抛「无法唯一定位挂载根」——
// 这是唯一能测「宿主结构变了，桥必须给出答复而不是不吭声」的入口，且不用换掉 adapter 的函数。
export function bootBridge({ future = false, queue = [], currentSong = { hash: 'NOT-THE-TARGET', name: '原本在放的' }, persistedSong = null, kugouapi = null, hash = '', failFetch = 0, contextMenus = [], roots = null } = {}) {
  const plays = [];
  const pauses = [];
  const calls = [];
  const outbox = [];
  const listeners = {};
  // 宿主结构被读了几次（connectHost 读 `[id="app"]` 就是在这里留下的痕迹）：
  // #35 要证明「歌词窗口里 connectHost 一次都没被调用」，而 connectHost 在 IIFE 闭包里
  // 换不掉，只能从它的**唯一入口**（document 查询）反推。
  const queries = [];
  // 封面取图（票 #27）走 kugouapi.request，不碰宿主对象，所以单独记一份请求流水：
  // 既要断言「发了哪一个路由、第二个参数是 {}」，也要断言「这条路径一次宿主入口都没碰」。
  const requests = [];

  const player = {
    currentSong: { ...currentSong },
    playing: true,
    pause: async () => { pauses.push(true); player.playing = false; },
    addSongToQueue: async (...args) => {
      const [hash, name] = args;
      calls.push({ entry: 'addSongToQueue', args });
      plays.push({ source: 'online', hash });
      player.currentSong = { hash, name, author: args[3], img: args[2] };
      player.playing = true;
    },
    addLocalMusicToQueue: async target => {
      calls.push({ entry: 'addLocalMusicToQueue', args: [target] });
      plays.push({ source: 'local', hash: target.hash });
      player.currentSong = { isLocal: true, hash: target.hash, name: target.name };
      player.playing = true;
    },
    addCloudMusicToQueue: async (...args) => {
      const [hash, name] = args;
      calls.push({ entry: 'addCloudMusicToQueue', args });
      plays.push({ source: 'cloud', hash });
      player.currentSong = { isCloud: true, hash, name, author: args[2], timeLength: args[3], img: args[4] };
      player.playing = true;
    }
  };
  const playerComponent = { type: { __name: 'PlayerControl' }, exposed: player, subTree: null };
  // 页面的 vnode 子树：PlayerControl 与「当前页面挂着的 ContextMenu 实例」并列。
  // 路由切换时宿主卸载旧实例、挂上新实例——测试用 setMenus() 原地换掉这一串。
  const scene = { children: [] };
  const setMenus = list => {
    scene.children.length = 0;
    scene.children.push({ component: playerComponent });
    for (const menu of list) scene.children.push({ component: menu });
  };
  setMenus(contextMenus);
  const auth = { UserInfo: { userid: '900000001' }, $subscribe: () => () => {} };
  const stores = new Map([['MoeData', auth], ['MusicQueue', { getQueue: () => queue }]]);
  const app = { config: { globalProperties: { $pinia: { _s: stores } } } };
  const appRoot = {
    isConnected: true,
    __vue_app__: app,
    _vnode: { component: { appContext: { app }, subTree: scene } }
  };

  const origin = 'http://127.0.0.1';
  // removeEventListener 必须有真实语义：本票要断言「pagehide 清理之后包装已经不在了」，
  // 空实现会让「清理后仍然收消息」这类缺陷看不出来。
  const window = {
    localStorage: { getItem: key => key === 'current_song' ? JSON.stringify(persistedSong) : null },
    addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
    removeEventListener: (name, fn) => {
      const list = listeners[name];
      if (!list) return;
      const at = list.indexOf(fn);
      if (at >= 0) list.splice(at, 1);
    },
    postMessage: message => outbox.push(message)
  };
  // 真机上 kugouapi 由 preload 暴露在页面主世界；夹具里只有需要它的测试才装，
  // 并且把 (route, payload) 原样记下来——第二个参数必须是 {}，这点只能从调用侧钉住。
  if (kugouapi) {
    window.kugouapi = {
      request: (route, payload) => { requests.push({ route, payload }); return kugouapi(route, payload); }
    };
  }
  // 票 #49：桥在 document 上挂捕获阶段的 contextmenu，为的是「宿主自己处理这次右键之前」
  // 就把当前页面的 ContextMenu 实例包上。要观察这件事，夹具得真的能收、能移除 document 监听，
  // 并且能把一次右键按捕获阶段的顺序跑出来（`fireContextMenu()`）。
  const docListeners = {};
  const document = {
    location: { origin, protocol: 'http:', pathname: '/index.html', hash },
    querySelectorAll: selector => {
      queries.push(selector);
      if (selector === 'script[type="module"][src]') return [{ src: `${origin}/${BUILD.script}` }];
      return roots === null ? [appRoot] : roots;
    },
    addEventListener: (name, fn) => { (docListeners[name] ||= []).push(fn); },
    removeEventListener: (name, fn) => {
      const list = docListeners[name];
      if (!list) return;
      const at = list.indexOf(fn);
      if (at >= 0) list.splice(at, 1);
    }
  };

  // 票 #32（7v）决定：整包指纹每个 document 只验一次（页面重载自然失效）。
  // 唯一能观察「取整包字节」这件事的地方就是这里：桥自己只调 send()，
  // 所以把 URL 与次数记下来，断言「同一个 src 只被取一次」。
  const fetches = [];
  const sandbox = {
    window, document,
    location: { hostname: '127.0.0.1', protocol: 'http:', pathname: '/index.html', origin, hash },
    // 桥在启动时（以及首个动作前）验一次前端指纹并缓存到本 document 结束；验的是本机安装包里
    // 那个前端，夹具拿不到它的字节，所以让 digest 直接返回 BUILD.sha256 ——
    // 被替换的只有「读文件算哈希」这一件事。
    crypto: { subtle: { digest: async () => hexBytes(BUILD.sha256).buffer } },
    XMLHttpRequest: class {
      open(method, url) { this.url = url; }
      send() {
        fetches.push(this.url);
        // failFetch：前 N 次取字节故意回 500。用来证明「失败没有被当成结论记住」——
        // 缓存只能记成功，否则一次网络抖动就等于整页永久拒绝适配。
        this.status = fetches.length <= failFetch ? 500 : 200;
        this.response = new ArrayBuffer(8);
        this.onload();
      }
    },
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    URL, console
  };
  if (future) {
    document.location = { protocol: 'file:', pathname: '/resources/app.asar/dist/index.html', hash };
    const query = document.querySelectorAll;
    document.querySelectorAll = selector => selector.startsWith('script[')
      ? [{ src: 'file:///resources/app.asar/dist/assets/player-new.js' }] : query(selector);
    sandbox.crypto.subtle.digest = async () => new Uint8Array(32).buffer;
    stores.get('MusicQueue').setQueue = () => {};
  }
  vm.runInNewContext(mainSource, sandbox, { filename: 'capability-main.js' });

  let seq = 0;
  const ask = (action, payload) => new Promise((resolve, reject) => {
    seq += 1;
    const id = `${String(seq).padStart(8, '0')}-0000-4000-8000-000000000000`.slice(0, 36);
    // settled 是必须的：#35 要断言「桥在歌词窗口里一声不响」，那条用例走的就是超时这条路。
    // 只 reject 不停止轮询的话，setImmediate 会一直排下去，node --test 永远不退出。
    let settled = false;
    const finish = (fn, value) => { if (settled) return; settled = true; clearTimeout(timer); fn(value); };
    const timer = setTimeout(() => finish(reject, new Error('桥没有回应')), 1000);
    const index = outbox.length;
    for (const fn of listeners.message || []) fn({ source: window, origin, data: { channel: 'moekoe-capability-request', action, id, payload } });
    const poll = () => {
      if (settled) return;
      const hit = outbox.slice(index).find(message => message.id === id);
      if (hit) finish(resolve, hit.result); else setImmediate(poll);
    };
    poll();
  });
  // 一次右键的捕获阶段：先按注册顺序跑 document 上的 contextmenu 监听（宿主自己的处理函数
  // 挂在行元素上、走冒泡，所以这些一定在它之前），再返回「宿主随后会调用的那个方法」。
  // 测试据此断言「宿主处理之前，方法已经是包装过的」——这正是 #49 那条第一击失败的分界。
  const fireContextMenu = (event = { type: 'contextmenu', preventDefault() {}, clientX: 40, clientY: 60 }) => {
    for (const fn of (docListeners.contextmenu || []).slice()) fn(event);
    return event;
  };
  // window / listeners / document / appRoot / setMenus 是给「包装与还原」这类测试用的：
  // 它们要在宿主对象上直接观察 openContextMenu 是否还是我们的包装，也要能触发 pagehide。
  return { ask, plays, pauses, calls, player, requests, fetches, queries, window, listeners, document, docListeners, fireContextMenu, appRoot, scene, setMenus, outbox };
}

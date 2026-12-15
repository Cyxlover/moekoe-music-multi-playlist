import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createLists } from '../isolated-lists.mjs';
import { LOCAL_FAILURES, describeSong } from '../adapter.mjs';
import { coverAnswer as answerOf } from '../cover-store.mjs';
import { accountFor, emptyRoot } from '../list-store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WORKER = pathToFileURL(path.join(here, '..', 'mv3-writable', 'worker.js')).href;
const PANEL = await readFile(new URL('../mv3-writable/isolated.js', import.meta.url), 'utf8');

// 最小 DOM：只提供面板真正用到的节点能力，点击回调就是用户点击。
// 选取器要用 setAttribute 标出「选中了哪一个」，所以这里补上属性字典与 hidden/disabled 两个布尔量。
// `[...node.attributes]` 要能给出 { name, value }：menu-lists.mjs 抄宿主作用域属性时就是这么读的。
// 用 Symbol.iterator 而不是把 attributes 换成 Map，是为了其余测试仍能当普通字典用。
function iterableAttributes() {
  const map = {};
  map[Symbol.iterator] = function* () { for (const name of Object.keys(map)) yield { name, value: map[name] }; };
  return map;
}

function node(tag) {
  const made = {
    tagName: tag, dataset: {}, textContent: '', value: '', children: [], removed: false,
    attributes: iterableAttributes(), hidden: false, disabled: false, type: '',
    // #41：在线菜单那一支（menu-lists.mjs）要按真实 DOM 的形状读这几个属性。
    // childNodes 为空（注入项由 document.createElement 现造，没有宿主模板可克隆）；
    // isConnected 跟着 remove() 走，菜单「这一项还在不在」就是看它。
    childNodes: [], style: {},
    get isConnected() { return made.removed !== true; },
    append(...kids) { for (const kid of kids) kid.parent = made; made.children.push(...kids); },
    replaceChildren(...kids) { made.children = kids; },
    querySelector(selector) { return pick(made, selector)[0] ?? null; },
    querySelectorAll(selector) { return pick(made, selector); },
    addEventListener(name, fn) { made['on' + name] = fn; },
    // #17：选取器要自己抢焦点才有键盘。假 DOM 也照实记下 focus()，否则「挂载时 focus()」测不出来。
    focus() { made.focused = true; if (made.ownerDocument) made.ownerDocument.activeElement = made; },
    setAttribute(name, value) { made.attributes[name] = String(value); },
    getAttribute(name) { return name in made.attributes ? made.attributes[name] : null; },
    removeAttribute(name) { delete made.attributes[name]; },
    click() { return made.onclick?.({ preventDefault() {}, stopPropagation() {} }); },
    // 真实 DOM 的 remove() 会把自己从父节点摘掉：菜单换歌时就是靠这一点让旧项消失。
    remove() { made.removed = true; const at = made.parent ? made.parent.children.indexOf(made) : -1; if (at >= 0) made.parent.children.splice(at, 1); }
  };
  return made;
}

// 只支持 menu-lists.mjs 真正用到的四个选择器。多支持一个都会让假 DOM 与真 DOM 的差别变得更难看。
function pick(root, selector) {
  const pool = all(root).slice(1);
  if (selector === ':scope > ul') return root.children.filter(child => child.tagName === 'ul');
  if (selector === 'ul') return pool.filter(item => item.tagName === 'ul');
  if (selector === 'ul > li') return pool.filter(item => item.tagName === 'li');
  if (selector.startsWith('[') && selector.endsWith(']')) {
    const attr = selector.slice(1, -1);
    return pool.filter(item => typeof item.getAttribute === 'function' && item.getAttribute(attr) !== null);
  }
  return [];
}
const all = root => { const hits = []; const walk = item => { if (!item.children) return; hits.push(item); item.children.forEach(walk); }; walk(root); return hits; };
const named = (root, text, tag) => all(root).filter(item => (!tag || item.tagName === tag) && String(item.textContent).includes(text));

// 真 Worker 当存储，假 MAIN 能力层当宿主：面板两端都是真的，只有宿主是桩。
async function panel({ id = 'moekoe-extension-id', seed, host, refuseSave = false, failPlay = null, playAcceptedOnly = false, stallPlay = false, holdSave = false, dropPlay = false, dropAction = null, breakLists = false, covers = null, coverAnswer = null, coverBody = null, hash = '', contextHash = '', contextName = '', contextAnswer = null } = {}) {
  const key = 'moekoe-multi-playlist:lists';
  // 封面缓存是**独立**的存储键（票 #27）：它和列表文档互不覆盖，测试要能分别预置。
  const coverKey = 'moekoe-multi-playlist:covers';
  const store = seed === undefined ? {} : { [key]: structuredClone(seed) };
  if (covers !== null) store[coverKey] = structuredClone(covers);
  const listeners = [];
  const plays = [];
  const pauses = [];
  // 被扣住的写入应答（holdSave）：测试自己决定什么时候、以什么结果结算。
  const held = [];
  // 面板对 Worker 说的每一句话都记下来：用来区分「永久失败只问一次」和「一直在轮询」。
  const messages = [];
  // #25（7q）：保存失败与播放失败要能被「同一场测试里先造失败、再造成功」地观察，
  // 所以这两项必须可改；初始值仍然是参数，声明处与原来一样只读。
  let refuseSaveNow = refuseSave;
  let playFailure = failPlay;
  // #25（7q）补：桥把这一条 play 请求整个吞掉（不应答、也不记进 plays）。
  // 真机上的形状是 MAIN 桥不在、页面正忙、或者扩展刚重载而页面没刷新 —— 请求发出去就没了，
  // 只能等 capability() 自己的 5s 超时把它 reject 掉。
  let dropPlayNow = dropPlay;
  // 同一套「被吞掉」的手法也要能用在非播放动作上：刷新/换列表走的是 snapshot，
  // 它同样只有 5s 超时能兜住，而且它不构成一次播放尝试，状态行必须原样不动。
  let dropActionNow = dropAction;
  // 启动阶段整个起不来：列表模块本身抛异常（不是 open() 返回 ok:false），
  // 这条路径下 start() 直接 reject，面板连挂都没挂上。
  let breakListsNow = breakLists;
  const songs = (host?.queue ?? []).map(song => ({ ...song }));
  let now = host?.current ? { ...host.current } : null;
  // 宿主报告的 playing 与播放位置（audio.currentTime，秒）。能力层只从宿主持久化的位置读这一处
  // （见 capability-bridge.txt 的 position()），夹具每被采样一次就前进 0.3s，相当于 timeupdate 在走。
  // stallPlay：宿主把 current 设成目标歌、playing 也报 true，但一点声音都没有、位置不动 ——
  // 这正是 #18 要拦下的形状（currentSong 是乐观写的，playing 也可能已经是 true）。
  let playingNow = Boolean(now);
  let spot = 0;
  let stalled = false;
  const sample = () => { if (now && playingNow && !stalled) spot += 0.3; return spot; };
  // #35：歌词窗口里这支内容脚本一行都不许动，所以「动了没有」要能从三处独立看出来：
  // 建了几个 DOM 节点、发了几条能力请求（requests）、Worker 说了几句话（messages），
  // 以及存储被读写了几次（storageOps，下面 chrome.storage 的桩里计数）。
  let createdNodes = 0;
  let storageOps = 0;
  globalThis.chrome = {
    runtime: {
      id,
      onMessage: { addListener: fn => listeners.push(fn) },
      // refuseSave 让真 Worker 的写入被存储层拒绝（配额/权限这类真实失败），用来观察面板怎么报。
      // holdSave 把写入应答扣在手里：模拟「保存很慢」，用来观察延迟保存与账号代次的先后（验收 5）。
      sendMessage: message => new Promise(resolve => {
        if (host?.invalid) throw Error('Extension context invalidated.');
        messages.push(message);
        const finish = result => resolve(refuseSaveNow && message.action === 'save' && result?.ok === true ? { ok: false, error: '配额已满：拒绝写入' } : result);
        if (holdSave && message.action === 'save') { held.push({ message, finish }); return; }
        listeners[0](message, { id }, finish);
      })
    },
    storage: { local: {
      get: async name => { storageOps += 1; return name in store ? { [name]: structuredClone(store[name]) } : {}; },
      set: async value => {
        if (host?.failRecord && value[key]?.accounts?.[host.accountId].records[0]?.hash === host.failRecord) throw Error('disk full');
        storageOps += 1; Object.assign(store, structuredClone(value)); }
    } }
  };
  await import(`${WORKER}?v=${Math.random()}`);

  // 真实页面里的桥是异步的（postMessage 往返 MAIN），夹具里则是同步应答；
  // 而 #15 的「确认真的开播了」必须真的等一段时间。所以给一个可推进的假时钟：
  // flush() 每轮把已经排队的**短**延时回调跑掉，被测代码因此能在测试里走完整个确认窗口。
  // 桥自己的 5s 超时（正好 5000ms）不许被推进：推进它等于伪造一次「桥没回应」，
  // 会把在途请求 reject 掉，测出来的就是假失败。
  const timers = new Map();
  let timerId = 0;
  const BRIDGE_TIMEOUT_MS = 5000;
  const runTimers = () => {
    const due = [...timers.entries()].filter(([, item]) => item.ms < BRIDGE_TIMEOUT_MS);
    for (const [id, item] of due) {
      if (!timers.delete(id)) continue;
      timerLog.push(item.ms);
      item.fn();
    }
  };
  // 排过哪些延时：#27 的预热间隔（350ms）只能靠这份流水证明它真的排过。
  const timerLog = [];
  const timerScheduled = [];
  const requests = [];
  let coverPosted = 0;
  // #32（7v）：DOM 观测去抖只能靠「发出去几条 snapshot」来证明——requests 会被 answer() 收走，
  // 而一旦选取器已经打开，在飞的观测本来就会被合流，光看应答数分不出「去抖」和「合流」。
  let snapshotPosted = 0;
  // 请求 id 必须唯一：夹具会用 holdSnapshots 把应答扣在手里，而「requests.length + 1」在扣住期间
  // 会被算成同一个数，两条在途请求就撞成一个 id —— 先到的那条再也等不到应答（测试自己挂死）。
  let idSeq = 0;
  const panelListeners = {};
  const box = node('aside');
  const window = {
    showSaveFilePicker: host?.picker,
    confirm: () => Boolean(host?.confirmRestore),
    addEventListener: (name, fn) => { panelListeners[name] = fn; },
    removeEventListener: name => { delete panelListeners[name]; },
    postMessage: (message, origin) => {
      // 被桥吞掉的请求到不了 build()，要数「到底发出去几张」只能在这里记。
      if (message.action === 'cover') coverPosted += 1;
      if (message.action === 'snapshot') snapshotPosted += 1;
      requests.push({ message, origin });
    }
  };
  // 真页面的 document 会派发 keydown（宿主 PlayerControl 就是在 document 上、冒泡阶段注册的），
  // 假 document 也必须有自己的监听表和 activeElement，否则「Esc 挂在 document 上」这条要么
  // 无论有没有实现都测不出来，要么只能靠真机（#17）。
  // 面板挂上没挂上：mount() 的唯一外部可见效果就是往 body 里 append 一次面板本体。
  const appended = [];
  // #41：在线菜单这一支要能看见「页面上此刻有没有宿主的 .context-menu」。
  // 真页面里那个节点由宿主组件渲染；夹具里由测试显式挂上/摘掉，才能确定性地造出
  // 「应答还在路上、菜单已经换成另一个节点」这种时序。
  let menuRootNode = null;
  // 宿主真正「打开一次菜单」的次数（= 一次 openContextMenu 调用）。MAIN 侧包装的调用计数应当
  // 与它同步增长；不同步就说明这一次右键没经过我们的包装，拿到的身份是上一次的。
  let menuOpens = 0;
  const document = {
    activeElement: null,
    listeners: [],
    querySelector: selector => (selector === '.context-menu' ? menuRootNode : null),
    // reportMenu() 要按属性收集我们自己注进去的五个列表项。
    querySelectorAll: selector => (selector === '[data-moekoe-list]' && menuRootNode
      ? all(menuRootNode).filter(item => typeof item.getAttribute === 'function' && item.getAttribute('data-moekoe-list') !== null)
      : []),
    // menu-lists.mjs 换文案时造的是一个文字节点，且必须能被 remove()。
    createTextNode: text => ({
      nodeType: 3, textContent: text, childNodes: [],
      remove() { const at = this.parent ? this.parent.children.indexOf(this) : -1; if (at >= 0) this.parent.children.splice(at, 1); }
    }),
    createElement: tag => { createdNodes += 1; const made = tag === 'aside' ? box : node(tag); made.ownerDocument = document;
      if (host?.layout && tag === 'div') made.getBoundingClientRect = () => ({ top: 200, bottom: 230 });
      if (tag === 'input' && host?.file) made.click = () => { made.files = [host.file]; void made.onchange(); };
      if (tag === 'a') made.click = () => { host.download = made.download; host.downloads = (host.downloads || 0) + 1; };
      return made; },
    body: { append(node) { appended.push(node); } },
    addEventListener(name, fn, capture) { document.listeners.push({ name, fn, capture: capture === true }); },
    removeEventListener(name, fn, capture) {
      const at = document.listeners.findIndex(item => item.name === name && item.fn === fn && item.capture === (capture === true));
      if (at >= 0) document.listeners.splice(at, 1);
    }
  };
  // 真实页面里宿主重画列表会触发 MutationObserver；这里把它记下来，测试可主动触发一次观察。
  let observed = null;
  class MutationObserver { constructor(fn) { observed = fn; } observe() {} disconnect() {} }
  // #41：菜单模块的替身只记「往哪个菜单节点、挂的是哪首歌」。真正的注入与点击行为由
  // test/menu-lists.test.mjs 用真模块钉住；这一层要观察的是 menuTick 什么时候算数、
  // 什么时候必须把迟到的应答丢掉，所以只留 isolated.js 用到的那几个方法。
  const menuShows = [];
  // #43 故事 36：菜单替身还要接住 isolated.js 交进来的两个回调（onPick / onDecide），
  // 否则「真的点菜单里的列表 N」这条最真实的添加入口在隔离测试里根本走不到。
  let menuHandlers = null;
  const createOnlineMenu = handlers => {
    menuHandlers = handlers || null;
    let current = null;
    // 替身也要真的往宿主菜单里插一个节点：isolated.js 靠「这个节点还在不在」判断
    // 这一次观测是不是我们自己那一项引起的（#41 返工：插件项注入后被自己的变化删掉）。
    const marker = root => {
      const ul = root.children.find(child => child.tagName === 'ul');
      const item = node('li');
      item.setAttribute('data-moekoe-online-menu', '');
      item.append(document.createTextNode('添加到播放列表'));
      if (ul) ul.append(item);
      return item;
    };
    return {
      show(root, lists, context) {
        if (current && current.item) current.item.remove();
        menuShows.push({
          root,
          context: context ? { hash: context.hash, name: context.name } : null,
          names: lists.map(list => list.name),
          lease: context?.lease ?? null
        });
        current = { root, context, names: lists.map(list => list.name), item: marker(root) };
        return true;
      },
      hide() { if (current && current.item) current.item.remove(); current = null; return true; },
      active() { return current !== null; },
      context() { return current ? current.context : null; },
      names() { return current ? current.names : []; }
    };
  };
  vm.runInNewContext(PANEL, {
    window, document, MutationObserver, Blob,
    URL: { createObjectURL(blob) { host.blob = blob; return 'blob:example'; }, revokeObjectURL() {} },
    location: { hostname: '127.0.0.1', pathname: '/fixture/', origin: 'http://127.0.0.1', hash },
    chrome: globalThis.chrome, crypto: { randomUUID: () => String(++idSeq) },
    // 排过的延时都要留痕：取图预算是「排了多久」，而不是「真的等到了」——
    // 应答一到就把定时器清掉，等到了反而看不见。
    setTimeout: (fn, ms = 0) => { timerId += 1; timers.set(timerId, { fn, ms }); timerScheduled.push(ms); return timerId; },
    clearTimeout: id => { timers.delete(id); },
    __moekoeLists: {
      // breakLists：让列表模块自己抛，模拟 start() 整个 reject（不是 open() 回 ok:false）。
      createLists: (...args) => {
        if (breakListsNow) throw new Error('列表模块没有起来：宿主环境缺失');
        return createLists(...args);
      },
      createOnlineMenu
    }
  });

  // MAIN 能力层只回答 snapshot/play/pause，并把真实播放记录下来。
  // `current` 与真实能力层一样是 describeSong 出的来源描述（source/id/hash/name），不是宿主原对象；
  // 来源判定直接用被测代码本身，桩里不另写一份，否则本地/云盘的来源就测不出来了。
  const described = song => !song ? null : song.source ? { ...song } : describeSong(song);
  // 能力层的 snapshot 里，队列是 describeSong 出来的来源描述（真 capability-main.js 就是这么发的）；
  // 直接把宿主原对象回给隔离层会让 isLocal/isCloud 丢失，云端条目会被当成在线（本票要测跨来源冲突）。
  const describedQueue = () => songs.map(song => described(song));
  // #21：把能力层的 snapshot 应答扣在手里，由测试自己决定它什么时候回来。
  // 真机上这一段窗口就是 postMessage 往返 MAIN 的时间 —— 用户正好在这段时间里按了 Esc，
  // 于是「在飞的观测应答」在「取消」之后才落地。扣住它才能确定性地造出这个先后，而不是靠真机碰运气。
  let holdSnapshots = false;
  const heldSnapshots = [];
  // 取图（#27）：夹具默认**没有**封面可给，返回 missing；测试可以用 setCoverAnswer 指定某一首的答案。
  // 每一次真的发到 MAIN 的取图请求都记下来：「命中缓存就不请求」这条只能靠它证明。
  const coverCalls = [];
  let holdCover = false;
  const heldCovers = [];
  const metadataFills = [];
  let coverAnswerNow = coverAnswer;
  // #41：菜单上下文（右键的是哪首歌）。默认就是夹具参数里的那一首；测试可以改成函数，
  // 让第 n 次询问给出不同答案（「第一次还没捕获到、重试时才有」正是真机现场）。
  let contextAnswerNow = contextAnswer;
  let contextDefault = contextHash ? { hash: contextHash, name: contextName || contextHash } : null;
  const contextCalls = [];
  // 应答的内容在**那一刻**就定下来（真机上 MAIN 收到请求就照当时的队列回答），
  // 之后只是送达时间被扣住。否则「扣住的旧应答」会读到测试后来改过的队列，竞态就假了。
  const build = message => message.action === 'snapshot'
    // 退出登录后宿主自己也这么回：snapshot 明确说未登录；pause 仍然照常执行并记录。
    ? (host?.readOnly ? { ok: false, kind: 'read-only', error: '只读', accountId: host.accountId } : host?.signedOut
      ? { ok: false, kind: 'signed-out', error: '未登录' }
      : { ok: true, accountId: host?.accountId ?? '900000001', queue: describedQueue(), current: described(now), currentMetadataMissing: now?.metadataMissing ?? null, playing: playingNow, position: sample() })
    : message.action === 'play'
      // playAcceptedOnly：宿主收下了调用、也答了 ok:true，但并没有真的开播。
      // 这正是 #15 的断网现场：kLoad 失败后宿主自己还在重试，current_song 一直不变，
      // 而调用方已经在调用返回的那一刻把它当成播放成功并写记录。
      ? (playFailure
        ? { ok: false, ...playFailure }
        : playAcceptedOnly
          ? (plays.push({ ...message.payload }), { ok: true, playing: true })
          // stallPlay：宿主把当前曲改成了目标歌、playing 也报 true，但音频位置一动不动。
          : (plays.push({ ...message.payload }), now = { ...message.payload }, playingNow = true, stalled = stallPlay, spot = 0, { ok: true, accountId: host?.accountId ?? '900000001', queue: describedQueue(), current: described(now), playing: true, position: spot }))
      : message.action === 'activate-list-queue'
        ? (songs.splice(0, songs.length, ...message.payload.items), { ok: true, queue: describedQueue() })
      : message.action === 'fill-current-metadata'
        ? (metadataFills.push({ ...message.payload }), { ok: true, applied: now?.hash === message.payload.hash })
      : message.action === 'pause'
        ? (pauses.push(true), now = null, playingNow = false, { ok: true, accountId: host?.accountId ?? '900000001', queue: describedQueue(), current: null, playing: false })
        // 取图（#27）：真能力层的三态是 cover / missing / failed，缓存键用**请求**的 hash。
        // 这里照抄那三种形状，默认回 missing（夹具没有封面可给）。
        : message.action === 'cover'
          ? (coverCalls.push({ ...message.payload }), coverBody !== null
            // 给原始 /privilege/lite 响应体时走**真实的**规则层判定，和真桥（capability-bridge.txt
            // 里 `{ ok: true, hash, ...coverAnswer(answer) }`）一模一样；
            // #51 返工要证明的「这次响应什么都不算」只有在规则层参与时才测得到。
            ? { ok: true, hash: message.payload?.hash, ...answerOf(coverBody) }
            : typeof coverAnswerNow === 'function'
              ? { ok: true, hash: message.payload?.hash, ...(coverAnswerNow(message.payload) ?? { kind: 'missing' }) }
              : { ok: true, hash: message.payload?.hash, kind: 'missing' })
          // #41：MAIN 侧包装捕获到的「最近一次宿主右键的歌曲身份」。拿不到时必须照实说 null
          // （首次右键、或菜单不是从歌曲行开出来的），隔离层据此决定等一等还是什么都不加。
          //
          // #41 返工（真机）：应答里还要带上 MAIN 自己的捕获诊断——这次右键有没有经过我们的包装
          // （invocations）、以及包装拒绝了什么（capture.reason / capture.keys，只有字段名没有值）。
          // 真机上「有些行始终没有插件项」要么是包装没被调用，要么是载荷里没有可用身份，两者必须能分开。
          : message.action === 'context'
            ? (contextCalls.push(true), (() => {
              const answer = typeof contextAnswerNow === 'function'
                ? contextAnswerNow(contextCalls.length)
                : { hash: contextDefault?.hash, name: contextDefault?.name };
              // 默认把「这次菜单打开」记成一次包装调用；要用例造「宿主没经过包装」就显式给 invocations。
              const invocations = answer && typeof answer.invocations === 'number' ? answer.invocations : menuOpens;
              const capture = answer && answer.capture ? { ...answer.capture } : { calls: invocations, rejected: 0, reason: '', keys: 'hash,FileHash,OriSongName' };
              if (!answer || !answer.hash) return { ok: true, context: null, skippedRestores: 0, invocations, capture };
              return { ok: true, context: { hash: answer.hash, name: answer.name ?? answer.hash }, skippedRestores: 0, invocations, capture };
            })())
            : { ok: false, error: 'unsupported action' };
  const send = (message, result) => panelListeners.message({ source: window, origin: 'http://127.0.0.1', data: { channel: 'moekoe-capability-response', id: message.id, result } });
  const respond = item => send(item.message, build(item.message));
  // #41：把 context 应答扣在手里。真机上 MAIN 要先把「这一次右键的是哪首歌」记下来才回答，
  // 这段时间里用户可能已经关掉菜单又开了另一个 —— 扣住应答才能确定性地造出这个先后。
  let holdContextNow = false;
  const heldContext = [];
  const answer = () => {
    for (const item of requests.splice(0, requests.length)) {
      // 桥丢了这一条：请求被吞掉，永远等不到应答，最终只由 capability() 的 5s 超时兜住。
      const dropped = (dropPlayNow && item.message.action === 'play') || (dropActionNow && item.message.action === dropActionNow);
      if (dropped) continue;
      // 扣住的是**这一刻算出来的**应答：送达可以晚，内容不许跟着后来改的队列变。
      if (holdSnapshots && item.message.action === 'snapshot') { heldSnapshots.push({ message: item.message, result: build(item.message) }); continue; }
      if (holdContextNow && item.message.action === 'context') { heldContext.push({ message: item.message, result: build(item.message) }); continue; }
      if (holdCover && item.message.action === 'cover') { heldCovers.push({ message: item.message, result: build(item.message) }); continue; }
      respond(item);
    }
  };
  // 一轮 = 回答在途请求 → 让微任务跑到底 → 推进已经排队的延时回调。
  // 轮数要够走完一次完整的播放确认窗口（30 次快照），否则「确认成功」的用例会停在半路。
  const flush = async () => {
    for (let i = 0; i < 80; i += 1) {
      // 应答 → 微任务 → **再应答一次** → 推进定时器。
      // 第二次应答是 #27 加的：取图预算只有 600ms，而被测代码是在上一轮微任务里才发出请求的；
      // 如果不先收走它就直接跑定时器，那条请求会在同一个循环里「先超时、后到达」——
      // 测出来的就成了假超时，而不是真机上的「桥回得快」。
      answer();
      await new Promise(resolve => setImmediate(resolve));
      answer();
      await new Promise(resolve => setImmediate(resolve));
      runTimers();
    }
    // 收尾：把最后一条在途请求收干净，免得它悬在测试断言之后。
    answer();
  };
  await flush();
  return {
    box, plays, pauses, flush, requests, messages, doc: () => store[key], refuseSave, host, held,
    // #27：取图缓存要能被单独读出来（它是独立的存储键，不在列表文档里）。
    covers: () => store[coverKey],
    coverCalls,
    metadataFills,
    holdCover: () => { holdCover = true; },
    releaseCover: () => {
      const item = heldCovers.shift();
      if (item) send(item.message, item.result);
    },
    // 被丢掉的请求根本到不了 build()，要数「发出去几张」只能数在途请求那一侧。
    coverPosts: () => coverPosted,
    // #32（7v）：观察器去抖的观测量——发出去的 snapshot 条数。
    snapshotPosts: () => snapshotPosted,
    clearSnapshotPosts: () => { snapshotPosted = 0; },
    timerLog,
    timerScheduled,
    setCoverAnswer: fn => { coverAnswerNow = fn ?? null; },
    // #25（7q）：同一场测试里先造失败、再造成功，才能证明「失败提示活过了成功命令」。
    setRefuseSave: on => { refuseSaveNow = on === true; },
    setFailPlay: error => { playFailure = error ?? null; },
    // #25（7q）补：让桥从下一条 play 请求开始吞掉它，以及把已经排到 5s 的桥超时真的跑掉。
    // runTimers() 故意跳过 ms >= 5000 的定时器（推进它等于伪造「桥没应答」），
    // 所以只有造桥超时的用例显式走这一步 —— 配合 setDropPlay，请求确实一条都没回来。
    setDropPlay: on => { dropPlayNow = on === true; },
    // 同一套手法用在别的动作上：dropAction 为 null 时什么都不丢。
    setDropAction: action => { dropActionNow = action ?? null; },
    // 启动阶段整个起不来（列表模块抛异常），面板与结果行必须仍然出现。
    setBreakLists: on => { breakListsNow = on === true; },
    appended,
    // #35：歌词窗口里这些必须全是 0 / 空 —— 建过的节点、存储读写、以及 Worker 说过的话。
    created: () => createdNodes,
    storageOps: () => storageOps,
    runBridgeTimeouts: () => {
      for (const [timerKey, item] of [...timers.entries()]) {
        if (item.ms >= BRIDGE_TIMEOUT_MS) { timers.delete(timerKey); item.fn(); }
      }
    },
    // 假 document 的监听表与 activeElement：document 级键盘行为（#17）只在这里看得见。
    dom: document,
    // 宿主队列的真身：测试直接改它，就等于宿主原生「播放全部」把队列整份换掉。
    songs,
    // #33（7x）：宿主自己的「下一首」快捷键不经过面板任何一个入口 —— 它只是把 player.currentSong
    // 换成另一首。夹具直接替宿主改这一处内部状态（队列、列表、插件的命令一概不碰），
    // 等价于真机上按了一下宿主的切歌键。传 null 表示宿主停在第 0 秒/清空当前曲。
    setCurrent: song => { now = song ? { ...song } : null; playingNow = Boolean(now); stalled = false; spot = 0; },
    // 宿主重画自己的列表 → 页面上出现 DOM 变化 → 观察器回调。真页面由 MutationObserver 触发，
    // 这里由测试显式点一次，避免依赖 jsdom 之外的定时器。
    async tick() { if (observed) observed([]); await flush(); },
    // 只让观察器叫一次，不等 flush：用来在「一次观测还在飞」的窗口里塞进第二次 DOM 变化。
    poke() { if (observed) observed([]); },
    // 结算最早一次被扣住的写入；返回它的消息，方便测试断言「扣住的是哪一次」。
    release: (result = { ok: true }) => { const item = held.shift(); if (!item) return null; item.finish(result); return item.message; },
    // #21：扣住 / 放开 capability 快照应答，用来决定「在飞的 queueOffer 应答」什么时候回来。
    holdSnapshots: on => { holdSnapshots = on === true; },
    pendingSnapshots: () => heldSnapshots.length,
    // ---- #41：在线菜单 ----
    // 宿主渲染出自己的 .context-menu 节点（右键了一行歌）。返回那个节点，测试可以据此断言
    // 我们的项挂在哪个菜单上、被换掉之后旧项有没有跟着消失。
    mountMenu() {
      menuOpens += 1;
      const root = node('div');
      root.className = 'context-menu';
      // 宿主的菜单里本来就有自己的项：够 buildItem 挑一个模板克隆（真实形状：图标 + 文案 + 图标）。
      const list = node('ul');
      const sample = node('li');
      sample.append(node('i'), document.createTextNode('添加到歌单'), node('i'));
      const more = node('li');
      more.append(document.createTextNode('分享'));
      list.append(sample, more);
      root.append(list);
      menuRootNode = root;
      return root;
    },
    // 宿主把菜单关掉：节点从文档上摘下来。
    unmountMenu() { if (menuRootNode) menuRootNode.remove(); menuRootNode = null; },
    menuRoot: () => menuRootNode,
    // #41：每一次真的往菜单里注入都留一条记录（挂到哪个节点、绑的是哪首歌、五个列表名）。
    menuShows: () => menuShows,
    // #43 故事 36：真的点菜单里的一项。与真菜单同一条路径 —— 把这一次展示绑定的
    // bound（hash/name/lease）原样交给 onPick，而不是测试自己另造一个身份。
    pickMenu(index) {
      const show = menuShows[menuShows.length - 1];
      if (!menuHandlers || !show || !show.context) return Promise.resolve(null);
      return menuHandlers.onPick(index, { hash: show.context.hash, name: show.context.name, lease: show.lease });
    },
    // 面板写进 dataset.menu 的那份菜单取证：活跃与否、当前绑的是哪首歌、有没有拿不到上下文。
    menuView: () => { try { return JSON.parse(box.dataset.menu); } catch { return null; } },
    contextCalls: () => contextCalls.length,
    // 让第 n 次上下文询问给出指定答案（null / '' 表示「这一次还没捕获到」）。
    setContextAnswer: fn => { contextAnswerNow = fn ?? null; },
    setContext: value => { contextDefault = value ? { hash: value.hash, name: value.name ?? value.hash } : null; },
    // 扣住 / 放开 context 应答：用来造「应答落地之前菜单已经换成另一个节点」（#41 的迟到应答）。
    holdContext: on => { holdContextNow = on === true; },
    pendingContext: () => heldContext.length,
    releaseContext: function releaseContext() {
      holdContextNow = false;
      const batch = heldContext.splice(0, heldContext.length);
      for (const item of batch) send(item.message, item.result);
      return batch.length;
    },
    // 放开被扣住的应答。顺序可指定：真机上两条观测谁先落地只差一点点时间，
    // 而「取消自己的那次往返」与「取消之后又发起的观测」谁先回来，正是 #21 的分水岭。
    // newest-first（默认）= 后发的那条先落地，也就是观测应答抢在 dismiss 落地之前回来。
    releaseSnapshots: function release(order = 'newest-first') {
      holdSnapshots = false;
      const batch = heldSnapshots.splice(0, heldSnapshots.length);
      if (order === 'newest-first') batch.reverse();
      for (const item of batch) send(item.message, item.result);
      answer();
      return heldSnapshots.length;
    }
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

// #40：首次导入按上限截断时，面板必须把「少了多少首」说出来。
// 只报「已导入 1000 首」会让用户以为整份队列都进来了 —— 静默少存比明确拒绝更糟。
test('a first import the store had to truncate says how many songs stayed behind', async () => {
  const queue = Array.from({ length: 1300 }, (_, index) => ({ hash: 'S' + index, name: 'S' + index }));
  const ui = await panel({ host: { queue, current: { hash: 'S0', name: 'S0' } } });
  const ready = JSON.parse(ui.box.dataset.ready);
  assert.deepEqual(ready.lists.map(list => list.count), [1000, 0, 0, 0, 0]);
  assert.equal(ready.imported.truncated, 300);
  assert.equal(named(ui.box, '宿主队列 1300 首，已保留前 1000 首').length > 0, true, '截断必须说清楚');
  assert.deepEqual(ui.plays, [], '导入与截断都不得打断播放');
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

// ---- 本票（#23）：点歌之后面板立刻显示正在播放，不用再点「刷新」 ----
// 根因：命令开始时 sync() 取到的快照画的是点歌**之前**的当前曲（isolated-lists.mjs:102），
// 而 confirmStarted 通过之后重画的那一次仍然用这份旧快照 —— 用户于是要先点「刷新」才看得见高亮。
test('clicking a song marks that row as playing right away, without pressing refresh', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  // 列表 2 里就是宿主的当前曲 A 加上待点的 Z：改之前 A 高亮，点完 Z 之后该轮到 Z。
  account.lists[1].items.push(online('A'), online('Z'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  await named(ui.box, '列表 2', 'button')[0].click(); await ui.flush();
  assert.equal(named(songRows(ui.box)[0], '（正在播放）').length, 1, '进面板时宿主的当前曲就在高亮');
  assert.equal(named(songRows(ui.box)[1], '（正在播放）').length, 0);
  await named(songRows(ui.box)[1], '• Z', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  assert.deepEqual(painted.effect, { kind: 'play', hash: 'Z' });
  // 整个用例没有点过「刷新」：这一轮重画就必须把刚点的那首算作当前曲。
  assert.deepEqual(painted.currentSong, online('Z'), '点歌成功之后当前曲要当场变成刚点的那首');
  assert.equal(named(songRows(ui.box)[1], '（正在播放）').length, 1, '刚点的那一行要立刻写出「正在播放」');
  assert.equal(named(songRows(ui.box)[1], '正在播放', 'span').length, 1, '右侧的播放标记也要立刻出现');
  assert.equal(named(songRows(ui.box)[0], '（正在播放）').length, 0, '上一首的高亮要立刻撤掉');
  assert.equal(named(songRows(ui.box)[0], '正在播放', 'span').length, 0);
});

// 反向：宿主没真的开播（#18 现场：current 被乐观改成目标歌、位置一动不动）时，
// 当前曲必须保持命令开始时的原值，一行都不许被标成正在播放。
test('a song click the host never really starts leaves the playing highlight exactly where it was', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online('B', 'B'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({
    seed: root,
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } },
    stallPlay: true
  });
  await named(ui.box, '列表 2', 'button')[0].click(); await ui.flush();
  const before = view(ui.box).currentSong;
  assert.deepEqual(before, online('A'), '命令开始时宿主正在放的是 A');
  await named(songRows(ui.box)[0], '• B', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  assert.equal(painted.effect.kind, 'failed', '没出声就是失败');
  assert.equal(painted.effect.reason, 'not-started');
  assert.deepEqual(painted.currentSong, before, '播放失败时当前曲必须保持原值');
  assert.equal(named(ui.box, '（正在播放）').length, 0, '失败时一行都不许被标成正在播放');
  assert.equal(exact(ui.box, '正在播放', 'span').length, 0, '失败时也不许出现播放标记');
  assert.deepEqual(songRows(ui.box).map(row => row.children[0].textContent), ['• B'], '歌曲行维持原样');
});

// 身份判定用的是 `identityOf = item => item.source + ':' + item.id`（isolated.js:253），是 **id** 不是 hash：
// 云盘条目的 id 可以是 kv_id、hash 是音频 hash，两者不是一回事。就地更新当前曲时字段必须照
// describeSong 的形状给全、id 原样带上，否则高亮按 hash 一认就认不出来（本用例钉住这一点）。
test('the playing highlight of a cloud entry follows its id, not its hash', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push({ source: 'cloud', id: 'kv_9', hash: 'H9', name: '云盘 X' });
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  await named(ui.box, '列表 2', 'button')[0].click(); await ui.flush();
  await named(songRows(ui.box)[0], '• 云盘 X', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  assert.deepEqual(painted.effect, { kind: 'play', hash: 'H9' });
  assert.deepEqual(painted.currentSong, { source: 'cloud', id: 'kv_9', hash: 'H9', name: '云盘 X' }, '当前曲按 describeSong 的形状给全字段，id 不许换成 hash');
  assert.equal(named(songRows(ui.box)[0], '（正在播放）').length, 1, '按 id 认得出这一行');
  assert.equal(named(songRows(ui.box)[0], '正在播放', 'span').length, 1);
});

// ---- 本票（#33 / 7x）：宿主自己换歌，面板的「正在播放」要跟着走 ----
// 真机现场：用户按宿主自带的「下一首」快捷键，右侧面板那一行不动，必须点「刷新」才对。
// 根因：`queueTick()` 只问「队列是不是被整份换掉」（isolated.js:708），从不刷新 `view.currentSong`；
// 而 `currentSong` 只在 sync()（打开/刷新/命令开始）与 #23 自己点歌时更新 —— 宿主自己换歌两条都不跑。
// 能力层的 snapshot 本来就带 `current`（capability-main.js:469 → current(host)），
// 所以跟随宿主**不需要**任何新的能力调用：把同一轮 queueOffer 已经拿到的那份快照用起来就行。
const followSeed = () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online('A', 'A'), online('B', 'B'), online('C', 'C'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  return root;
};
const followHost = current => ({ queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }, { hash: 'C', name: 'C' }], current });
// 面板一进页面就停在列表 2（A 正在放），这样三首歌都在同一屏里，行号就是断言里的「第几首」。
const followPanel = async options => {
  const ui = await panel({ seed: followSeed(), host: followHost({ hash: 'A', name: 'A' }), ...options });
  await named(ui.box, '列表 2', 'button')[0].click(); await ui.flush();
  return ui;
};
const storageWrites = ui => ui.messages.filter(message => message.action === 'save' || message.action === 'cover-put').length;

test('a song the host changes by itself moves the playing row, without a refresh and without writing anything', async () => {
  const ui = await followPanel();
  assert.equal(named(songRows(ui.box)[0], '（正在播放）').length, 1, '进面板时宿主的当前曲 A 就在高亮');
  const stored = JSON.stringify(ui.doc());
  const writes = storageWrites(ui);
  // 用户按的是**宿主的**快捷键：宿主只把 player.currentSong 换成 B，不经过面板任何一个入口。
  ui.setCurrent({ hash: 'B', name: 'B' });
  await ui.tick();
  assert.equal(named(songRows(ui.box)[1], '（正在播放）').length, 1, '换歌之后新的一行要立刻标成正在播放');
  assert.equal(named(songRows(ui.box)[1], '正在播放', 'span').length, 1, '右侧的播放标记也要跟过去');
  assert.equal(named(songRows(ui.box)[0], '（正在播放）').length, 0, '上一首的高亮要立刻撤掉');
  assert.equal(named(songRows(ui.box)[0], '正在播放', 'span').length, 0);
  assert.deepEqual(view(ui.box).currentSong, online('B'), '面板记的当前曲要跟着宿主走');
  // 只动显示：存储、当前列表、浏览位置、列表内容一个字节都不许变。
  assert.equal(JSON.stringify(ui.doc()), stored, '宿主换歌不是插件写存储：文档必须原样');
  assert.equal(storageWrites(ui), writes, '一次 save / cover-put 都不许发');
  assert.equal(ui.doc().accounts['900000001'].current, 0, '宿主换歌不是「我们在列表里换位置」');
  assert.equal(ui.doc().accounts['900000001'].browsing, 1);
  assert.deepEqual(ui.doc().accounts['900000001'].lists[1].items.map(item => item.id), ['A', 'B', 'C'], '列表内容不动');
  // 不乐观更新：宿主换歌不是一次播放尝试，既没有 play 也没有 pause，更不写播放记录。
  assert.deepEqual(ui.plays, [], '宿主自己换歌不是插件的播放调用');
  assert.deepEqual(ui.pauses, []);
  // 记录槽本来就是 null（每列表一格）；宿主换歌之后它必须还是 null —— 只有我们自己点歌、
  // 并且确认到真的出声之后才会写记录。
  assert.equal(ui.doc().accounts['900000001'].records[1], null, '没有产生播放记录');
});

test('a native change looks up a missing singer even when a legacy cover is cached', async () => {
  const seed = followSeed();
  seed.accounts['900000001'].current = 1;
  const url = 'https://example.test/cached-cover.jpg';
  const ui = await followPanel({
    seed, covers: { B: { url, at: Date.now() } },
    coverAnswer: () => ({ kind: 'missing', author: 'Singer B' })
  });
  ui.setCurrent({ hash: 'B', name: 'B', metadataMissing: { author: true, img: true } });
  await ui.tick();
  await ui.tick();
  assert.deepEqual(ui.coverCalls, [{ hash: 'B', name: 'B' }]);
  assert.deepEqual(ui.metadataFills, [{ accountId: '900000001', hash: 'B', author: 'Singer B', img: url, whenReady: true }]);
  assert.deepEqual(ui.plays, []);
});

test('a persistent metadata failure gets one retry while the same song remains current', async () => {
  const seed = followSeed();
  seed.accounts['900000001'].current = 1;
  const ui = await followPanel({ seed, coverAnswer: () => ({ kind: 'failed' }) });
  ui.setCurrent({ hash: 'B', name: 'B', metadataMissing: { author: true, img: true } });
  await ui.tick();
  await ui.tick();
  assert.deepEqual(ui.coverCalls.map(call => call.hash), ['B', 'B']);
  assert.deepEqual(ui.metadataFills, []);
  assert.deepEqual(ui.plays, []);
});

test('a failed lookup is not retried after native playback advances without a panel observation', async () => {
  const seed = followSeed();
  seed.accounts['900000001'].current = 1;
  const ui = await followPanel({ seed, coverAnswer: () => ({ kind: 'failed' }) });
  ui.holdCover();
  ui.setCurrent({ hash: 'B', name: 'B', metadataMissing: { author: true, img: true } });
  await ui.tick();
  assert.deepEqual(ui.coverCalls.map(call => call.hash), ['B']);
  ui.setCurrent({ hash: 'C', name: 'C', metadataMissing: { author: true, img: true } });
  ui.releaseCover();
  await ui.flush();
  assert.equal(view(ui.box).currentSong.hash, 'B', 'the panel has not observed the change yet');
  assert.deepEqual(ui.coverCalls.map(call => call.hash), ['B']);
  assert.deepEqual(ui.metadataFills, []);
});

// 反向：`current` 没变就什么都不许画。paint() 整块重建（500 首 ≥1500 节点），
// 而 queueTick 跟着宿主的 DOM 变化跑，一秒能来好几次 —— 每轮无条件重画会把面板拖死。
// 这里直接数 `songs.replaceChildren` 的调用次数，等于数 paint() 被叫了几次。
test('an observation that sees the same current song paints nothing, and one real change paints exactly once', async () => {
  const ui = await followPanel();
  const songs = ui.box.children[3];
  const original = songs.replaceChildren;
  let paints = 0;
  songs.replaceChildren = (...kids) => { paints += 1; original(...kids); };
  await ui.tick(); await ui.tick(); await ui.tick();
  assert.equal(paints, 0, 'current 没变时一轮都不许重画');
  ui.setCurrent({ hash: 'C', name: 'C' });
  await ui.tick();
  assert.equal(paints, 1, '真变了才画，而且只画一次');
  await ui.tick();
  assert.equal(paints, 1, '换过之后再观测到同一首，仍然不许重画');
});

// 宿主把当前曲清空（停止播放）时，「正在播放」标记必须跟着消失，不许留上一首的名字。
test('the host clearing its current song clears the playing row', async () => {
  const ui = await followPanel();
  const stored = JSON.stringify(ui.doc());
  ui.setCurrent(null);
  await ui.tick();
  assert.equal(named(ui.box, '（正在播放）').length, 0, '当前曲空了就一处高亮都不许留');
  assert.equal(exact(ui.box, '正在播放', 'span').length, 0);
  assert.equal(view(ui.box).currentSong, null);
  assert.equal(JSON.stringify(ui.doc()), stored, '清空显示也不许写存储');
  assert.deepEqual(ui.plays, []);
  assert.deepEqual(ui.pauses, []);
});

// 切账号：上一个账号的歌名/高亮一个都不许留到新账号的面板上（代次与列表由会话层管，
// 这里只钉住「当前曲」这一处显示，避免把别人的歌名当成自己的正在播放）。
test('switching accounts drops the previous account song from the panel', async () => {
  const ui = await followPanel();
  assert.equal(named(ui.box, '（正在播放）').length, 1);
  ui.host.accountId = '900000002';
  await ui.tick();
  assert.equal(named(ui.box, '（正在播放）').length, 0, '换了账号就不许再指着上一个账号的歌');
  assert.equal(exact(ui.box, '正在播放', 'span').length, 0);
  assert.equal(view(ui.box).currentSong, null);
  assert.deepEqual(ui.plays, []);
});

// 约束 7：命令在飞期间（这里是保存被扣住的改名命令）落地的观测不许抢着改高亮，
// 否则它会和命令自己那一次重画打架（#23 刚把新点的歌标上，旧观测又按命令开始前的快照改回去）。
test('an observation that lands while a command is in flight does not fight that command', async () => {
  const ui = await followPanel({ holdSave: true });
  // 扣住的保存由测试结算：真的 worker 回的是「代次 + ok」，少了代次会被会话层当成过期写入，
  // 所以这里照着 worker-bridge.txt:108 的形状给（否则测的就不是「命令在飞」，而是「命令被拒」）。
  const drain = async () => {
    let item;
    while ((item = ui.release({ ok: true, generation: ui.doc().active.generation }))) await ui.flush();
  };
  await drain();
  const input = all(ui.box).find(item => item.tagName === 'input');
  input.value = '通勤';
  await named(ui.box, '重命名当前浏览的列表', 'button')[0].click();
  await ui.flush();
  // 改名命令还卡在保存上：此时宿主自己换了歌，观测照常发出并落地。
  ui.setCurrent({ hash: 'B', name: 'B' });
  ui.poke(); await ui.flush();
  assert.equal(named(songRows(ui.box)[0], '（正在播放）').length, 1, '命令在飞时高亮不许被观测改掉');
  assert.equal(named(songRows(ui.box)[1], '（正在播放）').length, 0);
  await drain();
  // 扣住的只是存储应答（holdSave 不会把消息交给真 Worker，所以盘上不会变），
  // 命令本身必须正常落地：结果行还是空的，没有变成「操作失败」。
  assert.equal(ui.box.children[7].textContent, '', '被扣住的命令本身要正常落地，不许被观测搅成失败');
  assert.equal(view(ui.box).effect, null);
  await ui.tick();
  assert.equal(named(songRows(ui.box)[1], '（正在播放）').length, 1, '命令结束后下一轮观测照常跟随宿主');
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
  // #31（7u）：预热删掉之后，「云盘不发请求」只剩播放路径这一处能钉了 —— 见下面的本地歌用例。
  assert.equal(ui.coverPosts(), 0, '云盘歌一次取图都不许发');
  assert.deepEqual(ui.coverCalls, [], '也不许进能力层的 cover 分支');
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

// #15 缺陷 1：宿主「答应了」不等于「开播了」。
// 能力层 play 返回 ok:true，但宿主的当前曲一直没换（断网时 kLoad 失败、宿主自己在重试，
// 调用却先返回）——这条必须报失败，不能写记录、不能提交当前列表，也不能靠暂停掩盖。
test('a play the host accepted but never started is reported as a failure, not a success', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online('B', 'B'));
  account.records[1] = online('B', 'B');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({
    seed: root,
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } },
    playAcceptedOnly: true
  });
  const [listTwo] = named(ui.box, '列表 2', 'button');
  await listTwo.click(); await ui.flush();
  const doc = () => ui.doc().accounts['900000001'];
  const before = {
    items: JSON.stringify(doc().lists[1].items),
    records: JSON.stringify(doc().records),
    current: doc().current,
    stored: JSON.stringify(ui.doc())
  };
  await named(songRows(ui.box)[0], '• B', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  // 播放调用确实发出并被宿主接受了——失败不是因为插件没去播。
  assert.equal(ui.plays.length, 1, '这一首要真的被交给宿主一次');
  assert.equal(painted.effect.kind, 'failed', '宿主没真的开播就不许报成功');
  assert.equal(painted.effect.reason, 'not-started', '失败种类要说明是「没开播」，不是宿主抛错');
  assert.equal(typeof painted.effect.error, 'string');
  assert.match(painted.effect.error, /\p{Script=Han}/u, '原因要是给人看的中文，不许是空串');
  assert.equal(named(ui.box, '播放失败：' + painted.effect.error).length > 0, true, '面板要显示原因（验收 8）');
  assert.equal(JSON.stringify(doc().lists[1].items), before.items, '失败不得删条目、不得改顺序');
  assert.equal(JSON.stringify(doc().records), before.records, '失败不得写播放记录');
  assert.equal(JSON.stringify(ui.doc()), before.stored, '整个存档逐字节不变');
  assert.equal(doc().current, before.current, '失败的播放不提交当前列表变更');
  assert.equal(painted.current, before.current, '界面上也不能显示成已经切过去了');
  assert.deepEqual(ui.pauses, [], '不许靠暂停掩盖没开播');
  assert.equal(view(ui.box).playing, true, '原来在放的歌不许被这次失败打断');
});

// ---- 本票（#18）：只看 current 不够，必须有正向的「在出声」证据 ----
// 宿主的 `currentSong` 是**乐观**写的：`addSongToQueue` 在取到音频 URL 之前就把它改成目标歌
// （源码核对见 docs/validation/ticket-7i-play-confirmation.md）。所以「当前曲 == 目标」和
// 「playing == true」可以同时成立，而一点声音都没有 —— 这就是 7g §C 第 11 项的现场：
// 半断网时 records[0] 被写、error 是 null、面板一片安静。判据因此必须是播放位置在两次采样之间
// 严格递增；位置不动一律判失败。
test('a host that flips the current song but never moves the playback position is a failure', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online('B', 'B'));
  // 这一条已经有播放记录：没播成的那首绝不许把它换掉。
  account.records[1] = online('B', 'B');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({
    seed: root,
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } },
    // 宿主把 current 设成目标歌、playing 也报 true，但播放位置一动不动。
    stallPlay: true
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
  await named(songRows(ui.box)[0], '• B', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  // 播放调用确实发出并被宿主接受了——失败不是因为插件没去播，而是宿主没出声。
  assert.equal(ui.plays.length, 1, '这一首要真的被交给宿主一次');
  assert.equal(painted.effect.kind, 'failed', '位置没动就是没出声，不许报成功');
  assert.equal(painted.effect.reason, 'not-started');
  assert.equal(painted.effect.error, '宿主没有真正开始播放：播放位置没有推进', '要说清楚是哪一步没成');
  assert.equal(named(ui.box, '宿主没有真正开始播放：播放位置没有推进').length > 0, true, '面板必须把这句中文显示出来');
  assert.equal(painted.hint, '播放失败：宿主没有真正开始播放：播放位置没有推进');
  assert.equal(JSON.stringify(ui.doc()), before.stored, '整个存档逐字节不变');
  assert.equal(JSON.stringify(doc().lists[1].items), before.items, '条目逐字节不变');
  assert.equal(JSON.stringify(doc().records), before.records, '记录逐字节不变');
  assert.equal(doc().current, before.current, '失败的播放不提交当前列表变更');
  assert.equal(painted.current, before.current, '界面上也不能显示成已经切过去了');
  assert.equal(JSON.stringify(ui.songs), before.hostQueue, '宿主队列也不许被这次失败改动');
  assert.deepEqual(ui.pauses, [], '不许靠暂停掩盖没开播');
  assert.equal(view(ui.box).playing, true, '原来在放的歌不许被这次失败打断');
});

test('a host whose playback position really advances is confirmed and the record is committed', async () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online('B', 'B'));
  account.records[1] = online('B', 'B');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({
    seed: root,
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  const [listTwo] = named(ui.box, '列表 2', 'button');
  await listTwo.click(); await ui.flush();
  const doc = () => ui.doc().accounts['900000001'];
  await named(songRows(ui.box)[0], '• B', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  // 位置真的在推进 = 真的在出声：必须判成功，而且记录与当前列表都要落。
  assert.deepEqual(painted.effect, { kind: 'play', hash: 'B' }, '真的出声了才判成功');
  assert.equal(painted.hint, '', '成功不显示失败提示');
  assert.equal(painted.current, 1, '点歌把该列表设为当前列表');
  assert.deepEqual(doc().records[1], online('B', 'B'), '确认出声之后才写记录');
  assert.equal(doc().current, 1, '当前列表提交到列表 2');
  assert.deepEqual(ui.plays, [{ source: 'online', id: 'B', hash: 'B', name: 'B' }], '这一首真的被交给宿主一次');
  assert.deepEqual(ui.pauses, []);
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
  let idSeq = 0;
  const messageListeners = [];
  const body = { children: [], append(item) { body.children.push(item); } };
  const document = {
    querySelector: selector => (selector === '[data-moekoe-writable]'
      ? body.children.find(item => 'moekoeWritable' in item.dataset) ?? null
      : null),
    querySelectorAll: () => [],
    createElement: tag => node(tag),
    addEventListener() {},
    removeEventListener() {},
    body,
    documentElement: node('html')
  };
  const window = {
    confirm: () => Boolean(host?.confirmRestore),
    addEventListener: (name, fn) => { if (name === 'message') messageListeners.push(fn); },
    removeEventListener: (name, fn) => { const at = messageListeners.indexOf(fn); if (at >= 0) messageListeners.splice(at, 1); },
    postMessage: message => requests.push(message)
  };
  let observers = 0;
  let observing = 0;
  class MutationObserver { constructor() { observers += 1; } observe() { observing += 1; } disconnect() {} }
  const context = vm.createContext({
    window, document, MutationObserver, Blob,
    URL: { createObjectURL(blob) { host.blob = blob; return 'blob:example'; }, revokeObjectURL() {} },
    location: { hostname: '127.0.0.1', pathname: '/fixture/', origin: 'http://127.0.0.1' },
    chrome: globalThis.chrome, crypto: { randomUUID: () => String(++idSeq) },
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

// ---- 本票（#14）：宿主队列整体替换 → 选取器 → 用户确认后整份覆盖所选列表 ----
// 按类名定位选取器，状态放在 dataset.adopt 这个新字段里。
const adoptBox = box => box.children.find(child => child.className === 'moekoe-panel__adopt');
const adoptState = box => { try { return JSON.parse(box.dataset.adopt); } catch { return null; } };
const tagged = (root, attr) => all(root).filter(item => typeof item.getAttribute === 'function' && item.getAttribute(attr) !== null);
const adoptRows = box => tagged(box, 'data-moekoe-adopt-row');
const adoptSources = box => tagged(box, 'data-moekoe-adopt-source');
const adoptConfirmButton = box => named(box, '同步到这个列表', 'button')[0];

// 五个列表各有点东西，当前列表 2、浏览列表 4：覆盖时这两处都不许动。
const adoptSeed = () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A'), online('B'));
  account.lists[1].items.push(online('C'));
  account.lists[2].items.push(online('D'), online('E'), online('F'));
  account.lists[3].items.push(online('G'));
  account.lists[4].items.push(online('H'), online('I'));
  account.records[2] = online('E');
  account.current = 1;
  account.browsing = 3;
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  return root;
};

test('a native play-all opens the picker, names all five lists and writes nothing before the user confirms', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  const before = JSON.stringify(ui.doc());
  // 宿主原生「播放全部」：整份队列被换掉（不是单曲插入，也不是插件自己发起的 play/append）。
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' }, { hash: 'Z', name: 'Z' });
  await ui.tick();
  const offered = adoptState(ui.box);
  assert.equal(offered.active, true, '宿主把队列整份换掉时要弹选取器');
  assert.equal(offered.count, 3);
  assert.deepEqual(offered.names, ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5'], '要列五个列表的实际名称');
  assert.deepEqual(offered.counts, [2, 1, 3, 1, 2], '每个列表后面要带自己当前的歌曲数');
  assert.equal(offered.pick, null, '还没选就不该有选中项');
  assert.equal(offered.canConfirm, false, '没选列表就不许确认');
  assert.equal(adoptBox(ui.box).hidden, false, '选取器要真的显示出来');
  assert.equal(JSON.stringify(ui.doc()), before, '弹出选取器本身不是写操作：五个列表与记录逐字节不变');
  assert.deepEqual(ui.plays, [], '同步是数据操作，不许顺手开播');
});

test('only the list the user picked is overwritten, and both cursors stay exactly where they were', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' }, { hash: 'Z', name: 'Z' });
  await ui.tick();
  const rows = adoptRows(ui.box);
  assert.deepEqual(rows.map(row => row.textContent), ['列表 1 (2)', '列表 2 (1)', '列表 3 (3)', '列表 4 (1)', '列表 5 (2)'], '选择器列的是实际名称与各自歌曲数');
  await rows[2].click(); await ui.flush();
  assert.equal(adoptState(ui.box).pick, 2);
  assert.equal(adoptState(ui.box).canConfirm, true, '选了列表之后才允许确认');
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  const doc = ui.doc().accounts['900000001'];
  assert.deepEqual(doc.lists[2].items.map(item => item.id), ['X', 'Y', 'Z'], '被选中的列表由新队列整份覆盖');
  assert.deepEqual(doc.lists.map(list => list.items.length), [2, 1, 3, 1, 2], '其余四个列表一个元素都不许动');
  assert.deepEqual(doc.lists[0].items.map(item => item.id), ['A', 'B']);
  assert.deepEqual(doc.lists[4].items.map(item => item.id), ['H', 'I']);
  assert.equal(doc.records[2], null, '原记录曲不在新队列里、前后也没有幸存者时记录必须清空，不许指向索引相同但歌不同的那首');
  assert.equal(doc.current, 1, '选中列表不因为这次选择变成当前列表');
  assert.equal(doc.browsing, 3, '浏览列表也不许改');
  assert.deepEqual(ui.plays, [], '同步不得开播');
  assert.deepEqual(ui.pauses, [], '同步不得暂停');
  assert.equal(named(ui.box, '已同步到「列表 3」').length > 0, true, '结果要写回面板');
  assert.equal(adoptState(ui.box).active, false, '确认之后选取器收起');
});

test('cancelling writes nothing, never repeats itself, and a genuinely new replacement asks again', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  const before = JSON.stringify(ui.doc());
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true);
  // Esc 是明确的取消路径，而且选取器里的按键绝不能冒泡给宿主播放器（PlayerControl 在 document 上注册）。
  let stopped = false;
  let prevented = false;
  adoptBox(ui.box).onkeydown({ code: 'Escape', stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } });
  await ui.flush();
  assert.equal(stopped, true, '选取器里的键盘事件不许冒泡到宿主');
  assert.equal(prevented, true, '取消键不许触发宿主默认行为');
  assert.equal(adoptState(ui.box).active, false, 'Esc 要收起选取器');
  assert.equal(JSON.stringify(ui.doc()), before, '取消不许写任何列表、任何记录');
  assert.equal(named(ui.box, '已取消同步').length > 0, true, '取消要在面板上留一句「已取消同步」');
  // 同一次替换不许再问第二遍。
  await ui.tick(); await ui.tick();
  assert.equal(adoptState(ui.box).active, false, '取消过的同一次替换不许反复弹');
  assert.equal(JSON.stringify(ui.doc()), before);
  // 但换了一份真正不同的队列，还是要问。
  ui.songs.splice(0, ui.songs.length, { hash: 'M', name: 'M' }, { hash: 'N', name: 'N' }, { hash: 'O', name: 'O' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true, '新的一次整体替换要重新问');
  assert.equal(adoptState(ui.box).count, 3);
});

// #21 / 票 7l 的现场：真客户端上按 Esc 取消之后，选取器会自己重新打开并卡住
// （5 次复现 2 次，最长 >30s，得再按一次 Esc 才关）。它不是「取消没生效」，
// 而是取消与在飞应答的先后：Esc 一落，面板立刻清掉 adoptOffer 并异步发 dismissQueue；
// 那条 dismiss 要等一轮 attach/settled 往返才在会话层落地。正好在这段窗口里，先前排队的
// 一次 queueOffer 应答回来了 —— 它看到的是「同一份队列、还没问过」，又把同一份 offer 交回面板，
// 面板因为 adoptOffer 已空就照开不误；之后 queueTick 的 `if (adoptOffer) return` 一路短路，
// 于是再没人关它，提示还停在 dismiss 落地时写的「已取消同步」。
// 这里用扣留/释放把这段先后钉死：先让应答挂起，再按 Esc，最后才放应答回来。
test('a queue reply that lands after Esc never reopens the picker, and later ticks keep it shut', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  const before = JSON.stringify(ui.doc());
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true, '先要有一份真替换把选取器打开');
  const savesBefore = ui.messages.filter(message => message.action === 'save').length;
  // 扣住快照应答：Esc 之后发的那条观测，就挂在飞。
  ui.holdSnapshots(true);
  // 用户就在这个窗口里按了 Esc —— 它自己也要走一轮 attach/settled 的往返才能把「已问过」记下来。
  adoptBox(ui.box).onkeydown({ code: 'Escape', stopPropagation() {}, preventDefault() {} });
  await ui.flush();
  assert.equal(adoptState(ui.box).active, false, 'Esc 当场收起');
  // 收起之后宿主又重画了一次，面板再去观测一眼 —— 这时取消的标记还没落地。
  await ui.tick();
  assert.equal(ui.pendingSnapshots(), 2, '取消的往返与随后的观测都在飞');
  // 现在才放应答回来，而且让后发的观测抢在取消之前落地：真机上就这点先后。
  ui.releaseSnapshots();
  await ui.flush();
  assert.equal(adoptState(ui.box).active, false, '取消之后才回来的应答不许把选取器重新打开');
  assert.deepEqual(adoptRows(ui.box), [], '弹窗不该留下任何列表行');
  assert.equal(named(ui.box, '已取消同步').length > 0, true, '提示仍是「已取消同步」');
  assert.equal(JSON.stringify(ui.doc()), before, '取消之后落地的一切都不许写存储');
  assert.equal(ui.messages.filter(message => message.action === 'save').length, savesBefore, '一个写入都不许发出去');
  // 再推两拍：陈旧的那份 offer 不许把选取器叫回来，也不许把 queueTick 永久短路。
  await ui.tick(); await ui.tick();
  assert.equal(adoptState(ui.box).active, false, '再推 tick 也不许重开');
  assert.equal(JSON.stringify(ui.doc()), before);
});

// #21 的另一半：取消只作废「这一次」替换。宿主队列真的又换了一份（新的 queueKey）时，
// 那是新事件，仍然要问 —— 而且这时候选取器必须是活的（数字是新的、确认能真的同步进去）。
// 修复前失败的方式不是「不弹」，而是「卡在旧的那份上」：陈旧 offer 一回来就占了 adoptOffer，
// queueTick 从此短路，新队列再多变化都进不了弹窗，用户看到的是旧数字、确认还会被拒。
test('after a cancel, a genuinely different queue still opens a usable picker', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true);
  const cancelledKey = adoptState(ui.box).key;
  ui.holdSnapshots(true);
  adoptBox(ui.box).onkeydown({ code: 'Escape', stopPropagation() {}, preventDefault() {} });
  await ui.flush();
  await ui.tick();
  ui.releaseSnapshots();
  await ui.flush();
  // 宿主真的换了一份完全不同的队列：这是新事件，必须重新问（修复前这里会一直停在旧那份的 2 首上）。
  ui.songs.splice(0, ui.songs.length, { hash: 'M', name: 'M' }, { hash: 'N', name: 'N' }, { hash: 'O', name: 'O' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true, '新的一次整体替换要重新弹');
  assert.equal(adoptState(ui.box).count, 3, '数字要是新队列的 3 首，不是取消掉的那份的 2 首');
  assert.notEqual(adoptState(ui.box).key, cancelledKey, '弹的必须是新那份，不是取消掉的那份');
  // 而且它得是活的：选一个列表确认下去，新队列真的写进去。
  const rows = adoptRows(ui.box);
  await rows[2].click(); await ui.flush();
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  const doc = ui.doc().accounts['900000001'];
  assert.deepEqual(doc.lists[2].items.map(item => item.id), ['M', 'N', 'O'], '新队列能正常同步进去');
  assert.equal(adoptState(ui.box).active, false, '同步之后收起');
});

// 全份 test:all 里抓到的第二条现场（295/296 那次：`Timed out waiting for diagnostic session` 等重开超时）：
// 宿主重画列表叫了一次观测，而面板那次观测还在飞（等 MAIN 的 snapshot 往返），
// `queueTick` 的 `if (queueTickBusy) return` 就把这一次 DOM 变化直接丢了；
// 等它在飞的应答落地时带回来的是**换队列之前**的队列，被作废标记正确拒收之后，
// 再没有人重新观测 —— 选取器于是不弹，直到用户碰巧再触发一次 DOM 变化。
// 这里把「在飞 → 换队列 → 释放」固定成确定顺序，并且释放之后**不再**点任何 tick，
// 模拟真机上换完之后那段安静时间。
test('a queue change that lands while an observation is in flight is not swallowed', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true, '先要有一份真替换把选取器打开');
  const cancelledKey = adoptState(ui.box).key;
  ui.holdSnapshots(true);
  adoptBox(ui.box).onkeydown({ code: 'Escape', stopPropagation() {}, preventDefault() {} });
  await ui.flush();
  assert.equal(adoptState(ui.box).active, false, 'Esc 当场收起');
  // 收起之后宿主重画了一次 → 面板发起一次观测，这条应答被扣住，也就是「在飞」。
  ui.poke();
  await ui.flush();
  assert.equal(ui.pendingSnapshots() > 0, true, '得有一次观测真的在飞');
  // 就在它飞着的时候，宿主又整份换了一份完全不同的队列，并且又重画了一次。
  ui.songs.splice(0, ui.songs.length, { hash: 'M', name: 'M' }, { hash: 'N', name: 'N' }, { hash: 'O', name: 'O' });
  ui.poke();
  await ui.flush();
  // 现在才让在飞的应答落地：它带的是换队列之前的那一份，必须被拒收。
  ui.releaseSnapshots();
  await ui.flush();
  // 之后没有任何 DOM 变化 —— 新那份队列必须已经被问过。
  assert.equal(adoptState(ui.box).active, true, '在飞观测期间换的新队列被吞掉了：选取器再也没弹');
  assert.equal(adoptState(ui.box).count, 3, '要问的是新队列那 3 首，不是换之前的两首');
  assert.notEqual(adoptState(ui.box).key, cancelledKey, '弹的必须是新那份，不是取消掉的那份');
});

// #32（7v）决定（用户 2026-11-17）：DOM 观测加 300ms 去抖。
// 宿主自己重画一次列表会带来成串的 DOM 变化；每一条都立刻走一趟能力往返，等于让宿主替我们
// 白忙一阵（真机现场就是审计表第 4 行）。去抖只改**触发端**：窗口内的多条变化只换来一次观测；
// 在飞/待办那一层的合流（#21）原样保留，不靠它代替去抖。
test('a burst of DOM changes inside 300ms produces exactly one observation', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }] } });
  ui.clearSnapshotPosts();
  ui.poke(); ui.poke(); ui.poke();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.snapshotPosts(), 0, '去抖窗口之内一条观测都不许发出去');
  assert.equal(ui.timerScheduled.includes(300), true, '去抖窗口就是 300ms');
  await ui.flush();
  assert.equal(ui.snapshotPosts(), 1, '三条挤在一起的变化只问一次');
  // 窗口过后新来的变化照常观测：去抖不能把观测彻底关掉。
  ui.poke();
  await ui.flush();
  assert.equal(ui.snapshotPosts(), 2, '下一批变化要重新观测，去抖不是停摆');
});

// #17 的现场：#16 在真客户端按 Esc 时看到的是 `escSeen: 1`（按键确实到了页面），但选取器没关。
// 原因是键盘监听只挂在选取器自身上，而焦点从没进过选取器 —— 用户点完宿主的「播放全部」，
// 焦点还留在宿主那一侧。元素级监听仍要保留（选取器自己的按键不许冒给宿主），但它单独存在时形同虚设。
test('Escape closes the picker first, then collapses the list and returns Escape to the host', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  const before = JSON.stringify(ui.doc());
  // 宿主 PlayerControl 在 document 上、冒泡阶段注册 keydown：照原样摆一个，看它会不会收到 Esc。
  const hostKeys = [];
  const hostBubble = event => hostKeys.push(String(event.code || event.key || ''));
  const press = code => {
    const seen = { stopped: false, prevented: false };
    const event = { code, key: code, stopPropagation() { seen.stopped = true; }, preventDefault() { seen.prevented = true; } };
    // 捕获阶段先跑（document 捕获 → 目标 → 冒泡），这正是真浏览器里两种监听的先后。
    for (const entry of ui.dom.listeners.filter(item => item.name === 'keydown' && item.capture)) entry.fn(event);
    if (!seen.stopped) hostBubble(event);
    return seen;
  };
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' });
  await ui.tick();
  const box = adoptBox(ui.box);
  assert.equal(adoptState(ui.box).active, true, '先要弹出选取器');
  assert.equal(box.tabIndex, -1, '选取器要能被聚焦（div 默认拿不到键盘）');
  assert.equal(box.focused, true, '弹出来的时候要自己 focus()，否则焦点还在宿主那边');
  assert.equal(ui.dom.activeElement, box, '焦点必须真的落在选取器上');
  const bound = ui.dom.listeners.filter(entry => entry.name === 'keydown');
  assert.equal(bound.length, 1, '弹窗开着时 document 上只该有我们这一个 keydown 监听');
  assert.equal(bound[0].capture, true, '要挂在捕获阶段：宿主的监听在冒泡阶段，冒泡会输给它');
  // 别的键不许被吞：宿主的播放快捷键还得照常可用。
  const other = press('KeyX');
  assert.equal(other.stopped, false, '不是 Esc 的键不许拦');
  assert.deepEqual(hostKeys, ['KeyX'], '别的键要原样交给宿主');
  // 焦点在别处时按的 Esc —— 就是 #16 现场按的那个键。
  const esc = press('Escape');
  await ui.flush();
  assert.equal(esc.stopped, true, 'Esc 要 stopPropagation，否则宿主的 PlayerControl 也会拿到');
  assert.equal(esc.prevented, true, 'Esc 要 preventDefault');
  assert.deepEqual(hostKeys, ['KeyX'], 'Esc 不许再传到宿主那里');
  assert.equal(adoptState(ui.box).active, false, 'Esc 必须等同点「取消」');
  assert.equal(JSON.stringify(ui.doc()), before, 'Esc 取消不许写任何列表、任何记录');
  assert.equal(named(ui.box, '已取消同步').length > 0, true, '取消要在面板上留一句「已取消同步」');
  assert.equal(ui.box.dataset.collapsed, 'false', '关闭选取器后列表继续展开');
  assert.equal(press('Escape').stopped, true, '第二次 Esc 收起列表');
  assert.equal(ui.box.dataset.collapsed, 'true');
  assert.equal(ui.dom.activeElement.className, 'moekoe-panel__handle');
  assert.deepEqual(ui.dom.listeners.filter(entry => entry.name === 'keydown'), [], '列表收起后移除监听');
  assert.equal(press('Escape').stopped, false, '收起后 Esc 归宿主');
  assert.deepEqual(hostKeys, ['KeyX', 'Escape'], '关掉之后宿主要能收到 Esc');
  assert.equal(adoptState(ui.box).active, false);
});

test('a queue that only gained one song never opens the picker and never writes', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  const before = JSON.stringify(ui.doc());
  ui.songs.push({ hash: 'C', name: 'C' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, false, '单曲插入不是整体替换，不该弹选取器');
  assert.equal(JSON.stringify(ui.doc()), before, '单曲插入不许写任何列表');
});

test('a play the plugin itself started never looks like a replacement', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  const before = JSON.stringify(ui.doc());
  // 种子里浏览的是列表 4，先浏览列表 1 才能点到 A（点列表名只换浏览，不改当前列表）。
  await named(listRows(ui.box)[0], '列表 1', 'button')[0].click(); await ui.flush();
  await named(songRows(ui.box)[0], '• A', 'button')[0].click(); await ui.flush();
  await ui.tick();
  assert.equal(adoptState(ui.box).active, false, '插件自己发起的播放不许被误判成宿主替换队列');
  assert.equal(ui.plays.length, 1);
  // 只有当前列表的记录变了（宿主真的开播），条目一首都没多。
  assert.equal(ui.doc().accounts['900000001'].records[0].id, 'A');
  assert.deepEqual(ui.doc().accounts['900000001'].lists[0].items.map(item => item.id), ['A', 'B']);
  assert.notEqual(JSON.stringify(ui.doc()), before, '记录确实更新了');
});

test('a queue over the limit is explained and the confirm button stays disabled', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }] } });
  const before = JSON.stringify(ui.doc());
  const many = Array.from({ length: 1001 }, (unused, at) => ({ hash: 'H' + at, name: 'H' + at }));
  ui.songs.splice(0, ui.songs.length, ...many);
  await ui.tick();
  const offered = adoptState(ui.box);
  assert.deepEqual(offered.tooMany, { count: 1001, limit: 1000 }, '超限要按整份算，不许截断成 1000');
  assert.equal(offered.count, 1001);
  assert.equal(named(ui.box, '无法同步').length > 0, true, '要说明超过上限无法同步');
  assert.equal(adoptConfirmButton(ui.box).disabled, true, '超限时确认按钮必须禁用');
  await adoptRows(ui.box)[0].click(); await ui.flush();
  assert.equal(adoptState(ui.box).canConfirm, false, '就算选了列表也不许确认');
  assert.equal(adoptConfirmButton(ui.box).disabled, true);
  assert.equal(JSON.stringify(ui.doc()), before, '超限时一个字段都不许写');
});

test('a cross-source hash inside the new queue needs an explicit source choice before anything is written', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }] } });
  const before = JSON.stringify(ui.doc());
  ui.songs.splice(0, ui.songs.length, { hash: 'dup', name: '在线那首' }, { hash: 'dup', fileid: 7, isCloud: true, name: '云盘那首' });
  await ui.tick();
  const offered = adoptState(ui.box);
  assert.deepEqual(offered.conflict, { hash: 'dup', sources: ['online', 'cloud'] }, '同 hash 跨来源要显式选，不许静默合并');
  await adoptRows(ui.box)[0].click(); await ui.flush();
  assert.equal(adoptState(ui.box).canConfirm, false, '还没选来源就不许确认');
  assert.deepEqual(adoptSources(ui.box).map(button => button.getAttribute('data-moekoe-adopt-source')), ['online', 'cloud']);
  await adoptSources(ui.box)[1].click(); await ui.flush();
  assert.equal(adoptState(ui.box).canConfirm, true, '选定来源之后才允许确认');
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  assert.deepEqual(
    ui.doc().accounts['900000001'].lists[0].items,
    [{ source: 'cloud', id: 'dup', hash: 'dup', name: '云盘那首' }],
    '只采用用户选定的那一个来源'
  );
  assert.notEqual(JSON.stringify(ui.doc()), before, '确认之后确实落地');
});

test('a replacement confirmed after the account switched is refused and the picker closes itself', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }], accountId: '900000001' } });
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true);
  const oldBefore = JSON.stringify(ui.doc().accounts['900000001']);
  // 弹窗到确认之间切了账号：旧租约必须被拒，旧账号的列表一个字段都不许动。
  ui.host.accountId = '900000002';
  await adoptRows(ui.box)[2].click(); await ui.flush();
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  assert.equal(JSON.stringify(ui.doc().accounts['900000001']), oldBefore, '切账号后的确认不许写进旧账号');
  assert.deepEqual(ui.doc().accounts['900000002'].lists.map(list => list.items.length), [0, 0, 0, 0, 0], '更不许写进新账号');
  assert.equal(named(ui.box, '账号已切换').length > 0, true, '失败原因要显示出来');
});

// #17 的现场之二（#16 B 节）：用户在选取器里点确认时，宿主队列又换了一次（面板还没观察到），
// 会话层按 key 复查后拒绝。拒绝本身是对的（保护逻辑一个字都不许改），错的是**说给人听的话**：
// 当时面板把整个结果对象当文案糊在 output 里、hint 一个字没有，弹窗也停在旧数字上。
test('a refused adoption is explained in Chinese, refreshes the five counts and the N, and keeps the picker open', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  const before = JSON.stringify(ui.doc());
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' }, { hash: 'Z', name: 'Z' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true);
  assert.equal(adoptState(ui.box).count, 3);
  assert.deepEqual(adoptState(ui.box).counts, [2, 1, 3, 1, 2]);
  assert.deepEqual(
    adoptRows(ui.box).map(row => row.textContent),
    ['列表 1 (2)', '列表 2 (1)', '列表 3 (3)', '列表 4 (1)', '列表 5 (2)'],
    '弹窗里先画的是打开那一刻的数字'
  );
  // 弹窗开着的时候，面板上先排着的一次「移除」落地了：正在浏览的列表 4 从 1 首变 0 首。
  // 弹窗里那五个数字是打开那一刻画的，此刻已经过期（真机同形：保存慢一拍，或另一个入口写过）。
  await named(ui.box, '移除', 'button')[0].click(); await ui.flush();
  assert.equal(ui.doc().accounts['900000001'].lists[3].items.length, 0, '这次移除确实落地了');
  assert.deepEqual(adoptState(ui.box).counts, [2, 1, 3, 1, 2], '弹窗里还挂着过期的旧数字');
  // 还没确认，宿主把队列又整份换了一次，而且这次变化面板**还没观察到**：确认必然被按 key 拒绝。
  ui.songs.splice(0, ui.songs.length, { hash: 'M', name: 'M' }, { hash: 'N', name: 'N' });
  await adoptRows(ui.box)[2].click(); await ui.flush();
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  const refused = view(ui.box);
  assert.equal(refused.ok, false, '这次确认必须被拒');
  assert.equal(refused.kind, 'stale', '拒绝要带可判定的类别，面板才知道怎么解释');
  assert.equal(refused.error, '队列已变化：拒绝同步', '原始原因照旧留在结果里供调试');
  // 用户看到的必须是中文短句：不许是 JSON，也不许把内部措辞「拒绝同步」直接甩出来。
  const hintText = String(ui.box.children[1].textContent);
  const outputText = String(ui.box.children[7].textContent);
  assert.equal(hintText.includes('宿主队列已变化，已取消本次同步；请重新选择列表'), true, '__hint 要写清一句话');
  for (const text of [hintText, outputText]) {
    assert.equal(text.includes('{'), false, '用户文案里不许出现 JSON');
    assert.equal(text.includes('拒绝同步'), false, '用户文案里不许出现内部措辞');
  }
  // 弹窗留在原地，并且五个数字与「用这 N 首」的 N 都换成现状。
  const offered = adoptState(ui.box);
  assert.equal(offered.active, true, '拒绝之后弹窗要留着，让用户重新选');
  assert.equal(offered.count, 2, 'N 要重读成当前队列的 2 首');
  assert.deepEqual(offered.counts, [2, 1, 3, 0, 2], '五个列表的数字要按现状重读（列表 4 已经是 0 首）');
  assert.deepEqual(
    adoptRows(ui.box).map(row => row.textContent),
    ['列表 1 (2)', '列表 2 (1)', '列表 3 (3)', '列表 4 (0)', '列表 5 (2)'],
    '弹窗里那五个数字要重画'
  );
  assert.equal(String(adoptBox(ui.box).children[1].textContent).includes('用这 2 首'), true, '「用这 N 首」的 N 也要跟着换');
  assert.equal(offered.pick, null, '重新选：旧的列表选择不许留着');
  assert.equal(JSON.stringify(ui.doc().accounts['900000001'].lists.map(list => list.items.length)), JSON.stringify([2, 1, 3, 0, 2]), '被拒的确认一个字段都不许写');
  // 拒绝不是死路：按重读后的现状选一次，就能落地。
  await adoptRows(ui.box)[0].click(); await ui.flush();
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  assert.deepEqual(ui.doc().accounts['900000001'].lists[0].items.map(item => item.id), ['M', 'N'], '重选之后按当前队列整份覆盖');
  assert.equal(named(ui.box, '已同步到「列表 1」').length > 0, true);
  assert.equal(adoptState(ui.box).active, false, '成功之后弹窗收起');
  assert.notEqual(JSON.stringify(ui.doc()), before);
});

// ---- #24（7o）：选取器的失败说明与取消回执不许常驻状态行 ----
// 现场（2026-11-17 真机截图）：一次「整体替换」被正确拒绝之后，那句
// 「宿主队列已变化，已取消本次同步；请重新选择列表」就一直挂在面板上 ——
// 之后点列表、点歌、刷新、重命名，它都在（用户原话「右下角那行一直没清」）。
// 根因不是文案，是生命周期：paint() 的提示链里 adoptProblem / adoptNotice 只有
// 「打开新选取器」与「重新选行」两条清空路径，而且两条都在弹窗那一侧；adoptNotice
// 干脆只被覆盖、从来没被主动清过。于是一次选取器动作的结论绑死了整块面板的常驻状态。
// 修法是给它们一个确定性生命周期（不用定时器，只认命令完成这个事件）：
// ①下一条成功命令（result.ok === true）完成后清掉；②打开新选取器时两个都清；
// ③「播放失败：…」「保存失败：…」是持久事实，一律不许被顺手清掉。
//
// #25（7q）：名字要对得上行号 —— children[1] 是标题下第二行的**状态行**（hint），
// 真正的底部那行是 children[7] 的 **output**（最近一次命令的直接结果）。
// 旧的 `bottomHint` 读的是 children[1]，名字却叫 bottom，本票把它清算成 `hintOf`。
const hintOf = box => String(box.children[1].textContent);
const outputOf = box => String(box.children[7].textContent);

// 列表 4 故意一首都不放：点它的「从上次歌曲播放」只会得到 effect.kind === 'hint'。
const adoptSeedWithEmptyFourth = () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A'), online('B'));
  account.lists[1].items.push(online('C'));
  account.lists[2].items.push(online('D'), online('E'), online('F'));
  account.lists[4].items.push(online('H'), online('I'));
  account.records[2] = online('E');
  account.current = 1;
  account.browsing = 3;
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  return root;
};

test('a refused adoption stops occupying the state line after the next successful command', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' }, { hash: 'Z', name: 'Z' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true);
  // 弹窗开着的时候宿主又整份换了一次队列（面板还没观察到）：这次确认必然被按 key 拒绝。
  ui.songs.splice(0, ui.songs.length, { hash: 'M', name: 'M' }, { hash: 'N', name: 'N' });
  await adoptRows(ui.box)[2].click(); await ui.flush();
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  assert.equal(view(ui.box).kind, 'stale', '先要真的被拒');
  assert.equal(hintOf(ui.box).includes('宿主队列已变化，已取消本次同步；请重新选择列表'), true, '被拒的当下要把话说清楚');
  // 用户放弃这次同步，转去点面板上的列表名 —— 这是一次货真价实的成功命令。
  await named(listRows(ui.box)[0], '列表 1', 'button')[0].click(); await ui.flush();
  assert.equal(view(ui.box).browsing, 0, '点列表名把浏览切到列表 1：这一次是成功命令');
  assert.equal(hintOf(ui.box).includes('宿主队列已变化'), false, '被拒说明只属于那一次选取器动作，下一条成功命令之后不该还占着底部');
  assert.equal(hintOf(ui.box), '', '这一轮没有别的话要说，底部提示行就该空着');
});

test('the cancel receipt leaves the state line after the next successful command', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true);
  adoptBox(ui.box).onkeydown({ code: 'Escape', stopPropagation() {}, preventDefault() {} });
  await ui.flush();
  assert.equal(hintOf(ui.box), '已取消同步', '取消当场就要留下回执，不许延后到下一次命令');
  await named(listRows(ui.box)[1], '列表 2', 'button')[0].click(); await ui.flush();
  assert.equal(hintOf(ui.box).includes('已取消同步'), false, '回执只属于那一次选取器动作');
  assert.equal(hintOf(ui.box), '');
});

// 空列表点「从上次歌曲播放」拿到的是 effect.kind === 'hint'（列表为空），会话层照样返回
// ok: true —— 它就是一次成功命令，同样要清掉上一轮的「已取消同步」。这条语义在这里钉死，
// 免得以后有人把 hint 当成「没有成功」，让它绕过清理、又把回执留在面板上。
test('an empty-list hint is still a successful command, so it clears the previous cancel receipt', async () => {
  const ui = await panel({ seed: adoptSeedWithEmptyFourth(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' });
  await ui.tick();
  adoptBox(ui.box).onkeydown({ code: 'Escape', stopPropagation() {}, preventDefault() {} });
  await ui.flush();
  assert.equal(hintOf(ui.box), '已取消同步');
  // 直接点列表 4 的「从上次歌曲播放」：中间不许先点列表名，否则那一次浏览自己就把回执清了。
  await named(listRows(ui.box)[3], '从上次歌曲播放', 'button')[0].click(); await ui.flush();
  const painted = view(ui.box);
  // 成功路径写的是 {accountId,current,browsing,lists,effect,…} 这一形；失败路径写的是原始结果对象。
  assert.equal(Array.isArray(painted.lists), true, '空列表提示走的也是成功路径');
  assert.deepEqual(painted.effect, { kind: 'hint', hint: '列表为空' }, '这一次的效果是 hint，不是失败');
  assert.equal(hintOf(ui.box).includes('已取消同步'), false, '成功命令（哪怕是 hint）都要清掉上一轮的回执');
  // #43 故事 13：改前这里只断言状态行为空 —— 可「整个面板一个字都没有」正是规格说反的做法，
  // 于是就把 bug 固化成了期望。状态行仍按职责表留空（它只说持久事实），但结果行必须说话。
  assert.equal(hintOf(ui.box), '');
  assert.equal(outputOf(ui.box).includes('空'), true, '空列表要在结果行说一句中文');
});

// #43 故事 13：点空列表的「从上次歌曲播放」不能一点声音都没有。
// 它本来就是一次成功命令（会话层回 effect.kind === 'hint'），所以回执写在结果行 ——
// 「最近一次命令的直接结果」这一处；存活规则直接沿用 #25 的「下一条成功命令清掉」，不另造一套。
test('an empty list says so in the output row, and the next successful command clears it', async () => {
  const ui = await panel({ seed: adoptSeedWithEmptyFourth(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  await named(listRows(ui.box)[3], '从上次歌曲播放', 'button')[0].click(); await ui.flush();
  const notice = outputOf(ui.box);
  assert.equal(notice.includes('空'), true, '空列表要在结果行说一句中文');
  assert.equal(notice.includes('{'), false, '结果行不许是一段 JSON');
  assert.equal(notice.includes('}'), false);
  assert.equal(notice.includes('"'), false);
  assert.deepEqual(view(ui.box).effect, { kind: 'hint', hint: '列表为空' }, '这一轮的效果就是「列表为空」');
  // 再点一个非空列表：浏览同样是一次成功命令，上一条回执就该过期。
  await named(listRows(ui.box)[0], '列表 1', 'button')[0].click(); await ui.flush();
  assert.equal(view(ui.box).browsing, 0);
  assert.equal(outputOf(ui.box), '', '下一条成功命令之后，空列表那句提示要消失');
});

// ---- 本票（#25 / 7q）：两行文字的职责 ----
// 状态行（hint, children[1]）说状态：播放失败 / 保存失败 / 选取器刚给出的结果 / 首次导入。
// 结果行（output, children[7]）说**最近一次命令的直接结果**：成功必须清空，失败必须说人话。
//
// 旧用例（下面这条）是假阳性：它第二次点的是**另一首歌**，夹具照样让播放失败，
// 于是 view.effect.kind 仍然是 'failed'、提示自然还在 —— 它从来没有覆盖
// 「一条真正成功的、非播放的命令之后，失败事实还在不在」。这条改成点「刷新」：
// 那一次命令不产生任何播放效果（effect 不是 failed），清空逻辑一定跑过一遍。
const playFailureSeed = () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A', 'A'), online('B', 'B'));
  account.current = 0;
  account.browsing = 0;
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  return root;
};
const PLAY_FAILED = '在线接口不可用：宿主请求失败（net::ERR_INTERNET_DISCONNECTED）';

test('a play failure survives a successful command that is not a play', async () => {
  const ui = await panel({
    seed: playFailureSeed(),
    host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }], current: { hash: 'A', name: 'A' } },
    failPlay: { error: PLAY_FAILED }
  });
  await named(songRows(ui.box)[0], '• A', 'button')[0].click(); await ui.flush();
  const failedText = '播放失败：' + PLAY_FAILED;
  assert.equal(hintOf(ui.box), failedText, '失败要当场说出来，而且要说人话');
  assert.equal(view(ui.box).effect.kind, 'failed');
  // 刷新：一次货真价实的成功命令，而且它**不产生播放效果** —— 所以它一定走的是
  // 「成功路径 + 清空/重画」那一支，不再像旧用例那样被第二条失败的播放蒙混过去。
  await named(ui.box, '刷新', 'button')[0].click(); await ui.flush();
  assert.equal(Array.isArray(view(ui.box).lists), true, '刷新必须真的成功');
  assert.notEqual(view(ui.box).effect && view(ui.box).effect.kind, 'failed', '这一次不是播放，更不可能是播放失败');
  assert.equal(view(ui.box).effect, null, '刷新没有播放效果，结果里就是空的');
  assert.equal(hintOf(ui.box), failedText, '普通成功命令不许把「播放失败：…」清掉');
});

test('a play failure goes away once a later play really starts', async () => {
  const ui = await panel({
    seed: playFailureSeed(),
    host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }], current: { hash: 'A', name: 'A' } },
    failPlay: { error: PLAY_FAILED }
  });
  await named(songRows(ui.box)[0], '• A', 'button')[0].click(); await ui.flush();
  assert.equal(hintOf(ui.box).startsWith('播放失败：'), true, '先要真的失败一次');
  // 宿主恢复了：再播一次，这次真的开播（确认窗口由 flush() 走完）。
  ui.setFailPlay(null);
  await named(songRows(ui.box)[0], '• A', 'button')[0].click(); await ui.flush();
  assert.equal(view(ui.box).effect.kind, 'play', '这一次宿主真的开播了');
  assert.equal(hintOf(ui.box).includes('播放失败'), false, '下一次播放成功之后，上一条「播放失败：…」必须消失');
});

test('a save failure survives a successful command and goes away after a real save', async () => {
  const ui = await panel({
    seed: playFailureSeed(),
    host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }], current: { hash: 'A', name: 'A' } },
    refuseSave: true
  });
  ui.box.children[4].value = '改过的名字';
  await named(ui.box, '重命名当前浏览的列表', 'button')[0].click(); await ui.flush();
  assert.equal(hintOf(ui.box), '保存失败：配额已满：拒绝写入', '保存失败要当场说出来');
  // 刷新：一次真正的成功命令，但它**不是**保存类操作，失败事实必须留着。
  await named(ui.box, '刷新', 'button')[0].click(); await ui.flush();
  assert.equal(Array.isArray(view(ui.box).lists), true, '刷新必须真的成功');
  assert.equal(hintOf(ui.box), '保存失败：配额已满：拒绝写入', '成功刷新不许把「保存失败：…」清掉');
  // 存储恢复正常，再做一次真的落地成功的保存：这一次才轮到它消失。
  ui.setRefuseSave(false);
  ui.box.children[4].value = '再改一次';
  await named(ui.box, '重命名当前浏览的列表', 'button')[0].click(); await ui.flush();
  assert.equal(view(ui.box).save, null, '这一次保存真的成功了');
  assert.equal(hintOf(ui.box).includes('保存失败'), false, '成功保存之后，「保存失败：…」必须消失');
});

test('the picker keeps its own notice inside the same round', async () => {
  const cancelled = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  cancelled.songs.splice(0, cancelled.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' }, { hash: 'Z', name: 'Z' });
  await cancelled.tick();
  assert.equal(adoptState(cancelled.box).active, true);
  adoptBox(cancelled.box).onkeydown({ code: 'Escape', stopPropagation() {}, preventDefault() {} });
  await cancelled.flush();
  assert.equal(hintOf(cancelled.box), '已取消同步', '选取器刚给出的回执必须在自己那一轮里就在（#24 keepAdopt）');
  assert.equal(outputOf(cancelled.box), '', '回执是状态，不是命令结果，不该写到结果行上');

  const adopted = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  // 先让宿主整份换一次队列，选取器才会弹；随后不改队列直接确认 —— key 对得上，这次一定会落地。
  adopted.songs.splice(0, adopted.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' }, { hash: 'Z', name: 'Z' });
  await adopted.tick();
  assert.equal(adoptState(adopted.box).active, true);
  await adoptRows(adopted.box)[0].click(); await adopted.flush();
  await adoptConfirmButton(adopted.box).click(); await adopted.flush();
  assert.equal(hintOf(adopted.box).includes('已同步到'), true, '同步成功的回执也要在自己那一轮里就在（#24 keepAdopt）');
  assert.equal(outputOf(adopted.box), '', '同步成功是状态，不是可读的失败原因，结果行要空着');
});

// ---- 本票（#25 / 7q）：结果行（output）的失败/成功两条路径 ----
// 现场（真机，见 ticket-7p-real-round3.md D 节）：一次「整体替换」被正确拒绝之后，
// 那句中文说明被写进了 output，而**成功路径从来不写 output** —— 于是它永久占住了结果行，
// 点列表名、刷新、重命名都清不掉。修法是：成功路径显式清空，失败路径照旧写人话。
test('a refusal line in the output row is cleared by the next successful command', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' }, { hash: 'Z', name: 'Z' });
  await ui.tick();
  assert.equal(adoptState(ui.box).active, true);
  // 弹窗开着的时候宿主又整份换了一次队列（面板还没观察到）：这次确认必然被按 key 拒绝。
  ui.songs.splice(0, ui.songs.length, { hash: 'M', name: 'M' }, { hash: 'N', name: 'N' });
  await adoptRows(ui.box)[2].click(); await ui.flush();
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  assert.equal(view(ui.box).kind, 'stale', '先要真的被拒');
  assert.equal(outputOf(ui.box).includes('宿主队列已变化'), true, '被拒的当下结果行要显示可读原因');
  // 点列表名：一次货真价实的成功命令（只浏览，不播放，也没有失败的机会）。
  await named(listRows(ui.box)[0], '列表 1', 'button')[0].click(); await ui.flush();
  assert.equal(view(ui.box).browsing, 0, '点列表名把浏览切到列表 1：这一次是成功命令');
  assert.equal(outputOf(ui.box), '', '成功命令之后结果行必须清空，不许留着上一次的拒绝说明');
  assert.equal(hintOf(ui.box).includes('宿主队列已变化'), false, '同一句话不许从结果行搬到状态行上常驻');
});

test('the output row explains a refusal in readable Chinese', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, { hash: 'X', name: 'X' }, { hash: 'Y', name: 'Y' }, { hash: 'Z', name: 'Z' });
  await ui.tick();
  ui.songs.splice(0, ui.songs.length, { hash: 'M', name: 'M' }, { hash: 'N', name: 'N' });
  await adoptRows(ui.box)[2].click(); await ui.flush();
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  const refused = view(ui.box);
  assert.equal(refused.ok, false, '这一次必须是失败命令');
  assert.equal(refused.kind, 'stale');
  const text = outputOf(ui.box);
  assert.equal(text.includes('宿主队列已变化'), true, '结果行要看见「宿主队列已变化」这句人话');
  for (const bad of ['{', '}', '拒绝同步']) {
    assert.equal(text.includes(bad), false, '结果行不许出现 ' + bad + '：' + JSON.stringify(text));
  }
});

// #25（7q）补：桥根本不应答时，失败必须看得见。
// 此前 command() 的 catch 只写 box.dataset.view 就 return：不写结果行、不重画、也不更新
// playProblem。于是用户点了歌，5 秒超时之后面板上**什么都没变** —— 结果行被成功路径清成空、
// hint 停在上一条内容、高亮不动。这正好是本票要消灭的那类「失败了却什么都不说」。
// 5s 的等待在夹具里由可推进的假时钟承担（runBridgeTimeouts），不真的 sleep 六秒。
test('a bridge that never answers a play says so on both lines instead of going silent', async () => {
  const seed = playFailureSeed();
  const ui = await panel({
    seed,
    host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }], current: { hash: 'A', name: 'A' } }
  });
  ui.setDropPlay(true);
  // 存档的「改前」快照：一次没送达的播放绝不许动它（规格 16/18）。
  const before = structuredClone(ui.doc());
  await named(songRows(ui.box)[1], '• B', 'button')[0].click(); await ui.flush();
  // 桥还没超时：这一轮命令还在等，结果行不该先编出什么来。
  assert.equal(outputOf(ui.box), '', '桥还没超时之前，结果行不该先写点什么');
  ui.runBridgeTimeouts(); await ui.flush();
  const text = outputOf(ui.box);
  assert.equal(text.startsWith('操作失败：'), true, '桥不应答必须给用户一句话，而不是把结果行留成空');
  assert.equal(text.includes('与页面通信超时'), true, '超时要说明是「与页面通信」超时，并给出下一步：' + JSON.stringify(text));
  for (const bad of ['{', '}', '"']) {
    assert.equal(text.includes(bad), false, '结果行不许出现 ' + bad + '：' + JSON.stringify(text));
  }
  assert.equal(hintOf(ui.box).includes('播放失败：'), true, '这是一次播放尝试，状态行也要说实话：' + JSON.stringify(hintOf(ui.box)));
  const failed = view(ui.box);
  assert.equal(failed.ok, false, 'dataset.view 的既有形状（{ok:false,error}）不许改');
  assert.equal(typeof failed.error, 'string');
  // 一次没送达的播放，绝不能改动存档、也不能动宿主队列（规格 16/18）。
  assert.deepEqual(ui.doc(), before, '播放没有真的发生，存档一个字节都不许变');
  assert.deepEqual(ui.songs.map(song => song.hash), ['A', 'B'], '宿主队列一个字节都不许动');
  assert.deepEqual(ui.plays, [], '桥把请求吞了，宿主根本没收到这次播放');
});

// 第三条「失败了却不说话」的路径：桥把**非播放**命令的那次读取吞掉。
// command() 的 catch 里给 playProblem 赋值是有条件的（requested.kind === 'play'），
// 所以这里同时验证两件事：结果行要说超时，状态行的「播放失败：…」一个字节都不许动。
test('a non-play command that times out explains itself in the output row and leaves the failure line alone', async () => {
  const ui = await panel({
    seed: playFailureSeed(),
    host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }], current: { hash: 'A', name: 'A' } },
    failPlay: { error: PLAY_FAILED }
  });
  await named(songRows(ui.box)[0], '• A', 'button')[0].click(); await ui.flush();
  const failedText = '播放失败：' + PLAY_FAILED;
  assert.equal(hintOf(ui.box), failedText, '先要真的失败一次，才谈得上「不许清掉」');
  const before = structuredClone(ui.doc());
  // 刷新是一条非播放命令，它要读 snapshot；桥这次把 snapshot 整个吞掉。
  ui.setDropAction('snapshot');
  await named(ui.box, '刷新', 'button')[0].click(); await ui.flush();
  assert.equal(outputOf(ui.box), '', '桥还没超时之前，结果行不该先编出什么来');
  ui.runBridgeTimeouts(); await ui.flush();
  const text = outputOf(ui.box);
  // 列表层把这次超时 catch 成了 {ok:false,error}，走的是「被拒」那一支，所以结果行是
  // 一句可读中文，和别的被拒命令一样不带前缀（票面第二条测试的同一套判据）。
  assert.equal(text.includes('与页面通信超时'), true, '非播放命令超时也要在结果行说话，并且翻成中文：' + JSON.stringify(text));
  assert.equal(text.includes('bridge timeout'), false, '内部英文短语不许漏到面板上：' + JSON.stringify(text));
  for (const bad of ['{', '}', '"']) {
    assert.equal(text.includes(bad), false, '结果行不许出现 ' + bad + '：' + JSON.stringify(text));
  }
  // 反向证据：这不是一次播放尝试，状态行的播放失败必须原样留着。
  assert.equal(hintOf(ui.box), failedText, '非播放命令超时不许改写状态行上的「播放失败：…」');
  const failed = view(ui.box);
  assert.equal(failed.ok, false, 'dataset.view 的既有形状（{ok:false,error}）不许改');
  assert.equal(typeof failed.error, 'string');
  assert.deepEqual(ui.doc(), before, '命令没成功，存档一个字节都不许变');
});

// 第二条路径：start() 整个 reject（列表模块自己抛），面板连挂都没挂上。
// 此前只写 dataset.ready —— 用户看到的是「界面上什么都没出现」，结果行也永远读不到。
test('a start() that rejects still mounts the panel and says so in the output row', async () => {
  const ui = await panel({ seed: playFailureSeed(), host: { queue: [], current: null }, breakLists: true });
  const text = outputOf(ui.box);
  assert.equal(text.startsWith('列表读取失败：'), true, '启动失败也要在结果行说一句人话：' + JSON.stringify(text));
  assert.equal(text.includes('列表模块没有起来'), true, '要带上真正的原因：' + JSON.stringify(text));
  for (const bad of ['{', '}', '"']) {
    assert.equal(text.includes(bad), false, '结果行不许出现 ' + bad + '：' + JSON.stringify(text));
  }
  assert.equal(ui.appended.includes(ui.box), true, '面板必须真的挂出来，否则这句话写在看不见的地方');
  assert.equal(JSON.parse(ui.box.dataset.ready).ok, false, 'dataset.ready 的 {ok:false,error} 形状不许改');
});

// 第三条路径的另一种形状：连第一次读取（open 内部的 snapshot）都超时。
// 列表层 catch 后把 message 原样塞进 result.error，于是这里拿到的是字符串 'bridge timeout'，
// 修之前它会原样出现在结果行（英文、没有下一步）。
test('a bridge that never answers the first read says so in Chinese, not "bridge timeout"', async () => {
  const ui = await panel({
    seed: playFailureSeed(),
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } },
    dropAction: 'snapshot'
  });
  ui.runBridgeTimeouts(); await ui.flush();
  const text = outputOf(ui.box);
  assert.equal(text.startsWith('列表读取失败：'), true, '第一次读取失败也要说一句人话：' + JSON.stringify(text));
  assert.equal(text.includes('bridge timeout'), false, '内部英文短语不许漏到面板上：' + JSON.stringify(text));
  assert.equal(text.includes('与页面通信超时'), true, '超时要翻成中文并给出下一步：' + JSON.stringify(text));
  assert.equal(ui.appended.includes(ui.box), true, '面板必须挂出来');
});

// ---- 票 #27（7s）：播放条封面 ----
// 宿主播放条只认 currentSong.img，而点歌走的是 addSongToQueue(hash, name, img, author)：
// 不把封面交进去，用户看到的就是默认占位图。取图通道与判定规则的单测在
// test/cover-store.test.mjs（规则层）与 test/cover-capability.test.mjs（MAIN 桥）里，
// 这一组测的是隔离层：什么时候去取、取不到时播放还成不成、拿到之后交给宿主什么。
const COVER_URL = 'http://imge.kugou.com/stdmusic/480/20250125/20250125121812555268.jpg';

// 已登录、已导入、列表 2 里有一首在线歌 Z 的最小存档。
function coverSeed(name = 'Z') {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(online(name));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  return root;
}

// 点开列表 2 再点那首歌：和用户的操作顺序一样，走的是面板上真实的点击。
async function playSecondList(ui, name = 'Z') {
  const [second] = named(ui.box, '列表 2');
  await second.click(); await ui.flush();
  const [song] = named(ui.box, name, 'button');
  await song.click(); await ui.flush();
}

test('a cached cover reaches the host without another fetch', async () => {
  const ui = await panel({
    seed: coverSeed(),
    covers: { Z: { url: COVER_URL, at: Date.now() } },
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.deepEqual(ui.coverCalls, [], '缓存命中就不许再发取图请求');
  assert.deepEqual(ui.plays, [{ source: 'online', id: 'Z', hash: 'Z', name: 'Z', img: COVER_URL }], '封面要随播放交给宿主');
  assert.equal(outputOf(ui.box), '', '取图是后台的事，不许写进结果行');
});

test('a fetched cover is stored in its own key and handed to the host', async () => {
  const ui = await panel({
    seed: coverSeed(),
    coverAnswer: () => ({ kind: 'cover', url: COVER_URL, author: '任贤齐' }),
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.deepEqual(ui.coverCalls, [{ hash: 'Z', name: 'Z' }], '缓存里没有时才取图，载荷只有 hash 与歌名');
  assert.equal(ui.plays[0].img, COVER_URL, '取到的封面要交给宿主播放条');
  const stored = ui.covers();
  assert.equal(typeof stored?.Z?.at, 'number', '缓存要记时间戳（TTL 与淘汰都靠它）');
  assert.equal(stored.Z.url, COVER_URL);
  assert.equal(stored.Z.singer, '任贤齐', '歌手名取自响应，缺失时不影响封面');
  // 播放路径的预算必须是 600ms：真机实测慢的时候 3.2s，等不起；
  // 常见响应 38–150ms，600ms 足够。这个数字不靠注释记，靠定时器日志钉住。
  assert.equal(ui.timerScheduled.includes(600), true, '取图要给 600ms 预算');
  // 列表条目一个字段都不许多：封面只进 covers 键（票面的「不做」清单）。
  assert.deepEqual(Object.keys(ui.doc().accounts['900000001'].lists[1].items[0]).sort(), ['hash', 'id', 'name', 'source']);
});

test('a cover that never answers (over the 600ms budget) still plays, quietly', async () => {
  // 真机实测：该接口慢的时候能到 3.2s，而播放路径只给 600ms。
  // 超时是正常情况：播放照常、结果行干净、**不写负缓存**（超时不能证明「这首没有封面」）。
  const ui = await panel({
    seed: coverSeed(),
    dropAction: 'cover',
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  const [second] = named(ui.box, '列表 2');
  await second.click(); await ui.flush();
  const [song] = named(ui.box, 'Z', 'button');
  await song.click(); await ui.flush();
  // #31（7u）：画列表不再预热，所以这里唯一可能发出的 cover 请求就是点播这一条。
  assert.equal(ui.coverPosts(), 1, '点歌要真的发出一次取图（它没回来，所以只能数发出去的那一侧）');
  assert.deepEqual(ui.plays, [{ source: 'online', id: 'Z', hash: 'Z', name: 'Z' }], '超时也要照常开播，只是没有封面');
  assert.deepEqual(view(ui.box).effect, { kind: 'play', hash: 'Z' });
  assert.equal(outputOf(ui.box), '', '超时不许在结果行留话');
  assert.equal(ui.covers(), undefined, '超时绝不写负缓存');
});

test('an answer with an empty image is remembered as "no cover" and not asked again', async () => {
  const ui = await panel({
    seed: coverSeed(),
    coverAnswer: () => ({ kind: 'missing' }),
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.equal(ui.plays[0].img, undefined, '没有封面就不许编一个地址出来');
  assert.equal(ui.covers()?.Z?.url, null, 'image 为空是唯一可信的「确实没有」，记成负缓存');
  assert.equal(typeof ui.covers().Z.at, 'number');
});

// ---- 票 #51 返工（真机）：负缓存只许记「确证没有」，且中毒条目要能自愈 ----
// 现场（真机文档 §7，commit b46ea1f）：歌「成立措、勒毛索南卓玛 - 金山之家」（C552DCBA…）点播后
// 播放条仍是 `MoeJue`。那一次 /privilege/lite 只回了 [OK]（无 image、无 singername），
// 旧规则把它判成 missing，顺手写了 `{at, url:null}` 的负缓存（miss TTL 7 天）——
// 接口后来恢复了这首歌也不会再被问一次。同页另一首「南措卓玛 - 章盖糌粑」接口给了 singername，歌手正常。
test('a response that says nothing about the image is not written down as "no cover"', async () => {
  const ui = await panel({
    seed: coverSeed(),
    coverBody: { status: 1, data: [{}] },
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.equal(ui.coverCalls.length, 1, '这一次确实问了');
  assert.equal(ui.covers(), undefined, '「这次没说」不等于「没有」：一个字段都不许写进缓存');
  assert.equal(ui.plays[0].img, undefined);
});

test('an explicitly empty image is still recorded as "no cover", as before', async () => {
  const ui = await panel({
    seed: coverSeed(),
    coverBody: { status: 1, data: [{ info: { image: '' } }] },
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.equal(ui.covers()?.Z?.url, null, '明确空串仍然是可信的「确实没有」');
  assert.equal(typeof ui.covers().Z.at, 'number');
});

test('a poisoned negative entry without a singer is retried once and healed', async () => {
  const ui = await panel({
    seed: coverSeed(),
    covers: { Z: { url: null, at: Date.now() } },
    coverAnswer: () => ({ kind: 'cover', url: COVER_URL, author: '任贤齐' }),
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.equal(ui.coverCalls.length, 1, '中毒的旧条目要再试一次，不能永远不问（只一次，与没缓存时一样）');
  assert.deepEqual(
    ui.plays,
    [{ source: 'online', id: 'Z', hash: 'Z', name: 'Z', img: COVER_URL, author: '任贤齐' }],
    '这次拿到的歌手要一起交给宿主'
  );
  assert.equal(ui.covers().Z.url, COVER_URL, '取到就覆盖旧的负缓存');
  assert.equal(ui.covers().Z.singer, '任贤齐');
});

test('a poisoned entry that still cannot be resolved is left alone, not re-poisoned', async () => {
  const at = Date.now() - 60_000;
  const ui = await panel({
    seed: coverSeed(),
    covers: { Z: { url: null, at } },
    coverBody: { status: 1, data: [{ info: null }] },
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.equal(ui.coverCalls.length, 1, '还是要试一次');
  assert.equal(ui.covers().Z.at, at, '取不到就保持原样：不写新的负缓存，也不刷新时间戳');
  assert.equal(ui.plays[0].img, undefined);
});

test('a negative entry that already carries a singer is still a hit', async () => {
  const ui = await panel({
    seed: coverSeed(),
    covers: { Z: { url: null, at: Date.now(), singer: '俞灏明' } },
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.deepEqual(ui.coverCalls, [], '有 singer 的负缓存仍然是命中：封面没有，歌手已经有答案了');
  assert.deepEqual(
    ui.plays,
    [{ source: 'online', id: 'Z', hash: 'Z', name: 'Z', author: '俞灏明' }],
    '歌手照样交给宿主，不需要再问一次'
  );
});

// #51 返工二的真机现场：`/privilege/lite?hash=C552DCBA…` 回了 singername，只是 image 是空串。
// 这一条从应答一路钉到缓存，再从缓存钉到下一次播放：四处（规则层 → 桥应答 → 负缓存 → 第 4 参）。
test('an empty image still brings the singername home, and it survives into the next play', async () => {
  const singer = '成立措、勒毛索南卓玛';
  const first = await panel({
    seed: coverSeed(),
    coverBody: { status: 1, data: [{ singername: singer, info: { image: '' } }] },
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(first);
  assert.equal(first.coverCalls.length, 1, '这一次确实问了封面');
  assert.deepEqual(
    first.plays,
    [{ source: 'online', id: 'Z', hash: 'Z', name: 'Z', author: singer }],
    '没有封面也要把歌手交给宿主 —— 播放条只认这个第 4 参'
  );
  const stored = first.covers()?.Z;
  assert.equal(stored.url, null, '封面是明确没有');
  assert.equal(stored.singer, singer, '同一条记录里的歌手要落进负缓存');
  assert.equal(typeof stored.at, 'number');

  // 第二次播放同一首：负缓存里有歌手，就不许再问一次，第 4 参仍然是它。
  const second = await panel({
    seed: coverSeed(),
    covers: first.covers(),
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(second);
  assert.deepEqual(second.coverCalls, [], '上次已经问过了：负缓存带 singer 就是命中');
  assert.deepEqual(
    second.plays,
    [{ source: 'online', id: 'Z', hash: 'Z', name: 'Z', author: singer }],
    '第 4 参还是它'
  );
});

// 旧版本写歪的 `{url:null}` 没有 singer：它记的是「这次响应什么都没说」，不是「确实没有」。
// 这条钉住「老条目下次播放仍按未命中处理、重取一次」——升级之后不需要用户清缓存。
test('an old negative entry without a singer is still retried once (no cache clearing needed)', async () => {
  const at = Date.now() - 60_000;
  const ui = await panel({
    seed: coverSeed(),
    covers: { Z: { url: null, at } },
    coverBody: { status: 1, data: [{ singername: '刘嘉亮', info: { image: '' } }] },
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.equal(ui.coverCalls.length, 1, '老条目要再问一次，用户不必手清缓存');
  assert.deepEqual(
    ui.plays,
    [{ source: 'online', id: 'Z', hash: 'Z', name: 'Z', author: '刘嘉亮' }],
    '这一次拿到的歌手立刻可用'
  );
  assert.equal(ui.covers().Z.singer, '刘嘉亮', '重取之后负缓存条目补上了歌手');
  assert.notEqual(ui.covers().Z.at, at, '取到了新的答案就刷新时间戳');
});
// ---- 票 #51（7y）：播放条的歌手 ----
// 现场：点播后播放条把歌手显示成 `MoeJue`（宿主自己的兜底串，bundle 偏移 557923）。
// 宿主只认 currentSong.author，而 `addSongToQueue(hash, name, img, author)` 的第 4 参就是它；
// 我们一直没交（#22 只在宿主队列里恰好有这一首时才补得上），于是回落到宿主的兜底。
//
// 歌手有两个现成的只读取处，都在点播路径上本来就会碰到：
//   ① 封面缓存里的 `singer`（/privilege/lite 的 singername，命中时零成本）；
//   ② 这一轮取图响应里的 singername（未命中时顺手拿到，不额外请求）。
// 两处都没有就是没有：载荷里**不出现** author 键，绝不拿空串或占位符冒充（与 #22 的封面同规矩）。
test('a cached singer is handed to the host with the play, without another fetch', async () => {
  const ui = await panel({
    seed: coverSeed(),
    covers: { Z: { url: COVER_URL, at: Date.now(), singer: '任贤齐' } },
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.deepEqual(ui.coverCalls, [], '缓存命中就不许再发取图请求');
  assert.deepEqual(
    ui.plays,
    [{ source: 'online', id: 'Z', hash: 'Z', name: 'Z', img: COVER_URL, author: '任贤齐' }],
    '歌手与封面一起交给宿主播放条'
  );
});

test('the singername from this very fetch is handed to the host too, and only one request is made', async () => {
  const ui = await panel({
    seed: coverSeed(),
    coverAnswer: () => ({ kind: 'cover', url: COVER_URL, author: '任贤齐' }),
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.equal(ui.coverCalls.length, 1, '一次点播只发一次取图，不许为歌手再问一次');
  assert.equal(ui.plays[0].author, '任贤齐', '响应里的 singername 就是第 4 参');
  assert.equal(ui.covers().Z.singer, '任贤齐', '同时留在缓存里，下次点播不用再问');
});

test('没有歌手就一个 author 键都不传：空串等于替用户编了一个歌手', async () => {
  const ui = await panel({
    seed: coverSeed(),
    covers: { Z: { url: COVER_URL, at: Date.now() } },
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.equal(Object.hasOwn(ui.plays[0], 'author'), false, '没有歌手时载荷里不许有 author');
  assert.equal(ui.plays[0].img, COVER_URL, '封面照常给');
});

test('超过 600ms 的有效应答在开播后仍缓存歌手封面，并只请求补齐当前曲一次', async () => {
  const ui = await panel({
    seed: coverSeed(),
    coverAnswer: () => ({ kind: 'cover', url: COVER_URL, author: '任贤齐' }),
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  ui.holdCover();
  await playSecondList(ui);
  assert.deepEqual(view(ui.box).effect, { kind: 'play', hash: 'Z' }, '等待结束后已有完整的成功播放流程');
  assert.equal(ui.plays[0].author, undefined);
  assert.equal(ui.covers(), undefined);
  ui.releaseCover();
  await ui.flush();
  assert.deepEqual(ui.metadataFills, [{ accountId: '900000001', hash: 'Z', img: COVER_URL, author: '任贤齐' }]);
  assert.equal(ui.covers().Z.singer, '任贤齐');
  assert.equal(ui.covers().Z.url, COVER_URL);
  assert.equal(ui.coverPosts(), 1, '迟到的原应答仍然可用，不必重发');
  assert.equal(ui.plays.length, 1, '补显示信息不能重新播放');
});

test('取图超时只是没有歌手：播放照常，缓存里也不会多出一条脏歌手', async () => {
  const ui = await panel({
    seed: coverSeed(),
    dropAction: 'cover',
    host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } }
  });
  await playSecondList(ui);
  assert.equal(ui.plays.length, 1, '超时照样开播');
  assert.equal(Object.hasOwn(ui.plays[0], 'author'), false, '超时不许编歌手');
  assert.deepEqual(view(ui.box).effect, { kind: 'play', hash: 'Z' });
  assert.equal(outputOf(ui.box), '', '超时不许在结果行留话');
  assert.equal(ui.covers(), undefined, '超时绝不写缓存（正负都不写）');
});

test('browsing lists asks for no covers at all: fetching happens only when a song is played', async () => {
  // #31（7u）：用户决定取消后台预热。真机实测（#30）：打开一个 491 首、尚未预热的列表会连发
  // 约 49 次 /privilege/lite、持续约 53 秒 —— 「只在播放时读取就行了」。
  // 所以画列表、切列表、打开含本地歌的列表，**一条 cover 请求都不许发出去**，
  // 缓存也不许因为「看了一眼列表」而多出记录，结果行更不能因此留话。
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  for (const hash of ['P1', 'P2', 'P3']) account.lists[1].items.push(online(hash));
  account.lists[2].items.push(local('LOCAL_A', '本地 A'), online('P4'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  // 画一次带三首在线歌的列表、画一次带本地歌的列表、再切回来：都是「看一眼」，不是「播放」。
  for (const name of ['列表 2', '列表 3', '列表 1', '列表 2']) {
    const [list] = named(ui.box, name);
    await list.click(); await ui.flush();
  }
  assert.deepEqual(ui.coverCalls, [], '画列表/切列表一条取图请求都不许发');
  assert.equal(ui.coverPosts(), 0, '连请求都不许发到 MAIN 那一侧');
  assert.equal(ui.covers(), undefined, '没播放就不许有封面缓存写入');
  assert.equal(outputOf(ui.box), '', '取图是播放路径上的事，不许写进结果行');
});

test('playing a local song never asks for a cover: that path has its own metadata', async () => {
  // 合并时被抓到的缺陷：本地歌也被送去 /privilege/lite 取封面。
  // 那条接口只认在线 hash；本地 hash 打过去多半回 200 + 空 image，会写脏 7 天负缓存，
  // 还会让播放路径白等到预算用完。本地歌的封面由宿主自己的入口负责，不在这条路径上。
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[1].items.push(local('LOCAL_A', '本地 A'));
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  const ui = await panel({ seed: root, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  const [second] = named(ui.box, '列表 2');
  await second.click(); await ui.flush();
  const [song] = named(ui.box, '本地 A', 'button');
  await song.click(); await ui.flush();
  assert.deepEqual(ui.plays, [{ source: 'local', id: 'LOCAL_A', hash: 'LOCAL_A', name: '本地 A' }], '本地歌照常播放');
  assert.deepEqual(view(ui.box).effect, { kind: 'play', hash: 'LOCAL_A' }, '结果仍是播放成功，不是超时');
  // #31（7u）：画列表与点播都不许发：本地歌没有一条能走 /privilege/lite。
  assert.equal(ui.coverPosts(), 0, '本地歌一次取图都不许发');
  assert.deepEqual(ui.coverCalls, [], '也不许进能力层的 cover 分支');
});

// ---- #41：右键菜单拿到的到底是哪一首歌 ----
//
// 真机现场：右键「一生有你」，点「列表 4」，写进去的是上一次右键的「晴天」。
// 这一层的原因不是菜单模块记错了身份（那个由 test/menu-lists.test.mjs 钉住），
// 而是 menuTick 在「菜单已经出现在页面上」与「MAIN 回答这一次右键是哪首歌」之间
// 有两个可以出错的窗口：第一次右键时上下文还没捕获到（于是静默没有插件项），
// 以及应答在路上的时候用户关了菜单又开了另一个（迟到的应答被挂到新菜单上）。

test('a menu whose context was not captured yet gets one more chance instead of no item at all', async () => {
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  // 真机时序：宿主的菜单节点先出现，MAIN 侧的包装要到宿主真正调用 openContextMenu 之后才记下这首歌。
  ui.setContextAnswer(count => (count === 1 ? null : { hash: 'MENU_A', name: '菜单里的歌' }));
  const root = ui.mountMenu();
  ui.poke();
  await ui.flush();

  assert.equal(ui.contextCalls(), 2, '第一次没拿到上下文时要再问一次，而不是一次就放弃');
  assert.equal(ui.menuShows().length, 1, '重试之后必须把插件项挂上');
  assert.equal(ui.menuShows()[0].root, root, '挂在宿主真渲染出来的那个菜单节点上');
  assert.equal(ui.menuShows()[0].context.hash, 'MENU_A', '绑的是这次右键的那首歌');
  assert.equal(ui.menuView().contextMissing, false);
  assert.deepEqual(ui.menuShows()[0].names, ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5']);
});

test('an answer that arrives after the menu was replaced never lands on the new menu', async () => {
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  // 第一次右键：请求发出去了，MAIN 的应答还没回来。
  ui.setContext({ hash: 'OLD_SONG', name: '上一次右键的歌' });
  ui.holdContext(true);
  const first = ui.mountMenu();
  ui.poke();
  await ui.flush();
  assert.equal(ui.pendingContext(), 1, '这一条应答被扣在手里');

  // 用户关掉菜单，又右键了另一首：页面上的 .context-menu 已经是另一个节点。
  ui.unmountMenu();
  ui.setContext({ hash: 'NEW_SONG', name: '这一次右键的歌' });
  const second = ui.mountMenu();
  ui.releaseContext();
  await ui.flush();

  assert.equal(first.isConnected, false);
  assert.equal(ui.menuShows().length, 0, '迟到的应答不许把上一首挂到此刻屏幕上的菜单里');
  assert.equal(
    ui.menuShows().filter(show => show.root === second && show.context?.hash === 'OLD_SONG').length,
    0,
    '新菜单上一次都不许被上一次右键的身份染上'
  );

  // 下一次观测问到的才是这一首歌。
  ui.poke();
  await ui.flush();
  assert.equal(ui.menuShows().length, 1);
  assert.equal(ui.menuShows()[0].root, second);
  assert.equal(ui.menuShows()[0].context.hash, 'NEW_SONG', '挂上去的必须是屏幕上这首歌');
});

// #41 返工（真机）：取不到上下文时，上一行的身份还留在 dataset.menu 里。
//
// 现场：右键「发如雪原唱」那一次菜单只有宿主 3 项（hasPlugin:false、contextMissing:true），
// 而 ctxHash 却是上一行「华旦 - 富饶之地」的 hash。菜单模块的 current 没被清掉，
// 取证读到的就是上一次注入绑的那首。这一条必须清干净——只要身份还留在面板上，
// 将来任何一个重试恰好补上插件项，用户点下去写的就是上一行那首歌。
test('a menu whose context could not be captured drops the previous song instead of keeping it', async () => {
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });

  // 第一次右键：正常拿到身份，插件项挂上了。
  ui.setContext({ hash: 'SONG_A', name: '上一行那首歌' });
  ui.mountMenu();
  ui.poke();
  await ui.flush();
  assert.equal(ui.menuShows().length, 1, '第一次右键要先把项挂上，这条用例才有对照');
  assert.equal(ui.menuView().context.hash, 'SONG_A');

  // 第二次右键：宿主换了菜单节点，而这一次的身份没有捕获到。
  ui.unmountMenu();
  ui.setContext(null);
  const second = ui.mountMenu();
  ui.poke();
  await ui.flush();

  assert.equal(ui.menuShows().filter(show => show.root === second).length, 0, '拿不到身份时一项都不许加');
  assert.equal(ui.menuView().contextMissing, true, '要如实记下这一次没拿到身份');
  assert.equal(ui.menuView().context, null, '不许把上一行那首歌的身份留在菜单取证里');
  assert.equal(ui.menuView().seen, null, '也不许留上一次问到的影子');
  assert.equal(ui.menuView().active, false, '拿不到身份的菜单上不该还有我们的一项');
});

// #41 返工：真机上「有些行始终没有插件项」，到底是包装没被调用，还是载荷里没有可用身份，
// 面板取证必须能分开说清楚——所以把能力层的返回原样记下来（错误的照写，空的就是空）。
test('what the bridge answered about a missing context is recorded as it came', async () => {
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  ui.setContextAnswer(() => ({
    hash: '', name: '',
    capture: { calls: 7, rejected: 3, reason: 'no-hash', keys: 'OriSongName,FileHash,mvhash' }
  }));
  ui.mountMenu();
  ui.poke();
  await ui.flush();

  const probe = ui.menuView().probe;
  assert.ok(probe, '拿不到上下文时也要把能力层的返回记下来，不然真机上没得查');
  assert.equal(probe.ok, true);
  assert.equal(probe.context, null);
  assert.equal(probe.asked, 3, '记下这一次一共问了几回（1 次 + 重试 2 次）');
  assert.equal(probe.capture.reason, 'no-hash', '包装拒绝的原因要原样带回来');
  assert.equal(probe.capture.keys, 'OriSongName,FileHash,mvhash', '载荷有哪些字段也要带回来，但不带值');
});

// #41 返工：这一条是把「写错歌」的地雷堵死。
//
// 真机上有的右键根本没经过我们的包装（宿主走了别的一条路），MAIN 手里留的还是上一次的身份。
// 只要重试窗口里恰好问到它，就会把上一行那首歌挂到这一次的菜单上——用户点下去写错歌。
// 判据：这一次右键有没有让包装的调用计数增长；没有增长就说明这个身份不是本次的，宁可没有项。
test('a context captured for an earlier menu is never used for the one on screen', async () => {
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });

  ui.setContext({ hash: 'SONG_A', name: '上一行那首歌' });
  ui.mountMenu();
  ui.poke();
  await ui.flush();
  assert.equal(ui.menuShows().length, 1);

  // 第二次右键：宿主没有经过包装（invocations 停在 1），MAIN 手里还是上一首。
  ui.unmountMenu();
  ui.setContextAnswer(() => ({ hash: 'SONG_A', name: '上一行那首歌', invocations: 1 }));
  const second = ui.mountMenu();
  ui.poke();
  await ui.flush();

  assert.equal(
    ui.menuShows().filter(show => show.root === second).length,
    0,
    '这一次右键没经过包装时，宁可没有插件项，也绝不许把上一首挂上去'
  );
  assert.equal(ui.menuView().contextMissing, true);
  assert.equal(ui.menuView().context, null);
});

// #41 返工（真机）：守卫把插件项自己删掉了。
//
// 现场：右键后 1-3 ms 宿主菜单出现（contextMissing:true），约 1 s 后插件项出现（context 是该行正确 hash），
// 再约 1 s 后插件项消失（active:false、context:null、contextMissing:true），capture.calls 不再增长。
// 机制：我们插进去的那一项本身也是 childList 变化，300 ms 去抖的 observe 事务又跑了一遍 menuTick；
// 那一拍没有新的宿主右键，`invocations` 没涨，于是被「不许用上一次的身份」守卫当成过期身份撤掉。
//
// 这一拍不是新的右键：同一个菜单节点、我们的项还在，就只能刷新取证，不能重新注入、也不能撤。
test('our own injected item does not look like a new right-click and must not remove itself', async () => {
  const ui = await panel({ host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  ui.setContext({ hash: 'SONG_A', name: '这一行那首歌' });
  const root = ui.mountMenu();
  ui.poke();
  await ui.flush();
  assert.equal(ui.menuShows().length, 1, '第一次观测要把项挂上，这条用例才有对照');
  assert.equal(ui.menuView().active, true);

  // 我们自己的注入让观察器再响一次：没有新的右键，也没有新的身份。
  ui.poke();
  await ui.flush();

  assert.equal(ui.menuView().active, true, '插件项不许自己消失');
  assert.equal(ui.menuView().contextMissing, false, '这一拍不是「拿不到身份」');
  assert.equal(ui.menuView().context.hash, 'SONG_A', '身份仍是这一行那首，不许被清空');
  assert.equal(ui.menuShows().filter(show => show.root === root).length, 1, '同一行不许被重复注入');
  assert.equal(ui.contextCalls(), 1, '同一个菜单节点、项还在时，连能力往返都不该再发一次');
});

// ---- #35：歌词是宿主的第二个 BrowserWindow，同一个 dist/index.html，只是 hash 不同 ----
//
// 现场的机制（源码确认，见 docs/validation/ticket-7x3-lyrics-window.md）：
// appServices.js:239-240 `lyricsWindow.loadFile(path.join(__dirname,'../dist/index.html'), { hash: 'lyrics' })`
// → URL 是 .../dist/index.html#lyrics。match pattern 不能按 hash 过滤，所以注入一定会发生；
// 而那个窗口是 #/lyrics 路由、PlayerControl 没挂载，能力调用只会一直超时。
// 于是隔离世界必须自己判掉：不建节点、不发能力调用、不读写存储（连 Worker 都不问）。

test('the lyrics window gets no panel, no capability call and no storage access', async () => {
  const ui = await panel({ hash: '#lyrics', host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  assert.equal(ui.appended.length, 0, '歌词窗口里不许把面板挂到 body');
  assert.equal(ui.created(), 0, '歌词窗口里一个节点都不许建');
  assert.equal(ui.box.dataset.ready, undefined, '不许进到 ready 状态');
  assert.deepEqual(ui.requests, [], '歌词窗口里一次能力调用都不许发（现在这些都会超时）');
  assert.equal(ui.coverPosts(), 0, '取图请求也一条都不许发');
  assert.deepEqual(ui.messages, [], '也不许去问 Worker');
  assert.equal(ui.storageOps(), 0, '一次 chrome.storage 读写都不许有');
  assert.equal(ui.doc(), undefined, '不许建列表文档');
});

test('the #/lyrics form is dropped the same way as #lyrics', async () => {
  // 宿主今天写的是 `{ hash: 'lyrics' }`（无斜杠），但 Vue 路由形式是 `#/lyrics`；两种都是歌词窗口。
  const ui = await panel({ hash: '#/lyrics', host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
  assert.equal(ui.appended.length, 0);
  assert.equal(ui.created(), 0);
  assert.deepEqual(ui.requests, []);
  assert.equal(ui.storageOps(), 0);
});

test('an empty hash and a query-only hash still mount the panel', async () => {
  // 反向约束：判据是「是不是歌词窗口」，不是「hash 为不为空」——主窗口可能带查询串的 hash 路由。
  for (const hash of ['', '#/?x=1', '#/home']) {
    const ui = await panel({ hash, host: { queue: [{ hash: 'A', name: 'A' }], current: { hash: 'A', name: 'A' } } });
    assert.equal(ui.appended.length, 1, `hash=${JSON.stringify(hash)} 时面板必须挂上`);
    assert.equal(JSON.parse(ui.box.dataset.ready).lists.length, 5, `hash=${JSON.stringify(hash)} 时五列表必须读出来`);
    assert.equal(ui.created() > 0, true);
  }
});

// ---- #36（7x4）：弹窗记的 key 与当前队列不一致时，确认必须被拒 ----
// 真机现场（E4 采样）：宿主把队列换了两次，59 首那一份的弹窗一直挂在屏上；
// 用户照着那句「用这 59 首整份覆盖它」点下去，覆盖用的就是一份早已不存在的队列。
// 弹窗打开时记下的 key 必须与**点确认那一刻**的队列逐条复查，不一致就不许写。
const filled = (count, prefix = 'q') => Array.from({ length: count }, (unused, at) => ({ hash: prefix + at, name: prefix + at }));

test('confirming with the key of a queue that has already grown is refused and writes nothing', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  const docBefore = JSON.stringify(ui.doc());
  // 59 首那一份把弹窗打开，用户看到的就是这个数字。
  ui.songs.splice(0, ui.songs.length, ...filled(59));
  await ui.tick();
  assert.equal(adoptState(ui.box).count, 59, '打不开就没法验证「用旧 key 确认」');
  const staleKey = adoptState(ui.box).key;
  await adoptRows(ui.box)[2].click(); await ui.flush();
  // 队列随后长成 94 首，而面板这一拍还没观测到（用户手快，直接点同步）。
  ui.songs.splice(0, ui.songs.length, ...filled(94));
  const savesBefore = ui.messages.filter(message => message.action === 'save').length;
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  const refused = view(ui.box);
  assert.equal(refused.ok, false, '用旧 key 确认必须被拒，不许把 94 首写进列表');
  assert.equal(refused.kind, 'stale', '拒绝要带可判定的类别');
  assert.equal(refused.error, '队列已变化：拒绝同步', '原始原因留在结果里供调试');
  assert.equal(hintOf(ui.box).includes('队列已变化'), true, '面板要说清为什么没同步');
  assert.deepEqual(
    ui.doc().accounts['900000001'].lists[2].items.map(item => item.id),
    ['D', 'E', 'F'],
    '被拒的确认一个字段都不许写，目标列表原样留在那里'
  );
  assert.equal(JSON.stringify(ui.doc()), docBefore, '整份存储逐字节不变');
  assert.equal(
    ui.messages.filter(message => message.action === 'save').length,
    savesBefore,
    '被拒的确认不许向存储发任何一次写入'
  );
  assert.notEqual(adoptState(ui.box).key, staleKey, '拒绝之后弹窗重读成当前队列');
});

test('confirming after the queue gained exactly one song adopts that grown queue, not the one on screen', async () => {
  // 真机上的中间态是「多一首」：59 → 60 属于单曲插入，`classifyQueue` 判成 insert 而不是 replace，
  // 所以它不会走「新替换」那条分支。弹窗上的 key 必须跟着这一份走，否则用户看到的是 60，
  // 点确认却按 59 那份被拒 —— 那是把正确的队列判成过期。
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, ...filled(59));
  await ui.tick();
  assert.equal(adoptState(ui.box).count, 59, '59 首那一份先开弹窗');
  ui.songs.splice(0, ui.songs.length, ...filled(60));
  await ui.tick();
  assert.equal(adoptState(ui.box).count, 60, '队列多了一首，弹窗里的 N 要是 60');
  await adoptRows(ui.box)[2].click(); await ui.flush();
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  const doc = ui.doc().accounts['900000001'];
  assert.equal(doc.lists[2].items.length, 60, '看到 60 就该同步进去 60 首，不许按旧的 59 首被拒');
  assert.deepEqual(
    doc.lists[2].items.map(item => item.hash),
    filled(60).map(song => song.hash),
    '逐条与当前队列同序相等'
  );
  assert.equal(named(ui.box, '已同步到「列表 3」').length > 0, true, '这一次确认必须成功并写回面板');
  assert.equal(adoptState(ui.box).active, false, '成功之后弹窗收起');
});

test('confirming after the queue grew in steps adopts the final full queue in order', async () => {
  const ui = await panel({ seed: adoptSeed(), host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }] } });
  ui.songs.splice(0, ui.songs.length, ...filled(59));
  await ui.tick();
  assert.equal(adoptState(ui.box).count, 59, '59 首那一份先开弹窗');
  ui.songs.splice(0, ui.songs.length, ...filled(60));
  await ui.tick();
  assert.equal(adoptState(ui.box).count, 60, '队列又长了一首，弹窗里的 N 要跟着走');
  ui.songs.splice(0, ui.songs.length, ...filled(94));
  await ui.tick();
  assert.equal(adoptState(ui.box).count, 94, '队列长满 94 首，弹窗里的 N 要是 94');
  await adoptRows(ui.box)[2].click(); await ui.flush();
  await adoptConfirmButton(ui.box).click(); await ui.flush();
  const doc = ui.doc().accounts['900000001'];
  assert.equal(doc.lists[2].items.length, 94, '确认之后写的是当前的 94 首，不是弹窗打开时那 59 首');
  assert.deepEqual(
    doc.lists[2].items.map(item => item.hash),
    filled(94).map(song => song.hash),
    '逐条与当前队列顺序相等，不许错位、不许截断'
  );
  assert.deepEqual(doc.lists.map(list => list.items.length), [2, 1, 94, 1, 2], '其余四个列表一个元素都不许动');
  assert.equal(doc.records[2], null, '原记录曲不在新队列里，记录必须清空');
  assert.equal(doc.current, 1, '同步不许改当前列表');
  assert.equal(doc.browsing, 3, '同步不许改浏览列表');
});

// ---- #43 故事 36：重复添加正在播放的同来源歌曲时只提示「正在播放」 ----

// 正在播放 A（当前曲），列表 2 空着：往列表 2 加 A 就是「加正在播放的那一首」。
const playingAddSeed = () => {
  const root = emptyRoot();
  const account = accountFor(root, '900000001');
  account.lists[0].items.push(online('A', 'A'), online('B', 'B'));
  account.current = 0;
  account.browsing = 0;
  account.records[0] = online('A');
  root.imported = { done: true, accountId: '900000001' };
  root.active = { accountId: '900000001', generation: 1 };
  return root;
};

test('adding the song that is playing right now says so, a same-named other song does not', async () => {
  const ui = await panel({
    seed: playingAddSeed(),
    host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }], current: { hash: 'A', name: 'A' } }
  });
  // 先确认面板认得这一首正在播（高亮是 #23 已经钉住的既有行为）。
  assert.equal(named(songRows(ui.box)[0], '（正在播放）').length, 1, '开局正在播放的就是 A');
  const before = structuredClone(ui.doc()).accounts['900000001'];
  // 宿主在正在播放的那一首上右键，插件项挂上菜单；用户点了「列表 2」。
  ui.setContext({ hash: 'A', name: 'A' });
  ui.mountMenu();
  ui.poke(); await ui.flush();
  assert.equal(ui.menuShows().length, 1, '菜单要先真的挂上，才有得点');
  // 命令要等能力层应答，而应答由 flush 驱动 —— 先并发地拿住这个 promise，再 flush，
  // 最后才 await 它（直接 await 会在能力层那一跳上互相等死）。
  const added = ui.pickMenu(1);
  await ui.flush();
  await added;
  assert.equal(outputOf(ui.box).includes('正在播放'), true, '加的是当前正在播放的那一首，结果行就要说出来');
  assert.equal(outputOf(ui.box).includes('列表 2'), true, '顺带说清加进了哪个列表');
  // 只影响提示文字：添加照旧发生，当前列表 / 浏览列表 / 播放记录 / 播放一个都不许动。
  const after = ui.doc().accounts['900000001'];
  assert.deepEqual(after.lists[1].items.map(item => item.hash), ['A'], '照旧真的加进列表 2');
  assert.equal(after.current, before.current, '添加不许切当前列表');
  assert.equal(after.browsing, before.browsing, '添加不许切浏览列表');
  assert.deepEqual(after.records, before.records, '添加不许写播放记录');
  assert.deepEqual(ui.plays, [], '添加不许开播');
  assert.deepEqual(view(ui.box).currentSong, online('A'), '添加不许改当前曲');
});

// 同一歌名的另一首（hash 不同 = 身份不同）：它不在播，就不许说「正在播放」。
test('a same-named song that is not playing gets no 正在播放 notice', async () => {
  const ui = await panel({
    seed: playingAddSeed(),
    host: { queue: [{ hash: 'A', name: 'A' }, { hash: 'B', name: 'B' }], current: { hash: 'A', name: 'A' } }
  });
  ui.setContext({ hash: 'A2', name: 'A' });
  ui.mountMenu();
  ui.poke(); await ui.flush();
  const added = ui.pickMenu(2);
  await ui.flush();
  await added;
  assert.deepEqual(ui.doc().accounts['900000001'].lists[2].items.map(item => item.hash), ['A2'], '这一首照旧加进去了');
  assert.equal(outputOf(ui.box).includes('正在播放'), false, '同名但身份不同，不是正在播放的那一首');
});

function oldLists() {
  const seed = emptyRoot();
  const id = '900000001';
  const account = accountFor(seed, id);
  seed.imported = { done: true, accountId: id };
  seed.active = { accountId: id, generation: 1 };
  [85,58,16,393,0].forEach((size, i) => {
    account.lists[i].items = Array.from({length: size}, (_, j) => online('mock-' + i + '-' + j));
  });
  return seed;
}
test('legacy five lists remain visible without a host queue and disappear on account change', async () => {
  const seed = oldLists();
  const host = { readOnly: true, accountId: '900000001' };
  const page = await panel({ seed, host });
  assert.equal(page.box.dataset.failed, 'read-only');
  assert.equal(page.box.children[3].children.length, 85);
  named(page.box, '(393)', 'button')[0].onclick();
  assert.equal(page.box.children[3].children.length, 393);
  assert.equal(named(page.box, '导入备份', 'button').length, 0);
  assert.ok(page.messages.every(message => message.action === 'export'));
  host.accountId = '900000002';
  await page.flush();
  assert.equal(page.box.children[3].children.length, 0);
  assert.deepEqual(page.doc(), seed);
});
test('legacy lists survive a new queue, restore is explicit and refreshes the panel', async () => {
  const host = { queue: [], accountId: '900000001' };
  const page = await panel({ seed: oldLists(), host });
  assert.deepEqual(JSON.parse(page.box.dataset.ready).lists.map(list => list.count), [85,58,16,393,0]);
  const name = () => page.doc().accounts[host.accountId].lists[0].name;
  const previous = name();
  page.box.children[4].value = '新版';
  page.box.children[5].onclick();
  await page.flush();
  assert.equal(name(), '新版');
  const restore = () => named(page.box, '恢复上次', 'button')[0].onclick({ isTrusted: true });
  restore();
  await page.flush();
  assert.equal(name(), '新版');
  host.confirmRestore = true;
  restore();
  await page.flush();
  assert.equal(name(), previous, page.box.children[7].textContent);
  assert.equal(JSON.parse(page.box.dataset.ready).lists[0].name, previous);
  assert.deepEqual(page.plays, []);
  assert.deepEqual(page.pauses, []);
});

test('JSON download and file input round trip only the current account', async () => {
  const seed = oldLists();
  accountFor(seed, '111');
  const host = { queue: [], accountId: '900000001', confirmRestore: true };
  const page = await panel({ seed, host });
  const click = label => named(page.box, label, 'button')[0].onclick({ isTrusted: true });
  click('导出列表');
  await page.flush();
  assert.match(host.download, /\.json$/);
  const backup = JSON.parse(await host.blob.text());
  assert.deepEqual(Object.keys(backup).sort(), ['account', 'accountId', 'format']);
  assert.deepEqual(backup.account, seed.accounts[host.accountId]);
  backup.account.lists[2].name = '恢复的第三个列表';
  host.file = new Blob([JSON.stringify(backup)]);
  click('导入备份');
  await page.flush();
  assert.deepEqual(page.doc().accounts[host.accountId], backup.account);
  assert.deepEqual(page.doc().accounts['111'], seed.accounts['111']);
});

const sampleId = '900000001';
function playbackSeed() {
  const root = emptyRoot();
  root.active = { accountId: sampleId, generation: 1 };
  root.imported = { done: true, accountId: sampleId };
  const doc = accountFor(root, sampleId);
  doc.lists[0].items = [online('A'), online('B')];
  doc.records[0] = online('A');
  return root;
}
const sampleHost = () => ({accountId: sampleId, queue: [online('A'),online('B')], current: online('A')});
test('confirmation cannot cross an account change, even before the next observation', async () => {
  for (const tick of [false,true]) {
    const seed = playbackSeed(), host = sampleHost();
    const other = accountFor(seed,'900000002');
    other.lists[0].items = [online('X')];
    const p = await panel({seed,host});
    const clear = () => listRows(p.box)[0].children[2];
    await clear().click(); await p.flush();
    const pending = clear();
    host.accountId = '900000002';
    if (tick) await p.tick();
    await pending.click(); await p.flush();
    assert.deepEqual(p.doc().accounts[host.accountId].lists[0].items, [online('X')]);
    assert.deepEqual(p.doc().accounts[sampleId].lists[0].items, [online('A'),online('B')]);
    if (tick) assert.equal(view(p.box).accountId, host.accountId);
  }
});
test('sign out clears old account data even without a click', async () => {
  const p = await panel({seed:playbackSeed(),host:sampleHost()});
  p.host.signedOut = true;
  await p.tick();
  assert.equal(songRows(p.box).length,0);
  assert.equal(listRows(p.box).length,0);
});
test('native track changes persist once; cancelled queue offers never replace a record', async () => {
  const p = await panel({seed:playbackSeed(),host:sampleHost()});
  const record=()=>p.doc().accounts[sampleId].records[0].hash;
  p.setCurrent(online('B')); await p.tick();
  assert.equal(record(),'B');
  const writes = storageWrites(p);
  for (let i=0;i<3;i++) {await p.box.children[6].click(); await p.flush();}
  assert.equal(storageWrites(p),writes);
  p.songs.splice(0,2,online('A'),online('C')); p.setCurrent(online('A')); await p.tick();
  assert.ok(adoptState(p.box));
  await named(adoptBox(p.box),'取消','button')[0].click();await p.flush();
  assert.equal(record(),'B');
});
test('restoring and reopening preserve the saved record despite a different host song', async () => {
  const seed=playbackSeed(), host=sampleHost();
  seed.accounts[sampleId].records[0]=online('B');
  host.confirmRestore=true;
  host.file=new Blob([JSON.stringify({format:'moekoe-lists/1',accountId:sampleId,account:seed.accounts[sampleId]})]);
  const p=await panel({seed,host});
  const record=()=>p.doc().accounts[sampleId].records[0].hash;
  assert.equal(record(),'B');
  named(p.box,'导入备份','button')[0].onclick({isTrusted:true});await p.flush();
  await p.tick(); await p.box.children[6].click(); await p.flush();
  assert.equal(record(),'B');
});
test('failed playback record save is visible and blocks a stale JSON download', async () => {
  const host=sampleHost();
  const p=await panel({seed:playbackSeed(),host});
  host.failRecord='B';
  await songRows(p.box)[1].children[0].click();await p.flush();
  assert.match(p.box.children[1].textContent,/disk full/);
  named(p.box,'导出列表','button')[0].onclick({isTrusted:true});await p.flush();
  assert.equal(host.download,undefined);
  assert.match(p.box.children[7].textContent,/保存/);
});
test('cancelled downloads can be retried and an invalid extension cannot keep editing', async () => {
  const host=sampleHost(),p=await panel({seed:playbackSeed(),host});
  const download=()=>named(p.box,'导出列表','button')[0].onclick({isTrusted:true});
  download();await p.flush();download();await p.flush();
  assert.equal(host.downloads,2);
  assert.match(p.box.children[7].textContent,/取消/);
  host.invalid=true;download();await p.flush();
  assert.equal(host.downloads,2);
  assert.match(p.box.children[7].textContent,/重启|重新加载/);
  assert.equal(songRows(p.box).length,0);
});

test('refresh reveals the same playing row, native next uses the same scroll, other lists stay put', async () => {
  const host=sampleHost(),seed=playbackSeed();
  seed.accounts[sampleId].lists[1].items=[online('B')];
  host.layout=true;
  const p=await panel({seed,host});
  const pane=p.box.children[3];
  Object.assign(pane,{scrollTop:0,clientTop:0,clientHeight:100,getBoundingClientRect:()=>({top:0})});
  const refresh=async()=>{await p.box.children[6].click();await p.flush();};
  await refresh();
  assert.equal(pane.scrollTop,130);
  pane.scrollTop=0;
  p.setCurrent(online('B'));await p.tick();
  assert.equal(pane.scrollTop,130);
  await listRows(p.box)[1].children[0].click();await p.flush();
  pane.scrollTop=0;
  await refresh();
  assert.equal(pane.scrollTop,0);
  assert.equal(view(p.box).browsing,1);
  assert.equal(p.box.children[0].textContent,'列表');
});
test('native save dialog cancellation releases the next export',async()=>{
  const host=sampleHost();let tries=0, saved;
  host.picker=async()=>{
    if (++tries===1) throw Object.assign(Error('cancelled'),{name:'AbortError'});
    return {createWritable:async()=>({write:async blob=>{saved=JSON.parse(await blob.text())},close:async()=>{}})};
  };
  const p=await panel({seed:playbackSeed(),host});
  const click=async()=>{named(p.box,'导出列表','button')[0].onclick({isTrusted:true});await p.flush();};
  await click();assert.match(p.box.children[7].textContent,/已取消/);
  await click();assert.equal(saved.accountId,sampleId);assert.match(p.box.children[7].textContent,/已保存/);
});

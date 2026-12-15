// PROTOTYPE. These are private build-specific entry points, not official APIs.
import { LIST_COUNT, emptyAccount, accountShape, importQueue, addItem, moveItem, removeItem, restorePlan, renameList, identify, indexOfItem, planAdd, resolveConflict, adoptPlan, classifyQueue, queueKey } from './list-store.mjs';

export const BUILD = Object.freeze({ version: '1.7.2', script: 'index-8oha73DT.js', sha256: '5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee' });
export const unref = value => value && value.__v_isRef === true ? value.value : value;

export function activeComponents(root, maxNodes = 12000) {
  const seen = new Set(), result = [], stack = [root];
  while (stack.length) {
    const vnode = stack.pop();
    if (!vnode || typeof vnode !== 'object' || seen.has(vnode)) continue;
    seen.add(vnode);
    if (seen.size > maxNodes) throw new Error('组件树超出验证边界');
    if (Array.isArray(vnode)) { stack.push(...vnode); continue; }
    if (vnode.suspense?.activeBranch) { stack.push(vnode.suspense.activeBranch); continue; }
    const component = vnode.component;
    if (component) {
      if (component.isUnmounted || component.isDeactivated) continue;
      result.push(component);
      stack.push(component.subTree);
    } else if (Array.isArray(vnode.children)) stack.push(...vnode.children);
  }
  return result;
}

// The digest identifies known renderers. Only the local application can use
// structural compatibility. Loopback pages must still match a known build.
const verifiedDocuments = new WeakMap();
const builds = new Map([[BUILD.sha256, BUILD.version],
  ['fbf01072884f4c374df3563f60afb3aa069e4fb57f69f27c140dec42e65d0715', '1.7.3']]);
export async function verifyBuild(document, fetchBytes) {
  const page = document.location;
  const local = page.protocol === 'file:' && /\/resources\/app\.asar\/dist\/index\.html$/.test(page.pathname);
  const scripts = [...document.querySelectorAll('script[type="module"][src]')];
  if (scripts.length !== 1) throw new Error('无法唯一定位前端入口');
  const url = new URL(scripts[0].src);
  if (local) {
    const dir = page.pathname.slice(0, -'index.html'.length);
    if (url.protocol !== 'file:' || url.host || page.host || !url.pathname.startsWith(dir) ||
        !/^(?:assets\/)?[\w.-]+\.m?js$/.test(url.pathname.slice(dir.length))) throw new Error('前端脚本不在应用目录');
  } else if (url.origin !== page.origin || url.hostname !== '127.0.0.1' || url.protocol !== 'http:') {
    throw new Error('前端脚本不在同源验证范围');
  }
  const data = await fetchBytes(url.href);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(v => v.toString(16).padStart(2, '0')).join('');
  const version = builds.get(hash);
  if (!version && !local) throw new Error('夹具前端指纹不匹配');
  const proof = Object.freeze({ hash, version, script: url.pathname.split('/').pop() });
  verifiedDocuments.set(proof, document);
  return proof;
}

// #35：歌词是宿主的**第二个** BrowserWindow，加载的是**同一个** dist/index.html：
//   electron/appServices.js:239-240
//   lyricsWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: 'lyrics' });
// 于是它的 URL 是 file:///…/resources/app.asar/dist/index.html#lyrics。
// #8 为让主窗口带查询串（index.html?playback=…）也能注入，把 matches 写成
// `file:///*/resources/app.asar/dist/index.html*`，末尾的 `*` 同时也放过了 `#lyrics` —— MV3 的
// match pattern 不能按 hash 过滤，所以「是不是歌词窗口」只能在运行时判。
// 那个窗口是 #/lyrics 路由、PlayerControl 没挂载：能力调用只会一直超时（用户在歌词窗口右下角
// 看到的就是那句「与页面通信超时」），而 MAIN 侧持有私有的 Vue/Pinia 对象，更不该在那里动手。
// 判据是「歌词窗口」本身，不是「hash 为空」：主窗口也可能带 hash 路由或查询串。
export function isLyricsWindow(location) {
  const hash = typeof location?.hash === 'string' ? location.hash : '';
  // `#lyrics` 与 `#/lyrics` 都认；后面的查询串或子路径不影响判断（路由前缀只到第一段为止）。
  const route = hash.replace(/^#\/?/, '').split(/[?/]/)[0].trim().toLowerCase();
  return route === 'lyrics';
}

function elementVNode(vnode, element) {
  if (vnode?.el === element) return vnode;
  if (!Array.isArray(vnode?.children)) return null;
  for (const child of vnode.children) {
    const found = elementVNode(child, element);
    if (found) return found;
  }
  return null;
}

export function connectHost(document, proof, allowReadOnly = false) {
  // 第二道：桥的顶层守卫已经先判过一次（连监听都不装），这里再判一次是**纵深防御**——
  // connectHost 是唯一会碰私有对象的地方，任何将来新增的调用方都不该在歌词窗口里把它叫起来。
  if (isLyricsWindow(document?.location)) throw new Error('歌词窗口不提供适配宿主');
  if (proof?.hash !== BUILD.sha256 && verifiedDocuments.get(proof) !== document) throw new Error('缺少构建验证');
  const roots = [...document.querySelectorAll('[id="app"]')].filter(el => el.isConnected && el.__vue_app__ && el._vnode?.component?.appContext?.app === el.__vue_app__);
  if (roots.length !== 1) throw new Error('无法唯一定位挂载根');
  const root = roots[0];
  const components = () => activeComponents(root._vnode);
  const players = components().filter(c => c.type?.__name === 'PlayerControl');
  const stores = root.__vue_app__.config?.globalProperties?.$pinia?._s;
  const auth = stores?.get('MoeData'), queue = stores?.get('MusicQueue');
  if (!auth || typeof auth.$subscribe !== 'function') throw new Error('无法确认登录账号，已暂停列表访问');
  const player = players.length === 1 ? players[0].exposed : null;
  const methods = { online: 'addSongToQueue', local: 'addLocalMusicToQueue', cloud: 'addCloudMusicToQueue' };
  const sources = Object.keys(methods).filter(key => typeof player?.[methods[key]] === 'function');
  const readOnly = !player || typeof player.pause !== 'function' || typeof queue?.getQueue !== 'function' ||
    !sources.length || (!builds.has(proof.hash) && (typeof queue.setQueue !== 'function' ||
      typeof unref(player.playing) !== 'boolean' || !('currentSong' in player)));
  if (readOnly && !allowReadOnly) throw new Error('无法唯一定位活动播放器');
  const identity = () => {
    const value = auth.UserInfo?.userid;
    return (typeof value === 'number' || typeof value === 'string') && /^[1-9]\d*$/.test(String(value)) ? String(value) : null;
  };
  let account = identity(), generation = 0, disposed = false;
  let loadingPlaylist = null;
  const listeners = new Set(), cleanup = [];
  cleanup.push(auth.$subscribe(() => {
    const next = identity();
    if (next !== account) { account = next; generation++; for (const fn of listeners) fn({ account, generation }); }
  }, { detached: true, flush: 'sync' }));
  function check() { if (disposed || !root.isConnected || players[0]?.isUnmounted) throw new Error('适配已失效'); }
  return {
    player, components, auth, queue, readOnly, sources,
    account() { check(); return { id: account, generation }; },
    onAccount(fn) { check(); listeners.add(fn); return () => listeners.delete(fn); },
    rawQueue() { check(); const value = queue.getQueue(); if (!Array.isArray(value)) throw new Error('队列类型改变'); return value.slice(); },
    playlistPlay(event) {
      check();
      const button = event.target?.closest?.('button.primary-btn, button.collapsed-play-btn');
      const page = button?.closest('.detail-page');
      if (!page || typeof player.addPlaylistToQueue !== 'function') return null;
      const route = () => root.__vue_app__.config.globalProperties.$router?.currentRoute?.value;
      const initial = route();
      if (initial?.name !== 'PlaylistDetail' || typeof initial.query?.global_collection_id !== 'string' ||
          !initial.query.global_collection_id || initial.query.singerid || initial.query.albumid) return null;
      // The Play button's vnode can change while the host loads more tracks.
      // The parent detail page identifies both of its Play buttons throughout the load.
      const detail = components().find(component =>
        component.type?.__name === 'PlaylistDetail' && elementVNode(component.subTree, page));
      if (!detail) return null;
      const loadTracks = async () => {
        const search = page.querySelector('input.search-input');
        const tracks = () => detail.refs?.recycleScrollerRef?.items;
        const count = () => {
          const label = page.querySelector('.track-list-title')?.textContent;
          const match = label?.match(/\(\s*(\d+)\s*\)\s*$/);
          return match ? Number(match[1]) : null;
        };
        const initialTracks = tracks();
        const total = count();
        if (!Array.isArray(initialTracks) || total === null) throw new Error('歌单尚未加载，请稍后再试');
        // PlaylistDetail's Enter handler awaits the same bulk loader as Play.
        // Read the scroller's items after it settles, with no PlayerControl call.
        if (initialTracks.length < total) {
          const load = elementVNode(detail.subTree, search)?.props?.onKeyup;
          if (typeof load !== 'function') throw new Error('无法读取歌单的后续歌曲');
          await load({ key: 'Enter' });
          await root.__vue_app__.config.globalProperties.$nextTick?.();
        }
        if (route() !== initial || detail.isUnmounted || !page.isConnected) throw new Error('已离开该歌单，请重新选择');
        const loaded = tracks();
        if (!Array.isArray(loaded) || (!search?.value.trim() && loaded.length < Math.max(total, count()))) {
          throw new Error('歌单尚未完整加载，请重试');
        }
        return loaded;
      };
      return () => {
        if (loadingPlaylist?.route === initial && loadingPlaylist.page === page && loadingPlaylist.generation === generation) {
          return loadingPlaylist.tracks;
        }
        // The scroller is temporarily unmounted while the host's Enter handler loads tracks.
        // Repeated clicks still create new offers, all waiting for the same track list.
        const pending = { route: initial, page, generation, tracks: loadTracks().finally(() => {
          if (loadingPlaylist === pending) loadingPlaylist = null;
        }) };
        loadingPlaylist = pending;
        return pending.tracks;
      };
    },
    replacePlaybackQueue(items) {
      check();
      if (typeof queue.setQueue !== 'function') throw new Error('宿主无法切换播放队列');
      if (document.defaultView.localStorage.getItem('player_playback_mode') === '0') {
        // MoeKoe 1.7.2 stores shuffle history as queue indices. Its active shuffle
        // option clears those indices while keeping the mode and current audio.
        const options = [...document.querySelectorAll('button.playback-mode-option.active')];
        if (options.length !== 1 || !options[0].querySelector('.fa-random')) throw new Error('宿主无法重置随机播放记录');
        options[0].click();
      }
      queue.setQueue(items);
    },
    capabilities() { check(); return { build: builds.get(proof.hash) ?? null, fingerprint: builds.has(proof.hash), root: true, player: !!player, account: account !== null, queue: !readOnly, sources, playbackTested: false, automaticArbitration: false }; },
    dispose() { if (disposed) return; disposed = true; cleanup.splice(0).forEach(fn => fn()); listeners.clear(); }
  };
}

// ---- 本地 / 云盘来源解析（规格 10：本文件是唯一允许读宿主私有对象与宿主存储的地方） ----
// 本地条目能不能开播，只取决于两件宿主事实：那条队列里还有没有可以用的文件/句柄，以及
// `LocalMusicDB / folderHandles` 里 `localSong:<hash>` 这条记录的读权限是否仍然有效。
// 这与宿主自己的解析顺序一致（源码核对见 docs/validation/ticket-5-local-and-cloud-restore.md）：
// 宿主 `SongQueue` 的 `rk(song, hash)` 依次试 `song.file` → `song.handle` → IndexedDB 记录里的 handle，
// 三次都拿不到就返回 `{error:true, shouldPlayNext:true}`，并在返回前已经 pause、把曲名改成
// 「获取本地音乐失败」、3 秒后自动切下一首。那条路径是破坏性的，所以插件必须在调用前预检。
export const LOCAL_DB = 'LocalMusicDB';
export const LOCAL_STORE = 'folderHandles';
export const LOCAL_KEY = 'localSong:';
export const LOCAL_FAILURES = Object.freeze({
  'no-record': '本地文件记录已不存在：宿主找不到这首歌的文件，请从本地音乐重新加入队列',
  'no-permission': '本地文件读取权限已失效：请到宿主的本地音乐页重新授权该文件夹后重试',
  'host-failed': '宿主没有解析出本地文件，未开始播放',
  'not-started': '宿主没有切到这一首，未开始播放'
});
export const CLOUD_FAILURES = Object.freeze({
  'stale-account': '账号已切换：这次云盘解析结果作废，未记录也未开播',
  'not-started': '宿主没有切到这一首云盘歌曲，未开始播放'
});

// 纯策略：只根据事实决定放不放行，不碰宿主，便于用真值表把行为锁死。
export function localPlayGuard(fact) {
  if (!fact || typeof fact !== 'object') return { play: false, kind: 'no-record', error: LOCAL_FAILURES['no-record'] };
  if (fact.state === 'file') return { play: true, kind: 'file' };
  if (fact.state === 'handle' && fact.permission === 'granted') return { play: true, kind: 'handle' };
  if (fact.state === 'handle') return { play: false, kind: 'no-permission', error: LOCAL_FAILURES['no-permission'] };
  return { play: false, kind: 'no-record', error: LOCAL_FAILURES['no-record'] };
}

// 云盘解析是异步的：结果只对发起时的那个账号代次有效。宿主没有为云盘分支做 stale 守卫
// （在线的 addSongToQueue 有自增序号守卫，云盘/本地没有），所以这层比较必须由插件自己做。
export function isSameAccount(before, after) {
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false;
  return before.id === after.id && before.generation === after.generation;
}

async function permissionOf(handle) {
  if (!handle || typeof handle.getFile !== 'function') return 'denied';
  // 没有 queryPermission 的旧实现只能让 getFile 自己判定，这里按放行处理，失败由调用结果说话。
  if (typeof handle.queryPermission !== 'function') return 'granted';
  try { return await handle.queryPermission({ mode: 'read' }); } catch { return 'denied'; }
}

async function openLocalDb() {
  if (typeof indexedDB === 'undefined') return null;
  // 只读用途：宿主还没建过这个库时不要顺手替它建一个空库。
  try {
    if (typeof indexedDB.databases === 'function') {
      const names = (await indexedDB.databases()).map(entry => entry && entry.name);
      if (!names.includes(LOCAL_DB)) return null;
    }
  } catch { /* 查不到库清单就照常打开，下面的读取失败自有兜底 */ }
  return new Promise(resolve => {
    let request;
    try { request = indexedDB.open(LOCAL_DB); } catch { resolve(null); return; }
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

// 读宿主给本地歌曲存的文件句柄记录。参数与对象仓都来自源码核对，不是猜的。
export async function localHandleRecord(hash) {
  const db = await openLocalDb();
  if (!db) return null;
  try {
    return await new Promise(resolve => {
      let request;
      try { request = db.transaction(LOCAL_STORE, 'readonly').objectStore(LOCAL_STORE).get(LOCAL_KEY + hash); } catch { resolve(null); return; }
      request.onsuccess = () => { const row = request.result; const found = row && row.handle; resolve(found && typeof found.getFile === 'function' ? found : null); };
      request.onerror = () => resolve(null);
    });
  } catch { return null; } finally { try { db.close(); } catch { /* 关不掉也不影响结论 */ } }
}

// 汇总成一条可判定的事实。队列里的活对象优先（同一会话里宿主手里就握着 File/句柄），
// 其次是宿主自己存的句柄记录 —— 两条都不改写、不复制，只读来判定。
export async function localSourceFact(hash, queue = []) {
  const list = Array.isArray(queue) ? queue : [];
  const live = list.find(song => song && song.isLocal === true && String(song.hash || '') === hash) || null;
  const file = live && live.file && typeof live.file === 'object' && typeof live.file.size === 'number' ? live.file : null;
  if (file) return { state: 'file', live, file };
  const liveHandle = live && live.handle && typeof live.handle.getFile === 'function' ? live.handle : null;
  let handle = liveHandle;
  let permission = liveHandle ? await permissionOf(liveHandle) : null;
  // 活对象的句柄没权限时，记录里可能存着一个更新的句柄：再读一次记录，拿到了就以记录为准。
  if (!handle || permission !== 'granted') {
    const record = await localHandleRecord(hash);
    if (record && record !== handle) { handle = record; permission = await permissionOf(record); }
  }
  if (!handle) return { state: 'none' };
  return { state: 'handle', live, handle, permission };
}

// In-memory prototype state only.
// ↑ 上一行是 `mv3-writable/build-main.mjs` 的分割标记：只有标记之上的宿主访问会进入 MAIN 能力层，
//   这一段是列表会话策略，不进 MAIN。自本票起它不再只是内存原型：可以注入持久化端口（store）
//   把每个账号的 5 个列表存进 Worker；不注入端口时保持第 2 轮的纯内存语义（现有隔离场景依赖它）。
// rules: 规格 11-13/17（追加末尾、记录跟随身份、恢复回退、清空保留模式由宿主负责）
export function accountLists(adapter, options = {}) {
  // store 的形状就是 Worker 的动作：{ open(accountId) → {ok, generation, account, imported}, save({accountId, generation, account, imported}) → {ok} }。
  // 页面世界没有 chrome.runtime，所以端口必须由调用方注入（隔离内容脚本传 Worker 代理，Node 测试传真 Worker）。
  const store = options.store ?? null;
  const docs = new Map();
  const generations = new Map();
  const confirmations = new Map();
  const intents = new Map();
  const epochs = Array.from({ length: LIST_COUNT }, () => 0);
  const errorListeners = new Set();
  // 本会话里每个账号「首次导入」的结果（内存，不持久化）。
  const firstImports = new Map();
  let imported = { done: false, accountId: null };
  let readyState = { ok: true, mode: store ? 'persistent' : 'memory' };
  let confirmToken = 0;
  let playToken = 0;
  let pendingWrites = 0;
  let saveError = null;
  // 保存失败属于哪个账号、哪个代次（规格 5：过期的一律不提交）。没有归属的失败会串到新账号上。
  let saveErrorOwner = null;
  let chain = Promise.resolve();
  let detached = null;
  // 宿主队列的观测记录（内存，按账号）。判定只看可观测状态：两次快照的条目身份与顺序，
  // 不看调用了哪个函数、也不看调用次数（要求 2）。这里只是记录，绝不改任何列表。
  const tracked = new Map();
  // 「这次替换已经问过了」的记录：取消之后同一次替换不许反复弹（要求 5）。
  const asked = new Map();

  function assertIndex(index) {
    if (!Number.isInteger(index) || index < 0 || index >= LIST_COUNT) throw new Error('列表编号无效');
  }
  function assertLease(account, lease) {
    if (!lease || lease.id !== account.id || lease.generation !== account.generation) throw new Error('账号已切换：拒绝过期操作');
  }
  // 读取当前账号的存储文档。持久化模式下未加载完就不允许操作：同步 API 不能悄悄写错账号。
  function selected() {
    const account = adapter.account();
    if (!account.id) throw new Error('未登录');
    if (!docs.has(account.id)) {
      if (store) throw new Error('列表未就绪：等待账号数据加载');
      docs.set(account.id, emptyAccount());
    }
    return { account, doc: docs.get(account.id) };
  }
  function checkedPlayIntent(token, lease) {
    const { account, doc } = selected();
    assertLease(account, lease);
    const intent = intents.get(token);
    if (!intent || intent.account !== account.id || intent.generation !== account.generation || intent.epoch !== epochs[intent.index]) throw new Error('播放意图已失效：拒绝播放');
    return { account, doc, intent };
  }
  function queueEntries() {
    const entries = [];
    let skipped = 0;
    for (const song of adapter.rawQueue()) {
      try { entries.push(describeSong(song)); } catch { skipped += 1; }
    }
    return { entries, skipped };
  }
  function enqueue(task) {
    pendingWrites += 1;
    const run = chain.then(task);
    chain = run.then(() => { pendingWrites -= 1; }, () => { pendingWrites -= 1; });
    return run;
  }
  async function saveAccount(accountId) {
    const doc = docs.get(accountId);
    if (!store || !doc) return null;
    const outcome = await store.save({ accountId, generation: generations.get(accountId), account: doc, imported });
    if (!outcome || outcome.ok !== true) throw new Error(outcome?.error ?? '保存失败：未收到确认');
    // 成功只清掉这个账号自己的失败消息；别的账号的失败归属不变。
    if (saveErrorOwner === null || saveErrorOwner === accountId) { saveError = null; saveErrorOwner = null; }
    return outcome;
  }
  // 保存失败必须显式暴露（规格 16）：失败消息留在 status() 里，并通知订阅者，下一次成功才清除。
  // 但「下一次成功」必须是同一账号同一代次：切换账号后迟到的旧失败不得显示在新账号上（规格 5）。
  function persist(accountId) {
    if (!store) return Promise.resolve();
    const generation = generations.get(accountId);
    return enqueue(() => saveAccount(accountId)).catch(error => {
      if (generations.get(accountId) !== generation) return null;
      let currentId = null;
      try { currentId = adapter.account()?.id ?? null; } catch { currentId = null; }
      if (currentId !== accountId) return null;
      saveError = String(error?.message ?? error);
      saveErrorOwner = accountId;
      for (const fn of errorListeners) { try { fn(saveError); } catch { /* 订阅者自己的错误不影响保存链 */ } }
      return null;
    });
  }
  // 打开一个账号：取它的代次和存储文档；第一次在已登录状态启用时把宿主原队列整体归入列表 1。
  // 只读 adapter.rawQueue()，不调用任何播放器方法，所以导入不打断播放。
  async function openAccount(accountId) {
    // 换账号就换失败归属：上一个账号的保存失败不搬到这个账号上（规格 5/16）。
    if (saveErrorOwner !== null && saveErrorOwner !== accountId) { saveError = null; saveErrorOwner = null; }
    const opened = await store.open(accountId);
    if (!opened || opened.ok !== true) {
      return { state: { ok: false, mode: 'persistent', kind: opened?.kind ?? 'unavailable', error: opened?.error ?? '列表存储不可用：拒绝操作' }, firstImport: null };
    }
    imported = opened.imported ? { ...opened.imported } : { done: false, accountId: null };
    generations.set(accountId, opened.generation);
    const stored = opened.account ? accountShape(opened.account) : null;
    docs.set(accountId, stored ?? emptyAccount());
    const root = { accounts: { [accountId]: docs.get(accountId) }, imported };
    const backlog = queueEntries();
    const outcome = importQueue(root, accountId, backlog.entries);
    imported = root.imported;
    const state = { ok: true, mode: 'persistent', generation: opened.generation, imported: { ...imported } };
    // 首次导入只发生一次，但「这次启用刚导入了几首」要能被任何一次打开回报：记在会话内存里，
    // 否则先由账号监听触发导入、再调 ready() 时，面板就看不到那句一次性说明了。
    if (outcome.imported) firstImports.set(accountId, { ...outcome, skipped: backlog.skipped });
    return { state, firstImport: firstImports.get(accountId) ?? null };
  }
  if (typeof adapter.onAccount === 'function') {
    detached = adapter.onAccount(({ id }) => {
      if (!store || !id) return;
      // 账号切换：先让排在链上的旧账号写入落地（那时旧账号仍是活动账号），再加载新账号。
      readyState = { ok: false, mode: 'persistent', kind: 'switching', error: '账号已切换：列表加载中' };
      enqueue(async () => {
        const { state, firstImport } = await openAccount(id);
        readyState = state;
        if (firstImport) {
          try { await saveAccount(id); } catch (error) { readyState = { ...state, ok: false, kind: 'save-failed', error: String(error?.message ?? error) }; }
        }
      }).catch(error => { readyState = { ok: false, mode: 'persistent', kind: 'unavailable', error: String(error?.message ?? error) }; });
    });
  }

  return {
    lease() { return { ...selected().account }; },
    // 初始化入口：持久化模式下必须先 await ready()，之后同步 API 才可用。
    async ready() {
      if (!store) { readyState = { ok: true, mode: 'memory' }; return readyState; }
      const account = adapter.account();
      if (!account.id) { readyState = { ok: false, mode: 'persistent', kind: 'signed-out', error: '未登录' }; return readyState; }
      const { state, firstImport } = await openAccount(account.id);
      readyState = state;
      if (firstImport) {
        await persist(account.id);
        readyState = saveError === null ? { ...state, firstImport } : { ...state, ok: false, kind: 'save-failed', error: saveError, firstImport };
      }
      return readyState;
    },
    settled() { return chain.then(() => undefined, () => undefined); },
    status() { return { ok: saveError === null, error: saveError, pending: pendingWrites, mode: store ? 'persistent' : 'memory', ready: readyState }; },
    onSaveError(fn) { errorListeners.add(fn); return () => errorListeners.delete(fn); },
    async close() { if (detached) { detached(); detached = null; } errorListeners.clear(); await this.settled(); },
    // 浏览：只看不动。不切歌、不改当前列表（规格 12）。
    browse(index, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      doc.browsing = index;
      persist(account.id);
      return index;
    },
    current() { return selected().doc.current; },
    browsing() { return selected().doc.browsing; },
    // 当前列表：只有“点了某首歌”或“从该列表播放”才会变（规格 12）。
    activate(index, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      doc.current = index;
      persist(account.id);
      return index;
    },
    // 点某首歌：把要播放的歌曲交回调用方，由它从头播放。
    // 本层不调用宿主播放方法；播放失败与副作用由调用方按规格 16 处理。
    // 当前列表**不在这里**改：一次点播可能失败（断网、文件丢了、云盘登录失效），
    // 失败的播放不许提交当前列表变更（规格 16），所以激活推迟到 commitPlay —— 只有宿主真的开播了才落。
    selectSong(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      if (indexOfItem(doc.lists[index].items, item) < 0) throw new Error('歌曲不在列表中');
      return { index, current: doc.current, item: { ...item } };
    },
    rename(index, name, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      const saved = renameList(doc.lists, index, name);
      persist(account.id);
      return saved;
    },
    name(index) { const { doc } = selected(); assertIndex(index); return doc.lists[index].name; },
    view() {
      const { doc } = selected();
      return {
        current: doc.current,
        browsing: doc.browsing,
        lists: doc.lists.map((list, index) => ({ index, name: list.name, count: list.items.length, record: doc.records[index]?.id ?? null }))
      };
    },
    add(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      if (typeof item.hash !== 'string' || !item.hash.trim()) throw new Error('缺少宿主 hash：拒绝添加');
      const outcome = addItem(doc.lists[index].items, item);
      if (outcome.added) persist(account.id);
      return outcome;
    },
    // 菜单点选统一走这里：往目标列表末尾追加，不切列表、不改记录、不碰播放（规格 13）。
    // 返回三态而不是抛错，菜单才能区分「加好了」「已经有了」「要我选来源」三种提示。
    append(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      if (typeof item.hash !== 'string' || !item.hash.trim()) throw new Error('缺少宿主 hash：拒绝添加');
      const plan = planAdd(doc.lists[index].items, item);
      if (plan.kind === 'conflict') return { status: 'conflict', ...plan };
      if (plan.kind === 'duplicate') return { status: 'duplicate', hint: '已存在', length: doc.lists[index].items.length };
      doc.lists[index].items.push({ source: item.source, id: item.id, hash: item.hash, name: item.name });
      persist(account.id);
      return { status: 'appended', length: doc.lists[index].items.length };
    },
    // 冲突三选落地。只有 replace 动数据；记录原本指向被替换的那一首时，跟着换成新身份（还是同一首歌）。
    resolve(index, song, lease, choice) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      const outcome = resolveConflict(doc.lists[index].items, item, choice);
      if (outcome.status === 'replaced') {
        const record = doc.records[index];
        if (record && identify(record) === identify(outcome.previous)) {
          doc.records[index] = { source: item.source, id: item.id, hash: item.hash, name: item.name };
        }
        persist(account.id);
      }
      return { status: outcome.status, at: outcome.at, previous: outcome.previous };
    },
    // 记录只保存歌曲身份；不保存歌曲内秒数（规格 10/12）。
    note(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      const at = indexOfItem(doc.lists[index].items, item);
      if (at < 0) throw new Error('记录歌曲不在列表中');
      if (doc.records[index] && identify(doc.records[index]) === identify(item) && saveError === null) {
        return { ...doc.records[index] };
      }
      doc.records[index] = { ...doc.lists[index].items[at] };
      persist(account.id);
      return { ...doc.records[index] };
    },
    recordOf(index) { const { doc } = selected(); assertIndex(index); const record = doc.records[index]; return record ? { ...record } : null; },
    items(index) { const { doc } = selected(); assertIndex(index); return doc.lists[index].items.map(item => ({ ...item })); },
    // 恢复：记录歌曲（从头开始）→ 第一首 → 空列表只提示，不打断当前播放。
    restore(index) { const { doc } = selected(); assertIndex(index); return restorePlan(doc.lists[index].items, doc.records[index]); },
    // 排序只动列表；记录按身份跟随，不因旧索引漂移（规格 41/12）。
    move(index, song, to, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const ids = moveItem(doc.lists[index].items, describeSong(song), to);
      persist(account.id);
      return ids;
    },
    // 移除：记录曲被删优先原后一首，否则剩余前一首，空则清记录（规格 17/55）。
    remove(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const outcome = removeItem(doc.lists[index].items, doc.records[index], describeSong(song));
      doc.records[index] = outcome.record;
      persist(account.id);
      return { removed: outcome.removed, record: outcome.record?.id ?? null };
    },
    // 播放意图：插件先取令牌，真正调用宿主前再提交。确认清空或账号切换后令牌作废，
    // 迟到的结果在碰到宿主之前就被拒（规格 17；宿主的 clearQueue 不会撤回已解析的请求）。
    // 带 song 时把这首歌的身份一起记下：只有宿主真的开始播放之后，调用方才用 commitPlay 落记录。
    // 记录跟身份不跟索引，也不保存秒数（规格 10/12）；播放失败或账号换了，记录就停在原处不动。
    beginPlay(index, lease, song) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      let item = null;
      if (song !== undefined && song !== null) {
        const wanted = describeSong(song);
        const at = indexOfItem(doc.lists[index].items, wanted);
        if (at < 0) throw new Error('记录歌曲不在列表中');
        item = { ...doc.lists[index].items[at] };
      }
      const token = `play-${++playToken}`;
      intents.set(token, { index, account: account.id, generation: account.generation, epoch: epochs[index], item });
      return { token, index, item };
    },
    playIntent(token, lease) {
      const { doc, intent } = checkedPlayIntent(token, lease);
      return { item: intent.item && { ...intent.item }, items: doc.lists[intent.index].items.map(item => ({ ...item })) };
    },
    // 宿主真的开播之后才把播放记录和当前列表一起提交。
    commitPlay(token, lease) {
      const { account, doc, intent: { index, item } } = checkedPlayIntent(token, lease);
      intents.delete(token);
      doc.current = index;
      if (item) doc.records[index] = { ...item };
      persist(account.id);
      return true;
    },
    // 清空：请求与执行分离。未拿到用户确认前不动内容，确认后清内容和记录；
    // 停止播放与“保留模式”由宿主队列负责（本层不持有播放状态）。
    requestClear(index, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const token = `clear-${++confirmToken}`;
      confirmations.clear();
      confirmations.set(token, { index, account: account.id, generation: account.generation,
        list: JSON.stringify(doc.lists[index]), current: doc.current });
      return { token, index, items: doc.lists[index].items.length };
    },
    cancelClear(token) { return confirmations.delete(token); },
    checkClear(token, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      const pending = confirmations.get(token);
      if (!pending || pending.account !== account.id || pending.generation !== account.generation) throw new Error('确认已失效：拒绝清空');
      if (pending.current !== doc.current || pending.list !== JSON.stringify(doc.lists[pending.index])) throw new Error('列表内容已变化，请重新确认清空');
      return pending.index;
    },
    confirmClear(token, lease) {
      this.checkClear(token, lease);
      const { account, doc } = selected();
      const pending = confirmations.get(token);
      confirmations.delete(token);
      doc.lists[pending.index].items.length = 0;
      doc.records[pending.index] = null;
      epochs[pending.index] += 1;
      persist(account.id);
      return { index: pending.index, items: 0, record: null };
    },
    // ── 宿主队列整体替换（票 14）─────────────────────────────────────────────
    // 判定只用可观测状态：把宿主队列描述成条目数组，比较两次快照的身份与顺序（要求 2）。
    // 这里**不写任何列表**：只登记现状并给出「要不要问用户」的结论（要求 1）。
    observeQueue() {
      let entries;
      try { entries = queueEntries().entries; } catch { return { kind: 'unknown', key: '', asked: false }; }
      const key = queueKey(entries);
      const owner = adapter.account().id;
      const previous = owner === null ? null : tracked.get(owner) ?? null;
      if (owner !== null) tracked.set(owner, entries);
      if (!previous) return { kind: 'same', key, asked: false };
      const kind = classifyQueue(previous, entries).kind;
      return { kind, key, asked: owner !== null && asked.get(owner) === key };
    },
    // 用户取消这次同步：记下「这份队列已经问过了」，同一次替换不再反复弹（要求 5）。
    dismissQueue(key) {
      const owner = adapter.account().id;
      if (owner === null || typeof key !== 'string' || key === '') return false;
      asked.set(owner, key);
      return true;
    },
    // 只算计划、不改数据：选择器据此显示会覆盖成几首，或超限时说明无法同步（要求 6）。
    adoptionPlan(index, options = {}) {
      const entries = queueEntries().entries;
      if (index === undefined) return adoptPlan({ name: '', items: [] }, entries, { sources: options.sources });
      const { doc } = selected();
      assertIndex(index);
      return adoptPlan(doc.lists[index], entries, { record: doc.records[index], sources: options.sources });
    },
    // 用户确认之后：整份覆盖被选中的那**一个**列表，记录按身份重建；
    // 只同步已换过的宿主队列时保留当前列表和浏览列表。确认歌单播放后，记录实际开播的歌曲。
    adoptQueue(index, lease, options = {}, key, started = null) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const entries = queueEntries().entries;
      if (typeof key === 'string' && key !== '' && queueKey(entries) !== key) throw new Error('队列已变化：拒绝同步');
      const plan = adoptPlan(doc.lists[index], entries, { record: doc.records[index], sources: options.sources });
      // #36：skipped 一路带出去，面板才能说清「其中 N 首数据不全，已跳过」，
      // 而不是安静地少报数量（校验本身不放宽）。
      if (plan.kind === 'too-many') return { status: 'too-many', count: plan.count, limit: plan.limit, skipped: plan.skipped };
      if (plan.kind === 'conflict') return { status: 'conflict', hash: plan.hash, sources: plan.sources, skipped: plan.skipped };
      if (plan.kind === 'empty') return { status: 'empty', count: 0, record: null, skipped: plan.skipped };
      const played = started && plan.items[indexOfItem(plan.items, started)];
      if (started && !played) throw new Error('当前歌曲不在已确认的歌单中');
      doc.lists[index].items = plan.items;
      doc.records[index] = played ? { ...played } : plan.record;
      if (played) {
        doc.current = index;
        doc.browsing = index;
      }
      epochs[index] += 1;
      persist(account.id);
      return { status: 'adopted', count: plan.count, record: doc.records[index], skipped: plan.skipped };
    },
    counts() { return selected().doc.lists.map(list => list.items.length); }
  };
}

// 把持久化的来源描述还原成宿主能认的歌对象，只为让隔离内容脚本把它当作 rawQueue 的元素交给会话。
// 三个分支的字段名与 describeSong 一一对应（local/cloud/online 都以 hash 为身份），
// 所以 describeSong(hostSong(entry)) 必须还原出同一个 entry；这不是伪造身份，是同一份描述的往返。
// 本地条目刻意只给 hash：宿主的 `rk()` 会自己到 `localSong:<hash>` 记录里取句柄，
// 这正是「重启后不靠 File 也能恢复」的宿主原生路径（源码核对见本票证据文档）。
export function hostSong(entry) {
  if (!entry || typeof entry !== 'object') throw new Error('缺少可靠来源身份');
  if (entry.source === 'local') return { isLocal: true, hash: entry.hash || entry.id, name: entry.name };
  if (entry.source === 'cloud') return { isCloud: true, hash: entry.hash || entry.id, name: entry.name };
  return { hash: entry.hash || entry.id, name: entry.name };
}

// 来源与身份：只认宿主自己的标记与标识，不按歌名合并、不按数组下标当身份、不伪造 hash。
// 本地身份就是宿主自己的 hash（同样是 IndexedDB 句柄记录的键，见 `KO` 与 `tk` 的源码核对）；
// 队列里的云盘条目只有 hash（没有 fileid/kv_id，那两个字段只存在于云盘页列表对象），
// 所以云的 fileid 只作为没有 hash 时的兜底。
export function describeSong(song) {
  if (!song || typeof song !== 'object') throw new Error('缺少可靠来源身份');
  // 已经是来源描述就直接归一返回：会话里存的条目就是这个形状。
  // 持久化条目没有 isLocal/isCloud 标记，若再按宿主字段推断，本地条目会被当成在线歌，
  // 于是「点自己列表里的本地歌」找不到条目、更会走错播放入口。
  if ((song.source === 'online' || song.source === 'local' || song.source === 'cloud') && song.id) {
    return { source: song.source, id: String(song.id), hash: song.hash || '', name: song.name || '' };
  }
  // 本地判定与宿主一致：宿主 bundle 里是
  // `!!e?.isLocal || String(e?.hash || '').startsWith('local_')`（@385797），
  // 只认 isLocal 会让「只带 local_ hash、丢了标记」的本地队列条目落到在线分支走错播放入口。
  // 在线歌的 hash 是 32 位十六进制，不可能以 local_ 开头，所以这条兜底不会误伤在线歌；
  // 云盘仍只看 isCloud，不跟着这条兜底走。
  const source = song.isLocal || String(song.hash || '').startsWith('local_')
    ? 'local'
    : song.isCloud ? 'cloud' : 'online';
  const identity = source === 'local' ? song.hash || song.cacheKey
    : source === 'cloud' ? song.hash || song.fileid || song.kv_id
      : song.hash || song.FileHash;
  if (!identity) throw new Error('缺少可靠来源身份');
  return { source, id: String(identity), hash: song.hash || song.FileHash || '', name: song.name || song.OriSongName || '' };
}

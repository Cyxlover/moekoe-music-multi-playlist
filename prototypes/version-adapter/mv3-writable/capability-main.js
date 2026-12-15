// 由 build-main.mjs 生成，请勿手改；改 ../adapter.mjs、../cover-store.mjs 或 capability-bridge.txt 后重新生成。
(() => {
'use strict';
// PROTOTYPE. These are private build-specific entry points, not official APIs.
const BUILD = Object.freeze({ version: '1.7.2', script: 'index-8oha73DT.js', sha256: '5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee' });
const unref = value => value && value.__v_isRef === true ? value.value : value;

function activeComponents(root, maxNodes = 12000) {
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
async function verifyBuild(document, fetchBytes) {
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
function isLyricsWindow(location) {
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

function connectHost(document, proof, allowReadOnly = false) {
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
const LOCAL_DB = 'LocalMusicDB';
const LOCAL_STORE = 'folderHandles';
const LOCAL_KEY = 'localSong:';
const LOCAL_FAILURES = Object.freeze({
  'no-record': '本地文件记录已不存在：宿主找不到这首歌的文件，请从本地音乐重新加入队列',
  'no-permission': '本地文件读取权限已失效：请到宿主的本地音乐页重新授权该文件夹后重试',
  'host-failed': '宿主没有解析出本地文件，未开始播放',
  'not-started': '宿主没有切到这一首，未开始播放'
});
const CLOUD_FAILURES = Object.freeze({
  'stale-account': '账号已切换：这次云盘解析结果作废，未记录也未开播',
  'not-started': '宿主没有切到这一首云盘歌曲，未开始播放'
});

// 纯策略：只根据事实决定放不放行，不碰宿主，便于用真值表把行为锁死。
function localPlayGuard(fact) {
  if (!fact || typeof fact !== 'object') return { play: false, kind: 'no-record', error: LOCAL_FAILURES['no-record'] };
  if (fact.state === 'file') return { play: true, kind: 'file' };
  if (fact.state === 'handle' && fact.permission === 'granted') return { play: true, kind: 'handle' };
  if (fact.state === 'handle') return { play: false, kind: 'no-permission', error: LOCAL_FAILURES['no-permission'] };
  return { play: false, kind: 'no-record', error: LOCAL_FAILURES['no-record'] };
}

// 云盘解析是异步的：结果只对发起时的那个账号代次有效。宿主没有为云盘分支做 stale 守卫
// （在线的 addSongToQueue 有自增序号守卫，云盘/本地没有），所以这层比较必须由插件自己做。
function isSameAccount(before, after) {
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
async function localHandleRecord(hash) {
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
async function localSourceFact(hash, queue = []) {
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

function hostSong(entry) {
  if (!entry || typeof entry !== 'object') throw new Error('缺少可靠来源身份');
  if (entry.source === 'local') return { isLocal: true, hash: entry.hash || entry.id, name: entry.name };
  if (entry.source === 'cloud') return { isCloud: true, hash: entry.hash || entry.id, name: entry.name };
  return { hash: entry.hash || entry.id, name: entry.name };
}

// 来源与身份：只认宿主自己的标记与标识，不按歌名合并、不按数组下标当身份、不伪造 hash。
// 本地身份就是宿主自己的 hash（同样是 IndexedDB 句柄记录的键，见 `KO` 与 `tk` 的源码核对）；
// 队列里的云盘条目只有 hash（没有 fileid/kv_id，那两个字段只存在于云盘页列表对象），
// 所以云的 fileid 只作为没有 hash 时的兜底。
function describeSong(song) {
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

// 封面缓存的纯规则：缓存键、TTL、容量淘汰、/privilege/lite 路由与响应判定。
// 这里不接触宿主、不接触 DOM、不接触 chrome；输入输出都是普通 JSON 值。
//
// 为什么是独立模块而不是塞进 list-store.mjs：列表条目的字段集合是精确四字段，
// 封面既不进条目也不进列表文档（票 #27 要求独立存储键 `covers`），
// 而取图规则要同时出现在 Worker（写缓存）与页面 MAIN 世界（发请求、判响应）里，
// 只有把这套规则抽出来，两处才共用一份定义。
//
// 命名全部带 cover 前缀：本文件会被 build-worker.mjs 拼在 list-store.mjs 之后、
// 被 build-main.mjs 拼在 adapter.mjs 之前，落在同一个 IIFE 作用域里，
// 叫 text/plain/position 这类通用名会和邻居撞车（撞了就是整份生成物语法错）。

// 与列表数据分开一个键：列表文档的 schema 一个字段都不加（SCHEMA_VERSION 不动）。
const COVERS_KEY = 'covers';
// 容量上限：一首歌一条，2000 条按最坏约 1.2 KB/条（128 字符 hash + 512 字符 url + 字段名）
// 约 2.4 MB，远低于 chrome.storage.local 的配额，同时挡住「无限点播把存储写爆」这条路径。
// 超限不是拒写，是按 at 淘汰最旧的（缓存丢弃没有用户可见的损失，只多一次取图）。
const COVER_LIMIT = 2000;
// 正缓存 30 天：封面地址是稳定 CDN 链接，没必要每次点播都去搜一次。
// 负缓存 7 天：没封面这件事可能是宿主曲库后补的，一周后允许重试，但一天之内翻来覆去重查纯属浪费。
const COVER_TTL = Object.freeze({ hit: 30 * 24 * 60 * 60 * 1000, miss: 7 * 24 * 60 * 60 * 1000 });
// url 长度上限 512：桥的载荷校验用的是 LIMITS，这里留一个显式的独立边界，
// 超过就按「没有封面」处理（负缓存），不让一个超长地址把整次点播拖成 unsupported payload。
const COVER_URL_LIMIT = 512;
// 镜像 list-store.mjs 的 LIMITS.hash（MAIN 世界拿不到 list-store，桥又是经典脚本）。
// 两处一旦分叉，test/cover-store.test.mjs 会直接红。
const COVER_HASH_LIMIT = 128;
// 同理镜像 LIMITS.name：缓存里存的歌手名来自宿主，长度边界要和列表条目一致。
const COVER_NAME_LIMIT = 200;

const coverPlain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const coverHashOk = value => typeof value === 'string' && value.trim().length > 0 && value.length <= COVER_HASH_LIMIT;
const coverName = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit ? value.trim() : null;

// 一条缓存留封面地址（null = 明确没有）、写入时刻，以及可选的歌手名。
// 「有值却读不懂」不能混成 null —— 那会把坏数据伪装成一次有效的负缓存。
//
// 歌手名是顺手存的：/privilege/lite 回的 singername 比条目里的 author 更规范
// （实测有的条目 author 缺失或带噪声），面板要用同一份数据补歌手，就不必再取一次。
// 原有缓存为 {at,url} 或 {at,singer,url}。承接自原生队列且缺一个字段时，加 partial 标记。
function coverShape(value) {
  if (!coverPlain(value)) return null;
  const keys = Object.keys(value).sort().join(',');
  if (!['at,url', 'at,singer,url', 'at,partial,singer,url', 'at,partial,url'].includes(keys)) return null;
  if (!Number.isInteger(value.at) || value.at < 0) return null;
  let singer;
  if (Object.hasOwn(value, 'singer')) {
    singer = coverName(value.singer, COVER_NAME_LIMIT);
    if (!singer) return null;
  }
  const head = singer === undefined ? { at: value.at } : { at: value.at, singer };
  // A partial native entry does not tell us whether an omitted field exists in the catalog.
  if (Object.hasOwn(value, 'partial')) {
    const exactlyOneField = value.url === null ? singer !== undefined : singer === undefined;
    if (value.partial !== true || !exactlyOneField) return null;
    head.partial = true;
  }
  if (value.url === null) return { url: null, ...head };
  if (typeof value.url !== 'string' || value.url.length === 0 || value.url.length > COVER_URL_LIMIT) return null;
  return { url: value.url, ...head };
}

// 读不懂的缓存整体作废（status: 'corrupt'）：缓存是纯派生数据，丢了只多一次网络请求，
// 但「一半能读一半读不懂」时如果只留能读的那半，就等于凭空改写用户的观察结果。
function parseCovers(raw) {
  if (raw === undefined || raw === null) return { status: 'empty', covers: {} };
  if (!coverPlain(raw)) return { status: 'corrupt', covers: {} };
  const covers = {};
  for (const [hash, value] of Object.entries(raw)) {
    if (!coverHashOk(hash)) return { status: 'corrupt', covers: {} };
    const entry = coverShape(value);
    if (!entry) return { status: 'corrupt', covers: {} };
    covers[hash] = entry;
  }
  return { status: 'ok', covers };
}

const coverAlive = (entry, now) => {
  const ttl = entry.url === null ? COVER_TTL.miss : COVER_TTL.hit;
  // 时钟回拨（at 落在未来）按未过期处理：宁可少发一次请求，也不要因为系统时间抖一下就把缓存全清空。
  return now - entry.at < ttl;
};

// 未命中和「命中但没有封面」必须能区分：前者要发请求，后者不能发。
// singer 一律给出（没有就是 null），这样调用方不用区分「字段缺失」和「没有歌手」。
function coverLookup(covers, hash, now) {
  if (!coverPlain(covers) || !coverHashOk(hash)) return { hit: false };
  const entry = coverShape(covers[hash]);
  if (!entry || !coverAlive(entry, now)) return { hit: false };
  return { hit: true, url: entry.url, singer: entry.singer ?? null, ...(entry.partial ? { partial: true } : {}) };
}

function pruneCovers(covers, now) {
  const kept = {};
  for (const [hash, raw] of Object.entries(coverPlain(covers) ? covers : {})) {
    const entry = coverShape(raw);
    if (entry && coverAlive(entry, now)) kept[hash] = entry;
  }
  return kept;
}

// 写入一条缓存：先清过期，再按上限淘汰最旧的。
// 返回 null 表示这次写入不合法（调用方据此报错，不要把坏值写进存储）。
function coverStore(covers, hash, url, now, singer) {
  if (!coverHashOk(hash)) return null;
  if (!Number.isInteger(now) || now < 0) return null;
  const entry = coverShape(singer === undefined || singer === null ? { url, at: now } : { url, at: now, singer });
  if (!entry) return null;
  const next = pruneCovers(covers, now);
  next[hash] = entry;
  return { covers: next, evicted: evictCovers(next) };
}

function evictCovers(covers) {
  let evicted = 0;
  const keys = Object.keys(covers);
  if (keys.length > COVER_LIMIT) {
    // at 升序、同 at 按 hash 升序：淘汰顺序必须可复现，否则同一份数据两次运行留下不同的条目。
    const order = keys.sort((left, right) => covers[left].at - covers[right].at || (left < right ? -1 : left > right ? 1 : 0));
    for (const stale of order.slice(0, keys.length - COVER_LIMIT)) { delete covers[stale]; evicted += 1; }
  }
  return evicted;
}

function storeQueueMetadata(covers, entries, at) {
  const next = pruneCovers(covers, at);
  for (const item of entries) {
    if (!coverPlain(item) || !coverHashOk(item.hash) || ['__proto__', 'constructor', 'prototype'].includes(item.hash)) continue;
    if (item.url !== null && (typeof item.url !== 'string' || !/^https?:\/\//i.test(item.url))) continue;
    const native = coverShape({ at, url: item.url, ...(item.singer === undefined ? {} : { singer: item.singer }) });
    if (!native || (native.url === null && !native.singer)) continue;
    const prior = next[item.hash];
    const url = native.url ?? prior?.url ?? null;
    const singer = native.singer ?? prior?.singer;
    next[item.hash] = { at, url, ...(singer ? { singer } : {}), ...(!url || !singer ? { partial: true } : {}) };
  }
  evictCovers(next);
  return next;
}

// /privilege/lite 是唯一「入参只有 hash」的封面通道（/images 与 /audio 均已实测否掉）。
// 参数必须写进 query string、第二个参数给空对象：写成 payload 形式实测 502 / error_code -1。
function coverPath(hash) {
  if (!coverHashOk(hash)) return null;
  return `/privilege/lite?hash=${encodeURIComponent(hash)}`;
}

// 判定一次 /privilege/lite 的响应，三种结论必须能区分开：
//   cover   拿到封面地址（写正缓存）
//   missing 确实没有封面（写负缓存，7 天后再试）
//   failed  这次请求不可信（网络异常、超时、非 200、body.status 不是 1、data 空、信封读不懂）
//
// 这条边界是真机实测逼出来的：**假 hash 也会「成功」**——
// `hash=AAAAAAAABBBBBBBBCCCCCCCCDDDDDDDD` 返回 `status 200 / body.status 1 / dataLen 1`（耗时 3245 ms），
// 只是 `info.image` 是空的。所以 HTTP 状态与 `body.status` 都不能当作「查到了」的证据，
// 也不能当作「确实没有」的证据；唯一可信的信号是 `info.image` 本身。
// 反过来，把服务器抽风、慢到超时（实测这个接口能慢过 3 秒）当成「没有封面」，
// 就会把一次网络波动写成 7 天的负缓存——所以除了 image 为空，其余全部落到 failed，不写负缓存。
// 响应里的 hash 是请求 hash 的原样回显（真机两次实测），但缓存键由调用方用**请求时**的 hash 决定，
// 不拿回显值回写，免得哪天宿主改了归并策略就把缓存写串。
function coverAnswer(answer) {
  if (!coverPlain(answer)) return { kind: 'failed' };
  // kugouapi.request 的既有契约是 {status, body, cookie, headers}（test/sandbox.js）；
  // 未包裹的 body 也认，免得真机形态与夹具不同时整条通道失效。
  const wrapped = Object.prototype.hasOwnProperty.call(answer, 'body');
  if (wrapped && answer.status !== 200) return { kind: 'failed' };
  const body = wrapped ? answer.body : answer;
  if (!coverPlain(body)) return { kind: 'failed' };
  if (body.status !== 1) return { kind: 'failed' };
  const rows = body.data;
  if (!Array.isArray(rows) || rows.length === 0) return { kind: 'failed' };
  // 走到这里，宿主确实为这个 hash 交回了一条记录；下面判定这条记录有没有可用封面。
  const row = coverPlain(rows[0]) ? rows[0] : null;
  if (!row) return { kind: 'failed' };
  const info = coverPlain(row.info) ? row.info : null;
  // #51 返工二（真机）：`/privilege/lite` 对 `C552DCBA…` 回了 `singername = "成立措、勒毛索南卓玛"`，
  // 只是 `info.image` 是空串。旧规则只判 image，把同一条记录里的歌手丢了，
  // 下游 `isolated-lists.mjs` 于是拿不到 `answer.author`，负缓存写成 `{url:null}`（无 singer），
  // 播放条回落成宿主自己的兜底串。歌手与封面是**同一条记录里的两件事**，各判各的：
  // 有封面没歌手、有歌手没封面，都得把自己那半带出去。
  const singerOf = row => coverName(row.singername, 200);
  // 没有歌手就整个键不出现（不是 `author: null`）：隔离层要的是「有没有这个键」。
  const withSinger = (result, row) => {
    const author = singerOf(row);
    return author === null ? result : { ...result, author };
  };
  // 只有「宿主明确说这一首没有封面」才写负缓存：info 存在，且 image 是明确的空串（含全空白）。
  // #51 返工（真机 §7）：info 缺失 / info 为 null / 没有 image 键 / image 为 null 或不是字符串，
  // 都是「这一次没说」——旧版本把它们判成 missing，写出 7 天负缓存，
  // 于是接口恢复之后那首歌也不会再被问一次，播放条一直显示宿主的兜底歌手。
  if (!info || typeof info.image !== 'string') return { kind: 'failed' };
  if (info.image.trim().length === 0) return withSinger({ kind: 'missing' }, row);
  const url = info.image.trim().replace('{size}', '480');
  // 地址加载不出来也等于没有封面：protocol-relative 在 file 页会解析成 file://，
  // file: 地址与超长地址同样进不了 <img>。这些都稳定复现，所以按 missing 记住，别反复重查。
  // 歌手照样带出去：地址不可用与「这个人不知道是谁」是两件事。
  if (!/^https?:\/\//i.test(url) || url.length > COVER_URL_LIMIT) return withSinger({ kind: 'missing' }, row);
  // 歌手只在宿主自己没给出真实歌手时用来补位（「缺失时不要覆盖已有的 author」）；
  // 专辑名是可选展示信息。
  return withSinger({ kind: 'cover', url, album: coverName(row.albumname, 200) }, row);
}

// 两处放行：本地夹具的 127.0.0.1，和真实客户端 mainnet 的 file:// 主窗口。mainnet 走
// appServices.js 的 mainWindow.loadFile(path.join(__dirname,'../dist/index.html'))，载入的是
// <安装目录>/resources/app.asar/dist/index.html；按协议 + 安装同形路径判定，不依赖任何测试夹具
// 专用的全局钩子（真实客户端没有那些全局）。
const fileMainWindow = location.protocol === 'file:' && /\/resources\/app\.asar\/dist\/index\.html$/.test(location.pathname);
// #35：歌词窗口是同一个 dist/index.html 加 `#lyrics`（appServices.js:239-240 的第二个 BrowserWindow）。
// match pattern 不能按 hash 过滤，注入必然发生，所以这里先判掉：连 message 监听与菜单定时器都不装，
// 一个能力调用都不接 —— 那个窗口里 PlayerControl 没挂载，接了也只能一路超时。
if (isLyricsWindow(location)) return;
if ((location.hostname !== '127.0.0.1' && !fileMainWindow) || window.__moekoeCapabilityBridge) return;
window.__moekoeCapabilityBridge = true;

// Capability layer: atomic host actions only. It keeps pending host actions in memory,
// accepts no storage key, and returns only plain copies (never host objects).
const ACTIONS = new Set(['snapshot', 'context', 'append', 'play', 'activate-list-queue', 'pause', 'cover', 'fill-current-metadata', 'playlist-choice']);
// 载荷上限只有一个事实来源：list-store.mjs 的 LIMITS。桥是经典脚本、没有模块解析器，
// 所以这个占位符由 build-main.mjs 在拼接时替换成实际数值，模板里不写死数字。
// （两处各写一份 64/128 已经害过一次：真实本地 hash 62–120 字符，>64 在桥上就被判
//   unsupported payload，到不了会话层。见 docs/validation/ticket-7d-*.md §10.8。）
const LIMITS = Object.freeze({ name: 200, hash: 128, id: 128 });

function bytes(url) {
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest(); req.open('GET', url); req.responseType = 'arraybuffer';
    // file:// 读同目录脚本时 status 可能是 0 而不是 200（webSecurity:true 的 Electron）；本客户端
    // webSecurity:false，实测 200。两种都认，且 onerror 仍然拒绝。
    req.onload = () => (req.status === 200 || req.status === 0) ? resolve(req.response) : reject(new Error('script unavailable'));
    req.onerror = () => reject(new Error('script unavailable')); req.send();
  });
}

// 票 #32（7v）用户决定：整包指纹**每个 document 只验一次**（不是按时间节流）。
// 原先每个动作都重下一次 dist 脚本、重算一次 SHA-256；真机上一条面板命令就要付一次
// ~830 KB 的重新读取（审计表第 7 行）。一个 document 里的脚本引用不会变，验一次就够。
// 只在**成功之后**记住：失败不缓存，下一次动作会重新验，构建被换掉时仍然当场拒绝。
// 并发的两个动作共用同一次在飞的校验，不各下一遍。页面重载 = 新的 document = 新的闭包，
// 这条缓存随文档一起消失，不需要任何失效逻辑。
let buildProof = null;
let buildProofPending = null;
function verifiedBuild() {
  if (buildProof) return Promise.resolve(buildProof);
  if (buildProofPending) return buildProofPending;
  buildProofPending = verifyBuild(document, bytes).then(proof => {
    buildProof = proof;
    buildProofPending = null;
    return proof;
  }, error => {
    buildProofPending = null;
    throw error;
  });
  return buildProofPending;
}

const text = (value, limit) => typeof value === 'string' && value.length > 0 && value.length <= limit;
// 拒绝时把实际上限写进文本：面板会把失败原因原样显示给用户（规格 18），只说
// "unsupported payload" 用户没法知道是哪个字段太长、长多少。形状不符（字段多了/少了）
// 仍然只回一句 unsupported payload——那是调用方的编程错误，不是用户能处理的事。
const unsupported = payload => {
  if (payload && typeof payload === 'object') {
    for (const field of ['hash', 'name', 'id']) {
      if (typeof payload[field] === 'string' && payload[field].length > LIMITS[field]) {
        return { ok: false, error: `unsupported payload: ${field} ${payload[field].length} 字符超过上限 ${LIMITS[field]}` };
      }
    }
  }
  return { ok: false, error: 'unsupported payload' };
};
const song = value => {
  if (!value || typeof value !== 'object') return null;
  if (Object.keys(value).sort().join(',') !== 'hash,name') return null;
  if (!text(value.hash, LIMITS.hash) || !text(value.name, LIMITS.name)) return null;
  return { hash: value.hash, name: value.name };
};
// 点歌/恢复带的是持久化的来源描述（source,id,hash,name）：来源决定用哪个宿主入口，
// 不能靠歌名或显示文本去猜（规格 11）。字段集合必须精确相等，多一个就整条拒绝。
// #27（7s）：在线点播可以多带一个 `img` —— 那是隔离层刚刚取到的 480 封面。它只影响
// `addSongToQueue` 的第 3 参，不改变条目身份、也不写进列表数据。
//
// #51（7y）：还可以多带一个 `author` —— 隔离层从封面缓存或这一轮 /privilege/lite 的 singername
// 拿到的歌手。它只影响 `addSongToQueue` 的第 4 参 / `addCloudMusicToQueue` 的第 3 参，
// 同样不改变条目身份、不写进列表数据。长度上限与封面缓存里存歌手名的边界一致（200）。
const SOURCES = new Set(['online', 'local', 'cloud']);
const IMG_LIMIT = 512;
const AUTHOR_LIMIT = 200;
const entry = value => {
  if (!value || typeof value !== 'object') return null;
  const keys = Object.keys(value).sort().join(',');
  // 键集合按字典序拼串比较（Object.keys(...).sort()）：author 排在 hash 之前。
  const withImg = keys === 'hash,id,img,name,source' || keys === 'author,hash,id,img,name,source';
  const withAuthor = keys === 'author,hash,id,name,source' || keys === 'author,hash,id,img,name,source';
  if (!withImg && !withAuthor && keys !== 'hash,id,name,source') return null;
  if (!SOURCES.has(value.source) || !text(value.id, LIMITS.id) || !text(value.hash, LIMITS.hash) || !text(value.name, LIMITS.name)) return null;
  if (withImg && !text(value.img, IMG_LIMIT)) return null;
  // 全空白等于没有歌手（封面缓存那边同样用 trim 判空），不当成一个合法取值收下。
  if (withAuthor && (!text(value.author, AUTHOR_LIMIT) || value.author.trim() === '')) return null;
  const shaped = { source: value.source, id: value.id, hash: value.hash, name: value.name };
  if (withImg) shaped.img = value.img;
  if (withAuthor) shaped.author = value.author;
  return shaped;
};

function activateListQueue(host, payload) {
  if (!payload || Object.keys(payload).sort().join(',') !== 'accountId,expected,items,track') return unsupported(payload);
  const { accountId, expected, items, track } = payload;
  if (!text(accountId, 64) || !/^[1-9]\d*$/.test(accountId) ||
      !Array.isArray(items) || items.length === 0 || items.length > 1000 ||
      typeof expected !== 'string' || !entry(track)) return unsupported(payload);
  const target = items.map(entry);
  if (target.some(item => !item) || new Set(target.map(item => item.hash)).size !== target.length ||
      !target.some(item => item.hash === track.hash && item.source === track.source)) return unsupported(payload);
  if (host.account().id !== accountId) return { ok: false, kind: 'stale-account', error: '账号已切换：未切换播放队列' };
  const active = current(host);
  const rawQueue = host.rawQueue();
  const described = rawQueue.map(describeSong);
  if (active?.hash !== track.hash || active.source !== track.source ||
      JSON.stringify(described.map(({ source, hash }) => [source, hash])) !== expected) {
    return { ok: false, kind: 'stale-queue', error: '宿主歌曲或队列已变化：请重新从列表播放' };
  }
  const key = ({ source, hash }) => JSON.stringify([source, hash]);
  if (described.length === target.length && target.every((item, index) => key(item) === key(described[index]))) {
    return { ok: true, queue: described };
  }
  const live = new Map();
  described.forEach((item, index) => {
    if (!live.has(key(item))) live.set(key(item), rawQueue[index]);
  });
  // Reuse the host's live entries to keep metadata and local File/handle references.
  // Missing entries use the same source flags and hash the host uses for native playback.
  host.replacePlaybackQueue(target.map(item => live.get(key(item)) ?? hostSong(item)));
  return { ok: true, queue: host.rawQueue().map(describeSong) };
}
// `currentSong` 与 `playing` 都是 1.7.2 `PlayerControl`（connectHost 返回的 player）上的状态：
// currentSong 是 Vue ref，必须经 unref 取值 —— 该读法已在 #2 的 ordinary-* 场景中反复使用
// （test/mv3-electron.cjs 的 current()/identity()/timeProbe()，证据见
// docs/validation/ordinary-queue-file-*.md）。这里只读，不写、不包装、不订阅。
const current = host => {
  try { const item = unref(host.player.currentSong); return item ? describeSong(item) : null; } catch { return null; }
};
// 宿主的播放条与播放页显示的是 `currentSong` 的 `author` 与 `img`：`addSongToQueue` 把第 3 参
// 当封面、第 4 参当歌手原样写进去（bundle 偏移 413631），云盘入口的第 3/4/5 参分别是
// author / timelen / img（偏移 417984）。所以点播与追加必须把**真实**元数据一起交给宿主，
// 否则用户看到的就是占位歌手与默认封面（#22）。
// 真实值只从宿主自己已有的数据里只读取：① 宿主队列里 hash 命中的那一条；② 同 hash 的
// `currentSong`；③ 两处都没有时，使用已查到的元数据或让宿主显示自己的占位值。
// 封面字段名有两种：队列条目用 `img`；在线原始歌曲对象用 `cover`（形如「协议 + 主机 + 路径 +
// `{size}.jpg`」的模板，宿主自己用 `cover.replace('{size}', 480)` 补尺寸）。两种都认，img 优先。
const coverOf = value => {
  if (!value || typeof value !== 'object') return undefined;
  for (const candidate of [value.img, value.cover]) {
    if (typeof candidate !== 'string') continue;
    const url = candidate.trim().replace('{size}', '480');
    if (url && url !== './assets/images/ico.png') return url;
  }
  return undefined;
};
// 空串与全空白都当成「没有歌手」：云盘条目可以是 `author: ''`，歌单页行映射是
// `author: e.author_name || ''`。把它们当成有效值传给宿主，播放条就显示成空/兜底串（#51 的现场）。
const authorOf = value => {
  if (!value || typeof value.author !== 'string') return undefined;
  const trimmed = value.author.trim();
  return trimmed === '' ? undefined : trimmed;
};

function fillCurrentMetadata(host, payload) {
  if (!payload || typeof payload !== 'object' || Object.keys(payload).some(key => !['accountId', 'hash', 'author', 'img', 'whenReady'].includes(key))) return unsupported(payload);
  const { accountId, hash, author, img, whenReady } = payload;
  if (!text(accountId, 64) || !/^[1-9]\d*$/.test(accountId) || !text(hash, LIMITS.hash)) return unsupported(payload);
  if (author !== undefined && (!text(author, AUTHOR_LIMIT) || !author.trim())) return unsupported(payload);
  if (img !== undefined && (!text(img, IMG_LIMIT) || !/^https?:\/\//i.test(img))) return unsupported(payload);
  if (whenReady !== undefined && whenReady !== true) return unsupported(payload);
  if (author === undefined && img === undefined) return unsupported(payload);
  if (host.account().id !== accountId) return { ok: true, applied: false };
  const playingSong = unref(host.player.currentSong);
  const identity = current(host);
  if (identity?.source !== 'online' || identity.hash !== hash) return { ok: true, applied: false };

  // SongQueue publishes the new hash before resolving its audio URL. PlayerControl then
  // replaces the whole object. A paused song restored from disk is already settled.
  if (whenReady && unref(host.player.playing) !== true) {
    let persisted = null;
    try { persisted = JSON.parse(window.localStorage.getItem('current_song')); } catch { /* wait for playback */ }
    if (persisted?.hash !== hash) return { ok: true, applied: false, preparing: true };
  }

  // PlayerControl renders the reactive current song's img/author. Fill empty
  // fields only; this cannot start playback, reorder the queue, or touch a later song.
  let applied = false;
  if (author !== undefined && !authorOf(playingSong)) {
    playingSong.author = author;
    applied = true;
  }
  if (img !== undefined && !coverOf(playingSong)) {
    playingSong.img = img;
    applied = true;
  }
  return { ok: true, applied };
}
// 票面的优先级要的是「取第一个真有值的」，不是 `??`（它只挡 null/undefined，挡不住空串）。
const firstAuthor = (...candidates) => {
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return undefined;
};
const timeOf = value => value && typeof value.timeLength === 'number' && Number.isFinite(value.timeLength) && value.timeLength > 0 ? value.timeLength : undefined;
// 三个字段各自独立降级：队列条目缺封面时，同 hash 的 currentSong 还能补上；都没有就是 undefined。
const metadata = (host, hash, source) => {
  const found = { author: undefined, img: undefined, timeLength: undefined };
  const take = value => {
    if (!value || typeof value !== 'object') return;
    if (found.author === undefined) found.author = authorOf(value);
    if (found.img === undefined) found.img = coverOf(value);
    if (found.timeLength === undefined) found.timeLength = timeOf(value);
  };
  const same = value => {
    if (!value || (value.hash || value.FileHash) !== hash) return false;
    try { return describeSong(value).source === source; } catch { return false; }
  };
  try { for (const item of host.rawQueue()) if (same(item)) take(item); } catch { /* 队列读不到就只用 currentSong */ }
  try { const item = unref(host.player.currentSong); if (same(item)) take(item); } catch { /* 读不到就不传 */ }
  return found;
};
// 播放位置（秒）。1.7.2 的 `PlayerControl.expose({...})` 只有 11 个键，**没有** currentTime /
// progress / audio；音频元素是 `new Audio` 且从不进 DOM（document.querySelector('audio') 在真实
// 客户端取不到）。宿主自己把播放位置持久化在 localStorage['player_progress']：AudioController 的
// timeupdate 回调以 200ms 节流写入 audio.currentTime，换歌时由宿主写成 '0'。源码位置与偏移见
// docs/validation/ticket-7i-play-confirmation.md。这里只读这一处：不订阅、不包装、不写宿主。
// 读不到就回 null —— 绝不拿 0 冒充「在放」（0 和「没读出来」必须能区分）。
const position = () => {
  try {
    const raw = window.localStorage.getItem('player_progress');
    if (typeof raw !== 'string' || raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch { return null; }
};
const summary = (host, rawQueue = host.rawQueue()) => {
  const identity = current(host);
  const playingSong = unref(host.player.currentSong);
  return {
    accountId: host.account().id,
    queue: rawQueue.map(entry => describeSong(entry)),
    current: identity,
    currentMetadataMissing: identity?.source === 'online'
      ? { author: !authorOf(playingSong), img: !coverOf(playingSong) }
      : null,
    playing: unref(host.player.playing) === true,
    position: position()
  };
};

// Only explicit queue adoption needs public display fields across worlds. The
// regular polling snapshot stays unchanged and never carries raw host objects.
function queueDisplayMetadata(rawQueue) {
  const entries = new Map();
  for (const value of rawQueue) {
    let item;
    try { item = describeSong(value); } catch { continue; }
    if (item.source !== 'online' || entries.has(item.hash)) continue;
    const img = coverOf(value);
    const author = authorOf(value);
    const url = typeof img === 'string' && img.length <= COVER_URL_LIMIT && /^https?:\/\//i.test(img) ? img : null;
    const singer = author && author.length <= COVER_NAME_LIMIT ? author : undefined;
    if (url === null && singer === undefined) continue;
    entries.set(item.hash, { hash: item.hash, url, ...(singer ? { singer } : {}) });
    if (entries.size === 1000) break;
  }
  return [...entries.values()];
}

// ---- 封面取图（票 #27 / 7s） ----
// 宿主播放条只认 currentSong.img，没有按 hash 反查的兜底；/images 与 /audio 两条路已实测拿不到封面，
// 唯一可用通道是 /privilege/lite（入参只有 hash）。参数必须写进 query string、第二个参数给空对象：
// 写成 payload 形式实测回 502 / error_code -1。
//
// 这里只发一次请求、只读响应，不碰宿主任何对象，所以它放在 connectHost 之前：
// 取封面不需要登录态，也不需要队列；页面重建过的宿主对象跟封面没有关系。
// 结论分三种（cover / missing / failed）由 cover-store.mjs 判定，本文件不另写一套规则：
// 只有 info.image 为空才是「确实没有」，超时与非 200 一律 failed，绝不写负缓存。
async function coverFor(payload) {
  const target = song(payload);
  if (!target) return unsupported(payload);
  const route = coverPath(target.hash);
  if (!route) return unsupported(payload);
  const api = window.kugouapi;
  if (!api || typeof api.request !== 'function') return { ok: false, error: 'kugouapi unavailable' };
  let answer;
  try { answer = await api.request(route, {}); }
  catch (error) { return { ok: false, error: String(error && error.message || error) }; }
  // 缓存键用**请求时**的 hash，不看响应里的回显（真机实测回显是原样回显，但归并策略是宿主的事）。
  return { ok: true, hash: target.hash, ...coverAnswer(answer) };
}

// A pending playlist is tied to a single gesture and the live account generation.
let playlistOffer = null;
let playlistSequence = 0;
const playlistChanged = () => window.postMessage({ channel: 'moekoe-playlist-offer-changed' }, location.origin);
function pendingPlaylist() {
  if (playlistOffer && pendingPlaylistAccount(playlistOffer)) return playlistOffer;
  playlistOffer = null;
  return null;
}

async function choosePlaylist(host, payload) {
  if (!payload || Object.keys(payload).sort().join(',') !== 'key,play' ||
      typeof payload.key !== 'string' || !/^playlist:[1-9][0-9]*$/.test(payload.key) ||
      typeof payload.play !== 'boolean') return unsupported(payload);
  const offer = pendingPlaylist();
  if (!offer || offer.state.key !== payload.key) return { ok: false, kind: 'stale', error: '歌单选择已变化，请重新选择' };
  if (!payload.play) {
    playlistOffer = null;
    return { ok: true };
  }
  if (offer.state.loading || offer.state.error || !offer.items.length || host.account().id !== offer.owner.id) {
    return { ok: false, kind: 'stale', error: '歌单尚未就绪，请重新选择' };
  }
  // Consume before awaiting the native player so double confirmation cannot play twice.
  playlistOffer = null;
  await host.player.addPlaylistToQueue(offer.items, false);
  if (cleaned || !pendingPlaylistAccount(offer)) return { ok: false, kind: 'stale-account', error: '账号已切换，歌单选择已失效' };
  const rawQueue = host.rawQueue();
  const result = summary(host, rawQueue);
  if (result.queue.length !== offer.items.length ||
      result.queue.some((item, index) => item.source !== 'online' || item.hash !== offer.items[index].hash)) {
    return { ok: false, kind: 'stale-queue', error: '宿主队列已变化，列表未同步' };
  }
  return { ok: true, ...result, queueMetadata: queueDisplayMetadata(rawQueue) };
}

function pendingPlaylistAccount(offer) {
  try { return Boolean(menuHost && isSameAccount(offer.owner, menuHost.account())); } catch { return false; }
}

async function perform(action, payload) {
  let proof;
  try { proof = await verifiedBuild(); } catch { return { ok: false, error: '无法验证播放器入口，请检查版本兼容性' }; }
  if (action === 'cover') return coverFor(payload);
  // connectHost 写在 try **里面**：「定位不到挂载根」「播放器形状变化」「缺少已验证的 Store」
  // 与「宿主拒绝这条命令」是同一类失败，都必须带着原因回到隔离侧（#42）。
  // 它抛在 try 外面时，perform 返回的是一个没人接的 rejection，receive() 的 await 把它丢掉，
  // 页面一个应答都不发 —— 隔离侧只能等满 5 秒拿到 'bridge timeout'，面板上显示
  // 「与页面通信超时，请刷新页面后重试」，而真实原因（宿主结构变了）刷新页面也不会消失。
  let host = null;
  try {
    host = connectHost(document, proof, true);
    let unavailable = host.readOnly;
    if (!unavailable && !builds.has(proof.hash)) {
      try {
        unavailable = host.rawQueue().some(item => !describeSong(item).hash);
      } catch { unavailable = true; }
    }
    if (unavailable) {
      const accountId = host.account().id;
      if (!accountId) return { ok: false, kind: 'signed-out', error: '未登录' };
      return { ok: false, accountId, kind: 'read-only', error: '播放器或队列接口不兼容，仅可查看和导出列表' };
    }
    const source = action === 'append' ? 'online' : action === 'play' ? payload?.source : null;
    if (source && !host.sources.includes(source)) return { ok: false, error: '当前版本缺少该来源的播放接口' };
    if (action === 'fill-current-metadata') return fillCurrentMetadata(host, payload);
    if (action === 'activate-list-queue') return activateListQueue(host, payload);
    if (action === 'playlist-choice') return await choosePlaylist(host, payload);
    // 未登录时宿主没有账号（`account()` 读的是 `auth.UserInfo.userid`，见 adapter.mjs 的 identity()）。
    // 这时如实报告「未登录」，而不是交回一个没有账号的快照：上层据此不启用列表功能（规格 7）。
    if (action === 'snapshot') {
      const accountId = host.account().id;
      if (typeof accountId !== 'string' || accountId === '') return { ok: false, kind: 'signed-out', error: '未登录' };
      const playlist = pendingPlaylist()?.state;
      if (payload?.includeQueueMetadata !== true) return { ok: true, ...summary(host), ...(playlist ? { playlist } : {}) };
      if (Object.keys(payload).length !== 1) return unsupported(payload);
      const rawQueue = host.rawQueue();
      return { ok: true, ...summary(host, rawQueue), queueMetadata: queueDisplayMetadata(rawQueue), ...(playlist ? { playlist } : {}) };
    }
    if (action === 'pause') {
      if (payload?.accountId !== undefined && payload.accountId !== host.account().id) {
        return { ok: false, error: '账号已切换，未暂停' };
      }
      await host.player.pause();
      return { ok: true, playing: unref(host.player.playing) === true };
    }
    // 菜单上下文：只回报最近一次宿主右键里的歌曲身份，不回报任何宿主对象。
    // 页面重建后再挂载的 ContextMenu 在这里补装（安装是幂等的）；skippedRestores 是
    // 「宿主自己换掉了方法、我们只记录不动」的次数，给真机取证用。
    //
    // #41 返工（真机）：还要回答两件事——这一次右键到底有没有经过我们的包装（invocations），
    // 以及包装拒收了什么（capture.reason / capture.keys，只带字段名不带值）。
    // 没有把握时隔离层宁可不出插件项，也不能拿上一次的身份去写列表。
    if (action === 'context') {
      installMenuCapture(host);
      return {
        ok: true,
        context: lastContext,
        skippedRestores: restoreSkips,
        invocations: captureCalls,
        capture: { calls: captureCalls, rejected: captureRejected, reason: captureReason, keys: captureKeys }
      };
    }
    if (action === 'append') {
      const target = song(payload);
      if (!target) return unsupported(payload);
      // 菜单追加也走在线入口，参数顺序与在线点播相同（封面第 3、歌手第 4）；元数据同样只读取。
      const meta = metadata(host, target.hash, 'online');
      await host.player.addSongToQueue(target.hash, target.name, meta.img, meta.author);
      return { ok: true, ...summary(host) };
    }
    // `play` 的宿主入口与 #2 已实测的点播一致：`addSongToQueue(hash, name, img, author)` 会真的开始播放
    // 这一首（test/mv3-electron.cjs 的 selectD/start/playRestored 都走它，证据见
    // docs/validation/ordinary-queue-file-*.md 的 ordinary-select-start / ordinary-restore）。
    // 云盘用 `addCloudMusicToQueue(hash, name, author, timelen, img)`，见同文件的 startCloud。
    // 本地用 `addLocalMusicToQueue(song)`，宿主自己按 hash 找到文件（见 docs/validation/ticket-5-*.md）。
    const chosen = entry(payload);
    if (!chosen) return unsupported(payload);
    if (chosen.source === 'online') {
      const meta = metadata(host, chosen.hash, 'online');
      // Match native playback. Saved or fetched display data only fills gaps.
      await host.player.addSongToQueue(chosen.hash, chosen.name, meta.img ?? chosen.img, firstAuthor(meta.author, chosen.author));
      return { ok: true, ...summary(host) };
    }
    if (chosen.source === 'local') {
      // 先判定再调用：宿主的本地分支解析不出文件时会先 pause、把曲名改成「获取本地音乐失败」
      // 再在 3 秒后自动切下一首（源码核对见本票证据文档）。那条路径会毁掉用户正在听的东西，
      // 所以没拿到合法文件就不许碰宿主。
      const fact = await localSourceFact(chosen.hash, host.rawQueue());
      const decision = localPlayGuard(fact);
      if (!decision.play) return { ok: false, kind: decision.kind, error: decision.error };
      // 交回宿主的只有它自己已经有的东西：内存里的活条目（含它的 File），或者刚验过权限的句柄。
      // 插件不新建文件、不造 URL、不序列化任何句柄。
      const target = fact.state === 'file'
        ? { ...fact.live, isLocal: true, hash: chosen.hash }
        : { isLocal: true, hash: chosen.hash, name: chosen.name, handle: fact.handle };
      const outcome = await host.player.addLocalMusicToQueue(target);
      if (outcome && outcome.error === true) return { ok: false, kind: 'host-failed', error: LOCAL_FAILURES['host-failed'] };
      // 只认可观察结果：宿主真的切到这首歌，而且来源确实是本地（不许落到在线版本上）。
      const landed = current(host);
      if (!landed || landed.source !== 'local' || landed.hash !== chosen.hash) return { ok: false, kind: 'not-started', error: LOCAL_FAILURES['not-started'] };
      return { ok: true, ...summary(host) };
    }
    // 云盘：解析是异步的，而宿主没有给云盘分支做 stale 守卫（在线分支有自增序号守卫）。
    // 所以把发起时的账号代次与返回后的代次比一次，代次变了就如实报告作废，不当成成功。
    const before = host.account();
    const cloudMeta = metadata(host, chosen.hash, 'cloud');
    // #51：云盘的歌手同样先看宿主队列里那一条；载荷里的只补空缺（隔离层不为云盘取图，通常没有）。
    await host.player.addCloudMusicToQueue(chosen.hash, chosen.name, firstAuthor(cloudMeta.author, chosen.author), cloudMeta.timeLength, cloudMeta.img);
    const after = host.account();
    if (!isSameAccount(before, after)) return { ok: false, kind: 'stale-account', error: CLOUD_FAILURES['stale-account'] };
    const cloud = current(host);
    if (!cloud || cloud.source !== 'cloud' || cloud.hash !== chosen.hash) return { ok: false, kind: 'not-started', error: CLOUD_FAILURES['not-started'] };
    return { ok: true, ...summary(host) };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  } finally { if (host) host.dispose(); }
}

// ---- 在线右键菜单载荷捕获 ----
// 宿主唯一的在线右键入口是 ContextMenu 组件 exposed 的 openContextMenu(event, song, listId)
// （源码核对见 docs/validation/ticket-4-online-menu-and-lists.md：Home / DiscoverNewSongContent /
// PlaylistDetail / Search 四个入口都调它，第二参就是该行的源对象）。这里只包装这一个方法：
// 记下宿主自己交进来的歌曲上下文，然后照常调用原方法——原菜单的每一项都照旧。
// 不挂同名 IPC 监听（宿主 PlayerControl 卸载时会 removeAllListeners），不碰组件内部状态，不改原型。
// 我们装过的每一个宿主对象都记着「原函数」与「我们的包装」，清理由此按引用还原。
// capturedOwners 只为了让 WeakMap 能被遍历（WeakMap 本身不可枚举），
// 还原时立刻从两处都删掉，所以不会长期攥着已卸载的组件。
const captured = new WeakMap();
const capturedOwners = new Set();
let menuHost = null;
let lastContext = null;
let contextOwner = null;
// 宿主自己把方法换成了别的函数时，清理不覆盖它，只在这里记一笔（本票要求「只记录不动」）。
let restoreSkips = 0;
// 包装被调用的次数、没拿到可用身份的载荷有几条、最近一次的拒收原因与载荷字段名。
// 真机现场「有些行始终没有插件项」必须能区分「包装没被调用」与「载荷里没有 hash」，
// 否则只能猜；keys 只记字段名，不记任何值。
let captureCalls = 0;
let captureRejected = 0;
let captureReason = '';
let captureKeys = '';

function forgetCapture(owner) {
  captured.delete(owner);
  capturedOwners.delete(owner);
}

// 还原一个宿主对象。返回是否真的写回了原函数。
// 宿主已经把该属性换成别的函数时不动它——那是宿主的东西，我们只撤回自己的包装。
function releaseMenuCapture(owner) {
  const record = captured.get(owner);
  if (!record) return false;
  forgetCapture(owner);
  if (contextOwner === owner) { lastContext = null; contextOwner = null; }
  let current;
  try { current = owner.exposed && owner.exposed.openContextMenu; } catch { return false; }
  if (current !== record.wrapper) { restoreSkips += 1; return false; }
  owner.exposed.openContextMenu = record.original;
  return true;
}

// 幂等：重复调用、对已经还原过的对象调用都是空操作，不会抛错。
function releaseAllCaptures() {
  for (const owner of [...capturedOwners]) {
    try { releaseMenuCapture(owner); } catch { forgetCapture(owner); }
  }
}

function installMenuCapture(host) {
  if (host.readOnly) return false;
  let owner;
  try {
    owner = host.components().find(component => component.type && component.type.__name === 'ContextMenu' && component.exposed && typeof component.exposed.openContextMenu === 'function');
  } catch { return false; }
  if (!owner) return false;
  // 路由换页：宿主每个页面各挂一个 ContextMenu 实例（Home / DiscoverNewSongContent /
  // PlaylistDetail / Search 各自 q(kA,{ref_key:'contextMenuRef'})），离开的页面已经把实例卸载了。
  // 这里不需要监听 popstate/hashchange，而是每次按当前组件树重新确认「谁在用」——
  // 宿主换实例、换页、甚至换成 replaceState 都同样成立。
  for (const other of [...capturedOwners]) {
    if (other === owner) continue;
    try { releaseMenuCapture(other); } catch { forgetCapture(other); }
  }
  const record = captured.get(owner);
  if (record) {
    if (owner.exposed.openContextMenu === record.wrapper) return true;
    // 属性已不是我们的包装：旧记录里的原函数也不再是宿主现在用的那个，
    // 丢掉旧记录，按当前函数重新装一个（否则包装会把调用转给已经不用的旧函数）。
    forgetCapture(owner);
  }
  const original = owner.exposed.openContextMenu;
  const wrapper = function (event, song) {
    captureCalls += 1;
    let reason = '';
    try {
      captureKeys = song && typeof song === 'object' ? Object.keys(song).slice(0, 24).join(',') : typeof song;
      const hash = song && (song.hash || song.FileHash);
      const name = song && (song.OriSongName || song.name);
      if (typeof hash !== 'string' || hash.length === 0) reason = 'no-hash';
      else if (hash.length > LIMITS.hash) reason = 'hash-too-long';
      else {
        lastContext = { hash, name: typeof name === 'string' ? name.slice(0, LIMITS.name) : '' };
        contextOwner = owner;
      }
    } catch { reason = 'unreadable'; }
    if (reason) { captureRejected += 1; captureReason = reason; }
    return Reflect.apply(original, this, arguments);
  };
  // 只做观察与转交：不改变参数、不改变返回、不吞异常，原方法的语义与错误原样透传。
  captured.set(owner, { original, wrapper });
  capturedOwners.add(owner);
  owner.exposed.openContextMenu = wrapper;
  return true;
}

// 组件是异步挂载的，安装要重试：构建指纹只验一次（verifiedBuild 的文档级缓存，与 perform 共用），
// 之后每次只做 vnode 遍历（廉价），装上就停表。
// 页面重建后再挂载的情况由 context 动作按需补装。
let menuTimer = null;
let menuAttempts = 0;
let menuProof = null;
async function menuTick() {
  menuAttempts += 1;
  if (menuHost?.readOnly) { menuHost.dispose(); menuHost = null; }
  if (menuHost && installMenuCapture(menuHost)) { if (menuTimer) { clearInterval(menuTimer); menuTimer = null; } return; }
  if (menuHost) return;
  let proof;
  try { proof = await verifiedBuild(); } catch { return; }
  menuProof = proof;
  try { menuHost = connectHost(document, proof, true); } catch { menuHost = null; return; }
  if (installMenuCapture(menuHost) && menuTimer) { clearInterval(menuTimer); menuTimer = null; }
}
menuTimer = setInterval(() => { if (menuAttempts > 240) { clearInterval(menuTimer); menuTimer = null; return; } void menuTick(); }, 500);
void menuTick();

// ---- 右键的第一击也要经过包装（#49 / 7x9）----
// 宿主每个页面各挂一个 ContextMenu 实例，而安装时机只有「context 动作」与上面那段 500 ms 轮询；
// 轮询在第一次装成功后就停表了。于是换路由后新页面挂上的新实例，要等到「菜单已经开出来、
// 隔离层来问身份」才被装 —— 这一页的**第一次右键必然丢**（真机证据：capture.calls 第一击 +0、
// 第二击 +1；calls 只可能由包装过的 openContextMenu 增加）。
//
// 捕获阶段先于目标与冒泡：宿主自己的 oncontextmenu 挂在行元素上、走冒泡，所以在 document 的
// 捕获阶段同步把「当前页面的那个实例」包上，宿主随后调用的就已经是包装过的函数。
// 这里只借用已经建立的连接（menuHost 的 components() 每次按当前 vnode 树重新遍历，
// 换页、换实例都跟着变），不新建定时器，也不改变任何既有守卫。
function primeMenuCapture() {
  if (cleaned) return;
  try {
    if (menuHost) { installMenuCapture(menuHost); return; }
    // 指纹已经验过（例如面板早已在工作）时，直接同步建连接；还没有指纹就只能异步补。
    if (!menuProof) { void menuTick(); return; }
    menuHost = connectHost(document, menuProof, true);
    installMenuCapture(menuHost);
  } catch {
    // 宿主结构变了、找不到实例、连接不上：静默返回。绝不抛错，也绝不拦下这次右键。
    try { menuHost = null; } catch { /* 忽略 */ }
  }
}
document.addEventListener('contextmenu', primeMenuCapture, { capture: true });

function capturePlaylistPlay(event) {
  if (cleaned || !menuHost || menuHost.readOnly || event.defaultPrevented || !document.querySelector('aside[data-moekoe-writable][data-ready]:not([data-failed])')) return;
  let load, owner;
  try {
    owner = menuHost.account();
    if (!owner.id) return;
    load = menuHost.playlistPlay(event);
  } catch { return; }
  if (!load) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const offer = {
    owner,
    items: [],
    state: { key: 'playlist:' + ++playlistSequence, count: 0, loading: true, error: null }
  };
  playlistOffer = offer;
  playlistChanged();
  void load().then(tracks => {
    if (pendingPlaylist() !== offer) return;
    const songs = new Map();
    for (const track of tracks) {
      if (!text(track?.hash, LIMITS.hash) || track.hash.startsWith('local_') ||
          !text(track.name, LIMITS.name) || songs.has(track.hash)) continue;
      songs.set(track.hash, {
        hash: track.hash, name: track.name, timelen: track.timelen,
        cover: typeof track.cover === 'string' ? track.cover : undefined,
        author: typeof track.author === 'string' ? track.author : undefined
      });
    }
    offer.state.count = songs.size;
    if (songs.size > 1000) {
      offer.state.error = '歌单超过 ' + 1000 + ' 首，无法整份同步';
    } else if (!songs.size) {
      offer.state.error = '歌单没有可播放的歌曲';
    } else {
      offer.items = [...songs.values()];
    }
  }).catch(error => {
    offer.state.error = String(error?.message || '歌单读取失败，请重试');
  }).finally(() => {
    if (pendingPlaylist() !== offer) return;
    offer.state.loading = false;
    playlistChanged();
  });
}
document.addEventListener('click', capturePlaylistPlay, true);

// file 页的 location.origin 实测是字符串 'file://'，但同一个窗口收到的消息 event.origin 是 'null'
// （不透明来源的序列化结果）。http 下两者相等，所以只在 file 页额外接受 'null'。
const trustedSource = event => event.origin === location.origin || (location.protocol === 'file:' && event.origin === 'null');

const receive = async event => {
  const m = event.data;
  if (event.source !== window || !trustedSource(event)) return;
  if (!m || typeof m !== 'object' || Object.keys(m).sort().join(',') !== 'action,channel,id,payload') return;
  if (m.channel !== 'moekoe-capability-request' || !ACTIONS.has(m.action)) return;
  if (typeof m.id !== 'string' || !/^[0-9a-f-]{36}$/.test(m.id)) return;
  const result = await perform(m.action, m.payload);
  // 答复同样用 location.origin：file 页实测 'file://' 能送达隔离脚本（#7a 的 targetOrigin 探针）。
  // 注意别和 trustedSource 搞混：接收侧要看的是序列化后的 'null'，发送侧匹配的是文档自己的 origin 串。
  window.postMessage({ channel: 'moekoe-capability-response', id: m.id, result }, location.origin);
};

window.addEventListener('message', receive);
// 清理：撤销本插件拥有的一切（消息监听、轮询表、宿主对象上的包装）。
// 故事 76 要求重载和退出时「移除插件自己的菜单、监听及包装」；清理必须幂等——
// 重复 pagehide、卸载之后再卸载都不许抛错。
let cleaned = false;
function cleanup() {
  try { window.removeEventListener('message', receive); } catch { /* 已经移除就没事 */ }
  // #49：捕获监听也是本插件挂的，必须和包装一起撤掉，否则卸载之后还在替宿主拦右键。
  try { document.removeEventListener('contextmenu', primeMenuCapture, { capture: true }); } catch { /* 已经移除就没事 */ }
  document.removeEventListener('click', capturePlaylistPlay, true);
  playlistOffer = null;
  if (menuTimer) { clearInterval(menuTimer); menuTimer = null; }
  // 幂等：releaseAllCaptures 里每个对象都按引用判断，重复调用是空操作。
  if (!cleaned) {
    releaseAllCaptures();
    cleaned = true;
  }
  try { menuHost = null; } catch { /* 忽略 */ }
  menuProof = null;
  lastContext = null;
  contextOwner = null;
  delete window.__moekoeCapabilityBridge;
}
window.addEventListener('pagehide', cleanup, { once: true });

})();

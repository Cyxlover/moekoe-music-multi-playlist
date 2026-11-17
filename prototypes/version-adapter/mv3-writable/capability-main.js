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

async function verifyBuild(document, fetchBytes) {
  const scripts = [...document.querySelectorAll('script[type="module"][src]')].filter(s => new URL(s.src).pathname.endsWith('/' + BUILD.script));
  if (scripts.length !== 1) throw new Error('未确认的前端脚本：拒绝适配');
  const url = new URL(scripts[0].src);
  if (url.origin !== document.location.origin) throw new Error('前端脚本不在同源验证范围');
  const data = await fetchBytes(url.href);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(v => v.toString(16).padStart(2, '0')).join('');
  if (hash !== BUILD.sha256) throw new Error('前端指纹不匹配：拒绝适配');
  return Object.freeze({ hash, script: BUILD.script });
}

function connectHost(document, proof) {
  if (proof?.hash !== BUILD.sha256) throw new Error('缺少构建验证');
  const roots = [...document.querySelectorAll('[id="app"]')].filter(el => el.isConnected && el.__vue_app__ && el._vnode?.component?.appContext?.app === el.__vue_app__);
  if (roots.length !== 1) throw new Error('无法唯一定位挂载根');
  const root = roots[0];
  const components = () => activeComponents(root._vnode);
  const players = components().filter(c => c.type?.__name === 'PlayerControl');
  if (players.length !== 1) throw new Error('无法唯一定位活动播放器');
  const player = players[0].exposed;
  for (const name of ['pause', 'addSongToQueue', 'addLocalMusicToQueue', 'addCloudMusicToQueue']) if (typeof player?.[name] !== 'function') throw new Error('播放器形状变化：' + name);
  const stores = root.__vue_app__.config?.globalProperties?.$pinia?._s;
  const auth = stores?.get('MoeData'), queue = stores?.get('MusicQueue');
  if (!auth || !queue || typeof auth.$subscribe !== 'function' || typeof queue.getQueue !== 'function') throw new Error('缺少已验证的 Store');
  const identity = () => {
    const value = auth.UserInfo?.userid;
    return (typeof value === 'number' || typeof value === 'string') && /^[1-9]\d*$/.test(String(value)) ? String(value) : null;
  };
  let account = identity(), generation = 0, disposed = false;
  const listeners = new Set(), cleanup = [];
  cleanup.push(auth.$subscribe(() => {
    const next = identity();
    if (next !== account) { account = next; generation++; for (const fn of listeners) fn({ account, generation }); }
  }, { detached: true, flush: 'sync' }));
  function check() { if (disposed || !root.isConnected || players[0].isUnmounted) throw new Error('适配已失效'); }
  return {
    player, components, auth, queue,
    account() { check(); return { id: account, generation }; },
    onAccount(fn) { check(); listeners.add(fn); return () => listeners.delete(fn); },
    rawQueue() { check(); const value = queue.getQueue(); if (!Array.isArray(value)) throw new Error('队列类型改变'); return value.slice(); },
    capabilities() { check(); return { build: BUILD.version, fingerprint: true, root: true, player: true, account: account !== null, queue: true, sources: ['online', 'local', 'cloud'], playbackTested: false, automaticArbitration: false }; },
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

// 两处放行：本地夹具的 127.0.0.1，和真实客户端 mainnet 的 file:// 主窗口。mainnet 走
// appServices.js 的 mainWindow.loadFile(path.join(__dirname,'../dist/index.html'))，载入的是
// <安装目录>/resources/app.asar/dist/index.html；按协议 + 安装同形路径判定，不依赖任何测试夹具
// 专用的全局钩子（真实客户端没有那些全局）。
const fileMainWindow = location.protocol === 'file:' && /\/resources\/app\.asar\/dist\/index\.html$/.test(location.pathname);
if ((location.hostname !== '127.0.0.1' && !fileMainWindow) || window.__moekoeCapabilityBridge) return;
window.__moekoeCapabilityBridge = true;

// Capability layer: atomic host actions only. It decides no policy, keeps no state,
// accepts no storage key, and returns only plain copies (never host objects).
const ACTIONS = new Set(['snapshot', 'context', 'append', 'play', 'pause']);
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
const SOURCES = new Set(['online', 'local', 'cloud']);
const entry = value => {
  if (!value || typeof value !== 'object') return null;
  if (Object.keys(value).sort().join(',') !== 'hash,id,name,source') return null;
  if (!SOURCES.has(value.source) || !text(value.id, LIMITS.id) || !text(value.hash, LIMITS.hash) || !text(value.name, LIMITS.name)) return null;
  return { source: value.source, id: value.id, hash: value.hash, name: value.name };
};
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
// `currentSong`；③ 两处都没有就不传该字段（undefined），由宿主走它自己的默认分支
// （img 回默认占位图、author 留空）。绝不编占位符，也不为显示去写宿主、订阅或包装。
// 封面字段名有两种：队列条目用 `img`；在线原始歌曲对象用 `cover`（形如「协议 + 主机 + 路径 +
// `{size}.jpg`」的模板，宿主自己用 `cover.replace('{size}', 480)` 补尺寸）。两种都认，img 优先。
const coverOf = value => {
  if (!value || typeof value !== 'object') return undefined;
  if (typeof value.img === 'string' && value.img !== '') return value.img;
  if (typeof value.cover === 'string' && value.cover !== '') return value.cover.replace('{size}', 480);
  return undefined;
};
const authorOf = value => value && typeof value.author === 'string' && value.author !== '' ? value.author : undefined;
const timeOf = value => value && typeof value.timeLength === 'number' && Number.isFinite(value.timeLength) && value.timeLength > 0 ? value.timeLength : undefined;
// 三个字段各自独立降级：队列条目缺封面时，同 hash 的 currentSong 还能补上；都没有就是 undefined。
const metadata = (host, hash) => {
  const found = { author: undefined, img: undefined, timeLength: undefined };
  const take = value => {
    if (!value || typeof value !== 'object') return;
    if (found.author === undefined) found.author = authorOf(value);
    if (found.img === undefined) found.img = coverOf(value);
    if (found.timeLength === undefined) found.timeLength = timeOf(value);
  };
  const same = value => Boolean(value) && typeof value === 'object' && (value.hash || value.FileHash) === hash;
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
const summary = host => ({
  accountId: host.account().id,
  queue: host.rawQueue().map(entry => describeSong(entry)),
  current: current(host),
  playing: unref(host.player.playing) === true,
  position: position()
});

async function perform(action, payload) {
  let proof;
  try { proof = await verifyBuild(document, bytes); } catch { return { ok: false, error: 'build fingerprint mismatch' }; }
  const host = connectHost(document, proof);
  try {
    // 未登录时宿主没有账号（`account()` 读的是 `auth.UserInfo.userid`，见 adapter.mjs 的 identity()）。
    // 这时如实报告「未登录」，而不是交回一个没有账号的快照：上层据此不启用列表功能（规格 7）。
    if (action === 'snapshot') {
      const accountId = host.account().id;
      if (typeof accountId !== 'string' || accountId === '') return { ok: false, kind: 'signed-out', error: '未登录' };
      return { ok: true, ...summary(host) };
    }
    if (action === 'pause') { await host.player.pause(); return { ok: true, playing: false }; }
    // 菜单上下文：只回报最近一次宿主右键里的歌曲身份，不回报任何宿主对象。
    // 页面重建后再挂载的 ContextMenu 在这里补装（安装是幂等的）。
    if (action === 'context') { installMenuCapture(host); return { ok: true, context: lastContext }; }
    if (action === 'append') {
      const target = song(payload);
      if (!target) return unsupported(payload);
      // 菜单追加也走在线入口，参数顺序与在线点播相同（封面第 3、歌手第 4）；元数据同样只读取。
      const meta = metadata(host, target.hash);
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
      const meta = metadata(host, chosen.hash);
      await host.player.addSongToQueue(chosen.hash, chosen.name, meta.img, meta.author);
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
    const cloudMeta = metadata(host, chosen.hash);
    await host.player.addCloudMusicToQueue(chosen.hash, chosen.name, cloudMeta.author, cloudMeta.timeLength, cloudMeta.img);
    const after = host.account();
    if (!isSameAccount(before, after)) return { ok: false, kind: 'stale-account', error: CLOUD_FAILURES['stale-account'] };
    const cloud = current(host);
    if (!cloud || cloud.source !== 'cloud' || cloud.hash !== chosen.hash) return { ok: false, kind: 'not-started', error: CLOUD_FAILURES['not-started'] };
    return { ok: true, ...summary(host) };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  } finally { host.dispose(); }
}

// ---- 在线右键菜单载荷捕获 ----
// 宿主唯一的在线右键入口是 ContextMenu 组件 exposed 的 openContextMenu(event, song, listId)
// （源码核对见 docs/validation/ticket-4-online-menu-and-lists.md：Home / DiscoverNewSongContent /
// PlaylistDetail / Search 四个入口都调它，第二参就是该行的源对象）。这里只包装这一个方法：
// 记下宿主自己交进来的歌曲上下文，然后照常调用原方法——原菜单的每一项都照旧。
// 不挂同名 IPC 监听（宿主 PlayerControl 卸载时会 removeAllListeners），不碰组件内部状态，不改原型。
const captured = new WeakMap();
let menuHost = null;
let lastContext = null;

function installMenuCapture(host) {
  let owner;
  try {
    owner = host.components().find(component => component.type && component.type.__name === 'ContextMenu' && component.exposed && typeof component.exposed.openContextMenu === 'function');
  } catch { return false; }
  if (!owner) return false;
  const record = captured.get(owner);
  if (record) {
    // 宿主自己把方法换回去了（组件重建/热更新）：重新装上，否则菜单会悄悄失去捕获能力。
    if (owner.exposed.openContextMenu !== record.wrapper) owner.exposed.openContextMenu = record.wrapper;
    return true;
  }
  const original = owner.exposed.openContextMenu;
  const wrapper = function (event, song) {
    try {
      const hash = song && (song.hash || song.FileHash);
      const name = song && (song.OriSongName || song.name);
      if (typeof hash === 'string' && hash.length > 0 && hash.length <= LIMITS.hash) {
        lastContext = { hash, name: typeof name === 'string' ? name.slice(0, LIMITS.name) : '' };
      }
    } catch { /* 载荷读不到就不记：宁可没有上下文，也不猜身份 */ }
    return Reflect.apply(original, this, arguments);
  };
  // 只做观察与转交：不改变参数、不改变返回、不吞异常，原方法的语义与错误原样透传。
  captured.set(owner, { original, wrapper });
  owner.exposed.openContextMenu = wrapper;
  return true;
}

// 组件是异步挂载的，安装要重试：构建指纹只验一次，之后每次只做 vnode 遍历（廉价），装上就停表。
// 页面重建后再挂载的情况由 context 动作按需补装。
let menuTimer = null;
let menuProof = null;
let menuAttempts = 0;
async function menuTick() {
  menuAttempts += 1;
  if (menuHost && installMenuCapture(menuHost)) { if (menuTimer) { clearInterval(menuTimer); menuTimer = null; } return; }
  if (menuHost) return;
  try { menuProof = menuProof || await verifyBuild(document, bytes); } catch { return; }
  try { menuHost = connectHost(document, menuProof); } catch { menuHost = null; return; }
  if (installMenuCapture(menuHost) && menuTimer) { clearInterval(menuTimer); menuTimer = null; }
}
menuTimer = setInterval(() => { if (menuAttempts > 240) { clearInterval(menuTimer); menuTimer = null; return; } void menuTick(); }, 500);
void menuTick();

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
window.addEventListener('pagehide', () => { window.removeEventListener('message', receive); if (menuTimer) clearInterval(menuTimer); delete window.__moekoeCapabilityBridge; }, { once: true });

})();

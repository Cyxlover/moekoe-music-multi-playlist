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

function describeSong(song) {
  const source = song.isLocal ? 'local' : song.isCloud ? 'cloud' : 'online';
  const identity = source === 'local' ? song.cacheKey || song.hash : source === 'cloud' ? song.fileid || song.kv_id || song.hash : song.hash || song.FileHash;
  if (!identity) throw new Error('缺少可靠来源身份');
  return { source, id: String(identity), hash: song.hash || song.FileHash || '', name: song.name || song.OriSongName || '' };
}

if (location.hostname !== '127.0.0.1' || !window.__prototypeSandbox?.synthetic || window.__moekoeCapabilityBridge) return;
window.__moekoeCapabilityBridge = true;

// Capability layer: atomic host actions only. It decides no policy, keeps no state,
// accepts no storage key, and returns only plain copies (never host objects).
const ACTIONS = new Set(['snapshot', 'append', 'play', 'pause']);
const LIMITS = { name: 200, hash: 64 };

function bytes(url) {
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest(); req.open('GET', url); req.responseType = 'arraybuffer';
    req.onload = () => req.status === 200 ? resolve(req.response) : reject(new Error('script unavailable'));
    req.onerror = () => reject(new Error('script unavailable')); req.send();
  });
}

const text = (value, limit) => typeof value === 'string' && value.length > 0 && value.length <= limit;
const song = value => {
  if (!value || typeof value !== 'object') return null;
  if (Object.keys(value).sort().join(',') !== 'hash,name') return null;
  if (!text(value.hash, LIMITS.hash) || !text(value.name, LIMITS.name)) return null;
  return { hash: value.hash, name: value.name };
};
const summary = host => ({
  accountId: host.account().id,
  queue: host.rawQueue().map(entry => describeSong(entry))
});

async function perform(action, payload) {
  let proof;
  try { proof = await verifyBuild(document, bytes); } catch { return { ok: false, error: 'build fingerprint mismatch' }; }
  const host = connectHost(document, proof);
  try {
    if (action === 'snapshot') return { ok: true, ...summary(host) };
    if (action === 'pause') { await host.player.pause(); return { ok: true, playing: false }; }
    const target = song(payload);
    if (!target) return { ok: false, error: 'unsupported payload' };
    if (action === 'append') await host.player.addSongToQueue(target.hash, target.name, '', 'fixture');
    if (action === 'play') await host.player.addSongToQueue(target.hash, target.name, '', 'fixture');
    return { ok: true, ...summary(host) };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  } finally { host.dispose(); }
}

const receive = async event => {
  const m = event.data;
  if (event.source !== window || event.origin !== location.origin) return;
  if (!m || typeof m !== 'object' || Object.keys(m).sort().join(',') !== 'action,channel,id,payload') return;
  if (m.channel !== 'moekoe-capability-request' || !ACTIONS.has(m.action)) return;
  if (typeof m.id !== 'string' || !/^[0-9a-f-]{36}$/.test(m.id)) return;
  const result = await perform(m.action, m.payload);
  window.postMessage({ channel: 'moekoe-capability-response', id: m.id, result }, location.origin);
};

window.addEventListener('message', receive);
window.addEventListener('pagehide', () => { window.removeEventListener('message', receive); delete window.__moekoeCapabilityBridge; }, { once: true });

})();

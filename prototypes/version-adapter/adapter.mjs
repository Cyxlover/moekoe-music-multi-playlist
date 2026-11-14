// PROTOTYPE. These are private build-specific entry points, not official APIs.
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

export async function verifyBuild(document, fetchBytes) {
  const scripts = [...document.querySelectorAll('script[type="module"][src]')].filter(s => new URL(s.src).pathname.endsWith('/' + BUILD.script));
  if (scripts.length !== 1) throw new Error('未确认的前端脚本：拒绝适配');
  const url = new URL(scripts[0].src);
  if (url.origin !== document.location.origin) throw new Error('前端脚本不在同源验证范围');
  const data = await fetchBytes(url.href);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(v => v.toString(16).padStart(2, '0')).join('');
  if (hash !== BUILD.sha256) throw new Error('前端指纹不匹配：拒绝适配');
  return Object.freeze({ hash, script: BUILD.script });
}

export function connectHost(document, proof) {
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

// In-memory prototype state only. It is deliberately not a persistence layer.
// rules: 规格 11-13/17（追加末尾、记录跟随身份、恢复回退、清空保留模式由宿主负责）
export function accountLists(adapter) {
  const groups = new Map();
  function selected() {
    const account = adapter.account();
    if (!account.id) throw new Error('未登录');
    if (!groups.has(account.id)) groups.set(account.id, { lists: Array.from({ length: 5 }, () => []), records: Array.from({ length: 5 }, () => null) });
    return { account, ...groups.get(account.id) };
  }
  function assertLease(account, lease) {
    if (!lease || lease.id !== account.id || lease.generation !== account.generation) throw new Error('账号已切换：拒绝过期操作');
  }
  function indexOf(list, item) { return list.findIndex(s => s.source === item.source && s.id === item.id); }
  return {
    lease() { return { ...selected().account }; },
    add(index, song, lease) {
      const { account, lists } = selected();
      assertLease(account, lease);
      if (!Number.isInteger(index) || index < 0 || index > 4) throw new Error('列表编号无效');
      const item = describeSong(song);
      if (typeof item.hash !== 'string' || !item.hash.trim()) throw new Error('缺少宿主 hash：拒绝添加');
      if (lists[index].some(s => s.hash === item.hash && s.source !== item.source)) throw new Error('来源冲突：需要明确选择');
      if (indexOf(lists[index], item) >= 0) return { length: lists[index].length, added: false, hint: '已存在' };
      lists[index].push(item);
      return { length: lists[index].length, added: true };
    },
    // 记录只保存歌曲身份；不保存歌曲内秒数（规格 10/12）。
    note(index, song, lease) {
      const { account, records, lists } = selected();
      assertLease(account, lease);
      if (!Number.isInteger(index) || index < 0 || index > 4) throw new Error('列表编号无效');
      const item = describeSong(song);
      if (indexOf(lists[index], item) < 0) throw new Error('记录歌曲不在列表中');
      records[index] = item;
      return records[index];
    },
    recordOf(index) { return selected().records[index]; },
    items(index) { return selected().lists[index].slice(); },
    // 恢复：记录歌曲（从头开始）→ 第一首 → 空列表只提示，不打断当前播放。
    restore(index) {
      const { lists, records } = selected();
      if (!Number.isInteger(index) || index < 0 || index > 4) throw new Error('列表编号无效');
      const record = records[index];
      if (record && indexOf(lists[index], record) >= 0) return { kind: 'record', item: { ...record } };
      if (lists[index].length) return { kind: 'first', item: { ...lists[index][0] } };
      return { kind: 'empty', hint: '列表为空' };
    },
    // 排序只动列表；记录按身份跟随，不因旧索引漂移（规格 41/12）。
    move(index, song, to, lease) {
      const { account, lists } = selected();
      assertLease(account, lease);
      if (!Number.isInteger(index) || index < 0 || index > 4) throw new Error('列表编号无效');
      const from = indexOf(lists[index], describeSong(song));
      if (from < 0) throw new Error('歌曲不在列表中');
      if (!Number.isInteger(to) || to < 0 || to >= lists[index].length) throw new Error('目标位置无效');
      const [item] = lists[index].splice(from, 1);
      lists[index].splice(to, 0, item);
      return lists[index].map(s => s.id);
    },
    // 移除：记录曲被删优先原后一首，否则剩余前一首，空则清记录（规格 17/55）。
    remove(index, song, lease) {
      const { account, lists, records } = selected();
      assertLease(account, lease);
      if (!Number.isInteger(index) || index < 0 || index > 4) throw new Error('列表编号无效');
      const item = describeSong(song);
      const at = indexOf(lists[index], item);
      if (at < 0) throw new Error('歌曲不在列表中');
      lists[index].splice(at, 1);
      const record = records[index];
      if (record && record.source === item.source && record.id === item.id) {
        const next = lists[index][at] || lists[index][at - 1] || null;
        records[index] = next;
      }
      return { removed: item.id, record: records[index]?.id ?? null };
    },
    // 清空：清内容和记录；停止播放与“保留模式”由宿主队列负责（本层不持有播放状态）。
    clear(index, lease) {
      const { account, lists, records } = selected();
      assertLease(account, lease);
      if (!Number.isInteger(index) || index < 0 || index > 4) throw new Error('列表编号无效');
      lists[index].length = 0;
      records[index] = null;
      return { items: 0, record: null };
    },
    counts() { return selected().lists.map(list => list.length); }
  };
}

export function describeSong(song) {
  const source = song.isLocal ? 'local' : song.isCloud ? 'cloud' : 'online';
  const identity = source === 'local' ? song.cacheKey || song.hash : source === 'cloud' ? song.fileid || song.kv_id || song.hash : song.hash || song.FileHash;
  if (!identity) throw new Error('缺少可靠来源身份');
  return { source, id: String(identity), hash: song.hash || song.FileHash || '', name: song.name || song.OriSongName || '' };
}

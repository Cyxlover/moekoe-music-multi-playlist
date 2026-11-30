// Test-frame only. This file must never be injected into the user's client.
(() => {
  'use strict';
  window.__prototypeSandbox = { synthetic: true, requests: [], ipc: [], mediaAttempts: 0, errors: [] };
  const state = window.__prototypeSandbox;
  state.fixturePreparedHashes = [];
  const playback = new URLSearchParams(location.search).get('playback') === '1';
  const naturalMetadata = new URLSearchParams(location.search).get('natural-metadata');
  const busyMetadataDom = naturalMetadata === 'busy-dom';
  const slowSongResolution = naturalMetadata === 'slow-resolution';
  if (naturalMetadata) {
    state.metadataRequests = [];
    state.naturalEnds = [];
    state.metadataWrites = [];
    state.metadataDeferred = [];
    const pending = new Map();
    window.addEventListener('message', ({ data }) => {
      if (data?.channel === 'moekoe-capability-request' && data.action === 'fill-current-metadata') {
        pending.set(data.id, data.payload.hash);
      } else if (data?.channel === 'moekoe-capability-response' && pending.has(data.id)) {
        const hash = pending.get(data.id);
        const applied = data.result?.applied === true;
        if (data.result?.preparing) state.metadataDeferred.push(hash);
        else state.metadataWrites.push({ hash, applied });
        pending.delete(data.id);
        if (busyMetadataDom && hash === 'B' && applied && !state.fixtureDomTimer) {
          const unrelated = document.createElement('div');
          unrelated.hidden = true;
          document.body.append(unrelated);
          state.fixtureDomTimer = setInterval(() => unrelated.replaceChildren(document.createTextNode('update')), 50);
        }
      }
    });
  }
  const accountReload = new URLSearchParams(location.search).get('account_reload') === '1';
  const resumed = (playback || location.protocol === 'file:') && sessionStorage.getItem('moekoe-fixture-reloaded') === 'yes';
  if (playback) state.mediaAttempts = null; // Playback is observed by the Electron media event, not a prototype hook.
  window.addEventListener('error', e => state.errors.push(String(e.message).slice(0, 250)));
  window.addEventListener('unhandledrejection', e => state.errors.push(String(e.reason?.message || e.reason).slice(0, 250)));
  // `signedout=1` 让宿主以「未登录」启动：MoeData 里没有 UserInfo，等价于用户还没登录就打开了客户端。
  // 只用于测试替身，登录仍由测试脚本调用宿主自己的 MoeData Store 完成（见 test/mv3-electron.cjs 的 switchAccount）。
  const signedOut = new URLSearchParams(location.search).get('signedout') === '1';
  const user = { userid: 900000001, nickname: '原型测试账号 A', pic: '', vip_type: 0 };
  if (!(resumed && accountReload)) localStorage.setItem('MoeData', JSON.stringify({ UserInfo: signedOut ? null : user, Device: {}, Config: {} }));
  if (!resumed) localStorage.setItem('MusicQueue', JSON.stringify({ queue: playback ? [
    { id: 1, hash: 'A', name: 'A', author: 'fixture', timeLength: 1200 },
    ...(naturalMetadata ? ['B', 'C'].map(hash => ({ hash, name: hash })) : []),
    ...(location.search.includes('metadata-follow=1') ? Array.from({ length: 40 }, (_, index) => ({ hash: 'filler-' + index, name: 'Filler ' + index })) : []),
    { id: 2, hash: 'D', name: 'D', author: naturalMetadata ? '' : 'fixture', timeLength: 1200 }
  ] : [
    { hash: 'PROTO_ONLINE_A', name: '原型在线曲目', author: '测试', timeLength: 60 },
    { hash: 'PROTO_LOCAL_A', cacheKey: 'fixture/local-a', relativePath: 'fixture-a.mp3', folderId: 'fixture-folder', name: '原型本地曲目', isLocal: true, timeLength: 70 },
    { hash: 'PROTO_CLOUD_A', fileid: 'fixture-cloud-a', name: '原型云盘曲目', isCloud: true, timeLength: 80 }
  ] }));
  localStorage.setItem('settings', JSON.stringify({ theme: 'light', navigationMode: 'top', apiMode: 'off', networkMode: 'mainnet', dataSource: 'concept', quality: '128', shortcuts: {} }));
  localStorage.setItem('version', '1.7.2');
  if (playback && !resumed) localStorage.setItem('player_playback_mode', ['0', '1', '2'].includes(new URLSearchParams(location.search).get('mode')) ? new URLSearchParams(location.search).get('mode') : '3');
  localStorage.setItem('disclaimerAccepted', 'true');
  if (!(resumed && accountReload)) localStorage.removeItem('current_song');
  const handlers = new Map();
  const ipcRenderer = {
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); },
    once(name, fn) { const wrapped = (...args) => { handlers.get(name)?.delete(wrapped); fn(...args); }; this.on(name, wrapped); },
    removeListener(name, fn) { handlers.get(name)?.delete(fn); },
    removeAllListeners(name) { handlers.delete(name); },
    send(name) { state.ipc.push(name); },
    async invoke(name) { state.ipc.push(name); if (name === 'get-extensions') return { success: true, extensions: [] }; return null; }
  };
  // Synthetic preload observer for testing native listener cleanup; not available in the real client.
  if (playback) state.watchIpcListener = channel => {
    const observer = () => {};
    ipcRenderer.on(channel, observer);
    return () => handlers.get(channel)?.has(observer) === true;
  };
  if (playback) state.ipcListenerCount = channel => handlers.get(channel)?.size || 0;
  // The real extracted preload (contextBridge) may already own these globals. Only synthesise
  // them when it is absent, so a real-preload session keeps the genuine IPC surface.
  // A long fixture keeps "the press started this song" distinguishable from "the song ended".
  const toneSuffix = naturalMetadata ? '&tone=medium' : location.search.includes('tone=long') ? '&tone=long' : '';
  // file 页没有 authority 可拼绝对地址（location.origin 是 'null'），只能相对当前文档取，
  // 夹具把 fixture-tone.wav 放在 index.html 旁边。
  const toneBase = location.protocol === 'file:' ? './fixture-tone.wav' : `${location.origin}/fixture-tone.wav`;
  const realPreload = typeof window.electron?.ipcRenderer?.invoke === 'function' && typeof window.kugouapi?.request === 'function';
  state.realPreload = realPreload;
  if (!realPreload) {
    window.electron = { ipcRenderer, platform: 'win32' };
    window.electronAPI = { getApiModeUrl: async () => null, getExtensions: async () => ({ success: true, extensions: [] }), nativeHost: {} };
  }
  if (!realPreload) window.kugouapi = {
    async request(route, payload) {
      state.requests.push(String(route).split('?')[0]);
      if (naturalMetadata && /^\/privilege\/lite\?hash=[BCD]$/.test(route)) {
        const hash = route.at(-1);
        const failed = naturalMetadata === '1' && hash === 'C' && !sessionStorage.getItem('fixture-c-failed');
        if (failed) sessionStorage.setItem('fixture-c-failed', 'yes');
        const status = failed ? 503 : 200;
        state.metadataRequests.push({ hash, status });
        return { status, body: { status: failed ? 0 : 1, data: [{ singername: 'Fixture singer ' + hash, info: { image: location.origin + '/assets/images/ico.png?metadata=' + hash } }] } };
      }
      if (location.search.includes('metadata-follow=1') && route === '/privilege/lite?hash=D') {
        return { status: 200, body: { status: 1, data: [{ singername: 'Fixture singer D', info: { image: location.origin + '/assets/images/ico.png?metadata=D' } }] } };
      }
      if (location.protocol === 'file:' && ['/privilege/lite', '/song/url'].includes(String(route).split('?')[0]) && ['TARGET_D', 'OLD_B'].includes(payload?.params?.hash)) state.fixturePreparedHashes.push(payload.params.hash);
      if (playback && String(route).split('?')[0] === '/user/cloud/url' && ['CLOUD_X', 'A'].includes(payload?.params?.hash)) {
        // 云盘解析可以被夹具挂住，好在「请求在途」的窗口里切换账号：这是云盘代次绑定的唯一观察方式。
        if (state.holdCloudHash === payload.params.hash) {
          state.cloudRequestHeld = true;
          await new Promise(resolve => { state.releaseHeldCloud = resolve; });
        }
        return { status: 200, body: { status: 1, data: { url: `${toneBase}?track=${payload.params.hash}${toneSuffix}` } }, cookie: [], headers: {} };
      }
      if (playback && String(route).split('?')[0] === '/song/url') {
        const hash = payload?.params?.hash;
        if (!['A', 'B', 'C', 'D'].includes(hash)) throw new Error('Unexpected fixture track');
        if (slowSongResolution && hash === 'C') await new Promise(resolve => setTimeout(resolve, 900));
        if (state.holdSongHash === hash) {
          state.songRequestHeld = true;
          if (state.externalHold) {
            await new Promise((resolve, reject) => { const x = new XMLHttpRequest(); x.open('GET', '/fixture-hold'); x.onload = () => x.status === 200 ? resolve() : reject(new Error('Fixture hold failed')); x.onerror = reject; x.send(); });
          } else await new Promise(resolve => { state.releaseHeldSong = resolve; });
        }
        return { status: 200, body: { status: 1, url: [`${toneBase}?track=${hash}${toneSuffix}`], timeLength: 1200 }, cookie: [], headers: {} };
      }
      // 首页推荐的 song_list：只有 ?menu=1 的夹具才给，好让真实的 Home 组件渲染出真实歌曲行，
      // 供在线右键菜单场景从「行元素」上开菜单（不是凭空构造菜单，也不是按显示文本猜身份）。
      if (location.search.includes('playlist-play=1') && String(route).split('?')[0] === '/playlist/track/all') {
        const { page, pagesize } = payload.params;
        const hashes = ['B', 'C', ...Array.from({ length: 998 }, (_, index) => 'PLAYLIST_' + (index + 1))];
        const songs = hashes.slice((page - 1) * pagesize, page * pagesize)
          .map(hash => ({ hash, name: 'Fixture - ' + hash, timelen: 1200 }));
        if (pagesize === 300 && page === 1) {
          state.playlistBulkRequests = (state.playlistBulkRequests ?? 0) + 1;
          await state.playlistBulkGate;
        }
        return { status: 200, body: { status: 1, data: { songs, list_info: { name: 'Fixture playlist', count: hashes.length } } }, cookie: [], headers: {} };
      }
      if (location.search.includes('menu=1') && String(route).split('?')[0] === '/everyday/recommend') {
        const song = (hash, name) => ({
          hash, filename: name, ori_audio_name: name, author_name: '原型歌手',
          sizable_cover: '/assets/images/ico.png', time_length: 60
        });
        return { status: 200, body: { status: 1, error_code: 0, data: { song_list: [song('MENU_A', '原型菜单歌曲一'), song('MENU_B', '原型菜单歌曲二')] } }, cookie: [], headers: {} };
      }
      const data = { info: [], list: [], songs: [], total: 0, userid: user.userid, nickname: user.nickname, lists: [], banner: [], rank: [], special: [], songlist: [] };
      return { status: 200, body: { status: 1, error_code: 0, data }, cookie: [], headers: {} };
    },
    async getDevice() { return {}; }
  };
  window.fetch = async () => { throw new Error('External fetch disabled in prototype fixture'); };
  window.WebSocket = class { constructor() { throw new Error('WebSocket disabled in prototype fixture'); } };
  window.Notification = class { static permission = 'denied'; static async requestPermission() { return 'denied'; } };
  if (!playback) HTMLMediaElement.prototype.play = function () { state.mediaAttempts++; return Promise.reject(new Error('Audio playback disabled in prototype fixture')); };
  // Playback fixture only: keep a pass-through reference to the host's own media elements so a
  // test can read their currentTime. Behaviour is unchanged.
  if (playback) {
    state.mediaElements = [];
    const nativePlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      if (!state.mediaElements.includes(this)) {
        state.mediaElements.push(this);
        if (naturalMetadata) this.addEventListener('ended', () => {
          const hash = new URL(this.currentSrc).searchParams.get('track');
          const panel = document.querySelector('[data-moekoe-writable]');
          const cover = document.querySelector('.album-art img');
          state.naturalEnds.push({
            hash,
            observed: JSON.parse(panel?.dataset.view || '{}').currentSong?.hash ?? null,
            artist: document.querySelector('.song-info .artist')?.textContent ?? null,
            cover: cover?.src.endsWith('metadata=' + hash) === true && cover.naturalWidth > 0
          });
        }, { capture: true });
      }
      return nativePlay.apply(this, args);
    };
  }
  // Renderer messages below contain only synthetic values, not Electron IPC.
  setTimeout(() => { for (const fn of handlers.get('version') || []) fn({}, '1.7.2'); for (const fn of handlers.get('disclaimerAccepted') || []) fn({}, true); }, 300);
})();

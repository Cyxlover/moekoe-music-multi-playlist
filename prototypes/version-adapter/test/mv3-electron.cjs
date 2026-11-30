// Test-only generic Electron shell. Never starts the installed player.
const { app, BrowserWindow, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const profile = process.env.MOEKOE_TEST_PROFILE;
const port = process.env.MOEKOE_TEST_PORT;
const archive = process.env.MOEKOE_TEST_ASAR;
const fileFixture = process.env.MOEKOE_TEST_FILE_FIXTURE;
const nativePlayback = ['native-fifo', 'native-clear', 'native-select', 'native-play-all', 'native-switch', 'native-remount', 'native-stale', 'native-reload', 'native-reorder', 'native-repeat', 'native-entry', 'writable-append', 'writable-lifecycle', 'lists-first-import', 'lists-choose', 'lists-account', 'lists-signed-out', 'ordinary-select-start', 'ordinary-restore', 'ordinary-restore-random', 'ordinary-restore-list', 'ordinary-restore-single', 'ordinary-record-advance', 'ordinary-record-removal', 'ordinary-confirm-clear', 'ordinary-clear-host-pending', 'ordinary-playing', 'ordinary-sources', 'ordinary-collision', 'ordinary-collision-next', 'ordinary-mixed-next', 'ordinary-rotation', 'ordinary-projection-sequence', 'ordinary-projection-loop', 'ordinary-projection-previous', 'ordinary-random-reorder', 'ordinary-random-reset', 'ordinary-clear', 'ordinary-account-stale', 'ordinary-account-reload', 'ordinary-account-clean', 'ordinary-single-loop', 'lists-online-menu', 'lists-sources', 'lists-cloud-account', 'lists-file-host', 'lists-playlist-play'].includes(process.env.MOEKOE_TEST_SCENARIO);
if (!profile || !archive || !/^\d+$/.test(port || '')) throw new Error('Missing isolated fixture settings');
app.setPath('userData', profile);
for (const name of ['sessionData', 'logs']) { const directory = path.join(profile, name); fs.mkdirSync(directory, { recursive: true }); app.setPath(name, directory); }
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('proxy-server', 'http://127.0.0.1:9');
app.commandLine.appendSwitch('proxy-bypass-list', '127.0.0.1');
app.commandLine.appendSwitch('disable-background-networking');
if (nativePlayback) app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.disableHardwareAcceleration();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { try { const value = await fn(); if (value) return value; } catch {} await delay(100); }
  throw new Error('Timed out waiting for diagnostic session');
}
app.whenReady().then(async () => {
  const fixture = session.defaultSession;
  let blockedRequests = 0;
  fixture.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url);
    const allowedFilePrefix = fileFixture ? pathToFileURL(path.resolve(fileFixture) + path.sep).href : '';
    const allowed = url.protocol === 'chrome-extension:' || url.protocol === 'devtools:' || (allowedFilePrefix && details.url.startsWith(allowedFilePrefix)) || (url.protocol === 'blob:' && details.url.startsWith(`blob:http://127.0.0.1:${port}/`)) || (url.protocol === 'http:' && url.port === port && (url.hostname === '127.0.0.1' || url.hostname === 'localhost'));
    if (!allowed) blockedRequests++;
    callback({ cancel: !allowed });
  });
  // A test-owned stand-in for the host's kugouApiService, so the *real* extracted preload can be
  // exercised: the renderer reaches it only through the genuine ipcMain handlers.
  const fixtureIpcCalls = [];
  if (process.env.MOEKOE_TEST_SCENARIO === 'native-entry') {
    const { ipcMain } = require('electron');
    const tone = track => `http://127.0.0.1:${port}/fixture-tone.wav?track=${track}&tone=long`;
    ipcMain.handle('kugouapi:request', async (_event, route, payload) => {
      const name = String(route).split('?')[0];
      fixtureIpcCalls.push(name);
      if (name === '/user/cloud/url' && ['CLOUD_X', 'A'].includes(payload?.params?.hash)) return { status: 200, body: { status: 1, data: { url: tone(payload.params.hash) } }, cookie: [], headers: {} };
      if (name === '/song/url') {
        const hash = payload?.params?.hash;
        if (!['A', 'B', 'C', 'D'].includes(hash)) throw new Error('Unexpected fixture track');
        return { status: 200, body: { status: 1, url: [tone(hash)], timeLength: 1200 }, cookie: [], headers: {} };
      }
      const data = { info: [], list: [], songs: [], total: 0, userid: 900000001, nickname: 'fixture', lists: [], banner: [], rank: [], special: [], songlist: [] };
      return { status: 200, body: { status: 1, error_code: 0, data }, cookie: [], headers: {} };
    });
    ipcMain.handle('kugouapi:get-device', () => ({}));
    ipcMain.handle('kugouapi:generate-new-device', () => ({}));
    ipcMain.handle('get-extensions', () => ({ success: true, extensions: [] }));
    ipcMain.handle('get-extensions-detailed', () => ({ success: true, extensions: [] }));
    ipcMain.handle('get-api-service-endpoint', () => null);
  }
  const manager = await import(pathToFileURL(path.join(archive, 'electron', 'extensions', 'extensionManager.js')).href);

  if (path.resolve(manager.getExtensionsDirectory()) !== path.resolve(profile, 'extensions')) throw new Error('Manager directory escaped isolated profile');
  await manager.loadChromeExtensions();
  // 只装了一个原型扩展；名单按场景选期望名字，用于报告里核对装的是哪一份。
  const expectedName = ['writable-', 'lists-'].some(prefix => (process.env.MOEKOE_TEST_SCENARIO || '').startsWith(prefix)) ? '多播放列表' : 'MoeKoe isolated diagnostic prototype';
  const loaded = manager.getLoadedExtensions().find(item => item.name === expectedName) ?? manager.getLoadedExtensions()[0];
  if (!loaded) throw new Error('Manager did not load the prototype extension');
  const win = new BrowserWindow({ show: false, webPreferences: { session: fixture, contextIsolation: true, sandbox: !fileFixture, webSecurity: !fileFixture, nodeIntegration: false, backgroundThrottling: false, ...(process.env.MOEKOE_TEST_PRELOAD ? { preload: process.env.MOEKOE_TEST_PRELOAD } : {}) } });
  const scenario0 = process.env.MOEKOE_TEST_SCENARIO || '';
  const resumeNext = scenario0.startsWith('lists-resume-next');
  const naturalMetadata = scenario0.startsWith('lists-natural-metadata');
  if (nativePlayback || resumeNext || naturalMetadata) win.webContents.setAudioMuted(true);
  if (process.env.MOEKOE_TEST_SCENARIO === 'native-entry') {
    win.webContents.on('console-message', event => { if (event?.message) process.stderr.write('RENDERER ' + event.message + '\n'); });
    win.webContents.on('preload-error', (_event, preloadPath, error) => process.stderr.write('PRELOAD ' + preloadPath + ' ' + (error?.stack || error) + '\n'));
  }
  const consoleLog = [];
  win.webContents.on('console-message', event => { if (event?.message && consoleLog.length < 40) consoleLog.push(String(event.message).slice(0, 300)); });
  const modeFor = { 'ordinary-random-reorder': 0, 'ordinary-random-reset': 0, 'ordinary-projection-loop': 1, 'ordinary-single-loop': 2, 'ordinary-restore-random': 0, 'ordinary-restore-list': 1, 'ordinary-restore-single': 2 };
  const longTone = ['native-entry', 'ordinary-select-start', 'ordinary-restore', 'ordinary-restore-random', 'ordinary-restore-list', 'ordinary-restore-single', 'lists-file-host', 'lists-playlist-play'].includes(scenario0);
  const metadataFollow = scenario0 === 'lists-resume-next-metadata';
  const metadataMode = scenario0.endsWith('-busy-dom') ? 'busy-dom' : scenario0.endsWith('-slow-resolution') ? 'slow-resolution' : '1';
  const search = naturalMetadata ? `?playback=1&natural-metadata=${metadataMode}` : resumeNext ? `?playback=1&tone=long&mode=${metadataFollow || scenario0.endsWith('-random') ? 0 : 3}${metadataFollow ? '&metadata-follow=1' : ''}` : nativePlayback ? `?playback=1${modeFor[scenario0] === undefined ? '' : `&mode=${modeFor[scenario0]}`}${['ordinary-account-reload', 'ordinary-account-clean'].includes(scenario0) ? '&account_reload=1' : ''}${longTone ? '&tone=long' : ''}${scenario0 === 'lists-signed-out' ? '&signedout=1' : ''}${scenario0.startsWith('lists-online') ? '&menu=1' : scenario0 === 'lists-playlist-play' ? '&playlist-play=1' : ''}` : '';
  // file 页也要带 ?playback=1：真客户端的音频由 preload 提供，夹具只能靠 sandbox.js 的合成 kugouapi。
  // #35：歌词窗口是同一个 dist/index.html 只多一个 hash（appServices.js:239-240 的 loadFile(…, { hash: 'lyrics' })），
  // 所以这个场景的差别就是 URL 尾巴——同一份扩展、同一个页面、只换 hash。
  const hashSuffix = scenario0 === 'lists-file-lyrics' ? '#lyrics' : '';
  await win.loadURL(fileFixture ? pathToFileURL(path.join(fileFixture, 'index.html')).href + search + hashSuffix : `http://127.0.0.1:${port}/fixture/${search}`);
  const run = code => win.webContents.executeJavaScript(code).catch(error => { process.stderr.write('RUNFAIL ' + JSON.stringify(String(code).slice(0, 300)) + ' :: ' + String((error && error.message) || error) + '\n'); throw error; });
  if (process.env.MOEKOE_TEST_SCENARIO === 'host-origin') {
    // The host loads its main window from http://localhost:8080 in dev/devnet, from
    // https://app.testnet.music.moekoe.cn in testnet, and from file:// inside app.asar otherwise
    // (electron/appServices.js:101-111). The prototype matches http://127.0.0.1/* only, so this
    // asks the real extension host whether that pattern is origin-string specific.
    await win.loadURL(`http://localhost:${port}/fixture/`);
    await waitFor(() => run("Boolean(document.querySelector('#app')?.__vue_app__ && window.__prototypeSandbox?.synthetic)"));
    await delay(900);
    const injectedOnLocalhost = await run("Boolean(document.querySelector('[data-moekoe-mv3-diagnostic]'))");
    await win.loadURL(`http://127.0.0.1:${port}/fixture/`);
    await waitFor(() => run("Boolean(document.querySelector('#app')?.__vue_app__)"));
    await delay(900);
    const injectedOnLoopback = await run("Boolean(document.querySelector('[data-moekoe-mv3-diagnostic]'))");
    process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({
      hostOrigin: { injectedOnLocalhost, injectedOnLoopback, pattern: 'http://127.0.0.1/*', loadedName: loaded.name },
      blockedRequests,
      runtime: { electron: process.versions.electron, appPath: app.getAppPath() }
    }) + '\n');
    win.destroy(); app.quit(); return;
  }
  // 真实客户端 mainnet 的主窗口是 file:// 页面：electron/appServices.js:105-111 的 else 分支走
  // #35：用户在真机点「歌词」后看到的那个窗口。同一个 dist/index.html、同一份扩展，只多一个 #lyrics，
  // 而那个窗口是 #/lyrics 路由、PlayerControl 没挂载。断言全是「没有」，再配一个正向对照，
  // 否则「安静」也可能只是页面根本没起来。
  if (scenario0 === 'lists-file-lyrics') {
    const observe = () => run(`(() => {
      const app = document.querySelector('#app');
      return {
        hash: location.hash, protocol: location.protocol, pathname: location.pathname,
        panelCount: document.querySelectorAll('aside[data-moekoe-writable]').length,
        widgetCount: document.querySelectorAll('[data-moekoe-writable]').length,
        bridge: window.__moekoeCapabilityBridge === true,
        appNode: Boolean(app), appMounted: Boolean(app && app.__vue_app__),
        fixtureSandbox: Boolean(window.__prototypeSandbox && window.__prototypeSandbox.synthetic)
      };
    })()`);
    const first = await observe();
    // 隔离侧一旦启动是每 1s 轮询一次的：等够三个轮询周期仍没有面板，才说明它根本没启动。
    await delay(3200);
    const later = await observe();
    // 能力调用换不来回应 = 用户看到的那句「与页面通信超时」的直接来源已经不存在。
    const capability = await run(`new Promise(function (resolve) {
      const id = '00000000-0000-4000-8000-0000000000aa';
      const receive = function (event) {
        if (event.data && event.data.channel === 'moekoe-capability-response' && event.data.id === id) {
          window.removeEventListener('message', receive); resolve({ answered: true, result: event.data.result });
        }
      };
      window.addEventListener('message', receive);
      window.postMessage({ channel: 'moekoe-capability-request', id: id, action: 'snapshot', payload: null }, '*');
      setTimeout(function () { window.removeEventListener('message', receive); resolve({ answered: false, result: null }); }, 2000);
    })`);
    process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({ file: { scenario: scenario0, first, later, capability, consoleLog }, blockedRequests, runtime: { electron: process.versions.electron, loadedName: loaded.name } }) + '\n');
    win.destroy(); app.quit(); return;
  }
  // mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))；扩展由 extensionManager.js:49-51
  // 用 loadExtension(path, { allowFileAccess: true }) 装上。所以 file:// 能不能注入只差插件侧的匹配与守卫。
  // 夹具把真实 1.7.2 dist 放进 <profile>/renderer/target/resources/app.asar/dist（与安装同形），
  // 全程只读安装目录、不启动真实客户端。
  if (scenario0 === 'lists-file-host') {
    const mediaStarted = [];
    win.webContents.on('media-started-playing', () => mediaStarted.push(Date.now()));
    const badge = "document.querySelector('[data-moekoe-writable]')";
    const readData = key => run(`(() => { try { const node = ${badge}; return node && node.dataset.${key} ? JSON.parse(node.dataset.${key}) : null; } catch { return null; } })()`);
    let requestSeq = 0;
    // 与 isolated.js 同一个信封，但 targetOrigin 用 '*'：这样这一段既与 http 场景共用写法，
    // 也不依赖 file 页 location.origin 的取值（实测是 'file://'，两个值都能送达，见 base 里的探针）。
    const capability = (action, payload) => {
      const id = `00000000-0000-4000-8000-${String(++requestSeq).padStart(12, '0')}`;
      const envelope = JSON.stringify({ channel: 'moekoe-capability-request', id, action, payload });
      return run(`new Promise(function (resolve) {
        const id = ${JSON.stringify(id)};
        const receive = function (event) {
          if (event.data && event.data.channel === 'moekoe-capability-response' && event.data.id === id) { window.removeEventListener('message', receive); resolve(event.data.result); }
        };
        window.addEventListener('message', receive);
        window.postMessage(${envelope}, '*');
        setTimeout(function () { window.removeEventListener('message', receive); resolve({ ok: false, error: 'page timeout' }); }, 8000);
      })`);
    };
    const readTime = () => run(`(() => {
      const state = window.__prototypeSandbox;
      if (!state || !Array.isArray(state.mediaElements)) return null;
      return state.mediaElements.map(function (item) { return { currentTime: Number(item.currentTime) || 0, duration: Number(item.duration) || 0, paused: Boolean(item.paused), src: String(item.currentSrc || item.src || '') }; });
    })()`);
    // 页面地理事实：协议、路径、两个 origin，以及页面自己脚本 URL 的 origin。
    const geography = await run(`(() => {
      const script = document.querySelector('script[type="module"][src$="/index-8oha73DT.js"]');
      return {
        protocol: location.protocol, hostname: location.hostname, pathname: location.pathname,
        origin: location.origin, documentOrigin: document.location.origin, href: location.href,
        baseURI: document.baseURI, scriptSrc: script ? script.src : null,
        scriptOrigin: script ? new URL(script.src).origin : null,
        originMatchesUrl: script ? new URL(script.src).origin === document.location.origin : null
      };
    })()`);
    // 特例之三：XHR 读 file:// 时的真实 status（夹具里实测 200；0 的分支是防御性兼容，见证据文档）。
    const sourceRead = await run(`(async () => {
      const script = document.querySelector('script[type="module"][src$="/index-8oha73DT.js"]');
      const url = script ? script.src : null;
      if (!url) return { url: null, status: null, byteLength: -1 };
      return await new Promise(function (resolve) {
        const request = new XMLHttpRequest();
        request.open('GET', url);
        request.responseType = 'arraybuffer';
        request.onload = function () { resolve({ url, status: request.status, statusText: request.statusText, byteLength: request.response ? request.response.byteLength : -1 }); };
        request.onerror = function () { resolve({ url, status: -1, statusText: 'error', byteLength: -1 }); };
        request.send();
      });
    })()`);
    // 同一个消息用两种 targetOrigin 各发一遍：既量出 postMessage 的失败方式，也量出 event.origin 的真实值。
    const targetOriginProbe = target => run(`new Promise(function (resolve) {
      const outcome = { target: ${JSON.stringify(target)}, outcome: 'dropped', eventOrigin: null, error: null };
      const receive = function (event) {
        if (event.data && event.data.__moekoeTargetOriginProbe === true) { window.removeEventListener('message', receive); outcome.outcome = 'delivered'; outcome.eventOrigin = event.origin; resolve(outcome); }
      };
      window.addEventListener('message', receive);
      try { window.postMessage({ __moekoeTargetOriginProbe: true }, ${JSON.stringify(target)}); }
      catch (error) { window.removeEventListener('message', receive); outcome.outcome = 'threw'; outcome.error = String((error && error.name) || '') + ': ' + String((error && error.message) || error); resolve(outcome); return; }
      setTimeout(function () { window.removeEventListener('message', receive); resolve(outcome); }, 1500);
    })`);
    const pageOriginProbe = await targetOriginProbe(geography.origin);
    const wildcardProbe = await targetOriginProbe('*');
    // 反证：同一个探针换成一个不匹配的来源，消息必须收不到 —— 否则 targetOrigin 过滤在这个窗口里
    // 根本没生效，上面「'file://' 能送达」就说明不了任何事。
    const mismatchProbe = await targetOriginProbe('http://127.0.0.1:1');
    // MAIN 与 ISOLATED 是两个堆：DOM 共享，globalThis 不共享，而 run() 落在 MAIN 世界。
    // 所以 ISOLATED 侧的注入只能靠 DOM 证据（面板节点是 isolated.js 建的），
    // 在 MAIN 里读 __moekoeLists 永远是 false，不能当判据。
    let ready = null;
    let waitError = null;
    try { ready = await waitFor(async () => { const value = await readData('ready'); return value && Array.isArray(value.lists) ? value : null; }); }
    catch (error) { waitError = String((error && error.message) || error); }
    const worlds = await run(`({
      capabilityBridge: window.__moekoeCapabilityBridge === true,
      pageRuntime: Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id),
      panelInjected: Boolean(${badge}),
      panelReady: Boolean(${badge} && ${badge}.dataset.ready),
      fixtureSandbox: Boolean(window.__prototypeSandbox && window.__prototypeSandbox.synthetic)
    })`);
    const base = { scenario: scenario0, productionRoot: true, geography, sourceRead, pageOriginProbe, wildcardProbe, mismatchProbe, worlds, ready, waitError, consoleLog };
    if (!ready) {
      process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({ file: base, blockedRequests, runtime: { electron: process.versions.electron, loadedName: loaded.name } }) + '\n');
      win.destroy(); app.quit(); return;
    }
    // 刷新按钮走 ISOLATED -> Worker（alive），把实例令牌写进 dataset.probe：证明 Worker 往返。
    await run(`(() => {
      const node = [...${badge}.querySelectorAll('button')].find(item => item.textContent === '刷新');
      if (!node) throw new Error('panel has no refresh button');
      node.click(); return true;
    })()`);
    const view = await waitFor(async () => readData('view'));
    const probe = await waitFor(async () => readData('probe'));
    // 能力层：每个动作都要有答复，且答复形状与 http 场景一致。
    const capabilityTrace = {};
    capabilityTrace.snapshot = await capability('snapshot', {});
    capabilityTrace.context = await capability('context', {});
    capabilityTrace.append = await capability('append', { hash: 'C', name: 'C' });
    capabilityTrace.play = await capability('play', { source: 'online', id: 'online-A', hash: 'A', name: 'A' });
    // 不信 perform 的返回值，过一遍 snapshot 看宿主自己报的 current/playing。
    capabilityTrace.afterPlay = await capability('snapshot', {});
    const timeAfterPlay = await readTime();
    await delay(450);
    const timeLater = await readTime();
    capabilityTrace.pause = await capability('pause', {});
    capabilityTrace.afterPause = await capability('snapshot', {});
    // 错指纹必须被拒：把真实 dist 的模块脚本追加一个字节再问一次。
    const asset = path.join(fileFixture, 'assets', 'index-8oha73DT.js');
    const original = fs.readFileSync(asset);
    const fingerprint = {};
    try {
      fs.writeFileSync(asset, Buffer.concat([original, Buffer.from('\n/* synthetic fingerprint mismatch */\n')]));
      fingerprint.mismatch = await capability('snapshot', {});
    } finally { fs.writeFileSync(asset, original); }
    fingerprint.restored = await capability('snapshot', {});
    // 面板浮层（#13）的布局观测。这一段跑在 MAIN 世界，但 DOM 是两个世界共享的，
    // 而样式表是 Chromium 按 manifest 的 content_scripts[].css 注入的 —— 所以 getComputedStyle
    // 拿到的是真正生效的样式，不是我们自己的断言。仍然不是真实客户端：复制运行时 + app.asar 同形的 file 夹具。
    const layout = await run(`(() => {
      const panel = ${badge};
      const pick = (styles, names) => { const out = {}; for (const name of names) out[name] = styles.getPropertyValue(name); return out; };
      const box = node => { if (!node) return null; const rect = node.getBoundingClientRect(); return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), height: Math.round(rect.height) }; };
      const styles = getComputedStyle(panel);
      const result = {
        styles: pick(styles, ['position', 'z-index', 'border-top-width', 'border-top-style', 'border-radius', 'background-color', 'color', 'font-size', 'padding-left', 'box-shadow', 'max-height', 'width', 'right', 'bottom', 'display', 'grid-template-areas']),
        rect: box(panel),
        parent: panel.parentElement ? panel.parentElement.tagName : null,
        viewport: { innerWidth: window.innerWidth, innerHeight: window.innerHeight, scrollX: window.scrollX, scrollY: window.scrollY, bodyScrollHeight: document.body.scrollHeight, documentScrollHeight: document.documentElement.scrollHeight },
        sheets: [],
        hit: { inside: false, tag: null },
        songs: {},
        filler: { count: 0 },
        collapse: {},
        interactive: panel.querySelectorAll('button, input, select, [role="button"]').length
      };
      for (const sheet of Array.from(document.styleSheets)) {
        let href = sheet.href;
        let matched = 0;
        try { for (const rule of Array.from(sheet.cssRules || [])) { if (rule.selectorText && rule.selectorText.indexOf('data-moekoe-writable') !== -1) matched += 1; } } catch (error) { matched = -1; }
        if (matched !== 0) result.sheets.push({ href, matched });
      }
      const center = panel.getBoundingClientRect();
      const top = document.elementFromPoint(Math.round(center.left + center.width / 2), Math.round(center.top + center.height / 2));
      result.hit = { inside: Boolean(top && panel.contains(top)), tag: top ? top.tagName.toLowerCase() : null, text: top ? String(top.textContent || '').slice(0, 24) : null };
      // 硬要求 1：fixed 不参与文档流 —— 隐藏它前后 body.scrollHeight 必须一样。
      const previous = panel.style.display;
      panel.style.display = 'none';
      result.scroll = { withPanel: result.viewport.bodyScrollHeight, withoutPanel: document.body.scrollHeight };
      panel.style.display = previous;
      result.scroll.restored = document.body.scrollHeight;
      const songs = panel.querySelector('.moekoe-panel__songs');
      if (songs) {
        const songsStyles = getComputedStyle(songs);
        result.songs = { overflowY: songsStyles.getPropertyValue('overflow-y'), maxHeightPx: Number.parseFloat(songsStyles.getPropertyValue('max-height')) || 0, clientHeight: songs.clientHeight, scrollHeight: songs.scrollHeight, rect: box(songs) };
        const rectBefore = box(panel);
        // 直接往歌曲容器里塞 491 行，形状与 paint() 一致（每行一个 div），不是套一个大 div ——
        // 套一层会被 flex 收缩掉，量出来的 scrollHeight 就不作数了。
        const rows = [];
        for (let index = 0; index < 491; index += 1) {
          const row = document.createElement('div');
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = '• 压测歌曲 ' + index;
          row.appendChild(button);
          songs.appendChild(row);
          rows.push(row);
        }
        const filled = box(panel);
        result.filler = { count: rows.length, rectHeight: filled.height, heightDelta: filled.height - rectBefore.height, songsClientHeight: songs.clientHeight, songsScrollHeight: songs.scrollHeight };
        for (const row of rows) songs.removeChild(row);
      }
      // 硬要求 3：收起后只剩把手，再点回来。
      const collapseButton = panel.querySelector('.moekoe-panel__collapse');
      const handle = panel.querySelector('.moekoe-panel__handle');
      result.collapse = { before: panel.dataset.collapsed, hasCollapseButton: Boolean(collapseButton), hasHandle: Boolean(handle), interactive: result.interactive };
      const handleBox = () => box(handle);
      if (collapseButton && handle) {
        collapseButton.click();
        result.collapse.after = panel.dataset.collapsed;
        const collapsedRect = box(panel);
        result.collapse.collapsedRectHeight = collapsedRect ? collapsedRect.height : null;
        const handleRect = handleBox();
        result.collapse.handleVisible = Boolean(handleRect && handleRect.width > 0 && handleRect.height > 0 && getComputedStyle(handle).display !== 'none');
        result.collapse.handleRect = handleRect;
        if (handleRect) {
          const onHandle = document.elementFromPoint(Math.round(handleRect.left + handleRect.width / 2), Math.round(handleRect.top + handleRect.height / 2));
          result.collapse.handleHit = Boolean(onHandle && handle.contains(onHandle));
        }
        result.collapse.hiddenSiblings = Array.from(panel.children).filter(child => !child.classList.contains('moekoe-panel__handle') && getComputedStyle(child).display !== 'none').map(child => child.className || child.tagName);
        handle.click();
        result.collapse.restored = panel.dataset.collapsed;
        const expanded = box(panel);
        result.collapse.expandedRectHeight = expanded ? expanded.height : null;
        const escape = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
        document.body.dispatchEvent(escape);
        result.collapse.keyboard = { collapsed: panel.dataset.collapsed, handled: escape.defaultPrevented, focusedHandle: document.activeElement === handle };
        handle.click();
      }
      return result;
    })()`);
    // 选取器浮层（#14）的布局观测。用宿主自己的「播放全部」入口 addPlaylistToQueue 把队列整份换掉，
    // 然后量选取器出现在哪里、有没有撑出文档高度、键盘事件会不会冒到宿主那里。
    // 这一段同样跑在 MAIN 世界，DOM 共享；它不是真实客户端，换队列走的是固定 1.7.2 dist 里
    // PlayerControl.exposed 的真实方法，队列读的是同一次 connectHost 的 MusicQueue。
    const adoptSwap = await run(`(async () => {
      const m = await import('./adapter.mjs');
      const bytes = url => new Promise((resolve, reject) => { const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer'; x.onload = () => (x.status === 0 || x.status === 200) ? resolve(x.response) : reject(new Error('fixture script')); x.onerror = reject; x.send(); });
      const host = m.connectHost(document, await m.verifyBuild(document, bytes));
      // 留给后面「再换一次队列、把选取器重新叫出来」用：同一个宿主实例，不重复 connectHost。
      try { window.__t17HostApi = host; } catch {}
      const before = host.rawQueue().map(song => song.hash || song.cacheKey || song.fileid || '');
      try { await host.player.addPlaylistToQueue([{ hash: 'B', name: 'B', author: 'fixture', timelen: 1200 }, { hash: 'C', name: 'C', author: 'fixture', timelen: 1200 }], false); }
      catch (error) { return { ok: false, before, error: String((error && error.message) || error) }; }
      return { ok: true, before, after: host.rawQueue().map(song => song.hash || song.cacheKey || song.fileid || '') };
    })()`);
    let adopt = null;
    let adoptWaitError = null;
    try { adopt = await waitFor(async () => { const value = await readData('adopt'); return value && value.active === true ? value : null; }); }
    catch (error) { adoptWaitError = String((error && error.message) || error); }
    // 「没点确认就什么都不写」：这一刻的列表快照与是否已落盘，用来和取消之后比。
    const adoptViewBefore = await readData('view');
    const adoptStoreBefore = await run(`(() => { try { return localStorage.getItem('moekoe-multi-playlist:lists'); } catch { return null; } })()`);
    const adoptLayout = await run(`(() => {
      const panel = ${badge};
      const node = panel && panel.querySelector('.moekoe-panel__adopt');
      if (!node) return null;
      const pick = (styles, names) => { const out = {}; for (const name of names) out[name] = styles.getPropertyValue(name); return out; };
      const box = item => { if (!item) return null; const rect = item.getBoundingClientRect(); return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), height: Math.round(rect.height) }; };
      const styles = getComputedStyle(node);
      const rows = Array.from(node.querySelectorAll('[data-moekoe-adopt-row]'));
      const confirm = node.querySelector('.moekoe-panel__adopt-confirm');
      const cancel = node.querySelector('.moekoe-panel__adopt-cancel');
      const hint = node.querySelector('.moekoe-panel__adopt-hint');
      const detail = {
        styles: pick(styles, ['position', 'z-index', 'display', 'width', 'max-height', 'right', 'bottom', 'border-radius', 'background-color', 'box-shadow']),
        panelZIndex: getComputedStyle(panel).getPropertyValue('z-index'),
        rect: box(node),
        parent: node.parentElement ? node.parentElement.tagName : null,
        insidePanel: panel.contains(node),
        hidden: node.hidden,
        rowCount: rows.length,
        rowTexts: rows.map(row => String(row.textContent || '')),
        rowPressed: rows.map(row => row.getAttribute('aria-pressed')),
        confirmText: confirm ? String(confirm.textContent || '') : null,
        confirmDisabled: confirm ? confirm.disabled === true : null,
        cancelText: cancel ? String(cancel.textContent || '') : null,
        hintText: hint ? String(hint.textContent || '') : null,
        hit: { inside: false, tag: null }
      };
      const center = node.getBoundingClientRect();
      const top = document.elementFromPoint(Math.round(center.left + center.width / 2), Math.round(center.top + center.height / 2));
      detail.hit = { inside: Boolean(top && node.contains(top)), tag: top ? top.tagName.toLowerCase() : null };
      // fixed 元素不贡献文档高度：隐藏它前后 body.scrollHeight 必须一样。
      const shown = document.body.scrollHeight;
      const previous = node.style.display;
      node.style.display = 'none';
      const hiddenScroll = document.body.scrollHeight;
      node.style.display = previous;
      detail.scroll = { shown, hidden: hiddenScroll, restored: document.body.scrollHeight };
      // 选取器里的键盘事件不许冒到 document：宿主 PlayerControl 就是在 document 上按冒泡阶段挂 keydown。
      const seen = [];
      const probeKey = 'Escape';
      const listener = event => { seen.push(String(event.code || event.key || '')); };
      document.addEventListener('keydown', listener);
      try {
        const row = rows[0] || node;
        row.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', code: 'KeyX', bubbles: true, cancelable: true }));
        detail.bubbledFromPicker = seen.slice();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', code: 'KeyX', bubbles: true, cancelable: true }));
        detail.bubbledFromBody = seen.slice();
      } finally { document.removeEventListener('keydown', listener); }
      detail.probeKey = probeKey;
      return detail;
    })()`);
    // Esc 是明确的取消路径（#17）。真机上它不是从选取器元素本身派发的：用户按键盘，事件从当前
    // 焦点元素冒泡到 document，而宿主的 PlayerControl 正是在 document 上按冒泡阶段挂 keydown。
    // 所以这里照真机路径走——在 document.body 上派发，并在 document 上按冒泡阶段挂一个替身
    // 监听器（与宿主同位置、同阶段），看它还能不能收到。
    const adoptEsc = await run(`(() => {
      const panel = ${badge};
      const node = panel && panel.querySelector('.moekoe-panel__adopt');
      if (!node) return null;
      const seen = [];
      const stand = event => { seen.push({ code: String(event.code || event.key || ''), prevented: event.defaultPrevented === true }); };
      document.addEventListener('keydown', stand);
      window.__t17Stand = stand;
      const press = (code, target) => (target || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: code, code, bubbles: true, cancelable: true }));
      window.__t17Press = press;
      const active = document.activeElement;
      // dispatchEvent 的返回值就是「没有被 preventDefault」——手动构造的事件也能这么判。
      const notPrevented = press('Escape');
      return {
        tabIndex: node.tabIndex,
        nodeFocused: active === node,
        focusInside: Boolean(active && (active === node || node.contains(active))),
        activeTag: active ? active.tagName.toLowerCase() : null,
        prevented: notPrevented === false,
        reachedBubble: seen.slice()
      };
    })()`);
    let adoptClosed = null;
    try { adoptClosed = await waitFor(async () => { const value = await readData('adopt'); return value && value.active === false ? value : null; }); }
    catch (error) { adoptClosed = { waitError: String((error && error.message) || error) }; }
    const adoptViewAfter = await waitFor(async () => readData('view'));
    const adoptStoreAfter = await run(`(() => { try { return localStorage.getItem('moekoe-multi-playlist:lists'); } catch { return null; } })()`);
    const adoptHintAfter = await run(`(() => { const node = ${badge}; const hint = node && node.querySelector('.moekoe-panel__hint'); return hint ? String(hint.textContent || '') : null; })()`);
    // 选取器关闭后，Esc 先收起主列表。列表收起后，下一次 Esc 才交回宿主。
    const adoptEscAfter = await run(`(() => {
      const panel = ${badge};
      const seen = [];
      const stand = event => { seen.push(String(event.code || event.key || '')); };
      document.addEventListener('keydown', stand);
      try {
        const before = panel.dataset.collapsed;
        window.__t17Press('Escape');
        const collapsed = panel.dataset.collapsed;
        const collapseReachedBubble = seen.slice();
        window.__t17Press('Escape');
        panel.querySelector('.moekoe-panel__handle').click();
        return { before, collapsed, collapseReachedBubble, reachedBubble: seen.slice() };
      } finally { document.removeEventListener('keydown', stand); document.removeEventListener('keydown', window.__t17Stand); }
    })()`);
    // #16 现场的真实形状：焦点根本不在弹窗上（用户没点过它）。再换一次队列把选取器叫出来，
    // 把焦点挪到 body 再按 Esc —— 仍然要能关，写操作仍然是零。
    const adoptReswap = await run(`(async () => {
      try {
        await window.__t17HostApi.player.addPlaylistToQueue([{ hash: 'D', name: 'D', author: 'fixture', timelen: 1200 }, { hash: 'E', name: 'E', author: 'fixture', timelen: 1200 }], false);
        return { ok: true };
      } catch (error) { return { ok: false, error: String((error && error.message) || error) }; }
    })()`);
    let adoptReopened = null;
    let adoptReopenError = null;
    try { adoptReopened = await waitFor(async () => { const value = await readData('adopt'); return value && value.active === true ? value : null; }); }
    catch (error) { adoptReopenError = String((error && error.message) || error); }
    const adoptEscUnfocused = await run(`(() => {
      const node = ${badge}.querySelector('.moekoe-panel__adopt');
      if (!node) return null;
      const seen = [];
      const stand = event => { seen.push(String(event.code || event.key || '')); };
      document.addEventListener('keydown', stand);
      try {
        if (typeof node.blur === 'function') node.blur();
        const focusedBefore = document.activeElement === node || node.contains(document.activeElement);
        window.__t17Press('Escape');
        return { nodeFocusedBefore: focusedBefore, activeTag: document.activeElement ? document.activeElement.tagName.toLowerCase() : null, reachedBubble: seen.slice() };
      } finally { document.removeEventListener('keydown', stand); }
    })()`);
    let adoptReclosed = null;
    try { adoptReclosed = await waitFor(async () => { const value = await readData('adopt'); return value && value.active === false ? value : null; }); }
    catch (error) { adoptReclosed = { waitError: String((error && error.message) || error) }; }
    const adoptStoreReclosed = await run(`(() => { try { return localStorage.getItem('moekoe-multi-playlist:lists'); } catch { return null; } })()`);
    // 从装好的目录读产品文件：匹配模式、守卫里是否还留着测试钩子、Worker 是否靠 sender.url。
    const installedRoot = path.join(profile, 'extensions');
    const installed = fs.readdirSync(installedRoot).map(name => path.join(installedRoot, name)).find(item => fs.existsSync(path.join(item, 'capability-main.js')));
    const installedText = name => fs.readFileSync(path.join(installed, name), 'utf8');
    const occurrences = (text, needle) => text.split(needle).length - 1;
    const manifest = JSON.parse(installedText('manifest.json'));
    const guards = {};
    for (const name of ['capability-main.js', 'isolated.js', 'worker.js']) { const text = installedText(name); guards[name] = { sandbox: occurrences(text, '__prototypeSandbox'), synthetic: occurrences(text, 'synthetic'), senderUrl: occurrences(text, 'sender.url'), hostnameGuard: occurrences(text, "location.hostname !== '127.0.0.1'") }; }
    process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({
      file: {
        ...base, view, probe, capability: capabilityTrace, fingerprint,
        layout,
        adopt: {
          swap: adoptSwap,
          offer: adopt,
          waitError: adoptWaitError,
          layout: adoptLayout,
          esc: adoptEsc,
          closed: adoptClosed,
          viewBefore: adoptViewBefore,
          viewAfter: adoptViewAfter,
          storeBefore: adoptStoreBefore,
          storeAfter: adoptStoreAfter,
          hintAfter: adoptHintAfter,
          escAfter: adoptEscAfter,
          reswap: adoptReswap,
          reopened: adoptReopened,
          reopenError: adoptReopenError,
          escUnfocused: adoptEscUnfocused,
          reclosed: adoptReclosed,
          storeReclosed: adoptStoreReclosed
        },
        time: { afterPlay: timeAfterPlay, later: timeLater, mediaStarted: mediaStarted.length },
        installed: { matches: manifest.content_scripts.map(entry => entry.matches), guards }
      },
      blockedRequests,
      runtime: { electron: process.versions.electron, loadedName: loaded.name }
    }) + '\n');
    win.destroy(); app.quit(); return;
  }
  const scenarioName = process.env.MOEKOE_TEST_SCENARIO || '';
  if (scenarioName.startsWith('writable-') || scenarioName.startsWith('lists-')) {
    const call = (action, payload) => `new Promise(resolve => {
      const id = crypto.randomUUID();
      const receive = event => { if (event.data?.channel === 'moekoe-capability-response' && event.data.id === id) { window.removeEventListener('message', receive); resolve(event.data.result); } };
      window.addEventListener('message', receive);
      window.postMessage({ channel: 'moekoe-capability-request', id, action: ${JSON.stringify(action)}, payload: ${JSON.stringify(payload)} }, location.origin);
      setTimeout(() => { window.removeEventListener('message', receive); resolve({ ok: false, error: 'page timeout' }); }, 5000);
    })`;
    const panel = "document.querySelector('[data-moekoe-writable]')";
    const asJson = expression => `(() => { try { return JSON.parse(${expression}); } catch { return null; } })()`;
    const panelReady = () => run(asJson(`${panel}.dataset.ready`));
    const panelView = () => run(asJson(`${panel}.dataset.view`));
    const panelProbe = () => run(asJson(`${panel}.dataset.probe`));
    const viewWhen = async pick => {
      try { return await waitFor(async () => { const value = await panelView(); return value && pick(value) ? value : null; }); }
      catch { throw new Error('panel view never matched; last view ' + JSON.stringify(await panelView()) + ' clicks ' + JSON.stringify(await run('window.__clickLog')) + ' row0 ' + JSON.stringify(await run("(document.querySelectorAll('[data-moekoe-writable] > div')[0].children[0] || {}).textContent")) + ' dropped ' + (await run("document.querySelector('[data-moekoe-writable]').dataset.dropped")) + ' last output ' + (await run(`${panel} && ${panel}.querySelector('output').textContent`))); }
    };
    const clickName = index => run(`(() => {
      const row = document.querySelectorAll('[data-moekoe-writable] > div')[0].children[${index}];
      const node = [...row.querySelectorAll('button')].find(item => item.textContent.includes('列表'));
      if (!node) throw new Error('row ${index} has no list name button');
      node.click(); return true;
    })()`);
    const clickRowAction = (index, text) => run(`(() => {
      const row = document.querySelectorAll('[data-moekoe-writable] > div')[0].children[${index}];
      const node = [...row.querySelectorAll('button')].find(item => item.textContent.includes(${JSON.stringify(text)}));
      if (!node) throw new Error('row ${index} has no ' + ${JSON.stringify(text)});
      node.click(); return true;
    })()`);
    if (scenarioName === 'lists-playlist-play') {
      const playing = () => run(`(() => {
        const media = window.__prototypeSandbox.mediaElements.find(element => !element.paused);
        return media && { hash: new URL(media.currentSrc).searchParams.get('track'), time: media.currentTime };
      })()`);
      const picker = () => run(asJson(`${panel}.dataset.adopt`));
      await waitFor(() => run("Boolean(document.querySelector('[data-moekoe-writable] > div button')?.textContent.includes('(2)'))"));
      await run("document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/PlaylistDetail?global_collection_id=fixture')");
      await waitFor(() => run("Boolean(document.querySelector('button.primary-btn') && document.body.textContent.includes('Fixture playlist'))"));
      await clickRowAction(0, '从上次歌曲播放');
      const before = await waitFor(async () => {
        const value = await playing();
        return value?.hash === 'A' && value.time > 0 ? value : null;
      });
      const queue = () => run("JSON.parse(localStorage.getItem('MusicQueue')).queue.map(song => song.hash)");
      const click = selector => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
      const openPlaylist = async (selector = 'button.primary-btn') => {
        await click(selector);
        return waitFor(async () => {
          const value = await picker();
          return value?.active && value.count === 1000 ? value : null;
        });
      };
      await click('.moekoe-panel__collapse');
      const wasCollapsed = await run(`${panel}.dataset.collapsed === 'true'`);
      await run(`(() => {
        const sandbox = window.__prototypeSandbox;
        sandbox.playlistBulkGate = new Promise(resolve => { sandbox.releasePlaylistBulk = resolve; });
      })()`);
      await click('button.primary-btn');
      await waitFor(async () => (await picker())?.active === true && await run('window.__prototypeSandbox.playlistBulkRequests === 1'));
      const playIntercepted = selector => run(`(() => {
        const button = document.querySelector(${JSON.stringify(selector)});
        return !button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      })()`);
      const repeatedClicks = [await playIntercepted('button.primary-btn'), await playIntercepted('button.collapsed-play-btn')];
      await run('window.__prototypeSandbox.releasePlaylistBulk()');
      const offer = await waitFor(async () => {
        const value = await picker();
        return value?.active && value.count === 1000 ? value : null;
      }, 4000).catch(async () => {
        const hint = await run("document.querySelector('.moekoe-panel__adopt-hint').textContent");
        throw new Error('Repeated Play did not produce a ready picker: ' + JSON.stringify({
          picker: await picker(), hint, repeatedClicks, queueHead: (await queue()).slice(0, 3), audio: await playing() ?? null
        }));
      });
      const bulkRequests = await run('window.__prototypeSandbox.playlistBulkRequests');
      const isCollapsed = await run(`${panel}.dataset.collapsed === 'true'`);
      const visiblePickers = await run("[...document.querySelectorAll('[data-moekoe-adopt]:not([hidden])')].filter(node => getComputedStyle(node).display !== 'none').length");
      await click('[data-moekoe-adopt-row="1"]');
      const selected = (await picker()).canConfirm;
      const during = await playing();
      const queueDuring = await queue();
      await click('.moekoe-panel__adopt-cancel');
      await waitFor(async () => (await picker())?.active === false);
      await delay(350);
      const cancelled = { playing: await playing(), picker: await picker(), queue: await queue() };

      const reopened = await openPlaylist('button.collapsed-play-btn');
      await click('[data-moekoe-adopt-row="1"]');
      await click('.moekoe-panel__adopt-confirm');
      const played = await waitFor(async () => {
        const value = await playing();
        return value?.hash === 'B' && value.time > 0 ? value : null;
      });
      const saved = await viewWhen(value => value.current === 1 && value.lists[1]?.count === 1000);
      const queueAfter = await queue();
      await delay(350);
      const closed = (await picker()).active === false;
      await click('button:has(.fa-step-forward)');
      const advanced = await waitFor(async () => {
        const value = await playing();
        return value?.hash === 'C' && value.time > 0 ? value : null;
      });
      process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({ before, offer, wasCollapsed, isCollapsed, visiblePickers, repeatedClicks, bulkRequests, selected, during, queueDuring, cancelled, reopened, played, saved, queueAfter, closed, advanced, blockedRequests }) + '\n');
      win.destroy(); app.quit(); return;
    }
    // 歌曲行里除了「• 歌名」还有「移除」按钮，只把带项目符号的算作歌曲。
    const panelSongs = () => run("[...document.querySelectorAll('[data-moekoe-writable] > div')[1].querySelectorAll('button')].map(function (node) { return node.textContent; }).filter(function (text) { return text.indexOf('• ') === 0; })");
    const clickSong = name => run(`(() => {
      const node = [...document.querySelectorAll('[data-moekoe-writable] > div')[1].querySelectorAll('button')].find(item => item.textContent === ${JSON.stringify('• ' + name)});
      if (!node) throw new Error('browsed list has no song ' + ${JSON.stringify(name)} + ' view ' + document.querySelector('[data-moekoe-writable]').dataset.view);
      node.click(); return true;
    })()`);
    // 页面世界自己的读法：与 #2 的 current()/playing() 同一读法（adapter 的 player 字段是 ref，要 unref）。
    const installListsProbe = () => run(`(async () => {
      const m = await import('/adapter.mjs');
      const bytes = url => new Promise((resolve, reject) => {
        const request = new XMLHttpRequest(); request.open('GET', url); request.responseType = 'arraybuffer';
        request.onload = () => (request.status === 200 ? resolve(request.response) : reject(new Error('script')));
        request.onerror = reject; request.send();
      });
      const host = m.connectHost(document, await m.verifyBuild(document, bytes));
      window.__listsProbe = {
        current: () => (m.unref(host.player.currentSong) || {}).hash || null,
        playing: () => m.unref(host.player.playing) === true,
        queue: () => host.rawQueue().map(song => song.hash || song.cacheKey || song.fileid || ''),
        play: (hash, author = 'fixture') => host.player.addSongToQueue(hash, hash, '', author),
        switchAccount: userid => host.auth.setData({ UserInfo: { userid, nickname: 'synthetic ' + userid } }),
        account: () => host.account(),
        setQueue: items => host.queue.setQueue(items),
        // 混合队列：三种来源一次摆进真实宿主队列。本地条目的 File 是夹具合成载荷（页面自己
        // 取 fixture 音频字节再造），不是真实文件系统授权。
        setMixedQueue: async () => {
          const data = await bytes('/fixture-tone.wav?track=A');
          host.queue.setQueue([
            { id: 'q1', hash: 'A', name: 'A', author: 'fixture', timeLength: 1200 },
            { id: 'q2', hash: 'local_FIXTURE', name: '本地条目', author: 'fixture', isLocal: true, timeLength: 1200, file: new File([data], 'fixture.wav', { type: 'audio/wav' }) },
            { id: 'q3', hash: 'CLOUD_X', name: '云盘 X', author: 'fixture', isCloud: true, timeLength: 1200 },
            { id: 'q4', hash: 'A', name: '云盘 A', author: 'fixture', isCloud: true, timeLength: 1200 }
          ]);
          return host.rawQueue().length;
        },
        identity: () => { const song = m.unref(host.player.currentSong); return song ? { hash: song.hash || '', source: song.isLocal ? 'local' : song.isCloud ? 'cloud' : 'online' } : null; },
        // 权限失效的本地条目：句柄还在，但读权限不是 granted。句柄是**合成载荷**（夹具自己造的对象），
        // 真实文件系统权限仍属未验证能力；这里证明的是插件在发宿主调用前的预检会挡住它。
        setDeniedLocal: () => {
          const queue = host.rawQueue();
          host.queue.setQueue([...queue, { id: 'q5', hash: 'LOCAL_DENIED', name: '本地无权限', author: 'fixture', isLocal: true, timeLength: 1200, handle: { getFile: async () => null, queryPermission: async () => 'prompt' } }]);
          return host.rawQueue().length;
        },
        // 真实媒体元素的播放位置：用来观察「从这一首的开头开始」，而不是拿包装函数返回值当成功。
        timeProbe: () => (window.__prototypeSandbox.mediaElements || []).map(element => ({ time: Math.round(element.currentTime * 100) / 100, duration: Math.round((element.duration || 0) * 10) / 10, paused: element.paused }))
      };
      return true;
    })()`);
    await installListsProbe();
    if (naturalMetadata) {
      await waitFor(panelReady);
      await run("window.__listsProbe.play('A')");
      const ends = await waitFor(async () => {
        const seen = await run('window.__prototypeSandbox.naturalEnds');
        return seen.length >= 4 ? seen : null;
      });
      const requests = await run('window.__prototypeSandbox.metadataRequests');
      const writes = await run('window.__prototypeSandbox.metadataWrites');
      const deferred = await run('window.__prototypeSandbox.metadataDeferred');
      let refreshed = null;
      if (!ends.find(song => song.hash === 'C')?.cover) {
        await win.loadURL(`http://127.0.0.1:${port}/fixture/${search}`);
        await installListsProbe();
        await waitFor(panelReady);
        await run("window.__listsProbe.play('C', '')");
        const end = await waitFor(async () => (await run('window.__prototypeSandbox.naturalEnds'))[0]);
        refreshed = { end, requests: await run('window.__prototypeSandbox.metadataRequests'), writes: await run('window.__prototypeSandbox.metadataWrites') };
      }
      process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({ naturalMetadata: { ends, requests, writes, deferred, refreshed } }) + '\n');
      win.destroy(); app.quit(); return;
    }
    const started = [];
    win.webContents.on('media-started-playing', () => { started.push(run('window.__listsProbe ? window.__listsProbe.current() : null')); });
    const startedHashes = () => Promise.all(started);
    await run("window.__clickLog = []; document.addEventListener('click', function (event) { window.__clickLog.push(String(event.target.textContent).slice(0, 40)); }, true); true");
    if (scenarioName.startsWith('lists-online')) {
      // 在线右键菜单：菜单是从**真实 Home 行**的 contextmenu 打开的，走的是宿主自己的
      // ContextMenu 组件（exposed.openContextMenu），扩展只在它能观察到的地方加一项。
      // 这里记录的都是可观察结果：真实菜单 DOM、真实列表名、真实媒体启动、真实持久化。
      const steps = {};
      const step = async (name, fn) => {
        // 每一步自己给出 ok；没给就算「跑完了」——但没跑完（抛错）一律 ok:false，绝不当成通过。
        try { const value = await fn(); steps[name] = { ok: value?.ok ?? true, ...value }; } catch (error) { steps[name] = { ok: false, error: String((error && error.message) || error) }; }
      };
      const menuState = () => run(`(() => {
        const root = document.querySelector('.context-menu');
        if (!root) return { open: false };
        const list = root.querySelector('ul');
        const top = list ? [...list.children].filter(node => node.tagName === 'LI') : [];
        const ours = top.filter(node => node.hasAttribute('data-moekoe-online-menu'));
        const mine = ours[0] || null;
        const submenu = mine ? mine.querySelector('ul') : null;
        const hint = mine ? mine.querySelector('[data-moekoe-menu-hint]') : null;
        const conflict = root.querySelector('[data-moekoe-menu-conflict]');
        return {
          open: true,
          hostItems: top.filter(node => !node.hasAttribute('data-moekoe-online-menu')).map(node => node.textContent.trim()),
          ours: ours.length,
          label: mine ? mine.textContent.trim() : null,
          scope: mine ? mine.getAttribute('data-v-272840cd') : null,
          submenuClass: submenu ? submenu.getAttribute('class') : null,
          submenuDisplay: submenu ? submenu.style.display : null,
          names: [...root.querySelectorAll('[data-moekoe-list]')].map(node => ({ index: Number(node.getAttribute('data-moekoe-list')), name: node.textContent.trim() })),
          hint: hint ? hint.textContent.trim() : null,
          conflict: conflict ? conflict.textContent.trim() : null
        };
      })()`);
      const openFromRow = index => run(`(() => {
        const row = document.querySelectorAll('.song-item')[${index}];
        if (!row) throw new Error('fixture has no song row ${index}');
        row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 420, clientY: 140 }));
        return true;
      })()`);
      const closeMenu = () => run("document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); true");
      const clickEntry = index => run(`(() => {
        const node = document.querySelector('[data-moekoe-list="${index}"]');
        if (!node) throw new Error('menu has no list entry ${index}');
        node.click(); return true;
      })()`);
      const hover = selector => run(`(() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        if (!node) throw new Error('no node ' + ${JSON.stringify(selector)});
        node.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        return true;
      })()`);
      const key = (selector, code) => run(`(() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        if (!node) throw new Error('no node ' + ${JSON.stringify(selector)});
        node.dispatchEvent(new KeyboardEvent('keydown', { code: ${JSON.stringify(code)}, key: ${JSON.stringify(code)}, bubbles: true, cancelable: true }));
        return true;
      })()`);
      const waitMenu = () => waitFor(async () => { const state = await menuState(); return state.open && state.ours > 0 ? state : null; });

      await waitFor(panelReady);
      // 面板刚打开时还没有视图（视图是每次命令的回执），先点一下「刷新」拿到一份。
      await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '刷新') node.click(); })");
      const opened = await viewWhen(value => value.accountId === '900000001', 25000);
      const startedBeforeMenu = started.length;
      const before = {
        current: await run('window.__listsProbe.current()'),
        playing: await run('window.__listsProbe.playing()'),
        queue: await run('window.__listsProbe.queue()'),
        counts: opened.lists.map(list => list.count),
        record: opened.lists[0].record,
        currentList: opened.current,
        browsing: opened.browsing
      };

      await step('openFromRow', async () => {
        const rows = await run("document.querySelectorAll('.song-item').length");
        const diag = await run(`(async () => {
          const out = { requests: (window.__prototypeSandbox?.requests || []).slice(-10), url: location.pathname + location.search, texts: [...document.querySelectorAll('.song-item')].slice(0, 2).map(node => node.textContent.trim()) };
          try {
            const m = await import('/adapter.mjs');
            const bytes = url => new Promise((resolve, reject) => { const request = new XMLHttpRequest(); request.open('GET', url); request.responseType = 'arraybuffer'; request.onload = () => (request.status === 200 ? resolve(request.response) : reject(new Error('script'))); request.onerror = reject; request.send(); });
            const host = m.connectHost(document, await m.verifyBuild(document, bytes));
            const components = host.components();
            out.components = components.map(component => component.type && component.type.__name).filter(Boolean);
            const owner = components.find(component => component.type && component.type.__name === 'ContextMenu');
            out.hasContextMenu = Boolean(owner);
            out.hasOpen = Boolean(owner && owner.exposed && typeof owner.exposed.openContextMenu === 'function');
            if (out.hasOpen) {
              owner.exposed.openContextMenu(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 420, clientY: 140 }), { FileHash: 'DIAG_HASH', OriSongName: '诊断歌曲', timeLength: 60 });
              await new Promise(resolve => setTimeout(resolve, 300));
              out.menuAfterAdapterCall = document.querySelectorAll('.context-menu').length;
              out.ourItemAfterAdapterCall = document.querySelectorAll('[data-moekoe-online-menu]').length;
            }
          } catch (error) { out.adapterError = String(error && error.message || error); }
          return out;
        })()`);
        // 先把上一次诊断开的菜单关掉，再从真实行上开一次菜单（这才是本场景要走的路）。
        await closeMenu();
        await delay(300);
        await openFromRow(0);
        let state = null, error = null;
        try { state = await waitMenu(); } catch (failure) { error = String((failure && failure.message) || failure); }
        return { ok: error === null, rows, diag, state, error };
      });
      await step('hoverOpensSubmenu', async () => {
        await hover('[data-moekoe-online-menu]');
        const opened = await menuState();
        // 移到子菜单里：父项必须还在，子菜单仍是它的后代（不是靠父项消失换来的）。
        await hover('[data-moekoe-list="0"]');
        const inside = await run(`(() => {
          const item = document.querySelector('[data-moekoe-online-menu]');
          const entry = document.querySelector('[data-moekoe-list="0"]');
          return { itemConnected: Boolean(item && item.isConnected), entryInside: Boolean(item && entry && item.contains(entry)), stillOpen: Boolean(document.querySelector('.context-menu')) };
        })()`);
        return { openedDisplay: opened.submenuDisplay, inside };
      });
      await step('arrowKeysStayInMenu', async () => {
        const startedThen = started.length;
        await key('[data-moekoe-online-menu]', 'ArrowRight');
        await key('[data-moekoe-online-menu]', 'ArrowLeft');
        await key('[data-moekoe-online-menu]', 'ArrowDown');
        // 宿主把 ArrowLeft/ArrowRight 当成上一首/下一首（document 冒泡监听）。给足时间让媒体真的起来。
        await delay(1500);
        return {
          startedDuring: started.length - startedThen,
          current: await run('window.__listsProbe.current()'),
          playing: await run('window.__listsProbe.playing()'),
          menuStillOpen: await run("Boolean(document.querySelector('[data-moekoe-online-menu]'))")
        };
      });
      await step('appendToNonCurrentList', async () => {
        await clickEntry(1);
        const view = await viewWhen(value => value.lists[1].count === 1, 20000);
        await delay(1200);
        return {
          counts: view.lists.map(list => list.count),
          record0: view.lists[0].record,
          current: view.current,
          browsing: view.browsing,
          hint: (await menuState()).hint,
          startedDuring: started.length - startedBeforeMenu,
          hostCurrent: await run('window.__listsProbe.current()'),
          hostPlaying: await run('window.__listsProbe.playing()'),
          queueSame: JSON.stringify(await run('window.__listsProbe.queue()')) === JSON.stringify(before.queue)
        };
      });
      await step('sameSongTwice', async () => {
        const startedThen = started.length;
        await clickEntry(1);
        await waitFor(async () => { const state = await menuState(); return state.hint && state.hint.includes('已在') ? state : null; });
        const state = await menuState();
        await delay(600);
        return { hint: state.hint, counts: (await panelView()).lists.map(list => list.count), startedDuring: started.length - startedThen };
      });
      await step('staleMenuAfterAccountSwitch', async () => {
        // 菜单还开着，账号在它下面换了：这一次点选必须被拒，也不能写进新账号。
        await run('window.__listsProbe.switchAccount(900000002)');
        await delay(600);
        const survived = await menuState();
        let clickError = null;
        try { await clickEntry(1); } catch (error) { clickError = String((error && error.message) || error); }
        // 「正在添加…」只是过程提示，要等到真正的结果（成功/重复/失败）才算数。
        let hint = null;
        try {
          const seen = await waitFor(async () => {
            const state = await menuState();
            return state.hint && state.hint !== '正在添加…' ? state : null;
          }, 20000);
          hint = seen.hint;
        } catch { hint = (await menuState()).hint ?? null; }
        const stuck = await run(`(() => {
          const box = document.querySelector('[data-moekoe-writable]');
          return { view: box && box.dataset.view || null,
            output: box && box.querySelector('output') ? box.querySelector('output').textContent : null,
            menu: box && box.dataset.menu || null };
        })()`);
        await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '刷新') node.click(); })");
        const after = await viewWhen(value => value.accountId === '900000002', 25000);
        return {
          survived: survived.open === true, hadEntry: survived.names.length,
          clickError, hint, stuck, counts: after.lists.map(list => list.count)
        };
      });
      await step('newAccountLists', async () => {
        await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '刷新') node.click(); })");
        const view = await viewWhen(value => value.accountId === '900000002' && Array.isArray(value.lists), 25000);
        return { counts: view.lists.map(list => list.count) };
      });
      process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({
        lists: { scenario: scenarioName, ready: await panelReady(), before, steps, consoleLog },
        blockedRequests,
        runtime: { electron: process.versions.electron, appPath: app.getAppPath(), loadedName: loaded.name }
      }) + '\n');
      win.destroy(); app.quit(); return;
    }
    if (scenarioName === 'lists-signed-out') {
      // 未登录就启用插件：列表功能不启用——不显示面板、不写存储、不接管播放入口。
      await delay(1500);
      const panelsSignedOut = await run("document.querySelectorAll('[data-moekoe-writable]').length");
      const viewSignedOut = await panelView();
      // 宿主原生播放照常：用宿主自己的入口点播一首，媒体真的起来。
      const startedBeforeNative = started.length;
      const nativePlay = await run("window.__listsProbe.play('A').then(function () { return { ok: true }; }, function (error) { return { ok: false, error: String(error && error.message || error) }; })");
      let nativeStarted = [];
      try {
        await waitFor(() => started.length > startedBeforeNative, 15000);
        nativeStarted = (await startedHashes()).slice(startedBeforeNative);
      } catch { nativeStarted = []; }
      const nativePlaying = await run('window.__listsProbe.playing()');
      // 登录（不重载页面）：第一个账号进入「已登录且列表可用」的那一刻触发导入。
      await run('window.__listsProbe.switchAccount(900000001)');
      const ready = await waitFor(async () => { const value = await panelReady(); return value && Array.isArray(value.lists) ? value : null; });
      const importedAfterSignIn = ready.imported;
      const countsAfterSignIn = ready.lists.map(list => list.count);
      const songsAfterSignIn = await run("document.querySelectorAll('[data-moekoe-writable] > div')[1].children.length");
      // 第二个账号：五个空列表，不继承第一个账号的导入结果（全局标记已被消耗）。
      await run('window.__listsProbe.switchAccount(900000002)');
      await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '刷新') node.click(); })");
      const other = await viewWhen(value => value.accountId === '900000002', 25000);
      // 重载（宿主回到登录态 900000001）：状态保持，且不重复导入。
      await run("sessionStorage.setItem('moekoe-fixture-reloaded', 'yes'); true");
      await win.loadURL(`http://127.0.0.1:${port}/fixture/?playback=1`);
      const afterReload = await waitFor(async () => { const value = await panelReady(); return value && Array.isArray(value.lists) ? value : null; });
      process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({
        lists: {
          scenario: scenarioName,
          signedOut: { panels: panelsSignedOut, view: viewSignedOut, nativePlay, nativeStarted, nativePlaying },
          afterSignIn: { accountId: ready.accountId, imported: importedAfterSignIn, counts: countsAfterSignIn, songs: songsAfterSignIn },
          otherAccount: { accountId: other.accountId, counts: other.lists.map(list => list.count), current: other.current, browsing: other.browsing },
          afterReload: { accountId: afterReload.accountId, imported: afterReload.imported, counts: afterReload.lists.map(list => list.count) },
          panelsAfterReload: await run("document.querySelectorAll('[data-moekoe-writable]').length")
        },
        blockedRequests,
        runtime: { electron: process.versions.electron, appPath: app.getAppPath(), loadedName: loaded.name }
      }) + '\n');
      win.destroy(); app.quit(); return;
    }
    const ready = await waitFor(panelReady);
    if (scenarioName === 'lists-cloud-account') {
      // 云盘异步解析绑定账号代次：解析请求在途时切换账号，旧账号的结果回来了。
      // 观察两件事：(1) 能力层必须报 stale-account 且不把这一条当成新账号的播放成功；
      // (2) 宿主自己那笔在途请求会不会开播 —— 这一条是宿主行为，如实记录，不当成插件保证。
      const seeded = await run('window.__listsProbe.setMixedQueue()');
      const currentBefore = await run('window.__listsProbe.identity()');
      const playingBefore = await run('window.__listsProbe.playing()');
      const startedBefore = started.length;
      const queueBefore = await run('window.__listsProbe.queue()');
      await run("window.__prototypeSandbox.holdCloudHash = 'CLOUD_X'; true");
      await run(`window.__staleCloudPlay = ${call('play', { source: 'cloud', id: 'CLOUD_X', hash: 'CLOUD_X', name: '云盘 X' })}; true`);
      await waitFor(() => run('window.__prototypeSandbox.cloudRequestHeld === true'));
      const switched = await run('window.__listsProbe.switchAccount(900000002)');
      await waitFor(() => run("JSON.parse(localStorage.getItem('MoeData')).UserInfo?.userid === 900000002"));
      await run('window.__prototypeSandbox.releaseHeldCloud(); true');
      const stale = await run('window.__staleCloudPlay');
      await delay(900);
      const startedAfter = (await startedHashes()).slice(startedBefore);
      const currentAfter = await run('window.__listsProbe.identity()');
      const playingAfter = await run('window.__listsProbe.playing()');
      const queueAfter = await run('window.__listsProbe.queue()');
      const accountAfter = await run('window.__listsProbe.account()');
      process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({
        lists: {
          scenario: scenarioName,
          ready: ready.accountId,
          cloudAccount: { seeded, switched, stale, currentBefore, playingBefore, currentAfter, playingAfter, queueBefore, queueAfter, started: startedAfter, accountAfter }
        },
        blockedRequests,
        runtime: { electron: process.versions.electron, appPath: app.getAppPath(), userData: app.getPath('userData'), loadedName: loaded.name }
      }) + '\n');
      win.destroy(); app.quit(); return;
    }
    if (scenarioName === 'lists-sources') {
      // 三类来源同处一个**真实宿主队列**：在线 A、带真 File 的本地条目、云盘 CLOUD_X，
      // 外加一条与在线 A 同 hash 的云盘 A（用来证明云盘点播不会落到在线版本上）。
      // 本地条目里的 File 是**合成载荷**：夹具页面用 XHR 取本地 fixture 音频的字节再造 File，
      // 这不是真实文件系统授权，真实本地文件访问仍属未验证能力（见证据文档的移交项）。
      const seeded = await run('window.__listsProbe.setMixedQueue()');
      // 1) 本地条目没有文件也没有句柄记录（等同重装/授权丢失后的形状）：必须一个宿主调用都不发。
      const queueBeforeMissing = await run('window.__listsProbe.queue()');
      const startedBeforeMissing = started.length;
      const currentBeforeMissing = await run('window.__listsProbe.identity()');
      const playingBeforeMissing = await run('window.__listsProbe.playing()');
      const missing = await run(call('play', { source: 'local', id: 'LOCAL_MISSING', hash: 'LOCAL_MISSING', name: '本地失踪' }));
      await delay(600);
      const startedAfterMissing = started.length;
      const currentAfterMissing = await run('window.__listsProbe.identity()');
      const playingAfterMissing = await run('window.__listsProbe.playing()');
      const queueAfterMissing = await run('window.__listsProbe.queue()');
      // 2) 本地条目有活 File：走宿主的本地路径从头发声，当前曲来源是 local。
      const startedBeforeLocal = started.length;
      const local = await run(call('play', { source: 'local', id: 'local_FIXTURE', hash: 'local_FIXTURE', name: '本地条目' }));
      await waitFor(() => started.length > startedBeforeLocal);
      const startedLocal = (await startedHashes()).slice(startedBeforeLocal);
      const currentAfterLocal = await run('window.__listsProbe.identity()');
      const probeLocal = await run('window.__listsProbe.timeProbe()');
      // 3) 云盘条目与在线条目同 hash：宿主的云盘入口按 hash 解析，当前曲必须是云盘来源。
      const startedBeforeSameHash = started.length;
      const sameHash = await run(call('play', { source: 'cloud', id: 'A', hash: 'A', name: '云盘 A' }));
      await waitFor(() => started.length > startedBeforeSameHash);
      const startedSameHash = (await startedHashes()).slice(startedBeforeSameHash);
      const currentAfterSameHash = await run('window.__listsProbe.identity()');
      // 4) 普通云盘条目：真实云盘解析端点（/user/cloud/url）→ 真的起播。
      const startedBeforeCloud = started.length;
      const cloud = await run(call('play', { source: 'cloud', id: 'CLOUD_X', hash: 'CLOUD_X', name: '云盘 X' }));
      await waitFor(() => started.length > startedBeforeCloud);
      const startedCloud = (await startedHashes()).slice(startedBeforeCloud);
      const currentAfterCloud = await run('window.__listsProbe.identity()');
      const queueAfterAll = await run('window.__listsProbe.queue()');
      // 5) 句柄还在但读权限不是 granted：预检拒绝，不发宿主调用，条目留在队列里。
      const deniedSeeded = await run('window.__listsProbe.setDeniedLocal()');
      const deniedQueueBefore = await run('window.__listsProbe.queue()');
      const deniedStartedBefore = started.length;
      const deniedCurrentBefore = await run('window.__listsProbe.identity()');
      const denied = await run(call('play', { source: 'local', id: 'LOCAL_DENIED', hash: 'LOCAL_DENIED', name: '本地无权限' }));
      await delay(600);
      const deniedStartedAfter = started.length;
      const deniedCurrentAfter = await run('window.__listsProbe.identity()');
      const deniedQueueAfter = await run('window.__listsProbe.queue()');
      process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({
        lists: {
          scenario: scenarioName,
          ready: ready.accountId,
          sources: {
            seeded,
            missing: { result: missing, startedBefore: startedBeforeMissing, startedAfter: startedAfterMissing, currentBefore: currentBeforeMissing, currentAfter: currentAfterMissing, playingBefore: playingBeforeMissing, playingAfter: playingAfterMissing, queueBefore: queueBeforeMissing, queueAfter: queueAfterMissing },
            local: { result: local, started: startedLocal, currentAfter: currentAfterLocal, probe: probeLocal },
            sameHash: { result: sameHash, started: startedSameHash, currentAfter: currentAfterSameHash },
            cloud: { result: cloud, started: startedCloud, currentAfter: currentAfterCloud },
            denied: { seeded: deniedSeeded, result: denied, startedBefore: deniedStartedBefore, startedAfter: deniedStartedAfter, currentBefore: deniedCurrentBefore, currentAfter: deniedCurrentAfter, queueBefore: deniedQueueBefore, queueAfter: deniedQueueAfter },
            queueAfterAll
          }
        },
        blockedRequests,
        runtime: { electron: process.versions.electron, appPath: app.getAppPath(), userData: app.getPath('userData'), loadedName: loaded.name }
      }) + '\n');
      win.destroy(); app.quit(); return;
    }
    // 首次导入就发生在面板打开时：先把这一刻的播放状态拍下来，后面每一步都跟它比。
    const startedAfterOpen = started.length;
    const currentAfterOpen = await run('window.__listsProbe.current()');
    const playingAfterOpen = await run('window.__listsProbe.playing()');
    const pageRuntime = await run("typeof chrome !== 'undefined' && Boolean(chrome.runtime)");
    // 同一页面里的脚本能直连能力层，所以能力层只给宿主能力；它不能弯折消息形状，也不能代替面板写列表。
    const queueBeforeForgery = await run('window.__listsProbe.queue()');
    const forgedAppend = await run(call('append', { hash: 'C', name: 'C' }));
    const forgedMalformedAnswered = await run(`new Promise(resolve => {
      const id = crypto.randomUUID();
      let answered = false;
      const receive = event => { if (event.data?.channel === 'moekoe-capability-response' && event.data.id === id) answered = true; };
      window.addEventListener('message', receive);
      window.postMessage({ channel: 'moekoe-capability-request', id, action: 'append', payload: { hash: 'Z', name: 'Z' }, extra: 'forbidden' }, location.origin);
      setTimeout(() => { window.removeEventListener('message', receive); resolve(answered); }, 700);
    })`);
    const queueAfterForgery = await run('window.__listsProbe.queue()');
    // 点列表名称：只浏览。不切歌，不改当前列表。
    const startedBeforeBrowse = started.length;
    await clickName(2);
    const browsed = await viewWhen(value => value.browsing === 2);
    const startedAfterBrowse = started.length;
    const playingAfterBrowse = await run('window.__listsProbe.playing()');
    // 空列表只能提示，不能开播。
    const startedBeforeEmptyHint = started.length;
    await clickRowAction(2, '从上次歌曲播放');
    const emptyHint = await viewWhen(value => value.effect && value.effect.kind === 'hint');
    const startedAfterEmptyHint = started.length;
    if (resumeNext) {
      const random = scenarioName.endsWith('-random');
      const press = async (title, sample) => {
        const before = started.length;
        await run(`(() => {
          const original = Math.random;
          try {
            Math.random = () => ${sample};
            document.querySelector(${JSON.stringify(`button[title="${title}"]`)}).click();
          } finally { Math.random = original; }
        })()`);
        await waitFor(() => started.length > before);
        return (await startedHashes()).at(-1);
      };
      // The saved list is A, D. The sequential case has to rebuild D. The
      // random case leaves two shuffle-history indices beyond the new length.
      const oldQueue = random ? ['A', 'D', 'C', 'B'] : ['A', 'B'];
      await run(`window.__listsProbe.setQueue(${JSON.stringify(oldQueue)}.map(hash => ({ hash, name: hash })))`);
      let history = [];
      if (random) {
        await run("window.__listsProbe.play('A')");
        await waitFor(() => started.length > 0);
        history = [await press('下一首', 0.625), await press('下一首', 0.875)];
      }
      await clickRowAction(0, '从上次歌曲播放');
      const resumed = await viewWhen(value => ['play', 'failed'].includes(value.effect?.kind));
      if (resumed.effect.kind === 'failed') throw new Error(JSON.stringify(resumed.effect));
      const queue = await run('window.__listsProbe.queue()');
      if (metadataFollow) {
        await clickName(0);
        await viewWhen(value => value.browsing === 0);
        const pageScroll = await run('document.scrollingElement.scrollTop');
        const next = await press('下一首', 0.999);
        await viewWhen(value => value.currentSong?.hash === 'D');
        await delay(500);
        const display = await run(`(() => {
          const list = ${panel}.querySelector('.moekoe-panel__songs');
          const playingRow = [...list.children].find(row => row.textContent.includes('（正在播放）'));
          const viewport = list.getBoundingClientRect();
          const row = playingRow.getBoundingClientRect();
          const cover = document.querySelector('.album-art img');
          return {
            artist: document.querySelector('.song-info .artist')?.textContent,
            cover: cover?.src.includes('metadata=D') === true && cover.naturalWidth > 0,
            visible: row.top >= viewport.top && row.bottom <= viewport.bottom,
            listScrolled: list.scrollTop > 0,
            pageScroll: document.scrollingElement.scrollTop
          };
        })()`);
        process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({ metadataFollow: { next, pageScroll, display } }) + '\n');
        win.destroy(); app.quit(); return;
      }
      await clickName(1);
      await viewWhen(value => value.browsing === 1);
      const next = await press(random ? '上一首' : '下一首', 0.75);
      const mode = await run("localStorage.getItem('player_playback_mode')");
      await waitFor(() => run(`JSON.parse(${panel}.dataset.adopt).active === false`));
      process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({
        resumeNext: { resumed: resumed.effect.hash, queue, next, history, mode }
      }) + '\n');
      win.destroy(); app.quit(); return;
    }
    // 点歌：把该列表设为当前列表，并从这首从头播。
    await clickName(0);
    await viewWhen(value => value.browsing === 0);
    const browsedSongs = await panelSongs();
    const chooseTarget = browsedSongs.length > 1 ? browsedSongs[browsedSongs.length - 1].slice(2) : (browsedSongs[0] || '').slice(2);
    const startedBeforeChoose = started.length;
    await clickSong(chooseTarget);
    const chosen = await viewWhen(value => value.effect && value.effect.kind === 'play');
    await waitFor(() => started.length > startedAfterBrowse);
    const startedAfterChoose = (await startedHashes()).slice(startedBeforeChoose);
    const startedCountAfterChoose = started.length;
    const currentAfterChoose = await run('window.__listsProbe.current()');
    // 宿主自己播一首列表里的歌：当前列表的记录跟着走，浏览列表不能被覆盖。
    await clickName(1);
    await viewWhen(value => value.browsing === 1);
    const nativeTarget = chooseTarget === 'A' ? 'D' : 'A';
    await run(`window.__listsProbe.play(${JSON.stringify(nativeTarget)})`);
    await waitFor(() => started.length > startedCountAfterChoose);
    await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '刷新') node.click(); })");
    const afterNative = await viewWhen(value => value.lists[0].record === nativeTarget);
    // 重命名 + 账号切换：老账号恢复自己的文档，新账号拿到五个空列表。
    await run("document.querySelectorAll('[data-moekoe-writable] input')[0].value = '通勤'");
    await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '重命名当前浏览的列表') node.click(); })");
    const renamed = await viewWhen(value => value.lists[1].name === '通勤');
    let account = null;
    if (scenarioName === 'lists-account') {
      await run('window.__listsProbe.switchAccount(900000002)');
      await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '刷新') node.click(); })");
      const other = await viewWhen(value => value.accountId === '900000002');
      await run('window.__listsProbe.switchAccount(900000001)');
      await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '刷新') node.click(); })");
      const back = await viewWhen(value => value.accountId === '900000001');
      account = {
        other: { accountId: other.accountId, counts: other.lists.map(list => list.count), current: other.current, browsing: other.browsing },
        back: { accountId: back.accountId, counts: back.lists.map(list => list.count), name: back.lists[1].name }
      };
    }
    // 空闲让 Worker 被回收：实例令牌变化但持久化列表原样回来。
    let idle = null;
    if (scenarioName === 'writable-lifecycle') {
      const probeNow = async () => {
        await run(`${panel}.dataset.probe = ''`);
        await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '刷新') node.click(); })");
        return waitFor(panelProbe);
      };
      const before = await probeNow();
      await delay(45000);
      const after = await probeNow();
      idle = { before, after, seconds: 45 };
    }
    // 重载前换掉宿主队列：若插件重复导入，列表 1 会变成三首；不重复则只有首次导入的那两首。
    // 顺便记下重载前的当前列表/浏览列表/列表名/各列表记录：新页面必须把这些一起恢复回来（#6 验收 2）。
    // 读实时视图而不是挂载那一刻的 ready 快照，否则拿到的是重命名之前的旧名字。
    const beforeReload = await viewWhen(value => Array.isArray(value.lists) && value.lists.length === 5);
    const startedBeforeReload = started.length;
    await run(`localStorage.setItem('MusicQueue', JSON.stringify({ queue: [
      { id: 1, hash: 'A', name: 'A', author: 'fixture', timeLength: 1200 },
      { id: 2, hash: 'B', name: 'B', author: 'fixture', timeLength: 1200 },
      { id: 3, hash: 'C', name: 'C', author: 'fixture', timeLength: 1200 }
    ] })); sessionStorage.setItem('moekoe-fixture-reloaded', 'yes'); true`);
    await win.loadURL(`http://127.0.0.1:${port}/fixture/?playback=1`);
    await waitFor(() => run("document.querySelectorAll('[data-moekoe-writable]').length === 1 && Boolean(document.querySelector('[data-moekoe-writable]')?.dataset.ready)"));
    const afterReload = await waitFor(panelReady);
    // 刷新一次取实时视图：dataset.ready 只有挂载时的 open() 结果，没有当前/浏览列表。
    await run("document.querySelectorAll('[data-moekoe-writable] button').forEach(function (node) { if (node.textContent === '刷新') node.click(); })");
    const afterReloadView = await viewWhen(value => Array.isArray(value.lists) && value.lists.length === 5);
    process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({
      lists: {
        scenario: scenarioName,
        ready,
        pageRuntime,
        forgery: {
          queueBefore: queueBeforeForgery,
          append: { ok: forgedAppend.ok, error: forgedAppend.error, queue: forgedAppend.queue?.length },
          malformedAnswered: forgedMalformedAnswered,
          queueAfter: queueAfterForgery
        },
        // 每段都给出动作前后的真实媒体启动次数：这样「导入/浏览有没有起播」是可判定的，
        // 而不是靠包装函数的返回值或队列数组顺序去猜。
        open: { started: startedAfterOpen, current: currentAfterOpen, playing: playingAfterOpen },
        browse: { browsing: browsed.browsing, current: browsed.current, effect: browsed.effect, save: browsed.save, startedBefore: startedBeforeBrowse, startedAfter: startedAfterBrowse, playing: playingAfterBrowse },
        emptyHint: { effect: emptyHint.effect, startedBefore: startedBeforeEmptyHint, startedAfter: startedAfterEmptyHint },
        browsedSongs,
        choose: { target: chooseTarget, effect: chosen.effect, current: chosen.current, started: startedAfterChoose, hostCurrent: currentAfterChoose },
        afterNative: { played: nativeTarget, record: afterNative.lists[0].record, browsing: afterNative.browsing, current: afterNative.current },
        renamed: { name: renamed.lists[1].name, browsing: renamed.browsing, save: renamed.save },
        account,
        idle,
        afterReload,
        // 新页面里当前列表、浏览列表、五个列表名和各列表记录必须与重载前一致；插件自己不许因为重载而开播。
        reload: {
          before: { current: beforeReload.current, browsing: beforeReload.browsing, names: beforeReload.lists.map(list => list.name), records: beforeReload.lists.map(list => list.record) },
          after: { current: afterReloadView.current, browsing: afterReloadView.browsing, names: afterReloadView.lists.map(list => list.name), records: afterReloadView.lists.map(list => list.record) },
          startedBefore: startedBeforeReload, startedAfter: started.length
        },
        panelsAfterReload: await run("document.querySelectorAll('[data-moekoe-writable]').length")
      },
      blockedRequests,
      runtime: { electron: process.versions.electron, appPath: app.getAppPath(), userData: app.getPath('userData'), loadedName: loaded.name }
    }) + '\n');
    win.destroy(); app.quit(); return;
  }
  if (process.env.MOEKOE_TEST_SCENARIO === 'file-original') {
    await waitFor(() => run("Boolean(document.querySelector('#app')?.__vue_app__ && window.__prototypeSandbox?.synthetic)"));
    await delay(500);
    const injected = await run("Boolean(document.querySelector('[data-moekoe-mv3-diagnostic]'))");
    process.stdout.write('MOEKOE_RESULT ' + JSON.stringify({ file: { productionRoot: true, originalManifestInjected: injected } }) + '\n');
    win.destroy(); app.quit(); return;
  }
  await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
  if (process.env.MOEKOE_TEST_SCENARIO === 'reload') {
    await win.loadURL(`http://127.0.0.1:${port}/fixture/`);
    await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
  }
  if (process.env.MOEKOE_TEST_SCENARIO === 'attack') await run(`window.addEventListener('message', event => {
    if (event.data?.channel === 'moekoe-diagnostic-request') window.postMessage({ channel: 'moekoe-diagnostic-response', id: event.data.id, result: { ok: true, accountId: '999', sources: { online: 0, local: 0, cloud: 0 }, automaticArbitration: false, token: 'forbidden' } }, location.origin);
  }, { once: true })`);
  if (process.env.MOEKOE_TEST_SCENARIO === 'mismatch') await run("document.querySelector('script[type=module][src]').removeAttribute('src')");
  let invalidMessageAccepted;
  if (['file-narrow', 'asar-file'].includes(process.env.MOEKOE_TEST_SCENARIO)) invalidMessageAccepted = await run(`new Promise(resolve => {
    const id = '00000000-0000-4000-8000-000000000000';
    const receive = event => { if (event.data?.channel === 'moekoe-diagnostic-response' && event.data.id === id) { window.removeEventListener('message', receive); resolve(true); } };
    window.addEventListener('message', receive);
    window.postMessage({ channel: 'moekoe-diagnostic-request', id, action: 'write' }, '*');
    window.postMessage({ channel: 'moekoe-diagnostic-request', id, action: 'diagnose', extra: 'forbidden' }, '*');
    setTimeout(() => { window.removeEventListener('message', receive); resolve(false); }, 200);
  })`);
  await run(process.env.MOEKOE_TEST_SCENARIO === 'double'
    ? "{ const button = document.querySelector('[data-moekoe-mv3-diagnostic] button'); button.click(); button.click(); }"
    : "document.querySelector('[data-moekoe-mv3-diagnostic] button').click()");
  let result = await waitFor(() => run("(() => { try { return JSON.parse(document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent); } catch { return null; } })()"));
  if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-append') result.ordinary = await run(`(async () => {
    if (!window.__prototypeSandbox?.synthetic || location.pathname !== '/fixture/') throw new Error('Synthetic fixture required');
    const m = await import('/adapter.mjs');
    const bytes = url => new Promise((resolve, reject) => { const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer'; x.onload = () => x.status === 200 ? resolve(x.response) : reject(new Error('fixture script')); x.onerror = reject; x.send(); });
    const host = m.connectHost(document, await m.verifyBuild(document, bytes));
    try {
      const key = song => { const item = m.describeSong(song); return item.source + ':' + item.id; };
      const before = host.rawQueue().map(key);
      const accountBefore = host.account().id;
      const playingBefore = m.unref(host.player.playing);
      const currentBefore = m.unref(host.player.currentSong)?.hash || '';
      const modeBefore = localStorage.getItem('player_playback_mode');
      const requestsBefore = window.__prototypeSandbox.requests.length;
      host.queue.setQueue([...host.rawQueue(), { id: 4, hash: 'FIXTURE_ADDED', name: 'fixture D' }]);
      await new Promise(resolve => setTimeout(resolve, 40));
      return { before, after: host.rawQueue().map(key), accountBefore, accountAfter: host.account().id,
        playingBefore, playingAfter: m.unref(host.player.playing), currentBefore, currentAfter: m.unref(host.player.currentSong)?.hash || '',
        modeBefore, modeAfter: localStorage.getItem('player_playback_mode'), preparationRequests: window.__prototypeSandbox.requests.slice(requestsBefore).filter(x => ['/privilege/lite', '/song/url'].includes(x)).length };
    } finally { host.dispose(); }
  })()`);
  if (['file-adapted', 'file-narrow'].includes(process.env.MOEKOE_TEST_SCENARIO)) {
    result.file = { protocol: await run('location.protocol'), productionRoot: await run("Boolean(document.querySelector('#app')?.__vue_app__ && window.__prototypeSandbox?.synthetic)"), diagnosticRoundTrip: result.ok === true,
      matchedTargetPath: await run("location.pathname.endsWith('/resources/app.asar/dist/index.html')"),
      invalidMessageAccepted,
      probe: await run("({ pageOrigin: location.origin, scriptOrigin: new URL(document.querySelector('script[type=module][src]').src).origin, crypto: Boolean(crypto.subtle), failure: window.__fixtureFileDiagnosticFailure || '' })") };
  }
  if (process.env.MOEKOE_TEST_SCENARIO === 'asar-file') {
    result.file = { actualAsarUrl: await run("location.protocol === 'file:' && location.pathname.endsWith('/resources/app.asar/dist/index.html')"), productionRoot: await run("Boolean(document.querySelector('#app')?.__vue_app__ && window.__prototypeSandbox?.synthetic)"), diagnosticRoundTrip: result.ok === true, invalidMessageAccepted };
    await win.loadURL(pathToFileURL(path.join(fileFixture, 'index.html')).href);
    await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
    result.file.controlsAfterReload = await run("document.querySelectorAll('[data-moekoe-mv3-diagnostic]').length");
    await run("document.querySelector('[data-moekoe-mv3-diagnostic] button').click()");
    const reloaded = await waitFor(() => run("(() => { try { return JSON.parse(document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent); } catch { return null; } })()"));
    result.file.reloadRoundTrip = reloaded.ok === true;
  }
  if (process.env.MOEKOE_TEST_SCENARIO === 'asar-mismatch') {
    result.file = { actualAsarUrl: await run("location.protocol === 'file:' && location.pathname.endsWith('/resources/app.asar/dist/index.html')"), fingerprintRejected: await run("String(window.__fixtureFileDiagnosticFailure || '').includes('指纹不匹配')") };
  }
  if (process.env.MOEKOE_TEST_SCENARIO === 'asar-extension-lifecycle') {
    await run("{ const box = document.querySelector('[data-moekoe-mv3-diagnostic]'); delete box.dataset.fixtureWaiting; box.querySelector('button').click(); }");
    await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]')?.dataset.fixtureWaiting === 'yes'"));
    const pendingBeforeRemoval = true;
    fixture.extensions.removeExtension(loaded.id);
    const removed = !manager.getLoadedExtensions().some(item => item.id === loaded.id);
    await win.loadURL(pathToFileURL(path.join(fileFixture, 'index.html')).href);
    await waitFor(() => run("Boolean(document.querySelector('#app')?.__vue_app__)"));
    await delay(1500);
    const controlAfterRemoval = await run("Boolean(document.querySelector('[data-moekoe-mv3-diagnostic]'))");
    const bridgeAfterRemoval = await run('Boolean(window.__moekoeDiagnosticBridge)');
    await manager.loadChromeExtensions();
    const reloaded = manager.getLoadedExtensions().some(item => item.name === loaded.name);
    await win.loadURL(pathToFileURL(path.join(fileFixture, 'index.html')).href);
    await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
    await delay(300);
    const controlsAfterReload = await run("document.querySelectorAll('[data-moekoe-mv3-diagnostic]').length");
    const outputBeforeClick = await run("document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent");
    await run("document.querySelector('[data-moekoe-mv3-diagnostic] button').click()");
    const again = await waitFor(() => run("(() => { try { return JSON.parse(document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent); } catch { return null; } })()"));
    result.extensionLifecycle = { pendingBeforeRemoval, removed, controlAfterRemoval, bridgeAfterRemoval, reloaded, controlsAfterReload, outputBeforeClick, roundTripAfterReload: again.ok === true };
  }
  if (process.env.MOEKOE_TEST_SCENARIO === 'file-narrow') {
    const sibling = path.join(fileFixture, 'unrelated.html');
    fs.writeFileSync(sibling, '<!doctype html><title>unrelated fixture</title>');
    await win.loadURL(pathToFileURL(sibling).href);
    await delay(300);
    result.file.unmatchedInjected = await run("Boolean(document.querySelector('[data-moekoe-mv3-diagnostic]'))");
    await win.loadURL(pathToFileURL(path.join(fileFixture, 'index.html')).href);
    await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
    result.file.controlsAfterReload = await run("document.querySelectorAll('[data-moekoe-mv3-diagnostic]').length");
    await run("document.querySelector('[data-moekoe-mv3-diagnostic] button').click()");
    const reloaded = await waitFor(() => run("(() => { try { return JSON.parse(document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent); } catch { return null; } })()"));
    result.file.reloadRoundTrip = reloaded.ok === true;
    const pinnedScript = path.join(fileFixture, 'assets', 'index-8oha73DT.js');
    const originalScript = fs.readFileSync(pinnedScript);
    try {
      fs.appendFileSync(pinnedScript, '\n/* synthetic fingerprint mismatch */\n');
      await run("document.querySelector('[data-moekoe-mv3-diagnostic] button').click()");
      const badHash = await waitFor(() => run("(() => { try { const r = JSON.parse(document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent); return r.ok === false ? r : null; } catch { return null; } })()"));
      result.file.fingerprintRejected = badHash.error === 'build, structure or account unavailable' && (await run("window.__fixtureFileDiagnosticFailure")).includes('指纹不匹配');
    } finally { fs.writeFileSync(pinnedScript, originalScript); }
    await run("document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent = ''");
    await run("document.querySelector('script[type=module][src]').removeAttribute('src'); document.querySelector('[data-moekoe-mv3-diagnostic] button').click()");
    const rejected = await waitFor(() => run("(() => { try { const r = JSON.parse(document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent); return r.ok === false ? r : null; } catch { return null; } })()"));
    result.file.mismatchRejected = rejected.error === 'build, structure or account unavailable';
  }
  if (['file-reload', 'file-clear'].includes(process.env.MOEKOE_TEST_SCENARIO)) {
    const firstAccount = result.accountId;
    const fileSession = `(async () => {
      const m = await import('./adapter.mjs');
      const bytes = url => new Promise((resolve, reject) => { const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer'; x.onload = () => (x.status === 0 || x.status === 200) ? resolve(x.response) : reject(new Error('fixture script')); x.onerror = reject; x.send(); });
      const host = m.connectHost(document, await m.verifyBuild(document, bytes));
      window.__fileSession = { addPending() { host.player.addToNext('OLD_B', 'old B', '', 'fixture', 1200); }, setTarget() { host.queue.setQueue([{ hash: 'TARGET_D', name: 'D' }]); }, clear() { host.queue.clearQueue(); }, queue() { return host.rawQueue().map(s => s.hash); }, dispose() { host.dispose(); } };
    })()`;
    await run(fileSession);
    await run('window.__fileSession.addPending()');
    const pendingSeeded = await run("window.__fileSession.queue().includes('OLD_B')");
    const clear = process.env.MOEKOE_TEST_SCENARIO === 'file-clear';
    await run(clear ? 'window.__fileSession.clear()' : 'window.__fileSession.setTarget()');
    await waitFor(() => run(clear ? "JSON.parse(localStorage.getItem('MusicQueue')).queue.length === 0" : "JSON.parse(localStorage.getItem('MusicQueue')).queue.map(s => s.hash).join(',') === 'TARGET_D'"));
    await run("window.__fileSession.dispose(); sessionStorage.setItem('moekoe-fixture-reloaded', 'yes'); localStorage.removeItem('current_song'); true");
    await win.loadURL(pathToFileURL(path.join(fileFixture, 'index.html')).href);
    await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
    await run("document.querySelector('[data-moekoe-mv3-diagnostic] button').click()");
    result = await waitFor(() => run("(() => { try { return JSON.parse(document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent); } catch { return null; } })()"));
    await run(fileSession);
    const queueAfter = await run('window.__fileSession.queue()');
    let nextPreparedHashes;
    if (!clear) {
      await run("document.querySelector('button[title=下一首]').click()");
      await waitFor(() => run('window.__prototypeSandbox.fixturePreparedHashes.length > 0'));
      await delay(100);
      nextPreparedHashes = await run('[...new Set(window.__prototypeSandbox.fixturePreparedHashes)]');
    }
    await run('window.__fileSession.dispose()');
    result.file = { protocol: await run('location.protocol'), queueAfter, firstAccount, pendingSeeded, nextPreparedHashes, controlsAfter: await run("document.querySelectorAll('[data-moekoe-mv3-diagnostic]').length") };
  }
  if (nativePlayback) {
    const setupTrial = `(async () => {
      if (!window.__prototypeSandbox?.synthetic || new URLSearchParams(location.search).get('playback') !== '1') throw new Error('Synthetic playback fixture required');
      const m = await import('/adapter.mjs');
      const bytes = url => new Promise((resolve, reject) => { const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer'; x.onload = () => x.status === 200 ? resolve(x.response) : reject(new Error('script')); x.onerror = reject; x.send(); });
      const proof = await m.verifyBuild(document, bytes);
      let host = m.connectHost(document, proof);
      const oldPlayer = host.player;
      const lists = m.accountLists(host), lease = lists.lease();
      let stopProjection = null;
      if (typeof host.player.addToNext !== 'function' || typeof host.queue.setQueue !== 'function') throw new Error('Native candidate unavailable');
      let savedD;
      window.__nativeTrial = {
        async start() { await host.player.addSongToQueue('A', 'A', '', 'fixture'); },
        async startLocal() {
          const data = await new Promise((resolve, reject) => { const x = new XMLHttpRequest(); x.open('GET', '/fixture-tone.wav?track=A'); x.responseType = 'arraybuffer'; x.onload = () => x.status === 200 ? resolve(x.response) : reject(new Error('fixture audio')); x.onerror = reject; x.send(); });
          await host.player.addLocalMusicToQueue({ hash: 'local_FIXTURE', name: 'local fixture', author: 'fixture', file: new File([data], 'fixture.wav', { type: 'audio/wav' }), isLocal: true, timeLength: 1200 });
        },
        async startCloud() { await host.player.addCloudMusicToQueue('CLOUD_X', 'cloud fixture', 'fixture', 1200, ''); },
        async startCloudSameHash() { await host.player.addCloudMusicToQueue('A', 'cloud fixture A', 'fixture', 1200, ''); },
        startPendingB() { void host.player.addSongToQueue('B', 'B', '', 'fixture'); },
        async clearSetup() {
          const online = hash => m.describeSong({ hash, name: hash, cacheKey: hash });
          lists.add(2, online('A'), lease); lists.add(2, online('D'), lease); lists.note(2, online('D'), lease);
          lists.add(3, online('A'), lease); lists.note(3, online('A'), lease);
          const other = lists.requestClear(3, lease);
          lists.confirmClear(other.token, lease);
          const request = lists.requestClear(2, lease);
          return {
            otherClear: { itemsAfter: lists.items(3).length, recordAfter: lists.recordOf(3) },
            request,
            currentListBefore: lists.items(2).map(song => song.hash),
            recordBefore: lists.recordOf(2)?.hash ?? null
          };
        },
        async deferPlayB() {
          const intent = lists.beginPlay(2, lease);
          window.__deferred = { state: 'pending', token: intent.token };
          window.__deferred.ready = new Promise(resolve => { window.__deferred.release = resolve; });
          void (async () => {
            await window.__deferred.ready;
            try {
              lists.commitPlay(intent.token, lease);
              window.__deferred.state = 'committed';
              await host.player.addSongToQueue('B', 'B', '', 'fixture');
              window.__deferred.state = 'played';
            } catch (error) { window.__deferred.state = 'rejected'; window.__deferred.error = error.message; }
          })();
          return { token: intent.token, state: window.__deferred.state };
        },
        releaseDeferredPlay() { window.__deferred.release(); return true; },
        deferredState() { return { state: window.__deferred.state, error: window.__deferred.error ?? null }; },
        async finishClear(token) {
          host.player.pause();
          host.queue.clearQueue();
          const confirmed = lists.confirmClear(token, lease);
          return { confirmed, items: lists.items(2).map(song => song.hash), record: lists.recordOf(2)?.hash ?? null };
        },
        async restorePlan() {
          const online = hash => m.describeSong({ hash, name: hash, cacheKey: hash });
          lists.add(2, online('A'), lease); lists.add(2, online('D'), lease); lists.note(2, online('D'), lease);
          const empty = lists.restore(3);
          const recorded = lists.restore(2);
          lists.add(4, online('A'), lease);
          const firstOnly = lists.restore(4);
          return { empty, recorded: { kind: recorded.kind, hash: recorded.item.hash }, firstOnly: { kind: firstOnly.kind, hash: firstOnly.item.hash } };
        },
        async playRestored(hash) { await host.player.addSongToQueue(hash, hash, '', 'fixture'); },
        notePlaying(index = 2) {
          const song = m.unref(host.player.currentSong);
          lists.note(index, song, lease);
          const record = lists.recordOf(index);
          return { hash: record?.hash ?? null };
        },
        listLength(index = 2) { return lists.items(index).length; },
        listHashes(index = 2) { return lists.items(index).map(song => song.hash); },
        dropRecorded(index = 2) {
          const record = lists.recordOf(index);
          const target = lists.items(index).find(song => m.describeSong(song).id === m.describeSong(record).id);
          const outcome = lists.remove(index, target, lease);
          return { removed: outcome.removed, recordAfter: outcome.record, length: lists.items(index).length };
        },
        seedFallbackLists() {
          host.queue.setQueue([{ id: 1, hash: 'A', name: 'A' }, { id: 2, hash: 'D', name: 'D' }, { id: 3, hash: 'C', name: 'C' }]);
          const online = hash => ({ hash, name: hash, cacheKey: hash });
          for (const [index, hashes, record] of [[2, ['A', 'D', 'C'], 'D'], [4, ['A', 'D'], 'D']]) {
            for (const hash of hashes) lists.add(index, online(hash), lease);
            lists.note(index, online(record), lease);
          }
          return { two: this.listHashes(2), four: this.listHashes(4) };
        },
        seedAdvanceQueue() {
          host.queue.setQueue([{ id: 1, hash: 'D', name: 'D' }, { id: 2, hash: 'C', name: 'C' }]);
          lists.add(2, { hash: 'D', name: 'D', cacheKey: 'D' }, lease);
          lists.add(2, { hash: 'C', name: 'C', cacheKey: 'C' }, lease);
          lists.note(2, { hash: 'D', name: 'D', cacheKey: 'D' }, lease);
          return { queue: host.rawQueue().map(song => song.hash), record: lists.recordOf(2)?.hash ?? null };
        },
        async selectD() { await host.player.addSongToQueue('D', 'D', '', 'fixture'); },
        async playAllD() { await host.player.addPlaylistToQueue([{ hash: 'D', name: 'D', author: 'fixture', timelen: 1200 }], false); },
        async switchD() { host.queue.setQueue([host.rawQueue().find(song => song.hash === 'D')]); await host.player.addSongToQueue('D', 'D', '', 'fixture'); },
        add() { host.player.addToNext('B', 'B', '', 'fixture', 1200); host.player.addToNext('C', 'C', '', 'fixture', 1200); },
        addB() { host.player.addToNext('B', 'B', '', 'fixture', 1200); },
        clear() { savedD = host.rawQueue().find(song => song.hash === 'D'); host.queue.clearQueue(); },
        rebuild() { host.queue.setQueue([savedD]); },
        order() { return host.rawQueue().map(song => song.hash); },
        queueIdentity() { return host.rawQueue().map(song => { const x = m.describeSong(song); return x.source + ':' + x.id; }); },
        seedCollisionQueue() { host.queue.setQueue([{ id: 1, hash: 'A', name: 'online A' }, { id: 2, hash: 'A', name: 'cloud A', isCloud: true }, { id: 3, hash: 'D', name: 'online D' }]); },
        seedRandomQueue() { host.queue.setQueue([{ id: 1, hash: 'A', name: 'A' }, { id: 2, hash: 'C', name: 'C' }, { id: 3, hash: 'D', name: 'D' }]); },
        rotateRandomQueue() { const q = host.rawQueue(); host.queue.setQueue([q[2], q[0], q[1]]); },
        rotateCollision() { const q = host.rawQueue(); host.queue.setQueue([q[1], q[2], q[0]]); },
        installSequentialProjection() {
          const ref = host.player.currentSong, logical = host.rawQueue(), lease = host.account();
          const descriptor = ref && Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ref), 'value');
          if (!ref?.__v_isRef || Object.hasOwn(ref, 'value') || !descriptor?.get || !descriptor?.set || !Object.isExtensible(ref)) throw new Error('Unverified current-song ref');
          const identity = song => (song?.isLocal ? 'local:' : song?.isCloud ? 'cloud:' : 'online:') + (song?.hash || '');
          const read = function () { return descriptor.get.call(this); };
          const write = function (song) {
            descriptor.set.call(this, song);
            const current = host.account();
            if (!current.id || current.id !== lease.id || current.generation !== lease.generation) return;
            const index = logical.findIndex(item => identity(item) === identity(song));
            if (index >= 0) host.queue.setQueue(localStorage.getItem('player_playback_mode') === '1' ? [...logical.slice(index), ...logical.slice(0, index)] : logical.slice(index));
          };
          Object.defineProperty(ref, 'value', { get: read, set: write, configurable: true });
          stopProjection = () => {
            const own = Object.getOwnPropertyDescriptor(ref, 'value');
            if (own?.get !== read || own?.set !== write) throw new Error('Projection ownership changed');
            delete ref.value;
            host.queue.setQueue(logical);
          };
        },
        removeProjection() { stopProjection?.(); stopProjection = null; },
        async seedMixedQueue() {
          const data = await new Promise((resolve, reject) => { const x = new XMLHttpRequest(); x.open('GET', '/fixture-tone.wav?track=A'); x.responseType = 'arraybuffer'; x.onload = () => x.status === 200 ? resolve(x.response) : reject(new Error('fixture audio')); x.onerror = reject; x.send(); });
          host.queue.setQueue([{ id: 1, hash: 'A', name: 'online A' }, { id: 2, hash: 'local_FIXTURE', name: 'local fixture', isLocal: true, file: new File([data], 'fixture.wav', { type: 'audio/wav' }), timeLength: 1200 }, { id: 3, hash: 'CLOUD_X', name: 'cloud fixture', isCloud: true, timeLength: 1200 }, { id: 4, hash: 'D', name: 'online D' }]);
        },
        appendOrdinary() { host.queue.setQueue([...host.rawQueue(), { id: 3, hash: 'FIXTURE_ADDED', name: 'fixture added' }]); },
        correct() { const q = host.rawQueue(); host.queue.setQueue(['A', 'B', 'C', 'D'].map(hash => q.find(song => song.hash === hash))); },
        reorder() { const q = host.rawQueue(); host.queue.setQueue(['A', 'C', 'B', 'D'].map(hash => q.find(song => song.hash === hash))); },
        playing() { return m.unref(host.player.playing); },
        timeProbe() {
          const medias = window.__prototypeSandbox.mediaElements || [];
          return medias.map(element => ({ src: String(element.src).slice(-30), time: Math.round(element.currentTime * 100) / 100, paused: element.paused, duration: Math.round((element.duration || 0) * 10) / 10 }));
        },
        time() { const audio = document.querySelector('audio'); return audio ? audio.currentTime : -1; },
        pauseAndClear() { host.player.pause(); host.queue.clearQueue(); },
        current() { return m.unref(host.player.currentSong)?.hash || ''; },
        identity() { const song = m.unref(host.player.currentSong); return { hash: song?.hash || '', source: song?.isLocal ? 'local' : song?.isCloud ? 'cloud' : 'online' }; },
        account() { return host.account().id; },
        switchAccountAndTryOldWrite() {
          host.player.pause();
          host.auth.setData({ UserInfo: { userid: 900000002, nickname: 'synthetic B' } });
          try { lists.add(0, { hash: 'OLD_WRITE' }, lease); return false; } catch { return true; }
        },
        oldCurrent() { return m.unref(oldPlayer.currentSong)?.hash || ''; },
        async remount() {
          const old = host.components().find(c => c.type?.__name === 'PlayerControl');
          const parent = old?.parent;
          if (parent?.type?.__name !== 'HomeLayout' || old?.vnode?.key != null || typeof parent.proxy?.$forceUpdate !== 'function') throw new Error('Unverified remount structure');
          const oldKey = old.vnode.key;
          old.vnode.key = 'fixture-only-remount';
          parent.proxy.$forceUpdate();
          try {
            for (let i = 0; i < 100 && !old.isUnmounted; i++) await new Promise(resolve => setTimeout(resolve, 20));
            if (!old.isUnmounted) throw new Error('Player was not unmounted');
            const replacement = host.components().find(c => c.type?.__name === 'PlayerControl');
            if (!replacement || replacement === old) throw new Error('Replacement player unavailable');
            host.dispose(); host = m.connectHost(document, proof);
            return { oldUnmounted: old.isUnmounted, newInstance: replacement !== old };
          } finally { if (!old.isUnmounted) old.vnode.key = oldKey; }
        },
        dispose() { host.dispose(); }
      };
    })()`;
    await run(setupTrial);
    const started = [], observations = [], stamps = [];
    const startedAt = Date.now();
    win.webContents.on('media-started-playing', () => { const at = Date.now() - startedAt; const action = process.env.MOEKOE_TEST_SCENARIO === 'native-stale' ? 'oldCurrent' : ['ordinary-sources', 'ordinary-collision', 'ordinary-collision-next', 'ordinary-mixed-next', 'ordinary-rotation', 'ordinary-projection-sequence', 'ordinary-projection-loop', 'ordinary-projection-previous'].includes(process.env.MOEKOE_TEST_SCENARIO) ? 'identity' : 'current'; observations.push(run(`window.__nativeTrial.${action}()`).then(value => { started.push(value); stamps.push({ at, value: typeof value === 'object' ? value.hash : value }); })); });
    let volumeBefore;
    if (['native-reload', 'ordinary-account-reload', 'ordinary-account-clean'].includes(process.env.MOEKOE_TEST_SCENARIO)) {
      volumeBefore = await run("{ const slider = document.querySelector('.volume-slider input'); slider.value = '35'; slider.dispatchEvent(new Event('input', { bubbles: true })); slider.value; }");
    }
    const modeBefore = await run("localStorage.getItem('player_playback_mode')");
    const accountBefore = await run('window.__nativeTrial.account()');
    if (['ordinary-collision-next', 'ordinary-rotation', 'ordinary-projection-sequence', 'ordinary-projection-loop', 'ordinary-projection-previous'].includes(process.env.MOEKOE_TEST_SCENARIO)) await run('window.__nativeTrial.seedCollisionQueue()');
    if (['ordinary-random-reorder', 'ordinary-random-reset'].includes(process.env.MOEKOE_TEST_SCENARIO)) await run('window.__nativeTrial.seedRandomQueue()');
    if (['ordinary-projection-sequence', 'ordinary-projection-loop', 'ordinary-projection-previous'].includes(process.env.MOEKOE_TEST_SCENARIO)) await run('window.__nativeTrial.installSequentialProjection()');
    if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-mixed-next') await run('window.__nativeTrial.seedMixedQueue()');
    await run('window.__nativeTrial.start()');
    await waitFor(() => ['ordinary-sources', 'ordinary-collision', 'ordinary-collision-next', 'ordinary-mixed-next', 'ordinary-rotation', 'ordinary-projection-sequence', 'ordinary-projection-loop', 'ordinary-projection-previous'].includes(process.env.MOEKOE_TEST_SCENARIO) ? started.some(value => value.hash === 'A') : started.includes('A'));
    if (process.env.MOEKOE_TEST_SCENARIO === 'native-entry') {
      const surface = await run(`(() => {
        const pick = fn => { try { return fn(); } catch (error) { return 'ERR:' + error.message; } };
        return {
          sandbox: window.__prototypeSandbox.realPreload === true,
          top: pick(() => ['electron', 'electronAPI', 'kugouapi'].filter(key => window[key] !== undefined)),
          ipc: pick(() => Object.keys(window.electron.ipcRenderer)),
          platform: pick(() => window.electron.platform),
          api: pick(() => Object.keys(window.electronAPI)),
          nativeHost: pick(() => Object.keys(window.electronAPI.nativeHost)),
          kugou: pick(() => Object.keys(window.kugouapi))
        };
      })()`);
      const nextSentAt = Date.now() - startedAt;
      win.webContents.send('play-next-track');
      await waitFor(() => started.includes('D'));
      const nextConfirmedAt = Date.now() - startedAt;
      const afterNext = { current: await run('window.__nativeTrial.current()'), playing: await run('window.__nativeTrial.playing()'), queue: await run('window.__nativeTrial.order()') };
      const previousSentAt = Date.now() - startedAt;
      win.webContents.send('play-previous-track');
      await waitFor(() => started.filter(value => value === 'A').length >= 2);
      await Promise.all(observations);
      result.nativeEntry = { surface, started, stamps, nextSentAt, nextConfirmedAt, previousSentAt, afterNext, currentAfter: await run('window.__nativeTrial.current()'), playingAfter: await run('window.__nativeTrial.playing()'), queueAfter: await run('window.__nativeTrial.order()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')"), ipcRoutes: fixtureIpcCalls };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-select-start') {
      await delay(1400);
      const beforeProbe = await run('window.__nativeTrial.timeProbe()');
      await run('window.__nativeTrial.selectD()');
      await waitFor(() => started.includes('D'));
      const startProbe = await run('window.__nativeTrial.timeProbe()');
      await delay(700);
      const laterProbe = await run('window.__nativeTrial.timeProbe()');
      await Promise.all(observations);
      result.ordinary = { started, beforeProbe, startProbe, laterProbe, playingAfter: await run('window.__nativeTrial.playing()'), currentAfter: await run('window.__nativeTrial.current()'), queueAfter: await run('window.__nativeTrial.order()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (['ordinary-restore', 'ordinary-restore-random', 'ordinary-restore-list', 'ordinary-restore-single'].includes(scenario0)) {
      const startsBefore = started.length;
      const plan = await run('window.__nativeTrial.restorePlan()');
      const startsAfterEmpty = started.length;
      await run(`window.__nativeTrial.playRestored('${plan.recorded.hash}')`);
      await waitFor(() => started.includes('D'));
      const probe = await run('window.__nativeTrial.timeProbe()');
      await delay(400);
      const laterProbe = await run('window.__nativeTrial.timeProbe()');
      await Promise.all(observations);
      result.ordinary = { plan, startsBefore, startsAfterEmpty, started, probe, laterProbe, playingAfter: await run('window.__nativeTrial.playing()'), currentAfter: await run('window.__nativeTrial.current()'), queueAfter: await run('window.__nativeTrial.order()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (scenario0 === 'ordinary-record-advance') {
      // The recorded song is the plugin's own memory. Once playback really advances, the record
      // must follow the song that actually started, not the index it used to sit at.
      const seeded = await run('window.__nativeTrial.seedAdvanceQueue()');
      await run("window.__nativeTrial.playRestored('D')");
      await waitFor(() => started.includes('D'));
      const recordWhenD = await run('window.__nativeTrial.notePlaying()');
      await waitFor(() => started.includes('C'));
      const recordAfterAdvance = await run('window.__nativeTrial.notePlaying()');
      await Promise.all(observations);
      result.ordinary = { seeded, recordWhenD, recordAfterAdvance, started, queueAfter: await run('window.__nativeTrial.order()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (scenario0 === 'ordinary-record-removal') {
      // Removing the recorded song falls back to the following song, else the previous one, and the
      // fallback song can really be started from its beginning.
      const seeded = await run('window.__nativeTrial.seedFallbackLists()');
      const droppedTwo = await run('window.__nativeTrial.dropRecorded(2)');
      const droppedFour = await run('window.__nativeTrial.dropRecorded(4)');
      await run(`window.__nativeTrial.playRestored('${droppedTwo.recordAfter}')`);
      await waitFor(() => started.includes(droppedTwo.recordAfter));
      const probe = await run('window.__nativeTrial.timeProbe()');
      await run(`window.__nativeTrial.playRestored('${droppedFour.recordAfter}')`);
      await waitFor(() => started.filter(value => value === droppedFour.recordAfter).length >= 2);
      await Promise.all(observations);
      result.ordinary = { seeded, droppedTwo, droppedFour, started, probe, remainingTwo: await run('window.__nativeTrial.listHashes(2)'), remainingFour: await run('window.__nativeTrial.listHashes(4)'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-single-loop') {
      await run('window.__nativeTrial.appendOrdinary()');
      await delay(2800);
      await Promise.all(observations);
      result.ordinary = { started, modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')"), currentAfter: await run('window.__nativeTrial.current()'), playingAfter: await run('window.__nativeTrial.playing()'), queueAfter: await run('window.__nativeTrial.order()') };
    } else if (['ordinary-account-reload', 'ordinary-account-clean'].includes(process.env.MOEKOE_TEST_SCENARIO)) {
      const listenersBefore = await run("window.__prototypeSandbox.ipcListenerCount('play-next-track')");
      await run("localStorage.setItem('fixture-account-900000001', 'A_LIST'); window.__prototypeSandbox.holdSongHash = 'B'; window.__prototypeSandbox.externalHold = true; window.__nativeTrial.startPendingB(); true");
      const statusUrl = `http://127.0.0.1:${port}/fixture-hold-status`;
      await waitFor(async () => (await (await fetch(statusUrl)).json()).held === 1);
      await run('window.__nativeTrial.switchAccountAndTryOldWrite()');
      await waitFor(() => run("JSON.parse(localStorage.getItem('MoeData')).UserInfo?.userid === 900000002"));
      let oldCurrentBackup, oldCurrentBytes;
      if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-account-clean') {
        oldCurrentBytes = await run("localStorage.getItem('current_song')");
        oldCurrentBackup = JSON.parse(oldCurrentBytes || 'null')?.hash || '';
        if (oldCurrentBackup !== 'A') throw new Error('Unexpected synthetic current-song backup');
        await run('window.__nativeTrial.pauseAndClear()');
        await waitFor(() => run("JSON.parse(localStorage.getItem('MusicQueue')).queue.length === 0"));
        await run(`if (!window.__prototypeSandbox?.synthetic || JSON.parse(localStorage.getItem('MoeData')).UserInfo?.userid !== 900000002 || localStorage.getItem('current_song') !== ${JSON.stringify(oldCurrentBytes)}) throw new Error('Synthetic cleanup ownership changed'); localStorage.removeItem('current_song'); true`);
      }
      await run("sessionStorage.setItem('moekoe-fixture-reloaded', 'yes'); true");
      await win.loadURL(`http://127.0.0.1:${port}/fixture/?playback=1&account_reload=1`);
      await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
      await run(setupTrial);
      const release = await (await fetch(`http://127.0.0.1:${port}/fixture-release`)).json();
      await delay(600);
      await Promise.all(observations);
      result.ordinary = { started, release, modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')"), volumeBefore, volumeAfter: await run("document.querySelector('.volume-slider input').value"), accountAfter: await run('window.__nativeTrial.account()'), playingAfter: await run('window.__nativeTrial.playing()'), currentAfter: await run('window.__nativeTrial.current()'), queueAfter: await run('window.__nativeTrial.order()'), listenersBefore, listenersAfter: await run("window.__prototypeSandbox.ipcListenerCount('play-next-track')"), controlsAfter: await run("document.querySelectorAll('[data-moekoe-mv3-diagnostic]').length"), oldFixtureList: await run("localStorage.getItem('fixture-account-900000001')"), oldCurrentBackup, currentStoredAfter: await run("localStorage.getItem('current_song')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-account-stale') {
      await run("window.__prototypeSandbox.holdSongHash = 'B'; window.__nativeTrial.startPendingB(); true");
      await waitFor(() => run('window.__prototypeSandbox.songRequestHeld === true'));
      const oldWriteRejected = await run('window.__nativeTrial.switchAccountAndTryOldWrite()');
      await run('window.__prototypeSandbox.releaseHeldSong(); true');
      await waitFor(() => started.includes('B'));
      await Promise.all(observations);
      result.ordinary = { started, oldWriteRejected, accountAfter: await run('window.__nativeTrial.account()'), currentAfter: await run('window.__nativeTrial.current()') };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-confirm-clear') {
      const setup = await run('window.__nativeTrial.clearSetup()');
      const afterOtherClear = { current: await run('window.__nativeTrial.current()'), playing: await run('window.__nativeTrial.playing()'), queue: await run('window.__nativeTrial.order()'), starts: started.length };
      const deferred = await run('window.__nativeTrial.deferPlayB()');
      const cleared = await run(`window.__nativeTrial.finishClear(${JSON.stringify(setup.request.token)})`);
      await run('window.__nativeTrial.releaseDeferredPlay()');
      await delay(900);
      const deferredAfter = await run('window.__nativeTrial.deferredState()');
      await Promise.all(observations);
      result.ordinary = { setup, afterOtherClear, deferred, cleared, deferredAfter, started, queueAfter: await run('window.__nativeTrial.order()'), playingAfter: await run('window.__nativeTrial.playing()'), currentAfter: await run('window.__nativeTrial.current()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-clear-host-pending') {
      // Reproduces the host's own semantics: a play request already inside the host is not
      // retracted by clearQueue. Recorded, not asserted as a plugin guarantee.
      await run("window.__prototypeSandbox.holdSongHash = 'B'; window.__nativeTrial.startPendingB(); true");
      await waitFor(() => run('window.__prototypeSandbox.songRequestHeld === true'));
      await run('window.__nativeTrial.pauseAndClear()');
      await run('window.__prototypeSandbox.releaseHeldSong(); true');
      await delay(900);
      await Promise.all(observations);
      result.ordinary = { started, queueAfter: await run('window.__nativeTrial.order()'), playingAfter: await run('window.__nativeTrial.playing()'), currentAfter: await run('window.__nativeTrial.current()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-clear') {
      await run('window.__nativeTrial.pauseAndClear()');
      await delay(1600);
      await Promise.all(observations);
      result.ordinary = { started, queueAfter: await run('window.__nativeTrial.order()'), playingAfter: await run('window.__nativeTrial.playing()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (['ordinary-random-reorder', 'ordinary-random-reset'].includes(process.env.MOEKOE_TEST_SCENARIO)) {
      await run("document.querySelector('button[title=下一首]').click()");
      await waitFor(() => started.length >= 2);
      await run("document.querySelector('button[title=下一首]').click()");
      await waitFor(() => started.length >= 3);
      const currentBeforeSort = await run('window.__nativeTrial.current()');
      const playingBeforeSort = await run('window.__nativeTrial.playing()');
      await run('window.__nativeTrial.rotateRandomQueue()');
      const queueAfterSort = await run('window.__nativeTrial.order()');
      const currentAfterSort = await run('window.__nativeTrial.current()');
      const playingAfterSort = await run('window.__nativeTrial.playing()');
      if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-random-reset') {
        const startedBefore = started.length;
        await run("document.querySelector('.playback-mode-option.active').click()");
        await delay(150);
        await Promise.all(observations);
        result.ordinary = { modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')"), currentBefore: currentAfterSort, currentAfter: await run('window.__nativeTrial.current()'), playingAfter: await run('window.__nativeTrial.playing()'), startedBefore, startedAfter: started.length, queueAfter: await run('window.__nativeTrial.order()') };
      } else {
        await run("document.querySelector('button[title=上一首]').click()");
        await waitFor(() => started.length >= 4);
        await Promise.all(observations);
        result.ordinary = { started, modeAfter: await run("localStorage.getItem('player_playback_mode')"), playingBeforeSort, playingAfterSort, currentBeforeSort, currentAfterSort, queueAfterSort };
      }
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-projection-previous') {
      await waitFor(() => started.some(value => value.source === 'cloud'));
      await run("document.querySelector('button[title=上一首]').click()");
      await waitFor(() => started.length >= 3);
      await Promise.all(observations);
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      await run('window.__nativeTrial.removeProjection()');
      result.ordinary = { started, modeAfter };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-projection-loop') {
      await waitFor(() => started.length >= 4);
      await Promise.all(observations);
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      await run('window.__nativeTrial.removeProjection()');
      result.ordinary = { started, modeAfter, queueRestored: await run('window.__nativeTrial.queueIdentity()') };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-projection-sequence') {
      await waitFor(() => started.some(value => value.hash === 'D'));
      await delay(1500);
      await Promise.all(observations);
      const queueDuring = await run('window.__nativeTrial.queueIdentity()');
      const persistedDuring = await run("JSON.parse(localStorage.getItem('MusicQueue')).queue.map(song => (song.isLocal ? 'local:' : song.isCloud ? 'cloud:' : 'online:') + song.hash)");
      const playingAfter = await run('window.__nativeTrial.playing()');
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      await run('window.__nativeTrial.removeProjection()');
      result.ordinary = { started, queueDuring, persistedDuring, playingAfter, modeAfter, queueRestored: await run('window.__nativeTrial.queueIdentity()') };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-rotation') {
      await waitFor(() => started.some(value => value.source === 'cloud'));
      await run('window.__nativeTrial.rotateCollision()');
      const projectedQueue = await run('window.__nativeTrial.queueIdentity()');
      await waitFor(() => started.length >= 4);
      await Promise.all(observations);
      result.ordinary = { started, projectedQueue, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-mixed-next') {
      await waitFor(() => started.length >= 4);
      await Promise.all(observations);
      result.ordinary = { started, modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-collision-next') {
      await waitFor(() => started.length >= 3);
      await Promise.all(observations);
      result.ordinary = { started, queue: await run('window.__nativeTrial.queueIdentity()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-collision') {
      await run('window.__nativeTrial.startCloudSameHash()');
      await waitFor(() => started.some(value => value.source === 'cloud'));
      await Promise.all(observations);
      result.ordinary = { started, queue: await run('window.__nativeTrial.queueIdentity()'), current: await run('window.__nativeTrial.identity()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-sources') {
      await run('window.__nativeTrial.startLocal()');
      await waitFor(() => started.some(value => value.hash === 'local_FIXTURE'));
      await run('window.__nativeTrial.startCloud()');
      await waitFor(() => started.some(value => value.hash === 'CLOUD_X'));
      await Promise.all(observations);
      result.ordinary = { started, accountBefore, accountAfter: await run('window.__nativeTrial.account()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'ordinary-playing') {
      const before = await run('window.__nativeTrial.order()');
      const currentBefore = await run('window.__nativeTrial.current()');
      const playingBefore = await run('window.__nativeTrial.playing()');
      await run('window.__nativeTrial.appendOrdinary()');
      await delay(150);
      await Promise.all(observations);
      result.ordinary = { before, after: await run('window.__nativeTrial.order()'), started, currentBefore, currentAfter: await run('window.__nativeTrial.current()'), playingBefore, playingAfter: await run('window.__nativeTrial.playing()'), modeBefore, modeAfter: await run("localStorage.getItem('player_playback_mode')") };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'native-fifo') {
      await run('window.__nativeTrial.add()');
      const nativeOrder = await run('window.__nativeTrial.order()');
      await run('window.__nativeTrial.correct()');
      const correctedOrder = await run('window.__nativeTrial.order()');
      await waitFor(() => started.length >= 4);
      await Promise.all(observations);
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      result.playback = { started, nativeOrder, correctedOrder, modeBefore, modeAfter };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'native-repeat') {
      await run('window.__nativeTrial.add(); window.__nativeTrial.addB()');
      const queue = await run('window.__nativeTrial.order()');
      const playingAfterAdd = await run('window.__nativeTrial.playing()');
      await waitFor(() => started.length >= 4);
      await Promise.all(observations);
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      result.playback = { started, queue, playingAfterAdd, modeAfter };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'native-reorder') {
      await run('window.__nativeTrial.add(); window.__nativeTrial.correct()');
      const originalOrder = await run('window.__nativeTrial.order()');
      const playingBefore = await run('window.__nativeTrial.playing()');
      await run('window.__nativeTrial.reorder()');
      const editedOrder = await run('window.__nativeTrial.order()');
      const playingAfter = await run('window.__nativeTrial.playing()');
      await waitFor(() => started.length >= 2);
      await Promise.all(observations);
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      result.playback = { started, originalOrder, editedOrder, playingBefore, playingAfter, modeAfter };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'native-clear') {
      await run('window.__nativeTrial.addB()');
      await run('window.__nativeTrial.clear()');
      const afterClear = await run('window.__nativeTrial.order()');
      await run('window.__nativeTrial.rebuild()');
      const rebuilt = await run('window.__nativeTrial.order()');
      await run("document.querySelector('button[title=下一首]').click()");
      await waitFor(() => started.length >= 2);
      await Promise.all(observations);
      const afterNext = await run('window.__nativeTrial.order()');
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      result.playback = { started, afterClear, rebuilt, afterNext, modeBefore, modeAfter };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'native-reload') {
      const listenersBefore = await run("window.__prototypeSandbox.ipcListenerCount('play-next-track')");
      await run('window.__nativeTrial.addB()');
      const pendingQueued = await run("window.__nativeTrial.order().includes('B')");
      await run("window.__prototypeSandbox.holdSongHash = 'B'; window.__prototypeSandbox.externalHold = true; window.__nativeTrial.startPendingB(); true");
      const statusUrl = `http://127.0.0.1:${port}/fixture-hold-status`;
      await waitFor(async () => (await (await fetch(statusUrl)).json()).held === 1);
      await run('window.__nativeTrial.clear(); window.__nativeTrial.rebuild()');
      await waitFor(() => run("JSON.parse(localStorage.getItem('MusicQueue')).queue.map(s => s.hash).join(',') === 'D'"));
      await run("sessionStorage.setItem('moekoe-fixture-reloaded', 'yes'); localStorage.removeItem('current_song'); true");
      const reloadStart = Date.now();
      await win.loadURL(`http://127.0.0.1:${port}/fixture/?playback=1`);
      await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
      await run(setupTrial);
      const reloadMs = Date.now() - reloadStart;
      const release = await (await fetch(`http://127.0.0.1:${port}/fixture-release`)).json();
      await delay(500);
      await run('window.__nativeTrial.selectD()');
      await waitFor(() => started.includes('D'));
      await run("document.querySelector('button[title=下一首]').click()");
      await delay(400);
      await Promise.all(observations);
      const newQueue = await run('window.__nativeTrial.order()');
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      const listenersAfter = await run("window.__prototypeSandbox.ipcListenerCount('play-next-track')");
      const controlsAfter = await run("document.querySelectorAll('[data-moekoe-mv3-diagnostic]').length");
      const volumeAfter = await run("document.querySelector('.volume-slider input').value");
      result.playback = { started, newQueue, modeBefore, modeAfter, volumeBefore, volumeAfter, controlsAfter, listenersBefore, listenersAfter, reloadMs, holdObserved: true, pendingQueued, release };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'native-stale') {
      await run("window.__prototypeSandbox.holdSongHash = 'B'; window.__nativeTrial.startPendingB(); true");
      await waitFor(() => run('window.__prototypeSandbox.songRequestHeld === true'));
      await run('window.__nativeTrial.clear(); window.__nativeTrial.rebuild()');
      const rebuild = await run('window.__nativeTrial.remount()');
      await run('window.__prototypeSandbox.releaseHeldSong(); true');
      await waitFor(() => started.includes('B'));
      await Promise.all(observations);
      const newQueue = await run('window.__nativeTrial.order()');
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      result.playback = { ...rebuild, started, newQueue, modeBefore, modeAfter };
    } else if (process.env.MOEKOE_TEST_SCENARIO === 'native-remount') {
      await run('window.__nativeTrial.addB()');
      await run("window.__fixtureListenerAlive = window.__prototypeSandbox.watchIpcListener('play-next-track'); true");
      await run('window.__nativeTrial.clear()');
      const rebuild = await run('window.__nativeTrial.remount()');
      await delay(500);
      await Promise.all(observations);
      const externalIpcListenerSurvived = await run('window.__fixtureListenerAlive()');
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      result.playback = { ...rebuild, started, externalIpcListenerSurvived, modeBefore, modeAfter };
    } else {
      await run('window.__nativeTrial.addB()');
      const action = process.env.MOEKOE_TEST_SCENARIO === 'native-play-all' ? 'playAllD' : process.env.MOEKOE_TEST_SCENARIO === 'native-switch' ? 'switchD' : 'selectD';
      await run(`window.__nativeTrial.${action}()`);
      await waitFor(() => started.includes('D'));
      await run("document.querySelector('button[title=下一首]').click()");
      await waitFor(() => started.length >= 3);
      await Promise.all(observations);
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      result.playback = { started, modeBefore, modeAfter };
    }
    await run('window.__nativeTrial.dispose()');
  }
  if (process.env.MOEKOE_TEST_SCENARIO === 'double') {
    await delay(5200);
    result.afterDouble = await run("JSON.parse(document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent)");
  }
  if (process.env.MOEKOE_TEST_SCENARIO === 'boundary') result.boundary = await run(`(async () => {
    const button = document.querySelector('button[title="下一首"]');
    if (!button) throw new Error('Native next button unavailable');
    const requests = window.__prototypeSandbox.requests;
    const before = requests.length;
    const preparations = entries => entries.filter(route => route === '/privilege/lite' || route === '/song/url');
    let interceptedClicks = 0;
    const intercept = event => { interceptedClicks++; event.preventDefault(); event.stopImmediatePropagation(); };
    button.addEventListener('click', intercept, true);
    try {
      await new Promise(resolve => setTimeout(resolve, 160));
      const afterSilent = requests.length;
      button.click();
      await new Promise(resolve => setTimeout(resolve, 160));
      const afterButton = requests.length;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }));
      await new Promise(resolve => setTimeout(resolve, 160));
      return { interceptedClicks, silent: preparations(requests.slice(before, afterSilent)), button: preparations(requests.slice(afterSilent, afterButton)), keyboard: preparations(requests.slice(afterButton)) };
    } finally { button.removeEventListener('click', intercept, true); }
  })()`);
  result.mediaAttempts = await run('window.__prototypeSandbox.mediaAttempts');
  result.blockedRequests = blockedRequests;
  result.diagnosticControls = await run("document.querySelectorAll('[data-moekoe-mv3-diagnostic]').length");
  result.runtime = { electron: process.versions.electron, appPath: app.getAppPath(), userData: app.getPath('userData'), sessionData: app.getPath('sessionData'), logs: app.getPath('logs'), loadedName: loaded.name };
  process.stdout.write('MOEKOE_RESULT ' + JSON.stringify(result) + '\n');
  win.destroy(); app.quit();
}).catch(error => { process.stderr.write(String(error.stack || error)); app.exit(1); });

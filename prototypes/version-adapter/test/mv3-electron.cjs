// Test-only generic Electron shell. Never starts the installed player.
const { app, BrowserWindow, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const profile = process.env.MOEKOE_TEST_PROFILE;
const port = process.env.MOEKOE_TEST_PORT;
const archive = process.env.MOEKOE_TEST_ASAR;
const nativePlayback = ['native-fifo', 'native-clear', 'native-select', 'native-play-all', 'native-switch'].includes(process.env.MOEKOE_TEST_SCENARIO);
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
async function waitFor(fn) {
  const until = Date.now() + 20000;
  while (Date.now() < until) { try { const value = await fn(); if (value) return value; } catch {} await delay(100); }
  throw new Error('Timed out waiting for diagnostic session');
}
app.whenReady().then(async () => {
  const fixture = session.defaultSession;
  let blockedRequests = 0;
  fixture.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url);
    const allowed = url.protocol === 'chrome-extension:' || url.protocol === 'devtools:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port === port);
    if (!allowed) blockedRequests++;
    callback({ cancel: !allowed });
  });
  const manager = await import(pathToFileURL(path.join(archive, 'electron', 'extensions', 'extensionManager.js')).href);
  if (path.resolve(manager.getExtensionsDirectory()) !== path.resolve(profile, 'extensions')) throw new Error('Manager directory escaped isolated profile');
  await manager.loadChromeExtensions();
  const loaded = manager.getLoadedExtensions().find(item => item.name === 'MoeKoe isolated diagnostic prototype');
  if (!loaded) throw new Error('Manager did not load diagnostic extension');
  const win = new BrowserWindow({ show: false, webPreferences: { session: fixture, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  if (nativePlayback) win.webContents.setAudioMuted(true);
  const search = nativePlayback ? '?playback=1' : '';
  await win.loadURL(`http://127.0.0.1:${port}/fixture/${search}`);
  const run = code => win.webContents.executeJavaScript(code);
  await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
  if (process.env.MOEKOE_TEST_SCENARIO === 'reload') {
    await win.loadURL(`http://127.0.0.1:${port}/fixture/`);
    await waitFor(() => run("document.querySelector('[data-moekoe-mv3-diagnostic]') !== null"));
  }
  if (process.env.MOEKOE_TEST_SCENARIO === 'attack') await run(`window.addEventListener('message', event => {
    if (event.data?.channel === 'moekoe-diagnostic-request') window.postMessage({ channel: 'moekoe-diagnostic-response', id: event.data.id, result: { ok: true, accountId: '999', sources: { online: 0, local: 0, cloud: 0 }, automaticArbitration: false, token: 'forbidden' } }, location.origin);
  }, { once: true })`);
  if (process.env.MOEKOE_TEST_SCENARIO === 'mismatch') await run("document.querySelector('script[type=module][src]').removeAttribute('src')");
  await run(process.env.MOEKOE_TEST_SCENARIO === 'double'
    ? "{ const button = document.querySelector('[data-moekoe-mv3-diagnostic] button'); button.click(); button.click(); }"
    : "document.querySelector('[data-moekoe-mv3-diagnostic] button').click()");
  const result = await waitFor(() => run("(() => { try { return JSON.parse(document.querySelector('[data-moekoe-mv3-diagnostic] output').textContent); } catch { return null; } })()"));
  if (nativePlayback) {
    await run(`(async () => {
      if (!window.__prototypeSandbox?.synthetic || location.search !== '?playback=1') throw new Error('Synthetic playback fixture required');
      const m = await import('/adapter.mjs');
      const bytes = url => new Promise((resolve, reject) => { const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer'; x.onload = () => x.status === 200 ? resolve(x.response) : reject(new Error('script')); x.onerror = reject; x.send(); });
      const host = m.connectHost(document, await m.verifyBuild(document, bytes));
      if (typeof host.player.addToNext !== 'function' || typeof host.queue.setQueue !== 'function') throw new Error('Native candidate unavailable');
      let savedD;
      window.__nativeTrial = {
        async start() { await host.player.addSongToQueue('A', 'A', '', 'fixture'); },
        async selectD() { await host.player.addSongToQueue('D', 'D', '', 'fixture'); },
        async playAllD() { await host.player.addPlaylistToQueue([{ hash: 'D', name: 'D', author: 'fixture', timelen: 1200 }], false); },
        async switchD() { host.queue.setQueue([host.rawQueue().find(song => song.hash === 'D')]); await host.player.addSongToQueue('D', 'D', '', 'fixture'); },
        add() { host.player.addToNext('B', 'B', '', 'fixture', 1200); host.player.addToNext('C', 'C', '', 'fixture', 1200); },
        addB() { host.player.addToNext('B', 'B', '', 'fixture', 1200); },
        clear() { savedD = host.rawQueue().find(song => song.hash === 'D'); host.queue.clearQueue(); },
        rebuild() { host.queue.setQueue([savedD]); },
        order() { return host.rawQueue().map(song => song.hash); },
        correct() { const q = host.rawQueue(); host.queue.setQueue(['A', 'B', 'C', 'D'].map(hash => q.find(song => song.hash === hash))); },
        current() { return m.unref(host.player.currentSong)?.hash || ''; },
        dispose() { host.dispose(); }
      };
    })()`);
    const started = [], observations = [];
    win.webContents.on('media-started-playing', () => { observations.push(run('window.__nativeTrial.current()').then(hash => started.push(hash))); });
    const modeBefore = await run("localStorage.getItem('player_playback_mode')");
    await run('window.__nativeTrial.start()');
    await waitFor(() => started.includes('A'));
    if (process.env.MOEKOE_TEST_SCENARIO === 'native-fifo') {
      await run('window.__nativeTrial.add()');
      const nativeOrder = await run('window.__nativeTrial.order()');
      await run('window.__nativeTrial.correct()');
      const correctedOrder = await run('window.__nativeTrial.order()');
      await waitFor(() => started.length >= 4);
      await Promise.all(observations);
      const modeAfter = await run("localStorage.getItem('player_playback_mode')");
      result.playback = { started, nativeOrder, correctedOrder, modeBefore, modeAfter };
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

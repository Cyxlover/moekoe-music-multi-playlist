// Test-only generic Electron shell. Never starts the installed player.
const { app, BrowserWindow, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const profile = process.env.MOEKOE_TEST_PROFILE;
const port = process.env.MOEKOE_TEST_PORT;
const archive = process.env.MOEKOE_TEST_ASAR;
if (!profile || !archive || !/^\d+$/.test(port || '')) throw new Error('Missing isolated fixture settings');
app.setPath('userData', profile);
for (const name of ['sessionData', 'logs']) { const directory = path.join(profile, name); fs.mkdirSync(directory, { recursive: true }); app.setPath(name, directory); }
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('proxy-server', 'http://127.0.0.1:9');
app.commandLine.appendSwitch('proxy-bypass-list', '127.0.0.1');
app.commandLine.appendSwitch('disable-background-networking');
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
  const win = new BrowserWindow({ show: false, webPreferences: { session: fixture, contextIsolation: true, sandbox: true } });
  await win.loadURL(`http://127.0.0.1:${port}/fixture/`);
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

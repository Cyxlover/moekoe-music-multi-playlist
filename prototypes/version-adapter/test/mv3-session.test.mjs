import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateEntry } from './runtime-preflight.mjs';
import { createAsarFixture, createFileFixture, writeAsarEntry } from './file-fixture.mjs';
import { adaptFileDiagnostic } from './file-diagnostic-variant.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extension = path.join(root, 'mv3-diagnostic');
const electron = process.env.MOEKOE_TEST_ELECTRON;
const archive = process.env.MOEKOE_PROTOTYPE_ASAR || 'E:\\酷狗音乐概念版\\MoeKoe Music\\resources\\app.asar';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
// Scenarios that load the playback fixture: real audio elements start, so `mediaAttempts` is null.
const playbackScenarios = ['native-fifo', 'native-clear', 'native-select', 'native-play-all', 'native-switch', 'native-remount', 'native-stale', 'native-reload', 'native-reorder', 'native-repeat', 'native-entry', 'writable-append', 'writable-lifecycle', 'lists-first-import', 'lists-choose', 'lists-account', 'lists-signed-out', 'lists-sources', 'lists-cloud-account', 'ordinary-select-start', 'ordinary-restore', 'ordinary-restore-random', 'ordinary-restore-list', 'ordinary-restore-single', 'ordinary-record-advance', 'ordinary-record-removal', 'ordinary-confirm-clear', 'ordinary-clear-host-pending', 'ordinary-playing', 'ordinary-single-loop', 'ordinary-clear', 'ordinary-account-stale', 'ordinary-account-reload', 'ordinary-account-clean', 'ordinary-random-reorder', 'ordinary-random-reset', 'ordinary-sources', 'ordinary-collision', 'ordinary-collision-next', 'ordinary-mixed-next', 'ordinary-rotation', 'ordinary-projection-sequence', 'ordinary-projection-loop', 'ordinary-projection-previous', 'lists-file-host'];
async function unusedPort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
async function waitFor(fn) {
  const until = Date.now() + 20000;
  while (Date.now() < until) { try { const value = await fn(); if (value) return value; } catch {} await delay(100); }
  throw new Error('Timed out waiting for fixture server');
}
async function sessionTest(scenario = 'normal', context, options = {}) {
  assert.ok(electron, 'Set MOEKOE_TEST_ELECTRON to the isolated runtime copy');
  // 可写桥与五列表场景都用 mv3-writable 那份扩展。
  const writable = options.writable === true || scenario.startsWith('writable-') || scenario.startsWith('lists-');
  const extensionSource = writable ? path.join(root, 'mv3-writable') : extension;
  await fs.access(path.join(extensionSource, 'manifest.json'));
  const port = await unusedPort();
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'moekoe-mv3-fixture-'));
  const realTmp = await fs.realpath(os.tmpdir());
  const realProfile = await fs.realpath(profile);
  if (path.dirname(realProfile).toLowerCase() !== realTmp.toLowerCase() || !path.basename(realProfile).startsWith('moekoe-mv3-fixture-')) throw new Error('Unsafe fixture profile path');
  const server = spawn(process.execPath, ['serve.mjs'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  try {
    const archiveBytes = await fs.readFile(archive);
    assert.equal(crypto.createHash('sha256').update(archiveBytes).digest('hex'), '234f00da7dab36c7ffb4140ad12e9c0302d4dc31656203e7e24c13ed5634005d');
    const realExe = await fs.realpath(electron);
    const installedExe = await fs.realpath(path.resolve(path.dirname(archive), '..', 'MoeKoe Music.exe'));
    assert.notEqual(realExe.toLowerCase(), installedExe.toLowerCase(), 'Never start the installed player');
    assert.equal(crypto.createHash('sha256').update(await fs.readFile(realExe)).digest('hex'), '81a1019004b80ad6b86ed783fbfd7e8d83562eff056836902f512288d574b987');
    const copiedApp = path.join(path.dirname(realExe), 'resources', 'app');
    await validateEntry(copiedApp, await fs.readFile(path.join(root, 'test', 'mv3-electron.cjs')));
    await assert.rejects(fs.access(path.join(path.dirname(realExe), 'resources', 'app.asar')), { code: 'ENOENT' });
    const extensionCopy = path.join(profile, 'extensions', writable ? 'writable' : 'diagnostic');
    await fs.cp(extensionSource, extensionCopy, { recursive: true });
    if (['file-adapted', 'file-narrow', 'file-reload', 'file-clear', 'asar-file', 'asar-mismatch', 'asar-extension-lifecycle'].includes(scenario)) await adaptFileDiagnostic(extensionCopy, ['file-narrow', 'asar-file', 'asar-mismatch', 'asar-extension-lifecycle'].includes(scenario));
    if (scenario === 'asar-mismatch') {
      const main = path.join(extensionCopy, 'main.js');
      const original = await fs.readFile(main, 'utf8');
      const expected = 'fbf01072884f4c374df3563f60afb3aa069e4fb57f69f27c140dec42e65d0715';
      assert.equal(original.split(expected).length, 2);
      await fs.writeFile(main, original.replace(expected, '0'.repeat(64)));
    }
    if (scenario === 'asar-extension-lifecycle') {
      const worker = path.join(extensionCopy, 'worker.js');
      const isolated = path.join(extensionCopy, 'isolated.js');
      const workerText = await fs.readFile(worker, 'utf8');
      const isolatedText = await fs.readFile(isolated, 'utf8');
      const response = 'respond({ permitted: true });';
      const request = "const answer = await chrome.runtime.sendMessage({ action: 'diagnose' });";
      assert.equal(workerText.split(response).length, 2);
      assert.equal(isolatedText.split(request).length, 2);
      await fs.writeFile(worker, workerText.replace(response, 'setTimeout(() => respond({ permitted: true }), 1200); return true;'));
      await fs.writeFile(isolated, isolatedText.replace(request, "const pendingAnswer = chrome.runtime.sendMessage({ action: 'diagnose' }); box.dataset.fixtureWaiting = 'yes'; const answer = await pendingAnswer;"));
    }
    const asarFixture = ['asar-file', 'asar-mismatch', 'asar-extension-lifecycle'].includes(scenario) ? await createAsarFixture(archiveBytes, profile, path.join(root, 'sandbox.js')) : null;
    const realPreload = scenario === 'native-entry' ? await writeAsarEntry(archiveBytes, ['electron', 'preload.cjs'], path.join(profile, 'real-preload.cjs')) : null;
    if (realPreload) assert.equal(realPreload.sha256, '5512b071870549a82ab7e35200df8148bac5ab29e1eaac9c4f2c59adb220eae6');
    const filePlayback = ['lists-file-host', 'lists-playlist-play'].includes(scenario);
    const productionFile = filePlayback || ['file-narrow', 'lists-file-lyrics'].includes(scenario);
    const fileFixture = asarFixture?.root || (productionFile || ['file-original', 'file-adapted', 'file-reload', 'file-clear'].includes(scenario)
      ? await createFileFixture(archiveBytes, profile, path.join(root, 'sandbox.js'), productionFile, filePlayback)
      : '');
    if (options.changedDigest) {
      assert.equal(scenario, 'lists-file-host');
      assert.ok(fileFixture.startsWith(profile + path.sep));
      await fs.appendFile(path.join(fileFixture, 'assets', 'index-B3y5sDSh.js'), '\n/* rebuilt without changing the player */\n');
    }
    await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/build.json`)).ok);
    const env = { ...process.env, MOEKOE_TEST_PROFILE: profile, MOEKOE_TEST_PORT: String(port), MOEKOE_TEST_ASAR: archive, ELECTRON_IS_DEV: '0', MOEKOE_TEST_SCENARIO: scenario, MOEKOE_TEST_FILE_FIXTURE: fileFixture, MOEKOE_TEST_PRELOAD: asarFixture?.preload || realPreload?.path || '', MOEKOE_SYNTHETIC_SCRIPT: asarFixture?.sandboxPath || '' };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [path.join(root, 'test', 'mv3-electron.cjs')], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
    const timeout = setTimeout(() => child.kill(), options.sessionTimeoutMs ?? 30000);
    let code;
    try { code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); }); }
    finally { clearTimeout(timeout); }
    assert.equal(code, 0, stderr || stdout);
    const line = stdout.split(/\r?\n/).find(value => value.startsWith('MOEKOE_RESULT '));
    assert.ok(line, stderr || stdout);
    const result = JSON.parse(line.slice('MOEKOE_RESULT '.length));
    // MOEKOE_DUMP_RESULT=1 prints the raw observation JSON, for evidence documents.
    if (process.env.MOEKOE_DUMP_RESULT) console.error(`[${scenario}] ${JSON.stringify(result)}`);
    if (scenario === 'host-origin') {
      // The host main window is loaded from http://localhost:8080 (isDev/devnet),
      // https://app.testnet.music.moekoe.cn (testnet) or file:// inside app.asar (mainnet), so the
      // prototype's http://127.0.0.1/* pattern is checked against a localhost origin here.
      assert.equal(result.hostOrigin.pattern, 'http://127.0.0.1/*');
      assert.equal(result.hostOrigin.injectedOnLocalhost, false);
      assert.equal(result.hostOrigin.injectedOnLoopback, true);
      assert.equal(result.blockedRequests, 0);
      return;
    }
    if (scenario === 'file-original') {
      assert.equal(result.file.productionRoot, true);
      assert.equal(result.file.originalManifestInjected, false);
      return;
    }
    if (scenario === 'file-adapted') {
      assert.equal(result.file.productionRoot, true);
      assert.equal(result.file.protocol, 'file:');
      assert.equal(result.file.diagnosticRoundTrip, true, JSON.stringify(result));
    }
    if (scenario === 'file-narrow') {
      assert.equal(result.file.productionRoot, true);
      assert.equal(result.file.protocol, 'file:');
      assert.equal(result.file.diagnosticRoundTrip, true);
      assert.equal(result.file.matchedTargetPath, true);
      assert.equal(result.file.unmatchedInjected, false);
      assert.equal(result.file.controlsAfterReload, 1);
      assert.equal(result.file.reloadRoundTrip, true);
      assert.equal(result.file.mismatchRejected, true);
      assert.equal(result.file.fingerprintRejected, true);
      assert.equal(result.file.invalidMessageAccepted, false);
    }
    if (scenario === 'asar-file') {
      assert.equal(result.file.productionRoot, true);
      assert.equal(result.file.actualAsarUrl, true);
      assert.equal(result.file.diagnosticRoundTrip, true);
      assert.equal(result.file.controlsAfterReload, 1);
      assert.equal(result.file.reloadRoundTrip, true);
      assert.equal(result.file.invalidMessageAccepted, false);
    }
    if (scenario === 'asar-mismatch') {
      assert.equal(result.file.actualAsarUrl, true);
      assert.equal(result.file.fingerprintRejected, true);
      assert.equal(result.ok, false);
    }
    if (scenario === 'asar-extension-lifecycle') {
      assert.equal(result.extensionLifecycle.pendingBeforeRemoval, true);
      assert.equal(result.extensionLifecycle.removed, true);
      assert.equal(result.extensionLifecycle.controlAfterRemoval, false);
      assert.equal(result.extensionLifecycle.bridgeAfterRemoval, false);
      assert.equal(result.extensionLifecycle.reloaded, true);
      assert.equal(result.extensionLifecycle.controlsAfterReload, 1);
      assert.equal(result.extensionLifecycle.outputBeforeClick, '');
      assert.equal(result.extensionLifecycle.roundTripAfterReload, true);
    }
    if (scenario === 'lists-signed-out') {
      const observed = result.lists;
      // 未登录就启用插件：列表功能不启用——没有面板、没有视图，也没有接管任何播放入口。
      assert.equal(observed.signedOut.panels, 0, JSON.stringify(observed.signedOut));
      assert.equal(observed.signedOut.view, null);
      // 宿主原生播放照常：这首歌真的开始播（媒体事件 + 宿主自己的当前曲）。
      assert.equal(observed.signedOut.nativePlay.ok, true, JSON.stringify(observed.signedOut.nativePlay));
      assert.deepEqual(observed.signedOut.nativeStarted, ['A']);
      assert.equal(observed.signedOut.nativePlaying, true);
      // 第一个账号登录的那一刻导入它当时的宿主队列：列表 1 收到两首，面板这时才出现。
      assert.equal(observed.afterSignIn.accountId, '900000001');
      assert.equal(observed.afterSignIn.imported.count, 2);
      assert.deepEqual(observed.afterSignIn.counts, [2, 0, 0, 0, 0], JSON.stringify(observed.afterSignIn));
      assert.equal(observed.afterSignIn.songs, 2);
      // 全局标记已经被第一个账号消耗：第二个账号只拿到五个空列表。
      assert.equal(observed.otherAccount.accountId, '900000002');
      assert.deepEqual(observed.otherAccount.counts, [0, 0, 0, 0, 0], JSON.stringify(observed.otherAccount));
      // 重新加载页面后仍保持正确状态：不重复导入，列表原样在。
      assert.equal(observed.afterReload.accountId, '900000001');
      assert.equal(observed.afterReload.imported, null);
      assert.deepEqual(observed.afterReload.counts, [2, 0, 0, 0, 0], JSON.stringify(observed.afterReload));
      assert.equal(observed.panelsAfterReload, 1);
      assert.equal(result.blockedRequests, 0);
      return;
    }
    if (scenario === 'lists-playlist-play') {
      assert.equal(result.wasCollapsed, true);
      assert.equal(result.isCollapsed, false, 'the first Play click expands the panel');
      assert.equal(result.visiblePickers, 1);
      assert.deepEqual(result.repeatedClicks, [true, true], 'the host cannot handle repeated Play clicks');
      assert.equal(result.offer.key, 'playlist:3', 'only the latest click remains available to confirm');
      assert.equal(result.bulkRequests, 1, 'repeated clicks share the in-progress bulk load');
      assert.equal(result.offer.count, 1000);
      assert.deepEqual(result.offer.counts, [2, 0, 0, 0, 0]);
      assert.equal(result.selected, true);
      assert.equal(result.during?.hash, 'A');
      assert.ok(result.during.time > result.before.time);
      assert.deepEqual(result.queueDuring, ['A', 'D']);
      assert.equal(result.cancelled.playing?.hash, 'A');
      assert.ok(result.cancelled.playing.time > result.during.time);
      assert.equal(result.cancelled.picker.active, false);
      assert.deepEqual(result.cancelled.picker.counts, [2, 0, 0, 0, 0]);
      assert.deepEqual(result.cancelled.queue, ['A', 'D']);
      assert.notEqual(result.reopened.key, result.offer.key);
      assert.equal(result.played.hash, 'B');
      assert.equal(result.saved.browsing, 1);
      assert.equal(result.saved.lists[1].record, 'B');
      assert.deepEqual(result.saved.lists.map(list => list.count), [2, 1000, 0, 0, 0]);
      assert.deepEqual(result.queueAfter, ['B', 'C', ...Array.from({ length: 998 }, (_, index) => 'PLAYLIST_' + (index + 1))]);
      assert.equal(result.closed, true);
      assert.equal(result.advanced.hash, 'C');
      assert.equal(result.blockedRequests, 0);
      return;
    }
    if (scenario === 'lists-online-menu') {
      const observed = result.lists;
      const { steps, before } = observed;
      assert.equal(observed.ready.accountId, '900000001');
      // 打开真实的在线原菜单（Home 行的 contextmenu → 宿主 ContextMenu.exposed.openContextMenu）。
      assert.equal(steps.openFromRow.ok, true, JSON.stringify(steps.openFromRow));
      assert.ok(steps.openFromRow.rows >= 2, JSON.stringify(steps.openFromRow));
      const state = steps.openFromRow.state;
      // 宿主原有的项一个不少。
      assert.deepEqual(state.hostItems, ['添加到歌单', '分享', '添加到下一首'], JSON.stringify(state));
      // 我们只加了一项，位置在真实菜单的末尾，文案是插件自己的。
      assert.equal(state.ours, 1);
      assert.match(state.label, /添加到播放列表/);
      // 作用域属性抄自真实节点：明暗主题与宿主逐条一致（CSS 规则见证据文档）。
      assert.equal(state.scope, '');
      assert.equal(state.submenuClass, 'submenu');
      // 子菜单里是五个**实际**列表名称，不是占位符。
      assert.deepEqual(state.names.map(entry => entry.name), ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5']);
      assert.deepEqual(state.names.map(entry => entry.index), [0, 1, 2, 3, 4]);
      // 悬停展开；指针移进子菜单时父项仍在（不是靠父项消失换来的）。
      assert.equal(steps.hoverOpensSubmenu.ok, true, JSON.stringify(steps.hoverOpensSubmenu));
      assert.equal(steps.hoverOpensSubmenu.openedDisplay, 'block');
      assert.deepEqual(steps.hoverOpensSubmenu.inside, { itemConnected: true, entryInside: true, stillOpen: true });
      // 方向键被菜单吃掉：宿主把 ArrowLeft/ArrowRight 当上一首/下一首，这里一次都没触发。
      assert.equal(steps.arrowKeysStayInMenu.ok, true, JSON.stringify(steps.arrowKeysStayInMenu));
      assert.equal(steps.arrowKeysStayInMenu.startedDuring, 0, JSON.stringify(steps.arrowKeysStayInMenu));
      assert.equal(steps.arrowKeysStayInMenu.current, before.current);
      assert.equal(steps.arrowKeysStayInMenu.menuStillOpen, true);
      // 追加到非当前列表：末尾一条，播放完全不动。
      assert.equal(steps.appendToNonCurrentList.ok, true, JSON.stringify(steps.appendToNonCurrentList));
      const appended = steps.appendToNonCurrentList;
      assert.deepEqual(appended.counts, [before.counts[0], 1, 0, 0, 0], JSON.stringify(appended));
      assert.equal(appended.record0, before.record, '目标列表不是当前列表，当前列表的记录不能被改');
      assert.equal(appended.current, before.currentList, '添加不切换当前列表');
      assert.equal(appended.browsing, before.browsing);
      assert.equal(appended.startedDuring, 0, '添加不能开播，也不能重播当前曲');
      assert.equal(appended.hostCurrent, before.current);
      assert.equal(appended.hostPlaying, before.playing, '添加不能打断正在播放的音乐');
      assert.equal(appended.queueSame, true, '添加不碰宿主队列');
      assert.equal(appended.hint, '已添加到「列表 2」');
      // 同一首再加一次：只提示，不移动、不写。
      assert.equal(steps.sameSongTwice.ok, true, JSON.stringify(steps.sameSongTwice));
      assert.match(steps.sameSongTwice.hint, /已在「列表 2」中，未重复添加/);
      assert.deepEqual(steps.sameSongTwice.counts, [before.counts[0], 1, 0, 0, 0]);
      assert.equal(steps.sameSongTwice.startedDuring, 0);
      // 菜单开着的过程中账号换了：这一次点选必须被拒，且不能写进新账号。
      assert.equal(steps.staleMenuAfterAccountSwitch.ok, true, JSON.stringify(steps.staleMenuAfterAccountSwitch));
      assert.match(steps.staleMenuAfterAccountSwitch.hint, /添加失败：.*过期操作/, JSON.stringify(steps.staleMenuAfterAccountSwitch));
      assert.deepEqual(steps.staleMenuAfterAccountSwitch.counts, [0, 0, 0, 0, 0], JSON.stringify(steps.staleMenuAfterAccountSwitch));
      // 新账号是五个空列表，老账号那一首没有漏进去。
      assert.deepEqual(steps.newAccountLists.counts, [0, 0, 0, 0, 0], JSON.stringify(steps.newAccountLists));
      assert.equal(result.blockedRequests, 0);
      return;
    }
    if (scenario === 'lists-cloud-account') {
      const observed = result.lists.cloudAccount;
      const detail = JSON.stringify(observed);
      assert.equal(observed.seeded, 4, detail);
      // 账号在云盘解析在途时切换：能力层必须判定这笔结果是旧账号的，不改说成播放成功。
      assert.equal(observed.stale.ok, false, detail);
      assert.equal(observed.stale.kind, 'stale-account', detail);
      assert.match(observed.stale.error, /账号已切换/);
      // 新账号是活动账号，队列本身没被改写（旧结果既不写入也不篡改队列）。
      assert.equal(observed.accountAfter.id, '900000002', detail);
      assert.deepEqual(observed.queueAfter, observed.queueBefore, detail);
      assert.equal(observed.queueAfter.length, 4, detail);
      // 宿主自己那笔在途解析在账号切换后仍然开播了：这是宿主行为（#2 的 ordinary-account-stale
      // 已记录同一事实），插件不能取消它，也不把它当成自己的播放保证 —— 如实断言，供证据文档引用。
      assert.equal(observed.started.length, 1, detail);
      assert.deepEqual(observed.currentAfter, { hash: 'CLOUD_X', source: 'cloud' }, detail);
      // 改前 true / 改后 false（票 #32 / 7v）：切账号的 pause 随 DOM 观测去抖后移最多 300 ms，
      // 从「抢在宿主起播之前空放一枪」变成「真正按停宿主那笔在途起播」。依据规格 6
      // 「切账号保存旧数据并暂停」，新行为更合规；是用户可感知的时序变化，见
      // docs/validation/ticket-7v-bridge-cache.md 的「行为变化」一节。
      assert.equal(observed.playingAfter, false, detail);
      assert.equal(result.blockedRequests, 0);
      return;
    }
    if (scenario === 'lists-sources') {
      const observed = result.lists.sources;
      const queues = JSON.stringify(observed);
      // 队列是真实的：四行都在，同 hash 的在线 A 与云盘 A 也共存（宿主自己允许，插件只按来源区分）。
      assert.equal(observed.seeded, 4, queues);
      // 本地条目没有文件、也没有句柄记录：一个宿主调用都不许发。宿主的本地失败路径会先 pause、
      // 把曲名改成「获取本地音乐失败」再在 3 秒后自动切下一首，所以这里断言的是「宿主毫无动静」。
      assert.equal(observed.missing.result.ok, false, queues);
      assert.equal(observed.missing.result.kind, 'no-record', queues);
      assert.match(observed.missing.result.error, /本地文件记录已不存在/);
      assert.equal(observed.missing.startedAfter, observed.missing.startedBefore, queues);
      assert.deepEqual(observed.missing.currentAfter, observed.missing.currentBefore, queues);
      assert.equal(observed.missing.playingAfter, observed.missing.playingBefore, queues);
      // 条目没有被删、也没有被改写：队列原样留着四行。
      assert.deepEqual(observed.missing.queueAfter, observed.missing.queueBefore, queues);
      assert.equal(observed.missing.queueAfter.length, 4, queues);
      // 本地条目带活文件：走宿主本地路径真的起播，当前曲来源是 local。
      assert.equal(observed.local.result.ok, true, queues);
      assert.deepEqual(observed.local.currentAfter, { hash: 'local_FIXTURE', source: 'local' }, queues);
      assert.equal(observed.local.started.length, 1, queues);
      // 从这一首的开头开始：真实媒体元素的位置在开头附近（宿主 addLocalMusicToQueue 会把
      // player_progress 写 0，见源码核对），而不是接着上一首的位置。
      assert.ok(observed.local.probe.length >= 1, queues);
      assert.ok(observed.local.probe[0].time < 0.6, 'local playback did not start from the beginning: ' + queues);
      assert.equal(observed.local.probe[0].duration, 1.2, queues);
      // 云盘条目与在线条目同 hash：走云盘解析路径，当前曲来源必须是 cloud（不误播在线版本）。
      assert.equal(observed.sameHash.result.ok, true, queues);
      assert.deepEqual(observed.sameHash.currentAfter, { hash: 'A', source: 'cloud' }, queues);
      assert.equal(observed.sameHash.started.length, 1, queues);
      // 普通云盘条目：真实云盘解析端点起播。
      assert.equal(observed.cloud.result.ok, true, queues);
      assert.deepEqual(observed.cloud.currentAfter, { hash: 'CLOUD_X', source: 'cloud' }, queues);
      assert.equal(observed.cloud.started.length, 1, queues);
      // 句柄在、读权限不是 granted：预检回 no-permission 并说明原因，一个宿主调用都不发，
      // 条目原样留在队列里（不移除、不改写、不复制）。
      assert.equal(observed.denied.seeded, 5, queues);
      assert.equal(observed.denied.result.ok, false, queues);
      assert.equal(observed.denied.result.kind, 'no-permission', queues);
      assert.match(observed.denied.result.error, /权限/);
      assert.equal(observed.denied.startedAfter, observed.denied.startedBefore, queues);
      assert.deepEqual(observed.denied.currentAfter, observed.denied.currentBefore, queues);
      assert.deepEqual(observed.denied.queueAfter, observed.denied.queueBefore, queues);
      assert.equal(observed.denied.queueAfter.length, 5, queues);
      assert.equal(result.blockedRequests, 0);
      return;
    }
    // 真实客户端 mainnet 的主窗口是 file:// 页面（appServices.js:105-111 的 else 分支），
    // 载入路径与安装同形：<profile>/renderer/target/resources/app.asar/dist/index.html，
    // 里面是真实 1.7.2 dist。这里证明「装进 app 之后能在 file 页注入并跑通能力层与 Worker 往返」，
    // 不是真实客户端已验证（真实安装与真实出声交给 7c/7d）。
    if (scenario === 'lists-file-lyrics') {
      const file = result.file;
      const dump = JSON.stringify({ first: file.first, later: file.later, capability: file.capability, consoleLog: file.consoleLog });
      // 这一条对应真机上用户看到的窗口：同一个 dist/index.html、同一份扩展，只多一个 #lyrics。
      assert.equal(file.first.protocol, 'file:', dump);
      assert.ok(file.first.pathname.endsWith('/resources/app.asar/dist/index.html'), file.first.pathname);
      // 实测：宿主自己的路由会把 loadFile 的 `#lyrics` 归一成 `#/lyrics`（页面控制台留了 `完整的路由地址: /lyrics`）。
      // 这两种写法都得认 —— 所以判据是「路由第一段是 lyrics」，不是「hash 恰好等于 #lyrics」。
      assert.ok(['#lyrics', '#/lyrics'].includes(file.first.hash), 'hash 既不是 #lyrics 也不是 #/lyrics：' + dump);
      assert.equal(file.first.fixtureSandbox, true, '夹具自己没跑起来，这条用例证明不了什么：' + dump);
      // 正向对照：宿主应用真的挂起来了 —— 所以「没有面板」是守卫生效，不是页面空转。
      assert.equal(file.first.appNode, true, dump);
      assert.equal(file.first.appMounted, true, '宿主的 Vue 应用没有挂载，安静就没有意义：' + dump);
      // 断言全是「没有」：面板节点、桥标志、能力回应。
      assert.equal(file.first.panelCount, 0, dump);
      assert.equal(file.first.widgetCount, 0, dump);
      assert.equal(file.first.bridge, false, 'MAIN 世界的桥不该在歌词窗口里装起来：' + dump);
      assert.equal(file.later.panelCount, 0, '等过三个轮询周期仍然不许出现面板：' + dump);
      assert.equal(file.later.bridge, false, dump);
      assert.equal(file.capability.answered, false, '歌词窗口里不该有任何能力回应（真机上那句“通信超时”就是这么来的）：' + dump);
      assert.equal(result.blockedRequests, 0, dump);
      return;
    }
    if (scenario === 'lists-file-host') {
      const file = result.file;
      const dump = JSON.stringify({ geography: file.geography, sourceRead: file.sourceRead, pageOriginProbe: file.pageOriginProbe, wildcardProbe: file.wildcardProbe, mismatchProbe: file.mismatchProbe, worlds: file.worlds, waitError: file.waitError, consoleLog: file.consoleLog });
      assert.equal(file.productionRoot, true);
      // 页面地理事实（实测，不是推断）：file 页的 location.origin 是字符串 'file://'，
      // 页面自己脚本 URL 的 origin 也是 'file://'，两者相等 —— 所以 adapter.mjs:30 的同源校验
      // 在 file 页不会误拒，这一条不需要改产品代码。
      assert.equal(file.geography.protocol, 'file:', dump);
      assert.ok(file.geography.pathname.endsWith('/resources/app.asar/dist/index.html'), file.geography.pathname);
      assert.equal(file.geography.origin, 'file://', dump);
      assert.equal(file.geography.documentOrigin, 'file://', dump);
      assert.equal(file.geography.scriptOrigin, 'file://', dump);
      assert.equal(file.geography.originMatchesUrl, true, dump);
      // 特例之三：真实客户端 webSecurity:false 下，XHR 读 file:// 的 status 实测是 200（不是 0）。
      // 0 的那条分支是防御性兼容（webSecurity:true 的 Electron），本夹具观察不到，只能核对生成物里有它。
      assert.equal(file.sourceRead.status, 200, dump);
      assert.equal(file.sourceRead.statusText, 'OK', dump);
      assert.ok(file.sourceRead.byteLength > 0, dump);
      const bridgeText = await fs.readFile(path.join(extensionCopy, 'capability-main.js'), 'utf8');
      assert.equal(bridgeText.split('(req.status === 200 || req.status === 0)').length, 2);
      // 特例之四（targetOrigin）：file 页的 location.origin 实测是 'file://'，把它当 targetOrigin
      // 传进 postMessage 能送达，不会抛 SyntaxError，也不需要改成 '*'。所以产品侧保留 location.origin。
      // 反证在最后一条：换成不匹配的来源就收不到，说明过滤确实生效，'file://' 是真匹配而不是过滤失效。
      assert.equal(file.pageOriginProbe.outcome, 'delivered', dump);
      assert.equal(file.pageOriginProbe.error, null, dump);
      assert.equal(file.pageOriginProbe.eventOrigin, 'null', dump);
      assert.equal(file.wildcardProbe.outcome, 'delivered', dump);
      assert.equal(file.wildcardProbe.eventOrigin, 'null', dump);
      assert.equal(file.mismatchProbe.outcome, 'dropped', 'targetOrigin 过滤没有生效，上面的“能送达”就不作数：' + dump);
      // MAIN 与 ISOLATED 是两个堆：DOM 共享，globalThis 不共享。run() 落在 MAIN 世界，
      // 所以 ISOLATED 的注入证据只能是 DOM：面板节点由 isolated.js 建、ready 由它写。
      assert.equal(file.worlds.capabilityBridge, true, 'MAIN 世界的桥没有装起来：' + dump);
      assert.equal(file.worlds.pageRuntime, false, 'MAIN 世界不该有 chrome.runtime：' + dump);
      assert.equal(file.worlds.panelInjected, true, 'ISOLATED 面板不在 DOM 里：' + dump);
      assert.equal(file.worlds.panelReady, true, 'ISOLATED 面板没有写出 ready：' + dump);
      // 首次导入：五列表 + 夹具队列 2 首归入列表 1。
      assert.ok(file.ready, '三秒内没有读到面板 ready：' + dump);
      assert.equal(file.ready.accountId, '900000001', dump);
      assert.equal(file.ready.lists.length, 5, dump);
      assert.deepEqual(file.ready.lists.map(list => list.name), ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5'], dump);
      assert.deepEqual(file.ready.lists.map(list => list.count), [2, 0, 0, 0, 0], dump);
      assert.equal(file.ready.imported.count, 2, dump);
      assert.equal(file.view.lists.length, 5, JSON.stringify(file.view));
      // ISOLATED -> Worker 往返：alive 带回实例令牌。
      assert.equal(file.probe.ok, true, 'Worker 往返失败：' + JSON.stringify(file.probe));
      assert.equal(file.ready.instance, file.probe.instance, '面板与刷新按钮看到的 Worker 实例令牌应一致：' + JSON.stringify({ ready: file.ready.instance, probe: file.probe.instance }));
      // 能力层五个动作都要有正规答复，不是超时。
      // 这五条答复本身就是 targetOrigin 的实测结论：请求是 isolated.js 用
      // `window.postMessage({...}, location.origin)` 从 ISOLATED 世界发到 MAIN 桥的，
      // 在 file 页上 location.origin 是 'file://' —— 消息送达、桥执行、答复回来（ready.view/probe
      // 与 instance 令牌同样由桥的答复填）。所以产品侧保留 location.origin，不需要 '*'
      // （反证：不匹配的 targetOrigin 收不到，见上面的 mismatchProbe）。
      for (const action of ['snapshot', 'context', 'append', 'play', 'pause']) assert.equal(file.capability[action].ok, true, action + ' 失败：' + JSON.stringify(file.capability[action]));
      assert.equal(file.capability.pause.playing, false, JSON.stringify(file.capability.pause));
      assert.equal(file.capability.context.context, null, JSON.stringify(file.capability.context));
      // 不靠 perform 的自述：再过一次 snapshot 看宿主自己报的 current/playing。
      assert.equal(file.capability.afterPlay.current.hash, 'A', JSON.stringify(file.capability.afterPlay));
      assert.equal(file.capability.afterPlay.playing, true, JSON.stringify(file.capability.afterPlay));
      assert.equal(file.capability.afterPause.playing, false, JSON.stringify(file.capability.afterPause));
      // 真实出声：夹具页自己的媒体元素计时在推进（不是「准备成功」）。
      assert.ok(file.time.mediaStarted >= 1, '没有任何一次媒体启动：' + JSON.stringify(file.time));
      assert.ok(file.time.afterPlay[0].currentTime > 0, JSON.stringify(file.time));
      assert.ok(file.time.later[0].currentTime > file.time.afterPlay[0].currentTime, JSON.stringify(file.time));
      // 每页只验一次（票 #32 / 7v 用户决定）的既定取舍：同一个 document 里第一次验成功之后，
      // 指纹证明被缓存复用，所以再篡改 dist 也不会被当场发现 —— 这一条断言的就是这个后果，
      // 不是「篡改无所谓」。跨 document 的检测由页面重载重新验一次来保证（见下面的 restored）。
      // 原断言（改前）：mismatch.error === 'build fingerprint mismatch'
      // 为什么改：per-document 缓存让第二次篡改仍拿到已缓存的证明，于是 snapshot 照常成功。
      assert.equal(file.fingerprint.mismatch.ok, true, '同文档第二次篡改应被缓存证明放行（每页只验一次的既定取舍）：' + JSON.stringify(file.fingerprint.mismatch));
      assert.equal(file.fingerprint.restored.ok, true, JSON.stringify(file.fingerprint.restored));
      // 产品文件里的匹配与守卫：装进去的那份才作数。
      // 末尾的 * 是量出来的：匹配模式对带查询串的 URL（?playback=1）不放行，写死 index.html 会注入不到。
      assert.equal(file.installed.matches.length, 2, JSON.stringify(file.installed.matches));
      for (const patterns of file.installed.matches) {
        assert.ok(!patterns.includes('http://127.0.0.1/*'), JSON.stringify(patterns));
        assert.ok(patterns.includes('file:///*/resources/app.asar/dist/index.html*'), JSON.stringify(patterns));
      }
      for (const [name, counts] of Object.entries(file.installed.guards)) {
        assert.equal(counts.sandbox, 0, name + ' 还留着 __prototypeSandbox：' + JSON.stringify(counts));
        assert.equal(counts.synthetic, 0, name + ' 还留着 synthetic：' + JSON.stringify(counts));
      }
      // Worker 只校验扩展 ID，不靠 sender.url：file:// 下无需按 URL 放行。
      assert.equal(file.installed.guards['worker.js'].senderUrl, 0, JSON.stringify(file.installed.guards['worker.js']));
      assert.equal(result.blockedRequests, 0);
      // ---- 面板浮层（#13）：真实 Chromium + 真实 1.7.2 dist 里的布局证据 ----
      // 这里能测的原因：宿主 extensionManager.js 用 loadExtension() 装扩展，样式表由 Chromium
      // 按 manifest 的 content_scripts[].css 注入，所以 getComputedStyle 拿到的是注入后的结果。
      // 注意这仍然不是真实客户端：复制运行时 + app.asar 同形的 file 夹具。
      const layout = file.layout;
      const layoutDump = JSON.stringify(layout);
      assert.ok(layout, '面板没有布局观测值：' + dump);
      // 硬要求 7：样式表确实生效了，而且不是页面自己插的。
      // 注意：不能拿 document.styleSheets 列举当证据 —— 内容脚本注入的样式表不在页面 CSSOM 里可见
      // （探针里 sheets 实测是空数组，见 dump）。真正的证据是 getComputedStyle 读到了只有 panel.css
      // 才写的那批声明（fixed / 12px 圆角 / grid 排布 / 2147483000 层），页面对 [data-moekoe-writable]
      // 一条规则都没有（#10 §7.1 实测 []）。
      assert.equal(layout.styles.position, 'fixed', layoutDump);
      assert.equal(layout.styles.display, 'grid', 'panel.css 的 grid 排布没生效：' + layoutDump);
      assert.ok(Number.parseFloat(layout.styles['z-index']) >= 1000, layoutDump);
      assert.equal(layout.parent, 'BODY', '面板的 DOM 位置不该变：' + layoutDump);
      assert.equal(layout.viewport.scrollY, 0, '页面被滚动了，可见性就不作数：' + layoutDump);
      // 硬要求 1：脱离文档流。fixed 元素不贡献文档高度，所以隐藏它前后 scrollHeight 不变。
      assert.equal(layout.scroll.withoutPanel, layout.scroll.withPanel, '面板参与了文档流：装上它把 body.scrollHeight 从 ' + layout.scroll.withPanel + ' 变成 ' + layout.scroll.withoutPanel);
      assert.equal(layout.scroll.restored, layout.scroll.withPanel, '隐藏再恢复没有回到原状：' + layoutDump);
      // 硬要求 2：第一屏可见。不做任何滚动，面板整个落在视口里，并且那一点上最上层的不是别人。
      assert.ok(layout.rect.top >= 0, '面板顶边在视口上方：' + layoutDump);
      assert.ok(layout.rect.bottom <= layout.viewport.innerHeight + 1, '面板底边超出视口：' + layoutDump);
      assert.ok(layout.rect.width > 200, '面板宽度不像个面板：' + layoutDump);
      assert.equal(layout.hit.inside, true, '面板中心点被别的元素盖住：' + layoutDump);
      // 硬要求 6：避开底部播放控制条（底边留 96px）与顶栏（顶边在页面内容之下但仍在视口内）。
      assert.ok(layout.viewport.innerHeight - layout.rect.bottom >= 88, '面板底边离视口底部太近，会压住播放控制条：' + layoutDump);
      // 硬要求 4：真的画出来了，而且主色不是写死的粉色。
      assert.notEqual(layout.styles.backgroundColor, 'rgba(0, 0, 0, 0)', '面板背景是透明的：' + layoutDump);
      // 边框宽度是设备像素比折算后的值（夹具里 1px 量到 0.8px），所以只判有边框且是实线。
      assert.equal(layout.styles['border-top-style'], 'solid', '面板没有边框：' + layoutDump);
      assert.ok(Number.parseFloat(layout.styles['border-top-width']) > 0, '面板边框宽度是 0：' + layoutDump);
      assert.ok(Number.parseFloat(layout.styles['border-radius']) >= 6, '面板没有圆角：' + layoutDump);
      const fontSizePx = Number.parseFloat(layout.styles['font-size']);
      assert.ok(fontSizePx > 0 && fontSizePx < 20, '字号不对：' + layoutDump);
      assert.ok(Number.parseFloat(layout.styles['padding-left']) >= 6, '面板没有内边距：' + layoutDump);
      assert.ok(layout.styles['box-shadow'] && layout.styles['box-shadow'] !== 'none', '面板没有阴影，浮不起来：' + layoutDump);
      assert.ok(!/rgb\(255,\s*192,\s*203\)|pink/i.test(layoutDump), '面板用了硬编码的粉色：' + layoutDump);
      // 硬要求 5：自身上限高度 + 歌曲区独立滚动。491 首塞进去，面板高度被 max-height 封住，不长成 12166px。
      assert.equal(layout.songs.overflowY, 'auto', layoutDump);
      assert.ok(layout.songs.maxHeightPx > 0 && layout.songs.maxHeightPx <= 640, '歌曲区没有高度上限：' + layoutDump);
      assert.equal(layout.filler.count, 491, layoutDump);
      assert.ok(layout.filler.songsScrollHeight > layout.filler.songsClientHeight, '491 首没有撑出滚动条：' + layoutDump);
      assert.ok(layout.filler.songsScrollHeight > 491 * 20, '491 行没有真的排出来（scrollHeight 太小）：' + layoutDump);
      const capPx = Number.parseFloat(layout.styles['max-height']);
      assert.ok(capPx > 0 && capPx <= 640, '面板自己没有高度上限：' + layoutDump);
      assert.ok(layout.filler.rectHeight <= capPx + 1, '491 首时面板超过了自身 max-height：' + layout.filler.rectHeight + ' > ' + capPx);
      assert.ok(layout.filler.heightDelta <= capPx, '面板高度随条数线性增长：' + layoutDump);
      // 硬要求 3：能收起（只剩把手），能再展开。
      assert.equal(layout.collapse.before, 'false', layoutDump);
      assert.equal(layout.collapse.after, 'true', '点「收起」没有切到 data-collapsed="true"：' + layoutDump);
      assert.equal(layout.collapse.handleVisible, true, '收起后看不到入口把手：' + layoutDump);
      assert.ok(layout.collapse.collapsedRectHeight < layout.rect.height, '收起后面板没变小：' + layoutDump);
      assert.equal(layout.collapse.handleHit, true, '收起后的把手被别的元素盖住：' + layoutDump);
      assert.deepEqual(layout.collapse.hiddenSiblings, [], '收起后还有别的东西露在外面：' + layoutDump);
      assert.equal(layout.collapse.restored, 'false', '点把手没有展开回来：' + layoutDump);
      assert.ok(Math.abs(layout.collapse.expandedRectHeight - layout.rect.height) <= 1, '展开后的高度和收起前不一致：' + layoutDump);
      assert.deepEqual(layout.collapse.keyboard, { collapsed: 'true', handled: true, focusedHandle: true }, layoutDump);
      // ---- 选取器浮层（#14）：宿主「播放全部」整份换队列之后才出现，确认之前一个列表都不写 ----
      const adopt = file.adopt;
      const adoptDump = JSON.stringify(adopt);
      assert.ok(adopt, '选取器观测缺失：' + dump);
      // 换队列用的是固定 1.7.2 dist 里 PlayerControl.exposed 的真实入口，不是合成钩子。
      assert.equal(adopt.swap.ok, true, '宿主播放全部入口失败：' + adoptDump);
      assert.ok(adopt.swap.before.length > 0, adoptDump);
      assert.notDeepEqual(adopt.swap.after, adopt.swap.before, '队列没有被整份换掉，后面的观测就不作数：' + adoptDump);
      // 要求 2a：整体替换要问；要求 1：出现这一刻还什么都没写。
      assert.ok(adopt.offer, '整份替换没有弹出选取器：' + JSON.stringify({ waitError: adopt.waitError, adoptDump }));
      assert.equal(adopt.offer.active, true, adoptDump);
      // 界面要求：列五个列表的**实际名称**与各自歌曲数。
      assert.deepEqual(adopt.offer.names, ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5'], adoptDump);
      assert.equal(adopt.offer.counts.length, 5, adoptDump);
      assert.deepEqual(adopt.offer.counts, file.ready.lists.map(list => list.count), '选取器里的歌曲数与面板不一致：' + adoptDump);
      assert.equal(adopt.layout.rowCount, 5, '选取器没有列出五个列表：' + adoptDump);
      for (let index = 0; index < 5; index += 1) {
        assert.equal(adopt.layout.rowTexts[index], adopt.offer.names[index] + ' (' + adopt.offer.counts[index] + ')', '选取器行文本不对：' + adoptDump);
      }
      // 界面要求：position: fixed 的独立浮层，压在面板之上，且不贡献文档高度（#13 的硬要求不被破坏）。
      assert.equal(adopt.layout.styles.position, 'fixed', '选取器不是 fixed 浮层：' + adoptDump);
      assert.equal(adopt.layout.parent, 'ASIDE', '选取器应该挂在同一个 aside 里：' + adoptDump);
      assert.equal(adopt.layout.insidePanel, true, adoptDump);
      assert.notEqual(adopt.layout.styles.backgroundColor, 'rgba(0, 0, 0, 0)', '选取器背景透明：' + adoptDump);
      assert.ok(Number.parseFloat(adopt.layout.styles['border-radius']) >= 6, '选取器没有圆角：' + adoptDump);
      assert.ok(Number.parseFloat(adopt.layout.panelZIndex) > 0, adoptDump);
      assert.ok(Number.parseFloat(adopt.layout.styles['z-index']) >= Number.parseFloat(adopt.layout.panelZIndex), '选取器被面板压在下面：' + adoptDump);
      assert.ok(adopt.layout.rect.width > 200, '选取器宽度不像个浮层：' + adoptDump);
      assert.ok(adopt.layout.rect.bottom <= layout.viewport.innerHeight + 1, '选取器超出视口底部：' + adoptDump);
      assert.equal(adopt.layout.scroll.hidden, adopt.layout.scroll.shown, '选取器参与了文档流：装上它把 body.scrollHeight 从 ' + adopt.layout.scroll.shown + ' 变成 ' + adopt.layout.scroll.hidden);
      assert.equal(adopt.layout.scroll.restored, adopt.layout.scroll.shown, '隐藏再恢复没有回到原状：' + adoptDump);
      assert.equal(adopt.layout.scroll.shown, layout.scroll.withPanel, '选取器出现后 body.scrollHeight 变了：' + adoptDump);
      assert.equal(adopt.layout.hit.inside, true, '选取器中心点被别的元素盖住：' + adoptDump);
      // 界面要求：取消路径明确（按钮 + Esc），确认按钮在没选列表时不可用。
      assert.equal(adopt.layout.cancelText, '取消', adoptDump);
      assert.equal(adopt.layout.confirmText, '同步到这个列表', adoptDump);
      assert.equal(adopt.layout.confirmDisabled, true, '还没选列表就能确认：' + adoptDump);
      assert.equal(adopt.offer.pick, null, adoptDump);
      assert.ok(String(adopt.layout.hintText || '').includes('覆盖'), '选取器没有说清楚会整份覆盖：' + adoptDump);
      // 界面要求：选取器里的键盘事件不冒到 document（宿主 PlayerControl 在冒泡阶段挂 keydown）。
      assert.deepEqual(adopt.layout.bubbledFromPicker, [], '选取器里的 keydown 冒到了 document，会触发播放器快捷键：' + adoptDump);
      assert.deepEqual(adopt.layout.bubbledFromBody, ['KeyX'], '反证失败：document 上的 keydown 本来就该收到，否则上面的空数组说明不了任何事：' + adoptDump);
      // 要求 1：弹出之后、点任何按钮之前，五个列表与落盘内容逐字节不变。
      // 原生播放 A 已经确认出声。承接前只允许这一格记录从空变成 A。
      const afterNativePlay = structuredClone(file.view.lists);
      afterNativePlay[0].record = 'A';
      assert.deepEqual(adopt.viewBefore.lists, afterNativePlay, '弹出选取器就动了列表：' + adoptDump);
      assert.equal(adopt.viewBefore.current, file.view.current, adoptDump);
      assert.equal(adopt.viewBefore.browsing, file.view.browsing, adoptDump);
      assert.equal(adopt.storeBefore, adopt.storeAfter, '取消之前/之后落盘内容变了：' + adoptDump);
      // Esc：关掉、留一句「已取消同步」、一个列表都没写。
      assert.ok(adopt.esc, '选取器没有可派发 Esc 的节点：' + adoptDump);
      // #17：弹出时弹窗必须能被聚焦（div 默认不可聚焦，元素级 keydown 就永远收不到键）。
      assert.equal(adopt.esc.tabIndex, -1, '选取器没有设 tabindex=-1，拿不到焦点：' + adoptDump);
      assert.equal(adopt.esc.focusInside, true, '选取器弹出后焦点不在它身上：' + JSON.stringify(adopt.esc));
      // #17：Esc 走的是 document 级监听——事件在 document.body 上派发（真机按键的路径），
      // 捕获阶段的监听把它吃掉，宿主那个冒泡阶段的替身监听器一条都收不到。
      assert.deepEqual(adopt.esc.reachedBubble, [], 'Esc 冒到了 document 冒泡阶段（宿主 PlayerControl 会当成快捷键）：' + JSON.stringify(adopt.esc));
      assert.equal(adopt.esc.prevented, true, 'Esc 没有被 preventDefault：' + JSON.stringify(adopt.esc));
      assert.ok(adopt.closed, 'Esc 没有关掉选取器：' + adoptDump);
      assert.equal(adopt.closed.active, false, 'Esc 之后选取器还开着：' + adoptDump);
      assert.ok(String(adopt.hintAfter || '').includes('已取消同步'), '取消了却没有留下提示：' + JSON.stringify({ hintAfter: adopt.hintAfter }));
      assert.deepEqual(adopt.viewAfter.lists, adopt.viewBefore.lists, '取消之后列表被改了：' + adoptDump);
      assert.equal(adopt.viewAfter.current, file.view.current, adoptDump);
      assert.equal(adopt.viewAfter.browsing, file.view.browsing, adoptDump);
      assert.deepEqual(adopt.escAfter, {
        before: 'false', collapsed: 'true', collapseReachedBubble: [], reachedBubble: ['Escape']
      }, 'Esc 应按选取器、列表、宿主的顺序处理：' + JSON.stringify(adopt.escAfter));
      // #16 现场的真实形状：焦点根本不在弹窗上。换第二次队列、把焦点丢回 body 再按 Esc，
      // 依然要能关，且落到存储里一个字节都不变。
      assert.equal(adopt.reswap.ok, true, '第二次整份替换失败：' + adoptDump);
      assert.ok(adopt.reopened, '第二次整份替换没有重新弹出选取器：' + JSON.stringify({ reopenError: adopt.reopenError }));
      assert.equal(adopt.reopened.active, true, adoptDump);
      assert.ok(adopt.escUnfocused, '焦点不在弹窗上时没有可派发 Esc 的节点：' + adoptDump);
      assert.equal(adopt.escUnfocused.nodeFocusedBefore, false, '这条用例的前提是焦点不在弹窗上：' + JSON.stringify(adopt.escUnfocused));
      assert.deepEqual(adopt.escUnfocused.reachedBubble, [], '焦点在 body 时 Esc 冒到了宿主那里：' + JSON.stringify(adopt.escUnfocused));
      assert.ok(adopt.reclosed, '焦点在 body 时 Esc 没有关掉选取器：' + JSON.stringify({ reclosed: adopt.reclosed }));
      assert.equal(adopt.reclosed.active, false, '焦点在 body 时 Esc 之后选取器还开着：' + adoptDump);
      assert.equal(adopt.storeReclosed, adopt.storeBefore, '焦点在 body 时取消却写进了存储：' + adoptDump);
      return;
    }
    if (scenario.startsWith('lists-natural-metadata')) {
      const { ends, requests, writes, deferred, refreshed } = result.naturalMetadata;
      assert.deepEqual(ends.map(song => song.hash), ['A', 'B', 'C', 'D']);
      for (const hash of ['B', 'C', 'D']) {
        assert.deepEqual(ends.find(song => song.hash === hash), {
          hash, observed: hash, artist: 'Fixture singer ' + hash, cover: true
        }, JSON.stringify({ ends, requests, writes, deferred, refreshed }));
      }
      assert.deepEqual(requests, [
        { hash: 'B', status: 200 },
        ...(scenario === 'lists-natural-metadata' ? [{ hash: 'C', status: 503 }] : []),
        { hash: 'C', status: 200 }, { hash: 'D', status: 200 }
      ]);
      assert.deepEqual(writes, ['B', 'C', 'D'].map(hash => ({ hash, applied: true })));
      if (scenario.endsWith('-slow-resolution')) assert.ok(deferred.includes('C'), 'the pending native song must defer the write');
      assert.equal(refreshed, null);
      return;
    }
    if (scenario === 'lists-resume-next-metadata') {
      assert.equal(result.metadataFollow.next, 'D');
      assert.deepEqual(result.metadataFollow.display, {
        artist: 'Fixture singer D', cover: true, visible: true, listScrolled: true, pageScroll: result.metadataFollow.pageScroll
      });
      return;
    }
    if (scenario.startsWith('lists-resume-next')) {
      const random = scenario.endsWith('-random');
      assert.equal(result.resumeNext.resumed, 'A');
      assert.equal(result.resumeNext.next, 'D', JSON.stringify(result.resumeNext));
      assert.deepEqual(result.resumeNext.queue, ['A', 'D']);
      assert.deepEqual(result.resumeNext.history, random ? ['C', 'B'] : []);
      assert.equal(result.resumeNext.mode, random ? '0' : '3');
      return;
    }
    if (writable) {
      const observed = result.lists;
      assert.equal(observed.ready.accountId, '900000001');
      // 五个列表，名字是默认名，首次启用把宿主原有队列整体归入列表 1。
      assert.equal(observed.ready.lists.length, 5);
      assert.deepEqual(observed.ready.lists.map(list => list.name), ['列表 1', '列表 2', '列表 3', '列表 4', '列表 5']);
      assert.deepEqual(observed.ready.lists.map(list => list.count), [2, 0, 0, 0, 0], JSON.stringify(observed.ready));
      assert.equal(observed.ready.imported.count, 2);
      assert.equal(observed.ready.imported.skipped, 0);
      // 首次导入本身没有起播：这一刻媒体启动次数是 0，宿主原有的播放没有被导入打断。
      assert.equal(observed.open.started, 0);
      // 页面世界没有扩展运行时，所以它根本到不了 Worker。
      assert.equal(observed.pageRuntime, false);
      // 同一页面里的形状正确消息仍能到达纯能力层：这是 #2 已记录的残留风险，等价于宿主自身能力。
      assert.equal(observed.forgery.append.ok, true);
      assert.deepEqual(observed.forgery.queueAfter, [...observed.forgery.queueBefore, 'C']);
      // 多一个字段的消息被拒绝应答。
      assert.equal(observed.forgery.malformedAnswered, false);
      // 点列表名称只浏览：浏览列表变了，当前列表没变，且这一下没有起播。
      assert.equal(observed.browse.browsing, 2);
      assert.equal(observed.browse.current, observed.ready.current ?? 0);
      assert.equal(observed.browse.effect, null);
      // 浏览这一下没有保存失败要报告（#2 的 clicked.saved.ok 在新面板里的等价断言）。
      assert.equal(observed.browse.save, null);
      assert.equal(observed.browse.startedAfter, observed.browse.startedBefore);
      // 空列表只提示。
      assert.equal(observed.emptyHint.effect.kind, 'hint');
      assert.equal(observed.emptyHint.startedAfter, observed.emptyHint.startedBefore);
      // 点某首歌：该列表成为当前列表，并且这首歌真的开始播（媒体事件 + 宿主当前曲）。
      assert.ok(observed.browsedSongs.length === 2, JSON.stringify(observed.browsedSongs));
      assert.equal(observed.choose.effect.kind, 'play');
      assert.equal(observed.choose.effect.hash, observed.choose.target);
      assert.deepEqual(observed.choose.started, [observed.choose.target]);
      assert.equal(observed.choose.hostCurrent, observed.choose.target);
      assert.equal(observed.choose.current, 0);
      // 宿主自己播另一首列表内的歌：当前列表的记录跟着走，浏览列表不被覆盖。
      assert.equal(observed.afterNative.record, observed.afterNative.played);
      assert.equal(observed.afterNative.browsing, 1);
      assert.equal(observed.afterNative.current, 0);
      // 重命名落在正在浏览的那个列表上。
      assert.equal(observed.renamed.name, '通勤');
      assert.equal(observed.renamed.browsing, 1);
      // 重载之后：不重复导入（列表 1 仍是首次导入的两首，而不是重载前队列里的三首），名字还在。
      assert.equal(observed.afterReload.accountId, '900000001');
      assert.equal(observed.afterReload.imported, null);
      assert.deepEqual(observed.afterReload.lists.map(list => list.count), [2, 0, 0, 0, 0], JSON.stringify(observed.afterReload));
      assert.equal(observed.afterReload.lists[1].name, '通勤');
      // 新页面把当前列表、浏览列表和五个列表名一起恢复；插件自己不许因为重载而开播（验收 2）。
      assert.deepEqual(observed.reload.after, observed.reload.before, 'a new page restores current, browsing and names');
      assert.equal(observed.reload.startedAfter, observed.reload.startedBefore, 'the plugin must not start playback on reload');
      assert.equal(observed.panelsAfterReload, 1);
      assert.equal(result.blockedRequests, 0);
      if (scenario === 'lists-account') {
        // 新账号拿到五个空列表，不继承老账号的任何东西。
        assert.equal(observed.account.other.accountId, '900000002');
        assert.deepEqual(observed.account.other.counts, [0, 0, 0, 0, 0]);
        // 切回老账号：它自己的列表与名字都回来了。
        assert.equal(observed.account.back.accountId, '900000001');
        assert.deepEqual(observed.account.back.counts, [2, 0, 0, 0, 0]);
        assert.equal(observed.account.back.name, '通勤');
      }
      if (scenario === 'writable-lifecycle') {
        const { before, after, seconds } = observed.idle;
        // 无论宿主怎么回收 Worker，存下的列表都要原样回来。
        assert.equal(before.ok, true);
        assert.equal(after.ok, true);
        assert.ok(seconds >= 45);
        // 观察值，不作断言：实例令牌变了就说明 Worker 真的重启过。
        assert.ok(typeof after.instance === 'string', JSON.stringify(observed.idle));
        if (after.instance === before.instance) assert.ok(after.answered > before.answered, JSON.stringify(observed.idle));
      }
      return;
    }
    if (scenario === 'file-reload') {
      assert.equal(result.file.protocol, 'file:');
      assert.deepEqual(result.file.queueAfter, ['TARGET_D']);
      assert.equal(result.file.controlsAfter, 1);
      assert.equal(result.file.firstAccount, '900000001');
      assert.equal(result.file.pendingSeeded, true);
      assert.deepEqual(result.file.nextPreparedHashes, ['TARGET_D']);
      assert.equal(result.accountId, '900000001');
      assert.equal(result.mediaAttempts, 0);
    }
    if (scenario === 'file-clear') {
      assert.equal(result.file.protocol, 'file:');
      assert.deepEqual(result.file.queueAfter, []);
      assert.equal(result.file.pendingSeeded, true);
      assert.equal(result.file.controlsAfter, 1);
      assert.equal(result.mediaAttempts, 0);
    }
    if (scenario === 'native-entry') {
      assert.equal(result.nativeEntry.surface.sandbox, true, 'the real preload, not a synthetic one, must own the surface');
      assert.deepEqual(result.nativeEntry.surface.top, ['electron', 'electronAPI', 'kugouapi']);
      assert.deepEqual([...result.nativeEntry.surface.kugou].sort(), ['generateNewDevice', 'getDevice', 'request']);
      assert.deepEqual([...result.nativeEntry.surface.nativeHost].sort(), ['getStatus', 'onMessage', 'send']);
      assert.equal(result.nativeEntry.surface.platform, 'win32');
      assert.equal(result.nativeEntry.surface.api.length, 20, JSON.stringify(result.nativeEntry.surface.api));
      assert.deepEqual(result.nativeEntry.started, ['A', 'D', 'A']);
      // The fixture is 8 s long here, so a next press at ~<3 s proves the press started D.
      const [, second, third] = result.nativeEntry.stamps;
      assert.ok(second.at > result.nativeEntry.nextSentAt && second.at < result.nativeEntry.nextSentAt + 3000, JSON.stringify(result.nativeEntry.stamps));
      assert.ok(third.at > result.nativeEntry.previousSentAt, JSON.stringify(result.nativeEntry.stamps));
      assert.equal(result.nativeEntry.afterNext.current, 'D');
      assert.equal(result.nativeEntry.afterNext.playing, true);
      assert.equal(result.nativeEntry.currentAfter, 'A');
      assert.deepEqual(result.nativeEntry.queueAfter, ['A', 'D']);
      assert.equal(result.nativeEntry.modeBefore, result.nativeEntry.modeAfter);
      assert.ok(result.nativeEntry.ipcRoutes.includes('/song/url'), JSON.stringify(result.nativeEntry.ipcRoutes));
      assert.equal(result.mediaAttempts, null);
      assert.equal(result.blockedRequests, 0);
      assert.equal(result.diagnosticControls, 1);
    }
    if (['ordinary-restore-random', 'ordinary-restore-list', 'ordinary-restore-single'].includes(scenario)) {
      const last = list => list[list.length - 1];
      assert.equal(result.ordinary.startsAfterEmpty, result.ordinary.startsBefore);
      assert.deepEqual(result.ordinary.started, ['A', 'D']);
      assert.ok(last(result.ordinary.probe).src.includes('track=D'), JSON.stringify(result.ordinary.probe));
      assert.ok(last(result.ordinary.probe).time < 0.5, `a restored song must start at its beginning, got ${last(result.ordinary.probe).time}`);
      assert.ok(last(result.ordinary.laterProbe).time > last(result.ordinary.probe).time);
      assert.equal(result.ordinary.playingAfter, true);
      assert.equal(result.ordinary.currentAfter, 'D');
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter, 'restoring a list must keep the playback mode');
      assert.equal(result.mediaAttempts, null);
    }
    if (scenario === 'ordinary-record-advance') {
      assert.deepEqual(result.ordinary.seeded.queue, ['D', 'C']);
      assert.equal(result.ordinary.recordWhenD.hash, 'D');
      // The record follows the song that really started after the natural advance.
      assert.equal(result.ordinary.started.includes('D'), true);
      assert.equal(result.ordinary.started.includes('C'), true);
      assert.equal(result.ordinary.recordAfterAdvance.hash, 'C');
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
      assert.equal(result.mediaAttempts, null);
    }
    if (scenario === 'ordinary-record-removal') {
      // Recorded song deleted: the following song takes over, else the previous one.
      assert.deepEqual(result.ordinary.seeded.two, ['A', 'D', 'C']);
      assert.equal(result.ordinary.droppedTwo.removed, 'D');
      assert.equal(result.ordinary.droppedTwo.recordAfter, 'C');
      assert.equal(result.ordinary.droppedTwo.length, 2);
      // [A, D] with D recorded: nothing follows, so the previous song takes over.
      assert.equal(result.ordinary.droppedFour.recordAfter, 'A');
      assert.equal(result.ordinary.droppedFour.length, 1);
      const last = list => list[list.length - 1];
      assert.ok(last(result.ordinary.probe).src.includes('track=C'), JSON.stringify(result.ordinary.probe));
      assert.ok(last(result.ordinary.probe).time < 0.5);
      assert.deepEqual(result.ordinary.started, ['A', 'C', 'A']);
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
      assert.equal(result.mediaAttempts, null);
    }
    if (scenario === 'ordinary-select-start') {
      const last = list => list[list.length - 1];
      const { beforeProbe, startProbe, laterProbe } = result.ordinary;
      assert.deepEqual(result.ordinary.started, ['A', 'D']);
      assert.ok(last(beforeProbe).src.includes('track=A'), JSON.stringify(beforeProbe));
      assert.ok(last(beforeProbe).time > 0.8, `the first song must really progress before the switch, got ${last(beforeProbe).time}`);
      assert.equal(last(beforeProbe).paused, false);
      assert.ok(last(startProbe).src.includes('track=D'), JSON.stringify(startProbe));
      assert.equal(last(startProbe).paused, false);
      assert.ok(last(startProbe).time < 0.5, `a designated song must start at its beginning, got ${last(startProbe).time}`);
      assert.ok(last(laterProbe).time > last(startProbe).time, JSON.stringify(laterProbe));
      assert.equal(result.ordinary.playingAfter, true);
      assert.equal(result.ordinary.currentAfter, 'D');
      assert.deepEqual(result.ordinary.queueAfter, ['A', 'D']);
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
    }
    if (scenario === 'ordinary-append') {
      // Identity follows the host hash for every source: the queue entry the host really keeps carries
      // `hash` and nothing else stable, and `localSong:<hash>` is the key of the host file-handle record.
      // The fixture also carries cacheKey/fileid, which belong to the local/cloud page objects, not to queue entries.
      assert.deepEqual(result.ordinary.before, ['online:PROTO_ONLINE_A', 'local:PROTO_LOCAL_A', 'cloud:PROTO_CLOUD_A']);
      assert.deepEqual(result.ordinary.after, ['online:PROTO_ONLINE_A', 'local:PROTO_LOCAL_A', 'cloud:PROTO_CLOUD_A', 'online:FIXTURE_ADDED']);
      assert.equal(result.ordinary.accountBefore, '900000001');
      assert.equal(result.ordinary.accountAfter, '900000001');
      assert.equal(result.ordinary.playingBefore, false);
      assert.equal(result.ordinary.playingAfter, false);
      assert.equal(result.ordinary.currentBefore, result.ordinary.currentAfter);
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
      assert.equal(result.ordinary.preparationRequests, 0);
    }
    if (scenario === 'ordinary-playing') {
      assert.deepEqual(result.ordinary.before, ['A', 'D']);
      assert.deepEqual(result.ordinary.after, ['A', 'D', 'FIXTURE_ADDED']);
      assert.deepEqual(result.ordinary.started, ['A']);
      assert.equal(result.ordinary.currentBefore, 'A');
      assert.equal(result.ordinary.currentAfter, 'A');
      assert.equal(result.ordinary.playingBefore, true);
      assert.equal(result.ordinary.playingAfter, true);
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
    }
    if (scenario === 'ordinary-sources') {
      assert.deepEqual(result.ordinary.started, [
        { hash: 'A', source: 'online' },
        { hash: 'local_FIXTURE', source: 'local' },
        { hash: 'CLOUD_X', source: 'cloud' }
      ]);
      assert.equal(result.ordinary.accountBefore, '900000001');
      assert.equal(result.ordinary.accountAfter, '900000001');
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
    }
    if (scenario === 'ordinary-collision') {
      assert.deepEqual(result.ordinary.started, [
        { hash: 'A', source: 'online' },
        { hash: 'A', source: 'cloud' }
      ]);
      assert.deepEqual(result.ordinary.queue, ['online:A', 'online:D']);
      assert.deepEqual(result.ordinary.current, { hash: 'A', source: 'cloud' });
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
    }
    if (scenario === 'ordinary-collision-next') {
      assert.deepEqual(result.ordinary.started, [
        { hash: 'A', source: 'online' },
        { hash: 'A', source: 'cloud' },
        { hash: 'A', source: 'cloud' }
      ]);
      assert.deepEqual(result.ordinary.queue, ['online:A', 'cloud:A', 'online:D']);
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
    }
    if (scenario === 'ordinary-mixed-next') {
      assert.deepEqual(result.ordinary.started, [
        { hash: 'A', source: 'online' },
        { hash: 'local_FIXTURE', source: 'local' },
        { hash: 'CLOUD_X', source: 'cloud' },
        { hash: 'D', source: 'online' }
      ]);
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
    }
    if (scenario === 'ordinary-rotation') {
      assert.deepEqual(result.ordinary.started, [
        { hash: 'A', source: 'online' },
        { hash: 'A', source: 'cloud' },
        { hash: 'D', source: 'online' },
        { hash: 'A', source: 'online' }
      ]);
      assert.deepEqual(result.ordinary.projectedQueue, ['cloud:A', 'online:D', 'online:A']);
      assert.equal(result.ordinary.modeAfter, '3');
    }
    if (scenario === 'ordinary-projection-sequence') {
      assert.deepEqual(result.ordinary.started, [
        { hash: 'A', source: 'online' },
        { hash: 'A', source: 'cloud' },
        { hash: 'D', source: 'online' }
      ]);
      assert.deepEqual(result.ordinary.queueDuring, ['online:D']);
      assert.deepEqual(result.ordinary.persistedDuring, ['online:D']);
      assert.deepEqual(result.ordinary.queueRestored, ['online:A', 'cloud:A', 'online:D']);
      assert.equal(result.ordinary.playingAfter, false);
      assert.equal(result.ordinary.modeAfter, '3');
    }
    if (scenario === 'ordinary-projection-loop') {
      assert.deepEqual(result.ordinary.started, [
        { hash: 'A', source: 'online' },
        { hash: 'A', source: 'cloud' },
        { hash: 'D', source: 'online' },
        { hash: 'A', source: 'online' }
      ]);
      assert.deepEqual(result.ordinary.queueRestored, ['online:A', 'cloud:A', 'online:D']);
      assert.equal(result.ordinary.modeAfter, '1');
    }
    if (scenario === 'ordinary-projection-previous') {
      assert.deepEqual(result.ordinary.started, [
        { hash: 'A', source: 'online' },
        { hash: 'A', source: 'cloud' },
        { hash: 'D', source: 'online' }
      ]);
      assert.equal(result.ordinary.modeAfter, '3');
    }
    if (scenario === 'ordinary-random-reorder') {
      assert.equal(result.ordinary.modeAfter, '0');
      assert.equal(result.ordinary.playingBeforeSort, true);
      assert.equal(result.ordinary.playingAfterSort, true);
      assert.equal(result.ordinary.currentBeforeSort, result.ordinary.currentAfterSort);
      assert.deepEqual(result.ordinary.queueAfterSort, ['D', 'A', 'C']);
      assert.notEqual(result.ordinary.started[3], result.ordinary.started[1]);
    }
    if (scenario === 'ordinary-clear') {
      assert.deepEqual(result.ordinary.started, ['A']);
      assert.deepEqual(result.ordinary.queueAfter, []);
      assert.equal(result.ordinary.playingAfter, false);
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
    }
    if (scenario === 'ordinary-random-reset') {
      assert.equal(result.ordinary.modeBefore, '0');
      assert.equal(result.ordinary.modeAfter, '0');
      assert.equal(result.ordinary.playingAfter, true);
      assert.equal(result.ordinary.currentBefore, result.ordinary.currentAfter);
      assert.equal(result.ordinary.startedBefore, result.ordinary.startedAfter);
      assert.deepEqual(result.ordinary.queueAfter, ['D', 'A', 'C']);
    }
    if (scenario === 'ordinary-account-stale') {
      assert.equal(result.ordinary.oldWriteRejected, true);
      assert.equal(result.ordinary.accountAfter, '900000002');
      assert.deepEqual(result.ordinary.started, ['A', 'B']);
      assert.equal(result.ordinary.currentAfter, 'B');
    }
    if (scenario === 'ordinary-account-reload') {
      assert.deepEqual(result.ordinary.started, ['A']);
      assert.equal(result.ordinary.accountAfter, '900000002');
      assert.equal(result.ordinary.playingAfter, false);
      assert.equal(result.ordinary.modeAfter, result.ordinary.modeBefore);
      assert.equal(result.ordinary.volumeAfter, result.ordinary.volumeBefore);
      assert.equal(result.ordinary.controlsAfter, 1);
      assert.equal(result.ordinary.listenersAfter, result.ordinary.listenersBefore);
      assert.equal(result.ordinary.oldFixtureList, 'A_LIST');
      assert.equal(result.ordinary.release.cancelled, 1);
      assert.equal(result.ordinary.currentAfter, 'A');
      assert.deepEqual(result.ordinary.queueAfter, ['A', 'D']);
    }
    if (scenario === 'ordinary-account-clean') {
      assert.deepEqual(result.ordinary.started, ['A']);
      assert.equal(result.ordinary.accountAfter, '900000002');
      assert.equal(result.ordinary.playingAfter, false);
      assert.equal(result.ordinary.currentAfter, '');
      assert.deepEqual(result.ordinary.queueAfter, []);
      assert.equal(result.ordinary.oldCurrentBackup, 'A');
      assert.equal(result.ordinary.currentStoredAfter, null);
      assert.equal(result.ordinary.oldFixtureList, 'A_LIST');
      assert.equal(result.ordinary.modeBefore, '3');
      assert.equal(result.ordinary.modeAfter, result.ordinary.modeBefore);
      assert.equal(result.ordinary.volumeBefore, '35');
      assert.equal(result.ordinary.volumeAfter, result.ordinary.volumeBefore);
      assert.equal(result.ordinary.controlsAfter, 1);
      assert.equal(result.ordinary.listenersAfter, result.ordinary.listenersBefore);
      assert.equal(result.ordinary.release.cancelled, 1);
    }
    if (scenario === 'ordinary-confirm-clear') {
      const { setup, afterOtherClear, deferred, deferredAfter } = result.ordinary;
      assert.deepEqual(setup.currentListBefore, ['A', 'D']);
      assert.equal(setup.recordBefore, 'D');
      assert.equal(setup.request.index, 2);
      assert.equal(setup.request.items, 2);
      assert.deepEqual(setup.otherClear, { itemsAfter: 0, recordAfter: null });
      // Clearing another list must leave the playing list alone.
      assert.equal(afterOtherClear.current, 'A');
      assert.equal(afterOtherClear.playing, true);
      assert.deepEqual(afterOtherClear.queue, ['A', 'D']);
      assert.equal(afterOtherClear.starts, 1);
      assert.equal(deferred.state, 'pending');
      assert.deepEqual(result.ordinary.cleared, { confirmed: { index: 2, items: 0, record: null }, items: [], record: null });
      // The plugin's own play intent was already outstanding when the user confirmed: it must be
      // refused before the host is called, so no song starts after the clear.
      assert.equal(deferredAfter.state, 'rejected');
      assert.match(deferredAfter.error, /播放意图已失效/);
      assert.deepEqual(result.ordinary.started, ['A']);
      assert.deepEqual(result.ordinary.queueAfter, []);
      assert.equal(result.ordinary.playingAfter, false);
      // Observed host behaviour, recorded rather than required: after pause+clearQueue the host still
      // reports the song it was last on as its current song even though the queue is empty. The
      // plugin's own playback record lives in the plugin layer, so this does not leak a record.
      assert.equal(result.ordinary.currentAfter, 'A');
      assert.ok(!result.ordinary.started.includes('B'), `a refused play must never start: ${JSON.stringify(result.ordinary.started)}`);
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
      assert.equal(result.mediaAttempts, null);
    }
    if (scenario === 'ordinary-clear-host-pending') {
      // Host semantics, recorded rather than required: clearQueue does not retract a request
      // the host already resolved. The plugin's own guarantee is the intent check above.
      assert.equal(result.ordinary.started[0], 'A');
      assert.ok(result.ordinary.started.length <= 2, JSON.stringify(result.ordinary.started));
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
      assert.equal(result.mediaAttempts, null);
    }
    if (scenario === 'ordinary-restore') {
      const last = list => list[list.length - 1];
      const { plan, startsBefore, startsAfterEmpty } = result.ordinary;
      assert.deepEqual(plan.empty, { kind: 'empty', hint: '列表为空' });
      assert.deepEqual(plan.recorded, { kind: 'record', hash: 'D' });
      assert.deepEqual(plan.firstOnly, { kind: 'first', hash: 'A' });
      assert.equal(startsAfterEmpty, startsBefore, `an empty list must only hint, not start media: ${JSON.stringify(result.ordinary.started)}`);
      assert.deepEqual(result.ordinary.started, ['A', 'D']);
      assert.ok(last(result.ordinary.probe).src.includes('track=D'), JSON.stringify(result.ordinary.probe));
      assert.ok(last(result.ordinary.probe).time < 0.5, `a restored song must start at its beginning, got ${last(result.ordinary.probe).time}`);
      assert.ok(last(result.ordinary.laterProbe).time > last(result.ordinary.probe).time, JSON.stringify(result.ordinary.laterProbe));
      assert.equal(result.ordinary.currentAfter, 'D');
      assert.equal(result.ordinary.playingAfter, true);
      assert.ok(result.ordinary.queueAfter.includes('A') && result.ordinary.queueAfter.includes('D'), JSON.stringify(result.ordinary.queueAfter));
      assert.equal(result.ordinary.modeBefore, result.ordinary.modeAfter);
    }
    if (scenario === 'ordinary-single-loop') {
      assert.equal(result.ordinary.modeBefore, '2');
      assert.equal(result.ordinary.modeAfter, '2');
      assert.equal(result.ordinary.currentAfter, 'A');
      assert.equal(result.ordinary.playingAfter, true);
      assert.deepEqual(result.ordinary.started, ['A']);
      assert.deepEqual(result.ordinary.queueAfter, ['A', 'D', 'FIXTURE_ADDED']);
    }
    if (['mismatch', 'asar-mismatch'].includes(scenario)) assert.equal(result.error, 'build, structure or account unavailable');
    else {
      assert.equal(result.accountId, '900000001');
      assert.deepEqual(result.sources, scenario === 'file-clear' ? { online: 0, local: 0, cloud: 0 } : scenario === 'file-reload' ? { online: 1, local: 0, cloud: 0 } : playbackScenarios.includes(scenario) ? { online: 2, local: 0, cloud: 0 } : { online: 1, local: 1, cloud: 1 });
      assert.equal(result.automaticArbitration, false);
    }
    assert.equal(result.mediaAttempts, playbackScenarios.includes(scenario) ? null : 0);
    assert.equal(result.runtime.electron, '42.11.18');
    assert.equal(result.runtime.loadedName, 'MoeKoe isolated diagnostic prototype');
    assert.equal(path.resolve(result.runtime.userData), path.resolve(profile));
    assert.equal(path.resolve(result.runtime.sessionData), path.resolve(profile, 'sessionData'));
    assert.equal(path.resolve(result.runtime.logs), path.resolve(profile, 'logs'));
    assert.equal(path.resolve(result.runtime.appPath), path.resolve(path.dirname(electron), 'resources', 'app'));
    assert.equal(result.blockedRequests, 0);
    assert.equal(result.diagnosticControls, 1);
    if (scenario === 'double') {
      assert.equal(result.afterDouble.ok, true);
      assert.equal(result.afterDouble.accountId, '900000001');
    }
    if (scenario === 'native-fifo') {
      assert.deepEqual(result.playback.started, ['A', 'B', 'C', 'D']);
      assert.deepEqual(result.playback.nativeOrder, ['A', 'C', 'B', 'D']);
      assert.deepEqual(result.playback.correctedOrder, ['A', 'B', 'C', 'D']);
      assert.equal(result.playback.modeBefore, '3');
      assert.equal(result.playback.modeAfter, '3');
    }
    if (scenario === 'native-clear') {
      assert.deepEqual(result.playback.started, ['A', 'B']);
      assert.deepEqual(result.playback.afterClear, []);
      assert.deepEqual(result.playback.rebuilt, ['D']);
      assert.deepEqual(result.playback.afterNext, ['D', 'B']);
      assert.equal(result.playback.modeBefore, '3');
      assert.equal(result.playback.modeAfter, '3');
    }
    if (scenario === 'native-select') {
      assert.deepEqual(result.playback.started, ['A', 'D', 'B']);
      assert.equal(result.playback.modeBefore, '3');
      assert.equal(result.playback.modeAfter, '3');
    }
    if (scenario === 'native-play-all') {
      assert.deepEqual(result.playback.started, ['A', 'D', 'B']);
      assert.equal(result.playback.modeBefore, '3');
      assert.equal(result.playback.modeAfter, '3');
    }
    if (scenario === 'native-switch') {
      assert.deepEqual(result.playback.started, ['A', 'D', 'B']);
      assert.equal(result.playback.modeBefore, '3');
      assert.equal(result.playback.modeAfter, '3');
    }
    if (scenario === 'native-remount') {
      assert.equal(result.playback.oldUnmounted, true);
      assert.equal(result.playback.newInstance, true);
      assert.equal(result.playback.externalIpcListenerSurvived, false);
      assert.deepEqual(result.playback.started, ['A']);
      assert.equal(result.playback.modeBefore, '3');
      assert.equal(result.playback.modeAfter, '3');
    }
    if (scenario === 'native-stale') {
      assert.equal(result.playback.oldUnmounted, true);
      assert.equal(result.playback.newInstance, true);
      assert.deepEqual(result.playback.started, ['A', 'B']);
      assert.deepEqual(result.playback.newQueue, ['D', 'B']);
      assert.equal(result.playback.modeBefore, '3');
      assert.equal(result.playback.modeAfter, '3');
    }
    if (scenario === 'native-reload') {
      context?.diagnostic(JSON.stringify(result.playback));
      assert.deepEqual(result.playback.started, ['A', 'D']);
      assert.deepEqual(result.playback.newQueue, ['D']);
      assert.equal(result.playback.modeBefore, '3');
      assert.equal(result.playback.modeAfter, '3');
      assert.equal(result.playback.controlsAfter, 1);
      assert.equal(result.playback.listenersBefore, 1);
      assert.equal(result.playback.listenersAfter, result.playback.listenersBefore);
      assert.ok(result.playback.reloadMs > 0);
      assert.ok(result.playback.holdObserved);
      assert.equal(result.playback.pendingQueued, true);
      assert.deepEqual(result.playback.release, { released: 0, cancelled: 1 });
      assert.equal(result.playback.volumeBefore, '35');
      assert.equal(result.playback.volumeAfter, '35');
    }
    if (scenario === 'native-reorder') {
      assert.deepEqual(result.playback.originalOrder, ['A', 'B', 'C', 'D']);
      assert.deepEqual(result.playback.editedOrder, ['A', 'C', 'B', 'D']);
      assert.equal(result.playback.playingBefore, true);
      assert.equal(result.playback.playingAfter, true);
      assert.deepEqual(result.playback.started, ['A', 'B']);
      assert.equal(result.playback.modeAfter, '3');
    }
    if (scenario === 'native-repeat') {
      assert.deepEqual(result.playback.queue, ['A', 'B', 'C', 'D']);
      assert.deepEqual(result.playback.started, ['A', 'B', 'C', 'B']);
      assert.equal(result.playback.playingAfterAdd, true);
      assert.equal(result.playback.modeAfter, '3');
    }
    if (scenario === 'boundary') {
      assert.deepEqual(result.boundary.silent, []);
      assert.deepEqual(result.boundary.button, []);
      assert.equal(result.boundary.interceptedClicks, 1);
      assert.ok(result.boundary.keyboard.some(route => ['/privilege/lite', '/song/url'].includes(route)));
    }
  } finally {
    server.kill();
    if (await fs.realpath(profile) !== realProfile) throw new Error('Fixture profile changed; refusing cleanup');
    await fs.rm(realProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
test('isolated MV3 diagnostic session reports synthetic account and three sources without enabling playback', { timeout: 60000 }, () => sessionTest());
test('session ignores a malformed page response containing an extra field', { timeout: 60000 }, () => sessionTest('attack'));
test('session rejects an unrecognized production script before reading account or queue', { timeout: 60000 }, () => sessionTest('mismatch'));
test('reloading the fixture leaves one usable diagnostic control', { timeout: 60000 }, () => sessionTest('reload'));
test('double clicking preserves the successful diagnostic after the timeout window', { timeout: 60000 }, () => sessionTest('double'));
// 13 条历史「原生待播」现场（#45）：2026-11 用户取消插件待播后整批跳过，只当证据留着。
// 它们不再永久跳过，但也不进 `test:all`：默认照旧跳过（skip 数仍是 13），`npm run test:retired`
// 打开跳过开关并用 `retired: ` 前缀过滤，只跑这 13 条。node 的 `--test-name-pattern` 只决定
// 「跑不跑」，不解除用例里写死的 skip，所以两个机制都要（开关在 test/retired-sessions.mjs）。
const retiredPending = process.env.MOEKOE_RETIRED_SESSIONS === '1'
  ? { timeout: 60000 }
  : { timeout: 60000, skip: '用户已取消插件待播，保留历史证据但停止实验（#45：npm run test:retired 单独跑）' };
test('retired: blocking the native next button does not control a keyboard next in the same session', retiredPending, () => sessionTest('boundary'));
test('retired: online native next can play A B C D in sequential mode when queue order is corrected', retiredPending, () => sessionTest('native-fifo'));
test('retired: clearing the native queue and rebuilding it can leave an old next song playable', retiredPending, () => sessionTest('native-clear'));
test('retired: native song selection does not clear the previously scheduled song', retiredPending, () => sessionTest('native-select'));
test('retired: native play all does not clear the previously scheduled song', retiredPending, () => sessionTest('native-play-all'));
test('retired: replacing the queue and playing another list does not clear the previously scheduled song', retiredPending, () => sessionTest('native-switch'));
test('retired: rebuilding the player removes another listener on a native playback channel', retiredPending, () => sessionTest('native-remount'));
test('retired: an old in-flight song can start after player reconstruction', retiredPending, () => sessionTest('native-stale'));
test('retired: reloading the fixture discards a delayed song request before explicitly playing the new queue', retiredPending, context => sessionTest('native-reload', context));
test('retired: reordering the visible queue cannot reorder the native pending FIFO', retiredPending, () => sessionTest('native-reorder'));
test('retired: adding an already pending song appends it again to the native FIFO', retiredPending, () => sessionTest('native-repeat'));
test('the current localhost-only diagnostic does not inject into the isolated production file page', { timeout: 60000 }, () => sessionTest('file-original'));
test('a test-scoped file diagnostic can report the synthetic production session', { timeout: 60000 }, () => sessionTest('file-adapted'));
test('a narrowed file match reaches the isolated production-shaped page', { timeout: 60000 }, () => sessionTest('file-narrow'));
test('the narrowed diagnostic reaches the unmodified asar file page with a synthetic preload', { timeout: 60000 }, () => sessionTest('asar-file'));
test('the unmodified asar file diagnostic rejects a wrong expected fingerprint', { timeout: 60000 }, () => sessionTest('asar-mismatch'));
test('removing and reloading the diagnostic extension cleans the refreshed ASAR page', { timeout: 60000 }, () => sessionTest('asar-extension-lifecycle'));
test('the prototype match pattern is origin-string specific and does not cover the host localhost origin', { timeout: 90000 }, () => sessionTest('host-origin'));
test('retired: the isolated file session can reload a prepared target without attempting playback', retiredPending, () => sessionTest('file-reload'));
test('retired: the isolated file session can reload an empty queue without attempting playback', retiredPending, () => sessionTest('file-clear'));
test('the real extracted preload plus the host native next/previous channels drive the ordinary queue', { timeout: 90000 }, () => sessionTest('native-entry'));
test('the playback bar advances through the restored plugin list while another list is browsed', { timeout: 60000 }, () => sessionTest('lists-resume-next'));
test('restoring a plugin list resets the old shuffle indices and keeps shuffle enabled', { timeout: 60000 }, () => sessionTest('lists-resume-next-random'));
test('native shuffle fills the playback bar and reveals the song in a long plugin list', { timeout: 60000 }, () => sessionTest('lists-resume-next-metadata'));
test('natural playback recovers from one metadata failure without reloading', { timeout: 60000 }, () => sessionTest('lists-natural-metadata'));
test('natural playback updates metadata while unrelated DOM changes continue', { timeout: 60000 }, () => sessionTest('lists-natural-metadata-busy-dom'));
test('natural playback keeps metadata after slow native song resolution', { timeout: 60000 }, () => sessionTest('lists-natural-metadata-slow-resolution'));
test('confirming a clear stops playback, drops content and records, keeps the mode, and an in-flight request never starts', { timeout: 60000 }, () => sessionTest('ordinary-confirm-clear'));
test('the host itself completes a playback request it already resolved even after the queue is cleared', { timeout: 60000 }, () => sessionTest('ordinary-clear-host-pending'));
test('restoring a list starts the recorded song from its beginning and only hints on an empty list', { timeout: 60000 }, () => sessionTest('ordinary-restore'));
for (const mode of [['ordinary-restore-random', 'random'], ['ordinary-restore-list', 'list loop'], ['ordinary-restore-single', 'single loop']]) {
  test(`restoring a list starts the recorded song in ${mode[1]} mode and keeps that mode`, { timeout: 60000 }, () => sessionTest(mode[0]));
}
test('the playback record follows the song that really advanced after a restore', { timeout: 60000 }, () => sessionTest('ordinary-record-advance'));
test('removing the recorded song falls back to the next song, else the previous one, and that song really starts', { timeout: 60000 }, () => sessionTest('ordinary-record-removal'));
test('selecting a designated song starts it at its beginning without disturbing the list', { timeout: 60000 }, () => sessionTest('ordinary-select-start'));
test('appending an ordinary online entry preserves three source identities and paused state', { timeout: 60000 }, () => sessionTest('ordinary-append'));
test('appending an ordinary entry does not interrupt the current local synthetic audio', { timeout: 60000 }, () => sessionTest('ordinary-playing'));
test('the production player starts distinct online local and cloud fixture sources', { timeout: 60000 }, () => sessionTest('ordinary-sources'));
test('same-hash cloud playback does not create a distinct native queue entry', { timeout: 60000 }, () => sessionTest('ordinary-collision'));
test('same-hash online and cloud entries can repeat the cloud source under native sequential advance', { timeout: 60000 }, () => sessionTest('ordinary-collision-next'));
test('distinct-source ordinary queue advances through online local cloud online in order', { timeout: 60000 }, () => sessionTest('ordinary-mixed-next'));
test('rotating the same-hash host queue after cloud playback breaks sequential stop at the original end', { timeout: 60000 }, () => sessionTest('ordinary-rotation'));
test('a scoped current-song projection can stop after the original sequential end', { timeout: 60000 }, () => sessionTest('ordinary-projection-sequence'));
test('a scoped current-song projection can keep the original list loop order', { timeout: 60000 }, () => sessionTest('ordinary-projection-loop'));
test('sequential suffix projection changes native previous-song behavior', { timeout: 60000 }, () => sessionTest('ordinary-projection-previous'));
test('sorting the ordinary queue keeps audio playing but changes random previous history', { timeout: 60000 }, () => sessionTest('ordinary-random-reorder'));
test('pausing and clearing an ordinary playing queue stops the isolated session', { timeout: 60000 }, () => sessionTest('ordinary-clear'));
test('selecting the active random mode after ordinary sorting keeps the current audio', { timeout: 60000 }, () => sessionTest('ordinary-random-reset'));
test('account generation rejects an old list write while a host playback request can still finish', { timeout: 60000 }, () => sessionTest('ordinary-account-stale'));
test('a synthetic account switch reload discards the old document playback request', { timeout: 60000 }, () => sessionTest('ordinary-account-reload'));
test('synthetic account switch with an owned current-song cleanup reloads idle', { timeout: 60000 }, () => sessionTest('ordinary-account-clean'));
test('ordinary append leaves the current track looping in single-song mode', { timeout: 60000 }, () => sessionTest('ordinary-single-loop'));
test('a writable write needs the click on the extension own node, and page messages cannot reach the worker', { timeout: 120000 }, () => sessionTest('writable-append', undefined, { writable: true }));
test('the first enable files the host queue into list one and a reload never imports it twice', { timeout: 120000 }, () => sessionTest('lists-first-import'));
test('browsing a list never starts a song while clicking a song really starts it', { timeout: 120000 }, () => sessionTest('lists-choose'));
test('each account keeps its own five lists across an account switch and a reload', { timeout: 120000 }, () => sessionTest('lists-account'));
test('a signed-out enable shows no lists and leaves the host playing, then the first sign-in files the queue once', { timeout: 120000 }, () => sessionTest('lists-signed-out'));
test('the hosting online menu gets one appended item, five real list names and never leaks a key to the player', { timeout: 150000 }, () => sessionTest('lists-online-menu'));
test('a queue with local and cloud entries keeps their sources, refuses a missing local file without dropping it, and plays the cloud one', { timeout: 150000 }, () => sessionTest('lists-sources'));
test('a cloud resolve still in flight when the account switches is rejected as stale and does not repaint the record', { timeout: 150000 }, () => sessionTest('lists-cloud-account'));
test('the stored lists survive the worker being left idle for 45 seconds and report whether it restarted', { timeout: 180000 }, () => sessionTest('writable-lifecycle', undefined, { writable: true, sessionTimeoutMs: 150000 }));
test('the writable extension injects into the production-shaped file:// main window and round-trips the capability layer and the worker', { timeout: 150000 }, () => sessionTest('lists-file-host', undefined, { sessionTimeoutMs: 120000 }));
test('the lyrics window (same dist, #lyrics) gets no panel, no bridge and no capability answer', { timeout: 150000 }, () => sessionTest('lists-file-lyrics', undefined, { sessionTimeoutMs: 120000 }));

test('playlist detail Play keeps the current audio running until the replacement is confirmed', { timeout: 60000 }, () => sessionTest('lists-playlist-play'));

test('production-shaped file with an unknown digest still runs the real 1.7.3 player', { timeout: 60000 },
  () => sessionTest('lists-file-host', undefined, { changedDigest: true }));

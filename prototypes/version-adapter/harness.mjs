import { verifyBuild, connectHost, describeSong, accountLists } from './adapter.mjs';
import { nativeMenuProbe } from './menu-probe.mjs';
const frame = document.getElementById('fixture');
const result = document.getElementById('result');
let adapter, lists, menuProbe;
const show = value => result.textContent = JSON.stringify(value, null, 2);
const guarded = fn => async () => { try { await fn(); } catch (e) { show({ ok: false, error: e.message, fixtureErrors: frame.contentWindow.__prototypeSandbox?.errors }); } };
const tick = () => new Promise(resolve => setTimeout(resolve, 40));
document.getElementById('boundary').onclick = guarded(async () => {
  if (!adapter) throw new Error('请先检查生产运行时');
  if (!frame.contentWindow.__prototypeSandbox?.synthetic) throw new Error('仅可在合成测试环境运行');
  const before = frame.contentWindow.__prototypeSandbox.requests.length;
  let wrapperCalls = 0;
  const restore = [];
  for (const name of ['addSongToQueue', 'addLocalMusicToQueue', 'addCloudMusicToQueue']) {
    const original = adapter.player[name];
    function wrapped(...args) { wrapperCalls++; return Reflect.apply(original, this, args); }
    adapter.player[name] = wrapped;
    restore.push(() => { if (adapter.player[name] === wrapped) adapter.player[name] = original; });
  }
  try {
    const next = frame.contentDocument.querySelector('button[title="下一首"]');
    if (!next) throw new Error('未定位原生下一首按钮');
    next.click();
    await new Promise(resolve => setTimeout(resolve, 160));
    const sandbox = frame.contentWindow.__prototypeSandbox;
    const nativeRequests = sandbox.requests.slice(before);
    show({ observed: true, nativeNextInvoked: true, exposedWrapperCalls: wrapperCalls, nativePreparationRequests: nativeRequests, mediaAttempts: sandbox.mediaAttempts, P4: wrapperCalls === 0 && nativeRequests.length > 0 ? 'BLOCKED：原生下一首绕过exposed包装，未取得统一仲裁' : 'INCONCLUSIVE：本次环境不足以判断', fullFeatureReady: false, fixtureResetAfterProbe: true });
  } finally {
    restore.forEach(fn => fn()); menuProbe?.dispose(); adapter?.dispose(); adapter = null;
    // Discard this test frame before the native 3-second failure retry can run.
    result.dataset.hold = 'true';
    frame.src = '/fixture/#/';
  }
});
document.getElementById('suite').onclick = guarded(async () => {
  menuProbe?.dispose(); adapter?.dispose();
  const checks = [];
  const check = (name, condition) => { checks.push({ name, passed: Boolean(condition) }); if (!condition) throw new Error('隔离验证失败：' + name); };
  const proof = await verifyBuild(frame.contentDocument, async url => (await fetch(url)).arrayBuffer());
  adapter = connectHost(frame.contentDocument, proof);
  check('实际生产前端指纹与活动组件定位', adapter.capabilities().fingerprint);
  adapter.auth.setData({ UserInfo: { userid: 900000001, nickname: '测试账号 A' } }); await tick();
  const raw = adapter.rawQueue();
  check('完整队列含在线、本地、云盘来源', new Set(raw.map(s => describeSong(s).source)).size === 3);
  raw.push({ hash: 'NOT_WRITTEN' });
  check('读取快照不替换宿主队列', adapter.rawQueue().length === 3);
  lists = accountLists(adapter);
  const leaseA = lists.lease();
  lists.add(0, { hash: 'ACCOUNT_A_SONG' }, leaseA);
  adapter.auth.setData({ UserInfo: { userid: 900000002, nickname: '测试账号 B' } });
  await tick();
  check('直接修改生产Pinia会同步更新账号代次', adapter.account().generation === leaseA.generation + 1);
  check('新账号为独立5个空列表', lists.counts().length === 5 && lists.counts().every(n => n === 0));
  let staleRejected = false;
  try { lists.add(1, { hash: 'OLD_ASYNC_RESULT' }, leaseA); } catch { staleRejected = true; }
  check('拒绝旧账号异步写入', staleRejected);
  adapter.auth.setData({ UserInfo: { userid: Number(leaseA.id), nickname: '测试账号 A' } });
  await tick();
  check('切回原账号恢复其内存列表', lists.counts()[0] === 1);
  adapter.auth.clearData(); await tick();
  check('生产退出方法触发未登录状态', adapter.account().id === null);
  adapter.auth.setData({ UserInfo: { userid: 900000001, nickname: '测试账号 A' } }); await tick();
  const owner = adapter.components().find(c => c.type?.__name === 'ContextMenu');
  if (!owner) throw new Error('测试首页没有原生菜单实例');
  const original = owner.exposed.openContextMenu;
  let selection;
  menuProbe = nativeMenuProbe(adapter, frame.contentDocument, value => {
    selection = value;
    if (!value.rejected) lists.add(value.index, value.song, value.lease);
  });
  owner.exposed.openContextMenu(new frame.contentWindow.MouseEvent('contextmenu', { clientX: 400, clientY: 100 }), { FileHash: 'FIXTURE_MENU_HASH', OriSongName: '虚构菜单歌曲' });
  await tick();
  const item = frame.contentDocument.querySelector('[data-moekoe-prototype-menu]');
  check('挂接真实原生菜单而非替换菜单', item?.closest('.context-menu') && item.parentElement.children.length > 1);
  check('右侧子菜单包含5个列表', item.querySelectorAll('button').length === 5);
  item.dispatchEvent(new frame.contentWindow.MouseEvent('mouseenter'));
  check('悬停展开到父菜单右侧', item.querySelector('ul').style.left === '100%' && !item.querySelector('ul').hidden);
  const callsBeforeMenuKey = frame.contentWindow.__prototypeSandbox.requests.length;
  item.dispatchEvent(new frame.contentWindow.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  await tick();
  check('菜单方向键不传播到播放器快捷键', frame.contentWindow.__prototypeSandbox.requests.length === callsBeforeMenuKey);
  item.querySelectorAll('button')[1].click();
  check('正确捕获原菜单歌曲身份与目标列表', selection?.index === 1 && selection.song.FileHash === 'FIXTURE_MENU_HASH' && lists.counts()[1] === 1);
  adapter.auth.setData({ UserInfo: { userid: 900000002, nickname: '测试账号 B' } }); await tick();
  item.querySelectorAll('button')[2].click();
  check('账号切换后旧菜单不能写入新账号', selection?.rejected === 'stale-context' && lists.counts().every(n => n === 0));
  menuProbe.dispose();
  check('清理后恢复原函数且无注入残留', owner.exposed.openContextMenu === original && !frame.contentDocument.querySelector('[data-moekoe-prototype-menu]'));
  let buildRejected = false;
  try { connectHost(frame.contentDocument, { hash: 'unverified' }); } catch { buildRejected = true; }
  check('错误构建指纹拒绝接管', buildRejected);
  check('验证未尝试音频播放', frame.contentWindow.__prototypeSandbox.mediaAttempts === 0);
  const unavailable = ['onSongEnd', 'playSongFromQueue', 'audio', 'NextSong'].filter(name => !(name in adapter.player));
  show({ ok: true, passed: checks.length, checks, source: '实际安装包的未修改生产JS + 合成状态', gateResults: { G1: '隔离环境已验证身份与账号代次；实际客户端待测', G2: '在线原生菜单挂接通过；本地云盘不新增菜单', G3: '完整三来源快照读取通过；真实播放和写入未验证', playback: '插件待播已取消；普通队列与账号在途播放仍待验证' }, unavailablePlaybackHooks: unavailable, mediaAttempts: frame.contentWindow.__prototypeSandbox.mediaAttempts, externalMusicRequests: 0, fullFeatureReady: false });
});
document.getElementById('probe').onclick = guarded(async () => {
  menuProbe?.dispose(); adapter?.dispose();
  const proof = await verifyBuild(frame.contentDocument, async url => (await fetch(url)).arrayBuffer());
  adapter = connectHost(frame.contentDocument, proof);
  lists = accountLists(adapter);
  show({ ok: true, ...adapter.capabilities(), accountGeneration: adapter.account().generation, queueCount: adapter.rawQueue().length, mediaAttempts: frame.contentWindow.__prototypeSandbox.mediaAttempts });
});
document.getElementById('identity').onclick = guarded(async () => {
  if (!adapter) throw new Error('请先检查生产运行时');
  const before = adapter.account();
  const oldLease = lists.lease();
  lists.add(0, { hash: 'FIXTURE_LIST_SONG', name: '原型账号列表条目' }, oldLease);
  const afterId = before.id === '900000001' ? 900000002 : 900000001;
  adapter.auth.setData({ UserInfo: { userid: afterId, nickname: '原型虚构账号' } });
  await Promise.resolve();
  const after = adapter.account();
  let rejected = false;
  try { lists.add(1, { hash: 'STALE_OPERATION' }, oldLease); } catch { rejected = true; }
  show({ ok: after.generation === before.generation + 1 && rejected, accountChanged: before.id !== after.id, generation: after.generation, currentAccountListCounts: lists.counts(), staleWriteRejected: rejected, credentialValuesExposed: false });
});
document.getElementById('queue').onclick = guarded(async () => {
  if (!adapter) throw new Error('请先检查生产运行时');
  const queue = adapter.rawQueue().map(describeSong);
  show({ ok: true, fixtureQueue: queue, completeQueueRead: true, queueWritten: false, mediaAttempts: frame.contentWindow.__prototypeSandbox.mediaAttempts });
});
document.getElementById('native-menu').onclick = guarded(async () => {
  if (!adapter) throw new Error('请先检查生产运行时');
  menuProbe?.dispose();
  menuProbe = nativeMenuProbe(adapter, frame.contentDocument, ({ index, song, lease, rejected }) => {
    if (rejected) return show({ ok: false, rejected });
    lists.add(index, song, lease);
    show({ ok: true, nativeMenuObjectCaptured: true, selectedList: index + 1, fixtureSong: describeSong(song), currentAccountListCounts: lists.counts(), hostQueueWritten: false, mediaAttempts: frame.contentWindow.__prototypeSandbox.mediaAttempts });
  });
  const owner = adapter.components().find(c => c.type?.__name === 'ContextMenu');
  owner.exposed.openContextMenu(new frame.contentWindow.MouseEvent('contextmenu', { clientX: 400, clientY: 100, bubbles: true }), { FileHash: 'FIXTURE_MENU_HASH', OriSongName: '原型歌手 - 原型菜单歌曲', timeLength: 60 });
  show({ ok: true, nativeMenuInstances: menuProbe.count, note: '已打开真实原生菜单；悬停或展开新增项，选择一个列表', mediaAttempts: frame.contentWindow.__prototypeSandbox.mediaAttempts });
});
document.getElementById('dispose').onclick = () => {
  menuProbe?.dispose();
  const remaining = frame.contentDocument.querySelectorAll('[data-moekoe-prototype-menu]').length;
  adapter?.dispose(); adapter = null;
  show({ ok: remaining === 0, disposed: true, remainingInjectedItems: remaining, clientModified: false });
};
frame.addEventListener('load', () => { if (!result.dataset.hold) show({ fixtureReady: true, next: '点击检查生产运行时', network: 'stubbed', media: 'blocked' }); });

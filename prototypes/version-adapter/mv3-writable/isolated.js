// Trusted UI layer. The panel, the list names, the songs and the user's click all live in this
// isolated world; anything that arrives through window messages is untrusted data and is never
// used as an instruction. A write only happens for a click on this extension's own node.
//
// 会话与持久化在 lists-bundle.js（build-isolated.mjs 从 adapter.mjs / list-store.mjs /
// isolated-lists.mjs 生成）：MAIN 世界只有能力层（snapshot/play/pause），Worker 才有存储权。
(() => {
  'use strict';
  if (location.hostname !== '127.0.0.1' || document.querySelector('[data-moekoe-writable]')) return;
  const api = globalThis.__moekoeLists;
  if (!api || typeof api.createLists !== 'function') return;

  const box = document.createElement('aside');
  box.dataset.moekoeWritable = '';
  const label = document.createElement('span'); label.textContent = '列表';
  const hint = document.createElement('p');
  const rows = document.createElement('div');
  const songs = document.createElement('div');
  const nameInput = document.createElement('input');
  nameInput.placeholder = '新名称';
  const renameButton = document.createElement('button'); renameButton.textContent = '重命名当前浏览的列表';
  const refreshButton = document.createElement('button'); refreshButton.textContent = '刷新';
  const output = document.createElement('output');
  box.append(label, hint, rows, songs, nameInput, renameButton, refreshButton, output);
  // 面板不在这里挂载：未登录时列表功能不启用，页面上不该出现列表（规格 7）。
  // 只有确认宿主已经登录，才把它挂上（见下面的 start 与 mount）。
  let mounted = false;
  const mount = () => {
    if (mounted) return;
    mounted = true;
    document.body.append(box);
  };

  let pending = null;
  let ui = null;
  let view = null;
  let closed = false;
  let timer = null;
  const delay = ms => new Promise(resolve => { timer = setTimeout(resolve, ms); });

  const capability = (action, payload) => new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => { if (pending?.id === id) pending = null; reject(new Error('bridge timeout')); }, 5000);
    pending = { id, timer, resolve, reject };
    window.postMessage({ channel: 'moekoe-capability-request', id, action, payload }, location.origin);
  });

  const validResponse = value => value && typeof value === 'object' && value.channel === 'moekoe-capability-response'
    && typeof value.id === 'string' && value.result && typeof value.result === 'object'
    && (value.result.ok === false ? typeof value.result.error === 'string' : value.result.ok === true && typeof value.result.accountId === 'string' && Array.isArray(value.result.queue));

  const receive = event => {
    const m = event.data;
    if (event.source !== window || event.origin !== location.origin || !pending || !validResponse(m) || m.id !== pending.id) return;
    const { timer, resolve } = pending; clearTimeout(timer); pending = null; resolve(m.result);
  };
  window.addEventListener('message', receive);

  const worker = message => chrome.runtime.sendMessage(message);

  // 会话只给出播放意图；真正开播由本层经能力层执行，并如实回报结果（规格 16）。
  // 交出去的是持久化描述本身（不猜来源、不带 File），能力层按 source 决定走哪个宿主入口。
  const perform = async effect => {
    if (!effect) return null;
    if (effect.kind === 'hint') return { kind: 'hint', hint: effect.hint };
    const item = effect.item;
    const played = await capability('play', { source: item.source, id: item.id, hash: item.hash, name: item.name });
    return played.ok === true ? { kind: 'play', hash: item.hash } : { kind: 'failed', error: played.error };
  };

  const paint = () => {
    if (!view || view.ok !== true) return;
    rows.replaceChildren(...view.lists.map(list => {
      const row = document.createElement('div');
      const name = document.createElement('button');
      name.textContent = (list.index === view.current ? '* ' : '') + (list.index === view.browsing ? '> ' : '') + list.name + ' (' + list.count + ')';
      // 点列表名称：只浏览。不切歌，也不改当前列表。
      name.addEventListener('click', () => { void command(() => ui.browse(list.index)); });
      const resume = document.createElement('button');
      resume.textContent = '从上次歌曲播放';
      resume.addEventListener('click', () => { void command(() => ui.resume(list.index)); });
      row.append(name, resume);
      return row;
    }));
    songs.replaceChildren(...view.items.map(item => {
      const button = document.createElement('button');
      button.textContent = '• ' + (item.name || item.id);
      // 点某首歌才把该列表设为当前列表，并从这首开始播放。
      button.addEventListener('click', () => { void command(() => ui.choose(view.browsing, item)); });
      return button;
    }));
    // 保存失败必须让用户看见，而不是静默丢掉一次写入。
    hint.textContent = view.save ? '保存失败：' + view.save : (view.imported ? '已把当前队列导入列表 1：' + view.imported.count + ' 首' : '');
  };

  // 命令串行排队：先点的先生效，后点的等前面做完再执行。
  // 这里不能用「忙就丢掉这次点击」——用户点了列表名却毫无反应，等于把操作吞了。
  let queue = Promise.resolve();
  const command = next => {
    queue = queue.then(async () => {
      try {
        const result = await next();
        if (result.ok !== true) { output.textContent = JSON.stringify(result); box.dataset.view = JSON.stringify(result); return; }
        view = { ...result, effect: await perform(result.effect) };
        paint();
        box.dataset.view = JSON.stringify({
          accountId: view.accountId, current: view.current, browsing: view.browsing,
          lists: view.lists, effect: view.effect, save: view.save, hint: hint.textContent
        });
      } catch (error) {
        box.dataset.view = JSON.stringify({ ok: false, error: String(error && error.message || error) });
      }
    });
    return queue;
  };

  renameButton.addEventListener('click', () => {
    if (!view || view.ok !== true) return;
    const next = nameInput.value;
    nameInput.value = '';
    void command(() => ui.rename(view.browsing, next));
  });
  // 刷新：重取宿主快照并记录宿主自己播到哪首；不改当前列表，也不改浏览列表。
  // 顺便把 Worker 的实例令牌与应答计数放出来（只在内存里），好让隔离场景看得出 Worker 被回收过。
  refreshButton.addEventListener('click', () => {
    if (!ui) return;
    void command(async () => {
      try { box.dataset.probe = JSON.stringify(await worker({ action: 'alive', accountId: view.accountId })); } catch { box.dataset.probe = JSON.stringify({ ok: false }); }
      return ui.refresh();
    });
  });

  const probe = async () => {
    try { return await worker({ action: 'alive', accountId: view.accountId }); } catch { return { ok: false }; }
  };

  // 未登录就启用插件时，列表功能不启用：不建列表、不显示面板、不接管任何播放入口。
  // 登录是宿主自己的事，隔离世界订阅不到页面 Store，只能轮询只读快照来发现「已经登录了」。
  // 真实客户端登录后多半会重载页面（新页面会重新注入），轮询只是兜底路径；这一点标注为待验证。
  const POLL_MS = 1000;
  const start = async () => {
    ui = api.createLists({ capability, worker });
    let opened = await ui.open();
    while (opened.ok !== true && !closed) {
      box.dataset.waiting = JSON.stringify(opened);
      await delay(POLL_MS);
      if (closed) return;
      opened = await ui.open();
    }
    if (closed) return;
    delete box.dataset.waiting;
    view = opened;
    // Worker 的实例令牌只在内存里：故意放出来，好让隔离场景看得出「Worker 被回收过、列表照样还在」。
    // Worker 对每个动作都要求合法账号标识，所以探活也要带上当前账号。
    const answer = await probe();
    mount();
    paint();
    box.dataset.ready = JSON.stringify({ accountId: opened.accountId, instance: answer?.instance ?? null, lists: opened.lists, imported: opened.imported });
  };

  void start().catch(error => { box.dataset.ready = JSON.stringify({ ok: false, error: String(error && error.message || error) }); });

  window.addEventListener('pagehide', async () => {
    closed = true;
    if (timer) clearTimeout(timer);
    window.removeEventListener('message', receive);
    if (pending) clearTimeout(pending.timer);
    pending = null;
    try { await ui?.close(); } catch { /* 卸载清理失败不影响页面 */ }
    box.remove();
  }, { once: true });
})();

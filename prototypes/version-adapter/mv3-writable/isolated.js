// Trusted UI layer. The panel, the buttons and the user's click all live in this isolated
// world; anything that arrives through window messages is untrusted data and is never used
// as an instruction. A write only happens for a click on this extension's own node.
(() => {
  'use strict';
  if (location.hostname !== '127.0.0.1' || document.querySelector('[data-moekoe-writable]')) return;

  const box = document.createElement('aside');
  box.dataset.moekoeWritable = '';
  const label = document.createElement('span'); label.textContent = '摘要';
  const add = document.createElement('button'); add.textContent = '追加到列表 1';
  const probe = document.createElement('button'); probe.textContent = '检查';
  const output = document.createElement('output');
  box.append(label, add, probe, output);
  document.body.append(box);

  let pending = null;

  const capability = (action, payload) => new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => { if (pending?.id === id) pending = null; reject(new Error('bridge timeout')); }, 5000);
    pending = { id, timer, resolve, reject };
    window.postMessage({ channel: 'moekoe-capability-request', id, action, payload }, location.origin);
  });

  const validSnapshot = value => value && typeof value === 'object' && value.channel === 'moekoe-capability-response'
    && typeof value.id === 'string' && value.result && typeof value.result === 'object'
    && (value.result.ok === false ? typeof value.result.error === 'string' : value.result.ok === true && typeof value.result.accountId === 'string' && Array.isArray(value.result.queue));

  const receive = event => {
    const m = event.data;
    if (event.source !== window || event.origin !== location.origin || !pending || !validSnapshot(m) || m.id !== pending.id) return;
    const { timer, resolve } = pending; clearTimeout(timer); pending = null; resolve(m.result);
  };
  window.addEventListener('message', receive);

  // Read-only path: report what the worker already stored for the current account. It never
  // writes, so it is safe to run on every load and it shows storage surviving a reload.
  const ready = async () => {
    const snapshot = await capability('snapshot');
    if (snapshot.ok !== true) throw new Error(snapshot.error);
    const opened = await chrome.runtime.sendMessage({ action: 'open', accountId: snapshot.accountId });
    if (opened?.ok !== true) throw new Error(opened?.error ?? 'worker unavailable');
    box.dataset.ready = JSON.stringify({ accountId: snapshot.accountId, generation: opened.generation, first: opened.lists[0].length });
  };
  void ready().catch(error => { box.dataset.ready = JSON.stringify({ ok: false, error: String(error && error.message || error) }); });

  // The click is the only thing that may start a write: it happens on this extension's own node.
  add.addEventListener('click', async () => {
    if (pending) return;
    try {
      const snapshot = await capability('snapshot');
      if (snapshot.ok !== true) throw new Error(snapshot.error);
      const opened = await chrome.runtime.sendMessage({ action: 'open', accountId: snapshot.accountId });
      if (opened?.ok !== true) throw new Error(opened?.error ?? 'worker unavailable');
      const appended = await capability('append', { hash: 'B', name: 'B' });
      if (appended.ok !== true) throw new Error(appended.error);
      // Persist only what this action added, matched by identity, not by index or position.
      const key = entry => entry.source + ':' + entry.id;
      const known = new Set(snapshot.queue.map(key));
      const added = appended.queue.filter(entry => !known.has(key(entry)));
      const next = opened.lists.map((list, index) => index === 0
        ? [...list, ...added.filter(entry => !list.some(kept => key(kept) === key(entry)))]
        : list);
      const saved = await chrome.runtime.sendMessage({ action: 'save', accountId: snapshot.accountId, generation: opened.generation, lists: next });
      output.textContent = JSON.stringify({ snapshot: snapshot.queue.length, added: added.map(key), generation: opened.generation, saved, queue: appended.queue.length });
    } catch (error) {
      output.textContent = JSON.stringify({ ok: false, error: String(error && error.message || error) });
    }
  });

  // Read-only liveness probe: which worker module evaluation answered, how many messages it has
  // answered, and what it still has stored. Used to observe worker suspend/wake and reloads.
  probe.addEventListener('click', async () => {
    try {
      const snapshot = await capability('snapshot');
      if (snapshot.ok !== true) throw new Error(snapshot.error);
      const alive = await chrome.runtime.sendMessage({ action: 'alive', accountId: snapshot.accountId });
      const opened = await chrome.runtime.sendMessage({ action: 'open', accountId: snapshot.accountId });
      box.dataset.probe = JSON.stringify({ instance: alive.instance, answered: alive.answered, generation: opened.generation, first: opened.lists[0].length });
    } catch (error) {
      box.dataset.probe = JSON.stringify({ ok: false, error: String(error && error.message || error) });
    }
  });

  window.addEventListener('pagehide', () => {
    window.removeEventListener('message', receive);
    if (pending) clearTimeout(pending.timer);
    pending = null;
    box.remove();
  }, { once: true });
})();

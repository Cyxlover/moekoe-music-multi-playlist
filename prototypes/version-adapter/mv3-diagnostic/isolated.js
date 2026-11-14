(() => {
  'use strict';
  if (location.hostname !== '127.0.0.1' || location.pathname !== '/fixture/' || document.querySelector('[data-moekoe-mv3-diagnostic]')) return;
  const box = document.createElement('aside');
  box.dataset.moekoeMv3Diagnostic = '';
  const button = document.createElement('button'); button.textContent = '隔离诊断';
  const output = document.createElement('output');
  box.append(button, output); document.body.append(box);
  let pending;
  let generation = 0;
  const valid = value => {
    if (!value || typeof value !== 'object') return false;
    if (value.ok === false) return Object.keys(value).sort().join(',') === 'error,ok' && value.error === 'build, structure or account unavailable';
    return Object.keys(value).sort().join(',') === 'accountId,automaticArbitration,ok,sources' && value.ok === true && typeof value.accountId === 'string' && /^[1-9]\d*$/.test(value.accountId) && value.automaticArbitration === false && value.sources && Object.keys(value.sources).sort().join(',') === 'cloud,local,online' && Object.values(value.sources).every(n => Number.isSafeInteger(n) && n >= 0);
  };
  const receive = event => {
    const m = event.data;
    if (event.source !== window || event.origin !== location.origin || !pending || typeof pending.id !== 'string' || !m || Object.keys(m).sort().join(',') !== 'channel,id,result' || m.channel !== 'moekoe-diagnostic-response' || m.id !== pending.id || !valid(m.result)) return;
    clearTimeout(pending.timer); pending = null;
    output.textContent = JSON.stringify(m.result);
  };
  window.addEventListener('message', receive);
  button.addEventListener('click', async () => {
    if (pending) return;
    const operation = { generation: ++generation };
    pending = operation;
    try {
      const answer = await chrome.runtime.sendMessage({ action: 'diagnose' });
      if (pending !== operation || generation !== operation.generation) return;
      if (answer?.permitted !== true) throw new Error('Worker refused diagnostic');
      operation.id = crypto.randomUUID();
      operation.timer = setTimeout(() => {
        if (pending !== operation || generation !== operation.generation) return;
        pending = null; output.textContent = JSON.stringify({ ok: false, error: 'bridge timeout' });
      }, 5000);
      window.postMessage({ channel: 'moekoe-diagnostic-request', id: operation.id, action: 'diagnose' }, location.origin);
    } catch {
      if (pending === operation && generation === operation.generation) {
        pending = null; output.textContent = JSON.stringify({ ok: false, error: 'worker unavailable' });
      }
    }
  });
  window.addEventListener('pagehide', () => { generation++; if (pending) clearTimeout(pending.timer); pending = null; window.removeEventListener('message', receive); box.remove(); }, { once: true });
})();

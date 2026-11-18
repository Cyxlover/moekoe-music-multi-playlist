import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const script = await readFile(new URL('../mv3-diagnostic/isolated.js', import.meta.url), 'utf8');
function session() {
  const listeners = {}, elements = {}, timers = new Map(), requests = [], deferred = [];
  let serial = 0;
  const window = { addEventListener: (name, fn) => listeners[name] = fn, removeEventListener: name => delete listeners[name], postMessage: m => requests.push(m) };
  const document = { querySelector: () => null, body: { append() {} }, createElement(tag) { const node = { dataset: {}, textContent: '', append(...children) { this.children = children; }, addEventListener: (name, fn) => node[name] = fn, remove() { node.removed = true; } }; elements[tag] = node; return node; } };
  vm.runInNewContext(script, { window, document, location: { hostname: '127.0.0.1', pathname: '/fixture/', origin: 'http://127.0.0.1' }, chrome: { runtime: { sendMessage: () => new Promise(resolve => deferred.push(resolve)) } }, crypto: { randomUUID: () => String(++serial) }, setTimeout: fn => { const id = ++serial; timers.set(id, fn); return id; }, clearTimeout: id => timers.delete(id) });
  return { elements, listeners, requests, deferred, timers, window };
}
const result = { ok: true, accountId: '900000001', sources: { online: 1, local: 1, cloud: 1 }, automaticArbitration: false };
test('double click while worker is pending preserves the successful diagnostic', async () => {
  const s = session(); const first = s.elements.button.click(); const second = s.elements.button.click();
  for (const resolve of s.deferred) resolve({ permitted: true });
  await Promise.all([first, second]);
  assert.equal(s.requests.length, 1);
  s.listeners.message({ source: s.window, origin: 'http://127.0.0.1', data: { channel: 'moekoe-diagnostic-response', id: s.requests[0].id, result } });
  for (const timer of s.timers.values()) timer();
  assert.deepEqual(JSON.parse(s.elements.output.textContent), result);
});
test('page exit invalidates an outstanding worker response', async () => {
  const s = session(); const click = s.elements.button.click(); s.listeners.pagehide();
  s.deferred[0]({ permitted: true }); await click;
  assert.equal(s.requests.length, 0); assert.equal(s.timers.size, 0); assert.equal(s.elements.output.textContent, '');
});
test('a response without an issued request ID cannot finish the pending diagnostic', async () => {
  const s = session(); const click = s.elements.button.click();
  s.listeners.message({ source: s.window, origin: 'http://127.0.0.1', data: { channel: 'moekoe-diagnostic-response', id: undefined, result } });
  assert.equal(s.elements.output.textContent, '');
  s.deferred[0]({ permitted: true }); await click;
  assert.equal(s.requests.length, 1);
  s.listeners.message({ source: s.window, origin: 'http://127.0.0.1', data: { channel: 'moekoe-diagnostic-response', id: s.requests[0].id, result } });
  assert.deepEqual(JSON.parse(s.elements.output.textContent), result);
});

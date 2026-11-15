import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Loads the real Worker with a stubbed extension API, so the rules that decide who may write
// and what may be written are exercised directly rather than inferred from the page.
async function loadWorker({ id = 'moekoe-extension-id', data = {} } = {}) {
  const store = { ...data };
  const listeners = [];
  const writes = [];
  globalThis.chrome = {
    runtime: { id, onMessage: { addListener: fn => listeners.push(fn) } },
    storage: {
      local: {
        get: async key => (key in store ? { [key]: store[key] } : {}),
        set: async value => { writes.push(structuredClone(value)); Object.assign(store, structuredClone(value)); }
      }
    }
  };
  const module = await import(`${pathToFileURL(path.join(here, '..', 'mv3-writable', 'worker.js')).href}?v=${Math.random()}`);
  const send = (message, sender = { id }) => new Promise((resolve, reject) => {
    const handled = listeners[0](message, sender, resolve);
    if (handled !== true) reject(new Error('worker did not handle the message'));
  });
  return { send, store, writes, module };
}

const limits = { lists: 5, items: 500, hash: 128, name: 200, id: 128 };
const item = (hash, source = 'online') => ({ source, id: hash, hash, name: hash });

test('a sender that is not this extension is ignored', async () => {
  const worker = await loadWorker();
  await assert.rejects(worker.send({ action: 'open', accountId: '900000001' }, { id: 'some-other-extension' }), /did not handle/);
  assert.deepEqual(worker.writes, []);
});

test('the storage key and the namespace are the worker own, never the caller', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  assert.equal(opened.ok, true);
  const keys = worker.writes.flatMap(entry => Object.keys(entry));
  assert.deepEqual([...new Set(keys)], ['moekoe-multi-playlist:prototype']);
  // A page-supplied key or namespace must not reach storage at all.
  await worker.send({ action: 'save', accountId: '900000001', generation: opened.generation, lists: [[]], key: 'attacker', namespace: 'attacker' });
  assert.deepEqual([...new Set(worker.writes.flatMap(entry => Object.keys(entry)))], ['moekoe-multi-playlist:prototype']);
});

test('a save with a stale generation is refused and changes nothing', async () => {
  const worker = await loadWorker();
  const opened = await worker.send({ action: 'open', accountId: '900000001' });
  const first = await worker.send({ action: 'save', accountId: '900000001', generation: opened.generation, lists: [[item('A')]] });
  assert.equal(first.ok, true);
  const before = structuredClone(worker.store);
  const stale = await worker.send({ action: 'save', accountId: '900000001', generation: opened.generation - 1, lists: [[item('B')]] });
  assert.equal(stale.ok, false);
  assert.match(stale.error, /代次已过期/);
  assert.deepEqual(worker.store, before);
});

test('a save for another account is refused', async () => {
  const worker = await loadWorker();
  await worker.send({ action: 'open', accountId: '900000001' });
  const other = await worker.send({ action: 'save', accountId: '900000002', generation: 1, lists: [[item('A')]] });
  assert.equal(other.ok, false);
  assert.match(other.error, /账号已切换/);
});

test('data outside the declared bounds and shapes is refused', async () => {
  const worker = await loadWorker();
  const { generation } = await worker.send({ action: 'open', accountId: '900000001' });
  const cases = [
    ['unknown source', [[{ source: 'elsewhere', id: 'A', hash: 'A', name: 'A' }]]],
    ['extra field', [[{ ...item('A'), extra: 1 }]]],
    ['non-string hash', [[{ source: 'online', id: 'A', hash: 7, name: 'A' }]]],
    ['over the hash limit', [[{ source: 'online', id: 'A', hash: 'x'.repeat(limits.hash + 1), name: 'A' }]]],
    ['more lists than allowed', Array.from({ length: limits.lists + 1 }, () => [])],
    ['more items than allowed', [Array.from({ length: limits.items + 1 }, (_value, index) => ({ source: 'online', id: `i${index}`, hash: `h${index}`, name: 'x' }))]],
    ['not an array', 'lists']
  ];
  for (const [name, lists] of cases) {
    const outcome = await worker.send({ action: 'save', accountId: '900000001', generation, lists });
    assert.equal(outcome.ok, false, `${name} must be refused`);
    assert.match(outcome.error, /形状|限制/, name);
  }
});

test('an unknown action is refused instead of guessed at', async () => {
  const worker = await loadWorker();
  const outcome = await worker.send({ action: 'writeAnything', accountId: '900000001' });
  assert.equal(outcome.ok, false);
  assert.match(outcome.error, /未知动作/);
});

test('a new account id starts a fresh generation and does not inherit the old lists', async () => {
  const worker = await loadWorker();
  const first = await worker.send({ action: 'open', accountId: '900000001' });
  await worker.send({ action: 'save', accountId: '900000001', generation: first.generation, lists: [[item('A')]] });
  const second = await worker.send({ action: 'open', accountId: '900000002' });
  assert.equal(second.generation, first.generation + 1);
  assert.deepEqual(second.lists, Array.from({ length: limits.lists }, () => []));
  const staleWrite = await worker.send({ action: 'save', accountId: '900000002', generation: first.generation, lists: [[item('A')]] });
  assert.equal(staleWrite.ok, false);
});

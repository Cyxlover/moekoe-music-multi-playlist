// Trusted persistence layer. Only same-extension senders are honoured; the storage key,
// the account generation, the shape and the bounds are all decided here, so a page cannot
// name a storage namespace of its own.
const KEY = 'moekoe-multi-playlist:prototype';
const BOUNDS = { lists: 5, items: 500, hash: 128, name: 200, id: 128, account: 64 };
const SOURCES = new Set(['online', 'local', 'cloud']);

// Instance identity of this worker module evaluation, plus how many messages it has answered.
// Both are memory-only on purpose: a fresh token after an idle period is evidence that the
// worker was actually torn down and started again, and the stored lists surviving that is the
// point of keeping state in storage rather than in the worker.
const INSTANCE = (globalThis.crypto?.randomUUID?.() ?? String(Math.random()));
let answered = 0;

const empty = () => Array.from({ length: BOUNDS.lists }, () => []);
const short = (value, limit) => typeof value === 'string' && value.length > 0 && value.length <= limit;
const entry = value => {
  if (!value || typeof value !== 'object') return null;
  if (Object.keys(value).sort().join(',') !== 'hash,id,name,source') return null;
  if (!SOURCES.has(value.source) || !short(value.id, BOUNDS.id) || !short(value.hash, BOUNDS.hash) || !short(value.name, BOUNDS.name)) return null;
  return { source: value.source, id: value.id, hash: value.hash, name: value.name };
};
const lists = value => {
  if (!Array.isArray(value) || value.length > BOUNDS.lists) return null;
  const out = [];
  for (const list of value) {
    if (!Array.isArray(list) || list.length > BOUNDS.items) return null;
    const items = [];
    for (const raw of list) { const item = entry(raw); if (!item) return null; items.push(item); }
    out.push(items);
  }
  while (out.length < BOUNDS.lists) out.push([]);
  return out;
};

const read = async () => (await chrome.storage.local.get(KEY))[KEY] ?? null;
const write = state => chrome.storage.local.set({ [KEY]: state });

async function open(accountId) {
  const stored = await read();
  if (stored && stored.accountId === accountId) return { ok: true, generation: stored.generation, lists: stored.lists };
  const fresh = { accountId, generation: (stored?.generation ?? 0) + 1, lists: empty() };
  await write(fresh);
  return { ok: true, generation: fresh.generation, lists: fresh.lists };
}

async function save(message) {
  const stored = await read();
  if (!stored || stored.accountId !== message.accountId) return { ok: false, error: '账号已切换：拒绝写入' };
  if (stored.generation !== message.generation) return { ok: false, error: '代次已过期：拒绝写入' };
  const next = lists(message.lists);
  if (!next) return { ok: false, error: '数据形状不符合限制：拒绝写入' };
  await write({ accountId: stored.accountId, generation: stored.generation, lists: next });
  return { ok: true, generation: stored.generation };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  if (!message || typeof message !== 'object' || typeof message.action !== 'string') return false;
  const run = async () => {
    if (!short(message.accountId, BOUNDS.account)) return { ok: false, error: '账号标识无效' };
    answered += 1;
    if (message.action === 'alive') return { ok: true, instance: INSTANCE, answered };
    if (message.action === 'open') return { ...await open(message.accountId), instance: INSTANCE, answered };
    if (message.action === 'save') return save(message);
    return { ok: false, error: '未知动作' };
  };
  run().then(respond, error => respond({ ok: false, error: String(error && error.message || error) }));
  return true;
});

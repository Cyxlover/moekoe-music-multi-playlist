// 由 build-worker.mjs 生成，请勿手改；改 ../list-store.mjs 或 worker-bridge.txt 后重新生成。
(() => {
'use strict';
// 列表数据模型：schema 形状、格式版本号、校验与纯列表规则。
// 这里不接触宿主、不接触 DOM、不接触 chrome；输入输出都是普通 JSON 值。
// Worker（mv3-writable/worker.js 由 build-worker.mjs 从本文件生成）与页面会话（adapter.mjs）
// 共用这一份定义，所以格式版本号只有一处。
const SCHEMA_VERSION = 1;
const LIST_COUNT = 5;
// items: 500 是本实现自定的容量保护，规格里没有这个数字。
// 依据：宿主队列的实际规模是几十到几百首；上限取 500 后，五个列表满载 = 2500 条/账号，
// 按单条最坏约 900 B（name 200 字符全为三字节字符 + id/hash 各 128 + 字段名）估算约 2 MB/账号，
// 给多账号留出余量，同时挡住「无限追加把存储写爆」这一条失败路径。
// 超限不是截断：listShape 对 items.length > LIMITS.items 直接返回 null，
// 整份账号数据被判定为形状不符，Worker 拒绝写入并回报错误（见 test/list-store.test.mjs）。
const LIMITS = Object.freeze({ items: 500, name: 200, id: 128, hash: 128, account: 64 });
const SOURCES = Object.freeze(['online', 'local', 'cloud']);
const DEFAULT_NAMES = Object.freeze(['列表 1', '列表 2', '列表 3', '列表 4', '列表 5']);
const ACCOUNT_ID = /^[1-9]\d*$/;

const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
// keys 是已排序的逗号串，调用点写死字段集合，多一个少一个都算形状不符。
const sameKeys = (value, keys) => Object.keys(value).sort().join(',') === keys;

// 一条持久化条目只保留能重建播放的东西：来源、可靠身份、宿主 hash、显示名。
// 文件句柄、File、Vue/Pinia 对象、临时音频地址一律不接受（多一个字段就整条拒绝，绝不静默丢弃）。
function entryShape(value) {
  if (!plain(value) || !sameKeys(value, 'hash,id,name,source')) return null;
  if (!SOURCES.includes(value.source)) return null;
  if (!text(value.id, LIMITS.id) || !text(value.hash, LIMITS.hash) || !text(value.name, LIMITS.name)) return null;
  return { source: value.source, id: value.id, hash: value.hash, name: value.name };
}

function listShape(value) {
  if (!plain(value) || !sameKeys(value, 'items,name')) return null;
  if (typeof value.name !== 'string' || !text(value.name, LIMITS.name)) return null;
  if (!Array.isArray(value.items) || value.items.length > LIMITS.items) return null;
  const items = [];
  for (const raw of value.items) {
    const item = entryShape(raw);
    if (!item) return null;
    items.push(item);
  }
  return { name: value.name, items };
}

// 记录位可以是 null（没有记录），但“有值却读不懂”不能当成 null 混过去。
function recordsShape(value) {
  if (!Array.isArray(value) || value.length !== LIST_COUNT) return null;
  const records = [];
  for (const raw of value) {
    if (raw === null) { records.push(null); continue; }
    const item = entryShape(raw);
    if (!item) return null;
    records.push(item);
  }
  return records;
}

function position(value) {
  return Number.isInteger(value) && value >= 0 && value < LIST_COUNT;
}

function importedShape(value) {
  if (!plain(value) || !sameKeys(value, 'accountId,done')) return null;
  if (typeof value.done !== 'boolean') return null;
  if (value.done === false) return value.accountId === null ? { done: false, accountId: null } : null;
  if (typeof value.accountId !== 'string' || !ACCOUNT_ID.test(value.accountId)) return null;
  return { done: true, accountId: value.accountId };
}

function activeShape(value) {
  if (!plain(value) || !sameKeys(value, 'accountId,generation')) return null;
  const generation = value.generation;
  if (!Number.isInteger(generation) || generation < 0) return null;
  if (value.accountId === null) return { accountId: null, generation };
  if (typeof value.accountId !== 'string' || !ACCOUNT_ID.test(value.accountId)) return null;
  return { accountId: value.accountId, generation };
}

function accountShape(value) {
  if (!plain(value) || !sameKeys(value, 'browsing,current,lists,records')) return null;
  if (!position(value.current) || !position(value.browsing)) return null;
  if (!Array.isArray(value.lists) || value.lists.length !== LIST_COUNT) return null;
  const lists = [];
  for (const raw of value.lists) {
    const list = listShape(raw);
    if (!list) return null;
    lists.push(list);
  }
  const records = recordsShape(value.records);
  if (!records) return null;
  return { current: value.current, browsing: value.browsing, lists, records };
}

function checkRoot(value) {
  if (!plain(value)) return { reason: '根数据不是对象' };
  if (!sameKeys(value, 'accounts,active,imported,version')) return { reason: '根数据字段集合不符合 schema' };
  if (!Number.isInteger(value.version)) return { reason: '格式版本号缺失' };
  if (value.version !== SCHEMA_VERSION) return { version: value.version };
  const imported = importedShape(value.imported);
  if (!imported) return { reason: '首次导入标记不符合 schema' };
  const active = activeShape(value.active);
  if (!active) return { reason: '账号代次记录不符合 schema' };
  if (!plain(value.accounts)) return { reason: '账号分区不是对象' };
  const accounts = {};
  for (const [id, raw] of Object.entries(value.accounts)) {
    if (!ACCOUNT_ID.test(id)) return { reason: '账号分区键不是可靠账号 ID' };
    const account = accountShape(raw);
    if (!account) return { reason: `账号 ${id} 的列表数据不符合 schema` };
    accounts[id] = account;
  }
  return { ok: { version: SCHEMA_VERSION, imported, active, accounts } };
}

function rootShape(value) {
  const checked = checkRoot(value);
  return checked.ok ?? null;
}

// 读取已存数据的唯一入口。四种结果：从未写过 / 可识别 / 版本未知 / 损坏。
// 后两种只报告，不迁移、不修补、不覆盖（规格 11）。
function parseRoot(raw) {
  if (raw === undefined || raw === null) return { status: 'empty' };
  const checked = checkRoot(raw);
  if (checked.ok) return { status: 'ok', root: checked.ok };
  if (checked.version !== undefined) return { status: 'unknown-version', version: checked.version };
  return { status: 'corrupt', reason: checked.reason };
}

function emptyLists() {
  return DEFAULT_NAMES.map(name => ({ name, items: [] }));
}

function emptyAccount() {
  return { current: 0, browsing: 0, lists: emptyLists(), records: Array.from({ length: LIST_COUNT }, () => null) };
}

function emptyRoot() {
  return { version: SCHEMA_VERSION, imported: { done: false, accountId: null }, active: { accountId: null, generation: 0 }, accounts: {} };
}

function assertAccountId(accountId) {
  if (typeof accountId !== 'string' || !ACCOUNT_ID.test(accountId)) throw new Error('账号标识无效');
  return accountId;
}

// 取该账号自己的数据；没有就建 5 个空列表。绝不触碰其它账号的分区。
function accountFor(root, accountId) {
  assertAccountId(accountId);
  if (!root.accounts[accountId]) root.accounts[accountId] = emptyAccount();
  return root.accounts[accountId];
}

function identify(value) {
  return `${value.source}:${value.id}`;
}

function indexOfItem(items, item) {
  const key = identify(item);
  return items.findIndex(kept => identify(kept) === key);
}

// 首次导入的触发时机（规格 7，明确规则）：**插件首次进入「已登录且列表功能可用」状态的那一刻**触发，
// 全局只触发一次。具体分两种入口：
//   1. 启用时宿主已登录 —— 启用那一刻导入它当时的宿主队列；
//   2. 启用时宿主未登录 —— 不导入也不建列表（列表功能不启用），等第一个账号登录时导入那个账号当时的宿主队列。
// 无论哪种入口，`imported.done` 一旦写入就永久消耗：之后出现的任何新账号都只拿到 5 个空列表。
// 因此导入的是「宿主当时的队列原样」，不等待、不延迟、不重试——宿主此刻有什么就导入什么。
function importQueue(root, accountId, entries) {
  assertAccountId(accountId);
  if (root.imported.done) return { imported: false, count: 0 };
  const account = accountFor(root, accountId);
  const seen = new Set();
  const items = [];
  for (const raw of entries) {
    const item = entryShape(raw);
    if (item && !seen.has(identify(item))) { seen.add(identify(item)); items.push(item); }
  }
  account.lists[0].items = items;
  account.current = 0;
  account.browsing = 0;
  root.imported = { done: true, accountId };
  return { imported: true, count: items.length };
}

// 队列整体替换（规格 7 的「原生播放全部更新当前列表」）：宿主把整份队列换掉时，由用户挑一个列表
// 被这份新队列整份覆盖。判定只用**可观测状态**——两次快照里条目的身份与顺序，不看调用了哪个函数，
// 也不看调用次数，所以这一层全是纯函数：条目数组进、结论出，绝不在这里改任何列表。
// 不自动写：这些函数只产出计划，落不落地由 adapter 在用户确认之后决定。
const identityOf = value => (
  plain(value) && SOURCES.includes(value.source) && typeof value.id === 'string' && value.id !== ''
    ? identify(value)
    : null
);

// 读不懂的条目（缺来源、缺身份）不参与比较：宁可少算一首，也不把无法持久化的东西当成歌。
const entriesOf = entries => {
  if (!Array.isArray(entries)) return [];
  const kept = [];
  for (const raw of entries) {
    const key = identityOf(raw);
    if (key !== null) kept.push({ key, raw });
  }
  return kept;
};

const describedEntry = raw => {
  const shaped = entryShape(raw);
  if (shaped) return shaped;
  return {
    source: raw.source,
    id: String(raw.id),
    hash: typeof raw.hash === 'string' ? raw.hash : '',
    name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : String(raw.id)
  };
};

// 队列指纹：身份与顺序的完整描述。幂等靠它——同一个队列第二次观测到指纹相同，就不再打扰用户。
function queueKey(entries) {
  const keys = entriesOf(entries).map(entry => entry.key);
  return keys.length ? JSON.stringify(keys) : '';
}

// 两次观测之间的因果判定。只有「整份内容被换掉」才需要问用户：
//   same    —— 完全没变
//   insert  —— 只多出一首（下一首播放、单曲追加），不弹也不写
//   reorder —— 同一批歌换了顺序（宿主轮转队列），不是换了内容
//   empty   —— 队列被清空，没有可同步的内容
//   replace —— 内容被换掉（播放全部、换专辑），这才是要弹选择器的那一类
function classifyQueue(before, after) {
  const from = entriesOf(before);
  const to = entriesOf(after);
  if (from.length === to.length && from.every((entry, index) => entry.key === to[index].key)) return { kind: 'same' };
  if (to.length === 0) return { kind: 'empty' };
  if (to.length === from.length + 1) {
    let at = 0;
    while (at < from.length && from[at].key === to[at].key) at += 1;
    const rest = to.slice(0, at).concat(to.slice(at + 1));
    if (rest.every((entry, index) => entry.key === from[index].key)) {
      return { kind: 'insert', item: describedEntry(to[at].raw) };
    }
  }
  if (to.length === from.length) {
    const sortedFrom = JSON.stringify(from.map(entry => entry.key).sort());
    const sortedTo = JSON.stringify(to.map(entry => entry.key).sort());
    if (sortedFrom === sortedTo) return { kind: 'reorder' };
  }
  return { kind: 'replace' };
}

// 记录跟身份重建：原记录曲还在新队列里就继续指向它；不在了就按既有规则挑幸存者
// （优先原记录之后那首，否则前一首，都没有就清空）。绝不指向「索引相同但歌不同」的那一首。
function adoptRecord(oldItems, record, items) {
  if (!record) return null;
  const kept = indexOfItem(items, record);
  if (kept >= 0) return { ...items[kept] };
  const at = indexOfItem(oldItems, record);
  if (at < 0) return null;
  for (let index = at + 1; index < oldItems.length; index += 1) {
    const found = indexOfItem(items, oldItems[index]);
    if (found >= 0) return { ...items[found] };
  }
  for (let index = at - 1; index >= 0; index -= 1) {
    const found = indexOfItem(items, oldItems[index]);
    if (found >= 0) return { ...items[found] };
  }
  return null;
}

// 整份覆盖的计划。只产出计划，不改任何数据（要求 1：没有用户点击确认前列表一个字节都不许变）。
// options.record   该列表当前的记录曲；options.sources  用户在来源冲突里选定的来源（hash → source）。
function adoptPlan(list, entries, options = {}) {
  const oldItems = Array.isArray(list?.items) ? list.items : [];
  const record = entryShape(options.record) ?? null;
  const chosen = plain(options.sources) ? options.sources : {};
  const items = [];
  const seen = new Set();
  for (const raw of Array.isArray(entries) ? entries : []) {
    const item = entryShape(raw);
    if (!item) continue;
    const key = identify(item);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }
  if (items.length === 0) return { kind: 'empty' };
  // 超限整份拒绝，绝不截断：截断会让用户以为歌存进去了，实际丢了（规格 11）。
  if (items.length > LIMITS.items) return { kind: 'too-many', count: items.length, limit: LIMITS.items };
  // 同 hash 跨来源必须由用户指定采用哪一种，不静默合并、不静默丢弃。
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.hash)) groups.set(item.hash, []);
    const group = groups.get(item.hash);
    if (!group.includes(item.source)) group.push(item.source);
  }
  const picked = new Map();
  for (const [hash, sources] of groups) {
    if (sources.length < 2) continue;
    const choice = Object.prototype.hasOwnProperty.call(chosen, hash) ? chosen[hash] : null;
    if (typeof choice !== 'string' || !sources.includes(choice)) return { kind: 'conflict', hash, sources };
    picked.set(hash, choice);
  }
  const adopted = [];
  const placed = new Set();
  for (const item of items) {
    const source = picked.get(item.hash);
    if (source === undefined) { adopted.push({ ...item }); continue; }
    if (item.source !== source || placed.has(item.hash)) continue;
    placed.add(item.hash);
    adopted.push({ ...item });
  }
  return { kind: 'adopt', items: adopted, record: adoptRecord(oldItems, record, adopted), count: adopted.length };
}

// 追加语义（规格 13）：同来源已存在只提示，不移动、不改记录；同 hash 跨来源必须由用户明确选择。
//
// 本票把「要不要写」和「写什么」拆成两步：planAdd 只判断，绝不改列表；调用方拿到 conflict 之后
// 才能用 resolveConflict 落地用户的选择。这样菜单点选不必靠 try/catch 猜原因，也不会在
// 用户还没选之前就动过数据（规格 10：不静默删除或替换）。
function planAdd(items, item) {
  for (let at = 0; at < items.length; at += 1) {
    const kept = items[at];
    if (kept.hash === item.hash && kept.source !== item.source) return { kind: 'conflict', existing: { ...kept }, at };
  }
  if (indexOfItem(items, item) >= 0) return { kind: 'duplicate' };
  return { kind: 'append' };
}

// 冲突三选，只有这三种。keep=保留原来源，replace=改用新来源（原位替换，不挪位置），cancel=取消。
const CONFLICT_CHOICES = Object.freeze(['keep', 'replace', 'cancel']);

function resolveConflict(items, item, choice) {
  if (!CONFLICT_CHOICES.includes(choice)) throw new Error('未知的冲突选择');
  const at = items.findIndex(kept => kept.hash === item.hash && kept.source !== item.source);
  if (at < 0) throw new Error('没有需要处理的来源冲突');
  const previous = { ...items[at] };
  if (choice === 'keep') return { status: 'kept', at, previous };
  if (choice === 'cancel') return { status: 'cancelled', at, previous };
  // 「改用新来源」若让同一列表里出现两条同来源同身份条目，等于静默删掉一条：拒绝，让用户先自己移除。
  if (items.some((kept, index) => index !== at && identify(kept) === identify(item))) throw new Error('改用新来源会造成同来源重复：请先移除已存在的那一条');
  items[at] = { source: item.source, id: item.id, hash: item.hash, name: item.name };
  return { status: 'replaced', at, previous };
}

function addItem(items, item) {
  const plan = planAdd(items, item);
  if (plan.kind === 'conflict') throw new Error('来源冲突：需要明确选择');
  if (plan.kind === 'duplicate') return { length: items.length, added: false, hint: '已存在' };
  items.push({ source: item.source, id: item.id, hash: item.hash, name: item.name });
  return { length: items.length, added: true };
}

function moveItem(items, item, to) {
  const from = indexOfItem(items, item);
  if (from < 0) throw new Error('歌曲不在列表中');
  if (!Number.isInteger(to) || to < 0 || to >= items.length) throw new Error('目标位置无效');
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  return items.map(kept => kept.id);
}

// 记录曲被删：优先原后一首，否则剩余前一首，空则清记录（规格 17）。
function removeItem(items, record, item) {
  const at = indexOfItem(items, item);
  if (at < 0) throw new Error('歌曲不在列表中');
  const [removed] = items.splice(at, 1);
  const next = record && identify(record) === identify(removed) ? items[at] || items[at - 1] || null : record ?? null;
  return { removed: removed.id, record: next ? { ...next } : null };
}

// 恢复：记录歌曲 → 第一首 → 空列表只提示。不含歌曲内秒数（规格 12）。
function restorePlan(items, record) {
  if (record) {
    const at = indexOfItem(items, record);
    if (at >= 0) return { kind: 'record', item: { ...items[at] } };
  }
  if (items.length) return { kind: 'first', item: { ...items[0] } };
  return { kind: 'empty', hint: '列表为空' };
}

function renameList(lists, index, name) {
  if (!position(index)) throw new Error('列表编号无效');
  if (typeof name !== 'string' || !text(name, LIMITS.name)) throw new Error('列表名称无效：拒绝保存');
  lists[index].name = name;
  return name;
}

// Trusted persistence layer. Only same-extension senders are honoured; the storage key, the
// account generation, the shape and the bounds are all decided here, so a page cannot name a
// storage namespace of its own. The schema above is generated from ../list-store.mjs: the
// format version, the five-list shape and the validation rules have exactly one definition.

// 新的存储键：文档结构从 #2 的 {accountId, generation, lists} 换成了带版本号的根文档
// （首次导入标记 + 按账号分区 + 活动账号代次）。故意换键，让 #2 的原型数据原样留在旧键下，
// 既不会被误读成新格式，也不会被新代码覆盖。
const KEY = 'moekoe-multi-playlist:lists';

// Instance identity of this worker module evaluation, plus how many messages it has answered.
// Both are memory-only on purpose: a fresh token after an idle period is evidence that the
// worker was actually torn down and started again, and the stored lists surviving that is the
// point of keeping state in storage rather than in the worker.
const INSTANCE = (globalThis.crypto?.randomUUID?.() ?? String(Math.random()));
let answered = 0;

const read = async () => (await chrome.storage.local.get(KEY))[KEY] ?? null;
const write = state => chrome.storage.local.set({ [KEY]: state });

// 读不懂的已存数据只报告，不迁移、不修补、不覆盖（规格 11）。
function unreadable(parsed) {
  if (parsed.status === 'unknown-version') return { ok: false, kind: 'unknown-version', version: parsed.version, error: '已存数据版本未知：拒绝写入' };
  if (parsed.status === 'corrupt') return { ok: false, kind: 'corrupt', reason: parsed.reason, error: '已存数据损坏：拒绝写入' };
  return null;
}

// 打开账号：取它的代次与文档；没有就建 5 个空列表。
// 代次只在“活动账号变化”时前进：同一账号重复打开不推进，切走再切回一定推进，
// 于是切走前拿到的代次在回来之后已经过期（规格 6）。
async function open(accountId) {
  const raw = await read();
  const parsed = parseRoot(raw);
  const refused = unreadable(parsed);
  if (refused) return refused;
  const root = parsed.status === 'empty' ? emptyRoot() : parsed.root;
  const switched = root.active.accountId !== accountId;
  if (switched) root.active = { accountId, generation: root.active.generation + 1 };
  const known = Boolean(root.accounts[accountId]);
  const account = accountFor(root, accountId);
  if (parsed.status === 'empty' || switched || !known) await write(root);
  return { ok: true, instance: INSTANCE, answered, generation: root.active.generation, account, lists: account.lists.map(list => list.items), imported: root.imported };
}

// #2 的旧协议只带 lists；保留它是为了不改动已经跑通的隔离场景，同时接受完整文档。
function legacyAccount(root, message) {
  if (!Array.isArray(message.lists) || message.lists.length > LIST_COUNT) return null;
  const current = root.accounts[message.accountId] ?? emptyAccount();
  const lists = Array.from({ length: LIST_COUNT }, (_value, index) => ({
    name: current.lists[index]?.name ?? DEFAULT_NAMES[index],
    items: message.lists[index] ?? []
  }));
  return accountShape({ current: current.current, browsing: current.browsing, lists, records: current.records });
}

async function save(message) {
  const raw = await read();
  const parsed = parseRoot(raw);
  const refused = unreadable(parsed);
  if (refused) return refused;
  if (parsed.status === 'empty') return { ok: false, error: '账号已切换：拒绝写入' };
  const root = parsed.root;
  if (root.active.accountId !== message.accountId) return { ok: false, error: '账号已切换：拒绝写入' };
  if (root.active.generation !== message.generation) return { ok: false, error: '代次已过期：拒绝写入' };
  const account = message.account === undefined ? legacyAccount(root, message) : accountShape(message.account);
  if (!account) return { ok: false, error: '数据形状不符合限制：拒绝写入' };
  const imported = message.imported === undefined ? root.imported : importedShape(message.imported);
  if (!imported) return { ok: false, error: '数据形状不符合限制：拒绝写入' };
  // 只替换本账号的分区，其它账号的数据原样保留。
  root.accounts[message.accountId] = account;
  root.imported = imported;
  await write(root);
  return { ok: true, generation: root.active.generation };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  if (!message || typeof message !== 'object' || typeof message.action !== 'string') return false;
  const run = async () => {
    if (typeof message.accountId !== 'string' || !/^[1-9]\d*$/.test(message.accountId) || message.accountId.length > LIMITS.account) return { ok: false, error: '账号标识无效' };
    answered += 1;
    if (message.action === 'alive') return { ok: true, instance: INSTANCE, answered };
    if (message.action === 'open') return { ...await open(message.accountId), instance: INSTANCE, answered };
    if (message.action === 'save') return save(message);
    return { ok: false, error: '未知动作' };
  };
  run().then(respond, error => respond({ ok: false, error: String(error && error.message || error) }));
  return true;
});

})();

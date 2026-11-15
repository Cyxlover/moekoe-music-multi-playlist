// 列表数据模型：schema 形状、格式版本号、校验与纯列表规则。
// 这里不接触宿主、不接触 DOM、不接触 chrome；输入输出都是普通 JSON 值。
// Worker（mv3-writable/worker.js 由 build-worker.mjs 从本文件生成）与页面会话（adapter.mjs）
// 共用这一份定义，所以格式版本号只有一处。
export const SCHEMA_VERSION = 1;
export const LIST_COUNT = 5;
// items: 500 是本实现自定的容量保护，规格里没有这个数字。
// 依据：宿主队列的实际规模是几十到几百首；上限取 500 后，五个列表满载 = 2500 条/账号，
// 按单条最坏约 900 B（name 200 字符全为三字节字符 + id/hash 各 128 + 字段名）估算约 2 MB/账号，
// 给多账号留出余量，同时挡住「无限追加把存储写爆」这一条失败路径。
// 超限不是截断：listShape 对 items.length > LIMITS.items 直接返回 null，
// 整份账号数据被判定为形状不符，Worker 拒绝写入并回报错误（见 test/list-store.test.mjs）。
export const LIMITS = Object.freeze({ items: 500, name: 200, id: 128, hash: 128, account: 64 });
export const SOURCES = Object.freeze(['online', 'local', 'cloud']);
export const DEFAULT_NAMES = Object.freeze(['列表 1', '列表 2', '列表 3', '列表 4', '列表 5']);
const ACCOUNT_ID = /^[1-9]\d*$/;

const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
// keys 是已排序的逗号串，调用点写死字段集合，多一个少一个都算形状不符。
const sameKeys = (value, keys) => Object.keys(value).sort().join(',') === keys;

// 一条持久化条目只保留能重建播放的东西：来源、可靠身份、宿主 hash、显示名。
// 文件句柄、File、Vue/Pinia 对象、临时音频地址一律不接受（多一个字段就整条拒绝，绝不静默丢弃）。
export function entryShape(value) {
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

export function importedShape(value) {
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

export function accountShape(value) {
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

export function rootShape(value) {
  const checked = checkRoot(value);
  return checked.ok ?? null;
}

// 读取已存数据的唯一入口。四种结果：从未写过 / 可识别 / 版本未知 / 损坏。
// 后两种只报告，不迁移、不修补、不覆盖（规格 11）。
export function parseRoot(raw) {
  if (raw === undefined || raw === null) return { status: 'empty' };
  const checked = checkRoot(raw);
  if (checked.ok) return { status: 'ok', root: checked.ok };
  if (checked.version !== undefined) return { status: 'unknown-version', version: checked.version };
  return { status: 'corrupt', reason: checked.reason };
}

export function emptyLists() {
  return DEFAULT_NAMES.map(name => ({ name, items: [] }));
}

export function emptyAccount() {
  return { current: 0, browsing: 0, lists: emptyLists(), records: Array.from({ length: LIST_COUNT }, () => null) };
}

export function emptyRoot() {
  return { version: SCHEMA_VERSION, imported: { done: false, accountId: null }, active: { accountId: null, generation: 0 }, accounts: {} };
}

export function assertAccountId(accountId) {
  if (typeof accountId !== 'string' || !ACCOUNT_ID.test(accountId)) throw new Error('账号标识无效');
  return accountId;
}

// 取该账号自己的数据；没有就建 5 个空列表。绝不触碰其它账号的分区。
export function accountFor(root, accountId) {
  assertAccountId(accountId);
  if (!root.accounts[accountId]) root.accounts[accountId] = emptyAccount();
  return root.accounts[accountId];
}

export function identify(value) {
  return `${value.source}:${value.id}`;
}

export function indexOfItem(items, item) {
  const key = identify(item);
  return items.findIndex(kept => identify(kept) === key);
}

// 首次导入的触发时机（规格 7，明确规则）：**插件首次进入「已登录且列表功能可用」状态的那一刻**触发，
// 全局只触发一次。具体分两种入口：
//   1. 启用时宿主已登录 —— 启用那一刻导入它当时的宿主队列；
//   2. 启用时宿主未登录 —— 不导入也不建列表（列表功能不启用），等第一个账号登录时导入那个账号当时的宿主队列。
// 无论哪种入口，`imported.done` 一旦写入就永久消耗：之后出现的任何新账号都只拿到 5 个空列表。
// 因此导入的是「宿主当时的队列原样」，不等待、不延迟、不重试——宿主此刻有什么就导入什么。
export function importQueue(root, accountId, entries) {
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

// 追加语义（规格 13）：同来源已存在只提示，不移动、不改记录；同 hash 跨来源必须由用户明确选择。
//
// 本票把「要不要写」和「写什么」拆成两步：planAdd 只判断，绝不改列表；调用方拿到 conflict 之后
// 才能用 resolveConflict 落地用户的选择。这样菜单点选不必靠 try/catch 猜原因，也不会在
// 用户还没选之前就动过数据（规格 10：不静默删除或替换）。
export function planAdd(items, item) {
  for (let at = 0; at < items.length; at += 1) {
    const kept = items[at];
    if (kept.hash === item.hash && kept.source !== item.source) return { kind: 'conflict', existing: { ...kept }, at };
  }
  if (indexOfItem(items, item) >= 0) return { kind: 'duplicate' };
  return { kind: 'append' };
}

// 冲突三选，只有这三种。keep=保留原来源，replace=改用新来源（原位替换，不挪位置），cancel=取消。
export const CONFLICT_CHOICES = Object.freeze(['keep', 'replace', 'cancel']);

export function resolveConflict(items, item, choice) {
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

export function addItem(items, item) {
  const plan = planAdd(items, item);
  if (plan.kind === 'conflict') throw new Error('来源冲突：需要明确选择');
  if (plan.kind === 'duplicate') return { length: items.length, added: false, hint: '已存在' };
  items.push({ source: item.source, id: item.id, hash: item.hash, name: item.name });
  return { length: items.length, added: true };
}

export function moveItem(items, item, to) {
  const from = indexOfItem(items, item);
  if (from < 0) throw new Error('歌曲不在列表中');
  if (!Number.isInteger(to) || to < 0 || to >= items.length) throw new Error('目标位置无效');
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  return items.map(kept => kept.id);
}

// 记录曲被删：优先原后一首，否则剩余前一首，空则清记录（规格 17）。
export function removeItem(items, record, item) {
  const at = indexOfItem(items, item);
  if (at < 0) throw new Error('歌曲不在列表中');
  const [removed] = items.splice(at, 1);
  const next = record && identify(record) === identify(removed) ? items[at] || items[at - 1] || null : record ?? null;
  return { removed: removed.id, record: next ? { ...next } : null };
}

// 恢复：记录歌曲 → 第一首 → 空列表只提示。不含歌曲内秒数（规格 12）。
export function restorePlan(items, record) {
  if (record) {
    const at = indexOfItem(items, record);
    if (at >= 0) return { kind: 'record', item: { ...items[at] } };
  }
  if (items.length) return { kind: 'first', item: { ...items[0] } };
  return { kind: 'empty', hint: '列表为空' };
}

export function renameList(lists, index, name) {
  if (!position(index)) throw new Error('列表编号无效');
  if (typeof name !== 'string' || !text(name, LIMITS.name)) throw new Error('列表名称无效：拒绝保存');
  lists[index].name = name;
  return name;
}

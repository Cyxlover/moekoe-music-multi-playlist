// 由 build-isolated.mjs 生成，请勿手改；改 adapter.mjs / list-store.mjs / cover-store.mjs / isolated-lists.mjs / menu-lists.mjs 后重新生成。
(() => {
'use strict';
// 列表数据模型：schema 形状、格式版本号、校验与纯列表规则。
// 这里不接触宿主、不接触 DOM、不接触 chrome；输入输出都是普通 JSON 值。
// Worker（mv3-writable/worker.js 由 build-worker.mjs 从本文件生成）与页面会话（adapter.mjs）
// 共用这一份定义，所以格式版本号只有一处。
const SCHEMA_VERSION = 1;
const LIST_COUNT = 5;
// 用户指定每个列表最多保存 1000 首。Worker 拒绝超限写入，首次导入另行提示截断。
const LIMITS = Object.freeze({ items: 1000, name: 200, id: 128, hash: 128, account: 64 });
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
//
// 容量：规格没有规定条数上限，`LIMITS.items` 是本实现自定的存储保护。它不能变成
// 「队列大一点就整份存不下来」——那会让首次导入（用户没有做错任何事的那条路径）静默失败。
// 所以这里按上限**截断**并回报 `truncated`，由 adapter 把「队列 N 首，已保留前 M 首」
// 写成用户可见提示。宁可少存几首并说清楚，也不能返回成功却什么都没落地。
function importQueue(root, accountId, entries) {
  assertAccountId(accountId);
  if (root.imported.done) return { imported: false, count: 0, truncated: 0, hint: null };
  const account = accountFor(root, accountId);
  const seen = new Set();
  const items = [];
  let total = 0;
  for (const raw of entries) {
    const item = entryShape(raw);
    if (!item) continue;
    const key = identify(item);
    if (seen.has(key)) continue;
    seen.add(key);
    total += 1;
    if (items.length < LIMITS.items) items.push(item);
  }
  const truncated = total - items.length;
  account.lists[0].items = items;
  account.current = 0;
  account.browsing = 0;
  root.imported = { done: true, accountId };
  const hint = truncated > 0 ? `宿主队列 ${total} 首，已保留前 ${items.length} 首` : null;
  return { imported: true, count: items.length, truncated, hint };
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
  // #36：形状不合格的条目会被丢掉。丢掉本身不改校验（票面禁止为了让数字好看而放宽），
  // 但**必须计数**，让面板能说「其中 N 首数据不全，已跳过」，而不是安静地少报数量。
  let skipped = 0;
  for (const raw of Array.isArray(entries) ? entries : []) {
    const item = entryShape(raw);
    if (!item) { skipped += 1; continue; }
    const key = identify(item);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }
  if (items.length === 0) return { kind: 'empty', skipped };
  // 超限整份拒绝，绝不截断：截断会让用户以为歌存进去了，实际丢了（规格 11）。
  if (items.length > LIMITS.items) return { kind: 'too-many', count: items.length, limit: LIMITS.items, skipped };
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
    if (typeof choice !== 'string' || !sources.includes(choice)) return { kind: 'conflict', hash, sources, skipped };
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
  return { kind: 'adopt', items: adopted, record: adoptRecord(oldItems, record, adopted), count: adopted.length, skipped };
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
  if (items.length >= LIMITS.items) throw new Error('该播放列表已达 ' + LIMITS.items + ' 首上限');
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

// 封面缓存的纯规则：缓存键、TTL、容量淘汰、/privilege/lite 路由与响应判定。
// 这里不接触宿主、不接触 DOM、不接触 chrome；输入输出都是普通 JSON 值。
//
// 为什么是独立模块而不是塞进 list-store.mjs：列表条目的字段集合是精确四字段，
// 封面既不进条目也不进列表文档（票 #27 要求独立存储键 `covers`），
// 而取图规则要同时出现在 Worker（写缓存）与页面 MAIN 世界（发请求、判响应）里，
// 只有把这套规则抽出来，两处才共用一份定义。
//
// 命名全部带 cover 前缀：本文件会被 build-worker.mjs 拼在 list-store.mjs 之后、
// 被 build-main.mjs 拼在 adapter.mjs 之前，落在同一个 IIFE 作用域里，
// 叫 text/plain/position 这类通用名会和邻居撞车（撞了就是整份生成物语法错）。

// 与列表数据分开一个键：列表文档的 schema 一个字段都不加（SCHEMA_VERSION 不动）。
const COVERS_KEY = 'covers';
// 容量上限：一首歌一条，2000 条按最坏约 1.2 KB/条（128 字符 hash + 512 字符 url + 字段名）
// 约 2.4 MB，远低于 chrome.storage.local 的配额，同时挡住「无限点播把存储写爆」这条路径。
// 超限不是拒写，是按 at 淘汰最旧的（缓存丢弃没有用户可见的损失，只多一次取图）。
const COVER_LIMIT = 2000;
// 正缓存 30 天：封面地址是稳定 CDN 链接，没必要每次点播都去搜一次。
// 负缓存 7 天：没封面这件事可能是宿主曲库后补的，一周后允许重试，但一天之内翻来覆去重查纯属浪费。
const COVER_TTL = Object.freeze({ hit: 30 * 24 * 60 * 60 * 1000, miss: 7 * 24 * 60 * 60 * 1000 });
// url 长度上限 512：桥的载荷校验用的是 LIMITS，这里留一个显式的独立边界，
// 超过就按「没有封面」处理（负缓存），不让一个超长地址把整次点播拖成 unsupported payload。
const COVER_URL_LIMIT = 512;
// 镜像 list-store.mjs 的 LIMITS.hash（MAIN 世界拿不到 list-store，桥又是经典脚本）。
// 两处一旦分叉，test/cover-store.test.mjs 会直接红。
const COVER_HASH_LIMIT = 128;
// 同理镜像 LIMITS.name：缓存里存的歌手名来自宿主，长度边界要和列表条目一致。
const COVER_NAME_LIMIT = 200;

const coverPlain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const coverHashOk = value => typeof value === 'string' && value.trim().length > 0 && value.length <= COVER_HASH_LIMIT;
const coverName = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit ? value.trim() : null;

// 一条缓存留封面地址（null = 明确没有）、写入时刻，以及可选的歌手名。
// 「有值却读不懂」不能混成 null —— 那会把坏数据伪装成一次有效的负缓存。
//
// 歌手名是顺手存的：/privilege/lite 回的 singername 比条目里的 author 更规范
// （实测有的条目 author 缺失或带噪声），面板要用同一份数据补歌手，就不必再取一次。
// 原有缓存为 {at,url} 或 {at,singer,url}。承接自原生队列且缺一个字段时，加 partial 标记。
function coverShape(value) {
  if (!coverPlain(value)) return null;
  const keys = Object.keys(value).sort().join(',');
  if (!['at,url', 'at,singer,url', 'at,partial,singer,url', 'at,partial,url'].includes(keys)) return null;
  if (!Number.isInteger(value.at) || value.at < 0) return null;
  let singer;
  if (Object.hasOwn(value, 'singer')) {
    singer = coverName(value.singer, COVER_NAME_LIMIT);
    if (!singer) return null;
  }
  const head = singer === undefined ? { at: value.at } : { at: value.at, singer };
  // A partial native entry does not tell us whether an omitted field exists in the catalog.
  if (Object.hasOwn(value, 'partial')) {
    const exactlyOneField = value.url === null ? singer !== undefined : singer === undefined;
    if (value.partial !== true || !exactlyOneField) return null;
    head.partial = true;
  }
  if (value.url === null) return { url: null, ...head };
  if (typeof value.url !== 'string' || value.url.length === 0 || value.url.length > COVER_URL_LIMIT) return null;
  return { url: value.url, ...head };
}

// 读不懂的缓存整体作废（status: 'corrupt'）：缓存是纯派生数据，丢了只多一次网络请求，
// 但「一半能读一半读不懂」时如果只留能读的那半，就等于凭空改写用户的观察结果。
function parseCovers(raw) {
  if (raw === undefined || raw === null) return { status: 'empty', covers: {} };
  if (!coverPlain(raw)) return { status: 'corrupt', covers: {} };
  const covers = {};
  for (const [hash, value] of Object.entries(raw)) {
    if (!coverHashOk(hash)) return { status: 'corrupt', covers: {} };
    const entry = coverShape(value);
    if (!entry) return { status: 'corrupt', covers: {} };
    covers[hash] = entry;
  }
  return { status: 'ok', covers };
}

const coverAlive = (entry, now) => {
  const ttl = entry.url === null ? COVER_TTL.miss : COVER_TTL.hit;
  // 时钟回拨（at 落在未来）按未过期处理：宁可少发一次请求，也不要因为系统时间抖一下就把缓存全清空。
  return now - entry.at < ttl;
};

// 未命中和「命中但没有封面」必须能区分：前者要发请求，后者不能发。
// singer 一律给出（没有就是 null），这样调用方不用区分「字段缺失」和「没有歌手」。
function coverLookup(covers, hash, now) {
  if (!coverPlain(covers) || !coverHashOk(hash)) return { hit: false };
  const entry = coverShape(covers[hash]);
  if (!entry || !coverAlive(entry, now)) return { hit: false };
  return { hit: true, url: entry.url, singer: entry.singer ?? null, ...(entry.partial ? { partial: true } : {}) };
}

function pruneCovers(covers, now) {
  const kept = {};
  for (const [hash, raw] of Object.entries(coverPlain(covers) ? covers : {})) {
    const entry = coverShape(raw);
    if (entry && coverAlive(entry, now)) kept[hash] = entry;
  }
  return kept;
}

// 写入一条缓存：先清过期，再按上限淘汰最旧的。
// 返回 null 表示这次写入不合法（调用方据此报错，不要把坏值写进存储）。
function coverStore(covers, hash, url, now, singer) {
  if (!coverHashOk(hash)) return null;
  if (!Number.isInteger(now) || now < 0) return null;
  const entry = coverShape(singer === undefined || singer === null ? { url, at: now } : { url, at: now, singer });
  if (!entry) return null;
  const next = pruneCovers(covers, now);
  next[hash] = entry;
  return { covers: next, evicted: evictCovers(next) };
}

function evictCovers(covers) {
  let evicted = 0;
  const keys = Object.keys(covers);
  if (keys.length > COVER_LIMIT) {
    // at 升序、同 at 按 hash 升序：淘汰顺序必须可复现，否则同一份数据两次运行留下不同的条目。
    const order = keys.sort((left, right) => covers[left].at - covers[right].at || (left < right ? -1 : left > right ? 1 : 0));
    for (const stale of order.slice(0, keys.length - COVER_LIMIT)) { delete covers[stale]; evicted += 1; }
  }
  return evicted;
}

function storeQueueMetadata(covers, entries, at) {
  const next = pruneCovers(covers, at);
  for (const item of entries) {
    if (!coverPlain(item) || !coverHashOk(item.hash) || ['__proto__', 'constructor', 'prototype'].includes(item.hash)) continue;
    if (item.url !== null && (typeof item.url !== 'string' || !/^https?:\/\//i.test(item.url))) continue;
    const native = coverShape({ at, url: item.url, ...(item.singer === undefined ? {} : { singer: item.singer }) });
    if (!native || (native.url === null && !native.singer)) continue;
    const prior = next[item.hash];
    const url = native.url ?? prior?.url ?? null;
    const singer = native.singer ?? prior?.singer;
    next[item.hash] = { at, url, ...(singer ? { singer } : {}), ...(!url || !singer ? { partial: true } : {}) };
  }
  evictCovers(next);
  return next;
}

// /privilege/lite 是唯一「入参只有 hash」的封面通道（/images 与 /audio 均已实测否掉）。
// 参数必须写进 query string、第二个参数给空对象：写成 payload 形式实测 502 / error_code -1。
function coverPath(hash) {
  if (!coverHashOk(hash)) return null;
  return `/privilege/lite?hash=${encodeURIComponent(hash)}`;
}

// 判定一次 /privilege/lite 的响应，三种结论必须能区分开：
//   cover   拿到封面地址（写正缓存）
//   missing 确实没有封面（写负缓存，7 天后再试）
//   failed  这次请求不可信（网络异常、超时、非 200、body.status 不是 1、data 空、信封读不懂）
//
// 这条边界是真机实测逼出来的：**假 hash 也会「成功」**——
// `hash=AAAAAAAABBBBBBBBCCCCCCCCDDDDDDDD` 返回 `status 200 / body.status 1 / dataLen 1`（耗时 3245 ms），
// 只是 `info.image` 是空的。所以 HTTP 状态与 `body.status` 都不能当作「查到了」的证据，
// 也不能当作「确实没有」的证据；唯一可信的信号是 `info.image` 本身。
// 反过来，把服务器抽风、慢到超时（实测这个接口能慢过 3 秒）当成「没有封面」，
// 就会把一次网络波动写成 7 天的负缓存——所以除了 image 为空，其余全部落到 failed，不写负缓存。
// 响应里的 hash 是请求 hash 的原样回显（真机两次实测），但缓存键由调用方用**请求时**的 hash 决定，
// 不拿回显值回写，免得哪天宿主改了归并策略就把缓存写串。
function coverAnswer(answer) {
  if (!coverPlain(answer)) return { kind: 'failed' };
  // kugouapi.request 的既有契约是 {status, body, cookie, headers}（test/sandbox.js）；
  // 未包裹的 body 也认，免得真机形态与夹具不同时整条通道失效。
  const wrapped = Object.prototype.hasOwnProperty.call(answer, 'body');
  if (wrapped && answer.status !== 200) return { kind: 'failed' };
  const body = wrapped ? answer.body : answer;
  if (!coverPlain(body)) return { kind: 'failed' };
  if (body.status !== 1) return { kind: 'failed' };
  const rows = body.data;
  if (!Array.isArray(rows) || rows.length === 0) return { kind: 'failed' };
  // 走到这里，宿主确实为这个 hash 交回了一条记录；下面判定这条记录有没有可用封面。
  const row = coverPlain(rows[0]) ? rows[0] : null;
  if (!row) return { kind: 'failed' };
  const info = coverPlain(row.info) ? row.info : null;
  // #51 返工二（真机）：`/privilege/lite` 对 `C552DCBA…` 回了 `singername = "成立措、勒毛索南卓玛"`，
  // 只是 `info.image` 是空串。旧规则只判 image，把同一条记录里的歌手丢了，
  // 下游 `isolated-lists.mjs` 于是拿不到 `answer.author`，负缓存写成 `{url:null}`（无 singer），
  // 播放条回落成宿主自己的兜底串。歌手与封面是**同一条记录里的两件事**，各判各的：
  // 有封面没歌手、有歌手没封面，都得把自己那半带出去。
  const singerOf = row => coverName(row.singername, 200);
  // 没有歌手就整个键不出现（不是 `author: null`）：隔离层要的是「有没有这个键」。
  const withSinger = (result, row) => {
    const author = singerOf(row);
    return author === null ? result : { ...result, author };
  };
  // 只有「宿主明确说这一首没有封面」才写负缓存：info 存在，且 image 是明确的空串（含全空白）。
  // #51 返工（真机 §7）：info 缺失 / info 为 null / 没有 image 键 / image 为 null 或不是字符串，
  // 都是「这一次没说」——旧版本把它们判成 missing，写出 7 天负缓存，
  // 于是接口恢复之后那首歌也不会再被问一次，播放条一直显示宿主的兜底歌手。
  if (!info || typeof info.image !== 'string') return { kind: 'failed' };
  if (info.image.trim().length === 0) return withSinger({ kind: 'missing' }, row);
  const url = info.image.trim().replace('{size}', '480');
  // 地址加载不出来也等于没有封面：protocol-relative 在 file 页会解析成 file://，
  // file: 地址与超长地址同样进不了 <img>。这些都稳定复现，所以按 missing 记住，别反复重查。
  // 歌手照样带出去：地址不可用与「这个人不知道是谁」是两件事。
  if (!/^https?:\/\//i.test(url) || url.length > COVER_URL_LIMIT) return withSinger({ kind: 'missing' }, row);
  // 歌手只在宿主自己没给出真实歌手时用来补位（「缺失时不要覆盖已有的 author」）；
  // 专辑名是可选展示信息。
  return withSinger({ kind: 'cover', url, album: coverName(row.albumname, 200) }, row);
}

// 把持久化的来源描述还原成宿主能认的歌对象，只为让隔离内容脚本把它当作 rawQueue 的元素交给会话。
// 三个分支的字段名与 describeSong 一一对应（local/cloud/online 都以 hash 为身份），
// 所以 describeSong(hostSong(entry)) 必须还原出同一个 entry；这不是伪造身份，是同一份描述的往返。
// 本地条目刻意只给 hash：宿主的 `rk()` 会自己到 `localSong:<hash>` 记录里取句柄，
// 这正是「重启后不靠 File 也能恢复」的宿主原生路径（源码核对见本票证据文档）。
function hostSong(entry) {
  if (!entry || typeof entry !== 'object') throw new Error('缺少可靠来源身份');
  if (entry.source === 'local') return { isLocal: true, hash: entry.hash || entry.id, name: entry.name };
  if (entry.source === 'cloud') return { isCloud: true, hash: entry.hash || entry.id, name: entry.name };
  return { hash: entry.hash || entry.id, name: entry.name };
}

// 来源与身份：只认宿主自己的标记与标识，不按歌名合并、不按数组下标当身份、不伪造 hash。
// 本地身份就是宿主自己的 hash（同样是 IndexedDB 句柄记录的键，见 `KO` 与 `tk` 的源码核对）；
// 队列里的云盘条目只有 hash（没有 fileid/kv_id，那两个字段只存在于云盘页列表对象），
// 所以云的 fileid 只作为没有 hash 时的兜底。

function describeSong(song) {
  if (!song || typeof song !== 'object') throw new Error('缺少可靠来源身份');
  // 已经是来源描述就直接归一返回：会话里存的条目就是这个形状。
  // 持久化条目没有 isLocal/isCloud 标记，若再按宿主字段推断，本地条目会被当成在线歌，
  // 于是「点自己列表里的本地歌」找不到条目、更会走错播放入口。
  if ((song.source === 'online' || song.source === 'local' || song.source === 'cloud') && song.id) {
    return { source: song.source, id: String(song.id), hash: song.hash || '', name: song.name || '' };
  }
  // 本地判定与宿主一致：宿主 bundle 里是
  // `!!e?.isLocal || String(e?.hash || '').startsWith('local_')`（@385797），
  // 只认 isLocal 会让「只带 local_ hash、丢了标记」的本地队列条目落到在线分支走错播放入口。
  // 在线歌的 hash 是 32 位十六进制，不可能以 local_ 开头，所以这条兜底不会误伤在线歌；
  // 云盘仍只看 isCloud，不跟着这条兜底走。
  const source = song.isLocal || String(song.hash || '').startsWith('local_')
    ? 'local'
    : song.isCloud ? 'cloud' : 'online';
  const identity = source === 'local' ? song.hash || song.cacheKey
    : source === 'cloud' ? song.hash || song.fileid || song.kv_id
      : song.hash || song.FileHash;
  if (!identity) throw new Error('缺少可靠来源身份');
  return { source, id: String(identity), hash: song.hash || song.FileHash || '', name: song.name || song.OriSongName || '' };
}

// In-memory prototype state only.
// ↑ 上一行是 `mv3-writable/build-main.mjs` 的分割标记：只有标记之上的宿主访问会进入 MAIN 能力层，
//   这一段是列表会话策略，不进 MAIN。自本票起它不再只是内存原型：可以注入持久化端口（store）
//   把每个账号的 5 个列表存进 Worker；不注入端口时保持第 2 轮的纯内存语义（现有隔离场景依赖它）。
// rules: 规格 11-13/17（追加末尾、记录跟随身份、恢复回退、清空保留模式由宿主负责）
function accountLists(adapter, options = {}) {
  // store 的形状就是 Worker 的动作：{ open(accountId) → {ok, generation, account, imported}, save({accountId, generation, account, imported}) → {ok} }。
  // 页面世界没有 chrome.runtime，所以端口必须由调用方注入（隔离内容脚本传 Worker 代理，Node 测试传真 Worker）。
  const store = options.store ?? null;
  const docs = new Map();
  const generations = new Map();
  const confirmations = new Map();
  const intents = new Map();
  const epochs = Array.from({ length: LIST_COUNT }, () => 0);
  const errorListeners = new Set();
  // 本会话里每个账号「首次导入」的结果（内存，不持久化）。
  const firstImports = new Map();
  let imported = { done: false, accountId: null };
  let readyState = { ok: true, mode: store ? 'persistent' : 'memory' };
  let confirmToken = 0;
  let playToken = 0;
  let pendingWrites = 0;
  let saveError = null;
  // 保存失败属于哪个账号、哪个代次（规格 5：过期的一律不提交）。没有归属的失败会串到新账号上。
  let saveErrorOwner = null;
  let chain = Promise.resolve();
  let detached = null;
  // 宿主队列的观测记录（内存，按账号）。判定只看可观测状态：两次快照的条目身份与顺序，
  // 不看调用了哪个函数、也不看调用次数（要求 2）。这里只是记录，绝不改任何列表。
  const tracked = new Map();
  // 「这次替换已经问过了」的记录：取消之后同一次替换不许反复弹（要求 5）。
  const asked = new Map();

  function assertIndex(index) {
    if (!Number.isInteger(index) || index < 0 || index >= LIST_COUNT) throw new Error('列表编号无效');
  }
  function assertLease(account, lease) {
    if (!lease || lease.id !== account.id || lease.generation !== account.generation) throw new Error('账号已切换：拒绝过期操作');
  }
  // 读取当前账号的存储文档。持久化模式下未加载完就不允许操作：同步 API 不能悄悄写错账号。
  function selected() {
    const account = adapter.account();
    if (!account.id) throw new Error('未登录');
    if (!docs.has(account.id)) {
      if (store) throw new Error('列表未就绪：等待账号数据加载');
      docs.set(account.id, emptyAccount());
    }
    return { account, doc: docs.get(account.id) };
  }
  function checkedPlayIntent(token, lease) {
    const { account, doc } = selected();
    assertLease(account, lease);
    const intent = intents.get(token);
    if (!intent || intent.account !== account.id || intent.generation !== account.generation || intent.epoch !== epochs[intent.index]) throw new Error('播放意图已失效：拒绝播放');
    return { account, doc, intent };
  }
  function queueEntries() {
    const entries = [];
    let skipped = 0;
    for (const song of adapter.rawQueue()) {
      try { entries.push(describeSong(song)); } catch { skipped += 1; }
    }
    return { entries, skipped };
  }
  function enqueue(task) {
    pendingWrites += 1;
    const run = chain.then(task);
    chain = run.then(() => { pendingWrites -= 1; }, () => { pendingWrites -= 1; });
    return run;
  }
  async function saveAccount(accountId) {
    const doc = docs.get(accountId);
    if (!store || !doc) return null;
    const outcome = await store.save({ accountId, generation: generations.get(accountId), account: doc, imported });
    if (!outcome || outcome.ok !== true) throw new Error(outcome?.error ?? '保存失败：未收到确认');
    // 成功只清掉这个账号自己的失败消息；别的账号的失败归属不变。
    if (saveErrorOwner === null || saveErrorOwner === accountId) { saveError = null; saveErrorOwner = null; }
    return outcome;
  }
  // 保存失败必须显式暴露（规格 16）：失败消息留在 status() 里，并通知订阅者，下一次成功才清除。
  // 但「下一次成功」必须是同一账号同一代次：切换账号后迟到的旧失败不得显示在新账号上（规格 5）。
  function persist(accountId) {
    if (!store) return Promise.resolve();
    const generation = generations.get(accountId);
    return enqueue(() => saveAccount(accountId)).catch(error => {
      if (generations.get(accountId) !== generation) return null;
      let currentId = null;
      try { currentId = adapter.account()?.id ?? null; } catch { currentId = null; }
      if (currentId !== accountId) return null;
      saveError = String(error?.message ?? error);
      saveErrorOwner = accountId;
      for (const fn of errorListeners) { try { fn(saveError); } catch { /* 订阅者自己的错误不影响保存链 */ } }
      return null;
    });
  }
  // 打开一个账号：取它的代次和存储文档；第一次在已登录状态启用时把宿主原队列整体归入列表 1。
  // 只读 adapter.rawQueue()，不调用任何播放器方法，所以导入不打断播放。
  async function openAccount(accountId) {
    // 换账号就换失败归属：上一个账号的保存失败不搬到这个账号上（规格 5/16）。
    if (saveErrorOwner !== null && saveErrorOwner !== accountId) { saveError = null; saveErrorOwner = null; }
    const opened = await store.open(accountId);
    if (!opened || opened.ok !== true) {
      return { state: { ok: false, mode: 'persistent', kind: opened?.kind ?? 'unavailable', error: opened?.error ?? '列表存储不可用：拒绝操作' }, firstImport: null };
    }
    imported = opened.imported ? { ...opened.imported } : { done: false, accountId: null };
    generations.set(accountId, opened.generation);
    const stored = opened.account ? accountShape(opened.account) : null;
    docs.set(accountId, stored ?? emptyAccount());
    const root = { accounts: { [accountId]: docs.get(accountId) }, imported };
    const backlog = queueEntries();
    const outcome = importQueue(root, accountId, backlog.entries);
    imported = root.imported;
    const state = { ok: true, mode: 'persistent', generation: opened.generation, imported: { ...imported } };
    // 首次导入只发生一次，但「这次启用刚导入了几首」要能被任何一次打开回报：记在会话内存里，
    // 否则先由账号监听触发导入、再调 ready() 时，面板就看不到那句一次性说明了。
    if (outcome.imported) firstImports.set(accountId, { ...outcome, skipped: backlog.skipped });
    return { state, firstImport: firstImports.get(accountId) ?? null };
  }
  if (typeof adapter.onAccount === 'function') {
    detached = adapter.onAccount(({ id }) => {
      if (!store || !id) return;
      // 账号切换：先让排在链上的旧账号写入落地（那时旧账号仍是活动账号），再加载新账号。
      readyState = { ok: false, mode: 'persistent', kind: 'switching', error: '账号已切换：列表加载中' };
      enqueue(async () => {
        const { state, firstImport } = await openAccount(id);
        readyState = state;
        if (firstImport) {
          try { await saveAccount(id); } catch (error) { readyState = { ...state, ok: false, kind: 'save-failed', error: String(error?.message ?? error) }; }
        }
      }).catch(error => { readyState = { ok: false, mode: 'persistent', kind: 'unavailable', error: String(error?.message ?? error) }; });
    });
  }

  return {
    lease() { return { ...selected().account }; },
    // 初始化入口：持久化模式下必须先 await ready()，之后同步 API 才可用。
    async ready() {
      if (!store) { readyState = { ok: true, mode: 'memory' }; return readyState; }
      const account = adapter.account();
      if (!account.id) { readyState = { ok: false, mode: 'persistent', kind: 'signed-out', error: '未登录' }; return readyState; }
      const { state, firstImport } = await openAccount(account.id);
      readyState = state;
      if (firstImport) {
        await persist(account.id);
        readyState = saveError === null ? { ...state, firstImport } : { ...state, ok: false, kind: 'save-failed', error: saveError, firstImport };
      }
      return readyState;
    },
    settled() { return chain.then(() => undefined, () => undefined); },
    status() { return { ok: saveError === null, error: saveError, pending: pendingWrites, mode: store ? 'persistent' : 'memory', ready: readyState }; },
    onSaveError(fn) { errorListeners.add(fn); return () => errorListeners.delete(fn); },
    async close() { if (detached) { detached(); detached = null; } errorListeners.clear(); await this.settled(); },
    // 浏览：只看不动。不切歌、不改当前列表（规格 12）。
    browse(index, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      doc.browsing = index;
      persist(account.id);
      return index;
    },
    current() { return selected().doc.current; },
    browsing() { return selected().doc.browsing; },
    // 当前列表：只有“点了某首歌”或“从该列表播放”才会变（规格 12）。
    activate(index, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      doc.current = index;
      persist(account.id);
      return index;
    },
    // 点某首歌：把要播放的歌曲交回调用方，由它从头播放。
    // 本层不调用宿主播放方法；播放失败与副作用由调用方按规格 16 处理。
    // 当前列表**不在这里**改：一次点播可能失败（断网、文件丢了、云盘登录失效），
    // 失败的播放不许提交当前列表变更（规格 16），所以激活推迟到 commitPlay —— 只有宿主真的开播了才落。
    selectSong(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      if (indexOfItem(doc.lists[index].items, item) < 0) throw new Error('歌曲不在列表中');
      return { index, current: doc.current, item: { ...item } };
    },
    rename(index, name, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      const saved = renameList(doc.lists, index, name);
      persist(account.id);
      return saved;
    },
    name(index) { const { doc } = selected(); assertIndex(index); return doc.lists[index].name; },
    view() {
      const { doc } = selected();
      return {
        current: doc.current,
        browsing: doc.browsing,
        lists: doc.lists.map((list, index) => ({ index, name: list.name, count: list.items.length, record: doc.records[index]?.id ?? null }))
      };
    },
    add(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      if (typeof item.hash !== 'string' || !item.hash.trim()) throw new Error('缺少宿主 hash：拒绝添加');
      const outcome = addItem(doc.lists[index].items, item);
      if (outcome.added) persist(account.id);
      return outcome;
    },
    // 菜单点选统一走这里：往目标列表末尾追加，不切列表、不改记录、不碰播放（规格 13）。
    // 返回三态而不是抛错，菜单才能区分「加好了」「已经有了」「要我选来源」三种提示。
    append(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      if (typeof item.hash !== 'string' || !item.hash.trim()) throw new Error('缺少宿主 hash：拒绝添加');
      const plan = planAdd(doc.lists[index].items, item);
      if (plan.kind === 'conflict') return { status: 'conflict', ...plan };
      if (plan.kind === 'duplicate') return { status: 'duplicate', hint: '已存在', length: doc.lists[index].items.length };
      doc.lists[index].items.push({ source: item.source, id: item.id, hash: item.hash, name: item.name });
      persist(account.id);
      return { status: 'appended', length: doc.lists[index].items.length };
    },
    // 冲突三选落地。只有 replace 动数据；记录原本指向被替换的那一首时，跟着换成新身份（还是同一首歌）。
    resolve(index, song, lease, choice) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      const outcome = resolveConflict(doc.lists[index].items, item, choice);
      if (outcome.status === 'replaced') {
        const record = doc.records[index];
        if (record && identify(record) === identify(outcome.previous)) {
          doc.records[index] = { source: item.source, id: item.id, hash: item.hash, name: item.name };
        }
        persist(account.id);
      }
      return { status: outcome.status, at: outcome.at, previous: outcome.previous };
    },
    // 记录只保存歌曲身份；不保存歌曲内秒数（规格 10/12）。
    note(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const item = describeSong(song);
      const at = indexOfItem(doc.lists[index].items, item);
      if (at < 0) throw new Error('记录歌曲不在列表中');
      if (doc.records[index] && identify(doc.records[index]) === identify(item) && saveError === null) {
        return { ...doc.records[index] };
      }
      doc.records[index] = { ...doc.lists[index].items[at] };
      persist(account.id);
      return { ...doc.records[index] };
    },
    recordOf(index) { const { doc } = selected(); assertIndex(index); const record = doc.records[index]; return record ? { ...record } : null; },
    items(index) { const { doc } = selected(); assertIndex(index); return doc.lists[index].items.map(item => ({ ...item })); },
    // 恢复：记录歌曲（从头开始）→ 第一首 → 空列表只提示，不打断当前播放。
    restore(index) { const { doc } = selected(); assertIndex(index); return restorePlan(doc.lists[index].items, doc.records[index]); },
    // 排序只动列表；记录按身份跟随，不因旧索引漂移（规格 41/12）。
    move(index, song, to, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const ids = moveItem(doc.lists[index].items, describeSong(song), to);
      persist(account.id);
      return ids;
    },
    // 移除：记录曲被删优先原后一首，否则剩余前一首，空则清记录（规格 17/55）。
    remove(index, song, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const outcome = removeItem(doc.lists[index].items, doc.records[index], describeSong(song));
      doc.records[index] = outcome.record;
      persist(account.id);
      return { removed: outcome.removed, record: outcome.record?.id ?? null };
    },
    // 播放意图：插件先取令牌，真正调用宿主前再提交。确认清空或账号切换后令牌作废，
    // 迟到的结果在碰到宿主之前就被拒（规格 17；宿主的 clearQueue 不会撤回已解析的请求）。
    // 带 song 时把这首歌的身份一起记下：只有宿主真的开始播放之后，调用方才用 commitPlay 落记录。
    // 记录跟身份不跟索引，也不保存秒数（规格 10/12）；播放失败或账号换了，记录就停在原处不动。
    beginPlay(index, lease, song) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      let item = null;
      if (song !== undefined && song !== null) {
        const wanted = describeSong(song);
        const at = indexOfItem(doc.lists[index].items, wanted);
        if (at < 0) throw new Error('记录歌曲不在列表中');
        item = { ...doc.lists[index].items[at] };
      }
      const token = `play-${++playToken}`;
      intents.set(token, { index, account: account.id, generation: account.generation, epoch: epochs[index], item });
      return { token, index, item };
    },
    playIntent(token, lease) {
      const { doc, intent } = checkedPlayIntent(token, lease);
      return { item: intent.item && { ...intent.item }, items: doc.lists[intent.index].items.map(item => ({ ...item })) };
    },
    // 宿主真的开播之后才把播放记录和当前列表一起提交。
    commitPlay(token, lease) {
      const { account, doc, intent: { index, item } } = checkedPlayIntent(token, lease);
      intents.delete(token);
      doc.current = index;
      if (item) doc.records[index] = { ...item };
      persist(account.id);
      return true;
    },
    // 清空：请求与执行分离。未拿到用户确认前不动内容，确认后清内容和记录；
    // 停止播放与“保留模式”由宿主队列负责（本层不持有播放状态）。
    requestClear(index, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const token = `clear-${++confirmToken}`;
      confirmations.clear();
      confirmations.set(token, { index, account: account.id, generation: account.generation,
        list: JSON.stringify(doc.lists[index]), current: doc.current });
      return { token, index, items: doc.lists[index].items.length };
    },
    cancelClear(token) { return confirmations.delete(token); },
    checkClear(token, lease) {
      const { account, doc } = selected();
      assertLease(account, lease);
      const pending = confirmations.get(token);
      if (!pending || pending.account !== account.id || pending.generation !== account.generation) throw new Error('确认已失效：拒绝清空');
      if (pending.current !== doc.current || pending.list !== JSON.stringify(doc.lists[pending.index])) throw new Error('列表内容已变化，请重新确认清空');
      return pending.index;
    },
    confirmClear(token, lease) {
      this.checkClear(token, lease);
      const { account, doc } = selected();
      const pending = confirmations.get(token);
      confirmations.delete(token);
      doc.lists[pending.index].items.length = 0;
      doc.records[pending.index] = null;
      epochs[pending.index] += 1;
      persist(account.id);
      return { index: pending.index, items: 0, record: null };
    },
    // ── 宿主队列整体替换（票 14）─────────────────────────────────────────────
    // 判定只用可观测状态：把宿主队列描述成条目数组，比较两次快照的身份与顺序（要求 2）。
    // 这里**不写任何列表**：只登记现状并给出「要不要问用户」的结论（要求 1）。
    observeQueue() {
      let entries;
      try { entries = queueEntries().entries; } catch { return { kind: 'unknown', key: '', asked: false }; }
      const key = queueKey(entries);
      const owner = adapter.account().id;
      const previous = owner === null ? null : tracked.get(owner) ?? null;
      if (owner !== null) tracked.set(owner, entries);
      if (!previous) return { kind: 'same', key, asked: false };
      const kind = classifyQueue(previous, entries).kind;
      return { kind, key, asked: owner !== null && asked.get(owner) === key };
    },
    // 用户取消这次同步：记下「这份队列已经问过了」，同一次替换不再反复弹（要求 5）。
    dismissQueue(key) {
      const owner = adapter.account().id;
      if (owner === null || typeof key !== 'string' || key === '') return false;
      asked.set(owner, key);
      return true;
    },
    // 只算计划、不改数据：选择器据此显示会覆盖成几首，或超限时说明无法同步（要求 6）。
    adoptionPlan(index, options = {}) {
      const entries = queueEntries().entries;
      if (index === undefined) return adoptPlan({ name: '', items: [] }, entries, { sources: options.sources });
      const { doc } = selected();
      assertIndex(index);
      return adoptPlan(doc.lists[index], entries, { record: doc.records[index], sources: options.sources });
    },
    // 用户确认之后：整份覆盖被选中的那**一个**列表，记录按身份重建；
    // 只同步已换过的宿主队列时保留当前列表和浏览列表。确认歌单播放后，记录实际开播的歌曲。
    adoptQueue(index, lease, options = {}, key, started = null) {
      const { account, doc } = selected();
      assertLease(account, lease);
      assertIndex(index);
      const entries = queueEntries().entries;
      if (typeof key === 'string' && key !== '' && queueKey(entries) !== key) throw new Error('队列已变化：拒绝同步');
      const plan = adoptPlan(doc.lists[index], entries, { record: doc.records[index], sources: options.sources });
      // #36：skipped 一路带出去，面板才能说清「其中 N 首数据不全，已跳过」，
      // 而不是安静地少报数量（校验本身不放宽）。
      if (plan.kind === 'too-many') return { status: 'too-many', count: plan.count, limit: plan.limit, skipped: plan.skipped };
      if (plan.kind === 'conflict') return { status: 'conflict', hash: plan.hash, sources: plan.sources, skipped: plan.skipped };
      if (plan.kind === 'empty') return { status: 'empty', count: 0, record: null, skipped: plan.skipped };
      const played = started && plan.items[indexOfItem(plan.items, started)];
      if (started && !played) throw new Error('当前歌曲不在已确认的歌单中');
      doc.lists[index].items = plan.items;
      doc.records[index] = played ? { ...played } : plan.record;
      if (played) {
        doc.current = index;
        doc.browsing = index;
      }
      epochs[index] += 1;
      persist(account.id);
      return { status: 'adopted', count: plan.count, record: doc.records[index], skipped: plan.skipped };
    },
    counts() { return selected().doc.lists.map(list => list.items.length); }
  };
}


// 隔离内容脚本里的列表面板逻辑：只有命令与可观察结果，不碰 DOM、不碰 chrome API、不碰宿主私有对象。
// 宿主能力经 `capability`（MAIN 世界的 snapshot/play）取得，持久化经 `worker`（Worker 的 open/save）完成，
// 所以这一层可以在 Node 里用假宿主 + 真 Worker 直接测（test/isolated-lists.test.mjs）。
// 职责划分见规格 19：MAIN=宿主能力，本层=会话策略与呈现，Worker=校验与持久化。




function createLists({ capability, worker, confirmStarted }) {
  let accountId = null;
  let generation = 0;
  let queue = [];
  let queueRevision = 0;
  let confirmingPlaylist = false;
  // 待用户决定的「宿主队列整体替换」。登记在这里而不是每次现算，是因为会话层每观测一次
  // 就会把基线推进到当前队列：只算一次的话，没等用户回答，第二次观测就变成「没变化」，
  // 提示会凭空消失。这里只存观测到的事实与当时的租约，不含任何列表数据（要求 1）。
  let pendingAdopt = null;
  // #21：用户取消过的那一份替换，按 queueKey 记成作废。它必须比 pendingAdopt 与 adapter 的 asked
  // 活得更久——取消的往返是异步的，而「取消之后才落地的观测应答」正是在这段缝里把弹窗叫回来的。
  const cancelledKeys = new Set();
  const isCancelled = key => typeof key === 'string' && key !== '' && cancelledKeys.has(key);
  const accountListeners = new Set();
  // 会话只认这个代理：账号与队列都来自 MAIN 的快照，代次由本层在账号变化时推进。
  // 它不持有任何宿主对象，rawQueue() 交回的是由来源描述重建的歌对象。
  const proxy = {
    account() { return { id: accountId, generation }; },
    rawQueue() { return queue.map(hostSong); },
    onAccount(fn) { accountListeners.add(fn); return () => accountListeners.delete(fn); }
  };
  const session = accountLists(proxy, {
    store: {
      open: id => worker({ action: 'open', accountId: id }),
      save: value => worker({ action: 'save', ...value })
    }
  });

  // 退出登录或切换账号：先让旧账号在保存链上的写入落地（此刻它还是活动账号），再暂停宿主播放。
  // 暂停走能力层已有的 pause 动作，不新造宿主调用；宿主拒绝暂停也不能连累账号切换本身。
  async function stopPlayback() {
    await session.settled();
    try { await capability('pause'); } catch { /* 宿主拒绝暂停不影响账号切换 */ }
  }

  // ---- 封面缓存（票 #27 / 7s；后台预热已按票 #31 / 7u 取消） ----
  // 宿主播放条只认 `currentSong.img`（没有按 hash 反查的兜底），而点歌走
  // `addSongToQueue(hash, name, img, author)`：不把封面交进去，用户看到的就是默认占位图。
  // 取图通道是 `/privilege/lite?hash=…`（MAIN 能力层的 cover 动作），判定规则在 cover-store.mjs。
  //
  // 播放路径查缓存，未命中才取。面板单独限制开播等待时间，较晚返回的有效结果仍可写缓存。
  // #31（7u）：这里曾经还有第 ③ 件「打开列表就后台预热」（串行 350ms 一条、一轮最多 50 条）。
  // 真机实测打开一个 491 首的列表会连发约 49 次 `/privilege/lite`、持续约 53 秒，
  // 用户决定「只在播放时读取就行了」，于是整段预热连同它的调度状态一起删掉：
  // 封面现在只在真正播放某一首时才按需取一次。
  let covers = {};

  async function loadCovers() {
    covers = {};
    if (accountId === null) return;
    try {
      const answer = await worker({ action: 'covers', accountId });
      // 读不懂的缓存只当空的用：封面是可重取的公开数据，不像列表那样必须原样保护（规格 11 针对的是后者）。
      if (answer?.ok === true && answer.covers && typeof answer.covers === 'object') covers = answer.covers;
    } catch { covers = {}; }
  }

  // 命中就是命中，负缓存（url 为 null）也算命中——它的意义正是「别再问一次」。
  function cachedCover(hash) {
    if (typeof hash !== 'string' || hash === '') return null;
    try {
      const found = coverLookup(covers, hash, Date.now());
      return found.hit ? found : null;
    } catch { return null; }
  }

  async function remember(hash, url, singer) {
    const now = Date.now();
    const written = coverStore(covers, hash, url, now, singer);
    if (!written) return;
    covers = written.covers;
    if (accountId === null) return;
    try {
      await worker({ action: 'cover-put', accountId, hash, url, at: now, singer });
    } catch { /* 存不下不影响播放：下一次播放再取一遍 */ }
  }

  // 取一次。返回 `{ url, singer }`：url 是可用地址（没有封面就是 null），singer 是没有就是 null。
  // #51（7y）：/privilege/lite 的响应里除了 info.image 还有 singername —— 那是宿主自己用的
  // 规范化歌手名，取图本来就要发这一次请求，歌手是**顺手**带回的，不额外发第二遍。
  // 只有「明确说没有」（kind === 'missing'）才写负缓存；超时、抛错、ok:false 一律不写——
  // 那些情形分不清是服务器抽风还是真没有，写下去会让这首歌 7 天内都不再被问一次。
  async function fetchCover(hash, name, cached = null, retry = null) {
    const owner = accountId;
    const ownerGeneration = generation;
    const sameOwner = () => accountId === owner && generation === ownerGeneration;
    // 桥超时或出错不能当成缺资料。仅有效响应能写缓存。
    const request = async () => {
      try { return await capability('cover', { hash, name }); } catch { return null; }
    };
    const usable = answer => answer?.ok === true &&
      (answer.kind === 'missing' || (answer.kind === 'cover' && typeof answer.url === 'string'));
    let answer = await request();
    if (!usable(answer) && sameOwner() && retry && await retry() && sameOwner()) {
      answer = await request();
    }
    // 中途换了账号：这次结果属于上一个账号的上下文，直接作废。
    if (!sameOwner()) return null;
    if (!usable(answer)) return null;
    const hasCover = answer.kind === 'cover';
    const singer = cached?.singer ?? (typeof answer.author === 'string' && answer.author !== '' ? answer.author : null);
    const url = cached?.url ?? (hasCover ? answer.url : null);
    void remember(hash, url, singer ?? undefined);
    return { url, singer };
  }

  // 播放路径：先查缓存，未命中才取。任何失败都只是「没有封面」，绝不影响这次播放。
  // 本地歌与云盘歌**一条都不许问** `/privilege/lite`：那条接口只认在线 hash，
  // 别的来源打过去要么 200 + 空 image（写脏 7 天负缓存），要么把播放白拖到预算用完；
  // 这两种来源的封面由宿主自己的播放入口带（票面「不做」清单：不碰它们的元数据）。
  // 命中缓存时歌手也一起给出（#51）：缓存条目里的 singer 就是上一次 /privilege/lite 的答案。
  async function coverFor(hash, name, source, needSinger = false, retry = null) {
    if (source !== 'online') return null;
    const cached = cachedCover(hash);
    // #51 返工（真机 §7）：`{url:null}` 且没有 singer 的条目是旧版本写歪的「中毒」负缓存——
    // 它当时记的是「这次响应什么都没说」，不是「确实没有封面」。这种条目按未命中处理，
    // 再查一次，取到就覆盖，失败时保留旧记录。
    // 带 singer 的负缓存不在此列：那是接口明确给出的歌手，没有理由再问一遍。
    const poisoned = cached !== null && cached.url === null && !cached.singer;
    if (cached && (cached.partial || (needSinger && !cached.singer))) {
      const lease = currentLease();
      const fetched = await fetchCover(hash, name, cached, retry);
      if (!lease || lease.id !== accountId || lease.generation !== generation) return null;
      return fetched ?? { url: cached.url, singer: cached.singer };
    }
    if (cached && !poisoned) return { url: typeof cached.url === 'string' ? cached.url : null, singer: cached.singer };
    return fetchCover(hash, name, null, retry);
  }

  async function rememberAdoptedMetadata(index, snapshot, lease) {
    if (!Array.isArray(snapshot.queueMetadata)) return;
    const hashes = new Set(session.items(index).filter(item => item.source === 'online').map(item => item.hash));
    const entries = snapshot.queueMetadata.filter(item => item && hashes.has(item.hash));
    if (!entries.length) return;
    try {
      const workerGeneration = session.status().ready?.generation;
      const result = await worker({ action: 'cover-put-queue', accountId: lease.id, generation: workerGeneration, entries });
      if (result?.ok && accountId === lease.id && generation === lease.generation) covers = result.covers;
    } catch { /* Display cache is optional. The list was saved separately. */ }
  }

  // 退出登录：不建访客列表集（规格 7），并让旧账号的播放停下来（验收 1）。
  // 只要已经不在登录态，重复的「未登录」快照不会再暂停一次，也不会再写存储。
  async function signOut() {
    if (accountId === null) return;
    await stopPlayback();
    accountId = null;
    generation += 1;
    queue = [];
    // 封面缓存跟着账号上下文一起作废。
    covers = {};
    for (const fn of accountListeners) fn({ id: null, generation });
  }

  // 取一次宿主快照。账号变了就推进代次：切走前拿到的租约、菜单上下文、在途结果全部作废（规格 6）。
  async function attach(payload, revision = queueRevision) {
    const snapshot = await capability('snapshot', payload);
    if (revision !== queueRevision) throw failure('队列观测已过期', 'stale-queue');
    if (!snapshot || snapshot.ok !== true) {
      const kind = typeof snapshot?.kind === 'string' ? snapshot.kind : null;
      if (kind === 'signed-out') await signOut();
      throw failure(snapshot?.error ?? '宿主快照不可用', kind);
    }
    if (typeof snapshot.accountId !== 'string' || snapshot.accountId === '') {
      await signOut();
      throw failure('未登录', 'signed-out');
    }
    queue = Array.isArray(snapshot.queue) ? snapshot.queue : [];
    if (snapshot.accountId !== accountId) {
      // 切换账号：旧账号数据先落地，再暂停宿主，最后才推进代次。
      // 顺序不能反：保存必须算在旧账号名下，暂停必须在旧账号还活着的时候发。
      // 首次登录不算切换：没有「上一个账号」在放歌，不该替用户停掉宿主当前的播放。
      const previous = accountId;
      if (previous !== null) await stopPlayback();
      accountId = snapshot.accountId;
      lastTrack = trackKey(snapshot.current);
      generation += 1;
      // 换了账号：上一个账号还没处理的「队列整体替换」作废，绝不能拿它去问新账号（要求 8）。
      pendingAdopt = null;
      // 作废标记同理属于上一个账号：新账号的队列是另一回事，不能被旧 key 压着不问。
      cancelledKeys.clear();
      for (const fn of accountListeners) fn({ id: accountId, generation });
      // 换号时的快照取自暂停之前，不能把上一账号的曲目留在新面板。
      if (previous !== null) return { ...snapshot, current: null, playing: false, currentMetadataMissing: null };
    }
    return snapshot;
  }

  function view(snapshot) {
    const status = session.status();
    const ready = status.ready ?? {};
    const state = session.view();
    let items = [];
    // 面板要能在正在浏览的列表里点歌：只取这一个列表的内容，不把 5 个列表都摊开。
    try { items = session.items(state.browsing).map(item => ({ ...item })); } catch { items = []; }
    return {
      ok: true,
      accountId,
      lists: state.lists,
      current: state.current,
      browsing: state.browsing,
      items,
      // 保存失败必须显式显示，不能只留在控制台里（规格 16）。
      save: status.ok ? null : status.error,
      pending: status.pending,
      // 第一次在已登录状态启用时导入了几首、跳过几首、因容量上限截掉几首，
      // 面板据此给出一次性说明（截断必须说出来，不能悄悄少存）。
      imported: ready.firstImport
        ? { count: ready.firstImport.count, skipped: ready.firstImport.skipped, truncated: ready.firstImport.truncated ?? 0, hint: ready.firstImport.hint ?? null }
        : null,
      playing: snapshot ? snapshot.playing === true : null,
      currentMetadataMissing: snapshot?.currentMetadataMissing ?? null,
      currentSong: snapshot && snapshot.current ? snapshot.current : null,
      // 待用户决定的整体替换：面板据此决定要不要弹选取器。只描述事实与当时的租约，
      // 用户不点确认就什么都不会发生（要求 1）。
      offer: offerView(snapshot?.playlist)
    };
  }

  // 选取器要显示的信息：会覆盖成几首、是不是超限（要求 6）、有没有跨来源同 hash 需要选（要求 7）。
  // 只读：算不出来（列表未就绪）就先不给数量，面板照常能弹出并让用户取消。
  function offerView(playlist) {
    if (playlist && !isCancelled(playlist.key)) {
      const { key, count, loading, error } = playlist;
      return { key, count, loading, error, playlist: true, lease: currentLease() };
    }
    if (!pendingAdopt || isCancelled(pendingAdopt.key)) return null;
    const offer = {
      key: pendingAdopt.key,
      lease: pendingAdopt.lease ? { ...pendingAdopt.lease } : null,
      count: 0,
      tooMany: null,
      conflict: null
    };
    try {
      const plan = session.adoptionPlan();
      if (plan.kind === 'adopt') offer.count = plan.count;
      else if (plan.kind === 'too-many') { offer.count = plan.count; offer.tooMany = { count: plan.count, limit: plan.limit }; }
      else if (plan.kind === 'conflict') offer.conflict = { hash: plan.hash, sources: plan.sources };
    } catch { /* 列表未就绪：先不给数量 */ }
    return offer;
  }

  // 首次看到当前曲只是建立基线。恢复备份、重新打开或取消承接都不能覆盖已有记录。
  let lastTrack = null;
  const trackKey = item => item ? JSON.stringify([item.source, item.id, item.hash]) : null;
  async function observePlayback(snapshot, initial = false) {
    const current = snapshot.current;
    const key = trackKey(current);
    if (!initial && key === lastTrack) return;
    if (initial || !current || pendingAdopt || snapshot.playlist || confirmingPlaylist) {
      lastTrack = key;
      return;
    }
    if (!snapshot.playing || snapshot.accountId !== accountId) return;
    lastTrack = key;
    try { session.note(session.current(), current, session.lease()); }
    catch { return; } // 宿主还可以从列表外播放。
    await session.settled();
  }

  // 失败要带上可判定的类别：只有「未登录」值得等，存储损坏/版本未知是永久失败，
  // 调用方必须停止重试并把原因显示出来，不能当成「还没登录」无限轮询（验收 11）。
  const failure = (message, kind) => Object.assign(new Error(message), { kind: typeof kind === 'string' ? kind : null });
  const failed = error => ({
    ok: false,
    kind: typeof error?.kind === 'string' ? error.kind : null,
    error: String(error?.message ?? error)
  });

  // 持久化模式的初始化结果必须逐次检查：ready() 返回 ok:false 时列表根本没加载，
  // 后面的 session.view() 只会抛出「列表未就绪」，把真实原因（corrupt / unknown-version）盖掉。
  // 例外是「保存失败」：账号文档已经加载好了，只是这次写入没落地，面板要照常显示并标出保存失败。
  async function opened() {
    const state = await session.ready();
    if (state?.ok === true || state?.kind === 'save-failed') return state;
    throw failure(state?.error ?? '列表未就绪：等待账号数据加载', state?.kind ?? 'unavailable');
  }

  // 菜单上下文里的租约：capture 时记下账号代次，点击时用实时代次比对（规格 9）。
  // 过期就拒绝提交——不能把「A 账号菜单里选的歌」写进 B 账号的列表。
  function currentLease() { return accountId === null ? null : { id: accountId, generation }; }
  function assertCurrent(lease) {
    if (!lease || lease.id !== accountId || lease.generation !== generation) throw new Error('账号已切换：拒绝过期操作');
  }

  // 观测宿主队列，判断这次换队列是不是「整体替换」。判定只看条目身份与顺序的前后对比，
  // 不看调用了哪个函数、也不看调用次数（要求 2）；单曲插入、纯排序都不算替换，不会打断用户。
  // 这里只登记事实，**一个列表都不写**：要写必须等用户在选取器里点确认（要求 1）。
  function noteQueue() {
    if (confirmingPlaylist) return null;
    let seen;
    try { seen = session.observeQueue(); } catch { return null; }
    // 取消作废过的那一份，哪怕应答迟到也不许再挂回来（#21）。
    if (pendingAdopt && isCancelled(pendingAdopt.key)) pendingAdopt = null;
    // #36：浮层开着的时候，队列每变一次就把浮层上的那份换成当前这一份——数字与 key 一起走。
    // 真机上「播放全部」是分批入队的（332→60→94），停在屏幕上的 59 一旦过期，就变成在请用户
    // 确认一个已经不存在的队列。这里只更新已有的待办，绝不因此新建一个（单曲插入仍然不弹）。
    if (pendingAdopt && seen.key !== pendingAdopt.key && !seen.asked && !isCancelled(seen.key)) {
      pendingAdopt = { key: seen.key, lease: pendingAdopt.lease };
    }
    if (seen.kind === 'replace' && !seen.asked && !isCancelled(seen.key)) {
      pendingAdopt = { key: seen.key, lease: currentLease() };
    } else if (seen.kind === 'replace' || seen.asked) {
      // 已经被用户取消过的那一次替换，或旧账号遗留的待办：都不许再弹（要求 5、8）。
      if (pendingAdopt && (seen.asked || pendingAdopt.key === seen.key)) pendingAdopt = null;
    }
    return seen;
  }

  // 核对操作发起时的账号。只有打开和显式刷新允许跨到新账号。
  async function sync(allowSwitch = false) {
    const owner = currentLease();
    const snapshot = await attach();
    await session.settled();
    if (!allowSwitch && owner) assertCurrent(owner);
    noteQueue();
    return snapshot;
  }

  async function adoptPlaylist(index, lease, key, snapshot) {
    const offer = snapshot.playlist;
    if (offer?.key !== key || offer.loading || offer.error) throw failure('歌单选择已变化，请重新选择', 'stale');
    if (!session.status().ok) throw failure(session.status().error ?? '列表未就绪', 'save-failed');
    session.items(index); // Validate the target while the host is still playing the original queue.
    confirmingPlaylist = true;
    try {
      const played = await capability('playlist-choice', { key, play: true });
      if (played?.ok !== true) throw failure(played?.error ?? '无法开始播放歌单', played?.kind);
      const confirmed = played.current && await confirmStarted(played.current);
      queueRevision += 1;
      const after = await attach();
      assertCurrent(lease);
      pendingAdopt = null;
      session.observeQueue();
      const expected = queueKey(played.queue);
      if (!confirmed?.started || after.accountId !== played.accountId ||
          after.current?.source !== played.current.source || after.current?.hash !== played.current.hash ||
          queueKey(after.queue) !== expected) {
        throw failure('未能确认歌单开播，列表未同步', 'not-started');
      }
      const outcome = session.adoptQueue(index, session.lease(), {}, expected, after.current);
      await session.settled();
      if (!session.status().ok) throw failure(session.status().error ?? '保存歌单失败', 'save-failed');
      await rememberAdoptedMetadata(index, played, lease);
      return { ...view(after), outcome };
    } finally {
      confirmingPlaylist = false;
    }
  }

  return {
    accountId() { return accountId; },
    // 面板加载：取快照、按需首次导入、把结果和保存状态交回给调用方。
    async open() {
      try {
        const snapshot = await sync(true);
        const state = await opened();
        await observePlayback(snapshot, true);
        if (state.firstImport && snapshot.playing && snapshot.current && !session.recordOf(session.current())) {
          try { session.note(session.current(), snapshot.current, session.lease()); } catch { /* outside imported queue */ }
        }
        await session.settled();
        // 封面镜像跟着账号一起读：读不出来只当空缓存，不影响列表本身（验收 1、11）。
        await loadCovers();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 刷新：重取快照并记录宿主自己播到哪首。不改变当前列表与浏览列表。
    // 这里**不**重跑初始化：ready() 会重新打开账号文档，把刚刚记录下的当前曲覆盖回旧值。
    async refresh() {
      try {
        const snapshot = await sync(true);
        await observePlayback(snapshot);
        await session.settled();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 点列表名称：只浏览。不切歌、不改当前列表、不产生播放效果（规格 12）。
    async browse(index) {
      try {
        const snapshot = await sync();
        session.browse(index, session.lease());
        await session.settled();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 点某首歌：把这首歌交回调用方去从头播放。
    // 本层不调用宿主播放方法，所以“返回了歌曲对象”与“真的开播”不会混为一谈（规格 16）。
    // 记录与当前列表都不在这里写：先取播放令牌，等宿主真的开播后由 commitPlayEffect 一起提交
    // （规格 5/7/12/16；失败的播放既不写记录，也不改当前列表）。
    async choose(index, item) {
      try {
        const snapshot = await sync();
        const chosen = session.selectSong(index, item, session.lease());
        const started = session.beginPlay(index, session.lease(), chosen.item);
        await session.settled();
        return { ...view(snapshot), effect: { kind: 'play', item: chosen.item, token: started.token } };
      } catch (error) { return failed(error); }
    },
    // 从上次歌曲播放：记录曲 → 第一首 → 空列表只提示。
    async resume(index) {
      try {
        const snapshot = await sync();
        const plan = session.restore(index);
        if (plan.kind === 'empty') return { ...view(snapshot), effect: { kind: 'hint', hint: plan.hint } };
        const started = session.beginPlay(index, session.lease(), plan.item);
        await session.settled();
        return { ...view(snapshot), effect: { kind: 'play', item: plan.item, token: started.token } };
      } catch (error) { return failed(error); }
    },
    // 宿主真的开播之后才落记录与当前列表；令牌过期（账号换了、列表被清空）就一个字段都不写。
    // 先取一次快照：账号若在播放期间换了，attach 会推进代次，旧代次的令牌随即失效，
    // 于是旧账号的结果不可能写进新账号的列表，也不会改写旧账号的记录。
    async commitPlayEffect(token, confirmed) {
      try {
        const snapshot = await attach();
        const lease = session.lease();
        if (confirmed) {
          const { item, items } = session.playIntent(token, lease);
          const key = entries => JSON.stringify(entries.map(({ source, hash }) => [source, hash]));
          const expected = key(confirmed.queue);
          if (confirmed.accountId !== accountId || key(snapshot.queue) !== expected ||
              snapshot.current?.hash !== item.hash || snapshot.current?.source !== item.source) {
            throw failure('宿主歌曲或队列已变化：请重新从列表播放', 'stale-queue');
          }
          if (key(items) !== expected) {
            const activated = await capability('activate-list-queue', { accountId, expected, items, track: item });
            if (activated?.ok !== true) throw failure(activated?.error ?? '无法切换播放队列', activated?.kind);
            queueRevision += 1;
            queue = activated.queue;
            session.observeQueue();
            pendingAdopt = null;
          }
        }
        session.commitPlay(token, lease);
        lastTrack = trackKey(snapshot.current);
        await session.settled();
        const result = view(snapshot);
        return { ok: true, lists: result.lists, current: result.current, offer: result.offer, save: result.save, pending: result.pending };
      } catch (error) { return failed(error); }
    },
    async rename(index, name) {
      try {
        const snapshot = await sync();
        const saved = session.rename(index, name, session.lease());
        await session.settled();
        return { ...view(snapshot), name: saved };
      } catch (error) { return failed(error); }
    },
    // 菜单打开的瞬间取租约（不 await：菜单项要同步出现），点击时再拿它来对账（规格 9）。
    lease() { return currentLease(); },
    // 菜单点选：往目标列表末尾追加。三态回报——加好了 / 已经有了 / 需要选来源。
    // 任何一次写都在租约校验之后，过期上下文一个字段都写不进去（验收 6）。
    async addTo(index, song, lease, choice) {
      try {
        assertCurrent(lease);
        await session.settled();
        const snapshot = await attach();
        // 快照可能刚刚发现账号变了：attach 已推进代次，这里必须再校验一次。
        assertCurrent(lease);
        const outcome = choice
          ? session.resolve(index, song, session.lease(), choice)
          : session.append(index, song, session.lease());
        await session.settled();
        return { ...view(snapshot), outcome };
      } catch (error) { return failed(error); }
    },
    // 拖动排序：只动列表顺序，不碰播放（规格 17）。
    async reorder(index, item, to) {
      try {
        const snapshot = await sync();
        session.move(index, item, to, session.lease());
        await session.settled();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    // 普通移除：不打断当前播放、不删任何文件（规格 17）。
    async removeSong(index, item) {
      try {
        const snapshot = await sync();
        const outcome = session.remove(index, item, session.lease());
        await session.settled();
        return { ...view(snapshot), removed: outcome };
      } catch (error) { return failed(error); }
    },
    // 清空第一步：只申请令牌，不动任何数据（规格 17：未确认前不清）。
    async requestClear(index) {
      try {
        const snapshot = await sync();
        const request = session.requestClear(index, session.lease());
        await session.settled();
        return { ...view(snapshot), request };
      } catch (error) { return failed(error); }
    },
    // 清空第二步：确认后清条目与记录。清的是**当前**列表时先让宿主停下，
    // 否则歌还在放、列表却空了；清其他列表不碰播放（验收 11）。
    async confirmClear(token, index) {
      try {
        let snapshot = await sync();
        const lease = session.lease();
        if (session.checkClear(token, lease) !== index) throw new Error('列表选择已变化，请重新确认');
        const stopping = index === session.current();
        if (stopping) {
          const paused = await capability('pause', { accountId: lease.id });
          if (paused?.ok !== true) throw new Error('暂停失败，未清空列表');
          snapshot = await attach();
          assertCurrent(lease);
          if (snapshot.playing !== false) throw new Error('未确认播放已停止，未清空列表');
        }
        const cleared = session.confirmClear(token, lease);
        await session.settled();
        return { ...view(snapshot), cleared, stopped: stopping };
      } catch (error) { return failed(error); }
    },
    // 宿主把整个队列换掉时（原生「播放全部」、换队列）：同步一次再回报，view.offer 就是面板要弹的选取器。
    // 判定依据是条目身份与顺序的前后对比，不是调用次数、也不是哪个函数被调过（要求 2）；
    // 这里**不写任何列表**——弹出选取器本身不是写操作（要求 1）。
    // 默认只读。只有面板确认没有在途命令，且宿主确实换到另一首时，才跟进当前列表的记录。
    async queueOffer(canRecord = null) {
      try {
        const revision = queueRevision;
        const snapshot = await attach(undefined, revision);
        await session.settled();
        if (revision !== queueRevision) throw failure('队列观测已过期', 'stale-queue');
        noteQueue();
        if (canRecord?.()) await observePlayback(snapshot);
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
    async currentListCover(song, needSinger, retry) {
      // Native playback can also come from outside the plugin. Only look up
      // metadata for an online song that belongs to the current plugin list.
      try { session.selectSong(session.current(), song, session.lease()); } catch { return null; }
      return coverFor(song.hash, song.name, song.source, needSinger, retry);
    },
    // 用户选定之后：整份覆盖那**一个**列表，其余四个与当前/浏览列表一概不动（要求 3）。
    // 先按弹出时的租约对账再取快照，快照发现账号变了也再对一次：两处都不许把旧账号的选择写进新账号（要求 8）。
    async adoptQueue(index, lease, key, options = {}) {
      try {
        assertCurrent(lease);
        await session.settled();
        const staged = key?.startsWith('playlist:');
        const snapshot = await attach(staged ? undefined : { includeQueueMetadata: true });
        assertCurrent(lease);
        if (staged) return await adoptPlaylist(index, lease, key, snapshot);
        const outcome = session.adoptQueue(index, session.lease(), options, key);
        await session.settled();
        if (outcome.status === 'adopted' && session.status().ok && accountId === lease.id && generation === lease.generation) {
          await rememberAdoptedMetadata(index, snapshot, lease);
        }
        // 只有真的落地才清掉待办：超限或还缺来源选择时，选取器要能留在原地让用户改。
        if (outcome.status === 'adopted' || outcome.status === 'empty') pendingAdopt = null;
        return { ...view(snapshot), outcome };
      } catch (error) {
        const result = failed(error);
        // 队列在「弹出选取器」与「用户点确认」之间变了：adapter 按 key 复查后拒绝
        // （「队列已变化：拒绝同步」）。那条保护逻辑一个字都不改，这里只把它归成可判定的
        // 类别，好让面板讲成人话、并按现状重读列表与队列（#17）。
        if (String(error?.message ?? error).includes('队列已变化')) result.kind = 'stale';
        return result;
      }
    },
    // 取消：记下「这次替换已经问过了」，同一次替换不再反复弹（要求 5）。取消不写任何列表。
    // #21：作废标记必须在入口就同步落地，不能等 sync() 回来。取消自己也要走一轮 attach/settled 才
    // 把 asked 记进 adapter，这段窗口里迟到（甚至后发先至）的观测应答会把同一份 offer 又挂回来，
    // 面板那边 adoptOffer 已被 Esc 清空，于是重新弹出并卡住。标记按 queueKey 记，
    // 队列真的换成另一份（新 key）时照旧会问——那是新事件。
    async dismissQueue(key) {
      try {
        if (typeof key === 'string' && key !== '') cancelledKeys.add(key);
        if (key?.startsWith('playlist:')) {
          await capability('playlist-choice', { key, play: false });
          const snapshot = await attach();
          return { ...view(snapshot), dismissed: true };
        }
        const snapshot = await sync();
        lastTrack = trackKey(snapshot.current);
        const dismissed = session.dismissQueue(key);
        if (dismissed) pendingAdopt = null;
        await session.settled();
        return { ...view(snapshot), dismissed };
      } catch (error) { return failed(error); }
    },
    async ensureSaved() {
      await session.settled();
      const status = session.status();
      if (!status.ok || status.pending) throw new Error('列表尚未保存，无法导出。请先处理保存错误。');
    },
    async close() {
      await session.close();
    },
    // 播放前取封面：命中缓存就不发请求；任何失败都只是 null，调用方照常播放（票 #27 验收 3、4）。
    // 非在线来源直接回 null，连等都不等（票面只授权在线歌走 /privilege/lite）。
    // #31（7u）：除这条播放路径外没有第二个调用点——面板画列表时不再预热。
    cover: (hash, name, source) => coverFor(hash, name, source)
  };
}

// 在线歌曲右键菜单里的「添加到播放列表」子菜单。只做 DOM：拿宿主已经渲染出来的 .context-menu，
// 在它的 <ul> 末尾加一项，右侧展开 5 个列表名。
//
// 为什么是 DOM 而不是改组件：宿主唯一的在线右键入口是 ContextMenu 组件 exposed 的 openContextMenu
// （源码核对见 docs/validation/ticket-4-online-menu-and-lists.md），组件模板里没有插槽，
// 而隔离世界与页面共享同一份 DOM。往真实菜单节点里加子节点，既不动宿主组件状态，也不必重写样式。
// 子项从宿主自己的「添加到歌单」项克隆结构，所以图标、间距、明暗主题都跟宿主一致。
const ITEM_ATTR = 'data-moekoe-online-menu';
const ENTRY_ATTR = 'data-moekoe-list';
const HINT_ATTR = 'data-moekoe-menu-hint';
const CONFLICT_ATTR = 'data-moekoe-menu-conflict';
const ITEM_LABEL = '添加到播放列表';

// 宿主自己那两项的文案（i18n `tian-jia-ge-dan` / `qing-xian-deng-lu`）：只用来挑一个可克隆的模板，
// 不参与任何身份判断。找不到就退回菜单里的第一项。
const HOST_LABELS = /添加到歌单|请先登录/;
const SCOPE_PREFIX = 'data-v-';

function scopeAttributes(node) {
  if (!node || typeof node.attributes !== 'object') return [];
  return [...node.attributes].filter(attr => attr.name.startsWith(SCOPE_PREFIX)).map(attr => [attr.name, attr.value]);
}

function copyScope(target, source) {
  for (const [name, value] of scopeAttributes(source)) target.setAttribute(name, value);
  return target;
}

function stripText(node) {
  for (const child of [...node.childNodes]) if (child.nodeType === 3) child.remove();
}

// 克隆宿主项、换掉文案、去掉可能带上来的子菜单：保留图标与箭头，视觉一致由宿主样式表负责。
function buildItem(document, root, lists) {
  const candidates = [...root.querySelectorAll('ul > li')];
  const template = candidates.find(item => HOST_LABELS.test(item.textContent || '')) ?? candidates[0] ?? null;
  const item = template ? template.cloneNode(true) : document.createElement('li');
  syncAttributes(document, item, root, candidates);
  for (const nested of [...item.querySelectorAll('ul')]) nested.remove();
  // 文案要放回原来文字所在的位置（图标之后、箭头之前），所以先记下「文字后面那个节点」当参照，
  // 再清掉文字节点。不能在清完之后拿被清掉的那个节点当参照——它已不是子节点，真实 DOM 会抛
  // NotFoundError（先在 Electron 场景里踩到，随后把假 DOM 也改成照抛，避免同类错误再溜过去）。
  const at = [...item.childNodes].findIndex(child => child.nodeType === 3);
  const anchor = at >= 0 ? item.childNodes[at + 1] ?? null : null;
  stripText(item);
  const label = document.createTextNode(ITEM_LABEL);
  if (anchor) item.insertBefore(label, anchor); else item.append(label);
  item.setAttribute(ITEM_ATTR, '');
  item.setAttribute('tabindex', '0');
  return item;
}

// 注入节点必须带宿主的 scoped 属性：`.context-menu li[data-v-…]` 的悬停与内边距规则靠它命中，
// 暗色规则 `html.dark .context-menu ul` 也只在菜单内部生效。属性从真实节点上原样抄，不写死作用域名。
function syncAttributes(document, item, root, candidates) {
  const source = candidates.find(node => scopeAttributes(node).length > 0) ?? root;
  copyScope(item, source);
  return item;
}

// ---- 子菜单的纵向落点（票 #34）----
// 宿主样式表只给子菜单做了横向翻转：`.context-menu.submenu-left .submenu{left:auto;right:100%}`，
// 纵向一个兜底都没有（`.submenu` 是 `position:absolute; top:0; left:100%`）。宿主自己的子菜单挂在
// 第一项「添加到歌单」上，很少靠到底边；我们的挂在最后一项，右键靠近底边的歌时必然整块漏到视口外，
// 用户点不到。宿主没有子菜单定位 API，所以这件事只能在我们注入的节点上做：内联样式天然优先于类选择器，
// 不用 !important，也不改宿主 CSS 与 DOM 结构。横向仍然交给宿主的 .submenu-left，这里只碰纵向。
const EDGE = 8; // 离视口上下沿留的余量

// ---- 「在视口里」不等于「点得到」（票 #50）----
// 宿主把 .context-menu 挂在带 will-change:opacity 的祖先里，那个祖先会形成层叠上下文，把菜单的
// z-index:1000 关在里面；播放条（position:fixed、z-index:98、横跨视口底部）在这个子树之外，照样压在
// 菜单上面。于是矩形明明在视口内的插件项 / 子菜单项，elementFromPoint 命中的却是播放条：hover 收不到、
// 点击也落空（真机现场：菜单夹成 707–904、插件项 864–903，插件项中心 883 命中的是播放条）。
// 这里不写死任何宿主类名当边界（宿主改个类名就静默失效），只用命中测试问浏览器「这个点现在归谁」：
// 命中的不是我们自己，就整体上移「被盖住的深度 + EDGE」；挪不动了就收高度，并如实记下哪里没够着。
const FIT_ATTR = 'data-moekoe-fit';
const UNREACHABLE_ATTR = 'data-moekoe-unreachable';
const ATTEMPTS = 3; // 迭代上限：到顶就认账，不许假装调得动

function boxOf(node) {
  const rect = node?.getBoundingClientRect?.();
  if (!rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) return null;
  return rect;
}

function centreOf(rect) {
  const x = Number.isFinite(rect.left) && Number.isFinite(rect.right) ? (rect.left + rect.right) / 2 : 0;
  return { x, y: (rect.top + rect.bottom) / 2 };
}

// 这个点现在归谁。返回 null 表示量不出来（没有盒子 / 环境不支持），一律当作「没被盖住」——
// 宁可什么都不做，也不许凭空虚构一个遮挡物。
function hitAt(document, rect) {
  if (typeof document?.elementFromPoint !== 'function') return null;
  const { x, y } = centreOf(rect);
  return document.elementFromPoint(x, y) ?? null;
}

// 命中测试：目标中心点上最上层的是谁。命中的不在我们自己的子树里，就说明这一点被别的层盖住了，
// 返回「被盖住的深度」= 目标底边到遮挡物顶边的那一段。遮挡物量不到就至少挪一个 EDGE（已经知道被
// 盖住了，总得动一下），挪完还不行就交给迭代上限。
function coverDepth(document, rect, subtree) {
  if (!rect) return 0; // 没有盒子（假 DOM / display:none）：不判、不动
  const hit = hitAt(document, rect);
  if (!hit || subtree.contains(hit)) return 0; // 命中的是我们自己（或量不出来）：这一点真的归我们
  const cover = boxOf(hit);
  if (!cover || !Number.isFinite(cover.top)) return EDGE;
  return Math.max(0, Math.ceil(rect.bottom - cover.top)) + EDGE;
}

// 真 DOM 里子项要先滚进子菜单的可见框才算「现在点得到」：被 max-height 切到框外的，elementFromPoint
// 在那个位置取到的不是它。这里按矩形判，不自己实现滚动。
function insideBox(rect, box) {
  if (!rect) return true; // 量不到就不判死
  const slack = 0.5; // 亚像素取整
  return !box || (rect.top >= box.top - slack && rect.bottom <= box.bottom + slack);
}

function reachableIn(document, entry, submenu, subtree) {
  const rect = boxOf(entry);
  if (!rect) return true; // 量不到就不判死
  if (!insideBox(rect, boxOf(submenu))) return false;
  if (!coverDepth(document, rect, subtree)) return true;
  return false;
}

function clearFit(submenu) {
  submenu.style.top = '';
  submenu.style.maxHeight = '';
  submenu.removeAttribute?.(UNREACHABLE_ATTR);
}

// 菜单本体：内联 top 是宿主坐标系里的**绝对**定位值（ContextMenu 的 p() 写 top:<clientY>px），
// 挪动时只把差值加回宿主原本的值，不替宿主决定基准。
function setMenuTop(root, clientTop) {
  const rect = boxOf(root);
  if (!rect) return null;
  const base = Number.parseFloat(root.style.top);
  const origin = Number.isFinite(base) ? base : rect.top;
  root.style.top = origin + (clientTop - rect.top) + 'px';
  return root.style.top;
}

// 子菜单的内联 top 是相对 CSS 锚点（top:0）的**偏移**，只叠加差值。#34 的第一段也是这个语义。
function setSubmenuTop(submenu, clientTop) {
  const rect = boxOf(submenu);
  if (!rect) return null;
  const base = Number.parseFloat(submenu.style.top);
  submenu.style.top = (Number.isFinite(base) ? base : 0) + (clientTop - rect.top) + 'px';
  return submenu.style.top;
}

// view 由调用方给（真浏览器里就是 document.defaultView = 这个页面的 window），不在这里猜全局。
// options.entries / options.document / options.subtree 给了才做命中测试那一半（票 #50）。
function fitInViewport(submenu, view, options = {}) {
  // 每次从零开始量：上一次的偏移会跟着节点留着，不清掉就会越开越往上。
  clearFit(submenu);
  const innerHeight = Number(view?.innerHeight);
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) return;
  const rect = boxOf(submenu);
  if (!rect) return;

  const floor = innerHeight - EDGE; // 底边允许到的最下面
  let shift = 0;
  if (rect.bottom > floor) shift = Math.floor(floor - rect.bottom); // 负数：整体上移超出的那部分
  if (shift !== 0) {
    // 上移到装得下底边之后，顶边可能已经跑出上沿（矮窗口 / 子菜单很高）：夹回 8px，
    // 剩下的高度交给 max-height，滚动仍由宿主的 overflow:auto 负责。
    const lifted = rect.top + shift;
    if (lifted < EDGE) shift += Math.ceil(EDGE - lifted);
    const top = rect.top + shift;
    submenu.style.top = shift + 'px';
    if (rect.bottom + shift > floor) submenu.style.maxHeight = Math.max(0, floor - top) + 'px';
  }

  const { document, entries = [], subtree = submenu } = options;
  if (!document || !entries.length) return; // 没有可点项 / 没有命中测试能力：#34 的行为到此为止

  // 第二段（票 #50）：视口里装得下不等于点得到。被别的层盖住的，整体上移「被盖深度 + EDGE」。
  const blocked = () => entries.filter(entry => !reachableIn(document, entry, submenu, subtree));
  let stuck = blocked();
  for (let attempt = 0; attempt < ATTEMPTS && stuck.length; attempt += 1) {
    // 被自己的 max-height 切在可见框外的子项，整体挪多少都没用（框跟着一起动），只能收高度让它可滚。
    if (stuck.some(entry => !insideBox(boxOf(entry), boxOf(submenu)))) break;
    const victim = stuck[0];
    const depth = coverDepth(document, boxOf(victim), subtree);
    if (!depth) break;
    const target = boxOf(submenu).top - depth;
    if (target < EDGE) { setSubmenuTop(submenu, EDGE); stuck = blocked(); break; } // 到顶了，再挪就出上沿
    setSubmenuTop(submenu, target);
    stuck = blocked();
  }
  if (!stuck.length) return; // 全点得到

  // 迭代用完 / 到顶仍不够：把可见高度收到遮挡物顶边之上（能点的先能点），剩下的靠宿主的
  // overflow:auto 滚动 —— 我们不自己实现滚动 —— 并把「第 N 项现在点不到」如实写出来，不许假装成功。
  const box = boxOf(submenu);
  if (!box) return;
  let limit = floor;
  for (const entry of stuck) {
    const hit = hitAt(document, boxOf(entry));
    const cover = hit && !subtree.contains(hit) ? boxOf(hit) : null;
    if (cover && Number.isFinite(cover.top)) limit = Math.min(limit, cover.top);
  }
  const wanted = Math.max(0, Math.floor(limit) - box.top);
  const existing = Number.parseFloat(submenu.style.maxHeight);
  submenu.style.maxHeight = Math.min(Number.isFinite(existing) ? existing : wanted, wanted) + 'px';
  const still = blocked();
  if (still.length) submenu.setAttribute(UNREACHABLE_ATTR, still.map(entry => entries.indexOf(entry)).join(','));
}

// ---- 宿主菜单本体的纵向落点（票 #44）----
// 上面那段只管我们自己的子菜单。可宿主菜单本体（.context-menu）也有同一个洞：宿主的 ContextMenu.p()
// 只夹它**创建时**的尺寸，我们这一项是之后 append 进 ul 的，宿主不会再夹一次。于是菜单自己整块
// 漏到视口底边外，插件项连 hover 都收不到（真机现场：菜单 [746,943]、插件项 [903,942]、innerHeight 912，
// 插件项中心 922 在视口外 → 没有 mouseenter → 子菜单永远不展开）。
// 这里在追加之后量一次，超出就把菜单整体上移，顶到上沿就改收 max-height；横向一律不碰。
function fitMenu(root, view, item, document) {
  const fit = { savedTop: root.style.top, savedMaxHeight: root.style.maxHeight, top: null, maxHeight: null, cramped: false };
  const innerHeight = Number(view?.innerHeight);
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) return fit;
  const floor = innerHeight - EDGE;

  // 第一段（票 #44）：按视口夹。
  const rect = boxOf(root);
  if (rect) {
    let shift = 0;
    if (rect.bottom > floor) shift = Math.floor(floor - rect.bottom); // 负数：整体上移超出的那部分
    if (shift !== 0) {
      // 上移之后顶边会出界，就只能夹回上沿，剩下的高度交给 max-height（滚动仍由宿主自己的 overflow 负责）。
      const lifted = rect.top + shift < EDGE;
      fit.top = setMenuTop(root, lifted ? EDGE : rect.top + shift);
      if (lifted) {
        fit.maxHeight = Math.max(0, floor - EDGE) + 'px';
        root.style.maxHeight = fit.maxHeight;
      }
    }
  }

  // 第二段（票 #50）：在视口里不等于点得到 —— 被别的层压住的照样 hover 不到、点不中。
  // 命中的不是插件项自己就整体上移「被盖深度 + EDGE」，最多 ATTEMPTS 次；到顶就夹回 EDGE 收高度。
  if (document && item) {
    const blocked = () => coverDepth(document, boxOf(item), item);
    for (let attempt = 0; attempt < ATTEMPTS && blocked(); attempt += 1) {
      const target = boxOf(root).top - blocked();
      if (target < EDGE) { // 再往上就把菜单顶出上沿：夹回 EDGE，高度交给 max-height
        fit.top = setMenuTop(root, EDGE);
        if (!fit.maxHeight) {
          fit.maxHeight = Math.max(0, floor - EDGE) + 'px';
          root.style.maxHeight = fit.maxHeight;
        }
        break;
      }
      fit.top = setMenuTop(root, target);
    }
    // 迭代用完还压着 / 到顶也出不来：如实记「空间不足」，不再假装调得动。
    fit.cramped = Boolean(boxOf(item)) && blocked() > 0;
    if (fit.cramped) item.setAttribute?.(FIT_ATTR, 'cramped');
    else item.removeAttribute?.(FIT_ATTR);
  }
  return fit;
}

// 收过高度 / 顶到上沿之后，插件项可能还落在可见区外（它在最后一项，正好是最靠下的那块）。
// 滚到可见用浏览器自己的 scrollIntoView，它会滚最近的可滚动祖先 —— 我们不自己算滚动。
function revealItem(item, view) {
  const innerHeight = Number(view?.innerHeight);
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) return;
  const rect = item.getBoundingClientRect?.();
  if (!rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) return;
  if (rect.top >= EDGE && rect.bottom <= innerHeight - EDGE) return; // 本来就看得见
  item.scrollIntoView?.({ block: 'nearest' });
}

// 只还原「当前内联值仍是我们写的那一份」的声明：宿主若在两次打开之间自己重新定位过，
// 让路，不许把宿主的新值抹掉（宁可留着我们的旧值也别破坏宿主状态）。
function restoreMenu(root, fit) {
  if (!fit) return;
  if (fit.top != null && root.style.top === fit.top) root.style.top = fit.savedTop;
  if (fit.maxHeight != null && root.style.maxHeight === fit.maxHeight) root.style.maxHeight = fit.savedMaxHeight;
}

function createOnlineMenu({ document, onPick, onDecide }) {
  let current = null; // { root, item, submenu, hint, lists, context, menuFit }
  // 「这一次注入是给哪首歌的」只认注入时绑在 current 上的那份上下文，不再经调用方的闭包传
  // （#41 的真机现场：右键 A 却加进了上一次右键的 B）。注入按序号排队，晚到的旧应答一律作废。
  let ticket = 0;

  function removeNodes() {
    if (!current) return;
    // 先还宿主的定位，再摘节点：内联样式留在宿主菜单上会跟着它去下一次弹出。
    restoreMenu(current.root, current.menuFit);
    // 可达性标记是我们写在自家节点上的：节点虽然要摘了，但调用方可能还留着引用，别让旧状态留在上面。
    current.item.removeAttribute?.(FIT_ATTR);
    current.submenu.removeAttribute?.(UNREACHABLE_ATTR);
    current.item.remove();
    current.hint?.remove();
    current = null;
  }

  function setHint(text) {
    if (!current) return;
    if (!current.hint) {
      const li = document.createElement('li');
      li.setAttribute(HINT_ATTR, '');
      copyScope(li, current.item);
      li.textContent = text;
      current.hint = li;
      current.submenu.append(li);
    }
    current.hint.textContent = text;
  }

  function clearConflict() {
    if (!current) return;
    for (const node of [...current.submenu.querySelectorAll('[' + CONFLICT_ATTR + ']')]) node.remove();
  }

  // 跨来源同 hash：不静默删也不静默换，把三种选择摆出来让用户点（规格 10）。
  // 三个按钮跟这一项的子菜单项一样，只认注入时绑定的 bound —— 用户点「改用新来源」时，
  // 存进去的必须是当初右键的那一首，而不是此刻 current 指向的那一首。
  function askConflict(index, name, bound, token) {
    const li = document.createElement('li');
    li.setAttribute(CONFLICT_ATTR, '');
    copyScope(li, current.item);
    const question = document.createTextNode('「' + name + '」已用其他来源存在：');
    li.append(question);
    const choices = [['keep', '保留原来源'], ['replace', '改用新来源'], ['cancel', '取消']];
    for (const [choice, label] of choices) {
      const button = document.createElement('button');
      button.setAttribute(CONFLICT_ATTR + '-choice', choice);
      button.textContent = label;
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        void decide(index, choice, bound, token);
      });
      li.append(button);
    }
    current.submenu.append(li);
  }

  // 保存/冲突选择都只写 bound 那一首：菜单在等待期间被换掉（用户又右键了另一行）时，
  // 写入目标不受影响。token 只决定「结果提示要不要画」——晚到的旧应答不许覆盖新菜单的提示。
  async function decide(index, choice, bound, token) {
    setHint('正在处理…');
    let outcome;
    try { outcome = await onDecide(index, choice, bound); } catch (error) { outcome = { ok: false, error: String(error?.message ?? error) }; }
    if (token !== ticket) return;
    if (outcome && outcome.ok === false) { setHint('保存失败：' + outcome.error); return; }
    clearConflict();
    const status = outcome?.outcome?.status ?? 'unknown';
    setHint(status === 'replaced' ? '已改用新来源' : status === 'kept' ? '保留原来源，未改动' : status === 'cancelled' ? '已取消，未改动' : '未改动');
  }

  async function pick(index, name, bound, token) {
    clearConflict();
    setHint('正在添加…');
    let outcome;
    try { outcome = await onPick(index, bound); } catch (error) { outcome = { ok: false, error: String(error?.message ?? error) }; }
    if (token !== ticket) return;
    if (outcome && outcome.ok === false) { setHint('添加失败：' + outcome.error); return; }
    const status = outcome?.outcome?.status ?? 'unknown';
    if (status === 'appended') { setHint('已添加到「' + name + '」'); return; }
    if (status === 'duplicate') { setHint('已在「' + name + '」中，未重复添加'); return; }
    if (status === 'conflict') { askConflict(index, name, bound, token); return; }
    setHint('未添加');
  }

  function toggleSubmenu(show) {
    if (!current) return;
    current.submenu.style.display = show ? 'block' : 'none';
    if (show) {
      fitInViewport(current.submenu, document?.defaultView ?? globalThis, {
        document, entries: current.entries, subtree: current.item
      });
    } else clearFit(current.submenu);
  }

  // 菜单方向键不能落到播放器快捷键上：PlayerControl 在 document 上挂了冒泡阶段的 keydown
  // （Space=播放/暂停、ArrowLeft/Right=上一首/下一首，源码见证据文档）。这里在目标节点上
  // 拦截并阻止冒泡，事件就不会到 document。
  function onKeydown(event) {
    const code = event.code || event.key;
    if (code === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); toggleSubmenu(true); return; }
    if (code === 'ArrowLeft' || code === 'Escape') { event.preventDefault(); event.stopPropagation(); toggleSubmenu(false); return; }
    if (code === 'ArrowDown' || code === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); return; }
    if (code === 'Enter' || code === 'Space') {
      event.preventDefault();
      event.stopPropagation();
      if (current?.entries?.length) current.entries[0].focus?.();
      else toggleSubmenu(true);
    }
  }

  function build(root, lists, bound, token) {
    const item = buildItem(document, root, lists);
    const submenu = document.createElement('ul');
    submenu.className = 'submenu';
    submenu.style.display = 'none';
    copyScope(submenu, item);
    const entries = lists.map(list => {
      const entry = document.createElement('li');
      entry.setAttribute(ENTRY_ATTR, String(list.index));
      copyScope(entry, item);
      entry.textContent = list.name;
      entry.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        void pick(list.index, list.name, bound, token);
      });
      submenu.append(entry);
      return entry;
    });
    item.append(submenu);
    item.addEventListener('mouseenter', () => { item.focus?.(); toggleSubmenu(true); });
    item.addEventListener('mouseleave', () => toggleSubmenu(false));
    item.addEventListener('keydown', onKeydown);
    return { item, submenu, entries };
  }

  // 同一份上下文（同一首歌的同一个 hash）才算「同一次注入」：宿主换行时可能复用同一个
  // .context-menu 节点，只换里面的文字（#41 的真机现场），这时光看 root 相同会误判成没变。
  const sameContext = (left, right) => Boolean(left && right) && left.hash === right.hash && left.name === right.name;

  return {
    // 注入。同一个菜单节点上重复调用不会加第二项；换了歌就整项重建，绝不会留着上一首的身份。
    show(root, lists, context) {
      const ul = root.querySelector(':scope > ul') ?? root.querySelector('ul');
      if (!ul) return false;
      if (current && current.root === root && current.item.isConnected && sameContext(current.context, context)) {
        current.lists = lists;
        return true;
      }
      removeNodes();
      ticket += 1;
      // bound 是这一项注入时绑定的全部身份（hash/name/租约…），原样浅拷贝一份：
      // 调用方之后改自己的对象，不会改到已经在菜单上的这一项；也不凭空补它没给的字段。
      const bound = { ...(context && typeof context === 'object' ? context : {}) };
      bound.hash = bound.hash ?? '';
      const { item, submenu, entries } = build(root, lists, bound, ticket);
      ul.append(item);
      // 追加之后立刻夹：宿主 p() 早跑完了，只有这个时刻能补上。夹完再确认插件项自己看得见。
      const view = document?.defaultView ?? globalThis;
      const menuFit = fitMenu(root, view, item, document);
      revealItem(item, view);
      current = { root, item, submenu, entries, hint: null, context: bound, lists, menuFit };
      return true;
    },
    hide() { removeNodes(); },
    active() { return Boolean(current && current.item.isConnected); },
    context() { return current?.context ?? null; },
    names() { return (current?.lists ?? []).map(list => list.name); }
  };
}

// 只暴露两个工厂：列表会话与在线菜单。面板决定怎么渲染、什么时候调用宿主能力。
globalThis.__moekoeLists = { createLists, createOnlineMenu };
})();

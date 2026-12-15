// 由 build-worker.mjs 生成，请勿手改；改 ../list-store.mjs、../cover-store.mjs 或 worker-bridge.txt 后重新生成。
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

// ── 封面缓存（票 #27 / 7s） ────────────────────────────────────────────
// 独立存储键：列表文档的 schema 一个字段都不加（SCHEMA_VERSION 不动），
// 缓存是纯派生数据，坏了只丢一次网络请求。
// 缓存本身不按账号分区——封面是公开的专辑图，不是用户数据；账号标识仍按统一的消息门校验，
// 这样每条消息的形状只有一种，门也只有一道。
const COVERS_STORAGE = 'moekoe-multi-playlist:covers';
const readCovers = async () => (await chrome.storage.local.get(COVERS_STORAGE))[COVERS_STORAGE] ?? null;
const writeCovers = covers => chrome.storage.local.set({ [COVERS_STORAGE]: covers });
let coverWrite = Promise.resolve();
function serializeCoverWrite(write) {
  const result = coverWrite.then(write);
  coverWrite = result.catch(() => {});
  return result;
}

// 时间戳由调用方给（测试要可复现）。**没给**就取当前时间；**给了但非法**是调用方的编程错误，
// 直接拒绝写入，而不是悄悄换成当前时间把 bug 藏起来——缓存里一条时间戳错乱的条目，
// 会让这首歌的封面在错误的时间点被当成永久有效或永久过期。
const coverNow = value => Number.isInteger(value) && value >= 0 ? value : Date.now();
const coverStamp = value => value === undefined ? Date.now() : (Number.isInteger(value) && value >= 0 ? value : null);

async function listCovers(message) {
  const parsed = parseCovers(await readCovers());
  if (parsed.status === 'corrupt') return { ok: false, kind: 'corrupt', reason: 'covers-unreadable', error: '封面缓存损坏：已忽略' };
  const covers = pruneCovers(parsed.covers, coverNow(message.now));
  return { ok: true, covers };
}

// 与列表数据相反：缓存坏了就地重建，不拒绝写入。
// 规格 11 的「读不懂就不覆盖」是为用户数据定的（覆盖了就找不回来）；封面缓存丢了只多一次请求，
// 而让一份坏缓存把封面功能永久锁死才是真损失。reset 如实回报，好让页面丢掉手里的旧镜像。
async function putCover(message) {
  const at = coverStamp(message.at);
  if (at === null) return { ok: false, error: '数据形状不符合限制：拒绝写入' };
  const parsed = parseCovers(await readCovers());
  const written = coverStore(parsed.covers, message.hash, message.url, at, message.singer);
  if (!written) return { ok: false, error: '数据形状不符合限制：拒绝写入' };
  await writeCovers(written.covers);
  return { ok: true, evicted: written.evicted, reset: parsed.status === 'corrupt' };
}

async function putQueueMetadata(message) {
  if (!Array.isArray(message.entries) || message.entries.length > LIMITS.items) {
    return { ok: false, error: '队列元数据格式无效' };
  }
  const root = parseRoot(await read());
  if (root.status !== 'ok' || root.root.active.accountId !== message.accountId || root.root.active.generation !== message.generation) {
    return { ok: false, error: '账号已切换或代次已过期：拒绝写入' };
  }
  const parsed = parseCovers(await readCovers());
  const covers = storeQueueMetadata(parsed.covers, message.entries, Date.now());
  await writeCovers(covers);
  return { ok: true, covers };
}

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

// Only list edits rotate the per-account undo point. Playback progress and
// browsing must not overwrite it. Store both values in one storage operation.
const backupKey = id => KEY + ':previous:' + id;
const archive = (accountId, account) => ({ format: 'moekoe-lists/1', accountId, account });
function decodeBackup(id, value) {
  if (value?.format !== 'moekoe-lists/1' || value.accountId !== id) return null;
  const account = accountShape(value.account);
  if (!account || account.lists.some(({ items }, i) => {
    const record = account.records[i];
    return new Set(items.map(item => item.hash)).size !== items.length ||
      (record && !items.some(item => item.hash === record.hash && item.source === record.source && item.id === record.id));
  })) return null;
  return account;
}

async function backupOperation(message) {
  const { action, accountId } = message;
  const parsed = parseRoot(await read());
  if (unreadable(parsed)) return unreadable(parsed);
  const root = parsed.root;
  const current = root?.accounts?.[accountId];
  if (!current) return { ok: false, error: '当前账号没有已保存的列表' };
  if (action === 'export') return { ok: true, backup: archive(accountId, current), generation: root.active.generation };
  const key = backupKey(accountId);
  const backup = action === 'previous' ? (await chrome.storage.local.get(key))[key] : message.backup;
  if (!backup) return { ok: false, error: '没有可恢复的备份' };
  const account = decodeBackup(accountId, backup);
  if (!account) return { ok: false, error: '备份格式无效或不属于当前账号' };
  if (action === 'previous') return { ok: true, backup: archive(accountId, account) };
  if (root.active.accountId !== accountId || root.active.generation !== message.generation ||
      JSON.stringify(current) !== JSON.stringify(message.expected)) return { ok: false, error: '账号或列表已变化，请重试' };
  root.active.generation++;
  root.accounts[accountId] = account;
  await chrome.storage.local.set({ [KEY]: root, [key]: archive(accountId, current) });
  return { ok: true };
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
  const before = root.accounts[message.accountId];
  root.accounts[message.accountId] = account;
  root.imported = imported;
  if (before && JSON.stringify(before.lists) !== JSON.stringify(account.lists)) {
    await chrome.storage.local.set({ [KEY]: root, [backupKey(message.accountId)]: archive(message.accountId, before) });
  } else await write(root);
  return { ok: true, generation: root.active.generation };
}

let listOperation = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  if (!message || typeof message !== 'object' || typeof message.action !== 'string') return false;
  const run = async () => {
    if (typeof message.accountId !== 'string' || !/^[1-9]\d*$/.test(message.accountId) || message.accountId.length > LIMITS.account) return { ok: false, error: '账号标识无效' };
    answered += 1;
    if (message.action === 'alive') return { ok: true, instance: INSTANCE, answered };
    if (message.action === 'open') return { ...await open(message.accountId), instance: INSTANCE, answered };
    if (['export', 'previous', 'restore'].includes(message.action)) return backupOperation(message);
    if (message.action === 'save') return save(message);
    if (message.action === 'covers') return listCovers(message);
    if (message.action === 'cover-put') return serializeCoverWrite(() => putCover(message));
    if (message.action === 'cover-put-queue') return serializeCoverWrite(() => putQueueMetadata(message));
    return { ok: false, error: '未知动作' };
  };
  const request = listOperation.then(run);
  listOperation = request.catch(() => {});
  request.then(respond, error => respond({ ok: false, error: String(error && error.message || error) }));
  return true;
});

})();

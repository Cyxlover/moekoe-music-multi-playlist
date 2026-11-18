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
export const COVERS_KEY = 'covers';
// 容量上限：一首歌一条，2000 条按最坏约 1.2 KB/条（128 字符 hash + 512 字符 url + 字段名）
// 约 2.4 MB，远低于 chrome.storage.local 的配额，同时挡住「无限点播把存储写爆」这条路径。
// 超限不是拒写，是按 at 淘汰最旧的（缓存丢弃没有用户可见的损失，只多一次取图）。
export const COVER_LIMIT = 2000;
// 正缓存 30 天：封面地址是稳定 CDN 链接，没必要每次点播都去搜一次。
// 负缓存 7 天：没封面这件事可能是宿主曲库后补的，一周后允许重试，但一天之内翻来覆去重查纯属浪费。
export const COVER_TTL = Object.freeze({ hit: 30 * 24 * 60 * 60 * 1000, miss: 7 * 24 * 60 * 60 * 1000 });
// url 长度上限 512：桥的载荷校验用的是 LIMITS，这里留一个显式的独立边界，
// 超过就按「没有封面」处理（负缓存），不让一个超长地址把整次点播拖成 unsupported payload。
export const COVER_URL_LIMIT = 512;
// 镜像 list-store.mjs 的 LIMITS.hash（MAIN 世界拿不到 list-store，桥又是经典脚本）。
// 两处一旦分叉，test/cover-store.test.mjs 会直接红。
export const COVER_HASH_LIMIT = 128;
// 同理镜像 LIMITS.name：缓存里存的歌手名来自宿主，长度边界要和列表条目一致。
export const COVER_NAME_LIMIT = 200;

const coverPlain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const coverHashOk = value => typeof value === 'string' && value.trim().length > 0 && value.length <= COVER_HASH_LIMIT;
const coverName = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit ? value.trim() : null;

// 一条缓存留封面地址（null = 明确没有）、写入时刻，以及可选的歌手名。
// 「有值却读不懂」不能混成 null —— 那会把坏数据伪装成一次有效的负缓存。
//
// 歌手名是顺手存的：/privilege/lite 回的 singername 比条目里的 author 更规范
// （实测有的条目 author 缺失或带噪声），面板要用同一份数据补歌手，就不必再取一次。
// 原有缓存为 {at,url} 或 {at,singer,url}。承接自原生队列且缺一个字段时，加 partial 标记。
export function coverShape(value) {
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
export function parseCovers(raw) {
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
export function coverLookup(covers, hash, now) {
  if (!coverPlain(covers) || !coverHashOk(hash)) return { hit: false };
  const entry = coverShape(covers[hash]);
  if (!entry || !coverAlive(entry, now)) return { hit: false };
  return { hit: true, url: entry.url, singer: entry.singer ?? null, ...(entry.partial ? { partial: true } : {}) };
}

export function pruneCovers(covers, now) {
  const kept = {};
  for (const [hash, raw] of Object.entries(coverPlain(covers) ? covers : {})) {
    const entry = coverShape(raw);
    if (entry && coverAlive(entry, now)) kept[hash] = entry;
  }
  return kept;
}

// 写入一条缓存：先清过期，再按上限淘汰最旧的。
// 返回 null 表示这次写入不合法（调用方据此报错，不要把坏值写进存储）。
export function coverStore(covers, hash, url, now, singer) {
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

export function storeQueueMetadata(covers, entries, at) {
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
export function coverPath(hash) {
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
export function coverAnswer(answer) {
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

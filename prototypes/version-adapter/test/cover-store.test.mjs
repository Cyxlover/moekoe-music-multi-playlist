import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COVER_HASH_LIMIT, COVER_LIMIT, COVER_NAME_LIMIT, COVER_TTL, COVER_URL_LIMIT, COVERS_KEY,
  coverAnswer, coverLookup, coverPath, coverShape, coverStore, parseCovers, pruneCovers
} from '../cover-store.mjs';
import { LIMITS } from '../list-store.mjs';

// 封面缓存的纯规则层：缓存键、TTL、容量、/privilege/lite 路由与响应判定。
// 这里全是普通 JSON 值进出，不碰宿主、不碰 DOM、不碰 chrome，所以可以逐条断言边界。

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const NOW = 1_700_000_000_000;
const cover = (url, at) => ({ url, at });
const url = hash => `https://imge.kugou.com/stdmusic/480/${hash}.jpg`;
// 真机实测的响应形状（docs/validation/ticket-7s-cover-fetch.md 的现场记录）：
// 参数写进 query string、第二个参数给空对象，返回 {status, body}；body.status 为 1 才算成功。
const TEMPLATE = 'http://imge.kugou.com/stdmusic/{size}/20250125/20250125121812555268.jpg';
const answer = (body, status = 200) => ({ status, body, cookie: [], headers: {} });
const ok = (extra = {}) => answer({ status: 1, error_code: 0, data: [{ hash: 'FC2FBAE2', album_audio_id: 128020464, singername: '刘嘉亮', albumname: '你到底爱谁 (台湾版)', info: { image: TEMPLATE } }], ...extra });

test('the covers key is its own key and the hash bound mirrors the list model', () => {
  // 封面缓存必须是独立存储键：列表条目不许多一个字段，缓存也就不能挤进列表文档。
  assert.equal(COVERS_KEY, 'covers');
  assert.notEqual(COVERS_KEY, 'moekoe-multi-playlist:lists');
  // 这里的 128 是 list-store 的 LIMITS.hash 的镜像（MAIN 里拿不到 list-store），
  // 所以用一条断言把它钉住：两处一旦分叉，测试直接红，而不是等到真实 hash 被拒。
  assert.equal(COVER_HASH_LIMIT, LIMITS.hash);
  assert.equal(COVER_NAME_LIMIT, LIMITS.name);
  assert.ok(COVER_LIMIT > 0 && Number.isInteger(COVER_LIMIT));
  assert.ok(COVER_TTL.hit > COVER_TTL.miss, '正缓存该比负缓存活得久');
});

test('a cache entry is exactly url plus at, plus an optional singer', () => {
  assert.deepEqual(coverShape(cover(url('A'), NOW)), cover(url('A'), NOW));
  // null 是负缓存：确认查过这首歌、确实没有封面。
  assert.deepEqual(coverShape(cover(null, NOW)), cover(null, NOW));
  // at 允许 0（时钟从 0 起算的夹具），但不接受负数、小数、NaN。
  assert.deepEqual(coverShape(cover(null, 0)), cover(null, 0));
  assert.equal(coverShape(cover(null, -1)), null);
  assert.equal(coverShape(cover(null, 1.5)), null);
  assert.equal(coverShape(cover(null, Number.NaN)), null);
  assert.equal(coverShape(cover(null, '1700')), null);
  // 空串不是「没查到」，是坏值：负缓存必须写成 null。
  assert.equal(coverShape(cover('', NOW)), null);
  assert.equal(coverShape(cover(7, NOW)), null);
  assert.equal(coverShape(cover('x'.repeat(COVER_URL_LIMIT + 1), NOW)), null);
  // 多一个字段就整条不认，和列表条目同一套规矩。
  assert.equal(coverShape({ ...cover(null, NOW), extra: 1 }), null);
  assert.equal(coverShape(null), null);
  assert.equal(coverShape([]), null);
  // 歌手名可选：/privilege/lite 的 singername 比条目里的 author 更规范，顺手存下备用。
  // 形状仍然只有两种：{at,url} 与 {at,singer,url}；歌手名本身必须是非空短字符串。
  assert.deepEqual(coverShape({ url: url('A'), at: NOW, singer: '刘嘉亮' }), { url: url('A'), at: NOW, singer: '刘嘉亮' });
  assert.deepEqual(coverShape({ url: null, at: NOW, singer: '刘嘉亮' }), { url: null, at: NOW, singer: '刘嘉亮' });
  assert.deepEqual(coverShape({ url: url('A'), at: NOW, singer: '  刘嘉亮  ' }).singer, '刘嘉亮');
  for (const singer of ['', '   ', 7, null, 'x'.repeat(COVER_NAME_LIMIT + 1), ['刘嘉亮']]) {
    assert.equal(coverShape({ url: url('A'), at: NOW, singer }), null, JSON.stringify(singer));
  }
});

test('unreadable cache data is reported, not patched', () => {
  assert.deepEqual(parseCovers(undefined), { status: 'empty', covers: {} });
  assert.deepEqual(parseCovers(null), { status: 'empty', covers: {} });
  assert.deepEqual(parseCovers({}), { status: 'ok', covers: {} });
  assert.deepEqual(parseCovers({ A: cover(url('A'), NOW) }), { status: 'ok', covers: { A: cover(url('A'), NOW) } });
  for (const raw of [[], 'covers', 7, { A: { url: 1, at: NOW } }, { A: cover(null, NOW), B: null }, { '': cover(null, NOW) }]) {
    assert.deepEqual(parseCovers(raw), { status: 'corrupt', covers: {} }, JSON.stringify(raw));
  }
  // 坏数据整体作废：一半能读一半读不懂，也不能把能读的那半当缓存用。
  assert.deepEqual(parseCovers({ A: cover(null, NOW), B: { at: NOW } }), { status: 'corrupt', covers: {} });
});

test('a positive entry lives 30 days and a negative one 7', () => {
  const hit = { A: cover(url('A'), NOW) };
  assert.deepEqual(coverLookup(hit, 'A', NOW), { hit: true, url: url('A'), singer: null });
  assert.deepEqual(coverLookup(hit, 'A', NOW + 30 * DAY - 1), { hit: true, url: url('A'), singer: null });
  // 恰好到期就算过期：边界只留一种解释。
  assert.deepEqual(coverLookup(hit, 'A', NOW + 30 * DAY), { hit: false });
  assert.deepEqual(coverLookup(hit, 'A', NOW + 31 * DAY), { hit: false });
  const miss = { A: cover(null, NOW) };
  assert.deepEqual(coverLookup(miss, 'A', NOW), { hit: true, url: null, singer: null });
  assert.deepEqual(coverLookup(miss, 'A', NOW + 7 * DAY - 1), { hit: true, url: null, singer: null });
  assert.deepEqual(coverLookup(miss, 'A', NOW + 7 * DAY), { hit: false });
  // 没这条 hash 就是未命中，和「命中但没封面」必须能区分。
  assert.deepEqual(coverLookup(hit, 'B', NOW), { hit: false });
  assert.deepEqual(coverLookup({}, 'A', NOW), { hit: false });
  // 时钟回拨（at 在未来）按未过期处理：宁可少发一次请求，也不要因为系统时间抖一下就全量重取。
  assert.deepEqual(coverLookup({ A: cover(url('A'), NOW + DAY) }, 'A', NOW), { hit: true, url: url('A'), singer: null });
  // 存了歌手就一起取出来，面板补歌手不必再查一次。
  assert.deepEqual(coverLookup({ A: { url: url('A'), at: NOW, singer: '刘嘉亮' } }, 'A', NOW), { hit: true, url: url('A'), singer: '刘嘉亮' });
});

test('writing an entry prunes what expired and keeps the newest when full', () => {
  const one = coverStore({}, 'A', url('A'), NOW);
  assert.deepEqual(one.covers, { A: cover(url('A'), NOW) });
  assert.equal(one.evicted, 0);
  // 同一个 hash 再写就是覆盖，at 也跟着更新。
  const again = coverStore(one.covers, 'A', null, NOW + DAY);
  assert.deepEqual(again.covers, { A: cover(null, NOW + DAY) });
  // 写入顺手清掉过期项（正 30 天 / 负 7 天各自算）。
  const stale = { OLD: cover(url('OLD'), NOW - 31 * DAY), MISS: cover(null, NOW - 8 * DAY), FRESH: cover(url('F'), NOW) };
  assert.deepEqual(coverStore(stale, 'A', null, NOW).covers, { FRESH: cover(url('F'), NOW), A: cover(null, NOW) });
  // 写满以后按 at 淘汰最旧的；at 相同时按 hash 定序，保证两次运行结果一致。
  const full = {};
  for (let index = 0; index < COVER_LIMIT; index += 1) full[`H${index}`] = cover(url(`H${index}`), NOW - (COVER_LIMIT - index));
  const grown = coverStore(full, 'NEW', null, NOW);
  assert.equal(Object.keys(grown.covers).length, COVER_LIMIT);
  assert.equal(grown.evicted, 1);
  assert.equal(grown.covers.H0, undefined, '最旧的那条要被淘汰');
  assert.deepEqual(grown.covers.NEW, cover(null, NOW));
  assert.ok(grown.covers.H1, '次旧的还在');
  const ties = { B: cover(null, NOW), A: cover(null, NOW) };
  for (let index = 0; index < COVER_LIMIT - 2; index += 1) ties[`T${index}`] = cover(null, NOW + HOUR);
  const tie = coverStore(ties, 'C', null, NOW);
  assert.equal(tie.covers.A, undefined, 'at 相同按 hash 定序淘汰第一个');
  assert.ok(tie.covers.B);
  // 超长 url 与非法 hash 直接不写：返回空改动，调用方据此报错。
  assert.equal(coverStore({}, 'A', 'x'.repeat(COVER_URL_LIMIT + 1), NOW), null);
  assert.equal(coverStore({}, '', url('A'), NOW), null);
  assert.equal(coverStore({}, 'x'.repeat(COVER_HASH_LIMIT + 1), url('A'), NOW), null);
  // 带歌手写入：形状合法就存下来，歌手名非法则整条不写。
  assert.deepEqual(coverStore({}, 'A', url('A'), NOW, '刘嘉亮').covers, { A: { url: url('A'), at: NOW, singer: '刘嘉亮' } });
  assert.deepEqual(coverStore({}, 'A', null, NOW, '刘嘉亮').covers, { A: { url: null, at: NOW, singer: '刘嘉亮' } });
  assert.equal(coverStore({}, 'A', url('A'), NOW, '   '), null);
  // singer 传 null 等于不存歌手（宿主没给 singername 时的正常路径）。
  assert.deepEqual(coverStore({}, 'A', url('A'), NOW, null).covers, { A: cover(url('A'), NOW) });
});

test('prune drops expired entries without touching the rest', () => {
  const covers = { A: cover(url('A'), NOW), B: cover(null, NOW - 8 * DAY), C: cover(null, NOW - 7 * DAY) };
  assert.deepEqual(pruneCovers(covers, NOW), { A: cover(url('A'), NOW) });
  assert.deepEqual(Object.keys(covers).sort(), ['A', 'B', 'C'], '原地不改传入的对象');
});

test('the privilege route carries the hash in the query string', () => {
  assert.equal(coverPath('FC2FBAE20F74C10E3326E2F5DC823678'), '/privilege/lite?hash=FC2FBAE20F74C10E3326E2F5DC823678');
  // 本地 hash 实测 62–120 字符且可能带 + / = %（#7d），必须整段转义，否则会改掉路由自己的参数。
  const local = 'a+b/c=d&e#f';
  assert.equal(coverPath(local), `/privilege/lite?hash=${encodeURIComponent(local)}`);
  assert.ok(coverPath(local).includes(encodeURIComponent(local)));
  // 空 hash 与超长 hash 不发请求：那是调用方的编程错误。
  assert.equal(coverPath(''), null);
  assert.equal(coverPath('   '), null);
  assert.equal(coverPath(7), null);
  assert.equal(coverPath('x'.repeat(COVER_HASH_LIMIT + 1)), null);
});

test('a returned info.image is filled to 480 and keeps the artist', () => {
  // 要求的一个字都不能少：参数在 query string、第二个参数是 {}、返回 {status, body}。
  assert.deepEqual(coverAnswer(ok()), {
    kind: 'cover',
    url: 'http://imge.kugou.com/stdmusic/480/20250125/20250125121812555268.jpg',
    author: '刘嘉亮',
    album: '你到底爱谁 (台湾版)'
  });
  // 没有模板的地址原样返回（宿主自己也是无脑 replace）。
  assert.equal(coverAnswer(answer({ status: 1, data: [{ info: { image: 'https://imge.kugou.com/stdmusic/240/1.jpg' } }] })).url, 'https://imge.kugou.com/stdmusic/240/1.jpg');
  // 未包裹的 body 也认，免得真机形态与夹具不同时整条通道失效。
  assert.equal(coverAnswer({ status: 1, data: [{ info: { image: TEMPLATE } }] }).kind, 'cover');
  // 歌手/专辑缺失只是没有，不算失败。author 键只在真有歌手时出现：
  // 一条 `author: null` 会让隔离层与桥的应答里带着一个「没有歌手」的键，
  // 与封面的可选键同一规矩 —— 没有就不出现。
  const bare = coverAnswer(answer({ status: 1, data: [{ info: { image: TEMPLATE } }] }));
  assert.deepEqual(bare, { kind: 'cover', url: 'http://imge.kugou.com/stdmusic/480/20250125/20250125121812555268.jpg', album: null });
  assert.equal(Object.hasOwn(bare, 'author'), false, '没有歌手就不许出现 author 键');
});

test('an empty image still carries the singername that came back with it', () => {
  // #51 返工二的真机现场：`/privilege/lite?hash=C552DCBA…` 回了
  // `status 200 / body.status 1 / dataLen 1`，`singername = "成立措、勒毛索南卓玛"`，
  // 而 `info.image = ""`。旧规则只把 image 判成 missing，把同一条记录里的歌手丢了，
  // 播放条于是回落到宿主自己的兜底串。
  assert.deepEqual(
    coverAnswer(answer({ status: 1, data: [{ singername: '成立措、勒毛索南卓玛', info: { image: '' } }] })),
    { kind: 'missing', author: '成立措、勒毛索南卓玛' }
  );
  // 地址不可用也一样：这条记录里已经有歌手了，没有理由丢掉。
  assert.deepEqual(
    coverAnswer(answer({ status: 1, data: [{ singername: '刘嘉亮', info: { image: '//imge.kugou.com/{size}/1.jpg' } }] })),
    { kind: 'missing', author: '刘嘉亮' }
  );
  // singername 缺失、空白、非字符串：不许出现 author 键（不是 null，也不是空串）。
  for (const row of [
    { info: { image: '' } },
    { singername: '', info: { image: '' } },
    { singername: '   ', info: { image: '' } },
    { singername: 7, info: { image: '' } }
  ]) {
    const verdict = coverAnswer(answer({ status: 1, data: [row] }));
    assert.deepEqual(verdict, { kind: 'missing' }, JSON.stringify(row));
    assert.equal(Object.hasOwn(verdict, 'author'), false, JSON.stringify(row));
  }
  // 超长歌手名同样不算有值：宿主那边的字段上限是 200，硬塞进去只会被它截断。
  const long = coverAnswer(answer({ status: 1, data: [{ singername: 'x'.repeat(201), info: { image: '' } }] }));
  assert.deepEqual(long, { kind: 'missing' });
});

test('an empty image is a confirmed miss; a response that says nothing is a failure', () => {
  // 唯一可信的「确实没有封面」信号是 info.image 是**明确的空串**（含全空白）。
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: { image: '' } }] })), { kind: 'missing' });
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: { image: '   ' } }] })), { kind: 'missing' });
  // #51 返工（真机 §7）：下面这些形状都是「这次没说」，不是「没有」。
  // 旧版本把它们一律判成 missing，写出 7 天负缓存，接口恢复后那首歌也永远不再被问一次。
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: {} }] })), { kind: 'failed' }, '没有 image 键');
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{}] })), { kind: 'failed' }, '没有 info');
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: null }] })), { kind: 'failed' }, 'info 是 null');
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: { image: null } }] })), { kind: 'failed' }, 'image 是 null');
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: { image: 480 } }] })), { kind: 'failed' }, 'image 不是字符串');
  // 假 hash 的真机实测形状：200 / body.status 1 / dataLen 1，只有 image 空。
  // 显式钉住「不因为 200 就写正缓存」：它必须落到 missing，绝不能变成一条正缓存。
  const fake = coverAnswer(answer({ status: 1, error_code: 0, data: [{ hash: 'AAAAAAAABBBBBBBBCCCCCCCCDDDDDDDD', info: { image: '' } }] }));
  assert.deepEqual(fake, { kind: 'missing' });
  assert.notEqual(fake.kind, 'cover');
  // 地址加载不出来也等于没有封面：只有 AlbumImage 不算，protocol-relative 不算，非 http(s) 不算。
  // 这些地址此刻就已经确定进不了 <img>，重试一辈子也不会变，所以仍按「确实没有」记住。
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: { image: '//imge.kugou.com/{size}/1.jpg' } }] })), { kind: 'missing' });
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: { image: 'file:///C:/{size}.jpg' } }] })), { kind: 'missing' });
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ AlbumImage: TEMPLATE }] })), { kind: 'failed' });
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: { image: `https://x/${'y'.repeat(COVER_URL_LIMIT)}.jpg` } }] })), { kind: 'missing' });
});

test('a network failure is never written down as "no cover"', () => {
  // 非 200（真机 payload 形式实测回 502 / error_code -1）、异常、超时、信封读不懂都是 failed。
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: { image: TEMPLATE } }] }, 502)), { kind: 'failed' });
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: { image: TEMPLATE } }] }, 0)), { kind: 'failed' });
  // body.status 不是 1、data 空数组或形状不对：无法区分服务器抽风与真没有，一律不写负缓存。
  assert.deepEqual(coverAnswer(answer({ status: 0, data: [] })), { kind: 'failed' });
  assert.deepEqual(coverAnswer(answer({ error_code: -1 })), { kind: 'failed' });
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [] })), { kind: 'failed' });
  assert.deepEqual(coverAnswer(answer({ status: 1, data: null })), { kind: 'failed' });
  assert.deepEqual(coverAnswer(answer({ status: 1, data: [{ info: null }] })), { kind: 'failed' }, '有记录但没 info：这次没说，不是没有');
  assert.deepEqual(coverAnswer(undefined), { kind: 'failed' });
  assert.deepEqual(coverAnswer(null), { kind: 'failed' });
  assert.deepEqual(coverAnswer('oops'), { kind: 'failed' });
  assert.deepEqual(coverAnswer({}), { kind: 'failed' });
  assert.deepEqual(coverAnswer({ status: 200 }), { kind: 'failed' });
  assert.deepEqual(coverAnswer({ status: 200, body: null }), { kind: 'failed' });
  assert.deepEqual(coverAnswer({ status: 200, body: 'oops' }), { kind: 'failed' });
  // 超时在隔离层是一段没有响应的时间，等价于拿不到 answer —— 同样落到 failed。
  assert.deepEqual(coverAnswer(new Error('timeout')), { kind: 'failed' });
});

// #22（7m）：点播/追加交给宿主的必须是**真实**歌手与封面，不是占位符。
//
// 现场：用插件列表点播后，宿主的播放条与播放页把歌手显示成 `fixture`、封面是宿主默认占位图
// （截图与源码偏移见 docs/validation/ticket-7m-playback-metadata.md）。根因是三处硬编码：
//   addSongToQueue(hash, name, '', 'fixture')                 —— 第 3 参封面 img、第 4 参歌手 author
//   addCloudMusicToQueue(hash, name, '', 0, '')               —— 第 3 参 author、第 4 参 timelen、第 5 参 img
// 宿主的签名（bundle 偏移 413631 / 417984）里这几个参数原样落到 `currentSong`，所以占位符
// 直接显示给了用户。
//
// 这里测的是**生成物** mv3-writable/capability-main.js：模板改完不重跑 build-main.mjs 就红。
// 宿主是假的（只实现 adapter 真正会读的字段），但被调用的桥代码是真的。
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootBridge, bridgeTemplate, mainSource } from './bridge-harness.mjs';

const online = (hash, name = hash) => ({ source: 'online', id: hash, hash, name });
const cloud = (hash, name = hash) => ({ source: 'cloud', id: hash, hash, name });
const appendTarget = (hash, name = hash) => ({ hash, name });

const HASH = 'A1B2C3D4E5F60718293A4B5C6D7E8F90';
const COVER = 'https://img.example/cover/480.jpg';
const AUTHOR = '真歌手';

// 宿主队列条目的真实形状（#7d 真机 dump：`{id, hash, name, img, author, timeLength}`）。
const queueEntry = (hash, extra = {}) => ({ id: 1, hash, name: '歌名', author: AUTHOR, img: COVER, timeLength: 240000, ...extra });

test('在线点播把宿主队列里那一首的真实歌手与封面交给 addSongToQueue', async () => {
  const bridge = bootBridge({ queue: [queueEntry(HASH)] });
  const played = await bridge.ask('play', online(HASH, '歌名'));
  assert.equal(played.ok, true, played.error);
  assert.equal(bridge.calls.length, 1, '一次点播只碰一个宿主入口');
  const { entry, args } = bridge.calls[0];
  assert.equal(entry, 'addSongToQueue');
  // 宿主签名：addSongToQueue(hash, name, img, author)。顺序错一位，宿主就会把封面当歌手。
  assert.deepEqual(args.slice(0, 2), [HASH, '歌名']);
  assert.equal(args[2], COVER, '第 3 参是封面 img');
  assert.equal(args[3], AUTHOR, '第 4 参是歌手 author');
  assert.notEqual(args[3], 'fixture', '占位符必须消失');
});

test('菜单「添加到播放列表」的追加路径同样带真实歌手与封面', async () => {
  const bridge = bootBridge({ queue: [queueEntry(HASH)] });
  const appended = await bridge.ask('append', appendTarget(HASH, '歌名'));
  assert.equal(appended.ok, true, appended.error);
  const { entry, args } = bridge.calls[0];
  assert.equal(entry, 'addSongToQueue');
  assert.deepEqual(args.slice(0, 2), [HASH, '歌名']);
  assert.equal(args[2], COVER);
  assert.equal(args[3], AUTHOR);
  assert.notEqual(args[3], 'fixture');
});

test('云盘点播把 author / timelen / img 三个真实值交给 addCloudMusicToQueue', async () => {
  // 云盘队列条目的字段与在线一致（`{id,hash,name,author,img,timeLength,url,isCloud}`），
  // 宿主入口的参数顺序不同：addCloudMusicToQueue(hash, name, author, timelen, img)。
  const bridge = bootBridge({ queue: [queueEntry(HASH, { isCloud: true })] });
  const played = await bridge.ask('play', cloud(HASH, '歌名'));
  assert.equal(played.ok, true, played.error);
  const { entry, args } = bridge.calls[0];
  assert.equal(entry, 'addCloudMusicToQueue');
  assert.deepEqual(args.slice(0, 2), [HASH, '歌名']);
  assert.equal(args[2], AUTHOR, '第 3 参是歌手 author');
  assert.equal(args[3], 240000, '第 4 参是时长 timelen');
  assert.equal(args[4], COVER, '第 5 参是封面 img');
});

test('队列条目只有在线原始对象的 cover 模板时按宿主自己的规则补 480 尺寸', async () => {
  // 在线原始歌曲对象的封面是 `https://…{size}.jpg`，宿主自己用 cover.replace('{size}', 480)。
  const entry = { id: 1, hash: HASH, name: '歌名', author: AUTHOR, cover: 'https://img.example/{size}.jpg', timeLength: 240000 };
  const bridge = bootBridge({ queue: [entry] });
  const played = await bridge.ask('play', online(HASH, '歌名'));
  assert.equal(played.ok, true, played.error);
  assert.equal(bridge.calls[0].args[2], 'https://img.example/480.jpg');
});

test('队列里没有这一首时退到同 hash 的 currentSong，仍不编占位符', async () => {
  const bridge = bootBridge({
    queue: [{ id: 1, hash: 'OTHER', name: '别的歌', author: '别人', img: 'https://img.example/other.jpg' }],
    currentSong: { hash: HASH, name: '歌名', author: AUTHOR, img: COVER }
  });
  const played = await bridge.ask('play', online(HASH, '歌名'));
  assert.equal(played.ok, true, played.error);
  assert.equal(bridge.calls[0].args[2], COVER);
  assert.equal(bridge.calls[0].args[3], AUTHOR);
});

test('队列与 currentSong 都没有这一首时不传该字段（undefined），不拿空串或占位符冒充', async () => {
  const bridge = bootBridge({ queue: [] });
  const played = await bridge.ask('play', online(HASH, '歌名'));
  assert.equal(played.ok, true, played.error);
  const { args } = bridge.calls[0];
  assert.equal(args[2], undefined, '封面交给宿主的默认分支');
  assert.equal(args[3], undefined, '歌手交给宿主的默认分支');
  assert.equal(args.includes('fixture'), false);
});

// ---- #51（7y）：隔离层带来的歌手 ----
// 隔离层只知道封面缓存与 /privilege/lite 的 singername；宿主队列里那一首才是「这首歌在客户端里
// 是什么样」。票面把优先级定成 ①宿主队列 / currentSong 的真实值 ②缓存里的 singer ③本轮刚取到的。
// 所以这里钉两件事：载荷里的 author 能补上空缺，且**不覆盖**宿主已有的真实值。
test('载荷里的 author 补上宿主队列的空缺（第 4 参），封面仍走既有降级链', async () => {
  const bridge = bootBridge({ queue: [] });
  const played = await bridge.ask('play', { ...online(HASH, '歌名'), author: AUTHOR });
  assert.equal(played.ok, true, played.error);
  const { entry, args } = bridge.calls[0];
  assert.equal(entry, 'addSongToQueue');
  assert.deepEqual(args.slice(0, 2), [HASH, '歌名']);
  assert.equal(args[2], undefined, '没封面就交给宿主的默认分支');
  assert.equal(args[3], AUTHOR, '第 4 参是隔离层带来的歌手');
});

test('宿主队列里已有这一首时以宿主为准，载荷里的 author 不覆盖它', async () => {
  const bridge = bootBridge({ queue: [queueEntry(HASH)] });
  const played = await bridge.ask('play', { ...online(HASH, '歌名'), author: '缓存里的写法' });
  assert.equal(played.ok, true, played.error);
  assert.equal(bridge.calls[0].args[3], AUTHOR, '票面优先级：宿主队列 ①，缓存/现取 ②③');
});

test('当前队列的同来源真实封面优先，宿主占位封面允许缓存补齐', async () => {
  const fallback = 'https://img.example/cached.jpg';
  for (const [native, expected] of [[COVER, COVER], ['./assets/images/ico.png', fallback]]) {
    const bridge = bootBridge({ queue: [queueEntry(HASH, { img: native })] });
    const played = await bridge.ask('play', { ...online(HASH), img: fallback });
    assert.equal(played.ok, true, played.error);
    assert.equal(bridge.player.currentSong.img, expected);
  }
});

test('在线歌曲不借用同 hash 的云盘歌手和封面', async () => {
  const bridge = bootBridge({ queue: [queueEntry(HASH, { isCloud: true })] });
  const img = 'https://img.example/online.jpg';
  const played = await bridge.ask('play', { ...online(HASH), img, author: '在线版本歌手' });
  assert.equal(played.ok, true, played.error);
  assert.equal(bridge.player.currentSong.img, img);
  assert.equal(bridge.player.currentSong.author, '在线版本歌手');
});

test('迟到的元数据只补当前同账号在线曲目的空字段，不重新播放', async () => {
  const original = { hash: HASH, name: '同一首', author: '宿主歌手', img: './assets/images/ico.png' };
  const request = { accountId: '900000001', hash: HASH, author: AUTHOR, img: COVER };
  const bridge = bootBridge({ currentSong: original });
  for (const payload of [{ ...request, accountId: '900000002' }, { ...request, hash: 'OTHER' }]) {
    const result = await bridge.ask('fill-current-metadata', payload);
    assert.equal(result.applied, false);
    assert.deepEqual(bridge.player.currentSong, original);
  }
  const reject = await bridge.ask('fill-current-metadata', { ...request, img: 'file:///other.jpg' });
  assert.equal(reject.ok, false);
  assert.deepEqual(bridge.player.currentSong, original);
  bridge.player.currentSong.isCloud = true;
  assert.equal((await bridge.ask('fill-current-metadata', request)).applied, false);
  delete bridge.player.currentSong.isCloud;
  assert.equal((await bridge.ask('fill-current-metadata', request)).applied, true);
  assert.deepEqual(bridge.player.currentSong, { ...original, img: COVER });
  assert.deepEqual(bridge.calls, []);
});

test('native metadata waits for the resolved song and still fills a restored paused song', async () => {
  const song = { hash: HASH, name: 'Fixture track' };
  const payload = { accountId: '900000001', hash: HASH, author: AUTHOR, whenReady: true };
  const preparing = bootBridge({ currentSong: song, persistedSong: { hash: 'PREVIOUS' } });
  preparing.player.playing = false;
  const deferred = await preparing.ask('fill-current-metadata', payload);
  assert.equal(deferred.preparing, true);
  assert.equal(deferred.applied, false);
  assert.deepEqual(preparing.player.currentSong, song);
  preparing.player.currentSong = { ...song };
  preparing.player.playing = true;
  assert.equal((await preparing.ask('fill-current-metadata', payload)).applied, true);
  assert.equal(preparing.player.currentSong.author, AUTHOR);

  const restored = bootBridge({ currentSong: song, persistedSong: song });
  restored.player.playing = false;
  assert.equal((await restored.ask('fill-current-metadata', payload)).applied, true);
  assert.deepEqual(restored.player.currentSong, { ...song, author: AUTHOR });
  assert.deepEqual(restored.calls, []);
});

test('云盘入口的第 3 参同样认载荷里的 author', async () => {
  const bridge = bootBridge({ queue: [] });
  const played = await bridge.ask('play', { ...cloud(HASH, '歌名'), author: AUTHOR });
  assert.equal(played.ok, true, played.error);
  const { entry, args } = bridge.calls[0];
  assert.equal(entry, 'addCloudMusicToQueue');
  assert.equal(args[2], AUTHOR, '第 3 参是歌手 author');
  assert.equal(args[3], undefined, '没有时长就不传，交给宿主');
  assert.equal(args[4], undefined, '没有封面就不传');
});

test('载荷里的 author 也要过形状校验：空串、超长、非字符串一律整条拒收', async () => {
  const bridge = bootBridge({ queue: [] });
  for (const author of ['', '   ', 7, 'x'.repeat(201), null]) {
    const played = await bridge.ask('play', { ...online(HASH, '歌名'), author });
    assert.equal(played.ok, false, JSON.stringify(author));
    assert.match(played.error, /unsupported payload/, JSON.stringify(author));
  }
  assert.deepEqual(bridge.calls, [], '拒收的载荷一个宿主入口都不许碰');
});

// 空串与全空白：`??` 挡不住它们。宿主云盘条目可以是 `author: ''`，歌单页行映射是
// `author: e.author_name || ''` —— 把空串原样传给宿主，播放条显示的还是兜底串，等于没修。
// 所以第 4 参的语义是「取第一个真有值的」，三者都空才交给宿主的默认分支。
test('宿主队列里的歌手是空串时，用载荷里的歌手顶上（不许把空串交给宿主）', async () => {
  const bridge = bootBridge({ queue: [queueEntry(HASH, { author: '' })] });
  const played = await bridge.ask('play', { ...online(HASH, '歌名'), author: '刘嘉亮' });
  assert.equal(played.ok, true, played.error);
  assert.equal(bridge.calls[0].args[3], '刘嘉亮', '空串不算有值');
});

test('宿主队列里的歌手全是空白时，同样用载荷里的歌手顶上', async () => {
  const bridge = bootBridge({ queue: [queueEntry(HASH, { author: '   ' })] });
  const played = await bridge.ask('play', { ...online(HASH, '歌名'), author: '刘嘉亮' });
  assert.equal(played.ok, true, played.error);
  assert.equal(bridge.calls[0].args[3], '刘嘉亮', '全空白不算有值');
});

test('宿主与载荷都没有歌手时，第 4 参必须是 undefined（空串会显示成兜底歌手）', async () => {
  const bridge = bootBridge({ queue: [queueEntry(HASH, { author: '  ' })] });
  const played = await bridge.ask('play', { ...online(HASH, '歌名') });
  assert.equal(played.ok, true, played.error);
  assert.equal(bridge.calls[0].args[3], undefined, '一个空串都不许交给宿主');
});

// ---- #51 返工二：`/privilege/lite` 给了 singername、只是没有封面 ----
// 真机现场：`hash=C552DCBA6A86819A54A7C2D9E4046E3D` 的响应是 `body.status 1 / dataLen 1`，
// `singername = "成立措、勒毛索南卓玛"`，`info.image = ""`。桥的应答只剩 `kind:'missing'`，
// 歌手在同一条记录里被丢掉了 —— 播放条于是显示宿主的兜底串。
const COVER_API = body => ({ kugouapi: () => ({ status: 200, body }) });

test('封面应答在 image 为空时也要带上 singername', async () => {
  const bridge = bootBridge(COVER_API({ status: 1, data: [{ singername: '成立措、勒毛索南卓玛', info: { image: '' } }] }));
  const answer = await bridge.ask('cover', { hash: HASH, name: '金山之家' });
  assert.equal(answer.ok, true, answer.error);
  assert.equal(answer.kind, 'missing', '没有封面这一点不变');
  assert.equal(answer.url, undefined, '不许编一个封面地址出来');
  assert.equal(answer.author, '成立措、勒毛索南卓玛', '同一条记录里的歌手要一起带回来');
  assert.deepEqual(bridge.requests.map(r => r.route), [`/privilege/lite?hash=${HASH}`], '只发一次请求');
});

test('封面应答没有 singername 时，author 这个键整个不出现', async () => {
  for (const body of [
    { status: 1, data: [{ info: { image: '' } }] },
    { status: 1, data: [{ singername: '', info: { image: '' } }] },
    { status: 1, data: [{ singername: '   ', info: { image: '' } }] },
    { status: 1, data: [{ singername: '', info: { image: 'https://img.example/480.jpg' } }] }
  ]) {
    const bridge = bootBridge(COVER_API(body));
    const answer = await bridge.ask('cover', { hash: HASH, name: '金山之家' });
    assert.equal(answer.ok, true, answer.error);
    assert.equal(Object.hasOwn(answer, 'author'), false, `没有歌手就不许出现这个键：${JSON.stringify(body)}`);
  }
});

test('产品代码里不再出现 fixture 占位符（模板与生成物都要 0）', () => {
  // 这条是防回归：模板与生成物是两份文件，任何一份残留都说明改漏或没重建。
  assert.equal((bridgeTemplate.match(/fixture/g) || []).length, 0, 'capability-bridge.txt 里还有 fixture');
  assert.equal((mainSource.match(/fixture/g) || []).length, 0, 'capability-main.js 里还有 fixture（重跑 build-main.mjs）');
});

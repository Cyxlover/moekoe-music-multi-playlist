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

test('产品代码里不再出现 fixture 占位符（模板与生成物都要 0）', () => {
  // 这条是防回归：模板与生成物是两份文件，任何一份残留都说明改漏或没重建。
  assert.equal((bridgeTemplate.match(/fixture/g) || []).length, 0, 'capability-bridge.txt 里还有 fixture');
  assert.equal((mainSource.match(/fixture/g) || []).length, 0, 'capability-main.js 里还有 fixture（重跑 build-main.mjs）');
});

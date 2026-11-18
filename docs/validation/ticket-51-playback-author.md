# #51（7y）播放条歌手：把真实歌手交给宿主

> 现象：用插件列表点播后，宿主播放条把歌手显示成 **MoeJue**（宿主自己的兜底串）。
> 本文件记录这次改动做了什么、凭什么这么改、红→绿原文、以及**还剩哪些情况会回落**。
> 宿主侧取证（四页右键载荷、队列条目形状、双 hash）另有一份，见
> [`ticket-51-playback-author-source.md`](ticket-51-playback-author-source.md)。

## 1. 现场与取证（摘要，细节见 source 文档）

宿主播放条模板（`dist/assets/index-8oha73DT.js` 字符偏移 **557923**）：

```js
R(V(z)?.author||`MoeJue`,1)
```

`currentSong.author` 有值就显示它，没有就显示 `MoeJue`。我们从来没把歌手交进去过：

| 宿主入口 | 签名 | 我们之前传的 |
| --- | --- | --- |
| `addSongToQueue` | `(hash, name, img, author, …)` | 第 4 参 = 宿主队列里 hash 命中那条的 `author`，**多半没有** |
| `addCloudMusicToQueue` | `(hash, name, author, timelen, img)` | 第 3 参 = 同上 |

#22（7m）只解决了「宿主队列里恰好有这一首」的情形。列表里的歌大多不在宿主队列里
（队列是宿主自己播过什么，列表是用户攒的什么），于是 `metadata()` 返回 `undefined`，
第 4 参是 `undefined`，播放条落到 `MoeJue`。

另一条事实：点播路径本来就会为封面发一次 `/privilege/lite?hash=`（600ms 预算，票 #27），
它的响应里**同时**有 `info.image` 与 `singername` —— 歌手一直在手上，只是被丢掉了
（`isolated-lists.mjs` 的 `fetchCover` 只返回 url）。票面取证里真机对照过：
`singername: 王力宏` 与宿主 `current_song.author` 一致。

## 2. 改法

优先级按票面：**① 宿主队列 / `currentSong` 的真实值 → ② 封面缓存里的 `singer` →
③ 本轮 `/privilege/lite` 刚取到的 `singername` → 都没有就不传这个键**。
四处改动，全部只读：

### 2.1 `cover-store.mjs`（未改）

`coverAnswer` 本来就把 `singername` 判出来（`cover-store.mjs:159`）：

```js
return { kind: 'cover', url, author: coverName(row.singername, 200), album: coverName(row.albumname, 200) };
```

所以规则层一个字节都不用动 —— 缺的是后面两段把 `author` 传下去。

### 2.2 `isolated-lists.mjs`：把 singer 从取图结果里带回来

`fetchCover`（`isolated-lists.mjs:91-115`）现在返回 `{ url, singer }`：

```js
const singer = typeof answer.author === 'string' && answer.author !== '' ? answer.author : null;
await remember(hash, answer.url, singer ?? undefined);
return { url: answer.url, singer };
```

`coverFor`（`isolated-lists.mjs:119-125`）命中缓存时也给出 singer：

```js
const cached = cachedCover(hash);
if (cached) return { url: typeof cached.url === 'string' ? cached.url : null, singer: cached.singer };
```

缓存条目本来就允许 `{at,singer,url}`（`coverShape`），所以「上一次取图顺手存下的歌手」
这次真的用上了，且**不额外发请求**。

### 2.3 `mv3-writable/isolated.js`：点播载荷带可选 `author`

`coverOf`（`mv3-writable/isolated.js:253-262`）接受对象或旧字符串两种返回；
`perform`（`:276-281`）只在真有值时加键：

```js
const author = cover && typeof cover.singer === 'string' && cover.singer.trim() !== '' ? cover.singer : null;
const played = await capability('play', {
  source: item.source, id: item.id, hash: item.hash, name: item.name,
  ...(img ? { img } : {}),
  ...(author ? { author } : {})
});
```

**空串/全空白一律当作没有歌手**：宿主会把它原样写进 `currentSong.author`，
播放条于是显示空或兜底串 —— 那和没修一样。

### 2.4 `mv3-writable/capability-bridge.txt`：形状校验 + 「第一个真有值」

`entry(value)`（`:86-100`）在 `img` 之外再认一个可选 `author`，键集合精确匹配：

```js
// 键集合按字典序拼串比较（Object.keys(...).sort()）：author 排在 hash 之前。
const withImg = keys === 'hash,id,img,name,source' || keys === 'author,hash,id,img,name,source';
const withAuthor = keys === 'author,hash,id,name,source' || keys === 'author,hash,id,img,name,source';
if (withAuthor && (!text(value.author, AUTHOR_LIMIT) || value.author.trim() === '')) return null;
```

`AUTHOR_LIMIT = 200`，与封面缓存里存歌手名的边界（`COVER_NAME_LIMIT`）一致。

取第一个真有值的（`:125-137`）：

```js
const authorOf = value => {
  if (!value || typeof value.author !== 'string') return undefined;
  const trimmed = value.author.trim();
  return trimmed === '' ? undefined : trimmed;
};
const firstAuthor = (...candidates) => {
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return undefined;
};
```

为什么不写 `meta.author ?? chosen.author`：`??` 只挡 `null`/`undefined`，挡不住空串。
宿主云盘条目可以是 `author: ''`，歌单页行映射是 `author: e.author_name || ''` ——
空串会原样进 `currentSong.author`，播放条继续显示兜底串。

两个入口（`:254`、`:281`）：

```js
await host.player.addSongToQueue(chosen.hash, chosen.name, chosen.img ?? meta.img, firstAuthor(meta.author, chosen.author));
await host.player.addCloudMusicToQueue(chosen.hash, chosen.name, firstAuthor(cloudMeta.author, chosen.author), cloudMeta.timeLength, cloudMeta.img);
```

封面仍沿用 #22/#27 的顺序（隔离层刚取的 480 图优先，其次宿主队列那条的 `img`/`cover`）；
列表条目的字段集合一个都没变（`hash,id,name,source`），`SCHEMA_VERSION` 没动。

## 3. 用例与红→绿原文

新增十一条用例（①–④ 是父代理指定的必做项，⑤–⑪ 堵形状校验与空串/空白）：

| # | 用例 | 文件 |
| --- | --- | --- |
| ① | 缓存里有 `singer`、宿主队列里没有这首 → 第 4 参等于该 singer，且不再发取图 | `test/isolated-panel.test.mjs` |
| ② | 缓存没有、`/privilege/lite` 回 `singername` → 第 4 参等于它，且**只发一次**请求 | 同上 |
| ③ | 两处都没有 → 载荷里**没有** `author` 键（不是空串） | 同上 |
| ④ | 取图超时 → 播放照常、没有 `author`、不写缓存 | 同上 |
| ⑤ | 载荷里的 `author` 补上宿主队列的空缺（第 4 参），封面仍走既有降级链 | `test/playback-metadata.test.mjs` |
| ⑥ | 宿主队列里已有这一首 → 以宿主为准，载荷里的 `author` 不覆盖它 | 同上 |
| ⑦ | 云盘入口的第 3 参同样认载荷里的 `author` | 同上 |
| ⑧ | 载荷里的 `author` 也要过形状校验：空串、超长、非字符串一律整条拒收 | 同上 |
| ⑨ | `meta.author === ''` + 载荷歌手 → 第 4 参是载荷歌手 | 同上 |
| ⑩ | `meta.author === '   '` + 载荷歌手 → 同上 | 同上 |
| ⑪ | 宿主与载荷都空/空白 → 第 4 参是 `undefined` | 同上 |

### 3.1 桥：载荷不认 `author` 时（实现前）

```
$ node --test test/playback-metadata.test.mjs
✖ 载荷里的 author 补上宿主队列的空缺（第 4 参），封面仍走既有降级链 (1.7889ms)
  AssertionError [ERR_ASSERTION]: unsupported payload
  false !== true
✖ 宿主队列里已有这一首时以宿主为准，载荷里的 author 不覆盖它 (1.6159ms)
  AssertionError [ERR_ASSERTION]: unsupported payload
✖ 云盘入口的第 3 参同样认载荷里的 author (1.6469ms)
  AssertionError [ERR_ASSERTION]: unsupported payload
ℹ tests 11
ℹ pass 8
ℹ fail 3
```

（第一次实现把键集合字面量写成 `hash,id,author,name,source`，忘了 `Object.keys().sort()`
会把 `author` 排到 `hash` 前面；改成 `author,hash,id,name,source` 后这三条转绿。）

### 3.2 桥：「第一个真有值」之前（`??` 版本）

```
$ git stash push -m 7y-firstAuthor mv3-writable/capability-bridge.txt mv3-writable/capability-main.js
$ node --test test/playback-metadata.test.mjs
✔ 宿主队列里的歌手是空串时，用载荷里的歌手顶上（不许把空串交给宿主）
✖ 宿主队列里的歌手全是空白时，同样用载荷里的歌手顶上 (1.9759ms)
    actual: '   ',
    expected: '刘嘉亮',
✖ 宿主与载荷都没有歌手时，第 4 参必须是 undefined（空串会显示成兜底歌手） (2.9726ms)
    actual: '  ',
    expected: undefined,
ℹ tests 14
ℹ pass 12
ℹ fail 2
```

**空串那条本来就是绿的**：`authorOf` 从 #22 起就判 `value.author !== ''`。真正漏的是全空白，
以及「宿主给空白时不要再往下传」——这正是 `firstAuthor` 补上的。如实记在这里，不当成三条都红。

### 3.3 隔离层：`ui.cover` 还只回 url 时（实现前）

```
$ git checkout HEAD~1 -- isolated-lists.mjs mv3-writable/isolated.js mv3-writable/lists-bundle.js …
$ node --test test/isolated-panel.test.mjs
✖ a cached singer is handed to the host with the play, without another fetch (9.3665ms)
  AssertionError [ERR_ASSERTION]: 歌手与封面一起交给宿主播放条
  + actual - expected
  -     author: '任贤齐',
✖ the singername from this very fetch is handed to the host too, and only one request is made (21.5954ms)
  AssertionError [ERR_ASSERTION]: 响应里的 singername 就是第 4 参
    actual: undefined,
    expected: '任贤齐',
ℹ tests 88
ℹ pass 86
ℹ fail 2
```

用例 ③④ 在这一步是**绿的**，而且必须绿：它们断言的是「不许出现 `author` 键」，
实现前后都成立 —— 它们是防回归的护栏（谁把 `''` 或占位符塞进去就当场红），
不是这次修复的证明。红→绿的证明由 ①②（隔离层）与 ⑤⑥⑦⑨⑩⑪（桥）承担。

### 3.4 绿

```
$ node --test test/playback-metadata.test.mjs test/capability-limits.test.mjs test/cover-capability.test.mjs
ℹ tests 19
ℹ pass 19
ℹ fail 0

$ node --test test/isolated-panel.test.mjs
ℹ tests 88
ℹ pass 88
ℹ fail 0

$ npm run test
ℹ tests 384
ℹ pass 384
ℹ fail 0
ℹ skipped 0
```

## 4. 生成物

`capability-bridge.txt` 改了必须重建；`isolated-lists.mjs` / `isolated.js` 改了必须重建列表包。
判定一律用 `git hash-object --path=` 对 `HEAD:` 的 blob（工作树是 CRLF，磁盘 SHA-256 不能用）：

| 文件 | 重建后 blob | `HEAD:` blob |
| --- | --- | --- |
| `mv3-writable/capability-main.js` | `e1572e5e…` | `e1572e5e…` |
| `mv3-writable/lists-bundle.js` | `ded9ea3a…` | `ded9ea3a…` |

两次独立重建得到同一对 blob（幂等）。

## 5. 验证

- `npm run test`：**384 tests / 384 pass / 0 fail**（22 个单测文件）。
- `npm run test:all`（前台，含 Electron 隔离会话）：
  **448 tests / 435 pass / 0 fail / 13 skipped / 0 todo**（时长 209689.30 ms）。
  跑前把本工作树的 `test/mv3-electron.cjs` 覆盖到复制运行时的 `resources/app/index.cjs`，
  两侧 SHA-256 都是 `B99D71B4…A525CC67`（138220 B）；本次新增 11 条用例，
  其余增量来自集成树 `621b183` 上已合入的其它票。
- 重打包：`moekoe-multi-playlist-1.0.0.zip` = **100562 B**，
  SHA-256 `3B29400E7F10EB56A907F8A794E9A298533F0AEDAA4B907CC0AE09ED318CCB60`，
  连跑两次同哈希；`node verify-package.mjs` = `ok: true / errors: []`；
  六个条目与 `git cat-file blob HEAD:` **逐字节相同**（manifest 783 B、panel.css 12037 B、
  worker.js 38033 B、lists-bundle.js 105727 B、isolated.js 68711 B、capability-main.js 53494 B）。

## 6. 已知限制

这些是**没修**的路径，写清楚比含糊过去好：

1. **`/privilege/lite` 不给 `singername` 时仍回落 `MoeJue`**。这个接口对部分 hash 只回
   `info.image`、或不回歌手字段；那时我们手上没有任何真实歌手，就不传 `author`，
   播放条显示宿主兜底串 —— 这是「不编造」的代价，不是 bug。
2. **离线 / 接口超时（>600ms）时同样回落**。取图与歌手共用这一次请求；超时按「不知道」处理，
   既不写缓存也不编歌手，播放照常。
3. **换设备或清掉扩展存储后仍可能回落**。歌手只存在封面缓存（`covers` 键）里，
   列表条目的字段集合仍严格是 `hash,id,name,source`（票面「不给条目加字段」）；
   缓存没了就得重新取一次，取不到就回落。
4. **双 hash 未验**。搜索结果页的原始对象有 `FileHash`/`HQFileHash`/`SQFileHash` 三档，
   宿主自己入队读 `HQFileHash||SQFileHash||FileHash`，而右键载荷只带 `FileHash`。
   同曲不同 hash 会让第 ① 级（宿主队列命中）失效，只能落到 ②③。
   这条在真机上是否常见、`singername` 是否一致，**未验证**。
5. **云盘与本地不取歌手**：`coverFor` 对非在线来源直接返回 `null`（那条接口只认在线 hash）。
   云盘的歌手只能靠宿主队列里那条（`metadata()`），本地条目宿主自己有「未知艺术家」兜底。
6. **父代理方案第 5 条（搜索/发现页右键载荷里的 `SingerName` 顺手写进封面缓存）本轮未做**。
   它要在桥的 `context` 应答里多带一个字段、并让会话层有写入缓存的入口，
   属于另一条链路；票面的必做用例与「播放条显示 MoeJue」这条现场都不依赖它。
   真机上如果 ①②③ 都拿不到歌手而右键载荷里其实有，这条是下一个可做项。
7. **真机未验证**：本票只做到隔离验证（复制运行时 + 模拟宿主）。真机上「从面板点歌单页的歌、
   看播放条歌手」由主协调代理另派复验。

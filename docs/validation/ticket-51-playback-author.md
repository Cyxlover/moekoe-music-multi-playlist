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

## 7. 真机验证（2026-11-18）

> 本节由主协调代理派出的真机验证追加，§1–§6 一字未改。被测包就是 §5 重打包的那一个（100562 B），装在真实客户端里，不是复制运行时。

### 7.1 环境与包

- 客户端：`E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe --remote-debugging-port=9333`，主进程 pid 49404，CDP page target `74199771A8F29CAD377B94AA27A13CF5`；`main.log` 16:07:21.808 `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`。
- 包：**100562 B**，SHA-256 `3B29400E7F10EB56A907F8A794E9A298533F0AEDAA4B907CC0AE09ED318CCB60`。解包六条目与 §4/§5 一致：`capability-main.js` 53494 `E5AA43797A88514AAE297276D6814E4D537822D09889B45296EDCE7A536DE577`、`isolated.js` 68711 `9D06E02A4C870D93F5C63053AC70B329073C78C3673DAF939137ED4F6B9ABAF6`、`lists-bundle.js` 105727 `B04FE89559DBCA85A01BFC3E312D57AF82DE251EE0E274D0249CA570C271CFC6`、`manifest.json` 783 `FB53BDD2…`、`panel.css` 12037 `1E9AE406…`、`worker.js` 38033 `3213B3AA…`；覆盖后逐文件 `SequenceEqual` 全等。
- 装前备份 14 文件（`.codex\scratch\moekoe-7y-artist-backup\`，清单 SHA-256 `2956D9B4…`）。退出用宿主 `Ctrl+Q`（日志 16:05:12 四条卸载/注销，5 s 内进程归零），没有按路径杀进程。
- 装前基线：`lists` `C3442ACD…`/58403 B、`browsing 0`、五列表 `[409,30,16,1,1]`、`covers` 336（`url:null` 1 条）、宿主队列 34 行 / 2091 B / `278E988D…`。

### 7.2 主场景：右键加入 → 面板点播 → 播放条歌手

歌单页 `#/PlaylistDetail?global_collection_id=collection_3_370528631_311_0`，右键行 → 悬停「添加到播放列表」→ 点某个列表；再在面板里点那首。同一路径跑了两个样本：

| 样本 | 加入 | 点播后播放条原文 | artist 元素 | 该次 `/privilege/lite` | `covers[hash]` |
| --- | --- | --- | --- | --- | --- |
| `成立措、勒毛索南卓玛 - 金山之家`（`C552DCBA6A86819A54A7C2D9E4046E3D`） | 列表 5 | `成立措、勒毛索南卓玛 - 金山之家 标准 MoeJue 词 32%` | `MoeJue` | 2 行，其中 `?hash=C552DCBA…` **1** 行 | `{at:1794989689175, url:null}` |
| `南措卓玛 - 章盖糌粑`（`F274043248D4420D81720141C758979E`） | 列表 4 | `南措卓玛 - 章盖糌粑 FLAC 南措卓玛` | `南措卓玛` | 3 行，其中 `?hash=F2740432…` **1** 行 | `{at:1794990447923, singer:"南措卓玛", url:"http://imge.kugou.com/stdmusic/480/20190707/20190707162937410456.jpg"}` |

判定：**修复在「接口给出 `singername`」的曲目上生效**——第二个样本的播放条歌手就是歌单页显示的歌手，封面与歌手来自同一次 `/privilege/lite`；第一个样本命中的是 §6 第 1 条已登记的限制：那次 `/privilege/lite` 只回 `[OK]`，既无 `image` 也无歌手字段，隔离层按「不知道」不传 `author`，宿主回落到文件元数据里的 `MoeJue`。

宿主队列侧旁证（同一次点播后被宿主追加的两条）：`F2740432…` 那条 `author:"南措卓玛"` 且有 `img`；`C552DCBA…` 那条 `author` 字段缺失、`img` 也缺失。

**新发现的后果（建议补进 §6，本轮只记录不改代码）**：`C552DCBA…` 那次失败同时写了一条**负缓存** `{at, url:null}`，条目里没有 `singer`，miss TTL 7 天。这 7 天内同一 hash 再点播会命中负缓存直接返回 `{url:null, singer:undefined}`，**即使接口恢复也仍回落 `MoeJue`**。

### 7.3 对照：宿主队列里已有的歌

点面板「华旦 - 富饶之地」（`5484366036DA2085CAC3C9C3EF815682`，宿主队列里有、`author` 是「华旦」）→ 播放条 `华旦 - 富饶之地 高品 华旦`、artist `华旦`；该窗口 `/privilege/lite` 只有 1 行且**无 query**（封面早已缓存，没再取）。→ 通过。

### 7.4 断网降级（同一条 CDP 连接）

`Network.emulateNetworkConditions{offline:true}` 后三段验证：`navigator.onLine === false`、`fetch` 抛 `Failed to fetch`、`Image` 触发 `error`。随后点面板「爱的华尔兹」（`3C7962FEA63A0460149AC438FB595124`，**不在宿主队列**；`covers` 里有该 hash 的 `singer:"俞灏明"`）：

- 播放条立刻变成 `爱的华尔兹 俞灏明`，**歌手正确、没有回落 `MoeJue`**；
- 但 `player_progress` 恒 `"0"`（17.5 s / 70 次采样），`current_song` 一直是上一首 → **没开播**；
- 该 hash 的 `covers` 条目没有被改写成 `url:null`（仍是带 `singer` 的命中条目），无脏写。

恢复联网后再点同一首：`current_song` 变 `3C7962FE…`、`img` 拿到 `…/stdmusic/480/20200620/20200620075027992850.jpg`、`progress` `0 → 0.995864` 前进、artist `俞灏明`。→ 播放与歌手都正常。

**与 §6 第 2 条的措辞差异**：那条写「离线/超时…既不写缓存也不编歌手，**播放照常**」。真机看到的是离线时**点播不会开播**（进度恒 0），歌手因为命中缓存所以没回落。开播失败来自宿主取流要联网，与 `author` 这条链路无关；但文档原话与真机不符，建议按实测改写。

### 7.5 清理

只用面板「移除」按钮（点前 `elementFromPoint` 校验命中自身）：列表 4「南措卓玛 - 章盖糌粑」2→1、列表 5「成立措、勒毛索南卓玛 - 金山之家」2→1；五列表条数回 `[409,30,16,1,1]`，`browsing` 回 `0`（老歌）。

整库规范哈希**不等于**装包前值：`C3442ACD…`/58403 B → **`FBAA78FF7D81B02AA4EB8E8CC46BC547BD6D11D407F11746C75B9BE4471360F4`/58528 B**。可见差异只在 `accounts.[REDACTED_ACCOUNT_ID].records`：`[痴心绝对, 情非得已→爱的供养, 向日葵的微笑→爱的华尔兹, null, null→华旦 - 富饶之地]`（插件按设计的播放记录），另 `covers` 336→340（三个新命中 + 一条负缓存）。

**观测限制**：装包前只留了 `lists` 的哈希/字节/条数/`records` 摘要，没有留全文，所以「其余字段逐字节未动」无法直接证明；能确定的是五列表条数与浏览位置已回基线、可见差异集中在 `records`。

### 7.6 本轮对客户端状态的副作用

- 播放模式仍是上一轮（#45）通过宿主 UI 改成的「顺序播放」（`player_playback_mode = "3"`），本轮没改回。
- 宿主队列由宿主在每次点播后自行追加：34 → **37 行**（新增 `C552DCBA…`、`F2740432…`、`3C7962FE…` 三条）；本轮没有写队列、没有调 `setQueue`。
- 我用 CDP 高频轮询期间，面板短暂显示过「播放失败／操作失败：与页面通信超时，请刷新页面后重试」，随后自行消失；按观测噪声记录，不作缺陷。

### 7.7 证据

落盘目录 `C:\Users\USER\.codex\scratch\moekoe-7y-artist\`：

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `51-pre.json` | 1298 | `DA859EAB82F544611F11983D4500383053B874CEC0878A145827D0B840E10A5C` |
| `51-main2.json` | 19348 | `4E14970E84D1863F64643936996A794B5DBEF5981D22C0544D308CC74F184978` |
| `51-main-artist2.png` | 286424 | `B67DD213E4D9822D2F772D0057AEA2FE4E83E9873B9E7390D3F03569A6D75C0B` |
| `51-s1b.json` | 5202 | `0B2C70A2E231E0FA3F3FBCB6DD69847349042B3606169F8E7D82C650B096134A` |
| `51-s1b-added-song-ok.png` | 302594 | `736507D8CB4B408C1B9316568F17A491E6160713609166B231258F69FB6C357D` |
| `51-s2b.json` | 4722 | `FC7ED2A9B2147B44253754D6F023CB9C518259004532E1E3F1635DD316F8B4FE` |
| `51-s2b-queue-song.png` | 297246 | `4772C76F3C991CB7A34DFADB874F966EB023A7A4CF82C4F60DD6F4B6EA86DB06` |
| `51-s3b-offline.json` | 11892 | `A1490B28CB1CD63579D9F07B89C6619520F43BA54E3A6DFE8371BD84E569A90E` |
| `51-s3b-offline-missing-song.png` | 313610 | `AF919132F1C8FA4D6308DE41983F9A4AD01470D794D290CB6651FE3AAA356B42` |
| `51-s3b-online-retry.png` | 313868 | `C3873F27B159ADD1B7DB0B8F9B4E0B404502533CCC681F8963F4E8328BFF1509` |
| `51-cleanup2.json` | 3969 | `17A999008D43DAC8B19795D44CA5E4DB23209837B05771D54ADA93E6288DBA55` |
| `51-cleanup-final2.png` | 317746 | `BB6B5B06DFF6E8807BDA64A2397DA2FBF3B75F846045144DB325DEE53B218785` |

## 8. 返工：中毒的负缓存（对应 §7.2 现场）

> §7 由主协调代理的真机验证追加；本节是对 §7.2 记下的那条后果的修复，§1–§7 一字未改。

现场的因果链（§7.2 表格第一行）：`金山之家`（`C552DCBA…`）点播时 `/privilege/lite` 只回了 `[OK]`，
既无 `image` 也无 `singername`。旧规则把「这次没说」判成了「确实没有」，于是写入
`covers[C552DCBA…] = {at, url:null}`（无 `singer`，miss TTL 7 天）。此后 7 天内同一 hash 再点播
直接命中这条负缓存、连请求都不发 —— **接口恢复了也仍然回落 `MoeJue`**。
同页的 `章盖糌粑`（`F2740432…`）接口给了 `singername`，歌手正常，可见问题只在「判成没有」这一步。

两处改动（都很小，都只读）：

1. **负缓存只允许「确证无封面」**（`cover-store.mjs` 的 `coverAnswer`）。
   只有 `data[0].info` 存在、且 `info.image` 是明确的空串（含全空白）才回 `missing`；
   `data` 为空、`info` 缺失、`info` 为 `null`、没有 `image` 键、`image` 为 `null` 或不是字符串，
   一律回 `failed` —— 不写缓存，下次播放再试。不写任何「未知」占位。
   地址不可用（protocol-relative、`file:`、超长）仍然记 `missing`：这类地址此刻就已确定进不了
   `<img>`，重试一辈子也不会变，与「这次没说」不是一回事。
2. **中毒的旧条目会自愈**（`isolated-lists.mjs` 的 `coverFor`）。读到 `url === null` 且没有 `singer`
   的条目时按未命中处理，照常用同样的 600 ms 预算再取一次（只一次，与没缓存时一样）；
   取到就覆盖，取不到也不写新的负缓存、不刷新时间戳。带 `singer` 的负缓存不算中毒：
   封面确实没有，歌手已经有答案，没有理由再问一遍。

提交：`6e8a83e test(7y): 未知响应不写负缓存、中毒条目重试一次，附无封面与带歌手的旧行为护栏`、
`ff24500 fix(7y): 只有明确空封面才记负缓存，中毒条目下次播放重取一次并自愈`。

### 8.1 用例与红→绿原文

新增六条（前四条是主协调代理指定的），改了一条既有用例、一条既有标题。

红（实现前，`node --test test/cover-store.test.mjs test/isolated-panel.test.mjs`）：

```
✖ an empty image is a confirmed miss; a response that says nothing is a failure (1.0982ms)
  AssertionError [ERR_ASSERTION]: 没有 image 键
    actual: { kind: 'missing' },
    expected: { kind: 'failed' },
✖ a network failure is never written down as "no cover" (0.3409ms)
  AssertionError [ERR_ASSERTION]: 有记录但没 info：这次没说，不是没有
    actual: { kind: 'missing' },
    expected: { kind: 'failed' },
✖ a response that says nothing about the image is not written down as "no cover" (5.5253ms)
  AssertionError [ERR_ASSERTION]: 「这次没说」不等于「没有」：一个字段都不许写进缓存
    actual: { Z: { url: null, at: 1794992218866 } },
    expected: undefined,
✖ a poisoned negative entry without a singer is retried once and healed (11.6226ms)
  AssertionError [ERR_ASSERTION]: 中毒的旧条目要再试一次，不能永远不问（只一次，与没缓存时一样）
    actual: 0,
    expected: 1,
✖ a poisoned entry that still cannot be resolved is left alone, not re-poisoned (5.4087ms)
  AssertionError [ERR_ASSERTION]: 还是要试一次
    actual: 0,
    expected: 1,
ℹ tests 102
ℹ pass 97
ℹ fail 5
```

五条红正好是那两个缺陷的两种表现：规则层把「没说」判成 `missing`（前两条），
隔离层据此写出 7 天负缓存、中毒条目再也不问（后三条，`actual: 0, expected: 1` 就是「一次请求都没发」）。

两条**实现前就是绿的**，它们是「保住既有行为」的护栏，不是本次修复的证明：

- `an explicitly empty image is still recorded as "no cover", as before`（明确空串仍写负缓存）；
- `a negative entry that already carries a singer is still a hit`（`{url:null, singer:'俞灏明'}`
  仍然命中、不发请求、第 4 参拿到歌手 —— 对应 §7.4「离线时歌手仍正确」那条现场）。

绿（实现后，同样两条文件再加桥的 `cover-capability.test.mjs`）：

```
ℹ tests 107
ℹ pass 107
ℹ fail 0
```

改动的既有断言（**契约变更，不是放宽判据**）：`test/cover-store.test.mjs` 里
`data: [{ info: {} }]`、`data: [{}]`、`data: [{ info: null }]`、`data: [{ AlbumImage: TEMPLATE }]`
四处由 `{kind:'missing'}` 改为 `{kind:'failed'}`，用例标题也从
`an empty or missing image is a confirmed miss, not a failure` 改成
`an empty image is a confirmed miss; a response that says nothing is a failure`。
判据是变严了：这些形状以前会被写进 7 天负缓存，现在一条都不写。
`test/isolated-panel.test.mjs` 原有用例 `a negative cache entry suppresses the fetch entirely`
（断言 `{url:null}` 无 `singer` 的条目「一次都不问」）正是这次要修的行为，
已替换为 `a poisoned negative entry without a singer is retried once and healed`（断言问**一次**）。

### 8.2 数字

- `npm run test`：**388 tests / 388 pass / 0 fail**（首轮 384，本轮净增 4）。
- `npm run test:all`（前台，`timeoutMs` 600000；跑前把本工作树 `test/mv3-electron.cjs` 覆盖到
  复制运行时的 `resources/app/index.cjs`，两侧 SHA-256 都是 `B99D71B4…A525CC67`（138220 B）；
  开跑前复制运行时 0 进程，在跑的 5 个都是真机客户端）：
  **452 tests / 439 pass / 0 fail / 13 skipped / 0 todo / duration_ms 212015.1217**。
- 包（**分支上的，仅供核对**；合并代理会从合并后 HEAD 重打）：
  **101304 B** / SHA-256 `BE270045E6197B037AE0466356DA368952B09E21AFDBDD6AB8106A62377E568D`，
  连跑两次同哈希，`node verify-package.mjs` = `ok: true / errors: []`；
  六个条目与 `git cat-file blob HEAD:` 逐字节相同：manifest 783 B、panel.css 12037 B、
  worker.js 38428 B、lists-bundle.js 106698 B、isolated.js 68711 B、capability-main.js 53889 B。
- 生成物幂等：**本轮改动后三个脚本起初只各跑了一次**，幂等另行补证 ——
  `build-isolated.mjs` / `build-worker.mjs` / `build-main.mjs` 各连跑两次，
  两次的 `git hash-object --path=` 同值且等于 `HEAD:`：
  `capability-main.js` `40413ba6` / `40413ba6`、`lists-bundle.js` `064510d1` / `064510d1`、
  `worker.js` `886c594f` / `886c594f`；手写源 `isolated.js` 未被脚本改动（`66fe91ea`，工作树无改动）。

## 9. 返工二：接口给了 `singername`，是我们在 `missing` 分支里丢掉的

> 本节是对 §7.2 那条现场的**真因**修复。§8.2 的数字是上一轮的，已被本节取代。

### 9.1 真因（真机只读证据）

同一条请求、同一首歌（`C552DCBA6A86819A54A7C2D9E4046E3D`）的原始响应：

- `status 200` / `body.status 1` / `data.length 1`；
- **`singername = "成立措、勒毛索南卓玛"`**，`info.image = ""`（空串）；
- 插件发的 URL 正确（`?hash=…`、32 位、每次 1 条），桥的应答却是 `{ ok:true, hash:C552DCBA…, kind:"missing" }` —— **没有 `author`**。

`cover-store.mjs` 的两处 `missing` 只回 `{ kind: 'missing' }`，而 `cover` 分支才带
`author: coverName(row.singername, 200)`。`capability-main.js` / `lists-bundle.js` 只是原样转发，
所以下游 `isolated-lists.mjs` 的 `answer.author` 恒为 `undefined`：负缓存写成 `{url:null}`（无 `singer`），
又被 §8 的「中毒」规则判成要重问 —— 每轮都白问一次，播放条始终是宿主的兜底串。

### 9.2 改法（改在最上游的一处，下游全是转发）

`cover-store.mjs` 的 `coverAnswer` 里加了两个局部规则：

```js
const singerOf = row => coverName(row.singername, 200);
const withSinger = (result, row) => {
  const author = singerOf(row);
  return author === null ? result : { ...result, author };
};
```

三个出口都走它：`image` 明确为空 → `withSinger({ kind: 'missing' }, row)`；
地址不可用（protocol-relative / `file:` / 超长）→ 同样 `withSinger`；
拿到可用地址 → `withSinger({ kind: 'cover', url, album }, row)`。

- 封面与歌手是**同一条记录里的两件事**，各判各的：有封面没歌手、有歌手没封面，都把自己那半带出去。
- `singername` 缺失 / 空白 / 非字符串 / 超 200 字 → **整个 `author` 键不出现**（不是 `null`，不是空串）。
- `capability-main.js` 与 `lists-bundle.js` 一行没手改，只重跑 `build-main.mjs` / `build-isolated.mjs` /
  `build-worker.mjs` 把 `cover-store.mjs` 重新装配进去（三份都读了它）。
- 负缓存写入路径本来就认歌手（`coverShape` 的 `{at,singer,url}` 形状、`url` 可为 `null`），
  这次只是第一次真的有值可写。

### 9.3 用例与红→绿原文

新增五条、改一条既有断言。

红（把实现退回 `ff24500` 后跑 `node --test test/cover-store.test.mjs test/playback-metadata.test.mjs test/isolated-panel.test.mjs`）：

```
✖ a returned info.image is filled to 480 and keeps the artist (1.2838ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
  + actual - expected
  +   author: null,
    actual: { kind: 'cover', url: 'http://imge.kugou.com/stdmusic/480/20250125/20250125121812555268.jpg', author: null, album: null },
    expected: { kind: 'cover', url: 'http://imge.kugou.com/stdmusic/480/20250125/20250125121812555268.jpg', album: null },
✖ an empty image still carries the singername that came back with it (0.3655ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
  + actual - expected
  -   author: '成立措、勒毛索南卓玛',
    actual: { kind: 'missing' },
    expected: { kind: 'missing', author: '成立措、勒毛索南卓玛' },
✖ an empty image still brings the singername home, and it survives into the next play (6.1201ms)
  AssertionError [ERR_ASSERTION]: 没有封面也要把歌手交给宿主 —— 播放条只认这个第 4 参
  + actual - expected
  -     author: '成立措、勒毛索南卓玛',
    actual: [ { source: 'online', id: 'Z', hash: 'Z', name: 'Z' } ],
    expected: [ { source: 'online', id: 'Z', hash: 'Z', name: 'Z', author: '成立措、勒毛索南卓玛' } ],
✖ an old negative entry without a singer is still retried once (no cache clearing needed) (7.1886ms)
  AssertionError [ERR_ASSERTION]: 这一次拿到的歌手立刻可用
  + actual - expected
  -     author: '刘嘉亮',
    actual: [ { source: 'online', id: 'Z', hash: 'Z', name: 'Z' } ],
    expected: [ { source: 'online', id: 'Z', hash: 'Z', name: 'Z', author: '刘嘉亮' } ],
✖ 封面应答在 image 为空时也要带上 singername (1.6532ms)
  AssertionError [ERR_ASSERTION]: 同一条记录里的歌手要一起带回来
  + actual - expected
  + undefined
  - '成立措、勒毛索南卓玛'
    actual: undefined,
    expected: '成立措、勒毛索南卓玛',
✖ 封面应答没有 singername 时，author 这个键整个不出现 (3.8251ms)
ℹ tests 121
ℹ pass 115
ℹ fail 6
```

六条红覆盖整条链：规则层（`missing` 带不带 `author`、`cover` 有没有 `author: null`）、
桥的应答（`author === '成立措、勒毛索南卓玛'`）、负缓存（`singer` 落不落得进去）、
下一次播放的第 4 参（带不带），以及「没有歌手时键整个不出现」。最后一条在红态下是
`true !== false`（键存在）—— 输出里被截断，只留标题。

绿（实现后同样三条文件 + 桥的 `cover-capability.test.mjs`）：

```
ℹ tests 126
ℹ pass 126
ℹ fail 0
```

改动的既有断言（**契约变更，是收紧不是放宽**）：`a returned info.image is filled to 480 and keeps the artist`
里的 `{ kind:'cover', url, author: null, album: null }` 改成 `{ kind:'cover', url, album: null }`，
并补一句 `assert.equal(Object.hasOwn(bare, 'author'), false)`。
理由是「没有歌手」必须表现为**键不出现**：`author: null` 会被下游一路传成「有值但为空」，
而宿主播放条对空值同样回落兜底串。这个收紧正是 §9.1 那条缺陷的形状。

### 9.4 数字

- `npm run test`：**393 tests / 393 pass / 0 fail / 0 skipped**（上一轮 388，本轮 +5）。
- `npm run test:all`（前台，`timeoutMs` 600000；跑前把本工作树 `test/mv3-electron.cjs` 覆盖到
  复制运行时的 `resources/app/index.cjs`，两侧都是 `138220 B / B99D71B497E1B16AE0AD47A85E2F1B87F6A65999142EC6DC4939C2D3A525CC67`；
  开跑前查过进程表：没有别人在跑 `--test`，复制运行时 0 进程，5 个 `MoeKoe Music.exe` 全部来自 `E:\酷狗音乐概念版\` 即真机客户端，未触碰）：
  **457 tests / 444 pass / 0 fail / 13 skipped / 0 todo / duration_ms 193557.0118**。
- 包（**分支上的，仅供核对**；合并代理会从合并后 HEAD 重打）：
  **102489 B** / SHA-256 `8D2955F14D868954FCB2A4A9B9AD8375D790AF2CD9379902769725B977049DE1`，
  连跑两次同哈希，`node verify-package.mjs <zip>` = `ok: true / errors: []`；
  六个条目与 `git cat-file blob HEAD:` 逐字节相同：
  manifest.json 783 B / `9e6894a0`、panel.css 12037 B / `dbc51102`、worker.js 39389 B / `f24b80fa`、
  lists-bundle.js 107659 B / `11355feb`、isolated.js 68711 B / `66fe91ea`、
  capability-main.js 54850 B / `edfe6a7e`。
- 生成物幂等：`build-isolated.mjs`、`build-worker.mjs`、`build-main.mjs` **各连跑两次**，
  两次的 `git hash-object --path=` 同值且等于 `HEAD:`：
  `capability-main.js` `edfe6a7e` / `edfe6a7e`、`lists-bundle.js` `11355feb` / `11355feb`、
  `worker.js` `f24b80fa` / `f24b80fa`；手写源 `isolated.js` `66fe91ea`，工作树无改动。
- 取红原文时把实现退回 `ff24500` 取证，之后 `git checkout HEAD --` 还原并重跑三个构建脚本，
  再核一次哈希仍与 `HEAD:` 相同（上表即还原后的值）。


## 10. 终包真机复验：三个样本全对（2026-11-18 18:29，102489 B）

§9 的构建与打包数字由实现方给出；本节只记**装机与真机复验**，不动前面任何一节。

### 10.1 被测包与装机

- 包：`C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`，
  **102489 B / SHA-256 `8D2955F14D868954FCB2A4A9B9AD8375D790AF2CD9379902769725B977049DE1`**，
  六个条目字节 54850 / 68711 / 107659 / 783 / 12037 / 39389（capability-main / isolated / lists-bundle / manifest / panel.css / worker）。
- 落盘到 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\` 后逐文件 `ReadAllBytes` + `SequenceEqual`：
  `ALL_EQUAL=True`；装前六文件（100562 B 包）备份到 `C:\Users\USER\.codex\scratch\moekoe-final2-backup\`
  （`plugin-dir\` 6 + `extension-storage\` 7 + `config\config.json` = **14 文件**，
  清单 `MANIFEST-backup-sha256.txt` 自身 `28B710FB378F164594881DCA217B98D4215CEB6314D15C2566B00FA944C568E3`）。
- 退出与重启：对主窗口 hwnd `3414342` / pid `49404` 发一次 `Ctrl+Q`（`sendKeys ^q`）→ 3 s 内
  `MoeKoe Music.exe` **0 个进程**、9333 拒连；日志 18:27:47.223–226 四条
  `卸载插件: 多播放列表` / `累计听歌时长` / `Smart Artist Search` / `插件 IPC 处理程序已注销`。
  `Start-Process ... --remote-debugging-port=9333` 重启 → 6 个进程，日志
  **18:29:02.169 `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`**；
  page target `BC9914C59E1EBD6F1933EDA3FFB20BB3`、service_worker `A0D6B177EE1692BC0D1AAC1D1BFB465C`。

### 10.2 装前状态（只读 dump）

`lists` 58528 B / 规范哈希 `FBAA78FF7D81B02AA4EB8E8CC46BC547BD6D11D407F11746C75B9BE4471360F4`、
五列表 `[409,30,16,1,1]`、`browsing 0`、`current 2`；
`covers` **340** 条（`url:null` 2 条），其中
`covers["C552DCBA6A86819A54A7C2D9E4046E3D"] = { at: 1794989689175, url: null }`
——键只有 `["at","url"]`，**没有 `singer`**（就是 §6 记的那种旧版「中毒」负缓存）。
宿主队列 37 行，当前曲 `独家记忆`。

### 10.3 三个样本

三个样本都在同一条 CDP 连接里，只用宿主 UI 与面板按钮；行/项点击前都用 `elementFromPoint` 命中自检。

| 样本 | 操作 | 播放条原文 | `.player-artist` 元素 | `current_song.author` | 该窗口 `/privilege/lite` |
|---|---|---|---|---|---|
| 1 主样本 | 歌单页右键「金山之家」→ 子菜单「列表 5」→ 面板切到列表 5 → 点该行 | `成立措、勒毛索南卓玛 - 金山之家 标准 成立措、勒毛索南卓玛 词 32%` | `成立措、勒毛索南卓玛` | `成立措、勒毛索南卓玛` | **2 行**：`18:32:21.346 [OK] /privilege/lite?hash=C552DCBA6A86819A54A7C2D9E4046E3D` + `18:32:21.429 [OK] /privilege/lite`（无 query，宿主自己播放用的 payload 形） |
| 2 复播 | 面板再点同一行 | 同上 | `成立措、勒毛索南卓玛` | `成立措、勒毛索南卓玛` | **0 行** |
| 3 对照 | 面板（列表 5）点「华旦 - 富饶之地」 | `华旦 - 富饶之地 高品 华旦 词 32%` | `华旦` | `华旦` | 3 行，**其中带 `C552DCBA…` 的 0 行**（都是宿主自身的无 query 形） |

开播判定：三样本都是 `progress` 从 `0` 重新推进（样本 1 在 dt=1057 ms 读到 `0.192697`，
样本 2 `6.009017`，样本 3 `0.219032`），且 `current_song.hash` 与所点行一致。

样本 1 的封面请求次数与票面「应为 1 条」相符：**query 形 1 行**（插件取图）+ 宿主自己 1 行无 query。
宿主自身那条 `/privilege/lite` 是它播放时走的 payload 形（第 11 轮坑⑪：payload 形对假 hash 也回 OK），
不计入插件的取图次数。

### 10.4 缓存条目（关键）

| 时刻 | 条目原文 | 键 |
|---|---|---|
| 装前（§10.2） | `{ at: 1794989689175, url: null }` | `at, url` |
| 样本 1 之后 | `{ at: 1794997941349, singer: "成立措、勒毛索南卓玛", url: null }` | `at, singer, url` |
| 样本 2 之后 | 同上（未再改写，`at` 不变） | 同上 |

这正是 `lists-bundle.js` 里 `poisoned` 分支的行为：`{url:null}` 且无 `singer` 的旧条目按**未命中**处理，
用同样 600 ms 预算再问一次；取到 `singername` 后写回**带 singer 的负缓存**。
复播因此一次请求都不发（样本 2 = 0 行），歌手仍从缓存里的 `singer` 带出去。

### 10.5 判定

**通过**（三个样本全对，没有任何一处回落到 `MoeJue`）：

- 样本 1：歌手 `成立措、勒毛索南卓玛`（正是 `/privilege/lite` 的 `singername`，§8 的只读取证）。
- 样本 2：复播歌手不变，且 `/privilege/lite` **0 行**（负缓存里已有 singer）。
- 样本 3：队列内歌曲行为没坏，歌手 `华旦`。

### 10.6 观测限制

- `/privilege/lite` 由宿主**主进程**发出，渲染进程的 CDP `Network.requestWillBeSent` 抓不到，
  计数只能读 `%APPDATA%\moekoemusic\logs\main.log` 的行；区分「插件的 query 形」与「宿主自己的无 query 形」靠 URL 里有没有 `?hash=`。
- 切歌瞬间 `localStorage['current_song']` 会短暂停留在上一首（样本 1 dt=527 ms 仍是 `独家记忆`，
  而播放条已经是新歌），所以判据取「`progress`>0 且 `current_song.hash` 等于所点行」的那一刻，不取第一帧。
- `covers` 由 340 → **341**：本次对 `C552DCBA…` 是**就地重写**（键数不变），多出来的那一条来自宿主自己的播放路径，与封面代码无关。
- 样本 3 的 3 行 `/privilege/lite` 全是没有 `?hash=` 的宿主形；本机无法把「宿主播放时的那次请求」按 hash 归因（日志行不带 hash）。

### 10.7 状态变化与清理

- 列表 5 由 1 首变 2 首（样本 1 加入「金山之家」），三个样本跑完用面板「移除」按钮清回 1 首
  （点前 `elementFromPoint(1484,717)` 命中 `BUTTON` 自身，命中后才点）。
- 清理后：五列表 `[409,30,16,1,1]`、`browsing 0`、`records` 五项与装前**逐项相同**
  （`痴心绝对` / `爱的供养` / `爱的华尔兹` / `null` / `华旦 - 富饶之地`）、字节 **58528**（与装前同）。
- `lists` 规范哈希 `FBAA78FF…` → `AC03D3A0C1D7CC736BEAC15B720C4D1AD6E3D87C7454BAA306C2E3A4EBA65E86`：
  唯一的差异是 `current` **2 → 4**（最后一次播放来自列表 5，插件把「当前列表指针」挪过去了）。
  这是 UI 指针不是内容；字节数不变、条目与记录都没变。
- 宿主队列 37 行前后不变（未 `setQueue`、未点「播放全部」、未直写 `localStorage`）。

### 10.8 证据

| 文件 | 字节 | SHA-256 |
|---|---|---|
| `51b-pre.json`（装前 dump） | 1465 | `AE01119DC302D43D673820BC79F846539A69D36634563B9F303C3E8A3A707F97` |
| `51c-three-samples.json`（三样本完整 dump） | 11121 | `5BFEFE25A13205F81F2866667777AA0C21A6D4E4FFC3D725D2C0CF23A519991F` |
| `51c-cleanup.json`（清理） | 1289 | `C6637C0F1AB8B3E3060575982237D8A4AE27A4E653211F48B1A8C65AEBA32768` |
| `51c-final-lists.json`（清理后 lists 摘要） | 424 | `D1AEBA62A2E60BA64ABA51BC3800B3C0A3B1058CD0907BDACC5D38504CCCF624` |
| `51c-s1-artist.png` | 283943 | `12A8415E79DA99D8F67E1CC88EA6810928FFD2113136C8F2ADD33FDFE382236F` |
| `51c-s2-replay.png` | 290341 | `099487E8EC14A1B63F18145CC101B4722F3D4FEBD24FDF4C12A88BE891C85FC1` |
| `51c-s3-queue-song.png` | 297410 | `121D00FC8154155B46E6055926B42DF53FDA5775ED9C1999C403AC0C09F7B017` |

全部在 `C:\Users\USER\.codex\scratch\moekoe-7y-artist\`（截图目录同目录之外的
`C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\`；上表字节数与哈希按该路径实测）。

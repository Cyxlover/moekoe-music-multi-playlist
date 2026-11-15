# 票 #5 验证记录：本地与云盘歌曲的队列播放和恢复

- 分支：`implement/ticket-5`，基线 `integration/multi-playlist` @ `ea0e1ab`
- 宿主：MoeKoe Music 1.7.2（`index-8oha73DT.js`，853914 B，固定指纹
  `5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee`）
- 隔离运行环境：复制运行时 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe`
- 本票不加本地/云盘的右键菜单或专用添加入口（`docs/adr/0004-online-only-add-menu.md`）；只做已在队列里的两类的
  来源识别、记录、点播、恢复、失败处理。

## 结论分级与证据标记

每条结论都按下表分级；凡涉及"真实文件系统"或"真实云盘账号"的，一律标为能力缺口，见第 6 节。

| 标记 | 含义 |
| --- | --- |
| 源码确认 | 在抽取出的 1.7.2 前端产物里按字符偏移读到实现，检索字符串与偏移见第 1 节 |
| 真实组件 | 测试里跑的是本仓真实模块（`adapter.mjs`、`isolated-lists.mjs`、`worker.js`、`isolated.js`、真能力层）与真实宿主前端 |
| 合成载荷 | 输入数据由夹具合成（合成队列行、合成 File、合成句柄、合成云盘接口应答） |
| 待验证 | 授权范围内拿不到证据，已移交 #7 |

**所有"真实组件"结论都不能推断真实用户环境通过**：合成载荷只证明代码路径与可观察反应，不证明真实
文件系统授权、真实云盘鉴权、真实账号下的实际播放。

## 1. 三类来源的源码核对

检索方法：把 `app.asar` 里的前端产物抽到
`C:\Users\USER\.codex\scratch\moekoe-ticket-4-asar\dist\dist__assets__index-8oha73DT.js`（源码确认），
用 `indexOf` 全量定位检索字符串，再按偏移读上下文。**没有按猜测调用任何宿主 API。**

### 1.1 队列行怎么决定"这一条属于哪一类"（源码确认，偏移 385400–386400）

队列组件里的判定与分派：

```js
c=e=>!!e?.isLocal||String(e?.hash||``).startsWith(`local_`)   // 起于 385758
// 点击行：
e.isCloud ? emit('addCloudMusicToQueue', e.hash, e.name, e.author, e.timeLength, e.img)
: c(e)   ? emit('addLocalMusicToQueue', { ...e, isLocal: true })
:          emit('addSongToQueue', e.hash, e.name, e.img, e.author)
```

判断：**来源只由队列行自己的 `isLocal` / `isCloud` 标记决定**，其次是 `hash` 前缀 `local_`；不按歌名、不按
列表位置。全量检索里 `localPath` 命中 0 次、`filePath` 只出现在下载/文件页（642254、642274、669951、670006），
**队列行没有任何"文件路径"字段**。

各字段在队列行上的实测形状（`seedMixedQueue` 之后由 `__listsProbe.queue()` 读回，真实宿主的 `rawQueue()`）：

| 来源 | 队列行字段（除 id/name/author/timeLength/img 外） |
| --- | --- |
| 在线 | `hash`（无 isLocal/isCloud） |
| 本地 | `hash`、`isLocal: true`、`file`（播放期间）、`handle`（若由真实入口加入） |
| 云盘 | `hash`、`isCloud: true`、`url`（临时音频地址，宿主自己写的） |

`kv_id` 在全量检索里只有 1 处（偏移 750686）。`fileid` 共 14 处，偏移为
581787、581805、581839、701022、701044、702815、702888、703675、703729、750665、750675、754720、754915、754940；
其中唯一带赋值的云盘列表映射是 **750473–750854**（闭区间；等价写法 `slice(750473, 750855)`）的整段表达式：
`he` 起于 750473，`e.map` 起于 750479，表达式**全长 382 字符**，末端 `}})` **起于** 750852、**止于** 750854
（750855 起是 `,ge=()`）。`fileid` 赋值在 750665，`kv_id` 兜底在 750686。
原文逐字如下（反引号模板字符串，按 depth 0 且不在反引号内的逗号切分，**共 11 个字段**）：
`hash`、`OriSongName`、`name`、`author`、`album`、`timelen`、`qualityInfo`、`fileid`、`filesize`、`bitrate`、`cover`。

```js
he=e=>e.map(e=>{let t=me(e.bitrate||0);return{hash:e.hash||``,OriSongName:e.filename||``,name:e.name,
author:e.author_name||`云盘音乐`,album:e.album_name||`云盘音乐`,timelen:e.timelen||0,qualityInfo:t,
fileid:e?.fileid||e?.kv_id||0,filesize:_e(e.size)||0,bitrate:e.bitrate||0,
cover:e?.album_info?.sizable_cover?.replace(`{size}`,480)||e?.authors?.[0]?.sizable_avatar?.replace(`{size}`,480)}})
```

（注意：该片段整段用反引号模板字符串书写，不是单引号；`album` 与 `cover` 两个字段此前漏记，此处已补齐。
**比对方式**：脚本按 ASAR 头部（`pickleSize=835592`、`headerJsonSize=835583`、数据区起于 835600）直接只读取
`dist/assets/index-8oha73DT.js` 字节——先以 SHA-256 `5a10f849…d3ee` 自证取到的确是那个文件——再取
`slice(750473, 750855)`，与本段代码块「去掉所有空白字符后」逐字相等（两侧均为 381 字符，比对结果 `true`）。）
另外三处 `fileid` 用途不同：581787–581839 与
701022–703729 是云盘页/播放态的读取与筛选，754720–754940 是删除流程里按 `fileid` 组批
（`a.value[t].fileid ? e.push(a.value[t].fileid) : n.push(a.value[t].name)`）。
751433 处**不是** fileid 映射，而是云盘页的播放调用：`O.playerControl.addCloudMusicToQueue(e,t,n,r,i)`。

**结论：队列里的云盘条目没有 fileid/kv_id，身份只能是 `hash`。** 这也是本票把云盘身份从
`fileid || kv_id || hash` 改成 `hash || fileid || kv_id` 的依据。

#### §1.1 偏移自证表

本表由只读脚本对着 `app.asar` 原始字节逐条实测（脚本在 `%TEMP%`，不入库）：解 ASAR 头部 →
取 `dist/assets/index-8oha73DT.js`（先以 SHA-256 `5a10f849…d3ee` 自证）→ 用 `indexOf` / `slice`
逐条核对下表每个数字。以后改这段结论前先重跑这张表，不要再靠肉眼数。

| 声明 | 文档值 | 实测值 | 结论 |
| --- | --- | --- | --- |
| `he` 起点 | 750473 | 750473 | 一致 |
| `e.map` 起点 | 750477 → **750479**（本轮修正） | 750479 | 一致（`slice(750473,750490)` = `he=e=>e.map(e=>{l`：750476 是参数 `e`，750477 是 `=>` 的第一个字符） |
| `fileid` 赋值 | 750665 | 750665 | 一致 |
| `kv_id` 兜底 | 750686 | 750686 | 一致 |
| 表达式区间 / 全长 | 750473–750854 / 382 | 750473–750854 / 382 | 一致 |
| `}})` 起 / 止 | 750852 / 750854 | 750852 / 750854 | 一致 |
| 750855 起 6 字符 | `,ge=()` | `,ge=()` | 一致 |
| 751433 是云盘播放调用 | `addCloudMusicToQueue(e,t,n,r,i)` | 751433 起为 `addCloudMusicToQueue(e,t,n,r,i)` | 一致 |
| 队列行来源判定起点 | 385400–386400 内（原文未标具体偏移，本轮补 385758） | 385758 | 一致（该句为 `c=e=>!!e?.isLocal||String(e?.hash||``).startsWith(`local_`)`，用反引号而非单引号，本轮已按原文改写引用） |
| `fileid` 总数 | 14 | 14 | 一致 |
| `fileid` 偏移序列 | 581787、581805、581839、701022、701044、702815、702888、703675、703729、750665、750675、754720、754915、754940 | 同上，逐项相等 | 一致 |
| `kv_id` 总数 / 唯一偏移 | 1 / 750686 | 1 / 750686 | 一致 |

本轮据表改正的只有两处：`e.map` 起点 750477 → **750479**；§1.1 开头引用的来源判定句由单引号写法改为
原文的反引号写法并补上起始偏移 385758。其余数字与实测一致。

### 1.2 本地歌曲：身份与真实播放路径（源码确认）

- 身份函数（偏移 521283）：`KO = e => e.hash ? e.hash : e.file ? 'local_' + e.name + '_' + e.file.size + '_' + e.file.lastModified : ''`
  —— 有 `hash` 就用 `hash`；`local_…` 只是没有 hash 时的兜底。
- 播放组合式 `ak` 的 `addLocalMusicToQueue`（偏移 523184–525240）：

```js
addLocalMusicToQueue: async (i, a = !0) => {
  let o = n.value.hash, s = KO(i);
  if (!s) return { error: !0 };
  let e = qO(i.file), c = await rk(i, s);       // ← 关键：文件是"解析"出来的，不一定要传
  if (!c) return { error: !0 };
  await tk(s, i);                                // ← 把句柄写回宿主自己的 IndexedDB
  n.value.hash = s;
  let d = URL.createObjectURL(c); n.value.url = d;
  let f = { id, hash, name, img, author, timeLength, url: d, isLocal: !0, file: c, handle: i.handle };
  a && localStorage.setItem('player_progress', 0);   // ← 从头开始的宿主依据
  ...
}
```

- 解析链 `rk`（同段）：

```js
rk = async (e, t, n = !0) => {
  let r = mn(e.file); if (qO(r)) return r;                 // 1) 活 File
  let i = await nk(e.handle, n); if (i) return i;          // 2) 活句柄
  try { return await nk((await $O('localSong:' + t))?.handle, n) }   // 3) 宿主 IDB 记录
  catch (e) { console.error('[SongQueue] 读取本地歌曲句柄失败:', e); return null }
}
nk = async (e, t = !0) => {
  let n = mn(e);
  return !n || typeof n.getFile != 'function'
    || (typeof n.queryPermission == 'function'
        && await n.queryPermission({ mode: 'read' }) !== 'granted'
        && (!t || await n.requestPermission({ mode: 'read' }) !== 'granted')) ? null : n.getFile()
}
```

- 句柄持久化 `tk`：`if (e && n && typeof n.getFile == 'function') await ek({ id: 'localSong:' + e, hash: e, handle: n, name: t.name, timestamp: Date.now() })`；
  `$O` 是只读 get，库名 `LocalMusicDB`、对象仓 `folderHandles`（keyPath `id`）。

**判断（源码确认）**：本地恢复**不需要插件持有 `File`**。只要 `hash` 稳定，并且宿主自己的
`LocalMusicDB.folderHandles` 里有 `localSong:<hash>` 的句柄且读权限为 granted，
`addLocalMusicToQueue({ isLocal: true, hash, name })` 就能自己解析出文件并播放。这正是"重启后恢复"
在本客户端上的原生路径，也是本票**不序列化任何 File/句柄/临时 URL** 的根据。

**判断（源码确认，破坏性失败路径）**：`rk` 返回 null 时 `addLocalMusicToQueue` 返回 `{ error: true }`，
而 `PlayerControl` 的外层包装（偏移 553719 / 555766）在调用它之前已经 `F.pause()`、`le.value = !1`，
失败后还会把曲名改成「获取本地音乐失败」「3-miao-hou-zi-dong-qie-huan-xia-yi-shou」，并在 3 秒后自动切下一首：

```js
addLocalMusicToQueue: async e => {
  Pt(), console.log('[PlayerControl] 外部调用addLocalMusicToQueue:', e.name), F.pause(), le.value = !1;
  let t = await mt(e);
  return t && t.song ? (await on(t.song), { song: t.song }) : (console.error('[PlayerControl] 播放本地音乐失败'), { error: !0 })
}
```

所以插件必须在**发宿主调用之前**预检，否则一次"文件已不在"就会打断当前播放并改掉曲名（验收 5/7）。

- 本地页入口（偏移 771171）：`Ne = async e => { ... t.playerControl && await t.playerControl.addLocalMusicToQueue(e) }`
  —— 本地页传的是扫描对象，含 `file`/`handle`；这就是"首次接入由真实来源对象完成"的那条路。

### 1.3 云盘歌曲：真实解析路径（源码确认，偏移 417739–418900）

```js
addCloudMusicToQueue: async (i, a, o, s, c, l = !0) => {
  ... let d = await Hx('/user/cloud/url', { hash: i }); if (d.status !== 1) ...
  if (d.data && d.data.url) n.value.url = d.data.url;
  let f = { id, hash: i, name: a, author: o, img: c, timeLength: s || 0, url: d.data.url, isCloud: !0 };
  ... return { song: f }
}
```

**判断（源码确认）**：云盘只按 `hash` 打 `/user/cloud/url`，与在线的 `/song/url` 是不同端点；
云盘条目必须走这条路径，不能用在线解析代替（否则就是"共用 hash 误播在线版本"）。

### 1.4 在线歌曲：真实解析路径与宿主自带的 stale 守卫（源码确认，偏移 413600–415300）

```js
addSongToQueue: async (a, o, s, c, l = !0, u = '', d = []) => {
  let f = ++i, p = () => f !== i;
  ... await Hx('/privilege/lite', { hash: a }) → 候选音质 → await Hx('/song/url', { hash, quality, ppage_id: '356753938' })
  if (p()) return { stale: !0 };
}
```

**判断（源码确认）**：宿主自己只给**在线**分支加了自增序号 `stale` 守卫；**云盘与本地两个分支没有**。
所以"旧账号的云盘解析结果不许落到新账号"必须由插件自己判定（见 2.2）。

### 1.5 宿主队列的持久化形状（源码确认，偏移 367300）

`MusicQueue = defineStore('MusicQueue', { state: () => ({ queue: [] }), actions: {...}, persist: { enabled: true, strategies: [{ key: 'MusicQueue', storage: localStorage, paths: ['queue'] }] } })`
—— 宿主把队列 JSON 落到 `localStorage['MusicQueue']`，本地条目的 `file`/`handle` 因此无法还原（宿主的本地恢复
也只能靠 1.2 的 IndexedDB 记录），而云盘条目的临时 `url` 反而会被一起写进去。
**这是宿主行为，插件不模仿**：插件持久化里只有 `{source, id, hash, name}`。

## 2. 设计决定

### 2.1 本地恢复：不序列化 File，靠宿主自己的身份键

- 持久化条目只有 `{source:'local', id:<hash>, hash, name}`；`hostSong()` 还原成 `{ isLocal: true, hash, name }`，
  **不带 cacheKey、不带 fileid、不带 handle、不带 url**（`test/local-cloud-sources.test.mjs` 的
  `the persisted description round-trips through the host object and carries nothing else` 用键集合
  `['hash','isLocal','name']` / `['hash','isCloud','name']` / `['hash','name']` 钉住）。
- 点播前先预检（`adapter.mjs` 的 `localSourceFact` + `localPlayGuard`，跑在 MAIN 能力层）：
  - 队列里同一 hash 的活条目带 `file` → `{state:'file'}`，直接把活对象交给宿主；
  - 活条目带 `handle` → 用 `permissionOf()` 查 `queryPermission({mode:'read'})`；不是 granted 就再读一次
    `localSong:<hash>` 记录，记录里的句柄不同则改用它；
  - 都没有 → `{state:'none'}`。
- 预检不过就**一个宿主调用都不发**，返回 `{ok:false, kind:'no-record'|'no-permission', error:<原因>}`，
  于是宿主的破坏性失败路径根本不启动（不 pause、不改曲名、不自动切歌、不删条目）。
- `openLocalDb()` 先查 `indexedDB.databases()`，宿主没有这个库就直接返回 null，**不替宿主建空库**。

### 2.2 云盘代次绑定：两边都绑

1. **能力层**（`capability-bridge.txt` 的 `play`）：调用前取 `host.account()`，调用后重新取，用
   `isSameAccount(before, after)`（比较 `id` 与 `generation`）判定；不同就返回
   `{ok:false, kind:'stale-account', error:'账号已切换：这次云盘解析结果作废，未记录也未开播'}`，
   并且不把这一条当成播放成功。
2. **会话层**（`adapter.mjs` + `isolated-lists.mjs`）：`beginPlay` 把 `{account, generation, epoch, item}` 存进播放意图；
   `commitPlay(token, lease)` 三重校验（租约、账号、代次、epoch）后才落记录；`commitPlayEffect` **先 `attach()`
   取一次快照**，账号若在播放途中换了，代次前进、旧令牌立即失效，一个字段都不写。

### 2.3 记录跟身份不跟索引，且只在真的开播后提交

`choose`/`resume` 只 `beginPlay` 返回令牌，宿主真的开播后由 `isolated.js` 调 `commitPlayEffect` 落记录；
播放失败、账号过期、用户取消都不会写记录（验收 5/7/12）。

## 3. 十条验收 → 测试 → 结果

全份入口 `npm run test:all`（`--test-concurrency=1`，13 个显式文件名，含真实 Electron 场景）实测：
**tests 200 / pass 187 / fail 0 / skipped 13**。耗时是**本次观测值，每轮抖动**（同一份代码三次跑分别为
173570.7 / 163457.1 / 167801.2 ms），判据是项数与 pass/fail，不是耗时数字。上一票基线 172 项（159 pass / 13 skip），
本票**新增 28 项**：16 项 `test/local-cloud-sources.test.mjs`、3 项 `test/isolated-panel.test.mjs`、
7 项 `test/isolated-lists.test.mjs`、2 项真实 Electron 场景（`lists-sources`、`lists-cloud-account`）。
13 项 skip 全是 `retiredPending`（已取消的待播仲裁套件）与本票无关。
生成物同步：重跑 `build-main.mjs` / `build-isolated.mjs` / `build-worker.mjs` 后 `git status` 无变化。

| # | 验收要求 | 测试（可执行证据） | 结果 |
| --- | --- | --- | --- |
| 1 | 本地/云盘通过已确认的首次接入与原生播放操作同步到当前列表；不新增两类页面的右键菜单或专用入口 | `isolated-lists`：`a mixed host queue keeps each song own source and stores nothing but its identity`；Electron `lists-sources`（真实宿主队列 + 真能力层）；菜单仍只在 `menu-lists.mjs` 的在线项，未新增本地/云盘入口 | 通过（真实组件 + 合成队列行） |
| 2 | 从完整队列与可靠来源对象识别，不靠歌名/虚拟行；同名不同 hash 可区分；同 hash 跨来源冲突明确选择，不改 hash | `local-cloud-sources`：`a local queue entry is identified by its host hash, never by its file or its temporary url`、`two local songs with the same name but different hashes stay two different entries`、`the same hash from two sources stays two distinguishable descriptions`、`a cloud entry is identified by its hash because queue cloud objects carry no fileid`、`a song without any stable identity is refused instead of guessed`；`append-rules` 的 conflict/duplicate 三态 | 通过（真实组件 + 合成载荷） |
| 3 | 本地指定条目点播、身份记录、**从歌曲开头恢复**、正确本地路径、不误播在线版本 | Electron `lists-sources`：本地条目 `ok:true`、当前曲 `{hash:'local_FIXTURE', source:'local'}`、`media-started-playing` 一次、真实媒体 `time < 0.6s` 且 `duration 1.2s`（宿主 `player_progress=0` 的可见后果）；面板 `a local entry is played through the local source, never through the online one` | 通过（真实宿主 + 合成 File） |
| 4 | 重启恢复依赖稳定来源与合法文件访问；**不把 File/句柄/临时 URL 序列化**；权限恢复有明确证据 | `local-cloud-sources`：`the persisted description round-trips through the host object and carries nothing else`、`the stored record is read from LocalMusicDB folderHandles with a read-only transaction`、`a live handle without permission falls back to the stored record, and says which state it found`；`isolated-lists`：`the record is a local identity, so the same local song resumes after a reload` | 部分（合成载荷）：代码路径与"零序列化"已证；**真实重启 + 真实权限恢复待 #7** |
| 5 | 本地文件丢失/权限失效：提示原因、保留条目、不删不复制源文件、不破坏原播放 | Electron `lists-sources`：无记录条目 `kind:'no-record'`、起播次数与当前曲/播放状态全不变、队列 4 行原样；权限失效条目 `kind:'no-permission'`、`error` 含「权限」、队列 5 行原样；面板 `a local entry whose file is gone keeps its place and the panel says why it did not play`（真 `ok:false`：`effect.kind='failed'`、`hint` 以「播放失败：」开头、`ui.plays`/`ui.pauses` 为空、条目 `['LOCAL_MISSING','B']` 内容与顺序逐字节不变、**`records` 整段逐字节不变且仍是原来的 `B`**）；`resolving a local source never writes to the host database and never touches the source file`（假存储记下 put/delete/clear/add，实测为空） | 通过（真实组件 + 合成载荷） |
| 6 | 云盘指定条目点播、记录与恢复走真实云盘解析路径，不因共用 hash 误播在线版本 | Electron `lists-sources`：云盘 `A`（队列里同时有在线 `A`）→ 当前曲 `{hash:'A', source:'cloud'}`；云盘 `CLOUD_X` → 当前曲 cloud；`isolated-lists`：`the record is a cloud identity and a cloud entry resumes as the cloud entry` | 通过（真实宿主 + 合成云盘应答） |
| 7 | 云盘条目与异步解析绑定账号代次：旧账号结果不写入、不触发新账号播放；无权限/登录失效/资源不可用要提示并保留条目，不存凭证 | `local-cloud-sources`：`a cloud result is only valid for the account generation that asked for it`；`isolated-lists`：`a cloud play started on one account can never write its record into the next account`（`test/isolated-lists.test.mjs:465` 断言失败提交那一刻 `store.doc().accounts['900000002'] === undefined`——旧账号结果没给新账号建任何东西；随后 open 建出空存档时 `records` 全 `null`、五列表各 0 项，见同文件 471-472 行）；Electron `lists-cloud-account`：`/user/cloud/url` 挂在途时切账号 → `{ok:false, kind:'stale-account'}`、队列不变（该场景的 dump 里**没有**插件存档字段，不能用来证明"未创建存档"） | 部分：不写入已证；**宿主自己那笔在途解析在切账号后仍然开播**（见 6 节缺口），插件无权取消 |
| 8 | 单列表单 hash 来源规则沿用宿主全局模式；当前曲为本地/云盘时追加在线歌曲只加末尾、不切歌、不改模式、整理不损坏来源 | `isolated-lists`：`adding an online song while a local song is current appends at the end and leaves the record alone`（`status:'appended'`、`host.plays` 为空、当前曲与宿主队列长度不变、记录不变、顺序 `['A','local_FIXTURE','X']`）、`reordering a mixed list keeps every source and the record`；Electron `ordinary-append`：`appending an ordinary online entry preserves three source identities and paused state`（真宿主队列前 3 行身份 `online:PROTO_ONLINE_A / local:PROTO_LOCAL_A / cloud:PROTO_CLOUD_A`，追加后为 4 行、账号与暂停态不变、`preparationRequests 0`） | 通过（真实组件 + 真实宿主） |
| 9 | 同一多列表会话边界覆盖保存、播放、恢复与失败；取消菜单不删已有本地/云盘条目 | 本轮全部 `isolated-lists` + `isolated-panel` 用例都跑真 `worker.js` + 真 `isolated.js`/`lists-bundle.js`；`a play that is never committed leaves the previous record in place (simulated failure: nothing calls commit)` 证明"不提交"时条目 2 行仍在、来源 `['online','local']`、记录停在 `A`（**模拟路径，见该用例上方注释**）；真 `ok:false` 由面板用例 `a local entry whose file is gone keeps its place and the panel says why it did not play` 覆盖 | 通过（真实组件） |
| 10 | 真实本地访问、云盘鉴权、三来源开播、重启恢复仅在另获授权环境核验；未验证项保留未完成 | 本文件第 6 节 | 未验证（移交 #7） |

## 4. 红 → 绿记录

1. **`describeSong` 对持久化描述不幂等**（红）：点自己列表里的本地/云盘条目 → `歌曲不在列表中`。
   原因：`selectSong` 用 `describeSong(song)` 归一，而持久化条目是 `{source,id,hash,name}`、没有
   `isLocal`/`isCloud`，被当成在线歌，身份由 `local:LOCAL_A` 变成 `online:LOCAL_A`。
   绿：`describeSong` 开头加"已经是来源描述就直接归一返回"的分支（`adapter.mjs`），重跑三个 build。
2. **记录写在播放之前**（红）：`choose` 里先 `session.note(...)`，播放失败时记录指向一首没播成的歌。
   绿：拆成 `beginPlay`（令牌+意图）与 `commitPlay`（宿主开播后落记录），`isolated.js` 在拿到 play 令牌后才提交。
3. **假宿主契约与真能力层不一致**（红）：`hostStub` 把宿主原始队列对象当快照，真能力层 `summary()` 是
   `queue: host.rawQueue().map(entry => describeSong(entry))`，导致本地/云盘条目被当在线。
   绿：假宿主也走 `describeSong`，与真契约一致。
4. **`commitPlayEffect` 用旧租约提交**（红）：账号在播放途中切换后，新账号存档出现 `records[0] = CLOUD_X`
   （旧结果写进了新账号）。绿：`commitPlayEffect` 先 `await attach()` 取快照，代次前进 → 旧令牌失效 → 一个字段都不写；
   新账号连存档都不再被创建。

### 4.1 因"身份改用宿主 hash"而更新的既有期望（不是为了让测试变绿而改断言）

身份语义是本票的设计决定（见 1.1、2.1）：**队列条目只有 `hash` 是可依赖的稳定键**，`cacheKey` 属于本地音乐页
扫描对象、`fileid`/`kv_id` 属于云盘页列表对象。旧的原型测试用的是"页面对象身份"，所以下列旧期望随决定一起改，
每一处都同时补了能证明新语义的断言：

| 文件:行 | 改动 | 理由 |
| --- | --- | --- |
| `test/append-rules.test.mjs:147` | `cloud:cloud-a` → `cloud:A` | 云盘条目按 hash 取身份 |
| `test/list-session.test.mjs:272-282` | 本地/云盘 id 由页面键改为 `LOCAL_A` / `CLOUD_B`（fixture 仍带 `cacheKey`/`fileid`/`url`，用于证明这些字段不被采信） | 同上；且 fixture 里保留 File/句柄/临时 URL 正是为了证明它们进不了持久化 |
| `test/isolated-lists.test.mjs`（原 `id:'cloud-x'`） | → `id:'X'` | 同上 |
| `test/mv3-session.test.mjs:461-462` | `local:fixture/local-a` → `local:PROTO_LOCAL_A`、`cloud:fixture-cloud-a` → `cloud:PROTO_CLOUD_A` | 夹具那两行同时带 `hash` 与 `cacheKey`/`fileid`；按新语义身份取 `hash`。实测：改前该场景红（`+ local:PROTO_LOCAL_A` vs `- local:fixture/local-a`），改后 Electron 真跑 1456 ms 通过 |

## 5. 变异 / 负向验证（真的会红）

每次都是"改坏一处 → 定向跑相关文件（或 `npm test`）→ 记录真实失败项 → `git checkout --` 还原"，
还原后 `npm test` 与相关文件重跑均为 0 fail。**口径**：下表"红 N 项"除注明外都是**整文件跑**
（`node --test test/isolated-lists.test.mjs test/isolated-panel.test.mjs`，共 34 项），
不是 `--test-name-pattern` 只跑某一两条的组合。

| 变异 | 预期 | 实测 |
| --- | --- | --- |
| M1：把 `localPlayGuard` 的"句柄存在但权限不是 granted"分支改成放行（`{ play: true, kind: 'handle' }`） | 权限失效仍会去调用宿主 | **3 红**：`a local entry with a readable file or a granted handle is allowed, everything else is refused with a reason`、`the stored record is read from LocalMusicDB folderHandles with a read-only transaction`、`resolving a local source never writes to the host database and never touches the source file` |
| M2：让 `beginPlay` 立刻写记录（把 `commitPlay` 的写入搬进 `beginPlay`） | 失败播放会留下记录 | **4 红**：`clicking a song makes its list current and hands back the song to start`、`the record is a local identity, so the same local song resumes after a reload`、`a play that is never committed leaves the previous record in place (simulated failure: nothing calls commit)`、`a cloud play started on one account can never write its record into the next account` |
| M3：把 `commitPlayEffect` 的 `await attach()` 去掉（改前状态） | 旧账号结果写进新账号 | **1 红**：`a cloud play started on one account can never write its record into the next account`（实际观测量：新账号 `records[0] = {source:'cloud', id:'CLOUD_X', …}`） |
| M4a（"失败路径也写记录"，改在 `adapter.mjs` 的 `beginPlay`）：在 `const token = \`play-${++playToken}\`;` 之后插入 `if (item) { doc.records[index] = { ...item }; persist(account.id); }` | 任何"还没开播就落记录"的用例都必须红 | 整文件跑 **34 tests / 29 pass / 5 fail**，五条红项（复核实测同一数字，我重跑确认）：<br>① `clicking a song makes its list current and hands back the song to start`（`test/isolated-lists.test.mjs:131`）→ `AssertionError: 还没开播就落记录等于把没播的歌写进记录`，`actual 'Z'` vs `expected null`；<br>② `the record is a local identity, so the same local song resumes after a reload`（`:394`）→ `actual 'local_FIXTURE'` vs `expected null`；<br>③ `a play that is never committed leaves the previous record in place (simulated failure: nothing calls commit)`（`:440`）→ `AssertionError: 点下去还没播成之前，记录仍停在上一首`，`actual 'local_FIXTURE'` vs `expected 'A'`；<br>④ `a cloud play started on one account can never write its record into the next account`（`:457`）→ `AssertionError: 解析还没回来，记录不写`，`actual 'CLOUD_X'` vs `expected null`；<br>⑤ `a local entry whose file is gone keeps its place and the panel says why it did not play`（`test/isolated-panel.test.mjs:306`）→ `AssertionError: 失败不得写记录`，`actual '[null,{"source":"local","id":"LOCAL_MISSING",…},null,null,null]'` vs `expected '[null,{"source":"online","id":"B",…},null,null,null]'`。<br>还原后 `git hash-object adapter.mjs` = `a064b73d8b8f99355b2df7221d31f0a9d9f31d6c` = `HEAD:` 同一 blob，两文件 34 pass / 0 fail。 |
| M4b（"失败也提交"，改在 `mv3-writable/isolated.js` 的 `command`）：把 `if (view.effect && view.effect.kind === 'play' && result.effect && typeof result.effect.token === 'string')` 放宽成 `if (result.effect && typeof result.effect.token === 'string')` | 只有面板那条真 `ok:false` 用例会红 | 整文件跑 **34 tests / 33 pass / 1 fail**：只红 `a local entry whose file is gone keeps its place and the panel says why it did not play`（`test/isolated-panel.test.mjs:306`）→ `AssertionError: 失败不得写记录`，`actual '[null,{"source":"local","id":"LOCAL_MISSING",…},…]'` vs `expected '[null,{"source":"online","id":"B",…},…]'`。会话层不经过 `isolated.js`，所以对它无影响（这也说明两个变体测的是不同的门）。<br>还原后 `git hash-object mv3-writable/isolated.js` = `06f5d452358510e08800d04a36588a607a244150` = `HEAD:` 同一 blob。 |

负向验收（真实宿主、真实媒体）：

- **本地文件缺失**：`LOCAL_MISSING` → `{ok:false, kind:'no-record'}`，`media-started-playing` 次数不变、
  当前曲与 `playing` 不变、队列 4 行完全一致（`assert.deepEqual`）。
- **本地权限失效**：`LOCAL_DENIED`（句柄在、`queryPermission → 'prompt'`）→ `{ok:false, kind:'no-permission'}`，
  `error` 含「权限」，起播次数不变、当前曲不变、队列 5 行完全一致。
- **旧账号云盘结果**：`kind:'stale-account'`，队列不变，新账号存档未创建。

## 6. 已知限制与移交 #7 的能力缺口

1. **真实本地文件系统访问未验证**（待验证 → #7）。本票的本地文件只有两种来源：夹具用 XHR 取音频字节造的
   `new File(...)`（合成载荷），以及直接合成的句柄对象（`{ getFile, queryPermission }`）。真实
   `FileSystemFileHandle`、真实 `queryPermission`/`requestPermission` 弹窗、真实 IndexedDB `folderHandles`
   记录都没有在授权范围内跑过。**不能用本轮结果声称"本地恢复已验证"。**
2. **真实云盘鉴权未验证**（待验证 → #7）。`/user/cloud/url` 由夹具合成应答；真实账号的登录态、无权限返回、
   资源下架返回、返回结构差异都未验证。"云盘授权已验证"不成立。
3. **宿主在途解析无法取消**（源码确认 + 实测 → 部分移交 #7）。`lists-cloud-account` 实测：账号在
   `/user/cloud/url` 在途时切换，能力层正确判 `stale-account` 且不写入，但**宿主自己的那次
   `addCloudMusicToQueue` 在结果回来后仍然开播了**（`started.length === 1`，当前曲 `{hash:'CLOUD_X', source:'cloud'}`）。
   这与 #2 记录的 `ordinary-account-stale` 是同一事实：插件能拒绝写入与拒绝发起新的播放，**不能撤回宿主已在执行的请求**。
   结论分级：源码确认（`addCloudMusicToQueue` 无 stale 守卫）+ 真实组件实测（合成云盘应答）。
   若要求"切账号后旧结果绝不发声"，需要宿主侧配合，属 #7 范围。
4. **真实三来源混合播放与真实重启恢复未验证**（待验证 → #7）。三来源点播在本轮走的是真实宿主 + 合成载荷；
   真实账号下三种来源的连续推进、真实重启后的恢复没有证据。
5. **本地条目若既无句柄记录、也无法重新授权**：插件保留条目并提示原因，但该条目将永远无法播放，
   只能由用户从本地音乐页重新加入。这不是缺陷描述，而是宿主契约（`localSong:<hash>` 是唯一恢复键）。
6. **测试覆盖靠人工维护的文件清单**（复核后补记）。`test:all` 是 `package.json` 里 13 个显式文件名的
   `node --test` 清单，`npm test` 只是其中同一批里的 11 个（不含 `prepare-runtime` 与 `mv3-session`），
   两者都**不会**自动收录新增的 `test/*.test.mjs`。本票新增文件时是手工加进两个脚本的；
   将来若有人只写测试文件不改 `package.json`，全份入口会静默漏掉它。

## 7. 未做到的部分

- 未在真实账号、真实文件系统授权、真实云盘鉴权下验证任何一条播放或恢复；全部记为待验证并移交 #7。
- 未新增本地/云盘的右键菜单或专用入口（按 ADR 0004 刻意不做）；这两类的"进入队列"仍依赖宿主既有入口。
- 未消除"宿主在途请求切账号后仍开播"的窗口（插件侧无法取消）。
- 真机上 `requestPermission` 的用户交互路径（授权弹窗）没有覆盖，只有"权限查询返回非 granted"的代码路径覆盖。

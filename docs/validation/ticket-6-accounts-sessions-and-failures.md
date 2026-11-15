# 票 #6 验证记录：账号切换、会话恢复与播放失败处理

- 分支：`implement/ticket-6`，基线 `integration/multi-playlist` @ `344f202`
- 宿主：MoeKoe Music 1.7.2（前端产物固定指纹
  `5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee`）
- 隔离运行环境：复制运行时 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe`
  （Electron 42.11.18，解包 `resources/app`）
- 被测扩展：`prototypes/version-adapter/mv3-writable`（`loadedName = 'MoeKoe writable bridge prototype'`）
- 真实客户端当前没有运行；本票**没有**启动原安装的 `MoeKoe Music.exe`，没有操作真实账号、真实队列或真实用户目录。

## 结论分级与证据标记

| 标记 | 含义 |
| --- | --- |
| 源码确认 | 在 1.7.2 前端产物里按字符偏移读到实现（沿用 #5 的偏移记录） |
| 真实组件 | 跑的是本仓真实模块（`adapter.mjs`、`isolated-lists.mjs`、`list-store.mjs`、`worker.js`、`isolated.js`、`capability-main.js`）与真实宿主前端 |
| 合成载荷 | 输入由夹具合成：合成队列行、合成音频、合成失败应答（断网/权限/登录失效都是注入的失败，不是真实网络或真实文件系统） |
| 未验证 | 授权范围内拿不到证据，写在第 6 节 |

**"真实组件"不等于真实用户环境通过**：合成载荷只证明代码路径与可观察反应。

## 1 环境与范围

### 1.1 两类运行环境

| 环境 | 组成 | 能证明什么 | 不能证明什么 |
| --- | --- | --- | --- |
| 面板层（`test/isolated-panel.test.mjs`） | 真 `worker.js` 当存储、真 `isolated-lists.mjs` + `adapter.mjs` 当会话层、真 `isolated.js` 在 `vm` 里跑、只有 MAIN 能力层是桩 | 面板的渲染、提交时机、失败提示、账号代次 | 真实 Chromium 的 content script 生命周期、真实 IPC、真实媒体 |
| Electron 场景（`test/mv3-session.test.mjs`） | 复制运行时 + 真实宿主前端 + 真实 MV3 扩展（`mv3-writable`）+ 夹具页面（`http://127.0.0.1:<port>/fixture/`） | 真实扩展注入、真实宿主队列/播放器、真实页面重载、真实 Worker 回收 | 真实账号、真实媒体文件、真实网络 |

Electron 场景里宿主队列由夹具写入 `localStorage`（合成队列），音频是夹具 tone（合成媒体）；
宿主前端、扩展运行时、`chrome.storage`、Service Worker 回收都是真的。

### 1.2 本票没有碰的东西

- 没有改主程序源码、ASAR、全局 `Audio`/原型/定时器/`ipcRenderer`。
- 没有在插件里挂宿主的同名 IPC 监听；要影响播放只包装 exposed 方法。
- 私有 Vue/Pinia 对象只出现在 `adapter.mjs` 与 `capability-main.js`。
- 没有 `push`、没有建 PR、没有 `gh` 写操作。

## 2 交付内容

### 2.1 修掉的五个真问题

| # | 问题（修之前真的会这样） | 修法 | 验收 |
| --- | --- | --- | --- |
| 1 | 旧账号的保存失败跟着账号一起搬到新账号：`saveError` 是全局变量，谁写谁算 | `saveErrorOwner` 记住失败归属；`persist()` 在结算失败时先比代次再比当前账号，过期失败直接丢弃；`openAccount()` 换账号时清掉别人的失败 | 5、16 |
| 2 | 切换账号/退出登录不暂停宿主，播放还在放旧账号的歌；退出登录后还会给 `null` 账号建一套访客列表集 | `isolated-lists.mjs` 新增 `stopPlayback()`（先 `settled()` 再 `capability('pause')`）与 `signOut()`（不通知 adapter 建账号文档）；`attach()` 只在**账号真的变了**时暂停，首次登录不暂停 | 1 |
| 3 | 同一页面第二次注入会多出第二个面板、第二份 `message` 监听、第二个 `MutationObserver`（面板要等登录才进 DOM，所以 DOM 查重挡不住） | 隔离世界自己的全局占位 `PANEL_MARK`，注入开始就占位，`pagehide` 清理后让出 | 6 |
| 4 | 点歌失败也已经把「当前列表」改掉并落盘（`selectSong` 一调用就 `doc.current = index; persist()`） | `selectSong` 只校验并交回歌曲；`commitPlay(token)` 在宿主真的开播后才写 `current` 与 `records` | 3、7、8 |
| 5 | 存储读不出来（数据损坏、版本未知）时面板把永久失败当成「还没登录」，永远轮询、不报原因、`dataset.ready` 永不写入 | `start()` 只在 `kind === 'signed-out'` 时等；其它失败清 `waiting`、写 `failed`/`ready`、挂载并显示「列表读取失败：<原因>」 | 11 |

第 5 项还带出一处自伤：`refresh()` 不能重跑 `ready()`——`ready()` 会重新 `openAccount()` 并把文档覆盖回
`accountShape`，刚 `note()` 的当前曲会被冲掉。红→绿见 §3.6。

### 2.2 新增测试（本票）

`test/isolated-panel.test.mjs`（17 → 23 条）

| 行 | 测试 | 验收 |
| --- | --- | --- |
| 174 | `damaged stored data stops the panel with a reason instead of waiting for a login forever` | 11 |
| 196 | `an unknown stored format also stops the panel and keeps the file untouched` | 11 |
| 404 | `an online entry whose request fails keeps its place, its record and the current list` | 7、8 |
| 414 | `a local entry whose folder permission was revoked keeps its place and names the permission` | 7、8 |
| 425 | `a cloud entry that cannot be resolved after login expiry keeps its place and its source` | 7、8 |
| 436 | `a save failure of the old account is not reported on the new account` | 5、16 |
| 449 | `a save that is still in flight when the account switches never lands on the new account` | 5、11 |
| 491 | `switching accounts saves the old account, pauses the host and gives the new account five empty lists` | 1 |
| 512 | `a refresh without an account change never pauses playback` | 1 |
| 520 | `signing out pauses playback once and never creates a visitor list set` | 1 |
| 601 | `injecting the content script twice into one page leaves exactly one panel, one message listener and one observer` | 6 |
| 609 | `a second injection that arrives while the first is still waiting for sign-in adds nothing` | 6 |

`test/isolated-lists.test.mjs`（25 → 26 条）

| 行 | 测试 | 验收 |
| --- | --- | --- |
| 527 | `a restart restores names, songs, order, records, the current list and the browsing list without playing` | 2 |

`test/writable-worker.test.mjs`（16 → 19 条）

| 行 | 测试 | 验收 |
| --- | --- | --- |
| 208 | `a storage write that throws is reported as a failed save and leaves no partial data` | 11 |
| 222 | `a storage read that throws is reported and never turns into an empty list set` | 11 |
| 236 | `an unreadable payload is never echoed back, so no credential can leak through the error` | 11 |

`test/mv3-session.test.mjs`：新增两条断言（第 344 行之后）挂在所有 lists 场景上：

```js
assert.deepEqual(observed.reload.after, observed.reload.before, 'a new page restores current, browsing and names');
assert.equal(observed.reload.startedAfter, observed.reload.startedBefore, 'the plugin must not start playback on reload');
```

### 2.3 改过的既有测试（契约变了，不是为了让测试变绿）

| 文件:行 | 旧名 → 新名 | 为什么 |
| --- | --- | --- |
| `test/list-session.test.mjs:153` | `choosing a song ...` → `choosing a song hands back the song and only commits the current list after a real start` | 点歌不再立刻改当前列表（验收 8） |
| `test/isolated-lists.test.mjs:114` | `clicking a song ...` → `clicking a song hands back the song to start and only makes its list current once the host really started it` | 同上 |

### 2.4 12 条验收的状态

| 条 | 状态 | 依据 |
| --- | --- | --- |
| 1 退出/切换保存旧账号、暂停播放、新账号空五列表、旧账号可恢复、未登录不建访客集、登录后不自动播 | 通过（面板层 + Electron `lists-account` / `lists-signed-out`） | §3.1、§3.2 |
| 2 重启恢复名称/歌曲/顺序/记录/当前/浏览，插件不自动播 | 通过（Node 重启 + Electron 真页面重载） | §3.3 |
| 3 切换/点播/重启不删歌、不回滚、不建待播标记 | 通过（`addToNext` 产品码 0 次，§5.3） | §3.3、§5.3 |
| 4 列表不依赖 Worker 常驻内存；挂起唤醒后可恢复 | 通过（45 s 空闲 + `after.ok`） | §3.4 |
| 5 快速切换：延迟保存/延迟解析/错误回滚/旧上下文/旧回调受代次约束 | 通过（面板层延迟保存 + 云盘在途解析 + 过期菜单） | §3.5 |
| 6 重载/路由/插件重载不重复面板与菜单监听，退出只清自己的 | 部分通过：同页二次注入已测；SPA 路由切换未验证（§6） | §3.6 |
| 7 三种失败都保留条目与稳定来源身份 | 通过（三来源各一条） | §3.7 |
| 8 失败提示原因、尽量保留播放、不把「准备成功」当「开播成功」、不提交变更不写记录 | 通过 | §3.7 |
| 9 沿用宿主失败与重试规则，不新增跳过计数/轮次上限/误报成功 | 通过（grep 证据） | §5.3 |
| 10 尊重全局播放模式；单曲循环不因追加或失败切歌 | 部分通过：追加（`ordinary-single-loop` 真 Electron）；失败只在面板层断言「不暂停、不开播」，未在真实单曲循环下注入失败 | §3.8 |
| 11 存储出错不虚报已保存；未知/损坏不覆盖；错误不泄露凭证 | 通过 | §3.9 |
| 12 同一会话边界注入依赖失败，断言后续行为、停止、提示、数据归属 | 通过（面板层注入；失败都是合成） | §3.7、§6 |

## 3 观察记录

以下都是**本次观测值**，来自本票最后一次运行的 `MOEKOE_DUMP_RESULT=1` 或测试输出。

### 3.1 切换账号：旧账号落盘、宿主暂停、新账号空五列表

`lists-account`（Electron，绿；耗时 3447 ms 为本次观测值，每轮抖动，合并后复核一轮为 3036.1 ms——毫秒数不可比对）：

```text
ready.lists            [2,0,0,0,0]      imported {count:2, skipped:0}
open.started           0                （启用/登录本身不起播）
browse.browsing        2
choose                 {target:'D', current:0, started:['D'], hostCurrent:'D'}
afterNative            {played:'A', record:'A', browsing:1}
renamed                {name:'通勤', browsing:1, save:null}
account.other          {counts:[0,0,0,0,0]}            ← 新账号拿到空五列表
account.back           {counts:[2,0,0,0,0], name:'通勤'} ← 旧账号数据回来
panelsAfterReload      1
blockedRequests        0
```

面板层 `switching accounts saves the old account, pauses the host and gives the new account five empty lists`
（`test/isolated-panel.test.mjs:491`）另外断言：切走前改的 `browsing=2` 已落进旧账号文档、`ui.pauses === [true]`、
新账号 `counts` 全 0、`ui.plays === []`。

### 3.2 退出登录

面板层 `signing out pauses playback once and never creates a visitor list set`（`:520`）：
`pauses === [true]`、`doc()` 与退出前**逐字节相等**、`Object.keys(doc().accounts) === ['900000001']`
（没有 `null`/`guest` 账号文档）、`view.ok === false`、`view.error === '未登录'`、`plays === []`。

Electron `lists-signed-out`：未登录时 `panels === 0`、`view === null`，宿主自己的播放照常（`nativeStarted === ['A']`、
`nativePlaying === true`）；登录后 `imported.count === 2`、`counts === [2,0,0,0,0]`；再换账号 `counts` 全 0；
重载后 `imported === null`、`counts === [2,0,0,0,0]`、`panelsAfterReload === 1`。

### 3.3 重启恢复（新页面 + 新 Worker 实例）

Node 侧 `a restart restores names, songs, order, records, the current list and the browsing list without playing`
（`test/isolated-lists.test.mjs:527`）用同一份存储字节另起一个 Worker 模块实例：

```text
names      ['列表 1','通勤','列表 3','夜跑','列表 5']
counts     [2,2,1,3,0]
current    2          browsing 1
records    ['A2','C','D','F',null]
lists[1]   [B, C]（顺序不变，逐字节等于重启前）
lists[3]   ['E','F','G']（顺序不变）
hostTwo.plays []   hostTwo.pauses []   opened.imported null
active.generation 4（同账号重复打开不推进代次）
```

Electron 侧真页面重载（`sessionStorage` 打标记后 `win.loadURL`）：

```text
reload.before {current:0, browsing:1, names:['列表 1','通勤','列表 3','列表 4','列表 5'], records:['A',null,null,null,null]}
reload.after  与 before 逐字段相等
reload.startedBefore 3 / startedAfter 3   ← 插件没有因为重载开播
panelsAfterReload 1
```

**这次断言先红过一次**，原因是测试写错了：我最初读 `dataset.ready`（挂载时 `open()` 的结果），它既没有
`current`/`browsing`，名称也是重命名前的旧值，于是报
`AssertionError: a new page restores current, browsing and names`，`actual.names = ['列表 1','通勤',...]` vs
`expected ['列表 1','列表 2',...]`。改成读 `dataset.view`（面板每次命令后写的实时视图）后绿。产品代码没有因此改动。

### 3.4 Worker 挂起与唤醒

Electron `writable-lifecycle`（`the stored lists survive the worker being left idle for 45 seconds and report whether it restarted`，
耗时 48095 ms（本次观测值，每轮抖动；合并后复核一轮为 47983.7 ms），绿）：空闲 ≥ 45 s 后 `before.ok === true`、`after.ok === true`、`after.instance` 是字符串，
若 `instance` 没变则要求 `after.answered > before.answered`（证明 Worker 真的被回收过）。

### 3.5 快速切换：延迟保存、延迟解析、旧上下文

- **延迟保存**（新，`test/isolated-panel.test.mjs:449`）：写入应答被扣住时切账号，`held.length === 1`
  保持不变——切换排在在途写入之后；放行这次写入为失败后，新账号面板 `save === null`，
  旧账号存储里 `browsing === 0`（被拒的写入确实没落盘，不虚报已保存）。
- **延迟解析**（Electron `lists-cloud-account`）：`holdCloudHash` 挂住在途云盘解析 → 切账号 → 放行：
  `stale.ok === false`、`stale.kind === 'stale-account'`、`stale.error` 匹配 `/账号已切换/`、
  `queueAfter === queueBefore`（长度 4 原样）、`accountAfter.id === '900000002'`。
- **旧菜单上下文**（Electron `lists-online-menu`）：`staleMenuAfterAccountSwitch.hint` 匹配
  `/添加失败：.*过期操作/`，新账号 `counts` 全 0。
- **过期回滚不提交**：`assertLease` 抛 `'账号已切换：拒绝过期操作'`；`commitPlay` 校验
  `intent.account/generation/epoch`，不符抛 `'播放意图已失效：拒绝播放'`。

### 3.6 重复注入（同页）

`injecting the content script twice into one page leaves exactly one panel, one message listener and one observer`
（`:601`）：挂载后跑第二遍 → 面板 1 个、`message` 监听 1 个、观察器 1 个、`observing === 1`。
`a second injection that arrives while the first is still waiting for sign-in adds nothing`（`:609`）：
登录前 `panels === 0`、监听 1 个、观察器只构造 1 次且 `observing === 0`。

`pagehide` 清理（`isolated.js` 第 281–291 行）只清本插件自己的：`closed`、定时器、`message` 监听、
观察器、菜单、`ui.close()`、`box.remove()`，最后让出 `PANEL_MARK`。

### 3.7 三种失败来源：条目在、身份稳定、记录不被污染

三条测试共用 `failureKeepsEverything({ item, failPlay, expectedReason, expectedError })`，各自注入不同失败：

| 测试 | 注入的失败（合成） | 断言 |
| --- | --- | --- |
| `:404` 在线断网 | `{ ok:false, error:'在线接口不可用：宿主请求失败（net::ERR_INTERNET_DISCONNECTED）' }`，`reason === null` | 条目逐字段不变、`records` 逐字节不变、原记录仍在、`doc.current` 未提交、`painted.current` 未变、`playing === true`、`pauses === []`、`plays === []`、面板显示 `播放失败：<原因>` |
| `:414` 本地权限失效 | `{ ok:false, kind:'no-permission', error: LOCAL_FAILURES['no-permission'] }` | 同上，另加 `plays === []`（连宿主播放方法都没调） |
| `:425` 云盘登录失效 | `{ ok:false, error:'云盘解析失败：登录状态已失效，请重新登录' }` | 同上；`item.source === 'cloud'` 保持不变 |

既有的一条本地文件丢失（`:331`，真 `ok:false` 路径）继续覆盖 `kind:'no-record'` 与
`LOCAL_FAILURES['no-record']`。

### 3.8 播放模式

Electron `ordinary-single-loop`（`ordinary append leaves the current track looping in single-song mode`）：
`modeBefore === '2'`、`modeAfter === '2'`、`currentAfter === 'A'`、`playingAfter === true`、
`started === ['A']`、`queueAfter === ['A','D','FIXTURE_ADDED']`——追加只在末尾，不切歌、不改模式。

失败路径：面板层三条失败测试都断言 `pauses === []`、`playing === true`、当前曲不变，即插件没有对宿主
发出任何改变播放状态的调用（没有 pause、没有切歌、没有改模式）。**没有**在真实单曲循环下注入失败（见 §6）。

### 3.9 存储写入/恢复出错

- `chrome.storage.local.set` 抛错 → Worker 的 `run().then(respond, error => respond({ok:false,error}))` 如实
  上报，`store[KEY]` 保持原样（`test/writable-worker.test.mjs:208`）。
- `get` 抛错 → 报错，**不会**变成一份空文档（`:222`）。
- 读不懂的载荷（`unknown-version` / `corrupt`）在 `open` 与 `save` 两处都拒绝写入，原字节不动
  （`:171`、`:184`）；错误对象里不回显载荷，`SECRET-TOKEN-123` / `SESSION=abc` 不出现在
  `JSON.stringify(opened)`（`:236`）。
- 面板侧：`dataset.ready.ok === false`、`dataset.failed === 'corrupt' | 'unknown-version'`、
  `dataset.waiting === undefined`、列表与歌曲行都是 0、输出 `列表读取失败：<原因>`、
  `messages.filter(m => m.action === 'open').length <= 2`（旧代码在 12 次 flush 里会到 12 次）、
  `doc()` 与种子逐字节相等。

### 3.10 红 → 绿记录（当时逐字记录，非可复现证据）

> **性质说明**：本节是开发当时把报错原文抄下来的**历史记录**。合并后**没有**重新构造这些变异来复现报错，
> 因此除 §4 表里明确标注「已重跑复核」的三条（B、D、E）之外，本节的行号是当时的行号、报错是当时的报错，
> **不作为可复现证据**；可复现的只有 §4 的变异实验。

| 行为 | 先红的报错 | 位置 |
| --- | --- | --- |
| 旧账号失败不搬新账号 | `AssertionError [ERR_ASSERTION]: 旧账号的保存失败不得显示在新账号上（验收 5）`，`actual: '配额已满：拒绝写入'`，`expected: null` | `test/isolated-panel.test.mjs`（当时 `:325`） |
| 切账号暂停 | `AssertionError [ERR_ASSERTION]: 切换账号要暂停宿主播放`，`actual: []`，`expected: [ true ]` | 同上（当时 `:354`） |
| 退出登录暂停 | `AssertionError [ERR_ASSERTION]: 退出登录要暂停宿主播放`，`actual: []` | 同上（当时 `:376`） |
| 首登不暂停 | `AssertionError [ERR_ASSERTION]: 账号没变就不许暂停`，`actual: [ true ]`，`expected: []` | 同上 |
| 重复注入 | `AssertionError [ERR_ASSERTION]: 等待登录期间也不许叠第二份监听`，`2 !== 1` | 同上（当时 `:463`） |
| 观察器计数 | `还没挂载就没有观察器 1 !== 0`（`new MutationObserver` 在模块级构造，改断言为 `observers===1 && observing===0`） | 同上 |
| 失败不提交当前列表 | `AssertionError [ERR_ASSERTION]: 失败的播放不提交当前列表变更（验收 8）`，`actual: 1`，`expected: 0`（三条同因） | `test/isolated-panel.test.mjs:404/414/425` |
| 存储读不出来要停下 | `SyntaxError: "undefined" is not valid JSON`（面板卡在轮询，`dataset.ready` 从未写入） | `test/isolated-panel.test.mjs:174/196`（把产品改动 stash 后跑） |
| 重启恢复 | `TypeError: listsTwo.items is not a function`（`createLists` 没暴露 `items`，改用 `doc().accounts[...].lists[3].items`） | `test/isolated-lists.test.mjs:527` |

## 4 守卫变异

做法：改一处产品代码 → 跑定向测试 → `git checkout --` 还原。下面是**实际**跑出来的红。

| 变异 | 变红的测试（文件:行） | 报错原文 |
| --- | --- | --- |
| A2：去掉 `persist()` 的账号/代次守卫 **且** 去掉 `openAccount()` 的失败归属重置 | `test/isolated-panel.test.mjs:436` `a save failure of the old account is not reported on the new account` | `AssertionError [ERR_ASSERTION]: 旧账号的保存失败不得显示在新账号上（验收 5）` |
| A：只去掉 `persist()` 的两条守卫 | 无（全绿） | 说明这两条与归属重置是冗余的两层；只去掉一层不改变可观察行为，同时去掉才红（A2）。延迟保存那条测试仍然绿，因为在途写入被串行链挡在切换之前，失败一定在切换之前结算 |
| B：`isolated-lists.mjs` 的 `if (previous !== null) await stopPlayback();` → `if (true) await stopPlayback();`（**合并后已重跑复核**） | 只跑 `test/isolated-panel.test.mjs`：**11 条红 / 23 条**（12 pass）；panel + `isolated-lists` + `list-session` 三个文件一起跑：**15 条红 / 62 条**（47 pass）。红的测试名与行号见 §4.1 | `AssertionError [ERR_ASSERTION]: 切换账号要暂停宿主播放`、`账号没变就不许暂停`，其余是「不该暂停却收到 pause」造成的 `pauses` 断言失败 |
| C：去掉 `PANEL_MARK` 占位，只留 DOM 查重 | `:609` `a second injection that arrives while the first is still waiting for sign-in adds nothing` | `AssertionError [ERR_ASSERTION]: 等待登录期间也不许叠第二份监听`，`2 !== 1` |
| D：`adapter.mjs` 的 `selectSong()` 里重新加回 `doc.current = index; persist(account.id);`（**合并后已重跑复核**） | 只跑 `test/isolated-panel.test.mjs`：**3 条红 / 23 条**（20 pass）；三个文件一起跑：**5 条红 / 62 条**（57 pass），多出的两条是 §2.3 登记的改名契约用例。清单见 §4.2 | `AssertionError [ERR_ASSERTION]: 失败的播放不提交当前列表变更（验收 8）`，`1 !== 0` |
| E：`mv3-writable/isolated.js` 失败分支删掉 `box.dataset.ready = JSON.stringify(opened);`（**合并后已重跑复核，可照抄复现**） | `test/isolated-panel.test.mjs:174`、`:196` 两条红 / 23 条（21 pass） | `SyntaxError: "undefined" is not valid JSON`（见下方最小 diff） |

### 4.1 变异 B 的红（合并后重跑，两个口径）

命令（只跑 panel）：`node --test --test-timeout=60000 test/isolated-panel.test.mjs` → `tests 23 / pass 12 / fail 11`。

| # | 测试（文件:行） |
| --- | --- |
| 1 | `test/isolated-panel.test.mjs:212` `dragging a song in the panel saves the new order and never touches playback` |
| 2 | `test/isolated-panel.test.mjs:233` `the playing entry has no per-song delete, and removing another entry keeps the music playing` |
| 3 | `test/isolated-panel.test.mjs:255` `clearing the current list takes two clicks, stops playback and leaves the mode alone` |
| 4 | `test/isolated-panel.test.mjs:279` `clearing another list leaves the current music untouched` |
| 5 | `test/isolated-panel.test.mjs:331` `a local entry whose file is gone keeps its place and the panel says why it did not play` |
| 6 | `test/isolated-panel.test.mjs:404` `an online entry whose request fails keeps its place, its record and the current list` |
| 7 | `test/isolated-panel.test.mjs:414` `a local entry whose folder permission was revoked keeps its place and names the permission` |
| 8 | `test/isolated-panel.test.mjs:425` `a cloud entry that cannot be resolved after login expiry keeps its place and its source` |
| 9 | `test/isolated-panel.test.mjs:491` `switching accounts saves the old account, pauses the host and gives the new account five empty lists` |
| 10 | `test/isolated-panel.test.mjs:512` `a refresh without an account change never pauses playback` |
| 11 | `test/isolated-panel.test.mjs:520` `signing out pauses playback once and never creates a visitor list set` |

三个文件一起跑（`test/isolated-panel.test.mjs test/isolated-lists.test.mjs test/list-session.test.mjs`）→
`tests 62 / pass 47 / fail 15`，比上面多 4 条：

| # | 测试（文件:行） |
| --- | --- |
| 12 | `test/isolated-lists.test.mjs:236` `a menu pick appends to a non-current list and leaves playback completely alone` |
| 13 | `test/isolated-lists.test.mjs:322` `clearing the current list stops the host first; clearing another list does not` |
| 14 | `test/isolated-lists.test.mjs:352` `a clear that was never confirmed changes nothing` |
| 15 | `test/isolated-lists.test.mjs:527` `a restart restores names, songs, order, records, the current list and the browsing list without playing` |

原因：变异后**任何一次 `attach()` 都会暂停宿主**，而上面这些测试都要求「不该暂停时一次 `pause` 都没有」
（`pauses === []`）或要求「不该开播时也不许被暂停打断」，于是集体变红。上一版只记了 `:491`/`:512` 两条，
是漏报——它俩只是恰好把「暂停」写进断言的显式用例。

### 4.2 变异 D 的红（合并后重跑，两个口径）

只跑 panel → `tests 23 / pass 20 / fail 3`：

| # | 测试（文件:行） |
| --- | --- |
| 1 | `test/isolated-panel.test.mjs:404` `an online entry whose request fails keeps its place, its record and the current list` |
| 2 | `test/isolated-panel.test.mjs:414` `a local entry whose folder permission was revoked keeps its place and names the permission` |
| 3 | `test/isolated-panel.test.mjs:425` `a cloud entry that cannot be resolved after login expiry keeps its place and its source` |

三个文件一起跑 → `tests 62 / pass 57 / fail 5`，多出的两条正是 §2.3 里为「当前列表推迟到真开播」而改名的契约用例：

| # | 测试（文件:行） |
| --- | --- |
| 4 | `test/isolated-lists.test.mjs:114` `clicking a song hands back the song to start and only makes its list current once the host really started it` |
| 5 | `test/list-session.test.mjs:153` `choosing a song hands back the song and only commits the current list after a real start` |

### 4.3 变异 E 的最小可复现 diff

文件 `prototypes/version-adapter/mv3-writable/isolated.js`，`start()` 的永久失败分支里**只删这一行**
（当前文件第 276 行，删除后其余行原样不动）：

```diff
@@ -271,7 +271,6 @@
       if (opened.kind !== 'signed-out') {
         delete box.dataset.waiting;
         box.dataset.failed = typeof opened.kind === 'string' ? opened.kind : 'unavailable';
-        box.dataset.ready = JSON.stringify(opened);
         mount();
         output.textContent = '列表读取失败：' + String(opened.error ?? '未知原因');
         return;
```

复现命令与结果（本次实测）：

```text
$ node --test --test-timeout=60000 test/isolated-panel.test.mjs
ℹ tests 23
ℹ pass 21
ℹ fail 2
✖ damaged stored data stops the panel with a reason instead of waiting for a login forever (2.1315ms)
✖ an unknown stored format also stops the panel and keeps the file untouched (3.1915ms)
  SyntaxError: "undefined" is not valid JSON
```

原因：两条测试都要 `JSON.parse(box.dataset.ready)` 读失败原因；删掉那一行后 `dataset.ready` 是 `undefined`，
`JSON.parse(undefined)` 抛 `SyntaxError`。注意这一行**必须只删这一处**——`start()` 成功路径末尾（第 295 行）
另有一次 `box.dataset.ready = JSON.stringify({...})`，删错那一处不会得到这个报错。

### 4.4 结论

变异 B 打掉 15 条（panel 口径 11 条）、D 打掉 5 条（panel 口径 3 条）、C 打掉 1 条、E 打掉 2 条，
说明这些断言确实绑在行为上；A 只去一层守卫全绿，是如实记录的冗余（见 §6 第 5 条），
没有为了「看起来都有覆盖」而编造。

## 5 测试数字

> **判据是项数与 pass/fail，毫秒数不可比对。** 下表里的耗时全部是「本次观测值，每轮抖动」——
> 同一份代码在同一台机器上重跑，耗时会在几十秒的范围里漂移（本票实测 169434 ms / 175926.97 ms / 189315.01 ms）。
> 括号里给出合并后复核轮的读数，只为说明抖动幅度，不作为判据。

### 5.1 纯 Node（`npm test`，11 个文件）

| 时点 | tests | pass | fail | skip | duration |
| --- | --- | --- | --- | --- | --- |
| 本票开始时（基线 `344f202`） | 139 | 139 | 0 | 0 | — |
| 片 2 后 | 142 | 142 | 0 | 0 | — |
| 片 3 后 | 144 | 144 | 0 | 0 | — |
| 片 4 后 | 147 | 147 | 0 | 0 | — |
| 片 6 后 | 153 | 153 | 0 | 0 | — |
| 收尾（本票最终） | 154 | 154 | 0 | 0 | 1381 ms（本次观测值，每轮抖动；复核轮 1258.9 ms） |

### 5.2 全份（`MOEKOE_TEST_ELECTRON=... npm run test:all`，13 个文件）

| 时点 | tests | pass | fail | skip | duration |
| --- | --- | --- | --- | --- | --- |
| 基线 | 200 | 187 | 0 | 13 | ~165–172 s（历史观测） |
| 本票收尾前一次 | 215 | 202 | 0 | 13 | 188353 ms（本次观测值，每轮抖动；复核轮 189315.01 ms） |
| 本票收尾（最终） | 216 | 203 | 0 | 13 | 169434 ms（本次观测值，每轮抖动；复核轮 175926.97 ms） |

13 个 skip 全部是 `test/mv3-session.test.mjs:793` 的 `retiredPending`（用户已取消插件待播，保留历史证据）。

### 5.3 验收 3 / 9 的 grep 证据

```text
$ git grep -n "addToNext" -- prototypes/version-adapter
prototypes/version-adapter/test/mv3-electron.cjs:771 / 806 / 897 / 898     ← 只有夹具
$ git grep -n "addToNext" -- <产品码 10 个文件>
exit=1                                                                     ← 0 次
```

`planAdd()` 只有一种追加结局（`list-store.mjs:196` `return { kind: 'append' };`），没有「插到下一首」的分支。

重试类检索（`retry|retries|attempt|consecutive|skipCount|maxFail|failCount|give up|放弃|重试`）在产品码里只命中：

| 位置 | 是什么 |
| --- | --- |
| `adapter.mjs:83`、`capability-main.js:83` | 失败文案「…重新授权该文件夹后重试」 |
| `isolated-lists.mjs:102`、`list-store.mjs:167` | 注释，明确写「不重试」「必须停止重试」 |
| `capability-bridge.txt:149/153/155/162`、`capability-main.js:330/334/336/343` | `menuAttempts`：宿主 `ContextMenu` 组件异步挂载的轮询（500 ms × 240 次上限），与播放重试/跳过无关 |

**没有**新增跳过计数、轮次上限或自动重试；播放失败一律把原因交给用户，由宿主自己的规则处理。

### 5.4 生成物同步

| 生成物 | 源 | 判定 |
| --- | --- | --- |
| `mv3-writable/lists-bundle.js` | `adapter.mjs` + `list-store.mjs` + `isolated-lists.mjs` + `menu-lists.mjs` | `npm run build:isolated` 后 `git hash-object mv3-writable/lists-bundle.js` = `1ced16d213bfef9446f91b3089aba90546e50e10`，连跑两次一致 |
| `mv3-writable/worker.js` | `worker-bridge.txt` | 本票**没有**改 `worker-bridge.txt`，没有重跑 `build:worker`；`git status` 干净说明 `worker.js` 未被改动 |
| `test/mv3-electron.cjs` → 运行时 `resources/app/index.cjs` | 同文件 | `byte_equal=True`；**107 500 B**；SHA-256 `EC50BBA6EF0AA7AD23AC2674AB32355CF8EDEE2ED5E5D254F8A73CAE398E2315`（仓库文件与运行时文件两者相同） |

### 5.5 最终一次全份运行

```text
$env:MOEKOE_TEST_ELECTRON='C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'
npm run test:all
ℹ tests 216
ℹ pass 203
ℹ fail 0
ℹ skipped 13
ℹ duration_ms 169434.5941        ← 本次观测值，每轮抖动
```

与基线（200 / 187 / 0 / 13）相比：+16 条测试、+16 条通过、0 失败、skip 不变。
比上一次（215 / 202）多的那一条就是本票最后补的延迟保存测试。
本票期间共跑全份 3 次（收尾前 1 次 188353 ms、最终 1 次 169434 ms、另 1 次为片 2 前的基线核对）；
合并后复核又跑了 2 次，项数与 pass/fail 完全一致（216 / 203 / 0 / 13），耗时分别为 175926.97 ms 与 189315.01 ms，
正好说明毫秒数不可比对。

## 6 已知限制

1. **失败都是合成的**。断网、本地文件丢失/权限失效、云盘登录失效都是注入的失败应答，没有在真实断网、
   真实文件系统撤权或真实云盘鉴权失效下跑过。因此"失败处理正确"只到代码路径级。
2. **真实 Chromium 的 content script 重复注入没有直接测**。同页二次注入是在同一个 `vm` 上下文里把
   `isolated.js` 跑两遍模拟的；Electron 场景的重载是**新页面**（DOM 换新，天然不重复）。
   真正的"同一页面内插件重载但旧脚本没收到 `pagehide`"没有在真实浏览器里造出来。
3. **SPA 路由切换未验证**。宿主做前端路由切换（不是整页重载）时 `pagehide` 不触发，`message` 监听与
   `MutationObserver` 会一直留到页面卸载。判断：这是**预期**的（监听只服务本页面，重载时随页面一起消失），
   但"路由切换时宿主替换 `document.body` 子节点导致面板被摘掉"没有验证，面板不会自动重挂。
4. **单曲循环下的失败未注入**。只证明了追加不切歌（真 Electron `ordinary-single-loop`）与失败路径不碰播放状态
   （面板层 `pauses === []`）。真实单曲循环 + 真实播放失败没有测。
5. **`persist()` 的账号/代次守卫是冗余层**（变异 A 不红）。真正可观察的保证来自串行保存链与 `openAccount()`
   的归属重置；守卫留作纵深防御，不声称它有独立测试覆盖。
6. **`saveError` 是进程内状态**：Worker 被回收后丢失。面板只在下次命令重绘时显示，没有主动推送。
7. **13 个 skip 保留**：`retiredPending`（插件待播已取消），不是本票的缺口。
8. **没有做真实账号切换**：所有账号都是夹具里的 `900000001` / `900000002`，`host.auth.setData` 是夹具调用。

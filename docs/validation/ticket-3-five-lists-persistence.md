# #3：每账号五个列表的持久化、切换与恢复播放

日期：2026-11-15。分支 `implement/ticket-3`，基线 `f0cf634`（`integration/multi-playlist` 的一个祖先；合并时集成 tip 已是 `85df7ed`，本票以 `--no-ff` 合入集成分支为 `7598c61`，parents = `85df7ed` + `646d7a7`）。

结论：**五个列表的持久化、浏览与切换、点歌起播、记录恢复、账号隔离与保存失败可见，已在隔离 Electron 会话与纯 Node 测试中实际跑通。**这不是正式插件交付，也不是真实账号/真实客户端的验收；本轮全部使用合成账号、合成队列与本地模拟媒体。

## 结论分级

| 内容 | 级别 |
| --- | --- |
| 持久化文档结构、版本戳、字段边界拒绝、首次导入一次性标记、当前/浏览列表分离、代次拒绝旧写入 | 源码确认（`list-store.mjs`、`worker-bridge.txt`）+ 纯 Node 测试实测 |
| 面板只浏览、点歌才切换当前列表并真正起播、空列表只提示、宿主原生播放更新当前列表而不动浏览列表、重载不重复导入、账号切换互不继承 | 隔离 Electron 会话实测（下表） |
| 本地歌曲无法从插件侧起播，只能明确拒绝 | 源码确认（`addLocalMusicToQueue` 需要真实 `File`）；未做真实媒体验证 |
| 「未登录时不启用列表功能」 | 纯 Node 实测（`test/list-session.test.mjs`、`test/isolated-lists.test.mjs`）+ **隔离 Electron 实测**（`lists-signed-out`：未登录时面板数量 0、宿主原生点播照常起播；登录后按规则导入一次；重载后不重复导入）；真实客户端登录流程未验证 |
| 多设备/多窗口并发写同一账号 | 待验证（已知限制）：单页面串行写入；两个页面同时写同一账号时后写者覆盖，本版不仲裁，未在真实场景观察到该路径 |

## 持久化数据结构

`prototypes/version-adapter/list-store.mjs` 是纯函数模块（零依赖、无 DOM、无 `chrome`），Worker 与隔离世界都用它，避免两侧 schema 漂移。

根文档（存储键 `moekoe-multi-playlist:lists`）：

```
{
  version: 1,
  imported: { done: boolean, accountId: string|null },
  active:   { accountId: string|null, generation: number },
  accounts: {
    '<可靠账号ID>': {
      current:  number,        // 当前列表（点歌 / 原生播放归属的那个）
      browsing: number,        // 浏览列表（只是正在看）
      lists:    [{ name, items: [{ source, id, hash, name }] } × 5],
      records:  [entry|null × 5]
    }
  }
}
```

- **格式版本**：`version: 1` 是唯一写入的版本。读到别的版本号返回 `{status:'unknown-version', version}`，**不修补、不覆盖**，Worker 拒绝任何写入并回报错误。改 schema 时必须升 `version` 并保留旧版本数据原样，让它留在旧键或旧版本分支里。
- **只存可重建的描述**：每条歌曲只有 `source`（`online`/`local`/`cloud`）、`id`（可靠身份：在线 `hash`、本地 `cacheKey`、云盘 `fileid`）、`hash`、`name`。校验用「字段集合精确相等」，多一个字段整条拒绝，因此 `File`、文件句柄、Vue/Pinia 私有对象、`blob:` 临时地址**结构上无法**被写入。
- **账号归属**按可靠账号 ID（`auth.UserInfo.userid`，须匹配 `/^[1-9]\d*$/`）分区，不用昵称、头像或设备 ID。
- **当前 vs 浏览**是两个独立字段：`browse()` 只写 `browsing`；`selectSong()`/`activate()` 写 `current`。宿主原生播放归属 `current`，永远不覆盖 `browsing`。
- **代次**：`active.generation` 在活动账号变化时递增。`save` 必须同时匹配 `accountId` 与 `generation`，否则返回 `账号已切换：拒绝写入` / `代次已过期：拒绝写入`。适配层另有内存 `generation`，过期租约抛 `账号已切换：拒绝过期操作`，过期的播放意图抛 `播放意图已失效：拒绝播放`。

## 首次导入（规格 ID7）

- **触发时机（明确规则，写进 `list-store.mjs` 的注释，并由场景实测）**：插件**首次进入「已登录且列表功能可用」状态的那一刻**触发导入，全局只触发一次。
  - 启用时宿主已登录 → 启用那一刻导入它当时的宿主队列（`lists-first-import` / `lists-choose` / `lists-account`）。
  - 启用时宿主未登录 → 不导入、也不建列表（列表功能不启用），等第一个账号登录时导入**那个账号当时**的宿主队列（`lists-signed-out`）。
  - 无论哪种入口，`imported.done` 一旦写入就永久消耗：之后出现的任何新账号都只拿到五个空列表。
- 导入的是「宿主此刻队列的原样」：不等待、不延迟、不重试。若宿主恢复队列比登录事件更晚，导入到的就是那一刻的队列 —— 这是规则的直接后果，见「不能据此推断的部分」。
- 导入只发生在 `imported.done === false` 时：把宿主当时的队列整体归入**列表 1**，按 `source:id` 去重，并写 `imported = { done: true, accountId }`。
- 导入不启动播放、不改宿主队列，只读取 `rawQueue()` 的快照。
- 「已导入」标记随列表文档一起持久化，因此页面重载、Worker 回收、进程重启都不会重复导入。

## 隔离实测

场景在 `prototypes/version-adapter/test/mv3-session.test.mjs`，驱动脚本 `test/mv3-electron.cjs` 跑在复制运行时的 `resources/app/index.cjs`。全部使用复制运行时，未启动原安装客户端。

| 场景 | 结果 | 耗时（量级） |
| --- | --- | --- |
| `lists-first-import` | 通过 | ≈2.6–2.9 s |
| `lists-choose` | 通过 | ≈2.6–2.8 s |
| `lists-account` | 通过 | ≈2.9–3.0 s |
| `lists-signed-out` | 通过 | ≈3.2–3.4 s |
| `writable-append` | 通过 | ≈2.6–2.9 s |
| `writable-lifecycle` | 通过 | ≈48 s（其中 45 s 是刻意空闲） |

整份 `node --test test/mv3-session.test.mjs`：**58 tests / 45 pass / 0 fail / 13 skip**，耗时 ≈150–154 s（两次独立运行分别为 154 010 ms 与 153 445.6 ms；#2 交付时是 54 / 41 / 13 / 141 s；本票新增 4 条 lists 场景）。纯 Node 侧 `npm test`：**82 pass / 0 fail / 0 skip**，耗时 ≈0.9 s（list-store 15 + adapter 19 + list-session 15 + isolated-session 3 + runtime-preflight 1 + writable-worker 15 + isolated-lists 10 + isolated-panel 4）。

**全份入口 `npm run test:all`**（唯一，见「复现」）：**141 tests / 128 pass / 0 fail / 13 skip / 156 321.3 ms** = 纯 Node 82 + `prepare-runtime` 1 + `mv3-session` 58（其中 13 项 skip 是用户已取消的待播历史实验）。

**判据是项数与 pass/fail 数，不是毫秒。** 毫秒只用来表达量级：同一份代码在不同机器、不同负载下会差 5–10%。`test:all` 还带 `--test-concurrency=1`：几个 Electron 场景共用同一份复制运行时，并行跑会互相干扰——实测并行版本出现过一次 `ordinary-record-removal` 的 `无法唯一定位挂载根` 假失败，串行跑则 0 fail。

`lists-first-import` 的实际观测（`MOEKOE_RESULT.lists`，同一份数据在四个场景里一致）：

- `ready`：`accountId: "900000001"`，五个默认名 `列表 1..列表 5`，计数 `[2,0,0,0,0]`，`imported: {count: 2, skipped: 0}`。
- `open`：`started: 0`、`current: null`、`playing: false` —— **首次导入没有起播，也没有改动正在播的内容**。
- `browse`（点列表 3 的名字，空列表）：`browsing: 2`、`current: 0`、`effect: null`、媒体启动次数 `1 → 1`、`playing: true` —— **只浏览，不切歌、不打断**。
- `emptyHint`：`effect: {kind:'hint', hint:'列表为空'}`，启动次数 `1 → 1` —— **空列表只提示**。
- `browsedSongs: ["• A","• D"]`；`choose`：点 `D` → `effect: {kind:'play', hash:'D'}`、媒体启动 `["D"]`、宿主 `currentSong` 变成 `D`、当前列表仍是 `0` —— **点歌才把该列表设为当前列表并真的从头起播**。
- `afterNative`：先浏览列表 2（`browsing: 1`），再让宿主自己播 `A`；刷新后 `record: "A"`、`browsing: 1`、`current: 0` —— **原生播放更新当前列表的记录，浏览列表不被覆盖**。
- `renamed`：重命名列表 2 为「通勤」，作用于正在浏览的列表（`browsing: 1`）。
- 重载（重载前故意把宿主 `MusicQueue` 换成 `A,B,C`）：`afterReload.imported: null`、计数仍 `[2,0,0,0,0]`、名字仍是「通勤」、`panelsAfterReload: 1` —— **不重复导入**（否则列表 1 会变成三首），**名字持久化了**。
- `lists-account`：切到 `900000002` → `counts: [0,0,0,0,0]`、`current: 0`、`browsing: 0`（新账号五个空列表，不继承）；切回 `900000001` → `counts: [2,0,0,0,0]`、名字仍是「通勤」—— **按账号隔离，切回来恢复自己的数据**。
- `forgery`：同一页面里的脚本仍能直连 MAIN 能力层完成 `append`（`queueBefore ["A","D"]` → `queueAfter ["A","D","C"]`，且宿主因此真的开始播 `C`），多带一个字段的消息得不到应答。这是 #2 已记录的残留风险，本票没有消除，也不声称「认证成立」。
- `blockedRequests: 0`。

`writable-lifecycle` 的观测（空闲 45 s 让 Worker 被回收）：

- 空闲前 `{ok: true, instance: "<UUID>", answered: <n>}`，本次运行是 `68f054c4-d90f-41da-a56d-ed08b311adc5` / `16`；
- 空闲后 `{ok: true, instance: "<UUID>", answered: <n>}`，本次运行是 `66a90369-ea3d-4a98-b014-bb89fbcf316a` / `1` —— **实例令牌变了、应答计数归零，说明 Worker 确实重启过**；
- 重启后 `afterReload` 仍然读回五个列表、计数 `[2,0,0,0,0]`、名字「通勤」、`imported: null` —— **内存态丢了，持久化列表原样回来**。

**这些数字的性质**：`instance` 是 Worker 每次实例化时现生成的随机 UUID，**每轮都不一样**，所以测试只能断言「变了一个新值、且是字符串」，不能比对字面值，文档里也不该把它当固定值引用。`answered` 是本次会话里被应答的消息条数，取决于这一轮面板正好发了几次消息（探活、快照、open、save 的次数会随界面操作与轮询次数浮动），因此同样只是**本次观测值**，可观测量是「同实例内递增、换实例后归零」这个关系，不是具体数字。

这次探活一开始是失败的：面板发 `alive` 时没带账号标识，Worker 对**每个**动作都要求合法账号，于是回 `{ok: false, error: '账号标识无效'}`，`before.ok` 为 `false`。修法是让探活也带上当前账号（`worker({ action: 'alive', accountId: view.accountId })`），而不是放宽 Worker 的校验——「没有合法账号就没有任何动作」是这里要保的性质。

## 未登录 → 登录（「未登录不启用」的隔离实测）

fixture 页面现在可以用 `?signedout=1` 让宿主以**没有 `UserInfo`** 的状态启动（`sandbox.js`，测试替身），登录仍由测试脚本调用宿主自己的 `MoeData` Store 完成（`host.auth.setData({ UserInfo: { userid, nickname } })`，与 #2 的账号切换同一手段）。场景 `lists-signed-out` 的实测：

| 观测点 | 实际值 | 说明 |
| --- | --- | --- |
| `signedOut.panels` | `0` | 未登录时页面上**没有**列表面板（面板只在确认已登录后才挂载） |
| `signedOut.view` | `null` | 没有面板，也就没有视图 |
| `signedOut.nativePlay` / `nativeStarted` / `nativePlaying` | `{ok:true}` / `["A"]` / `true` | 宿主原生点播照常：媒体元素真的开始播这首 |
| `afterSignIn.accountId` | `"900000001"` | 登录后（页面**未**重载）面板才出现 |
| `afterSignIn.imported` | `{count:2, skipped:0}` | 登录那一刻导入该账号当时的宿主队列（`A`、`D`） |
| `afterSignIn.counts` / `songs` | `[2,0,0,0,0]` / `2` | 列表 1 收到两首，面板显示两首 |
| `otherAccount` | `900000002` → `counts [0,0,0,0,0]`、`current 0`、`browsing 0` | 全局标记已被第一个账号消耗，新账号只有五个空列表 |
| `afterReload` | `900000001` → `imported null`、`counts [2,0,0,0,0]` | 重新加载页面后状态仍正确：不重复导入 |
| `panelsAfterReload` | `1` | 只注入一个面板 |
| `blockedRequests` | `0` | fixture 没有发出被拦截的请求 |

「未登录不启用」是怎么实现的：能力层的 `snapshot` 在宿主没有账号时**如实回 `{ok:false, kind:'signed-out', error:'未登录'}`**，隔离层据此既不建列表、也不挂载面板、不接管任何播放入口；随后以 1 s 间隔轮询只读快照（隔离世界订阅不到页面 Store），一旦拿到账号就挂载面板并走首次导入。这条轮询只是兜底：真实客户端登录后多半会重载页面（新页面重新注入脚本），该路径未在真实客户端验证。



第一轮跑 `lists-first-import` 时断言失败，卡在「点了列表名之后 browsing 应该变成 2」：

```
Error: panel view never matched; last view {"ok":true,"accountId":"900000001","current":0,"browsing":2,"effect":{"kind":"hint","hint":"列表为空"},…}
clicks ["列表 3 (0)","从上次歌曲播放","* 列表 1 (2)"] dropped 1
```

`clicks` 说明三次点击都进了 DOM，`dropped 1` 说明有一次被面板自己丢掉了。原因是 `isolated.js` 的 `command()` 开头写着 `if (pending) return;` —— `pending` 本是能力层「等待应答」的槽位，却被当成「命令忙」的开关；上一次命令还在等 MAIN 侧应答时，用户的点击就被静默丢弃，界面上毫无反应。

修法是把命令**排队**（`let queue = Promise.resolve();` 每次 `queue = queue.then(...)`），先点的先生效。这不是测试脚手架的问题，而是用户真的会遇到的缺陷：连点两次「浏览」时第二次会消失。

## 本票没做到的部分

- **本地歌曲起播**只到「明确拒绝」为止。`addLocalMusicToQueue` 需要真实 `File`，插件按规格不持有文件，所以没有本地媒体的起播证据。
- **歌曲内秒数恢复**按 Out of Scope 未做：恢复只从该曲开头（#2 的 ordinary-restore 观测到 `currentTime` 从约 0.09 s 起增长；那个 0.09 s 是单次观测值，会随媒体解码时序小幅浮动，能判的是「从头开始」而不是某个固定读数）。
- **每列表独立播放模式、少于或多于五个列表、访客列表集、导入导出**均按 Out of Scope 未做。
- **并发写入仲裁**未做（已知限制）：两个页面同时写同一账号时**后写者覆盖**，本版不仲裁；单窗口应用不是真实场景，未在真实场景观察到这条路径，规格的 Testing Decisions 也未要求。
- **「未登录 → 登录」只在合成 fixture 上验证**：登录由测试脚本直接写宿主 `MoeData`，页面**没有重载**；真实客户端登录多半伴随重载（那条路径走的是普通的「启用时已登录」分支）。轮询兜底在真实客户端未验证。
- **登录瞬间队列内容**由规则决定：导入的就是**登录那一刻**宿主队列的快照。若宿主恢复队列晚于登录事件，导入结果只会包含当时已有的歌 —— 这一点在 fixture 里没有构造出「晚到队列」的时序，属待验证。
- **真实宿主 origin 未覆盖**：清单只匹配 `http://127.0.0.1/*`，生产页面的 `file://` 与 testnet/devnet origin 不在证据内（#2 已记录同一限制）。
- **面板只是验证载体**：它是原型 UI，不是最终交互形态；本票没有做与宿主原生菜单的整合。

## 重写 `writable-*` 断言之后的自查

`test/mv3-session.test.mjs` 的 `writable` 断言块是重写的（#2 的 `result.writable` 形状已不存在），逐条对照 #2（基线 `f0cf634`）：

| #2 的断言 | 现在 | 是否被削弱 |
| --- | --- | --- |
| `ready.accountId === '900000001'` | 保留（另有 `lists-*` 每一场景都断言） | 否 |
| `ready.generation === 1` | 删除 | **是**：端到端不再断言具体代次。代次语义改由 Worker 层直接断言（`a save with a stale generation is refused`、`a new account id starts a fresh generation`、`opening the same account again keeps its generation and its stored lists`）与 #2 的 `ordinary-account-stale` 覆盖 |
| `ready.first === 0` | 改为 `ready.imported` = `{count:2, skipped:0}`，重载后必须为 `null` | 否，更强（导入次数与重载不重导都可判） |
| `pageRuntime === false` | 保留 | 否 |
| `forgedAppend.ok === true` | 保留（`forgery.append.ok`） | 否 |
| `afterForgery === beforeForgery + 1` | 改为 `queueAfter` 精确等于 `[...queueBefore, 'C']` | 否，更强（原来只比长度） |
| `forgedMalformedAnswered === false` | 保留 | 否 |
| `clicked.added deepEqual ['online:B']` | 删除 | **是，但对应行为已不存在**：#2 的面板是「点一下往队列追加 B」，本票的面板不做追加（添加语义按规格 13 走别处）。「点击才产生写入」改由「点重命名 → 名字改了 → 重载后还在」覆盖 |
| `clicked.saved.ok === true` | 改为 `browse.save === null`（无保存失败要报告）+ 重命名后重载仍在 | 否 |
| `clicked.generation === 1` | 删除 | **是**，同上，代次下沉到 Worker 层测试 |
| `afterReload.generation === 1` | 删除 | **是**，同上；「重载不推进代次、不毁数据」由新增的 Worker 测试 `opening the same account again keeps its generation and its stored lists` 直接断言 |
| `afterReload.first === 1` | 改为 `afterReload.imported === null` 且计数仍 `[2,0,0,0,0]` | 否，更强 |
| `panelsAfterReload === 1` | 保留 | 否 |
| `blockedRequests === 0` | 保留 | 否 |
| lifecycle `before.first === 1` / `after.first === 1` | 改为 `before.ok` / `after.ok`（探活往返）+ 空闲之后的重载仍读回五个列表与计数 | 否：数据存活由「空闲后再重载」断言，比原来只看探活字段更直接 |
| lifecycle `after.generation === before.generation` | 删除，改为 `after.ok` + 实例令牌/应答计数的观察断言 | **是**：探活不再返回代次。同一性质由新增的 Worker 测试覆盖 |
| lifecycle `seconds >= 45`、`instance` 是字符串、同实例时应答计数递增 | 保留 | 否 |

结论：**三条「具体代次数字」的端到端断言被删掉**（它们锚在 `generation === 1` 这种脆弱常量上），代次性质改为在 Worker 层用更直接的方式断言并新增了一条「同账号重复 open 不推进代次」的测试；一条「面板追加歌曲」的断言随该行为一起消失。没有把任何「必须成立」降级成「允许不成立」的现象——新增的空列表提示、浏览不起播、点歌真起播、账号隔离、保存失败可见都是原来没有或更弱的断言。

## 守卫的变异验证

「测试能挡住破坏」不能靠读代码断言，只能靠把守卫删掉看测试会不会红。下面三个变异都是我本地重做的（纯 Node，不需要 Electron）：每次从 `mv3-writable/worker.js` 删掉一整行守卫，跑 `node --test` 的八个纯 Node 测试文件，记录失败的测试名，然后把文件恢复。

| 删除的守卫 | 行 | 结果 | 失败的测试名 |
| --- | --- | --- | --- |
| 代次校验 `if (root.active.generation !== message.generation) …` | `worker.js:288` | exit 1，77 pass / **3 fail** | `a save with a stale generation is refused and changes nothing`、`a new account id starts a fresh generation and does not inherit the old lists`、`a save the worker refuses is shown on the panel instead of disappearing` |
| 扩展身份校验 `if (!sender \|\| sender.id !== chrome.runtime.id) return false;` | `worker.js:301` | exit 1，79 pass / **1 fail** | `a sender that is not this extension is ignored` |
| 账号切换校验 `if (root.active.accountId !== message.accountId) …` | `worker.js:287` | exit 1，79 pass / **1 fail** | `a save for another account is refused` |

基线（不改任何东西）同一命令是 80 pass / 0 fail。三次都恢复原文后校验 `git status` 干净，且文件与 `git cat-file -p HEAD:prototypes/version-adapter/mv3-writable/worker.js` 逐字节相同（16 024 B）。

读法：这三条守卫各自至少有一条测试**直接**钉住（删掉就红），没有一条是靠别的测试「顺带」覆盖。代次那条红三处，是因为它的语义同时被 Worker 单元测试、会话测试和面板测试各观察了一遍。

## 复现

**全份测试只有一个入口：`npm run test:all`。** 它跑齐下面 10 个测试文件（纯 Node 规则测试 + `mv3-session` + `prepare-runtime`），任一项失败即非零退出。`npm test` 与 `node --test test/mv3-session.test.mjs` 都只是子集：`npm test` 不含隔离 Electron 与运行时准备，`node --test test/mv3-session.test.mjs` 不含纯 Node 规则测试。此前 `test/prepare-runtime.test.mjs` 只挂在 `npm run test:mv3` 下，用「`npm test` + 单跑 mv3」两条命令复核会漏掉它——这也是引入 `test:all` 的原因。

```powershell
Set-Location '.\prototypes\version-adapter'
$env:MOEKOE_TEST_ELECTRON = '<复制运行时目录>\MoeKoe Music.exe'
# 改了 test/mv3-electron.cjs 之后必须逐字节复制到副本入口
Copy-Item -LiteralPath 'test\mv3-electron.cjs' -Destination '<复制运行时目录>\resources\app\index.cjs' -Force
npm run test:all                                      # 全份：纯 Node + 隔离 Electron + 运行时准备
npm test                                              # 子集：纯 Node，约 0.3 s
node --test --test-name-pattern='the first enable files the host queue' test/mv3-session.test.mjs
node --test --test-name-pattern='browsing a list never starts|each account keeps its own|a signed-out enable|writable write needs' test/mv3-session.test.mjs
```

判定「真实开播」的依据是 Electron 的 `media-started-playing` 事件加上宿主 `player.currentSong` 的实际值，不是包装函数的返回值、不是队列数组顺序、也不是调用次数。

## 不能据此推断的部分

- 没有启动原安装客户端，没有真实账号、真实队列或真实音乐服务；`900000001`/`900000002` 与 `A/B/C/D` 都是合成数据。
- fixture 页面只覆盖 `http://127.0.0.1/*`；宿主主窗口的 `file://`（ASAR）页面与 testnet/devnet origin 不在本次证据内。
- 本地歌曲只能明确拒绝起播（插件不持有 `File`），未验证本地媒体真实播放。
- 「未登录不启用」在合成 fixture 上验证（登录由脚本写 `MoeData`、页面不重载）；真实客户端登录流程、登录伴随重载的路径、以及登录瞬间宿主队列是否已经恢复，均未验证。
- 多窗口并发写、跨设备同步、真实进程重启后的恢复未验证；两个页面同时写同一账号时后写者覆盖，本版不仲裁。
- 面板串行排队只是把「同一次点击被静默丢掉」这个缺陷修掉，不是并发写入仲裁。

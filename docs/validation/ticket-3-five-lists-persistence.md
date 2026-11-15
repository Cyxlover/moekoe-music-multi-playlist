# #3：每账号五个列表的持久化、切换与恢复播放

日期：2026-11-15。分支 `implement/ticket-3`，基线 `f0cf634`（集成分支 `integration/multi-playlist` 的 tip）。

结论：**五个列表的持久化、浏览与切换、点歌起播、记录恢复、账号隔离与保存失败可见，已在隔离 Electron 会话与纯 Node 测试中实际跑通。**这不是正式插件交付，也不是真实账号/真实客户端的验收；本轮全部使用合成账号、合成队列与本地模拟媒体。

## 结论分级

| 内容 | 级别 |
| --- | --- |
| 持久化文档结构、版本戳、字段边界拒绝、首次导入一次性标记、当前/浏览列表分离、代次拒绝旧写入 | 源码确认（`list-store.mjs`、`worker-bridge.txt`）+ 纯 Node 测试实测 |
| 面板只浏览、点歌才切换当前列表并真正起播、空列表只提示、宿主原生播放更新当前列表而不动浏览列表、重载不重复导入、账号切换互不继承 | 隔离 Electron 会话实测（下表） |
| 本地歌曲无法从插件侧起播，只能明确拒绝 | 源码确认（`addLocalMusicToQueue` 需要真实 `File`）；未做真实媒体验证 |
| 「未登录时不启用列表功能」 | 纯 Node 实测（`test/list-session.test.mjs`：`ready()` 返回 `signed-out`、任何列表 API 抛 `未登录`、播放器方法零调用、存储零写入）；**真实宿主里的未登录页面未验证** |
| 多设备/多窗口并发写同一账号 | 待验证，本轮只做了单页面串行写入 |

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

- 导入只发生在 `imported.done === false` 时：把宿主当时的队列整体归入**列表 1**，按 `source:id` 去重，并写 `imported = { done: true, accountId }`。因为标记是**全局一次性**的，之后出现的任何新账号都拿到五个空列表（与 ID7 一致），不会各自再导入一次。
- 导入不启动播放、不改宿主队列，只读取 `rawQueue()` 的快照。
- 「已导入」标记随列表文档一起持久化，因此页面重载、Worker 回收、进程重启都不会重复导入。

## 隔离实测

场景在 `prototypes/version-adapter/test/mv3-session.test.mjs`，驱动脚本 `test/mv3-electron.cjs` 跑在复制运行时的 `resources/app/index.cjs`。全部使用复制运行时，未启动原安装客户端。

| 场景 | 结果 | 耗时 |
| --- | --- | --- |
| `lists-first-import` | 通过 | 2 742 ms |
| `lists-choose` | 通过 | 2 593 ms |
| `lists-account` | 通过 | 2 978 ms |
| `writable-append` | 通过 | 2 765 ms |
| `writable-lifecycle` | 通过 | 48 061 ms（含 45 s 空闲） |

整份 `node --test test/mv3-session.test.mjs`：**57 tests / 44 pass / 0 fail / 13 skip**，两次运行 150 899 ms 与 150 276 ms（#2 交付时是 54 / 41 / 13 / 141 s；本票新增 3 条 lists 场景）。纯 Node 侧 `npm test`：**78 pass / 0 fail / 0 skip / 314.5 ms**（list-store 14 + adapter 19 + list-session 14 + isolated-session 3 + runtime-preflight 1 + writable-worker 14 + isolated-lists 9 + isolated-panel 4）。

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

- 空闲前 `{ok: true, instance: "68f054c4-d90f-41da-a56d-ed08b311adc5", answered: 16}`；
- 空闲后 `{ok: true, instance: "66a90369-ea3d-4a98-b014-bb89fbcf316a", answered: 1}` —— **实例令牌变了、应答计数归零，说明 Worker 确实重启过**；
- 重启后 `afterReload` 仍然读回五个列表、计数 `[2,0,0,0,0]`、名字「通勤」、`imported: null` —— **内存态丢了，持久化列表原样回来**。

这次探活一开始是失败的：面板发 `alive` 时没带账号标识，Worker 对**每个**动作都要求合法账号，于是回 `{ok: false, error: '账号标识无效'}`，`before.ok` 为 `false`。修法是让探活也带上当前账号（`worker({ action: 'alive', accountId: view.accountId })`），而不是放宽 Worker 的校验——「没有合法账号就没有任何动作」是这里要保的性质。

## 实测中修掉的一个缺陷：面板静默吞点击

第一轮跑 `lists-first-import` 时断言失败，卡在「点了列表名之后 browsing 应该变成 2」：

```
Error: panel view never matched; last view {"ok":true,"accountId":"900000001","current":0,"browsing":2,"effect":{"kind":"hint","hint":"列表为空"},…}
clicks ["列表 3 (0)","从上次歌曲播放","* 列表 1 (2)"] dropped 1
```

`clicks` 说明三次点击都进了 DOM，`dropped 1` 说明有一次被面板自己丢掉了。原因是 `isolated.js` 的 `command()` 开头写着 `if (pending) return;` —— `pending` 本是能力层「等待应答」的槽位，却被当成「命令忙」的开关；上一次命令还在等 MAIN 侧应答时，用户的点击就被静默丢弃，界面上毫无反应。

修法是把命令**排队**（`let queue = Promise.resolve();` 每次 `queue = queue.then(...)`），先点的先生效。这不是测试脚手架的问题，而是用户真的会遇到的缺陷：连点两次「浏览」时第二次会消失。

## 本票没做到的部分

- **未登录**只有纯 Node 证据。fixture 页面始终处于登录态，因此「登录前打开插件、之后再登录」这条真实路径没有在隔离 Electron 里跑过。
- **本地歌曲起播**只到「明确拒绝」为止。`addLocalMusicToQueue` 需要真实 `File`，插件按规格不持有文件，所以没有本地媒体的起播证据。
- **歌曲内秒数恢复**按 Out of Scope 未做：恢复只从该曲开头（实测 `currentTime` 从 0.09 s 起增长，与 #2 的 ordinary-restore 一致）。
- **每列表独立播放模式、少于或多于五个列表、访客列表集、导入导出**均按 Out of Scope 未做。
- **并发写入仲裁**未做：`active.generation` 只区分「活动账号切换」，两个页面同时写同一账号仍是后写者覆盖。
- **真实宿主 origin 未覆盖**：清单只匹配 `http://127.0.0.1/*`，生产页面的 `file://` 与 testnet/devnet origin 不在证据内（#2 已记录同一限制）。
- **面板只是验证载体**：它是原型 UI，不是最终交互形态；本票没有做与宿主原生菜单的整合。

## 复现

```powershell
Set-Location '.\prototypes\version-adapter'
$env:MOEKOE_TEST_ELECTRON = '<复制运行时目录>\MoeKoe Music.exe'
# 改了 test/mv3-electron.cjs 之后必须逐字节复制到副本入口
Copy-Item -LiteralPath 'test\mv3-electron.cjs' -Destination '<复制运行时目录>\resources\app\index.cjs' -Force
npm test                                              # 纯 Node，约 0.3 s
node --test --test-name-pattern='the first enable files the host queue' test/mv3-session.test.mjs
node --test --test-name-pattern='browsing a list never starts|each account keeps its own|writable write needs' test/mv3-session.test.mjs
```

判定「真实开播」的依据是 Electron 的 `media-started-playing` 事件加上宿主 `player.currentSong` 的实际值，不是包装函数的返回值、不是队列数组顺序、也不是调用次数。

## 不能据此推断的部分

- 没有启动原安装客户端，没有真实账号、真实队列或真实音乐服务；`900000001`/`900000002` 与 `A/B/C/D` 都是合成数据。
- fixture 页面只覆盖 `http://127.0.0.1/*`；宿主主窗口的 `file://`（ASAR）页面与 testnet/devnet origin 不在本次证据内。
- 本地歌曲只能明确拒绝起播（插件不持有 `File`），未验证本地媒体真实播放。
- 未登录不启用只有纯 Node 证据（见上表）；多窗口并发写、跨设备同步、以及真实进程重启后的恢复都未验证。
- 面板串行排队只是把「同一次点击被静默丢掉」这个缺陷修掉（见下），没有做并发写入仲裁：两个页面同时写同一账号时仍是后写者覆盖。

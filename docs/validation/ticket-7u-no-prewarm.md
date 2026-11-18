# 票 #31（7u）验证记录：取消封面后台预热

分支 `implement/ticket-31`，基线 `6ff0a79`（集成分支 `integration/multi-playlist` 的 tip），本轮 tip 见文末。分级：【真】真机实测、【隔离】隔离环境（vm 里的生成物 + 桩宿主）、【规则】纯规则单测、【源码】读源码得出。

本票只做一件事：**删掉 #27 加的封面后台预热，封面只在真正播放某一首时才按需取。**

## 1. 现场与决定

#27（7s）为了「列表页也有封面」加了两条路径：播放时取一张（`perform()` 里的 `coverOf`），以及**后台预热**（`prewarm()`：串行、每条间隔 `PREWARM_GAP_MS = 350`、一轮最多 `PREWARM_MAX = 50`）。

【真】票 #30 的真机观测：打开一个 **491 首、尚未预热**的列表，插件连发 **约 49 次** `/privilege/lite`，**持续约 53 秒**。也就是用户一进列表、什么都没播，后台就按 350 ms 一节拍把接口打满近一分钟。

用户 2026-11-17 的决定：**只在播放时读取就行了**。于是本票删掉预热，只留播放路径。

这是**有意接受的功能退让**：没播放过的歌在宿主列表页仍然是占位音符，直到它被播放过一次（播放时取到的封面会写进缓存并随 `img` 交给宿主）。换掉的是「进列表就打一分钟接口」。

## 2. 改动范围

| 位置（基线行号） | 做了什么 |
| --- | --- |
| `prototypes/version-adapter/isolated-lists.mjs:51` `PREWARM_GAP_MS = 350` | 删 |
| `prototypes/version-adapter/isolated-lists.mjs:52` `PREWARM_MAX = 50` | 删 |
| `prototypes/version-adapter/isolated-lists.mjs:130` `function prewarm()` | 整段删；连带删掉它专用的调度状态 `warmKey` / `warmRun` / `warmTimer` / `closed` / `sleep` 与 `warmSignature()` |
| `prototypes/version-adapter/isolated-lists.mjs:506` 导出对象里的 `prewarm` | 删；`cover` 成为最后一个导出，并就近注明「#31 之后唯一的调用点是播放路径」 |
| `prototypes/version-adapter/isolated-lists.mjs` `signOut()` / `close()` | `signOut()` 里作废旧轮的 `warmKey = null; warmRun += 1;` 删；`close()` 从「标记 closed + 作废 + 清定时器」回收成 `async close() { await session.close(); }` |
| `prototypes/version-adapter/mv3-writable/isolated.js:373` | 删 `if (ui && typeof ui.prewarm === 'function') { try { ui.prewarm(); } catch { /* 预热不影响渲染 */ } }`（整段，位于 `paint()` 末尾） |
| `prototypes/version-adapter/mv3-writable/lists-bundle.js` | **重新生成**（`node prototypes/version-adapter/mv3-writable/build-isolated.mjs`），没有手改；生成后 `prewarm|PREWARM|warmSignature|warmRun` 在包内 0 命中 |
| `prototypes/version-adapter/test/isolated-lists.test.mjs` | 从 `// ---- 票 #27（7s）：后台预热 ----` 起整段删（`prewarmSeed()`、`fakeClock()`、三条预热用例、只给它们用的本地/云盘夹具常量），950 → 834 行 |
| `prototypes/version-adapter/test/isolated-panel.test.mjs` | 收掉为预热加的夹具（`timerLog` 及其返回项、`clearCoverCalls`、`ui.step()`、多轮 `flush` 尾巴「应答 → setImmediate」×4）与那条「画列表就会开始预热」的用例；`coverPosts() === 2` 改回 `1`；**新增**一条反向用例和两处云盘断言（见 §4） |

**保留不动**（票面点名的四条）：

- `coverFor(hash, name, source)` 与它第一行的 `if (source !== 'online') return null;`；
- `perform()` 里的 `const img = await coverOf(item)`；
- `COVER_BUDGET_MS = 600`（播放路径的预算）；
- 只对 `source === 'online'` 取图；超时/网络失败**不写负缓存**。

`isolated-lists.mjs` 净减 48 行（487 → 439），`lists-bundle.js` 89961 → 88028 B（LF 字节）。整票 diff：5 个文件、+50 / −282 行。

**为什么接线那一处也一起删**：`ui.prewarm` 是隔离层对面板的唯一预热入口，留着调用只会变成无声 no-op（`typeof === 'function'` 守卫会吞掉它），下一个人会以为预热还在。

## 3. 红 → 绿

按流程先写用例并单独提交（`test(7u)`），再改实现（`fix(7u)`）。

| 用例 | 先红？ | 红原文（摘） | 绿 |
| --- | --- | --- | --- |
| `browsing lists asks for no covers at all: fetching happens only when a song is played`（`prototypes/version-adapter/test/isolated-panel.test.mjs`） | 是 | `AssertionError [ERR_ASSERTION]: 画列表/切列表一条取图请求都不许发` / `actual: [ { hash: 'P1', name: 'P1' }, { hash: 'P4', name: 'P4' }, { hash: 'P2', name: 'P2' } ]` / `expected: []` | `node --test test/isolated-lists.test.mjs test/isolated-panel.test.mjs` → **tests 97 / pass 97 / fail 0** |

那条 `actual` 里的三条 hash 正好就是被点开那两页列表里的在线歌（`P1`/`P2`/`P3` 与 `P4`；`P2` 出现是因为切回列表 2 又画了一次），说明这些请求**只可能来自预热**——用例自己把证据写在了失败信息里。

## 4. 验收核心：反向用例与三类保留断言

票面要求的反向用例（本票验收核心）：

> 画列表 / 切列表 / 打开含本地歌的列表 → **不产生任何 `cover` 请求**。

`browsing lists asks for no covers at all` 用真实的点击顺序走「列表 2（三首在线）→ 列表 3（本地歌 + 在线歌）→ 列表 1 → 列表 2」，每一步都 `await list.click(); await ui.flush();`，然后四条断言：

1. `ui.coverCalls` 深等于 `[]`（能力层的 `cover` 一次都没被叫）；
2. `ui.coverPosts()` 为 `0`（连消息都没发到 MAIN 那一侧）；
3. `ui.covers()` 为 `undefined`（没播放就不许有缓存写入，也包括不许写负缓存）；
4. `outputOf(ui.box)` 为空串（不写结果行）。

断言分两层（`coverCalls` 与 `coverPosts`）不是冗余：只数发出去的那一侧，分不清「根本没走这条路」与「走了但没发出去」。

收夹具时**逐条复核过**这三类必须留住的断言，它们都还在：

| 类别 | 钉住它的用例 |
| --- | --- |
| 点歌必须取图 | `a fetched cover is stored in its own key and handed to the host`（`coverCalls` 恰好 `[{hash:'Z',name:'Z'}]`、`plays[0].img === COVER_URL`、`timerScheduled.includes(600)`）；`a cached cover reaches the host without another fetch` |
| 超时不写负缓存 | `a cover that never answers (over the 600ms budget) still plays, quietly`（`covers()` 仍是 `undefined`、`plays` 成功、结果行为空） |
| 本地 / 云盘不发请求 | `playing a local song never asks for a cover: that path has its own metadata`（本地）；`a cloud entry is played through the cloud source and stays distinct from the same online hash` 里**新加**的两条（`coverPosts() === 0`、`coverCalls` 为空） |

云盘那两条是这次补的：删掉预热用例后，「云盘不发请求」原来只剩预热那条链路上的证据，而那条链路已经不存在了；不补，`coverFor` 的来源守卫在云盘一侧就没有用例守着。

**`isolated-lists.test.mjs` 里那个 350 ms 假时钟一并删了**（`fakeClock()` 与 `timerLog` 只服务于预热节奏）。播放路径的 600 ms 预算不靠它：`ui.timerScheduled` 记的是 `setTimeout` 的入参，仍然钉着 600。

## 5. 变异实验

两个变异各只改一处，跑完立刻 `git checkout HEAD -- …` 还原，用 `git hash-object` 核对回原 blob 后才继续。

| 变异 | 内容 | 结果 |
| --- | --- | --- |
| **a** 把预热加回去 | `git checkout 6ff0a79 -- prototypes/version-adapter/isolated-lists.mjs prototypes/version-adapter/mv3-writable/isolated.js`（实现 + `paint()` 里的调用一起还原） | 反向用例 **1 红**：`AssertionError [ERR_ASSERTION]: 画列表/切列表一条取图请求都不许发` / `actual: [ { hash: 'P1', name: 'P1' }, { hash: 'P4', name: 'P4' }, { hash: 'P2', name: 'P2' } ]` / `expected: []` |
| **b** 去掉来源守卫 | 删 `coverFor` 第一行 `if (source !== 'online') return null;` | 本地歌用例 **1 红**：`AssertionError [ERR_ASSERTION]: 本地歌一次取图都不许发` / `actual: 1` / `expected: 0` |

还原后核过：`isolated-lists.mjs` blob `660477585f7c274ccddd21d412e3ced3f44a1902`、`isolated.js` blob `7ad855a7fd08025919fbfe09e0a32b152a9f8d69`，均等于 HEAD；`git status` 干净。

**变异 a 的一个附带发现**（记下来供以后参考）：如果只把 `paint()` 里那行调用加回去、不恢复 `prewarm` 实现，用例**不会红**——`typeof ui.prewarm === 'function'` 的守卫会让它静默跳过。也就是说这类守卫会把「实现被删、调用还在」藏成无声 no-op。这次能抓住，是因为反向用例钉的是**行为**（一个请求都不许发），不是「有没有那行代码」。

## 6. 全量回归

前置与历次相同：`prototypes/version-adapter/test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧 SHA-256 均 `C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`（本轮实测相等，无需再次复制）；复制运行时下 `MoeKoe Music` / `electron` 进程数为 **0**（机器上另有 5 个 `MoeKoe Music` 进程，全部来自 `E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe`，是用户自己的客户端，按纪律没有按名字/路径结束任何进程）；前台串行，`--test-concurrency=1`。

| 时点 | tests | pass | fail | skip | 命令 |
| --- | --- | --- | --- | --- | --- |
| 基线 `6ff0a79`（本轮实测：`git checkout 6ff0a79 -- .` → 跑 → 还原） | 369 | 356 | 0 | 13 | `npm run test:all`（前台，`duration_ms` 195029.5625） |
| 本票 `725bc4b` | **366** | **353** | **0** | **13** | `npm run test:all`（前台，`duration_ms` 208721.4172） |

369 → 366 的账目：**−4 +1**。删掉三条预热用例（`prewarming takes one cover at a time…`、`switching lists stops the old prewarm round…`、`prewarming skips songs that can never have a cover…`）与面板那条 `browsing a list starts warming covers in the background…`；新增一条反向用例。fail 仍为 0，skip 仍是既有的 13 条。

`npm run test:all` 必须带 `MOEKOE_TEST_ELECTRON`，否则 `test/mv3-session.test.mjs` 与 `test/prepare-runtime.test.mjs` 会以 `AssertionError [ERR_ASSERTION]: Set MOEKOE_TEST_ELECTRON to the isolated runtime copy` 整体失败（本轮第一次跑就撞上了，49 条 0.1 ms 级失败，不是产品问题）；`npm run test` 不含这两个 mv3 文件，不受影响。

## 7. 生成物与打包

判定生成物与源码一致**只用 `git hash-object` 的 LF blob**（仓库 `core.autocrlf=true`，工作树是 CRLF；磁盘 SHA-256 会把换行差异误判成内容差异）。

**`build-main.mjs` 本轮没有重跑**，理由：`git diff 6ff0a79 -- prototypes/version-adapter/adapter.mjs prototypes/version-adapter/mv3-writable/capability-main.js prototypes/version-adapter/mv3-writable/build-main.mjs` 为空——`adapter.mjs` 一个字没动，`capability-main.js` 也就没有可重建的东西（它在本票里是不变量，见下表）。只重跑了 `build-isolated.mjs`（`lists-bundle.js`）与 `build-package.mjs`。

| 条目 | 包内字节 | 包内 SHA-256 | HEAD blob（`git hash-object`） |
| --- | --- | --- | --- |
| `manifest.json` | 783 | `fb53bdd25529e644a4e5df18d5cd9f25f466b28b0144a521ca9dc26e63bc1766` | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` |
| `panel.css` | 12037 | `1e9ae40661565165760b518c5b4a1279cad364de29a00a8cb2db85acb9bea4db` | `dbc51102960e11badc156e5eed67ae515f4df22a` |
| `worker.js` | 36947 | `ea6be2321e84378bd37eb9585eb34ae4bc4103d6f3c3942aab0323dd93a80645` | `8c7db00e2c0e11fe521189735d5fb33f69b0e14e` |
| `lists-bundle.js` | 88028 | `e7ebabf8b875e04bdeb425cd4534d899411e20f7752ef71d592bd5fe912de4fb` | `1add82b5c6115821e47987b58bdea1a7f846c5ba` |
| `isolated.js` | 52002 | `306d3ab3acc23a52b8a8d92bc6f7700a901cbfe8c8124e40c87d66871664eb3a` | `7ad855a7fd08025919fbfe09e0a32b152a9f8d69` |
| `capability-main.js` | 41496 | `9f08477c4c0a713a987fd674696956d6bcdd1f5336ca2662871bc392638fbadb` | `d339891b506ed07deb48c6d617df230b7d657908` |

包：`C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`
- **82766 B**，ZIP SHA-256 `0FA5ADD53BBC27EAF3AA77C2278910B2D18DD1276317B8361B14DF70D9FC2E00`
- `node verify-package.mjs <zip>` → `ok: true`、`errors: []`
- **连跑两次字节完全相同**（第二次输出到 `C:\Users\USER\.codex\scratch\moekoe-package-run2\`，同为 82766 B / `0FA5ADD5…`），说明打包是确定性的

改动前的包（票面写的 `83349 B / C7510A01…`）：盘上没有这个文件（上一轮交付后没有留原件），所以**从基线 `6ff0a79` 的生成物重建了一份**核对：

- `git checkout 6ff0a79 -- prototypes/version-adapter/mv3-writable/` → `build-package.mjs --out …\moekoe-package-baseline31` → **83349 B / `C7510A01A8983BDA8EEC4450B33393C155B0843AB850938247459AE36A5AB42C`**，与票面数字逐字节吻合；随后 `git checkout HEAD -- prototypes/version-adapter/mv3-writable/` 还原并核过 blob。
- 已归档为 `C:\Users\USER\.codex\scratch\moekoe-package-archive\moekoe-multi-playlist-1.0.0.baseline-6ff0a79-before-7u.zip`。

## 8. 没做 / 没改

- **没有改播放路径**：`perform()`、`coverOf()`、`coverFor()` 的实现与预算一个字没动，只删了「看一眼列表就后台取图」这件事。
- **没有碰 `cover-store.mjs`**：`SCHEMA_VERSION` 仍是 1，`covers` 缓存与 TTL 规则不变。
- **没有改 `adapter.mjs` / `capability-main.js` / `worker.js`**（见 §7 的 blob 表：三者与基线一致）。
- **没有在面板 UI 里显示封面**（7s 已按用户口径撤掉，本轮也没有加回来）。
- 没动 `E:\酷狗音乐概念版\` 下任何文件；没有关任何既有进程；不 push、不建 PR、不做 gh 写、不关票。

## 9. 未验证边界与残余风险

- **本轮没有真机复测**。「打开 491 首列表不再连发 49 次请求」这个结论，一侧来自 #30 的真机观测数字，一侧来自本轮【隔离】的反向用例（一个请求都不发）。真机上「进列表后网络面板确实安静了」仍需下一轮真机确认。
- **没播放过的歌在宿主列表页仍没有封面**（占位音符）。这是本票接受的取舍，不是缺陷；但如果用户之后想要「列表页也全都有封面」，唯一合规的办法是回到某种预热——那会重新引入本票删掉的问题，需要重新决策（例如只在需要时按可见范围取图）。
- **缓存补齐变慢**：以前一轮预热能把 50 首的封面提前放进缓存，现在只有被播放过的歌才有。缓存上限 2000、TTL 规则不变，命中率会低于 #27 的记录。
- **夹具层面少了一条 350 ms 节奏的证据**：`fakeClock()` 随预热用例删掉，仓库里不再有用例观察「串行 + 间隔」。这不是回归，预热已不存在；记在这里是为了以后有人翻到 7s 文档 §5 的 M4/M5 时知道那条链路已经没了。
- 隔离面板夹具的假时钟仍然是「一步到底」，所以 7s §5 M2（0 预算不可观测）的结论对播放路径依然成立。

## 10. 教训

- **`typeof x === 'function'` 守卫会把「实现被删、调用还在」藏成无声 no-op。** 变异 a 一开始只加回调用，用例不红，因为守卫直接跳过了。反向用例必须钉行为（一个请求都不许发），不能钉「那行代码在不在」。
- **删调用点时要把「为什么留着它」的注释一起删掉。** `paint()` 末尾那句 `/* 预热不影响渲染 */` 在预热消失后是误导：它会让下一个人以为这里本该有个预热调用。
- **反向用例要同时看两侧。** 只断言 `coverCalls` 为空，分不清「没走这条路」与「走了但没发」；`coverCalls` + `coverPosts` + 缓存 + 结果行四条一起断，才能说清「什么都没发生」。

## 11. 提交清单

```
725bc4b fix(7u): 删掉封面后台预热，封面只在播放那一刻按需取
7f952f9 test(7u): 画列表不许取封面，取图只发生在播放那一刻
```

文档提交（`docs(7u): …`）在本文件写完之后，见仓库 `git log` 的下一笔。

# 票 #36（7x4）验证记录：播放全部时的陈旧选取器

分支 `implement/ticket-36`，基线 `6f2a45b`（集成分支 `integration/multi-playlist` 的 tip），本轮 tip 见文末。分级：【真】真机实测、【隔离】隔离环境（vm 里的生成物 + 桩宿主）、【规则】纯规则单测、【源码】读源码得出。

本票修一件事：**宿主「播放全部」分批入队时，选取器停在第一拍的数字上不走了；用户照着它点确认，覆盖用的是一份已经不存在的队列。**

## 1. 现场与目标

用户报（票面原文）：歌单详情页点「播放」，页面标题写「歌曲列表（338）」，右下角浮层写「用这 **59** 首整份覆盖它」；再点一次才对。要求先钉死机制再改代码，并且**不许为了让数字好看而放宽条目校验**。

【源码】宿主 `addPlaylistToQueue(e, n=false)`（`dist/assets/index-8oha73DT.js` 偏移 417503）先 `t.clearQueue()` 再 `t.queue = a`，两次写在同一 tick；`MusicQueue.setQueue` 全 bundle 只有 store 定义与 `QueueList` 删歌两处，宿主从不通过它做整体替换。也就是说插件能观测到的只有「队列突然整体变成另一份」，没有任何事件告知它「这份还没长完」。

【真】E4 采样（100 ms 一拍、372 拍，留档 `moekoe-7x5-dumps/e4c-playlist-play.json` 与三张截图）：点「播放」后队列分两批换，**332 → 60（t=16847 ms，前一拍 t=16755 还是旧队列）→ 94（t=17111 ms）**；`MusicQueue.getQueue()` 与 `localStorage['MusicQueue']` 同步变化（60/60、94/94），store 与 localStorage 没分叉。

【真】59 条 key **恰好是当时队列的前 59 条前缀**，顺序完全一致、逐条相等 —— 是**前缀快照**，不是 `entryShape` 丢弃（校验没有问题）。最严重的是这个浮层从 18:02 挂到 18:40，中间队列换成 60、94，提示文字一直是「用这 59 首整份覆盖它」。

结论：问题不在校验，在**浮层与队列之间的时间差**。三处要一起修：数字要跟着队列走、队列换了以后旧 key 不许还能写、观测不能被「已经有待办」挡住。

## 2. 改动范围

| 位置（本轮行号） | 做了什么 |
| --- | --- |
| `prototypes/version-adapter/list-store.mjs:277` | `adoptPlan()` 里形状不合格的条目**计数**：`let skipped = 0;` / `if (!item) { skipped += 1; continue; }`，四个返回分支都带 `skipped`。**校验一个字没放宽。** |
| `prototypes/version-adapter/adapter.mjs:539` | `adoptQueue()` 的四个返回（`too-many` / `conflict` / `empty` / `adopted`）都带上 `skipped: plan.skipped`，让面板能说「其中 N 首数据不全，已跳过」 |
| `prototypes/version-adapter/isolated-lists.mjs:250` | `noteQueue()` 新增 6 行：浮层已有待办时，队列一变就把待办换成当前这一份（`pendingAdopt = { key: seen.key, lease: pendingAdopt.lease }`）。**只更新已有待办，绝不新建** —— 单曲插入仍然不弹 |
| `prototypes/version-adapter/mv3-writable/isolated.js:712` | `queueTick()` 删掉 `if (adoptOffer && !isVoided(adoptOffer.key)) return;`（浮层开着也要继续观测） |
| `prototypes/version-adapter/mv3-writable/isolated.js:725` | 新增 `else if (adoptOffer && !isVoided(adoptOffer.key))` 分支：这一份已经不是待确认的替换了，就把浮层连同旧数字一起撤掉 |
| `prototypes/version-adapter/mv3-writable/lists-bundle.js` | **重新生成**（`node mv3-writable/build-isolated.mjs`），没有手改 |

**没有改的**（票面点名）：`entryShape` / `listShape` / `LIMITS.items` 的校验强度；`adoptPlan` 的去重与超限整份拒绝；`classifyQueue` 四个类别；`adoptQueue` 上的 key 复查（`adapter.mjs:537` 那句 `if (typeof key === 'string' && key !== '' && queueKey(entries) !== key) throw new Error('队列已变化：拒绝同步')` 是本票之前就有的保护，本票只做变异验证，不动它）。

**为什么不去做「等稳定」（同一 key 连续两次观测、间隔 ≥300 ms 才认）**：试过两版，代价都不可接受 —— 第一版改在会话层，`isolated-panel` + `isolated-lists` 97 条里 9 红（8 条既有用例回归）；第二版改成面板侧补拍，靠 `commandDepth` 判断「命令落地了再补一拍」，但命令落地那一刻 `view` 已经过期，必然误排，红由 2 变 4。真机上「多一首」那一拍（59 → 60）是 `classifyQueue` 的 `insert`，不是 `replace`，任何以 `replace` 为锚的稳定判定都会漏掉它。最终按用户要求改成「先弹、数字跟着活」：浮层一出现就给出当时那份，之后每一拍都刷新，确认时按 key 复查兜底。

## 3. 三处现场

1. **陈旧浮层（E4）**：332 → 60 → 94 三拍，浮层停在 59。修法见上表后两行 —— 观测不再被待办挡住，`noteQueue()` 每拍把待办换成当前这份，`paintAdopt()` 就地重画 N 与五个列表数字，浮层保持开着不打断用户。
2. **单曲插入后 key 不跟**：真机上 59 → 60 是「多一首」，`classifyQueue` 判 `insert`，不走 `replace` 分支。改之前 `pendingAdopt.key` 停在这一份旧的 key 上，浮层显示 60、点确认却被自己的 key 复查拒掉 —— 用户看到的是正确队列、得到的是拒绝。这一条是变异 2 抓出来的（见 §5）。
3. **旧 key 确认必须被拒**：浮层打开后队列又整份换了（用户手快，面板还没观测到），此时点确认必须拒绝，且目标列表与存储**零写入**。这条保护本来就在，本票只把它钉成用例。

## 4. 红 → 绿

| 用例（`prototypes/version-adapter/test/isolated-panel.test.mjs`） | 修前 | 修后 |
| --- | --- | --- |
| `a queue change that lands while an observation is in flight is not swallowed` | 红：`AssertionError [ERR_ASSERTION]: 在飞观测期间换的新队列被吞掉了：选取器再也没弹` | 绿 |
| `a refused adoption is explained in Chinese, refreshes the five counts and the N, and keeps the picker open` | 红：`AssertionError [ERR_ASSERTION]: 弹窗留在原地…` | 绿 |
| `confirming with the key of a queue that has already grown is refused and writes nothing` | 一次就绿（key 复查本就在） | 绿 |
| `confirming after the queue gained exactly one song adopts that grown queue, not the one on screen` | 见 §5 变异 2 | 绿 |
| `confirming after the queue grew in steps adopts the final full queue in order` | 一次就绿（60 → 94 是 `replace`，走 replace 分支） | 绿 |

`prototypes/version-adapter/test/isolated-lists.test.mjs` 另有两条：`a picker left open over a growing queue keeps its numbers live, up to the full count`（59 → 60 → 94，每拍 `offer.count` 跟着走，全程零写入；最后确认写进 94 首且其余四列表 `[2,1,1,2]` 不动）、`confirming with the key of a queue that already changed writes nothing at all`（旧 key 确认 → `ok:false`、`kind:'stale'`、`error:'队列已变化：拒绝同步'`、零写入）。

条数：`list-store` 23 → 23（只补断言里的 `skipped`）、`adapter` 29 → 29（同上）、`isolated-lists` 35 → 37（+2）、`isolated-panel` 62 → 65（+3）。合计 **+5 条**。

全量：`npm test` → **tests 308 / pass 308 / fail 0 / skipped 0**（基线 196；本轮起点 305）。

## 5. 变异验证（证明用例不是空断言）

**变异 1**：删掉 `prototypes/version-adapter/adapter.mjs:537` 的 key 复查那一行。

- `node --test test/isolated-panel.test.mjs` → `tests 64 / pass 59 / fail 5`。
- 红的五条：`confirming with the key of a queue that has already grown is refused and writes nothing`、`a refused adoption is explained in Chinese, refreshes the five counts and the N, and keeps the picker open`、`a refused adoption stops occupying the state line after the next successful command`、`a refusal line in the output row is cleared by the next successful command`、`the output row explains a refusal in readable Chinese`。
- 目标条原文：`AssertionError [ERR_ASSERTION]: 用旧 key 确认必须被拒，不许把 94 首写进列表`。
- 还原：`git checkout -- prototypes/version-adapter/adapter.mjs`。

**变异 2**：删掉 `prototypes/version-adapter/isolated-lists.mjs` 的 `noteQueue()` 里换 key 那 6 行。

- **第一次跑是全绿：`tests 64 / pass 64 / fail 0`，一条都没红。** 这是本票最有价值的负面结果：当时那条 `confirming after the queue grew in steps adopts the final full queue in order` 里 60 → 94 长度差 34，`classifyQueue` 判 `replace`，走的是 `if (seen.kind === 'replace' …) pendingAdopt = { key: seen.key, lease: currentLease() }`，key 自己又刷新了一遍 —— 于是那 6 行被这条路径完全盖住，用例根本没绑到它们。
- 被遮住的正是真机那条路径：59 → 60 是 `insert`，不走 replace 分支。删掉 6 行之后，浮层显示 60、key 还停在 59，点确认被自己的 key 复查拒掉。
- 据此补了一条绑定用例 `confirming after the queue gained exactly one song adopts that grown queue, not the one on screen`（59 → 60 直接点确认，必须写进 60 首且逐条同序）。在变异仍在的情况下重跑：`tests 65 / pass 64 / fail 1`，红的正是这条，原文 `AssertionError [ERR_ASSERTION]: 看到 60 就该同步进去 60 首，不许按旧的 59 首被拒` / `3 !== 60`（列表 3 仍是原来的 D、E、F 三首，一个字段都没写进去）。
- 还原：`git checkout -- prototypes/version-adapter/isolated-lists.mjs`，`tests 65 / pass 65 / fail 0`。

两处还原后 `git status --porcelain` 分别为「仅测试文件改动」与「空」。这一轮也顺带说明了一件事：**变异全绿时不能假设用例有效**，得先问「这条用例到底走的是哪个分支」。

## 6. 生成物与打包

- `node prototypes/version-adapter/mv3-writable/build-isolated.mjs` 重跑后 `git status --porcelain` **为空** —— 生成物与源文件已同步（`lists-bundle.js` 的最新一次变化已含在本轮 `60e8e86` 里）。
- 生成物 blob 与 `HEAD:` 一致（`git hash-object` 两路同值）：`lists-bundle.js` = `8d1fc06d0e5bf19c5fd0f0801602859ccab4700ac9771670d50cffeee1972e05`、`worker.js` = `3fc0560a76879199306191157d4dec4eeaeddeeca555edf0990827a1b5994f27`、`isolated.js` = `4d5803f298beafd78a274ac659e16dfe8cee7090c08393c36dd1744415fa4288`、`panel.css` = `1e9ae40661565165760b518c5b4a1279cad364de29a00a8cb2db85acb9bea4db`、`capability-main.js` = `9f08477c4c0a713a987fd674696956d6bcdd1f5336ca2662871bc392638fbadb`、`manifest.json` = `fb53bdd25529e644a4e5df18d5cd9f25f466b28b0144a521ca9dc26e63bc1766`。
- 旧包归档：`C:\Users\USER\.codex\scratch\moekoe-package-archive\moekoe-multi-playlist-1.0.0.before-7x4.zip`，**83770 字节 / SHA-256 `9D808A5A2A8F1B731C4A1955986D086A3F6046BA37C9D389CE8BB421F8A64730`**。
- 新包 `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`：**83686 字节 / SHA-256 `930053cdfeefbe51c289e3b369cb01f5d871ed16d8ca227769931b20dab17efa`**；`verifyPackage()` → `ok: true`、`errors: []`。
- 六条目与 `git cat-file blob HEAD:` 逐字节相同（zip / blob 字节数）：`manifest.json` 783/783、`panel.css` 12037/12037、`worker.js` 37267/37267、`lists-bundle.js` 89189/89189、`isolated.js` 52670/52670、`capability-main.js` 41496/41496。`PACKAGE_ENTRIES` 仍是 6 项，未新增运行时文件。

## 7. 证据分级

- 【规则】`list-store` 的 `skipped` 计数：条目形状不合格时只计数、不放宽校验；`adoptPlan` 的四个返回都带 `skipped`。
- 【隔离】`isolated-lists` 的两条（数字跟着队列活、旧 key 零写入）与 `isolated-panel` 的三条（中间态不弹、浮层撤掉、单曲插入后确认写进长大后的队列）都在 vm + 桩宿主里跑通，全量 308/308。
- 【真】机制判定依据 E4 的 372 拍采样（332 → 60 → 94、59 是前缀快照、浮层挂了 38 分钟）。**本票没有在真实客户端上验证修复后的行为**：真实客户端的「播放全部」分批节奏、以及修复后浮层是否真的跟着涨到最终数，由后续真机任务补证；本票不声称已通过真机验收。
- 【源码】`addPlaylistToQueue` 的两次写在同一 tick、`MusicQueue.setQueue` 只有两处调用点 —— 已由票面给出，本票未重复核查。

## 8. 已知限制

**浮层仍可能在极短窗口内显示上一拍的数字。** 观测是事件驱动的（`MutationObserver` → `queueTick()`，并带单飞与「补跑一次」），宿主从 59 长到 60 到 94 之间如果连续重画，浮层上那行「用这 N 首」会先停在上一拍的 N，下一拍才更新。窗口取决于宿主重画节奏，E4 采样里是 264 ms 与 3.9 s 两级；这期间数字可能是旧的，但**确认一定安全** —— 点确认时按 key 与当前队列逐条复查，不一致就拒绝并提示「宿主队列已变化，已取消本次同步；请重新选择列表」，目标列表与存储零写入。

另外两点也如实记下：退出没有「等稳定」判定，所以浮层可能在一个尚未长完的队列上短暂出现（这正是用户当初看到 59 的原因之一）；取消仍按 key 记成终态，同一份队列不会反复弹。

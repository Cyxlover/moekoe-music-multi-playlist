# #42 规范轴 review 问题的修复证据

> 本文档只记录**已经发生的事实**：核到的源码位置、红输出、绿输出、生成物 blob、包字节与哈希。
> 数字全部来自本机命令输出，行号对应当前提交的源码；没有观测过的写「未验证」。
> 报告本体在 `C:\Users\USER\.codex\scratch\moekoe-implementation-20261115\code-review-standards.md`
> （对 `6f2a45b` 的只读规范轴审查，23585 B / 242 行）；票面在
> `C:\Users\USER\.codex\scratch\moekoe-implementation-20261115\issue-42-standards-fixes.md`。

- 分支：`implement/ticket-42`，基线 `0364e80`。
- 提交顺序：`91bf0ba` connectHost 进 try + 测试 → `954f384` build-main 补 banner →
  `ded527a` 夹具注释更正 → `7fae348` README 生成物表 → `ac78fc0` README 测试统计 →
  `d63a651` README 安装说明 → `9b9c0c6` isolated.js 头注释。
- 每一步都单独提交，中间提交自身可构建：`91bf0ba` 的 `capability-main.js` 由**当时的**
  `build-main.mjs`（还没有 banner）生成，所以 `test/package.test.mjs` 的「重跑 build 后逐字节相等」
  在该提交上仍然成立。

## 1. 结论表

| 票面 | 报告判定 | 处置 | 提交 |
| --- | --- | --- | --- |
| 1 | 必须修：README 生成物来源表漏 `cover-store.mjs` | 改表，三行都补 | `7fae348` |
| 2 | 应该修：`build-main.mjs` 输出无 banner | 补 banner，重生成生成物 | `954f384` |
| 3 | 应该修：`connectHost` 在 `try` 外，抛错变哑桥 | 挪进 `try` + 新测试（红→绿） | `91bf0ba` |
| 4 | 应该修：7v「每页只验一次」注释未落实 | **核实：产品代码与生成物的注释早已是新的**；只剩夹具一句旧话，只改那句 | `ded527a` |
| 5 | 应该修：7v「300 ms 去抖」未落实 | **核实：已落实**，代码一行未动，只在报告/文档更正 | — |
| 6 | 应该修：README 测试统计过时 | 改成实测值 + 「以实际输出为准」 | `ac78fc0` |
| 7 | 应该修：`isolated.js` 头注释漏 `cover-store.mjs` | 补注释 | `9b9c0c6` |
| 8 | 可以不改：`coverNow`/`coverStamp` 命名 | 按票面不动 | — |
| 9 | 附：补一句「需手动开允许访问文件网址」 | **票面前提与仓库证据相反**，按证据写成「不需要那个开关」 | `d63a651` |

## 2. 逐条

### 第 1 条（必须修）README 的生成物来源表漏 `cover-store.mjs`

**报告原文**：「`README.md:185-187` 的『改哪个源文件重跑哪个 build』表三行全部漏了
`../cover-store.mjs`……而 `README.md:192` 自己立了『生成物必须逐字节等于用当前源码重新生成的结果』。」

**核到的事实**：三个 build 脚本确实都读 `../cover-store.mjs` —— `build-worker.mjs:10`、
`build-isolated.mjs:10`、`build-main.mjs:17`；而 README 的表（`README.md:186-188`，改后为 `:189-191`）
三行都没列它。README 的不变量原句在 `:193`（改后 `:196`）：
「改了对应源文件就要在 `mv3-writable/` 里重跑那条 build。**不变量：生成物必须逐字节等于用当前源码重新生成的结果。**」

⇒ 表是这张不变量的操作入口：照表改封面逻辑的人不会重跑，生成物就会陈旧。

**改法**：`README.md:189-191` 三行都补 `../cover-store.mjs`，只改表，不动任何脚本。

**未验证边界**：无（纯文档）。

### 第 2 条 `capability-main.js` 没有生成物 banner

**报告原文**：「`build-main.mjs:25` 输出无 banner：另两个生成物……头部都有 banner，`capability-main.js` 没有。」

**核到的事实**：`build-worker.mjs:14` 与 `build-isolated.mjs:18` 都拼了
`// 由 build-*.mjs 生成，请勿手改；改 … 后重新生成。`，`build-main.mjs` 原来只有
`await writeFile(..., \`(() => {\n'use strict';\n…\` )`，第一行直接是 `(() => {`。

**改法**：`build-main.mjs:26-28` 加 `banner` + `output`，再 `writeFile(output)`；
`capability-main.js` 由 `node mv3-writable/build-main.mjs` 重新生成，现在第一行是
`// 由 build-main.mjs 生成，请勿手改；改 ../adapter.mjs、../cover-store.mjs 或 capability-bridge.txt 后重新生成。`

**文案约束**（写之前先核过，避免踩既有断言）：
`test/playback-metadata.test.mjs:100` 要求 `mainSource` 里 `fixture` 命中数为 0；
`test/capability-limits.test.mjs:54` 用 `/const LIMITS = …;/` 数 `const LIMITS`，banner 里不能出现这串。

**绿**：`test/package.test.mjs` 35 项全过，其中「生成的运行时文件与源文件一致」会重跑三个 build
再逐字节比对（`test/package.test.mjs:137`、`:143`）——banner 与生成物是同一次提交里一起改的。

**未验证边界**：无。

### 第 3 条（红 → 绿）`connectHost` 抛错变成「没有答复」

**报告原文**：「`capability-bridge.txt:152` `const host = connectHost(document, proof);` 在 `try`（`:153`）之外：
`connectHost` 抛错会变成 unhandled rejection，隔离侧只能等到 `bridge timeout` 才失败。」

**核到的事实**：`capability-bridge.txt` 的 `perform()` 在 `:174`；改动前 `let proof; try { proof = await verifiedBuild(); }…`
之后是 `const host = connectHost(document, proof);`，**下一行**才是 `try {`。同一个文件里
`menuTick()` 的同类调用（`:347`）本来就包在 `try` 里：`try { menuHost = connectHost(document, proof); } catch { menuHost = null; return; }`
—— 两条路径对同一种失败的处理不一致。

`connectHost` 的抛点在 `adapter.mjs`：`:57`「歌词窗口不提供适配宿主」、`:58`「缺少构建验证」、
`:60`「无法唯一定位挂载根」、`:64`「无法唯一定位活动播放器」、`:66`「播放器形状变化：…」、`:69`「缺少已验证的 Store」。
隔离侧的 5 秒预算与会话文案在 `isolated.js:154`（`budgetMs = 5000`）、`:158`（`reject(new Error('bridge timeout'))`）、
`isolated.js:409-411`（`BRIDGE_TIMEOUT` → 「与页面通信超时，请刷新页面后重试」）。

**改法**：`capability-bridge.txt:183` `let host = null;`、`:185` `host = connectHost(document, proof);` 挪进 `try`，
`:250` `} finally { if (host) host.dispose(); }`。失败经 `perform` 的 catch
（`return { ok: false, error: String(error && error.message || error) }`）回到隔离侧，
`reasonOf` 只剥结构字符，中文原样显示。

**测试**：新增 `test/bridge-host-error.test.mjs`（2 条），跑**生成物** `mv3-writable/capability-main.js`；
夹具 `test/bridge-harness.mjs` 新增 `roots` 注入点（默认 `null` 走原来的 `[appRoot]`，
既有 6 个调用方 —— `bridge-cache`、`capability-limits`、`cover-capability`、`lyrics-window`、
`playback-metadata`、`wrapper-restore` —— 不带新参数时语义不变）。传 `roots: []` 让
`adapter.mjs:60` 真的抛「无法唯一定位挂载根」，不替换 adapter 的任何函数。

新测试已手工进 `package.json` 的 `test`（`package.json:8`，22 个文件）与 `test:all`（`package.json:10`，24 个文件）两个清单。

**红原文**（改 `capability-bridge.txt` 之前，`node --test test/bridge-host-error.test.mjs`，exit 1）：

```
✖ a host shape change comes back as a readable failure instead of a dead bridge (3.6961ms)
  Error: 无法唯一定位挂载根
      at connectHost (capability-main.js:60:33)
      at perform (capability-main.js:547:16)
      at async receive (capability-main.js:726:18)
✖ the same guard holds for every action, not just snapshot (2.0597ms)
ℹ tests 2
ℹ pass 0
ℹ fail 2
ℹ duration_ms 1105.5904
```

红的表现正是这条要证明的故障：`ask()` 拿不到答复，promise 被未处理的 rejection 打死，
而不是 5 秒后收到 `bridge timeout`。

**绿原文**（`node mv3-writable\build-main.mjs` 之后，同命令）：

```
✔ a host shape change comes back as a readable failure instead of a dead bridge (4.0417ms)
✔ the same guard holds for every action, not just snapshot (3.4073ms)
ℹ tests 2
ℹ pass 2
ℹ fail 0
ℹ duration_ms 104.1601
```

**未验证边界**：真实客户端上「宿主结构变了」这条路径没有被真机触发过（要触发得让宿主的
挂载根或 `PlayerControl` 真的变样）。这条测的是**桥的应答形状**（有答复、带中文原因、
一问一答），不是宿主会怎么坏。

### 第 4 条 7v「每页只校验一次」的注释

**报告原文**：「代码已按 #32 实现（`verifiedBuild` 缓存），但 `capability-bridge.txt:150` 与
`capability-main.js:499` 的**注释**仍写『每次能力调用都 verifyBuild』。」

**核到的事实（与报告不一致）**：这两处的注释在 `6f2a45b` 之后的 #32（`91e2115`、合并 `865e5a2`）
里已经换掉了。现在 `capability-bridge.txt:32-37` 写的是「整包指纹**每个 document 只验一次**（不是按时间节流）……
只在**成功之后**记住：失败不缓存……页面重载 = 新的 document = 新的闭包」，实现是 `:38-52` 的
`buildProof` / `buildProofPending` / `verifiedBuild()`；生成物 `capability-main.js:401-420` 同文同源；
`menuTick` 的注释（`:336`）也写了「构建指纹只验一次（verifiedBuild 的文档级缓存，与 perform 共用）」。

全仓只剩**一句**旧话，在测试夹具：`test/bridge-harness.mjs:121-123` 原写「桥每次动作都会先验前端指纹」。
产品代码、生成物、`docs/validation/ticket-7v-bridge-cache.md:18` 的表格都已是新说法。

**改法**：只改夹具那 3 行注释为「桥在启动时（以及首个动作前）验一次前端指纹并缓存到本 document 结束」，
不改任何断言。这是票面指名位置之外的顺手更正，单列在此。

**未验证边界**：无。

### 第 5 条 7v「300 ms 去抖」

**报告原文**：「7v 裁决『300 ms 去抖』在 `isolated.js:777-783` 未落实 —— 先核实再改。」

**核到的事实（已落实，代码不动）**：`mv3-writable/isolated.js`：

- `:882` `const MUTATION_DEBOUNCE_MS = 300;`
- `:883` `let mutationTimer = null;`
- `:884-894` `const mutate = () => { … if (mutationTimer !== null) clearTimeout(mutationTimer); mutationTimer = setTimeout(() => { … void menuTick()…; void queueTick()…; }, MUTATION_DEBOUNCE_MS); }`
- `:895-897` `const observer = typeof MutationObserver === 'function' ? new MutationObserver(mutate) : { observe() {}, disconnect() {} };`
- `:948` pagehide 清理 `if (mutationTimer !== null) { clearTimeout(mutationTimer); mutationTimer = null; }`
- `:877-881` 注释记了 #32 的裁决与「在飞/待办那一层不替代去抖」的分工。

报告之所以判「未落实」，是因为审查对象是 `6f2a45b`，而 #32 的 `91e2115` 在它之后（`0364e80` 已合并）。

**处置**：**代码一行未动**。本条只在报告与本文档里更正为「已落实」。

**未验证边界**：去抖**效果**（宿主重画一次省掉多少次能力往返）没有真机计数，
`ticket-7v-side-effects-audit.md` §5 的观测项也仍然是「需真机观测」。

### 第 6 条 README 的测试统计

**报告原文**：「`README.md:168` 记 test:all『15 个文件…259 项』过时……改成与实测一致的写法，
并写明『数字随票增长，以 `npm run test:all` 的输出为准』。」

**核到的事实**：`package.json:8` 的 `test` 列 **22** 个文件（改前 21，本票新增 `bridge-host-error`），
`package.json:10` 的 `test:all` 列 **24** 个（改前 23）。差的两个是 `mv3-session` 与 `prepare-runtime`，
它们由 `package.json:9` 的 `test:mv3` 承担 —— 清单规矩本身没漏，漏的是 README 里的数字。

**改法**：`README.md:170-171` 改成实测值，`:174` 加一句「项数随票增长，以 `npm run test:all` 的实际输出为准；
文件数要同时对上 `package.json` 里 `test` 与 `test:all` 两个清单」。

**实测（本文档写作时的最后一次跑）**：
`npm test` → `tests 346 / pass 346 / fail 0 / skip 0`；
`npm run test:all` → `tests 410 / pass 397 / fail 0 / cancelled 0 / skipped 13 / todo 0 / duration_ms 197720.1491`，exit 0。
基线是 `408 / 395 / 0 / 13`，多出的 2 项就是第 3 条新增的两条用例。

`test/package.test.mjs` 35 项、`test/panel-style.test.mjs` 7 项 —— 与 `README.md:178-179` 现有说法一致，未动。

**未验证边界**：无。

### 第 7 条 `isolated.js` 头注释漏 `cover-store.mjs`

**核到的事实**：`build-isolated.mjs:10` 读 `../cover-store.mjs`，头注释列的清单没有它。

**改法**：`isolated.js:5-7` 改成
「…（build-isolated.mjs 从 adapter.mjs / list-store.mjs / cover-store.mjs / isolated-lists.mjs / menu-lists.mjs 生成）」。
`isolated.js` 是手写源文件、不是生成物（`README.md:192`），只改注释。

### 第 8 条 `coverNow` / `coverStamp` 命名

按票面**不动**。报告判「可以不改」，理由（`coverNow` 对非法值静默取当前时间、`coverStamp` 对非法值返回
`null` 拒绝写入）属于有意的行为差异，不是命名笔误。

### 第 9 条

见下一节 —— 票面这条的前提与仓库证据相反，**没有按票面原文写**。

## 3. 票面第 9 条的前提是错的（单独记录）

**票面原文**：「`file://` 注入需要用户在 `chrome://extensions` 里手动开『允许访问文件网址』，
而 `README.md:26` 的安装步骤没写这一条。这是**真实用户会踩的坑**，请**只补 README 的一句话说明**。」

**核到的事实（与该前提相反）**：

1. 宿主自己加载扩展，且显式放行 `file://`：`docs/research/plugin-architecture-and-plan.md:46` 记
   「通过 `session.defaultSession.extensions.loadExtension(path, {allowFileAccess: true})` 加载解包扩展」；
   `docs/validation/ticket-7a-file-injection.md:38-40` 给出源码位置
   `electron/extensions/extensionManager.js:49-51`（以及 `:107-108`），并明确写
   「即 file 页能不能注入，插件侧只差匹配模式与守卫两件事；**宿主侧已经放行**」。
2. 真机上验过：`docs/validation/ticket-7c-real-client-install.md:20`
   「**注入成功**【真】：主窗口是 `file://` 页面，`aside[data-moekoe-writable]` 存在，
   `data-ready` 给出账号 `[REDACTED_ACCOUNT_ID]`、五个列表……」。用户没有做过任何开关操作。
3. `docs/validation/final-acceptance-matrix.md:354` 直接把这条列为**已解决**：
   「`file://` 注入需 `allowFileAccess` + 宽路径 … **已解决** … 插件侧无需额外声明 … 真机已由 #10 复核注入成功」。
4. 本票另核了一次安装包本体：在 `E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar` 里
   grep 到两处 `loadExtension(extensionPath, { allowFileAccess: true })`（字节偏移 44139581、44141540），
   与上面三份文档一致。
5. 宿主不经过 Chromium 的扩展管理界面（它自己调 `loadExtension`），所以 `chrome://extensions`
   在这个客户端里既不是入口，用户也找不到那个开关。

⇒ 照票面原文写，会让用户去找一个不存在、也不需要开的开关；这是把**正确的行为**写成**缺陷**。
按证据写：`README.md:42` 补的一段说的是「**不需要**去 `chrome://extensions` 打开『允许访问文件网址』」，
并写明原因（宿主以 `allowFileAccess: true` 加载、`matches` 只匹配主窗口、#10 真机已复核）
与「宿主不经过 Chromium 的扩展管理界面」。

**这是文档补充，不是行为变更**：没有改任何代码、没有改 `manifest.json` 的权限或 `matches`。

**未验证边界**：`loadExtension(..., { allowFileAccess: true })` 这一句是在 asar 的打包后文本里
grep 到的，没有反编译比对源码；它与三份已有文档的记载一致，但「asar 里的字节 == 上游源码」这一步
依赖那三份文档的核查，本票没有重做。

## 4. 生成物与安装包（本票重跑）

**三个 build 都重跑了**（`node mv3-writable\build-main.mjs`、`build-worker.mjs`、`build-isolated.mjs`）。
按票面要求用 `git hash-object --path=<rel> <file>` 判新鲜度（不用磁盘 SHA-256，`core.autocrlf=true`）：

| 生成物 | HEAD blob（`0364e80`） | 现在 | 结论 |
| --- | --- | --- | --- |
| `worker.js` | `0cb6dcdf8e5575a3e32e8e012477645884f96ebc` | 同左 | 重跑后字节未变 |
| `lists-bundle.js` | `b6ab33c48a72c381389c57debc2190ef5d944e16` | 同左 | 重跑后字节未变 |
| `capability-main.js` | `a003d7250ee6663439bbe0b54a9152846ab255af` | `9477646bd3bba53072c84d5864c691d45287a892` | 变（banner + connectHost 进 try） |

`panel.css`（`dbc51102960e11badc156e5eed67ae515f4df22a`）与 `manifest.json`
（`9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0`）与 HEAD 相同 —— 本票没碰它们。

**打包**（`node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package-t42`）：

- `moekoe-multi-playlist-1.0.0.zip`：**91903 B**，SHA-256 `9BC307898BFF2021F15A64BBD87EEE49A6439EB3E04FE683B6E19B25D8C65B0E`
- 旧包：91552 B / `FF5B13F4…`。**哈希不同是正常的**：`capability-main.js` 多了 banner 与
  connectHost 的注释，包因此大了 351 B。
- `node verify-package.mjs <zip>` → `"ok": true`、`"errors": []`。

六条目与 `HEAD:` 逐条相等（下表 sha256 是 **git blob 的 LF 字节**算出来的，同时核了 `CR=0`）：

| 条目 | 字节 | CR | sha256 |
| --- | --- | --- | --- |
| `manifest.json` | 783 | 0 | `fb53bdd25529e644a4e5df18d5cd9f25f466b28b0144a521ca9dc26e63bc1766` |
| `panel.css` | 12037 | 0 | `1e9ae40661565165760b518c5b4a1279cad364de29a00a8cb2db85acb9bea4db` |
| `worker.js` | 38033 | 0 | `3213b3aa68eb89b7dedc9f55406d6f432851f197a28ce4978bf71b662b42abc7` |
| `lists-bundle.js` | 94129 | 0 | `477cd0964a8978162817b164056338145729925c35207f93b1dafbc12c7a5d52` |
| `isolated.js` | 60717 | 0 | `8c2e9eb4695fe2a4e6e11442562d5872cb21dccedfca07cb5860755be2919625` |
| `capability-main.js` | 48425 | 0 | `c6ca772ab63482ed84bb0aa386cf54df2a1b908613e2c877416d3d3548ccec20` |

## 5. 本次没有验证的

- **新包没有装到真实客户端**（票面禁止装真机、禁止动真机数据）。第 3 条修的失败路径、
  第 2 条加的 banner 都只在生成物与夹具层面验过。
- **包大小 +351 B 的来源没有逐块分解**，只知道是 `capability-main.js` 的 banner（1 行）与
  connectHost 处的 5 行注释；没有做「只加 banner」的对照打包。
- **去抖的真机收益**（一次宿主重画省掉多少次能力往返）没有计数，见第 5 条的未验证边界。
- `ticket-7v-side-effects-audit.md` §5 列的真机观测项（面板 96px/z-index 是否挡播放条、
  `body.scrollHeight` 增量、整包 XHR 耗时、`/privilege/lite` 延迟分布、`chrome.storage.local` 占用）
  本票**一条都没碰**，结论仍然未知。
- 第 9 条只核到「asar 里的调用文本与三份文档一致」，没有反编译比对上游源码。
- 报告里判「可以不改」的 4 条（`coverNow`/`coverStamp` 命名等）与「我没有判断的」6 项，
  按票面范围**不在本票**，一律未动。

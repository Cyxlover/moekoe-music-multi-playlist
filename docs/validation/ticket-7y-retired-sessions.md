# 7y：被跳过的 13 条历史真机场景重新跑起来（#45）

状态：**A 项已完成，C 项第 1–6 节已齐；B 项真机轮被阻断**——真实客户端当前被 #37 矩阵的 A / D 两格独占，
13 条真机档一条未取，第 4 节因此只给出「隔离已跑通」档并写明阻断条件与补档判据。
分级标签只用本仓库约定的五种：源码确认 / 文档说明 / 方案建议 / 待验证 /【隔离】/【真】。

## 1. 这 13 条是什么，为什么曾经跳过

`prototypes/version-adapter/test/mv3-session.test.mjs` 里，`sessionTest(scenario, context, options)`（定义在 `:33`）
是一个「起一份隔离 Electron 夹具 → 在夹具里装诊断扩展 → 用 CDP 驱动 → 断言」的通用驱动器。它的场景键决定夹具里跑哪一段操作序列。

`:1044` 原来的注释是：

```
// Historical pending-song investigations: retained as evidence, not run after the user removed the feature.
const retiredPending = { timeout: 60000, skip: '用户已取消插件待播，保留历史证据但停止实验' };
```

13 条用例挂在 `:1051-1061` 与 `:1069-1070`，共用这个 `retiredPending` 对象，所以整批被 `skip`。

**跳过理由要读准**：用户取消的是「插件待播」（插件自己排队决定下一首），被跳过的这 13 条**不是**那个功能，
而是围绕**宿主原生「下一首」调度 / 原生待播 FIFO** 的历史调查。其中若干条与仍在维护的行为直接相关：
整队替换后旧下一首是否仍在（`native-switch`）、清空后重建能否留下旧下一首（`native-clear`）、
原生下一首能否被拦住（`boundary`）、文件会话重载是否尝试播放（`file-reload`/`file-clear`）。
所以本票不是恢复已取消的功能，而是把这些历史场景重新变成**活证据**。

13 条清单（编号与票面表格一致，用例名保留票面原名；实际 `test()` 第一参现在多了 `retired: ` 前缀）：

| # | 用例名 | 场景键 |
|---|---|---|
| 1 | blocking the native next button does not control a keyboard next in the same session | `boundary` |
| 2 | online native next can play A B C D in sequential mode when queue order is corrected | `native-fifo` |
| 3 | clearing the native queue and rebuilding it can leave an old next song playable | `native-clear` |
| 4 | native song selection does not clear the previously scheduled song | `native-select` |
| 5 | native play all does not clear the previously scheduled song | `native-play-all` |
| 6 | replacing the queue and playing another list does not clear the previously scheduled song | `native-switch` |
| 7 | rebuilding the player removes another listener on a native playback channel | `native-remount` |
| 8 | an old in-flight song can start after player reconstruction | `native-stale` |
| 9 | reloading the fixture discards a delayed song request before explicitly playing the new queue | `native-reload` |
| 10 | reordering the visible queue cannot reorder the native pending FIFO | `native-reorder` |
| 11 | adding an already pending song appends it again to the native FIFO | `native-repeat` |
| 12 | the isolated file session can reload a prepared target without attempting playback | `file-reload` |
| 13 | the isolated file session can reload an empty queue without attempting playback | `file-clear` |

## 2. 新入口怎么用

```
cd prototypes/version-adapter
npm run test:retired
```

脚本定义（`prototypes/version-adapter/package.json`）：

```
"test:retired": "node --test \"--test-name-pattern=^retired:\" test/retired-sessions.mjs"
```

`test/retired-sessions.mjs` 只做两件事：把 `MOEKOE_RETIRED_SESSIONS` 置为 `'1'`，再 `await import('./mv3-session.test.mjs')`。

### 为什么是「前缀 + 开关」两个机制

- **统一 `retired: ` 前缀**：13 条可被 `--test-name-pattern` 精确选中，也可 grep 审计；其余用例名一个字没动。
- **`MOEKOE_RETIRED_SESSIONS` 开关**：node 的 `--test-name-pattern` 只决定「跑不跑」，**不解除**用例里写死的 `skip`。
  这一点做过机制探针验证（`C:\Users\USER\.codex\scratch\t45-probe\probe.test.mjs`：两条带 `skip` 的用例 +
  按环境变量切换 `skip`，无 env 时 `tests 2 / pass 0 / skipped 2`，置 env 后 `tests 2 / pass 2 / skipped 0`）。
  所以只加前缀或只用过滤都不够，两个机制必须同时存在。
- `retiredPending` 现在按开关二选一（`mv3-session.test.mjs:1048-1050`）：不设开关时仍带 `skip`，
  所以 `test:all` 里这 13 条**照旧跳过、照旧计入 skipped 13**；设开关时只留 `timeout: 60000`。

### 为什么另写入口文件而不是另写一套独立脚本

13 条场景的夹具实现（`test/mv3-electron.cjs`）与断言（`test/mv3-session.test.mjs`）**只有一份**。
另写独立脚本要么复制这两份（立刻与 `test:all` 那份漂移），要么 import 同一份再加开关——后者就是现在这个文件，
所以选它。也不在 npm script 里写 `set X=1 &&`：cmd 与 POSIX 的语法不同，在脚本里设环境变量两边都能跑。

### 预计耗时与前置

- 实测 **13 条共 41.98 s**（`duration_ms 41981.2453`），单条 2.3–6.0 s；`timeout` 每条 60 s，最坏 13 min。
- 需要 `MOEKOE_TEST_ELECTRON` 指向夹具用的客户端副本，且 `resources\app\index.cjs` 与
  `prototypes/version-adapter/test/mv3-electron.cjs` 两侧 SHA-256 相等，否则夹具在 `validateEntry` 阶段就会拒绝启动。

## 3. 13 条的隔离（fixture）结果

命令与前置（2026-11-18 05:34 前后，前台串行）：

```
Copy-Item prototypes\version-adapter\test\mv3-electron.cjs `
  C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs -Force
# 两侧 138220 B / SHA-256 B99D71B497E1B16AE0AD47A85E2F1B87F6A65999142EC6DC4939C2D3A525CC67，相等
$env:MOEKOE_TEST_ELECTRON = "C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe"
npm run test:retired
```

结果（原样抄自运行输出，未改任何断言）：

```
tests 13 / pass 13 / fail 0 / cancelled 0 / skipped 0 / duration_ms 41981.2453   exit 0
```

| # | 场景键 | 结果 | 单条耗时 (ms) |
|---|---|---|---|
| 1 | `boundary` | 隔离通过 | 2447.3754 |
| 2 | `native-fifo` | 隔离通过 | 5923.0866 |
| 3 | `native-clear` | 隔离通过 | 2271.9037 |
| 4 | `native-select` | 隔离通过 | 2394.8775 |
| 5 | `native-play-all` | 隔离通过 | 2338.0438 |
| 6 | `native-switch` | 隔离通过 | 2326.2693 |
| 7 | `native-remount` | 隔离通过 | 2674.6404 |
| 8 | `native-stale` | 隔离通过 | 2313.5524 |
| 9 | `native-reload` | 隔离通过 | 3686.3569 |
| 10 | `native-reorder` | 隔离通过 | 3426.3650 |
| 11 | `native-repeat` | 隔离通过 | 6003.5573 |
| 12 | `file-reload` | 隔离通过 | 2903.9562 |
| 13 | `file-clear` | 隔离通过 | 3012.7396 |

`native-reload` 在运行中打印的现场（该场景自己的观测输出，原样保留）：

```json
{"started":["A","D"],"newQueue":["D"],"modeBefore":"3","modeAfter":"3","volumeBefore":"35","volumeAfter":"35","controlsAfter":1,"listenersBefore":1,"listenersAfter":1,"reloadMs":172,"holdObserved":true,"pendingQueued":true,"release":{"released":0,"cancelled":1}}
```

它说明：重载后**只有显式播放的新队列（D）真正开播**，延迟的 A 请求被丢弃（`started:["A","D"]` 里 A 是重载前的记录），
播放模式与音量在重载后保持，`release` 计数为 `{released:0,cancelled:1}`——与历史记录一致。

**这 13 条全部是【隔离】证据，不是【真】证据**：夹具里跑的是合成账号、合成队列、合成音频，
不接触用户真实账号与真实队列。真机档见第 4 节。

## 4. 13 条的真机四档判定表

四档定义：**隔离已跑通** / **真机已复现** / **真机否证** / **真机无法取证（写清观测限制）**。

### 真机轮当前被阻断（本节先给出可给的档）

**B 项真机轮依赖真实客户端独占**：一次真机取证要独占 `--remote-debugging-port=9333` 的那份客户端，
中途不能有第二条 CDP 线改页面状态、改队列或重启进程，否则观测到的「下一首到底播了谁」无法归因。
当前该客户端被 **#37 矩阵的 A / D 两格**占用（05:01 启动的那份，进程仍在跑），
所以 13 条的真机档**本轮一条都没取**，全部停在「隔离已跑通」这一档。
矩阵 A / D 结束后补第 4 节的真机列，补法见本节末尾的判据。

| # | 场景键 | 判定档 | 证据指针 |
|---|---|---|---|
| 1 | `boundary` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，2447.3754 ms |
| 2 | `native-fifo` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，5923.0866 ms |
| 3 | `native-clear` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，2271.9037 ms |
| 4 | `native-select` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，2394.8775 ms |
| 5 | `native-play-all` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，2338.0438 ms |
| 6 | `native-switch` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，2326.2693 ms |
| 7 | `native-remount` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，2674.6404 ms |
| 8 | `native-stale` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，2313.5524 ms |
| 9 | `native-reload` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，3686.3569 ms + 现场 JSON |
| 10 | `native-reorder` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，3426.3650 ms |
| 11 | `native-repeat` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，6003.5573 ms |
| 12 | `file-reload` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，2903.9562 ms |
| 13 | `file-clear` | 隔离已跑通（真机档待补，被 #37 A/D 占用阻断） | 第 3 节，3012.7396 ms |

**补真机列时沿用的判据**（本轮已经成立的三个前提，补档时不得推翻）：

1. `test:all` 的 `skipped` 仍是 **13**——这 13 条没有混进常规门禁（见第 2 节的开关设计）。
2. 13 条在 `npm run test:retired` 下单跑**全绿**：`tests 13 / pass 13 / fail 0 / skipped 0 / duration_ms 41981.2453`（第 3 节原样记录）。
3. 本轮**没有一条断言、也没有一行产品代码被改**：`test/mv3-electron.cjs` 的场景实现与
   `test/mv3-session.test.mjs` 的断言都保持基线状态，所以第 3 节是原样观测，不是「改到绿」。

真机档只许落在四档之一，且**没有真机证据的不许写「通过」**；取不到就写「真机无法取证」并写清观测限制
（例如宿主私有对象不可达、CDP 断网与断言不在同一会话、虚拟列表未渲染项无法判定可见性等）。

## 5. 已知限制

- 第 3 节的 13 条全是隔离证据，**没有一条是真机证据**；第 4 节 13 条的真机档本轮**一条都没取**，
  原因是真实客户端被 #37 矩阵的 A / D 两格独占，见第 4 节开头的阻断说明。
- 因此本票**不能**用来宣称这 13 个场景在真实宿主上成立或不成立；隔离层与真机层是否仍然对齐，本轮没有答案。
- `test:retired` 与 `test:all` 共用同一份复制运行时与 `resources\app\index.cjs`，两者**不能并发**。
- 单条 `timeout` 60 s 是历史值，最坏情况 13 条串行约 13 min；实测 42 s。
- `test:retired` 依赖 `MOEKOE_TEST_ELECTRON` 指向夹具副本；指向真实安装目录时夹具会在 `validateEntry` 阶段拒绝启动，
  这是设计如此（真机取证不能复用夹具那条通道）。

## 6. 没做 / 没改

- 没删 `retiredPending` 的跳过语义，`test:all` 的用例清单、`test` 清单均未改动。
- 没改 `test/mv3-electron.cjs` 的任何场景实现或断言（第 3 节结果是原样观测）。
- 没改 `extensions\` 下任何第三方插件。
- 没动 `E:\酷狗音乐概念版\` 下任何文件；没 push、没建 PR、没做任何 `gh` 写操作。

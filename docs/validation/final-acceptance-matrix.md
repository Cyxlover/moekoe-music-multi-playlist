# 验收矩阵与交付记录（#12 / 7e）

本文件是 Issue [#12](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/12)（7e 回归父规格验收矩阵并产出交付记录）的主交付物。它把父规格 `docs/requirements/multi-playlist-issue-spec.md` 的 78 条用户故事、23 条实现决策、12 条测试决策逐条对着**已有证据**结账，并把散落在各票关闭评论里的「部分通过 / 未验证 / 移交」收敛成一张不漏项的终态表。

**本文件不产生任何新证据。** 所有结论都指向既有测试、既有证据文档或既有 issue 评论。凡是证据只到隔离层的，就写隔离层，不写成「真实环境已验证」；凡是只做过源码阅读的，就写源码确认，不写成「已实现并测试」。

- 分支：`implement/ticket-12`，基线 `d9b5f81`
- 本票为纯文档票：不改产品代码（`adapter.mjs`、`list-store.mjs`、`isolated-lists.mjs`、`menu-lists.mjs`、`mv3-writable/*`），不改任何测试文件。**唯一例外**是 `docs/validation/ticket-7c-real-client-install.md` 的两处文字订正（经授权，见 §5 第 32 行）。
- **第一轮回填基线**：本表已按 #11（7d）分支 `implement/ticket-11` 的 **commit `6d18055`** 回填，读取时间 **2026-11-16 11:2x（Asia/Shanghai）**，证据文档 `docs/validation/ticket-7d-real-playback-and-system-entries.md`（当时 434 行，含 §1–§7）。
- **第二轮回填基线** = #11 证据文档 **`ee0bc52`**（64868 B / 618 行 / §1–§14，已收尾）；`ee0bc52` 相对前一轮 `ca21461` **仅补「测试记录」一节（259 / 246 pass / 0 fail / 13 skip，与 #13 基线一致），不改变任何结论**；该分支已并入集成分支，合并提交 **`243abbe`**（parents `d9b5f81` + `ee0bc52`）。此前标 `6d18055` 者是第一轮回填的时点，保留不改写。
- 凡引用 #11 证据处统一标 **【真】来源 #11 `243abbe`（文档 tip `ee0bc52`）§x.y**；#11 已合并，可复核。
- **第三轮（定稿轮）基线**：集成分支 tip **`e980ed8`**，本分支合并提交 **`0d91387`**（`Merge branch 'integration/multi-playlist' into implement/ticket-12`，27 files changed, +4709/−31）。其后各票的实际合并提交为：**#14 → `b43b49a`**、**#15 → `553e8ee`**、**#16 → `8872156`**、**#17 → `d70a243`**（收尾文档更正另在 `e980ed8`）、**#18 → `336c9cc`**、**#19 → `42b1c9f`**；**以上分支均已合入集成分支**，引用时写成「【真】来源 #16 `8872156` §x.y」这种形式。**#20（7k 真机轮）尚未开工**，凡依赖它的条目见 §2.5，回填前不得引用为已通过 L4。
- 真实层未取证的条目按 #11 的实际结论归类（未验证 / 未做 / 超出授权），逐条映射见 §2.4。第三轮之后按 #16–#19 的实际证据重算，见 §2.1、§2.5、§6.3。
- 构造前置证据统一标 **【真+构造前置】**（#11 §10.4/§10.5）：开播本身是真机【真】，但前提是「宿主队列里已有该曲的活动条目 + 权限已被宿主自己打开过」，不写成纯【真】。

### 引用约定（#47）

本文件对产品代码的引用一律写成「`文件:符号`」（例：`adapter.mjs:append()`、`list-store.mjs:renameList()`），**符号是主锚点，行号只是附注**。理由见 #47：在 `d576055`→`923139c` 这一段里，71 处 `文件:行` 引用有 57 处已经漂移（平均 61.9 行、最大 +586 行），而符号名一次都没变。

- 需要精确到某一句时写「`文件:符号:行`」——行号随附注走，不为它单独维护。
- 测试文件写「`测试文件:用例名`」（用例名比行号稳定），必要时再补 `:行`。
- 引用**宿主**源码（不在本仓）时只写文件名与符号名，或指向 `docs/research/` 的摘录；**不写宿主行号**，因为本仓无法核对它。
- 例外：证据文档（`docs/validation/*`、`docs/requirements/*`）与历史记录里的行号属于当时快照，保持原样。

---

## 第 1 节 证据层级定义

四层，逐层说明「这一层能证明什么 / 不能证明什么」。矩阵里每条的「层级」列只能填这里定义的值。

### L1 规则 / 单元测试

- 跑法：`cd prototypes/version-adapter && npm test`
- 规模：**13 个文件 / 196 项 / 196 pass**（#13 关闭评论「验证」节；`package.json` 的 `test` 脚本 13 个显式文件名）
- **能证明**：数据规则（列表形状、上限、去重、冲突三选、记录跟随身份、order 变换）、持久化边界（只存四字段、不序列化 `File`/句柄/私有对象/临时地址、版本与损坏数据的拒绝语义）、身份与来源匹配、账号代次与 epoch 失效、打包与清单校验（`verify-package.mjs` 的 28 类坏包）。
- **不能证明**：真实浏览器里的任何行为、真实 Vue/Pinia 对象可读、宿主方法真的被调用、真实播放。L1 绿了不等于装进客户端能用。

### L2 生产前端隔离测试

- 跑法：`cd prototypes/version-adapter && npm run test:all`（带 `--test-concurrency=1`）
- 规模：**15 个文件 / 259 项 / 246 pass / 0 fail / 13 skip**（#13 关闭评论「验证」节）。13 条 skip 全部是 `test/mv3-session.test.mjs` 的 `retiredPending`（插件待播已被用户取消，每条带 reason）。
- 做法：载入从只读 ASAR 抽出的**真实 1.7.2 `dist` 原始字节**（853 914 B，指纹 `5a10f849…d3ee`），复用复制的运行时 Electron，替换账号/队列/preload/音乐服务，禁用音频与外部请求（`blockedRequests 0`）。
- **能证明**：真实 Chromium 里的注入、ISOLATED/MAIN 世界隔离、真实 Vue/Pinia 对象读取、真实宿主方法调用与宿主自报状态、`file://` 页几何、菜单挂在真实 `.context-menu` 上、Worker 往返。
- **不能证明**：真实账号与真实鉴权、真实文件权限弹窗、真实音频解码与输出、真实扩展装载（L2 里扩展是夹具装载的）、真机视觉。

### L3 真实扩展

- 证据：`docs/validation/ticket-7c-real-client-install.md`（#10）+ **#13 之后的真机复验**（【真】来源 #11 分支 `6d18055` §3，七项全过）
- **能证明**：宿主加载链路（宿主日志 `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`）、真实 `file://` 页注入、真实账号下的持久化与跨重启留存、真实卸载与恢复、Worker 真实挂起→唤醒；以及 **#13 修复后的面板浮层在真机上存在、`position: fixed`、整体在视口内、不撑高页面、不遮挡底部播放控制条**（§3 第 3/4 项：面板 `bottom 816` vs `div.player-container` `top 830`，留 14 px 间隙）。
- **不能证明**：真实播放本身（那是 L4）；也不能证明管理器 UI 的「禁用」路径（只走了卸载）。

### L4 真实播放

- 证据：`docs/validation/ticket-7d-real-playback-and-system-entries.md`（#11 / 7d）。**第二轮回填基线：证据文档 `ee0bc52`（64868 B / 618 行 / §1–§14，已收尾），该分支已并入集成分支，合并提交 `243abbe`（parents `d9b5f81` + `ee0bc52`）**。本层已按 A/B/C/D/E/F 六组 + §10 条目级取证回填；仍无真机证据的只剩「真实重启恢复 / 真实文件权限失效 / 真实云盘鉴权失效」，见 §2.1 / §2.4。
- **能证明**：真实账号、真实音频、真实系统入口下，音频真的进入期望状态——判据是「当前曲身份（hash + 来源）」与「音频确实在走」的**独立观测**同时成立（媒体元素 `currentTime` 递增 + Chromium `Media` 域 `kPlaying`/`kPlay`），不采信返回值或日志。
- **不能证明**：无（L4 是播放类条目的最高层级）。
- 判定纪律（来自 Testing Decision 10）：**音频必须真的进入期望状态；准备结果和隔离断言不足以通过这一层。** L2 里 `mediaStarted 2` / `currentTime 0.003556 → 0.434918` 只能证明「宿主真的启动了媒体」，那是静音 wav，不是真实歌曲。
- 观测方法要点（【真】来源 #11 §1.6，可直接复用）：宿主的音频元素由 `new Audio()` 创建后**从未挂到 DOM**，`document.querySelector('audio')` 恒为 `null`，必须用 `Runtime.queryObjects(HTMLMediaElement.prototype)` 捞实例再读状态；旁证用 `Media` 域事件流与渲染进程 console（**不在** `main.log`，见 §4.5）。

**L4 证据骨架（按 #11 的 A–G 七组，逐组指向该文档的具体小节）**

| 组 | 覆盖内容 | 证据来自 #11 文档 | 回填结果（第一轮 `6d18055` / 第二轮 `ee0bc52`） |
|---|---|---|---|
| A | 在线来源真实开播 | §4（§4.2 观测数字、§4.3 结论） | **通过【真】**。#4.2：点面板列表 1 第 2 行 → `current_song.hash` `671F9C8F…`→`552E2FE7…`；`audio.paused true→false`；`currentTime` 23.38→25.77 递增；`Media` 域 `kStarting`→`kPlaying`→`kPlay`，`FFmpegAudioDecoder` / `flac` / `44100`；队列仍 491、首尾不变 |
| B | 本地来源真实开播 | §5（§5.3 console、§5.4 字节数交叉、§5.6 队列未损） | **通过【真】（开播层面）**。走宿主自身「本地音乐」页点播真实本地文件：`current_song.hash` = `local_1780804189713-571zfd8y7o3:…`；`audio.currentTime` 38.51 递增、`paused:false`；`Media` 域 `kTotalBytes 0x78d348 = 7918408` 与磁盘 `size` 完全相等；队列 491→492 后精确回滚，逐行 `identical` |
| C | 云盘来源真实开播 | §6（§6.2 console、§6.3 Media、§6.4 身份、§6.5 结论） | **通过【真】**。走 `/user/cloud/url` 真实解析：`audio.src` 为真实云盘直链、路径段含本曲 hash 小写；`currentTime` 33.16→35.49 递增；`mp3` / `192092` bps 真实解码；队列精确回滚 |
| D | 同名不同 hash 的身份区分 | §8（§8.2 操作与读数、§8.3 结论）**【真】** | **通过【真】**（基线 `ee0bc52`）。面板列表 1 点第 33 行 `B47479970DDE5312419CE2DB6A854551`（progress `1.395025`）、点第 36 行 `47E1B66648543854C417FD776DC15279`（progress `1.984179`），两行共用 `playHash BC97F6F1EAC5A6E5A384957C9D26A51D`，音频 `{paused:false,currentTime:2.629632,duration:300.4}`。证明按 hash 定位、同名不串台 |
| E | 系统控制入口：全局快捷键 / 托盘 / 任务栏缩略图 / 实体媒体键 | §7（§7.2/§7.4/§7.5/§7.6）**【真】** | **三项可定、一项观测受限**（基线 `ee0bc52`）：全局快捷键 `Alt+Ctrl+Right`/`Alt+Ctrl+Left` **通过【真】**（§7.2）；**托盘「下一首」真机点击通过【真】**（§7.4，真实鼠标：溢出层 UIA 定位托盘图标 → 右键弹真菜单 → 点「下一首」，点前《谁伴我闯荡》`8C93B835…` `paused:true currentTime 250.42`，点后《一丝不挂》`9C5E7874…` `paused:false currentTime 55.34`，队列 491）；**任务栏缩略图「未通过（受观测手段限制）」**（§7.5，`TaskListThumbnailWnd` 在叠加层抢前台时不出现）；**实体媒体键「不适用」**（§7.6，ASAR 内四键计数全 0） |
| F | 失败与并发：单曲循环追加 / 断网失败 / 切账号在途请求 | §9（§9.1/§9.2/§9.3）**【真】** | **三块分别有结论**（基线 `ee0bc52`）：①单曲循环追加 → **未通过（入口无法触发）**（§9.1，真实客户端打不开宿主在线歌曲右键菜单，首页行/队列行/合成事件三法均失败；只有「单曲循环本身不断音」旁证）；②断网失败 → **已注入，且发现真实缺陷**（§9.2，把失败报成 `play` 成功并写列表记录，见 §5 第 48 行）；③切账号在途 → **未做（超出授权）**（§9.3） |
| G | 夹具前置下的条目级真机取证：从插件面板点本地 / 云盘条目 | §10（§10.4 本地、§10.5 云盘、§10.6 差别）**【真+构造前置】** | **通过【真+构造前置】**（基线 `ee0bc52`）：构造前置=先让宿主队列里有该曲的活动条目、且权限已被宿主自己打开过；在此前提下从插件面板点列表条目，本地走 `addLocalMusicToQueue`→`blob:` 源（`kTotalBytes 5116763` 与该文件 size 相等）、云盘走 `/user/cloud/url` 真解析，音频均真播。见 §5 第 46 行 |

> **A–C 三组共同点（也是本表最关键的升级依据）**：每一组都同时给出「当前曲身份」与「音频真的在走」的独立观测，且都附**队列未损证明**（B：491→492→491 逐行 `identical`；C：`hash|name|author` 序列 `identical`、`diffCount 0`）。这满足 Testing Decision 10 的「音频必须真的进入期望状态」。
>
> **仍未证明的三块**（决定了 TD10 只能到「部分做到」）：①**真实重启后的恢复**（#11 未做「播一首→重启→验证」）；②**真实文件权限失效**（`queryPermission`/`requestPermission` 弹窗路径，且 v1 从不调用 `requestPermission`，见 §5 第 50 行）；③**真实云盘鉴权失效**（§6.6 明确记为「未做」并给理由）。原先的第四块「真实失败注入」本轮已由 §9.2 补上，但结果是**发现缺陷**（断网误报成功，见 §5 第 48 行），故 TD10 反而不能升到「做到」。

> 层级不是「越来越好」的分数，而是四个互不替代的证明面。一条用户故事在 L2 通过、在 L4 无证据时，本表写作「通过（L2），真实层未取证」，**不写作「通过」**。

---

## 第 2 节 78 条用户故事的逐条矩阵

状态只能取 `通过` / `部分通过` / `未通过` / `不适用`。判定口径：

- `通过` = 该条所述的**行为**在标注的层级上被断言过，且有可核对的失败反证（变异/坏包/红→绿）或原始 dump。
- `部分通过` = 核心成立，但有一块明确缺口，缺口写在「注」里。
- `未通过` = 该条行为不成立，或**没有对应实现**。没有实现的直接写「未实现」。
- `不适用` = 该条在当前范围内不成立。本表正文 0 条；已取消的待播相关要求不进本表，见附录 A。
- 「真实层未取证」= 该条已按当前层级判定过，但它的最终验收需要 L4，等 #11 补。

层级列：`1` / `2` / `3` / `1–2` / `2–3` / `—`（未实现或未验证）。

| # | 用户故事（简写） | 状态 | 证据 | 层级 | 注 |
|---|---|---|---|---|---|
| 1 | 每账号独立 5 个列表 | 通过 | `list-store.mjs:LIST_COUNT`（5）与 `list-store.mjs:LIMITS`、`list-store.test.mjs`；`ticket-7c-real-client-install.md` §5.4 真实账号 [REDACTED_ACCOUNT_ID] 的五列表清单 | 1,3 | 每账号固定 5 个，不可增删；真实客户端已看到 |
| 2 | 不同账号数据隔离、不混用 | 通过 | `list-store.test.mjs`（账号键形状 `LIMITS.account=64`）、`adapter.test.mjs`；`ticket-6-accounts-sessions-and-failures.md` §3.1 夹具双账号 900000001/900000002 | 1–2 | 隔离是数据层规则，L1/L2 足够。**真实两账号切换未做**（#6 §6 限制 7），那条归 59/61 |
| 3 | 固定 5 个且可重命名 | 通过 | `list-store.mjs:renameList()`、`adapter.mjs:rename()`、`isolated-lists.mjs:rename()`、`mv3-writable/isolated.js:renameButton`（`nameInput` 与「重命名当前浏览的列表」按钮）；`list-store.test.mjs` | 1–2 | 名称上限 `LIMITS.name=200`，空/超长拒绝 |
| 4 | 在页面内的列表浮层里管理列表 | 通过 | `mv3-writable/isolated.js:box.append()`（`box.append(label, hint, rows, songs, nameInput, renameButton, refreshButton, output, collapseButton, handle, adoptBox)`）、`mv3-writable/isolated.js:mount()`（`document.body.append(box)`）、`ticket-7c-panel-styles.md` §3；`ticket-7c-real-client-install.md` §5.2；**【真】来源 #11 §3**（真机 1536×912 上七项复验全过：`position: fixed`、整体在视口内、`body.scrollHeight` 差 0、不遮挡播放控制条、收起/展开可用、主色继承）；**改判依据 `docs/adr/0005-picker-and-floating-panel.md`** | 2–3 | 判据变更（2026-11-17）：本条原文是「在原播放队列面板内管理列表」，实现是**插件自建的浮层 `aside`** 挂在 `document.body` 上——那正是上一轮判「部分通过」的理由。用户 2026-11-17 选择保留实现并把故事 4 改写为「在播放器页面内的列表浮层里管理列表」（ADR-0005），扣分点随之消失。功能齐备（列表行/歌曲行/改名/恢复/刷新/收起），**#10 时的「真机界面不可用」已由 #13 修复并真机复验（#11 §3）** |
| 5 | 清楚看到当前列表和浏览列表 | 通过 | `adapter.mjs:current()`、`adapter.mjs:browsing()`、`adapter.mjs:view()`；`isolated-lists.test.mjs`、`isolated-panel.test.mjs` | 1–2 | `data-view` 里两者分开呈现 |
| 6 | 点选列表名称只浏览 | 通过 | `adapter.mjs:browse()`、`isolated-lists.mjs`；`ticket-6-accounts-sessions-and-failures.md` §3.1 | 1–2 | 浏览不写 `current`、不停播 |
| 7 | 点击某首歌曲才切换所属列表 | 通过 | `adapter.mjs:selectSong()` + `adapter.mjs:commitPlay()`（#6 设计决定 1：准备成功 ≠ 开播成功） | 1–2 | 只有真开播后才写 `current` |
| 8 | 点击的歌曲从开头播放 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3；`ticket-7a-file-injection.md` §5；**【真】来源 #11 §4.2/§4.3**（点面板列表 1 第 2 行 → `current_song.hash` `671F9C8F…`→`552E2FE7…`；`audio.paused true→false`；`currentTime` 23.38→25.77 递增；`Media` 域 `kStarting`→`kPlaying`→`kPlay`，`flac` / `44100` / `FFmpegAudioDecoder`；队列仍 491、首尾不变） | 2,4 | **已由 L4 回填**：真实歌曲、真实解码与输出成立。观测陷阱：面板 `data-view` 是**快照不是实时视图**，点完立刻读可能落后一拍（#11 §4.4），不要拿它当失败判据 |
| 9 | 每个列表记住上次播放的歌曲 | 通过 | `adapter.mjs:note()` 内的 `doc.records[index]` 写入、`adapter.mjs:recordOf()`；`list-store.test.mjs`、`list-session.test.mjs` | 1–2 | 记录随身份不随索引 |
| 10 | 播放记录不保存秒数 | 通过 | `list-store.mjs:entryShape`（记录形状只有 `source/id/hash/name`）、`list-store.mjs:entriesOf` 与 `list-store.mjs:describedEntry`；`list-store.test.mjs` | 1 | 形状里根本没有时间字段，超集会被 `sameKeys` 拒绝 |
| 11 | 每个列表提供「从上次歌曲播放」按钮 | 通过 | `isolated-lists.mjs:resume()`（记录曲 → 第一首 → 空列表只提示）、`mv3-writable/isolated.js:resume` 播放按钮；`isolated-panel.test.mjs` | 1–2 | |
| 12 | 无记录时从第一首开始 | 通过 | `list-store.mjs:restorePlan()`、`isolated-lists.mjs:resume()`；`list-store.test.mjs` | 1–2 | |
| 13 | 空列表只提示为空 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3（空列表恢复只回提示、媒体启动计数不变） | 2 | |
| 14 | 歌曲播过后仍留在列表中 | 通过 | `adapter.mjs:note()`（记录推进不动 items）；`ordinary-queue-file-fixture.md:195` 第三轮 §3 | 1–2 | 播放与记录都不删条目 |
| 15 | 在线原生右键菜单有「添加到播放列表」 | 通过 | `ticket-4-online-menu-and-lists.md` §1.1/§1.2/§三；场景 `lists-online-menu`（真实 `ContextMenu` 渲染的 `.context-menu`） | 2 | **真实层未取证（未覆盖）**：插件侧的菜单包装在 L2 已证。但**真实客户端上打不开宿主在线歌曲的右键菜单**——#11 §9.1 用首页 `div.song-item` 可信右键、队列抽屉 `.queue-popup` 行右键、合成 `MouseEvent('contextmenu')` 三种方式均未弹出宿主菜单（`hasAddEntry=false`）。故「真机右键→插件子菜单」这条链**仍未证**。打不开的原因可能是观测环境叠加层，未定论，不据此判产品缺陷 |
| 16 | 悬停后向右展开 5 个列表 | 通过 | `ticket-4-online-menu-and-lists.md` §1.4（父 `li` 内嵌 `ul.submenu`）、§三（悬停展开成立） | 2 | |
| 17 | 子菜单显示重命名后的实际名称 | 通过 | `menu-lists.mjs`、`mv3-writable/isolated.js:menuTick()`（`menu.show(root, view.lists, …)` 传 `view.lists` 的实际 `name`）；`menu-lists.test.mjs` | 1–2 | 名称来自 store，不是常量 |
| 18 | 新增界面跟随播放器主题和风格 | 部分通过 | `ticket-4-online-menu-and-lists.md` §1.5、§八 2；`ticket-7c-panel-styles.md` §3.3 设计决定 5；**【真】来源 #11 §3 第 6 项**（`:root` 四个候选变量里 `--primary-color: "#FF69B4"` 命中，面板内联样式恰为 `--moekoe-panel-accent: #FF69B4`，`getComputedStyle().borderLeft` = `2.4px solid rgb(255, 105, 180)`） | 2,3 | 上一轮两个缺口已消掉一个：**主色继承已在真机成立**（用户 `themeColor=pink` 真的成了面板强调色，且回填掉了「四个候选变量名哪个真机存在」这个未验证项）。**仍差**：没有明暗两套主题的像素级比对 |
| 19 | 父菜单移入子菜单时保持展开 | 通过 | `ticket-4-online-menu-and-lists.md` §1.4、§三 | 2 | |
| 20 | 键盘导航不触发播放器快捷键 | 通过 | `ticket-4-online-menu-and-lists.md` §1.7（`stopPropagation` 拦冒泡 keydown）、§三 | 2 | 依赖宿主用冒泡注册 keydown；宿主改捕获阶段则失效（§八 3） |
| 21 | 已有原生菜单功能保持可用 | 通过 | `ticket-4-online-menu-and-lists.md` §七（原三项「添加到歌单 / 分享 / 添加到下一首」都在） | 2 | 只做受控包装，不替换宿主菜单 |
| 22 | 本地/云盘沿用原操作，不新增右键添加菜单 | 通过 | `docs/adr/0004-online-only-add-menu.md`；`menu-lists.mjs` 只覆盖在线入口；`ticket-5-local-and-cloud-restore.md` §7 | 1–2 | 这是**刻意不做**，不是缺口 |
| 23 | 在线、本地、云盘都在目标范围内 | 通过 | `adapter.mjs:describeSong()`（`isLocal`/`isCloud`/在线三分支）、`adapter.mjs:capabilities()` 的 `sources`；`local-cloud-sources.test.mjs`；`ordinary-queue-file-fixture.md:82` 自检 4；**【真】来源 #11 §4 + §5 + §6**（三个来源**各自**在真实客户端真实开播：在线 `552E2FE7…`、本地 `local_1780804189713-571zfd8y7o3:…`、云盘 `3E00DF5D…`）；**【真+构造前置】来源 #11 §10.4 + §10.5**（在「宿主队列已有活动条目 + 权限已打开」的前提下，**从插件面板点本地/云盘条目**也真实开播：本地 `addLocalMusicToQueue`→`blob:` 源 `kTotalBytes 5116763`、云盘 `/user/cloud/url` 真解析） | 1–2,4 | 三来源**各自**真实开播成立，且**插件列表条目→宿主入口→真实开播**的完整链已在构造前置下取证（§10.6）。**仍未做**：「同一列表内三来源混合连续推进」这一场景（#11 §5.1/§2.5 已证 v1 插件列表永不自动出现 local/cloud 条目，只能靠夹具前置，属 TD9 层面而非本条缺口）。**已从「真实层未取证」移出** |
| 24 | 右键对应准确歌曲身份（虚拟滚动/过滤/排序后） | 部分通过 | `ticket-4-online-menu-and-lists.md` §1.6（四个入口身份都来自源对象，不来自显示文本）、§八 1、§九；**【真】来源 #11 §6.1/§6.6**（云盘 164 首是虚拟滚动：`RecycleScroller` 多实例，命中最外层时只渲染 8 行） | 2 | 差：只有 `Home` 入口做了端到端；搜索/歌手/专辑/新歌速递仍仅源码确认；**真实分页/虚拟滚动未验证**（#11 §6.6 明确记为未验证，只拿到首屏 8 行与首 60 行数据）。**真实层未取证 §8** |
| 25 | 任意目标列表统一末尾追加 | 通过 | `adapter.mjs:append()`（ID13）、`list-store.mjs:addItem()` 的 `items.push`；`append-rules.test.mjs` | 1–2 | |
| 26 | 添加不中断或重播当前曲 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3；`append-rules.test.mjs` | 2 | 追加不碰宿主队列，当前曲不受影响 |
| 27 | 暂停中添加不自动开播 | 通过 | `append-rules.test.mjs`、`isolated-session.test.mjs`；#6 验收 9 通过 | 1–2 | 添加路径不调 `play` |
| 28 | 连续添加 B、C 依次追加末尾 | 通过 | `append-rules.test.mjs`、`list-store.test.mjs` | 1 | 顺序即 `push` 顺序 |
| 29 | 添加后由当前模式自然决定后续，不引入优先待播 | 通过 | `addToNext` 在产品码 0 次（#6/#8/#9/#13 四票越界扫描均 0）；`ticket-4-online-menu-and-lists.md` §2.4 | 1–2 | 插件不建优先队列。宿主的原生「下一首播放」仍可能自建内部待播，那是宿主行为（见 §5 第 9 行） |
| 30 | 向非当前列表追加到其末尾 | 通过 | `adapter.mjs:append()`（不区分是否当前列表）；`append-rules.test.mjs` | 1–2 | |
| 31 | 向非当前列表添加保留其播放记录 | 通过 | `adapter.mjs:recordOf()`、`list-store.test.mjs`（append 不动 `records`） | 1–2 | |
| 32 | 无论当前或其他目标列表均末尾追加 | 通过 | 同 25/30；`append-rules.test.mjs` | 1 | 与 25 是同一实现的两种表述，均保持 |
| 33 | 同来源同曲在同列表只保留一份 | 通过 | `list-store.mjs identify`/`indexOfItem`；`list-store.test.mjs`、`append-rules.test.mjs` | 1 | 去重键是来源 + 可靠身份 |
| 34 | 同来源已存在只提示，保留位置和记录 | 通过 | `adapter.mjs:note()`、`adapter.mjs:recordOf()`；`append-rules.test.mjs`、`isolated-panel.test.mjs` | 1–2 | 只提示不移动 |
| 35 | 重复添加不建立任何优先标记 | 通过 | 产品码无待播结构（`intents`/`confirmations` 只做令牌失效，不承载顺序）；多票越界扫描 `addToNext` 0 次 | 1–2 | |
| 36 | 重复添加正在播放的同来源歌曲只提示「正在播放」 | 通过 | `isolated-panel.test.mjs`；`ordinary-queue-file-fixture.md:82` 自检 3 | 2 | |
| 37 | 同来源只提示「已存在」；跨来源同 hash 让我选择 | 通过 | `adapter.mjs:resolve()`、`list-store.mjs resolveConflict`（三选：保留原来源 / 改用新来源 / 取消）；`menu-lists.test.mjs`、`list-store.test.mjs` | 1–2 | 不自动替换 |
| 38 | 同一首歌可出现在不同列表 | 通过 | `list-store.test.mjs`（去重作用域是单列表）；`adapter.mjs:add()` | 1 | |
| 39 | 同名不同 hash 可共存；同列表同 hash 跨来源让我选择；不同列表可各存不同来源 | 通过 | `list-store.mjs resolveConflict` + `adapter.mjs:resolve()`；`list-store.test.mjs`、`append-rules.test.mjs`；**【真】来源 #11 §8.2/§8.3**（面板第 33/36 行分别命中 `B47479970DDE5312419CE2DB6A854551` / `47E1B66648543854C417FD776DC15279`，共用 `playHash BC97F6F1…`，音频真播，同名不串台）；**【真】来源 #11 §2.2/§8.4** | 1–2,4 | 「同名不同 hash 可共存 + 按 hash 定位」已由 L4 真机证。「同列表同 hash 跨来源冲突」在真实数据下**结构上不出现**（本地 hash 前缀 `local_` 结构上不可能等于 32 位 MD5，online∩cloud 查 491/164 交集 0，§8.4）→ 该**子项判不适用**（见 §5 第 45 行）；规则层三选（保留原/改用新/取消）仍由 L1/L2 证成立。「不同列表可各存不同来源」由 L1 证 |
| 40 | 可拖动条目并保存顺序 | 通过 | `isolated-lists.mjs:reorder()`、`adapter.mjs:move()`、`list-store.mjs:moveItem()`；`isolated-lists.test.mjs` | 1–2 | |
| 41 | 排序时当前音乐不中断且记录仍指向同一首 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3；`list-session.test.mjs`（记录跟身份） | 2 | **真实层未取证**：真实播放中的拖动。L2 用合成媒体 |
| 42 | 沿用播放器全局播放模式 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 2（顺序、单曲循环、随机三模式实测）；`adapter.mjs` 无模式写入口 | 2 | 插件不改模式、不存模式 |
| 43 | 单曲循环保持当前曲，追加不触发切歌/模式变化 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 2 与 `:241` 第三轮 §2；#6 验收 10 部分通过（追加有真 Electron 证据）；**【真】来源 #11 §9.1**（播放模式真的切到单曲循环 `player_playback_mode "0"→"2"`，窗口期《伤心太平洋》`currentTime 161.886→168.569` 单调递增、`paused:false`、队列 491 未动——单曲循环本身不断音） | 2 | **真实层未取证（部分）**：「单曲循环保持当前曲」已真机旁证；但「追加不触发切歌」的真机验证**卡在入口无法触发**——#11 §9.1 用首页行/队列行/合成事件三种方式都打不开宿主在线歌曲右键菜单。故「追加」这一半仍只有 L2 证据 |
| 44 | 随机/顺序/列表循环沿用宿主，不维护额外优先调度 | 通过 | 同 42；`addToNext` 0 次；`native-next-playback-experiment.md`（历史实验，已不作为要求） | 2 | **真实层未取证**：随机模式下「排序后续播」未断言（#4 §九） |
| 45 | 主动点歌从所选歌曲开头 | 通过 | 同 8；`mv3-writable/isolated.js:perform()`（`capability('play', …)` 在 `:267`）；**【真】来源 #11 §4.2**（`player_progress` `219.143189` → `25.788437`，即回到新曲开头；`audio.currentTime` 由 219.31 变为 23.38 再递增） | 2,4 | **已由 L4 回填** |
| 46 | 真正切换播放列表时使用目标列表及其记录 | 通过 | `adapter.mjs:activate()`、`adapter.mjs:selectSong()`、`adapter.mjs:restore()`；`list-session.test.mjs` | 1–2 | **真实层未取证** |
| 47 | 仅浏览另一列表不改变当前播放 | 通过 | `adapter.mjs:browse()`；`ticket-6` §3.1 | 1–2 | **真实层未取证** |
| 48 | 切换或重启不删歌、不回滚已保存顺序 | 通过 | `ticket-6-accounts-sessions-and-failures.md` §3.1/§3.3（Node 重启 + Electron 真页面重载）；#6 验收 3 通过 | 2 | |
| 49 | Worker 挂起和唤醒不丢已保存列表 | 通过 | `ticket-7c-real-client-install.md` §6.1/§6.2（真实客户端，空闲 90 秒后 `service_worker` target 消失，点刷新后令牌变化、491 首仍在，两轮）；`ticket-6` §3.4 | 3 | 这是本表少数真正拿到 L3 的条目 |
| 50 | 可移除单曲且不删除源文件 | 通过 | `adapter.mjs:remove()`、`list-store.mjs removeItem`（只动 `items`，无任何文件系统调用）；`list-store.test.mjs` | 1–2 | 产品码无 `fs`/无句柄删除 |
| 51 | 清空列表前获得确认 | 通过 | `adapter.mjs:requestClear()` → `adapter.mjs:cancelClear()`/`adapter.mjs:confirmClear()`（两段）；`isolated.js` 确认 UI；`adapter.test.mjs`、`isolated-panel.test.mjs` | 1–2 | |
| 52 | 当前播放条目不提供删除按钮，普通条目仍可移除且音乐不中断 | 通过 | `isolated-lists.mjs`（当前曲保护）、`ticket-4` §五 5.2 变异（当前曲保护真的会红）；`isolated-panel.test.mjs` | 2 | |
| 53 | 确认清空当前列表后停止并清内容和记录 | 通过 | `adapter.mjs:confirmClear()`（清 `items`、清 `records`、`epochs++`）、`ordinary-queue-file-fixture.md:217` 第三轮 §1（`pause`+清队列+清记录，模式不变；在途意图在调用宿主**之前**被拒，`deferredAfter.state="rejected"`） | 2 | **真实层未取证**：真实播放中确认清空、以及清空后重建不回流旧曲（#4 §九） |
| 54 | 整理其他列表不影响当前音乐 | 通过 | `ordinary-queue-file-fixture.md:217`（非当前列表清空不影响当前播放）；`append-rules.test.mjs` | 2 | **真实层未取证** |
| 55 | 移除记录曲后优先原后一首，否则前一首 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3（`recordAfter:"C"` / `"A"`，回退目标也真实起播）；`list-store.test.mjs restorePlan` | 1–2 | **真实层未取证** |
| 56 | 原生「播放/播放全部」整份替换队列时由用户挑一个列表承接 | **通过** | 前半：`isolated-lists.mjs:recordNative()` → `session.note(...)` → `adapter.mjs:note()`，找到条目后只写 `doc.records[index]`（`test/isolated-lists.test.mjs` 的用例 `a native start updates the record of the current list and leaves browsing alone`）。后半：**ADR-0005（2026-11-17 用户决定保留选取器实现并改写规格；原规格要求「更新真正的当前列表」，现改为由用户挑一个列表承接整份新队列）**，实现由 **#14 `b43b49a`** 合入集成分支，证据 `docs/validation/ticket-7e2-queue-adoption.md`；**真机验收【真】来源 #16 `8872156` §B**：B.3 选取器出现与几何、**B.8 确认路径（只列表 3 变、顺序逐条相同、重载后仍在）**、B.5 取消路径、B.6 取消后什么都不写、**B.9 数字过期时确认被拒且列表 3 没被写坏** | 2–3,4 | 交互细节（`Esc` 真取消、拒绝提示文案与数字刷新、文档对齐）由 **#17 `d70a243`** 修复，隔离层已证，**真机复验待 #20**（见 §2.5）。#14 §6 已知限制仍在：`asked` 是进程内 Map、`reorder` 可能漏弹、与宿主「全部播放」无优先级仲裁 |
| 57 | 首次使用时原队列接入列表 1 且音乐不中断 | 部分通过 | `ticket-7c-real-client-install.md` §5.3/§5.4 + `imported:{count:491,skipped:0}`（真实账号、真实队列 491 首、不截断）；`ticket-3-five-lists-persistence.md` §「首次导入（ID7）」；**【真】来源 #11 §2.4**（`imported = {accountId:"[REDACTED_ACCOUNT_ID]", done:true}`，列表 1 = 491 条全 `source:"online"`）；**【真】来源 #11 §10.7**（夹具前置再还原后队列精确回到 491 行、存储 61943 B、SHA 与票初一致） | 2–3 | 「不截断」在 L3 已证并被 #11 §2.4/§10.7 复核。**仍差**：「音乐不中断」只在 L2 证过——真实客户端首次接入那一刻没有在播歌曲，无法在真机证明「接入时正在播放的曲不中断」。**已从「真实层未取证」移出**，缺口单列为已知边界 |
| 58 | 切换到新账号获得 5 个空列表，不导入旧队列 | 部分通过 | `adapter.mjs openAccount`、`list-store.mjs:emptyAccount()`；`ticket-6` §3.1（夹具账号 900000001→900000002） | 2 | 差：**真实账号切换从未做过**（#6 §6 限制 7）。所有账号都是夹具构造的。**真实层未取证** |
| 59 | 返回旧账号恢复其自己的列表和记录 | 部分通过 | 同 58；`ticket-6` §3.1（旧账号落盘、可恢复） | 2 | 同上，真实账号未切换 |
| 60 | 未登录时原播放器照常工作、多列表不启用、不产生访客数据 | 通过 | `ticket-6-accounts-sessions-and-failures.md` §3.2（退出登录不建访客列表集）、设计决定 5（`kind==='signed-out'` 才轮询）；`isolated-session.test.mjs` | 1–2 | |
| 61 | 退出或切换账号时保存旧数据且暂停原播放 | 通过 | `ticket-6` §3.1/§3.2 + 设计决定 3（`stopPlayback()` 先 `await session.settled()` 再 `capability('pause')`） | 2 | 真实账号切换未做（同 58） |
| 62 | 重启恢复名称/歌曲/顺序/记录/当前/浏览，插件不主动开播 | 通过 | `ticket-6` §3.3（新页面 + 新 Worker 实例）；`ticket-7c-real-client-install.md` §5.6/§9.1（跨重启只导入一次，`imported` 为 `null`）；#6 验收 2 通过；**【真】来源 #11 §2.4**（`record[0] = 生如夏花` hash `671F9C8F…`、`active = {accountId:"[REDACTED_ACCOUNT_ID]", generation:1}`、`imported.done = true`） | 2–3 | **真实层未取证**：真实重启后的恢复。#11 虽然采用「冷启动装插件」并复核了 `imported` 已消费，但**没有做「播一首 → 重启 → 验证恢复」**这一条（其 §1.4 是安装后首次启动，§4–§6 是连续会话）。#5 §6 限制 4 仍成立 |
| 63 | 保存失败被明确报告 | 通过 | `adapter.mjs:status()`、`adapter.mjs:onSaveError()`；`ticket-6` §3.9；#6 验收 11 通过 | 1–2 | |
| 64 | 损坏或未知版本数据不被自动清空覆盖 | 通过 | `list-store.mjs listShape`/`accountShape`（形状不符返回 `null`）；`ticket-6` §3.9；`list-store.test.mjs` | 1–2 | 保留原样并报错，不重写 |
| 65 | 旧账号异步结果在账号切换后被拒绝 | 通过 | `adapter.mjs` 的 `generation`/`epochs` 与 `adapter.mjs:assertLease()` 的账号代次守卫（`:222`），配合 `adapter.mjs:commitPlay()` / `adapter.mjs:confirmClear()` 里的代次比较；`ticket-6` §3.5；`ticket-4` §5.1 变异（账号代次过期拒绝提交真的会红） | 1–2 | |
| 66 | 手动点歌失败时说明原因并尽量保留原播放 | **通过** | `ticket-6` §3.7、§2.4 验收 8（合成载荷下能报原因）；**【真】来源 #11 §9.2** 是修复前的缺陷现场（真实断网后点在线歌曲，`effect={kind:"play",…}`、`records[0]` 从 `E5CC5B3E…` 改写成未开播的 `CF652DD5…`）；**修复证据**：**#18 `336c9cc`** 把判据从「`snapshot.current` 变了」改成「`playing===true` 且播放位置严格递增跨度 ≥600 ms」（`mv3-writable/isolated.js:confirmStarted()`，30×170 ms ≈ 5.1 s 预算，位置读 `localStorage['player_progress']`），**#19 `42b1c9f`** 为三条防御分支补变异测试；**真机复验**：7k `§F.3`/`§F.4`（半断网点歌 8.6 s 观察窗内存储规范哈希 `BF267348…` 前后相同 0 条差异，`records`/`items`/`current` 逐字节未变，+7.2 s 面板给中文原因 `播放失败：宿主没有真正开始播放：播放位置没有推进`，全程无「已播放」字样，五项断言全通过）与 7k `§G.1`–`§G.4`（联网后位置首推 +886 ms、记录首写 +1323 ms，晚 437 ms；第二次 +865/+1286 ms 晚 421 ms，另两次独立复现） | 2,4 | 由「未通过」（第二轮）→「部分通过」（第三轮，隔离修复）→ **「通过」**（本轮 7k 真机）。剩余口径：`Media` 域里没有 `kPlaying` 属性名，「真的出声」用 `playing===true` + `player_progress` 两次严格递增作等价间接证据（7k `§G` 已注明），不冒充票面字面信号；「保留原播放」指不写坏 `records`/`items`/`current`，宿主是否把上一首接回去不在本条断言内 |
| 67 | 播放失败沿用 MoeKoe 原有处理、保留条目、不新增重试上限 | 通过 | #6 验收 9 通过；`grep` 证据见 `ticket-6` §5.3；产品码无跳过计数/轮次上限；**【真】来源 #11 §9.2**（断网时宿主自带失败重试循环：约 5 秒内几十次 `playerCreated→kLoad→kWebMediaPlayerDestroyed`；插件未新增任何上限；`listCounts [491,4,0,0,0]` 条目保留） | 1–2 | **已从「真实层未取证」移出**：真实失败下宿主自带重试行为已观测，插件侧确实「沿用宿主、不新增上限、保留条目」。注意：另有一条真实缺陷（插件把失败误报成成功）已单列到第 66 条与 §5 第 48 行，与「不新增重试上限」是两件事 |
| 68 | 本地文件丢失、权限失效、云盘无权限有可理解提示 | 部分通过 | `ticket-6` §3.7（三种失败各保留条目与稳定来源身份）；`ticket-5` §六 1/2；**【真】来源 #11 §10.8**（真实环境下两条相关证据：①`LIMITS.hash` 曾两处不一致（`capability-bridge.txt:LIMITS`=64 vs `list-store.mjs:LIMITS`=128），>64 字符的本地 hash 直接返回 `unsupported payload`、面板提示「播放失败：unsupported payload」——**该缺陷已由 #15 `553e8ee`／`043ed50` 修（上限只由 `list-store.mjs:LIMITS` 注入，模板不再写死数字），本条证据采于修复前**；②`adapter.mjs:permissionOf()` 只调 `queryPermission`，**全仓 `requestPermission` 0 次**,23 条句柄权限全为 `prompt` 却无一处主动请求） | 2 | 差：①真实文件系统撤权、真实云盘鉴权失效的真机路径仍未跑；②**<64 字符提示可理解、>64 直接 unsupported payload** 这条缺陷已修（见 §5 第 49 行），但修复后未在真实客户端复验；③**v1 从不 `requestPermission`，使「权限失效」的提示分支在真机实际不可达**（见 §5 第 50 行）。**真实层未取证（剩余权限失效真机路径）** |
| 69 | 本地歌曲重启恢复依赖稳定来源和合法文件权限，不依赖过期临时地址 | 部分通过 | `list-store.mjs` 形状只存 `source/id/hash/name`（不含 URL/句柄，ID11）；`ticket-5` §2.1（不序列化 `File`，靠宿主身份键 `localSong:<hash>`）；**【真】来源 #11 §2.2 + §5.5**（`LocalMusicDB v2` 确有 `musicTracks` 22 条 / `folderHandles` 25 条；`folderHandles` 存的是包装记录 `{id:"folderHistory",folders:[{id,handle,name:"烟曲",timestamp}],timestamp}`，对它们直接调 `.queryPermission()` 会抛 `h.queryPermission is not a function`；真实本地曲的 `current_song.hash` 是宿主现算的 `local_<folderId>:<相对路径>`，与 `musicTracks` 记录一致） | 1–2 | 规则与形状已证，且 #11 用**真实本地文件**验证了身份键真的能对上宿主算出的 hash。**仍差**：真实 `queryPermission`/`requestPermission` 弹窗路径、真实权限失效后的恢复、真实重启后的本地恢复都没跑过（#5 §6 限制 1）。#11 §2.2 另给出一条约束：**插件不得自行拼装本地 hash**。**【真】来源 #11 §10.8** 又给出两处能力缺口：`LIMITS.hash` 两处不一致（64 vs 128）导致多数本地 hash 无法从面板点播；`localHandleRecord` 的 22/26 键是旧格式 `localSong:<文件名>_<字节数>_<时间戳>`（非 `<full hash>`）→ 归为 `no-record`。**真实层未取证（真实重启恢复与真实权限弹窗仍未做）** |
| 70 | 禁用或卸载并刷新后恢复原界面、保留当时原生队列 | 部分通过 | `ticket-7c-real-client-install.md` §8.1-§8.5（`electronAPI.uninstallExtension` 返回 `success/removedFromSession/removedFiles` 全 true；卸载后刷新原生界面完全恢复、无面板、文档高度回落 912、原生队列仍 491） | 3 | 差：**「禁用」路径未实测**，只测了卸载（#10 §12 限制 1）。**#11 也没有覆盖它**（其 §7 是系统控制入口，不含管理器 UI）。**真实层未取证 或后续真机轮**：管理器「禁用」按钮的真机复验 |
| 71 | 卸载不会合并其他列表或其他账号的歌曲 | 通过 | `ticket-7c-real-client-install.md` §9.1（重装后 `imported` 为 `null`，列表 1 仍 491 首、记录 `671F9C8F…` 保住，无合并）、§3.2（第三方插件 6 个文件字节与 SHA-256 逐条不变） | 3 | 单账号环境，跨账号合并无法在该环境证伪 |
| 72 | 中文说明清楚说明卸载及存储清理的数据风险 | 通过 | `README.md` §7「未验证项」与卸载/存储清理说明（#9 §5，205 行 9 节）；首版无导入导出已写明（ID21） | 1 | |
| 73 | 获得中文安装、使用、调试和卸载说明 | 通过 | `README.md`（205 行、9 节，整体重写为中文，#9 §5） | 1 | |
| 74 | 安装包符合官方目录要求，可用内置管理器安装 | 部分通过 | `ticket-7b-package-and-readme.md` §2/§2.1/§4（六条目、一层顶级目录 `moekoe-multi-playlist/`、`manifest.json` 在顶层、28 类坏包被拒）；`ticket-7c-real-client-install.md` §4（真实客户端装载成功） | 1–3 | 差：**客户端运行中经管理器 UI 的完整安装流程没走**，本票是「解压到目录 + 重启」（#10 §12 限制 2）。包结构本身已被校验器与真机装载双证 |
| 75 | 构建不匹配或适配失效时停止接管并保留数据 | 通过 | `adapter.mjs:BUILD` 指纹校验 + 结构探测；`ticket-7a-file-injection.md` §4.1；`ordinary-queue-file-fixture.md:82` 自检 10（错误指纹被拒 `build fingerprint mismatch`，恢复后立刻 `ok:true`） | 2 | 差一层：**真实客户端上版本失配的拒绝路径没在真机触发过**（#2 自检 10「真实客户端版本和写入事务未通过」）。保留数据这一点由「拒绝接管即不写入」保证 |
| 76 | 重载和退出时移除自己的菜单、监听及包装，不产生重复入口 | 部分通过 | `ordinary-queue-file-fixture.md:82` 自检 12（页面重载与会话移除后刷新再加载通过、整页重载后写入保留且面板唯一）；`ticket-6` §3.6（同页二次注入）、§2.4 验收 6 部分通过 | 2 | 差：①**SPA 路由切换未验证** —— 路由切换时 `pagehide` 不触发，监听与观察器会留到页面卸载；且「宿主替换 `body` 子节点导致面板被摘掉」未验证，面板不会自动重挂（#6 §6 限制 3）；②**包装还原本身也没有真机证据** —— `capability-main.js:releaseMenuCapture()` / `releaseAllCaptures()` 的还原逻辑只有「真生成物 + 桩宿主」的隔离证据，`ticket-39-wrapper-restore.md` §6 限制 1 自述「本票没有真机验证…『真机上重载后包装确实不在了』需要真机确认」。**真实层未取证** |
| 77 | 只申请必要权限、不记录登录票据 | 通过 | `mv3-writable/manifest.json`（`permissions: ["storage"]`，无 `host_permissions`、无 `web_accessible_resources`、无远程脚本）；`adapter.mjs:identity()` 只取 `userid` 的字符串形式，不复制账号对象；`ticket-7b-package-and-readme.md` §3 | 1–3 | 只存账号 ID（`LIMITS.account=64`），无票据、无昵称/头像/设备 ID 代身份（ID5） |
| 78 | 技术门槛有可复现的通过标准和停止条件 | 通过 | 各票证据文档的「已知限制 / 未做到 / 移交」节 + 复现命令（`ordinary-queue-file-fixture.md:60`、`ticket-3` :231「复现」、`ticket-4` :477「十、复现」、`ticket-7b` §4 坏包对照、`ticket-7c-panel-styles.md` §5.4 变异反证） | 1–3 | 每票都写清了停在哪、为什么停、谁接手 |

### 2.1 统计（回填后定稿：#11 `243abbe`、#14 `b43b49a`、#15 `553e8ee`、#16 `8872156`、#17 `d70a243`、#18 `336c9cc`、#19 `42b1c9f` 均已并入集成分支；`#20`（7k）真机轮已完成，四项待回填已全部回填为【真机】通过，见 §2.5）

| 状态 | 条数 | 条目编号 |
|---|---|---|
| 通过 | 68 | 1–17,19–23,25–56,60–67,71–73,75,77–78 |
| 部分通过 | 10 | 18,24,57–59,68–70,74,76 |
| 未通过 | 0 | — |
| 不适用 | 0 | — |
| **合计** | **78** | |

**四态自检：68 + 10 + 0 + 0 = 78。** 与上一轮（67 / 11 / 0 / 0）相比：**通过 67→68、部分通过 11→10**，唯一变化是**第 4 条**由「部分通过」改判「**通过**」——依据是规格变更（ADR-0005：故事 4 原文「在原播放队列面板内管理列表」被用户 2026-11-17 改写为「在播放器页面内的列表浮层里管理列表」），该条原先唯一的扣分点正是「浮层而非原面板」。**这是判据变更，不是新证据**，与下一段第 66 条的修复型上调性质不同。上一轮（66→67）的变化是**第 66 条**由「部分通过」改判「**通过**」——依据是 #20（7k）真机轮 `§F`（半断网点歌零写入 + 中文原因）与 `§G`（联网后位置首推 +886 ms、记录首写 +1323 ms，晚 437 ms；第二次晚 421 ms）的双向证据，见 §2.5 第三、四项。`未通过 0 → 0`、`不适用 0 → 0` 未变。这不是放宽口径：第 66 条上一轮写的是「缺陷已在隔离层修复，真机复验待 #20」，本轮补的正是那一块真机证据。

另：**0 条待 #11**（#11 已合并为 `243abbe`，证据文档 `ee0bc52` 收尾到 §1–§14）；**16 条仍标「真实层未取证」**（15,24,41,43,44,46,47,53,54,55,58,62,68,69,70,76），缺口按 #11 的实际结论归类见 §2.4；其中依赖 #20 真机轮的四项单列在 §2.5。第三轮**没有**新增任何「真实层已取证」的条目——#16 是发现缺陷的真机轮，#17/#18/#19 都是隔离或规则证据。

**本轮（第二轮）从「真实层未取证」移出的 4 条**：第 **23**（条目级本地/云盘点播，§10.4/§10.5【真+构造前置】）、**57**（队列精确还原复核，§10.7；音乐不中断仍只有 L2，单列为边界）、**66**（已改判「未通过」，不再是待定）、**67**（真实失败下宿主重试循环已观测，§9.2）。第一轮移出的 2 条（第 8、45）保持不变。

**不适用仍是 0 条整条**：没有任何一条用户故事整体不适用的。只有第 **37 / 39** 条里的**子项**「同列表同 hash 跨来源让我选择」在真实数据下结构上不出现（本地 hash 不与 MD5 同形，online∩cloud 交集 0，§8.4），该子项判**不适用**（见 §5 第 45 行）；这两条其余子项（同名不同 hash 可共存、不同列表各存来源）仍为通过。

### 2.2 回填记录（第一轮 `6d18055`，第二轮 `ee0bc52` = 合并提交 `243abbe`）

| 回填依据（`ticket-7d-…md`） | 回填了哪些条目 | 结果 |
|---|---|---|
| §4 在线来源真实开播【真】 | 第 8、45 条 | 由「通过(L2)+待#11」升为「通过(L2+L4)」 |
| §3 面板浮层真机复验七项【真】 | 第 4 条、§5 第 8 行、L3 定义、ID8 说明 | 「界面不可用」结论撤销：`position:fixed`、视口内、`scrollHeight` 差 0、不遮挡播放条（留 14px）、收起/展开、主色继承 全通过 |
| §2.4 宿主队列无来源字段 + 同名不同 hash【真】 | 第 39、62 条、ID10 | 同名不同 hash 有真实素材；跨来源同 hash 现实场景判**不适用**；`imported.done=true` |
| §2.2 本地数据形态与权限【真】 | 第 69 条、ID11 | 本地 hash 由宿主 `KO(item)` 现算、`folderHandles` 是包装记录（`.queryPermission` 会抛错） |
| §5 / §6 本地 / 云盘真实开播【真】 | 第 23 条、ID15 说明 | 三来源**各自**真实开播成立；同列表混合仍未做 |
| §7 E 系统入口（第一轮 `6d18055` 读数：§7.2 通过 / §7.4、§7.5 记未通过 / §7.6 不适用） | ID15、§5 第 2 行 | 第一轮据此记「托盘与缩略图未通过」；**第二轮 `ee0bc52` 已改判托盘为通过【真】，更正见下方 §7.4 行** |
| §4.4 面板 `data-view` 是快照非实时 | 第 8 条注、第 1 节 L4「观测方法要点」 | 观测陷阱已记录 |
| §4.5 `main.log` 不含渲染进程 console | 第 1 节 L4「观测方法要点」 | 观测方法更正（票面 §2 前提不成立） |
| §6.6 云盘鉴权失效未做 / 分页未验 | 第 24、68 条 | 保持「部分通过 / 真实层未取证」 |
| §7.4 托盘「下一首」真机点击通过【真】 | 第 2 行（托盘项）、ID15 | 「未通过」→「通过【真】」，删除「未落入文档正文」旧注 |
| §7.5 缩略图未通过 / §7.6 媒体键不适用 | 第 2 行、ID15 | 保持：缩略图「未通过（观测手段限制）」、媒体键「不适用」 |
| §8.2/§8.3 同名不同 hash 按 hash 定位【真】 | 第 39 条、L4 骨架 D 组、ID10 | 同名不同 hash 升 L4【真】；`playHash BC97F6F1…`、面板第 33/36 行不串台 |
| §8.4 同列表跨来源同 hash 三选不适用 | 第 37/39 条子项、§5 第 45 行 | 子项判**不适用**（结构不出现）；规则层三选仍 L1/L2 |
| §10.4/§10.5/§10.6 条目级真机取证【真+构造前置】 | 第 23 条、§5 第 46 行、L4 骨架 G 组 | 插件面板点本地/云盘条目真实开播（须构造前置）；23 移出「真实层未取证」 |
| §10.7 队列/存储精确还原 | 第 57 条、第 71 条 | 493→491 逐行还原、存储 SHA 一致；57 移出「真实层未取证」 |
| §9.1 单曲循环追加「未通过（入口无法触发）」 | 第 43 条、§5 第 47 行 | 单曲循环本身不断音已旁证；「追加」入口真机打不开 |
| §9.2 断网失败【真】发现缺陷 | 第 66 条（改判未通过）、第 67 条、ID16/ID18、§5 第 48/53 行 | 插件把失败报成 `play` 成功并写脏记录；宿主自带重试循环 |
| §9.3 账号切换在途云盘请求 / §6.6 云盘鉴权失效 / §7.7 原生待播 = 未做（超出授权） | §5 第 9、39、42 行 | 均按「未做/未验证」如实登记，不冒充 |
| §10.8 两处 `LIMITS.hash` 不一致（64/128）+ `requestPermission` 0 次 + `localHandleRecord` 键格式混杂 | 第 68/69 条、ID11、§5 第 49/50/51 行 | 登记为**实现缺陷 / 能力缺口 / 已知限制**，写明真实影响 |
| §4.4/§5.8 面板 `data-view` 快照滞后一拍 | 第 8 条注、第 1 节 L4 观测要点、§5 第 52 行 | 观测陷阱已记录，不能当失败判据 |

> **仍需真机补证、本表未回填的**（第二轮后）：真实重启后的恢复、真实文件权限弹窗（且 v1 从不 `requestPermission`，属缺陷）、真实云盘鉴权失效（超出授权）、真实账号切换、真正右键入口、真实播放中的逐项整理操作、SPA 路由清理、管理器「禁用」路径。**在这些补齐前，本表不得被引用为「全部条目已通过 L4」。**

### 2.3 仍标「真实层未取证」的 16 条按依赖分组

| 依赖组 | 条目 | 还需什么证据才能落定 | 现在可否定 |
|---|---|---|---|
| 真实播放中的整理 / 浏览 / 清空 / 模式 | 41、44、46、47、53、54、55 | 真实播放场景下逐项操作 | 不可定 |
| 真实重启 / 真实权限恢复 | 62、69 | 播一首→重启→验证；`queryPermission` 弹窗路径（且 v1 不调 `requestPermission`） | 不可定 |
| 真实失败注入的剩余分支 | 68 | 真实文件撤权 / 真实云盘鉴权失效 | 不可定 |
| 真实账号切换 | 58 | 真机切一次账号 | 不可定 |
| 真正右键入口 | 15 | 真机点击一次宿主在线歌曲右键菜单（#11 §9.1 三法均未弹出） | 不可定 |
| 真实分页 / 虚拟滚动 | 24 | 真实滚到第 3 页再右键 | 不可定 |
| 真实单曲循环下的「追加」入口 | 43 | 需能打开宿主右键菜单→插件子菜单（#11 §9.1 卡在此） | 半可定（保持本曲不断音已证） |
| 管理器「禁用」 | 70 | 真机点一次禁用 | 不可定 |
| 重载清理 | 76 | SPA 路由切换下的清理 | 不可定 |

「真实层未取证」的判定标准只有一条：该条的用户可观察结果**只有在真实账号 + 真实音频 + 真实系统入口下才算数**。凡是能在 L1/L2 用规则或真实前端字节断言完毕的（例如 33 去重、10 不存秒数、77 权限清单），一律不挂「真实层未取证」。

**没有一条被判为「不适用」**：已取消的待播相关要求本来就不在这 78 条里（见附录 A），不是从这 78 条里划掉的。

### 2.4 「真实层未取证」16 条按 #11 实际结论归类（#11 已合并 `243abbe`，文档 tip `ee0bc52`）

原「待 #11」标签已全部按 #11 收尾后的实际结论落定，不再有悬空的待定项。归类只有四类：**未验证 / 未做 / 超出授权 / 未覆盖**（`未覆盖` = #11 本轮未涉及该场景，不改写为「通过」或「不适用」）。

| 条目 | 真实层缺口 | #11 实际结论（出处） | 归类 |
|---|---|---|---|
| 15 | 在线歌曲右键菜单「添加到播放列表」子菜单真机点击 | §9.1：首页行、队列行、合成 `contextmenu` 三法均打不开宿主右键菜单（`hasAddEntry=false`） | **未验证**（入口无法触发） |
| 24 | 云盘 164 首分页 / 虚拟滚动下的条目操作 | §6.6 / §8.4：`RecycleScroller` 多实例，只拿首屏 8 行与首 60 行数据，164 首未穷举 | **未验证** |
| 41 / 44 / 46 / 47 / 53 / 54 / 55 | 真实播放进行中的逐项整理 / 浏览 / 清空 / 模式切换操作 | #11 §11 未列、§12 未覆盖：本轮取证是「点一条→看是否开播」，没有在真实播放中逐项操作 | **未覆盖** |
| 43 | 单曲循环模式下「追加」不切歌 / 不插队 | §11 第 2 项：9.1 单曲循环下追加=**未通过（入口无法触发）**；本曲不断音已旁证（mode `"0"→"2"`、`currentTime 161.886046→168.568885` 单调、队列 491 未动） | **未通过**（追加半未验） |
| 58 | 真实账号切换 | §11 第 6 项：9.3 账号切换时宿主在途云盘请求=**未做（超出授权）**（不改账号数据/不登出） | **超出授权** |
| 62 | 播一首 → 重启 → 验证恢复 | #11 §11 未列：§1.4 是冷启动装插件，未做「播一首→重启→验证」 | **未覆盖** |
| 68 | 真实文件撤权 / 真实云盘鉴权失效 | §11 第 7 项：6.6 云盘登录失效路径=**未做（超出授权）**；§10.8 另记「v1 从不 `requestPermission`」（能力缺口） | **超出授权 / 缺陷** |
| 69 | 真实文件权限弹窗（`requestPermission`）路径 | §10.8：全仓 `requestPermission` 0 次，23 条句柄 `queryPermission` 全 `prompt`；`permissionOf` 只调 `queryPermission` | **未验证 / 缺陷** |
| 70 | 管理器 UI 的「禁用」按钮 | #11 §11 未列：§7 测的是系统托盘/快捷键等控制入口，不是管理器 UI 禁用 | **未覆盖** |
| 76 | SPA 路由切换下的清理 | #11 §11 未列 | **未覆盖** |

> 边界：`43` 的「单曲循环本身不断音」已由 #11 旁证成立，但**「追加」这半因右键入口打不开而未能真机验证**，故该条整体仍为「部分通过」，不因旁证升为通过。

---

### 2.5 「待 #20 回填」四项的回填结果（全部改为【真机】通过）

证据文档：`docs/validation/ticket-7k-real-client-round.md`（集成分支 `6ff0a79` 内为 729 行，含 A–H 节）与 `docs/validation/ticket-7p-real-round3.md`（348 行，7p 第二轮真机复验）。**注意**：7k 的 **M 节**（`M.0`–`M.4`）只存在于 `implement/ticket-20` 分支 `bbb7c05`／`2fa9c4d`／`d057d2b`，**尚未合入集成分支**；本表用到 M 节处已逐条标注该分支与提交，不写作「已合并」。

| 待回填项 | 回填结论 | 证据出处与关键原文 |
|---|---|---|
| ① `Esc` 真取消（真机按键路径） | **通过（真机）** | 7k `§C.3`（焦点在选取器内：真实 `Input.dispatchKeyEvent` `key:"Escape"`/`windowsVirtualKeyCode:27` 后 900 ms —— `hidden=true`、`data-adopt.active=false`、面板提示 `已取消同步`、`document.activeElement` 变 `BODY`、`queueLen=16` 未变）；`§C.4`（焦点先回 `body` 的真机路径：`t0=21:32:37.859` → **+200 ms** `active=false`/`hidden=true`/`已取消同步` → +1000 ms 仍关，未回弹）；`§C.7`（两次 Esc 前后规范哈希均 `1DF3E2C0…`，**0 条差异**，`counts` 仍 `[491,0,0,0,0]`）；`§C.5`（`settings.shortcuts` 八格里无 `Escape`；Esc 前后 `playing` 一直 `true`、进度 `82.403345 → 86.924279` 自然前进）。**附**：`§C.6` 记录同路径时序缺陷「Esc 后弹窗又被打开并停住」（5 次自然路径复现 2 次），已开 #21；修复后由 **7p `§3.1`** 在真机补做三轮（三个不同 queueKey：`我喜欢`16 / `考研数学必考曲目`10 / `苏音唯美，爱泷不悔`58），**+100 ms 即 `active=false`、之后 10 s 五次采样 `reopened` 全 `false`、提示 `已取消同步`、焦点回 `BODY`、三轮前后规范哈希都是 `ABA7F9C0…` / 64138 B**，7p 原文并写明与 #21 的三个修复提交（`ea83661` 会话层作废标记按 queueKey 记账、`6670560` 面板按 queueKey 作废 offer、`ff403e3` 观测在飞时记下待办）一致。 |
| ② 拒绝提示真机可读（中文短句、数字刷新、弹窗不关、零写入） | **通过（真机）** | 7k `§D.2`（真实点击 `.moekoe-panel__adopt-confirm` 后：提示 = `宿主队列已变化，已取消本次同步；请重新选择列表`，`p.moekoe-panel__adopt-hint` 与 `.moekoe-panel__output` 都是这句；**全文不含 `{`、`}`、`"`**，也不是裸的「拒绝同步」；`data-adopt.active=true`、弹窗 `hidden=false`；`data-adopt.count` **10 → 16** 且 hint 里「用这 N 首」同步变成「用这 16 首」；`pick` 由 2 回 `null`、`canConfirm=false`；`state-after-reject.json` 规范哈希 `1DF3E2C0…` 与基线**完全一致**）。`§D.2` 另注明「裸 JSON 只存在于 `data-view` 调试属性，没有漏到界面上」。 |
| ③ 半断网真机不写记录 | **通过（真机）** | 7k `§F.3(a)`（CDP 真断网后点面板第 2 行 `• 我的心太乱`，8.6 s 观察窗：`state-offline-before.json` 与 `state-after-offline.json` 规范 SHA-256 **同为 `BF267348…`**、`canon.mjs` 差异 **0 条**；`lists` 仍 `[491,0,16,0,0]`、`current=0`、`browsing=0`、`records[0].name` 仍 `心要让你听见`）；`§F.3(b)`（宿主 `playing=true` 但 `player_progress` 全程 `"0"`，**+7.2 s** 面板出现 `播放失败：宿主没有真正开始播放：播放位置没有推进`，观察窗内**无任何「已播放/播放成功」字样**）；`§F.4` 五项断言全 **通过**。`§M.1`（分支 `bbb7c05`）复现同一文案：切曲瞬间断网 → `progress` 全程 `"0"`、**+6623 ms** 出现该 `hint`，且 `.moekoe-panel__output` 为空（失败只写 `hint`）；`§M.4` 收尾队列 491 行 SHA-256 `B380D535…` 与基线**逐字节相同**，存储写回 `ABA7F9C0…` / 64138 B、`keyDiffs: []`。 |
| ④ 联网真机开播才写记录（不再早写 7 秒） | **通过（真机）** | 7k `§G.1`（点面板第 5 行 `• 心要让你听见`，200 ms 采样对齐两个量：`progress` 首次 > 0 在 **+886 ms**（`0.193101`）时 `records[0]` 仍是 `B5E47ED8…`；`records[0]` 首次写入在 **+1323 ms** 才变成 `8FB2573A…` = 该曲真实 hash，**晚于开播 437 ms**；`progress=0` 期间记录一次都没写；`lists` 全程 `[491,0,16,0,0]` 无条目被替换或重排）；`§G.2`（第二次独立测量：位置首推 +865 ms、记录首写 +1286 ms，晚 **421 ms**，证明延迟稳定非偶然）；`§G.3`（另两次独立复现，含存储差异清单）；`§G.4` 判定通过。**口径**：CDP `Media` 域实测 229 条事件里**没有 `kPlaying` 这个属性名**，故以「`playing===true` + `player_progress` 至少两次严格递增」作为等价间接证据，7k 已如实标注，不冒充票面字面信号。 |

四条**全部有逐字证据**，没有一条靠推断补空。回填后它们不再是待办，相关条目与决策的改判见 §2.1（第 66 条）与 §3.1（ID16、ID18）。

仍然成立的边界：**#19 `42b1c9f`** 只给 #18 的三条防御分支补测试（M1 读不到位置当 0、M2 确认跨度归零、M3 去掉回退重取基准）、**不改行为**，未据此上调任何功能项；**#16 `8872156` §C「缺陷 1 未通过」是修复前现场**，不能当作修复后结论——修复后结论用的是 7k `§F`/`§G`。

## 第 3 节 23 条实现决策的逐条核查

对照 `docs/requirements/multi-playlist-issue-spec.md:100-124` 的 ID1–ID23。判定只有三种：`遵守` / `部分遵守` / `未遵守`。每条给「决策原文摘要 → 当前实现 → 证据」。

| ID | 决策摘要 | 判定 | 当前实现与证据 |
|---|---|---|---|
| 1 | 按任务图顺序执行：先 #2 的 MV3 接入与普通队列验证，再推进后续票；保持独立插件与隔离验证 | 遵守 | 实际顺序 #2 → #3 → #4 → #5 → #6 → #7(a/b/c/d)，各票证据文档与合并提交链可核；本文件第 5 节即为该顺序的终态。`docs/planning/implementation-run.md` 任务图 |
| 2 | 以最新决定为准：路线 A 允许集中、版本锁定的宿主适配层；仅取消本地/云盘右键菜单，保留其队列播放与恢复；未授权宿主源码桥接 | 遵守 | `docs/adr/0003-version-adapter-prototype.md`、`docs/adr/0004-online-only-add-menu.md`；`menu-lists.mjs` 只做在线入口；`ticket-5-local-and-cloud-restore.md` §7「未新增本地/云盘右键菜单（按 ADR 0004 刻意不做）」；产品码无源码桥接 |
| 3 | 单一宿主适配边界：账号识别、队列快照、来源、菜单上下文、播放能力、生命周期全部收拢在一个适配模块 | 遵守 | 私有对象访问只在 `adapter.mjs` 与 `capability-main.js`（其生成源 `capability-bridge.txt`）。四票越界扫描一致（#6/#8/#9/#13）。**唯一残留**：`mv3-diagnostic/main.js` 9 处私有入口，属 #2 只读诊断原型，不在扩展加载路径（本票处置见 §5.2） |
| 4 | 构建兼容：目标 1.7.2，结合前端指纹与结构探测决定启用；失配拒绝接管并保留数据 | 遵守 | `adapter.mjs:BUILD`（`version:'1.7.2'`、`script:'index-8oha73DT.js'`、`sha256:'5a10f849…d3ee'`）+ `adapter.mjs:verifyBuild()`（脚本唯一性、同源、SHA-256）；`adapter.mjs:connectHost()` 的结构探测（唯一活动根 `roots`、唯一 `PlayerControl` `players`、`$pinia._s` 取 store）。实测：错指纹被拒 `build fingerprint mismatch`，恢复后 `ok:true`（`ticket-7a-file-injection.md` §5）。**缺口**：真实客户端上版本失配的拒绝路径没在真机触发过（#2 自检 10） |
| 5 | 组件与账号定位：复用唯一活动根/活动播放器/Store 定位；只取稳定账号 ID，不复制含凭证对象，不用昵称头像设备 ID 代身份 | 遵守 | `adapter.mjs:connectHost()` 的三段结构探测（`roots` 唯一性：`el.isConnected && el.__vue_app__ && el._vnode?.component?.appContext?.app === el.__vue_app__`；`players` 唯一 `PlayerControl`；`$pinia._s` 取 store）；`adapter.mjs:identity()` 只接受 `^[1-9]\d*$` 的数字字符串；存储里只有账号 ID（`LIMITS.account=64`） |
| 6 | 账号代次：账号变更使旧操作/异步结果/菜单上下文失效；未经确认的账号不得接收写入；每账号固定 5 个列表 | 遵守 | `adapter.mjs` 的 `generation` + `epochs[index]`，16 个方法入口统一走 `adapter.mjs:assertLease()`（`:222`，`adapter.mjs:commitPlay()` / `adapter.mjs:confirmClear()` 另加代次比较）；`saveErrorOwner` + `adapter.mjs:openAccount()` 归属重置（#6 设计决定 2）。变异 B/D 红（`ticket-6` §4.1/§4.2）。**如实标注**：`persist()` 的账号/代次守卫是冗余层，变异 A 不红（#6 §6 限制 5） |
| 7 | 初始化与恢复：仅首次在已登录状态启用时无中断接入原队列到列表 1；新账号空集；旧账号恢复自己数据；未登录照常；退出/切换保存并暂停 | 遵守 | `list-store.mjs:importQueue()` / `list-store.mjs:emptyAccount()`；`ticket-7c-real-client-install.md` §5.3/§5.6（真实账号 `imported:{count:491,skipped:0}`，跨重启只导入一次，重装后 `imported` 为 `null`）；`ticket-6` §3.1/§3.2 |
| 8 | 面板与菜单：**插件自建的页面内列表浮层承担主要列表管理**（可收起为把手，不嵌入宿主原队列面板），popup 仅可选说明或诊断；在线原菜单用受控包装取得真实上下文，保持原风格及右侧悬停，添加路径只有悬停子菜单、不弹选择面板 | 遵守 | 菜单侧完全遵守（`menu-lists.mjs` 受控包装、`ticket-4` §2.1/§1.4/§1.5）。面板侧由插件自建浮层 `aside[data-moekoe-writable]` 挂在 `document.body`（`mv3-writable/isolated.js:box.append()` 子节点顺序、`mv3-writable/isolated.js:mount()` 的 `document.body.append(box)`；`#13` §3.3 设计决定 2「浮层化而非塞进 `#app`」）。**判据变更（2026-11-17）**：原文写「原队列面板承担主要列表管理」，实现选了页内浮层——上一轮正因此记「部分遵守」。用户 2026-11-17 选择保留实现并改写本决策（ADR-0005），决策文本已改为「插件自建的页面内列表浮层」，实现与规格一致，扣分点消失。**回填**：#13 与 #11 §3 已把「形态」做成真机可用的浮层（真机 `position:fixed`、`parentElement === document.body`、`children.length === 10`） |
| 9 | 菜单对象匹配：来源识别必须来自稳定对象或经验证的行关联，不按显示文本或少量虚拟行猜测；每次打开菜单绑定账号代次；过期选择必须拒绝；方向键不传播 | 遵守 | `ticket-4` §1.6（四个入口身份都来自源对象）、§2.6（账号代次绑定）、§5.1 变异（账号代次过期拒绝提交真的会红）、§1.7（方向键 `stopPropagation`）。**缺口**：只有 `Home` 入口端到端，其余三个入口源码确认（§八 1） |
| 10 | 歌曲身份与来源冲突：不按歌名合并；同一列表内同一宿主 hash 只采用一种来源；跨来源冲突三选（保留原/改用新/取消），不静默删除或覆盖；不同列表可各用不同来源；同来源重复只提示不移动；不得伪造 hash | 遵守 | `list-store.mjs resolveConflict` + `adapter.mjs:resolve()`；`list-store.mjs:entryShape` 的 `sameKeys('hash,id,name,source')`；hash 一律来自宿主对象（`adapter.mjs:describeSong()` 的 `song.hash` 与 `song.hash || song.FileHash`），产品码没有生成/推导 hash 的路径；`append-rules.test.mjs`、`list-store.test.mjs`、`menu-lists.test.mjs`。**【真】来源 #11 §2.4/§2.2**：宿主 `localStorage.MusicQueue` 每项只有 `id/hash/name/img/author/timeLength`，**没有来源字段**，来源只能由插件 `describeSong()` 判定；本地 hash 是宿主 `addLocalMusicToQueue` 里 `KO(item)` 现算的 `local_<folderId>:<相对路径>`，**插件不得自行拼装**。跨来源同 hash 在真实数据下结构上不出现（见第 39 条） |
| 11 | 对象与持久化边界：可持久数据仅列表名称、顺序、来源描述、各列表记住的歌曲、当前/浏览列表、账号归属；不序列化 `File`/句柄/私有对象/临时音频地址；数据带版本；未知或损坏保留原样并报错 | 遵守 | `list-store.mjs` 的条目形状只有 `source/id/hash/name`（`list-store.mjs:entryShape`）、列表形状只有 `name/items`（`list-store.mjs:listShape`）、账号形状只有列表集 + 记录 + current/browsing（`list-store.mjs:accountShape`）；`list-store.mjs:renameList()`，以及 `list-store.mjs:entriesOf` / `list-store.mjs:describedEntry` 显式只复制四字段（多余键会被 `sameKeys` 拒绝，不是「忽略」）；`ticket-5` §2.1（不序列化 `File`，靠宿主身份键 `localSong:<hash>`）；`ticket-6` §3.9（未知/损坏不覆盖） |
| 12 | 浏览、点播与恢复：浏览不切换；点击歌曲从头播放；恢复从记录歌曲开头，无记录从第一首；空列表只提示；记录跟随身份而非旧索引 | 遵守 | `adapter.mjs:browse()` / `adapter.mjs:current()` / `adapter.mjs:browsing()` / `adapter.mjs:selectSong()` / `adapter.mjs:restore()`；`list-store.mjs:restorePlan()`、`list-store.mjs:indexOfItem()`（按身份查而非下标）；`isolated-lists.mjs:resume()` |
| 13 | 添加语义：任意目标统一末尾追加，不插队、不立即开播或切换，不改目标播放记录；暂停保持暂停；同来源去重只提示不移动；跨来源同 hash 按冲突规则；同曲可存在不同列表；**仅在线新增单曲右键入口** | 遵守 | `adapter.mjs:append()`（唯一添加实现，无 `at`/`before` 参数）、`list-store.mjs:addItem()` 的 `items.push`；`append-rules.test.mjs` 覆盖「不调 `addToNext`」；产品码 `addToNext` 0 次（四票扫描）；`menu-lists.mjs` 只有在线入口 |
| 14 | 模式与队列：插件不创建/保存/调度优先待播，**不调用 `addToNext`**；普通队列可拖动排序；自然续播、单曲循环及失败沿用宿主；不临时改变模式；旧固定 FIFO 与为待播清理而重载的路线撤销 | 遵守 | 产品码无待播结构、无模式写入；`addToNext` 0 次；`adapter.mjs:move()` + `isolated-lists.mjs:reorder()`（只重排列表，不碰宿主队列）；13 条 `retiredPending` skip 带 reason 记录被撤销的路线 |
| 15 | 播放行为验证门槛：验证普通队列在原生按钮、键盘/媒体键、托盘、自然结束与各模式下的结果，不要求统一接管；追加与整理不打断当前曲；单曲循环保持本曲；以实际媒体状态与歌曲身份验收 | 部分遵守 | 已做：原生 IPC 入口（`webContents.send('play-next-track')` 实测驱动 A→D→A）、模式矩阵（顺序/单曲循环/随机）、以**实际媒体状态与歌曲身份**验收（L2 的 `afterPlay.playing true`、`currentTime` 推进；L4 的 #11 §4/§5/§6）。**【真】来源 #11 §7.2**：全局快捷键 `Alt+Ctrl+Right`/`Alt+Ctrl+Left` 真机通过（按键后身份真的换歌 + 音频真的在播 + `audio.src` hash 段等于 `playHash` 小写）。**仍未做**：实体媒体键（#11 §7.6：ASAR 内四键计数全 0 → **客观不适用**）、任务栏缩略图真机点击（#11 §7.5 **未通过，受观测手段限制**）、故障路径。**已由 #11 §7.4 补正**：托盘「下一首」真机点击 **通过【真】**（真实鼠标，点前《谁伴我闯荡》`currentTime 250.42 paused:true`，点后《一丝不挂》`paused:false currentTime 55.34`，队列 491）。**另：#18 `336c9cc` 已给「故障路径」补上可证伪判据（隔离层）**——宿主收下但没出声即判 `failed`，真机复验待 #20 |
| 16 | 副作用与失败：既有包装可能在解析成功前暂停音频，返回歌曲对象不等于实际开播；必须验证完整状态与失败恢复，不能只检查返回值；跨账号后不得回滚旧队列 | 遵守 | 契约直接落实为 `selectSong`（只校验条目并交回 `{index,current,item}`，不写 `doc.current`）+ `commitPlay(token,lease)`（真开播后才同写 current 与 records，`adapter.mjs:beginPlay()`/`adapter.mjs:commitPlay()`）；失败判据经 **#18 `336c9cc`** 从「`snapshot.current` 变了」改为「`playing===true` 且播放位置严格递增跨度 ≥600 ms」（`mv3-writable/isolated.js:confirmStarted()`），**不再只检查返回值**；#11 §9.2 的断网缺陷已修，并由 **#20（7k）`§F`/`§G` 真机双向验证**（半断网零写入、联网后位置首推 +886 ms 而记录首写 +1323 ms）；`setQueue` 只用于夹具还原、插件追加路径从不调用它（#11 §5.7/§6.7） | 判定由「部分遵守」上调为「遵守」：原先扣分的「只检查返回值」这一条已被 #18 改掉且真机证伪了旧行为（7k §F.4 五项全通过） |
| 17 | 整理规则：只改列表不删文件或收藏；当前播放条目不提供删除按钮；普通移除与拖动不断音；确认清空当前列表后停止、清内容及记录、保留模式；其他列表整理不影响当前音乐；记录曲被删时优先原后一首否则剩余前一首，空则清记录 | 遵守 | `adapter.mjs:remove()`（无文件操作）、`adapter.mjs:move()`、`adapter.mjs:requestClear()`→`adapter.mjs:confirmClear()` 清空三段、`adapter.mjs:confirmClear()`（`items.length = 0`、`records[index] = null`、`epochs[index] += 1`）；`ticket-4` §5.2 变异（当前曲保护先停播放真的会红）；`ordinary-queue-file-fixture.md:217` 与同一文件 `:82` 自检 3（`recordAfter:"C"` / `"A"`） |
| 18 | 失败处理：沿用 MoeKoe 原有规则，不新增自动跳过计数或「一轮列表」上限；保留条目并显示可理解失败状态；覆盖断网、鉴权、文件丢失、权限失效；不伪报开播成功 | 遵守 | 产品码无跳过计数/轮次上限，宿主自带重试循环（#11 §9.2、`ticket-7k` §F）；失败时保留条目并给中文原因：7k `§F.3(b)` `播放失败：宿主没有真正开始播放：播放位置没有推进`、`§M.1`「失败只写 `hint`、`output` 为空」「成功播放后 `hint` 才清空」；**「不伪报开播成功」已由真机证伪旧行为并修好**——#11 §9.2 是修复前现场（`effect={kind:"play"}` + `records[0]` 被写脏），修复后 7k `§F.3(a)` 规范哈希 `BF267348…` 前后相同 0 条差异、`§G` 记录严格晚于开播 | 判定由「部分遵守」上调为「遵守」。**边界**：鉴权失效（云盘登录失效）与文件权限失效仍未真机覆盖（见第 2 节 68、69 条与 §5 第 39、40 行），本条按已覆盖的断网路径与「不伪报」核心断言判遵守，不据此声称四类失败全覆盖 |
| 19 | 模块职责：content script 负责页面接入/交互/清理；Worker 负责消息校验/账号隔离持久化/错误协调；适配层负责宿主能力；跨世界桥用限定动作字段；不假定 MAIN 有扩展 runtime，不假定 Worker 能访问页面全局 | 遵守 | `capability-bridge.txt:ACTIONS`（`snapshot`/`context`/`append`/`play`/`pause`/`cover` 六种，限定动作）；`worker.js:onMessage()` 只校验 `sender.id !== chrome.runtime.id`；`ticket-7a-file-injection.md` §5 实测 `capabilityBridge true` / `pageRuntime false`（MAIN 无 `chrome.runtime`）；`ticket-2`/#2 自检 8 多字段消息被拒 |
| 20 | 权限与依赖：从最小 `storage` 候选开始，分别验证注入匹配、网络目标与 MoeKoe 自定义权限；不预先添加不必要权限或运行依赖；内部方法不能称为官方公开接口 | 遵守 | `mv3-writable/manifest.json`：`permissions: ["storage"]`，**无** `host_permissions`、**无** `web_accessible_resources`、无 `moekoe_permissions`、无远程脚本、无第三方依赖（`ticket-7b-package-and-readme.md` §3；四票越界扫描一致）；`#2` 自检 11 记录了「原先只匹配 127.0.0.1 属未通过」，后由 #8 收窄补齐 |
| 21 | 退出与升级：清理只移除本插件拥有的监听/观察器/菜单/函数包装；禁用或卸载并刷新后保留当时原生队列，不回滚首次启用前的旧队列；首版不做导入导出，说明清理存储与身份变化的风险 | 部分遵守 | 清理侧：`globalThis[PANEL_MARK]` 占位与 `pagehide` 让出、只移除自有监听（#6 设计决定 4；#13 越界扫描）。卸载侧：真实客户端已证保留原生队列 491 首、不回滚（`ticket-7c-real-client-install.md` §8.5）。首版无导入导出 + README 风险说明（`#9` §5）。**缺口**：**禁用路径未实测**（#10 §12 限制 1）；SPA 路由切换下的清理未验证（#6 §6 限制 3）；**函数包装的还原本身也没有真机证据**（`capability-main.js:releaseMenuCapture()` / `releaseAllCaptures()` 只有「真生成物 + 桩宿主」的隔离证据，`ticket-39-wrapper-restore.md` §6 限制 1） |
| 22 | 停止条件与原生待播边界：不修改主程序、不做全局 Audio/原型/定时器/IPC 劫持、不操作真实账号或异常客户端、不部署发布；用户自行用原生「下一首播放」仍可能建立宿主内部待播，受影响时须复现并报告或安全拒绝，不隐藏旧曲回流 | 遵守 | 未改主程序（全部改动都在 `prototypes/version-adapter/` 与 `docs/`）；无全局劫持：四票越界扫描 `ipcRenderer` 0、`eval(` 0、`new Function` 0、无宿主同名 IPC 监听（宿主 `PlayerControl` 卸载时对 8 个频道 `removeAllListeners`，所以插件只包装 exposed 方法）；未部署/未发布（无 push、无 Release）。原生待播边界已如实复现并写成文档：`native-next-playback-experiment.md:43-51`（原生点歌、播放全部、队列替换与清空均不能清除宿主旧待播），且该风险在 `limited-v1-scope.md` 与 `ticket-4` §八 保留为「需验证的兼容状态」，没有隐藏 |
| 23 | 未来交付：错误处理、配置保存、基础测试、中文 README，再检查单层顶级插件目录、清单与资源引用，生成符合官方管理器要求的本地 ZIP；安装包与上架/Release/推送分别处理 | 遵守 | 错误处理（`status()`/`onSaveError`）、配置保存（`chrome.storage.local`，名称/顺序/记录/current/browsing/账号归属）、测试（196 / 259）、中文 README（205 行 9 节）、ZIP 六条目一层目录 + `verify-package.mjs` 28 类坏包 + 真机装载。上架/Release/推送均未做（本票与全部前序票都只做本地提交与合并） |

### 3.1 统计

| 判定 | 条数 | ID |
|---|---|---|
| 遵守 | 21 | 1,2,3,4,5,6,7,8,9,10,11,12,13,14,16,17,18,19,20,22,23 |
| 部分遵守 | 2 | **15**（全局快捷键与托盘真机通过；任务栏缩略图「未通过（受观测手段限制）」、实体媒体键「不适用」；故障路径判据已由 #18 加固）、**21**（禁用路径未实测、SPA 路由切换清理未验证） |
| 未遵守 | 0 | — |

**三态自检：21 + 2 + 0 = 23。** 与上一轮（20 / 3 / 0）相比：**ID8 由「部分遵守」上调为「遵守」**——它原先的扣分点是「面板没塞进宿主原队列面板、而是自建浮层」，而用户 2026-11-17 选择保留浮动面板实现并改写决策 8 的文本（ADR-0005），扣分点随规格改写消失；**这一条的改判依据是规格变更，不是新证据**，与下面 ID16/ID18 的修复型上调性质不同。**ID16 与 ID18 由「部分遵守」上调为「遵守」**——两者原先的扣分点都是 #11 §9.2 记录的真实断网缺陷（把失败报成 `play` 成功、`records[0]` 被写脏、只检查返回值）。该缺陷由 #15 `553e8ee` + #18 `336c9cc` 修好，并在 #20（7k）真机轮用双向证据确认：半断网点歌 8.6 s 内存储规范哈希 `BF267348…` 前后相同（`§F.3(a)`）、面板给中文失败原因且无「已播放」字样（`§F.3(b)`/`§F.4`）、联网后位置首推 +886 ms 而记录首写 +1323 ms（`§G.1`，第二次 +865/+1286 ms）。**这不是放宽口径**：上一轮把这两条下调正是因为真机证明了缺陷，本轮上调是因为真机证明了修复。ID15 与 ID21 的扣分点与 #18 无关，保持「部分遵守」。

两条「部分遵守」都不是规则层面的随意违背，而是**覆盖面或真实环境暴露的缺口**，且都已在第 2 节落到具体用户故事上（70 / 76），没有重复计分。上一轮记在这一段的第 4 条（面板形态）已由 ADR-0005 改判为「遵守」——它的扣分点是**规格选择**而非实现缺口，改写后不再计分。

---

## 第 4 节 12 条测试决策的核查

对照 `docs/requirements/multi-playlist-issue-spec.md:126-139`。判定：`做到` / `部分做到` / `未做到`。

| TD | 决策摘要 | 判定 | 说明与证据 |
|---|---|---|---|
| 1 | 一个主要测试边界：以「多列表操作会话」的用户命令与可观察结果为主，从浏览/添加/点播/恢复/移除/清空/排序/退出/账号变化进入，断言列表内容、当前/浏览列表、播放记录、实际下一首、错误状态与数据归属 | 做到 | `test/list-session.test.mjs`、`test/isolated-lists.test.mjs`、`test/isolated-session.test.mjs` 都从会话命令进入；断言对象正是这几项。没有新增分散的私有组件测试接口 |
| 2 | 替身位置：音乐网络、凭证、文件与持久化失败在宿主适配/存储等外部依赖边界模拟；不逐个 mock Vue/Pinia/DOM 内部函数 | 做到 | 隔离场景载入真实 `dist` 字节与真实 Vue/Pinia，替身只在 `sandbox.js`（网络/账号/preload/音乐服务/存储）与 Worker 存储边界；`test/` 下无 Vue/Pinia 内部函数 mock |
| 3 | 优先测外部行为：不以组件数组下标、压缩符号名、私有字段层级、方法调用次数或复制实现步骤当成功标准；调用计数只作为诊断证据；正式播放测试必须断言真实后续曲目与停止行为 | 做到 | 播放类断言用的是真实后续曲目与媒体状态（A→D→A、`recordAfter:"C"`、`currentTime` 推进、`afterPlay.playing true`/`afterPause.playing false`），不是返回值自述；调用计数只出现在变异诊断里（`ticket-6` §4）。**需要留意的一处边界**：`#13` 把 DOM 子节点位置（列表行 `children[2]`、歌曲行 `children[3]`）写成契约断言——那是 DOM 契约而非组件数组下标，且 `#13` 明确「顺序不变」，可接受，但它确实是位置型判据 |
| 4 | 既有测试先例：复用现有 Node 规则检查与固定生产前端隔离测试，数量以运行报告为准 | 做到 | 未重构测试体系；本文件所有数字都取自运行报告（`npm test` 196、`test:all` 259/246/13 skip），不手算、不相加 |
| 5 | 生产前端集成证据：隔离页用原始生产前端字节，替换账号/队列/preload/音乐服务，禁用音频与外部请求；能证明组件定位/反应式账号变化/快照/菜单子集，**不能证明真实鉴权、文件权限、扩展装载或物理播放** | 做到 | `ticket-7a-file-injection.md` §5：真实 1.7.2 `dist`（853 914 B，指纹 `5a10f849…d3ee`）、`blockedRequests 0`、真实 `preload.cjs` 原件；各票明写不能证明的四项。本文件第 1 节把它固化为 L2 定义 |
| 6 | 普通队列优先回归：验证追加、替换、当前曲同步、暂停、点播、恢复与清空，覆盖保留的系统入口与自然结束；旧包装绕过是历史证据 | 做到 | `ordinary-queue-file-fixture.md`（352 行）即该回归；待播仲裁撤销后不再作为门槛，`retiredPending` skip 保留记录 |
| 7 | 添加与模式矩阵：所有目标统一追加、重复只提示不移动、添加不改变播放/暂停；排序保存、记录按身份；验证冲突三选、过期账号选择拒绝、保存失败、首次接入/原生更新冲突不丢数据；**另测用户先使用原生下一首播放后的兼容状态** | 部分做到 | 前者全部有测试（`append-rules`/`list-store`/`list-session`/`menu-lists`）。**差两块**：①「用户先用原生下一首播放后的兼容状态」只在 `native-next-playback-experiment.md` 有历史实验，未作为正式测试项进矩阵；②随机模式下「排序后续播」未断言（`ticket-4` §九） |
| 8 | 账号与存储矩阵：未登录、新账号空列表、仅首次接入、旧账号恢复、退出暂停、身份快速切换、过期异步结果/菜单拒绝、保存失败、未知格式与损坏数据不覆盖 | 做到 | `ticket-6-accounts-sessions-and-failures.md` §3.1–§3.9 逐项对应；夹具账号 900000001/900000002。**注**：这里证的是**规则与夹具账号**，真实账号切换属 L4（第 58/59 条已按「部分通过」记，未在此重复计分） |
| 9 | 来源与菜单矩阵：右键添加只覆盖首页/搜索/歌单详情/专辑等在线入口，验证真实行匹配、过滤/排序/虚拟滚动、右侧悬停、移入子菜单、主题与键盘隔离；本地/云盘不验收新增菜单，仍验证来源身份、跨来源同名、不同 hash 混合、同列表同 hash 冲突、不同列表来源恢复 | 部分做到 | 做到：真实行匹配（`Home`）、右侧悬停、移入子菜单、主题作用域、键盘隔离、本地/云盘不验收新增菜单（如实）、跨来源同名/不同 hash 混合/同列表同 hash 冲突/不同列表来源恢复。**差**：搜索/歌手/专辑/新歌速递只有源码确认；过滤/排序/虚拟滚动未验（`ticket-4` §八 1、§九）。**【真】来源 #11 §6.1/§6.6** 进一步确认了这一点：云盘 164 首为虚拟滚动（`RecycleScroller` 多实例），只拿到首屏 8 行与首 60 行数据，**分页/虚拟滚动仍未验证** |
| 10 | 真实播放与恢复：在另获授权的可用测试环境里验证真实三来源开播、当前歌曲同步、队列顺序、文件句柄/权限恢复、失败处理、当前曲保护、整理不断音、确认清空后停止且无错误旧曲回流；**音频必须真的进入期望状态；准备结果和隔离断言不足以通过该层** | **部分做到**（回填后） | **已证明**（【真】来源 #11 分支 `6d18055`）：①在线真实开播（§4：`current_song.hash` `671F9C8F…`→`552E2FE7…`、`paused true→false`、`currentTime` 23.38→25.77 递增、`Media` 域 `kStarting`→`kPlaying`→`kPlay`、`flac`/`FFmpegAudioDecoder`、队列仍 491）；②本地真实开播（§5：真实 `local_…` hash、`blob:` 源、`kTotalBytes 7918408` 与磁盘 `size` 完全相等、队列 491→492→491 逐行 `identical`）；③云盘真实开播（§6：`/user/cloud/url` 真实解析、`audio.src` 含本曲 hash 小写、`currentTime` 33.16→35.49 递增、`mp3`/`192092` bps、队列精确回滚）；④真实系统入口——全局快捷键与**托盘「下一首」**都真的换歌且出声（§7.2、§7.4）；⑤当前曲同步——插件记录随真实推进跟到新曲（§4.3、§5.8）；⑥**同名不同 hash 按 hash 定位**（§8.2/§8.3，`playHash BC97F6F1…`，面板第 33/36 行不串台）；⑦**条目级真机取证【真+构造前置】**——从插件面板点本地/云盘条目真实开播（§10.4/§10.5）。**未证明 / 未做到**：真实**重启后**的恢复；真实**文件权限失效**（`queryPermission`/`requestPermission` 弹窗路径，且 v1 从不 `requestPermission`）；真实**云盘鉴权失效**（§6.6 记「未做」）；单曲循环下的「追加」入口真机打不开（§9.1）；切账号在途未做（§9.3）。**并且，真实失败注入（§9.2）本轮做了，但结果是发现缺陷**——断网时把失败报成 `play` 成功并写脏记录（§5 第 48 行），`records[0]` 被改成未开播的 hash，违反本条要求的「失败处理」。**仍非终局**：真实层未取证 §9 剩余分支与 #14 落地、且上述缺陷被处置后复核。判定依据仍是同一把尺子——**音频必须真的进入期望状态**，而 #8 的静音 wav 只证明「宿主真的启动了媒体」。第三轮补充：#18 `336c9cc` 修好了「伪报成功」的判据（隔离层），但 TD10 的尺子要求**真机**音频进入期望状态，故仍为「部分做到」；#16 `8872156` 的真机轮只覆盖到选取器与两条缺陷现场，未覆盖真实重启恢复 / 文件权限失效 / 云盘鉴权失效 |
| 11 | 扩展生命周期：单独验证 MV3 装载、ISOLATED 与 MAIN 通信、Worker 挂起/唤醒、页面与路由重载、插件重载和退出清理；不得把普通网页原型当已安装扩展 | 部分做到 | 做到：MV3 装载（真实客户端宿主日志）、ISOLATED/MAIN 通信、Worker 挂起/唤醒（真实 90 秒空闲两轮）、整页重载（去掉重复注入）。**差**：**路由重载未验**（SPA 切换 `pagehide` 不触发）、**插件重载**（禁用按钮）未实测、退出清理部分；**函数包装还原**（`capability-main.js:releaseMenuCapture()`）只有隔离证据，`ticket-39-wrapper-restore.md` §6 限制 1 自述「本票没有真机验证」。`ticket-6` §6 限制 2/3、`#10` §12 限制 1 |
| 12 | 完成标准：按当前用户故事与更新后的验收矩阵核验；**已取消的待播场景不计入未完成需求**，历史 26 类清单相应项由本节替代；普通队列、来源、生命周期与真实环境缺证据时明确保留；中文说明、资源及 ZIP 属完整交付验收 | 部分做到 | 做到：已取消待播不计入（13 条 `retiredPending` skip 每条带 reason，附录 A 单列）、中文说明/资源/ZIP 已交付并验收。**差**：真实环境缺证据项确实「明确保留」了（第 2 节 20 条「真实层未取证」+ 12 条「部分通过」），正因为保留，完成标准整体尚未满足（见第 6 节） |

### 4.1 统计

| 判定 | 条数 | TD |
|---|---|---|
| 做到 | 7 | 1,2,3,4,5,6,8 |
| 部分做到 | 5 | 7,9,10,11,12 |
| 未做到 | 0 | — |

**三态自检：7 + 5 + 0 = 12。**

> **三节计数之和自检（供复核）：第 2 节 68 + 10 + 0 + 0 = 78 / 78；第 3 节 21 + 2 + 0 = 23 / 23；第 4 节 7 + 5 + 0 = 12 / 12。三节逐行表与各自统计表条数一致，无缺项、无重复。** 复核办法：`docs/validation/final-acceptance-matrix.md` 第 2 节表内编号 1–78、第 3 节 ID 1–23、第 4 节 TD 1–12 各自唯一且连续。

**TD10 仍为「部分做到」**（第一轮 `6d18055`、第二轮 `ee0bc52`、第三轮 `b43b49a`–`42b1c9f`、第四轮 `#20` 7k 真机）：已证明的是真实三来源开播、托盘与全局快捷键、当前曲同步、同名不同 hash 按 hash 定位、条目级真机取证（构造前置）、选取器三条路径（#16 §B）、**真实失败注入与恢复（7k `§F` 半断网零写入 + 中文原因、`§G` 记录严格晚于开播 437/421 ms）**。仍缺：**真实重启后恢复**、**真实文件权限失效**（`queryPermission`/`requestPermission` 弹窗）、**真实云盘鉴权失效**（7k `§F` 只覆盖「宿主 API 可达、媒体流不可达」的半断网，整机断网未做）。仍非终局，待这三块补上后复核；判定尺子仍是「音频必须真的进入期望状态」。

---

## 第 5 节 跨票遗留项终态表

票面硬要求「不允许漏项」。下表把 #2 / #3 / #4 / #5 / #6 / #8 / #9 / #10 / #13 关闭评论里所有出现过「部分通过 / 未通过 / 未验证 / 移交 / 已知限制 / 顺手项」的条目逐条收敛，并在第一轮回填补入 #11 取证 / #14 探查中新出现的 8 行（编号 36–43），第二轮回填（#11 `ee0bc52` 收尾后）补入 10 行（编号 44–53），**第三轮（#14–#19 合并后）再补入 5 行（编号 54–58）**。**共 58 行，每条都有终态，没有一行留空。**

终态只有五类：`已解决`（后续票补上了）、`部分通过`（仍是缺口）、`未实现`（根本没有对应代码）、`不适用`（客观不成立）、`已知限制`（判定为不修或修不了，写清理由与接手方）。凡需要真实播放才能定的，加标「真实层未取证」。

| # | 遗留项 | 出处 | 终态 | 处置 |
|---|---|---|---|---|
| 1 | 实体媒体键 `MediaPlayPause`/`MediaNextTrack`/`MediaPreviousTrack`/`MediaStop` | #2 自检第 2 条 | 不适用 | ASAR 内四者计数全 0，宿主根本没有注册系统媒体键。不是插件缺口，也不再挂「待验证」 |
| 2 | 真实托盘 / 任务栏缩略图 / 全局快捷键 / 实体媒体键 点击 | #2 自检第 2 条「移交 #7」 | 部分通过 | 四项分开记（第二轮回填基线 `ee0bc52`）：**全局快捷键 `Alt+Ctrl+Right`/`Alt+Ctrl+Left` 通过【真】**（§7.2）；**托盘「下一首」真机点击通过【真】**（§7.4，真实鼠标：在「显示隐藏的图标」溢出层用 UIA 定位托盘图标 → 右键弹出真菜单 → 点「下一首」；点前《谁伴我闯荡》`8C93B835…` `paused:true currentTime 250.42`，点后《一丝不挂》`9C5E7874…` `paused:false currentTime 55.34`，队列 491 首尾未变，不以 `webContents.send` 冒充）；**任务栏缩略图「未通过（观测手段限制）」**（§7.5，`TaskListThumbnailWnd` 在叠加层抢前台时不出现）；**实体媒体键「不适用」**（§7.6，ASAR 内四键计数全 0）。故本行整体仍为「部分通过」——只差任务栏缩略图一项无正面证据 |
| 3 | 真实客户端版本校验与写入事务 | #2 自检第 10 条 | 部分通过 | #10 已证明真实客户端加载成功（宿主日志 + 真实账号五列表 + 491 首导入），但**版本失配的拒绝路径未在真机触发**（没有造一个坏 `dist` 去撞）。规则侧 L2 已证（`build fingerprint mismatch`）。真实层未取证 |
| 4 | 真实管理界面禁用/卸载 | #2 自检第 12 条 | 部分通过 | #10 用宿主公开能力 `electronAPI.uninstallExtension` 走通卸载（`success/removedFromSession/removedFiles` 全 true，卸载后原生界面恢复、原生队列仍 491）；**管理器 UI 的「禁用」按钮没有点过**。见 #10 §12 限制 1、第 70 行 |
| 5 | `file://` 注入需 `allowFileAccess` + 宽路径 | #2 自检第 11 条 | 已解决 | #8：宿主本身已用 `loadExtension(path, { allowFileAccess: true })`（`extensionManager.js` 的 `loadExtension`（宿主源码，不写行号；摘录见 `docs/research/plugin-architecture-and-plan.md` §2.1 第 2 条）），插件侧无需额外声明；匹配收窄到 `file:///*/resources/app.asar/dist/index.html*`（末尾 `*` 是必须的，否则带查询串的 URL 不注入）。真机已由 #10 复核注入成功 |
| 6 | 搜索 / 歌手 / 专辑 / 新歌速递菜单入口 | #4 验收 2 部分 | 部分通过 | 源码确认成立（四个入口身份都来自源对象，共用同一个 `openContextMenu`），但只有 `Home` 做了端到端。**真实层未取证**（真实账号逐入口右键） |
| 7 | 随机模式下追加的后续行为 | #4 验收 8 部分 | 部分通过 | 追加本身在所有模式下都不改写宿主队列；但「随机模式播放中拖动列表后等待自然续播」没有断言（#4 §九）。真实层未取证 |
| 8 | 面板真机可见性 / 遮挡 | #10 验收 1 部分、#13 验收 1 与 7 | **已解决** | #13 在隔离夹具里证到几何事实，**#11 §3 又在真机 1536×912 / dpr 1.25 上复验七项全过**（【真】来源 #11 分支 `6d18055`）：`position: fixed`、`rect {top:177.6,bottom:816,left:1156,right:1516}` 全在视口内、`body.scrollHeight` 有无面板都是 912（差 0）、面板底边 816 vs `div.player-container` 顶边 830 **留 14 px 不遮挡**、收起/展开可用、主色继承 `--primary-color #FF69B4`。原「96px 净空未量遮挡」一项已被这次真机读数取代 |
| 9 | 宿主在途云盘请求切账号后仍开播 | #5 已知限制（最关键一条） | 已知限制 | `lists-cloud-account` 实测：账号在 `/user/cloud/url` 在途时切换，能力层正确判 `stale-account` 且不写入，但**宿主自己的 `addCloudMusicToQueue` 在结果回来后仍然开播了**（`started.length === 1`）。插件能拒绝写入、拒绝发起新播放，**不能撤回宿主已在执行的请求**。要消掉这个窗口必须宿主侧配合。**第二轮回填补**：#11 §9.3 说明真机复现属「未做（超出授权）」——不改账号数据/不登出就无法在真机制造该状态，故本行终态仍为「已知限制」，真机证据缺、隔离结论见 `ordinary-queue-file-fixture.md`。如实记录，不改代码 |
| 10 | `intents`/`confirmations` 无界增长 | #6 移交（P3） | 已知限制（本票处置：不修） | 见 §5.1 |
| 11 | `mv3-diagnostic/main.js` 私有对象 | #6 移交 | 已知限制（本票处置：保留并标注） | 见 §5.2 |
| 12 | `test:all` 人工维护清单 | #6 移交 | 已解决（本票处置：确认完整） | 见 §5.3 |
| 13 | `implementation-run.md` 过时 | #6 移交 | 已解决（本票处置：已更新） | 见第 7 节 |
| 14 | 同页二次注入（SPA 路由切换） | #6 验收 6 部分 | 部分通过 | 同页二次注入已测（`globalThis[PANEL_MARK]` 全局占位，不是查 DOM）；**SPA 路由切换未验证** —— 路由切换时 `pagehide` 不触发，监听与 `MutationObserver` 留到页面卸载（判断为预期），但「宿主替换 `body` 子节点导致面板被摘掉」未验证，面板不会自动重挂。**函数包装的还原也没有真机证据**（`capability-main.js:releaseMenuCapture()`，`ticket-39-wrapper-restore.md` §6 限制 1）。真实层未取证 |
| 15 | 真实文件权限 / 云盘鉴权 | #5 验收 4/7 部分 | 部分通过 | 规则与形状已证（不序列化 `File`/句柄，靠 `localSong:<hash>`；`/user/cloud/url` 走宿主）。真实 `FileSystemFileHandle`、`queryPermission`/`requestPermission` 弹窗、真实 IndexedDB `folderHandles`、真实云盘登录态全部未跑。真实层未取证 |
| 16 | 管理器禁用路径 | #10 已知限制 1 | 部分通过 | 未实测。与第 4 行同一件事的不同表述，此处单列以免被当作已覆盖 |
| 17 | 深色主题像素级外观 | #4 §九 | 部分通过 | 只做到「规则上一致」（作用域属性抄到、CSS 规则逐条核对）；无明暗两套主题的像素比对。真实层未取证 |
| 18 | 三来源混在同一列表的整体行为 | #4 §九 | 部分通过 | 单来源子集已通过；三来源混在同一列表的整体行为未作为一个场景验证。真实层未取证 |
| 19 | 清空后「重建列表再播放」不回流旧曲 | #4 §九 | 部分通过 | 由 `epochs` 证据传递（`confirmClear` 里 `epochs[index] += 1`，在途意图在调用宿主**之前**被拒），但没有端到端场景「清空 → 重建 → 恢复播放 → 验证旧曲不出现」。真实层未取证 |
| 20 | 真实网络数据下的分页 / 虚拟滚动 | #4 §九 | 部分通过 | 未验证。真实账号滚到第 3 页再右键，身份是否仍来自源对象，没有证据。真实层未取证 |
| 21 | 宿主 zip-slip 缺陷 | #9 §7 | 已知限制（宿主风险） | `extensionManager.js` 解压循环（宿主源码，不写行号；摘录见 `docs/validation/ticket-7b-package-and-readme.md` §7 第 1 条）只做 `entryName.startsWith(pluginEntry + '/')`，无 `..` 归一化、无 `path.resolve(targetPath).startsWith(targetDir)` 兜底。**本插件自己的包已被 `verify-package.mjs` 拒绝路径穿越与绝对路径条目（各有测试）**，但别的恶意 ZIP 交给宿主时宿主拦不住。不属本插件范围，建议上报上游 |
| 22 | 管理器 `uninstallExtension` 传空 `extensionDir` 会删整个插件目录 | #10 宿主侧风险 | 已知限制（宿主风险） | `targetDirPath = path.join(EXTENSIONS_DIR, path.basename(extensionDir.trim()))`；`path.basename('')` 为空串，目标退化成 `EXTENSIONS_DIR` 本身，`rmSync` 会把**所有插件**一起删掉。管理器 UI 会传目录名所以正常路径无碍。可致数据丢失，建议上报上游 |
| 23 | 入口副本硬耦合 | #9 限制 4 | 已知限制 | `test/mv3-session.test.mjs` 的 `validateEntry`（用例在 `:53`） 要求 `test/mv3-electron.cjs` 与复制运行时 `resources\app\index.cjs` 逐字节相同；不同步时 34 个 mv3 场景全红，且报错只说 `Refresh the isolated test entry before running`，不提示真实原因。已写进各票「给后续开发者」 |
| 24 | 491 首一次性渲染 999 个可交互元素、未做虚拟列表 | #13 限制 4 | 已知限制 | 面板已封顶高度 + 内部滚动（`max-height: min(70vh, 640px)`，歌曲区 `clientHeight 107 / scrollHeight 12823`），页面不被撑高；但节点数仍是全量。性能问题，不是功能缺陷 |
| 25 | 收起态不持久化 / 不能拖拽面板 / 无快捷键 / `z-index` 是常数 | #13 限制 5–7 | 已知限制 | 收起态刷新后回到展开；面板不可拖动；`z-index: 2147483000` 是常数，可能与宿主更高层弹窗冲突。均为体验项 |
| 26 | `document.styleSheets` 不能当注入判据 | #13 限制 8 | 已知限制（陷阱已文档化） | 隔离探针里 `styleSheets` 读到空数组，但 `getComputedStyle` 读得到全部声明。已写进 #13「给后续开发者」第 5 条，避免后来者误判 |
| 27 | 单曲循环 + 真实播放失败未注入 | #6 限制 4 | 部分通过 | 只证了「追加不切歌」（真 Electron `ordinary-single-loop`）与「失败路径不碰播放状态」（面板层 `pauses === []`）。真实单曲循环下真实失败未测。真实层未取证 |
| 28 | `saveError` 是进程内状态，Worker 回收后丢失 | #6 限制 6 | 已知限制 | 失败状态不持久化；面板只在下次命令重绘时显示，没有主动推送。用户需要再点一次才能看到上次失败原因 |
| 29 | `persist()` 的账号/代次守卫是冗余层（变异 A 不红） | #6 限制 5 | 已知限制（如实标注） | 真正可观察的保证来自串行保存链与 `openAccount()` 的归属重置；守卫留作纵深防御，**不声称有独立测试覆盖**。这是本项目「变异不红就如实写」的一处正面样本 |
| 30 | 多窗口并发写、后写者覆盖 | #3 已记录、#4 §八 6 | 已知限制 | 无跨窗口仲裁；两个窗口同账号同时写，后写的赢。单窗口使用不受影响 |
| 31 | `LIMITS.items = 500`，真实队列 491 首只剩 9 个空位 | #10 交付节、#40 | 已知限制（产品边界），首次导入的静默丢失已修 | 分两条路径：**用户自己加歌**超限仍整份拒绝（`listShape` 对 `items.length > LIMITS.items` 返回 `null`），报「数据形状不符合限制：拒绝写入」，不静默截断；**首次导入**遇到更大队列原本会静默存不下来（内存 800 条、存储 0 条、无提示），#40 改成按 500 截断并回 `truncated`/`hint`，面板显示「宿主队列 N 首，已保留前 500 首」。已写进 #10 交付节、README 边界说明与 `ticket-3-five-lists-persistence.md` |
| 32 | #10 证据文档两处小疵 | #10 移交 #12 | **已解决（本票已按授权修正）** | ①§7.4 把「界面正确」误归到验收第 3 条，已改为「界面正确属验收第 1 条（不是第 3 条）」；②`000003.log 248283 B` 已标注为「卸载后那一刻的快照值（现场后续写入已到 248321 B）」。两处均为纯文字订正，改动仅限 `docs/validation/ticket-7c-real-client-install.md`，经父代理明确授权 |
| 33 | 上一版 42467 字节包的哈希未复算；`checkMoeKoePermissions` 的放行分支只确认了本 manifest | #9 限制 5 | 已知限制（如实标注未复核） | 旧包已删，未复算；`permissions.moekoe.length < 1` 时直接放行这句只确认了本 manifest 的 `permissions` 恰为 `["storage"]`、无 `moekoe_permissions`。不影响当前交付 |
| 34 | `test/file-diagnostic-variant.mjs` 未删除，只加历史工具标注 | #8 限制 7 | 已知限制 | 只服务 `mv3-diagnostic` 的 #2 时代老场景；`mv3-writable` 已由 `lists-file-host` 不经过任何运行时改写直接证明自身 file 可用，因此它不再掩盖产品缺陷。删除会削弱历史证据，保留 |
| 35 | 同页脚本可伪造合法形状的能力层消息 | #2 自检 8、#4 §八 4 | 已知限制（残留风险） | 隔离世界与页面共享 DOM，同页脚本能构造出形状合法的 `moekoe-capability-request`；但它的效果与宿主页面自身能力等价，且不能弯折消息形状、不能代替面板写列表（`writable-append` 场景持续断言）。**本项目不声称消息认证成立** |
| 36 | 第 56 条「宿主队列整体替换时由用户挑一个列表承接新队列」的后半 | #12 第 2 节第 56 行、issue #14、`docs/adr/0005-picker-and-floating-panel.md` | **已解决（#14 已合并 + #16 真机验收；依据 ADR-0005）** | 前半（原生起播后记录跟到已在列表内的曲）由 L1 证明（`isolated-lists.mjs:recordNative()` → `adapter.mjs:note()` 只写 `doc.records[index]`，`test/isolated-lists.test.mjs` 的用例 `a native start updates the record of the current list and leaves browsing alone`）。后半：**ADR-0005（2026-11-17 用户决定保留选取器实现并改写规格；原规格写的是「更新真正的当前列表」，此前 2026-11-16 的口头产品决定没有文档记录）**，实现由 **#14 `b43b49a`** 合入集成分支（证据文档 `docs/validation/ticket-7e2-queue-adoption.md` 386 行）；退回修复的回归是观测路径顺带写记录，已由 `5a2b744` 的只读性回归测试挡住（`test:all` 连跑三次 294/281 pass/0 fail/13 skip）。**真机【真】来源 #16 `8872156` §B**：B.3 选取器出现与几何、B.5 取消路径、B.6 取消后什么都不写、**B.8 确认路径（只列表 3 变、顺序逐条相同、重载后仍在）**、**B.9 数字过期时确认被拒且列表 3 没被写坏**。交互细节（`Esc`）由 #17 `d70a243` 修复，真机复验待 #20 |
| 37 | `setQueue`（替换队列数组）对播放的副作用 | #11 §5.7/§6.7 | 已知现象（非插件缺陷） | B 本地场景之后音频被暂停（`paused:true`、`currentTime` 停在 42.63），C 云盘场景之后没有暂停；两次读数如实记录，触发条件未查明。插件追加路径**从不调用 `setQueue`**，故不是插件引入的缺陷。后续若发现空档，需宿主侧排查 |
| 38 | 云盘 164 首的分页 / 虚拟滚动 | #11 §6.6、#4 §九 | 未验证 | 云盘列表为 `RecycleScroller` 多实例，只拿到首屏 8 行与首 60 行数据，分页与虚拟滚动行为均未验证 |
| 39 | 真实云盘鉴权失效路径 | #11 §6.6、#5 §6 限制 2 | 未验证 | 不改动账号数据就无法让 `/user/cloud/url` 返回非 1，故「云盘登录失效」这一失败分支未真机触发；只有合成载荷证据（L1/L2） |
| 40 | 真实文件权限失效 / `requestPermission` 弹窗 | #11 §2.2、#5 §6 限制 1 | 未验证 | `folderHandles` 存的是包装记录 `{id:"folderHistory",folders:[{id,handle,name,timestamp}],timestamp}`，直接调用 `.queryPermission()` 抛 `h.queryPermission is not a function`；真实 `FileSystemFileHandle` 与权限弹窗交互路径未走 |
| 41 | 真实重启后的播放 / 列表恢复 | #5 §6 限制 4、#11（冷启动安装） | 未验证 | #11 用冷启动装了插件，但**没有做「播一首 → 重启 → 验证恢复」**；真实重启恢复仍缺 |
| 42 | 原生「下一首播放」内部待播的真机复现 | #11 §7.7 | 未做 | 需复现宿主原生「下一首播放」建立内部待播的兼容状态（limited-v1-scope.md 点名的需验证项），#11 §7.7 明确记「未做」 |
| 43 | 任务栏缩略图不在可观测层 | #11 §7.5 | 未通过（观测手段限制，产品未被证伪） | 悬停任务栏按钮后 `list_windows` 里始终无 `TaskListThumbnailWnd`（只有 `tooltips_class32`、离屏 `XamlExplorerHostIslandWindow`、`ThumbnailDeviceHelperWnd`、`TopLevelWindowForOverflowXamlIsland`），两次截图无预览，前台被 DSH/Codex 叠加层夺回；源码侧 `setThumbarButtons`（win32）三按钮存在。属观测环境限制，不判产品缺陷，但也**不冒充通过**。（注：同类的托盘「下一首」问题已在第二轮回填由 §7.4 真实鼠标点击解决，见第 2 行） |
| 44 | 同名不同 hash 按 hash 定位、不串台 | #11 §8.2/§8.3 | **通过【真】** | 面板列表 1 点第 33 行 `B47479970DDE5312419CE2DB6A854551`（progress `1.395025`）、点第 36 行 `47E1B66648543854C417FD776DC15279`（progress `1.984179`），两行同名《爱情码头》各自命中、共用 `playHash BC97F6F1EAC5A6E5A384957C9D26A51D`，音频 `{paused:false,currentTime:2.629632,duration:300.4}`。证明按 hash 定位而非按 name |
| 45 | 同列表同 hash 跨来源冲突三选 | #11 §8.4、规格 ID10 | **不适用（结构上不出现）** | 本地 hash 形如 `local_1780804189713-571zfd8y7o3:<相对路径>`，结构上不可能等于 32 位 MD5；在线 491 vs 云盘 164（只枚举前 60）交集 0。真实数据下不会出现「同列表同 hash 跨来源」，故三选规则无真机场景；规则层（保留原/改用新/取消）仍由 L1/L2 证明 |
| 46 | 插件面板点本地/云盘条目的条目级开播链路 | #11 §10.4/§10.5/§10.6 | **通过【真+构造前置】** | 前置：宿主队列已有该曲活动条目（从宿主「本地音乐」页先点一次本地歌 491→492）且权限已被宿主自己打开过。此后从插件面板点：本地条目 → `blob:file:///55d4ed83-…`、`kTotalBytes 0x4e135b=5116763`（=该文件 IndexedDB size）、`aac/48000`、`currentTime 32.115925`；云盘条目 → `/user/cloud/url` 真解析出直链、`mp3/44100`、`kTotalBytes 0x5d9db0=6135216`、`currentTime 28.941822`。完整链「插件列表条目按 source 分发到宿主入口→真实开播」成立。**不夸大**：这是构造前置下的通过 |
| 47 | 单曲循环下追加「不断音/不插队/不自动开播」 | #11 §9.1 | **未通过（入口无法触发）** | 能测的一半已测：播放模式真的切到单曲循环（`localStorage.player_playback_mode` `"0"`→`"2"`），窗口期《伤心太平洋》`currentTime 161.886046→168.568885` 单调、`paused:false`、队列 491 未动（单曲循环本身不断音）。缺的一步：真实客户端打不开插件「添加到播放列表」右键入口——首页 `div.song-item` 行、队列抽屉 `.queue-popup` 行、合成 `MouseEvent('contextmenu')` 三种都试过均无菜单（`hasAddEntry=false`，宿主忽略合成事件）。故「追加」这半无真机证据 |
| 48 | **【缺陷】断网时把失败报成成功并写列表记录** | #11 §9.2、规格 ID16/ID18、第 2 节第 66 条 | **已解决（真机验证）** | 现场（#11 §9.2）：`Network.emulateNetworkConditions({offline:true})` 后点面板在线歌曲，`data-view.effect={kind:"play",hash:"CF652DD5…"}`、`records[0]` 从 `E5CC5B3E…` 改成未开播的 `CF652DD5…`。**修复由 #15 `553e8ee` 承接并落地**（`docs/validation/ticket-7f-defect-fixes.md`）：`mv3-writable/isolated.js` 的 `perform` 在提交前轮询 `capability('snapshot')`（30×170 ms ≈ 5.1 s），宿主 `play` 返回 `ok:true` 但当前曲/位置没动就报 `failed`、存档逐字节不变。**再加固**：**#18 `336c9cc`** 把判据换成「`playing===true` 且位置严格递增 ≥600 ms」（`mv3-writable/isolated.js:confirmStarted()`），#19 `42b1c9f` 补三条防御分支测试（M1/M2/M3 全红）。**边界**：#15/#18 的证据全部是【隔离】/【规则】，**没有新的【真】**；#16 `8872156` §C 的「缺陷 1 未通过」是**修复前**的现场，不能当修复后的结论。真机复验（半断网不写记录、联网只在真开播后写记录）见 §2.5 | **真机复验（#20／7k）**：`§F.3(a)` 半断网点歌前后存储规范哈希同为 `BF267348…`、`canon.mjs` 差异 0 条；`§F.3(b)` 面板给出「播放失败：宿主没有真正开始播放：播放位置没有推进」、观察窗内无任何成功字样；`§M.1` 复现同一文案且失败只写 `hint`、`output` 为空；`§M.4` 队列 491 行逐字节同基线、存储写回 `ABA7F9C0…`。
| 49 | **【缺陷】两处 `LIMITS.hash` 不一致（64 vs 128）** | #11 §10.8、规格 ID11 | **已修复（隔离验证，真机待 #20）** | **修复前**的形态是 `capability-bridge.txt:LIMITS`（写死 64）vs `list-store.mjs:LIMITS`（128）；真实本地 hash 22 首中 21 首长度 72–120，`>64` 的条目在 `entry()` 直接返回 null → 面板 `hint="播放失败：unsupported payload"`，**多数本地歌无法从面板点播**。**修复由 #15 `553e8ee` 落地、#15 `043ed50` 收口**：上限改为构建期占位符，由 `build-main.mjs` 的 `__MOEKOE_LIMITS__` 注入（`:17-24`）（不运行时 import、不两边各写 128），生成物 `capability-main.js` 的 `LIMITS` 与 `list-store.mjs:LIMITS` 同值、模板无写死数字（现 `capability-bridge.txt:LIMITS` 只有 `const LIMITS = __MOEKOE_LIMITS__;`）；两个提交都在当前集成分支上（`git merge-base --is-ancestor` 退出码 0）；129 字符 hash 被拒且报错文本含字段名与实际上限（「128」）。**边界**：新包 57991 B 未在真实客户端安装；《抽风了》102 字符能否真开播仍受 `requestPermission` 限制（#15 §6/§7），本行不声称真实点播通过 |
| 50 | v1 从不调用 `requestPermission` | #11 §10.8、`adapter.mjs:permissionOf()` | 已知限制 | `permissionOf` 只调 `queryPermission`，**全仓 `requestPermission` 0 次**；23 条句柄 `queryPermission` 全为 `prompt`（granted 0 / denied 0）。故本地条目在权限未由宿主打开过时无法自己申请，只能靠 §10.4 的构造前置 |
| 51 | `localHandleRecord` 键格式混杂 | #11 §10.8、`adapter.mjs:LOCAL_KEY` 与 `adapter.mjs:localHandleRecord()` | 已知限制 | `LOCAL_KEY='localSong:'`；22/26 条 key 是旧格式 `localSong:<文件名>_<字节数>_<时间戳>`，只有 1 条是 `<full hash>` → 其余解析为 `no-record`。影响本地条目恢复 |
| 52 | 面板 `data-view` 是快照、滞后一拍 | #11 §4.4/§5.8 | 已知陷阱（不能当判据） | 点完立刻读 `data-view` 会落后一拍，不能据此判失败；必须读音频真实状态（`Runtime.queryObjects(HTMLMediaElement.prototype)` 的 `paused/currentTime`） |
| 53 | 宿主自带失败重试循环 | #11 §9.2 | 已知现象（宿主行为） | 断网时宿主 Media 数秒内反复 `playerCreated→kLoad→kWebMediaPlayerDestroyed`。插件不新增重试上限（符合 ID18「沿用宿主规则」），但也无法阻止这个循环 |
| 54 | 选取器 `Esc` 在真机上不生效 | #16 `8872156` §F.1 缺陷 3、#17 `d70a243` | **已解决（真机验证）** | 现场：面板浮层没设 `tabindex`，`Esc` 事件到不了它。改法：`document` 捕获阶段监听 + 弹出时聚焦（`tabIndex=-1`）。**真机已验证生效**：7k `§C.3`（焦点在选取器内：Esc 后 900 ms `hidden=true`、`active=false`、提示 `已取消同步`、焦点回 `BODY`）、`§C.4`（焦点在 `body`：+200 ms 关、+1000 ms 未回弹）、`§C.7`（两次 Esc 前后规范哈希均 `1DF3E2C0…`，零写入）。同路径另有「取消后弹窗又重开」的时序缺陷（7k `§C.6`，5 次复现 2 次），已开 #21 修复，并由 7p `§3.1` 真机三轮复验（+100 ms 关、10 s 内 `reopened` 全 `false`、零写入）不复发 |
| 55 | 同步被拒时弹窗不关且提示是裸 JSON | #16 §F.1 缺陷 5、#17 `d70a243` | **已修复（真机验证）** | 会话层把该错误归一成 stale 类，面板写中文短句「宿主队列已变化，已取消本次同步；请重新选择列表」、重读五个列表数字、弹窗保持打开、零写入。归一与文案属【规则】（Node 假 DOM），呈现属【隔离】。真机可读性见 §2.5 第二项 |
| 56 | 选取器数字是「建方案那一刻」快照、分块装载会过期（60→307） | #16 §B.4 / §F.1 缺陷 6、#17 `d70a243` | **已修复（真机验证；根因未消除）** | 拒绝时重读五个列表数字。**根因未消除**：#16 §B.4 观察到宿主「全部播放」是分块装载（60 → 307），弹窗数字仍可能落后于最终队列；保护靠 `queueKey` 复查（B.9 实测：过期确认被拒、目标列表没被写坏），不靠数字准确 |
| 57 | 文档比实现多写一个元素（`data-moekoe-adopt-source`） | #16 §F.1 缺陷 4、#17 `d70a243` | **已修复（文档对齐）** | README/规格原写「选取器带 `data-moekoe-adopt-source`」，实现没有该元素。按真实行为改写文档：该属性只在冲突时出现，不新增元素、不改 DOM 契约 |
| 58 | 记录比真播放早 7 秒落盘 | #16 `8872156` §C.3、#18 `336c9cc` | **已解决（真机验证）** | 现场：恢复联网后点同一首，1000 ms 内真开播，但存储两文件**同一 sha**——记录早在真开播前 7 秒以上就写了。与第 48 行同源：判据只看 `snapshot.current`。**#18** 改为「`playing===true` 且位置严格递增 ≥600 ms」后才提交 `commitPlay`；位置回退只重取基准（只会更晚、不会更早）、`playing!==true` 清基准、位置 `null` 不算递增。真机待 #20 | **真机复验（#20／7k）**：`§G.1` 位置首推 +886 ms（`0.193101`）时 `records[0]` 仍是旧值、+1323 ms 才改成该曲真实 hash（晚 437 ms）；`§G.2` 第二次 +865/+1286 ms（晚 421 ms），延迟稳定非偶然；`§G.3` 另两次独立复现。

> **修复票编号**：本表第 **48**（断网误报成功）、第 **49**（两处 `LIMITS.hash` 64 vs 128）两条高优先缺陷由 **#15「7f 修复真实客户端验收发现的两条高优先缺陷」** 承接并已落地（合并提交 **`553e8ee`**，证据 `docs/validation/ticket-7f-defect-fixes.md`）；第 **58**（记录早落盘）由 **#18 `336c9cc`** 一并修好，#19 `42b1c9f` 补防御分支测试。第 54–57 行由 **#17 `d70a243`** 修复。**真机复验结果**：#20（7k）已复验第 48、54、55、56、58 五行（见各行与 §2.5）；**第 49 行仍只有【隔离】证据**（新包 57991 B 未安装、《抽风了》102 字符本地真开播受 `requestPermission` 限制），不写作真机已证。第 50–53 行属能力缺口 / 已知限制 / 观测陷阱，未开票、也未修。

### 5.1 处置一：`intents` / `confirmations` 无界增长

**读码结论**（`prototypes/version-adapter/adapter.mjs`，601 行；以下按符号定位，行号为当前 tip 的附注）：

- `adapter.mjs` 顶部的 `const confirmations = new Map();`（`:197`）
- `adapter.mjs` 顶部的 `const intents = new Map();`（`:198`）
- `adapter.mjs:beginPlay()`：`intents.set(token, { index, account: account.id, generation: account.generation, epoch: epochs[index], item })`（`:471`）
- `adapter.mjs:commitPlay()`：`intents.get(token)`（`:479`）/ 失效时 `throw new Error('播放意图已失效：拒绝播放')`（`:480`）/ `intents.delete(token)`（`:481`）
- `adapter.mjs:requestClear()`：`confirmations.set(token, { index, account: account.id, generation: account.generation })`（`:495`）
- `adapter.mjs:cancelClear()`：`cancelClear(token) { return confirmations.delete(token); }`（`:498`）
- `adapter.mjs:confirmClear()`：`confirmations.get(token)`（`:502`）/ 失效时 `throw new Error('确认已失效：拒绝清空')`（`:503`）/ `confirmations.delete(token)`（`:504`）

**是否真实无界增长：是。** 删除只发生在成功路径：

1. `adapter.mjs:commitPlay()` 在 `:480` 抛错时**不会**走到 `:481`，令牌留在 Map 里。
2. `beginPlay` 之后若宿主没开播（解析失败、用户中途放弃、页面切走），`commitPlay` 从不被调用，令牌永久留存。
3. `adapter.mjs:requestClear()` 之后若用户既不确认也不取消（直接关面板、切列表、切账号），`adapter.mjs:cancelClear()` 与 `adapter.mjs:confirmClear()` 都不执行。

**是否是实际内存泄漏：不是。** 两条理由：

1. 单条约 200–400 B（四个标量 + 一个最多四字段的 `item` 副本）。
2. 这两个 Map 的生命周期是**页面**，不是会话：`adapter.mjs` 经 `build-isolated.mjs` 打进 `lists-bundle.js`，运行在 ISOLATED content script 世界，整页重载即整个世界重建，Map 随之消失。它不进 Worker、不进 `chrome.storage`。

**本票判定：记已知限制，不修。** 依据：

- 本票是纯文档票，硬约束禁止改产品代码。
- 改动点正压在代次/epoch 语义核心上（`adapter.mjs:commitPlay()` 与 `adapter.mjs:confirmClear()` 里的两处 `throw` 是账号隔离与清空保护的关键路径），任何「顺手清理」都可能把「过期令牌必须被拒」变成「过期令牌查不到所以报另一个错」，那是把安全断言改成另一个断言。
- 影响可量化且极小：单页面最多累积到「本次会话的失败播放次数 × 300 B」，全部在重载时释放。

**最小改法（供另开修复轮，本票不实施）** —— 三选一，按风险从低到高：

1. **失败分支显式放弃**：在 `commitPlay`/`confirmClear` 的 `throw` 前先 `intents.delete(token)` / `confirmations.delete(token)`，并新增 `abandonPlay(token)` 供调用方在「没开播」时主动清。改动 3 行，不碰判别条件。
2. **同键先删旧值**：`beginPlay` 里先删同账号同 `index` 的旧条目再 `set`。改动 2 行，但会让「同一列表连点两次播放」时前一个令牌提前失效——需确认这符合预期。
3. **容量上限淘汰**：`if (intents.size > 32) intents.delete(intents.keys().next().value);`。改动 2 行，最省事，但引入了「32 个在途意图」这个魔法数，且淘汰的是最旧而非最无关的。

推荐第 1 种：它把「失败令牌」从「忘了删」变成「显式放弃」，语义更清楚，且不改变任何判别逻辑。→ **报主代理另开修复轮，本票不改代码。**

### 5.2 处置二：`mv3-diagnostic/main.js` 的私有对象访问

**它是否在生产加载路径上：不在。** 三条独立证据：

1. `prototypes/version-adapter/mv3-diagnostic/manifest.json` 的两条 `content_scripts.matches` 都只有 `http://127.0.0.1/*`；生产扩展是 `mv3-writable/manifest.json`，两者的 `matches`、`permissions`、脚本清单互不相同，是**两个独立插件目录**。
2. 该文件末尾的模块守卫（`mv3-diagnostic/main.js` 的 IIFE 顶层的 `if (location.hostname !== '127.0.0.1' || …) return;`，`:72`）先拦一道：
   `if (location.hostname !== '127.0.0.1' || location.pathname !== '/fixture/' || !window.__prototypeSandbox?.synthetic || window.__moekoeDiagnosticBridge) return;`
   即便匹配上了，还要求路径是 `/fixture/` **且**存在夹具专用标志 `__prototypeSandbox.synthetic`。真实客户端的主窗口是 `file:///…/resources/app.asar/dist/index.html`，三条全不满足。
3. `#8` 复现的设计决定 4 已经把这套夹具标志从**产品**守卫里彻底删除（`__prototypeSandbox`/`synthetic` 在 `mv3-writable/` 命中 0），证明生产路径不依赖这套东西。

**私有对象访问的实际位置**（不是「4 处」，逐个数出来）：

| 符号 | 私有入口 |
|---|---|
| `mv3-diagnostic/main.js:unref()` | `value.__v_isRef`（`:5`） |
| `mv3-diagnostic/main.js:activeComponents()` | `vnode.suspense?.activeBranch`（`:15`）、`component.isUnmounted` / `isDeactivated`（`:18`） |
| `mv3-diagnostic/main.js:connectHost()` | `el.__vue_app__` / `el._vnode?.component?.appContext?.app`（`:39`）、`root._vnode`（`:42`）、`c.type?.__name === 'PlayerControl'`（`:43`）、`players[0].exposed`（`:45`）、`root.__vue_app__.config?.globalProperties?.$pinia?._s`（`:47`）、`players[0].isUnmounted`（`:60`） |

**计数口径说明（必须写清，否则后来者会以为只有 4 处）**：#5 / #6 / #9 的关闭评论把它记作「4 处」或「4 处私有对象访问」，那是当时越界扫描所用模式（针对 `__vue_app__` / `_vnode` / `$pinia` / `exposed` 这一组标记）的命中数。按上面逐行穷举，实际可点的私有入口是 9 个位置。**本表以后者为准，并保留「4 处」这个历史口径的出处，不做静默改写。**

**判定：保留 + 标注。** 理由三条：

1. 不在生产加载路径（上面三条证据），用户装的是 `mv3-writable`，不是它。
2. 只读无写入能力：它的能力集合是 `capabilities()` 返回 `{ playbackTested: false, automaticArbitration: false }`，唯一的输出是 `{ ok, accountId, sources }` 计数，不提供存储命名空间或任意写操作（#2 自检 9）。
3. 它是 #2 时代宿主接入能力的历史证据，删除会削弱可追溯性；`#8` 已经用「标注为历史工具而非删除」处理过同类的 `test/file-diagnostic-variant.mjs`，这里沿用同一先例。

**具体标注动作**（本票不改代码，故不实施，登记给后续）：该文件 `:3` 现有注释 `// PROTOTYPE. These are private build-specific entry points, not official APIs.` 已点明性质，但没写「不在生产加载路径」与「9 处私有入口」。建议在文件头补一行（下表「符号」列即这 9 处的定位方式）：

```
// 历史只读诊断原型（#2）。仅匹配 http://127.0.0.1/* 且要求 /fixture/ + __prototypeSandbox.synthetic，
// 不在生产加载路径上。私有入口 9 处：__v_isRef / suspense.activeBranch / isUnmounted / isDeactivated /
// __vue_app__ / _vnode / type.__name / exposed / $pinia._s。产品侧等价实现见 mv3-writable/capability-main.js。
```

### 5.3 处置三：`test:all` 清单完整性

**比对结果：完整，无遗漏，无幻影。**

`prototypes/version-adapter/package.json`：

- `test`（13 个）：`list-store` `adapter` `append-rules` `menu-lists` `list-session` `isolated-lists` `isolated-session` `isolated-panel` `local-cloud-sources` `runtime-preflight` `writable-worker` `package` `panel-style`
- `test:mv3`（2 个）：`mv3-session` `prepare-runtime`
- `test:all`（带 `--test-concurrency=1`，15 个）：上述 13 个 + `prepare-runtime` + `mv3-session`

磁盘 `prototypes/version-adapter/test/*.test.mjs` 恰好 **15 个**：

```
adapter  append-rules  isolated-lists  isolated-panel  isolated-session  list-session
list-store  local-cloud-sources  menu-lists  mv3-session  package  panel-style
prepare-runtime  runtime-preflight  writable-worker
```

与 `test:all` 的 15 个文件名**逐名相同**。既不缺（磁盘有而清单无 = 0），也不多（清单有而磁盘无 = 0）。本票新增文件数为 0（纯文档票），所以清单不需要变更。

**不属清单范围的同目录文件**（避免下次误判为遗漏）：`test/mv3-electron.cjs`、`test/runtime-preflight.mjs`、`test/file-diagnostic-variant.mjs`、`test/file-fixture.mjs`、`test/prepare-runtime.ps1` —— 都不是 `*.test.mjs`，是夹具与被测模块本身。

**结论与持续风险**：清单当前完整，但它**是人工维护的显式文件名列表，没有自动发现**。将来只写 `test/*.test.mjs` 而不改 `package.json`，`test:all` 会静默漏掉它（#5 §6 限制 6、#6 限制 8、#9 限制 3 三票重复登记）。本票的处置是：确认完整 + 把这条风险写进交付记录（本行 + 第 7 节），**不改成自动发现**（那需要改 `package.json` 的脚本定义，虽非产品代码但超出本票文件范围）。

---

## 第 6 节 发布前仍不满足的条件

**结论：不发布。**

依据是票面第 6 条验收标准——「若仍有未通过项明确写「不发布」，不交空壳包冒充实现」。**第四轮（#20 7k 真机轮回填后）现状是：未通过 0 条、部分通过 10 条（#38 按 ADR-0005 把第 4 条改判为通过后）、四项「待 #20 回填」已全部回填为真机通过（§2.5）、5 条缺陷/已知限制中两条已修三条仍在（第 5 节 48–51 行）**。未通过清零、四项回填完成都不等于可以发布：那 10 条部分通过、TD10 的三块真实缺口、2 条部分遵守的实现决策（ID15/ID21）仍然足以不放行。

### 6.1 硬阻断

1. **第 56 条用户故事：已解决**（不再阻断）：前半（原生起播后记录跟到已在列表内的曲）由 L1 证明；后半由 **#14 `b43b49a`** 实现并合入集成分支，**#16 `8872156` §B 在真实客户端验到确认/取消/拒绝三条路径**（B.5/B.6/B.8/B.9）。**2026-11-17 补：后的规格依据是 ADR-0005**——原规格写「更新真正的当前列表」，用户选择保留选取器实现并据此改写故事 56 与决策 8，本条不再是「实现偏离规格」，而是规格与实现一致。本节不再把它列为硬阻断；它的交互细节（`Esc`）与全部修复一样等 #20 复验（§2.5）。
2. **TD10 真实播放与恢复：「部分做到」**（第二轮基线 `ee0bc52`）。已证明：在线 / 本地 / 云盘三来源真实开播（音频 `paused true→false`、`currentTime` 递增、`Media` 域 `kStarting→kPlaying→kPlay`、本地 `kTotalBytes` 与磁盘 size 完全相等、云盘 `/user/cloud/url` 真解析、队列 491→492→491 `identical`）、全局快捷键与托盘「下一首」两个系统入口真实换歌且出声、当前曲同步、同名不同 hash 按 hash 定位、条目级真机取证（构造前置）。未证明：真实**重启后**恢复、真实**文件权限失效**、真实**云盘鉴权失效**；单曲循环追加**入口无法触发**（§9.1）；切账号在途**未做**（§9.3）。**且真实失败注入（§9.2）做了但发现缺陷**（断网误报成功），故不能升「做到」。→ **仍非终局**；责任在 #11（§9 剩余分支）与 #14。判定尺子不变：音频必须真的进入期望状态。

3. **第 66 条用户故事：已解决（不再阻断）**：断网伪报成功并写脏 `records[0]` 的缺陷由 **#15 `553e8ee`** + **#18 `336c9cc`** 修好（判据改为 `playing===true` 且位置递增 ≥600 ms），#19 `42b1c9f` 补三条防御分支测试；**真机复验已完成**——7k `§F.3(a)` 半断网点歌前后存储规范哈希同为 `BF267348…`、0 条差异；`§F.3(b)` 面板给出「播放失败：宿主没有真正开始播放：播放位置没有推进」且观察窗内无任何成功字样；`§G.1`/`§G.2` 联网后位置首推 +886/+865 ms、记录首写 +1323/+1286 ms（晚 437/421 ms）。详见 §2.5 第三、四项。**残留边界**：只覆盖「宿主 API 可达、媒体流不可达」的半断网，整机断网与鉴权失效未做。
### 6.2 收口后仍需复验的

4. **10 条「部分通过」**（18,24,57,58,59,68,69,70,74,76；见 §2.1）：每条都缺一块具体的东西（见第 2 节「注」列与 §2.3 依赖分组）。**本轮从 11 条减到 10 条，减掉的是第 4 条**（规格变更：ADR-0005 把故事 4 改写为页内列表浮层，扣分点消失；不是补了证据）；上一轮从 12 条减到 11 条减掉的是第 66 条（真机复验已补，见 §2.5）。
5. **2 条「部分遵守」的实现决策**：ID15（任务栏缩略图「未通过（受观测手段限制）」、实体媒体键「不适用」；托盘与全局快捷键已真机通过）、ID21（管理器禁用路径未实测、SPA 路由切换清理未验证）。**ID8 已移出**——它原先的扣分点是「面板形态是自建浮层」，用户 2026-11-17 选择保留实现并改写决策 8（ADR-0005），故记「遵守」。**更早一轮由 5 条减到 4 条、再减到 3 条，减掉的是 ID16 与 ID18**——它们原先的扣分点就是 #11 §9.2 的断网缺陷（只检查返回值、伪报成功），缺陷已修且由 #20 真机双向验证。
6. **16 条「真实层未取证」**（15,24,41,43,44,46,47,53,54,55,58,62,68,69,70,76）：缺口按 #11 实际结论归类见 §2.4。**这一组与 §2.5 的四项回填无关**——§2.5 回填的是「拒绝同步的提示与 Esc」「断网不写记录」「联网才写记录」这四条横切断言，不是这 16 条各自的缺口。另注意：**#16 `8872156` 是发现缺陷的真机轮，不是验收通过的来源**；#20（7k）才是本轮的验收真机轮，且其 **M 节尚未合入集成分支**（见 §2.5 开头声明）。
7. **两条高优先真实缺陷已修、三条已知限制仍在**（第 5 节 48–51 行）：①断网误报成功并写记录 → **#15 `553e8ee` + #18 `336c9cc` 已修**，**真机复验已完成**（7k §F/§G）；②两处 `LIMITS.hash` 64 vs 128 → **#15 `553e8ee` 已修**（隔离层；新包 57991 B 未装、《抽风了》102 字符仍受 `requestPermission` 限制，故不声称真机已证）；③v1 从不 `requestPermission`（#15 §7 定为后续真机任务的首要门槛）；④`localHandleRecord` 键格式混杂；⑤`data-view` 快照滞后一拍。**③④⑤ 未开票。**
8. **宿主侧两项可致数据丢失的缺陷**（第 5 节第 21、22 行）：zip-slip 与 `uninstallExtension` 空 `extensionDir` 删整个目录。不属本插件范围，但**在建议用户安装前应让用户知情**，并建议上报上游。
9. **管理器 UI 的完整安装流程与「禁用」按钮从未走通**（第 5 节第 4、16 行、第 74 条）：当前可用路径是「解压到目录 + 重启」与「`uninstallExtension` 卸载」。如果要对外宣称「可用内置管理器安装/禁用」，还差这两步。

### 6.3 发布判据（供主代理直接用）

| 判据 | 当前（第四轮回填后：#11 `243abbe`、#14 `b43b49a`、#15 `553e8ee`、#16 `8872156`、#17 `d70a243`、#18 `336c9cc`、#19 `42b1c9f` 已并入集成分支；#20（7k）真机轮已完成，M 节尚未合入） | 结论 | 放行条件 |
|---|---|---|---|
| 用户故事矩阵无「未通过」 | **0** 条 | 绿 | 但**不等于可发布**：见下面四行、§6.1 的 TD10 三块缺口与 §6.2 的 10 条部分通过 |
| 用户故事矩阵无「部分通过」 | 有 **10** 条（18,24,57,58,59,68,69,70,74,76） | 红 | 逐条补齐或明确降级为「已知限制」并写进 README |
| TD10（真实播放与恢复）为「做到」 | **部分做到**（三来源真实开播 + 托盘/全局快捷键 + 当前曲同步 + 同名不同 hash + 条目级（构造前置）+ 选取器三条路径 + **真实失败注入与恢复**已证；缺真实重启恢复 / 真实文件权限失效 / 真实云盘鉴权失效） | 黄 | 三块真实缺口补上后回填为「做到」；判定尺子仍是「音频必须真的进入期望状态」 |
| 实现决策无「部分遵守」 | 有 **2** 条（15/21） | 红 | ID15 以「观测限制」如实定格；ID21 补管理器禁用与 SPA 路由复验（ID8 已由 ADR-0005 改判为「遵守」，不再列为放行条件） |
| 安装包在真实客户端经管理器 UI 完成装/禁/卸 | 只走了「解压+重启」与卸载（#16 的安装升级也是解压冷启动），管理器 UI 的「装/禁」未走 | 黄 | 补管理器安装流程与「禁用」按钮路径 |

**结论：仍不发布。** 第四轮（#20 7k 真机轮回填）把第一行维持绿（未通过 0 条）并把 §2.5 的四项待回填全部销掉，**其后 #38 又按 ADR-0005 的规格变更把第 4 条与 ID8 改判为通过/遵守**，但**放行条件依然不成立**：第二行 10 条部分通过、第三行 TD10 部分做到（三块真实缺口）、第四行 2 条部分遵守都是红的，第五行是黄的。**与 #20 无关、但同样阻止发布的两项硬条件：code-review 未做、PR 未开。** 本轮不再有「#20 未完成」这一项——它的 A–M 已收尾（7k），其中 §C.6 的「取消后弹窗自己重开」缺陷由 #21 修复、并由 7p `§3.1` 三轮真机复验不复发。

### 6.4 本轮新登记的真实缺陷与已知限制（供另开修复轮）

| # | 缺陷 / 限制 | 出处 | 影响 | 建议 |
|---|---|---|---|---|
| 1 | 断网时把失败报成 `play` 成功并写脏 `records[current]` | #11 §9.2 / #16 §C.2 | 真实客户端断网点歌，面板判成功、存储写了未开播的 hash | **已修**（#15 `553e8ee` 提交前轮询 + #18 `336c9cc` 位置递增判据）；真机复验在 #20 |
| 2 | 两处 `LIMITS.hash` 不一致（64 / 128） | #11 §10.8 / #16 §D | 长度 >64 的本地 hash 直接 `unsupported payload`，多数本地歌无法从面板点播 | **已修**（#15 `553e8ee` 构建期注入单一上限）；真机复验在 #20 |
| 3 | v1 从不调用 `requestPermission` | §10.8、第 5 节第 50 行 | 权限未由宿主打开过时无法自行申请，本地条目只能靠构造前置 | 中优先。在用户手势下对 `prompt` 句柄调 `requestPermission({mode:'read'})` |
| 4 | `localHandleRecord` 键格式混杂（22/26 旧格式） | §10.8、第 5 节第 51 行 | 旧格式 key 解析为 `no-record`，影响本地恢复 | 中优先。加迁移/兼容解析 |
| 5 | 面板 `data-view` 是快照、滞后一拍 | §4.4/§5.8、第 5 节第 52 行 | 不能据此判失败/成功，测试与用户都可能误判 | 低优先。文档标注 + 判定改用音频真实状态 |

**登记口径**：第 1–2 条来自 #11 的真机取证（证据文档 tip `ee0bc52`，已合并为集成提交 `243abbe`），属**新发现**；修复已由 #15/#18 落地，第 1 条并有 #20（7k）真机复验，第 2 条只有隔离证据。第 3–5 条为已知限制，未修。本票是纯文档票，只负责如实登记，不实施修复、不改产品代码。

> **修复票编号**：第 **1**（断网误报成功）、第 **2**（`LIMITS.hash` 64 vs 128）两条高优先缺陷由 **#15「7f」** 承接并已落地（合并提交 **`553e8ee`**）；第 1 条另由 **#18 `336c9cc`** 加固判据。第 3–5 条未开票。**第 1 条的修复已由 #20（7k）`§F`/`§G` 真机双向复验；第 2 条仍只有【隔离】证据（新包 57991 B 未装、本地真开播受 `requestPermission` 限制）。**

---

## 第 7 节 `docs/planning/implementation-run.md` 的更新说明

本票对该文件做了四处实质修改，全部是为了让它与实际流程一致（票面验收标准第 4 条）。

### 7.1 第 `:27` 行的 PR 策略（票面点名要求改）

- **原文**：「集成分支计划为 integration/multi-playlist。已有 main 本地基线及多次集成提交，保留文件。只做本地提交与合并，不推送。仓库不以 PR 关闭任务，不创建 PR。」
- **改后**：**「本仓库不以 PR 关闭任务；用户已于 2026-11-15 决定在全部票与 code-review 完成后推送并开 PR」**，并注明**「PR 由主协调代理在 code-review 之后统一执行，不由子代理创建」**。
- **为什么改**：「不创建 PR」这句话在 2026-11-15 之后就是错的，留着会让后续代理继续按旧策略执行，也会让交付记录与实际流程打架。注意措辞是「决定……将推送并开 PR」，不是「已开 PR」——撰写时确实还没有 PR。

### 7.2 「当前状态」段

- **原文**停在：「#2 本轮阶段实现至 13c0279，已合入 983c3ac……真实 preload、可写桥、旧异步事务及其它自检未过项仍保留，**#2 不关闭，#3–#7 不解锁**。」
- **改后（第四轮回填后）**：#2 #3 #4 #5 #6 #8 #9 #10 #13 已全部关闭；#11（7d）已合并 `243abbe`；**#14 `b43b49a`、#15 `553e8ee`、#16 `8872156`、#17 `d70a243`、#18 `336c9cc`、#19 `42b1c9f` 均已合入集成分支**；**#20（7k 真机轮）已完成**（A–M 收尾；§C.6 的「取消后弹窗自己重开」缺陷由 #21 修复、7p `§3.1` 三轮真机复验不复发；M 节尚未合入集成分支）；#12（7e）本票待合并收口；规格 #1 与父票 #7 仍 OPEN。「一句话结论」按第四轮重算为「通过 67 / 部分通过 11 / 未通过 0 / 不适用 0，16 条真实层未取证，实现决策 20/3，测试决策 7/5/0，结论不发布（另有两项硬条件：code-review 未做、PR 未开）」（**#38 按 ADR-0005 改写故事 4/决策 8 后应为「通过 68 / 部分通过 10，实现决策 21/2」；`implementation-run.md` 本身未在本票范围内更新**）；「回填进度」块改为指向 §2.4 与 §2.5（四项待回填已全部回填）。
- **为什么改**：状态段停在 #2 是整份文档最误导人的地方——它会让读者以为项目才走到第二票。

### 7.3 分工表

- **原文**：`播放仲裁探索 GPT-6 Astra xhigh` / `#2 GPT-6.1 Terra xhigh` / `#7 GPT-6.1 Terra high` 等，含已被撤销的「播放仲裁探索」一行。
- **改后**：按票列实际执行者与产出，删除「播放仲裁探索」（该路线已随插件待播取消而撤销），不再写具体模型名与思考强度（它们对后续读者没有操作价值，且容易过期）。
- **为什么改**：这张表是票面点名的「过期信息」。

### 7.4 新增「测试与生成物基线」小节

- 记下 `npm test` 13 文件 196 项、`test:all` 15 文件 259 项（246 pass / 13 skip）、13 条 skip 全是 `retiredPending`，以及「`test:all` 是人工维护清单」这条持续风险。
- **为什么加**：三票（#5/#6/#9）重复登记过这条风险，但没有任何一处把它写在规划文档里；写在这里才能被下一个接手的人先看到。

### 7.5 未改动的内容

- 「执行边界」段的约束（不修改主程序、不劫持 Audio/原型/定时器/IPC、不部署发布）保持原样——它们今天仍然成立。
- 5 小时额度判断的那段保持原样（`100 - usedPercent ≤ 20%` 时暂停并写 handoff 到 Windows `%TEMP%`）。
- 探索笔记路径保持原样。

---

## 附录 A 已取消的待播相关要求（不计入第 2 节矩阵）

用户在 **2026-11-15 明确取消**插件待播功能（原话「那就直接取消待播功能」）。下列要求因此**不再计入未完成需求**，也不在 78 条里被划掉——它们本来就已经不是当前规格的用户故事。此处单列，是为了让「为什么矩阵里没有待播条目」这件事有据可查，而不是被悄悄省略。

| 已取消的要求 | 取消后的替代 | 落点 |
|---|---|---|
| 插件自建待播（优先队列 / 固定 FIFO） | 任意目标列表统一末尾追加；不调用 `addToNext` | ID13/ID14、第 25/32 条 |
| 为清理插件待播而重载队列 | 撤销；追加不碰宿主队列 | ID14 |
| 强制接管单曲循环 | 单曲循环保持当前曲，追加不切歌 | ID14、第 43 条 |
| 播放失败「最多一轮列表」重试上限 | 沿用 MoeKoe 原有失败与重试规则，不新增上限 | ID18、第 67 条 |
| 删除当前曲后自动延续播放 | 当前曲受保护、不提供删除按钮；记录回退到原后一首/前一首 | ID17、第 52/55 条 |
| 清空等本曲播完再执行 | 确认清空当前列表后立即停止、清内容与记录、保留模式 | ID17、第 53 条 |
| 本地/云盘补右键添加菜单 | 要求撤回；这两类沿用宿主既有入口，不新增菜单 | ID2/ID13、第 22 条 |
| 历史 26 类待播清单 | 由 Testing Decision 12 替代：已取消的待播场景不计入未完成需求 | TD12 |
| 「统一播放仲裁」路线 | 随待播取消而撤销（`docs/validation/native-next-playback-experiment.md` 保留为历史实验，不再作为要求） | ID14 |

**对应测试侧证据**：`test/mv3-session.test.mjs` 里有 **13 条 `retiredPending` skip**，每条带自己的 `reason`，如实记录「该场景随用户取消待播而退役」。这 13 条 skip 不是缺陷、不是待办，也不是本票的缺口——它们是这套取消决定在测试树里的锚点。#5/#6/#8/#9/#13 的关闭评论都单独说明过这一点，本表在此统一收口。

**仍然保留的相关风险**：宿主原生的「下一首播放」按钮仍可能建立**宿主内部**的待播，这不是插件行为，插件也不隐藏它（ID22）。该风险在 `docs/requirements/limited-v1-scope.md`、`native-next-playback-experiment.md:43-51` 与第 2 节第 29 条里都保留着。

---

## 附录 B 本文件的自我约束

为避免这份交付记录本身变成新的失真来源，列出它在编制时遵守的四条：

1. **不产生新证据。** 全文没有跑一次测试、没有启动一次客户端、没有做一次变异。所有数字都是引用既有运行报告（196 / 259 / 246 / 13 skip），没有相加、没有四舍五入、没有把「项数」和「文件数」混说。
2. **不升格。** L2 的结论只写 L2；L3 只写 L3；源码阅读写成「源码确认」。唯一一处 L4 也没有的领域（真实播放）明确写成「无证据」。
3. **不掩盖未实现。** 第 56 条按「未通过（未实现）」记，而不是找一条沾边的证据写成「部分通过」。
4. **计数口径写清。** 凡与前序票说法不一致处（如 `mv3-diagnostic` 私有对象「4 处」vs 本表 9 处），说明口径差异与出处，不静默改数字。
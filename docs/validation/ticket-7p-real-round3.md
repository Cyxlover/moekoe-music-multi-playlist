# 7p 第二轮真机复验：#20/#21 Esc 不回弹、#22 歌手与封面、#23 高亮、#24 提示持久期

分级标记：【真】= 真实客户端 + CDP 实测；【隔离】= 隔离原型/夹具内可复现；【源码】= 只读源码得出、未在真机执行；【未验证】= 本轮没取到证据。

状态：环境与前置、升级零写入、A、B、C 已完成；**D 部分通过（两处不通过，已开 #25 待修）**；队列与存储已还原并逐键证明。

> 本轮结论只覆盖上述四项，不代表整插件已通过验收。

---

## 1 环境与前置

### 1.1 工作树与安装包

| 项 | 值 |
| --- | --- |
| 工作树 | `F:\MoeKoe Music plugin`（集成树） |
| 分支 / tip | `implement/ticket-24` 合并后的 `main` 线，tip `5723e29 Merge #24（7o 选取器的失败/取消提示不再常驻面板底部）（implement/ticket-24 @ 99928fd）` |
| 起始 `git status --porcelain` | 空 |
| 新包 | `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip` |
| 新包字节 / SHA-256 | **64533 B** / `C9286AB540A5470FB0B14DC20438B82D4A4E656358C8C986252BAC2C96292E56` |

六条目与 tip 的 blob 逐一相等（`git hash-object` 对比，解包文件全 LF）：

| 条目 | 字节 | git blob |
| --- | --- | --- |
| `manifest.json` | 783 | `9e6894a0` |
| `panel.css` | 12037 | `dbc51102` |
| `worker.js` | 24129 | `0a8f89c0` |
| `lists-bundle.js` | 72476 | `d0c8808e` |
| `isolated.js` | 45167 | `fdbcb428` |
| `capability-main.js` | 28733 | `a8c7a003` |

落盘后逐文件 SHA-256（`%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\`，六文件，目录仍为 6 项，与 ZIP 内逐一 `MATCH-ZIP`）：

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `capability-main.js` | 28733 | `5BA75A015743D768AA411CDBB445666FCEF2AE93A8B613B48D8C4E7C1D6ACB4E` |
| `isolated.js` | 45167 | `B6EF108E98B8765BC8888F7F9CE742AB96BC8C2C4DD83BFE5B93DBF226B5288A` |
| `lists-bundle.js` | 72476 | `0F1B30B91633B77F86B12156A53DEAC0DD0E79C591B822EBDB9472F352C6D3DF` |
| `manifest.json` | 783 | `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766` |
| `panel.css` | 12037 | `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB` |
| `worker.js` | 24129 | `43BD86B0E6695607000C3553510D2ECCF504649851B68819D16E85DB53517EAA` |

三处与上一轮真机装着的旧版不同（旧版 SHA-256）：`capability-main.js` 25888 / `2341950121A980D334C08930930F45F9228549172346EF9D21159A9358041577`、`isolated.js` 39942 / `16F3119E155AE7B4FAA261CFCCB7FD3A7D83EC1BED75863A858E0F200BDD642A`、`lists-bundle.js` 71312 / `783E010B965E6B69FEB323FD61CC4EBC425730FE668D008FF19BD23BE3D2B4A1`；`manifest.json` / `panel.css` / `worker.js` 与旧版字节数、哈希都相同。

### 1.2 冷备与还原脚本

| 项 | 值 |
| --- | --- |
| 备份目录 | `C:\Users\USER\.codex\scratch\moekoe-7p-backup\` |
| 清单 | `MANIFEST-sha256.txt` 21 行，SHA-256 `69702F80AA9B43A7C4E788CBFACB5EAA65D43C39AF8C9A57ABB9AE5ADA381393` |
| 还原说明 | `RESTORE.md`（前置 `Get-Process -Name 'MoeKoe Music'` 为空、最短路径只删 `extensions\moekoe-multi-playlist`、全量回滚、逐文件校验） |
| 覆盖内容 | `extensions\` 13 文件（含第三方 `MoeKoe-Music-Total-Play-Time-2e41d8cab09385b2e8650d012935938a86f097f1\` 6 文件，全程未动）、`config.json` 1568 B / `EDB084E58B66544B7D0225B843625A65E4B2B1B9BC4EFA6436657F8DE2C69980`、`local-ext-settings\`（`000003.log` 1474252 B / `CURRENT` / `LOCK` / `LOG` / `MANIFEST-000001`，宿主退出后重新冷复制一次，替换掉热复制版本） |

### 1.3 改动前基线（**不是干净初始态**）

本轮基线带着真实用户数据，全部按「必须原样还原」处理：

| 项 | 值 |
| --- | --- |
| 账号 | `[REDACTED_ACCOUNT_ID]` |
| 宿主队列 | **491 首**；`queue-before-p.txt` 31784 B / SHA-256 `B380D5350E4D2D1178E9A47D74BF6C2029CBAB6E076304A1AE16695AF6904793`（逐行文本 `29514B4C1DE3B630466C4348855082D8DC16BCD5E3BFA5C40A1476C1D7BA33C5`）；`queue-before-p.full-array.json` 73196 B / `9DD2CA75…` |
| 插件存储 | `state-before-p.json` 116470 B，规范 **64138 B** / **`ABA7F9C0405DD0DF9DD693D6445982E4864B69C510950E89FAADD0C4E1FA5474`** |
| 五列表 | `lists [491,0,16,0,0]`，名称 `老歌` / `列表 2` / `列表 3` / `列表 4` / `列表 5` |
| 记录 | `records[0] = 8D288C36 你的背包`、`records[2] = 1033C3B1 向日葵的微笑`；`current 0`、`browsing 0` |
| 宿主当前曲 | `8D288C36 你的背包`、`playing=false`、`progress 5.462835`、`document.title = "你的背包 - fixture"` |
| 宿主日志 | `%APPDATA%\moekoemusic\logs\main.log` 8642 行 / 475222 B / `79FF895D25E0B25EE95BEEB7F7EE20513A011050FCEACCBA41524B1F16056294` |

### 1.4 安装前的旧版缺陷现场（修复前对照）

升级前旧版仍在运行，直接抓到四项待修缺陷的真实现场，截图 `C:\Users\USER\.codex\scratch\moekoe-7p-shots\baseline-old-build.png`：

- 播放条显示 `你的背包 / fixture`，标题栏 `你的背包 - fixture` —— 而宿主队列同 hash 那首的 `author` 是「陈奕迅」（#22 的缺陷现场）。
- 面板底部常驻 `宿主队列已变化，已取消本次同步；请重新选择列表`（#24 的缺陷现场）。
- 面板出现 `你的背包（正在播放）`（#23 高亮的既有能力，后三项修复的对照基线）。

---

## 2 升级与零写入

### 2.1 优雅退出与覆盖

1. 对宿主窗口 `uia:hwnd:8655832:pid:58904`（标题「MoeKoe 萌音」）发全局快捷键 `Ctrl+Q`（`settings.shortcuts.quitApp`），3 秒后 `Get-Process -Name 'MoeKoe Music'` 计数 **0**（5 个进程全部退出），未使用任何按路径杀进程。
2. 宿主日志留下退出痕迹：

```
8643: [2026-11-17 03:22:32.767] [info]  卸载插件: 多播放列表
8644: [2026-11-17 03:22:32.770] [info]  卸载插件: MoeKoe Music 累计听歌时长插件
8645: [2026-11-17 03:22:32.773] [info]  插件 IPC 处理程序已注销
```

3. 用新 ZIP 的六个文件覆盖安装目录（保持文件名一致，不删目录），逐文件与 ZIP 比对全部相等。
4. 以 `--remote-debugging-port=9333` 重启：新主进程 **PID 57268**（`uia:hwnd:27791976:pid:57268`，标题「MoeKoe 萌音」，共 5 进程），CDP `http://127.0.0.1:9333/json` 的 `page` 目标可用。

### 2.2 加载证据（宿主日志原文）

```
8646: [2026-11-17 03:23:31.022] [info]  插件 IPC 处理程序已注册
8647: [2026-11-17 03:23:31.040] [info]  成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)
8648: [2026-11-17 03:23:31.041] [info]  成功加载插件: MoeKoe Music 累计听歌时长插件 (donpolckidgcgofhpjbponocihjbiioa)
8649: [2026-11-17 03:23:31.xxx] [info]  内置 API 输出 OK
8650: [2026-11-17 03:23:31.xxx] [info]  内置 API 输出 OK
```

### 2.3 零写入【真】

- 存储规范哈希仍为 **`ABA7F9C0…` / 64138 B**，与升级前完全相同；`lists [491,0,16,0,0]`、`records[0] 你的背包`、`records[2] 向日葵的微笑` 均未变。
- 队列仍 491 首，`queueSha` 仍 `B380D535…`。
- `data-ready`：账号 `[REDACTED_ACCOUNT_ID]`、`imported: null`、instance 变为 `d135aee5-b417-4642-8dbe-966a9b5acc90`（新实例）、列表名 `0:老歌:491 / 1:列表 2:0 / 2:列表 3:16 / 3:列表 4:0 / 4:列表 5:0`。
- 面板 `hint` / `output` 均为空（新实例没有旧版残留）。

**已知历史残留（不是缺陷）**：升级后 `document.title` 恢复为「MoeKoe 萌音」，但 MAIN 世界 `exposed.currentSong.author` 仍是 `fixture`——那是旧版 `addSongToQueue(hash, name, '', 'fixture')` 写进宿主持久化状态的旧值（`playing=false`，尚未重新播放）。**升级不会回溯修复已被写入的历史元数据**，重新播放该曲后自然更新（见 3.2）。

截图 `after-upgrade.png`（升级后首页 + 面板，播放条仍是未重播的 `你的背包 / fixture`）。

---

## 3 四项验收

### 3.1 A：#20/#21 Esc 取消后不再回弹

驱动脚本 `C:\Users\USER\.codex\scratch\moekoe-7p-tools\a-esc.mjs`，结果 `C:\Users\USER\.codex\scratch\moekoe-7p-dumps\a-esc.json`。每轮都用真实 UI 走完：点音乐库导航 → 点歌单卡 → 点详情页 `div.actions` 的 `播放`（`button.primary-btn`）→ 选取器出现 → 点详情页头部把焦点移出弹窗 → 派发真实 `Escape`。

| 轮 | 歌单（队列首数 = queueKey） | +100 ms | +300 ms | 之后 10 s（每 2 s 采样 5 次） | 回弹 |
| --- | --- | --- | --- | --- | --- |
| 1 | 我喜欢（16 首） | `active=false`、`hidden=true`、hint `已取消同步`、焦点 BODY | 同左 | 全程 `active=false` | 无 |
| 2 | 考研数学必考曲目（10 首） | 同左 | 同左 | 全程 `active=false` | 无 |
| 3 | 苏音唯美，爱泷不悔（58 首） | 同左 | 同左 | 全程 `active=false` | 无 |

- 判据「≤300 ms 内 `data-adopt.active === false`」：三轮都在 **+100 ms** 采样即已为 `false`【真】。
- 判据「每次 Esc 后再观察 ≥10 s」：每轮 5 次采样跨 10 s，`reopened` 全为 `false`【真】。
- 判据「提示为『已取消同步』、焦点回 BODY」：三轮一致【真】。
- 判据「存储零写入」：三轮前后规范哈希都是 `ABA7F9C0…` / 64138 B【真】。
- 反向（换不同 queueKey 后选取器仍能正常弹出）：三轮用的正是三个不同 queueKey，全部正常弹出【真】。
- 上一轮 7k 的 C.6「Esc 后又被重开」现场未再出现，与 #21 的三个修复提交（`ea83661` 会话层作废标记按 queueKey 记账、`6670560` 面板按 queueKey 作废 offer、`ff403e3` 观测在飞时记下待办）一致【源码 + 真】。

A 的判据是时序采样，没有能证明「Esc 生效」的静态画面；同一选取器的外观见 `b-bar.png`（队列还原触发时截取）。

### 3.2 B：#22 点播后的歌手、封面与标题

#### B.1 历史残留（升级不回溯）

见 2.3 末段：`fixture` 是旧版写入宿主持久化状态的历史值，**不是本轮缺陷**。旧版现场截图 `baseline-old-build.png` 与升级后未重播时截图 `after-upgrade.png` 都还是 `你的背包 / fixture`。

#### B.2 新播放的真实元数据【真】

用真实 UI 点面板「老歌」第 483 行 `• 你的背包`（`x=1316, y=564`，`topIsSelf:true`，`BUTTON`）。该曲 hash `8D288C3652EABA7CA6EF6CEF790CE9AC`，在宿主队列里同 hash 条目的 `author` 是「陈奕迅」、`img` 为空。

| 观测点 | 值 |
| --- | --- |
| 播放条 `.song-title` | `你的背包` |
| 播放条 `.artist` | **`陈奕迅`**（旧版这里是 `fixture`） |
| `document.title` | **`你的背包 - 陈奕迅`**（= `name + ' - ' + author`） |
| `HOST_PROBE.current` | `{hash: 8D288C36…, name: 你的背包, author: 陈奕迅}`，无 `img` 字段 |
| 播放状态 | `playing=true`；+280 ms `progress="0"`，+1627 ms `progress=0.110298` |
| 存储 | 前后都是 `ABA7F9C0…` / 64138 B（基线 `records[0]` 本来就是这首，重播写入同值，不构成变化） |

歌手项 **通过**：判据「同 hash 那首的 author 应是『陈奕迅』」成立，不是只看「不含 fixture」。

#### B.3 封面：本轮记「未验证（数据限制）」

- `.album-art` 的 innerHTML 只有 `<i class="fas fa-music">` + hover 指示器，**没有 `<img>`** → 宿主走默认占位。
- 原因【真】：基线队列 491 条里 `img` **全为空**（`with img: 0`、`with author: 491`）；插件存储 `lists[0].items`（491 条）、`lists[2].items`（16 条）、`records[]` 都只有 `{hash,id,name,source}`，没有 `img` 字段 → `metadata()` 的 `coverOf` 只能返回 `undefined`，宿主走默认分支。这是**设计上的降级**，不是本次回归（旧版同样传空字符串）。
- 交叉验证：重播另一首（`用心良苦 - 张宇`）时，全屏歌词页 `.cover-art` 与 `.vinyl-cover` 各渲染出一张 480×480 真实封面（`http://c1.kgimg.com/stdmusic/480/20240329/20240329112843169830.jpg`、`http://imge.kugou.com/stdmusic/480/20241206/20241206175557508526.jpg`）—— 说明**有封面数据时宿主会正常渲染**，本轮「无封面」是数据缺失，不是宿主或插件不渲染。截图 `b-meta-live.png`。
- 结论：**封面项未验证（数据限制）**，不作为通过也不作为失败。

截图：`baseline-old-build.png`（旧版 `fixture` 对照）、`b-meta-live.png`（真实歌手 + 真实封面渲染）。

### 3.3 C：#23 点歌后 ≤1 s 且只有那一行高亮

驱动脚本 `c-highlight.mjs`（每 120–140 ms 采样一次面板歌曲行里含「（正在播放）」的行）：

| 轮 | 点击行 | 首次出现高亮 | 高亮行 | 同刻宿主状态 |
| --- | --- | --- | --- | --- |
| 1 | 120 `• 年少有为` | **+1039 ms** | 仅 `i:119` | `playing=true`、`progress=0.472786`、`current 52B0D30D 年少有为/李荣浩` |
| 2 | 127 `• 追梦赤子心` | **+1037 ms** | 仅 `i:126` | `progress=0.755449` |
| 3 | 120 `• 年少有为` | **+907 ms** | 仅 `i:119` | — |

- 判据「≤1 s」：907 / 1037 / 1039 ms，三次都在 1 s 内【真】。
- 判据「只有那一行」：每次采样命中的行集合都只有 1 项；采样轨迹如 `778 ms→i:119` → `1037 ms→i:126`，旧行消失与新行出现之间没有并存【真】。
- 机制【源码】`prototypes/version-adapter/mv3-writable/isolated.js:372-374`：只有 `play` 成功（已过 `confirmStarted` 真开播确认）后才 `view = { ...view, currentSong: describeItem(requested.item) }`，所以高亮时刻≈真开播时刻（同刻 `progress` 已 0.47–0.76 s），不是乐观更新。

反向（点会失败的歌，高亮不动）—— 脚本 `c-reverse.mjs`，单条 CDP 连接内 `Network.emulateNetworkConditions{offline:true}`，并用 `navigator.onLine === false` 与 `fetch('https://www.kugou.com/?probe=…')` 抛 `Failed to fetch` 双重确认真断网，中途复验仍断，结束后恢复联网并复验：

- 点面板第 180 行 `• 后来的我们`（点击前高亮 `i:126`），10 s 内**高亮始终是 `i:126`**，从未跳到 179 行【真】。
- +6390 ms 面板 hint 出现 `播放失败：宿主没有真正开始播放：播放位置没有推进`（`isolated.js:247`，`NOT_STARTED.position`），+6796 / +7226 / +7634 ms 不变。
- 存储前后都是 `CC973DFF8A7DC3377249363732E186A0B544335543D898B99F2F660E0009B3B8`（零写入）。
- 宿主：`current` 切到 `09120C11 后来的我们/五月天`、`playing=true` 但 `progress="0"` 不动，队列仍 491 首。

C 结论：**通过**（正向 3 次、反向 1 次）。

### 3.4 D：#24 提示的职责与持久期 —— 部分通过（两处不通过）

#### D.1 正向链路全部成立【真】

真实 UI：点音乐库卡 5「考研数学必考曲目」（10 首）→ 详情页 `播放` → 选取器出现（`count=10`、`adoptHintText='选一个列表，用这 10 首整份覆盖它；其余列表不会变'`、`hint=''`、`output=''`）；再点卡 4「北京欢迎你」（1 首）把队列整体换掉。

| 步骤 | 观测 |
| --- | --- |
| 队列被换掉后 | queue 10 → **1**（首曲 `FED7B945E4DE7B397D28CEC1E0BC72B8`）；弹窗**仍显示旧的 `count=10`**（`isolated.js:633` `if (adoptOffer && !isVoided(adoptOffer.key)) return;` 短路，不刷新——这是既有设计，本轮不作为缺陷） |
| 选「列表 3」+ 点确认 | 被拒：`hint` 与 `output` 同为中文短句 `宿主队列已变化，已取消本次同步；请重新选择列表`；`active=true`（弹窗不关）；`count` 10→**1**；`pick` 复位 `null`、`canConfirm=false`；`adoptHintText='宿主队列已变化…　选一个列表，用这 1 首整份覆盖它；其余列表不会变'`；**存储仍 `ABA7F9C0…` / 64138 B（零写入）** |
| 点「老歌」列表名（成功命令） | **`hint` 变空**（验收 2 成立），但 `output` 仍是那句被拒说明 |
| 再 Esc 后 | `hint='已取消同步'`、焦点回 BODY、`output` 仍是被拒说明 |
| 再点列表名（成功命令） | `hint=''` |
| 重新制造新选取器 | `active=true`、`count=10`、`hint=''`、`adoptHintText='选一个列表，用这 10 首整份覆盖它；其余列表不会变'（不含被拒句）→ **验收 4 成立**；但 `output` 仍留旧句 |

截图：`d-picker-1.png`、`d-reject.png`、`d-after-success.png`、`d-new-picker.png`。

#### D.2 不通过之一：底部那一行（`output`）永久残留 —— #24 改的是用户看不到的那一行

**观测**（`probe-d-output.mjs`，同一条 CDP 会话内、弹窗已关闭、此前已作过多次成功命令）：

| 元素 | rect | 文本 |
| --- | --- | --- |
| `.moekoe-panel__hint` | `[1170, 529, 333, 18]` | `已取消同步` |
| `.moekoe-panel__output` | `[1170, 785, 333, 18]` | `宿主队列已变化，已取消本次同步；请重新选择列表` |

两者 `display:block`、`visible:true`。截图 `C:\Users\USER\.codex\scratch\moekoe-7p-shots\d-output-visible.png`：面板底部「重命名当前浏览的列表 / 刷新」之下那一行就是这句被拒说明，**在用户视野里常驻**。此后又独立复现两次（含最终还原后 `clear-picker.mjs` 的一次读取：`hint="已取消同步"`、`output="宿主队列已变化，已取消本次同步；请重新选择列表"`）。

**源码定位**【源码】：

- `isolated.js:94` 的 DOM 追加顺序 `label, hint, rows, songs, nameInput, renameButton, refreshButton, output, collapseButton, handle, adoptBox` —— `hint` 是标题下 **第二行**，`output` 才是**面板底部最后一行**；`panel.css:35-42` 的 `grid-template-areas` 末行 `"output output"` 可证。
- `isolated.js:358-363` 只在 `result.ok !== true` 时写 `output.textContent = readable(result)`，成功路径（`:364` 起）**从不碰 `output`**。
- #24 的修复（`edcd482`）清的是 `adoptProblem` / `adoptNotice`，二者只影响 `hint`。

**判定**：验收 1（被拒说明消失）**不通过（真机）**。#24 的验收第 1 条在用户可见层面未达成——修的是 `hint`，而用户看到的常驻行是 `output`。**这是票面根因写错了元素**，已开 **#25** 处理。

#### D.3 不通过之二：`播放失败：…` 被普通成功命令清掉

**观测**（`d-persist.mjs`，原始输出见 `C:\Users\USER\.codex\scratch\moekoe-7p-dumps\`）：

1. 起始 `hint = 播放失败：宿主没有真正开始播放：播放位置没有推进`，`dataset.view.effect.kind='failed'`。
2. 12 s 轮询（每 2 s 一次，10 次采样）期间该句一直在——不被 1 s 的 `queueTick` 冲掉。
3. 点 `.moekoe-panel__refresh`（「刷新」→ `command(() => ui.refresh())`，成功）→ **`hint` 变成空字符串**、`dataset.view.effect` 变 `null`。
4. 再点一行成功点歌 → 高亮正常跳转、`hint` 仍为空。

**源码定位**【源码】：`isolated.js:366` `view = { ...result, effect: await perform(requested) };` —— 每条成功命令都用新结果**整体替换** `view`；`perform(undefined)` 返回 `null`，所以 `view.effect` 归零、`failed` 不再成立。这与 `isolated.js:334-340` 的注释「失败与保存失败是持久事实」自相矛盾。

**判定**：验收 3（反向：播放失败之后再做一次成功操作，`播放失败：…` 仍要显示）**不通过（真机）**。这是**既有行为**，不是 #24 引入的退化；但它直接证明 #24 的验收第 3 条在真机不成立。

#### D.4 假阳性守卫：为什么仓库用例是绿的

`prototypes/version-adapter/test/isolated-panel.test.mjs:1367-1389` 的用例 `a play failure keeps the bottom hint line through the following successful command`：

- 它读的 `bottomHint(ui.box)` 实际是 `box.children[1]`（即 `hint`，见 `:1294`），**名字叫 bottom 却没盯 `output`**；
- 「下一条成功命令」是**再点另一首歌**，而夹具 `failPlay` 让每一次播放都失败，所以 `view.effect.kind` 仍是 `failed`，提示自然还在；
- `assert.equal(view(ui.box).effect.kind, 'failed', ...)` 甚至把这个假阳性固定成了断言。

**真机上什么条件下会红**：当「成功命令」是**非播放**命令（浏览列表名、刷新、排序、重命名、移除）时，`view.effect` 被替换成 `null`，`播放失败：…` 消失 → 本条用例在真机上不成立。已随 **#25** 要求改成「下一条是真正成功的非播放命令 + 显式断言该次 `effect.kind !== 'failed'`」，并清算 `bottomHint` 这类命名。

#### D.5 D 节票面判据（供 #25 验收）

- 缺陷 1：每次**成功**命令后 `.moekoe-panel__output` 必须清空（`textContent === ''`）；每次**失败**命令后必须显示可读中文原因（不含 `{`、不含裸 `拒绝同步`）；终态失败 `列表读取失败：…`（`isolated.js:721`）保持显示；`hint` 与 `output` 不许同时显示同一句话（`hint` 说状态、`output` 说最近一次命令的直接结果）。
- 缺陷 2：`播放失败：…` 活到**下一次播放尝试的结果**为止，不被浏览/刷新/排序/重命名/移除这类成功命令清掉；`保存失败：…` 只被下一次保存结果替换；下一次播放**成功**时它必须消失。

---

## 4 未还原项与观测限制

### 4.1 未还原 / 无法还原

| 项 | 基线 | 本轮结束 | 说明 |
| --- | --- | --- | --- |
| 宿主 `current` 指针 | `8D288C36 你的背包` | 由最后播放的曲目决定 | 宿主播放指针由播放行为驱动，本轮验证必须点歌；队列与存储已还原，指针不回溯 |
| `localStorage['player_progress']` | `5.462835` | 播放位置实时值 | 同上，宿主每 200 ms 写入 |
| `playing` | `false` | 可能为 `true` | 还原脚本用 `--no-pause` 以免影响后续判据 |
| `data-ready` | 启动快照 | 仍是本次启动的快照 | 该属性只在 `open()` 时写入，需重启客户端才刷新（不是缺陷，7k 轮已记） |

### 4.2 观测手段限制（**这些项只能算「没取到证据」，不算通过**）

| 项 | 限制 |
| --- | --- |
| B 封面 | 基线数据里 `img` 全为空，宿主走默认占位 → 无法验证「插件把封面传给宿主」这一环；只能证明「有数据时宿主会渲染」 |
| 「播放全部」按钮 | 本版客户端界面上并不存在「播放全部」四字，详情页只有 `div.actions` 的 `播放`（`button.primary-btn`）。本轮所有「整体替换队列」都用它触发，与票面所说「播放全部」是同类操作，请勿记成「播放全部已验证」 |
| 托盘标题 | 本轮以窗口 `document.title` 与播放条文本为判据，未单独读取系统托盘 tooltip；托盘是否同步刷新**未验证** |
| 面板被遮挡时的点击 | 面板展开时 `aside` rect `[1156,485,360,332]` 会盖住音乐库右侧卡片，受信点击会命中面板。已统一改为「先点 `.moekoe-panel__collapse` 收起 → 点宿主 UI → 点 `.moekoe-panel__handle` 展开」 |
| 选取器不弹的情形 | #21 按 queueKey 记作废标记：A 节被 Esc 取消过的歌单，同一 queueKey 不会再弹（`voidedKeys` / `isVoided`）。要制造选取器必须换 queueKey 或 `Page.reload` |

---

## 5 队列与存储还原证明

### 5.1 队列【真】

| 步骤 | 结果 |
| --- | --- |
| 还原前 | 10 首（D 节换队列后） |
| 还原动作 | `PlayerControl.exposed.pause()` → `MusicQueue.setQueue(491 首基线数组)` |
| 还原后行数 | **491** |
| 逐行文本 SHA-256 | `29514B4C1DE3B630466C4348855082D8DC16BCD5E3BFA5C40A1476C1D7BA33C5` |
| 与基线比对 | `sameAsBaseline: true`、`diffCount: 0` |
| 整份 dump 文件 | `queue-final-p.txt` 31784 B / `B380D5350E4D2D1178E9A47D74BF6C2029CBAB6E076304A1AE16695AF6904793`，与 `queue-before-p.txt` **逐字节相同** |

### 5.2 插件存储【真】

| 步骤 | 结果 |
| --- | --- |
| 还原前 | `F10D6703C1D3C750B13DF48E0F614B81915C66977F3FC50D2BD3B12AF7459A90` / 64138 B |
| 还原动作 | `chrome.storage.local.clear()` + 写回 `state-before-p.json` |
| 还原后 | **`ABA7F9C0405DD0DF9DD693D6445982E4864B69C510950E89FAADD0C4E1FA5474` / 64138 B**（= 基线） |
| 逐键比对 | `keyDiffs: []`（`moekoe-multi-playlist:lists` 逐键相同） |
| 关键字段 | `lists [491,0,16,0,0]`、`current 0`、`browsing 0`、`records[0] 你的背包`、`records[2] 向日葵的微笑`、列表名 `老歌 / 列表 2 / 列表 3 / 列表 4 / 列表 5` |

### 5.3 规范哈希速查（避免混淆）

| 哈希 | 含义 |
| --- | --- |
| `ABA7F9C0…` / 64138 B | **本轮基线**（升级前，含用户的 `老歌` 改名与列表 3 的 16 首），也是还原目标 |
| `F10D6703…` / 64138 B | 本轮验证过程中被点歌写脏后的快照（还原前） |
| `CC973DFF…` | C 节第 2 轮点歌后的快照 |
| `B380D535…`（31784 B）/ `29514B4C…` | 队列：整份 dump 文件 / 逐行文本 |

---

## 6 分级汇总表

| 项 | 判据 | 分级 | 结论 |
| --- | --- | --- | --- |
| 安装与加载 | 六文件与 ZIP 一致；日志 `成功加载插件: 多播放列表` | 【真】 | 通过 |
| 升级零写入 | 存储规范哈希仍 `ABA7F9C0…` / 64138 B | 【真】 | 通过 |
| A #20/#21 Esc 不回弹 | 3 轮，+100 ms 即 `active=false`，10 s 无回弹，hint `已取消同步`，焦点回 BODY，零写入 | 【真】 | 通过 |
| A 反向（换队列仍能弹） | 三个不同 queueKey 均正常弹出 | 【真】 | 通过 |
| B #22 歌手 | 播放条 `.artist = 陈奕迅`、`document.title = 你的背包 - 陈奕迅` | 【真】 | 通过 |
| B #22 封面 | 基线 `img` 全为空，宿主走默认占位 | 【未验证】 | 数据限制，不算通过 |
| B #22 托盘标题 | 未单独读取系统托盘 | 【未验证】 | 观测限制 |
| C #23 正向 | 907 / 1037 / 1039 ms，且同刻只有那一行 | 【真】 | 通过 |
| C #23 反向 | 断网点歌 10 s 内高亮不动、零写入 | 【真】 | 通过 |
| D #24 验收 1（被拒说明消失） | `output` 仍常驻被拒句（rect `[1170,785,333,18]`） | 【真】 | **不通过** |
| D #24 验收 2（被拒给中文短句、弹窗不关、count 刷新、零写入） | `hint`/`output` 均为中文短句、`active=true`、count 10→1、`ABA7F9C0…` | 【真】 | 通过 |
| D #24 验收 3（播放失败持久） | 点「刷新」后 `播放失败：…` 消失 | 【真】 | **不通过** |
| D #24 验收 4（新选取器不带旧句） | `hint` / `adoptHintText` 均不含被拒句 | 【真】 | 通过 |
| D 假阳性守卫 | `test/isolated-panel.test.mjs:1367-1389` 读 `children[1]` 且夹具令下一次播放仍失败 | 【源码】 | 已定位，随 #25 修 |
| 队列还原 | 逐行 SHA 相同、`diffCount: 0`、整份 dump 逐字节相同 | 【真】 | 通过 |
| 存储还原 | 规范哈希回到 `ABA7F9C0…`、`keyDiffs: []` | 【真】 | 通过 |

计数：【真】通过 11 项、【真】不通过 2 项、【未验证】2 项、【源码】1 项（#25 已开）。

---

## 7 结论

- **A（#20/#21）通过**：三轮不同 queueKey，Esc 后 100 ms 内即 `active=false`、`hidden=true`、hint `已取消同步`、焦点回 BODY，随后 10 s 采样无回弹，存储零写入；上一轮 7k 的 C.6 重开现场未再出现。
- **B（#22）部分通过**：歌手与标题已由宿主真实元数据填充（`陈奕迅`、`你的背包 - 陈奕迅`），不再是 `fixture`；封面因基线数据无 `img` 记「未验证（数据限制）」；历史残留的 `fixture` 属旧版写入的持久值，升级不回溯。
- **C（#23）通过**：点歌后 907–1039 ms 内只有该行出现「（正在播放）」，且高亮时刻与真开播同刻；断网点歌时高亮不动、零写入、面板给中文失败原因。
- **D（#24）部分通过，两处不通过**：验收 2、4 成立；验收 1 在用户可见层面未达成（常驻的是 `output`，而 #24 清的是 `hint`），验收 3 反向在真机不成立（`播放失败：…` 被成功的非播放命令清掉）。两处已开 **#25** 处理，本轮不修产品代码。

本文档只验证 #20/#21、#22、#23、#24 四项修复，其余规格不在本轮范围；「未验证」项不得计入通过。

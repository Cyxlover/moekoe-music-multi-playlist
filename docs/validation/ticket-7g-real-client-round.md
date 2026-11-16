# 7g 一轮真机验证：#14 队列覆盖选择器与 #15 两条缺陷修复

分级标记：**【真】**（真实客户端/真实账号/真实音频上直接观测）、**【真+构造前置】**（音频与来源真实，唯一非产品路径动作是「条目怎么进列表」，逐条注明构造点）、**【隔离】**（仓库内复制运行时或 `node:test`）、**【源码】**（只读源码）、**【推断】**（推论）。

状态：**已完成**（A 安装与升级 / B 选取器 / C 断网 / D 本地 hash 过桥 / E 收尾与还原 / F 移交）。19 项逐条结论见下表，详细观测在对应小节。

| # | 验收项 | 结论 | 分级 | 小节 |
| --- | --- | --- | --- | --- |
| 1 | 插件能装进真实客户端并加载 | 通过 | 【真】 | A.2 A.4 |
| 2 | 升级后 `imported.done` 不被重置、列表 1 仍 491 | 通过 | 【真】 | A.5 |
| 3 | 六文件与仓库产物一致 | 通过 | 【真】 | A.3 |
| 4 | 冷备在升级前完成且可回滚 | 通过 | 【真】 | A.1 |
| 5 | 装的是新包（含 #14/#15） | 通过 | 【真】 | A.3 A.4 |
| 6 | 整体替换时弹选取器并列出五个列表名与数量 | 通过 | 【真】 | B.3 |
| 7 | 取消路径逐字节不变 | 通过（取消按钮；Esc 不生效→#17） | 【真】 | B.5 B.6 |
| 8 | 确认路径只改目标列表、current/browsing 不变、重载后仍在 | 通过 | 【真】 | B.8 |
| 9 | `scrollHeight` 变化为 0、几何记录在案 | 通过 | 【真】 | B.3 B.5 |
| 10 | 能置离线并证明离线 | 通过（渲染进程级半断网） | 【真】 | C.0 C.2 |
| 11 | 断网点在线歌：报失败+可读原因、记录与列表不变、不假成功 | **未通过** | 【真】 | C.2 → #18 |
| 12 | 恢复联网同曲真开播、此时才写记录 | **半通过**（真开播成立，记录早落盘） | 【真】 | C.3 → #18 |
| 13 | 真实本地 hash 字符数 62–120 | 通过 | 【真】 | D.1 |
| 14 | 真机不再出现 `unsupported payload` | 通过（120 字符样本，console 与宿主日志双 0 命中） | 【真+构造前置】 | D.2 D.5 |
| 15 | 本地条目 → 面板点播（受控前置，可读原因即可） | 通过（可读中文原因） | 【真+构造前置】 | D.3–D.6 |
| 16 | 无法安全完成则写「未做」 | 不适用（已完成并还原） | — | D.6 F.2 |
| 17 | 还原：列表 1 仍 491、宿主队列恢复 | 通过（队列逐字节回基线） | 【真】 | E.1 E.2 |
| 18 | 红线自查 | 通过 | 【真】 | E.5 |
| 19 | 文档 A–D 标分级、写明未通过/未做 | 通过 | 【真】 | 全文 |

**一句话结论：16 项通过、1 项未通过（第 11 项）、1 项半通过（第 12 项，与第 11 项同根因）、1 项不适用（第 16 项）。** 未通过的两条同属 #15 的 `confirmStarted` 判据缺口，已单独立 **#18（7i）**；#17（7h）承接 B 节的三处 UX/文档差异，并被标成 `blocked-by #18`。本轮**没有改任何产品代码**。

## A. 安装与升级

### A.1 冷备【真】

客户端进程数 **0** 时做的冷备（不解析 LevelDB，只复制文件 + 记字节与 SHA-256）。

- 备份根：`C:\Users\USER\.codex\scratch\moekoe-7g-backup`
- 内容：**41 个文件 / 2451425 B**（复制完成时统计，不含随后写入的清单与说明）
- 清单：`MANIFEST-sha256.txt`，**41 行**，每行 `SHA256  字节数  相对路径`，文件本身 SHA-256 `996FC344A773BD96FF03277274E44AF4C423E0F4B3D2CB769866979672DE076B`
- 备份根目录现有 **43 个文件 / 2459221 B**（= 41 + 清单 + `RESTORE.md`）

| 备份项 | 票面要求 | 实测 |
| --- | --- | --- |
| `extensions\` 全量 | 是 | 13 个文件：本插件 6 个（#13 版）+ 第三方 `MoeKoe-Music-Total-Play-Time-…` 7 个 |
| `config.json` | 是 | 1 个，1568 B（含 `networkMode` 等宿主设置） |
| 扩展存储目录 `Local Extension Settings\doiejbiaefndbbonfdbfgiefgalocnhk\` | 是 | 6 个文件；`000003.log` **1815794 B**，SHA-256 `15AC4F2D8B123620FEC5C62CB751D830CC1FC98CDE234DB66F18274E03D2ADEE` |
| `Local Storage` / `IndexedDB` | 票面未要求，额外安全网 | 各 9 / 12 个文件 |

可照抄的恢复步骤写在 `C:\Users\USER\.codex\scratch\moekoe-7g-backup\RESTORE.md`：前置是 `Get-Process -Name 'MoeKoe Music'` 为空，然后依次覆盖 `extensions\`、`config.json`、扩展存储目录，并用 `MANIFEST-sha256.txt` 逐文件比对；文档同时给出「只想撤掉本插件」的最短路径（只删 `extensions\moekoe-multi-playlist\`，**不要**删扩展存储目录——那是用户的五个列表数据）。

### A.2 装新包（开机前先落盘）【真】

宿主 `electron/main.js:48-56` 先 `await initializeExtensions()` 再 `createWindow()`，所以按票面第 3 条**先把包解压到磁盘、再启动客户端**，不走运行中热装。

| 项 | 值 |
| --- | --- |
| 包 | `C:\Users\USER\.codex\scratch\moekoe-package\r7f-a\moekoe-multi-playlist-1.0.0.zip` |
| 字节 / SHA-256 | **57991** / `84734828EEF79F8DC55BCCC452C1234A5CF2BD92D27AFBF0A213C912F5EC7547`（与票面一致；`r7f-b` 目录里同名包字节与 SHA-256 完全相同） |
| ZIP 条目 | 6 个：`manifest.json` 783、`panel.css` 12037、`worker.js` 24129、`lists-bundle.js` 70837、`isolated.js` 33428、`capability-main.js` 24895 |
| 解压方式 | `[System.IO.Compression.ZipFile]::ExtractToDirectory($zip, "$env:APPDATA\moekoemusic\extensions")`，得到 `extensions\moekoe-multi-playlist\` |
| 旧版处理 | 解压前 `Remove-Item extensions\moekoe-multi-playlist -Recurse -Force`；旧版六文件已在 A.1 冷备里留档 |
| 第三方插件 | 未触碰：目录名与 7 个文件保持原样 |

### A.3 六文件逐条核对【真】

装好的目录 = ZIP 条目 = 仓库 `HEAD` 生成物，三者一致（`git hash-object --no-filters` 对磁盘文件取 blob，与 `git rev-parse HEAD:prototypes/version-adapter/mv3-writable/<name>` 比对）。

| 文件 | 字节 | 磁盘 SHA-256 | `HEAD` blob | 相等 |
| --- | --- | --- | --- | --- |
| `manifest.json` | 783 | `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766` | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` | ✅ |
| `panel.css` | 12037 | `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB` | `dbc51102960e11badc156e5eed67ae515f4df22a` | ✅ |
| `worker.js` | 24129 | `43BD86B0E6695607000C3553510D2ECCF504649851B68819D16E85DB53517EAA` | `0a8f89c02d643b2ae5b20f73828c045695a4dc01` | ✅ |
| `lists-bundle.js` | 70837 | `0BD82C1C4ACF054F60AD3706DD2C26736FA420C83D825F6DC918318DEF444E0A` | `62ec81cf963575889dfbd6c94703395693aa2366` | ✅ |
| `isolated.js` | 33428 | `3232C324E3B8FDDA3F269BF5899F7951895172B6A096D95FFAFB7144727C18FE` | `418dd20a39f5bb03f60788d5e2949295759be9e7` | ✅ |
| `capability-main.js` | 24895 | `5EB3F1ABB55DB17126EAEE2746DFBD3BD3ACFF7A455549DB54F3AEBE02DF47AC` | `2d963b3780e7c3e23822164d92c1095411a44db0` | ✅ |

升级前装的是 **#13 版**（`isolated.js` 21839、`lists-bundle.js` 56233、`panel.css` 9549、`worker.js` 18141、`capability-main.js` 23728）——本次是真升级，不是重装同一版。

`manifest.json` 权限仍是 `["storage"]`，未新增权限、未新增运行时文件：

```json
"permissions": ["storage"]
```

### A.4 冷启动与注入【真】

| 项 | 值 |
| --- | --- |
| 启动前进程数 | 0 |
| 启动命令 | `Start-Process "E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe" -ArgumentList '--remote-debugging-port=9333'` |
| 我方启动的主进程 PID | **46928**（只用于本轮；不按路径批量杀进程） |
| EXE SHA-256 | `052A101B66C2BA9345C02D46EEC08CA1A0491FB9ABE8E665AB89BDCA7611C05C`（与 #11 记录同值，未改动该目录） |
| 宿主日志 | `[2026-11-16 17:11:21.036] 成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`；同 21.038 行加载了第三方插件（未触碰） |
| CDP target | `page` = `file:///E:/…/resources/app.asar/dist/index.html#/`；`service_worker` = `chrome-extension://doiejbiaefndbbonfdbfgiefgalocnhk/worker.js` |

### A.5 面板出现与列表 1 仍是 491 首【真】

`document.querySelector('[data-moekoe-writable]')` 存在，`data-collapsed="false"`，`data-ready` 原文（截取）：

```json
{"accountId":"[REDACTED_ACCOUNT_ID]","instance":"8194417d-53a8-417d-aea9-f2aab4e97020",
 "lists":[{"index":0,"name":"列表 1","count":491,"record":"E5CC5B3EFAF927A85B97EDADD3266239"},
          {"index":1,"name":"列表 2","count":0,"record":null},
          {"index":2,"name":"列表 3","count":0,"record":null},
          {"index":3,"name":"列表 4","count":0,"record":null},
          {"index":4,"name":"列表 5","count":0,"record":null}],
 "imported":null}
```

- 账号 = `[REDACTED_ACCOUNT_ID]`（`data-ready.accountId`），与票面一致；未换号、未登录操作。
- 五个列表都在，列表行文本（`__lists` 子节点）为 `列表 1 (491)` / `列表 2 (0)` … `列表 5 (0)`。
- **列表 1 仍是 491 首**，`record` 仍是升级前的 `E5CC5B3EFAF927A85B97EDADD3266239` —— 升级没有触发重新导入（`imported.done` 已为 true）。
- 几何：`position: fixed`、`z-index: 2147483000`、`rect = {x:1156, y:177.6, w:360, h:638.4, bottom:816.0}`，`innerHeight 912`、`document.body.scrollHeight 912` —— 面板不参与文档流、不压住底栏。
- 样式确实生效（`position: fixed` 与 `z-index` 只写在 `panel.css` 里）。
- 截图：`C:\Users\USER\.codex\scratch\moekoe-7g-shots\a1-panel-after-upgrade.png`（644187 B）。

**A 节结论：第 1、2、3、4、5 项全部通过【真】。**

## B. #14 队列覆盖选择器

本轮 B 节全部在**真实账号 `[REDACTED_ACCOUNT_ID]`、真实客户端、真实歌单页**上做，没有写存储、没有用夹具。

### B.1 触发前快照【真】

| 项 | 值 |
| --- | --- |
| 宿主队列 | `C:\Users\USER\.codex\scratch\moekoe-7g-backup\queue-before-b.txt`：**491 行 / 31842 B**，SHA-256 `A4F3600F85F977767CD3B284698953F3FD93249911E208B8FE654CB4342AAE21`，`currentHash CF652DD52EF0AC8B4449CB39FF04A7DD`（伤心太平洋），末行 `27B4DE1C10B514711F4913ED2E5F85DB`（彩虹天堂） |
| 触发前复检 | 再 dump 一次得 `queue-before-b2.txt`，**字节与 SHA-256 与上面完全相同** ⇒ 点「播放」之前的队列状态已锁定 |
| 插件存储 | `…\moekoe-7g-backup\state-before-b.json`：95666 B，SHA-256 `3D9E0E9CFC5BB439EE44F9D6356E7B5372680F11EF7143A37D22C9ED943FB845`（其中 `doc` 子树 61898 B，SHA-256 `F9ADE5F00B2933129351FD3F84655D7CE2BDF32E98EC40EE8BA126AE11F0C312`） |
| 五列表名与数 | `列表 1..5`，counts `[491,0,0,0,0]` |
| `records` / `current` / `browsing` | `[CF652DD52EF0AC8B4449CB39FF04A7DD,null,null,null,null]` / `0` / `0` |
| `body.scrollHeight` | 912（`innerHeight` 也 912） |

一条如实记录的观测：面板挂载时插件会把**宿主当前曲**写进列表 1 的记录域。开机瞬间 `data-ready` 里列表 1 的 `record` 是 `E5CC5B3EFAF927A85B97EDADD3266239`，进行到 B 节时已变为 `CF652DD52EF0AC8B4449CB39FF04A7DD`（= 宿主当前曲、也是队列第 1 首）。本轮没有做「是不是挂载写入」的对照实验，原因归属标 **【推断】**；数据本身是 **【真】**。它对第 7 项的「逐字节不变」没有影响：下面的比较以 B.1 这份快照为基准。

### B.2 触发队列整体替换【真】

宿主首页歌单卡 `.playlist-item` 需要先 `scrollIntoView` 再受信点击（`element.click()` 不导航，实测 hash 仍停在 `#/`；首次受信点击落在视口外 y=1249 也没导航）。进入歌单页：

- 路由 `#/PlaylistDetail?global_collection_id=collection_3_129536354_142_0`，标题「8090怀旧经典老歌大全300首｜忘不掉的回忆」，页内「歌曲列表 ( 310 )」。
- 「整体替换」控件是 **`button.primary-btn`，文本是「播放」**，中心 `(451, 290)`、85×39 —— 票面/规格里写的「全部播放」在真实客户端 UI 上**不存在**（本轮按实际控件文案操作，用的是受信 `Input.dispatchMouseEvent`）。

### B.3 选择器出现与几何（第 6、9 项）【真】

点击「播放」后 ≤4 s 内，面板第 11 个子节点 `div.moekoe-panel__adopt` 出现：

| 项 | 实测 |
| --- | --- |
| 存在 / 隐藏 | `document.querySelector('div.moekoe-panel__adopt')` 命中，`hidden=false`，`display=flex` |
| 几何 | `position: fixed`、`z-index: 2147483001`、`rect = {x:1156, y:563, w:360, h:253}`，右边界 1516 < 视口宽，**未压住底部播放控制条** |
| 容器 dataset | `{"moekoeAdopt":""}` |
| body.scrollHeight | 出现前 **912** → 出现后 **912**（**差 0**，期望值达成） |
| 列表行 | `[data-moekoe-adopt-row]` 共 5 行，`data-moekoe-adopt-row` = `0..4`，文本 `列表 1 (491)` / `列表 2 (0)` / `列表 3 (0)` / `列表 4 (0)` / `列表 5 (0)` —— **五个真实列表名与实际曲数**，与 B.1 快照一致 |
| 按钮 | `.moekoe-panel__adopt-row` ×5、`.moekoe-panel__adopt-confirm`（文本「同步到这个列表」）、`.moekoe-panel__adopt-cancel`（文本「取消」） |
| 面板子节点顺序 | `__title __hint __lists __songs __input __rename __refresh __output __collapse __handle __adopt`（与 `README.md` §4 一致） |
| 弹窗全文 | 「宿主队列已整体替换 选一个列表，用这 60 首整份覆盖它；其余列表不会变」+ 五行 + 「同步到这个列表」「取消」 |
| 截图 | `C:\Users\USER\.codex\scratch\moekoe-7g-shots\b1-adopt-popup.png` |

### B.4 弹窗数字与最终队列不一致（本轮最有价值的观测）【真】

弹窗写的是「用这 **60** 首整份覆盖它」，但同一时刻之后 dump 宿主队列得到 **307 行**：

| 项 | 值 |
| --- | --- |
| 替换后队列 | `…\moekoe-7g-backup\queue-after-playall.txt`：**307 行 / 19938 B**，SHA-256 `F6DA1B720651F64C9D3E387A06C506721BF19178AAB871BF6F9B6548B38B97F8` |
| 首/末行 | `01663B6DE1C6CBEBB40FB7FACB9B8E23`（心太软）/ `31CBC0CC0F5D742219025A045C910139`（大约在冬季） |
| `currentHash` / `currentIndex` | `04615ACEA3D78B29E140A9C25CF95EDC`（忘情水）/ **59**（0 基 ⇒ 第 60 首） |

即：宿主是**分块**装载队列的（歌单页 310 首，宿主队列先落到 60 首＝弹窗看到的数字，再追加到 307 首），弹窗数字取的是**建方案那一刻**的队列长度。60 与 `currentIndex 59` 对得上。这是「保护会生效但数字会过期」的 UX 缺口，确认路径里继续验（见 B.5）。

### B.5 取消路径（第 7 项）【真】

**Esc：真实客户端里实际不生效。**

- 先装探针 `document.addEventListener('keydown', …)`（捕获阶段），再发 Esc：`window.__escSeen === 1` ⇒ **Esc 的 keydown 确实到达了 document**。
- 但弹窗状态仍是 `hidden=false`、`display=flex`、360×253 ⇒ **弹窗没关**。
- 源码侧解释【源码】：`prototypes/version-adapter/isolated-lists.mjs` 内**没有** `Escape`/`keydown` 监听（`grep -n "Escape|keydown|tabIndex|\.focus\("` 无命中）；`prototypes/version-adapter/test/isolated-panel.test.mjs:781` 是直接把 `onkeydown` 打在弹窗元素本身（`adoptBox(ui.box).onkeydown({ code: 'Escape', … })`）。面板也没给弹窗设 `tabindex`，真实客户端里焦点不会自己落到弹窗上，所以元素级 Esc 收不到。
- 结论：**Esc 仅在弹窗获得焦点时才有效；真实客户端里 Esc 实际不可用。** 这是「文档与实现不符」，本轮只登记、不改代码；第 7 项由取消按钮满足。

**取消按钮：生效。**

| 步骤 | 观测 |
| --- | --- |
| `.moekoe-panel__adopt-cancel` 中心 | `(1481, 790)`，受信点击 |
| 点击后 | `hidden=true`、`display=none`、`rect` 0×0 ⇒ 完全隐藏 |
| hint 文本 | 「**已取消同步**」 |
| `body.scrollHeight` | 912 → 912（差 0） |

### B.6 取消后什么都不写（第 7 项）【真】

`state-after-b-cancel.json`：95666 B，SHA-256 `9FA3340E15841FAE1F2054F563612D4F942DFDF3683C149BD5441868BA0DCE89`。

与 `state-before-b.json`（`3D9E0E9C…`）整文件哈希**不同**，所以做了逐路径深比较（`compare-state.mjs`）：**全快照只有 1 处差异** ——

```
.ready.instance  73e1dab5-edee-49a6-bcd4-0d344d5be718  →  744e1a5b-f6cb-43ef-a5a2-3a4aaeddb81b
```

这是面板 `data-ready` 里的**每次挂载随机 instance**（B 节期间为唤醒 Service Worker 触发过一次页面重载，面板重新挂载），属于运行时标识，不是插件存储。存储子树的字节比较：

| 层 | before | after | 结论 |
| --- | --- | --- | --- |
| `doc` 子树 | 61898 B / `F9ADE5F0…` | 61898 B / `F9ADE5F0…` | **逐字节相同** |
| 五列表 counts | `[491,0,0,0,0]` | `[491,0,0,0,0]` | 相同 |
| `records` | `[CF652DD5…,null,null,null,null]` | 同上 | 相同 |
| `current` / `browsing` | `0` / `0` | `0` / `0` | 相同 |

⇒ 取消路径**没有任何写入**（第 7 项通过，例外只有运行时 instance）。

### B.7 三处「文档/规格与实现不符」（本轮登记，不改代码）

1. **Esc 取消失效**（B.5）：#14 证据文档写「取消路径 = 取消按钮 + Esc」，真机上只有取消按钮可用；Esc 需要弹窗持有焦点，而面板未给弹窗 `tabindex`。
2. **`[data-moekoe-adopt-source]` 在真机弹窗里不存在**：容器只有 `data-moekoe-adopt`，行只有 `data-moekoe-adopt-row`，没有 `data-moekoe-adopt-source`（源码里也只在文档 §6 出现该字段名）。`docs/validation/ticket-7e2-queue-adoption.md` §6 的描述与实现不符，交 code-review 轮修文档。
3. **弹窗曲数是建方案那一刻的快照**（B.4）：分块装载时用户会看到一个已经过期的数字（60 vs 307）。保护侧是否拦住「拿过期数字确认」见 B.9。

### B.8 确认路径：只列表 3 变，顺序逐条相同，重载后仍在（第 8 项）【真】

为了让队列成为**新指纹**（B.5 取消时 `dismissQueue` 已记住上一个队列指纹，同一队列不会再弹），换一张歌单重新触发：

| 步骤 | 观测 |
| --- | --- |
| 触发前宿主队列 | 307 条（B.2 那张 310 首歌单的残留），`currentIndex` 95，播放器已暂停 |
| 触发用的歌单 | 首页第 2 张卡「『世界纯音乐极品轻音乐』天籁之醉…」→ `#/PlaylistDetail?global_collection_id=collection_3_1933098369_3313_0`，歌曲列表 **44** 首 |
| 点「播放」 | (451,290)；随后每 400ms 采样一次「弹窗数字 / 队列长度」 |

采样结果（9 次，跨度 3675ms）：

```
415ms: 44/44     830ms: 44/44    1236ms: 44/44   1645ms: 44/44   2050ms: 44/44
2455ms: 44/44   2861ms: 44/44   3269ms: 44/44   3675ms: 44/44
```

⇒ 44 首在一次装载里就到位，弹窗数字与队列长度**始终一致**。这和 B.4 的 310 首（弹窗 60 / 队列 307）形成对照：数字过期的现象**只出现在分块装载的大歌单**上。

队列稳定后点 `[data-moekoe-adopt-row="2"]`（文本「列表 3 (0)」，(1337,698)），再点 `.moekoe-panel__adopt-confirm`（「同步到这个列表」，(1399,790)）：

- hint 变为「**已同步到「列表 3」**」，弹窗 `hidden=true`；
- 证据：`b-confirm2-evidence.json`（5520 B，sha256 `7EA7272E4D22CB52B53728B41B5935ACD3B6ABC5F6ED421ADEA7823C92DAD90C`）、`b-confirm2-evidence.png`、`moekoe-7g-shots\b2-panel-list3-after-confirm.png`（251119 B）。

四个数（父代理指定要抓的）：

| 要抓的数 | 观测值 |
| --- | --- |
| 确认瞬间宿主队列 | 44 条；顺序 hash 列表 sha256 `AA4342C5CF560864B7988EC72D2A61AD6F2601088A9A4AD9E94FC887C13C71B2`；确认后即时 dump `queue-after-b-confirm.txt` = 44 行 / 3165 B，文件 sha256 `B5D5FED3802609ED401C405601A8404C46C37F01452CDEDD2E07A45560B73F13`，`currentHash 95E45A7D060C2F99E083DC45759F6A9F`（New Morning (清晨)），`currentIndex` 23 |
| 弹窗自己说的数字 | **44**（= 队列长度，无偏差） |
| 写入后列表 3 | 44 条；hash 列表 sha256 **同上 `AA4342C5…`**（`orderIdentical=true`，`firstMismatch=null`）；四字段形状 `{hash,id,name,source}` 且 `id===hash`；首条 `38445664EA9EFCC61AFB43509BBE337B` Windy Hill (风之谷)，末条 `CEB887CA0504271C4564059FD4587D99` 河西走廊之梦；`records[2]` 仍为 **null**（采纳不写记录） |
| 不变项 | `current` 0→0；`browsing` 0→0；列表 1 491 条且 `items` 前后**字节相同**；列表 2/4/5 仍为 0；`scrollHeight` 912→912 |

五列表 counts：`[491,0,0,0,0]` → `[491,0,44,0,0]`（只列表 3 变）。

重载后仍在：`location.reload()` 后 `state-after-b-reload.json`（104459 B，sha256 `EE8C5D1217A56374FAFC45C0AA7DCE982647B434B328CF248BB20CD9852D910E`）仍是 `[491,0,44,0,0]`，列表 3 的 44 条 hash 列表 sha256 仍为 `AA4342C5…`、`orderIdentical=true`。

⇒ **第 8 项【真】通过。** 范围限定写在 B.9：本项只覆盖「一次装载」的歌单；「弹窗数字已过期时点确认」这一分支另外验。

### B.9 弹窗数字过期的分支：确认被拒，列表 3 没被写坏【真】

B.4 那个「弹窗 60 / 队列 307」的歌单，专门再触发一次，看**在数字已经过期的瞬间点确认**会发生什么：

- 触发方式：`location.hash='#/PlaylistDetail?global_collection_id=collection_3_129536354_142_0'`，点「播放」(451,290)，随后每 300ms 采样「弹窗数字 / 队列长度」，一检出 `弹窗数字 < 队列长度` 就立刻点列表 3 行 + 确认。
- 采样序列（13 次，跨度 4034ms）：

```
310ms:60/60   614ms:60/60   931ms:60/60   1238ms:60/60   1548ms:60/60   1859ms:60/60
2170ms:60/60  2483ms:60/60  2791ms:60/60  3103ms:60/60   3413ms:60/60   3723ms:60/60   4034ms:60/307*
```

⇒ 前 3.7s 宿主队列**就是 60**，弹窗数字一直跟着它；真正的跳变发生在 4034ms，**一次性 60 → 307**（不是渐变）。所以「弹窗数字过期」的窗口从这一刻开始，B.4 那次观测正落在这个窗口里。

- 在 `60/307` 那一刻点列表 3 行（(1337,698)，`aria-pressed` 已为 `true`、文本「列表 3 (44)」）再点确认（(1399,790)，`disabled=false`）：

| 观测点 | 值 |
| --- | --- |
| 弹窗数字 | 60 |
| 当时真实队列 | 307 |
| 弹窗是否关闭 | 否（`hidden=false`，仍 `display:flex`） |
| `__hint` | 空字符串 |
| `__output` / `data-view` | `{"ok":false,"kind":null,"error":"队列已变化：拒绝同步"}` |

- 证据：`b-stale-evidence.json`（4888 B，sha256 `772ABDA6510AF9C51023EAAFBA0E7CDF4B21A5BF23EA2B00CC4AB8FCF3B80299`）+ `b-stale-evidence.png`；拒绝后状态 `state-after-b-stale.json`（104459 B，sha256 `5DA293CA4CBE0D86E96860618EFB31C4863420A7C12E067E95A3729A126179F8`）。
- **列表 3 没被写坏**：仍是 44 条，hash 列表 sha256 仍 `AA4342C5CF560864B7988EC72D2A61AD6F2601088A9A4AD9E94FC887C13C71B2`，对原 44 条队列 `orderIdentical=true`、`firstMismatch=null`；`records[2]` 仍 `null`；`current` 0 / `browsing` 0 不变；列表 1 仍 491 条且 `items` 字节相同；`scrollHeight` 912。

⇒ **设计内保护确实生效**：拿过期方案确认被拒，三个数一起记（弹窗 60 / 真实队列 307 / 「队列已变化：拒绝同步」）。

**UX 缺口（登记到 §F，不在本轮修）**：拒绝提示是**原始 JSON 字符串**，落在面板输出区一行 333×18 里；`__hint` 为空、弹窗保持打开、没有「请重新触发后再试」这类人话。我第一轮据此误判成「确认按钮点击无反应」，直到读 `data-view` 才确认是被拒——普通用户会得到同样的错误印象。

**附带观测**：这一轮真实播放推进了几首（列表 1 记录域 `CF652DD5…` 伤心太平洋 → `6D880A1F78904BE155A9F4A0743AF8C4` 秋天不回来），采样结束后点了暂停。`records[0]` 跟着宿主当前曲变化是既有行为（B.1 已记），**不是**采纳写入。

**B 节进度：第 6、9 项【真】通过；第 7 项【真】通过（取消按钮满足，Esc 记为不符）；第 8 项【真】通过（一次装载歌单确认成功、分块装载歌单的过期方案确认被拒且零写入）。**

## C. #15 缺陷 1：断网失败不许报成功

### C.0 方法与边界（先说清这一节能证明什么）【真】

- 断网手段：CDP `Network.emulateNetworkConditions({offline:true})`（第 10 项），并在页面内自证：`fetch('https://www.kugou.com/', {mode:'no-cors'})` → `blocked:Failed to fetch`。
- **边界**：该手段只作用于**渲染进程**的网络栈。宿主的 `kugouapi` 走**主进程**网络，渲染进程断网拦不到它。所以本轮得到的是「**宿主 API 可达、媒体流不可达**」的半断网，不是整机断网。整机断网要拦主进程，只能改系统代理（共享资源），本轮**未做**。
- #15 的隔离用例覆盖的是「宿主 API 失败/不接受」那一支；本节的半断网覆盖的是「宿主 API 接受、但 `<audio>` 打不开流」那一支。两者不是同一个分支，见 C.4。

### C.1 用户误触后的重采基线（单独一行，不与之前数字混用）【真】

用户本人误触客户端（已由主协调会话确认，非缺陷、不入缺陷清单）。重采：

- 宿主队列 `queue-base-c2.txt`：**309** 行 / 20071 B / sha `D3187AE065ECACECE94D5B9D9416B73A7AA600B0E68E7E94A17A63E5164DE250`，currentHash `B5E47ED82F2B9E7C53FEAA52420C9436`（给我一点温柔）currentIndex 8，首条 `心太软 任贤齐`，末条 `大约在冬季 齐秦`。
- 插件存储 `state-base-c2.json`：104462 B / sha `4B6255AF2AFDF5F17674477291B65C07B4926C97892EBB79117C3C51F0A94462`；counts `[491,0,44,0,0]`；`records[0]` = `B5E47ED8…` 给我一点温柔；`current` 0；`browsing` 0；`scrollHeight` 912。
- 面板 `data-ready`：`{"accountId":"[REDACTED_ACCOUNT_ID]","instance":"d8241ae0-1d8f-482a-884c-b769121c6929",…,"lists":[{"index":0,"name":"列表 1","count":491,"record":"B5E47ED8…"},{2:"列表 3" count 44},…]}`，歌曲区 491 行。

**与之前数字的差异（如实记）**：队列 307 → 309，多出的两条是 `别让我伤悲`（`209B1B16446DB3CF3758974C4EE83DE2`，id 308）与 `给我一点温柔`（`B5E47ED8…`，id 309），两条的 author 都是 `fixture`。这不是用户误触造成的，而是**插件点播的痕迹**：`prototypes/version-adapter/mv3-writable/capability-main.js:271` 与 `:281` 走宿主入口 `host.player.addSongToQueue(hash, name, '', 'fixture')`，点播一首歌就会把它插进宿主队列。⇒ 本轮每点播一次，宿主队列 +1；E 节还原按此处理。

### C.2 断网点击在线歌（第 10、11 项）【真】

- 目标：列表 1 第 5 条 `• 心要让你听见`（`8FB2573ACA4189E642C5804DBB2E2D81`），点击前宿主 `<audio>` 已暂停。
- 断网自证通过（见 C.0）。
- 100ms × 70 次采样（7.0s）结果：
  - 面板 `data-view` 的 `currentSong` **全程仍是** `给我一点温柔 / B5E47ED8…`；`error` 全程 `null`；`hint` 只有空串；`playing` `null → false`。
  - 宿主 `current_song`（localStorage）**全程仍是** `B5E47ED8…`；宿主队列 309 → 310（插入了一条）。
  - `<audio>`：`P,0,0,0`（在试播、readyState 0）→ `P,0,0,4`（错误码 4，媒体源不可用），`currentTime` 始终 `0` ⇒ **从未真正播放**。
- 存储（`get-state.mjs`，worker 侧读 `chrome.storage.local`）：`state-c-offline-before.json` 104462 B sha `4B6255AF…` → `state-c-offline-after.json` 104462 B sha `CDF5A34FD1FFD8C1C0981587E0D1FD5C26EF4AF76A7168E496F7184D0226CE23`；全量逐路径 diff **只有 3 条**：
  - `.doc.records[0].hash` `B5E47ED8…` → `8FB2573A…`
  - `.doc.records[0].id` 同上
  - `.doc.records[0].name` `给我一点温柔` → `心要让你听见`
  
  `counts` `[491,0,44,0,0]`、五个列表的 `items`、`current` 0、`browsing` 0、`scrollHeight` 912 **一字不差**（doc 67782 B，sha `F27CD74FBDE283AF5ABAE23B135D4B5901DA60C2A21A41CFC4F2E9322B70A178` → `E52EE135703DCC5A4BE8DE59D236EFDA729044082F006C14D54669C89A02D7F1`）。
- 证据：`c-offline-leg.json` 19230 B sha `430B9F0D9BE50E0BAB9CA92F28A1E6B8369142983EF4B9E08BC9F0C04A48142A` + 同名 `.png`；`ctxRetries` 0、`navigations` 0（这一轮页面没有被重载，采样完整）。

**结论（第 11 项）：未通过。** 断网点击既没有报失败、也没有任何可读原因（面板一片安静，`error` 为 null、`hint` 为空），却把 `records[0]` 写成了那首歌——**假成功**，正是 #15 要消灭的形态。

**可重复性**：同一现象本轮出现两次（17:50 点 `我的心太乱` `552E2FE7…`、18:06 点 `心要让你听见` `8FB2573A…`），两次都是「`<audio>` 错误码 4、`currentTime` 0、无提示、记录被写」。可重复。

**第 10 项：通过**（CDP 置离线可用，`blocked:Failed to fetch` 自证；`Network.emulateNetworkConditions` 为会话级，脚本退出即恢复）。

### C.3 恢复联网后点同一首（第 12 项）【真】

- 联网（`offline:false`）后点同一条 `• 心要让你听见`：`data-view.currentSong` 在 **1000ms** 翻到 `8FB2573A…/心要让你听见`；`<audio>` `P,0,4,0` → `P,0.2,4,0` → `P,2.2,4,0`（readyState 4、`currentTime` 递增）⇒ **真开播**。
- 存储：`state-c-online-before.json` 与 `state-c-online-after.json` **整文件同一 sha `CDF5A34F…`**——一个字节都没变，因为 `records[0]` 在 C.2 断网那一轮就已经写成 `8FB2573A…` 了。
- 证据：`c-online-leg.json` 3097 B sha `6B3EEB7CA62F273CEFC1B5F5E99CA70AE69535B10654495D820506855D04C79F` + 同名 `.png`。

**结论（第 12 项）：半通过。** 「恢复联网同一首能真开播」成立；「**此时**才写记录」不成立——记录比真播放早了 7 秒以上落盘。

### C.4 为什么 #15 的隔离用例没拦住（边界移交）【源码】

- `prototypes/version-adapter/mv3-writable/isolated.js:190 confirmStarted(item)` 的判据是 `capability('snapshot')` 里的 `snapshot.current` 与目标 `hash + source` 相同（`:183 sameSong`）。
- 半断网下宿主 API 成功、`snapshot.current` 一度变成目标曲 ⇒ `confirmStarted` 返回 true ⇒ `perform` 走 `:214 return { kind: 'play', hash: item.hash }`，`:213` 的失败分支（`宿主没有真正开始播放：超时未确认`）根本没进 ⇒ 面板 `commitPlayEffect` → `adapter.mjs:464 doc.records[intent.index] = { ...intent.item }` 落记录。
- 隔离用例 `isolated-panel.test.mjs` 的 `playAcceptedOnly` 夹具里 `snapshot.current` **不变**，所以那条用例仍然绿：它证明的是「宿主收下但快照不动 → 报失败」，覆盖不到「宿主收下且快照动了，但媒体流打不开」。
- ⇒ 判据只能证明「宿主认为自己在播」，证明不了「用户听见了」。这是 #15 剩余的真实边界，本轮**只登记，不改代码**。

**C 节进度：第 10 项【真】通过；第 11 项【真】未通过（假成功、无提示、记录被写，两次可重复）；第 12 项【真】半通过（真开播成立、记录时机不成立）；整机断网未做（需改系统代理，未动共享资源）。**

## D. #15 缺陷 2：本地 hash 过桥

### D.1 真实本地库的 hash 有多长（第 13 项）【真】

只读枚举宿主 IndexedDB `LocalMusicDB`（v2，stores `folderHandles` 27 条 / `musicTracks` 22 条），逐条读 `hash`：

| 项 | 值 |
| --- | --- |
| 曲目数 | 22 |
| hash 字符数 | 108, 104, 102, 96, **62**, 73, 73, **120**, 106, 116, 82, 114, 110, 104, 96, 74, 94, 72, 82, 74, 106, 98 |
| 区间 | **62 – 120**，仅 1 首 62（《丁 咔》），其余 21 首 > 64 |
| 最长一条 | 120 字符，`local_1780804189713-571zfd8y7o3:【完整版】“爸比，你会唱肺痒痒吗？”…-1080P 高清-AVC.aac` |

**第 13 项成立**：真实本地 hash 确实 62–120 字符，不是固定 32 位。

### D.2 三个上限数字必须并列读（第 14 项的前提）【真+源码】

- **旧上限 64**：#15 之前 `LIMITS.hash` 是 64，按 D.1 的分布，**22 首里 21 首过不了桥**（这也是 #15 的原始症状）。
- **新上限 128**：`prototypes/version-adapter/mv3-writable/lists-bundle.js:16` `const LIMITS = Object.freeze({ items: 500, name: 200, id: 128, hash: 128, account: 64 });`。
- **本次真机样本长度 120**：我一开始选的《丁 咔》是 62 字符——**62 ≤ 64，它当年也能过桥，证明不了 #15 的修复**。改选最长的一条（120）后，样本才真正越过旧上限、落在新上限之内。

**所以本轮 D 的真机证据只证明「120 字符的真实本地 hash 能过桥、能进列表、能到达能力层」，不证明上限常量本身。** 上限常量 128 的证明仍由单元测试承担（`test/capability-limits.test.mjs`：100–128 通过、129 拒绝），本轮未重跑。这一点必须和 D.1 一起读，别把「真机点了 120 字符」误读成「真机验证了上限从 64 改成 128」。

### D.3 受控前置：只写一个键，写前整段备份【真+构造前置】

票面第 15 条要求「本地条目 → 面板点播」的受控前置。边界如下：

| 项 | 值 |
| --- | --- |
| 键 | `moekoe-multi-playlist:lists`（`chrome.storage.local`，扩展 `doiejbiaefndbbonfdbfgiefgalocnhk`；存**对象**，不是字符串） |
| 写前备份 | `D-backup-doc.json` 67835 B sha `3B6D678A64525913C6B27E58F9268289809C2E1C0FE2132D28E7D38228B9885D`（写前再备份一次核对，同 sha） |
| 写入内容 | `D-fixture-doc.json` 68526 B sha `6D0E466164CCB9EE4C65FCBF0EB088267B33584134D813F5FFDBE5550524BD6E` |
| 与备份的唯一差别 | **列表 4**（index 3，原本空）追加 1 条 |
| 条目四字段 | `{hash, id, name, source:'local'}`，`hash = id` = 上述 120 字符真实 hash，`name` = 该曲真实 `displayName`（53 字符） |
| 写入后 counts | `[491, 0, 44, 1, 0]`（列表 1/2/3/5 与 records 未动，`record0` 仍 `8FB2573A…`） |
| 只动这一个键 | 是。没有写其它键，没有改宿主文件，没有动第三方插件 |

写前重新备份并核对 sha 一致后才写；写后立即读回确认 `counts=[491,0,44,1,0]`、`record0` 未变。

### D.4 面板确实看见这条本地条目【真+构造前置】

页面重载后面板 `data-view.lists` 出现 `{"index":3,"name":"列表 4","count":1,"record":null}`，列表行文本 `列表 4 (1)`（rect 1265,331 190×26）。点该行名称（只浏览，不改 browsing 以外的任何东西）：`browsing` 0 → **3**，`.moekoe-panel__songs` 子节点 **491 → 1**，唯一一行文本是那条 120 字符 hash 对应的 `• 1-【完整版】“爸比，你会唱肺痒痒吗？”…-1080P 高清-AVC.aac`（rect 1170,704 291×26）。

### D.5 点它之后发生什么：可读原因，不是 `unsupported payload`（第 14、15 项）【真+构造前置】

点击前宿主 `<audio>` 为 `p,8.7,4,0`（暂停、位置 8.7s、readyState 4），点后 20 次 500ms 采样（10 秒）**全程一致**：

| 观测 | 值 |
| --- | --- |
| 面板提示原文 | `播放失败：本地文件记录已不存在：宿主找不到这首歌的文件，请从本地音乐重新加入队列` |
| `data-view.error` | 空（失败原因走 `hint`，不是 `error`） |
| `data-view.playing` | `false` 全程 |
| `data-view.currentSong` | 仍是 `8FB2573A…/心要让你听见`（**没有被改写**） |
| 宿主 `<audio>` | `p,8.7,4,0` → `p,8.7,4,0`（**一个字段都没动**，`currentTime` 恒 8.7、`error` 恒 0） |
| 宿主队列长度 | 310 → **310**（**没有** `addSongToQueue` 插入，说明失败发生在插队之前） |
| 渲染进程 console | 11 行，`unsupported payload` / `超过上限` / `字符` **0 命中** |
| 宿主 `main.log` | 8116 行内 `unsupported payload|超过上限|字段.*字符` **0 命中** |

**第 14 项成立**：真机上 120 字符本地 hash 过桥时不再出现 `unsupported payload`，桥的拒绝分支根本没被触发。
**第 15 项成立**（票面允许「开播**或**给可读原因」）：受控前置条目能进列表、能在面板看见、能被点，且点击给出**中文可读原因**、不假成功、不误插队、不动宿主播放器。

为什么是「记录已不存在」而不是开播：这条 hash 是我按真实本地库的字符串构造进列表的，宿主的本地文件记录是 `LocalMusicDB` 里的句柄映射，插件走 `no-record` 分支如实报错。这是**受控前置的预期结果**，不是缺陷；同时也说明「构造前置能到达能力层并拿到可读失败」这件事本身被验证了。

### D.6 这一轮没写坏存储，且逐字节还原【真+构造前置】

- 点击前后各取一次插件存储：`state-d-before-click.json` 与 `state-d-after-click.json` 的 **doc 子树字节完全相同**（68473 B，两侧同 sha `00286A482B3F0E66535BF5533F5D1DA629A354294DDAC7C7AA3BB2FA6C959353`），`counts` 仍 `[491,0,44,1,0]`，`records[3]` 仍 `null`（本地失败不落记录）。
- 全量 diff 只有 3 条，且**都在面板几何**（`.panel.rect.y` 494.5→458.5、`.panel.rect.height` 321.5→357.5、`.panel.rect.top` 494.5→458.5——提示行出现导致面板长高 36px），存储零变化。
- 还原：`node set-store.mjs D-backup-doc.json` → 再备份存 `D-after-restore.json`，**67835 B sha `3B6D678A64525913C6B27E58F9268289809C2E1C0FE2132D28E7D38228B9885D`，与写前备份逐字节相同**；`counts` 回 `[491,0,44,0,0]`，`record0` 仍 `8FB2573A…`，五列表名不变。
- 证据：`d-local-evidence.json` + 同名 `.png`（面板停在列表 4 的提示态）。

**D 节进度：第 13 项【真】通过；第 14 项【真+构造前置】通过（120 字符样本、console 与宿主日志双 0 命中）；第 15 项【真+构造前置】通过（可读原因路径）；第 16 项不适用（无需写「未做」）；上限常量 128 本身未由真机证明，退回单元测试，见 D.2。**

## E. 收尾与还原

### E.1 宿主队列：310 → 491，dump 逐字节回到基线（第 17 项）【真】

按基线 `queue-before-b.txt`（491 行 / 31842 B / sha `A4F3600F85F977767CD3B284698953F3FD93249911E208B8FE654CB4342AAE21`）用 Pinia `MusicQueue.setQueue` 重建，条目 `{id, hash, name, author, img:'', timeLength:0}`，`id` 按 1..491 重排：

| 观测 | 值 |
| --- | --- |
| 重建前队列长度 | 310（含 B/C/D 期间点播插入的 fixture 行） |
| 重建后队列长度 | **491** |
| 首条 | `CF652DD52EF0AC8B4449CB39FF04A7DD` 伤心太平洋（id 1） |
| 末条 | `27B4DE1C10B514711F4913ED2E5F85DB` 彩虹天堂（id 491） |
| id 连续 | `idSequenceOk: true` |
| 重建后 dump | `queue-after-restore.txt` 491 行 / **31842 B** / sha **`A4F3600F85F977767CD3B284698953F3FD93249911E208B8FE654CB4342AAE21`** |

⇒ **与基线逐字节相同**（同字节数、同 sha），第 17 项的「宿主队列恢复」成立。

### E.2 插件存储：回到 pre-B 内容，逐键证明（第 17 项）【真】

- 还原依据：B 节开始时的快照 `state-before-b.json`（pre-B 内容：`counts [491,0,0,0,0]`、`record0 CF652DD5…`、`current 0`、`browsing 0`、`imported {accountId, done:true}`），结构取自字节级键备份 `D-backup-doc.json`。
- 还原文件：`E-restore-doc.json` 61952 B sha `7822D7E684807ABD0D46832D94562EDD888B5855B4C2BE980C001DFE00C57036`，只写 `moekoe-multi-playlist:lists` 一个键。
- 写后读回：`counts [491,0,0,0,0]`、`names` 五个不变、`record0 CF652DD5…`。
- 与 pre-B 快照全量逐路径比较（`compare-state.mjs state-before-b.json state-after-e-restore.json`）：**diffCount 4**，只有两处：
  1. `.doc.records[0].hash/.id/.name` `CF652DD5…/伤心太平洋` → `8FB2573A…/心要让你听见`；
  2. `.ready.instance`（面板每次挂载随机生成的 UUID，不进存储）。
- 其余**全部一字不差**：`counts [491,0,0,0,0]`、**列表 1 的 491 条逐条相同**、列表 2–5 空、`current 0`、`browsing 0`、`imported`、`scrollHeight 912`。doc 子树 61898 B → 61901 B（多 3 字节，就是 records[0] 名字变长），sha `F9ADE5F0…` → `F49EA63A…`。
- 那 3 条差异是**既有行为**：面板挂载时把宿主当前曲写进列表 1 的记录域（B.1 与 C.1 都观察到过）。宿主当前曲是 C.3 真开播的《心要让你听见》，所以记录跟着它走。这不是还原失败，也没有把列表 1 的 491 条改坏。

### E.3 未还原 / 无法还原的三项（如实登记）

1. **宿主 `current_song` 指针**：仍在 `8FB2573A…/心要让你听见`（C.3 那一轮真开播留下的），该曲在还原后的 491 条队列里位于第 5 行。没有强行改回 `CF652DD5…`：改回要么再播一次歌（会出声），要么伪造 `current_song` 对象（需要编造 `url`、`qualityOptions` 等字段），两者都比「留着最后真播过的那首」更容易把客户端弄坏。
2. **队列条目的 `img` 与 `timeLength`**：基线 dump 只记 `id/hash/name/author` 四列，没有封面和时长，所以重建后这 491 条的 `img` 为空串、`timeLength` 为 0。播放与队列顺序不受影响，但列表里会缺封面、时长显示异常，用户下次点播后宿主会重新补全。
3. **插件扩展存储的 leveldb 字节**：本轮是内容级还原（上面的键级写入），不是 leveldb 文件级回滚。文件级冷备仍在 `C:\Users\USER\.codex\scratch\moekoe-7g-backup\`（41 文件 / 2451425 B / `MANIFEST-sha256.txt` sha `996FC344A773BD96FF03277274E44AF4C423E0F4B3D2CB769866979672DE076B`），需要时可整目录回滚（要关客户端）。

### E.4 机器最终状态【真】

| 项 | 值 |
| --- | --- |
| `MoeKoe Music` 进程数 | 6（主进程 PID 46928 + 渲染/GPU 子进程；都是本轮自己启动的，未按路径杀过任何进程） |
| 插件 | **仍安装**，版本＝A 节装进去的 r7f-a 包（票面没有要求卸载；卸载会丢掉 `Local Extension Settings` 的现场） |
| 六文件哈希 | 与 A.3 完全一致：`manifest.json` 783 `FB53BDD2…1766`、`panel.css` 12037 `1E9AE406…A4DB`、`worker.js` 24129 `43BD86B0…7EAA`、`lists-bundle.js` 70837 `0BD82C1C…4E0A`、`isolated.js` 33428 `3232C324…18FE`、`capability-main.js` 24895 `5EB3F1AB…47AC` |
| 第三方插件 | `MoeKoe-Music-Total-Play-Time-…` 未动（未卸载、未改文件） |
| 宿主队列 | 491 条，与 pre-B 基线同 sha |
| 插件存储 | `counts [491,0,0,0,0]`，仅 `records[0]` 跟随宿主当前曲 |

### E.5 红线自查【真】

- 没有 push、没有建 PR、没有任何 `gh` 写操作（本轮全部 `gh` 调用只有 `issue view`）。
- 没有改 `E:\酷狗音乐概念版\` 下任何文件，没有启动该目录里的原 EXE 之外的东西（启动用的是同一个 EXE，未修改）。
- 没有改产品代码：本轮唯一改动的文件是本文档；`prototypes/version-adapter/` 下运行时文件一个字节未动（六文件哈希可证）。
- 没有动第三方插件。
- 没有代登录、没有输密码/扫码。
- 没有批量播放真实歌曲：本轮真播放只有 C.3 那一首（用于验证第 12 项）和若干次点击失败；其余都及时暂停。
- 没有清空宿主队列、没有删用户歌单、没有改收藏（队列是还原，不是清空）。
- 没有按路径批量杀进程：全程没有杀过进程。

## F. 已知限制与移交

### F.1 本轮发现的真实缺陷（只登记，未修）

| # | 现象 | 证据 | 归属 |
| --- | --- | --- | --- |
| 1 | **断网点击在线歌：无失败提示、无原因、`records` 被写成那首歌（假成功）**，两次可重复 | C.2 / C.4 | **#18（7i）** |
| 2 | 断网时记录比真播放早落盘 7 秒以上（第 12 项「此时才写」不成立） | C.3 | **#18（7i）** |
| 3 | 选取器 Esc 在真机不生效（只在弹窗自身有焦点时有效，面板没设 `tabindex`） | B.5 | **#17（7h）** |
| 4 | 面板缺 `[data-moekoe-adopt-source]`（README §4 写了，实现没有） | B.3 | **#17（7h）** |
| 5 | 同步被拒时弹窗不关、提示是裸 JSON（`{"ok":false,...,"error":"队列已变化：拒绝同步"}`）而不是中文短句 | B.9 | **#17（7h）** |
| 6 | 选取器数字是「建方案那一刻」的快照，分块装载的歌单会过期（60 → 307） | B.4 / B.9 | **#17（7h）** |

缺陷 1、2 已在 **#18（7i）** 单独立票（判据要从「`snapshot.current` 变了」改成「`playing === true` 且播放位置严格递增」，并补「乐观 current + 位置不动」的夹具形状）；3–6 在 **#17（7h）**，且 #17 已被标成 `blocked-by #18`（两票都动 `isolated.js`，串行做）。**本轮没有改任何代码。**

### F.2 本轮没做 / 做不了的事

1. **整机断网未做**：只做了渲染进程离线（CDP `Network.emulateNetworkConditions`），宿主 API 走主进程网络栈，拦不到。要拦必须改系统代理或断网卡，属于共享资源，未动。所以 C 节结论只覆盖「宿主 API 可达、媒体流不可达」的半断网，不能外推到整机离线。
2. **`LIMITS.hash` 常量本身未由真机证明**：真机只证明 120 字符真实 hash 能过桥；64 → 128 的常量变更仍由 `test/capability-limits.test.mjs` 覆盖（本轮未重跑）。
3. **本地真开播未做成**：受控前置条目走 `no-record` 分支报可读失败（D.5）。要真开播得让宿主先有该文件的句柄记录，那要动 `LocalMusicDB`，超出「只动一个键」的授权范围，没做。
4. **`asked` 去重表是进程内 Map**：页面重载后同一队列指纹会再弹一次（B.5 取消后重载的观察与此一致），属设计已知限制，未作为缺陷。
5. 第 16 项（「无法安全完成就写未做」）本轮不适用：受控前置做成了，且已逐字节还原。

**E/F 节进度：第 17 项【真】通过（队列 491 逐字节回基线、列表 1 491 条逐条不变）；第 18 项【真】自查全绿；第 19 项【真】A–D 四节均已标分级并写明未通过/未做项。**

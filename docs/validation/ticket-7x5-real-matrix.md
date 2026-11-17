# ticket-7x5 第一阶段报告：#37 真机矩阵已测格（E1 / E3 / E5 / E14）

本文件是 #37「宿主功能面 × 插件真机交互矩阵」的**第一阶段报告**，只覆盖**已经采到证据**的格。
逐格原始记录（含全部采样表、缺陷推演过程）在同目录 [`ticket-7x5-host-matrix.md`](ticket-7x5-host-matrix.md)；本文件是它的收敛版，用于交付与快速阅读。

判定四档：**通过** / **缺陷** / **无法观测**（写清观测手段限制与原因）/ **未测**。

## 0. 前提（每格都适用）

- **每一格都跑在同一个包上**：`moekoe-multi-playlist-1.0.0.zip`，**82943 B / SHA-256 `29790c38c1038fb3995f9145f41ca7188ff50146d5e966693fcd6a7b2d0be684`**，即 **`#27` 之后、`#29` 之前**的构建（含 #27 的封面取图修复、含后来被取消的启动预热；**不含** #29 / #31 / #33–#36）。所有结论都不适用于其它构建。
- 装包位置 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\`，六文件与 zip 逐文件相等：
  `capability-main.js` 40997 `7CEDD42F…`、`isolated.js` 52051 `14227208…`、`lists-bundle.js` 89462 `2FB5FB9F…`、`manifest.json` 783 `FB53BDD2…`、`panel.css` 12037 `1E9AE406…`、`worker.js` 36947 `EA6BE232…`（完整 SHA-256 见 host-matrix 第 0 节）。
- 客户端：moekoemusic **1.7.2**（Electron 42.11.18 / Chromium 148.0.7778.280），`MoeKoe Music.exe --remote-debugging-port=9333`，本轮 pid **67312**（E1–E14 观测期间未重启、未换包；20:02 之后的进程变化见第 6 节）。
- 页面：视口 **1536×912**、dpr 1.25；账号 `[REDACTED_ACCOUNT_ID]`；插件存储两键 `moekoe-multi-playlist:covers`、`moekoe-multi-playlist:lists`。
- 工具与产物：脚本 `C:\Users\USER\.codex\scratch\moekoe-7x5-tools\`；截图 `…\moekoe-7x5-shots\`；原始 dump `…\moekoe-7x5-dumps\`。文中截图 SHA-256 均为文件级 SHA-256。

## 1. 结论总表

| 格 | 面 | 结论 | 一句话 |
| --- | --- | --- | --- |
| **E1** | 搜索结果页右键「添加到播放列表」 | **缺陷 ×3** | 第一次右键根本没有插件项；之后注入项的 hash 是上一次右键那首（**真的会加错歌**）；菜单贴底时子菜单越出视口下沿、末项点不到（这条为现场观察、未落盘，待复查） |
| **E3** | 专辑详情页右键 + 「播放」整体替换 | **通过（附 1 条缺陷）** | 整体替换识别数量 11/11 正确、`lists` 零写入；右键那条继承 E1 的「加错歌」缺陷 |
| **E5** | 批量操作 | **通过（附范围说明）** | 插件无批量入口（符合 ADR-0004）；「选列表」浮层唯一、数字与真实队列一致 |
| **E14** | 桌面歌词窗口 | **缺陷** | 歌词窗口里出现了**第二个面板**，且能力桥超时、常驻一条「列表读取失败：与页面通信超时」 |
| E2 | 排行榜 | 附加（已测） | 排行榜行宿主没有右键入口；榜单 ▶ 播放识别 30/30 正确；无菜单时 `dataset.menu` 残留旧 `active:true` |
| E4 | 歌单详情页「播放」 | 附加（已测） | 抓到队列被整份替换的原始过程 332 → 60 → 94；adopt 提示冻在 59 首且永不刷新 |
| E10 | 本地歌 / 云盘歌 | 附加（无法观测） | 本客户端没有本地音乐与云盘来源的数据与入口，无可执行触发路径 |
| **E6** | 拖拽 | **未测（等插件重新安装）** | 见第 5 节 |
| **E7** | 托盘菜单 | **未测（等插件重新安装）** | 同上 |
| **E8** | 迷你模式 / 窗口缩放 / 最大化 | **未测（等插件重新安装）** | 同上 |
| **E9** | 深色主题 | **未测（等插件重新安装）** | 同上 |
| **E11** | 面板自身（滚动 / 重命名 / 删除 / 清空 / 切列表） | **未测（等插件重新安装）** | 同上 |
| **E12** | 账号切换 / 退出登录 | **未测（等插件重新安装）** | 同上 |
| **E13** | 断网 | **未测（等插件重新安装）** | 同上 |

## 2. 逐格结论、判据与证据

### 2.1 E1 搜索结果页右键「添加到播放列表」——缺陷 ×3

**前提**：82943 B / `29790c38…` 包；客户端 pid 67312；页面 `#/search?q=%E5%91%A8%E6%9D%B0%E4%BC%A6`（结果行 `li.result-item`，30 行）。

**结论：缺陷**（三条独立缺陷，编号沿用 host-matrix 的 D2/D3/D4）。

**判据**：

1. **D2（无插件项）**：右键第 2 行 `晴天`，宿主菜单 3 项正常（`添加到歌单`/`分享`/`添加到下一首`），但 DOM 中 `[data-moekoe-online-menu]` 与 `[data-moekoe-list]` 均 **0 个**，`aside[data-moekoe-writable].dataset.menu === null`，面板 `output` 为空；800 ms 与 3300 ms 两次采样一致。判据 = 「菜单出现后 800 ms 内应出现带 `添加到播放列表` 文案的 `li`」，实测不成立。
2. **D3（加错歌）**：插件项出现后，`dataset.menu.context` 是**上一次右键那首**，而不是当前行。
   - **落盘证据（端到端）**：dump `e1e-context-wrongsong.json` —— 右键行 `一生有你SQMV`（(536,456)），`context` = **`{hash:"B3A52A7A958BF0AED0EBFBA2E9A818B7", name:"周杰伦 - 晴天"}`**；悬停后点「列表 4」，`列表 4` 0→1，`lists` 规范哈希 `09EA6FF5…` → `08A77BBF…`、`[409, 30, 16, 1, 0]`，宿主队列未变（94 行 / `41090ED8…`）。判据 = 「写进列表的 hash 应等于右键行的 hash」，实测不等。
   - **现场观察（未落盘）**：连续右键详情页 5 行（有一种爱叫做放手/阿木、离别的秋天/刘纯、一生有你/水木年华、我不后悔/林志颖、伤心太平洋/任贤齐）时，5 次 `context` 都报 `周杰伦 - 发如雪`（`1F7E7659B9FFF4FB6F71562A61BBC25F`）。该 hash **只出现在当时的交互会话输出里**，本轮 24 个 dump 中没有任何一个包含它（`grep 1F7E7659` 命中 0）；`发如雪` 在 dump 里只作为搜索行文本出现（`e1-search-menu.json` 的 `rows.texts[0]`）。因此这半句的证据等级是**现场观察，未落盘**，不能当作可复查数据引用。
3. **D4（子菜单溢出）** —— **现场观察，未落盘；复现步骤为文字，无 dump、也无能佐证的截图**：把搜索结果某行滚到贴视口底部后右键，宿主菜单自身不向上翻转，悬停插件项后子菜单继续向下展开，其底边越出视口下沿，末项既不可见也点不到（`elementFromPoint` 在该项位置返回 `null`），前 4 项仍可点。
   当时看到的具体几何值（插件项与子菜单的矩形、父子菜单底边相对视口下沿的超出量、末项 `elementFromPoint` 的返回值）来自一次**没有落盘的交互尝试**，本轮已无从复核，故不随本报告交付、不在此复述。
   同轮真正落盘的那次底行尝试（`e1-search-menu.json` 的 `menuBottom` 段）`pluginItem` 为 `null`、`menuRect.bottom` 仅 575 —— 说明那一次又撞上了 D2（插件项根本没注入），所以那次**没有子菜单可溢出**；`e1-overflow-bottom.png` 画面上也看不到越出视口的面板（面板底边仍在 912 内），**不能用它给 D4 作证**。D4 目前只能按「现场观察 + 文字复现步骤」计，等效于**待复查**。

**同格通过项**：注入项结构符合规格（`ul.submenu` 默认 `display:none`、`mouseenter` 才 `block`；5 个子项 index 0–4 与面板列表名一致）；点击确实写入插件列表；宿主队列零写入；菜单消失后 `dataset.menu` 回 `active:false`。

**证据（按能证明什么分开列）**：

- D2（无插件项）：dump `e1-search-menu.json`（`menu.pluginItem = null`、`itemCount = 3`、`menuRect.bottom = 575`、`menuState = null`）+ 截图 `e1-menu-open.png`（221217 B `0002A3380C583E3BEA11BB0C9FCB12E1FA8BFBE7B17C0EC0BAFE136B237CC07E`）、`e1b-search-3300ms.png`；
- D3（加错歌）：dump `e1e-context-wrongsong.json`（context `B3A52A7A…` + `列表 4` 0→1 + `listsSha` 变化）+ 截图 `e1e-hover-list4.png`、`e1e-after-pick.png`、`e1d-context-refresh.png`；
- D4（子菜单溢出）：**无落盘证据**；`e1-overflow-bottom.png`（280536 B `69E83643EF8B321CAF5CDBE12D8FA554B5FD56667B41E78A642FCBD628A8A0BE`）**不用作 D4 的佐证**（理由见判据 3），仅作为该轮现场截图留档。

### 2.2 E3 专辑详情页：右键 + 「播放」整体替换——通过（附 D3）

**前提**：同包同客户端；页面 `#/PlaylistDetail?albumid=960399`（魔杰座，页面「11 首」，虚拟滚动只渲染 8 行 `div.li`）。

**结论：通过**（整体替换识别数量正确），右键那条记入 D3。

**判据**：

- 点头部「播放」后 102 拍采样（100 ms/拍）：`localStorage['MusicQueue'].queue.length` t=108 为 **94** → t=405 为 **11** → t=513 出现 `dataset.adopt = {active:true, count:11}`；浮层文案 `宿主队列已整体替换` / `选一个列表，用这 11 首整份覆盖它；其余列表不会变` / `老歌 (409) 列表 2 (30) 列表 3 (16) 列表 4 (1) 列表 5 (0)`。判据 = 「面板提示条数 = 替换后真实队列条数」，实测 **11 = 11**，成立。
- 队列指纹：94 行 `41090ED8…` → **11 行 / 657 B / `5C23DDBF207CD18AA0EE8A47BC502BE5FF894068FB0AF0C09FE9EBEBFA365F5BA4`**，`img` 三态 11/0/0。
- 插件 `lists` 未变（`08A77BBF…`）→ 宿主换队列不触发面板写列表。
- 右键：插件项在，但 `dataset.menu.context` 是 `张信哲 - 别怕我伤心`（`5D7FA37085E5F600FB8E6FAE64502831`），右键的却是 `龙战骑士` → D3 在专辑页同样出现。
- **观测限制**：该页采样器读不到 `MusicQueue` store 本体（`window.PlayerControl` 不可达，`hostLen` 恒 null），长度只能用 `localStorage['MusicQueue']` 镜像 + 点前/点后 `queueFingerprint` 快照；「点前 94」这一拍来自快照而非页内采样。

**证据**：截图 `e3-album-detail.png`（219435 B `65BF18A7…`）、`e3-album-menu.png`、`e3-after-playall-1s.png`（308695 B `C8BC417B…`）、`e3-after-playall-9s.png`（308988 B `CE18E5D8…`）。

### 2.3 E5 批量操作——通过（附范围说明）

**前提**：同包同客户端；专辑详情页 `歌曲列表（11）`。

**结论：通过**。插件不介入宿主批量操作属既定范围（`docs/adr/0004-online-only-add-menu.md`：仅在线歌曲右键添加），不算缺陷。

**判据**：

- 进入批量模式：每行出现 `input[type=checkbox]`（本页 13 个 = 1 开关 + 12 行），`button.batch-action-btn` 变 `active` 并显示选中数徽标（勾选后 `10`）。
- **插件无批量入口**：装包 `isolated.js`/`lists-bundle.js`/`capability-main.js` 对 `batch|批量|multi|多选` 的匹配数均为 0（`worker.js` 两处命中只是存储键 `moekoe-multi-playlist:*` 字样）。
- **「选列表」浮层唯一**：`aside[data-moekoe-writable] .moekoe-panel__adopt` = **1**、`.moekoe-panel__adopt-rows` = **1**；`dataset.adopt = {active:true, count:30}` 与当时真实队列 **30 行**（`D8C3B56F…`）一致。判据 = 「浮层节点数 ≤ 1 且条数 = 队列条数」，成立。
- 全程 `lists`（`08A77BBF…` / `[409,30,16,1,0]`）与队列（30 行 / `D8C3B56F…`）未变。

**证据**：截图 `e5-batch-mode.png`（266738 B `877FDA44…`）、`e5-batch-2selected.png`（342175 B `2C1E0247…`）、`e5-adopt-unique.png`（330119 B `D7A4E1FC…`）。

### 2.4 E14 桌面歌词窗口——缺陷（「必须没有第二个面板」未达成）

**前提**：同包同客户端；播放条「词」（`title="桌面歌词"`，点 (840,872)）。

**结论：缺陷**。歌词窗口里出现**第二个面板实例**，且该实例的能力桥超时。

**判据**（在 `#/lyrics` 那个 CDP target 里 `Runtime.evaluate`，0 s 与 4 s 两次采样一致）：

- `document.querySelectorAll('aside[data-moekoe-writable]').length = 1`、`.moekoe-panel` = **1** → 判据「歌词窗口内不应存在插件面板节点」不成立；同一时刻主窗口 `aside` 也是 1 个（两处各一个实例）。
- `dataset.ready = {ok:false, kind:null, error:"bridge timeout"}`，`dataset` 多出 `failed` 键，`dataset.view` 为 null，行数 **0**。
- 面板 `output` 文本：**`列表读取失败：与页面通信超时，请刷新页面后重试`**；面板按钮仍含 `同步到这个列表` / `取消`；面板矩形 `(1156,649,360×168)`，贴右下角。
- **未验证（观测手段限制）**：点第二次「词」后 `/json/list` 仍有 2 个 page target、歌词 target `visibilityState` 仍为 `visible`，所以「关闭歌词窗口后第二个面板是否消失」本轮没测到；宿主疑似隐藏而非销毁窗口，需要窗口级 `visible:false` 或桌面 UIA 才能判定。

**证据**：截图 `e14-lyrics-window.png`（56646 B `AB52E9487DC840BD057FB6906D1742C24579E63D8B8FD01516EE539BD4E6708E`，右下角可见该失败面板）。

## 3. 缺陷表（第一阶段）

| 编号 | 面 | 现象 | 最小复现 | 疑似成因 | 证据等级 |
| --- | --- | --- | --- | --- | --- |
| **D2** | E1 搜索页 | 第一次右键**没有**「添加到播放列表」项，也无任何提示 | 搜索「周杰伦」→ 在单曲结果行右键（首次） | `isolated.js:756-774 menuTick()` 只在 `capability('context')` 返回带 `hash` 的上下文时才注入，否则静默 `return` | 落盘（`e1-search-menu.json` `menu.pluginItem=null`）+ 截图 |
| **D3** | E1/E3 全部右键 | 注入项的 hash 是上一次右键那首；实测把 `周杰伦 - 晴天` 加进了用户点 `一生有你` 时要加的列表 | 连续右键两首不同的歌，第二次点「列表 N」 | 上下文快照与菜单绘制两条异步路径；`isolated.js:762` 每次菜单出现只读一次旧快照 | 端到端落盘（`e1e-context-wrongsong.json`）；「5 行连点全是发如雪」那半句为**现场观察，未落盘** |
| **D4** | E1 搜索页 | 行贴视口底部时子菜单越出视口下沿，末项点不到 | 把某行滚到视口底部再右键 → 悬停插件项 | 子菜单只向下展开，无向上翻转/滚动修正 | **现场观察，未落盘**（无 dump；`e1-overflow-bottom.png` 不作证，同轮落盘的底行尝试又撞 D2）→ 待复查 |
| **D5** | E2 排行榜 | 宿主不弹菜单时 `dataset.menu` 仍报 `active:true` 与旧 context | 先在详情页右键，再到排行榜行右键 | 菜单状态只在「菜单消失」时复位，未在「未出现」时复位 | 落盘（`e2-chart-rightclick.json`） |
| **D1** | E4 歌单页「播放」 | 「宿主队列已整体替换」提示冻在 59 首（真实队列已 60→94），从 18:02 挂到 18:40，点「同步」会用不存在的队列覆盖列表 | 歌单详情页点「播放」，等队列分批建完 | `lists-bundle.js:1262-1267` 置 `pendingAdopt`；`offerView()`（1205-1220）的 `count` 来自一次性 `adoptionPlan()` 快照，后续队列变化不重算不撤销 | 落盘（`e4c-playlist-play.json` 372 拍）+ 截图 |
| **D6** | E14 歌词窗口 | 歌词窗口内出现第二个面板，能力桥超时 + 常驻红色失败文案 | 点播放条「词」→ 看歌词窗口右下角 | 未纳入 #35 的修复范围；当前包对「第二个页面实例」没有抑制 | 现场 `Runtime.evaluate` 两次采样一致 + 截图 |

## 4. 附：歌词窗口与主窗口同时进入 `#/lyrics` 的观测记录（只记现象，不下因果结论）

这一节按观察到的**时间顺序**记录，只写「看到了什么」，不推断谁先谁后、也不解释机制。

1. **19:43:13**（点「词」之后）：`http://127.0.0.1:9333/json/list` 返回 **2 个 page target**：
   - `9FBBAA35…` → `file:///E:/%E9%85%B7%E7%8B%97%E9%9F%B3%E4%B9%90%E6%A6%82%E5%BF%B5%E7%89%88/MoeKoe%20Music/resources/app.asar/dist/index.html#/lyrics`，title `MoeKoe 萌音`；
   - `80D1383C…` → 同前缀 `#/PlaylistDetail?albumid=960399`，title 是歌名（`你走 - 半吨姐妹`）。
   在该轮里，**歌词窗口那个 target** 内 `aside[data-moekoe-writable]` = 1、`dataset.ready` = `{ok:false,error:"bridge timeout"}`（即第 2.4 节的证据）。
2. **19:52–19:56**：我用 `open()`（依赖 `auxData.frameId === target.id` 选主页面）发了 `location.hash = '#/library'`，结果该写入落到了**歌词窗口**那个 target（其 URL 变成 `#/library`），主窗口仍在 `#/PlaylistDetail?albumid=960399`。此后 `identify-pages` 读到的两个 target 都是 `#/lyrics`。
3. **19:58:04**：对两个 page target 各取一次 `Page.captureScreenshot`，**两张图字节数完全相同（54641 B）**，两次 `Runtime.evaluate` 都返回 `{href:'#/lyrics', hasHeader:false, hasPanel:true, w:1536, h:912}`（主窗口 target `80D1383C…` 也在其中）。
4. **20:00:28**：在主窗口点播放条「词」（(840,872)）之后，`/json/list` 只剩 **1 个 page target**（`80D1383C…`），URL 回到 `#/`（随后是我写入的 `#/library`），`.app-header` 重新存在。
5. 桌面窗口表（同一时段）：主窗口 `hwnd 3085696`（1920×1140、标题为歌名）、歌词窗口 `hwnd 19600886`（1920×1140、无边框、标题恒为 `MoeKoe 萌音`）。

**本节的边界**：第 2 条那次 `#/library` 是我写错 target 造成的（我用的是 URL 判断而非 target id），因此「主窗口曾经显示 `#/lyrics`」这一现象里，**至少有一部分**可能由我的写入行为引入；我无法从现有证据里把「宿主自身行为」与「我的写入」分离，故本节只作为**现象留档**，不作为缺陷，也不写入结论总表。

## 5. E6–E13：未测（等插件重新安装）

以下 7 格**没有测**，原因是本轮 20:00 起插件被按用户要求卸载（见第 6 节），客户端里不再有插件面板与右键入口，任何一格都无法触发。一律标注 **未测**，**不写成通过、也不写成失败**。

| 格 | 面 | 为什么必须等插件装回 |
| --- | --- | --- |
| E6 | 拖拽（面板行拖动） | 需要面板 DOM 行 |
| E7 | 托盘菜单 | 需要插件运行时存在，才能断言「零影响」 |
| E8 | 迷你模式 / 窗口缩放 / 最大化 | 需要面板存在，才能看跟不跟、是否被裁、96 px 偏移是否挡播放条 |
| E9 | 深色主题对比度 | 需要面板，才能看文字/边框对比度（宿主当前 `theme: light`） |
| E11 | 面板自身（滚动 / 重命名 / 删除 / 清空 / 切列表） | 需要面板与 409 首的老歌列表 |
| E12 | 账号切换 / 退出登录 | 需要插件存储才能看跨账号泄漏；且需用户授权（会登出真实账号） |
| E13 | 断网 | 需要面板动作才能看中文失败与「不写记录」 |

另：E10 见第 1 节「附加（无法观测）」，原因是本客户端没有本地/云盘来源，不是插件问题。

## 6. 本轮环境变更（影响结论适用范围）

- **20:00:51**：`%APPDATA%\moekoemusic\extensions\` 被修改，`extensions\moekoe-multi-playlist\` 整个目录消失；同一时刻 scratch 出现 `moekoe-uninstall-20261117-2000\`（内含 `plugin-dir\`、`plugin-dir-moved\` 两份六文件副本 + `extension-storage\` LevelDB 七文件 + `config.json`）。**这是父代理按用户要求做的卸载**，不是插件缺陷，也不是本轮脚本所为。
- **20:02:06 / 20:02:36**：`main.log` 记录 `卸载插件: 多播放列表`、`插件 IPC 处理程序已注销`，随后只有 `成功加载插件: MoeKoe Music 累计听歌时长插件 (donpolckidgcgofhpjbponocihjbiioa)`——**没有**「成功加载插件: 多播放列表」行；宿主进程从 pid 67312 变为 71188 且**不带** `--remote-debugging-port=9333`。
- **20:05:07**：我用宿主 `Ctrl+Q` 让 71188 正常退出（日志 `卸载插件: …累计听歌时长` + `插件 IPC 处理程序已注销`），真实客户端当时 0 进程。
- **20:26 之后**：用户按父代理要求在无插件状态下重启客户端，当前 pid **46128**（带 `--remote-debugging-port=9333`），`/json/list` 只有 **1 个 page target**（`4AE33F68…`，`file:///E:/…/dist/index.html#/`，无 `aside[data-moekoe-writable]`）；`extensions\` 下仍只有第三方插件目录。本轮报告**没有再对该实例做任何点击或写入**。
- 因此：**第 1 节里标「已测」的 E1/E2/E3/E4/E5/E14 全部采于 20:00 之前、插件在位期间**，适用第 0 节的包前提；E6–E13 需插件重新安装后另开一轮，届时包版本必须重新登记。

## 7. 第二阶段复验计划 A–D（**纸面计划，尚未执行**）

本节只是把第二阶段要复验的四格写成判据表，**没有任何一格被执行**：插件当前处于卸载状态（第 6 节），装回需用户点头。开跑前提：

1. 装回的包必须重新登记（ZIP 字节数 + SHA-256 + 六文件逐文件 SHA-256），并替换掉第 0 节的 `82943 B / 29790c38…` 前提；
2. 每格仍按本轮纪律记录：操作前后宿主队列 `行数 / 字节 / SHA-256 / img 三态` 与插件存储 `lists` 规范哈希，操作与断言在同一条 CDP 连接里；
3. 每格的观测结果**必须落盘**（dump JSON + 截图 + SHA-256），不落盘的一律降级为「现场观察，未落盘」，不得作为通过/失败依据——本轮 D4 的教训。

| 格 | 对应票 | 验什么 | 用什么动作触发 | 读到什么算**通过** | 读到什么算**失败** |
| --- | --- | --- | --- | --- | --- |
| **A** | #33 | 宿主**自己**切歌时，面板「正在播放」标记是否跟随新曲（本轮 7s 观察到标记停在插件最后播放那首，宿主已换歌） | 插件在位、面板可见时，依次用三种宿主路径各切一次歌：① 播放条「下一首」按钮；② 系统媒体键（宿主窗口聚焦后发；若当前环境无法投递媒体键，该子项标「未验证（观测手段限制）」并写明原因）；③ 托盘菜单的下一首（若该版本托盘无此项，记「宿主无此入口」）。每次切歌后按 200 ms 采样 ≤ 3 s | 切歌后 **≤ 2 s** 内新曲那一行出现「（正在播放）」标记、旧行的标记消失；该行 hash 与 `localStorage['current_song'].hash` / `PlayerControl.exposed.currentSong.hash` 一致；`player_progress` 继续前进；`lists` 规范哈希与宿主队列指纹均不变 | 标记仍停在插件最后播放那首（7s 的实际现象）；或旧标记消失但新行无标记（标记丢失）；或标记跟随但 `lists` / 宿主队列指纹发生变化（说明插件写了宿主数据，属更严重问题） |
| **B** | #34 | 右键行贴视口底部时，子菜单是否**向上展开**、5 项是否都在视口内可点（本轮 D4 只到「现场观察、未落盘」） | 搜索页或详情页把目标行滚到「行底边距视口下沿 < 200 px」处（用 `getBoundingClientRect()` 现算并记录 `rowTop/rowBottom`，不复用旧坐标），右键该行，`mouseenter` 插件项，读 `submenuRect` 与 5 个 `li[data-moekoe-list].rect`，逐项 `elementFromPoint(center)`；最后实点末项「列表 5」 | 子菜单 `rect.bottom ≤ 视口高` 且 `rect.top ≥ 0`；若发生向上翻转，子菜单 `rect.top < 插件项 rect.top`（记录翻转与否）；5 项 `elementFromPoint` 都命中对应的 `li[data-moekoe-list]`；点末项后「列表 5」计数 +1 且写入 hash = 该行 hash；`lists` 其它部分不变 | 任一项 `rect.bottom > 视口高` 或 `elementFromPoint` 返回 `null`（点不到）；或虽点得到但写入 hash ≠ 右键行 hash；或子菜单未翻转且仍被裁切 |
| **C** | #35 | 打开桌面歌词窗口后，歌词窗口内**不应**再出现面板实例（本轮 E14 实测为 1 个 + `bridge timeout` + 常驻失败文案） | 播放中点播放条「词」（`title="桌面歌词"`）；等 4 s；对 `/json/list` 里**每个** page target 分别 `Runtime.evaluate` 读 `document.querySelectorAll('aside[data-moekoe-writable]').length`、`.moekoe-panel` 数、`body.innerText` 是否含「列表读取失败」、`dataset.ready`；再关掉歌词窗口（主窗口点「词」）复读一次主窗口面板 | 歌词 target 内 `aside[data-moekoe-writable]` 与 `.moekoe-panel` 均为 **0**，无「列表读取失败」文案、无 `failed` 键；主窗口面板 `dataset.ready.ok === true`、行数 > 0；关闭歌词后主面板仍在且可交互；两个窗口的 `Page.captureScreenshot` 字节数不再相同 | 歌词 target 内出现 ≥ 1 个面板（本包为 1）；或出现 `dataset.failed` / `error:"bridge timeout"` / 「列表读取失败」文案；或关闭歌词后主窗口面板消失/失效（回归） |
| **D** | #41 | ① 首次右键是否就有「添加到播放列表」；② 注入项用的是**当前行**的 hash（本轮实测把 `周杰伦 - 晴天` 加进了右键 `一生有你` 时要加的列表） | ① 搜索「周杰伦」后在该页**第一次**右键一条单曲结果行，800 ms / 3300 ms 各读一次菜单；② 详情页右键 A 行 → 关闭菜单 → 右键 B 行，读 `aside.dataset.menu.context`；③ 连续右键 3 首不同歌，每首分别点进**不同**列表，逐一核对写入条目 | ① 首次右键 **800 ms 内**出现含「添加到播放列表」文案的 `li[data-moekoe-online-menu]`，子菜单 5 项与面板列表名一致；② 每次 `context.hash` 等于当前右键行的 hash；③ 三个列表各自 +1 且条目 hash 等于对应右键行 hash，其它列表与 `lists` 其余字段不变；宿主队列指纹全程不变 | 首次右键无插件项且无任何提示（本轮 D2）；`context.hash` ≠ 当前行 hash（本轮 D3，落盘证据 `e1e-context-wrongsong.json`）；写入列表的 hash ≠ 右键行 hash；或宿主队列指纹发生变化 |

**四格共同判据**：任一格若需「造失败」才能验证（例如人为把队列清空），不做——按现状记录，观测不到就写「未验证（观测手段限制）+ 原因」。四格全部完成后，本节表格下方追加「实测结果」小节，逐格给结论、证据文件路径与 SHA-256，并按本轮纪律每格单独 commit。

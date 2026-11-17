# ticket-7x5 真机矩阵：宿主功能面 × 插件交互（第一阶段 14 格）

> 收敛版交付见 [	icket-7x5-real-matrix.md](ticket-7x5-real-matrix.md)（第一阶段报告：E1/E3/E5/E14 + 附加格 + 未测清单）。本文件保留全部逐格原始记录与采样数据。

本矩阵在真实客户端（moekoemusic 1.7.2，Chromium/Electron 42.11.18）上跑，逐格记录触发方式、看到的现象、判定与证据。
判定四档：**通过** / **缺陷** / **部分** / **无法观测**（写清观测手段限制与原因）。

## 0. 环境与包版本

- 本矩阵对应 **`#27` 之后、`#29` 之前** 的包（含 #27 封面取图、含已取消的启动预热；不含 #29 / #31 / #33–#36）。
- 装包：`%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\`，六文件与 `moekoe-multi-playlist-1.0.0.zip`（82943 B / SHA-256 `29790c38c1038fb3995f9145f41ca7188ff50146d5e966693fcd6a7b2d0be684`）逐文件相等：
  - `capability-main.js` 40997 `7CEDD42F4C52EDFB088ACBEE3C8E1A3689F87CABC0786FB97BD50E4F522B0A98`
  - `isolated.js` 52051 `142272087E7D89E2592C5318D46917D6B68406E05C7C3D32CDA3B7D49A5F08C7`
  - `lists-bundle.js` 89462 `2FB5FB9FA4B3BAAFE2865084CF9E32344A412A3FF0A65BF72A859DABCE4611DF`
  - `manifest.json` 783 `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766`
  - `panel.css` 12037 `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB`
  - `worker.js` 36947 `EA6BE2321E84378BD37EB9585EB34AE4BC4103D6F3C3942AAB0323DD93A80645`
- 客户端：`E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe --remote-debugging-port=9333`，pid 67312（本轮全程未重启、未换包）。
- 页面上下文：视口 1536×912、dpr 1.25；主页面 target `file:///E:/…/app.asar/dist/index.html#/`（两个 `isDefault` 的 `file://` 上下文按 `auxData.frameId === target.id` 选）。
- 账号 `[REDACTED_ACCOUNT_ID]`；插件存储两键：`moekoe-multi-playlist:covers`（334 条）、`moekoe-multi-playlist:lists`。
- 本轮所有脚本：`C:\Users\USER\.codex\scratch\moekoe-7x5-tools\`（`ops.mjs` 公共库 + 每格一个 `eN-*.mjs`）；截图 `C:\Users\USER\.codex\scratch\moekoe-7x5-shots\`；原始数据 `C:\Users\USER\.codex\scratch\moekoe-7x5-dumps\`。

## 1. 基线（18:02 采，本轮所有前后对比都按这条）

- 宿主队列：**332 行 / 21791 B / SHA-256 `CFD41E8109353232EAA97519FBB9770A68E9D22D0BDD9D84E2011DB26640F58D`**（不含尾换行 `BA494812CF4557F2D57B70BE671BF6F6CFEB451840DEA8940E90C5DDDAFE94F2`）。
- `img` 三态：非空 **332** / 空串 **0** / 缺键 **0**（全部 `http://imge.kugou.com/stdmusic/480/…`）。
- 队列条目键集只有 `id, hash, name, img, author, timeLength`（**没有 `source`**）；首条 `{id 1, EE6BB25B70E2324D967D0E25DCFF6400, 有一种爱叫做放手, 阿木, timeLength 261877}`，末条 `{id 332, 2B81268537999C2684BF8457B57696ED, 回家, 王杰}`。
- 插件存储：整库规范哈希 `EC6D6B072F9175321C56C5B913037F0E086069961563142C462ECE96139B7884` / 109585 B；`covers` 334 条；`lists` 规范哈希 `09EA6FF5D9A6FC99E6C9F2B6706A8CBE1438F3CBAE999B6AD349EB658DC8002F`，列表 `[老歌 409, 列表 2 30, 列表 3 16, 列表 4 0, 列表 5 0]`，`current 0`、`browsing 3`。
- 点任何「播放 / 播放全部」之前的只读留档（不算写）：
  - `moekoe-7x5-dumps\queue-before-playall.json`：332 条**全部键**的完整 dump
  - `moekoe-7x5-dumps\musicqueue-storage-before-playall.json`：`localStorage['MusicQueue']` 原文（59693 字符）

## 2. 附：「332 条全部带 480 封面」说明什么（因果，不只是现象）

本轮接手的这台客户端，队列 332 条**每一条** `img` 都是 `http://imge.kugou.com/stdmusic/480/…`，空串 0 条、缺键 0 条。这与 7g/7k 两轮记录的「491 条 `img` 全空串」正好相反。

因果要说清：

- **宿主的整队替换路径会写 `img`**。第 6 节的 E4 抓到宿主换队列的原始过程（332 → 60 → 94），换完的 94 条**每条都带非空 `img`**，说明 `img` 是宿主自己在建队时按 API 返回的 `image` 写进去的，插件不参与。
- **7g/7k 那批「491 条全空串」是我们自己的污染**：那两轮为了还原状态直接调了 `MusicQueue.setQueue` 重建队列，重建时传进去的条目没有 `img`（或传了空串），于是整队被写成 `img: ""`。宿主自己的入口（详情页「播放」、右键加入、下一首）不会产生这种结果。
- 因此「队列 `img` 全空」**不能**当作「宿主不写封面」的证据，只能当作「有代码用不带 `img` 的条目重建过队列」的证据；这也是本轮纪律里「绝不写宿主队列」的直接理由。

## 3. E4 歌单详情页「播放」——队列被整份替换的原始过程（缺陷）

**怎么触发**：首页卡片 → 歌单详情页（`#/PlaylistDetail?global_collection_id=collection_3_370528631_311_0`，页面写「歌曲列表（94）」）→ 点 `button.primary-btn`（文案「播放」，坐标 (451,290)，`elementFromPoint` 命中 `BUTTON`/「播放」）。

**看到什么**（100 ms 一拍、共 372 拍，点击在 t=16833 ms 发出）：

| 时刻 | `host.queue.length` | `localStorage['MusicQueue'].queue.length` | 首条 | 末条 | img 非空 |
| --- | --- | --- | --- | --- | --- |
| t=16755（前拍） | 332 | 332 | 有一种爱叫做放手 / 阿木 | 回家 / 王杰 | 332 |
| **t=16847** | **60** | **60** | 富饶之地 / 华旦 | 九眼抛石绳 | 60 |
| **t=17111** | **94** | **94** | 富饶之地 / 华旦 | 恋人 / 白玉扎西 | 94 |
| 20 s 后（稳定） | 94 | 94 | 同上 | 同上 | 94 |

- 队列指纹：点前 332 行 / 21791 B / `CFD41E81…`；点后 **94 行 / 5866 B / `41090ED8DFCD0270903E4722051FE7DC3DF6867A644AE2E1B12EFB0FEBC3C922`**，`img` 三态 94 / 0 / 0。
- `host.queue.length` 与 `localStorage['MusicQueue'].queue.length` 在**全部 372 拍里都相等**（去重后的长度组合只有 `332/332`、`60/60`、`94/94` 三种），本轮没看到 store 与 localStorage 分叉。
- 宿主是**分批建队**的：先 60 条、再补到 94 条，两批之间 264 ms。

**缺陷（D1）：「宿主队列已整体替换」提示会冻在部分队列上，且永不过期**

- 面板 `aside[data-moekoe-writable].dataset.adopt` 此刻仍是 `{active:true, count:59, key:[…59 条…], counts:[409,30,16,0,0]}`。
- 这 59 条 key 与**当时 332 条队列的前 59 条逐条相等（顺序一致，是严格前缀）**：`prefixMatch=true`、`offerInQueue=59`、队列去重后唯一 key 仍是 332（不是 59），说明 59 不是「去重后的队列」，而是**某一次观测到的部分队列**。
- 该提示从 18:02 一直挂到 18:40，中间队列被换过两次（→60、→94），提示文字始终是「选一个列表，**用这 59 首**整份覆盖它；其余列表不会变」，见截图 `e4c-after-20s.png`（页面「歌曲列表（94）」、播放条在放「没有翻山之前」，右侧浮层仍写 59）。
- 危害：用户照此点「同步到这个列表」，会用一份**早已不存在的 59 首队列**覆盖掉选定列表，且面板显示的仍是「已同步 59 首」。
- 疑似成因：`lists-bundle.js:1262-1267` 只在观测到队列变化时置 `pendingAdopt`，`offerView()`（`lists-bundle.js:1205-1220`）里 `count` 来自 `session.adoptionPlan()` 的一次性计划快照；队列后续增长（60→94、→332）不重算也不撤销，`key` 仍指旧队列，`adoptQueue` 只在用户点确认时才按 `queueKey(entries) !== key` 报「队列已变化：拒绝同步」。也就是说：拒绝保护在确认那一步是对的，但**提示本身不刷新、不消失**。

**同一格的两条旁证**：

- 在「怀旧老歌300首大全｜8090后的青春记忆」（歌曲列表 333 首）页点「播放」两次，队列指纹**逐字节无变化**（`CFD41E81…` 前后相同）。原因是当时队列已经是这张歌单的内容（首条 `EE6BB25B…` 与前 59 条前缀都对得上）：宿主换队后内容等价，指纹不变。**不能**据此认为「点播放不换队」。
- 第一次点的是坐标 (408,271)，`elementFromPoint` 落在 `div.actions` 而不是按钮，属于**坐标过期**（同一路由两次进入，头部折叠状态不同 → 按钮在 (408,271) 或 (451,290)）。结论：点播按钮必须每次现算 `getBoundingClientRect`，不能复用上一轮的坐标。

**判定：缺陷**（断言「宿主队列已整体替换后，面板提示的条数与当前队列一致」不成立）。
**证据**：`moekoe-7x5-dumps\e4c-playlist-play.json`（372 拍原始样本 + transitions）、`moekoe-7x5-shots\e4c-before-click.png`、`e4c-just-after-click.png`、`e4c-after-20s.png`。
**队列处置**：本次替换是**宿主动作，插件未回写**；恢复需用户自行操作（本轮按要求不做任何恢复/回写）。

## 4. E1 搜索结果页右键「添加到播放列表」（缺陷 ×3）

**怎么触发**：顶部搜索框输入「周杰伦」回车 → `#/search?q=%E5%91%A8%E6%9D%B0%E4%BC%A6`（页内分页签 综合/单曲/歌单/专辑/MV/歌手）→ 在单曲结果行上右键。

**页面结构**：结果行是 `li.result-item`，共 **30 行**（文案样例 `发如雪原唱周杰伦4分59秒2005-11-01`、`晴天…4分29秒`、`稻香…3分43秒`）；行内 `IMG + DIV.result-info(P.result-name/P.result-type) + DIV.result-meta`。

### 4.1 缺陷 D2：第一次右键没有插件项（静默跳过）

右键第 2 行（`晴天`，点 (652,456)，`elementFromPoint` 命中 `DIV.result-info`）：

- 宿主菜单正常弹出：3 项 `添加到歌单`（带 `fa-chevron-right`）/`分享`/`添加到下一首`；
- **没有插件项**：DOM 里 `[data-moekoe-online-menu]` / `[data-moekoe-list]` 均 0 个，`aside[data-moekoe-writable].dataset.menu === null`，面板 `output` 为空。
- 800 ms 与 3300 ms 两次采样结论相同（`e1-menu-open.png` 221217 B `0002A3380C583E3BEA11BB0C9FCB12E1FA8BFBE7B17C0EC0BAFE136B237CC07E`；`e1b-search-3300ms.png`）。
- 成因（读装包源码）：`isolated.js:756-774 menuTick()` 只有在 `capability('context')` 返回**带 `hash` 的上下文**时才注入，否则 `return` 静默跳过（注释写明「宁可不出现，也不猜身份」）。本轮第一次右键时该上下文还没被捕获，于是这一项不存在，用户也收不到任何提示。

### 4.2 缺陷 D3：注入项的 hash 是「上一次右键那首」，不是当前行 → 真的会加错歌

- 第 4 节 4.1 之后继续右键，插件项开始出现，但 `dataset.menu.context` 始终是**历史某次右键的歌曲**：
  - 连续右键详情页 5 行（`有一种爱叫做放手/阿木`、`离别的秋天/刘纯`、`一生有你/水木年华`、`我不后悔/林志颖`、`伤心太平洋/任贤齐`），5 次 `context` 全部是 **`周杰伦 - 发如雪`（hash `1F7E7659B9FFF4FB6F71562A61BBC25F`）**；
  - 之前一轮里详情页右键 `有一种爱叫做放手` 时，`context` 是 **`周杰伦 - 晴天`（hash `B3A52A7A958BF0AED0EBFBA2E9A818B7`）**。
- **端到端实证（危害）**：在歌单详情页右键 `一生有你 / 水木年华` → 悬停「添加到播放列表」→ 点子项「列表 4」：
  - `列表 4` 从 **0 → 1** 条，写进去的是 **`周杰伦 - 晴天`（hash `B3A52A7A958BF0AED0EBFBA2E9A818B7`，source `online`）**，不是右键的那首；
  - `lists` 规范哈希 `09EA6FF5D9A6FC99E6C9F2B6706A8CBE1438F3CBAE999B6AD349EB658DC8002F` → `08A77BBFBE0B9560EF036C3B8B0D5365C4082DFC1F37E9C66BFF427378C75AE6`，`[老歌 409, 列表 2 30, 列表 3 16, 列表 4 **1**, 列表 5 0]`；
  - 宿主队列**未变**：`41090ED8…` / 94 行（符合纪律：只写插件存储）。
  - 采样 dump：`moekoe-7x5-dumps\e1e-context-wrongsong.json`；截图 `e1e-hover-list4.png`、`e1e-after-pick.png`、`e1d-context-refresh.png`。
- 疑似成因：上下文由能力层 `context` 动作捕获（装包 `capability-main.js` 的上下文快照），而 `isolated.js:762` 每次菜单出现只读一次该快照；捕获与菜单绘制是两条异步路径，本轮观测到的快照始终落后于当前右键（有的页面落后 1 次、有的落后多次）。实现方需要把「菜单出现时按当前行重新捕获」而不是「读最近一次快照」。
- 判定：**缺陷**。这条比「菜单里少一项」严重得多——用户以为加的是这首歌，实际加的是上一首。

### 4.3 缺陷 D4：靠近视口底部时子菜单溢出，末几项点不到

让第 6 行（`别怕我伤心`）贴到视口底部再右键：

- 宿主菜单 `(536,706,166×198)`，`bottom = 904 < 912`（宿主自己不翻转）；
- 插件项在 `(537,864,164×39)`；悬停后子菜单 `display:block`，矩形 `(701,864,180×198)`，**bottom = 1062，超出视口 150 px**；
- 最后一项 `列表 5` 在 `(702,1022,178×39)`，`inViewport=false`，`document.elementFromPoint(791,1041)` 返回 **null**——这一项既不可见也点不到（前 4 项还能点）。
- 截图 `e1-overflow-bottom.png` 280536 B `69E83643EF8B321CAF5CDBE12D8FA554B5FD56667B41E78A642FCBD628A8A0BE`。
- 判定：**缺陷**（子菜单没有向上翻转/滚动）。

### 4.4 同格通过项

- 注入项的**结构**符合规格：`li[data-moekoe-online-menu]` 内含 `span`/文字 `添加到播放列表` + `ul.submenu`（默认 `display:none`，`mouseenter` 才 `block`），5 个子项 `li[data-moekoe-list]` 的 `index` 依次 0–4、文案与面板列表名一致；
- 点击子项**确实写进插件列表**（虽然写的是错的那首，见 4.2），面板 `output` 无报错，宿主队列零写入；
- 菜单消失后 `dataset.menu` 回到 `active:false`。

## 5. E3 专辑详情页：右键 + 「播放」整体替换（缺陷 1 条，其余通过）

**怎么触发**：搜索「周杰伦」→ 点 `.album-card`「魔杰座 周杰伦 2008-10-15 11首」→ 专辑详情 `#/PlaylistDetail?albumid=960399`（页面「11 首」，虚拟滚动只渲染 8 行 `div.li`）→ 在行上右键、再点头部「播放」。

**右键**：右键第 1 行 `龙战骑士` → 宿主菜单 4 项 + 插件项都在，`dataset.menu.context` 却是 **`张信哲 - 别怕我伤心`（hash `5D7FA37085E5F600FB8E6FAE64502831`）**——与 E1 的 D3 同一缺陷，在专辑页同样出现（右键的是 `龙战骑士`，菜单要加的却是另一首）。截图 `e3-album-detail.png`（219435 B `65BF18A7…`）、`e3-album-menu.png`。

**「播放」整体替换**（1 个采样器 100 ms 一拍，共 102 拍）：

| 时刻 | `localStorage['MusicQueue'].queue.length` | 首条 | 末条 | 面板 adopt |
| --- | --- | --- | --- | --- |
| t=108（点前） | 94 | — | — | 无（`active:false`） |
| **t=405** | **11** | — | — | 尚未出现 |
| **t=513** | 11 | — | — | **`{active:true, count:11}`** |

- 面板浮层文案（原始）：`宿主队列已整体替换` / `选一个列表，用这 11 首整份覆盖它；其余列表不会变` / `老歌 (409) 列表 2 (30) 列表 3 (16) 列表 4 (1) 列表 5 (0)` / `同步到这个列表` `取消`。**这一格的 adopt 数字（11）与真实队列（11）一致**，符合「宿主整体替换 → 提示条数 = 队列条数」。
- 队列指纹：`5C23DDBF…` 前为 94 行 / `41090ED8…`；点后 **11 行 / 657 B / `5C23DDBF207CD18AA0EE8A47BC502BE5FF894068FB0AF0C09FE9EBEBFA365F5BA4`**，`img` 三态 11 / 0 / 0（每条都有 480 封面）。
- 插件存储 `lists` 未变（`08A77BBF…`，`[409, 30, 16, 1, 0]`）——**宿主换队列不会触发面板写列表**。
- 观测限制：本格采样器写在页面里、只能读到 `localStorage['MusicQueue']` 镜像，读不到 `MusicQueue` store 本体（`window.PlayerControl` 在该页不可达，`hostLen` 恒 null）；队列长度用点前/点后 `queueFingerprint` 快照补齐（94 → 11）。
- 截图：`e3-after-playall-1s.png` 308695 B `C8BC417B…`、`e3-after-playall-9s.png` 308988 B `CE18E5D8…`。
- **判定：通过**（识别数量正确）；右键那条记入缺陷 D3。

## 6. E2 排行榜：右键（宿主没有入口）+ 榜单「播放」（通过）

**怎么触发**：`#/discover` → 点「音乐榜单」→ `#/discover?view=ranking`。页面结构：55 个 `.rank-chip`（TOP500/内地榜/飙升榜…）+ 4 张 `.ranking-item` 榜单卡，每卡 30 首 `.song-info` 行，卡头有 `.rank-play-btn`（`i.fas.fa-play`）。

**右键**：在「80后热歌榜」第 2 首 `她 / 刘宇宁`（点 (1081,456)，`elementFromPoint` 命中 `DIV.song-author`）上右键：

- **宿主没有弹出任何右键菜单**（`document.querySelector('.context-menu')` 为 null，`menuProbe.items` 为空数组），因此插件项无从出现；
- 面板 `dataset.menu` 仍是**上一页留下的旧状态**（`active:true`、`context` 为 `张信哲 - 别怕我伤心`），没有随「没有菜单」复位。
- 判定：**不适用（宿主未提供右键入口）** —— 排行榜歌曲行没有宿主菜单，本格的右键子项无法观测；面板状态残留记入缺陷 D5（菜单未开时 `dataset.menu` 仍报 `active:true`，属状态陈旧，不影响列表数据，但会误导脚本与后续自动化）。
- 截图 `e2-chart-menu-row.png` 463937 B `81C2CB0F…`（可见：右键后没有任何菜单，右侧面板挂着 11 首的 adopt 浮层）。

**榜单「播放」**：点「80后热歌榜」卡头的 ▶（点 (1308,398)，命中 `I.fas.fa-play`）：

| 时刻 | 队列长度 | 首条 | 末条 | 面板 adopt |
| --- | --- | --- | --- | --- |
| t=102 | 11 | 龙战骑士 | 稻香 | `active:false` |
| **t=402** | **30** | 归期雨抄 (Live) | 你走 | **`{active:true, count:30}`** |

- 队列指纹：11 行 / `5C23DDBF…` → **30 行 / 1971 B / `D8C3B56F10C2753ACC87BCDAFB18CED75E71443DD883F10A230A05D122A15B2F`**，`img` 三态 30 / 0 / 0。
- 插件 `lists` 未变（`[409, 30, 16, 1, 0]`）。
- 判定：**通过**（榜单播放入口会整体替换队列，面板识别 30 首与真实队列一致）。
- 截图 `e2-chart-play-1s.png` 439413 B `3C1AC52D…`、`e2-chart-play-8s.png` 439812 B `4F0B32C4…`；dump `e2-chart-play.json`。

## 7. E5 批量操作与「选列表」浮层（通过，附范围说明）

**怎么触发**：歌单/专辑详情页 `歌曲列表（11）` 右侧 `批量操作`（`button.batch-action-btn`，点 (995,358)）→ 勾选行 → 观察面板。

**看到什么**：

- 进入批量模式后每行出现 `input[type=checkbox]`（本页共 13 个：1 个批量开关 + 12 个行框），`button.batch-action-btn` 变 `active` 并在按钮内显示选中数徽标（勾选后 `10`）；
- **插件没有任何批量入口**：装包 `isolated.js`/`lists-bundle.js`/`capability-main.js` 对 `batch|批量|multi|多选` 的匹配数均为 0（`worker.js` 的两处命中只是存储键里的 `multi-playlist` 字样），与 `docs/adr/0004-online-only-add-menu.md`「仅在线歌曲右键添加」的范围一致；
- **「选列表」浮层只有一份**：`aside[data-moekoe-writable] .moekoe-panel__adopt` 节点数 = **1**、`.moekoe-panel__adopt-rows` = **1**，`dataset.adopt = {active:true, count:30}` 与当时的真实队列 **30 行**一致（`D8C3B56F…`）；
- 全程 `lists` 规范哈希未变（`08A77BBF…`，`[409, 30, 16, 1, 0]`），队列未变（30 行 / `D8C3B56F…`）。

**判定**：**通过**（浮层唯一、数字与队列一致；插件不介入宿主批量操作属既定范围，不算缺陷）。
截图：`e5-batch-mode.png` 266738 B `877FDA44…`、`e5-batch-2selected.png` 342175 B `2C1E0247…`、`e5-adopt-unique.png` 330119 B `D7A4E1FC…`。

## 8. E14 桌面歌词窗口：出现第二个面板（缺陷，"必须没有第二个面板"未达成）

**怎么触发**：播放条右侧「词」（`title="桌面歌词"`，点 (840,872)）→ 宿主新开 `#/lyrics` 载荷窗口（CDP target `9FBBAA35…`，`file:///E:/…/dist/index.html#/lyrics`，`1536×912`、`body` 背景 `rgba(0,0,0,0)` 透明）。

**看到什么**（同一个 target 里 `Runtime.evaluate`，0 s 与 4 s 两次采样一致）：

- `document.querySelectorAll('aside[data-moekoe-writable]').length = 1`、`.moekoe-panel` = **1** —— **歌词窗口里出现了第二个面板实例**（`#35` 的目标是「必须没有第二个面板」，当前装包未包含该修复）；
- `dataset.ready = {ok:false, kind:null, error:"bridge timeout"}`，`dataset` 多出 `failed` 键，`dataset.view` 为 null，行数 **0**；
- 面板 `output` 文本：**`列表读取失败：与页面通信超时，请刷新页面后重试`**；
- 面板按钮里还留着 `同步到这个列表` / `取消`（adopt 浮层的按钮），面板矩形 `(1156,649,360×168)` 贴在右下角；
- 主窗口面板不受影响（同一时刻主页面 `aside` 仍是 1 个、`output` 空）。

**判定**：**缺陷**（歌词窗口第二个面板 + 能力桥超时；用户关掉歌词窗口前会一直看到一条红色失败文案）。截图 `e14-lyrics-window.png` 56646 B `AB52E9487DC840BD057FB6906D1742C24579E63D8B8FD01516EE539BD4E6708E`（可清楚看到歌词窗口右下的失败面板）。
**未验证（观测手段限制）**：点第二次「词」后 CDP `/json/list` 仍是 2 个 page target、歌词 target `visibilityState` 仍为 `visible`，所以「关闭歌词窗口后第二个面板是否消失」本轮没测到（宿主疑似把窗口隐藏而非销毁，需要窗口级 `visible:false` 或桌面 UIA 才能判断）。

## 9. E10 本地歌 / 云盘歌（无法观测：本客户端没有这两类来源的数据与入口）

**怎么触发**：`#/library`（导航栏「音乐库」）。

**看到什么**：

- 页面自上而下只有：账号卡（约定 / Lv.7 / 603 小时 49 分钟听歌时长 / 关注 1 / 粉丝 0 / 好友 0）、「我喜欢听」16 张歌曲卡（雨痕/魏晨、四点的海棠花未眠/渡、secret base ~君がくれたもの~、爱丫爱丫/BY2、万物不如你/张杰…）、以及 5 个入口按钮 `我创建的歌单 / 我收藏的歌单 / 我收藏的专辑 / 我关注的歌手 / 我关注的好友`；
- 全页 `div.li`（歌曲行）计数 **0**，没有「本地音乐」「云盘」区块或标签；
- 本轮采到的宿主队列里 `source` 字段全部为 `undefined`（491 条那次逐条统计），没有 `local`/`cloud` 样本可点。

**判定**：**无法观测**。本机未配置本地音乐目录、也没有云盘歌曲，因此「本地/云盘歌该不该出『添加到播放列表』」与「不该取封面」这两条都**没有可执行的触发路径**，本轮不给通过也不给缺陷。截图 `e10-library.png` 348332 B `6BDBB36813FF147B9EB2FB9053FB86AA2632FC25E5F1FCE67AD1DF4A2F3AC07C`。
**旁证（源码层，非运行证据）**：装包 `capability-main.js` 的 `coverFor` 只在来源为在线时取图（#27 的 `4e71b77 fix(7s): 本地与云盘歌不再拿去取封面`），右键菜单注入点要求 `context` 带 `hash`（`isolated.js:756-774`），但**没有运行证据**说明本地/云盘歌到底会不会出现该菜单项。

## 10. 本轮新踩到的坑（追加到 7k 的十二条之后）

13. **多 page target 时必须按 target id 显式 attach**：点「桌面歌词」后 `/json/list` 出现第二个 page target，`p-lib.mjs` 的 `contexts()` 靠 `auxData.frameId === s.target.id` 选主页面，`open()` 一旦挂到歌词窗口，后续 `location.hash` 写入、DOM 断言、截图**全部落在歌词窗口上**（本轮就这样把 `#/library` 写进了歌词窗口，还误判成「主窗口没有 header」）。判别办法：先按 `hasHeader/hasPlayerBar` 或 `dataset.ready.ok` 确认是哪个窗口，再 attach。
14. **打开桌面歌词会让主窗口一起进 `#/lyrics`**：两个 page target 一度**同时**渲染歌词页、都没有 `.app-header`；关掉歌词窗口后主窗口才回到原路由。想确认「第二个面板」必须读**歌词窗口那个 target**，不能读主窗口。
15. **`process.exit(0)` 会吞掉 stdout**：管道下用 `process.exit(0)` 收尾时本轮两次出现「no tool output」；改成自然结束或用 `process.exitCode`。
16. **`pressEsc` 在子菜单 hover 时必超时**：`Input.dispatchKeyEvent` 抛 `Error: timeout`；先 `Input.dispatchMouseEvent{mouseMoved,20,20}` 把指针移开再发 Escape。
17. **`jsonEval` 的返回值已经是对象**：再 `JSON.parse` 会抛 `SyntaxError: "[object Object]" is not valid JSON`；页内注入脚本必须自己 `JSON.stringify(...)` 后返回。
18. **批量模式下点行左侧空白会变成「全选」**：判断是否已在批量模式要用 `.batch-action-btn` 的 `active` 类，不要看点中行数。
19. **同一路由两次进入，按钮坐标会变**：专辑/歌单详情页的「播放」按钮本轮实测在 `(451,290)`、`(439,268)`、`(408,271)` 三个位置都出现过；点击前必须现算 `getBoundingClientRect()` 并 `elementFromPoint` 校验命中元素。
20. **插件目录可能被外部删除**：20:00:51 `extensions` 目录被改，`extensions\moekoe-multi-playlist\` 整个消失，20:02 客户端重启后日志只有第三方插件的「成功加载插件」行。**排查任何「插件不生效」前，先核对 `extensions\moekoe-multi-playlist\` 是否存在、六文件 SHA 是否仍等于 `29790c38…` 那个包**。

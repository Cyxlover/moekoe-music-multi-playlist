# 7x 批（#32 + #34 + #35 + #41 包）真机复验记录

本文件记录在**真实 MoeKoe Music 1.7.2 客户端**上，对 `#37` 第一阶段缺陷所对应修复的复验结果。
每格单独一节、单独一笔提交；判据来自 `docs/validation/ticket-7x5-real-matrix.md` 第 7 节（A–D 判据表）。

## §0 前置

### 被测包

- 文件：`C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`
- 字节：**91552**
- SHA-256：`FF5B13F470C9AC17E5E860C6E8038D8F4D50B217C6B926CDA18CC2C481F21946`
- 声明的修复范围：`#32`（封面指纹缓存）、`#34`（贴底行子菜单上移）、`#35`（歌词窗口守卫）、`#41`（右键身份）

装到 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\` 的六个文件，逐文件与 ZIP 内条目相等（覆盖后 `Compare-Object` 全部一致）：

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `capability-main.js` | 47676 | `EAFF9DC9EB54ED9FC6283721647AC45EF6F7B3BF8B6D3F2C1D8B65831178D14D` |
| `isolated.js` | 60699 | `A43942338EC0802DC1D7764F3846753D23ECC0DCE623F25190F1AA4F59FA8EFB` |
| `lists-bundle.js` | 94129 | `477CD0964A8978162817B164056338145729925C35207F93B1DAFBC12C7A5D52` |
| `manifest.json` | 783 | `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766` |
| `panel.css` | 12037 | `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB` |
| `worker.js` | 38033 | `3213B3AA68EB89B7DEDC9F55406D6F432851F197A28CE4978BF71B662B42ABC7` |

### 客户端

- 启动方式：`E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe --remote-debugging-port=9333`
- 主进程 pid **55984**（另有 gpu 74936 / network 71088 / renderer 22420 / audio 71176，共 6 个进程）
- `main.log` 02:55:17：`插件 IPC 处理程序已注册` + `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`
- CDP page target：`6DDFB8D2A55268F2FC33DD46C5FBDD8`（`#/`）
- CDP service_worker target：`5595400C6D8BA7CB9CD9D7CE8BDB8544`（`chrome-extension://doiejbiaefndbbonfdbfgiefgalocnhk/worker.js`）

### 环境中存在、但**不是本任务安装**的第三方插件（全程只读、未改动一字）

- `MoeKoe-Music-Total-Play-Time-2e41d8cab09385b2e8650d012935938a86f097f1`（`donpolckidgcgofhpjbponocihjbiioa`）
- `moekoe-smart-artist-search-7d4b12d5044b302d644eb256c9b895ceef2b7574`（`nkjidiikmfehomdhghlolfhcaocedcig`）

### 基线（本轮动手前，只读）

dump：`C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\c-baseline.json`（1209 B，SHA-256 `31C24D1FCE5E20A319817DB813122C55FD6CDE2153846F6841AC9F1C95E0F3BA`）

- 宿主队列：**31 条 / 2030 B / `276D8D678A5A0FC11DC48484EC04F53965097181645C7CEF8F665111A378928C`**
  （dump 行格式 `${i}\t${hash}\t${id}\t${String(source)}\t${name}`，`source` 为 `undefined` 时写成字符串 `undefined`）
- 宿主队列与 `localStorage['MusicQueue']` 镜像都是 31 条；`img` 三态：empty 0 / missing 0 / **http 31**
- 当前曲：`秋天不回来 / 王强`，hash `C14959555A838D7597507AEFDC7D462F`，id 32，`playing=false`，`player_progress="148.137735"`
- 插件存储：只有两个键 `moekoe-multi-playlist:lists`、`moekoe-multi-playlist:covers`
  - `lists` 规范 JSON：SHA-256 **`C11144192FB01000E64CE26C03C58F740BBE31F9F1173BA5F836090E9D7750BF`** / **58406 B**（键按字典序、数组保持原序、UTF-8）
  - `covers`：**335** 条
- 面板：`aside[data-moekoe-writable]` 存在，`dataset` 键 `moekoeWritable, collapsed, adopt, ready`；列表计数 `[老歌 409, 列表 2 30, 列表 3 16, 列表 4 1, 列表 5 1]`

## §C 歌词窗口不出现第二个面板（#35）——【真】通过

票：#35。判据：对每个 page target 数 `aside[data-moekoe-writable]`，歌词窗口那个 target 必须是 **0**，主窗口必须是 **1**。

### 怎么触发

宿主 `config.json` 里 `desktopLyrics: "off"`，所以必须手动点播放条右侧的「词」按钮
（`.extra-btn[title="桌面歌词"]`，rect `[824,856,32,32]`，中心 `(840,872)`），用 CDP `Input.dispatchMouseEvent` 受信点击。

### 看到什么

| 时刻 | page target | `aside` | `.moekoe-panel` | 行数 | `<img>` | `[data-moekoe*]`/`.moekoe*` 标记数 | `document.body.children` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 打开前 | 1 个：`6DDFB8D2…` `#/` | 1 | 1 | 1 | 0 | 18 | `["DIV#app","SCRIPT","DIV","ASIDE"]` |
| 点「词」后 | 2 个：`EBC4025D…` `#/lyrics` + `6DDFB8D2…` `#/` | 歌词窗口 **0**，主窗口 **1** | 歌词 0 / 主 1 | 歌词 0 / 主 1 | 歌词 0 | 歌词 **0** / 主 18 | 歌词窗口 `["DIV#app","SCRIPT"]` |
| 关闭歌词后 | 1 个：`6DDFB8D2…` `#/` | 1 | 1 | 1 | — | 18 | — |

- 歌词窗口 `#/lyrics` 在 **0 s 与 4 s 两次采样**结果完全一致：`aside=0 / panel=0 / rows=0 / imgs=0`，DOM 里没有任何 `data-moekoe-writable` / `data-moekoe-online-menu` / `data-moekoe-list` / `[class*=moekoe]` 节点，`<body>` 只有 `DIV#app` 与 `SCRIPT` 两个子元素。
- 歌闭歌词窗口后 page target 回到 1 个，主窗口 `aside` 仍为 1、`.moekoe-panel` 仍为 1。

### 副作用核对（操作前后逐字节比）

- 宿主队列：31 条 / 2030 B / `276D8D678A5A0FC11DC48484EC04F53965097181645C7CEF8F665111A378928C` —— **与基线完全相同**（未写入）
- 插件 `lists` 规范 SHA-256：`C11144192FB01000E64CE26C03C58F740BBE31F9F1173BA5F836090E9D7750BF` —— **未变**
- 插件 `covers`：335 条 —— **未变**（开关歌词窗口不触发取图）

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（基线） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\c-baseline.json` | 1209 | `31C24D1FCE5E20A319817DB813122C55FD6CDE2153846F6841AC9F1C95E0F3BA` |
| dump（全过程） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\c-lyrics.json` | 7304 | `4B9A147404180A05A13D9559DDE422EDA02577D39D05EE4E2CC7EA1BE7BE23FF` |
| 截图（歌词窗口） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\c-lyrics.png` | 19928 | `7E6745B6FEB85518D32A35705CDDFEBF51CE5E3D0CB45C060DEE9D9432A32F4B` |
| 截图（主窗口，歌词开着时） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\c-main.png` | 614770 | `82ABE7525435D3E12C2F7720174A7A442CB7C6031F7137B28EB0FF3564DE0E34` |
| 截图（关掉歌词后的主窗口） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\c-main-after-close.png` | 640605 | `8190EC6A843E3B986E31B2E94417468EB7D61D410FD73F8C69CBDC1BE1087718` |

歌词窗口截图 `c-lyrics.png` 只有白底与「MoeKoe Music - 听你想听」字样，右下角没有面板；主窗口截图右下角面板正常显示五个列表。

### 判定

**【真】通过**。歌词窗口那个 page target 里 `aside[data-moekoe-writable]` 计数为 **0**（0 s 与 4 s 两次），主窗口同时为 **1**，关闭后仍为 1，队列/`lists`/`covers` 三项零变化。

### 本格未覆盖

- 本轮**没有**检查歌词窗口里扩展的隔离脚本是否注入（`chrome-extension://…` context 是否存在）。判据只要求「面板数量为 0」，而「面板 0」既可能来自守卫提前返回，也可能来自其它原因；若需要区分，须另做一次隔离上下文探测。
- 主窗口面板当时只渲染 **1 行**歌曲（浏览列表本身只有 1 首），所以「主窗口面板行数」不能作为「面板功能完整」的证据，只能证明面板节点存在。

## §1 未测

| 格 | 对应票 | 状态 |
| --- | --- | --- |
| A：宿主切歌后插件面板跟随（≤2 s 出现新曲行，hash 与 `current_song` 一致，`lists`/队列不变） | #33 | 已做，**通过**（三条路径里两条有效；另一条观测无效）+ 零写入**不成立**（见下节「A 格」） |
| B：贴底行右键、子菜单上移、末项可见可点（submenuRect + 5 个 `li` rect + 逐项 `elementFromPoint` + 实点末项） | #34 | 已做，**缺陷**（见下节「B 格」） |
| D：右键身份（首次右键重试后出现插件项、连续右键换行 hash 对、连续三首分别点进三个不同列表核对写入） | #41 | 已做，**部分通过**（连续 5 行 hash 互不相同、换行跟得上、零写入；但 context 取不到时残留上一行、部分行始终不注入、首次右键 304 ms 延迟）+ 写入核验（判据 4）**未跑**（见下节「D 格」） |

## B 格（#34 子菜单贴底上移）：缺陷——插件项自己先落到视口外

票：#34。判据（`ticket-7x5-real-matrix.md` 第 7 节）：`submenuRect.bottom <= innerHeight`，且子菜单**每一项** `elementFromPoint` 都命中自己，且实点末项真的落地。

### 环境

- 页面：`#/PlaylistDetail?global_collection_id=collection_3_370528631_311_0`（**雪藏秘境：藏歌之声**，94 首，虚拟滚动 `vue-recycle-scroller`）
- `scrollTop = 3036 / max 4336`（已滚到底部附近），`innerHeight = 912`，`devicePixelRatio = 1.25`
- 客户端：pid 55984，91552 包（同 §0）

### 触发

虚拟列表的 `.vue-recycle-scroller__item-view` 的 rect **不可靠**（未渲染的行会给出 `top: -2258` 这类负值），因此改用 `document.elementFromPoint` 从 `y = 825` 向下扫描到 `y = 200`（步长 5，`x = 300`），向上找 `.track-title-container`，取 `width > 200 && height >= 20 && rect.bottom < 830`（830 = 播放条上沿）的行里**最靠下**的一个。

- 选中的行：**英雄回来的岁月**，`track-title-container` rect `[805, 828]`（`left 238`、`width 483`）
- 右键点：`(298, 817)`

### 看到什么

1. **第一次右键**：宿主菜单出现，`menuRect = [746, 904]`（高 158），`hostItems = ["添加到歌单", "播放MV", "分享", "添加到下一首"]`，**没有插件项**（`hasPlugin = false`）。
2. 左键点空白关掉菜单、再右键一次（重试）：这次插件项出现，但 `menuRect = [746, 943]`（高 **198**，被追加的插件项把菜单撑高、底部直接超出视口），插件项 rect = **`[903, 942]`**（`left 299`、`width 164`、`height 39`），中心点 `py = 922`。
3. `py = 922 > innerHeight = 912` → 中心点根本不在视口内，`elementFromPoint` 取不到该 `li` ⇒ **hover 落不到插件项上 ⇒ `mouseenter` 不派发 ⇒ 子菜单一直 `display: none`**。
4. 子菜单实测：`submenuRect = { top: 0, bottom: 0, height: 0, left: 0, width: 0 }`，`computedStyle.display = "none"`、`inlineTop = ""`（上移逻辑一次都没跑过）。
5. 子菜单 5 个 `li[data-moekoe-list]`（老歌 / 列表 2 / 列表 3 / 列表 4 / 列表 5）的 rect 全是 `0, 0, 0, 0`，逐项 `elementFromPoint(中心)` 全部命中 **`HEADER.app-header`**，`li.contains(hit) === false`：**5 项全部没命中自己**（5 / 5）。

### 后果链（本次实测的完整因果）

插件项中心落在视口外 → `elementFromPoint` 取不到该 `li` → 鼠标无法 hover 到它 → `mouseenter` 不派发 → 子菜单保持 `display: none` → 5 个子项 rect 全 0、全部不可点。

即：`#34` 的子菜单上移只作用于**子菜单自身**，没有作用于**宿主菜单本体与插件项**；当插件项自身先落到视口底外（本例 `903..942`）时，上移方案完全没有机会执行。

### 判定与去向

- **本格判定：【缺陷】**。已开票 **#44（7x7）贴底右键时插件项本身落到视口外，子菜单随之不可达**，修复不在本票范围。
- **① 本格没有拿到「子菜单上移生效」的正面证据**：这次探测里子菜单从未展开，`inlineTop` 为空，所以 `#34` 的真机结论在这里只能是「**未验到**」，不能写成「通过」。
- **② 顺带复现了「首次右键无插件项」**：`hasPlugin = false`（宿主 4 项、无 `li[data-moekoe-online-menu]`），左键关菜单后重试才出现——供 `#41` 的 D 格参考。

### 观测限制

- 本格的几何数据来自**一次失败的探测**（子菜单从未展开），所以 `submenuRect` 全 0，不能用来评价上移逻辑本身的对错。
- `b-submenu.json` 里保留了一条更早的失败记录 `error: "no visible items after scroll"`（当时按 `item-view` rect 找行，虚拟列表未渲染给不出可见行），见该文件 `history` 字段。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\b-submenu.json` | 8349 | `80598B46282465F0AEC6AA5870B52F87BD9CF7E8B44BBAA39D27CE8692D3458A` |

本格**没有截图**（按指令只做几何探测）；`b-submenu.json` 内含扫描命中列表（前 12 条）、两次右键的 `menuRect`、`hostItems`、`pluginRect`、`pluginProbe`、`submenuRect`、`submenuStyle`、5 个子项的逐项 rect 与命中结果。

## A 格（#33 面板跟随宿主换歌）：通过（两条有效路径），但「零写入」不成立

票：#33。判据（`ticket-7x5-real-matrix.md` 第 7 节）：三种宿主切歌路径①播放条「下一首」按钮②宿主队列里点另一首③原生媒体快捷键各一次；每次切完 ≤2 s 内面板「正在播放」行出现新曲、身份与宿主 `current_song` 一致；每次前后 `lists` 规范哈希与队列指纹（行数/字节/SHA-256/`img` 三态）不变。

### 环境（本格单独一次客户端会话）

- 客户端：pid **69908**（另有 gpu 65724 / network 41340 / renderer 75272、73620 / audio 72284），启动参数含 `--remote-debugging-port=9333`
- `main.log` 05:01:52：`插件 IPC 处理程序已注册` + `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`
- CDP page target：**`4875A937F23813EE8C77445DDFABFD95`**（`#/`）；service_worker `1A03F38926E35A48D5709B29EB51263E`
- 六文件与 §0 的 91552 包逐一相等（47676 / 60699 / 94129 / 783 / 12037 / 38033）
- 队列基线：**31 条 / 2030 B / `276D8D678A5A0FC11DC48484EC04F53965097181645C7CEF8F665111A378928C`**，`img` 三态 0/0/31
- 插件存储基线：`lists` 规范 SHA-256 **`C11144192FB01000E64CE26C03C58F740BBE31F9F1173BA5F836090E9D7750BF`** / **58406 B**；`covers` **335** 条
- 面板浏览列表：**列表 2**（30 首，`browsing = 1`）
- 宿主队列与 5 个插件列表的**唯一交集**：列表 2 的「红昭愿」`776C90F8C9049F18B3C6F1F102B4C6AB`（id 31，队列索引 15）

### 起点：让面板「正在播放」行先出现

面板行按钮（`aside .moekoe-panel__songs > div button`，文本 `• 红昭愿`，rect `[1170,568,291×26]`，`elementFromPoint` 命中按钮自身）受信点击后：

- 宿主 `current_song` → `红昭愿` / `776C90F8…`，`playing = true`，`progress` 0 → 4.76 递增
- 面板「正在播放」行出现：`• 红昭愿（正在播放） 正在播放`，`dataset.view.currentSong = 红昭愿`
- **队列指纹前后完全不变**（31 / 2030 / `276D8D67…`）——「红昭愿」本来就在队列里（id 31），宿主是跳播已有条目，不新增

### 路径①：宿主播放条「下一首」按钮 —— **通过**

按钮按 `title` 取：`下一首` @ `(803,872)`、`上一首` @ `(719,872)`（不按坐标推算）。

| 动作 | 切之前 `current_song` | 切之后 `current_song` | 面板跟随 | 面板「正在播放」行 | 队列指纹 |
| --- | --- | --- | --- | --- | --- |
| 点「下一首」 | `红昭愿` `776C90F8…` | `雪落成泪` `3C28787AC7D1869804801425763C14A3` | 面板 `view.currentSong` 在 t≈77070 ms 变 `雪落成泪`，宿主 `current_song` 在 t≈77714 ms 变（面板**早 ≈0.6 s**） | 无（`雪落成泪` 不在被浏览的列表 2 里） | 前后均 31 / 2030 / `276D8D67…` |
| 点「上一首」 | `雪落成泪` `3C28787A…` | `洛神` `C7F29D050D8C8161FD26E27BC494FD8A` | 面板在 t≈86260 ms 变 `洛神`，宿主在 t≈87343 ms 变（面板早 ≈1.1 s） | 无（`洛神` 不在列表 2 里） | 前后均 31 / 2030 / `276D8D67…` |

- 判据满足：两次都在 **≤1.2 s** 内跟上，且最终身份一致（`view.currentSong` 名称/哈希 == 宿主 `current_song`）。
- 值得注意：面板**比宿主 `localStorage['current_song']` 镜像更早**变（0.6 s / 1.1 s），说明它跟的是 Pinia 里的当前曲 offer，不是轮询 `localStorage`。
- 采样间隔 200 ms，两段各 18 拍（dump `a12-path1.json`）。

### 路径②：宿主队列里点另一首 —— **未通过（观测无效，点击穿透到了插件面板）**

- 宿主队列弹窗：点播放条 `[title="播放列表"]` 打开 `.queue-popup`（CSS `x 1196..1516`、`y 394..812`），行结构 `LI.queue-item > .queue-song-info > .queue-song-title`
- 目标行「她」：`.queue-song-info` rect `[1206,502,250×44]`，中心 `(1331,524)`，`inPopup = true`
- `elementFromPoint(1331,524)` 返回 **`BUTTON`（`className` 为空）**，且 `hitInItem = false`（命中元素不在该队列行内）——当时已判定「不是行内元素」，但点击仍发出去了
- 点击结果：宿主播放的是 **「等一分钟」`52ED380B09C692BDF4CE65FD56D918F3`**——一首**在插件「列表 2」里、但当时不在宿主队列里**的歌；队列由 31 条变 **32 条 / 2092 B / `BD5627C0E49C6F4E3CAF495242C1C0E9105039237EAE501F22AB47C6511F2BAB`**
- 事后对截图 `a-path2-queue.png` 复核：画面右侧只有**插件面板**（列表 2 的 30 行，其中 `• 等一分钟（正在播放）` 高亮），**宿主队列弹窗已经不在**
- 归因：插件面板是 `position: fixed` 覆盖层（行按钮 rect 起点 `x ≈ 1170`），与宿主队列弹窗（`x 1196..1516`）在 `(1331,524)` **重叠**，点击落到了**面板行按钮**上 → 这一拍实际执行的是「插件面板点播」，不是「宿主队列点播」
- 因此：**本路径不能作为 #33 的证据**，判「未通过（观测无效）」。重做要点：先把面板收起（或点弹窗左侧不被面板覆盖的 `x`），并确认 `elementFromPoint` 命中的元素 `closest('.queue-item')` 非空再点。
- 附带产物（真实发生、已记录）：插件面板点播一首**当时不在队列**的歌时，宿主动在队列**索引 3**（第 4 位）插入该曲，`id = 32`（新 id）→ 队列 32 / 2092 / `BD5627C0…`

### 路径③：原生媒体快捷键 —— **通过**

- 按键：宿主 `config.json` 的 `shortcuts.nextTrack = Alt+Ctrl+Right`，用 CDP `Input.dispatchKeyEvent` 发 `ArrowRight`（`modifiers = 3` = Alt+Ctrl，`windowsVirtualKeyCode 39`）
- 切之前：`等一分钟` `52ED380B…`；切之后：**`珍惜对你例外的人` `B70750CA…`**
- 面板跟随：**同一采样点**（t≈59013 ms，间隔 200 ms）`dataset.view.currentSong` 与宿主 `current_song` 同时变成 `珍惜对你例外的人`
- 面板「正在播放」行：**无**。已核对原因（不是跟随失败）：该曲在 5 个插件列表里**都不存在**（`contains` 实测为空），而这一行只在「当前浏览列表包含当前曲」时才渲染。反证：路径②那首 `等一分钟` 同时在「老歌」和「列表 2」里，所以当时有 `• 等一分钟（正在播放）` 行
- 队列指纹：前后均 32 / 2092 / `BD5627C0…`（`img` 三态 0/0/32）

### 队列 +1 的归因（查证过程与结论）

查证（05:3x，只读）：

1. 全量读队列 32 行：**第 4 位（索引 3）是 `等一分钟` `52ED380B…`、`id = 32`**；其余 31 行 id 依次 1..31（含 `红昭愿` id 31 在索引 15），**没有重复 id**
2. 插件存储 `lists.accounts.[REDACTED_ACCOUNT_ID].records` 现值：`[拯救/8A926A2A…, 等一分钟/52ED380B…, 向日葵的微笑/1033C3B1…, null, null]`（`records[1]` 是列表 2 的槽位）

结论：**这 +1 是宿主插入的**（新 `id = 32`、插在索引 3、我们全程没有 `setQueue` / `splice` / `replace` / 直写 `localStorage['MusicQueue']`），**触发源是插件的点播请求**（`addSongToQueue` 一首当时不在队列里的歌）。旁证：同一路径点播 `红昭愿` 时它**已在**队列并持有 id 31，宿主直接跳播，队列指纹一字未变。
→ 归因：**宿主行为，触发源是插件点播**；不是「面板跟随」逻辑，也不是我们直写队列。**不是「无法排除」**。

### `lists` 规范哈希变了（必须说清，别当成通过）

- 05:05 基线 `C1114419…` / 58406 B → 05:30 现值 **`C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB` / 58406 B**（**字节数不变**）
- 逐项核对内容：5 个列表的成员数**完全没变** `[老歌 409, 列表 2 30, 列表 3 16, 列表 4 1, 列表 5 1]`（与基线一致）；变的只有 `records[1]`：`星月神话` → `等一分钟`
- `records` 是插件「每个列表上次播放到哪」的记录，由**面板点播路径**写入；A 格期间走插件点播的只有两次面板点击（`红昭愿`、`等一分钟`），宿主的①③两条切换本身没触发任何写入（两张表里队列指纹前后逐字节相同）
- 结论：**「全程零写入」不成立**——写入来自插件的「面板点播」路径（播放记录 + 宿主队列插入），与「面板跟随宿主换歌」这条逻辑无关
- **观测限制**：基线时只存了 `lists` 的规范哈希、没有存原始 JSON 正文，所以无法给出 `records` 的逐路径前后 diff；要精确 diff 需重做并额外 dump 原始 `lists`（按指令本轮不重跑路径）

### 判定

| 路径 | 判定 | 依据 |
| --- | --- | --- |
| ① 播放条「下一首」/「上一首」按钮 | **通过** | 面板 ≤1.2 s 跟随、身份一致；队列指纹前后逐字节相同 |
| ② 宿主队列里点另一首 | **未通过（观测无效）** | 点击穿透到插件面板（`elementFromPoint` 命中面板按钮、`hitInItem=false`），实际播放的是面板列表里的歌；需重做 |
| ③ 原生媒体快捷键 `Alt+Ctrl+Right` | **通过** | 同一采样点面板与宿主同步换曲；队列指纹前后相同；「正在播放」行缺失已解释为「不在被浏览列表」 |

- #33「面板跟随宿主换歌」：**通过**（两条有效宿主路径）
- 「零写入」：**不成立**（记录写入 + 宿主插入一条队列条目，均源自面板点播，非跟随逻辑）

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（基线） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\a-step1-baseline.json` | 2344 | `C8C19F1E90EC27AF2A1C712F52F58AA113B5C16C649E951024DDDD3008E50F9F` |
| dump（起点点播） | `…\a11-setup.json` | 16503 | `42EBC0AAA967CE5B1AD406E801D5829EF97E5BC6A6D5FB005409E014503EF9C8` |
| dump（路径①） | `…\a12-path1.json` | 22785 | `61D933A460D903B9A43CC62BC22BD4C18A54266663C138E37950348F6A4AA9B5` |
| dump（路径②③） | `…\a13-path2-3.json` | 27417 | `406A3FA9CFC65A885AE68D25949B59782A43775B604580AEFDB6653D3362F0FC` |
| dump（队列全量+records 查证） | `…\a-queue-rows-full.json` | 4960 | `F36F36DD81A787761386C1D055678E0C714B8B768E979BB471888E3E4A0D4DF7` |
| dump（存储查证） | `…\a-q-storage-check.json` | 1624 | `872ACE045FD5AF22B17BE6A0A580607AE6F70504739079159E182A0F63313CBA` |
| 截图（起点） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\a-setup-panel-play.png` | 633787 | `DB18F4A7E56FA28C6DDDCD19D88AD2CFF1F5A4FE3CACD78A4566F854C1CF0F56` |
| 截图（路径①下一首） | `…\a-path1-next.png` | 631376 | `4F368A766C3ABB4818D157C1B261A0E2C1A857CAB6C42C43FE1E83D7A466619C` |
| 截图（路径①上一首） | `…\a-path1-prev.png` | 631910 | `6641EC0AF8286CB967B24237CF50FB964A33A9D4117C9F1CDD33B451390403EF` |
| 截图（路径②穿透现场） | `…\a-path2-queue.png` | 634853 | `E3B9D30067B712C174129EA9F3D81F744B905597E4252FF9E3D41F1D576D7B4F` |
| 截图（路径③媒体键） | `…\a-path3-media.png` | 630887 | `9253794EFE759E9A73A73660D59F3EE1B0A2E8B4D23E0C50CBD42323D10A8EE5` |

## D 格：右键身份（#41）——**部分通过**

票：#41。判据（`ticket-7x5-real-matrix.md` 第 7 节）四条：①首次右键（或重试后）出现插件项；②连续右键换行，`dataset.menu.context.hash` 跟得上当前行；③连续 5 个不同行，5 个身份互不相同且各自对应；④写入核验（连续三首分别点进三个不同列表并核对内容）。

本轮只做 ①②③；④ 用的 `d4-write.mjs` 按指令**没有跑**（等 #41 修完、新包出来再一次性验写入）。

### 环境

- 被测包：**94281 B / `0754F43A1B257F3D8603D2F403E58322CC80E8E295844EFFA9A2391945848E59`**（声明含 #32 / #34 / #35 / #41）
- 落地六文件：**48425 / 64219 / 97673 / 783 / 12037 / 38033**
- 客户端：`E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe --remote-debugging-port=9333`，CDP page target **`D21D297841D3EE6788281B037157E8AE`**
- 页面：`#/PlaylistDetail?global_collection_id=collection_3_370528631_311_0`（**雪藏秘境：藏歌之声**，94 首），本轮扫描到 7 个可见行（`y = 455 / 505 / 555 / 605 / 655 / 705 / 755`，共 18 行渲染）
- 宿主队列：**32 条 / 2092 B / `BD5627C0E49C6F4E3CAF495242C1C0E9105039237EAE501F22AB47C6511F2BAB`**
- 插件 `lists`：规范 SHA-256 **`C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB`** / **58406 B**；计数 `[老歌 409, 列表 2 30, 列表 3 16, 列表 4 1, 列表 5 1]`；`browsing = 1`；`records = [拯救, 等一分钟, 向日葵的微笑, null, null]`
- 升级零写入：覆盖六个文件前后，`lists` 规范哈希与字节、队列指纹均未变

### 做对的一半

1. **连续 5 个不同行，5 个身份互不相同且逐行对应**（c3）：`distinct: 5`、`allDistinct: true`、逐行匹配 `looseMatch` **5 / 5**：

| 行（y） | 行文本 | `context.hash` | `context.name` |
| --- | --- | --- | --- |
| 505 | 金山之家MV | `C552DCBA6A86819A54A7C2D9E4046E3D` | 成立措、勒毛索南卓玛 - 金山之家 |
| 555 | 章盖糌粑SQ | `F274043248D4420D81720141C758979E` | 南措卓玛 - 章盖糌粑 |
| 605 | 阿则《父母也会变老》SQ | `070B75DF4B2DC47194BC5FAF9EE9BD23` | 彭毛卓么 - 阿则《父母也会变老》 |
| 655 | 写给环礁的歌VIPSQMV | `5138AB3FA3197C37E087CE9A17080290` | 周毛卡、先巴才让 - 写给环礁的歌 |
| 455 | 富饶之地HQMV | `5484366036DA2085CAC3C9C3EF815682` | 华旦 - 富饶之地 |

（第 1 行的 `hasPlugin` 为 `false`，见下「没做对的一半」②；但它的 `context.hash` 是对的 `54843660…`——即身份本身没串，缺的是插件项。）

2. **换行跟得上**（c2）：A 行「富饶之地HQMV」→ 关菜单 → B 行「金山之家MV」，`context.hash` 由 `5484366036…` 变为 `C552DCBA6A86…`、`contextMissing` 由 `true` 变 `false`，`follows: true`。
3. **`#37` 第一阶段 E1 那条「连续右键 5 行、5 次 context 全是同一首（周杰伦 - 发如雪）」不再成立**：本轮 5 行拿到 5 个不同且各自对应（同一个 hash 在连续两次探测里稳定复现，不是随机抖动）。
4. **插件项确实会注入，且不是一闪而过**：c1 首次右键在 **304 ms** 后出现 1 个 `li[data-moekoe-online-menu]`；`c1Late`（菜单不关、再等 2.5 s）仍是 `pluginItems: 1`、`contextMissing: false`、context 正确。
5. **零写入**：`unchanged: true`，`before` 与 `after` 逐字段相同——`counts` 仍 `[409, 30, 16, 1, 1]`、`records` 仍 `[拯救, 等一分钟, 向日葵的微笑, null, null]`、`browsing` 仍 `1`、规范哈希仍 `C9CC0481…` / 58406 B。右键探测全程没有写任何东西。

### 没做对的一半

**① 取不到 context 时，`dataset.menu.context` 仍保留上一行那首**

- c1b（搜索页 `#/search?q=周杰伦`，右键首行「周杰伦 - 发如雪原唱」`(368, 706)`）：宿主菜单只有 3 项（`添加到歌单 / 分享 / 添加到下一首`），**没有** `li[data-moekoe-online-menu]`，`contextMissing: true`；但同一时刻 `dataset.menu.context.hash` 仍是 **`5484366036DA2085CAC3C9C3EF815682` /「华旦 - 富饶之地」**——那是**上一个页面上一次右键的那首**，不是当前右键的「发如雪」。
- c1 的延迟窗口里是同一现象：t=142562–142846 共 9 拍 `pluginItems: 0`，`ctxHash` 一直是上一行的 `F2740432…`（章盖糌粑），直到 t=142883 才变成 `54843660…`（富饶之地）。
- 危害：`dataset.menu.context` 是「这次右键要把哪首加进列表」的身份来源，残留状态下它指向的不是用户刚点的那首。

**② 部分行始终不注入插件项**

- 「富饶之地HQMV」（y=455）：c2 的 A 次与 c3 的第 1 行**两次都是 `hasPlugin: false` / `contextMissing: true`**（没有任何 `li[data-moekoe-online-menu]`）；加上装包后**第一轮已作废**的探测，这一行合计 **3 次**都没出现插件项。
- 搜索页结果行（`li.result-item`，如「周杰伦 - 发如雪原唱」）**始终没有**插件项（c1b）。
- 与首次右键延迟叠加后的实际表现：详情页首行有时 304 ms 后补上（c1），有时整段窗口都不出现（c2.a、c3.seq\[0\]、c1b）。

**③ 首次右键有 304 ms 延迟（本机观测值）**

- 时间线：t=142592 宿主菜单已渲染、插件项 **0** → t=142883 出现 **1** 项；`firstMenuAt 142573` → `firstPluginAt 142877`，差 **304 ms**。
- 这 304 ms 里菜单已经是「宿主菜单 + 还没有插件项」的状态，用户此时看到的菜单与最终态不同。

### 缺陷表

| 编号 | 面 | 现象 | 最小复现 | 疑似成因 | 去向 |
| --- | --- | --- | --- | --- | --- |
| **#41-①** | 右键身份 | 上下文取不到时，`aside[data-moekoe-writable].dataset.menu.context` **保留上一次右键那首**（c1b 搜索页读到「华旦 - 富饶之地」；c1 延迟窗口读到「章盖糌粑」） | 详情页右键 A 行 → 左键点空白关菜单 → 打开搜索页 → 右键任一结果行 → 读 `dataset.menu.context` | 插件项不注入时没有把 `dataset.menu.context` 清空或标记为「无」，旧值留在 DOM 上仍可被读到 | **已交回 #41 原设计代理修，修完需复验**（本文件不写成已修） |
| **#41-②** | 右键注入 | 部分行**始终不注入**插件项（「富饶之地HQMV」3/3 次，其中有效数据 2 次；搜索页结果行 1/1 次） | 详情页滚到 `y≈455` 右键「富饶之地HQMV」；或进搜索页右键任一 `li.result-item` | 与 #41-① 同源：拿不到上下文就整项跳过，且重试没有兜住这些行 | **同上**（已交回 #41 原设计代理修，修完需复验） |

③ 的 304 ms 延迟**不单独记为缺陷**：它是本机观测值，且与上面两条同属「注入时机」问题；是否计缺陷由 #41 方评估。

### 观测限制

- ③ 的 **304 ms 是本机观测值**（同一台机器、同一客户端进程、同一页面），不代表其它机器或其它负载下的延迟，不能外推成阈值。
- 插件 `lists` 的**规范哈希包含 `browsing` 字段**（面板当前浏览哪个列表）。比对 `lists` 哈希前必须确认面板停在同一列表：本轮曾因面板停在「列表 3」（`browsing = 2`）读出 `1F792B16…` 的**假差异**，点回「列表 2」后回到 `C9CC0481…`。
- **脚本前置自检**：`d3-full.mjs` 读环境变量 `D41_EXPECT_FILES`（期望六文件字节），与落地文件逐字节比对，任一不符即 `process.exit(2)` 拒绝执行；本轮六项全 `ok: true` 才产生数据。
- 本轮**没有**跑判据④（写入核验），所以「右键加进去的到底是哪首」本轮**没有**针对 #41 的证据；§A 里那次误写属于旧包（`0364e80`）会话，不能当 #41 的写入证据。
- 装包后的**第一轮** `d3-full` 数据已作废：当时行去重条件写错（`Math.abs(o.y - y) < 20`，而 `track-title-container` 高 20，会把同一行算成两条），「连续 5 行」实际只覆盖 3 首；修正为 `< 30` 后重跑，才得到本节这组 5 行数据。
- 客户端在 08:10–08:30 之间被**外部**结束过一次（`main.log` 末行停在 08:10:18、无卸载/注销记录），数据来自 08:30:33 重新带端口启动后的会话（page target `D21D2978…`）。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（判据 ①②③ 全过程） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d3-full.json` | 10714 | `4137219FB2B3139A1A2A93AA9A59C1E739E01DC1C9CCE653AD15F41424CD041D` |
| 截图（详情页首次右键现场） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d3-c1-first.png` | 326625 | `0525A15E18247C42ADBFF2C7BA9584137EC5A1F087062E5DC273CE9120B0E22A` |
| 截图（搜索页右键现场） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d3-c1b-search.png` | 236586 | `3D080EA7B36A472016E8B89BDF36D03062AACBA7E0BBD8725D34BE1AEDC98755` |

`d3-full.json` 内含：`versionCheck`（六文件逐项）、`before` / `after`（`lists` 计数、`records`、`browsing`、规范哈希与字节）、`scan`（可见行与 `rowHitOk`）、`c1`（含 `firstMenuAt / firstPluginAt / delayPluginMs / menuItemTexts / timelineSample` 70 拍）、`c1Late`、`c1b`、`c2`、`c3`（5 行逐行 hash/name/`looseMatch`）、`unchanged`、`shots`。

### 判定

**部分通过**，分两半：

- **通过的一半**：连续 5 个不同行的 `context.hash` 互不相同且逐行对应（5/5）；换行跟得上；插件项确实注入且不是一闪而过；`lists` **零写入**（`unchanged: true`）。`#37` E1 的「五次全是同一首」不再成立。
- **未通过的一半**：缺陷 **#41-①**（取不到上下文时 `dataset.menu.context` 残留上一行身份）与 **#41-②**（部分行始终不注入插件项）；另有 ③ 首次右键 304 ms 延迟（本机观测值，是否计缺陷待 #41 方评估）。两条已交回 #41 原设计代理，**修完需复验**。
- **未覆盖**：判据④（写入核验）本轮未跑，`d4-write.mjs` 不跑。
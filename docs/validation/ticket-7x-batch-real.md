# 7x 批（#32 + #34 + #35 + #41 包）真机复验记录

本文件记录在**真实 MoeKoe Music 1.7.2 客户端**上，对 `#37` 第一阶段缺陷所对应修复的复验结果。
每格单独一节、单独一笔提交；判据来自 `docs/validation/ticket-7x5-real-matrix.md` 第 7 节（A–D 判据表）。

**本文件跨了三个被测包，每节的「被测包」小节各自声明字节与哈希，跨节数据不可混用**：
§0–§C 与 §B/§A 是 **91552 B** 包（`FF5B13F4…`）；§D 与「第二轮」开头记的是 **95655 B** 包（`6E15C47C…`）；
「第二轮」之后各节是 **95957 B** 包（`328FB389676DF506457C1EFEDD6D75D46DD1E33663E2D79F92D6916D62485322`，#41-③ 返工）。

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
| D：右键身份（首次右键重试后出现插件项、连续右键换行 hash 对、连续三首分别点进三个不同列表核对写入） | #41 | 已做，**部分通过**（连续 5 行身份互不相同且逐行对应、换行跟得上、包装逐次被调用、取不到上下文时不再残留旧身份、零写入；但插件项延迟约 1 s 出现、再约 1 s 自己撤掉 = 缺陷 #41-③）+ 搜索页与「取不到身份的行」已验（第二击起正常、无身份时不出项且 `context` 为 `null`）+ **缺陷 #41-④：路由切换后第一次右键必定没有插件项**（4 次首击 3 次复现、`capture.calls` 增量 0）+ 写入核验（判据 4）**未跑**；其中 **#41-④ 已在 99100 B 最终包上复验通过**（换路由后首击有插件项、`capture.calls` 增量 +1，见「第六轮」）（详见「D 格」「第三轮」「第六轮」三节） |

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

## D 格：右键身份（#41）——**部分通过**：身份逐行正确，但插件项约 1 s 后自己撤掉

票：#41。判据（`ticket-7x5-real-matrix.md` 第 7 节）四条：①首次右键（或重试后）出现插件项；②连续右键换行，`dataset.menu.context.hash` 跟得上当前行；③连续 5 个不同行，5 个身份互不相同且各自对应；④写入核验（连续三首分别点进三个不同列表并核对内容）。

本轮做 ①②③；④ 用的 `d4-write.mjs` 按指令**没有跑**（等 #41 修完、新包出来再一次性验写入）。

### 方法学先说清：一版错误的结论是怎么来的

本格第一次跑（`d42-recheck.mjs`，Node 侧每 50 ms 轮询 `Runtime.evaluate` 采样）得到的结论是「连续 5 行全部 `hasPlugin: false`、`probe.capture.calls: 0`、`invocations: 0`」。**这一版是假阴性，已作废**，原因有两条：

1. **右键后渲染进程被能力往返阻塞**：一次右键会触发插件向 MAIN 世界要上下文（`capability('context')`），这期间 `Runtime.evaluate` 大量排队。脚本请求 2500 ms 窗口、按 50 ms 设计，实测只采到 **4 帧**（每帧 ≈600 ms），`firstMenuAt 5316`、`firstPluginAt null`。
2. **插件项是短命状态**：真实存活只有约 **1 s**（见下表）。600 ms 级的单点采样正好每两帧跨过它一次，于是「每次都没看见」。

改用 `d46-observe.mjs`：右键**之前**装 `MutationObserver`（`document.body`，`childList + subtree + attributes`，`attributeFilter: ['data-moekoe-menu','class','style']`）与 `document` 捕获阶段的 `contextmenu` 监听；**每次 DOM 变化当下**就抄三样——那一刻 `.context-menu` 里所有 `li` 的文本数组、`aside[data-moekoe-writable].dataset.menu` 的完整原文、`.context-menu` 数量与父链；右键仍用 CDP 真实输入（`Input.dispatchMouseEvent` 三连）。观测帧只在「菜单 id / li 数组 / calls 有变化」时落一条。

> 教训（可复用）：**判「某个 UI 状态在不在」不能只看单点快照**。先确认该状态的生命周期量级，再决定采样方式；比状态寿命更慢的采样只能得到「没见过」，不能得到「没有」。

### 被测包（本格第二次会话换成了 #41 返工包）

本节数据全部来自下面这个包；`§0` 里那个 91552 B 包是 C / A / B 三格用的，两者不要混。

- 文件：`C:\Users\USER\.codex\scratch\moekoe-ticket-41-package2\moekoe-multi-playlist-1.0.0.zip`
- 字节：**95655**
- SHA-256：`6E15C47C3443D6CE26704A4B4B33029789DF217901F08CA143B04670CC502C66`

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `capability-main.js` | 49598 | `DA2FB1B0546D82497ADDE777AA0055AAC94323598FCAF2A6D9FDDE1D15C7362A` |
| `isolated.js` | 67061 | `ACE4A6FF570AFFF60A784450BFBAC5681812C8214CF374B79EE6DC08F5988741` |
| `lists-bundle.js` | 97673 | `3816C8156064EF2B0B470E343991324B7C3A38B5A50E5BF6C9675B8BC808207D` |
| `manifest.json` | 783 | `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766` |
| `panel.css` | 12037 | `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB` |
| `worker.js` | 38033 | `3213B3AA68EB89B7DEDC9F55406D6F432851F197A28CE4978BF71B662B42ABC7` |

- 客户端：`E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe --remote-debugging-port=9333`，主进程 pid **77932**；`main.log` 09:32:26 `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`
- CDP page target：**`616E4F52B67538D80FBFCD162B62F792`**
- 页面：`#/PlaylistDetail?global_collection_id=collection_3_370528631_311_0`（雪藏秘境：藏歌之声，94 首），扫描到 7 个可见行（`y = 455 / 505 / 555 / 605 / 655 / 705 / 755`，共 8 行渲染）
- 宿主队列：**32 条 / 2092 B / `BD5627C0E49C6F4E3CAF495242C1C0E9105039237EAE501F22AB47C6511F2BAB`**
- 插件 `lists`：规范 SHA-256 **`C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB`** / **58406 B**；计数 `[老歌 409, 列表 2 30, 列表 3 16, 列表 4 1, 列表 5 1]`；`browsing = 1`；`records = [拯救, 等一分钟, 向日葵的微笑, null, null]`；`covers` 335 条

### 5 行逐行实测（`MutationObserver` 在变化当下取样）

相对时刻以该行 `contextmenu` 事件为 0 ms。每行都是**恰好 3 帧**变化：①宿主菜单出现（此时 `contextMissing: true`、`context: null`）→ ②插件项出现（`plugin = 1`、`active: true`、`context` 为该行身份、`calls` 比上一行 +1）→ ③插件项消失（`plugin = 0`、`active: false`、`contextMissing: true`、`context: null`，`calls` 不再增长）。

| 行（y） | 行文本（节选） | 该行 `context.hash` | `context.name` | 打开瞬间的 `li` 数组 | 插件项出现 | 插件项消失 | `calls` / `invocations` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 455 | 富饶之地HQMV / 华旦 | `5484366036DA2085CAC3C9C3EF815682` | 华旦 - 富饶之地 | 添加到歌单 / 播放MV / 分享 / 添加到下一首 | **+1162 ms** | +2156 ms | 5 → 6 |
| 505 | 金山之家MV / 成立措、勒毛索南卓玛 | `C552DCBA6A86819A54A7C2D9E4046E3D` | 成立措、勒毛索南卓玛 - 金山之家 | 同左（4 项） | **+1102 ms** | +2102 ms | 6 → 7 |
| 555 | 章盖糌粑SQ / 南措卓玛 | `F274043248D4420D81720141C758979E` | 南措卓玛 - 章盖糌粑 | 添加到歌单 / 分享 / 添加到下一首（3 项） | **+1036 ms** | +2030 ms | 7 → 8 |
| 605 | 阿则《父母也会变老》SQ / 彭毛卓么 | `070B75DF4B2DC47194BC5FAF9EE9BD23` | 彭毛卓么 - 阿则《父母也会变老》 | 同左（3 项） | **+974 ms** | +1984 ms | 8 → 9 |
| 655 | 写给环礁的歌VIPSQMV / 周毛卡、先巴才让 | `5138AB3FA3197C37E087CE9A17080290` | 周毛卡、先巴才让 - 写给环礁的歌 | 添加到歌单 / 播放MV / 分享 / 添加到下一首 | **+919 ms** | +1927 ms | 9 → 10 |

逐行核对：**每个 `context.hash` 都对应被右键的那一行本身的歌**（`context.name` 的「歌手 - 歌名」与该行文本一致），5 个 hash 互不相同；插件项出现时 `context` 还带 `lease: {id: "[REDACTED_ACCOUNT_ID]", generation: 1}`（当前账号），第 3 帧 `context` 被清成 `null` 而不是旧值。

同一组行为在 `d45`（页内 `dispatchEvent(new MouseEvent('contextmenu'))`）上复现：t+600 ms 与 t+1500 ms 两帧 `pluginItems: 1`、`li` 里有「添加到播放列表 + 5 个列表名」，t+3000 ms 帧 `pluginItems: 0`、`active: false`、`contextMissing: true`。

### 做对的部分（留证据）

1. **身份逐行正确**（判据 ③）：5 行 5 个互不相同的 hash，且各自等于该行歌曲；换行后 `context` 跟着换（判据 ②）。`#37` 第一阶段 E1 那条「连续右键 5 行、5 次 context 全是同一首（周杰伦 - 发如雪）」**不再成立**。
2. **包装确实被调用**：每一行右键，`probe.capture.calls` 与 `probe.invocations` 都恰好 **+1**（5→6→7→8→9→10），`capture.keys` 为 `OriSongName,FileHash,fileid,userid,timeLength,cover,mvhash`、`rejected: 0`。`d43-diag` 也确认当前路由活动组件树里 `ContextMenu` 恰好 1 个、`exposed.openContextMenu` 上装的是带 `captureCalls` 的包装（`wrapped: true`）。
3. **取不到上下文时不再残留上一行身份**（上一版缺陷 #41-① 已修）：`d42-recheck` 的 `staleAfterMissing` 五条全是 `ctxHash: null` / `prevCtxHash: null` / `staleEqualsPrev: false`；`c1` 的 `contextRaw: "KEY_ABSENT"`、`contextIsNullOrEmpty: true`；`c1Late` 与搜索页样本的 `dataset.menu` 原文里 `"context": null`、`"contextMissing": true`、`"seen": null`。即拿不到身份时**没有**任何上一次右键的 hash 留在 DOM 上。
4. **零写入**：见下。

### 缺陷 #41-③：守卫自我摧毁——插件项存活约 1 s 后自己消失

- 现象：每行右键，宿主菜单出现后约 1.0 s 才补上「添加到播放列表」，再过约 1.0 s **自己消失**，`active` 回到 `false`、`contextMissing` 回到 `true`。
- 危害：用户从看见菜单到移动鼠标过去的正常节奏（>1 s）就会落空；菜单里时有时无，比稳定没有更难用。这也解释了此前多轮「同一行有时有、有时没有」的反复。
- 根因（代码阅读 + 时序对照）：`isolated.js:975-985` 的 `mutate()` 有 **300 ms 去抖**，`MutationObserver` 观测的是 `document.body` 的 `childList + subtree`，**插件自己插入插件项造成的 DOM 变化也被当成一次新观测**，于是再去问一次 `capability('context')`；而 `isolated.js:949-950` 的守卫 `if (invocations !== null && invocations <= menuInvocations) { abandonMenu(); return; }` 要求「这一次右键必须让包装计数增长」，可插项本身并不会让计数增长 → 判定为「本次右键没经过包装」→ `abandonMenu()`（`menu.hide()` + 清身份）。时序与实测吻合：插项（第 2 帧）→ 300 ms 去抖 + 一次能力往返 ≈ 第 3 帧（约 1 s 后）撤掉。
- 去向：**已交回 #41 原设计代理修，修完需复验**（本文件不写成已修）。修法口径：判到「同节点且插件项还在」就直接 return，不重注入、也不撤。

### 未复验 / 未覆盖

- **搜索页结果行**（`li.result-item`，如「周杰伦 - 发如雪原唱」）：只有 600 ms 单点采样的一份数据（`d42-recheck` 的 `probeRows`：`hasPlugin: false`、`calls: 0`、`invocations: 0`）。按本节方法学的结论，**这份数据同样可能是假阴性**，故记为**未复验**——既不当通过，也不当缺陷。
- **判据 ④（写入核验）**：本轮未跑；`d4-write.mjs` 未执行。#41 修复后需与本节 ①③ 一起复验。

### 观测限制

- **① 右键后渲染进程被能力往返阻塞**，`Runtime.evaluate` 实测每帧 ≈600 ms（2500 ms 窗口只采到 4 帧）；插件项寿命约 1 s，**单点采样会系统性漏掉这个短命状态**。本格第一次的「5 行全灭」就是这么来的。
- **② `.context-menu` 每次右键都新建节点**：5 次右键的 `menuId` 分别为 1 / 2 / 3 / 4 / 5，任一时刻页面上 `menuCount` 恒为 1；父链恒定 `DIV.context-menu < DIV.detail-page < DIV.page-route-view < DIV.main-content-shell`。因此「同一个节点被复用」的假设不成立，任何按节点引用做的缓存都要按 id 判。
- 时间数字（+1162 / +1102 / +1036 / +974 / +919 ms 与消失时刻）都是**本机观测值**（同一台机器、同一客户端进程、同一页面），不能外推成阈值。
- 插件 `lists` 的**规范哈希包含 `browsing` 字段**：比对前必须确认面板停在同一列表（本文件 §D 两次读数都在「列表 2」，`browsing = 1`）。
- **脚本前置自检**：`d42-recheck.mjs` / `d46-observe.mjs` 都要求环境变量 `D41_EXPECT_FILES` 里声明的六文件字节与落地文件逐字节相等，任一不符即 `process.exit(2)` 拒绝执行；本轮六项全 `ok` 才产生数据。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（5 行逐帧时间线，主证据） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d46-observe.json.json` | 22562 | `5E72655EDF31F7A48E345E228BF9684A230EB7B9735CACA6D50BEB5DFFC521ED` |
| dump（5 行汇总） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d46-summary.json.json` | 2643 | `EE746C2DF412E899CC00E5676DA1D110DB5AD974049CCBA9DF66DE6B987A6354` |
| dump（600 ms 采样那一版，假阴性样本） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d42-recheck.json` | 9827 | `B4EF1E6073253743B746ADDDD875A830250FE052E35C4B2219194303DFD91A72` |
| dump（`ContextMenu` 实例与包装核对） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d43-diag.json.json` | 698 | `8D7EF86EAA73E2E88CE1B4B68B745C4B2C4C385D5F468F471D6800FF2ABA7ED4` |
| dump（页内 contextmenu 复现，t+1500 ms 有插件项） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d45-jscontext-1500.json.json` | 682 | `0D4A5B196F509062F4EE2CF5903FA49776FC9F42AE5C47E6B4F979CEBC25B1F0` |
| dump（同上，t+600 ms） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d45-jscontext-600.json.json` | 521 | `E4BFD1EC74704E212C79FEE2CA63D2E4A2E2A8B11B2E7E55F12B1B95E94ED045` |
| dump（同上，t+3000 ms 已撤掉） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d45-jscontext-3000.json.json` | 497 | `55FE0748FA99388AD1F86B33BB6AFC7A582E4D1C599300486A4B7C1178AB5F18` |
| 截图（详情页右键现场） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d42-c1-first.png` | 340740 | `8EAFE216A82054A660BFC4DE2E809234381499FABBA97A2FB0B3BEA3E6BB2682` |
| 截图（搜索页右键现场） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d42-search-first.png` | 208978 | `C0F4D74039E7E563D32E3AC3C4EEC5E1A514B4F8FF360F1957F208016A3F4308` |

`d46-observe.json.json` 每行含：`row`（y / 文本 / rect / 命中元素）、`ctxEvents`（`isTrusted`、`button`、`tagName`、`closest('.track-title-container')`、坐标）、`events`（每次变化的 `t`、`lis`、`pluginLis`、`dsRaw` 原文、`calls`、`invocations`、`ctxHash`、`menuId`、`chain`）、`final`。

### 判定

**部分通过**：

- **通过**：判据 ②③ —— 连续 5 个不同行的身份互不相同且逐行对应（5/5），换行跟得上；包装被调用（`calls` 逐行 +1）；拿不到上下文时不再残留旧身份（上一版 #41-① 已修）；`lists` 与宿主队列**零写入**（`unchanged: true`：`C9CC0481…` / 58406 B / 计数 `[409,30,16,1,1]` / `records` 五项 / `covers` 335→335 / `browsing` 1→1 / 队列 32 行 2092 B `BD5627C0…` / img 三态 0-0-32）。
- **未通过**：判据 ① —— 插件项延迟约 1 s 才出现、再约 1 s 自己撤掉（缺陷 **#41-③**，已交回 #41 原设计代理修，修完需复验）。
- **未复验**：搜索页结果行的右键注入（数据来自假阴性那一版采样）。
- **未覆盖**：判据 ④ 写入核验。

## 第二轮：装 #41 返工包 `2b0fd31`（95957 B）并核装后零写入

上一轮（95655 B 包）暴露的 #41-③「守卫自我摧毁」交回 #41 原设计代理后，出了新包。本节只记**装机与装后零写入核对**，5 行复验、搜索页、写入核验分别记在后面几节。

### 被测包

- 文件：`C:\Users\USER\.codex\scratch\moekoe-ticket-41-package3\moekoe-multi-playlist-1.0.0.zip`
- 字节：**95957**
- SHA-256：`328FB389676DF506457C1EFEDD6D75D46DD1E33663E2D79F92D6916D62485322`
- 与上一节（95655 B 包）**不是同一个包**，两节数据不可混用：本包 `capability-main.js` 字节未变，`isolated.js` 由 67061 变为 **67788**（修 #41-③ 的守卫）。

解包后六条目（`C:\Users\USER\.codex\scratch\moekoe-7x7b-tools\zipx\moekoe-multi-playlist\`）：

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `capability-main.js` | 49598 | `DA2FB1B0546D82497ADDE777AA0055AAC94323598FCAF2A6D9FDDE1D15C7362A` |
| `isolated.js` | **67788** | `157B1C1B2ED5EA4E5A1B99514343DF150EB2BD504E46CB99B689803E95211E82` |
| `lists-bundle.js` | 97673 | `3816C8156064EF2B0B470E343991324B7C3A38B5A50E5BF6C9675B8BC808207D` |
| `manifest.json` | 783 | `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766` |
| `panel.css` | 12037 | `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB` |
| `worker.js` | 38033 | `3213B3AA68EB89B7DEDC9F55406D6F432851F197A28CE4978BF71B662B42ABC7` |

### 装前备份

`C:\Users\USER\.codex\scratch\moekoe-7x7b-backup\`：

- `plugin-dir\`：覆盖前的六个文件（即上一节 95655 B 包：`capability-main.js` 49598 `DA2FB1B0…`、`isolated.js` 67061 `ACE4A6FF570AFFF60A784450BFBAC5681812C8214CF374B79EE6DC08F5988741`、`lists-bundle.js` 97673 `3816C815…`、`manifest.json` 783 `FB53BDD2…`、`panel.css` 12037 `1E9AE406…`、`worker.js` 38033 `3213B3AA…`）
- `MANIFEST-backup-sha256.txt`：506 B，清单自身 SHA-256 `E78684FD9759C163E3E7C7CA34964A10407FFA15075745BD2471C0B512713C41`
- `RESTORE.md`：2398 B，`6364E89EB897F18FA3F9F3DDC4BD4F566DE6B32AD8C7CE386335EE7784D9AFE1`（最短回滚 = 退出客户端后覆盖六文件再重启；**不在范围**：`E:\酷狗音乐概念版\` 程序目录、宿主 localStorage、`extensions\` 下另外两个第三方插件目录、插件自己的 `chrome.storage`）

### 装前基线（只读）

脚本 `C:\Users\USER\.codex\scratch\moekoe-7x-batch-tools\pre-95957.mjs`（只读，用 `Runtime.evaluate {contextId: 插件上下文}` 读 `chrome.storage.local`，用 Pinia `MusicQueue.getQueue()` 读宿主队列）。

| dump | 字节 | SHA-256 |
| --- | --- | --- |
| `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\pre-95957.json` | 1721 | `9C870DCC58264C761D24041189E899ED244EA4A735670862321EE87A309BB0B2` |
| `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\pre-95957-queue.json` | 2355 | `83CE896E68EA2ABEA2462F7AD1046D435DD76AFCC0F7F7F003E10AD5648D91DF` |

- `lists` 规范 JSON：**58406 B** / `C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB`
- `covers`：335 条（其中 `url: null` 1 条，是历史负缓存，与本轮操作无关）
- 五个列表：`[老歌 409, 列表 2 30, 列表 3 16, 列表 4 1, 列表 5 1]`；`browsing = 1`；`current = 1`
- `records`：`[拯救, 等一分钟, 向日葵的微笑, null, null]`；`active {accountId [REDACTED_ACCOUNT_ID], generation 1}`；`imported {accountId [REDACTED_ACCOUNT_ID], done true}`；`version 1`
- 宿主队列：**32 行 / 2092 B / `BD5627C0E49C6F4E3CAF495242C1C0E9105039237EAE501F22AB47C6511F2BAB`**（无尾换行 `BF7FDC34E8CD9B7A860A9FADB663FB5FD859B27ADF14F3CC51F59174279942C9`）
- `img` 三态：empty 0 / missing 0 / **http 32**；首条 `归期雨抄 (Live)` `B649C9BBE148167AED7B6E18D4B04E8D`，末条 `你走` `153A5202E6300B26049C319DAC7EE452`
- 当前曲：`红尘误此生 / 宋晓峰`，hash `9F882DE24A9C98FE3F793B0CECFD3B42`

这七项与派单给定的期望值逐项一致（`lists` 哈希/字节、`covers` 335、五列表计数、`browsing 1`、`records` 五项、队列 32 行/2092 B/`BD5627C0…`）。

### 退出、覆盖、重启

- 退出：对宿主主窗口 hwnd `8198648`（主进程 pid **77932**）发一次 `Ctrl+Q`（`windows_computer_use_keypress`，method `sendkeys`，`sendKeys "^q"`），**没有按路径/名字杀任何进程**。
- 4 s 后核对：命令行含 `酷狗音乐概念版` 的 `MoeKoe Music.exe` 进程数 **0**；`http://127.0.0.1:9333` 拒绝连接。
- `main.log` 第 13473–13476 行（10:46:28）：`卸载插件: 多播放列表` / `卸载插件: MoeKoe Music 累计听歌时长插件` / `卸载插件: MoeKoe Smart Artist Search` / `插件 IPC 处理程序已注销`。
- 覆盖：把解包目录的六个文件 `Copy-Item` 到 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\`（不删目录、不动同级的两个第三方插件目录）；覆盖后逐文件与 ZIP 内条目比 SHA-256，**六项全 True**（`all equal: True`），落盘字节 49598 / **67788** / 97673 / 783 / 12037 / 38033。
- 重启：`Start-Process 'E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe' --remote-debugging-port=9333`（工作目录同目录）。新主进程 pid **65464**（另有 gpu 53364 / network 66408 / renderer 61780、69944 / audio 78272）。
- `main.log` 第 13477–13480 行（10:49:22）：`插件 IPC 处理程序已注册` / `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)` / `成功加载插件: MoeKoe Music 累计听歌时长插件 (donpolckidgcgofhpjbponocihjbiioa)` / `成功加载插件: MoeKoe Smart Artist Search (nkjidiikmfehomdhghlolfhcaocedcig)`。
- CDP：page target **`5C3E81576EE12C68CF902A2455E0C603`**（`file:///E:/…/app.asar/dist/index.html#/`）；service_worker `4FBA0CA38A8F2EEA0EB42191941A4348`（`chrome-extension://doiejbiaefndbbonfdbfgiefgalocnhk/worker.js`）。

### 装后零写入核对

装后 dump：

| dump | 字节 | SHA-256 |
| --- | --- | --- |
| `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\post-95957.json` | 1657 | `EBF9BA680E496A4A3052C39B2197B525670255EF88A457D3F20162012F4E9C97` |
| `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\post-95957-queue.json` | 2355 | `83CE896E68EA2ABEA2462F7AD1046D435DD76AFCC0F7F7F003E10AD5648D91DF` |
| `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\post-95957-panel.json` | 897 | `3F25F022FA892FD0A91DC1A24E1B7CDE81CBA5832F6BED9C79E7C97762F32EAF` |

逐项对比（装前 → 装后）：

| 项 | 装前 | 装后 | 结果 |
| --- | --- | --- | --- |
| `lists` 字节 | 58406 | 58406 | 同 |
| `lists` 规范哈希 | `C9CC0481…EFECB` | `C9CC0481…EFECB` | 同 |
| `covers` 条数 | 335 | 335 | 同 |
| `covers` 中 `url:null` | 1 | 1 | 同 |
| 五列表计数 | 409 / 30 / 16 / 1 / 1 | 409 / 30 / 16 / 1 / 1 | 同 |
| `browsing` | 1 | 1 | 同 |
| `current` | 1 | 1 | 同 |
| `records` | 拯救 / 等一分钟 / 向日葵的微笑 / null / null | 同 | 同 |
| 队列行数 | 32 | 32 | 同 |
| 队列字节 | 2092 | 2092 | 同 |
| 队列 SHA-256 | `BD5627C0…1F2BAB` | `BD5627C0…1F2BAB` | 同 |
| `img` 三态 | 0 / 0 / 32 | 0 / 0 / 32 | 同 |
| 当前曲 | 红尘误此生 / 宋晓峰 | 红尘误此生 / 宋晓峰 | 同 |
| 队列首条 | 归期雨抄 (Live) | 归期雨抄 (Live) | 同 |
| 队列末条 | 你走 | 你走 | 同 |

`post-95957-queue.json` 与 `pre-95957-queue.json` 的 SHA-256 完全相同（`83CE896E…`），即宿主队列**逐字节未变**。

面板（`post-95957-panel.json`）：`aside[data-moekoe-writable]` **1** 个、`.moekoe-panel` **1** 个、行 **30**（面板停在「列表 2」，与该列表 30 首一致）；`data-ready` 里 `accountId [REDACTED_ACCOUNT_ID]`、`instance dab22ba1-06c1-4170-9fef-6aec435a985d`、五个列表 409/30/16/1/1、`records` 哈希 `8A926A2A…` / `52ED380B…` / `1033C3B1…` / null / null。

`dataset` 键为 `adopt, collapsed, moekoeWritable, ready`——**没有 `menu`**。这一形态与上一轮一致：`dataset.menu` 只在右键路径真正跑过之后才写，刚装完的冷页面本来就没有，**不构成异常**。

### 判定

**【真】装机成功且升级零写入**：六文件逐字节等于 ZIP；`lists` 规范哈希与字节、`covers` 条数、五列表计数、`records`、`browsing` 全部不变；宿主队列 32 行逐字节不变（dump 哈希相同）；日志出现本插件的 `成功加载插件: 多播放列表`。插件在同一进程里重新注册后行为是否正常，由后面几节（5 行复验 / 搜索页 / 写入核验）回答，本节不预先判。

### 本节观测限制

- 装后核对发生在**冷页面**（刚启动、停在 `#/`、没有右键过），因此 `dataset.menu` 尚不存在；这不是 #41 行为的数据点，本节不据此下任何 #41 结论。
- `data-ready.instance` 每次启动都新生成，与 `lists` 存储无关，不能拿来判「是否有写入」。

## 第二轮 · 5 行右键身份与插件项存活复验（`2b0fd31` / 95957 B）

票：#41（含 #41-③ 守卫自我摧毁）。判据（派单原文）：每行等到插件项出现或 3000 ms 超时，记宿主菜单出现时刻 / 插件项出现时刻或 null / 存续时长 / `context.hash`+`name`+`lease` / `capture.calls`+`rejected`+`reason`；**5 行都要出现、hash 逐行正确互不相同、存活到菜单关闭不再约 1 s、`calls` 单调递增、`rejected` 0**。

### 方法（与上一节同一套，窗口加长）

脚本 `C:\Users\USER\.codex\scratch\moekoe-7x-batch-tools\d47-observe.mjs`：

- 硬前置 `D41_EXPECT_FILES`：六个落地文件字节与期望逐项比对（capability-main 49598 / **isolated 67788** / lists-bundle 97673 / manifest 783 / panel.css 12037 / worker 38033），六项全 `ok:true` 才运行，并记录各文件 SHA-256。
- 右键**前**装 `MutationObserver(document.body, {childList, subtree, attributes, attributeFilter:['data-moekoe-menu','class','style']})` + `document` 捕获阶段 `contextmenu` 监听；每次 DOM 变化**当下**抄 `.context-menu` 里所有 `li`、插件项个数、`aside.dataset.menu` 全文（`active` / `root` / `context.hash` / `context.name` / `context.lease` / `contextMissing` / `seen` / `probe.asked` / `probe.ok` / `probe.invocations` / `probe.capture.calls` / `rejected` / `reason` / `keys`）。
- 右键用 CDP 真实输入（`Input.dispatchMouseEvent` mouseMoved → mousePressed → mouseReleased，button `right`），命中元素 `SPAN.track-title-text`，`closest('.track-title-container')` 为 true，事件 `isTrusted:true`。
- 每行右键后**持有 3400 ms**（比派单的 3000 ms 上限更久）再读最终态，然后左键点 `(760,150)` 空白关菜单（宿主菜单不响应 Escape），关后再读一次复位情况。
- 全程只读：不点任何列表项、不写 `chrome.storage`、不碰宿主队列；前后各读一次存储与队列做零写入比对。

### 5 行实测结果

| 行 | 行文本（截断） | `context.hash` | `context.name` | 插件项出现（相对 contextmenu 事件） | 3400 ms 时仍在 | 存活 | `calls` | `asked` | `rejected` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1（y=455） | `富饶之地HQMV 华旦` | `5484366036DA2085CAC3C9C3EF815682` | 华旦 - 富饶之地 | **+393 ms** | 是（`pluginLis:1`） | 直到 3.4 s 未消失 | 1 | 1 | 0 |
| 2（y=505） | `金山之家MV 成立措、勒毛索南卓玛` | `C552DCBA6A86819A54A7C2D9E4046E3D` | 成立措、勒毛索南卓玛 - 金山之家 | **+1165 ms** | 是 | 直到 3.4 s 未消失 | 2 | 1 | 0 |
| 3（y=555） | `章盖糌粑SQ 南措卓玛` | `F274043248D4420D81720141C758979E` | 南措卓玛 - 章盖糌粑 | **+970 ms** | 是 | 直到 3.4 s 未消失 | 3 | 1 | 0 |
| 4（y=605） | `阿则《父母也会变老》SQ 彭毛卓么` | `070B75DF4B2DC47194BC5FAF9EE9BD23` | 彭毛卓么 - 阿则《父母也会变老》 | **+784 ms** | 是 | 直到 3.4 s 未消失 | 4 | 1 | 0 |
| 5（y=655） | `写给环礁的歌VIPSQMV 周毛卡、先巴才让` | `5138AB3FA3197C37E087CE9A17080290` | 周毛卡、先巴才让 - 写给环礁的歌 | **+576 ms** | 是 | 直到 3.4 s 未消失 | 5 | 1 | 0 |

- 5 个 hash **互不相同**且逐行对应（`distinct:5`、`allDistinct:true`）；`lease` 全部 `{id:"[REDACTED_ACCOUNT_ID]", generation:1}`。
- `probe.capture.calls` **逐行单调 +1**（1→2→3→4→5），`rejected` 全 **0**、`reason` 全空字符串，说明每一次右键都经过了被包装的 `openContextMenu`。
- `probe.asked` 全部 **1**：新包里这次一次问准，没有走重试（上一版出现过 `asked:3`）。
- 每一行 `capture.keys` 都是 `OriSongName,FileHash,fileid,userid,timeLength,cover,mvhash` 七个字段。
- 每一行的插件项文本都是宿主原有 4 项之后多出的第 5 项 `添加到播放列表`，其子菜单 5 项 `老歌 / 列表 2 / 列表 3 / 列表 4 / 列表 5`，与面板列表名一致。
- **帧里没有任何一帧出现「插件项从 1 回落到 0」**（`anyGoneBeforeHold:false`）：上一版（95655 B）约 1 s 后自我撤掉的形态在本包**没有复现**。

### 长持有单行（8 s）与截图

脚本 `C:\Users\USER\.codex\scratch\moekoe-7x-batch-tools\d48-hold.mjs`（同样硬前置六文件 + 只读）：

- 右键第 1 行后按 400 / 800 / 1200 / 2000 / 3000 / 4000 / 5000 / 6000 / 8000 ms 九次采样：`pluginLis` 自 t=932806 起恒为 **1**，一直保持到 t=939657（**约 6.8 s**），`active` 恒 `true`、`contextMissing` 恒 `false`、`ctxHash` 恒 `5484366036…`、`calls`/`invocations` 恒 6。
- 截图 `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d48-hold-8s.png`：宿主菜单里第 5 项为 `➕ 添加到播放列表 >`，此时菜单已开了约 8 s。

### 零写入核对（操作前后逐项比）

| 项 | 前 | 后 | 结果 |
| --- | --- | --- | --- |
| `lists` 规范哈希 | `C9CC0481…EFECB` | `C9CC0481…EFECB` | 同 |
| `lists` 字节 | 58406 | 58406 | 同 |
| `covers` 条数 | 335 | 335 | 同 |
| `covers` 中 `url:null` | 1 | 1 | 同 |
| 五列表计数 | 409 / 30 / 16 / 1 / 1 | 409 / 30 / 16 / 1 / 1 | 同 |
| `browsing` / `current` | 1 / 1 | 1 / 1 | 同 |
| `records` 五个 hash | `8A926A2A…` / `52ED380B…` / `1033C3B1…` / null / null | 同 | 同 |
| 队列行数 / 字节 / SHA | 32 / 2092 / `BD5627C0…1F2BAB` | 32 / 2092 / `BD5627C0…1F2BAB` | 同 |
| `img` 三态 | 0 / 0 / 32 | 0 / 0 / 32 | 同 |

`verdict.zeroWrite: true`。这一轮只右键、只读，任何写入都没有发生。

### 新增的观测（本节不下结论）

- **菜单关闭后 `dataset.menu` 不复位**（定性：*诊断元数据不自洽*，**不是缺陷**，记入「已知限制」）：
  - **现象**：左键点空白关掉菜单后，`.context-menu` 节点已消失（`menuCount:0`、`pluginLis:0`），但 `aside.dataset.menu` 仍保留 `active:true, root:true` 与最后一次的 `context`（`5484366036…` 华旦 - 富饶之地），此后 1 / 2 / 4 s 采样都不变。
  - **影响**：**无产品影响**。依据是产品源码里 `dataset.menu` 只有一处——`mv3-writable/isolated.js:867` 的 `box.dataset.menu = JSON.stringify({...})`，且是**写入侧**；全仓（`Get-ChildItem -Recurse -Include *.js,*.mjs` 排除 `test\`）**零读取**。没有任何产品路径消费这个字段。
  - **保留原因**：它是取证用的元数据，方便事后复盘「最后一次右键是谁」；若要修，应在 `menu.hide()` 里把 `active` 清掉，但本票不改。
  - **风险（必须留在已知限制里、不能被忘掉）**：将来若有人开始读 `dataset.menu.active` 来判状态，就会踩到这条陈旧值。
- **每行的帧成对出现（观测噪声，不影响判据）**：每一行都是 4 帧，两帧一组（`menuId` 1&2、3&4、5&6、7&8、9&10），而同一帧里 `menuCount` 恒为 1、插件项 0→1 的两次跳变在同一毫秒。推断是宿主每次右键**新建菜单节点**、旧节点在 `MutationObserver` 回调里仍可见（上一节已记 `.context-menu` 每次右键都新建节点）。按节点 id 缓存插件项的实现要按 id 判，不能假定复用。

### 判定

**【真】通过**：5 行全部出现插件项（延迟 393–1165 ms、本机观测值），`context.hash` 5/5 逐行正确且互不相同，`lease` 正确，`calls` 单调递增、`rejected` 0，插件项**存活到菜单关闭**（3.4 s 窗口无回落；单行 8 s 持有仍在），全程零写入。上一版的 **#41-③（约 1 s 后自我撤掉）在本包未复现**。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（5 行逐帧时间线 + 零写入 + verdict） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d47-observe.json.json` | 59149 | `DE769FE0B7AF7906A6A5AA246A0631F47E5ED361F68DC858A7ADF1962DF23641` |
| dump（同上，汇总 + zero + verdict） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d47-summary.json.json` | 8377 | `605E529D8012D148B8D09CBFF51FA62F587E836FD63C5973D75D72385D1B69AD` |
| dump（8 s 长持有九次采样 + 关菜单后状态） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d48-hold.json.json` | 4637 | `74160A7F937C2FAFBBD4A6EB72A37C4EF224E22894A41D6A21D2A07B7BCC4404` |
| 截图（菜单开约 8 s，第 5 项仍在） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d48-hold-8s.png` | 340537 | `D90269F54858624B82EDF71BAED0A2BD9FBF184B304EEE43B6EB953AE28A9E7E` |

### 观测限制

- 延迟数字（+393 / +1165 / +970 / +784 / +576 ms）是**本机观测值**：同一台机器、同一进程、同一页面，不能外推成阈值；第一次右键前 `dataset.menu` 还是上一轮遗留状态（首帧 `asked:3`、`calls:0`），插件项出现后立刻变为 `asked:1`、`calls:1`。
- 上一节那个教训继续适用：**单点采样会漏掉短命状态**，所以本节改成 MutationObserver 逐帧 + 3.4 s 持有 + 8 s 长持有三重取样，任何一项单独都不足以下结论。
- `lists` 规范哈希含 `browsing`，本节前后都在「列表 2」（`browsing:1`），比对成立。

## 第三轮 · 搜索页右键与「取不到身份的行」（`2b0fd31` / 95957 B）

票：#41。判据（派单原文）：①搜索页结果行右键（此前从未正经验过），等插件项出现或 3000 ms 超时；②**取不到身份的行**必须「无插件项 + `dataset.menu.context` 为空或键不存在 + 无写入」。全程只读：只右键、只读 `dataset.menu` 与 `chrome.storage.local`，不点任何列表项、不写存储、不碰宿主队列。

### 方法

四个脚本都在 `C:\Users\USER\.codex\scratch\moekoe-7x-batch-tools\`，都带同一道硬前置 `D41_EXPECT_FILES`（六文件字节与期望逐项比对，不符 `process.exit(2)`）：

| 脚本 | 做什么 |
| --- | --- |
| `d50-search.mjs` | 导航到 `#/search?q=周杰伦`，对前两条**可命中**的结果行各右键一次，MutationObserver 逐帧 + 3400 ms 持有 + 关菜单后再读 |
| `d51-route.mjs` | 两条路由（详情页 / 搜索页）各做「切路由后 400 ms 首次右键」与「3 s 后第二次右键」 |
| `d52-timing.mjs` | 切到详情页后按绝对时刻 500 / 1200 / 2000 / 2800 / 3600 ms 各右键一次第一行，看失败窗口有多长 |
| `d53-first-click.mjs` | 两条路由 × 两轮，每轮「切走再切回 → 第一击 → 关菜单 → 第二击」，并记每击的 `capture.calls` 前后差 |

每击都记：宿主菜单项文本、插件项个数（帧内最大值与持有结束时值）、`context.hash` / `context.name`、`contextMissing`、`context` 键是否存在、`probe.asked`、`capture.calls` 前后差、帧数。

### 搜索页两行对照（`d50-search.mjs`，页面 30 条结果、行高 71）

| 行 | 行文本（截断） | 点 | 命中 | 宿主菜单 | 插件项（帧内最大 / 3.4 s 时） | `context.hash` | `context.name` | `contextMissing` | `asked` | `calls` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | `发如雪原唱周杰伦4分59秒2005-11-01` | `(308,714)` | `DIV`，行内 | 3 项：添加到歌单 / 分享 / 添加到下一首 | **0 / 0** | `null` | `null` | **true** | 3 | 6 |
| 1 | `晴天原唱周杰伦4分29秒2003-07-31` | `(308,785)` | `DIV`，行内 | 宿主 3 项 + `添加到播放列表` + 5 个列表项 | **1 / 1** | `B3A52A7A958BF0AED0EBFBA2E9A818B7` | 周杰伦 - 晴天 | false | 1 | 7 |

第 3 行（`稻香`，中心 `(308,855)`）`elementFromPoint` **不落在结果行上**（落在播放条区域），未测——这一条只记「未测」，不当结论。

- **搜索页本身是可以注入的**：第 1 行插件项出现并一直持有到 3.4 s，身份 `周杰伦 - 晴天 / B3A52A7A…` 正确。此前 7x5 阶段记的「搜索页结果行整页不注入」**不成立**，本轮撤回该说法。
- 但同一页第 0 行没有插件项，且 `asked:3`（1 次 + 2 次重试）、`calls` 停在 6（**没有 +1**）——这一行的失败原因见下一节，与「这一行没有身份」无关：第二轮再右键同一行就能拿到 `1F7E7659B9FFF4FB6F71562A61BBC25F / 周杰伦 - 发如雪`。

### 判据②的核对：取不到身份的行

- 第 0 行满足全部三项：**无插件项**（帧内最大 0、持有结束时 0）、`dataset.menu.context` **是 `null`**（键存在、值为 null，不是上一首的 hash，`contextMissing:true`）、**零写入**（见下）。
- 关菜单后再读一次：`.context-menu` 节点已消失（`menuCount:0`、`pluginLis:0`），`context` 仍为 `null`、`contextMissing` 仍 `true`——**没有回填旧身份**。
- 因此「取不到身份时宁可不出项、也不留旧 hash」这条在搜索页上成立。

### 本轮新发现的缺陷 #41-④：**路由切换后的第一次右键必定没有插件项**

这是把「搜索页失败」和 d51/d52 串起来之后才看清的形态：失败与「哪一页、哪一行」无关，只与「这一页是不是切换路由后第一次右键」有关。

`d53-first-click.mjs` 两条路由 × 两轮（每轮先切到另一条路由再切回来，保证这一击前一定发生过路由变化）：

| 路由 | 轮次 | 第一击：插件项 | 第一击 `context.hash` | 第一击 `calls` 增量 | 第二击：插件项 | 第二击 `context.hash` | 第二击 `calls` 增量 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 详情页 | 1 | **0** | `null` | **0** | 1 | `5484366036DA2085CAC3C9C3EF815682` 华旦 - 富饶之地 | **1** |
| 详情页 | 2 | **0** | `null` | **0** | 1 | `5484366036…` 华旦 - 富饶之地 | **1** |
| 搜索页 | 1 | **0** | `null` | **0** | 1 | `1F7E7659B9FFF4FB6F71562A61BBC25F` 周杰伦 - 发如雪 | **1** |
| 搜索页 | 2 | 1 | `1F7E7659…` 周杰伦 - 发如雪 | 1 | 1 | `1F7E7659…` 周杰伦 - 发如雪 | 1 |

**4 次第一击里 3 次没有插件项，4 次第二击全部正常**；同一套跑了两遍，两遍结果一致。第一击的 `asked` 恒为 **3**（问满 1 + 2 次重试都拿不到），第二击恒为 **1**。

决定性的是 `calls` 增量：**第一击 `0`、第二击 `1`**。`capture.calls` 只可能由我们自己包装过的 `openContextMenu` 增加，所以「第一击 = 0」说明**宿主这次右键根本没有经过我们的包装**——不是「包装被调用但载荷里没 hash」（那种情况 `calls` 会 +1 且 `capture.reason` 会有值，本轮 `rejected` 全程 0）。`d51-route.mjs` 两次第一击也是同一形态（详情页 `calls` 停在 7、搜索页停在 8，第二击各 +1）。

`d52-timing.mjs`（切到详情页后按绝对时刻右键同一行）给出失败窗口的边界：第一次（实际 ≈6.9 s 时）`pluginLis:0`、仍是上一次搜索页留下的 `1F7E7659…`；之后 18.6 / 30.3 / 42.1 / 53.8 s 四次全部 `pluginLis:1`、身份正确 `5484366036…`。即**失败只发生在「这一页的第一次」，不是「前几秒」**——一旦有过一次成功，后续每次都正常。

代码侧的对应关系（供 #41 设计方核对，本节不据此下结论）：`capability-main.js:686-730` 的 `installMenuCapture` 把包装装在「当前组件树里找到的那个 `ContextMenu` 实例」上，每次安装还会 `releaseMenuCapture(other)` 把其它实例上的包装撤掉（`capability-main.js:696-699`）；触发安装的路径只有两条——`capability-main.js:572` 的 `context` 动作（即隔离层在菜单出现后才来问身份）与 `capability-main.js:736-747` 的 500 ms 轮询，而**轮询在第一次装成功后就把定时器清掉了**（`capability-main.js:739`、`:744`）。按这个结构，换路由后新页面的 `ContextMenu` 要等到「菜单已经开出来、隔离层来问身份」时才被装上，而这一问发生在宿主已经调用过 `openContextMenu` 之后——所以第一击必然丢，且丢法与实测的 `calls` 增量 0 一致。

### 零写入

`d53` 前后各读一次（`d50` 独立同法核对，结论相同）：

| 项 | 前 | 后 |
| --- | --- | --- |
| `lists` 规范哈希 | `C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB` | 同 |
| `lists` 字节 | 58406 | 58406 |
| `covers` 条数 / 其中 `url:null` | 335 / 1 | 335 / 1 |
| 五列表计数 + `browsing` + `records` | 409/30/16/1/1、`browsing:1`、`[拯救, 等一分钟, 向日葵的微笑, null, null]` | 同（`summarySame:true`） |
| 队列 行数 / 字节 / SHA | 32 / 2092 / `BD5627C0E49C6F4E3CAF495242C1C0E9105039237EAE501F22AB47C6511F2BAB` | 同 |
| `img` 三态 | 0 / 0 / 32 | 0 / 0 / 32 |

`zero.unchanged: true`。本轮只右键、只读，任何写入都没有发生。

### 判定

- 判据①（搜索页右键）：**【真】可以做，但只在该页第二击之后**——第二击起插件项正常、身份正确（`1F7E7659… 周杰伦 - 发如雪`）；第一击落在 #41-④ 里。
- 判据②（取不到身份的行）：**【真】成立**——无插件项、`context` 为 `null`、关菜单后不回填、零写入。
- 缺陷 **#41-④「路由切换后第一次右键必定没有插件项」**：4 次第一击 3 次复现、第二击 100% 正常、两轮独立跑一致、`calls` 增量为 0 可证明「包装当时不在位」。已交回 #41 原设计代理修，**修完需复验**（复验至少要覆盖：换路由后第一击、keep-alive 来回切、第一次点搜索页、以及 `asked` 是否仍为 3）。

### 观测限制

- 「第一击 / 第二击」里的「击」是按 CDP 真实输入算的（`Input.dispatchMouseEvent`，`isTrusted:true`），不是页内 `dispatchEvent`；但两次之间我固定左键点 `(760,150)` 空白关菜单，这一步本身会不会触发宿主重画、从而影响第二击的成功率，本轮没有分离。
- 搜索页只测了前两条能命中的行；第 3 行的中心点落在播放条上（`hitInRow:false`），**未测**，不能算「这一行也失败」。
- `d52` 的「绝对时刻」实际漂移很大（500 → 6.9 s、1200 → 18.6 s…）：每次右键后能力往返会把渲染进程的 `Runtime.evaluate` 排到后面（上一节已记同一现象），所以 `d52` 只能读作「第一击失败、之后全部成功」，**不能**读成「失败窗口约 6.9 s」。
- 第一击失败时 `dataset.menu` 有时是 `null`（`d53`），有时残留上一次的身份（`d51` 详情页读到 `B3A52A7A…` 周杰伦 - 晴天、`d52` 读到 `1F7E7659…` 发如雪）。后者不是「把旧身份注入」，因为同一击没有插件项——但两个脚本读到的残留形态不同，说明「菜单关掉后 `dataset.menu` 不复位」（第二轮已记的观察①）会让第一击的取证读数不稳定；判「有没有插件项」不受影响（帧内最大值与持有结束时值都是 0）。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（搜索页两行逐帧 + 零写入 + verdict） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d50-search.json.json` | 14440 | `9EE722461DF76C92198032ACCDD3A5FBA8B831D802C106C9737C72607A99F6A8` |
| dump（同上，汇总） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d50-search-summary.json.json` | 3797 | `FC762584AEEBB5CEBDDFCF2231D3A3EC179688F89FC6F12E4C10B21F57618E18` |
| dump（两条路由首击/第二击） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d51-route.json.json` | 5316 | `E89B4C32C4DEDBA39F7050B89B85DFA6CE4D6EE211832F2095D52340F2D4EC6C` |
| dump（切路由后按时刻扫） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d52-timing.json.json` | 5011 | `58B01F93BCA4B195D59064C441894B266F9D74F82140526BE22FB2A4C72E16F2` |
| dump（两路由 × 两轮首击对照 + `calls` 增量 + 零写入） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d53-first-click.json.json` | 20257 | `63635A25F4760F8B57090B69D62511B31C29A22AF39D57885F21E941844ED7A5` |
| 截图（搜索页第 0 行：无插件项） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d50-search-row0.png` | 204702 | `3F235C8A9A16D64A9751C2B124C3AB3BC0EFF80F4CF9BDA0186464FD57E4EEC6` |
| 截图（搜索页第 1 行：插件项在） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d50-search-row1.png` | 234130 | `7D8F896C32822C2D4E66C293B60F13F5BCCD2BB2422F5F11F1AEAAF022E89FD5` |
| 截图（详情页首击：无插件项） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d51-detail-first.png` | 236703 | `07E4C2203642EFA0A67675858AC12395E721CBF0A7C8458D0C984CAD164489A1` |
| 截图（详情页第二击：插件项在） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d51-detail-second.png` | 328803 | `F23D3B285B2AF3B4384EE1A42BEE2609A9E814490DCB650D83C7EF682DB15806` |
| 截图（搜索页首击：无插件项） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d51-search-first.png` | 184023 | `F3CA4E096A1EA72D4694AD2C7124635D481613819119C2AB7D6BA65AA7444B67` |
| 截图（搜索页第二击：插件项在） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d51-search-second.png` | 236525 | `C57D2BD62C6EC8FFBEF984FDD5E1B75D2A621560BD8E9EEF7A3040E923D2BAB0` |
| 截图（d52 第一次：无插件项） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d52-at500.png` | 253244 | `72C2B5B099824BB63CA98088B67C585E69EF284FD3AF81281609D48DD86292E7` |
| 截图（d53 详情页 r1 首击：无插件项） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d53-detail-r1-first.png` | 259766 | `2AB489467597306F2CECAFED52F317202C905EE3627B6C737C6523328A25620F` |
| 截图（d53 详情页 r1 第二击：插件项在） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d53-detail-r1-second.png` | 328803 | `F23D3B285B2AF3B4384EE1A42BEE2609A9E814490DCB650D83C7EF682DB15806` |
| 截图（d53 搜索页 r1 首击：无插件项） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d53-search-r1-first.png` | 185097 | `636C7760FF673C1294561CC419D175D61A5435E24F7133B52CEDB7EF2EDB0D25` |
| 截图（d53 搜索页 r2 首击：正常） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d53-search-r2-first.png` | 178470 | `FA77AEE05A2D3448B771959A9A49F48C43DE9D0736CFB12F067A8BCB2B73BAF8` |

`d53-first-click.json.json` 的哈希是**重跑那一遍**的文件（两遍跑出同样的 3/4 形态；第一遍的副本为 20257 B / `8DA274259E0E7F925765E685939DB90708E4EF5C3E421493E2DE5973CF7BF06C` 已被覆盖，此处只作注记，不作为证据）。

## 第四轮 · 贴底右键的子菜单溢出：现场几何（2b0fd31 / 95957 B）

> 触发原因：用户在真机报告「偏底部右键，子菜单还是超出屏幕」。本轮**只读取证**，不改代码、不点任何列表项。

### 环境与方法

| 项 | 值 |
| --- | --- |
| 被测包 | 95957 B / `328FB389676DF506457C1EFEDD6D75D46DD1E33663E2D79F92D6916D62485322`（`capability-main.js` 49598 `DA2FB1B0…`、`isolated.js` 67788 `157B1C1B…`、`lists-bundle.js` 97673 `3816C815…`、`manifest.json` 783、`panel.css` 12037、`worker.js` 38033） |
| 页面 | `#/PlaylistDetail?global_collection_id=collection_3_370528631_311_0`（雪藏秘境：藏歌之声，94 首） |
| 视口 | `innerHeight 912`、`devicePixelRatio 1.25` |
| 滚动容器 | `MAIN.app-main-scroll`（`scrollHeight 3609 / clientHeight 912 / max 2697`）——**不是 document**；`window.scrollBy` 对它无效 |
| 右键方式 | CDP 受信输入（`Input.dispatchMouseEvent` mouseMoved → mousePressed → mouseReleased，`button:'right'`），落点 `x=300` |
| 插件项等待 | 每 180 ms 轮询，≤3200 ms；读到 `li[data-moekoe-online-menu]` 即为出现 |
| 悬停 | CDP `mouseMoved` 到插件项矩形中心，再等 700–800 ms 读我方子菜单 |

**「最靠下的可见行」怎么找**：按 `elementFromPoint(300, y)` 从 y=150 步长 2 扫到 y=830（播放条上沿），取 `.track-title-container`（`width≥200 && height≥20`），`top` 相差 <5 px 视为同一行。滚动扫描（`scrollTop` 0→2550 步长 150）结果：`v=0` 最低行 y=814「阿龙洛VIPHQ」；`v=150/300/450` 最低行依次换成阿若耶HQMV / 夏日女神SQ / 梦中情人SQMV，bottom 都还是 825；`v=600` 起最低行掉到 714/563/414；**`v≥1050` 起命中 0 行**（虚拟列表滚过头后不再渲染可见行）。所以「最贴底」这一格只能在 `scrollTop=0` 上做。

### 五个贴底行的几何（`d62-clamp.json`）

| 行 top | 行文本 | 宿主菜单 rect（内联 top） | 插件项 rect | 中心点 `elementFromPoint` | 我方子菜单 `display` | 我方 `inlineTop` | 我方子菜单 rect | 我方 `overflowBottom` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 802 | 阿龙洛VIPHQ | 745–903（`744.8px`） | 863–902 | `IMG`（播放条封面） | `none` | `""` | 0–0 | — |
| 752 | 悲喜与共SQMV | 706–903（`705.6px`） | 863–902 | `IMG` | `none` | `""` | 0–0 | — |
| 702 | 挤奶歌HQ | 714–872（`714px`） | 832–872 | `IMG` | `none` | `""` | 0–0 | — |
| 652 | 写给环礁的歌… | 664–862（`664px`） | 822–861 | `IMG` | `none` | `""` | 0–0 | — |
| 602 | 阿则《父母也会变老》 | 614–772（`614px`） | 732–772 | **`LI`（插件项自身）** | **`block`** | **`-27px`** | **705–903** | **−9（在视口内）** |

前四行我方子菜单**从未展开**（`display:none`、`styleAttr` 恒为 `display: none;`、5 个 `li[data-moekoe-list]` 的 rect 全 0、命中全是 `HEADER.app-header`）——原因是插件项矩形的中心点被**播放条**占住了（命中 `IMG`），`mouseenter` 根本没有送到插件项上。

第五行（y=602）是唯一能真正展开的一行：`fitInViewport` **确实跑了**——我方 `ul` 的内联样式被写成 `display: block; top: -27px;`（`732 − 27 = 705`），子菜单 705–903 整体收进视口（`overflowBottom = −9`），5 项 rect 依次 706–745 / 745–785 / 785–824 / 824–863 / 863–902。**但末两项仍然不可点**：`elementFromPoint` 在第 4 项中心命中 `DIV.player-bar`、第 5 项中心命中 `DIV.artist`（`self=false`），前 3 项 `self=true` 可点。

我方 `ul` 的固定样式（`display:none` 时也读得到）：`computedMaxHeight 320px`（CSS 写死，非内联）、`computedOverflowY auto`、无内联 `max-height`；5 项实际只要 196 px（`scrollHeight 196 = clientHeight 196`），所以这一次的溢出与「高度撑爆」无关。

### 宿主自己的子菜单确实溢出（同一位置，`d61-overflow3.json`）

在同一个贴底行（y=814）上把鼠标移到**宿主的**「添加到歌单」项：

| 项 | 值 |
| --- | --- |
| 宿主子菜单 rect | **786–983**（`innerHeight` 912 → 超出 71 px） |
| `inlineTop` / `inlineMaxHeight` / `styleAttr` | `""` / `""` / `""`（**宿主完全没做视口夹取**） |
| `class` / `display` | `submenu` / `block` |
| 5 项 rect | 默认收藏 786–826 / 我喜欢 826–865 / 苏音唯美，爱泷不悔 865–904 / 北京欢迎你 904–943 / 考研数学必考曲目 943–982 |
| 超出视口项数 | 5 项里 2 项（904–943、943–982）整块在 912 之下 |

### 为什么「夹进视口」还是点不到：层叠上下文

`d63-stack.json` 在插件项中心（383, 883）读到的命中链：

```
IMG（rect 840–904，播放条封面）
→ DIV.album-art（842–902）
→ DIV.player-bar（832–912）
→ DIV.player-container（830–912，position fixed，z-index 98）
→ DIV → DIV → BODY → HTML
```

而 `.context-menu` 自己的计算样式是 `position: fixed; z-index: 1000`，**挂在 `DIV.detail-page` 下**，`detail-page` 的祖先 `DIV.page-route-view` 带 **`will-change: opacity`**（`rect 80–3459`，`position static`，`z-index auto`）。`will-change: opacity` 会建立层叠上下文，于是菜单那 `z-index: 1000` **只在 `page-route-view` 内部有效**；对 `player-container`（z-index 98，与 `page-route-view` 同级或更外层）来说，整个 `page-route-view` 子树都在它下面。这就是为什么菜单矩形明明在视口内（903 < 912），鼠标也点不到下面那两项。

### 三问的直接回答

1. **超出屏幕的是谁**：真机上「超出屏幕」的那块是**宿主自己的子菜单**（786–983，超 71 px，宿主不做任何夹取）；我方子菜单在贴底行**根本没有展开**（`display:none`），不存在「我方子菜单超出」的现场。
2. **我方 `fitInViewport` 跑没跑**：**跑了**。唯一能展开的那一行（y=602）内联 `top: -27px` 被写入，子菜单 rect 被夹进 705–903（`overflowBottom = −9`）。底部四行没跑，是因为**插件项自己先被播放条盖住**，`mouseenter` 没触发，子菜单从未 `display:block`。
3. **跑了仍超是不是量时高度为 0 / 夹完又被撑高**：**都不是**。`scrollHeight === clientHeight === 196`（高度是真实的），夹取后 rect 就在视口内；不可点的是**层叠顺序**——`.page-route-view` 的 `will-change: opacity` 把菜单的 `z-index:1000` 关在子层叠上下文里，播放条（`z-index:98`，fixed，830–912）依然压在菜单下沿之上。

### 判定

**「#44 的修法没生效」这个说法不成立，但用户的报告是真的，且根因有两个、都不在 #44 覆盖范围内。**

| 编号 | 面 | 现象 | 层级 | 归属 |
| --- | --- | --- | --- | --- |
| #44-① | 贴底行右键 | 插件项自己落进播放条区域（`863–902` 中心命中 `IMG`），`mouseenter` 收不到，我方子菜单永远不展开 | 几何：宿主把菜单翻到光标上方后仍与播放条重叠 | 插件侧（`#44` 修法只夹子菜单，没夹菜单本体/插件项） |
| #44-② | 子菜单展开后 | 子菜单已夹进视口（`705–903`），末两项仍命中 `DIV.player-bar` / `DIV.artist` | 层叠：`.page-route-view { will-change: opacity }` 建立层叠上下文，菜单 `z-index:1000` 被关在里面，低于 `player-container z-index:98` | 插件侧（要改菜单的挂载点或提升层级策略） |
| 宿主 | 宿主「添加到歌单」子菜单 | 786–983，超视口 71 px，无内联 `top`/`max-height` | 宿主自身未做视口夹取 | **宿主**（不归本插件；用户看到的「超出屏幕」很可能是这个） |

三条都**未修**，需另开票；本票（#41）只验右键身份，不改这几处。

### 写入核对（**注意：本轮队列被宿主自己改了，不能写「零写入」**）

- **插件存储未变**：本轮结束后 `moekoe-multi-playlist:lists` 仍是 `C9CC0481…` / 58406 B / `[409,30,16,1,1]` / `browsing 1` / `records [拯救, 等一分钟, 向日葵的微笑, null, null]`、`covers` 335 —— 与第三轮结束时逐字节相同（`d64-verify`：`sha C9CC0481…`、`counts [409,30,16,1,1]`）。
- 本轮动作只有 CDP 右键（`mousePressed/mouseReleased` 右键）与 `mouseMoved` 悬停，**没有点任何 `[data-moekoe-list]`、没有写 `chrome.storage.local`**。
- **但宿主队列从 32 行变成 33 行**：新增 `26\t76E1ECB9806973E376122C107087B06A\t33\tundefined\t悲喜与共`（插在第 26 个位置），其余 32 行顺序与内容不变；指纹 `32 行 / 2092 B / BD5627C0…` → `33 行 / 2153 B / A143DB2867DD3A79F88A1B10543E7F9ABDC922EABCB2882C37238F810EA29E05`。同时 `current_song` 从「红尘误此生」变成「亲爱的你啊」，`main.log` 在 11:53:16 / 11:56:30 / 11:59:33 / 12:03:20 各有一次 `/privilege/lite` + `/song/url` + `/user/listen/report` + `/song/climax?hash=…` 的完整播放周期 —— 即**宿主在这一小时内自己在连续播放并自行插入了一条**（与前几轮「宿主插入 id 32 于索引 3」同型）。
- 因此本节只能说**「本节的取证动作没有写入队列，插件存储零变化」**；队列那一行变化**归因于宿主自身播放**，不是本节的右键/悬停造成（依据：32 行内容与顺序全同、只多一条且 `id` 为新的 33、时间上与 `main.log` 的播放周期吻合）。这条归因是**推断**，没有做「不右键只等待同样时长」的对照实验来排除。

### 观测限制

- 只有 `scrollTop=0` 能拿到「最贴底且可右键」的行；`scrollTop≥1050` 后虚拟列表不渲染任何行，无法在「真正滚动到底」的位置取证，所以「滚到列表最底再右键」这一场景本轮**未覆盖**（滚到底拿到的是空列表）。
- `scrollTop 600–900` 区间最低行会跳到 714/563/414，说明虚拟列表在滚动中会重排；这些位置的几何没有逐个记录。
- 我方子菜单的 `max-height` 是 CSS 里的 `320px`，本轮 5 项只用 196 px，**「列表多到超过 320 px 时会不会出现滚动条」未验证**。
- `will-change: opacity` 是宿主的样式，本轮只读了计算值与命中链，没有做「移除该属性后是否可点」的对照实验，所以「层叠上下文导致不可点」是**命中链推断**，不是消融验证。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（5 个贴底行的右键/悬停几何 + 我方子菜单逐项命中） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d62-clamp.json` | 21151 | `8F57304A4FD7BC4E565EF066CC87EE0DAC247C3330A19504224CA0F942E9ABA7` |
| dump（同一行：我方子菜单 + 宿主子菜单 + 滚动扫描） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d61-overflow3.json` | 5001 | `4CC1BE9C88F4F9D8E2DE32B86E498B0E0DB300D6199645F92537270E7C1F6B91` |
| dump（命中链 + 播放条/路由容器/菜单的计算样式） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d63-stack.json` | 2404 | `415EB8B1380A53399E264C403DFA2B0DB7D4CEEF3EE981EDF02A3785A18172D5` |
| dump（滚动容器与 max 值、第一轮贴底探针） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\d59-overflow.json` | 25158 | `9AF7F484B4B559E40FDA829D8C333466AC3D0C24C0EA523E43BEAC67418F28BD` |
| 截图（y=602：我方子菜单展开并夹进视口，末两项在播放条下） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d62-614.png` | 331160 | `C5B66DEB0A1D3146ED2FD93132BC497DA0F8D20C918766E31223DD5B7A0EB409` |
| 截图（y=802：贴底行，插件项被播放条盖住，我方子菜单未展开） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d62-814.png` | 320744 | `E2FC6A07856647F4660FE75BEC288D9D9270622ED5739A165283EE668CE29C97` |
| 截图（同一行悬停宿主「添加到歌单」：宿主子菜单溢出 71 px） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d61-host-802.png` | 320051 | `53716EFC07BB2275C94F8D2CFBCDF194AE351BB8954E7061305F00254E6B435E` |
| 截图（y=602 我方子菜单同上，另一帧） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\d62-664.png` | 324859 | `8738E04C8BAF7D45D4B2FBA72D52A90BFA67C82BA6E2437CC2BB0ECE7CE39733` |

## 第五轮 · 最终包（99100 B）安装与装后零写入

### 装包

| 项 | 值 |
| --- | --- |
| ZIP | `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`，**99100 B** / `6834D20EC8DDCFDF7F5E3A6DB4B1194979B8CA90EC33E17936A8B9387F2510F4`（与派单值一致） |
| 解包位置 | `C:\Users\USER\.codex\scratch\moekoe-final-tools\zipx\moekoe-multi-playlist\` |
| 备份 | `C:\Users\USER\.codex\scratch\moekoe-final-backup\`（`plugin-dir\` 六文件 + `MANIFEST-backup-sha256.txt` 511 B / `7D346B5DF39F68215F9839BD5D6CD8A5E89BC8371CB542278AC99EA3ED25129F` + `RESTORE.md` 2817 B / `61984FA50F61445AA96DC95849FFBA0470156723963E1B8C5235CAE7C380B283`） |
| 退出 | 对主窗口 hwnd `17373798` 发 `Ctrl+Q`（`sendKeys ^q`）→ 5 s 内带「酷狗音乐概念版」的进程 **0**、CDP 9333 拒连；`main.log` 13:34:07 四条 `卸载插件: 多播放列表` / 累计听歌时长 / Smart Artist Search / `插件 IPC 处理程序已注销`。**没有按路径杀进程。** |
| 覆盖 | 六文件复制到 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\`，逐文件 `ReadAllBytes` + `SequenceEqual` 与 ZIP 解包件比对 **ALL_EQUAL=True** |
| 重启 | `Start-Process ... -ArgumentList '--remote-debugging-port=9333'`；`main.log` 13:36:28 `插件 IPC 处理程序已注册` + `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`（另有累计听歌时长、Smart Artist Search 两条，非本任务安装，全程只读未动） |
| 新 page target | `B58242447F778C743CDBCAEC6A7C6A4A`（重启前为 `5C3E81576EE12C68CF902A2455E0C603`） |

装后落盘六文件：

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `capability-main.js` | 51552 | `072DD5304BE2E5A371370AB1E3F97F8B0E63EA3DA9CD64DDDD678F0286F9757E` |
| `isolated.js` | 67788 | `157B1C1B2ED5EA4E5A1B99514343DF150EB2BD504E46CB99B689803E95211E82` |
| `lists-bundle.js` | 104895 | `3AC758EF67AA056D659D3CE4A5C5291853AC7CEACE9D1392B224CF8D83254A32` |
| `manifest.json` | 783 | `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766` |
| `panel.css` | 12037 | `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB` |
| `worker.js` | 38033 | `3213B3AA68EB89B7DEDC9F55406D6F432851F197A28CE4978BF71B662B42ABC7` |

拍单里 `lists-bundle.js` 期望 104895、`isolated.js` 期望 67788、`capability-main.js` 期望 51552 —— 三项都对上（`manifest`/`panel.css`/`worker` 与前几轮同）。

### 装后七项与装前逐项比：**全部相同**

| # | 项 | 装前（13:33） | 装后（13:37） | 同否 |
| --- | --- | --- | --- | --- |
| 1 | `lists` 规范哈希 | `C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB` | 同左 | ✅ |
| 1 | `lists` 字节 | 58406 | 58406 | ✅ |
| 2 | `covers` 条目数 / `url:null` 数 | 335 / 1 | 335 / 1 | ✅ |
| 3 | 五列表计数 | `[409,30,16,1,1]`（老歌 / 列表 2 / 列表 3 / 列表 4 / 列表 5） | 同左 | ✅ |
| 4 | `browsing` | 1 | 1 | ✅ |
| 5 | `records` 五槽 | 拯救 `8A926A2A…` / 等一分钟 `52ED380B…` / 向日葵的微笑 `1033C3B1…` / null / null | 同左 | ✅ |
| 6 | 宿主队列 | 33 行 / 2153 B / `A143DB2867DD3A79F88A1B10543E7F9ABDC922EABCB2882C37238F810EA29E05`，img 三态 0/0/33 | 同左 | ✅ |
| 7 | 日志「成功加载插件: 多播放列表」 | —（退出时已卸载） | 13:36:28.883 出现，id `doiejbiaefndbbonfdbfgiefgalocnhk` | ✅ |

**为什么队列是 33 行而不是上一轮记录的 32 行**：上一轮（第四轮）取证期间宿主自己在连续播放并插入了一条（`id 33 悲喜与共`，见第四轮「写入核对」节）。本轮装前装后都以 **33 行 / 2153 B / `A143DB28…`** 为基线，装包本身对队列零改动（装前装后指纹逐字节相同）。

### 一处探针假象（记下来避免误判）

装后第一次读面板时 `data-ready` 被我按 `JSON.parse(ready).ok === true` 判成 `false`，看着像「插件没就绪」。实际读到原文是：

```json
{"accountId":"[REDACTED_ACCOUNT_ID]","instance":"9a3288ea-...","lists":[{"index":0,"name":"老歌","count":409,"record":"8A926A2AA287530489A32F842EDA9CEF"},...],"imported":null}
```

**这个包（99100 B）的 `dataset.ready` 里根本没有 `ok` 键**（95957 B 包有 `ok`）——`ok === true` 恒为 `false` 是探针写法过期，不是插件故障。面板本体正常：`.moekoe-panel__songs > div` 30 行、五个列表表头 `老歌 (409)` / `* > 列表 2 (30)` / `列表 3 (16)` / `列表 4 (1)` / `列表 5 (1)`、`aside` 一个、`.moekoe-panel` 一个。后续各轮改用「读 `lists` 数组与行数」判断就绪，不再用 `ok`。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（装前七项 + 队列逐行） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\final-pre-install.json` | 3674 | `3007704CA0BFB9826FBC626694B9850701037D0ABD627317F49F46FC7FD410D2` |
| dump（装后七项 + 队列逐行 + aside） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\final-post-install.json` | 3494 | `EFC4FF3379F9FC636A3D4BBFC86ECFF7B05E2BFEA67E9BD1ED6866662E50D945` |
| dump（队列逐行文本，装前=装后同哈希） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\final-pre-queue.json` / `final-post-queue.json` | 2420 | `E46DB9C895EB4492CF46EA0A67680DDD4752471F8A704B6A3126A0597D84E21B` |

（两个 dump 的文件名以 `x-lib.mjs` 的 `dump()` 实际落盘名为准，本轮实测该函数**会无条件追加 `.json`**：传 `final-pre-install` 得到 `final-pre-install.json`。）

## 第六轮 · #49 换路由后第一击（99100 B 最终包）

**判定：通过。** 两条路由各一轮，切回歌单详情页后的**第一次**右键就带 `[data-moekoe-online-menu]`，且 `capture.calls` 增量为 **+1**（上一版 95957 B 包在这里是 **0**，正是本票要证的东西）。

### 方法

- 包：`moekoe-multi-playlist-1.0.0.zip` = **99100 B / `6834D20EC8DDCFDF7F5E3A6DB4B1194979B8CA90EC33E17936A8B9387F2510F4`**（见上一轮），六文件 capability-main 51552 / isolated 67788 / lists-bundle 104895 / manifest 783 / panel.css 12037 / worker 38033；脚本硬前置 `D41_EXPECT_FILES` 逐字节校验（不符 `exit(2)`）。
- 路由：A = `#/PlaylistDetail?global_collection_id=collection_3_370528631_311_0`（8 行可渲染，行高 50）；两轮的"别处"分别是 `#/library`、`#/discover`。切走 1300 ms、切回 1900 ms 后立刻右键。
- 目标行：两轮都取扫描到的**第一可见行**「富饶之地HQMV 华旦」（`elementFromPoint(300,y)` 命中 `.track-title-container`，坐标取行左 +120、行垂直中心）。
- 计时：右键**前**注入页内取样器——`document.addEventListener('contextmenu', …, true)` 记 `ctxEvent`，`MutationObserver(document.body,{childList,subtree,attributes})` 每帧记 `.context-menu` 数量与 `li[data-moekoe-online-menu]` 数量，`firstMenu` / `firstPlugin` 取首次非零帧的 `performance.now()`。所有时间都是**页内单调时钟**，不经过 CDP，所以不受能力往返阻塞影响。
- `capture.calls` 来源：`aside[data-moekoe-writable].dataset.menu` 的 `probe.invocations` / `probe.capture.calls`（右键后等 3000 ms 再读，让 dataset 写完）。
- 每轮除首击外再做一次**对照第二击**（关菜单后同一行再右键），用来确认计数器正常单调递增、间隔正常。

### 两轮实测

| 轮 | 切去的路由 | 首击：宿主菜单出现 | 首击：插件项出现 | 首击有插件项 | `calls` 基线 → 首击后 | **增量** | `context.hash` / `name` | `contextMissing` / `asked` | 对照第二击：延迟 / `calls` 增量 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r1 | `#/library` | +2 ms | +1030 ms | 是（1 项） | 无 dataset → 0 → **1** | **+1** | `5484366036DA2085CAC3C9C3EF815682` / 华旦 - 富饶之地 | `false` / 1 | 886 ms / 1→2（+1） |
| r2 | `#/discover` | +1 ms | +855 ms | 是（1 项） | 2 → **3** | **+1** | `5484366036DA2085CAC3C9C3EF815682` / 华旦 - 富饶之地 | `false` / 1 | 1084 ms / 3→4（+1） |

补充读数（同一 dump）：

- 首击 `.context-menu` 里 `li` 数 = **5**（宿主 4 项 `添加到歌单 / 播放MV / 分享 / 添加到下一首` + 插件 1 项 `添加到播放列表`），插件项文本实测含 5 个列表名（`添加到播放列表老歌列表 2列表…`）。
- `probe.capture.rejected` 两轮首击都是 **0**，`probe.capture.keys` = `OriSongName,FileHash,fileid,userid,timeLength,cover,mvhash` —— 即包装确实拿到了宿主传进来的 song 对象，不是"没载荷"。
- `probe.asked` = **1**（两轮首击、两轮第二击都是 1）：即使取不到身份也不会走到重试分支，说明身份是**第一次问就有**。

### 与上一版（95957 B）对照

| 指标 | 95957 B（#49 未修） | 99100 B（本轮） |
| --- | --- | --- |
| 换路由后首击有插件项 | **无**（`pluginLisMax:0`） | **有**（两轮都有） |
| 首击 `capture.calls` 增量 | **0**（`callsDelta:0`，宿主这次右键没经过包装） | **+1**（两轮） |
| 首击 `context` | `null`，`contextMissing:true` | 正确 hash+name，`contextMissing:false` |
| 首击 `asked` | 3（1 次 + 2 次重试） | **1** |
| 插件项延迟 | 无（不出现） | 855 ms / 1030 ms |

即：上一版是"包装没装上 → 隔离层问到的是空身份 → 三项重试也拿不到 → 按设计不出插件项"；本轮包装在首击前就已就位，增量 +1 直接证明宿主那次右键走了被包装的 `openContextMenu`。

### `dataset.menu` 的 `contextMissing`（父代理要求区分两种失败）

两轮首击读到的 `dataset.menu` 都是 `active:true`、`contextMissing:false`、`context` 为正确身份、`probe.ok:true`、`probe.asked:1`。因此本轮的"有插件项"不是靠重试补救出来的：**不存在"包装没装"**（calls 增量 +1）**也不存在"重试没拿到身份"**（asked 恒 1）。

### 观测限制

1. 855 / 1030 / 886 / 1084 ms 都是**本机观测值**（dpr 1.25、视口 1536×912、Electron 42.11.18 / moekoe 1.7.2），不能当跨机常数；宿主菜单本身在 contextmenu 后 1–2 ms 就出现，延迟全在"问身份 + 插节点"这一段。
2. 计时起点是**页内 capture 阶段**的 `contextmenu` 事件，若将来宿主改在 capture 之前拦截，起点会偏。
3. 两轮都只做了「切走 → 切回 → 首击」这一种形态；**keep-alive 来回切、冷启动（整页 reload）后首击**本轮未覆盖，不据此下结论。
4. r2 的 `calls` 基线 2 是 r1 留下的 `dataset.menu`（`active:true` 残留，见第四轮"诊断元数据不自洽"那条已知限制），所以 r2 的增量是按「首击后读数 − 首击前读数」算的，不是从 0 起算。
5. 每轮首击都已落一张截图，第二击只有读数没有截图。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（两轮首击/第二击全部读数） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\f49-first-click.json` | 8399 | `5C0810C2575ECDA722812254C00673A355CDB7972D0BBD00B398DEE1C486572F` |
| 截图（r1 首击菜单展开） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f49-r1.png` | 339550 | `49A08B8F2AE0280B311EA1228BE7F61E246B3AB93AC0FDA90EC0505A1E4E53F7` |
| 截图（r2 首击菜单展开） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f49-r2.png` | 267159 | `2B0E8FA679D35ACD5CBB5813BF585E998127C0C54F4B8FCBDD04F44E727EAD64` |

## 第七轮 · #41 五行身份复验（99100 B 最终包）

**判定：复验通过（覆盖同页连续右键 5 行；跨路由首击不在本格，见第六轮）。** 同一歌单页、同一窗口、**不切页**，连续右键 5 个不同行：**5 个 `context.hash` 互不相同且与各自行曲名逐一对得上**；每行 `capture.calls` 增量都是 **+1**；插件项出现后**持有到 3400 ms 读数时仍在**（`pluginAliveAtEnd` 全 true），**没有任何一帧从 1 回落到 0** —— 上一版"约 1 s 后自己撤掉"的 #41-③ 在本包未复现。

### 方法

- 包与设备同第六轮：99100 B `6834D20E…`，page target `B5824244…`，六文件 51552/67788/104895/783/12037/38033（脚本硬前置 `D41_EXPECT_FILES` 逐字节校验）。
- 页面：`#/PlaylistDetail?global_collection_id=collection_3_370528631_311_0`，扫到 8 行可见，取**前 5 行**（`elementFromPoint(300,y)` 命中 `.track-title-container`，`width>=200 && height>=20`，坐标 = 行左 +120、行垂直中心）。
- 每行流程：注入页内取样器（capture 阶段 `contextmenu` 记起点 + `MutationObserver` 记 `.context-menu` 与 `li[data-moekoe-online-menu]` 的**状态变化帧**，只在值变化时入日志）→ CDP 受信右键 → **持有 3400 ms** → 读取样器与 `aside.dataset.menu` → 截一张图 → 断开取样器 → **左键点空白 `(760,150)` 关菜单**（宿主菜单不响应 Escape）。
- 回落判定：取 `firstPlugin` 之后、读数之前的全部帧，只要有 `n === 0 && menus > 0` 就记 `fallback:true`。本次 5 行**一次都没出现**。
- 计数器：`probe.capture.calls` 是 MAIN 侧累加值，本会话起点 4（第六轮两次首击 + 两次第二击留下的），所以按「本行读数 − 上一行读数」算增量。

### 五行逐行读数

| # | 行文本 | `context.hash` | `context.name` | 宿主菜单出现 | 插件项出现 | `calls` 累计 / 增量 | `asked` | `contextMissing` | 回落帧 | 3400 ms 时仍存活 | `rejected` | 截图 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 富饶之地HQMV | `5484366036DA2085CAC3C9C3EF815682` | 华旦 - 富饶之地 | +2 ms | **+705 ms** | 5 / **+1** | 1 | `false` | 无 | 是 | 0 | `f50-row0.png` |
| 1 | 金山之家MV | `C552DCBA6A86819A54A7C2D9E4046E3D` | 成立措、勒毛索南卓玛 - 金山之家 | +1 ms | **+421 ms** | 6 / **+1** | 1 | `false` | 无 | 是 | 0 | `f50-row1.png` |
| 2 | 章盖糌粑SQ | `F274043248D4420D81720141C758979E` | 南措卓玛 - 章盖糌粑 | +2 ms | **+1277 ms** | 7 / **+1** | 1 | `false` | 无 | 是 | 0 | `f50-row2.png` |
| 3 | 阿则《父母也会变老》SQ | `070B75DF4B2DC47194BC5FAF9EE9BD23` | 彭毛卓么 - 阿则《父母也会变老》 | +1 ms | **+1151 ms** | 8 / **+1** | 1 | `false` | 无 | 是 | 0 | `f50-row3.png` |
| 4 | 写给环礁的歌VIPSQMV | `5138AB3FA3197C37E087CE9A17080290` | 周毛卡、先巴才让 - 写给环礁的歌 | +2 ms | **+1015 ms** | 9 / **+1** | 1 | `false` | 无 | 是 | 0 | `f50-row4.png` |

- `verdict`：`fiveRows:true`、`allHavePlugin:true`、`distinctHashes:5`、`anyFallback:false`、`callsDeltas:[1,1,1,1,1]`、`pluginAliveAtEnd:true`（5/5）；`asked` 全 1、`rejected` 全 0；`nameMatchesRow` 五项全部 `hit:true`（行文本含 `context.name` 冒号后的曲名，逐行人工核过：富饶之地 / 金山之家 / 章盖糌粑 / 阿则《父母也会变老》 / 写给环礁的歌）。
- 每行 `probe.capture.rejected` 都是 **0**，`asked` 都是 **1**（不存在"重试后才拿到身份"）。
- 「取不到身份的行」这一项**本轮没有样本**：5 行全部拿到身份，因此无法在本轮复现"无插件项 + `context` 为 null"的分支；该分支的证据仍以第三轮（55957/95957 B 包上搜索页首行）为准，不因本轮通过而升级。

### 与上一版（95957 B）的差异

| 指标 | 95957 B | 99100 B（本轮） |
| --- | --- | --- |
| 插件项出现 | 有（延迟 393–1165 ms） | 有（延迟 421–1277 ms） |
| 出现后存活 | **约 1 s 后自己撤掉**（#41-③） | **3400 ms 时仍在**（5/5） |
| 回落帧 | 有（1→0） | **0 帧** |
| 5 行 hash 互不相同 | 是 | 是 |
| `calls` 增量 | 每行 +1 | 每行 +1 |

### 零写入核对（本轮全部动作：右键 5 次 + 左键点空白 5 次，未点任何列表项）

| 项 | 装后基线 | 本轮读数 | 同 |
| --- | --- | --- | --- |
| `lists` 规范哈希 / 字节 | `C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB` / 58406 | 同 | ✅ |
| 五列表计数 | `[409,30,16,1,1]` | 同 | ✅ |
| `browsing` / `current` | 1 / 1 | 同 | ✅ |
| `records` 五槽 | 拯救 / 等一分钟 / 向日葵的微笑 / null / null | 同 | ✅ |
| `covers` 条数 / `url:null` | 335 / 1 | 同 | ✅ |
| 宿主队列 | 33 行，无尾换行哈希 `A143DB2867DD3A79F88A1B10543E7F9ABDC922EABCB2882C37238F810EA29E05`，`img` 0/0/33 | 同（带尾换行 `D2FBF69380E4E2B448716BC3CE1ECF52681005019AD6E25712A6AB44C4281656`，全文 2154 B） | ✅ |
| 当前曲 | —— | `等一分钟` `52ED380B…` `id 34`（**宿主自己播的**，本轮未点播；不算我们写的） | 说明 |

### 观测限制

1. 延迟 421 / 705 / 1015 / 1151 / 1277 ms 都是**本机观测值**（dpr 1.25、视口 1536×912、Electron 42.11.18 / moekoe 1.7.2）；口径是「CDP 派发 `contextmenu` → 首个含插件项的 DOM 变化帧」；**每行只做了一次**，没有重复采样，不能当分布用（同一行第二次右键可能差几百毫秒）。
2. 「3400 ms 时仍在」只证明**存活到 3400 ms**，不证明"永远不撤"；若后续有更长的自我销毁（例如 10 s），本轮测不到。
3. 回落检测依赖 `MutationObserver` 只在**值变化**时入日志，若插件项在"同一帧内出现又消失"（中间没有其它 DOM 变化触发回调），理论上会漏；本轮 5 行的 `firstPlugin` 帧之后都有至少 1 帧可读，未出现该边界。
4. 只测了歌单详情页的前 5 行；搜索页、专辑页、排行榜卡片未在本轮覆盖。**跨路由切换后的首击不在本格**——那一条在第六轮单独验过（换路由后首击有插件项、`calls` 增量 +1）。
5. 关菜单用左键点 `(760,150)`，该点若恰好命中页面元素可能触发其它行为；本轮 5 次关菜单后队列与存储均未变，未见副作用。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（5 行全部读数 + 时间线 + verdict） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\f50-five-rows.json` | 8949 | `EA152D12CFA6F6DDBE859B28A92E5DE12FFF216B4FB7497EAC43BA7EE1CA2E98` |
| dump（本轮结束后存储/队列快照） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\f50-state-after.json` | 1171 | `6403011E84B53F1B21836ABC52FF3E4A23F754D33BA6B8A1204E3D4ED733295F` |
| 截图（第 0 行菜单） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f50-row0.png` | 333576 | `837BFA92F231A2DE1A28F84730AFC050D40CB7B892073B4968A44468EC65F4E5` |
| 截图（第 1 行菜单） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f50-row1.png` | 332759 | `205ADD0C95309C3557F01B41CA7E0964004FBB723CDD2BB581B6DF4C2F7905F2` |
| 截图（第 2 行菜单） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f50-row2.png` | 329988 | `BC4CB4ECDA4FCEB7B9AC33CD26F10E017A5C2FC24EF49ED4391EE6DD1D3E3F83` |
| 截图（第 3 行菜单） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f50-row3.png` | 330886 | `D7D4172D367BD49A0550B341F956DF22CCC86311587EDDFFC56C032CC8744DE6` |
| 截图（第 4 行菜单） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f50-row4.png` | 333342 | `1A2846E74BC6CEB877EEBCBE33A79C1542C902C95484D0BB732FC4C54E08A3F5` |

## 第八轮 · #50 贴底右键可达性（99100 B 最终包）

**判定：复验通过（覆盖同页最靠下那一行；只做命中测试，未实点列表项——实点在第五段）。** 插件项自身矩形完全落在可用区内，中心命中自身；展开后 **5 个列表子项逐项命中自身，0 项不可达**；子菜单底边 825 < 可用下界 830。

### 环境与目标行

| 项 | 值 |
| --- | --- |
| 包 | 99100 B `6834D20E…`，六文件 51552/67788/104895/783/12037/38033（脚本硬前置 `D41_EXPECT_FILES` 校验） |
| 视口 | `innerHeight` **912**、`innerWidth` 1536、`dpr` **1.25** |
| 播放条 | `.player-container` `top` **830**、`bottom` 912、`position: fixed`、`z-index` 98 → **可用下界取 min(912, 830) = 830** |
| 滚动位置 | `main.app-main-scroll` `scrollTop` 0 / `max` 2697（未滚动；列表首屏最后一行就贴在播放条上沿） |
| 目标行 | **阿龙洛VIPHQ**，`.track-title-container` rect `top 802 / bottom 825`，右键点 `(358, 814)` |
| 插件项出现 | 右键后 **1250 ms**（250 ms 轮询粒度） |

### 三项判据

| 判据 | 实测 | 结果 |
| --- | --- | --- |
| 插件项矩形在可用区内（`top >= 8` 且 `bottom <= 可用下界`） | rect `{top 782, bottom 821, left 359, right 523, w 164, h 39}`：`782 >= 8`、`821 <= 830` | **成立** |
| 插件项中心 `elementFromPoint` 命中自身 | 中心 `(441, 802)`，命中 `LI`，`li[data-moekoe-online-menu]` 包含该节点（`isSelf:true`）；hover 展开子菜单后再测仍 `isSelf:true`，命中链 `LI → UL → DIV.context-menu → DIV.detail-page → DIV.page-route-view → DIV.main-content-shell` | **成立** |
| 子菜单 5 项逐项中心命中自身 | 见下表，5/5 `isSelf:true`，命中链全部 `LI → UL.submenu → LI → UL → DIV.context-menu → DIV.detail-page` | **成立（0 项不可达）** |

### 子菜单与 5 个子项几何

子菜单：rect `{top 627, bottom 825, left 523, right 702, w 180, h 198}`、`display:block`、**内联 `top:-155px`**（向上翻，`#50` 的夹取生效）、内联 `max-height` 空、`computed max-height: 320px`、`overflow-y: auto`、`scrollHeight 196 = clientHeight 196`（内容未被截断，无需滚动）。

| # | 子项 | rect | 中心 y | 命中标签 | `isSelf` |
| --- | --- | --- | --- | --- | --- |
| 0 | 老歌 | 628–667 × 524–702 | 648 | `LI` | 是 |
| 1 | 列表 2 | 667–706 × 524–702 | 687 | `LI` | 是 |
| 2 | 列表 3 | 706–746 × 524–702 | 726 | `LI` | 是 |
| 3 | 列表 4 | 746–785 × 524–702 | 766 | `LI` | 是 |
| 4 | 列表 5 | 785–824 × 524–702 | 805 | `LI` | 是 |

### 与第四轮（95957 B）的对照

| 指标 | 95957 B（#50 未修，第四轮） | 99100 B（本轮） |
| --- | --- | --- |
| 贴底行插件项 rect | `863–902`（中心 882 落到播放条封面 `IMG`） | `782–821`（中心 802 命中自身） |
| 子菜单 rect | `705–903`（夹取后仍在播放条下） | `627–825`（`top:-155px`，底边在 830 之上） |
| 子菜单第 4 项 | 命中 `DIV.player-bar`，不可点 | 命中自身 |
| 子菜单第 5 项 | 命中 `DIV.artist`，不可点 | 命中自身 |
| 不可达项数 | 2 | **0** |

### 零写入核对（本轮动作：右键 1 次 + hover + 左键点空白关菜单）

| 项 | 装后基线 | 本轮读数 |
| --- | --- | --- |
| `lists` 规范哈希 / 字节 | `C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB` / 58406 | 同 |
| `covers` / `url:null` | 335 / 1 | 同 |
| 五列表计数 / `browsing` | `[409,30,16,1,1]` / 1 | 同 |
| 宿主队列 | 33 行，无尾换行 `A143DB2867DD3A79F88A1B10543E7F9ABDC922EABCB2882C37238F810EA29E05` | 同 |

### 观测限制

1. 只测了**一行**（首屏最靠下可见行）。列表没有真的滚到底：`scrollTop` 仍是 0；再往下滚会换渲染的行，本轮未覆盖。
2. 「可用下界」取的是播放条 `.player-container` 的上沿 830，而不是 `innerHeight` 912——因为播放条 `position:fixed; z-index:98` 且其祖先层叠上下文会把菜单 z1000 关进去（第四轮已证），视觉上 830 以下都不可用。
3. 只做了 `elementFromPoint` 命中测试，**没有真的点 5 个子项**（点了就写列表，实点在第五段做）；因此"可点"是"命中测试可点"，不是"点击已落地"。
4. `pluginAppearedMs 1250 ms` 受 250 ms 轮询粒度影响，是区间值不是精确值。
5. 数字都是本机值（dpr 1.25、1536×912、Electron 42.11.18 / moekoe 1.7.2）。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（目标行 + 插件项 + 子菜单 + 5 项命中链 + verdict） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\f51-bottom-row.json` | 4340 | `7A753E804A87BCE7BDF4C24F157DFDD36BD42CDF571245ABF941E2BC60F3D9F0` |
| 截图（贴底行右键、子菜单已展开） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f51-bottom-row.png` | 340052 | `6B1AD947648FACFD2413E245216FC253598E294DDFC8CDE5459DEF03D31E00B6` |

## 第九轮 · 端到端写入与清理（99100 B 最终包，真实点击）

**判定：通过（含一次清理重试，过程如实记）。** 三首分别点进三个不同列表，写进去的 `hash`+`name` 与右键那首逐条对上，每次**只有目标列表 +1**；清理全部用面板自己的「移除」按钮，最终 `lists` 回到 **`C9CC0481…` / 58406 B / `[409,30,16,1,1]`**，`records` 五项不变，宿主队列全程 **33 行 / `A143DB28…`** 未动。

### 方法

- 包/设备同前：99100 B `6834D20E…`，page target `B5824244…`，六文件 51552/67788/104895/783/12037/38033（脚本硬前置逐字节校验）。
- 页面：`#/PlaylistDetail?global_collection_id=collection_3_370528631_311_0`，取前 3 行作三首：**富饶之地HQMV → 列表 3**、**金山之家MV → 列表 4**、**章盖糌粑SQ → 列表 5**。
- 每首流程：关掉残留菜单 → 读存储基线 → 受信右键该行 → 等插件项 ≤4000 ms（250 ms 轮询，最多 3 次尝试）→ `mouseMoved` 悬停插件项展开子菜单 → 按文案精确匹配 `li[data-moekoe-list]`（`列表 3`/`列表 4`/`列表 5`）→ **该项中心 `elementFromPoint` 命中自身才点**（`isSelf` 才发点击）→ 等 1200 ms → 读存储核验。
- 清理：点面板表头切到目标列表 → 在该列表找行（文本去 `•`/`（正在播放）` 前缀后精确等于写入的 `name`）→ **点行内「移除」按钮**（点前验命中自身）→ 读计数。全程**没有** `chrome.storage.local.set`、没有 `setQueue`、没有碰宿主队列。

### 三次写入

| 首 | 右键行 | `context.hash` | `context.name` | 目标列表 | 计数 前 → 后 | 目标列表末条（核验） | 只目标 +1 | 身份对得上 | `lists` 字节 前 → 后 | 规范哈希 前 → 后 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 富饶之地HQMV | `5484366036DA2085CAC3C9C3EF815682` | 华旦 - 富饶之地 | 列表 3 | `[409,30,16,1,1]` → `[409,30,17,1,1]` | `5484366036…` / 华旦 - 富饶之地 | ✅ | ✅ | 58406 → 58539 | `C9CC0481…` → `51D4FB6517DE38775BF257F18B346D7C14B24367F035BC9B5732657A0AAF8149` |
| 2 | 金山之家MV | `C552DCBA6A86819A54A7C2D9E4046E3D` | 成立措、勒毛索南卓玛 - 金山之家 | 列表 4 | `[409,30,17,1,1]` → `[409,30,17,2,1]` | `C552DCBA…` / 成立措、勒毛索南卓玛 - 金山之家 | ✅ | ✅ | 58539 → 58696 | `51D4FB65…` → `3BFB6FB4928E2046222A2AAE4BFCAA42482C2152E1700300A37B52B705CAFC5A` |
| 3 | 章盖糌粑SQ | `F274043248D4420D81720141C758979E` | 南措卓玛 - 章盖糌粑 | 列表 5 | `[409,30,17,2,1]` → `[409,30,17,2,2]` | `F2740432…` / 南措卓玛 - 章盖糌粑 | ✅ | ✅ | 58696 → 58835 | `3BFB6FB4…` → `10CC542382E9B484AEE5A9F45F5CCDCE46D8FF803F6EB759521B295D678F5F60` |

`context.lease` 三条都是 `{id:"[REDACTED_ACCOUNT_ID]", generation:1}`；三次点击都通过了点前命中自检（`isSelf:true`），不是盲点。

### 清理

| 列表 | 歌曲 | 方式 | 计数 前 → 后 | 结果 |
| --- | --- | --- | --- | --- |
| 列表 4 | 成立措、勒毛索南卓玛 - 金山之家 | 面板「移除」按钮（命中自检 true） | 2 → 1 | ✅ |
| 列表 5 | 南措卓玛 - 章盖糌粑 | 面板「移除」按钮（命中自检 true） | 2 → 1 | ✅ |
| 列表 3 | 华旦 - 富饶之地 | **第一次失败**，`scrollTop` 后重试成功 | 17 → 17（未删）→ 16 | ✅（重试后） |

**列表 3 第一次失败的实情（期望 vs 实际）**：期望「移除」按钮中心命中自身；实际 `elementFromPoint(1484, 815)` 命中 **`ASIDE`**，`removeHitSelf:false`，所以脚本按纪律**没有点**。原因：该行 rect 是 `802–828`，而面板歌曲容器 `.moekoe-panel__songs` 当时 `scrollTop` 未到底（`scrollMax 98`），这一行被容器底边裁掉了——`getBoundingClientRect()` 仍报告它在 802–828，但视觉上不在容器可视区内，命中落到外层 `aside` 上。补救：先把 `.moekoe-panel__songs.scrollTop` 设到 `scrollHeight`（实测 98.4 / max 98），行上移到 `704–730`，命中恢复 `BUTTON` 自身（`isSelf:true`），再点即删掉，计数 17 → 16。**这不是产品缺陷**（该行当时本来就不可见，用户滚一下即可），记为观测限制与操作要点。

### 回基线核对（清理后，面板切回 `列表 2`，即 `browsing=1`）

| 项 | 测试前基线 | 清理后 | 同 |
| --- | --- | --- | --- |
| `lists` 规范哈希 | `C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB` | 同 | ✅ |
| `lists` 字节 | 58406 | 58406 | ✅ |
| 五列表计数 | `[409,30,16,1,1]` | 同 | ✅ |
| `records` 五槽 | 拯救 / 等一分钟 / 向日葵的微笑 / null / null | 同 | ✅ |
| `browsing` | 1 | 1 | ✅ |
| `covers` / `url:null` | 335 / 1 | 335 / 1 | ✅ |
| 宿主队列 | 33 行 / 无尾换行 `A143DB2867DD3A79F88A1B10543E7F9ABDC922EABCB2882C37238F810EA29E05` / `img` 0-0-33 | 同 | ✅ |

中间态说明（避免误判）：删列表 3 那条时脚本正在浏览列表 3（`browsing=2`），此刻读到的规范哈希是 `1F792B16…`；**`lists` 规范哈希含 `browsing` 字段**，所以中间态与基线不可比，切回 `列表 2` 后才是 `C9CC0481…`。前几轮已吃过同一个坑。

### 观测限制

1. 只写了 **3 首 × 3 个列表**，每个组合只做一次，没有重复采样。
2. 每次点击前都做了命中自检，但**自检通过 ≠ 宿主一定接受**；本轮 3/3 落地成功，样本量小。
3. 清理走的是**面板 UI 按钮**，没有调用插件的删除 API（如果存在），所以"删除路径"只覆盖了 UI 这一条。
4. 列表 3 的第一次失败说明：**面板行被容器裁掉时 `getBoundingClientRect()` 仍会返回几何值**，做自动点击前必须先让容器滚到底并重新做命中测试。
5. 数字为本机值（dpr 1.25、1536×912、Electron 42.11.18 / moekoe 1.7.2）。

### 证据

| 类型 | 路径 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| dump（三次写入 + 三次清理 + 判定） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\f52-write-cleanup.json` | 14367 | `A8A2CE5A34F047CAC36D3530B740F0C405366491B5954072464071F97E3610D3` |
| dump（列表 3 清理重试全过程） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-dumps\f52-cleanup-retry.json` | 3002 | `08A63221EECA4655D2F0527E88A204315E6F379BBD6B02CA5C53A1F885B2F02A` |
| 截图（写入完成、清理前） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f52-final-state.png` | 320071 | `5EEB2E9D62761BAE95A735029AE01EA2744E4E7F9073A334348C5D6523496BB4` |
| 截图（清理完成、回基线） | `C:\Users\USER\.codex\scratch\moekoe-7x-batch-shots\f52-cleanup-final.png` | 322792 | `F861BBAC6D53350B6381B16644DB875189B08A809D36D37029D29A2B7A0A64C2` |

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
| A：宿主切歌后插件面板跟随（≤2 s 出现新曲行，hash 与 `current_song` 一致，`lists`/队列不变） | #33 | **本轮未做** |
| B：贴底行右键、子菜单上移、末项可见可点（submenuRect + 5 个 `li` rect + 逐项 `elementFromPoint` + 实点末项） | #34 | 已做，**缺陷**（见下节「B 格」） |
| D：右键身份（首次右键重试后出现插件项、连续右键换行 hash 对、连续三首分别点进三个不同列表核对写入） | #41 | **本轮未做** |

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
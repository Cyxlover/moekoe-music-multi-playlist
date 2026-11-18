# #45 · 退役会话场景：真机能构造的 5 条

本轮只回答一件事：`docs/validation/ticket-7y-retired-sessions.md` 里 13 条隔离通过的场景，**在真实客户端上能构造出几条、各自得到什么结论**。

产品插件在 7y 之前已取消「插件待播」，因此下面所有判据只落在**宿主自身的原生 FIFO / 播放器行为**上，不引用插件内部计数作为证据。

## 0. 环境与包

| 项 | 值 |
| --- | --- |
| 客户端 | `E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe`，CDP `--remote-debugging-port=9333` |
| page target | `B58242447F778C743CDBCAEC6A7C6A4A`（本轮结束时） |
| 插件包 | `moekoe-multi-playlist-1.0.0.zip` = **99100 B**，SHA-256 `6834D20EC8DDCFDF7F5E3A6DB4B1194979B8CA90EC33E17936A8B9387F2510F4` |
| 落盘六文件 | `capability-main.js` 51552 / `isolated.js` 67788 / `lists-bundle.js` 104895 / `manifest.json` 783 / `panel.css` 12037 / `worker.js` 38033 |
| 第三方面板 | `MoeKoe-Music-Total-Play-Time…`（`donpolckidgcgofhpjbponocihjbiioa`）与 `moekoe-smart-artist-search…`（`nkjidiikmfehomdhghlolfhcaocedcig`）——**本任务全程只读、未动一个文件** |
| 宿主队列（本轮开始时） | 33 行 / 2153 B / `A143DB2867DD3A79F88A1B10543E7F9ABDC922EABCB2882C37238F810EA29E05` |
| 插件存储（本轮未变） | `lists` 58406 B / 规范哈希 `C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB`；`covers` 335（其中 `url:null` 1 条为历史负缓存） |

**本轮对外部状态的唯一主动改动**：把宿主播放模式从 `0`（随机播放）改成 `3`（顺序播放），用的就是宿主播放条上的模式菜单（`随机播放 / 列表循环 / 单曲循环 / 顺序播放`）。这是 `native-fifo` 的前提条件，已在第 1 条里记为时间线一部分。

## 1. 方法、判据与观测限制

### 1.1 判据

每条场景按三条判：

1. 全程只用**宿主自身 UI**（CDP 受信鼠标/键盘输入驱动宿主按钮与菜单），不写宿主队列、不调 `MusicQueue.setQueue`、不直写 `localStorage`；
2. 「判开播」三件齐：`current_song` 命中目标曲 + `player_progress` 从 0 重新推进 + 同一条 CDP 连接上有该曲的 `/song/url` 或 `/privilege/lite` 请求；
3. 每条给四档之一：`隔离已跑通且真机已复现` / `真机否证` / `真机无法取证（写缺什么）` / `本轮未验证`。

### 1.2 观测限制（关键，先读）

**第三条判据在本机无法按 hash 归因。** 宿主播放时发出的 `/song/url`、`/privilege/lite` 由**主进程**发起：

- `%APPDATA%\moekoemusic\logs\main.log` 里这两条路由的行**不带 hash**（只有插件封面走 query 形式才带 `?hash=<32 位>`）——本轮 `withHash` 全程为 **0**；
- 渲染进程 CDP 的 `Network.requestWillBeSent` 也**收不到**这些请求（本轮 `netHashes` 全程为 **0**）。

所以「该 hash 的请求」只能用**替代证据**：切歌时刻相邻的 `/song/url`、`/privilege/lite` 行数增量（本轮 1→2→3，与三次切歌一一对应）。本文档不声称按 hash 归因，凡涉及此处一律标注「观测手段限制」。

第二组限制：宿主 `current_song.id` 并不等于队列 id。三次连续切歌后 `current_song.id` 恒为 34/35（宿主不复用队列行 id），因此**「队列位置 +1」才是顺序判据**，不能用 `id+1`。

第三组限制：宿主队列弹窗（`.queue-popup`）是覆盖层，打开期间会压住播放条按钮的点击区域。本轮第一次 `native-repeat` 测量就吃了这个亏（`下一首` 点了没反应），重跑前先关闭覆盖层。

### 1.3 取证脚本

- `C:\Users\USER\.codex\scratch\moekoe-7x-batch-tools\s45.mjs`（`node s45.mjs <fifo|select|stale|reload|repeat>`）：通用采样器 + 场景分支；
- `s46.mjs`：关闭覆盖层后重跑 `repeat`，并驱动宿主刷新按钮做 `reload` 后半段；
- `s47-post.mjs`：刷新后的状态读取；
- `probe45.mjs` / `probe-select2.mjs`：header 按钮与队列弹窗行的命中探针（四种点击策略）。

所有脚本均为只读驱动宿主 UI；写操作只有「宿主菜单里的『添加到下一首』」这一类宿主自身功能。

## 2. 逐条结果

### 2.1 `native-fifo` —— 隔离已跑通且真机已复现

**票面**：`online native next can play A B C D in sequential mode when queue order is corrected`。

**操作**：宿主播放条模式菜单 → 「顺序播放」（`player_playback_mode` 由 `0` 变 `3`）；随后在详情页上连点三次宿主「下一首」按钮（`button[title="下一首"]`，rect 中心 `(803,872)`，点击前用 `elementFromPoint` 自检命中自身）。

**观测**（队列 33 行，起点 `痴心绝对` 位于队列索引 8）：

| 步 | 切前（队列索引） | 切后 | 队列索引 | `progress` 轨迹 |
| --- | --- | --- | --- | --- |
| 1 | `痴心绝对` `706D9D06D2427ADFD108176B2A105112`（8） | `吵架歌` `1DF4B1C07162E74E16DC685531FF53FC` | 9 | `0` → 之后推进 |
| 2 | `吵架歌`（9） | `醉赤壁` `51ABC8CF6D25ED868B989EEF7632F975` | 10 | `0` → `0.203223` → `0.473814` → `0.751189` |
| 3 | `醉赤壁`（10） | `栀子花开` `F83D2257B600A139829A10C3696407B8` | 11 | `0` → `0.197008` → `0.462454` → `0.730001` → `0.984687` → `1.271109` |

三首**严格按队列位置 +1 递进**，每首 `progress` 都从 `0` 重新推进；切歌窗口内 `/song/url` 与 `/privilege/lite` 行数分别 1→2→3（见 §1.2，不能按 hash 归因）。

**判定**：隔离已跑通且真机已复现（顺序播放下的原生下一首按队列顺序连播、每首重新起播；请求证据以窗口计数替代）。

**证据**：`moekoe-7x-batch-dumps\s45-fifo.json` 11526 B / `EC3B4312AFE524DBE6019DBBA91ACC4D9D4CDC450AFE5DB08DC48B49B72EA677`；截图 `moekoe-7x-batch-shots\s45-fifo.png` 179026 B / `A964B599706A7F966D6E3FA1AAB800CA56B9DD851E1F0B554FEB93CCB0B1CD1C`。

### 2.2 `native-select` —— 真机无法取证

**票面**：`native song selection does not clear the previously scheduled song`。

**操作**：打开宿主队列弹窗（`button[title="播放列表"]`），对第 2 行「美丽的神话」（`li.queue-item` rect `{x:1206,y:502,w:300,h:45}`）依次尝试四种点击：单击中心、双击中心、单击左缘 `x+14`、单击右缘 `x+w-60`。

**观测**：

- 探针确认点击命中行内元素（`elementFromPoint` 全为 `SPAN.queue-song-title`，`inItem:true`），但四次尝试后 `current_song` 与 `player_progress` **完全不变**（`progress` 在 4×2.5 s 窗口内恒为 `12.329508`，`current_song` 恒为 `富饶之地`）；
- 另一次独立尝试（`s45-select.json`）：弹窗里命中「爱的供养」（`n:11` 行、`hitTag:SPAN`、`inItem:true`）后点击，`current_song` 仍为「栀子花开」；随后点「下一首」按队列顺序前进到「和你一样」——说明**选中这一步从未发生**，后续仍是原生下一首。

**缺什么**：宿主队列弹窗的行不响应 CDP 合成鼠标事件（四种落点均无效），本轮拿不到「稳定选中宿主队列中指定曲目」的宿主入口；没有这一步就无法构造「选中是否清掉此前排定的歌」。真机上没有可替代的选中入口（详情页右键「添加到下一首」属于另一条路径，会改队列，不符合本场景语义）。

**判定**：真机无法取证（缺可稳定选中指定行的宿主入口）。

**证据**：`s45-select.json` 9416 B / `4A12707BA66CC434E24AB588FA455A2A86D828B898262AB3848A3C58010C8EEC`；`s45-select-probe.json` 6028 B / `14DABC0D2EBA29CF675159CFB63C87541E8CA33BAAFEDEEA81F59C1CD0286DEA`；截图 `s45-select.png` 271651 B / `16C7752C0A3B3559D5946412035ACC64F18B0893EB2062994F93ED635AE036C6`、`s45-select-probe.png` 299430 B / `63D3C430525F48FC17CC8E6841292AFE89DD538EE545E185E850309107884CBB`。

### 2.3 `native-stale` —— 真机无法取证

**票面**：`an old in-flight song can start after player reconstruction`。

**操作**：本轮尝试在详情页连点两行（拟「先点 A，再在 180 ms 内点 B」）观察是否出现旧曲后到启动；同时用队列弹窗做了对照组（见 2.2，行点击无效）。

**观测**：两次点击都未触发任何切歌（`current_song` 未变，`main.log` 在该窗口 0 条 `/song/url`、0 条 `/privilege/lite`，`textLen 0`）——**连「制造一个在途请求」这一步都没成立**，谈不上旧曲后到启动。

**缺什么**：该场景在夹具里靠三个只有夹具才有的钩子构造——`holdSongHash` 置「在途曲目」、`externalHold` 把请求挂在半途、`remount()` 强制重建播放器；真机既没有「hold 在途请求」的入口，也没有「强制重建 PlayerControl」的宿主 UI。没有前两步，本场景在真机上无法构造（不得把「没发生」写成否证）。

**判定**：真机无法取证（缺 hold 在途请求与强制 remount 两个夹具钩子）。

**证据**：`s45-stale.json` 6296 B / `DE8AA174066146423CE867DF079941D802735745573376267A1BDE3C3A9ADCD0`；截图 `s45-stale.png` 301939 B / `33CA3D5116F924765935DC1C3D16324CDA0C3465A7BC8B42FE369494431D1169`。

### 2.4 `native-reload` —— 真机无法取证（刷新动作本身已取证）

**票面**：`reloading the fixture discards a delayed song request before explicitly playing the new queue`。

**操作**：`富饶之地` 正在播（`progress 4.48`、队列 34 行、模式 3）→ 点宿主 header 刷新按钮（`header .nav-arrow` 中图标为 `fas fa-redo` 的那枚，rect 中心 `(316,41)`）。

**观测**：

- 点击后**执行上下文被销毁**：紧接着的 `Runtime.evaluate` 连续 12 次失败（`s46-repeat-reload.json` 里 `after3s`/`after10s` 均为 `eval-failed`），`s45-reload-after.png` 为新页面首帧——**刷新确实发生**；
- 重载后（`s47-post.mjs`）：`current_song` 仍是 `富饶之地`（id 35、hash `5484366036…`）、队列 34 行、模式仍 `3`、页面停在原路由、**队列弹窗已被销毁**、插件面板重新注入（`aside=1`、`panel=1`、`moekoe-panel__songs` 行 **409** = 浏览列表被重置回「老歌」）；
- **`player_progress` 在 4 s 观察窗内保持 `9.518172` 不变**（两次读取逐字相同）→ 刷新后**没有任何自动开播**，需要用户显式操作。

**缺什么**：夹具这条场景的核心是「先把一个延迟请求挂住（`holdSongHash`/`externalHold`），刷新后看它被丢弃」；真机无法制造「挂住的延迟请求」，只能观察「刷新后是否自行开播」这一可观测后果。观测结果与隔离预期**一致**（没有旧请求自行开播），但缺前提构造，不能升级成「已复现」。

**判定**：真机无法取证（缺夹具 hold 钩子）；附加观测：刷新后无自动开播、队列与当前曲保留、浏览列表重置为「老歌」。

**证据**：`s45-reload.json` 5631 B / `EFE8E5BABCA986AB88AE43ABE6B802BB761D05EE8C67099A4B925DC1D28121DB`（含未找到刷新按钮的首轮尝试）；`s46-repeat-reload.json` 4145 B / `51861ABB64B8C5AC60794572C7CD4626EFFA3D38CFC4527A5CB66F086C160ED1`（刷新点击与上下文销毁）；`s46-post-reload.json` 1148 B / `35829F6415D903BEFF20A3FF19C46CA65F7A978ABD4CEACD0A350EBFF4465E4D`；截图 `s45-reload.png` 312605 B / `8CEBE8C16B9E019E09C66503BCB33A3D0F90B1E8DE65AF9AC99B9B4B0624A4F0`、`s45-reload-after.png` 259266 B / `72611D7F74DA5641ADB3EC3C0E6C962D25BFE0223FEE571436146ACBDF8A1608`、`s46-post-reload.png` 317818 B / `2CC418ADB20F65A6606C0065AD1A1C43D74E74A95567BB36560384DAB358F846`。

### 2.5 `native-repeat` —— 真机否证

**票面**：`adding an already pending song appends it again to the native FIFO`。

**操作**：详情页第 1 行「富饶之地HQMV」（rect top 452、点击 `(358,464)`）右键 → 宿主菜单「添加到下一首」，**同一行连做两次**（每次点前 `elementFromPoint` 自检，命中 `LI` 自身）。此时该曲**已在队列中**（队列末位 id 34，`5484366036…`）。

**观测**：

- 队列 **34 行 → 34 行**（长度不变）、多重集完全相同（`multisetSame:true`）、重复 hash **0** 条；
- 对照：同一流程对**不在队列里**的歌有效（`s45-repeat.json`：33 行 → 34 行，加入 `5484366036…`），说明这套点击流程本身有效，不是「点了没反应」；

**判定**：真机否证 —— 真机宿主对已在 FIFO 中的同一首**不会**重复追加（夹具里那条「already pending → append again」在真机不成立）。

**证据**：`s46-repeat-reload.json`（干净重跑，含两次命中与多重集比较）4145 B / `51861ABB64B8C5AC60794572C7CD4626EFFA3D38CFC4527A5CB66F086C160ED1`；对照 `s45-repeat.json` 8846 B / `BD287FBA5BA31C3D55986920DF01B43635ACD4AEAFE7687B7AC880DCF1308175`；截图 `s45-repeat.png` 277092 B / `D9ECE6D9E22FE5B3EF978198E2991A749AA74552509F1AD7497A477665D8A3ED`；header 与队列弹窗探针 `s45-probe-queue.png` 277092 B / `D9ECE6D9E22FE5B3EF978198E2991A749AA74552509F1AD7497A477665D8A3ED`（与 `s45-repeat.png` 同帧，为同一张画面）。

## 3. 造不出的 6 条（照旧记「不可造」，未硬造）

| 场景键 | 为什么真机不可造 |
| --- | --- |
| `native-clear` | 需要「清空播放器但保留队列构造」的夹具钩子（`clear()`），宿主 UI 的「清空」作用于插件列表而不是播放器 |
| `native-play-all` | 需要 `playAllD()` 直接整体替换并立即播放指定列表；真机对应入口会走整队替换，副作用超出本场景判据 |
| `native-switch` | 需要 `switchD()` 在两条预置队列间切换；真机无「切换预置队列」入口 |
| `native-reorder` | 需要 `correct()` 直接改队列顺序；真机改序只能靠拖拽/宿主菜单，且会写队列 |
| `file-reload` | 需要 `file://` 夹具页与 `?playback=1` 参数控制；真实客户端是 Electron 打包页，无该参数入口 |
| `file-clear` | 同上，依赖夹具页的清空钩子 |

## 4. 需授权的 2 条（未做）

| 场景键 | 需要什么授权 |
| --- | --- |
| `boundary` | 需要人为制造越界/异常输入（例如非法 hash、超长字段）并观察宿主反应，属「造异常」，需用户明确同意 |
| `native-remount` | 需要强制重建播放器组件（夹具的 `remount()`）；真机只能通过杀进程/重装插件模拟，超出本轮只读边界 |

## 5. 本轮新增的坑（供后续复用）

1. **`current_song.id` 不是队列 id**：连续切歌后宿主把它留在 34/35，用 `id+1` 判断顺序必错，必须用「队列位置 +1」。
2. **宿主队列弹窗是覆盖层**：打开期间压住播放条按钮的点击区域，`下一首` 会「点了没反应」。做 `native-repeat` 前必须确认 `document.querySelector('.queue-popup')` 为空，否则整轮数据作废。
3. **弹窗行不吃合成点击**：`li.queue-item` 中心命中 `SPAN.queue-song-title`，单击/双击/左右缘四种策略均不触发选中（见 2.2）。
4. **刷新用 header 图标定位**：`header .nav-arrow` 三枚依次是 `chevron-left` / `chevron-right` / `fa-redo`（`(316,41)`），没有 `title`，不能按标题找。
5. **刷新会销毁执行上下文**：点击后立即 `Runtime.evaluate` 必然失败，要等页面重新可用再读；`current_song`/队列/模式都会保留，但浏览列表会重置为「老歌」。
6. **主进程请求在 CDP 里看不到**：`/song/url`、`/privilege/lite` 既不在渲染进程 Network，也不在日志里带 hash；只能按窗口计数。

## 6. 结论

| 场景 | 结论 |
| --- | --- |
| `native-fifo` | **隔离已跑通且真机已复现**（顺序播放连播三首、按队列位置 +1、每首重新起播） |
| `native-select` | **真机无法取证**（宿主队列弹窗行不响应合成点击，缺稳定选中入口） |
| `native-stale` | **真机无法取证**（缺 hold 在途请求与强制 remount 两个夹具钩子） |
| `native-reload` | **真机无法取证**（缺 hold 钩子；附加观测：刷新后无自动开播、队列与当前曲保留、浏览列表重置） |
| `native-repeat` | **真机否证**（已在 FIFO 中的同一首不会被重复追加；对照流程对不在队列的歌有效） |

13 条中：能造 5 条（本节全部给出四档），造不出 6 条（§3），需授权 2 条（§4）。未 push、未建 PR、未做 gh 写、未关票。

## 7. 本轮结束时状态（与 §0 基线的差异，如实记录）

本节存在的意义：**这一轮不是零写入**，任何后续对比都必须从下面的终态起算。

| 项 | §0 基线 | 本轮结束 | 差异来源 |
| --- | --- | --- | --- |
| 宿主队列 | 33 行 / 2153 B / `A143DB28…` | **34 行 / 2091 B / `278E988DFF7837EB04059006A42CACABB3B0C5DA1E7463BC3B4AC66027AD2491`** | `native-repeat` 里用宿主菜单「添加到下一首」加入「富饶之地」（`5484366036…`）——**宿主自身功能**，非直写队列 |
| 播放模式 | `0`（随机） | **`3`（顺序）** | `native-fifo` 前提，走宿主播放条模式菜单 |
| 当前曲 | `富饶之地`（id 35） | 同（id 35、`5484366036DA2085CAC3C9C3EF815682`） | 刷新后保留 |
| `player_progress` | `4.481867`（切歌中） | **`9.518172`**（刷新后冻结，两次读取逐字相同） | 刷新终止播放，未再开播 |
| `lists` 规范哈希 / 字节 | `C9CC04819CC2F9CD8C9A4552970213D8290B2DD19199C95364D1E12C5A7EFECB` / 58406 | **`C3442ACD15940FCAF3775BED5CE39A5F5B7B51B471E7868756C4504E49ACD210` / 58403** | 见下三行 |
| `records` | `[拯救 8A926A2A…, 等一分钟 52ED380B…, 向日葵的微笑 1033C3B1…, null, null]` | `[痴心绝对 706D9D06…, 情非得已 9531137E…, 向日葵的微笑 1033C3B1…, null, null]` | 插件自身的「记住最后播放」跟随宿主切歌更新（`records[0]`/`[1]`） |
| `browsing` | `1`（列表 2） | **`0`（老歌）** | 刷新后浏览列表重置 |
| 五个列表条数 | `[409, 30, 16, 1, 1]` | **同** | 未动 |
| `covers` | 335（`url:null` 1） | **336**（`url:null` 1） | 新增 1 条真实封面缓存 |
| 两处第三方插件 | 存在 | 存在 | 全程未读未写 |

证据：`moekoe-7x-batch-dumps\s48-final-state.json` 604 B / `3DF35511E348CF099578E8C202258E2F101F1359F45AC3EC7D7970A46F0CC159`（队列指纹 + 存储摘要）、`s48-lists-now.json` 729 B / `47EAF6D992AA6C6884105B93ADA09CA345BE0ABA12DD4737395F1FF8FCFCF1E7`（`records`/`browsing`/`counts` 原文）。

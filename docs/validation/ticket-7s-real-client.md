# ticket #30 · 7s 真机验证（#27 封面修复：播放条 / 歌单页 / 离线降级）

- 票面：https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/30
- 分支：`implement/ticket-20`；工作树 `C:\Users\USER\.codex\worktrees\moekoe-ticket-20\MoeKoe Music plugin`
- 客户端：`E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe`（真实客户端，账号 `[REDACTED_ACCOUNT_ID]`），`--remote-debugging-port=9333`
- 上一轮基线文档：`docs/validation/ticket-7k-real-client-round.md`（M.0 换包流程 / M.2 修复前对照 / M.3 `/privilege/lite` 取样 / M.4 队列与存储基线 / 坑清单 12 条）

## 0. 结论汇总

| 项 | 结论 | 一句话 |
| --- | --- | --- |
| A 播放条出现真封面【决定性】 | 【真】 | `current_song.img` 进键且为 `http://imge.kugou.com/stdmusic/480/…`；`.album-art` 内真 `<img>`，`naturalWidth=480`、`complete=true` |
| B 缓存命中不再请求 | 【部分】 | 插件侧 `/privilege/lite?hash=` 第二次点 **0 条** ✓；渲染进程对 `imge.kugou.com` 仍发 **2 条**（图片本体加载，非插件发起）→「imge 也是 0」不成立 |
| C 未命中只取一次 | 【真】 | 首次播放未缓存的 `774694637E…`：封面路径 `/privilege/lite` **1 条**、形如 `?hash=<32位>`、payload 形 0 条 |
| D 离线降级 | 【部分】 | 不写负缓存 ✓、只是没封面 ✓、恢复联网后能取到 ✓；「播放照常开始」✗——宿主音频流来自远端 CDN，CDP 离线同时掐断音频，属环境属性非插件缺陷 |
| E 歌单页封面不受影响 | 【真】 | 宿主歌单详情页封面 `<img>` `naturalWidth=480`、`complete=true`；首页卡片封面正常 |
| F 歌手不被污染 + 面板不新增封面元素 | 【真】 | `current_song.author` 仍 `王力宏`；面板「正在播放」行只有 `<span>正在播放</span>`，无 `<img>`、无背景图 |
| G 还原与存储对比 | 【真】 | 队列 491 行逐字节同基线；存储新增键只有 `covers`；`lists` 只多一个 `records[0]`（播放记录，非封面路径） |
| 本轮环境 | — | 装包 **82943 B / `29790c38…`**（#27 补修后、#29 合并前），**不含 #29 的本地来源判定**；预热行为仍在，但已被 #31 取消 → B/C 最终结论待新包复测 |

## 1. 装包与环境

### 1.1 包与溯源

- 文件：`C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`
- 大小 **82943 B**，SHA-256 **`29790C38C1038FB3995F9145F41CA7188FF50146D5E966693FCD6A7B2D0BE684`**（与票面/派发值一致，未重打包）
- 六条目（解包到 `C:\Users\USER\.codex\scratch\moekoe-7s-tools\zipx\moekoe-multi-playlist\`）：

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `capability-main.js` | 40997 | `7CEDD42F4C52EDFB088ACBEE3C8E1A3689F87CABC0786FB97BD50E4F522B0A98` |
| `isolated.js` | 52051 | `142272087E7D89E2592C5318D46917D6B68406E05C7C3D32CDA3B7D49A5F08C7` |
| `lists-bundle.js` | 89462 | `2FB5FB9FA4B3BAAFE2865084CF9E32344A412A3FF0A65BF72A859DABCE4611DF` |
| `manifest.json` | 783 | `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766` |
| `panel.css` | 12037 | `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB` |
| `worker.js` | 36947 | `EA6BE2321E84378BD37EB9585EB34AE4BC4103D6F3C3942AAB0323DD93A80645` |

- 溯源：六条目与 `integration/multi-playlist`（head `190c785`）的 blob **逐一相等**（`manifest 9e6894a0`、`panel.css dbc51102`、`worker 8c7db00e`、`lists-bundle 2cf82637`、`isolated d6f83edf`、`capability-main 9353d498`）；该分支含 `5c9ce90 Merge #27 (7s)`、`4e71b77 fix(7s): 本地与云盘歌不再拿去取封面`、`190c785 Merge #27 (7s) follow-up`。
- 装包前已装版本（= 票面前置里那份含 #25 的包）：`isolated.js` 50461 B `8B5928227391EE42977F177FB3059535E710480B31BF5CF67B448E32D26A0C77`、`capability-main.js` 28733 B、`lists-bundle.js` 72476 B、`worker.js` 24129 B、`manifest.json` 783 B、`panel.css` 12037 B。

### 1.2 换包与重启

1. 冷备 `extensions\`、`config\config.json`、`storage\`（LevelDB 5 文件）→ `C:\Users\USER\.codex\scratch\moekoe-7s-backup\`；`MANIFEST-sha256.txt` **18 行**，清单自身 SHA-256 `563046E6B4E2B10D96FAECDB8DB776CA6FE2E48C187E35AC4B29D4D19DD8426E`；`config.json` 1568 B `EDB084E58B66544B7D0225B843625A65E4B2B1B9BC4EFA6436657F8DE2C69980`；`storage\000003.log` 64164 B `F5FAC24494EDCD155B84D8C486493BB1E492ED0240262C1F16CFAB074A9D67FC`（热复制，LevelDB 已压缩过）。同目录 `RESTORE.md` 写明最短回滚（只覆盖六文件后重启）与全量回滚（需宿主退出）。
2. 宿主 `Ctrl+Q` 退出：hwnd `11343052` / pid `43556`，`main.log` 尾部 `15:50:20.790 卸载插件: 多播放列表`、`15:50:20.797 卸载插件: MoeKoe Music 累计听歌时长插件`、`15:50:20.800 插件 IPC 处理程序已注销`。
   - 期间 `Get-Process -Name 'MoeKoe Music'` 仍出现 5–6 个进程，但 `Get-CimInstance Win32_Process` 显示是**隔离夹具**（`C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe` + `--user-data-dir=…\Temp\moekoe-mv3-fixture-*`），由另一终端的 `npm run test:all` 拉起；命令行含 `酷狗音乐概念版` 的真实客户端计数 **0**，确认已退出。未杀任何夹具进程。
3. 六文件覆盖到 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\`（不删目录、不动第三方插件目录），逐文件与 ZIP 相等。
4. `--remote-debugging-port=9333` 重启，新窗口 hwnd `3085696` / pid `67312`；`main.log` 行 11447–11449（`15:53:24`）：`插件 IPC 处理程序已注册`、`成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`、`成功加载插件: MoeKoe Music 累计听歌时长插件 (donpolckidgcgofhpjbponocihjbiioa)`。
5. CDP target：page `80D1383C83DB81FB719B8C48BD5DED6E`（`file:///E:/…/app.asar/dist/index.html#/`）+ service_worker `6CFC5403082DBEBA7E7B59DCDA41916C`（`chrome-extension://doiejbiaefndbbonfdbfgiefgalocnhk/worker.js`）。

### 1.3 升级零写入核对（只对队列成立）

- 重启后宿主队列仍 **491 行**，`queue-before.txt` SHA-256 `B380D5350E4D2D1178E9A47D74BF6C2029CBAB6E076304A1AE16695AF6904793`（= 7k M.4 基线，逐字节相同）。
- 但插件存储**不是**零写入：重启后已有 `covers` 键，规范哈希 `8C10103AF64E0623877D5254A135EF4B20BA282E133727E6B6F9759FD93A1C7B` / 71709 B。原因是新包启动后会**自动预热取封面**：49 条 `covers`，`at` 从 `15:53:26` 到 `15:54:19`（约 53 s 串行），形状全部是 `at+singer+url`、`url` 非空、无 `url:null`；`main.log` 同窗口有对应 `?hash=` 串行爆发。实现为 `isolated-lists.mjs` 的 `prewarm()`：串行、`PREWARM_MAX = 50`、`PREWARM_GAP_MS = 350`，只对 `source === 'online'` 且无缓存结论的条目发。
- 结论：**判「升级零写入」只能比队列与 `lists` 部分**，不能比整库（见坑 14）。

### 1.4 观测通道（本轮关键）

| 信号 | 怎么观测 | 备注 |
| --- | --- | --- |
| `/privilege/lite` | `%APPDATA%\moekoemusic\logs\main.log` 行计数 | **不在渲染进程 CDP Network 里**——由宿主主进程发出，日志形如 `内置 API 输出: [OK] /privilege/lite…`。两种形态：`?hash=<32位大写>`（插件封面路径）、**无 query**（宿主自己播放用的 payload 形） |
| `imge.kugou.com` | 渲染进程 CDP `Network.requestWillBeSent` | 图片本体加载 |
| 当前曲 / 播放进度 | `localStorage['current_song']`、`localStorage['player_progress']`、`PlayerControl.exposed` | `progress` 会先保留上一首旧值，必须锚定被点那首 |
| 插件存储 | 插件上下文 `chrome.storage.local.get(null)` + `canon.mjs` 规范哈希 | 中文转义不能用 PowerShell `ConvertTo-Json` |

## 2. A. 播放条出现真封面【决定性】——【真】

**操作**：同一条 CDP 连接里 `Network.enable` + 受信点击（`Input.dispatchMouseEvent` 三连，坐标 `(1316,556)`，`elementFromPoint` 命中按钮本身）点面板 `.moekoe-panel__songs` 第 **304** 行（文案 `• 大城小爱`，宿主队列 id 305，`hash 774694637E522A7608DC8211A8332B7E`）。

**点前（= 7k M.2 对照基线，复现）**

- `localStorage['current_song']` 共 **12 个键，无 `img` 键**（`'img' in cur === false`，不是空串）
- `.player-bar .album-art` 内 `<img>` 数 **0**；innerHTML 只有 `<i class="fas fa-music"></i>` + `<span class="album-art-hover-indicator">`

**点后**

- `current_song` 键变 **13 个，含 `img`**：`http://imge.kugou.com/stdmusic/480/20200620/20200620085235849588.jpg`
- `PlayerControl.exposed.currentSong = { hash: "774694637E522A7608DC8211A8332B7E", name: "大城小爱", author: "王力宏", img: 同上 }`
- `.album-art` 内 **1 个真 `<img>`**：`naturalWidth = 480`、`complete = true`、`src` 同上
- `document.title = "大城小爱 - 王力宏"`
- 开播时间线（锚定被点那首）：`dt 5751ms playing=false progress="0"` → `dt 6356ms playing=true progress="0"` → `dt 6960ms progress=0.210011` → `1.00381` → …… → `12.160902`
- 请求计数（原始）：`main.log` 自 offset 675886 起 `/privilege/lite` 共 **2 行**
  - `16:05:59.780 [OK] /privilege/lite?hash=774694637E522A7608DC8211A8332B7E`（**query 形 = 插件封面取图，1 次**）
  - `16:05:59.837 [OK] /privilege/lite`（**无 query = 宿主自己播放的 payload 形，1 行**）
  - CDP `imge.kugou.com` 请求 **2 条**：`5775ms`、`6502ms`，同一个 URL
- 存储：`covers` 50 → **51**，该 hash 条目 `{ at: 1794902759781, singer: "王力宏", url: "http://imge.kugou.com/stdmusic/480/20200620/20200620085235849588.jpg" }`

**截图**

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `C:\Users\USER\.codex\scratch\moekoe-7s-shots\ac-click-row304.png` | 640828 | `291C8E08BFA8BC5E16EF10E062419DD7368E047A5B5145B6FAE336601E5F0804` |
| `C:\Users\USER\.codex\scratch\moekoe-7s-shots\a-playerbar-cover.png` | 573354 | `2407D5BE813D2EFB6D750F9D8F812000DAFF78B8038291EAF44F3F0EC33998BE` |

**旁证（先踩的一个坑，写进坑 13/21）**：本轮最早一次点的是第 **69** 行——同名「大城小爱」但 hash 是 `8563639D3847F8CB1B8B80D4D59F200E`。它当时已有预热条目（`at: 1794902537321, singer: 王力宏`），于是 `main.log` 里**一条 `/privilege/lite` 都没有**，CDP 只有 2 条 imge，却照样拿到同一个封面 URL。**同名 4 条「大城小爱」**分别在第 69/92/304/319 行（`8563639D…` / `156F6BD0…` / `774694637E…` / `3EAF74E9…`），票面要的是第 304 行那条。

## 3. B. 缓存命中不再请求——【部分】

**操作**：F 节同一次点击，再次点第 304 行（此时该 hash 已有 `covers` 条目）。

**插件侧（成立）**

- `main.log` 自 offset 起 `/privilege/lite` 共 **1 行**，`countQuery = 0`，`matchingHash = 0`
  - 唯一一行 `16:20:48.380 [OK] /privilege/lite`（无 query = 宿主自己解析播放地址，非插件取图）
- `covers` 条目未变：`{ at: 1794902759781, singer: "王力宏", url: 同 A }`，条目数仍 52，`url: null` 条目 **0**

**渲染进程（不成立）**

- CDP `imge.kugou.com` 请求 **2 条**：`5348ms`、`8426ms`，同一 URL `…/20200620/20200620085235849588.jpg`
- 判定：这是播放条新建 `<img>` 时浏览器加载图片本体（上一首没有 img，元素是新插入的），**不是插件发起的取图请求**；但票面写的是「`imge.kugou.com` 与 `/privilege/lite` 的请求数第二次应为 0」，按字面这条不成立，故本项记【部分】。
- 未采集：这两条是否命中磁盘缓存（未抓 `Network.responseReceived` 的 `fromDiskCache`，见 §10）。

**待复测**：预热取消（#31）后需在新包上复测一次——本轮 `covers` 里已有 49 条预热条目，「第二次」很容易天然命中。

## 4. C. 未命中只取一次——【真】

用 A 的数据即可，不必重测（票面也这么写）。

- 该 hash 点前 `covers` **无条目**（首次必有 50 条预热，`774694637E…` 不在其中）
- 点播的封面路径只发 **1 条** `/privilege/lite`，URL 为 `?hash=774694637E522A7608DC8211A8332B7E`（32 位大写 hex）
- **payload 形 0 条**（payload 形会 502；本轮所有 query 形日志都是 `[OK]`）
- 同一时刻宿主自己播放另有 1 条**无 query** 的 `/privilege/lite`，属宿主既有行为，不计入插件取图（这也是本轮最容易被数错的点，见坑 13）

## 5. D. 离线降级——【部分】

**操作**：`s4-offline.mjs`，全程**同一条 CDP 连接**，点面板第 **50** 行「水手」（`hash 6DCF10DEA98A7C9F755BE385E822BE05`，`author 郑智化`，无缓存）。

**断网三段验证（都在同连接内）**

- `navigator.onLine === false`
- `fetch(...)` → `threw Failed to fetch`
- `new Image()` 加载 → `error`

**点播结果**

- `current_song.hash` 在 `dt 3236ms` 切到 `6DCF10DE…`、`playing = true`
- 但 `player_progress` 六个采样（`dt 807→12934ms`）**全是 `"0"`**，从未前进
- `current_song.img` **键存在、值为空串 `""`**（票面「为空/缺失」成立）
- `.album-art` 内 `<img>` 数 **0**
- 插件面板 `hint` = `播放失败：宿主没有真正开始播放：播放位置没有推进`，`output` 空，面板内 `<img>` 数 0

**负缓存（成立）**

- `covers` 仍 **51 条**，该 hash **仍无条目**，`url: null` 条目仍 **0**
- 即：失败没有被写成负缓存

**恢复联网（同连接）**

- `Network.emulateNetworkConditions { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }` 后验证 `navigator.onLine === true`、`fetch` → `resolved 200`
- 再点同一行：`main.log` 出 **1 行** `16:11:00.212 [OK] /privilege/lite?hash=6DCF10DEA98A7C9F755BE385E822BE05` + 1 行无 query
- `covers` 51 → **52**，条目 `{ at: 1794903060213, singer: "郑智化", url: "http://imge.kugou.com/stdmusic/480/20211008/20211008210404712442.jpg" }`
- `current_song.img` 出现该 URL，`.album-art` 1 个 `<img>`，`progress` 从 `0` → `1.803301`（`3221ms`）→ `11.373259`（`12904ms`）

**为什么「播放照常开始」做不到（环境属性，不是插件缺陷）**

- 宿主的音频流来自**远端 CDN**，形如 `http://fs.youthandroid2.kugou.com/202611171615/…/yp/full/ap3116_us[REDACTED_ACCOUNT_ID]_…_quhigh_….flac`（取自 `localStorage['current_song'].url`），不是本地服务。
- 因此 CDP 离线**同时掐断音频与图片**：宿主切了曲（`hash` 变、`playing=true`）但没有音频数据，`progress` 不可能推进；插件据此报「播放位置没有推进」，这是它既有的开播确认逻辑，不是封面路径阻断了播放。
- 也就是说：「离线只是没封面、播放照常」在真实客户端上**不成立**，因为离线本身就让宿主无法播放；本项能验证的是「取图失败不会写负缓存、不会留下错误封面状态，且恢复联网后自愈」。

**额外观测（观测限制，必须记）**

- 断网期间 `main.log` 仍出现 **1 行** `16:10:36.723 [OK] /privilege/lite?hash=6DCF10DEA98A7C9F755BE385E822BE05`，另有 60+ 行无 query 的 `/privilege/lite`（`16:10:36.740–16:10:50.830`）。
- 说明 CDP 离线**只作用于渲染进程**，封面取图走宿主主进程 IPC，离线时照样发出并返回 `[OK]`。所以用这个方法**测不到「离线取图失败」这条路径**（见坑 16）；本轮观测到的是「宿主切曲后取图结果未落盘 → 没封面、无负缓存」。
- 离线期间 CDP 仍见 2 条 imge：`20844ms …/20200620/20200620085235849588.jpg`（上一首的图重载）、恢复后 `29731ms`/`35041ms` 两次 `…/20211008/20211008210404712442.jpg`。

**截图**

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `C:\Users\USER\.codex\scratch\moekoe-7s-shots\d-offline-click.png` | 632394 | `DEC11A4CE256A96FAA8B326D7C1A648F1654C7B3550E4A7F11B2F3F79F466958` |
| `C:\Users\USER\.codex\scratch\moekoe-7s-shots\d-online-recovery-click.png` | 643653 | `E3CE89CFEC89B473526A77DC8194B0EE649AAF0B77F1DB59625745DFA77FF949` |

## 6. E. 歌单页封面不受影响——【真】

**操作**：首页 `.playlist-item` 第 1 张卡片（40 张）`scrollIntoView({block:'center'})` 后点封面中心 `(297,456)` → `location.hash` 变为 `#/PlaylistDetail?global_collection_id=collection_3_1106488526_421_0`。只导航，未动队列。

**结果**

- 详情页头部 `.detail-sliver-header` 内 `<img>`：`src = http://c1.kgimg.com/custom/480/20260321/20260321114701598571.jpg`、`naturalWidth = 480`、`complete = true`；`headerBg`（CSS 背景）为 `none`，即封面走 `<img>` 而非背景图
- 页面内大字封面（`class="cover-art"`）同一 URL、`naturalWidth = 480`、`complete = true`
- 首页卡片封面同样正常：40 张 `.playlist-cover`，`naturalWidth = 240`、`complete = true`，`src` 形如 `http://c1.kgimg.com/custom/240/20260321/…jpg`，`backgroundImage = none`
- 说明：宿主自己的 `sizable_cover` / `trans_param.union_cover` 路径（`c1.kgimg.com/custom/480/…`）与我们的 `imge.kugou.com/stdmusic/480/…` 路径互不干扰

**截图**

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `C:\Users\USER\.codex\scratch\moekoe-7s-shots\e-playlist-detail.png` | 294025 | `5845A67A2DC0C1A2BAF800301E266ADF7C912F17FEFDD57DF73BA02CDEF2CDE0` |

**未采集**：详情页歌曲列表行数（选择器 `songRows` 不匹配，返回 0，实际行数未采集）。

## 7. F. 歌手不被污染 + 面板不新增封面元素——【真】

**操作**：点回面板第 304 行（`大城小爱`），在点击前后各做一次面板 DOM 快照。

**歌手**

- 点前（宿主自己在放）`current_song` = `突然好想你 / 五月天`，`img = ""`（宿主自动切歌写的，见坑 15）
- 点后 `current_song = { hash: 774694637E…, name: 大城小爱, author: 王力宏, img: http://imge.kugou.com/stdmusic/480/20200620/20200620085235849588.jpg }`
- `PlayerControl.exposed.currentSong.author` 同样 **`王力宏`**（与 7k M.3 取样一致；走 `/privilege/lite` 没有把歌手改成 `singername` 之外的任何值）
- 播放推进：`dt 13637ms progress=5.005721` → `dt 15063ms progress=6.598324`，`.album-art` 1 个 img（`nw 480 / complete true`）

**面板不新增封面元素**

- 整面板计数（点击前 → 点击后）：`img 0 → 0`、`canvas 0 → 0`、`svg 0 → 0`、`background-image: url(...)` 节点 `0 → 0`、`picture 0 → 0`、`video 0 → 0`
- 面板 `.moekoe-panel__songs` 共 **491 行**，每行结构 `<div><button draggable="true">• 歌名</button><button>移除</button></div>`，每行 `img` 数 0
- 「正在播放」行（点击后 i=304）DOM 原文：
  `<div><button draggable="true">• 大城小爱（正在播放）</button><span>正在播放</span></div>` —— 该行 `img 0`、`bgUrl 0`
- 对照：点击前该标记在 i=50 `<div><button draggable="true">• 水手（正在播放）</button><span>正在播放</span></div>`，结构完全相同
- 结论：面板「正在播放」只加文字标记 `<span>正在播放</span>`，**没有任何封面元素**

**截图**

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `C:\Users\USER\.codex\scratch\moekoe-7s-shots\f-panel-after.png` | 376360 | `3BB72C4F5639B4E8564BF1403E291FDB4D04335B9C6FA7F2DEE6DFDD4D4963AC` |

## 8. G. 还原与存储对比——【真】

### 8.1 宿主队列：逐字节同基线

- 491 行，**31784 字节 = 31784 字节**，`SequenceEqual` 为真（逐字节相同）
- SHA-256（含尾换行）`B380D5350E4D2D1178E9A47D74BF6C2029CBAB6E076304A1AE16695AF6904793` = 7k M.4 基线
- SHA-256（不含尾换行）`29514B4C1DE3B630466C4348855082D8DC16BCD5E3BFA5C40A1476C1D7BA33C5`
- 队列 `img` 三态：`empty 491 / missing 0 / http 0`（与基线相同；没有任何一条被写成封面 URL，也没有键被删）
- dump 格式固定 `${i}\t${hash}\t${id}\t${source}\t${name}`，`source` 为 `undefined` 时渲染成字符串 `undefined`（写成空串会算出另一个 SHA，见坑 22）

### 8.2 插件存储：差异只在新增 `covers` 键

| 项 | 基线（`state-before.json`） | 收尾（`state-after.json`） |
| --- | --- | --- |
| 顶层键 | `[moekoe-multi-playlist:lists]` | `[moekoe-multi-playlist:covers, moekoe-multi-playlist:lists]` |
| keyDiffs | — | added: `covers`；removed: 无；changed: `lists`（见 8.3） |
| 整库规范哈希 | `ABA7F9C0405DD0DF9DD693D6445982E4864B69C510950E89FAADD0C4E1FA5474` / 64138 B | `8DF5E40B291D5D139A71CF69B14C450AC6B16F9C6B7BECAE8617DD8F11D5BE1F` / 72171 B |
| 各键字节 | `lists` 64106 | `covers` **8001**、`lists` 64106 |

### 8.3 `lists` 部分：只有 `records[0]` 变了

- `lists` 规范哈希（`canon.mjs` 口径）：`A3F1D50800CF5BA7478D5D89FA3D18348779CD8CDE9554AEA5EF7F19E744CB66`（前）→ `27E8EB9AFACCB0002C148B7008D49F6E44549930C652D710327F8C2D7430EA56`（后），规范字节都是 **64106 B**
- 逐路径 diff 共 **3 处**，全在 `lists.accounts.[REDACTED_ACCOUNT_ID].records[0]`：

| 路径 | 前 | 后 |
| --- | --- | --- |
| `…records[0].hash` | `8D288C3652EABA7CA6EF6CEF790CE9AC`（你的背包） | `774694637E522A7608DC8211A8332B7E`（大城小爱） |
| `…records[0].id` | 同上 | 同上 |
| `…records[0].name` | `你的背包` | `大城小爱` |

- 其余全部相同：`lists` 名称与条数 `0:老歌:491 / 1:列表 2:0 / 2:列表 3:16 / 3:列表 4:0 / 4:列表 5:0`、`browsing 0`、`current 0`、`active {accountId [REDACTED_ACCOUNT_ID], generation 1}`、`imported {accountId [REDACTED_ACCOUNT_ID], done true}`、`version 1`
- 追因（源码）：`lists-bundle.js:819-829` 的 `note(index, song, lease)` 会写 `doc.records[index] = { ...doc.lists[index].items[at] };` 然后 `persist(account.id)` —— 这是「从列表播放时记录上次歌曲」的既有功能，独立于封面路径，不是 `covers` 引入的写入。
- 结论：票面「`keyDiffs` 里不含 `lists`」按字面未完全成立，但唯一差异是播放记录（1 条记录的 hash/id/name），列表条目本身一条未动。

### 8.4 `covers` 条目（52 条）

- 条数 **52**；形状全部是 `{at, singer, url}`（`shapeAtSingerUrl 52`、`shapeAtUrl 0`、`otherShape 0`）
- `url: null` **0 条**、`url: ""` **0 条**、无 `singer` 的 **0 条**
- URL 主机全部为 `imge.kugou.com`，前缀全部是 `http://imge.kugou.com/stdmusic/480/`
- `at` 范围 `1794902006216–1794903060213`；超过 30 天 TTL 的条目 **0 条**
- 52 个 hash **全部**存在于宿主 491 行队列里（`queueHashesInCovers = 52`）
- 样例：
  - `128FF1EB86F117E43FDCB4CFCAEDA29B → { at: 1794902027527, singer: "刘若英", url: "http://imge.kugou.com/stdmusic/480/20250125/20250125121919120333.jpg" }`
  - `209B1B16446DB3CF3758974C4EE83DE2 → { at: 1794902008492, singer: "蛋小糕", url: "http://imge.kugou.com/stdmusic/480/20261114/20261114044804816833.jpg" }`
  - `248FE3F330C8EEE5C26F29932114A18B → { at: 1794902034277, singer: "伍佰 & China Blue", url: "http://imge.kugou.com/stdmusic/480/20200620/20200620053838742776.jpg" }`
  - `774694637E522A7608DC8211A8332B7E → { at: 1794902759781, singer: "王力宏", url: "http://imge.kugou.com/stdmusic/480/20200620/20200620085235849588.jpg" }`
  - `6DCF10DEA98A7C9F755BE385E822BE05 → { at: 1794903060213, singer: "郑智化", url: "http://imge.kugou.com/stdmusic/480/20211008/20211008210404712442.jpg" }`

### 8.5 冷备可回滚

- `C:\Users\USER\.codex\scratch\moekoe-7s-backup\`：`extensions\`（本插件 6 文件 + 第三方插件 6 文件）+ `config\config.json` + `storage\`（`000003.log`/`000005.ldb`/`CURRENT`/`LOCK`/`LOG`/`MANIFEST-000004`）
- `MANIFEST-sha256.txt` 18 行，逐文件 SHA-256；`RESTORE.md` 给出两条回滚路径与校验脚本

## 9. 对表陷阱（会直接导致误判的样例）

1. **必须按 hash 对表，不能按歌名/歌手**：`8563639D3847F8CB1B8B80D4D59F200E` 与 `774694637E522A7608DC8211A8332B7E` 是同一首「大城小爱」的两个 hash（队列第 69 行 / 第 304 行），它们各自独立条目、**指向同一个封面 URL**（`…/20200620/20200620085235849588.jpg`）。按歌名或歌手对表，会把两条当一条，进而把「取了几次图」数错。队列里「大城小爱」共 4 条：第 69/92/304/319 行。
2. **只看 `covers` 条数会误判「播放时也取了 50 次图」**：预热写入的 49 条 `at` 集中在 `1794902006216–1794902036484`（`15:53:26–15:53:56`，串行 350 ms 间隔）；本轮播放取图写入的 3 条 `at` 是 `1794902537321`（第 69 行预热命中前的补写）/ `1794902759781`（A 节）/ `1794903060213`（D 节恢复后）。按 `at` 时间簇区分，才能把「预热」与「按需取图」分开。
3. **`/privilege/lite` 无 query 的那一行不是插件**：宿主每次播放都会自带一条 payload 形的 `/privilege/lite`（日志同样写 `[OK]`，实际 502），数「插件取了几次图」必须只数 `?hash=<32位>`。
4. **`current_song.img = ""` 不等于插件失败**：宿主自己切歌（歌曲播完自动下一首、随机播放）会把 `current_song` 的 `img` 写成空串、并新分配 id（本轮实测出现过 `id: 492`，而队列 id 只到 491；那次宿主自己播的是 `月光 (LPCD) / 胡彦斌`）。判「有没有封面」必须锚定被点那首，且看清是谁写的。

## 10. 观测限制（未验证 + 为什么）

| 项 | 状态 | 为什么 |
| --- | --- | --- |
| 「离线取图失败」这条路径 | 未验证 | CDP `emulateNetworkConditions{offline}` 只作用于渲染进程；封面取图经宿主主进程 IPC，离线期间仍发出并 `[OK]`（`16:10:36.723` 那行）。这条路径只能在真正断网（拔网/防火墙）或改代码注入失败时验 |
| 离线时播放是否照常 | 不可成立 | 宿主音频流来自远端 CDN，离线同时断音频；不是插件能改变的范围 |
| imge 第二次请求是否命中磁盘缓存 | 未采集 | 本轮没抓 `Network.responseReceived` 的 `fromDiskCache` / `encodedDataLength` |
| E 详情页歌曲列表行数 | 未采集 | 选择器未匹配（`songRows` 返回 0） |
| B/C 的最终结论 | 待 #31 后复测 | 本轮包里预热仍在（`PREWARM_MAX 50`），「第二次」天然命中；#31 取消预热后需在新包上复测「未命中只取一次」与「命中零请求」 |
| #29 的本地来源判定 | 不适用本轮 | 装的是 82943 B 包（#27 补修后、#29 合并前），不含 #29；#29 只影响本地歌来源，不影响在线封面路径 |

## 11. 本轮新踩到的坑（接 7k 十二条之后编号）

13. `/privilege/lite` **抓不到在渲染进程 CDP 里**：该请求由宿主主进程发出，只能在 `%APPDATA%\moekoemusic\logs\main.log` 里数 `内置 API 输出: [OK] /privilege/lite…`，并且必须区分 `?hash=<32位>`（插件）与无 query（宿主自己播放）。
14. 新包**启动即自动预热** `covers`（`PREWARM_MAX 50`、350 ms 间隔、只对 `source === 'online'`），所以「升级零写入」只能对队列与 `lists` 成立；判零写入别拿整库规范哈希。
15. 宿主自己切歌会写 `current_song.img = ""` 并新分配 id（本轮见到 `id 492`），`current_song.img` 为空不能直接归因插件。
16. CDP 离线只影响渲染进程；主进程 IPC 的取图不受影响，所以此法测不到「离线取图失败」，只能测「不写负缓存」。
17. 宿主音频流在远端 CDN（`http://fs.youthandroid2.kugou.com/…`），离线时插件的「播放位置没有推进」是环境结果。
18. 面板的「正在播放」标记跟的是**插件自己最后播放的那首**，宿主自己切歌不会更新它（本轮宿主已在放 `月光 (LPCD)`，面板仍标 i=50 的「水手」）。
19. 首页 `.playlist-item` 必须先 `scrollIntoView({block:'center'})` 再取 `getBoundingClientRect()`；不滚动时卡片中心 y≈1249 落在视口外，点击无效且 `location.hash` 不变（第一次就是这么白跑的）。
20. `jsonEval` 已经 `JSON.parse` 过返回值，脚本里再 `JSON.parse(...)` 会抛 `SyntaxError: "[object Object]" is not valid JSON`（D/E 脚本第一版都踩了）。
21. 打印 `lists` 的规范串会刷爆终端（64 KB 单行），报告只能打哈希、字节数与短值；比较要做逐路径 diff。
22. 队列 dump 的 `source` 必须让 `undefined` 原样渲染成字符串 `undefined`，写成空串会算出与基线不同的 SHA（第一版基线就是这么算错的）。
23. 第三方插件目录本轮实测是 **6 个文件**（`content.js`/`icons.jpg`/`LICENSE`/`manifest.json`/`popup.html`/`README.md`），7k 文档记的是 7 个；备份清单以实测为准。

## 12. 复现脚本（`C:\Users\USER\.codex\scratch\moekoe-7s-tools\`）

| 脚本 | 作用 |
| --- | --- |
| `p-lib.mjs` / `p-ui.mjs` / `canon.mjs` | CDP 连接、上下文选择（`auxData.frameId === target.id`）、受信点击、规范哈希 |
| `s0-baseline.mjs <tag>` | 基线 dump：队列文本/完整数组/`img` 三态、当前曲、插件存储规范哈希、`aside` dataset |
| `s3-click.mjs <row> <tag> <hash>` | 点面板第 N 行 → current_song / `.album-art` / `main.log` 按 hash 计 `/privilege/lite` / CDP 计 `imge` |
| `s4-offline.mjs <row> <hash>` | 同连接断网 → 点播 → 断言 → 恢复 → 再点（D 节） |
| `s5-e-playlist.mjs` | 首页卡片 → 歌单详情页封面（E 节） |
| `s6-f.mjs` | 点回第 304 行 + 面板 DOM 计数与「正在播放」行结构（F 节） |
| `x6-queue-check.mjs <tag>` | 队列重 dump 与字节比对（G 节） |
| `x7-g-storage.mjs` / `x8-lists-diff.mjs` | 存储对比、`lists` 逐路径 diff、`covers` 形状统计（G 节） |
| `x9-report-numbers.mjs` | 报告用的紧凑数字（整库哈希、`covers` 异常样例） |

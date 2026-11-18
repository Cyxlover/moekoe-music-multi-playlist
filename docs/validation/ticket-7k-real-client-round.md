# 7k 一轮真机复验：#17 选择器三处修复与 #18 假开播修复

分级标记：**【真】**（真实客户端 / 真实账号 / 真实音频上直接观测）、**【真+构造前置】**（音频与来源真实，唯一非产品路径动作是「条目怎么进列表」，逐条注明构造点）、**【隔离】**（仓库内复制运行时或 `node:test`）、**【源码】**（只读源码）、**【推断】**（推论）。

本轮只验证 #17（7h）与 #18（7i）的修复，不代表全规格验收通过。

状态：**完成**（A 基线 ✅ / B 安装 ✅ / C #17-A Esc ✅（正常路径；同路径上的时序缺陷见 C.6，已开 #21，修复中）/ D #17-B 拒绝文案 ✅ / E #17-C 文档一致 ✅ / F #18 半断网 ✅ / G #18 联网 ✅ / H 还原 ✅ / I 宿主封面基准（事实已定，封面修复未验证：数据限制）/ J `/images` 通道实测 ❌ 拿不到 / K `/audio` 与 `/search` 取样：`/audio` 无封面字段、`/search` 仅「歌名+歌手」入参可命中 / L `/privilege/lite` 按 hash 取封面 ✅ 能 / M 补测：① `output`/`hint` 时序 ✅ 通过、② #22 封面仍为占位图（`current_song` 无 `img` 键，已撤回 I 节「数据限制」结论，数据侧待 #27 验证）、③ `singername` 与 `current_song.author` 一致）。逐节结论见文末「本轮判定汇总」。

## A. 环境与基线

### A.1 冷备【真】

票面要求先备份再动手。备份在**客户端仍在运行**时完成（热复制），因此扩展存储是可用快照而非关停态镜像。

| 项 | 值 |
| --- | --- |
| 备份根 | `C:\Users\USER\.codex\scratch\moekoe-7k-backup` |
| 清单 | `MANIFEST-sha256.txt`，**19 行**，每行 `SHA256  字节数  相对路径`，文件 SHA-256 `6844DB106239B5F3CA791906E5D40D537C9910CD2462295E7B5A2AE725A0E223` |
| 还原说明 | `RESTORE.md`（前置条件、最短路径、全量回滚、逐文件校验脚本） |
| `extensions\` 全量 | 13 个文件：本插件 6 个 + 第三方 `MoeKoe-Music-Total-Play-Time-…` 7 个 |
| `config.json` | 1 个，1568 B，SHA-256 `EDB084E58B66544B7D0225B843625A65E4B2B1B9BC4EFA6436657F8DE2C69980` |
| 插件存储 `Local Extension Settings\doiejbiaefndbbonfdbfgiefgalocnhk\` | 6 个文件 |

旧版（#17/#18 修复之前）六文件的字节与 SHA-256：

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `manifest.json` | 783 | `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766` |
| `panel.css` | 12037 | `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB` |
| `worker.js` | 24129 | `43BD86B0E6695607000C3553510D2ECCF504649851B68819D16E85DB53517EAA` |
| `lists-bundle.js` | 70837 | `0BD82C1C4ACF054F60AD3706DD2C26736FA420C83D825F6DC918318DEF444E0A` |
| `isolated.js` | 33428 | `3232C324E3B8FDDA3F269BF5899F7951895172B6A096D95FFAFB7144727C18FE` |
| `capability-main.js` | 24895 | `5EB3F1ABB55DB17126EAEE2746DFBD3BD3ACFF7A455549DB54F3AEBE02DF47AC` |

扩展存储里 `000003.log` 在复制过程中被 LevelDB 压缩过（列举时 **1815794 B**，复制完成 **2682709 B**，SHA-256 `62969756A42C0D7AC022DB1BB2F78290846839CD1FEEDA9B011F6F970A8468EC`）。这是热复制的正常现象，`RESTORE.md` 已写明。

### A.2 新包【真】

| 项 | 值 |
| --- | --- |
| 包 | `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip` |
| 字节 / SHA-256 | **61190** / `6AC328C06DC6477EDC870842FBAF42502DC523CFB2B5133F2FD3685F19464ED1` |
| ZIP 条目 | 6 个，全部在 `moekoe-multi-playlist/` 一层目录下 |
| 行尾 | 包内六文件均为 **LF**（`crlf=False`） |

六条目与仓库 `HEAD`（`e980ed8`）blob 逐字节相等（`git hash-object --no-filters` 对解压文件取 blob）：

| 文件 | 字节 | ZIP 内 SHA-256 | ZIP blob | `HEAD` blob | 相等 |
| --- | --- | --- | --- | --- | --- |
| `manifest.json` | 783 | `fb53bdd25529…` | `9e6894a0` | `9e6894a0` | ✅ |
| `panel.css` | 12037 | `1e9ae4066156…` | `dbc51102` | `dbc51102` | ✅ |
| `worker.js` | 24129 | `43bd86b0e669…` | `0a8f89c0` | `0a8f89c0` | ✅ |
| `lists-bundle.js` | 71312 | `783e010b965e…` | `beb5f108` | `beb5f108` | ✅ |
| `isolated.js` | 39942 | `16f3119e155a…` | `4bd8b7a7` | `4bd8b7a7` | ✅ |
| `capability-main.js` | 25888 | `2341950121a9…` | `fdbb8a23` | `fdbb8a23` | ✅ |

与旧版对比：`capability-main.js` 24895→25888、`isolated.js` 33428→39942、`lists-bundle.js` 70837→71312，`manifest.json` / `panel.css` / `worker.js` 字节未变。

### A.3 改动前的宿主与数据基线【真】

采集方式：CDP `http://127.0.0.1:9333` 连到唯一 `file://` 页面目标，在页面 **MAIN** 世界读
`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s` 的 `MusicQueue` / `MoeData`，
在插件 **ISOLATED** 世界（`chrome-extension://doiejbiaefndbbonfdbfgiefgalocnhk`）读 `chrome.storage.local`。
只读，不订阅、不包装。

| 项 | 基线值 |
| --- | --- |
| 宿主进程 | 5 个，主进程 **PID 46928**，命令行含 `--remote-debugging-port=9333`，启动于 17:11:21 |
| 账号 | `[REDACTED_ACCOUNT_ID]` |
| 宿主队列 | **491 首**，条目字段 `{id, hash, name, author, img:"", timeLength:0}` |
| 当前曲 | `8FB2573ACA4189E642C5804DBB2E2D81`「心要让你听见」，`playing=false`，`localStorage['player_progress']="8.696042"` |
| 插件 `data-ready` | `accountId=[REDACTED_ACCOUNT_ID]`、`lists[0].count=491`、`lists[1..4].count=0`、**`imported:null`** |
| 插件 `data-adopt` | `active=false`、`counts=[491,0,0,0,0]`、`names=["列表 1"…"列表 5"]` |
| `aside[data-moekoe-writable]` | 存在（旧版就有） |
| `[data-moekoe-adopt-source]` | **0 个**（旧版就没有） |
| 宿主日志 `logs\main.log` | **432777 B / 8123 行**，SHA-256 `5A5D9D9EC6D97F643035F7C802CF4C6386A6F2EBBBEFEFA92BD2557E7E640CA3C`（重启前的定位基线） |

关键 dump（`C:\Users\USER\.codex\scratch\moekoe-7k-dumps\`）：

| 文件 | 内容 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| `queue-before-k.txt` | 491 行 `序号<TAB>hash<TAB>id<TAB>source<TAB>曲名` | 31784 | `B380D5350E4D2D1178E9A47D74BF6C2029CBAB6E076304A1AE16695AF6904793`（不含尾换行 `29514B4C1DE3B630466C4348855082D8DC16BCD5E3BFA5C40A1476C1D7BA33C5`） |
| `queue-before-k.full-array.json` | 队列完整条目对象，供 `MusicQueue.setQueue()` 写回 | 73197 | `DF931488A51479B1888A7412961859F383BEF4076BC63BBA4CB2CFD9059D4E96` |
| `state-before-k.json` | 插件存储 `moekoe-multi-playlist:lists` 全量（缩进） | 112607 | `9410DA84C7E099C6F5B4750B03EACC757786D957EBC12F8705E0C7A5FF9EA78A` |

插件存储结构（`state-before-k.json` 的键路径）：

```
moekoe-multi-playlist:lists
  accounts["[REDACTED_ACCOUNT_ID]"].browsing = 0
  accounts["[REDACTED_ACCOUNT_ID]"].current  = 0
  accounts["[REDACTED_ACCOUNT_ID]"].lists    = 5 个，条目数 [491,0,0,0,0]
  accounts["[REDACTED_ACCOUNT_ID]"].records  = ["8FB2573ACA4189E642C5804DBB2E2D81", null, null, null, null]
  active   = { accountId: "[REDACTED_ACCOUNT_ID]", generation: 1 }
  imported = { accountId: "[REDACTED_ACCOUNT_ID]", done: true }
  version  = 1
```

`data-ready.imported` 是 `null` 而存储里 `imported.done=true`：两者不是同一个字段——
`data-ready.imported` 只表示「这一轮有没有新导入」，`null` 即没有新导入，符合票面「`imported` 为空（不重复导入）」。

> 宿主启动时弹出的「音频加载失败」是长期既有现象（用户确认点确定即可、音频正常），本轮不作为缺陷记录。

## B. 安装与升级【真】

### B.1 优雅退出

用宿主自己的全局快捷键退出，不按进程名批量结束：向窗口（`uia:hwnd:2034996:pid:46928`，标题「MoeKoe 萌音」）发 `Ctrl+Q`（`settings.shortcuts.quitApp`），3 秒后 `Get-Process -Name 'MoeKoe Music'` 计数 **0**。

宿主日志同步写下退出痕迹（`main.log` 8124–8126），说明插件是被宿主的卸载流程收掉的，不是被信号打断：

```
8124: [2026-11-16 20:18:58.528] [info]  卸载插件: 多播放列表
8125: [2026-11-16 20:18:58.529] [info]  卸载插件: MoeKoe Music 累计听歌时长插件
8126: [2026-11-16 20:18:58.530] [info]  插件 IPC 处理程序已注销
```

### B.2 覆盖安装

只覆盖六个文件，不删目录、不动第三方插件目录：

```
Copy-Item C:\Users\USER\.codex\scratch\moekoe-7k-tools\zipx\moekoe-multi-playlist\* `
          "$env:APPDATA\moekoemusic\extensions\moekoe-multi-playlist\" -Force
```

落盘后逐文件取 SHA-256，与 ZIP 条目**三方一致**（ZIP 内 = 落盘 = 仓库 `HEAD` blob，见 A.2）：

| 文件 | 字节 | 落盘 SHA-256 |
| --- | --- | --- |
| `manifest.json` | 783 | `FB53BDD25529E644A4E5DF18D5CD9F25F466B28B0144A521CA9DC26E63BC1766` |
| `panel.css` | 12037 | `1E9AE40661565165760B518C5B4A1279CAD364DE29A00A8CB2DB85ACB9BEA4DB` |
| `worker.js` | 24129 | `43BD86B0E6695607000C3553510D2ECCF504649851B68819D16E85DB53517EAA` |
| `lists-bundle.js` | 71312 | `783E010B965E6B69FEB323FD61CC4EBC425730FE668D008FF19BD23BE3D2B4A1` |
| `isolated.js` | 39942 | `16F3119E155AE7B4FAA261CFCCB7FD3A7D83EC1BED75863A858E0F200BDD642A` |
| `capability-main.js` | 25888 | `2341950121A980D334C08930930F45F9228549172346EF9D21159A9358041577` |

目录里仍是这 6 个文件，无残留。

### B.3 重启并等待窗口

宿主启动顺序是 `await initializeExtensions()` 再 `createWindow()`（`electron/main.js:48-56`），所以换完文件**必须重启**才会重新加载插件——只刷新页面不够。用同一启动参数 `--remote-debugging-port=9333` 启动：

- 新窗口 `uia:hwnd:8655832:pid:58904`，**新主进程 PID 58904**，启动于 20:19:51，`MoeKoe Music` 进程共 6 个（旧实例已全部退出，未出现双实例）。
- CDP `http://127.0.0.1:9333/json` 返回 2 个 target：`page | file:///E:/…/resources/app.asar/dist/index.html#/` 与 `service_worker | chrome-extension://doiejbiaefndbbonfdbfgiefgalocnhk/worker.js`。后者的存在本身就是新版 `worker.js` 已被注册的证据。

### B.4 宿主日志加载行

`main.log` 重启后 433465 B / 8131 行（重启前 432777 B / 8123 行，`lastWrite 20:19:53`）。新增段：

```
8127: [2026-11-16 20:19:51.936] [info]  插件 IPC 处理程序已注册
8128: [2026-11-16 20:19:51.962] [info]  成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)
8129: [2026-11-16 20:19:51.964] [info]  成功加载插件: MoeKoe Music 累计听歌时长插件 (donpolckidgcgofhpjbponocihjbiioa)
```

第 8128 行即票面要求的 `成功加载插件: 多播放列表`，且带的就是本插件的运行时 extension id。

### B.5 注入、账号与列表数

`document.querySelector('aside[data-moekoe-writable]')` 存在（注入成功）。该元素同时挂着 `data-ready`、`data-adopt`、`data-collapsed`，本轮实测 dataset 键恰为 `["adopt","collapsed","moekoeWritable","ready"]`；`data-view` / `data-probe` / `data-menu` / `data-failed` / `data-waiting` 均缺省（即无失败、无等待态）。

`data-ready`（原样 JSON）：

```json
{"accountId":"[REDACTED_ACCOUNT_ID]","instance":"19a2cbb2-1c4f-4672-b24f-bc15d8831d1d",
 "lists":[{"index":0,"name":"列表 1","count":491,"record":"8FB2573ACA4189E642C5804DBB2E2D81"},
          {"index":1,"count":0,"record":null}, … {"index":4,"count":0,"record":null}],
 "imported":null}
```

| 票面断言 | 实测 | 判定 |
| --- | --- | --- |
| 账号是 `[REDACTED_ACCOUNT_ID]` | `accountId=[REDACTED_ACCOUNT_ID]` | ✅ |
| 列表 1 仍是 491 首 | `lists[0].count=491` | ✅ |
| `imported` 为空（不重复导入） | `imported=null` | ✅ |
| 新实例（不是旧内存态） | `instance` 由基线 `1ccca596-…` 变为 `19a2cbb2-…` | ✅ |

`data-adopt` = `{"active":false,"key":null,"count":null,"tooMany":null,"conflict":null,"pick":null,"source":null,"canConfirm":false,"names":["列表 1"…"列表 5"],"counts":[491,0,0,0,0]}`，与基线一致；`data-collapsed="false"`。

### B.6 升级没有写存储【真】

重启后重取 `chrome.storage.local.get(null)` 存为 `state-after-restart.json`，与 `state-before-k.json` 做**键排序后的规范 JSON**比对（两份文件缩进不同、字节数不同，必须比语义）：

| 项 | 值 |
| --- | --- |
| 规范字节数 | 均为 **61987** |
| 规范 SHA-256 | 均为 `1DF3E2C0D2D30D12E4726B40FFE02881EC672A9AFFB5762F95FF420D9DDD7588` |
| 逐路径差异 | **0 条**（`same:true`） |

即：换包 + 重启 + 注入都没有写插件存储，`imported.done` 仍是 `true` 且没有重新导入。这个规范哈希 `1DF3E2C0…` 因此成为后续各节「存储零写入」的统一判据。

### B.7 一处只记观测、不下结论的差异

`data-ready.lists[0].record`：基线（旧版）是 `CF652DD52EF0AC8B4449CB39FF04A7DD`（= 列表 1 第 1 首的 id），换包后是 `8FB2573ACA4189E642C5804DBB2E2D81`（= 存储 `records[0].id`）。新版取值与源码一致（`prototypes/version-adapter/mv3-writable/lists-bundle.js:613`：`record: doc.records[index]?.id ?? null`），旧版为何取到首曲 id 本轮未追查，只记为观测。

## C. #17-A 弹窗 Esc 取消【真】

### C.1 用什么触发「整体替换」（先说清观测手段）

票面要的是「宿主原生『播放全部』触发整体替换 → 选取器出现」。真机上该 UI **没有字面写着「播放全部」的按钮**，实测如下，并据此选定了等价的原生入口：

| 位置 | 实测 | 结论 |
| --- | --- | --- |
| 首页 `#/` | 按「播放全部 / 播放 / 全部播放」搜可见文本，命中 **0** 个（`probe-playall.js`） | 首页没有入口 |
| 歌单详情 `div.actions` | 只有 `播放`（`button.primary-btn`，85×39）与一个无文字的 `more-btn` | 详情的「播放」就是整份播放该歌单 |

因此本轮用**宿主自己的 `播放` 按钮**触发整体替换：`Input.dispatchMouseEvent` 发 `mouseMoved → mousePressed → mouseReleased`（`button:'left'`, `clickCount:1`），坐标取 `getBoundingClientRect()` 中心（实测 451,290），返回 `topIsSelf:true`（命中元素即目标本身，未被插件面板遮挡）。**没有退化成 JS 直调 `addPlaylistToQueue`**。

> 措辞约定：本节所有「点 `播放`」一律指**详情页 `div.actions` 里的 `播放`（`button.primary-btn`）**。这就是本版 UI 里触发整体替换的入口，与票面写的「播放全部」是同一类操作；**本版 UI 的实际文案是「播放」，「播放全部」这四个字在真机界面上并不存在**（见上表）。请不要把本节记成「播放全部已验证」。

换的两个歌单（都不是当前那 491 首，原因见 `prototypes/version-adapter/mv3-writable/lists-bundle.js:232-251`：`classifyQueue` 在长度相同且逐位 key 相同时返回 `same`，不会弹选取器）：

| 歌单 | URL | 首数 | 实测队列 |
| --- | --- | --- | --- |
| 我喜欢（「约定喜欢的音乐」） | `#/PlaylistDetail?global_collection_id=collection_3_[REDACTED_ACCOUNT_ID]_2_0&listid=2` | 16 | `queueLen=16` |
| 考研数学必考曲目 | `#/PlaylistDetail?global_collection_id=collection_3_[REDACTED_ACCOUNT_ID]_11_0&listid=11` | 10 | `queueLen=10` |

### C.2 选取器出现、拿到焦点、五个列表是实际名称

点完 `播放` 约 2.2 s 后读插件面板（隔离世界）：

| 断言 | 实测（16 首那次） | 判定 |
| --- | --- | --- |
| 弹窗出现 | `.moekoe-panel__adopt` 的 `hidden=false` | ✅ |
| 拿到焦点 | `document.activeElement` 就是这个 DIV（`isPick:true`、`inPick:true`），`tabIndex=-1` | ✅ |
| 标题 | `宿主队列已整体替换` | ✅ |
| 提示句 | `选一个列表，用这 16 首整份覆盖它；其余列表不会变` | ✅ |
| 五个列表行 | `列表 1 (491)`、`列表 2 (0)`、`列表 3 (0)`、`列表 4 (0)`、`列表 5 (0)` | ✅ |
| 确认按钮初始禁用 | `同步到这个列表`，`disabled=true`（未选列表） | ✅ |
| 冲突来源按钮 | `document.querySelectorAll('[data-moekoe-adopt-source]').length === 0` | ✅（本机无跨来源同 hash 冲突） |

关于「五个列表名是实际名称」：本账号这五个列表在插件里存储的名字**就是**「列表 1…列表 5」（见 A.3 的 `data-ready.lists[].name`），所以行文本与 `data-adopt.names` 逐字相同；本轮没有改名，故无法用「名字与占位不同」来区分，只能断言两者一致（`names`、行文本、`counts` 三处同源）。第二次（10 首）复验同一组数据，仅 `count=10`、提示句换成 `用这 10 首`。

截图：`C:\Users\USER\.codex\scratch\moekoe-7k-dumps\ui-adopt-picker.png`。

### C.3 Esc 取消（焦点在选取器内）【真】

派发真实的 `Input.dispatchKeyEvent`（`rawKeyDown` + 30 ms + `keyUp`，`key:"Escape"`、`code:"Escape"`、`windowsVirtualKeyCode:27`）后 900 ms 读状态：

| 断言 | 实测 | 判定 |
| --- | --- | --- |
| 弹窗关闭 | `hidden=true`，`data-adopt.active=false`，`key/count/pick/source` 全 `null` | ✅ |
| 面板给中文提示 | `p.moekoe-panel__hint` 文本 = `已取消同步` | ✅ |
| 焦点释放 | `document.activeElement` 变成 `BODY` | ✅ |
| 宿主队列未被改 | `queueLen=16`（仍是 `播放` 换上的那 16 首） | ✅ |

截图：`ui-after-esc.png`。

### C.4 Esc 取消（焦点先回到 `body`）【真】

用户的真实路径是「点完宿主按钮 → 焦点还在宿主那边」，所以单验「焦点在选取器里」不够。做法：弹窗开着时受信点击详情页头部 `div.header.detail-sliver-header`，断言 `document.activeElement === document.body`（`isBody:true`），再派发同一个 Esc：

| 采样点 | `data-adopt.active` | `hidden` | 面板提示 |
| --- | --- | --- | --- |
| Esc 前（`t0=21:32:37.859`） | `true` | `false` | — |
| **+200 ms** | **`false`** | **`true`** | `已取消同步` |
| +1000 ms | `false` | `true` | `已取消同步` |

即**焦点在 `body` 时 Esc 也能取消**，且关掉之后没有自己弹回来。这依赖 `prototypes/version-adapter/mv3-writable/isolated.js:426-440` 的 document 捕获阶段监听（`bindDocumentKeys(active)` 在 `:449` 由 `paintAdopt()` 挂/摘），而不是元素级监听（`:413-419` 只覆盖「焦点已在选取器里」）。

### C.5 Esc 不触发宿主播放器快捷键【真+源码】

两条独立证据：

1. **【真】宿主全局快捷键表里根本没有 Esc**。读 `%APPDATA%\moekoemusic\config.json` 的 `settings.shortcuts`：
   `{"mainWindow":"Ctrl+Shift+S","quitApp":"Ctrl+Q","prevTrack":"Alt+Ctrl+Left","nextTrack":"Alt+Ctrl+Right","playPause":"Alt+Ctrl+Space","volumeUp":"Alt+Ctrl+Up","volumeDown":"Alt+Ctrl+Down","mute":"Alt+Ctrl+M"}`
   —— 没有任何一格是 Escape，所以 Esc 在配置层就不可能命中这些动作。
2. **【源码】**插件只在捕获阶段拦 Esc、别的键一概放行（`isolated.js:426-432`：`if (code !== 'Escape' && code !== 'Esc') return;`），且弹窗关掉就摘监听（`:433`、`:695` 的 `bindDocumentKeys(false)`），不留常驻吞键；宿主 `PlayerControl` 是在 document 上按**冒泡阶段**注册 keydown，捕获阶段必然先跑。
3. **【真】秒级采样**：Esc 前后 `playing` 一直是 `true`、`current.hash` 未变、进度继续自然前进（`82.403345 → 86.924279`），没有出现暂停/切歌/跳转。

### C.6 Esc 取消后选取器被重新打开【真+源码，可复现】

这条不是花絮：同一套自然操作（真点导航 → 真点卡片 → 真点 `播放` → 真点头部把焦点移回 `body` → 真 `Escape`）在真机上**会以一定比例出现「Esc 之后弹窗仍开着」**。共 5 次自然路径尝试，其中 **2 次复现**（22:51 之前那次与 b1），另外 3 次正常关闭：

| 时刻（Esc） | 歌单 / 首数 | 焦点在 body | +300 ms | +1 s | +3 s | +10 s | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 21:29–21:31（首见） | 考研数学必考曲目 / 10 | 是 | active | active | active | active（>30 s 仍开） | **复现** |
| 21:32:37.859 | 考研数学必考曲目 / 10 | 是 | 关 | 关 | — | — | 正常 |
| 21:51:21.155（b1） | 苏音唯美，爱泷不悔 / 58 | 是 | active | active | active | active（到 22:00 前一直开） | **复现** |
| 21:58:38.024（b2） | 考研数学必考曲目 / 10 | 是 | 关 | 关 | 关 | 关 | 正常 |
| 21:59:59.583（b3） | 苏音唯美，爱泷不悔 / 58 | 是 | 关 | 关 | 关 | 关 | 正常 |

复现时的实测细节（b1，`C:\Users\USER\.codex\scratch\moekoe-7k-dumps\stuck-panel-b1.json`）：

| 项 | 值 |
| --- | --- |
| `data-adopt.active` / `hidden` | `true` / `false`（+300 ms 起直到 +10 s 不变） |
| 面板提示 `p.moekoe-panel__hint` | **`已取消同步`** —— 只有 `closeAdopt` 会写这句（`isolated.js:531/:538`），所以「Esc 没生效」可以排除，实际是**关掉之后又被打开** |
| `data-view` | 存在，527 字符（键：`accountId,current,browsing,lists,effect,save,hint,playing,currentSong`） |
| 确认按钮 | `pick=null` 故 `disabled=true`；点 `[data-moekoe-adopt-row="2"]` 后 `pick=2`、按钮**变为可点** → 卡住的弹窗仍是活的，用户没有被锁死 |
| 再按一次 Esc | **可关**：+400 ms `active=false`/`hidden=true`，+3 s 仍关 |

**源码判断（【源码】，可判定）**：代码结构上这是一条真实存在的路径，三个环节缺一不可——

1. `isolated.js:524-541` `closeAdopt(dismiss)` 先把 `adoptOffer / adoptPick / adoptSource / adoptProblem` 全部清空，**然后才**异步发 `ui.dismissQueue(offer.key)`；
2. 与此同时，`queueTick()`（`isolated.js:583-599`）里可能正有一次 `const seen = await ui.queueOffer()` 在飞；应答到达时若有 `seen.offer`，就走 `:591-595` 的 `openAdopt(seen.offer)`。而 `openAdopt`（`:515-521`）用 `const same = adoptOffer && adoptOffer.key === offer.key;` 判断「是不是同一次替换」，此时 `adoptOffer` 已被 ① 清成 `null`，`same` 恒为 `false` → 重新 `adoptOffer = offer` → `paintAdopt()` 把 `hidden` 改回 `false`，弹窗重开；
3. 重开之后 `queueTick()` 开头的 `if (adoptOffer) return;`（`:586`）让后续观测全部短路，**没有任何机制再把弹窗关掉**，所以它会一直停在那里，直到用户再按一次 Esc 或点取消。

还可以看到 worker 侧给了第二条同向的路径：`lists-bundle.js:1126-1133` 的 `async queueOffer()` 在 `await attach(); await session.settled();` **之后又调 `noteQueue()`**（`:967-977`），若 `dismissQueue` 尚未被 worker 处理，`seen.asked` 仍是 `false`，同一个 key 会被重新登记成 `pendingAdopt = { key: seen.key, lease: currentLease() }`，于是「取消」在 worker 侧被撤销，后续应答继续带 `offer`。

**结论（三选一，按要求）**：**可复现**。5 次自然路径尝试复现 2 次（约 40%，含父代理要求的 3 次重试中的 b1 那一次）；且源码上唯一能同时解释「提示已是 `已取消同步`」与「弹窗仍 active」的链路，就是上面 1→2→3（worker 侧 `noteQueue` 是第二条同向路径）。**本轮只记录事实，不改产品代码**；已另开修复票 **#21（7l）**，状态是**修复中**，真机复验待 #21 合并后由父代理另起一轮补做。

现场快照保留在 `C:\Users\USER\.codex\scratch\moekoe-7k-dumps\stuck-panel-b1.json`（**不要删**，修好后要拿它对照）。

对 #17-A 判定的影响：C.3/C.4/C.8 的「Esc 真能取消」在正常路径上**通过**；本条是**同一条取消路径上的时序缺陷**，命中时表现为「Esc 后弹窗还在」，用户需再按一次 Esc——已如实记入判定表下方附注，不作为掩盖。该缺陷**已开票 #21（7l），修复中**；本轮不修、不等它，#21 合并后另行补一轮真机复验（由父代理发起）。

### C.7 Esc 路径零写入【真】

两次 Esc 后各重取一次 `chrome.storage.local.get(null)`，与基线做规范 JSON 比对：

| 快照 | 规范 SHA-256 | 与基线比 |
| --- | --- | --- |
| `state-before-c.json`（点 `播放` 前） | `1DF3E2C0D2D30D12E4726B40FFE02881EC672A9AFFB5762F95FF420D9DDD7588` | 相同 |
| `state-after-esc.json`（C.3 之后） | `1DF3E2C0D2D30D12E4726B40FFE02881EC672A9AFFB5762F95FF420D9DDD7588` | **0 条差异** |
| `state-after-esc2.json`（C.4 之后） | `1DF3E2C0D2D30D12E4726B40FFE02881EC672A9AFFB5762F95FF420D9DDD7588` | **0 条差异** |

即「弹窗出现 → Esc 取消」整个来回没有写插件存储：`counts` 仍是 `[491,0,0,0,0]`，没有产出任何 adopted 记录。

### C.8 本节判定

| 票面断言 | 判定 | 依据 |
| --- | --- | --- |
| 弹窗 Esc 真能取消 | **通过** | C.3（焦点在弹窗内）、C.4（焦点在 body）|
| 含焦点在 `body` 时 | **通过** | C.4，+200 ms 关闭，+1000 ms 未回弹 |
| Esc 不触发宿主播放器快捷键 | **通过（真+源码）** | C.5：`settings.shortcuts` 无 Esc；秒级采样无暂停/切歌 |
| 取消路径零写入 | **通过** | C.7，两次快照规范哈希均等于基线 |

附注（必须一并读）：

1. **C.6 是同一条取消路径上的时序缺陷，已复现（5 次自然路径 2 次），#21（7l）修复中，真机复验待合并后补**：命中时表现为「Esc 之后弹窗又被打开并停住」，用户需再按一次 Esc（第二次按必关，b1 实测）。所以本节的「Esc 真能取消」是**正常路径通过**，不是「取消永远一次生效」。
2. 「播放全部」四个字在真机 UI 上不存在，本节用的是详情页 `div.actions` 的 `播放`（`button.primary-btn`）（C.1）。

## D. #17-B 队列变化后的确认被拒【真】

票面要求：弹窗打开之后队列又变了，此时点确认要给**中文短句**提示（不是裸 JSON）、弹窗不关、五个列表数字与「用这 N 首」的 N 刷新成新值、存储零写入；之后重选列表再确认要真的落地。

### D.1 制造「弹窗打开后队列又变」

1. 在**考研数学必考曲目**（10 首）上点详情页 `播放` → 队列变 10 首，选取器弹出：`data-adopt.active=true`、`count=10`、`counts=[491,0,0,0,0]`、`pick=null`、`canConfirm=false`、hint `选一个列表，用这 10 首整份覆盖它；其余列表不会变`、`key` 长 421 字符。
2. **弹窗保持打开**不动它，再用真实 UI 把队列换成**我喜欢**（16 首）：导航「音乐库」→ 点卡片 → 点 `播放`。`queueLen` 由 10 变 **16**（`firstHash=3C7962FE…`、`lastHash=542756F3…`），当前曲换成 `FBD3F85F…`「拾忆」。
3. 此时弹窗仍是**旧快照**（`count=10`，hint 仍写「这 10 首」）——因为 `isolated.js:586` 的 `if (adoptOffer) return;` 让 `queueTick` 在有待办时短路，这正是 #17-B 要处理的场景。

### D.2 点确认 → 被拒，但给的是人话

选「列表 3」后确认按钮从 `disabled=true` 变为可点（`pick=2`、`canConfirm=true`、`aria-pressed=true` 落在 `列表 3 (0)`），受信点击 `.moekoe-panel__adopt-confirm`：

| 断言 | 实测 | 判定 |
| --- | --- | --- |
| 提示是中文短句 | `宿主队列已变化，已取消本次同步；请重新选择列表`（`p.moekoe-panel__adopt-hint` 与 `.moekoe-panel__output` 都是这句，hint 后面用全角空格接一句「选一个列表，用这 16 首…」） | ✅ |
| 不是裸 JSON | 全文 **不含 `{`、不含 `}`、不含 `"`**，也不是裸的 `拒绝同步` 四个字 | ✅ |
| 弹窗不关 | `data-adopt.active=true`、`.moekoe-panel__adopt` `hidden=false` | ✅ |
| N 刷新成新值 | `data-adopt.count` 由 **10 → 16**；hint 里的「用这 N 首」同步变成「用这 16 首」 | ✅ |
| 选择状态复位 | `pick` 由 2 回到 `null`、`canConfirm=false`（要求按新数字重选） | ✅ |
| 存储零写入 | `state-after-reject.json` 规范哈希 `1DF3E2C0…`，与基线**完全一致** | ✅ |

对应源码：`lists-bundle.js:794` `if (typeof key === 'string' && key !== '' && queueKey(entries) !== key) throw new Error('队列已变化：拒绝同步');` → `:1147-1153` 捕获后 `if (String(error?.message ?? error).includes('队列已变化')) result.kind = 'stale';` → `isolated.js:339` `readable()` 把它换成 `STALE_ADOPT`（`:338` 的中文整句）→ `:560-574` 写 `adoptProblem/adoptNotice`、重读 `ui.queueOffer()` 刷新 `view`、`openAdopt(seen.offer)` 换上新的 N，最后 `paintAdopt()` 让弹窗留在原地。

一处只记观测：拒绝时 `data-view` 存的是失败结果对象 `{"ok":false,"kind":"stale","error":"队列已变化：拒绝同步"}`（`isolated.js:345` 把最后一次结果整体写进 `data-view`），而**用户可见的文案**在 `data-adopt.hint` / `.moekoe-panel__output`，是中文短句——即「裸 JSON」只存在于调试属性，没有漏到界面上。

截图：`ui-adopt-rejected.png`。

### D.3 按新数字重选并确认 → 真的落地

在被拒的弹窗里重新选「列表 3」（`pick=2`、`count=16`、`canConfirm=true`），再点 `.moekoe-panel__adopt-confirm`：

| 断言 | 实测 | 判定 |
| --- | --- | --- |
| 弹窗关闭 | `hidden=true`、`data-adopt.active=false` | ✅ |
| 面板给成功提示 | `.moekoe-panel__hint` = `已同步到「列表 3」` | ✅ |
| 列表 3 变成 16 首 | 存储 `lists[2].items.length=16`，首曲 `3C7962FE…`「爱的华尔兹」（= 我喜欢那 16 首的第一首） | ✅ |
| 其余四个列表不动 | `items` 长度仍是 `491 / 0 / 0 / 0`（列表 2/4/5） | ✅ |
| `current`/`browsing` 不变 | 仍是 `0` / `0` | ✅ |
| 面板行文本刷新 | 面板五行实测为 `列表 1 (491)`、`列表 2 (0)`、`列表 3 (16)`、`列表 4 (0)`、`列表 5 (0)` | ✅ |
| 存储确实写了 | `state-after-adopt-d.json` 规范哈希 `BF267348281D21B605DA8D7679532A6801FD8E28CEA031A66E49AEEAB71E5F93`（≠ 基线） | ✅（预期内唯一一次写入，G 节会还原） |

截图：`ui-after-adopt.png`。

> **易踩坑（下一轮必读）**
>
> 落地之后 `data-ready.lists[2].count` 仍是 **0**，而存储与面板行都是 16。`data-ready` 是启动时那一次 `open()` 结果的快照（`isolated.js:665`、`:687`），面板行与 `data-view.lists` 才来自 worker 的实时视图。
> **判「某个列表有几首」只能看 `data-view.lists`（且先判 `ok === true`）或直接读 `chrome.storage.local`，不要看 `data-ready`。**
> 本节只记观测、不判为缺陷（快照行为本身就是源码里写明的），但它会让「用 `data-ready` 判断落地是否成功」的下一轮验证得出错误结论，故在此显式写成方框。

### D.4 本节判定

| 票面断言 | 判定 | 依据 |
| --- | --- | --- |
| 队列变化后点确认给中文短句 | **通过** | D.2：`宿主队列已变化，已取消本次同步；请重新选择列表`，无 JSON 片段 |
| 弹窗不关 | **通过** | D.2：`active=true`、`hidden=false`，且可继续选行/确认 |
| 五个数字与 N 刷新 | **通过（N）** | D.2：`count` 10→16、hint 文案同步；五个列表数字本身在拒绝时没有变化（**因为这次没有写任何列表**，本就应该不变），落地后 D.3 实测刷新为 `491/0/16/0/0` |
| 存储零写入（拒绝路径） | **通过** | D.2：规范哈希 = 基线 `1DF3E2C0…` |
| 重选后真的落地 | **通过** | D.3：`lists[2].items.length=16`、其余列表与 `current`/`browsing` 不变 |

## E. #17-C 文档与 DOM 一致【真+源码】

票面要求：`[data-moekoe-adopt-source]` 只在「跨来源同 hash 冲突」时出现，本机大概率不存在 → 断言「不存在」，并核对文档已改成「来源文案写在 hint 里」。

### E.1 DOM 实测：该属性不存在

真机上本轮**从未**渲染出过来源按钮，四次独立取样（选取器未打开 / 打开且 16 首 / 打开且 10 首 / 确认落地之后）结果一致：

| 取样时机 | `document.querySelectorAll('[data-moekoe-adopt-source]').length` |
| --- | --- |
| A/B 节基线（选取器未出现） | `0` |
| C.2 选取器打开（16 首，无冲突） | `0` |
| D.1 选取器打开（10 首，无冲突） | `0` |
| D.3 落地之后（选取器已关） | `0` |

即**断言成立：本机不存在 `[data-moekoe-adopt-source]` 元素**。

### E.2 【源码】它本来就不该常驻

`prototypes/version-adapter/mv3-writable/isolated.js` 里这个词只出现**一次**，在 `paintAdopt()` 的冲突分支内：

```js
// isolated.js:475-491（节选）
if (adoptOffer.conflict) {
  const choice = document.createElement('div');
  choice.className = 'moekoe-panel__adopt-sources';
  for (const source of adoptOffer.conflict.sources) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = source;
    button.setAttribute('data-moekoe-adopt-source', source);
    ...
  }
  choice.append(...);
}
```

也就是说：只有 `adoptOffer.conflict` 为真（同一 hash 出现两种以上来源，且用户还没选定）时才会创建这些按钮；其余情况**根本没有这个元素**，来源说明走文案。本机队列全部来自在线来源、且没有出现同 hash 跨来源，所以为 `0` 是**符合设计**的结果，不是「渲染失败」。

### E.3 文档措辞核对

| 文档 | 位置 | 原文要点 | 与 DOM 是否一致 |
| --- | --- | --- | --- |
| `docs/validation/ticket-7e2-queue-adoption.md` | §2.6（第 111 行） | 「`data-moekoe-adopt-source` **不是常驻元素**：**只有跨来源同 hash 冲突时**才渲染出那两个来源按钮；其余情况下来源说明写成 `hint` 里的一句话」 | ✅ 一致（就是 E.2 的行为） |
| 同上 | §2.6（第 117 行） | 「跨来源同 hash 时列出可选的来源按钮，没选来源就禁用确认」 | ✅ 一致（`adoptCanConfirm` 里 `!(adoptOffer.conflict && !adoptSource)`） |
| `prototypes/version-adapter/README.md` | §3「来源冲突」（第 68-72 行） | 只写规则（同 hash 只用一种来源、跨来源冲突要明确三选、先保留原有数据），**没有任何一句声称存在常驻的来源 DOM 属性** | ✅ 无冲突措辞，也没有需要改的旧说法 |
| 同上 | §3 第 83 行 | 「确认时若宿主队列又变了，会拒绝这次同步，用中文说清『宿主队列已变化，已取消本次同步；请重新选择列表』并重读五个列表的数字，弹窗保持打开」 | ✅ 与 D.2 实测逐字相同 |

补充（只记观测）：README §3 与 ticket-7e2 §2.6 都**没有**把 `data-moekoe-adopt-source` 写成常驻字段，所以不存在「文档说有、DOM 没有」的不一致；ticket-7e2 §2.6 那句「来源文案写在 `hint` 里」在源码上的对应是冲突时的 `isolated.js:471` ``words = '队列里有同一 hash 的不同来源，请选择采用哪一种'``，以及非冲突时的覆盖句 `选一个列表，用这 N 首整份覆盖它；其余列表不会变`——`hint` 确实是唯一的来源/情况说明载体，与文档一致。

### E.4 本节判定

| 票面断言 | 判定 | 依据 |
| --- | --- | --- |
| `[data-moekoe-adopt-source]` 本机不存在 | **通过** | E.1 四次取样均为 0 |
| 只在跨来源同 hash 冲突时出现 | **通过（源码）** | E.2：唯一创建点在 `isolated.js:475-491` 的 `if (adoptOffer.conflict)` 分支内 |
| 文档已改成「来源文案写在 hint 里」 | **通过** | E.3：ticket-7e2 §2.6 第 111 行原文如此；README §3 无相反措辞 |

## F. #18 半断网点歌：不许报成功、零写入【真】

票面要求：断网点歌**不许**报成功、不许写 `records`/`current`/`items`，面板给中文原因（含「没有真正开始播放」与「播放位置」之一）。

### F.1 断网怎么做的（以及第一次为什么没断成）

用 CDP 的 `Network.emulateNetworkConditions`（`offline: true`、`latency: 0`、上下行 `-1`），**不碰宿主内部状态**。踩过一个坑，写在这里免得下一轮重犯：

- 第一版做法是「一条命令打开 Network 域 → 置 offline → 退出进程」，结果**断网根本没生效**：退出后同一页面里 `fetch('https://www.kugou.com/')` 仍返回 `HTTP 200`、`new Image()` 仍 `load`、`navigator.onLine` 仍是 `true`。原因是 CDP 的模拟条件跟**会话**绑定，连接一断就复位。
- 正式做法：把「置断网 → 验证 → 受信点击 → 整个观察窗 → 恢复联网 → 再验证」放进**同一条 CDP 连接**里跑（脚本 `f-offline.mjs`），期间不关连接。

断网必须被证明，每次都用三条独立信号验一遍，**三条全中才算断**：

| 信号 | 断网时实测 | 恢复后实测 |
| --- | --- | --- |
| `new Image()` 打 `https://www.kugou.com/favicon.ico?probe=…` | `img error` | `img timeout`（超时前未回，见下注） |
| `navigator.onLine` | `false` | `true` |
| `fetch('https://www.kugou.com/?probe=…', {cache:'no-store'})` | `ERR Failed to fetch` | — |

注：恢复联网那一步的图片探测在一次运行里报了 `img timeout`（3.5 s 内没回），同时 `navigator.onLine` 立刻变 `true`，且**紧接着同一首歌真的开播了**（见 F.3 末行），所以「已恢复」由后两条确认，图片探测那一次按超时记。

### F.2 点歌与观察窗

断网后，用受信点击点面板当前列表（列表 1）里的第 2 行 `• 我的心太乱`（`Input.dispatchMouseEvent`：`mouseMoved` → `mousePressed` → `mouseReleased`，`button:'left'`、`clickCount:1`，坐标 `(1316, 443)` 取 `getBoundingClientRect()` 中心）。观察窗 **8.6 s**，远大于一次播放确认预算 `PLAY_CONFIRM_BUDGET_MS = 5600`（`prototypes/version-adapter/mv3-writable/isolated.js:187-250`），采样间隔约 700 ms。

### F.3 三张快照对比

**(a) 插件存储：逐字节未变**

| 快照 | 字节 | 规范字节 | 规范 SHA-256 |
| --- | --- | --- | --- |
| `state-offline-before.json` | 59605 | 64021 | `BF267348281D21B605DA8D7679532A6801FD8E28CEA031A66E49AEEAB71E5F93` |
| `state-after-offline.json` | 59605 | 64021 | `BF267348281D21B605DA8D7679532A6801FD8E28CEA031A66E49AEEAB71E5F93` |

两次规范哈希**完全相同**（`canon.mjs` 比对差异 0 条）。关键字段前后都是：`lists` 条目数 `[491,0,16,0,0]`、`current = 0`、`browsing = 0`、`records[0].name = 心要让你听见`。也就是说 `records` / `items` / `current` 一个字节都没写。

**(b) 宿主：位置始终没有推进**

断网点歌后，宿主侧读数在整个观察窗内是「`playing = true`，但 `player_progress` 一直是 `"0"`、队列长度不变（20）」——宿主把当前曲切过去了，可音频没有真正开始，所以位置一步没走。

观察窗内的面板读数（`data-view.hint` / `.moekoe-panel__hint`）：

| 相对点击 | 面板文案 |
| --- | --- |
| +713 ms … +6.5 s | `已同步到「列表 3」`（上一步 D.3 的残留提示，尚未产生本轮结果） |
| **+7.2 s** | **`播放失败：宿主没有真正开始播放：播放位置没有推进`** |
| +7.9 s、+8.6 s | 同上（不再变化） |

这条文案同时命中了票面要求的两个要素：「没有真正开始播放」与「播放位置」；它是 `isolated.js:247` 的 `'宿主没有真正开始播放：' + (NOT_STARTED[confirmation.why] || NOT_STARTED.position)`，`NOT_STARTED.position = '播放位置没有推进'`。观察窗内**没有出现任何「已播放」「播放成功」字样**。

**(c) 关于宿主队列长度 +1 的说明（不是缺陷，也不是「队列变了」）**

点列表里的歌走的是 `selectSong` → `beginPlay` → 能力层 `play` → 宿主 `addSongToQueue` 再播（`prototypes/version-adapter/README.md` §3 第 77 行「点某首歌：把该列表设为当前列表，并从这首**开头**播放」）。所以：

- 点击一首**还不在宿主队列里**的歌时，宿主队列会 **+1**（本轮早先一次 16 → 17 就是这样来的）；
- 点击一首**已经在队列里**的歌时，长度不变（本节正式取证这一轮是 20 → 20，因为 `我的心太乱` 早先已经被插进去过）。

这跟「宿主把整个队列整份换掉」（`classifyQueue` 的 `replace` 态、会弹选取器）是两件事：**+1 是点播路径的插入，不是整体替换**。本节判定「队列未变」时按此口径：宿主队列没有发生整体替换，插件存储一个字节没写。

**(d) 恢复联网后同一首歌真的开播（旁证）**

恢复联网后再读宿主：`{"queueLen":20,"playing":true,"current":{"hash":"552E2FE73186DC636493E286DADF170A","name":"我的心太乱"},"progress":"64.373161"}`——同一首歌在联网后位置正常推进，说明断网那一轮「没开播」是网络原因，不是宿主播放器坏了。

### F.4 本节判定

| 票面断言 | 判定 | 依据 |
| --- | --- | --- |
| 不许报成功 | **通过** | F.3(b)：面板只有 `播放失败：…播放位置没有推进`，无任何「已播放/播放成功」字样 |
| 不许写 `records` | **通过** | F.3(a)：规范哈希前后相同，`records[0]` 未变 |
| 不许写 `items` | **通过** | F.3(a)：`lists` 条目数 `[491,0,16,0,0]` 不变 |
| 不许写 `current` | **通过** | F.3(a)：`current = 0`、`browsing = 0` 不变 |
| 面板给中文原因（含「没有真正开始播放」与「播放位置」之一） | **通过** | F.3(b)：`播放失败：宿主没有真正开始播放：播放位置没有推进`，两个要素都在 |

## G. #18 恢复联网后：真开播才写记录【真】

票面要求：恢复联网后真开播（`Media` 域 `kPlaying`、`currentTime` 真实推进两次读数）**才**写记录。

先记一条取证口径（父代理本轮定，避免被误读成缺陷）：CDP `Media` 域里**没有** `kPlaying` 这个属性名。本轮实测 229 条 `Media` 事件，`playerPropertiesChanged` 暴露的属性名只有 `kFrameUrl / kFrameTitle / kMaxDuration / kStartTime / kIsStreaming / kIsRangeHeaderSupported / kIsSingleOrigin / kBitrate / kTotalBytes / kRendererName / kAudioDecoderName / kIsAudioDecryptingDemuxerStream / kIsPlatformAudioDecoder / kAudioTracks / kVideoTracks` 这些。所以「真的出声了」不再依赖 Media 域的命名，而用两条硬读数证明：**宿主 `playing === true`** 且 **`player_progress` 至少两次读数严格递增**（`capability-main.js:245-258` 的 `position()` 读的就是宿主 200 ms 节流写回的播放位置）。

### G.1 时序观测：先出声，后写记录

做法：点歌后每约 200 ms **同时**读两个东西——插件存储里的 `records[0].hash`（`chrome.storage.local`）与宿主播放位置 `localStorage['player_progress']`，把「`records[0]` 第一次变成新 hash」的时刻与「位置第一次 > 0 并持续推进」的时刻对齐比较。脚本 `g-timing.mjs`，原始采样 `C:\Users\USER\.codex\scratch\moekoe-7k-dumps\g-timing.json`。

点击目标：面板列表 1 第 5 行 `• 心要让你听见`（受信 `Input.dispatchMouseEvent`，坐标 `(1316, 521)`）。点击前：`records[0] = B5E47ED8…`（给我一点温柔），`progress = 116.111537`。

| 相对点击 | `progress` | `playing` | 宿主当前曲 | `records[0]` | 宿主队列 | 五个列表 |
| --- | --- | --- | --- | --- | --- | --- |
| +0 ms（点击前） | 121.163126 | true | 给我一点温柔 | `B5E47ED8…` | 19 | 491/0/16/0/0 |
| +217 ms | 0 | false | 心要让你听见 | `B5E47ED8…` | 19 | 491/0/16/0/0 |
| +451 ms | 0 | false | 心要让你听见 | `B5E47ED8…` | 19 | 491/0/16/0/0 |
| +668 ms | 0 | **true** | 心要让你听见 | `B5E47ED8…` | 20 | 491/0/16/0/0 |
| **+886 ms** | **0.193101**（首次 > 0） | true | 心要让你听见 | `B5E47ED8…` | 20 | 491/0/16/0/0 |
| +1105 ms | 0.473561 | true | 心要让你听见 | `B5E47ED8…` | 20 | 491/0/16/0/0 |
| **+1323 ms** | 0.473561 | true | 心要让你听见 | **`8FB2573A…`（首次写入）** | 20 | 491/0/16/0/0 |
| +1543 ms | 0.719831 | true | 心要让你听见 | `8FB2573A…` | 20 | 491/0/16/0/0 |
| +1763 ms | 0.981406 | true | 心要让你听见 | `8FB2573A…` | 20 | 491/0/16/0/0 |
| +1967 ms | 1.255108 | true | 心要让你听见 | `8FB2573A…` | 20 | 491/0/16/0/0 |
| +2183 ms | 1.532068 | true | 心要让你听见 | `8FB2573A…` | 20 | 491/0/16/0/0 |
| +2387 ms | 1.532068 | true | 心要让你听见 | `8FB2573A…` | 20 | 491/0/16/0/0 |
| … | … | … | … | … | … | … |
| +6954 ms | 6.306462 | true | 心要让你听见 | `8FB2573A…` | 20 | 491/0/16/0/0 |

同一件事按「时刻 / 观察 / 判据」三列写一遍，便于直接引用：

| 时刻（相对点击） | 观察 | 判据 |
| --- | --- | --- |
| +0 ms | 上一首 `给我一点温柔` 在放（`progress 121.163126`），`records[0] = B5E47ED8…` | 起点：记录与播放一致 |
| +217 ms | 宿主当前曲已切到 `心要让你听见`，`progress` 归 `0`、`playing=false` | 换曲开始，位置尚未推进 |
| +668 ms | `playing = true`，`progress` 仍 `"0"`；宿主队列 19 → 20（点播插入该曲） | 宿主报「在播」但位置没走，不能算开播 |
| **+886 ms** | **`progress = 0.193101`（首次 > 0），`records[0]` 仍是 `B5E47ED8…`** | 开播时刻：位置真的推进了；此刻记录**还没写** |
| +1105 ms | `progress = 0.473561`，`records[0]` 仍 `B5E47ED8…` | 位置持续推进，记录仍未写 |
| **+1323 ms** | **`records[0]` 变成 `8FB2573A…`（=「心要让你听见」真实 hash）** | 写入时刻：晚于开播 437 ms |
| +1543 … +6954 ms | `progress` 单调递增到 `6.306462`，`records[0]` 不再变化 | 写入后稳定，未被反复改写 |

**核心结论：位置首次推进在 +886 ms，`records[0]` 首次写入在 +1323 ms —— 记录写入严格晚于开播，符合 ID16「只有宿主真开播才提交记录」。** 在 +886 ms 之前（`progress` 还是 `0`）记录一次都没有被写：也就是说「先确认真的开始播了，再落记录」，这正是 #18 要的次序。写入的值 `8FB2573A…` 是「心要让你听见」在宿主里的真实 hash（与 §G.2 的存储读回一致），不是占位值。

`items` 侧：整个过程 `lists` 条目数始终 `[491,0,16,0,0]`，**没有条目被替换或重排**；宿主队列 19 → 20 是点播路径把这首插进宿主队列（同 F.3(c) 口径），与记录无关。

### G.2 第二次独立测量：写入延迟是稳定的，不是偶然

同一套方法再跑一遍（点第 7 行 `• 月亮惹的祸`，采样 200 ms，观察窗 6 s）：

| 时刻（相对点击） | 观察 | 判据 |
| --- | --- | --- |
| +0 ms | 上一首 `别像个傻子骗自己` 在放（`progress 58.958089`），`records[0].name = 别像个傻子骗自己` | 起点 |
| +207 ms | 宿主当前曲切到 `月亮惹的祸`，`progress` 还是上一首的 `59.183136`（陈旧值）、`playing=false` | 换曲中，不能拿这个读数当开播 |
| +431 ms | `playing=true`、`progress` 归 `"0"`；队列 21 → 22（点播插入） | 仍未开播 |
| **+865 ms** | **`progress = 0.19788`（本曲首次 > 0），`records[0].name` 仍是上一首** | 开播时刻 |
| +1082 ms | `progress = 0.473263`，记录仍未写 | 位置持续推进 |
| **+1286 ms** | **`records[0].name` 变成 `月亮惹的祸`（hash `E027DA70…`）** | 写入时刻：晚于开播 **421 ms** |
| +1501 ms | `progress = 0.734439`，记录稳定 | — |

两次独立测量的写入延迟：**437 ms（G.1）与 421 ms（G.2）**，量级一致（约 0.4 s）。这与「确认器每 `PLAY_CONFIRM_INTERVAL_MS = 200` 采样一次、判定通过后再走一次 `attach + settled + 持久化` 的存储往返」同量级：**这是设计上的写入延迟（先确认、再落盘），不是竞态**，两次测量相差 16 ms 也说明它不是偶然抖动。

（G.2 的第一次尝试取错过一次读数：上一首还在播时 `progress` 已 > 0，若直接拿「第一次 > 0」当开播时刻会把时刻提前到 +215 ms、得出「写入晚于开播 213 ms」的错误结论。判据必须锚定到**被点击的那一首**：宿主当前曲已切到该曲、且 `progress` 从 `0` 重新开始推进之后，才算开播。这条口径已写进本节表格的「判据」列。）

### G.3 另两次独立复现（含存储差异清单）

| 轮次 | 点击的曲目 | 点前 `records[0]` | 点后 `records[0]` | 存储规范哈希 | 宿主队列 |
| --- | --- | --- | --- | --- | --- |
| 第一次 | 别让我伤悲（第 3 行） | `8FB2573A…` 心要让你听见 | `209B1B16…` 别让我伤悲 | `BF267348…` → `872B16C3…` | 17 → 18 |
| 第二次 | 给我一点温柔（第 4 行） | `209B1B16…` | `B5E47ED8…` 给我一点温柔 | `872B16C3…` → `362DD17D…` | 18 → 19 |
| 第三次（G.1） | 心要让你听见（第 5 行） | `B5E47ED8…` | `8FB2573A…` | `362DD17D…` → 见 H 节还原 | 19 → 20 |

第一次那轮的存储差异清单（`canon.mjs diff`，共 **3 条**，全部落在 `records[0]` 这一个对象上，`items`/`current`/`browsing` 一条差异都没有）：

```
$.moekoe-multi-playlist:lists.accounts.[REDACTED_ACCOUNT_ID].records[0].hash  8FB2573ACA4189E642C5804DBB2E2D81 → 209B1B16446DB3CF3758974C4EE83DE2
$.moekoe-multi-playlist:lists.accounts.[REDACTED_ACCOUNT_ID].records[0].id    8FB2573ACA4189E642C5804DBB2E2D81 → 209B1B16446DB3CF3758974C4EE83DE2
$.moekoe-multi-playlist:lists.accounts.[REDACTED_ACCOUNT_ID].records[0].name  心要让你听见 → 别让我伤悲
```

第二次那轮的宿主读数（证明两次以上读数严格递增）：点击后 +604 ms `playing=false, progress="0"` → +2421 ms `playing=true, progress="0"` → +3027 ms `0.732749` → +3633 ms `1.263116` → +4238 ms `1.790671` → +4843 ms `2.596075` → +5450 ms `3.114967` → +6055 ms `3.652902` → +8479 ms `6.044907`；同期宿主 `current` 一直是 `B5E47ED8… 给我一点温柔`，`firstHash/lastHash` 未变（`3C7962FE…` / `542756F3…`），即队列没有被整体替换。

### G.4 本节判定

| 票面断言 | 判定 | 依据 |
| --- | --- | --- |
| 恢复联网后真开播 | **通过** | G.1/G.2：`playing=true` + `player_progress` 多次严格递增（0 → 0.19 → 0.47 → … → 6.31） |
| 真开播**才**写记录 | **通过** | G.1：位置首次 > 0 在 +886 ms，`records[0]` 首次写入在 +1323 ms（晚 437 ms）；`progress=0` 期间零写入 |
| 写入的记录等于该曲真实 hash | **通过** | G.1：`8FB2573A…` =「心要让你听见」的宿主 hash；`records[0].id` 同值 |
| `items` 未被替换/重排 | **通过** | G.1：`lists` 条目数 `[491,0,16,0,0]` 全程不变；G.2 差异清单只有 `records[0]` 三条 |
| `Media` 域 `kPlaying` | **不作为判据（观测手段限制）** | G 节开头：Media 域无 `kPlaying` 属性名，实测 229 条事件中不存在；改用 `playing` + `progress` 双读数 |

## H. 还原宿主队列与插件存储【真】

本节目的：把这一轮验证过程中造成的**所有副作用**还原到 A 节基线，并逐项证明；凡未能还原的，逐条列明是什么、为什么、影响多大。

### H.1 哈希速查（先看这张表，避免把两份快照混为一谈）

| 简称 | 文件 | 规范 SHA-256 | 规范字节 | 含义 |
| --- | --- | --- | --- | --- |
| `1DF3E2C0…` | `state-before-k.json` | `1DF3E2C0D2D30D12E4726B40FFE02881EC672A9AFFB5762F95FF420D9DDD7588` | 61987 | **本轮基线**：升级到新版后、任何验证动作之前的插件存储。B/C 节以及 H 节的还原目标都是它 |
| `BF267348…` | `state-after-adopt-d.json` | `BF267348281D21B605DA8D7679532A6801FD8E28CEA031A66E49AEEAB71E5F93` | 64021 | D 节把队列同步进「列表 3」（16 首）**之后**的快照；F 节断网前/后都是它。**本轮唯一一次预期写入** |
| `872B16C3…` / `362DD17D…` | G 节两次点播后 | — | — | G 节两次「真开播才写记录」造成的 `records[0]` 变化 |
| `9C235465…` | `state-before-storage-restore.json` | `9C2354653BC71F05BDA990F36D5690579C1E5B6ADFC4D35686F78DBF9544136E` | — | 还原动作**之前**的存储（= G 节全部动作之后的最终态），是要被抹掉的东西 |

`1DF3E2C0…` 与 `BF267348…` **不是同一基线，是两份不同快照**：前者是「什么都没做」，后者是「D 节已落地之后」。F 节之所以前后都是 `BF267348…`，正是因为半断网点歌**没有**写进任何东西。

### H.2 宿主队列还原

还原方式：`PlayerControl.exposed.pause()` → `MusicQueue.setQueue(<A 节 dump 的 491 首原数组>)` → 再按 A 节同样的格式（`i\thash\tid\tsource\tname`）重新 dump 一遍。

| 项 | 还原前 | 还原后 | 基线 |
| --- | --- | --- | --- |
| 队列长度 | 22 | **491** | 491 |
| `queue-after-restore.txt` SHA-256 | — | **`B380D5350E4D2D1178E9A47D74BF6C2029CBAB6E076304A1AE16695AF6904793`** | `queue-before-k.txt` = 同值 |
| 逐行差异 | — | **0 条**（491 行逐行相同） | — |
| 前两行 | — | `0 CF652DD52EF0AC8B4449CB39FF04A7DD 1 undefined 伤心太平洋` / `1 552E2FE73186DC636493E286DADF170A 2 undefined 我的心太乱` | 同 |
| 条目字段 | — | `{i, hash, id, name, img:"", timeLength:0}` | 同（`img`/`timeLength` 在基线里本来就是空/0） |

**队列还原判定：通过（逐行、字节级一致）。** 22 首里的 21 首是我们点播时由 `addSongToQueue` 追加的，整体替换回 491 首后全部消失，说明本轮的点播没有在宿主队列里留下任何残留。

### H.3 插件存储还原

还原方式：`chrome.storage.local.clear()` → `chrome.storage.local.set(<state-before-k.json>)` → 重新 `get(null)` 并算规范哈希。

| 项 | 值 |
| --- | --- |
| 还原前规范哈希 | `9C2354653BC71F05BDA990F36D5690579C1E5B6ADFC4D35686F78DBF9544136E` |
| 还原后规范哈希 | **`1DF3E2C0D2D30D12E4726B40FFE02881EC672A9AFFB5762F95FF420D9DDD7588`** |
| 目标（基线）规范哈希 | `1DF3E2C0D2D30D12E4726B40FFE02881EC672A9AFFB5762F95FF420D9DDD7588` |
| 是否相等 | **相等** |

逐键证明（键集合与基线完全一致，无多余键、无缺失键）：

| 键 | 与基线一致 | 规范字节 |
| --- | --- | --- |
| `moekoe-multi-playlist:lists` | **是** | 61955 |

键内逐字段回读（`accounts["[REDACTED_ACCOUNT_ID]"]`）：

| 字段 | 还原后的值 | 基线 |
| --- | --- | --- |
| `lists` 条目数 | `[491, 0, 0, 0, 0]` | `[491, 0, 0, 0, 0]` |
| `current` | `0` | `0` |
| `browsing` | `0` | `0` |
| `records[0]` | `8FB2573A… 心要让你听见` | `8FB2573A… 心要让你听见` |
| `records[1..4]` | `null ×4` | `null ×4` |

**存储还原判定：通过（规范哈希相等 + 逐键一致 + 键集合一致）。** 顺带证明了两件事：① D 节落地到「列表 3」的 16 首已被抹掉；② G 节写进 `records[0]` 的三次变化也已被抹掉，`records[0]` 回到「心要让你听见」。

### H.4 没能还原的项（逐条）

| 项 | 现状 | 基线 | 为什么没还原 | 影响 |
| --- | --- | --- | --- | --- |
| 宿主当前曲指针 `current_song` | `E027DA70… 月亮惹的祸`（`playing=false`，已暂停） | `8FB2573A… 心要让你听见`（`playing=false`） | 宿主当前曲由播放器组件持有，`MusicQueue.setQueue()` 只换队列不换「当前播到哪首」；本轮授权范围不允许为改指针去调内部播放方法 | 只影响「下次打开客户端时播放条上显示哪首」，不影响队列、不影响插件存储；点一下歌即恢复，不做掩饰 |
| `localStorage['player_progress']` | `214.435759` | `8.696042` | 这是宿主播放条的进度缓存，只能靠「播到 8.696 秒」改写；本轮不允许为凑数字去播放 | 同上，纯显示；进度值不影响队列或插件判定 |
| 插件面板 `data-ready` 快照 | 仍是本轮启动时的 `lists` 计数（列表 1 = 491、其余按启动时） | — | `data-ready` 是 `open()` 时的快照，只有重新加载面板或重启客户端才会刷新（见 D 节「易踩坑」） | 无实际影响；刷新页面即重新生成 |
| 宿主「音频加载失败」弹窗 | 启动时仍会弹 | — | 长期既有现象，已在 A 节声明不作为缺陷 | 无 |

**没有任何一项是「悄悄没还原」。** 队列与插件存储这两项**能还原的都已还原并逐字节证明**；上表四项全部是宿主侧持有、且本轮授权不允许触碰的状态，只影响显示层。

### H.5 本节判定

| 票面断言 | 判定 | 依据 |
| --- | --- | --- |
| 用 `queue-before-k.txt` 还原宿主队列并 dump 比对 SHA-256 一致 | **通过** | H.2：491 行、逐行 0 差异、SHA-256 `B380D535…` 与基线完全相同 |
| 插件存储写回 `state-before-k.json` 并逐键证明 | **通过** | H.3：规范哈希回到 `1DF3E2C0…`，唯一键 same=true，`lists`/`current`/`browsing`/`records[0]` 全部回基线 |
| 列出没能还原的项 | **已列出** | H.4：宿主 `current_song` 指针、`player_progress`、`data-ready` 快照、「音频加载失败」弹窗，逐条给了原因与影响 |

## I. 宿主自身播放条封面基准（补测，只读）

起因：真机用户看到插件点播后播放条是**灰色音符占位**（`<i class="fas fa-music">`）而不是专辑封面。本节只做一件事——用**宿主自己的界面**播同一首歌，看宿主自己有没有封面，从而把「封面缺失」归因到插件传参还是归因到宿主队列数据。全程只读 + 一次受信点击，不写宿主、不改插件代码。

**基线口径（先说明，避免与 A–H 混读）**：本节补测是在客户端已经升级到 7p 那一版新包之后做的，因此存储基线是 **7p 的 `ABA7F9C0405DD0DF9DD693D6445982E4864B69C510950E89FAADD0C4E1FA5474` / 64138 B**（列表名为「老歌 491 / 列表 2 0 / 列表 3 16 / 列表 4 0 / 列表 5 0」），**不是** A–H 用的 7k 基线 `1DF3E2C0…` / 61987 B。队列仍是同一份 491 首。本节所有「零写入」都以 `ABA7F9C0…` 为参照，不要与 H.1 那张速查表混为一谈。

### I.1 宿主队列条目的封面三态计数【真】

| 项 | 计数 |
| --- | --- |
| 队列条目数 | **491** |
| 键并集 | `hash` / `id` / `name` / `author` / `img` / `timeLength`（**没有 `cover` 键**） |
| `img` 非空 | **0** |
| `cover` 非空 | **0** |
| 两者都空 | **491** |
| 「有封面的对照条目」 | **不存在**（`entries.filter(e => img 非空)` 返回空，说明不是逐条数据差异，而是整份队列都没有封面值） |

目标曲「你到底爱谁」索引 **420**（`id` 421）：

```json
{"hash":"FC2FBAE20F74C10E3326E2F5DC823678","id":421,"name":"你到底爱谁","author":"刘嘉亮","img":"","timeLength":0}
```

`img` 是**空字符串**，没有 `cover` 键，`timeLength` 为 `0`。

### I.2 `localStorage['MusicQueue']` 的真实内容【真】

这张表是为了回答「宿主的 `addSongToQueue` 明明会写 `img`，为什么真机 491 条全空」——答案是：**持久化里本来就是空**，不是插件把它读丢了。

| 项 | 值 |
| --- | --- |
| 原始字符串长度 | 点播那一刻（492 条）`rawLen = 53324`；还原回 491 条后 `rawLen = 52411` |
| 顶层键 | 只有 `["queue"]` |
| `queue` 数组长度 | 与实时队列一致（492 / 491） |
| 第一条（`伤心太平洋` / 任贤齐 / `CF652DD52EF0AC8B4449CB39FF04A7DD` / `id` 1） | 键 `hash,id,name,author,img,timeLength`；`img` = **`<empty>`**；`cover` = **`<absent>`**；`timeLength` = `0` |
| 「你到底爱谁」条（`FC2FBAE2…` / `id` 421） | 同上：`img` = **`<empty>`**、`cover` = **`<absent>`**、`timeLength` = `0` |

即：`img` 是**存在但为空字符串**（不是 `undefined`、不是缺键），`cover` 在持久化里**根本不存在**。

### I.3 `$pinia._s` 全量键名【真】

| store | `$state` 顶层键 |
| --- | --- |
| `MoeData` | `UserInfo`, `Config`, `Device` |
| `MusicQueue` | `queue` |
| `listen-time` | （空数组） |

共 **3 个** store，**没有**歌单 / 歌曲详情 / 搜索缓存一类的 store。也就是说宿主里没有一份「歌单页那首歌对象带封面」的缓存可供只读取用——插件能读到的宿主数据，就只有上面这份 491 条、`img` 全空的队列。

### I.4 宿主自己播同一首歌：**有封面**【真】

操作：走**宿主自己的搜索结果页**（`#/search?q=刘嘉亮`，「单曲」区块 `.search-results .result-item`），用 CDP `Input.dispatchMouseEvent`（`mouseMoved` → `mousePressed` → `mouseReleased`，`button:"left"`、`clickCount:1`，坐标由 `getBoundingClientRect()` 算出中心 **(768, 456)**，未硬编码）受信点击「你到底爱谁」那一行（w 1160 × h 71，命中自身）。

| 时刻 | 观察 |
| --- | --- |
| +1200 ms | `player_progress = 0.438957`（真开播） |
| 同时 | `localStorage['current_song']`：`name="你到底爱谁"`、`author="刘嘉亮"`、**`img="http://imge.kugou.com/stdmusic/480/20250125/20250125121812555268.jpg"`**、`timeLength=256`；`document.title="你到底爱谁 - 刘嘉亮"` |
| 同时 | `.player-bar .album-art` 内有**真实 `<img>`**：同一 `src`，`naturalWidth/naturalHeight = 480/480`，`complete:true`；`innerHTML` 以 `<img data-v-ea52d387="" src="…55268.jpg" alt="Album Art">` 开头 |

截图：`C:\Users\USER\.codex\scratch\moekoe-7p-shots\i-host-player-bar.png`（1920×1140，215291 B，SHA-256 `3ED022E209FCCFA20A8C53A178F1AE5755F80CEE7760A98FF89B39F1ECDCFA36`）——画面底部播放条左侧是刘嘉亮专辑封面缩略图，**不是**音符占位。

**宿主自己点播会追加一条带封面的新条目**：

| 项 | 值 |
| --- | --- |
| 队列长度 | 491 → **492** |
| 新条目 | `idx` 421、`id` 492、`hash` **`53F8DEBD7DFE97259DDCA71504689EAE`**、`img` = 上面那个 480 封面 URL、`timeLength` = 256 |
| 原条目 | `id` 421 / `hash` `FC2FBAE2…` 仍是 `img:""`，**两条并存** |
| `withImg` 计数 | 0 → **1** |

### I.5 为什么会有两条 hash：`FileHash` 与 `HQFileHash`【源码 + 在线数据】

宿主搜索页用的是 `Hx('/search?keywords=…&page=…&pagesize=…&type=…')`（`app.asar` 偏移 42816067 附近），其映射为：

```js
_(e?.HQFileHash || e?.SQFileHash || e?.FileHash,
  e?.OriSongName,
  e?.Image?.replace('{size}', 480) || './assets/images/ico.png',
  e?.SingerName)
```

即宿主自己点播时：**hash 取 `HQFileHash||SQFileHash||FileHash`，封面取 `Image.replace('{size}',480)`，歌手取 `SingerName`**。实测该搜索结果行：

| 字段 | 值 |
| --- | --- |
| `FileHash` | `FC2FBAE20F74C10E3326E2F5DC823678`（= 队列原条目与插件存储里那条的 hash） |
| `HQFileHash` | `53F8DEBD7DFE97259DDCA71504689EAE`（= 宿主新追加条目的 hash） |
| `SQFileHash` | `89E0532140116B3A38CB85E016F28642` |
| `ResFileHash` | `FDC821EA0AF0E69AD24DCF0AAF434B20` |
| `Image` | `http://imge.kugou.com/stdmusic/{size}/20250125/20250125121812555268.jpg`（页面内用 `new Image()` 实测 `loaded:true, 480×480`） |
| `Duration` | `256` |

再对照 `addSongToQueue` 的宿主实现（`app.asar` 偏移约 43296313，`async (a, o, s, c, l = !0, u = '', d = [])`）：**第 3 参 `s` 就是封面、第 4 参 `c` 就是歌手**，函数体里有 `n.value.author = c; n.value.img = s;` 并写入 `{ name: o, img: s, author: c, … }` 入队；同一函数里还有 `ipcRenderer.send('set-tray-title', o + ' - ' + c)`（托盘标题只吃 name 与 author，与封面无关）。

### I.6 插件侧读的正是这份空数据【源码】

`prototypes/version-adapter/mv3-writable/capability-main.js`：

| 行 | 事实 |
| --- | --- |
| `:254-259` | `coverOf`：`img` 非空优先，其次 `cover.replace('{size}',480)`，两者都空回 `undefined` |
| `:263-275` | `metadata(host, hash)`：先扫 `host.rawQueue()` 里 hash 命中的条目，再试同 hash 的 `currentSong`，各字段独立降级 |
| `:319` / `:331` | `addSongToQueue(target.hash, target.name, meta.img, meta.author)` —— 第 3 参位置 = 封面，传参位置正确 |
| `:356-357` | 云盘 `addCloudMusicToQueue(hash, name, meta.author, meta.timeLength, meta.img)`，位置同样正确 |

插件**不联网取元数据**，只从宿主已有数据里只读取（这是 #22 的既定设计，见 I.8）。而宿主已有数据就是 I.1/I.2 那份 `img` 全空的队列，所以 `coverOf` 恒返回 `undefined`，宿主收到 `undefined` 后走它自己的默认分支 → 播放条渲染音符占位。

### I.7 本节结论（只写事实）

1. **宿主自己播这首「你到底爱谁」时有封面**：`current_song.img` 拿到了 480 规格的真实封面 URL，播放条里是真实 `<img>`（480×480，`complete:true`），截图在案。
2. **插件点播时播放条是音符占位**，原因是宿主队列条目本身 `img` 为空（491/491），不是插件把已有封面丢掉了，也不是传参位置错——`capability-main.js:319` 的第 3 参就是封面位。
3. **同一条队列里没有任何一条带封面**，所以「逐条数据差异」这种解释不成立；宿主队列的 `img`/`timeLength` 是**整份为空**。宿主自己点播之所以有封面，是它在搜索页当场用**在线接口**的 `Image` 字段补上的，并且另外追加了一条带封面的新条目（`HQFileHash`）。
4. 插件若要给这类歌补封面，只能改成「点播时联网取 `Image`」——那是**新增网络依赖**的产品决策，超出 #22「绝不编占位符、不为显示去写宿主」的既定范围。本轮只记录事实，**不改代码**。

### I.8 顺手记下的探测事实（只读，供后续裁定参考）

| 项 | 结果 |
| --- | --- |
| `window.kugouapi` 在页面 MAIN 世界 | **可用**（`'kugouapi' in window === true`；`electronAPI` 上没有 `kugouapi`） |
| `kugouapi.request('/search?keywords=…&page=1&pagesize=10&type=song', {})` | `200`，`body.data.lists[]` 带 `Image`（`{size}` 模板）、`FileHash`/`HQFileHash`/`SQFileHash`/`ResFileHash`/`Duration` |
| 参数写法 | **必须写成 query string**。写成 payload 对象（`request('/search', {keywords,page,pagesize})`）时后端忽略关键词、返回无关列表 |
| `/song/detail` | `404` |
| `/song/climax` | `200`，但无封面字段 |

### I.9 还原【真】

| 项 | 还原后 | 基线 |
| --- | --- | --- |
| 队列长度 | **491** | 491 |
| 逐行 SHA-256 | **`29514B4C1DE3B630466C4348855082D8DC16BCD5E3BFA5C40A1476C1D7BA33C5`** | 同值（`sameAsBaseline:true`，`diffCount:0`） |
| 宿主追加的那条 `53F8DEBD…` | **已不存在**（`has53:false`） | — |
| `withImg` | 回到 **0** | 0 |
| `localStorage['MusicQueue']` `rawLen` | 52411（491 条） | — |
| 插件存储规范哈希 | **`ABA7F9C0405DD0DF9DD693D6445982E4864B69C510950E89FAADD0C4E1FA5474` / 64138 B**（`i-storage-sha` 与还原后 `i-final` 两次独立读数一致） | 同值（本节零写入） |
| 播放 | `PlayerControl.exposed.pause()` → `{"ok":true}`，当前曲停在「单车 / 陈奕迅」，`progress 193.794665` | 未还原（同 H.4） |

证据 dump：`C:\Users\USER\.codex\scratch\moekoe-7p-dumps\i-cover-baseline.json`（1694 B，SHA-256 `4C856003A4BDDED68EC63DDA011C6F7B39791B350F7F43C17A621CE9F95F4011`），含点播那一刻的 `queueLen 492`、`withImgCount 1`、`entry421`/`entry492` 三态、`currentSong` 键、`barImg`、`lsMusicQueue.rawLen`、`piniaNames`。

### I.10 本节判定

| 项 | 判定 | 依据 |
| --- | --- | --- |
| 宿主自己播「你到底爱谁」是否有封面 | **有【真】** | I.4：`current_song.img` = 480 URL，播放条真实 `<img>` 480×480、`complete:true`，截图 `i-host-player-bar.png` |
| 插件点播无封面是否因「没传对」 | **否【真+源码】** | I.1/I.2 队列 491 条 `img` 全空、无 `cover` 键；I.6 `capability-main.js:254-275` 只读宿主已有数据，`:319` 传参位置正确 |
| 是否有可读的「带封面的宿主缓存」 | **没有【真】** | I.3：`$pinia._s` 只有 3 个 store，无歌单/歌曲详情/搜索缓存 |
| 封面修复本身 | **未验证（数据限制）** | 本机 491 条队列 `img`/`cover` 全空，无论如何点播都取不到封面；只能证实「宿主自己有封面、插件取不到」这一事实，不能验证「插件有封面数据时会正确传」 |

> **M.2 更正（后补，优先于上表最后一行）**：上表「491 条队列 `img`/`cover` 全空」这一前提**不成立** —— 那批空串是我们自己在前几轮用 `MusicQueue.setQueue` 还原队列时写进去的，不是宿主自然状态。M.2 在真机（未做过 `setQueue` 的会话）上重新取证：插件点播后 `current_song` **根本没有 `img` 键**（值 `undefined`，不是空串），播放条仍是占位图。因此「封面修复本身」的判定改为「**本版包实测仍为占位图；数据侧原因待 #27 验证**」，I.7 第 3 条「宿主队列整份为空」一句同样作废，其余 I 节事实（宿主自己播有封面、`$pinia._s` 无缓存、`coverOf` 传参位置正确）不受影响。

## J. `/images` 通道实测（只读网络请求）

I 节确认了「宿主队列条目没有封面数据」这一事实，本节回答下一个问题：**能不能从宿主的图片接口直接把封面查出来**，从而绕开队列数据的空白。

前置（【源码】，只读 asar）：宿主没有 `/song/detail`；`kugoumusicapi` 里有 `module/images.js`，宿主自己只在歌词背景用过它；preload 用 `contextBridge.exposeInMainWorld` 把 `kugouapi.request` 暴露到页面 MAIN 世界，主进程侧 `coventPath` 把 `/images?…` 映射到 images 模块，源码上**没有权限校验**。该模块的请求构造（asar 偏移约 20782012）为：

```js
// 片段：module/images.js
const data = (params?.hash || '').split(',').map(s => ({ album_id: 0, hash: s, album_audio_id: 0 }));
const paramsMap = { album_image_type: '-3', appid, clientver, author_image_type: '3,4,5',
                    count: params?.count || 5, data, isCdn: 1, publish_time: 1 };
// GET https://expendablekmr.kugou.com/container/v2/image?<query>  （encryptType: 'android'，带 signature）
```

即**真实入参是 `hash`（逗号分隔字符串）+ 可选 `album_id` / `album_audio_id` / `count`**，而不是调用方自己拼 `data` 数组。

### J.1 实测调用与返回（真实客户端页面世界，`awaitPromise: true`）

被测 hash：`FC2FBAE20F74C10E3326E2F5DC823678`（「你到底爱谁」，前面 I.5 已确认它在搜索结果里的 `Image` 字段有 480 规格封面）。

| # | 参数形状 | 耗时 | `status` | `body` |
| --- | --- | --- | --- | --- |
| 1 | 票面给的 payload 形状：`{ data:[{hash}], album_image_type:-3, author_image_type:'3,4,5', count:5, isCdn:1 }` | **320 ms** | `200` | `{"status":1,"error_code":0,"errcode":0,"errmsg":"","data":[{"author":[],"album":[]}]}` |
| 2 | 查询串形状：`/images?data=<urlencoded JSON>&album_image_type=-3&author_image_type=3,4,5&count=5&isCdn=1` | **139 ms** | `200` | 同上，`data:[{author:[],album:[]}]` |
| 3 | 按源码真实形状：`{ hash: '<HASH>', count: 5 }` | **226 ms** | `200` | 同上，全空 |
| 4 | 再补 `album_audio_id`（`128020464`，= 搜索结果 `MixSongID`） | **178 ms** | `200` | 同上，全空 |
| 5 | 再补 `album_id`（`2512786`，= 搜索结果 `AlbumID`）+ `album_audio_id` | **154 ms** | `200` | 同上，全空 |
| 6 | **不存在的 hash**（`AAAAAAAABBBBBBBBCCCCCCCCDDDDDDDD`） | **43 ms** | `200` | **完全相同的空结构** `data:[{author:[],album:[]}]` |

关键点：`status: 1`、`error_code: 0`、`errmsg: ""` —— 服务端**报成功**，但 `data[0].album` 与 `data[0].author` 都是**空数组**；而且**真 hash 与编造的假 hash 返回逐字节相同**（都是空数组，只有耗时不同：43 ms vs 139–320 ms）。返回里**没有任何图片 URL**，因此也谈不上尺寸占位符形式。

搜索侧的对照（同一页面世界，`/search` 一次）：

| 字段 | 值 |
| --- | --- |
| `FileHash` | `FC2FBAE20F74C10E3326E2F5DC823678` |
| `AlbumID` | `2512786` |
| `MixSongID` | `128020464` |
| `AlbumName` | `你到底爱谁 (台湾版)` |
| `Image` | `http://imge.kugou.com/stdmusic/{size}/20250125/20250125121812555268.jpg`（`{size}` 形式模板） |
| `Duration` | `256` |

即：**封面 URL 在 `/search` 里有（`Image` 字段，`{size}` 占位），在 `/images` 里查不到**。

### J.2 可用性判定

| 判定项 | 结论 |
| --- | --- |
| 能否从 `/images` 拿到封面 URL | **拿不到**（6 种参数形状全部返回空 `album`/`author` 数组） |
| 是否需要额外字段 | **即便补上 `album_id` + `album_audio_id` 仍为空**，说明缺的不是这两个字段；可能还缺 `signature`/`appid` 之外的服务端上下文，或该接口对本账号/本区域不再返回数据 |
| 能否用它做「取不到时的降级判断」 | **不能**：真 hash 与编造 hash 返回**完全相同**的 `{"status":1,...,"data":[{"author":[],"album":[]}]}`，既没有错误码也没有空数组以外的信号，无法区分「这条没封面」和「整个接口没数据」 |
| 对插件是否有用 | **没有可用价值**（本轮实测结论） |

### J.3 补充：真正可用的封面来源是 `/search` 的 `Image` 字段

| 项 | 结果 |
| --- | --- |
| `window.kugouapi` 在页面 MAIN 世界 | 可用（`'kugouapi' in window === true`；`electronAPI` 上没有 `kugouapi`） |
| `request('/search?keywords=…&page=1&pagesize=10&type=song', {})` | `200`，`body.data.lists[]` 每行带 `Image`（`{size}` 模板）、`FileHash`/`HQFileHash`/`SQFileHash`/`ResFileHash`/`Duration`/`AlbumID`/`MixSongID` |
| 参数写法 | **必须写进 query string**；写成 payload 对象（`request('/search', {keywords,page,pagesize})`）时后端忽略关键词、返回无关列表 |
| `/song/detail` | `404` |
| `/song/climax` | `200`，但无封面字段 |

### J.4 本节判定

| 项 | 判定 | 依据 |
| --- | --- | --- |
| `/images` 能拿到封面 URL | **不通过（拿不到）** | J.1 六种形状全部空数组；`:status 1 / error_code 0` 但 `data[0].album`/`author` 为空 |
| 假 hash 返回什么（决定降级策略） | **与真 hash 完全相同**（`status:1` + 空数组），只有耗时差（43 ms vs 139–320 ms） | J.1 第 6 行 |
| 是否存在可替代的封面来源 | **有：`/search` 的 `Image` 字段**（`{size}` 模板，实测该 URL 在页面里 `new Image()` 加载成功、480×480） | J.3 |

**结论一句话**：`/images` 通道在本机实测**拿不到封面**，且对「取不到」没有任何可判别的信号，因此不能作为降级依据；要补封面只能走 `/search` 的 `Image` 字段，而那是**新增联网依赖**的产品决策，本轮只记录事实、不改代码。

## K. `/audio` 与 `/search` 两条通道取样（只读网络请求）

J 节证明 `/images` 拿不到封面。本节把另外两条候选通道各取样一次，**只记事实**（调用原文、返回摘要、耗时、能否用作「按 hash 取封面」的来源），不给方案建议。基线口径同 I.1 的说明（客户端已是 7p 新包，存储基线 `ABA7F9C0…` / 64138 B）。

两节的调用都在真实客户端的页面 MAIN 世界（自建 CDP 脚本 `C:\Users\USER\.codex\scratch\moekoe-7p-tools\k-audio2.mjs` / `k-search.mjs` / `k-search2.mjs` / `k-search3.mjs` / `k-search4.mjs`，经 `http://127.0.0.1:9333` 连真实客户端，`Runtime.evaluate` + `awaitPromise: true`，调用 `window.kugouapi.request(url, {})`）；除这些只读网络请求外不读写任何客户端状态。全部取样结束后复取一次插件存储规范哈希，仍是 `ABA7F9C0405DD0DF9DD693D6445982E4864B69C510950E89FAADD0C4E1FA5474` / 64138 B（与基线相同）。

### K.1 `/audio`：能按 hash 取到音频族元数据，但**没有任何封面字段**

【源码】`kugoumusicapi/module/audio.js`；asar 内文档段写明「获取音乐相关信息」，「必选参数 `hash`：歌曲 hash，可以传多个，每个以逗号分开」。宿主自己的代码里**不调用**这个接口（在 asar 里搜 `/audio?hash` 只命中文档段，无调用点）。

| # | 调用原文 | 耗时 | `status` | `body.status` | `error_code` | `data` 长度 | `data[0]` 顶层键数 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `request('/audio?hash=FC2FBAE20F74C10E3326E2F5DC823678', {})`（`FileHash`，队列里那条） | **130 ms** | `200` | `1` | `0` | 1 | **37** |
| 2 | `request('/audio?hash=53F8DEBD7DFE97259DDCA71504689EAE', {})`（`HQFileHash`，宿主自己点播时新建的那条） | **51 ms** | `200` | `1` | `0` | 1 | **37** |

`data[0]` 的 37 个键（两次完全相同）：

```
is_recommend, remark, timelength, audio_type, timelength_ape, bitrate_super, audio_group_id,
filesize_high, filesize, audio_name, filesize_flac, is_publish, filesize_128, hash_flac,
bitrate_high, audio_id, filesize_ape, hash, bitrate, filesize_320, hash_320, timelength_128,
hash_ape, timelength_super, timelength_flac, bitrate_flac, filesize_super, hash_super,
audio_group, timelength_320, extname_super, heat, language, hash_128, hash_high,
timelength_high, bitrate_ape
```

按名字筛「像封面/歌手的键」（正则 `img|cover|image|album|pic|photo|singer|author`）命中 **0 个**：既没有 `img`/`cover`/`sizable_cover`/`album_image`，也**没有独立歌手字段**——歌手只出现在 `audio_name:"刘嘉亮 - 你到底爱谁"` 这一个人名字符串里（`"` + 歌手 + `" - "` + 歌名）。

两个不同的 hash 返回**同一条记录**，即该接口按**音频族归并**：

| 字段 | 值 |
| --- | --- |
| `hash` / `hash_128` | `FC2FBAE20F74C10E3326E2F5DC823678` |
| `hash_320` | `53F8DEBD7DFE97259DDCA71504689EAE` |
| `hash_high` | `FDC821EA0AF0E69AD24DCF0AAF434B20` |
| `hash_flac` | `89E0532140116B3A38CB85E016F28642` |
| `audio_id` | `182062` |
| `timelength` | `256888`（毫秒） |
| `audio_name` | `刘嘉亮 - 你到底爱谁` |

### K.2 `/search`：封面 URL 在 `Image` 字段，但入参必须是「歌名 + 歌手」

【源码】宿主搜索页的请求形态（asar 偏移 42816193）：`Hx('/search?keywords=' + encodeURIComponent(关键词) + '&page=' + page + '&pagesize=' + pagesize + '&type=' + type)`，`type` 默认单曲。asar 内文档段列的参数是 `keywords`（必选）、`page`、`pagesize`、`type`（`song`/`special`/`lyric`/`album`/`author`/`mv`）——**没有以 hash 为入参的搜索参数**。

| # | 查询 | 耗时 | `error_code` | 返回条数（`total`） | 命中目标 hash 的行索引 |
| --- | --- | --- | --- | --- | --- |
| 1 | `keywords=你到底爱谁 刘嘉亮`（歌名 + 真实歌手） | **177 ms** | `0` | 10（`total 347`） | **`[0]`**（第 1 条就命中） |
| 2 | `keywords=你到底爱谁 陈奕迅`（**歌手写错**：这首的实际歌手是刘嘉亮） | **351 ms** | `0` | 10 | **`[]`** |
| 3 | `keywords=FC2FBAE20F74C10E3326E2F5DC823678`（把 hash 当关键词） | **235 ms** | `0` | **0** | **`[]`** |
| 4 | 复核第 1 条（取 `Image`/`AlbumImage` 与图片可加载性） | 545 ms | `0` | 10 | `[0]` |

第 2 行返回的是 `富士山下 / 陈奕迅`、`最佳损友 / 陈奕迅`、`十年 / 陈奕迅`——**歌手写错时返回的是完全不相干的歌**，且照样 `error_code: 0`。第 3 行说明**不能拿 hash 当关键词搜**（0 条）。

命中行（第 1 条）的字段（`data.lists[0]`，共 **106** 个键）：

| 字段 | 值 |
| --- | --- |
| `FileHash` | `FC2FBAE20F74C10E3326E2F5DC823678`（= 队列原条目的 `hash`） |
| `HQFileHash` | `53F8DEBD7DFE97259DDCA71504689EAE`（= 宿主自己点播时新建条目的 `hash`） |
| `SQFileHash` | `89E0532140116B3A38CB85E016F28642` |
| `MixSongID` | `128020464` |
| `AlbumID` | `2512786` |
| `SongName` / `OriSongName` | `你到底爱谁` / `你到底爱谁` |
| `SingerName` | `刘嘉亮` |
| `Duration` | `256`（秒） |
| `Image` | `http://imge.kugou.com/stdmusic/{size}/20250125/20250125121812555268.jpg` |
| `AlbumImage` | `""`（空字符串） |

图片可加载性（页面里 `new Image()` 实测）：`Image` 换成 `{size}=480` 后 `onload` 成功、`naturalWidth × naturalHeight = 480 × 480`；`AlbumImage` 是空串，没有可测的 URL。

### K.3 判定：能否用作「按 hash 取封面」的来源

| 通道 | 结论 | 依据 |
| --- | --- | --- |
| `/images` | **不能** | J.1：六种参数形状全部空数组，真 hash 与编造 hash 逐字节相同 |
| `/audio` | **不能** | K.1：37 个键里没有任何封面字段，也没有独立歌手字段；两个 hash 返回同一条记录（按音频族归并） |
| `/search` | **有条件能** | K.2 第 1 行：入参是「歌名 + 歌手」时，返回行的 `FileHash`/`HQFileHash`/`SQFileHash` 可与目标 hash 精确比对，命中行的 `Image` 是 `{size}` 模板且 480 规格实测可加载；第 2 行歌手写错 → 命中 0 条且返回不相干的歌但仍 `error_code: 0`；第 3 行把 hash 当关键词 → 0 条 |

**本节只写事实**：J/K 三条通道里，`/images` 与 `/audio` 都拿不到封面；唯一带封面 URL 的是 `/search` 的 `Image` 字段，它的入参必须是「歌名 + 歌手」，且调用方必须逐条回比 `FileHash`/`HQFileHash`/`SQFileHash` 才能确认命中——命中与未命中都返回 `error_code: 0`，`status` 无法区分。**本节取样时还没有试过 `/privilege/lite`；L 节补测后修正为「存在只用 hash 取封面的通道」**（见 L.3）。

## L. `/privilege/lite` 按 hash 取封面实测（只读网络请求）

本节由主代理在**同一台真实客户端**上用 `C:\Users\USER\.codex\scratch\moekoe-7p-tools\l-privilege.mjs` 实测（13:55–13:57），脚本经 `http://127.0.0.1:9333` 连该客户端页面 MAIN 世界、`Runtime.evaluate` + `awaitPromise: true`。除网络请求外不读写任何客户端状态。

### L.1 成功形态

| 请求 hash | 耗时 | `status` | `body.status` | `error_code` | `body.data` 长度 | `data[0].hash` |
| --- | --- | --- | --- | --- | --- | --- |
| `FC2FBAE20F74C10E3326E2F5DC823678`（队列里那条 `FileHash`） | **166 ms** | `200` | `1` | `0` | 1 | **原样回显**请求的 hash |
| `53F8DEBD7DFE97259DDCA71504689EAE`（`HQFileHash`） | **53 ms** | `200` | `1` | `0` | 1 | **原样回显**请求的 hash |

`data[0]` 的顶层键名（两次相同，共 42 个）：

```
type, id, album_id, recommend_album_id, album_audio_id, hash, name, singername, albumname,
level, quality, expire, publish, is_publish, old_hide, privilege, status, fail_process,
pay_type, price, pkg_price, topic_url, topic_remark, info, discount, start_time, end_time,
cd_url, cid, old_cpy, rebuy_pay_type, is_search_top, pay_block_text, is_separate,
buy_count, buy_count_vip, buy_count_kubi, buy_count_audios, trans_param, _msg, _errno,
relate_goods
```

`data[0].info` 的键名（共 8 个）：`duration, filesize, bitrate, extname, flag, image, imgsize, intro`。

**封面在 `data[0].info.image`**，是一个 `{size}` 模板：

| 字段 | 两个 hash 的值 |
| --- | --- |
| `info.image` | `http://imge.kugou.com/stdmusic/{size}/20250125/20250125121812555268.jpg`（**两次完全相同**） |
| `info.image` 的 `{size}` 换成 480 | `http://imge.kugou.com/stdmusic/480/20250125/20250125121812555268.jpg` |
| 该 480 URL 在页面里 `new Image()` | **加载成功，`naturalWidth × naturalHeight = 480 × 480`** |

同一条记录里另有：`singername:"刘嘉亮"`、`albumname:"你到底爱谁 (台湾版)"`、`album_audio_id: 128020464`、`album_id:"0"`（`album_id` 这里是字符串 `"0"`，不是搜索结果里的 `2512786`）。

### L.2 三个坑（都已实测）

| 坑 | 实测现象 |
| --- | --- |
| **参数必须写进 query string** | `request('/privilege/lite', { hash: 'FC2FBAE2…' })`（payload 形式）→ **`status 502`、`body.status 0`、`error_code -1`、`data` 为 null**，耗时 12 ms；改成 `/privilege/lite?hash=…` + 空对象立即正常 |
| **假 hash 也报成功** | 编造的 hash 同样返回 `status 200` / `body.status 1` / `data` 长度 1（耗时 **3245 ms**，比真 hash 慢一个量级）；只有**空 hash** 才 `502`。因此**不能靠 `status` 判命中，必须看 `info.image` 是否为空** |
| **慢响应可达 3.2 s** | 正常 53–166 ms，异常路径 3245 ms；调用方需要自带超时，不能假定「秒回」 |

### L.3 判定

| 判定项 | 结论 |
| --- | --- |
| 能否**只用 hash** 拿到封面 URL | **能**（`/privilege/lite?hash=<HASH>` 单请求，封面在 `data[0].info.image`，`{size}` 模板） |
| `{size}` 换 480 后能否加载 | **能**：480×480、`onload` 成功 |
| 同一个封面族的不同 hash | 两个 hash（`FileHash` / `HQFileHash`）返回**同一条**记录、同一张封面 |

### L.4 【源码】宿主自己怎么用这条接口（回答「是不是只有未登录才请求」）

只读 asar：

- `privilegeSong: async e => await Hx('/privilege/lite', { hash: e })`（偏移约 42510600）；**唯一调用点**是 `url-params` IPC 处理器（偏移约 42640267）：`ut.privilegeSong(t.hash).then(e => { if (e.status == 1) { let t = e.data[0]; ft(t.hash, t.albumname, Nb(t.info.image, 480), t.singername) } })` —— 即「从 URL 参数启动播放」时用它一次性拿到 hash、专辑名、**封面**、歌手。
- `addSongToQueue` 里（偏移约 42507176 附近）确实有 `g = !!(typeof Hh == 'function' ? Hh() : { isAuthenticated: !1 }).isAuthenticated`，`Hh` 是 Pinia 的 `MoeData` store、getter 为 `isAuthenticated: e => !!e.UserInfo && !!e.UserInfo`。**分支方向与「只有未登录才请求」相反**：`if (g) { … if (y.length === 0) { let e = await Hx('/privilege/lite', { hash: a }); … y = Rw(e); let t = Number(e?.data?.[0]?.album_audio_id); … } }`，而 `else`（**未登录**）走的是 `f.free_part = 1; _ = await Hx('/song/url', f)`，**不碰** `/privilege/lite`。即：**登录态才请求 `/privilege/lite`，未登录不请求**。
- 该分支里 `/privilege/lite` 的用途是**取音质档位与 `album_audio_id`**（`Rw(e)` 从 `data[].quality`/`level`/`relate_goods` 汇总），封面三字段在这条路径里没有使用；同一条记录被复用于「URL 启动播放」时才读 `info.image`。
- 宿主源码里的对象写法 `Hx('/privilege/lite', { hash: e })` 最终仍是 query string：`Hx(e, t)` 转手成 `Bx(e, { params: t })`（偏移约 42451008），参数对象被序列化进 URL —— 这也解释了为什么直接传 payload 会 502。

**本节判定一句话**：`/privilege/lite?hash=…` 在本机**能只用 hash 拿到封面 URL**（`data[0].info.image`，`{size}` 换 480 实测 480×480 可加载，耗时 53–166 ms）；但它对**假 hash 也返回 200/status 1**，所以「命中」只能靠 `info.image` 是否为空来判，且必须自带超时（异常路径 3.2 s）。是否采用属产品决策，本轮只记录事实。

## M. 补测：#20 `output`/`hint` 时序、#22 封面现状、`singername` 一致性

### M.0 前置：本节换成了含 #25 的包（必须记明）

客户端原本装的是 7p 那一版（`isolated.js` 45167 B，SHA-256 `B6EF108E…`）。#25 的两处改动（`output` 成功即清空、`playProblem` 只在播放尝试结果出现时替换）只存在于集成树 `2562b13` 的包里，所以在测 M.1 之前先换包：

| 步骤 | 实测 |
| --- | --- |
| 冷备旧六文件 | `C:\Users\USER\.codex\scratch\moekoe-mt-backup\`，`MANIFEST-sha256.txt` 六行，清单 SHA-256 `397CC223BB357A6DE8E118439C08C8D97C5BEC9548976BB5EBAB60574EEA7305` |
| `Ctrl+Q` 退出 | 3 s 后 `MoeKoe Music` 进程 **0**；日志 `10874–10876`：`卸载插件: 多播放列表` / `卸载插件: MoeKoe Music 累计听歌时长插件` / `插件 IPC 处理程序已注销` |
| 覆盖六文件 | 逐文件与 ZIP 相等（`zipMatch=True` ×6），目录仍 6 个文件；**只有 `isolated.js` 变化**：45167 `B6EF108E…` → **50461 `8B5928227391EE42977F177FB3059535E710480B31BF5CF67B448E32D26A0C77`** |
| 重启 | `--remote-debugging-port=9333`，新主进程 **PID 43556**，共 5 进程，CDP `page` 目标正常 |
| 宿主日志 | `10877: [2026-11-17 14:12:43.318] [info]  插件 IPC 处理程序已注册`、**`10878: [2026-11-17 14:12:43.335] [info]  成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`**、`10879: [2026-11-17 14:12:43.336] [info]  成功加载插件: MoeKoe Music 累计听歌时长插件 (donpolckidgcgofhpjbponocihjbiioa)` |
| 包来源 | `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`，**66521 B**，SHA-256 `2AAB7C5E26587C681D29D9DFDF12791311B7C69D17E9BD7826D54986B90A217C`；六条目 `git hash-object` 与集成树 `2562b13` 的 blob 逐一相等（`isolated.js` = `004f71815ea98118187322cb1c7811c78d173425`） |
| 升级后状态 | 队列 491 首，`queue-before-m.txt` SHA-256 `B380D5350E4D2D1178E9A47D74BF6C2029CBAB6E076304A1AE16695AF6904793`（与基线逐字节相同）；插件存储规范哈希 `ABA7F9C0…` / 64138 B（升级本身零写入） |

A–L 各节的结论都是在**旧包（7p 版）**上测的；M 节三条全部在这一版新包上测。

### M.1 ① `output` 与 `hint` 的真实时序【真】

测量脚本 `m1c-race.mjs` / `m1d-lifecycle.mjs`（scratch，非产品代码），原始输出 `m1c-race.json` / `m1d-lifecycle.json`。

**制造一次真播放失败**（断网与断言在同一条 CDP 连接）：

1. 联网点面板「老歌」第 300 行「烟花易冷」；
2. 轮询 `current_song`，一旦切到该曲（`player_progress` 从 `60.3398` 掉到 `0` 的那一拍）立刻 `Network.emulateNetworkConditions{offline:true}`；
3. 之后 `progress` 全程 `"0"`，**+6623 ms** 面板出现 `播放失败：宿主没有真正开始播放：播放位置没有推进`，而此时 `.moekoe-panel__output` **是空的** —— 播放失败只写 `hint`，不写 `output`。

另一条失败路径（离线时宿主 `addSongToQueue` 自身挂起，插件桥 5 s 超时）：`hint` = `播放失败：与页面通信超时，请刷新页面后重试`，`output` = `操作失败：与页面通信超时，请刷新页面后重试`（同一原因、两种前缀，不是同一句话）。

时序表（`m1d-lifecycle.json` 的 `steps`）：

| 时刻 | 动作 | `hint`（children[1]） | `output`（children[7]） |
| --- | --- | --- | --- |
| T0 | 起点（上一步遗留的桥超时失败） | `播放失败：与页面通信超时，请刷新页面后重试` | `操作失败：与页面通信超时，请刷新页面后重试` |
| T1 | 清空「新名称」后点「重命名当前浏览的列表」（**失败**命令） | **不变**：`播放失败：与页面通信超时…` | `列表名称无效：拒绝保存` |
| T2 | 点「刷新」（**成功**普通命令） | **不变**：`播放失败：与页面通信超时…` | **`''`（清空）** |
| T2+1.8 s / +3.3 s | 继续观察 | 不变 | 仍 `''` |
| T3 | 点第 305 行「大城小爱」并真开播（`progress` 0 → 0.751789 → 1.275302） | **`''`**（被下一次播放的结果替换） | `''` |

结论（**① 通过【真】**）：

- 成功命令后 `output` 清空：T2 起三次采样全为 `''`；
- 成功普通命令**没有**抹掉 `hint` 里的播放失败：T2 至 T2+3.3 s 一直是那一句；
- `hint` 只在**成功播放**之后才变化（T3 变空）；
- 失败命令只改 `output`、不动 `hint`（T1）；
- 两行从未显示同一句话（失败侧前缀分别是「操作失败：/列表名称无效：」与「播放失败：」），符合 #25 的行职责划分。

### M.2 ② #22 封面现状（只取证，不修）【真】

入口：面板「老歌」点「大城小爱」（队列内 hash `774694637E522A7608DC8211A8332B7E`，作者 `王力宏`），真开播（`player_progress` 0 → 0.751789 → 1.275302 → 收尾 136.846138）。脚本 `m1d-lifecycle.mjs` 的点播步 + `m-final-cover.mjs`，原始输出 `m-final-cover.json`。

| 观测点 | 实测值 |
| --- | --- |
| `localStorage['current_song']` 键集合（12 个） | `id, hash, playHash, resolvedQuality, qualityLabel, qualityOptions, mixsongid, name, author, timeLength, url, loudnessNormalization` |
| 其中有没有 `img` 键 | **没有**（`'img' in o === false`，读出来是 `undefined`，**不是空串**） |
| `.player-bar .album-art` 内 `<img>` 数量 | **0**（`artImgs: []`） |
| `.album-art` innerHTML | 只有 `<i class="fas fa-music"></i>` + `<span class="album-art-hover-indicator">` → **音符占位** |
| 其余元数据 | `document.title = 大城小爱 - 王力宏`、`.song-title = 大城小爱`、`.artist = 王力宏`、`timeLength = 224`、`playHash = 1C826AC2E3E9B35AD87B5AEE99BC06B6` |
| 同 hash 的队列条目 | `{hash, name: 大城小爱, author: 王力宏, img: "", timeLength: 0}` |

队列条目里 `img` 是空串、`current_song` 里**连键都没有**：说明新包 `metadata()` 在没有封面时传的是 `undefined`（旧版传 `''`），宿主 `addSongToQueue(hash, name, img, author)` 把它原样写进 `current_song`，`JSON.stringify` 时整个键消失。

**撤回 I 节的「数据限制」结论**：I 节写的「491 条队列 `img` 全空 → 插件取不到封面 → 属数据限制」，其前提（491 条全空）是我们自己用 `MusicQueue.setQueue` 还原队列时写进去的空串造成的，不是宿主自然状态。因此：

- I.7 第 3 条「宿主队列整份为空」作废；
- I.10 最后一行与汇总表 I 行改为「**本版包实测仍为占位图；数据侧原因待 #27 验证**」；
- I 节其余事实保留：宿主**自己**从搜索结果页点播同一首时会新建一条带 `img` 的队列条目并真渲染 480×480 封面（I.2/I.4、截图 `i-host-player-bar.png`），`$pinia._s` 只有 3 个 store、无封面缓存（I.3），`capability-main.js:254-275` 的 `coverOf`/`metadata` 与 `:319` 的传参位置都正确（I.6）。

本节的用途：这就是 #27（在 `metadata()` 里补 `/privilege/lite` 的 `info.image`）修完之后的**对照基线** —— 修好后同一首歌的 `.album-art` 应出现 `<img>`、`current_song` 应出现 `img` 键。

### M.3 ③ `/privilege/lite` 的 `singername` 与 `current_song.author` 是否一致【真】

调用（页面 MAIN 世界 `window.kugouapi.request`，同一条 CDP 连接，114 ms）：

```js
await window.kugouapi.request('/privilege/lite?hash=774694637E522A7608DC8211A8332B7E', {})
```

返回：`status 200` / `body.status 1` / `error_code 0`；`data[0].hash` 原样回显请求值；`singername: "王力宏"`；`albumname: "盖世英雄 (日本版)"`；`album_audio_id: 27177956`；`info.image: "http://imge.kugou.com/stdmusic/{size}/20200620/20200620085235849588.jpg"`。

同一时刻 `localStorage['current_song']`：`name: 大城小爱`、`author: 王力宏`。

**一致**：`singername === current_song.author`（`"王力宏" === "王力宏"`）。I 节那首（`FC2FBAE20F74C10E3326E2F5DC823678` / 你到底爱谁）同样一致（`singername = 刘嘉亮 = current_song.author`）。也就是说，若 #27 据 `info.image` 补封面，歌手字段不会引入新的不一致 —— 它本来就已经是同一个值。

### M.4 还原、未还原项与观测限制

**铁律遵守情况**：全程**没有**点「播放全部」、**没有**调用 `MusicQueue.setQueue`、**没有**改写 `localStorage['MusicQueue']`（队列只读）。

| 项 | 结果 |
| --- | --- |
| 队列（基线 `queue-before-m.txt`） | 收尾 `queue-after-m.txt` **491 行**、SHA-256 `B380D5350E4D2D1178E9A47D74BF6C2029CBAB6E076304A1AE16695AF6904793`，与基线**逐字节相同**，`Compare-Object` 差异 **0** |
| 为什么队列不用还原 | 本轮点的每一首本来就在那 491 首里，宿主没有追加新条目（长度始终 491），所以**不需要**任何队列写操作 |
| 插件存储 | `ABA7F9C0…`（起点）→ `86E7BECC…`（「相见恨晚」开播写入 `records[0]`）→ `3940AE2F…`（多次点歌后）→ **`p-restore.mjs --storage-only` 写回 `ABA7F9C0405DD0DF9DD693D6445982E4864B69C510950E89FAADD0C4E1FA5474` / 64138 B**，`keyDiffs: []` |
| 存储逐键 | `lists [491,0,16,0,0]`、`names [老歌, 列表 2, 列表 3, 列表 4, 列表 5]`、`current 0`、`browsing 0`、`records [你的背包 8D288C36…, null, 向日葵的微笑 1033C3B1…, null, null]` —— 前后完全一致 |
| 播放 | 收尾 `PlayerControl.exposed.pause()` → `{"ok":true}`；`queueLen` 仍 491 |
| 未还原（宿主持有，同 H.4/I.9） | `current_song` 指针停在「大城小爱 / 王力宏」、`localStorage['player_progress']` 非基线值、`aside` 的 `data-ready` 仍是启动快照（要重启才刷新） |

**观测限制（不计为「通过」）**：

1. ② 只覆盖「点在线队列歌」这一条路径，未覆盖云盘/本地来源；封面现状只实测 1 首（另引 I 节的 1 首），取样数量不足以断言「所有在线歌都无封面」。
2. ③ 只取样 1 次（另引 I 节同类结果），没有做批量一致性统计。
3. ①的「播放失败」是用「切曲瞬间断网」构造出来的（真实断网、真实播放器，但断网时机由脚本判定），不是等一首歌自然失败。

## 操作坑清单（下一轮真机复验请先读这一段）

1. **CDP 的 `Network.emulateNetworkConditions` 跟会话绑定。** `cdp.mjs offline on` 那种「置完就退出进程」的做法根本不断网：连接一断模拟条件即复位，退出后 `fetch` 仍是 HTTP 200、`Image` 仍能 load、`navigator.onLine` 仍是 `true`。断网必须与后续操作、断言在**同一条 CDP 连接**里完成（见 `f-offline.mjs`），并在断网后、点击前、点击后各验证一次三条信号（图片 error / `navigator.onLine=false` / `fetch` 抛 `Failed to fetch`）。
2. **页面有两个 `isDefault` 的 `file://` 执行上下文。** 必须按 `auxData.frameId === target.id` 选中主页面那个，否则 `#app` 取不到、probe 全部返回 `{"error":"no vue app"}`。本轮曾因此作废一轮 F 取证并重跑。
3. **点播时 `progress` 会先保留上一首的旧值。** 判「开播」必须锚定被点击的那一首（当前曲已切到该曲 **且** `progress` 从 `0` 重新推进），否则会把开播时刻提前 200 ms 以上，得出「写入晚于开播 213 ms」这种错误结论（G.2 的第一次尝试就踩了这个坑）。
4. **`data-ready` 是启动快照，不是实时状态。** D 节把 16 首同步进「列表 3」后，存储与面板行都显示 16，`data-ready.lists[2].count` 仍是 `0`。判「某列表有几首」只能看 `data-view.lists` 或直接读存储。
5. **`data-view` 存的是「最后一条命令的结果」**，失败时是 `{"ok":false,"kind":"stale","error":"队列已变化：拒绝同步"}` 这样的对象，对它取 `.lists.map` 会抛 `TypeError`。要读列表结构请先判 `ok === true`。
6. **规范哈希不要用 PowerShell `ConvertTo-Json` 中转。** 它会把中文转成 `\uXXXX` 并改变嵌套序列化，同一份存储会算出 `FD2FB094…` / 69923 字节的假值（真值 `1DF3E2C0…` / 61987）。一律用 `canon.mjs` 直接对 JSON 文件做键排序后哈希。
7. **宿主 UI 里没有字面「播放全部」。** 触发整体替换的入口是详情页 `div.actions` 的 `播放`（`button.primary-btn`）。写成「播放全部已验证」会让后续票面判断失真。
8. **不要拿 `aside` 的 `data-ready` 判断「插件是否刚写过存储」**：真正判零写入只能比规范哈希（本轮所有「零写入」断言都是这么做的）。
9. **`/images` 接口会把「查不到」伪装成成功。** 真 hash 与编造的假 hash 返回**逐字节相同**的 `{"status":1,"error_code":0,"data":[{"author":[],"album":[]}]}`（见 J.1），只看 `status` 会误判为「调用成功」。判「有没有封面」必须看 `data[0].album.length`，不能看 `status`。同理，`kugouapi.request` 的参数**必须写进 query string**（`request('/search', {keywords,…})` 这种 payload 写法会被后端忽略、返回无关列表）。
10. **`/audio` 里没有封面，`/search` 也不能拿 hash 当关键词。** `/audio?hash=…` 返回 37 个键全是音频文件信息（`hash_128`/`hash_320`/`hash_high`/`hash_flac`/`filesize_*`/`timelength_*` 等），**没有 `img`/`cover`/`album_image`，也没有独立歌手字段**（歌手只在 `audio_name:"歌手 - 歌名"` 里，见 K.1）；`/search?keywords=<hash>` 返回 **0 条**（K.2 第 3 行）。`/search` 的入参必须是「歌名 + 歌手」：歌手写错照样 `error_code: 0` 并返回完全不相干的歌（第 2 行返回 `富士山下`/`最佳损友`/`十年`），所以命中与否**只能靠回比 `FileHash`/`HQFileHash`/`SQFileHash`**，不能靠 `status` 或返回条数。
11. **`/privilege/lite` 三件事：query string、假 hash 也成功、慢。** ① 参数必须写进 query string（`/privilege/lite?hash=…` + 空对象）；payload 形式 `request('/privilege/lite', {hash})` 直接 **502 / `error_code -1`**。② **编造的 hash 也返回 `status 200` / `body.status 1` / `data` 长度 1**（耗时 3245 ms），只有空 hash 才 502 —— 判命中只能看 `data[0].info.image` 是否为空。③ 正常 53–166 ms，异常路径 3245 ms，必须自带超时。
12. **离线点歌有两种失败形态，别混为一谈。** ①「切曲瞬间断网」：宿主已经切到该曲，`progress` 卡在 `"0"`，插件的确认器在 5.6 s 预算后给 `播放失败：宿主没有真正开始播放：播放位置没有推进`；②「一开始就断网」：宿主的 `addSongToQueue` 自身在解析地址时挂起，插件桥 5 s 超时后给 `播放失败：与页面通信超时，请刷新页面后重试`，此时 `output` 同时出现 `操作失败：与页面通信超时…`，命令链会一直挂着，后续点击的「刷新」要等它返回才执行。想复现「播放位置没有推进」，必须在**当前曲刚切换的那一拍**断网（M.1）。

## 本轮判定汇总

节号与正文一致（A–M）。

| 节 | 票面 | 判定 | 一句话结论 |
| --- | --- | --- | --- |
| A | 环境与基线（前置） | **通过【真】** | 真实客户端、账号 `[REDACTED_ACCOUNT_ID]`、队列 491 首、插件存储规范哈希 `1DF3E2C0…` / 61987 B 全部落盘留证；冷备 19 个文件逐文件 SHA-256 + `RESTORE.md` |
| B | 安装与升级 | **通过【真】** | 新包六文件与 ZIP 逐一哈希相等；`Ctrl+Q` 优雅退出后以 9333 重启，日志 `8128: 成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`；`aside[data-moekoe-writable]` 存在、`data-ready` 账号对、列表 1 = 491 首、`imported` 为空；升级本身零写入 |
| C | #17-A 弹窗 Esc 真能取消 | **通过【真】**（正常路径） | 焦点在弹窗内与焦点先回 `body` 两种情形，Esc 后均 ≤ 200 ms 关闭、提示 `已取消同步`、焦点回 `BODY`、队列不变；`settings.shortcuts` 里没有 Escape 一格，`isolated.js:426-432` 只拦 Esc，实测 `playing` 未变、进度自然前进 |
| C.6 | 同上路径的时序缺陷（附注） | **未通过（已开 #21，修复中）** | 5 次自然路径 2 次复现「Esc 后弹窗又被打开并停住」，第二次 Esc 必关；源码链路唯一；#21 修复中，真机复验待合并后补 |
| D | #17-B 队列变化后点确认 | **通过【真】** | 提示为中文短句 `宿主队列已变化，已取消本次同步；请重新选择列表`（无裸 JSON）、弹窗不关、`count` 10→16 与文案刷新、拒绝路径规范哈希 = 基线（零写入）；重选后真的落地 `lists[2]=16` 且其余列表/`current`/`browsing` 不动 |
| E | #17-C 文档与 DOM 一致 | **通过【真+源码】** | 四次取样 `[data-moekoe-adopt-source]` 均为 0；源码中该属性只在 `isolated.js:475-491` 的冲突分支创建；`ticket-7e2-queue-adoption.md` §2.6 与 `README.md` §3 措辞均为「非常驻、其余情况写进 hint」，无相反说法 |
| F | #18 半断网点歌 | **通过【真】** | CDP 真断网（三条信号全中）后点歌，8.6 s 观察窗内存储规范哈希 `BF267348…` 前后完全相同（0 条差异）、`records`/`items`/`current` 逐字节未变、宿主队列未变；+7.2 s 面板出现 `播放失败：宿主没有真正开始播放：播放位置没有推进`，全程无「已播放」字样 |
| G | #18 恢复联网后真开播才写记录 | **通过【真】** | 两次独立测量：位置首次 > 0 在 +886 ms / +865 ms，`records[0]` 首次写入在 +1323 ms / +1286 ms（晚 **437 ms / 421 ms**），`progress=0` 期间零写入；写入值 = 该曲真实 hash；`items`/`current`/`browsing` 无差异 |
| H | 还原队列与存储 | **通过【真】** | 队列 22 → 491，`queue-after-restore.txt` SHA-256 `B380D535…` 与基线**逐字节相同**（491 行 0 差异）；存储 `clear()+set()` 后规范哈希回到 `1DF3E2C0…`、唯一键 same=true、`lists[0]=491`、`records[0]=8FB2573A 心要让你听见`；未还原项 4 条已在 H.4 逐条列明 |
| I | 宿主自身播放条封面基准（补测） | **事实已定；封面修复见 M.2（数据限制结论已撤回）** | 宿主自己从搜索页播「你到底爱谁」**有封面**（`current_song.img` 480 URL、播放条真实 `<img>` 480×480）；而宿主队列 491 条 `img` **全空**、无 `cover` 键，`localStorage['MusicQueue']` 同样为空，`$pinia._s` 只有 3 个 store 无封面缓存 → 插件 `coverOf`（`capability-main.js:254-259`）取不到；**「491 条全空」这个前提已由 M.2 撤回**（那批空串是我们自己 `setQueue` 还原时写进去的），实际状态见 M 行 |
| J | `/images` 通道实测（只读网络） | **不通过（拿不到）** | 六种参数形状（含源码真实形状 `{hash,count}`、补 `album_id`+`album_audio_id`）全部返回 `{"status":1,"error_code":0,"data":[{"author":[],"album":[]}]}`，耗时 139–320 ms；**编造假 hash 返回逐字节相同**（43 ms）→ 无可用封面 URL、也无法区分「这条没封面」与「接口没数据」；可用的封面来源只有 `/search` 的 `Image` 字段（`{size}` 模板，实测 480×480 可加载），属新增联网依赖的产品决策 |
| K | `/audio` 与 `/search` 取样（只读网络） | **事实已定：两条通道各自的能力边界** | `/audio?hash=…` 两次取样（130 ms / 51 ms，均 `200/1/0`）均为 37 个键的音频文件信息，**无任何封面字段、无独立歌手字段**，且两个 hash 返回同一条记录（按音频族归并）；`/search` 仅在「歌名 + 歌手」入参下命中（177 ms，`FileHash`/`HQFileHash` 与目标 hash 精确相等，`Image` 为 `{size}` 模板、480 规格可加载），歌手写错（陈奕迅，351 ms）返回不相干的歌但 `error_code: 0`、命中 0 条，把 hash 当关键词（235 ms）返回 0 条 |
| L | `/privilege/lite` 按 hash 取封面（只读网络） | **能（只用 hash 即可）** | `?hash=<HASH>` 两次：166 ms / 53 ms，均 `200`/`body.status 1`/`error_code 0`/`data` 长度 1，`hash` 原样回显；封面在 `data[0].info.image` = `http://imge.kugou.com/stdmusic/{size}/20250125/20250125121812555268.jpg`，`{size}` 换 480 实测 **480×480 加载成功**，两个 hash 同一张；坑：payload 形式 502、假 hash 也返回 `200/status 1`（3.2 s，只能用 `info.image` 判命中）、正常耗时 53–166 ms |
| M | #20 `output`/`hint` 时序、#22 封面现状、`singername` 一致性（补测，含换包） | **① 通过【真】；② 事实已定（本版仍占位）；③ 一致【真】** | ① 成功命令后 `output` 清空（+0.6/+1.8/+3.3 s 三次采样全 `'`）、`hint` 仍留 `播放失败：…`，成功播放后 `hint` 才变空，失败命令只改 `output`；② 点队列里「大城小爱」真开播后 `current_song` **无 `img` 键**（`undefined`，非空串）、`.album-art` 无 `<img>`（音符占位），已据此撤回 I 节「数据限制」结论，作为 #27 修复后的对照基线；③ `/privilege/lite?hash=774694637E…`（114 ms）`singername:"王力宏"` == `current_song.author:"王力宏"`；队列全程只读、收尾 491 行逐字节同基线，存储已写回 `ABA7F9C0…` / 64138 B（`keyDiffs: []`） |

一句话总评：**除 C.6（同一条取消路径上的时序缺陷，已开 #21 修复中）外，本轮票面各项全部通过。**
**观测手段限制（不是「通过」，是「本轮证不了」）**：

1. **Media 域 `kPlaying`**：Media 域实测 229 条事件里没有 `kPlaying` 这个属性名（只有 `kFrameUrl`/`kMaxDuration`/`kStartTime`/`kBitrate`/`kAudioTracks` 等 15 个）。改用 `playing === true` + `player_progress` 两次以上严格递增证明出声——这是**等价的间接证据**，不是票面字面要求的那个信号。
2. **半断网下「没有真正开始播放」的物理层证据**：本轮能证明的是「宿主报告 `playing=true` 但 `player_progress` 一直是 `"0"`」，以及插件据此给出中文拒绝；没有抓到音频解码器/网络请求层面的失败日志，所以「为什么没出声」只能由 `progress` 不推进反推。
3. **队列 +1 的归属**：点列表里的歌会让宿主 `addSongToQueue` 再播（README §3），队列 16→17→19 属已知行为，不是 `replace` 冲突；但「这一首是不是被追加」只能从队列长度与实际行内容判断，本轮没有逐次打点宿主的 `addSongToQueue` 调用。
4. **宿主 `current_song` 指针与 `player_progress` 未能还原**（H.4）：这两项由宿主播放器持有，还原它们需要「播到指定秒数」，超出本轮授权，因此**下次打开客户端时播放条显示的曲目与进度不是基线值**——这一条是已知遗留，不是遗漏。

**本轮只验证 #17（7h）与 #18（7i）的修复，不代表全规格验收通过。**

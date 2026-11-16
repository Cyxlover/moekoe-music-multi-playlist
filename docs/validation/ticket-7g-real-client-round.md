# 7g 一轮真机验证：#14 队列覆盖选择器与 #15 两条缺陷修复

分级标记：**【真】**（真实客户端/真实账号/真实音频上直接观测）、**【真+构造前置】**（音频与来源真实，唯一非产品路径动作是「条目怎么进列表」，逐条注明构造点）、**【隔离】**（仓库内复制运行时或 `node:test`）、**【源码】**（只读源码）、**【推断】**（推论）。

状态：**进行中**（A 安装与升级 / B 选取器 / C 断网 / D 本地 hash 过桥 / E 收尾与还原）。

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

（进行中）

## C. #15 缺陷 1：断网失败不许报成功

（进行中）

## D. #15 缺陷 2：本地 hash 过桥

（进行中）

## E. 收尾与还原

（进行中）

## F. 已知限制与移交

（进行中）

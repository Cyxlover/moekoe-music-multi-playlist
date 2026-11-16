# 7k 一轮真机复验：#17 选择器三处修复与 #18 假开播修复

分级标记：**【真】**（真实客户端 / 真实账号 / 真实音频上直接观测）、**【真+构造前置】**（音频与来源真实，唯一非产品路径动作是「条目怎么进列表」，逐条注明构造点）、**【隔离】**（仓库内复制运行时或 `node:test`）、**【源码】**（只读源码）、**【推断】**（推论）。

本轮只验证 #17（7h）与 #18（7i）的修复，不代表全规格验收通过。

状态：**进行中**（A 基线 / B 安装 / C #17-A Esc / D #17-B 拒绝文案 / E #17-C 文档一致 / F #18 半断网 / G #18 联网 / H 还原）。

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

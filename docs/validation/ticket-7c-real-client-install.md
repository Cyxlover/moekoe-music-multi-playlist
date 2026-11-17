# 票 #10（7c）：在用户真实客户端中安装、注入、卸载

日期：2026-11-16。分支 `implement/ticket-10`，基线 `integration/multi-playlist` @ `473eaa6`。

**本文记录的是在用户真实 MoeKoe Music 1.7.2 客户端上的一次实际操作。所有结论只覆盖本机这一次观测：一台机器、一个账号、一个 491 首的队列、一次安装/卸载/重装循环。文中每个数字都来自当次实测输出，未做估算；凡是只拿到弱证据或未做到的，均在对应小节与第 11 节标注为「部分通过」或「未通过」，不升级为「通过」。**

**证据分级（全文通用）**

| 标记 | 含义 |
| --- | --- |
| 【真】 | 在用户真实客户端（`E:\酷狗音乐概念版\MoeKoe Music\`）中取得，本次操作产生 |
| 【隔离】 | 此前票次在隔离 Electron 夹具 / 临时 profile 中取得，引自对应文档，不构成本次真实客户端证据 |
| 【源码】 | 只读解析 `app.asar` 内的宿主源码得到，属于代码事实，不是运行时证据 |

---

## 1. 结论

1. **装得上**【真】：ZIP 复核后手工解压到宿主扩展目录，启动时宿主日志出现 `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`，管理器返回该插件 `name=多播放列表`、`version=1.0.0`、中文 `description`。
2. **注入成功**【真】：主窗口是 `file://` 页面，`aside[data-moekoe-writable]` 存在，`data-ready` 给出账号 `[REDACTED_ACCOUNT_ID]`、五个列表、以及 `imported: {"count":491,"skipped":0}` —— 与宿主队列 491 首逐条对齐，无截断。
3. **卸得干净**【真】：通过管理器同一 IPC 卸载后，刷新与重启两次都确认面板节点 0、`data-moekoe*` 属性 0、插件页面全局 0、文档高度回落到视口高度；原生队列 491 首 491 个唯一 hash，首末条目与基线一致，未回滚、未清空、未重排；第三方插件文件与数据逐字节未变。
4. **界面正确这一条不成立**【真】：面板在默认视口内**完全不可见**（`rect.top = 912 = innerHeight`，`rect.top < innerHeight` 为 `false`），且没有注入任何样式（`document.styleSheets.length = 2`，遍历全部规则无一条命中 `moekoe`），必须把整页滚到 912px 以下才能看到一块 999 个裸原生控件的无样式区域，而它把文档撑到 13079px 高（视口 912px）。功能可用、界面不可用。
5. **Worker 挂起→唤醒**【真】：两轮独立观测，Service Worker target 被回收后由面板操作按需唤醒，实例令牌每次都变化，五个列表与 491 首数据仍在，面板仍可用。
6. **一条与实现相关的操作性结论**【真】：`uninstallExtension` 会把扩展从 session 移除；此后**仅把文件复制回目录并刷新页面不足以重新加载**，必须调管理器的「刷新插件」（`reloadExtensions`）或重启客户端。这条对用户安装说明是硬要求，见 8.4。

**一句话交付判断**：加载、注入、数据、卸载四条链路在真实客户端已被证明可用；**但「界面正确」不通过** —— 这不是本票的安装问题，而是产品 CSS 从未生效（或从未注入）的问题，需要单独一张票处理，不应在本票里改写为通过。

---

## 2. 环境

| 项目 | 实测值 | 来源 |
| --- | --- | --- |
| 客户端可执行文件 | `E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe`，`FileVersion 1.7.2` | 【真】文件版本 |
| 运行时 | `Chrome/148.0.7778.280`、`Electron/42.11.18`；UA 含 `moekoemusic/1.7.2` | 【真】`http://127.0.0.1:9333/json/version` |
| userData | `C:\Users\USER\AppData\Roaming\moekoemusic` | 【真】`electronAPI.getExtensionsDirectory()` |
| 扩展目录 | `C:\Users\USER\AppData\Roaming\moekoemusic\extensions` | 【真】同上 |
| 主窗口 URL | `file:///E:/%E9%85%B7%E7%8B%97%E9%9F%B3%E4%B9%90%E6%A6%82%E5%BF%B5%E7%89%88/MoeKoe%20Music/resources/app.asar/dist/index.html#/` | 【真】`location.href` |
| 页面协议 / origin | `file:` / `file://` | 【真】`location.protocol`、`location.origin` |
| 前端包 | `dist/assets/index-8oha73DT.js`，853914 B，SHA-256 `5A10F8495131C0F9ECC809937D9B2B246FBF55F36A0AF3BF8A01B24FBBF1D3EE` | 【真】从 `app.asar` 只读取出后本地计算 |
| 账号 | `[REDACTED_ACCOUNT_ID]`（脱敏 `[REDACTED_ACCOUNT_ID]`），nickname `[REDACTED_NICKNAME]` | 【真】`#app.__vue_app__` → pinia `MoeData.UserInfo` |
| 主题 | `settings.themeColor = "pink"` | 【真】localStorage |
| 基线队列 | **491 首 / 491 个唯一 hash**；首 `CF652DD52EF0AC8B4449CB39FF04A7DD 伤心太平洋`，末 `27B4DE1C10B514711F4913ED2E5F85DB 彩虹天堂` | 【真】pinia `MusicQueue.getQueue()` |
| 队列持久化 | `MusicQueue` 存于 localStorage，88284 字符 | 【真】localStorage 枚举 |
| 我们的运行时扩展 ID | `doiejbiaefndbbonfdbfgiefgalocnhk` | 【真】宿主日志与 `getExtensions()` |
| 第三方插件 | 目录 `MoeKoe-Music-Total-Play-Time-2e41d8cab09385b2e8650d012935938a86f097f1`，扩展 ID `donpolckidgcgofhpjbponocihjbiioa`，pluginId `Total-Play-time`，2.3.0，作者 `BB-Ji` | 【真】同上 |

**前端指纹与 7a 的对照**：`docs/validation/ticket-7a-file-injection.md` 记录的指纹为 `5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee`；本次从真实安装的 `app.asar` 独立取出同一文件重算，**逐字符相同**。这证明本次操作的真实客户端前端与适配目标（`prototypes/version-adapter/`）是同一构建，面板能跑起来不是巧合。

**观测通道**：宿主本身没有开远程调试（【源码】`main.js` 无 `--remote-debugging-port`，`appServices.js:103 openDevTools()` 仅 `isDev`，`:273 devTools: isDev`）。本次以 `--remote-debugging-port=9333` 启动真实客户端，`http://127.0.0.1:9333/json/list` 正常返回（**该开关对真实客户端有效**），随后通过 CDP `Runtime.evaluate`（`awaitPromise`、`returnByValue`）在页面主世界取值。截图用 `Page.captureScreenshot`，不移动桌面指针、不抢焦点。退出用宿主自身的 `globalShortcut`（【源码】`appServices.js:521-538`，本机 `shortcuts.quitApp = "Ctrl+Q"`，回车式 `SendKeys '^q'`）。

---

## 3. 备份与回滚

### 3.1 安装前的备份（先备份，后安装；备份时 `MoeKoe Music` 进程数为 0）

备份根目录：`C:\Users\USER\.codex\scratch\moekoe-7c-backup\`（仓库外）。

| 备份对象 | 内容 | 大小 / 校验 |
| --- | --- | --- |
| `extensions\` | 安装前扩展目录的完整副本，仅含第三方插件 `MoeKoe-Music-Total-Play-Time-2e41d8cab09385b2e8650d012935938a86f097f1\` | 6 文件，逐条见 3.2 |
| `config.json` | 宿主配置 | 1568 B，SHA-256 `EDB084E58B66544B7D0225B843625A65E4B2B1B9BC4EFA6436657F8DE2C69980` |
| `storage-before-uninstall\` | 卸载前的 `Local Extension Settings`、`Local Storage`、`IndexedDB`、`Service Worker`、`extensions` 五份拷贝 | 67 文件 / 1329491 B |

`config.json` 的 `settings`（安装前）：`networkMode=mainnet`、`gpuAcceleration=off`、`minimizeToTray=on`、`apiMode=off`、`customTrayMenu=native`、`dataSource=concept`、`startMinimized=off`、`nativeTitleBar=off`、`shortcuts.quitApp="Ctrl+Q"`；`device.dev=S09LMKL5WJ`、`device.uuid=f7fe47ca-ef08-a76b-158c-42f137d16844`；`windowState` 1542x913、`maximize=true`。

### 3.2 第三方插件文件基线（本票全程未改动，用于回归比对）

| 文件 | 字节数 | SHA-256 |
| --- | --- | --- |
| `content.js` | 16736 | `9BB6B3772694D51D944056539D94BB606584375A0E800790BE754E8EA2373BAC` |
| `icons.jpg` | 123849 | `BBD7B89AADDAAC2D02DF3F1EEC2D3F7B8F05BEBB215C1508F45EC25F95E12226` |
| `LICENSE` | 11357 | `C71D239DF91726FC519C6EB72D318EC65820627232B2F796219E87DCF35D0AB4` |
| `manifest.json` | 650 | `8A9AF0BAC42CB0F9970809DF3B0B2AF9D57D8F7912C51F9632246DFEA71E4345` |
| `popup.html` | 5315 | `A53616B104FCDAFC2432DE916332B006DB92DA3C5DA746D517F3D7EDEEE62491` |
| `README.md` | 1701 | `291947720A6905C5F793577BDB48F15988FF9FD0B1418BC329B5D8B18B847664` |

第三方插件的数据基线（localStorage 键 `BB-Ji`，137 字符，本票全程逐字符未变）：

```json
{"totalSeconds":20.5,"state":{"lastTrackHash":"4930D704AF93072CD701301459BB88A7","lastPosition":14.747592,"lastCheckTime":1794692392325}}
```

### 3.3 回滚命令（可照抄）

先确认客户端已退出（`Get-Process -Name 'MoeKoe Music'` 为 0），再执行：

```powershell
# 1) 还原整个扩展目录（含第三方插件，会覆盖同名目录）
Copy-Item -Recurse -Force 'C:\Users\USER\.codex\scratch\moekoe-7c-backup\extensions\*' 'C:\Users\USER\AppData\Roaming\moekoemusic\extensions\'

# 2) 还原宿主配置
Copy-Item -Force 'C:\Users\USER\.codex\scratch\moekoe-7c-backup\config.json' 'C:\Users\USER\AppData\Roaming\moekoemusic\config.json'

# 3) 还原插件与第三方插件的扩展存储（仅在存储被破坏时使用）
Copy-Item -Recurse -Force 'C:\Users\USER\.codex\scratch\moekoe-7c-backup\storage-before-uninstall\Local Extension Settings' 'C:\Users\USER\AppData\Roaming\moekoemusic\'
Copy-Item -Recurse -Force 'C:\Users\USER\.codex\scratch\moekoe-7c-backup\storage-before-uninstall\Local Storage' 'C:\Users\USER\AppData\Roaming\moekoemusic\'
```

**单独撤掉本插件（用户日常"不想用了"的最短路径）**：删目录 `C:\Users\USER\AppData\Roaming\moekoemusic\extensions\moekoe-multi-playlist` 即可；**不要**删 `C:\Users\USER\AppData\Roaming\moekoemusic\Local Extension Settings\doiejbiaefndbbonfdbfgiefgalocnhk\`，那是五个列表的数据，删了列表就没了（见 9.2）。

备份哈希复核（事后）：第三方插件 6 文件字节与 SHA-256 与 3.2 表逐条一致；`config.json` 未被我改动。

---

## 4. 安装

### 4.1 ZIP 复核

安装前独立重算，与 `docs/validation/ticket-7b-package-and-readme.md` 记录一致：

| 项目 | 值 |
| --- | --- |
| 包路径 | `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip` |
| 字节数 | 42454（与 7b 一致） |
| SHA-256 | `5F11D02CE436C189D4E3B2E98387C8A526B8C3F76A9C25287C9CB174EACE91E7`（与 7b 一致） |
| 顶层结构 | 一层目录 `moekoe-multi-playlist/`，其下 5 个文件 |

### 4.2 解压与逐文件核对

解压目标：`C:\Users\USER\AppData\Roaming\moekoemusic\extensions\moekoe-multi-playlist\`（目录里直接是 `manifest.json` 与另外 4 个文件，多套一层目录会导致宿主扫不到）。

| 文件 | 实际字节数 | 包内字节数 | 是否一致 | 实际 SHA-256 |
| --- | --- | --- | --- | --- |
| `manifest.json` | 761 | 761 | 是 | `DB2445C934C78CE4BE977916C803DFF0A268A32B143EC01A0F1299CB8D62CEBF` |
| `worker.js` | 18141 | 18141 | 是 | `5AB40E320129CBA4794DF2DFE1BEA344469E90A4E37B32B3D2263EE4473A9FB8` |
| `lists-bundle.js` | 56233 | 56233 | 是 | `F9F71F7B3AE5CBDB91DD50246C15D9240AB5DB3B5C875A6422861001AA04E443` |
| `isolated.js` | 18705 | 18705 | 是 | `1399C1BD18715880D5CB66B5C85056868488ECB688EAEC7778E81238F8D18840` |
| `capability-main.js` | 23728 | 23728 | 是 | `EF284AD61F9870A59FE1D306539C29D94B9C378BCF27C6013C7BDEB08943BA18` |

五个文件的 SHA-256 也与 7b 文档记录的包内哈希逐条一致。

### 4.3 装载机制（为什么必须先解压再启动）

【源码】`electron/main.js:48-56`：

```js
app.on('ready', async () => {
    // 必须先 await 扩展加载，再创建窗口
    // 扩展只会向其注册完成之后新建的页面注入 content_scripts。
    // 若窗口先创建，页面已开始加载，则会漏注入插件，只能手动刷新恢复。
    await initializeExtensions();
    registerKuGouApiHandler();
    mainWindow = createWindow();
```

【源码】`electron/extensions/extensionManager.js`：`EXTENSIONS_DIR = path.join(app.getPath('userData'), 'extensions')`；`loadChromeExtensions()` 遍历子目录，要求存在 `manifest.json`、`manifest_version && name && version` 齐全、且 `checkMoeKoePermissions(parsePermissions(manifest), settings).result` 为真，才 `session.defaultSession.extensions.loadExtension(extensionPath, { allowFileAccess: true })`；成功打 `成功加载插件: ${manifest.name} (${extension.id})`，失败打 `加载插件失败 ${extensionDir}:`。

**结论**：本票采用「先解压到磁盘，再启动客户端」的方式（对应 `prototypes/version-adapter/README.md` 的手动安装路径）。**没有**测试「客户端正在运行中通过管理器安装」这条路径（管理器安装后会提示需要刷新页面或重启），这一点在第 11 节记为未覆盖。

### 4.4 宿主日志（加载成功的硬证据）

`C:\Users\USER\AppData\Roaming\moekoemusic\logs\main.log` 原文（含前后行以证明时序）：

```
[2026-11-16 02:05:54.939] [info]  插件 IPC 处理程序已注册
[2026-11-16 02:05:54.955] [info]  成功加载插件: MoeKoe Music 累计听歌时长插件 (donpolckidgcgofhpjbponocihjbiioa)   ← 基线：未装本插件
...
[2026-11-16 02:18:19.049] [info]  成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)                        ← 装后首启
[2026-11-16 02:18:19.050] [info]  成功加载插件: MoeKoe Music 累计听歌时长插件 (donpolckidgcgofhpjbponocihjbiioa)
```

全程**没有**出现 `加载插件失败`。

**诚实边界**：这条日志只证明宿主把扩展装进了 session（加载成功），**不证明内容脚本已注入**。注入由第 5 节的 DOM 事实单独证明。

---

## 5. 注入证据

### 5.1 页面协议与主世界事实【真】

```
location.protocol = "file:"
location.origin   = "file://"
location.href     = "file:///E:/%E9%85%B7%E7%8B%97%E9%9F%B3%E4%B9%90%E6%A6%82%E5%BF%B5%E7%89%88/MoeKoe%20Music/resources/app.asar/dist/index.html#/"
document.title    = "MoeKoe 萌音"
#app.__vue_app__  = 存在（pinia 可用，store：MoeData / MusicQueue / listen-time）
MoeData.UserInfo.userid = [REDACTED_ACCOUNT_ID]
```

主窗口是 `file://` 页面（与 7a 在隔离环境中验证的场景同型）。产品两条 `content_scripts.matches` 为 `["http://127.0.0.1/*", "file:///*/resources/app.asar/dist/index.html*"]`，末尾 `*` 覆盖了 `#/` 路由后缀。

### 5.2 面板节点存在【真】

```
document.querySelectorAll('aside[data-moekoe-writable]').length = 1
dataMoekoeAttrs（候选选择器匹配数）                            = 1
页面新增全局                                                   = ["__moekoeCapabilityBridge"]（仅 MAIN 世界桥）
```

### 5.3 `data-ready` 原文（装后首启，02:18）

```json
{"accountId":"[REDACTED_ACCOUNT_ID]","instance":"664b7873-490c-4968-899e-0585b4ff926e","lists":[{"index":0,"name":"列表 1","count":491,"record":null},{"index":1,"name":"列表 2","count":0,"record":null},{"index":2,"name":"列表 3","count":0,"record":null},{"index":3,"name":"列表 4","count":0,"record":null},{"index":4,"name":"列表 5","count":0,"record":null}],"imported":{"count":491,"skipped":0}}
```

面板提示文字同时为：`已把当前队列导入列表 1：491 首`。

**逐条对齐**：宿主队列 491 首 / 491 个唯一 hash（第 2 节）↔ `imported.count = 491`、`imported.skipped = 0`、`lists[0].count = 491`。**没有截断，没有跳过，没有重复计数。**

### 5.4 五列表清单

| 索引 | 名称（面板原文） | 条目数（装后首启） | 条目数（重启后） | 上次播放记录 `record` |
| --- | --- | --- | --- | --- |
| 0 | 列表 1 | 491 | 491 | `null` → `671F9C8FC9D654891EABC63C68E80695` |
| 1 | 列表 2 | 0 | 0 | `null` |
| 2 | 列表 3 | 0 | 0 | `null` |
| 3 | 列表 4 | 0 | 0 | `null` |
| 4 | 列表 5 | 0 | 0 | `null` |

`record` 出现在 5.5 的 `data-view` 与重启后的 `data-ready` 中，说明「记住每个列表上次播放的歌曲」在真实客户端工作（值 = `生如夏花` 的 hash）。

### 5.5 `data-view`（点「刷新」后）

```json
{"accountId":"[REDACTED_ACCOUNT_ID]","current":0,"browsing":0,"lists":[{"index":0,"name":"列表 1","count":491,"record":"671F9C8FC9D654891EABC63C68E80695"},{"index":1,"name":"列表 2","count":0,"record":null},{"index":2,"name":"列表 3","count":0,"record":null},{"index":3,"name":"列表 4","count":0,"record":null},{"index":4,"name":"列表 5","count":0,"record":null}],"effect":null,"save":null,"hint":"已把当前队列导入列表 1：491 首","playing":false,"currentSong":{"source":"online","id":"671F9C8FC9D654891EABC63C68E80695","hash":"671F9C8FC9D654891EABC63C68E80695","name":"生如夏花"}}
```

注意 `playing: false` —— 本次所有面板操作只用「刷新」按钮，**没有点播任何歌曲**（红线 1）。`currentSong` 是宿主自己的播放指针，不是我触发的播放。

### 5.6 跨重启只导入一次

重启客户端后 `data-ready` 变为：

```json
{"accountId":"[REDACTED_ACCOUNT_ID]","instance":"93ee1087-3cbb-4214-9a0b-7577a02fb3eb","lists":[{"index":0,"name":"列表 1","count":491,"record":"671F9C8FC9D654891EABC63C68E80695"},{"index":1,"name":"列表 2","count":0,"record":null},{"index":2,"name":"列表 3","count":0,"record":null},{"index":3,"name":"列表 4","count":0,"record":null},{"index":4,"name":"列表 5","count":0,"record":null}],"imported":null}
```

`imported` 由对象变成 `null`，列表 1 仍是 491 首且 `record` 保留 —— 「只导入一次」的语义在真实客户端成立，重启不会重复导入，也不会把 491 变成 982。

### 5.7 管理器视角（验收第 2 条）

`window.electronAPI.getExtensions()`（返回 `{success, extensions:[...]}`，此处已裁掉图标 base64）中属于本插件的一条：

```json
{"id":"doiejbiaefndbbonfdbfgiefgalocnhk","pluginId":"moekoe-multi-playlist","name":"多播放列表","directory":"moekoe-multi-playlist","version":"1.0.0","enabled":true,"disableReason":null,"description":"在 MoeKoe Music 1.7.2 中保留五个播放列表：右键添加到指定列表、浏览与点播、记住每个列表上次播放的歌曲。","author":"","permissionsAll":["storage"]}
```

同时存在的第三方条目：`{"pluginId":"Total-Play-time","name":"MoeKoe Music 累计听歌时长插件","version":"2.3.0","author":"BB-Ji","description":"在你的个人主页右下角显示累计听歌时长","enabled":true}`。

管理器 UI（设置 → 插件）页面文本（CDP 取 `innerText`，原样摘录关键片段）：

```
已安装插件  插件市场  刷新插件  打开插件目录  安装插件
多播放列表 … 已安装  卸载  版本 1.0.0  作者 未知  ID moekoe-multi-playlist
MoeKoe Music 累计听歌时长插件 … 已安装  设置  卸载  版本 2.3.0  作者 BB-Ji  ID Total-Play-time
```

结论：**名称「多播放列表」、版本 `1.0.0`、中文描述三项均正确**。附带观察（非缺陷，仅记录）：`author` 为空串，管理器因此显示「作者 未知」；manifest 未填 `author` 字段。

截图：`C:\Users\USER\.codex\scratch\moekoe-7c-shots\05-manager-plugins-tab.png`。

---

## 6. Worker 挂起 → 唤醒（验收第 5 条）

观测手段：`/json/list` 里是否还有 `service_worker` target（被回收即消失）；面板 `data-probe` 的 `instance` 令牌（`alive` 动作返回的实例令牌，Worker 重启即换新）；以及唤醒后 `data-view` 的列表数据是否还在。**用面板的「刷新」按钮触发唤醒，全程不播放任何歌曲。**

### 6.1 第 1 轮

| 时刻 | 观测 |
| --- | --- |
| t0 | `/json/list` 只有 `page`（**`service_worker` target 已不存在 = Worker 已被回收**） |
| t0 | `data-probe` = `{"ok":true,"instance":"b6a05a98-b2de-4bf0-8802-2b13d81641d0","answered":1}` |
| t1（点「刷新」后） | `data-probe` 的 `instance` 变为 `803be078-3c0e-48ba-a6df-feff354a8750` → **令牌变了 = Worker 真的被销毁并重新启动** |
| t1 | 五列表仍为 `列表 1: 491`、其余 0；`/json/list` 重新出现 `service_worker` |

### 6.2 第 2 轮（显式 90 秒空闲）

| 时刻（本地） | `/json/list` targets | 说明 |
| --- | --- | --- |
| `02:44:59` | `page` | 起点：Worker 不在 |
| `02:46:29` | `page` | 90 s 空闲后仍未启动（按需唤醒，不常驻） |
| 刷新前 `data-probe` | `instance = 803be078-3c0e-48ba-a6df-feff354a8750` | 与第 1 轮唤醒后同一个令牌 |
| 点「刷新」后 | `instance = dfa6062a-d874-4a46-b202-86d44d20301a` | **令牌再次变化** |
| 刷新后 `data-view` | `lists[0].count = 491`，`hint` 仍为 `已把当前队列导入列表 1：491 首` | 数据未被 Worker 回收清掉 |
| `02:46:33` | `page`, `service_worker` | Worker 被唤醒并驻留 |

**结论**：MV3 Service Worker 在这台真实客户端上确实会被回收（`service_worker` target 消失），面板操作会把它按需唤醒，唤醒后列表数据与面板功能都可用。可观察证据 = target 列表的消失/重现 + 实例令牌两次变化 + 唤醒后 491 首仍在。

**诚实边界**：我给不出「Worker 被浏览器主动 kill」的宿主内部日志（宿主不记录这个），只能从 target 消失推断；令牌变化是间接但一致的证据。

---

## 7. 面板在真实客户端不可用（界面正确性）

这一节是本次最重要的负面结论。**功能链路是通的（第 5、6 节），但界面不可用。**

### 7.1 布局实测（`scrollY = 0` 时取值，原样贴出）

| 项目 | 实测值 |
| --- | --- |
| `aside.parentElement` | `BODY`（`id: null`） |
| `aside.getAttribute('style')` | `null`（**无内联样式**） |
| `getComputedStyle.position` | `static` |
| `getComputedStyle.display` | `block` |
| `getComputedStyle.width` | `1536px` |
| `getComputedStyle.height` | `12166.6px` |
| `getComputedStyle.top / left / right / bottom` | `auto` / `auto` / `auto` / `auto` |
| `getComputedStyle.zIndex` | `auto` |
| `getComputedStyle.backgroundColor` | `rgba(0, 0, 0, 0)`（**透明**） |
| `getComputedStyle.border` | `0px none rgb(51, 51, 51)` |
| `getComputedStyle.padding` | `0px` |
| `getComputedStyle.margin` | `0px` |
| `getComputedStyle.fontSize` | `16px` |
| `getComputedStyle.color` | `rgb(51, 51, 51)` |
| `window.scrollY` | `0` |
| `window.innerHeight` / `innerWidth` | `912` / `1536` |
| `document.body.scrollHeight` | `13079` |
| `document.documentElement.scrollHeight` | `13078` |
| `aside.getBoundingClientRect()` | `{top: 912, bottom: 13079, height: 12167, width: 1536}` |
| 默认滚动下是否有任何部分进入视口 | **`rect.top < innerHeight` = `false`（零可见）** |
| `aside.children.length` | `8` |
| `document.styleSheets.length` | `2` |
| 遍历全部 `cssRules` 匹配 `/data-moekoe|moekoe/i` | **`[]`（插件没有注入任何样式）** |
| `aside.querySelectorAll('button, input, select, [role=button]').length` | **`999`** |

可交互元素样例（原始值，均为浏览器原生控件外观）：

```
BUTTON type=submit  "* > 列表 1 (491)"  box{x:0,y:951,w:108,h:24}  fontSize 13.3333px  bg rgb(240,240,240)
BUTTON              "从上次歌曲播放"     x:108  w:109  h:24
BUTTON              "清空"              x:217  w:42   h:24
BUTTON              "列表 2 (0)"        y:976  w:73   h:24
BUTTON              "从上次歌曲播放"     y:976  x:73   w:109  h:24
BUTTON              "清空"              y:976  x:181  w:42   h:24
BUTTON              "列表 3 (0)"        y:1000 ...
```

滚动行为：`window.scrollTo(0, 1000)` → `scrollY = 1000`，`aside.getBoundingClientRect().y = -88`；`window.scrollTo(0, 912)` 后面板才进入视口（截图 07）。首启同一状态为 `rect {x:0, y:912, w:1536, h:12206}`、`bodyScrollHeight 13118`。

### 7.2 一句话结论

**面板在真实客户端里"存在但不可用"**：它被追加到 `body` 末尾、`position: static`、无背景无边框无内边距，作为第 8 个块级子元素排在原生内容之后（`top = 912` 正好等于视口高度，默认滚动下**一个像素都看不到**）；把整页向下滚 912px 才能看到一块 999 个浏览器原生控件的裸区域，同时它把文档高度从 912px 撑到 13079px，把原生页面拉出 14 倍高度。而 `document.styleSheets` 里**没有任何一条 `moekoe` 相关规则**，说明产品的面板样式表在真实客户端里根本没有注入成功（或从未提供）。

### 7.3 截图

| 截图 | 拍到什么 |
| --- | --- |
| `C:\Users\USER\.codex\scratch\moekoe-7c-shots\06-panel-invisible-default-scroll.png` | 默认滚动位置下的完整界面：**看不到任何面板**，但此时 `aside` 已在 DOM 中 |
| `C:\Users\USER\.codex\scratch\moekoe-7c-shots\07-panel-at-page-bottom.png` | 滚到页面底部才露出的面板：一列裸按钮（`列表 1 (491)`、`从上次歌曲播放`、`清空`…），无任何样式 |
| `C:\Users\USER\.codex\scratch\moekoe-7c-shots\08-panel-unstyled-zoom.png` | 同一区域放大（clip `x0 y903 520x300`，scale 3 → 1950x1125），清楚显示原生 `button` 的灰底与默认字号 |

![默认滚动下看不到面板](C:\Users\USER\.codex\scratch\moekoe-7c-shots\06-panel-invisible-default-scroll.png)

![滚到页面底部才见到的无样式面板](C:\Users\USER\.codex\scratch\moekoe-7c-shots\07-panel-at-page-bottom.png)

![面板裸控件特写](C:\Users\USER\.codex\scratch\moekoe-7c-shots\08-panel-unstyled-zoom.png)

### 7.4 归属判断（不属于本票安装问题）

- 加载与注入都成功（第 4、5 节），`data-ready` 数据完整 → **不是安装问题**。
- `styleSheets` 中零命中 → **是样式注入/样式表本身的问题**，属于产品缺陷（`lists-bundle.js` / `isolated.js` 的样式装配），按红线 7 我**没有修**，只记录。
- 本票不因此判「通过」：**「界面正确」属验收第 1 条**（不是第 3 条），该条的界面部分按第 11 节标为**部分通过**；验收第 3 条（禁用/卸载后恢复原生界面与队列）与本节的界面问题无关，其状态单独见第 11 节。

---

## 8. 卸载与恢复

### 8.1 卸载路径（走宿主公开能力）

用的是管理器 UI 背后的同一个 IPC，不是绕开它：

```js
await window.electronAPI.uninstallExtension('doiejbiaefndbbonfdbfgiefgalocnhk', 'moekoe-multi-playlist')
// → {success: true, removedFromSession: true, removedFiles: true,
//    path: "C:\\Users\\USER\\AppData\\Roaming\\moekoemusic\\extensions\\moekoe-multi-playlist"}
```

【源码】`extensionManager.js` 该函数做两件事：`session.defaultSession.extensions.removeExtension(extensionId)` 与 `fs.rmSync(path.join(EXTENSIONS_DIR, path.basename(extensionDir.trim())), {recursive:true, force:true})`。

宿主日志原文：

```
[2026-11-16 02:59:31.767] [info]  卸载插件会话: doiejbiaefndbbonfdbfgiefgalocnhk
[2026-11-16 02:59:31.773] [info]  删除插件目录: C:\Users\USER\AppData\Roaming\moekoemusic\extensions\moekoe-multi-playlist
```

调用后立即复查：扩展列表由 2 条变 1 条（仅第三方），目录已不存在。

**操作安全提示（给后续票次）**：`uninstallExtension(id, '')` 时 `path.basename('')` 得到空串，目标会退化成 `EXTENSIONS_DIR` 本身，**会连带删除第三方插件目录**。本次显式传了目录名 `moekoe-multi-playlist`，第三方目录因此完好（见 8.5）。这条属于宿主实现的坑，不是本插件的 bug，建议报给宿主。

### 8.2 卸载后刷新

- 卸载瞬间面板**仍在 DOM**（该文档的内容脚本早已注入，卸载不会回滚既有文档）—— 这是预期行为，不是残留缺陷。
- `Page.reload` 后：

```
asideCount          = 0
dataMoekoeAttrs     = 0
pageGlobals         = []            （__moekoeCapabilityBridge / __moekoeWritablePanelInjected / __moekoeLists 全为 false）
document 内 aside   = 0
bodyScrollHeight    = 912 = innerHeight 912   （撑高的 13079px 消失）
```

截图：`C:\Users\USER\.codex\scratch\moekoe-7c-shots\09-after-uninstall-native.png` —— 原生界面完全恢复，无面板、无额外高度。

**探针说明（如实记录）**：我曾写过一个"发一条插件消息看有没有人应答"的残留探针，结果它自己 postMessage 自己收到，属自触发，**该子探针判定无效**，已弃用；残留判定改由上面四项（节点数、属性数、页面全局、文档高度）成立。

### 8.3 卸载后重启

重启（`03:05:46` 启动）后：

- 宿主日志：`03:05:46.463 成功加载插件: MoeKoe Music 累计听歌时长插件 (donpolckidgcgofhpjbponocihjbiioa)` —— **只有第三方，没有「多播放列表」**。
- DOM：`asideCount = 0`，无面板。
- 截图：`C:\Users\USER\.codex\scratch\moekoe-7c-shots\10-after-uninstall-restart.png` —— 原生首页（首页/发现/音乐库 + 推荐 + 每日推荐 + 底部播放条），**原生界面回来了，第三方插件还在，本插件不在**。

**时间顺序必须写明，避免误读**：`10-after-uninstall-restart.png` 拍摄于 `03:05:57` 左右的重启窗口；此时磁盘上插件目录**尚不存在**（我是在 `03:08:09` 才把 5 个文件复制回去的）。因此这张图不能读成"卸载后插件自己又回来了"，它是"目录也不在、session 里也没加载"的干净状态。

### 8.4 重要操作结论：复制文件回目录 + 刷新页面 ≠ 重新加载

重装时我先只做了「把 5 个文件复制回 `extensions\moekoe-multi-playlist\`」+ `Page.reload`，结果：

```
asideCount = 0 ，dataMoekoeAttrs = 0 ，pageGlobals = []
```

**面板没有回来。** 原因：`uninstallExtension` 已把扩展从 session 移除，磁盘上有文件不等于扩展被加载；页面刷新只重建文档，不会重新扫描扩展目录。

随后调 `window.electronAPI.reloadExtensions()` → `{success:true, message:"插件重新加载成功"}`，宿主日志出现 `03:10:47.724 成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`，再 `Page.reload` → 面板恢复。

**给用户的安装/修复说明要点（应写进 README 的对应段落）**：

1. 解压/复制文件到扩展目录后，必须**重启客户端**（或先在管理器点「刷新插件」再刷新页面），仅刷新页面无效。
2. 卸载后在管理器里重新安装，同样需要「刷新插件」或重启，不会自动生效。
3. 卸载不会删除列表数据（见 9.2），但**重装后不会重复导入**，列表 1 仍是原来的 491 首。

### 8.5 原生队列是否被回滚或清空（验收第 3 条核心）

| 观测点 | 队列长度 | 唯一 hash 数 | 首条 | 末条 |
| --- | --- | --- | --- | --- |
| 基线（未装插件） | 491 | 491 | `CF652DD52EF0AC8B4449CB39FF04A7DD 伤心太平洋` | `27B4DE1C10B514711F4913ED2E5F85DB 彩虹天堂` |
| 卸载 + 刷新后 | 491 | 491 | 同上 | 同上 |
| 卸载 + 重启后 | 491 | 491 | 同上 | 同上 |

**未回滚、未清空、未重排。** 本票全程没有对队列做任何写操作（不新增、不删除、不清空、不重排）。

第三方插件（`MoeKoe-Music-Total-Play-Time-…`）在装/卸前后：

| 观测点 | 文件 6 个字节/SHA-256 | 扩展列表条目 | 宿主日志加载行 | localStorage 键 `BB-Ji` |
| --- | --- | --- | --- | --- |
| 装前基线 | 见 3.2 表 | 存在，`enabled:true` | `02:05:54.955 成功加载插件: …累计听歌时长插件…` | 137 字符（见 3.2） |
| 装后 | 逐条相同 | 存在，`enabled:true` | `02:18:19.050 成功加载插件: …` | 逐字符未变 |
| 卸载后 | 逐条相同 | 存在，`enabled:true` | `03:05:46.463 成功加载插件: …` | 逐字符未变 |
| 重装后 | 逐条相同 | 存在，`enabled:true` | `03:10:47.725 成功加载插件: …` | 逐字符未变 |

**没有误伤。** 说明：该第三方插件自带路由守卫（`content.js:198-200`：`if (!location.hash.includes('/library') && !location.pathname.includes('/library')) return;`），启动落在 `#/` 首页时它的可见 UI 本来就不出现；因此本票对它的"正常"判定以「宿主日志加载成功 + 管理器条目存在且 enabled + 文件字节与哈希不变 + 它自己的 localStorage 数据逐字符不变」为准，**不依赖它的 DOM 可见性**（那受它自己的路由限制，与我的操作无关）。

---

## 9. 重装与数据留存

### 9.1 重装后的 `data-ready`

```
{"accountId":"[REDACTED_ACCOUNT_ID]","instance":"5e2c7353-32d5-441d-b2a5-7edf0fe870e2","lists":[{"index":0,"name":"列表 1","count":491,"record":"671F9C8FC9D654891EABC63C68E80695"},{"index":1,"name":"列表 2","count":0,"record":null},{"index":2,"name":"列表 3","count":0,"record":null},{"index":3,"name":"列表 4","count":0,"record":null},{"index":4,"name":"列表 5","count":0,"record":null}],"imported":null}
```

三条关键事实同时成立：

1. `imported = null` → **跨卸载没有重复导入**（不会变成 982 首）。
2. `lists[0].count = 491` → **数据跨卸载留存**。
3. `lists[0].record = "671F9C8FC9D654891EABC63C68E80695"` → **上次播放记录也留存**。
4. 面板提示文字在重装后不再出现「已把当前队列导入列表 1：491 首」（因为这次没有发生导入）。

管理器恢复两条（本插件 + 第三方），`enabled` 均为 `true`。

### 9.2 数据存在哪里（给用户的说明）

`C:\Users\USER\AppData\Roaming\moekoemusic\Local Extension Settings\doiejbiaefndbbonfdbfgiefgalocnhk\`（`000003.log` 在卸载后仍在，**248283 B 是卸载后那一刻的快照值**；现场后续写入后该文件已增长到 248321 B）。`uninstallExtension` 只删扩展目录，不动这里，所以：

- **卸载/重装不丢列表数据**；
- **手动删掉 `Local Extension Settings\doiejbiaefndbbonfdbfgiefgalocnhk\` 就会丢全部五个列表**；
- 运行时该文件被 Chromium 独占（我当时算哈希失败，报错 `The process cannot access the file '…\000003.log' because it is being used by another process`），要备份必须先退出客户端。

---

## 10. 与插件无关的宿主现象（单列，不作为插件证据）

1. **启动弹「音频加载失败」模态**。基线（**未安装本插件**）时同样出现（截图 `00-baseline-native.png`），安装后表现一致；页面按钮 `button.btn` 文案「确定」，用 CDP 点掉后界面正常。
   - 用户确认（2026-11-16 03:13）：这是长期既有现象，每次启动都会遇到，**点「确定」即可，对播放没有影响，音频输出正常**。
   - 因此判定：**与本插件无关**，也不是 7d 的阻塞项。
   - 我在某个时刻观察到的现象，仅作记录、不作推断：`document.querySelectorAll('audio,video').length = 0`、`window` 上未发现 `AudioContext` 实例、`localStorage.player_progress` 在连续 3 秒内冻结在 `0.976735`、`navigator.mediaSession.playbackState = "none"`。这只说明"在那几帧里没有活动的媒体元素"，**不能据此说宿主放不出声**（用户已确认音频正常）。
2. 前端自身的既有报错（与插件无关，7a/7b 已记录过同类）：CSP 拦内联脚本 `Executing inline script violates … 'script-src 'self''`、`TypeError: Cannot read properties of undefined (reading 'sort')`、`[SongQueue] 获取歌曲详情失败，回退到原始哈希请求: TypeError: object is not iterable`、`MediaImage src can only be of http/https/data/blob scheme: file:///…/logo.png`。本次没有把它们当作插件失败证据。
3. 宿主自己的播放指针在两次启动之间从 `{"id":121,"hash":"4930D704AF93072CD701301459BB88A7"}`（progress 14.747592）变为 `{"id":492,"hash":"671F9C8FC9D654891EABC63C68E80695"}`（生如夏花，progress 0.976735），**队列本身 491 首未变**。这是宿主行为，我未触发播放。
4. 宿主在 `before-quit` 时会给每个扩展打 `卸载插件: <name>`（【源码】`main.js:114-131` 调 `cleanupExtensions()`），**这是退出清理，不等于执行了卸载**。本次全部日志里，真正的卸载只有 `02:59:31` 那一对（带 `卸载插件会话:` 与 `删除插件目录:`）。

---

## 11. 七条验收逐条状态

| # | 验收要求 | 状态 | 证据 / 缺什么 |
| --- | --- | --- | --- |
| 1 | 真实注入并出现面板；证据含页面 URL 协议、真实账号 ID（可脱敏保格式）、五列表清单 | **部分通过** | 协议 `file:` / `file://`（5.1）；账号 `[REDACTED_ACCOUNT_ID]`（`[REDACTED_ACCOUNT_ID]`，5.1、5.3）；五列表 5.3/5.4；面板节点 `aside[data-moekoe-writable]` 存在（5.2）。**缺**：面板"出现"在人眼可见意义上不成立 —— 默认视口零可见、无样式（第 7 节），因此界面部分判不通过 |
| 2 | 管理器显示「多播放列表」、`1.0.0`、中文描述 | **通过** | 5.7 的 `getExtensions()` 字段与管理器 UI 文本 + 截图 `05-manager-plugins-tab.png` |
| 3 | 禁用/卸载后刷新或重启，原生界面完全恢复、原生队列保留、无残留面板/菜单/监听 | **通过（卸载路径）** | 8.2 刷新后四项清零、文档高度回落；8.3 重启后无加载行；8.5 队列 491 未变；8.5 第三方未误伤。**未覆盖**：管理器"禁用"（而非卸载）这条路径本次没走 —— 本插件 `permissions:["storage"]`，禁用不丢数据的前置结论来自 7b，本次未实测禁用态 |
| 4 | 第三方插件在装/卸前后均正常、未被误伤 | **通过** | 8.5 对比表：文件 6 项字节与 SHA-256 不变、管理器 `enabled:true`、每次启动都有其加载日志、其 localStorage 数据逐字符不变。**说明**：其可见 UI 受自身路由守卫限制，本票不以 DOM 可见性作为判据 |
| 5 | Worker 挂起→唤醒后面板仍可用，有可观察证据 | **通过** | 第 6 节：两轮、`service_worker` target 消失/重现、实例令牌两次变化、唤醒后 491 首仍在、面板可操作 |
| 6 | 失败/未完成项如实记录，不改写成通过 | **通过（本文自身）** | 第 7 节界面不可用、第 11 条表中两处「部分通过」与三处「未覆盖」、10 节宿主异常单列 |
| 7 | 备份与回滚步骤写进文档（含具体恢复命令） | **通过** | 第 3 节：备份路径、文件清单与字节数、`config.json` 哈希、四条可照抄的 `Copy-Item` 命令、以及"只撤本插件"的最短路径与"别删 Local Extension Settings"的警告 |

**另外三条票面要求的操作纪律**：资产均在仓库外（`C:\Users\USER\.codex\scratch\`）；未修改 `E:\酷狗音乐概念版\` 下任何文件、未改宿主源码、未动 `app.asar`；未播放任何歌曲、未写入任何用户音乐数据。

---

## 12. 已知限制与未做的事

1. **界面不可用未修复**（红线 7：本票不改产品代码）。样式表零注入是产品缺陷，需要单独一张票；本票只给出了可复现的观测方法（第 7 节的 `probe-panel-layout`）与全部数字。
2. **没有测「客户端运行中经管理器安装」这条路径**。本次是"先落盘再启动"。管理器安装后同样需要刷新插件/重启，但从 UI 走完整安装流程未取证。
3. **禁用（disable）路径未实测**，只做了卸载。禁用后刷新是否同样不注入、数据是否保留，结论来自 7b 的隔离环境。
4. **Worker 回收的触发条件未量化**：本次在 90 s 空闲后 Worker 仍处于回收态（target 不在），与隔离环境记录的"45 s 后销毁"不冲突（一个是"多久后销毁"，一个是"唤醒前一直不在"），但没有做出精确的空闲阈值曲线。
5. **队列 491 首只在这一次账号态下验证**；不同账号、不同队列规模（尤其超过千首）未覆盖。
6. **仅本机、单实例、单账号**。`device.dev=S09LMKL5WJ` 这一台机器。
7. **`--remote-debugging-port` 是我为了取证加的启动参数**，属观测手段；正常使用不需要，也不改变安装方式。加参数与不加参数的启动行为未见差异（本次所有启动都带该参数）。
8. **CDP 只能看到主世界与页面 DOM**，看不到 Chromium 扩展进程内部；"扩展已加载"要靠宿主日志，"已注入"靠 DOM，"Worker 存活"靠 target 列表 + 令牌，三者互补而非等价。

---

## 13. 移交说明

- **本票改动**：仅本文档；产品代码、宿主文件、第三方插件均未改。
- **客户端当前状态**：`MoeKoe Music` 进程数 **0**；插件已重装并在位（`extensions\moekoe-multi-playlist\`，5 文件字节与 7b 一致），下次启动即会加载；五个列表数据完好（列表 1 = 491 首，`record` 保留）。
- **给 #11（7d）的输入**：
  - 安装/注入/卸载/Worker 四条链路可直接复用，7d 不必重复验证；
  - **7d 若需要人手点面板，会立刻撞上第 7 节的界面问题**（面板在视口外、无样式、999 个裸按钮），建议 7d 起手先决定：是用 CDP 直接操作 `aside` 内的元素，还是先修样式。就目前状态，"让用户在界面上点"不可行。
  - 播放本身没有宿主障碍：用户已确认音频输出正常，「音频加载失败」模态点确定即可。
- **给父代理的上报建议**：管理器 `author` 为空 → 显示「作者 未知」，若产品希望在管理器里显示作者，需要在 manifest 里补字段（本票未改）。

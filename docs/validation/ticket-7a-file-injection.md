# 票 #7a 验证记录：让插件注入真实 `file://` 主窗口

> **这是隔离证据，不是真实客户端已验证。**
> 全部结论来自复制运行时（`C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe`）里的夹具页面
> 与装进临时 profile 的扩展副本。真机安装与真机播放**没有做**，移交 7c（真实安装/路径与版本）与 7d（真实播放）。
> 全程只读抽取 `E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar`，没有启动真实客户端、没有操作真实账号、
> 没有改动安装目录任何文件。

- 分支：`implement/ticket-7`，基线 `integration/multi-playlist` @ `245af32`
- 实现提交：`72adc64`（注入适配 + 新场景）、`8cdad8c`（targetOrigin 实测与反证）
- 宿主前端：MoeKoe Music 1.7.2，`assets/index-8oha73DT.js`，853914 B，
  指纹 `5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee`
- 夹具运行时 Electron `42.11.18`

## 结论分级

| 标记 | 含义 |
| --- | --- |
| 源码确认 | 在抽取出的 1.7.2 产物里按行号读到实现（第 1 节），没有推断 |
| 隔离测试通过 | 复制运行时 + 生产前端 + 真实插件源码，在 `<profile>` 夹具里跑通，有 dump 为证（第 5、6 节） |
| 待真机 | 授权范围内拿不到证据，移交 7c/7d（第 8 节） |

## 1. 命门：真实用户的主窗口是 `file://`

源码确认（只读抽取 `app.asar`）：

- `electron/appServices.js:105-111`：主窗口按 `networkMode` 四分支
  - `isDev` → `mainWindow.loadURL('http://localhost:8080')`
  - `devnet` → `mainWindow.loadURL('http://localhost:8080')`
  - `testnet` → `mainWindow.loadURL('https://app.testnet.music.moekoe.cn')`
  - **其余（含用户实际使用的 `mainnet`）→ `mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))`**
- 用户 `config.json` 的 `settings.networkMode` 默认 `mainnet`，所以真实主窗口 URL 是
  `file:///E:/酷狗音乐概念版/MoeKoe Music/resources/app.asar/dist/index.html`（`__dirname` 为
  `.../resources/app.asar/electron`）。
- `electron/appServices.js:79-89` webPreferences：`contextIsolation: true`、`nodeIntegration: false`、
  `sandbox: false`、**`webSecurity: false`**（源码注释写着「禁用 CORS、同源策略」）、
  `allowRunningInsecureContent: true`、`preload: .../preload.cjs`。
- `electron/extensions/extensionManager.js:49-51`（以及 `:107-108`）：
  `session.defaultSession.extensions.loadExtension(extensionPath, { allowFileAccess: true })`。
  即 file 页能不能注入，插件侧只差匹配模式与守卫两件事；宿主侧已经放行。

改前，插件四道门只放行 `http://127.0.0.1`，装进真实客户端**根本不会注入**。

## 2. 四道门的改前/改后

| 位置 | 改前 | 改后 |
| --- | --- | --- |
| `prototypes/version-adapter/mv3-writable/manifest.json:11-12`（两条 `content_scripts`） | `"matches": ["http://127.0.0.1/*"]` | `"matches": ["http://127.0.0.1/*", "file:///*/resources/app.asar/dist/index.html*"]` |
| `mv3-writable/isolated.js:14-15`（ISOLATED 守卫） | `if (location.hostname !== '127.0.0.1') return;` | `const fileMainWindow = location.protocol === 'file:' && /\/resources\/app\.asar\/dist\/index\.html$/.test(location.pathname);` + `if (location.hostname !== '127.0.0.1' && !fileMainWindow) return;` |
| `mv3-writable/capability-bridge.txt:5-7`（MAIN 守卫） | `if (location.hostname !== '127.0.0.1' \|\| !window.__prototypeSandbox?.synthetic \|\| window.__moekoeCapabilityBridge) return;` | `const fileMainWindow = location.protocol === 'file:' && /\/resources\/app\.asar\/dist\/index\.html$/.test(location.pathname);` + `if ((location.hostname !== '127.0.0.1' && !fileMainWindow) \|\| window.__moekoeCapabilityBridge) return;` |
| bundle 层（`adapter.mjs` / `list-store.mjs` / `isolated-lists.mjs` / `menu-lists.mjs`） | `127.0.0.1` 与 `hostname` 各 0 命中 | **无需改**；因 `capability-bridge.txt` 变更必须重建 `capability-main.js`（第 7 节） |

票面要求「`__prototypeSandbox` / `synthetic` 必须从产品守卫里彻底消失」已达成：装进 profile 的那份
`capability-main.js`、`isolated.js`、`worker.js` 里两者各自 **0 命中**（断言
`mv3-session.test.mjs` 里 `guards` 循环，dumping 见第 6 节 `installed.guards`）。

守卫写法为什么不用「路径包含 `app.asar`」而用正则锚定行尾：`location.pathname` 在 file 页带盘符与前导 `/`
（实测 `/C:/Users/.../resources/app.asar/dist/index.html`），锚定 `\/resources\/app\.asar\/dist\/index\.html$`
既能匹配夹具形状，也能匹配真机 `file:///E:/.../resources/app.asar/dist/index.html`。

## 3. `file://` 的特例：票面预期 vs 实测

票面（依据历史上 `test/file-diagnostic-variant.mjs` 的 5 处运行时改写）给了四条特例。实测有两条**与票面不一致**，
以实测为准，并把差异如实记下来。测量手段是夹具页面里的探针（`test/mv3-electron.cjs` 的 `lists-file-host` 分支），
原始值见第 6 节。

| # | 票面说法 | 实测（Electron 42.11.18，`webSecurity: false`，携带 `?playback=1&tone=long`） | 处理 |
| --- | --- | --- | --- |
| 1 | `location.origin` 是字符串 `'null'` | **`'file://'`**（`documentOrigin` 同值；页面脚本 URL 的 `new URL(src).origin` 也是 `'file://'`） | `adapter.mjs:30` 两侧同串，**不会误拒，未改** |
| 2 | 收到的 `event.origin` 是 `'null'` | **`'null'`** ✔ 与票面一致 | 接收侧 `trustedSource` 额外接受 `'null'`（仅 file 页） |
| 3 | targetOrigin 传 `'null'` 会丢消息，必须改成 `'*'` | **`'file://'` 作为 targetOrigin 能送达**；反过来 `'http://127.0.0.1:1'` 收不到 | **保留 `location.origin`**，并留反证断言 |
| 4 | XHR 读 file 时 `status` 是 0 | **`status === 200`、`statusText 'OK'`、853914 B** | 保留 `|| req.status === 0` 作为防御性兼容（本环境观察不到） |
| 5 | 匹配模式写成 `file:///*` 或 `file:///*/.../index.html` | **票面没提到的一点：带查询串的 URL 不匹配写死 `.html` 的模式** | 产品模式末尾加 `*`（见 3.2） |

### 3.1 targetOrigin 的取舍（这条最容易「看起来改了、实际不通」）

`isolated.js:61` 与 `capability-bridge.txt:185` 都还是 `window.postMessage({...}, location.origin)`。
不改成 `'*'` 的依据是两组实测：

- 正向：`{ "target": "file://", "outcome": "delivered", "eventOrigin": "null", "error": null }`
  —— 没有 `SyntaxError`，消息确实送到。
- 反证：`{ "target": "http://127.0.0.1:1", "outcome": "dropped" }`
  —— 同一个探针换成不匹配的来源就收不到，说明 targetOrigin 过滤在这个窗口里**确实生效**，
  `'file://'` 是真匹配，不是过滤失效导致的假通过。
- 端到端：`lists-file-host` 场景里 `isolated.js` 用 `location.origin` 发出的请求全部拿到答复
  （`snapshot`/`context`/`append`/`play`/`pause` 五个 `ok: true`，`ready`/`view`/`probe` 也由答复填出来），
  桥用同样的 targetOrigin 回的答复也被隔离脚本收到。

为什么 `'file://'` 当 targetOrigin 能送达、而收到的是 `'null'`：发送侧与文档来源比较的是浏览器内部的
来源串（file 文档在这里序列化为 `'file://'`），接收侧拿到的 `event.origin` 是跨世界投递时**序列化之后**的值，
不透明来源被序列化成 `'null'`。两者不是同一个表示，所以必须分开处理：发送侧用 `location.origin`，
接收侧用 `trustedSource` 兼容 `'null'`。代码里两处 `postMessage` 上方各有一条注释可 grep
（`发送侧匹配的是文档自己的 origin 串`）。

### 3.2 匹配模式末尾的 `*`（新发现，票面未提）

第一次改成 `file:///*/resources/app.asar/dist/index.html`（不带 `*`）后**依然不注入**：
`capabilityBridge: false`、`panelInjected: false`。把模式临时放宽成 `file:///*` 立刻注入成功
（`capabilityBridge: true`），再收到 `file:///*/resources/app.asar/dist/index.html*` 时完整跑通。
差别只在 URL 的查询串：本场景要带 `?playback=1&tone=long` 让夹具给出音频，而 Chromium 的匹配模式
对写死 `.html` 结尾的模式不放行带查询串的 URL。也就是说：

- 无查询串的 file URL（如 `file-adapted`/`file-narrow` 等老场景）→ `.../index.html` 能匹配；
- 带查询串 → 必须 `.../index.html*`。

真机 `loadFile()` 不带查询串，两种模式都能匹配；产品取带 `*` 的那条，代价是同一个安装目录下
`index.html*` 前缀的文件也会被匹配（在 `dist/index.html` 这一层，实际只有 `index.html`）。
这条也顺带解释了为什么老场景一直没暴露该问题：它们从不带查询串。

## 4. 两条票面点名要写的结论

### 4.1 `adapter.mjs:30` 在 file 页不会误拒（源码确认 + 隔离实测）

```js
if (url.origin !== document.location.origin) throw new Error('前端脚本不在同源验证范围');
```

file 页两侧实测都是 `'file://'`（`geography.origin` 与 `geography.scriptOrigin` 同值，
`originMatchesUrl: true`），而 `verifyBuild` 在这个夹具里确实通过了（`snapshot` 有答复即证明指纹校验通过）。
**所以这一行不需要改，票面预期的 `'null'` 不会在这里出现。**

### 4.2 `worker.js:336-337` 只校验扩展 ID，file:// 下无需改（源码确认）

```js
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender || sender.id !== chrome.runtime.id) return false;
```

没有任何 URL 校验，因此 file 页的来源不会挡住 Worker 往返。装进 profile 的那份 `worker.js` 里
`sender.url` **0 命中**（断言 `installed.guards['worker.js'].senderUrl === 0`），
Worker 往返本身在场景里通过（`probe.ok === true`、`probe.instance` 与 `ready.instance` 相同）。

## 5. 新场景 `lists-file-host`

`test/mv3-session.test.mjs` 末尾注册，`test/mv3-electron.cjs` 里是一段**前置**分支（放在
`startsWith('writable-') || startsWith('lists-')` 之前），因为那段通用分支会
`import('/adapter.mjs')`——绝对路径导入在 file 页不成立。

夹具：`createFileFixture(..., productionShape = true, playback = true)`，dist 从真实 1.7.2 asar 只读解出，
落在 `<profile>/renderer/target/resources/app.asar/dist/`（与安装同形）；`index.html` 注入
`media-src 'self'` 的 CSP 与 `sandbox.js`；额外写一个静音 `fixture-tone.wav`（44+samples 的 RIFF，
与 `serve.mjs:33-44` 同一份字节）。`sandbox.js` 的 tone 地址在 file 页改用相对路径 `./fixture-tone.wav`，
否则会拼成 `null/fixture-tone.wav`。

覆盖项（每条都有断言盯住）：

1. 页面地理：`protocol === 'file:'`、`pathname` 以 `/resources/app.asar/dist/index.html` 结尾、
   `origin`/`documentOrigin`/`scriptOrigin` 都是 `'file://'`、`originMatchesUrl === true`。
2. 特例 4：直接 XHR 读模块脚本得到 `status === 200` 且字节数 `> 0`；生成物里
   `(req.status === 200 || req.status === 0)` 恰好出现 1 次（断言写法 `split(...).length === 2`）。
3. 特例 3：targetOrigin `'file://'` 送达、`'*'` 送达、`'http://127.0.0.1:1'` 丢弃。
4. 双世界：MAIN 有桥（`window.__moekoeCapabilityBridge === true`）、MAIN 没有 `chrome.runtime`
   （`pageRuntime === false`）、ISOLATED 建出的面板在 DOM 里且写出了 `dataset.ready`。
5. 面板与首次导入：`accountId === '900000001'`、五个列表、名字 `列表 1..5`、计数 `[2,0,0,0,0]`、
   `imported.count === 2`。
6. 能力层五个动作 `snapshot`/`context`/`append`/`play`/`pause` 全部 `ok: true`；`pause.playing === false`；
   `context.context === null`。
7. 不信自述：`play` 之后再发 `snapshot`，宿主自报 `current.hash === 'A'`、`playing === true`；
   `pause` 之后 `playing === false`。
8. 真实出声（不是「准备成功」）：`media-started-playing` 至少 1 次，且 `state.mediaElements[0].currentTime`
   在 450 ms 内推进（`0.006008 → 0.438635`，`duration 8`，`src` 是 file 页的 `fixture-tone.wav?track=A`）。
9. 错指纹被拒、恢复后立刻可用：`mismatch.error === 'build fingerprint mismatch'`、
   `restored.ok === true`。
10. 装进去的那份产品文件：两条 `matches` 都含 `http://127.0.0.1/*` 与
    `file:///*/resources/app.asar/dist/index.html*`；三个文件里 `__prototypeSandbox`/`synthetic` 均 0 命中。
11. `blockedRequests === 0`（没有请求被夹具的 webRequest 过滤器挡下）。

## 6. 真实 dump 片段（`MOEKOE_DUMP_RESULT=1`，不是复述期望）

```json
"geography":{"protocol":"file:","hostname":"","pathname":"/C:/Users/USER/AppData/Local/Temp/moekoe-mv3-fixture-VOKfrl/renderer/target/resources/app.asar/dist/index.html","origin":"file://","documentOrigin":"file://","href":"file:///C:/.../dist/index.html?playback=1&tone=long#/","scriptSrc":"file:///C:/.../dist/assets/index-8oha73DT.js","scriptOrigin":"file://","originMatchesUrl":true}
"sourceRead":{"status":200,"statusText":"OK","byteLength":853914}
"pageOriginProbe":{"target":"file://","outcome":"delivered","eventOrigin":"null","error":null}
"wildcardProbe":{"target":"*","outcome":"delivered","eventOrigin":"null","error":null}
"mismatchProbe":{"target":"http://127.0.0.1:1","outcome":"dropped","eventOrigin":null,"error":null}
"worlds":{"capabilityBridge":true,"pageRuntime":false,"panelInjected":true,"panelReady":true,"fixtureSandbox":true}
"ready":{"accountId":"900000001","instance":"59b191fb-...","lists":[{"index":0,"name":"列表 1","count":2,"record":null},{"index":1,"name":"列表 2","count":0,"record":null},...5 条],"imported":{"count":2,"skipped":0}}
"capability":{"snapshot":{"ok":true,"accountId":"900000001","queue":[{"source":"online","id":"A","hash":"A","name":"A"},{"source":"online","id":"D","hash":"D","name":"D"}],"current":null,"playing":false},"context":{"ok":true,"context":null},"append":{"ok":true,...,"current":{"source":"online","id":"C","hash":"C","name":"C"},"playing":true},"play":{"ok":true,...,"current":{"source":"online","id":"A","hash":"A","name":"A"},"playing":true},"afterPlay":{"ok":true,...,"current":{"hash":"A"},"playing":true},"pause":{"ok":true,"playing":false},"afterPause":{"ok":true,...,"playing":false}}
"fingerprint":{"mismatch":{"ok":false,"error":"build fingerprint mismatch"},"restored":{"ok":true,...,"playing":false}}
"time":{"afterPlay":[{"currentTime":0.006008,"duration":8,"paused":false,"src":"file:///C:/.../dist/fixture-tone.wav?track=A&tone=long"}],"later":[{"currentTime":0.438635,"duration":8,"paused":false,"src":"file:///C:/.../dist/fixture-tone.wav?track=A&tone=long"}],"mediaStarted":2}
"probe":{"ok":true,"instance":"59b191fb-...","answered":6}
"installed":{"matches":[["http://127.0.0.1/*","file:///*/resources/app.asar/dist/index.html*"],["http://127.0.0.1/*","file:///*/resources/app.asar/dist/index.html*"]],"guards":{"capability-main.js":{"sandbox":0,"synthetic":0,"senderUrl":0,"hostnameGuard":1},"isolated.js":{"sandbox":0,"synthetic":0,"senderUrl":0,"hostnameGuard":1},"worker.js":{"sandbox":0,"synthetic":0,"senderUrl":0,...}}}
"blockedRequests":0
"runtime":{"electron":"42.11.18","loadedName":"MoeKoe writable bridge prototype"}
```

页面自己的日志（同一份 dump 的 `consoleLog`）显示宿主真的走完了播放链路：

```
[PlayerControl] 外部调用addSongToQueue: A
[SongQueue] 获取到音乐URL: ./fixture-tone.wav?track=A&tone=long
[PlayerControl] 设置音频源: ./fixture-tone.wav?track=A&tone=long
[AudioController] play事件: playing=true
[PlayerControl] 成功开始播放歌曲
[AudioController] pause事件: playing=false
```

## 7. 生成物同步（`git hash-object`，LF blob）

工作树是 CRLF（`core.autocrlf=true`），磁盘 SHA-256 永远对不上，所以一律用 `git hash-object`。

| 文件 | 改前（`245af32`） | 改后 / 重跑后 | 说明 |
| --- | --- | --- | --- |
| `mv3-writable/capability-main.js` | `55f7c7bbf8f82a0de0ef6614feb70f8d65ad9001` | `3a94db0b1c217c82393fc59ea50256c07e061c4f` | 由 `node mv3-writable/build-main.mjs` 重建（源：`adapter.mjs` + `capability-bridge.txt`）；重跑两次同值，**可复现** |
| `mv3-writable/lists-bundle.js` | `1ced16d213bfef9446f91b3089aba90546e50e10` | 同值 | 四个源文件未改，重跑 `build-isolated.mjs` 无差异 |
| `mv3-writable/worker.js` | `77ccfb55dd3a892cb29d49ae14aa53cb7922b639` | 同值 | `list-store.mjs` 与 `worker-bridge.txt` 未改，`build-worker.mjs` 无差异 |

对应源文件在 `HEAD` 的 blob：`adapter.mjs` `96e39392f2543ace6becba694fb6679affba370f`、
`list-store.mjs` `f7bb839e3cdffe10bc5910c2d82b98dbe67d0f97`、
`isolated-lists.mjs` `9b3ae47cb65d06b313b48d6e992c8c1df71fc2ba`、
`menu-lists.mjs` `ce329d437c809c7d3aab161ccac7c728bb2f9712`、
`worker-bridge.txt` `7ae338c8cc99d8ecc4b8102f477d6128db5b01fe`、
`capability-bridge.txt`（改后）`f65e93a9529e7d60c3996da6b527af311a0c25ac`。

判定：改完产品源码后重跑三个构建脚本，`git status` 无新增改动、三份 blob 与提交内一致 → **生成物已同步**。

## 8. 测试数字（`cd prototypes\version-adapter; npm run test:all`）

13 个显式文件、`--test-concurrency=1`，跑前确认 `MoeKoe Music`/`electron` 进程为空：

```
ℹ tests 217
ℹ pass 204
ℹ fail 0
ℹ cancelled 0
ℹ skipped 13
ℹ todo 0
```

- 13 个 skip 全部来自既有的 `retiredPending`（`test/mv3-session.test.mjs:882`，
  「用户已取消插件待播，保留历史证据但停止实验」），不是本票新增。
- 本票新增 1 项：`the writable extension injects into the production-shaped file:// main window and
  round-trips the capability layer and the worker`。
- 毫秒数每轮抖动，不作比对依据。

## 9. 已知限制与未做到的部分

1. **真实客户端没验证。** 没安装、没启动、没登录。真机 `file:///E:/酷狗音乐概念版/MoeKoe Music/resources/app.asar/dist/index.html`
   这个 URL 形状是**源码推断**（`__dirname` 为 `.../resources/app.asar/electron`，`../dist/index.html`），
   没有在真机上打印过。→ 7c。
2. **真实播放没验证。** 夹具用合成 `kugouapi` 与静音 wav 证明「能力层 play 真的让宿主开始播放」，
   不等于真实歌曲、真实账号、真实网络下能出声。→ 7d。
3. **`webSecurity: false` 的依赖。** 夹具与真机都设为 `false`（真机值见 `electron/appServices.js:79-89` 源码）。
   如果将来宿主收紧成 `true`，file 页 XHR 的 `status` 才会变成 0 —— 产品里已经兼容（`|| req.status === 0`），
   但本环境**观察不到**这条分支，只能核对生成物里有它。
4. **Electron 版本差异未覆盖。** 夹具 `42.11.18`；用户实际客户端版本须由 7c 核对。origin / targetOrigin /
   XHR status 这三条实测值都是这个版本的实测，换版本需要重测（探针还在，重跑即得）。
5. **dev/devnet 未覆盖。** `http://localhost:8080` 仍不匹配，本票范围内不需要（7a 只处理 mainnet 的 file 页）。
6. **匹配模式带 `*` 的表面略宽。** `file:///*/resources/app.asar/dist/index.html*` 在同一 `dist` 目录下
   比写死 `.html` 多放了 `index.html*` 前缀的文件；这是查询串限制换来的必须让步，已在 3.2 说明。
7. **`test/file-diagnostic-variant.mjs` 没有删。** 它现在只服务 `mv3-diagnostic` 扩展的老场景
   （`file-adapted`/`file-narrow`/`file-reload`/`file-clear`/`asar-*`），对 `mv3-writable` 产品路径已无用；
   它的 `replaceOnce` 一旦在源文件里找不到目标串就抛 `Unexpected diagnostic source`（`worker.js` 的
   `sender.url` 改写就属于这类脆弱点，只是当前只作用于 `mv3-diagnostic/worker.js`，那里该串还在）。
   已在该文件顶部加历史工具标注（写明只服务 `mv3-diagnostic` 老场景、`mv3-writable` 已自身 file 可用、
   `replaceOnce` 的 `Unexpected diagnostic source` 脆弱点），让代码与本节对得上。
   清理它属于后续票的范围，本票不动，以免削弱历史证据。
8. **没有新增任何产品功能。** 本票只做注入适配：面板、五列表、能力层、Worker 都是既有实现，
   新场景把它们搬到 file 页上跑一遍。

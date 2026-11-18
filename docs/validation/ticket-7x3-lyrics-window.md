# #35（7x3）歌词窗口被注入：隔离证据

这一份是**隔离证据，不是真实客户端已验证**。全程没有启动真实客户端、没有碰真实账号与队列，
安装目录 `E:\酷狗音乐概念版\` 只做过只读的 asar 抽取。真机复验属于后续 7c/7d。

## 1. 症状

用户在真机点宿主自带的「歌词」按钮后，右下角多出一个面板，必须在关掉歌词时才消失；
那个面板上写着「列表读取失败：与页面通信超时，请刷新页面后重试」。

## 2. 根因（源码确认）

`electron/appServices.js:239-240`：

```js
lyricsWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: 'lyrics' });
```

歌词是**第二个 BrowserWindow**，加载的是**同一个** `dist/index.html`，URL 形如
`file:///…/resources/app.asar/dist/index.html#lyrics`。

#8（7a）为了让主窗口带查询串时也能注入，把 matches 写成
`file:///*/resources/app.asar/dist/index.html*`（见 `mv3-writable/manifest.json:12-13`）。
末尾那个 `*` 是为 `?playback=1` 这类查询串加的，它**同时也放过了 `#lyrics`**：
MV3 的 match pattern 不能按 hash 过滤，所以注入一定会发生在歌词窗口里。

而那个窗口是 `#/lyrics` 路由，`PlayerControl` 没有挂载：

- MAIN 世界：`capability-bridge.txt` 装起了消息监听与菜单定时器，但每次能力调用都要走
  `connectHost()`，它要求「恰好一个活动的 PlayerControl」，于是抛出
  `无法唯一定位活动播放器` —— 面板读到失败，就是用户看到的那句话的来源；
- ISOLATED 世界：`isolated.js` 照常建面板、挂到 `document.body`、每 1s 轮询一次
  `ui.open()`，于是在歌词窗口右下角多出一个 `<aside data-moekoe-writable>`。

## 3. 不采用的两个做法

1. **不改窄 matches**。把末尾的 `*` 去掉，`index.html?playback=1` 就不注入了（#8 实测过：
   Chromium 的 match pattern 不会拿写死 `.html` 的模式去匹配带查询串的 URL）。
   `test/lyrics-window.test.mjs` 里有一条断言把这一点钉住：
   `content_scripts[*].matches` 的 `file:` 项必须deep-equal `['file:///*/resources/app.asar/dist/index.html*']`。
2. **不拿「hash 为空」当判据**。主窗口也可能带 hash 路由或查询串，那样会在正常页面里误杀。

## 4. 判据与实现（两个世界都判）

判据是「这段 hash 的第一段路由是不是 `lyrics`」，`#lyrics` 与 `#/lyrics` 都认。

- `prototypes/version-adapter/adapter.mjs:47` `export function isLyricsWindow(location)`：
  `hash.replace(/^#\/?/, '').split(/[?/]/)[0].trim().toLowerCase() === 'lyrics'`。
- `adapter.mjs:57`：`connectHost()` 开头 `if (isLyricsWindow(document?.location)) throw new Error('歌词窗口不提供适配宿主');`
  —— 纵深防御，读宿主结构之前就拒绝（`connectHost` 是唯一碰私有 Vue/Pinia 对象的地方）。
- `prototypes/version-adapter/mv3-writable/capability-bridge.txt:9`：`if (isLyricsWindow(location)) return;`
  放在「装桥标志、装 message 监听、装菜单定时器」**之前**，所以歌词窗口里连监听都不存在。
- `prototypes/version-adapter/mv3-writable/isolated.js:23-25`：同样的判据**内联一份**并 `return`，
  位置在 `fileMainWindow` 放行之后、`PANEL_MARK` 去重与建节点之前 —— 不建节点、不进 DOM、不轮询、
  不发能力调用、不读写 `chrome.storage`。

为什么内联而不是共享 `isLyricsWindow`：两个内容脚本是两份独立的生成物，
`build-isolated.mjs` 只把 adapter 的特定切片拼进 `lists-bundle.js`（宿主形状 / `describeSong` /
会话），`isolated.js` 里也拿不到 adapter 的函数；这与既有的 origin 守卫在两侧各写一份是同一个理由。

## 5. 红 → 绿原文

### 5.1 ISOLATED（vm 夹具，`test/isolated-panel.test.mjs`）

红（提交 `7ca9621`，产品尚未改动）：

```
✖ the lyrics window gets no panel, no capability call and no storage access
  AssertionError [ERR_ASSERTION]: 歌词窗口里不许把面板挂到 body
    actual: 1,
    expected: 0,
✖ the #/lyrics form is dropped the same way as #lyrics
  actual: 1,
    expected: 0,
```

绿（现提交）：

```
✔ the lyrics window gets no panel, no capability call and no storage access
✔ the #/lyrics form is dropped the same way as #lyrics
✔ an empty hash and a query-only hash still mount the panel
```

第三条是同一条用例的反向约束：`''`、`#/?x=1`、`#/home` 三种 hash 仍然正常挂出五个列表。

### 5.2 MAIN（vm 夹具，`test/lyrics-window.test.mjs`）

红：

```
✖ the lyrics window never reaches connectHost and the bridge stays silent
  AssertionError [ERR_ASSERTION]: 歌词窗口里 connectHost 一次都不许被调用
    actual: [ 'script[type="module"][src]', '[id="app"]' ],
    expected: [],
✖ the #/lyrics form is silent too
    actual: [ 'script[type="module"][src]', '[id="app"]' ],
    expected: [],
✖ the generated bridge carries the lyrics gate and the manifest keeps the query-string wildcard
  AssertionError: capability-bridge.txt 缺少歌词窗口判断
    actual: false,
    expected: true,
```

`actual` 里那两条选择器就是「注入发生过」的痕迹：`script[type="module"][src]` 来自 `verifyBuild`，
`[id="app"]` 来自 `connectHost` 读宿主结构。断言用的就是「查询了哪些选择器」这个可观测事实。

绿：

```
✔ the lyrics window never reaches connectHost and the bridge stays silent (1003.8306ms)
✔ the #/lyrics form is silent too (1000.5632ms)
✔ the main window still answers and genuinely reads the host (5.7781ms)
✔ connectHost refuses a lyrics document even when a caller bypasses the bridge (0.9419ms)
✔ the generated bridge carries the lyrics gate and the manifest keeps the query-string wildcard (0.3104ms)
```

前两条各要 1s，是因为它们**等的是「没有回应」**（桥的 `ask()` 1s 超时后拒绝 `桥没有回应`）。

### 5.3 真窗口形状（Electron 夹具，`lists-file-lyrics`）

这一条把 7a 的 `lists-file-host` 夹具原样复用：生产同形的
`<profile>/renderer/target/resources/app.asar/dist/index.html`，同一份打包扩展装进 Electron 42.11.18，
**只把 URL 尾巴换成 `#lyrics`** —— 与 `appServices.js:239-240` 的差别完全一致。

红（产品回到修复前 `6f2a45b` 的三个文件并重建）：

```
{"first":{"hash":"#/lyrics","protocol":"file:","pathname":"…/resources/app.asar/dist/index.html",
  "panelCount":0,"widgetCount":0,"bridge":true,"appNode":true,"appMounted":true,"fixtureSandbox":true},
 "later":{ …同上… },
 "capability":{"answered":false,"result":null},
 "consoleLog":[ …, "完整的路由地址: /lyrics",
   "未处理的 Promise 拒绝: Error: 无法唯一定位活动播放器",
   "Uncaught (in promise) Error: 无法唯一定位活动播放器", … ]}
   true !== false    // assert.equal(file.first.bridge, false)
```

绿：

```
{"first":{"hash":"#/lyrics","protocol":"file:","pathname":"…/resources/app.asar/dist/index.html",
  "panelCount":0,"widgetCount":0,"bridge":false,"appNode":true,"appMounted":true,"fixtureSandbox":true},
 "later":{ …同上… },
 "capability":{"answered":false,"result":null},
 "consoleLog":[ "Executing inline script violates … 'script-src 'self'' …", "完整的路由地址: /lyrics" ]}
```

这一条里有几个实测事实值得单独记下来：

- 宿主自己的路由会把 `loadFile` 的 `#lyrics` **归一成 `#/lyrics`**（控制台留了 `完整的路由地址: /lyrics`）。
  断言因此接受两种写法 —— 这也正是判据取「路由第一段」而不是「hash 恰好等于 `#lyrics`」的直接理由。
- `appNode` / `appMounted` 是**正向对照**：宿主 Vue 应用确实挂起来了，所以「面板不存在」不是页面空转。
- 「等三个轮询周期仍没有面板」：`isolated.js` 一旦启动就每 1s 轮询，等 3.2s 是为了不把「还没来得及建」当成「不会建」。

## 6. 变异实验（证明每条守卫都在承重）

每一组都是「改一处 → 重建 → 跑 → 复原 → 重建」，复原后 `capability-main.js`
回到 blob `1b6f594553a40eb3ee2afd719d9cadbe885a0a41`。

| # | 变异 | 结果原文 |
|---|------|----------|
| 1 | 删掉 `capability-bridge.txt:9` 的桥守卫 | `✖ the lyrics window never reaches connectHost and the bridge stays silent` / `actual: [ 'script[type="module"][src]' ]`、`✖ the #/lyrics form is silent too`，2 fail（`connectHost` 自己的纵深防御仍在，所以只剩 `verifyBuild` 的选择器） |
| 2 | 删掉 `connectHost` 的纵深防御 | `✖ connectHost refuses a lyrics document even when a caller bypasses the bridge` / `AssertionError: connectHost 必须自己拒绝歌词窗口`，1 fail（桥守卫仍在，其余 4 条全绿 —— 两层是互相独立的） |
| 3 | 删掉 `isolated.js:25` 的守卫 | `✖ the lyrics window gets no panel, no capability call and no storage access` / `AssertionError: 歌词窗口里不许把面板挂到 body`，2 fail / 63 pass |
| 4 | 两个守卫一起删（Electron 真窗口场景） | `✖ the lyrics window (same dist, #lyrics) …` / `AssertionError: MAIN 世界的桥不该在歌词窗口里装起来` + dump 里 `"bridge":true`，1 fail |

变异 4 的 dump 与控制台还说了一件事：即使前两道被拆，`connectHost` 这一道仍然在真正拦人 ——
同一次红跑的 `consoleLog` 里是 `未处理的 Promise 拒绝: Error: 歌词窗口不提供适配宿主`。

## 7. 生成物（用 `git hash-object` 判，不看磁盘 SHA-256）

仓库开了 `core.autocrlf=true`，磁盘上的 CRLF 与 blob 里的 LF 必然不同，所以同步与否只认 blob。

| 文件 | blob |
|------|------|
| `mv3-writable/isolated.js` | `76b76c769e1113545fb8f3770de6954cffbf12e2` |
| `mv3-writable/capability-bridge.txt` | `f64550d361ddd4195bedfb4be892ff2eb45f452c` |
| `adapter.mjs` | `55505981ae7be4bf0f84ae6c6a5b20b90365fe9c` |
| `mv3-writable/capability-main.js` | `1b6f594553a40eb3ee2afd719d9cadbe885a0a41`（改前 `d339891b506ed07deb48c6d617df230b7d657908`） |
| `mv3-writable/lists-bundle.js` | `1add82b5c6115821e47987b58bdea1a7f846c5ba`（未变：`isolated.js` 是手写内容脚本，不进这个 bundle） |
| `mv3-writable/worker.js` | `8c7db00e2c0e11fe521189735d5fb33f69b0e14e`（未变） |
| `mv3-writable/manifest.json` | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0`（未变：matches 一个字都没动） |

`build-isolated.mjs` 与 `build-main.mjs` 都重跑过；`capability-main.js` 里 `isLyricsWindow`
出现 3 次（注释、定义、调用），`lists-bundle.js` 里 0 次（预期）。

## 8. 打包与全量测试

- `npm run build:package` → `C:\Users\USER\AppData\Local\Temp\moekoe-package\moekoe-multi-playlist-1.0.0.zip`，
  84093 字节，sha256 `0bf52ed2ed6b5180c2e832130a32bfe4addfd0b0f9e610f7c5ecd8fe7e55f065`。
- `node verify-package.mjs <zip>` → `"ok": true`、`"errors": []`。
  包内条目：`isolated.js` 53060 B `edcf6586…`、`capability-main.js` 43596 B `207a5c6f…`、
  `lists-bundle.js` 88028 B `e7ebabf8…`、`worker.js` 36947 B `ea6be232…`、
  `manifest.json` 783 B `fb53bdd2…`、`panel.css` 12037 B `1e9ae406…`。
- 前台 `npm run test:all`（先 `Copy-Item test/mv3-electron.cjs → …\moekoe-copied-runtime\resources\app\index.cjs`，
  两边 SHA-256 都是 `B99D71B497E1B16AE0AD47A85E2F1B87F6A65999142EC6DC4939C2D3A525CC67`）：

```
ℹ tests 375
ℹ pass 362
ℹ fail 0
ℹ cancelled 0
ℹ skipped 13
ℹ todo 0
```

基线是 366 / 353 / 0 / 13，本次 +9 条（ISOLATED 3 条、MAIN 5 条、Electron 真窗口 1 条），
13 条 skip 是既有的 `retiredPending` 组，与本次无关。

## 9. 限制与未覆盖

1. **面板那一半只在 vm 夹具里红了**。Electron 夹具的歌词页里，修复前 `panelCount` 也是 0
   （`#/lyrics` 路由下 ISOLATED 侧的 `ui.open()` 没能走到挂面板那一步），所以真窗口场景红的判据是
   `bridge: true` 与控制台那两句 `无法唯一定位活动播放器`；「重复面板」这个现象由
   `test/isolated-panel.test.mjs` 的 `actual: 1` 记录。两处分别是两个世界，各自有红证据。
2. `capability.answered === false` 在修复前也是 false（那时桥虽然装起来了，但每次 `connectHost`
   都抛错）。它保留在断言里是**防回归**，不是本次的红开关；真正的红开关是 `bridge`。
3. 真机没有复验：本票只做隔离证据。真机上的第二个窗口、真实 `PlayerControl` 未挂载、真实
   `#/lyrics` 路由行为都属于 7c/7d。
4. 判据只覆盖 `lyrics` 这一段路由。若宿主将来新增别的「同一个 `dist/index.html` + 不同 hash」的窗口
   （例如迷你播放器），它会重新掉进同一个坑；届时应在 `isLyricsWindow` 同一处扩展判据，
   而不是改 matches。

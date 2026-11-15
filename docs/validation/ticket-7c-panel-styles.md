# 票 #13：把插件面板做成可用的浮层（结构、样式表、收起、封顶高度）

日期：2026-11-16。分支 `implement/ticket-13`，基线 `0c2d099`（= 集成分支 `integration/multi-playlist` 当时的 tip）。

**本文只写本机能复现的东西。凡是「隔离里测不到、只能由真实客户端证明」的，都在第 6、7 节里明写为未验证，不升级为通过。**

**证据分级（全文通用）**

| 标记 | 含义 |
| --- | --- |
| 【真】 | 在用户真实客户端（`E:\酷狗音乐概念版\MoeKoe Music\`）里取得。**本文没有任何一条属于这一类**：本票不启动真实客户端，全部真机数字都引自 #10 文档。 |
| 【隔离】 | 在复制运行时（`C:\Users\USER\.codex\scratch\moekoe-copied-runtime\`）+ 真实 1.7.2 `app.asar` 的 `dist` 夹具里取得，走真实 Chromium 与真实 `loadExtension()`。 |
| 【源码】 | 只读解析 `app.asar` 里的宿主源码得到，是代码事实，不是运行时证据。 |

---

## 1. 结论

1. 面板从「裸 `<aside>` 挂在 `body` 末尾」改成 `position: fixed` 的浮层：不参与文档流、第一屏可见、可收起成把手、可再展开、自身上限高度 + 歌曲区独立滚动、样式表由 manifest 的 `content_scripts[].css` 声明注入【隔离】。
2. `panel.css` 用中性配色并以 `var(--moekoe-panel-accent, #4a6fa5)` 作为降级；主色只在能从宿主根元素读到颜色类 CSS 变量时才被继承（`--el-color-primary` / `--moekoe-theme-color` / `--theme-color` / `--primary-color`），读不到就整条降级，不写死粉色【源码 + 隔离】。
3. DOM 契约一字未改：`aside[data-moekoe-writable]` 仍是 `body` 的直接子节点，`data-ready`/`data-view`/`data-failed`/`data-waiting`/`data-probe`/`data-menu` 语义不变，列表行仍是 `children[2]`、歌曲行仍是 `children[3]`、仍是直接 `> div` 的第 0/1 个；新增的收起按钮与把手**追加在末尾**（`children[8]`、`children[9]`）【隔离】。
4. 装插件前后 `document.body.scrollHeight` 差值为 0；491 首塞进歌曲区后歌曲容器 `scrollHeight` 12823 / `clientHeight` 107，面板高度仍被自身 `max-height` 封在 376px（视口 538px 时的 `min(70vh, 640px)`）【隔离】。
5. 反证：把 `panel.css` 的 `position: fixed` 改成 `static`，同一条测试立即变红，并复现出 #10 的现场形态（`rect.top = 538 = innerHeight`、`body.scrollHeight` 867 vs 538、`elementFromPoint` 命中不到面板）【隔离】。

---

## 2. 问题现场（引自 #10，未重新测量）

#10 在真实客户端里读到的事实（`docs/validation/ticket-7c-real-client-install.md` §7.1、§11）：

| 观测项 | 实测值 |
| --- | --- |
| `getComputedStyle(aside).position` | `static` |
| 内联 `style` 属性 | 无 |
| `aside` 盒子 | `1536 × 12166.6px` |
| `rect` | `{ top: 912, bottom: 13079, height: 12167, width: 1536 }` |
| `top/right/bottom/left` | 全部 `auto` |
| `z-index` | `auto` |
| 背景 / 边框 / 内边距 / 外边距 | 透明 / `0px none` / `0` / `0` |
| 字号 / 颜色 | `16px` / `rgb(51, 51, 51)` |
| `parentElement` | `BODY` |
| `window.innerHeight` | `912` |
| `document.body.scrollHeight` | `13079` |
| `rect.top < innerHeight` | `false`（默认视口里完全不可见） |
| `aside.children.length` | `8` |
| `document.styleSheets.length` | `2` |
| 命中 `moekoe` 的 CSS 规则 | `[]`（`pluginRuleHits` 空） |
| 面板内 `button,input,select,[role=button]` | `999` 个（491 首全渲染） |
| 宿主 `themeColor` | `pink`（用户设置之一，不是常量） |

两条硬约束从现场直接得出：**不能有任何样式注入路径依赖页面 CSP 放行**（该页 CSP 是 `script-src 'self'`，console 实测 `Executing inline script violates the following Content Security Policy directive 'script-src 'self''`）；**不能把粉色写死**（`pink` 只是这台机器的用户设置）。

---

## 3. 改了什么

### 3.1 新增 `prototypes/version-adapter/mv3-writable/panel.css`

336 行，LF blob `9549 B`，`26b7c5d7b699f4fde84bb124ffe3cd8ef0e2dc5c`（工作树是 CRLF，9885 B —— 差值就是行数，`git hash-object` 才是判定依据）。全部选择器都以 `aside[data-moekoe-writable]` 起手，并用 `all: initial` 复位，避免被宿主样式表继承污染。要点：

- 定位：`position: fixed; right: 20px; bottom: 96px; z-index: 2147483000; width: min(360px, calc(100vw - 40px))`。
- 自身封顶：`max-height: min(70vh, 640px); overflow: hidden`，配 `display: grid` + `grid-template-areas` 把 10 个扁平子节点排成「标题 / 收起｜提示｜列表｜歌曲｜输入｜重命名 刷新｜输出」。**不改 DOM 嵌套，只改排布**。
- 歌曲区独立滚动：`.moekoe-panel__songs { min-height: 0; max-height: min(52vh, 480px); overflow-y: auto; overscroll-behavior: contain }`；列表区同理 `max-height: min(20vh, 150px)`。
- 视觉：`border: 1px solid rgba(24,28,38,.16)`、`border-left: 3px solid var(--moekoe-panel-accent, #4a6fa5)`、`border-radius: 12px`、`background: #ffffff`、`color: #1f2430`、`font: 400 13px/1.5 …`、`padding: 12px`、`box-shadow: 0 12px 32px rgba(15,20,30,.22)`。
- 反馈：按钮统一 `:hover`（边框转 accent、底色 `#eaeef4`）、`:focus-visible`（`outline: 2px solid var(--moekoe-panel-accent, #4a6fa5)`）、`:active`；输入框 `:focus` 同 accent。
- 收起态：`[data-collapsed="true"]` 把面板本体退成透明无边框，`[data-collapsed="true"] > :not(.moekoe-panel__handle) { display: none }`，只留一个深色胶囊把手（`#232a36` 底 + 白字 + accent 描边，保证与 accent 深浅无关的可读对比度）。
- `@media (prefers-color-scheme: dark)` 与 `@media (prefers-reduced-motion: reduce)` 各一段。

### 3.2 `manifest.json`：只加一行 `css` 声明

ISOLATED 那条 `content_scripts` 变成：

```json
{ "matches": ["http://127.0.0.1/*", "file:///*/resources/app.asar/dist/index.html*"], "css": ["panel.css"], "js": ["lists-bundle.js", "isolated.js"], "run_at": "document_idle" }
```

**两条 `matches` 一字未改**；MAIN 那条（`capability-main.js`, `world: "MAIN"`）也没动。文件 15 行、783 B、blob `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0`。

### 3.3 `isolated.js`：浮层行为（385 行，LF blob `21839 B`，`70206dea80637c84e7cbae7932855da7a38afd69`）

- `box.className = 'moekoe-panel'`，`box.dataset.moekoeWritable = ''`（原有），新增 `box.dataset.collapsed = 'false'`。
- 8 个既有子节点各贴一个类名（`moekoe-panel__title/__hint/__lists/__songs/__input/__rename/__refresh/__output`），**顺序不变**。
- 追加两个按钮到数组末尾：`collapseButton`（文本「收起」，类 `moekoe-panel__collapse`）、`handle`（文本「播放列表」，类 `moekoe-panel__handle`）。因此 `box.children.length` 由 8 变 10，但 `children[2]`（列表行）与 `children[3]`（歌曲行）位置不变，仍是 `> div` 的第 0/1 个 —— 这是 `test/mv3-electron.cjs` 全量选择器与既有 23+23 条测试依赖的契约。
- `setCollapsed(collapsed)` 只写 `box.dataset.collapsed`（`'true'` / `'false'`）；两个按钮各自的 `click` 监听调用它。
- 主色继承：读 `getComputedStyle(document.documentElement)` 的四个候选变量，值必须匹配 `/^(?:#[0-9a-f]{3,8}|rgba?\([^()]*\)|hsla?\([^()]*\)|[a-z]{3,20})$/i` 才写 `box.style.setProperty('--moekoe-panel-accent', value)`；整段包在 `try/catch` 里，并且 `document.documentElement` 与 `getComputedStyle` 都做了存在性守卫（假 DOM 里没有）。**全文件唯一一处内联样式写法就是 `.style.setProperty` 这一句**，有测试盯着。

### 3.4 打包与校验同步

- `build-package.mjs` / `verify-package.mjs` 的 `PACKAGE_ENTRIES`：5 → 6，`panel.css` 排第二（`['manifest.json','panel.css','worker.js','lists-bundle.js','isolated.js','capability-main.js']`），注释里的「五个」改「六个」。`collectManifestRefs` 本来就收集 `item.css`，所以「manifest 引用 ↔ 打包清单」的对账逻辑无需改，只改清单。
- `test/package.test.mjs`：35 项。原「五个条目」那条改名「六个条目」；新增一条断言 `panel.css` 在包内、`content_scripts[1].css === ['panel.css']`、缺文件报 `ZIP 缺少必需文件：panel.css`、多文件报 `ZIP 内出现不允许的文件：panel.extra.css`。
- `README.md`：§2 安装目录文件数、§4 `data-*` 表（加 `data-collapsed` + 十个类名 + Console 自查片段）、§7 未验证项（改成「隔离里已量到几何，真实客户端待验」）、§8 测试表、§9 包内六文件。

---

## 4. 为什么这么改

**为什么走 manifest 的 `css` 而不是脚本插 `<style>`**：该页 CSP 是 `script-src 'self'`（现场 console 原文见第 2 节），而且宿主前端会重渲染 `#app`。manifest 的 `content_scripts[].css` 由浏览器在文档创建时按扩展声明注入，既不经过页面脚本执行路径，也不会被宿主重渲染删掉，还不占用我们的 DOM。宿主侧只做 `session.defaultSession.extensions.loadExtension(extensionPath, { allowFileAccess: true })`（`electron/extensions/extensionManager.js:49-50`【源码】），自己不解析 `content_scripts`，所以注入完全交给 Electron/Chromium 的扩展加载器 —— 这一条在隔离里已经实测到生效：`getComputedStyle(aside)` 读到 `position: fixed`、`display: grid`、`border-radius: 12px`、`z-index: 2147483000`，这些声明只写在 `panel.css` 里，而页面对 `[data-moekoe-writable]` 一条规则都没有。

**为什么放右下、离底 96px**：宿主底部是播放控制条、顶部是顶栏。右下角是「不与阅读区抢位置、又一定在第一屏」的位置；96px 是给播放控制条留的净空（隔离实测底边距视口底 96px，见 5.3）。宽度 `min(360px, calc(100vw - 40px))` 保证窄窗口不溢出。

**为什么用 `data-collapsed` 而不是 `hidden`/类名切换**：`data-*` 与既有 `data-ready`/`data-view` 的观测方式一致，`test/mv3-electron.cjs` 与 README §4 的读法都能直接复用，且不引入新的状态语义。

**为什么用 `grid-template-areas` 而不改 DOM 嵌套**：DOM 契约（`aside` 直接子节点位置）被两套测试和真机诊断脚本依赖，改嵌套会同时打破 `children[2]/[3]`、`> div` 的序号和 23 条既有面板测试。排布问题用 CSS 解决，结构保持原样。

**为什么主色要「读得到才继承」**：现场 `themeColor=pink` 只是这台机器的用户设置。写死任何颜色都会在换主题的用户那里错；完全不自适应又会让面板和宿主割裂。做法是读宿主根元素的颜色类变量，读到就用，读不到用中性蓝灰 `#4a6fa5` 降级 —— 降级路径有测试盯着（假 DOM 不提供 `getComputedStyle`，断言面板仍然建起来且不抛错）。

---

## 5. 新增测试与红→绿

### 5.1 新增 `test/panel-style.test.mjs`（7 条）

覆盖：①manifest 的 isolated 条目声明 `css: ["panel.css"]` 且文件存在非空；②`panel.css` 的 `position: fixed`、`max-height: min(70vh, 640px)`、宽度表达式、`right/bottom`、`z-index`，以及 `.moekoe-panel__songs` 的 `overflow-y: auto` + `max-height` + `min-height: 0`；③边框/背景/圆角/间距/字号/`:hover`/`:focus-visible`、无粉色 hex 与 `pink` 字面量、含 `var(--moekoe-panel-accent, `；④`class="moekoe-panel"`、`data-collapsed` 收放、把手与收起按钮存在且可点；⑤491 条渲染后歌曲区仍是独立滚动容器；⑥打包六条目 + ZIP 内字节与 `git hash-object` 一致 + `verifyPackage()` 无错；⑦面板自己不插 `<style>`（`createElement('style')` 与 `document.head.append` 都不出现，`.style.\w+` 只有 `.style.setProperty`）。

**红**（`C:\Users\USER\.codex\scratch\ticket13-red-phase1.txt`）：

```
$ node --test test/panel-style.test.mjs test/package.test.mjs
ℹ tests 42
ℹ pass 34
ℹ fail 8
…
AssertionError [ERR_ASSERTION]: isolated 条目必须声明 css: ["panel.css"]
AssertionError [ERR_ASSERTION]: panel.css 必须存在（manifest 的 css 注入靠它）
AssertionError [ERR_ASSERTION]: aside 要带面板类名
AssertionError [ERR_ASSERTION]: 运行时文件从五个变六个
AssertionError [ERR_ASSERTION]: 主色优先从宿主的 CSS 变量读
```

（8 条失败 = 新写的 7 条里有 6 条直接红 + `package.test.mjs` 的「五个→六个」2 条；重复打印使 `✖` 行数看起来更多。首轮 `aside 要带面板类名` 的 `actual` 是 `'undefined'`，`运行时文件从五个变六个` 是 `5 !== 6`。）

**绿**：补齐 `panel.css` / `manifest.json` / `isolated.js` / `PACKAGE_ENTRIES` 之后同一条命令 → `42 tests / 42 pass / 0 fail`。

### 5.2 既有面板与列表测试保持全绿

`node --test test/isolated-panel.test.mjs test/isolated-lists.test.mjs` → `47 tests / 47 pass / 0 fail`（分项实测 `isolated-panel` 23 条 + `isolated-lists` 24 条，一条断言都没改）。

### 5.3 `test/mv3-session.test.mjs` 的 `lists-file-host` 加真实几何探针（37 条断言，**未新增测试项**）

在复制运行时 + 真实 1.7.2 `dist` 的 `file://` 页上（真实 Chromium、真实 `loadExtension()`、真实注入样式表），由 `test/mv3-electron.cjs` 采集 `layout` 对象，`mv3-session.test.mjs` 断言。实测值：

| 项 | 实测 |
| --- | --- |
| `getComputedStyle(aside).position` | `fixed` |
| `display` / `grid-template-areas` | `grid` / `"title collapse" "hint hint" "lists lists" "songs songs" "input input" "rename refresh" "output output"` |
| `z-index` / `border-radius` / `font-size` / `padding-left` | `2147483000` / `12px` / `13px` / `12px` |
| `border-top` | `0.8px solid`（设备像素比折算，1px 声明） |
| 背景 / 前景 | `rgb(255, 255, 255)` / `rgb(31, 36, 48)` |
| `max-height` / `width` / `right` / `bottom` | `376.32px`（= 70vh of 538）/ `360px` / `20px` / `96px` |
| `parentElement` | `BODY`（DOM 位置未变） |
| 视口 | `786 × 538`，`scrollY = 0` |
| 面板 `rect` | `{ top: 113, bottom: 442, left: 406, right: 766, width: 360, height: 329 }`（整块在视口内，底边距底 96px） |
| `body.scrollHeight` 有面板 / 隐藏面板 / 恢复 | `538` / `538` / `538`（差值 0） |
| 面板中心 `elementFromPoint` | 命中面板内部（`button`，文本 `列表 4 (0)`） |
| 歌曲区 | `overflow-y: auto`、`max-height` `279.552px`、`clientHeight` 60、`scrollHeight` 60 |
| 塞入 491 行后 | 歌曲区 `clientHeight` 107 / `scrollHeight` 12823；面板 `height` 376（`max-height` 封住，只比 329 多 47） |
| 收起前 / 点击后 / 点把手后 `data-collapsed` | `false` / `true` / `false` |
| 收起后 | 面板高 34px、只剩 82×34 的把手、其余 9 个子节点 `display: none`（`hiddenSiblings: []`）、把手上 `elementFromPoint` 命中把手 |
| 展开后高度 | 329（与收起前一致） |

**红**（第一轮，`C:\Users\USER\.codex\scratch\ticket13-red-layout.txt`）：探针还没实现时，`assert.ok(layout, '面板没有布局观测值：' + dump)` 直接红：

```
✖ the writable extension injects into the production-shaped file:// main window and round-trips the capability layer and the worker (3210ms)
  AssertionError [ERR_ASSERTION]: 面板没有布局观测值：{"geography":{…},"worlds":{"capabilityBridge":true,"pageRuntime":false,"panelInjected":true,"panelReady":true,…},…}
```

**绿**：实现探针后同一条命令 → `1 test / 1 pass / 0 fail`。

### 5.4 变异反证（证明探针真会红）

把 `mv3-writable/panel.css` 里的 `position: fixed;` 临时改成 `position: static;`（不提交），重跑同一条测试（`C:\Users\USER\.codex\scratch\ticket13-red-layout-static.txt`）：

```
✖ … (3414ms)
  AssertionError [ERR_ASSERTION]: {"styles":{"position":"static",…},"rect":{"top":538,"bottom":867,"left":0,"right":360,"width":360,"height":329},"parent":"BODY","viewport":{"innerWidth":786,"innerHeight":538,"scrollX":0,"scrollY":0,"bodyScrollHeight":867,…},"hit":{"inside":false,"tag":null,"text":null},"scroll":{"withPanel":867,"withoutPanel":538,"restored":867},…}
  'static' !== 'fixed'
```

这一条同时把 #10 的形态复现出来了：`rect.top = 538 = innerHeight`（掉到折叠线以下）、`body.scrollHeight` 从 538 涨到 867、中心点 `elementFromPoint` 命中不到面板、收起后把手也点不到（`handleHit: false`）。还原后：

```
worktree: 26b7c5d7b699f4fde84bb124ffe3cd8ef0e2dc5c
HEAD:     26b7c5d7b699f4fde84bb124ffe3cd8ef0e2dc5c
```

重跑同一条测试 → 绿（`1 test / 1 pass`）。

另外记录一次**探针自身**的返工，避免读者误以为产品改过：探针第一版用 `border-top-width >= 1` 判边框，夹具里 1px 声明量到 `0.8px`（设备像素比折算），以及把 CSSOM 属性名写成 `borderRadius`/`fontSize`（`getPropertyValue` 只有 `border-radius`/`font-size`），这两处是对探针的修正，不是产品缺陷；修完后 37 条断言全绿，且上面的变异仍能红。

### 5.5 全量

| 命令 | 改动前 | 改动后 |
| --- | --- | --- |
| `npm test`（纯 Node） | 12 文件 188 项 | **13 文件 196 项，196 pass / 0 fail**（+8 = `panel-style` 7 条 + `package.test` 六条目 1 条） |
| `npm run test:all`（全份，`--test-concurrency=1`） | 14 文件 251 项 / 238 pass / 0 fail / 13 skip | **15 文件 259 项 / 246 pass / 0 fail / 13 skip / exit 0（约 176 s，实测 175817 ms）** |

- 新增的 1 个文件是 `test/panel-style.test.mjs`；项数 251 → 259 的 +8 = 该文件 7 条 + `package.test.mjs` 的六条目 1 条。
- `lists-file-host` 的布局断言加在**已有测试项内部**，所以项数不变（仍是 259），增加的是 37 条 `assert`。
- 13 项 skip 全部是 `mv3-session.test.mjs` 的 `retiredPending`（插件待播已取消），与本题无关。
- 跑之前已确认 `MoeKoe Music` / `electron` 进程数 0；`MOEKOE_TEST_ELECTRON` 指向复制运行时；`resources/app/index.cjs` 与本仓库 `test/mv3-electron.cjs` 在改动后**逐字节一致**（SHA-256 `72788F304BF534D09654C9159CAC757A50748A389FD77D55AB79D288DBDA69CB`）。

---

## 6. 打包对照

`node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package`，旧包先改名留档。

| | 旧包（`before-ticket13`） | 新包 |
| --- | --- | --- |
| 文件名 | `moekoe-multi-playlist-1.0.0-before-ticket13.zip` | `moekoe-multi-playlist-1.0.0.zip` |
| 字节数 | `42454` | `47051` |
| SHA-256 | `5F11D02CE436C189D4E3B2E98387C8A526B8C3F76A9C25287C9CB174EACE91E7` | `3AFDC3CB4538C6C565549B4460A9AEF26DA874CA075624EFEFCB639F2F94480A` |

连跑两次（不同 `--out` 目录）字节数与 SHA-256 完全相同（Zip 内时间戳固定）。`node verify-package.mjs` → `{"ok": true, "topDir": "moekoe-multi-playlist", "errors": []}`。

六条目（LF 字节数 / `git cat-file blob` 哈希，ZIP 解出的每个文件都与 `HEAD:prototypes/version-adapter/mv3-writable/<file>` 逐字节相等）：

| 文件 | 字节 | blob |
| --- | --- | --- |
| `manifest.json` | 783 | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` |
| `panel.css` | 9549 | `26b7c5d7b699f4fde84bb124ffe3cd8ef0e2dc5c` |
| `worker.js` | 18141 | `77ccfb55dd3a892cb29d49ae14aa53cb7922b639` |
| `lists-bundle.js` | 56233 | `1ced16d213bfef9446f91b3089aba90546e50e10` |
| `isolated.js` | 21839 | `70206dea80637c84e7cbae7932855da7a38afd69` |
| `capability-main.js` | 23728 | `3a94db0b1c217c82393fc59ea50256c07e061c4f` |

新增的 4597 字节（42454 → 47051）全部来自 `panel.css`（9549 B）加 Zip 条目头与中央目录；其余五个运行时文件一字未动。

**动过的文件范围**：只动了 `mv3-writable/{panel.css,manifest.json,isolated.js}`、打包/校验/测试脚本与文档。`worker.js`、`list-store.mjs`、`isolated-lists.mjs`、`menu-lists.mjs`、`adapter.mjs`、`worker-bridge.txt`、`capability-bridge.txt`、`capability-main.js` 均未修改（`build-main.mjs` 未重跑，`capability-main.js` blob 仍是基线的 `3a94db0b…`）。

---

## 7. 边界：布局与可见性不能在隔离里最终证明

**布局与可见性只在真实 Chromium 的 `file://` 夹具里测到几何事实；真实客户端的视觉效果由后续任务复验，本票不声称已完成真实客户端验收。**

理由逐条写清，避免后续被当成「已验证」：

1. 夹具用复制运行时（`C:\Users\USER\.codex\scratch\moekoe-copied-runtime\`）而不是 `E:\酷狗音乐概念版\` 的真实 exe。本票按红线**没有启动、没有操作**真实客户端。
2. 夹具窗口是 `786 × 538`，真实客户端是 `1536 × 912`。`min(70vh, 640px)`、`min(52vh, 480px)` 这类相对值在两种尺寸下算出的像素不同，第一屏观感只能真机看。
3. 夹具页是真实 1.7.2 `dist` 的 `file://` 页面（与真机同形），但宿主状态不同：夹具里没有真实播放控制条的真实高度、没有真实顶栏高度、没有用户主题 `themeColor=pink` 对应的 CSS 变量。**96px 的底边净空是按 #10 的描述留的，没有在真实底栏上量过遮挡。**
4. 「好看不好看、对比度够不够、收起展开手感」不是几何断言能证明的，需要真机截图。
5. 主色继承的四个候选变量名（`--el-color-primary` 等）来自源码阅读，**没有在真实客户端确认过哪个真的存在**；读不到就走中性降级，因此最坏结果是「配色中性」而不是「配色错误」，但「是否继承了宿主主色」未验证。

---

## 8. 已知限制

- **491 首仍然一次性渲染 999 个可交互元素**（#10 原值）。本票只保证它不再撑高页面、不再把 999 个控件铺在文档流里，**没有做虚拟列表**；真机上大列表的滚动与重绘开销未测。
- 收起状态不持久化：刷新页面后回到展开态。
- 面板没有键盘快捷键，也不能拖拽改位置（固定在右下）。
- `z-index: 2147483000` 是按「足够高」取的常数；宿主若用更高层的自定义弹窗，面板仍可能被盖住（隔离里 `elementFromPoint` 命中面板，但真实客户端的弹窗层级未验）。
- 深色模式依赖 `prefers-color-scheme`；用户选的 `themeColor`（如 pink）不会被应用到面板背景，只影响可用时的 accent 描边。
- 窄窗口（< 400px）下面板会占满宽度减去 40px，列表行文字靠 ellipsis 截断，未做响应式改版。
- `panel.css` 只对两条 `matches` 生效；若后续新增匹配（例如 `http://localhost:*`），需要同步确认样式也注入。

---

## 9. 移交

给后续做真实客户端复验的代理（本票不启动真实客户端）：

1. 装新包（`moekoe-multi-playlist-1.0.0.zip`，47051 B，SHA-256 `3AFDC3CB…`），刷新页面或重启客户端（见 #10 §8.4：仅复制文件回目录并刷新页面不足以重新加载）。
2. 不滚动、不调整窗口，确认右下角能看到面板本体（`rect.top >= 0`、`rect.bottom <= innerHeight`）；若只看到「播放列表」胶囊，说明停在了收起态。
3. Console 里读四件事，逐条记录：`getComputedStyle(document.querySelector('[data-moekoe-writable]')).position`（期望 `fixed`）、`.getBoundingClientRect()`、`document.body.scrollHeight`（与禁用插件时对比，差值应为 0）、`document.querySelector('.moekoe-panel__songs')` 的 `scrollHeight`/`clientHeight`。**不要拿 `document.styleSheets` 当判据** —— 内容脚本注入的样式表在页面 CSSOM 里不可枚举（本票探针实测命中数 0，而 `getComputedStyle` 读得到全部声明）。
4. 确认面板不遮住底部播放控制条、不遮住顶栏；确认点「收起」只剩把手、点把手能展开。
5. 确认 491 首时面板高度与 5 首时同量级（真机上应当仍是 `min(70vh, 640px)` 之内），歌曲区自己能滚。
6. 若样式没生效（结构在、样式缺），按 README §7 的顺序排查：插件目录里是否真有 `panel.css` → 是否刷新过页面 → `getComputedStyle` 的读数。
7. 把上述读数、截图与结论写进新的验证文档，并明确区分「真实客户端」与「隔离」；本票的所有数字都不能直接搬到真机结论里。

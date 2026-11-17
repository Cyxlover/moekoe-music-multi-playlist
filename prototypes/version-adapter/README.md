# 多播放列表 —— MoeKoe Music 1.7.2 插件

本目录是「多播放列表」插件的源码与本地打包位置。插件给 MoeKoe Music 增加五个可命名、可浏览、可点播的播放列表，数据按账号分开存在扩展自己的 `chrome.storage` 里。

这是**本地安装包**（ZIP 由本目录的脚本生成，仓库里不提交二进制），不含上架、Release 或推送。真实客户端安装验证是后续独立任务。

本文的说法分三类：**功能规则**来自 [`docs/requirements/limited-v1-scope.md`](../../docs/requirements/limited-v1-scope.md)（当前范围正文）；**实现细节**（指纹门、每列表 500 首上限、首次导入只做一次、面板登录后才挂载）来自本目录源码，有测试覆盖；**没有验证过的一律集中写在第 7 节**，不混在功能描述里。

## 1. 兼容范围

| 项 | 值 |
| --- | --- |
| 客户端 | MoeKoe Music **1.7.2**（`package.json` 的 `version`） |
| 前端脚本 | `dist/assets/index-8oha73DT.js`，SHA-256 `5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee` |
| 主窗口形态 | `file://…/resources/app.asar/dist/index.html`（mainnet 走 `mainWindow.loadFile`） |
| 清单 `matches` | `http://127.0.0.1/*`、`file:///*/resources/app.asar/dist/index.html*` |
| 权限 | 只有 `storage`。无 `host_permissions`、无 `web_accessible_resources`、无远程脚本 |
| 插件名 / 版本 | 多播放列表 / 1.0.0 |

插件在页面里先 `fetch` 上面那个前端脚本、算 SHA-256，与 `5a10f849…` 不符就直接拒绝适配（报错原文 `前端指纹不匹配：拒绝适配`），不会去猜内部对象结构。**换版本或换构建就停用**，不会拿着旧假设去改新版本的数据。`http://127.0.0.1/*` 只用于本地隔离夹具；真实客户端用的是那条 `file://` 匹配。

## 2. 安装

**方式一：管理器安装**

1. 打开 MoeKoe Music 的插件管理界面，选「安装插件」，选中生成的 ZIP。
2. 宿主把 ZIP 里唯一的顶层目录解压到 `<userData>/extensions/`，目录名就是 `moekoe-multi-playlist`（宿主会去掉目录名的 `-main` 后缀，本包不带这个后缀）。
3. 管理器列表里显示的名字、版本、描述直接取自 `manifest.json`：多播放列表 / 1.0.0 / 在 MoeKoe Music 1.7.2 中保留五个播放列表……

**方式二：手动解压**

把 ZIP 里的 `moekoe-multi-playlist` 整个目录放到扩展目录下：

```
%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\
```

（Windows 即上面的路径；其他平台是 MoeKoe Music 的 userData 目录下 `extensions/`。）目录里必须**直接**是 `manifest.json`、样式表 `panel.css` 和四个脚本，不要再套一层。

**装完要刷新页面或重启客户端**，内容脚本才会重新注入；禁用/替换后同样。

**不需要去 `chrome://extensions` 打开「允许访问文件网址」**：主窗口是 `file://` 页面，而宿主自己调 `session.defaultSession.extensions.loadExtension(extensionPath, { allowFileAccess: true })`（`electron/extensions/extensionManager.js:49-50`、`:107-108`）加载扩展，`file://` 主窗口因此照常注入——插件的 `matches` 再负责只匹配主窗口。这一条已在真实客户端复核（[#10 真机证据](../../docs/validation/ticket-7c-real-client-install.md)：面板在 `file://` 页面上注入成功）。宿主不经过 Chromium 的扩展管理界面，所以那个开关既不需要、也找不到。

**替换安装会先删掉目标目录**（宿主行为），要保留旧版本就先自己复制一份备份。

生成与校验：

```powershell
cd prototypes/version-adapter
npm run build:package -- --out C:\Users\USER\.codex\scratch\moekoe-package
npm run verify:package -- C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip
```

打包脚本拒绝把 ZIP 写进仓库；同样内容每次构建的 SHA-256 相同（见第 9 节）。

## 3. 五个列表与使用规则

**列表本身**

- 每个账号五个列表，默认名 `列表 1` … `列表 5`，可重命名；每个列表上限 500 首（插件自己的上限，`list-store.mjs` 的 `LIMITS.items`）。
  规格没有规定条数上限，500 是插件自定的存储保护。**首次导入遇到更大的宿主队列时按 500 截断，并在面板上说明「宿主队列 N 首，已保留前 500 首」**（#40）；用户自己往列表里加歌超过 500 则是整份拒绝并报「数据形状不符合限制：拒绝写入」，不会静默丢条目。
- 列表按账号分区：换账号看到的是那个账号自己的五个列表；退出登录不建访客列表。
- 面板只在确认宿主已登录后才出现（未登录时页面上不该有列表）。

**添加**

- 只有**在线歌曲**的原生右键菜单里有「添加到播放列表 → 5 个列表」。本地与云盘歌曲没有这个新增入口；它们的队列播放与记录恢复照旧保留。
- 目标列表统一**末尾追加**：不插队、不立即开播、不切换当前列表、不改目标列表的播放记录；正在播放时暂停保持暂停。
- 同来源、可靠身份已存在的歌：**只提示，不移动**，当前曲不重播。

**来源冲突**

- 同一列表内同一宿主 hash 只用一种来源。跨来源冲突时明确三选：**保留原来源 / 改用新来源 / 取消**，不静默合并或删除。
- 不同列表可以各用不同来源；不同 hash 的混合列表不受影响。
- 首次接入或宿主原生更新时发现冲突，先保留原有数据并提示，不先覆盖。

**浏览、点播与整理**

- 点**列表名**：只浏览。不切歌、不改当前列表。
- 点**某首歌**：把该列表设为当前列表，并从这首**开头**播放。
- 每个列表有「从上次歌曲播放」：恢复该列表上次记录的那首歌（不记歌曲内秒数）。
- 拖动排序只改列表顺序，不断音；「移除」只改列表条目，不删文件、不打断当前播放。
- 正在播放的那一条只显示「正在播放」，没有移除按钮（当前曲受保护）。
- 「清空」是两步：先点「清空」，按钮变成「确认清空」，再点才真的清。确认清空**当前**列表后停止播放并清掉内容与记录；其他列表的整理不影响正在播放的音乐。
- 宿主自己播到下一首（含「播放全部」）只更新**当前列表**的记录，浏览中的列表不动。
- 宿主把整个队列**整份换掉**（例如原生「播放全部」）时，面板弹出一个浮层让你选：用这 N 首覆盖哪一个列表。没确认之前一个列表都不写；不想同步就点「取消」或按 `Esc`。`Esc` 走 `document` 级监听（捕获阶段），**弹窗获得焦点时有效**；焦点不在弹窗上（比如在页面 `body` 上）时同样有效。确认时若宿主队列又变了，会拒绝这次同步，用中文说清「宿主队列已变化，已取消本次同步；请重新选择列表」并重读五个列表的数字，弹窗保持打开。

**播放模式**

- 后续按播放器当前模式播放；单曲循环继续当前曲。插件不建立优先队列，不调用 `addToNext`。

**首次接入**

- 插件第一次进入「已登录且列表可用」状态时，把当时的宿主队列导入列表 1（面板提示 `已把当前队列导入列表 1：N 首`）。导入只做一次；之后出现的新账号只拿到五个空列表。

**失败**

- 保存失败显示 `保存失败：…`，播放失败显示 `播放失败：…`，失败时条目留在列表里，不会被悄悄删掉；失败处理沿用宿主，不额外加一轮重试限制。

## 4. 调试

面板元素是 `aside[data-moekoe-writable]`，只有确认登录后才挂进 DOM。状态全部挂在它的 `data-*` 属性上，插件不往 console 写日志（四个运行时文件里没有一处 `console.*`）：

| 属性 | 内容 |
| --- | --- |
| `data-ready` | 初始化结果 JSON（账号、实例、五个列表、导入情况）；初始化失败时是 `{ok:false, error}` |
| `data-view` | 每次命令后的视图 JSON：`accountId` / `current` / `browsing` / `lists` / `effect` / `save` / `hint` / `playing` / `currentSong` |
| `data-failed` | 初始化失败的类型（例如 `unavailable`） |
| `data-waiting` | 等待登录/等待账号数据时的中间状态 |
| `data-probe` | Worker 存活探测结果 |
| `data-menu` | 右键子菜单的注入状态 |
| `data-collapsed` | `"false"` 是展开态（默认），`"true"` 是收起态（界面上只剩入口把手）。点面板右上角的「收起」变 `"true"`，点把手上的「播放列表」回到 `"false"` |

查看方式：DevTools → Elements 选中这个 `aside` 看属性，或在 Console 里执行 `document.querySelector('[data-moekoe-writable]').dataset`。

`data-ready` 是**启动时那一次初始化的快照**，不随后续写入刷新：同步进某个列表之后，存储和面板行都变了，`data-ready.lists[n].count` 仍停在启动时的数字。要看「某个列表现在有几首」，读 `data-view`（先判 `ok === true`，失败时它是 `{ok:false, kind, error}`）或直接读 `chrome.storage.local`。`data-view` 则是**每次命令后的最后一条结果**，同样不是实时视图。

**样式与布局**：外观全部来自 `panel.css`，由 `manifest.json` 的 isolated content_script 以 `"css": ["panel.css"]` 声明注入（浏览器按扩展注入，不受宿主页面 CSP 的 `script-src 'self'` 限制）。所以面板自己不插 `<style>`，`isolated.js` 里唯一的内联样式是把宿主主色读成自定义属性 `--moekoe-panel-accent` 那一行；读不到就用 `panel.css` 里的中性色。

`aside` 上的类名分两类，都只是样式的把手，不参与逻辑：面板本体是 `.moekoe-panel`，子节点是 `.moekoe-panel__title` / `__hint` / `__lists` / `__songs` / `__input` / `__rename` / `__refresh` / `__output` / `__collapse` / `__handle`。子节点顺序是契约（`mv3` 场景按 `[data-moekoe-writable] > div` 取列表行与歌曲行），收起按钮与把手排在最后。

面板是 `position: fixed` 的右下角浮层（底边留 96px 让开播放控制条），自身 `max-height: min(70vh, 640px)`，歌曲区 `overflow-y: auto` 独立滚动，所以歌多歌少面板高度同量级。在 Console 里可以这样自查：

```js
const el = document.querySelector('[data-moekoe-writable]');
({ position: getComputedStyle(el).position, rect: el.getBoundingClientRect(), scrollHeight: document.body.scrollHeight });
```

`position` 应当是 `fixed`，`rect.bottom` 应当小于 `innerHeight`，`scrollHeight` 应当等于原生页面（面板不参与文档流）。

页面既不是 `127.0.0.1` 也不是那条 `file://` 主窗口路径时，插件直接返回，不做任何事——所以「没反应」先确认你装的是哪个客户端构建。

## 5. 禁用与卸载

- 在管理器里禁用或卸载；或直接删掉 `extensions/moekoe-multi-playlist` 目录。
- 禁用或卸载后刷新页面（或重启客户端），界面恢复原生：面板和右键子菜单都是插件注入的 DOM，注入停止后不再出现。
- **卸载会丢掉列表数据**，见下一节；禁用不丢。

## 6. 数据风险：本版没有导入导出

- 五个列表存在**扩展自己的** `chrome.storage`（`chrome.storage.local`），不在宿主用户数据里，也不在音乐文件里。
- **卸载扩展 = 清掉扩展的存储，五个列表一起消失**，无法恢复。想保住内容就不要卸载（禁用是安全的）。
- 本版不提供导出、导入或迁移，也没有备份入口。
- 数据按账号 id 分区；本版不提供跨账号复制列表。

## 7. 未验证项与宿主行为边界

以下**都没有在真实客户端验证过**，不要在文档或口头上说成已通过：

- 真实托盘图标与缩略图点击（未验证）。
- 实体媒体键（未验证）：宿主 ASAR 内 `MediaNextTrack` 命中数为 0，属宿主能力缺口，插件也拿不到这些按键。
- 真实云盘鉴权与真实文件权限（未验证）：隔离环境用的是夹具，不是真账号真文件。
- 宿主在途的云盘请求在切账号后**仍会开播**，插件无权取消它；插件只能保证不把旧账号的结果写进新账号、不顶掉新账号的记录。
- 宿主原生「下一首播放」仍可能建立宿主内部的待播状态。这是宿主自己的队列，插件不接管、不清理，也不为它预设重载。
- 本包没有在真实客户端安装验证过；仓库里也不提交 ZIP 二进制。
- **面板在真实客户端里的位置、可见性与配色（未验证）**：#10 记录了不可见、无样式的现场，本版按浮层重做了结构与样式表。复制运行时 + 真实 1.7.2 `dist` 的 file 夹具里已经量到几何事实（见 §8 的 `lists-file-host` 一栏），但「真实客户端第一屏就能看到、不遮挡底栏、收起展开手感」仍然只能由真实客户端证明。
- **宿主是否真的注入 `content_scripts[].css`（未在真实客户端验证）**：宿主 `app.asar` 的 `electron/extensions/extensionManager.js` 第 49–50 行只调用 `session.defaultSession.extensions.loadExtension(extensionPath, { allowFileAccess: true })`，自己不解析 `content_scripts`（`electron/extensions/utils.js` 的 `parsePermissions` 只读 `permissions`/`moekoe_permissions`），注入交给 Electron/Chromium 的扩展加载器。**隔离侧已实测到注入生效**：在同一套 `loadExtension()` 装起来的夹具页里，`getComputedStyle(aside).position` 是 `fixed`、`display` 是 `grid`、`border-radius` 12px、`z-index` 2147483000，这些声明只写在 `panel.css` 里；页面对 `[data-moekoe-writable]` 一条规则都没有。真实客户端仍是待验证。
- 真机上若 `panel.css` 没有生效，现象会是「面板出现在右下角但没有边框/背景」（结构在、样式缺）。排查顺序：插件目录里是否真的有 `panel.css`（少一个文件管理器也会照装不误）→ 装完是否刷新过页面 → Console 里读 `getComputedStyle(document.querySelector('[data-moekoe-writable]')).position`，是 `fixed` 说明样式进了。**不要拿 `document.styleSheets` 当判据**：内容脚本注入的样式表在页面 CSSOM 里既不出现也不可枚举（探针实测 `styleSheets` 命中数为 0，而 `getComputedStyle` 读得到全部声明）。
- **弹窗（整份替换选取器）里按 `Esc` 取消（真机未复验）**：#16 现场是「按键确实到了页面、弹窗却没关」，原因是当时只在弹窗元素上挂了 `keydown`，而 div 拿不到焦点、键根本到不了那个元素。#17 改成 `document` 级捕获阶段监听 + 弹出时 `tabindex="-1"` 并 `focus()`，隔离侧（复制运行时 + 真实 `app.asar` 的 file 夹具）已量到 `tabIndex === -1`、弹出后焦点在弹窗内、`Esc` 被吃掉且不冒到宿主、关闭后监听摘除、焦点在 `body` 时同样能关；**真实客户端仍未复验**。

## 8. 测试

```powershell
npm test          # 纯 Node 规则测试
npm run test:all  # 全份：纯 Node + 隔离 Electron
```

| 命令 | 覆盖 | 实测 |
| --- | --- | --- |
| `npm test` | 22 个纯 Node 文件 | 346 项，346 pass / 0 fail / 0 skip |
| `npm run test:all` | 24 个文件（含 `mv3-session`、`prepare-runtime`） | 410 项，397 pass / 0 fail / 13 skip，exit 0（约 199 s） |
| `npm run test:mv3` | `mv3-session` + `prepare-runtime` | 子集，需要 Electron |

- 上表两项的项数**随票增长**（新增用例、新测试文件都会变），以 `npm run test:all` 的实际输出为准；文件数要同时对上 `package.json` 里 `test` 与 `test:all` 两个清单。
- `test:all` 是**人工维护的显式文件名清单**（`package.json` 里逐个列出）。新增测试文件必须手工加进去，否则不会被跑到。
- `test:all` 带 `--test-concurrency=1` 逐个文件串行跑：几个 Electron 场景共用同一份复制运行时，并行会互相干扰。
- `mv3-session` 与 `prepare-runtime` 需要 `MOEKOE_TEST_ELECTRON` 指向复制运行时的 `MoeKoe Music.exe`；缺这个变量会**明确失败并说明原因**，不会静默跳过。
- 打包相关的测试在 `test/package.test.mjs`（35 项）：正常包通过、四种坏包各报错、两次构建字节一致、ZIP 内字节等于 git blob 的 LF 字节、生成物与源码重新生成一致、包内条目从五个变六个（`panel.css`）。
- 面板样式与收起行为在 `test/panel-style.test.mjs`（7 项）：manifest 的 `css` 声明、`panel.css` 的定位与封顶、配色不写死粉色、类名与 `data-collapsed` 收放、491 首时的滚动容器、六条目打包与 git blob 字节、以及「面板自己不插 `<style>`」。
- 面板的**真实渲染几何**在 `test/mv3-session.test.mjs` 的 `lists-file-host` 一栏（测试项数不变，断言加在这一条里）：复制运行时 + 真实 1.7.2 `dist` 的 file 页上量到 `position: fixed`、`display: grid`、面板 rect 全在视口内、页面未被滚动、面板隐藏前后 `body.scrollHeight` 相同、中心点 `elementFromPoint` 命中面板自己、底边离视口底 96px、塞 491 行后歌曲区 `scrollHeight` 12823 / `clientHeight` 107 而面板高度仍被自身 `max-height` 封住、点「收起」后 `data-collapsed="true"` 且只剩 82×34 的把手、点把手恢复原高度。反证：把 `panel.css` 的 `position: fixed` 临时改成 `static`，这一条立即红（`rect.top` 538 = `innerHeight`、`body.scrollHeight` 867 vs 538、`elementFromPoint` 命中不到面板）。
- 13 项 skip 全部来自 `test/mv3-session.test.mjs` 的 `retiredPending` 场景（插件待播已取消，场景保留为历史记录），不是被跳过的失败。

## 9. 生成物与打包

`mv3-writable/` 下两类文件要分清：

| 文件 | 来源 |
| --- | --- |
| `worker.js` | `node build-worker.mjs` ← `../list-store.mjs`、`../cover-store.mjs` + `worker-bridge.txt` |
| `lists-bundle.js` | `node build-isolated.mjs` ← `../adapter.mjs`、`../list-store.mjs`、`../cover-store.mjs`、`../isolated-lists.mjs`、`../menu-lists.mjs` |
| `capability-main.js` | `node build-main.mjs` ← `../adapter.mjs`、`../cover-store.mjs` + `capability-bridge.txt` |
| `manifest.json`、`isolated.js`、`panel.css` | 手写源文件，不是生成物 |

`panel.css` 虽然不进任何 build，但它是**运行时文件**：由 `manifest.json` 的 isolated 条目用 `"css": ["panel.css"]` 声明注入，所以必须在包内，也必须跟 `isolated.js` 的类名同步改。

改了对应源文件就要在 `mv3-writable/` 里重跑那条 build。**不变量：生成物必须逐字节等于用当前源码重新生成的结果。**

判定生成物是否新鲜用 `git hash-object`，**不要用磁盘 SHA-256**：本仓库 `core.autocrlf=true`，工作树里的 CRLF 与 blob 里的 LF 字节不同，磁盘哈希会对不上。

打包只放六个文件：`manifest.json`、`panel.css`、`worker.js`、`lists-bundle.js`、`isolated.js`、`capability-main.js`，统一放在顶层目录 `moekoe-multi-playlist/` 下（恰好一层，`manifest.json` 直接在里面——宿主只认 `parts.length === 2` 且文件名是 `manifest.json`）。`build-*.mjs`、`*-bridge.txt`、`test/`、`docs/` 一律不进包。条目清单在 `verify-package.mjs` 的 `PACKAGE_ENTRIES`，`build-package.mjs` 会拿它和 manifest 里声明的资源对账，少一个或多一个都会在构建前就报错。

`build-package.mjs` 手写 ZIP 结构（固定时间戳、条目按名字排序、`deflateRawSync` level 9），并在读源文件时把 CRLF 归一化成 LF，所以 ZIP 内的字节就是 git blob 的字节，**每次构建的 SHA-256 相同**，证据可复核。写完盘前会先用 `verify-package.mjs` 自检。

`verify-package.mjs` 一次报出全部问题：条目结构、顶层目录唯一性、`manifest.json` 可解析且 `manifest_version === 3`、manifest 引用的每个资源都在包内、无多余/可疑文件、无零字节文件、无路径穿越、无账号痕迹与远程 URL、CRC 与 ZIP 结构完整。

## 相关文档

- [当前范围（功能描述的唯一依据）](../../docs/requirements/limited-v1-scope.md)
- [规格镜像](../../docs/requirements/multi-playlist-issue-spec.md)
- [打包与 README 证据](../../docs/validation/ticket-7b-package-and-readme.md)
- [file:// 注入证据](../../docs/validation/ticket-7a-file-injection.md)

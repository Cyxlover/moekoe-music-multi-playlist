# 多播放列表 —— MoeKoe Music 1.7.2 插件

本目录是「多播放列表」插件的源码与本地打包位置。插件给 MoeKoe Music 增加五个可命名、可浏览、可点播的播放列表，数据按账号分开存在扩展自己的 `chrome.storage` 里。

本目录包含插件源码和本地打包工具。可按下文生成安装 ZIP，仓库源码中不包含 ZIP 文件。插件已在 Windows 上的 MoeKoe Music 1.7.2 验证安装和在线点播。

本文的说法分三类：**功能规则**来自 [`docs/requirements/limited-v1-scope.md`](../../docs/requirements/limited-v1-scope.md)（当前范围正文）；**实现细节**（指纹门、每列表 500 首上限、首次导入只做一次、面板登录后才挂载）来自本目录源码，有测试覆盖；**没有验证过的一律集中写在第 7 节**，不混在功能描述里。

## 1. 兼容范围

| 项 | 值 |
| --- | --- |
| 客户端 | MoeKoe Music **1.7.2**（`package.json` 的 `version`） |
| 前端脚本 | `dist/assets/index-8oha73DT.js`，SHA-256 `5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee` |
| 主窗口形态 | `file://…/resources/app.asar/dist/index.html`（mainnet 走 `mainWindow.loadFile`） |
| 清单 `matches` | `http://127.0.0.1/*`、`file:///*/resources/app.asar/dist/index.html*` |
| 权限 | 只有 `storage`。无 `host_permissions`、无 `web_accessible_resources`、无远程脚本 |
| 插件名 / 版本 | 多播放列表 / 1.0.4 |

插件在页面里先 `fetch` 上面那个前端脚本、算 SHA-256，与 `5a10f849…` 不符就直接拒绝适配（报错原文 `前端指纹不匹配：拒绝适配`），不会去猜内部对象结构。**换版本或换构建就停用**，不会拿着旧假设去改新版本的数据。`http://127.0.0.1/*` 只用于本地隔离夹具；真实客户端用的是那条 `file://` 匹配。

## 2. 安装

**方式一：管理器安装**

1. 打开 MoeKoe Music 的插件管理界面，选「安装插件」，选中生成的 ZIP。
2. 宿主把 ZIP 里唯一的顶层目录解压到 `<userData>/extensions/`，目录名就是 `moekoe-multi-playlist`（宿主会去掉目录名的 `-main` 后缀，本包不带这个后缀）。
3. 管理器列表里显示的名字、版本、描述直接取自 `manifest.json`：多播放列表 / 1.0.4 / 在 MoeKoe Music 1.7.2 中保留五个播放列表……

**方式二：手动解压**

把 ZIP 里的 `moekoe-multi-playlist` 整个目录放到扩展目录下：

```
%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\
```

（Windows 即上面的路径；其他平台是 MoeKoe Music 的 userData 目录下 `extensions/`。）目录里必须**直接**是 `manifest.json`、样式表 `panel.css` 和四个脚本，不要再套一层。

**装完要刷新页面或重启客户端**，内容脚本才会重新注入；禁用/替换后同样。

**不需要去 `chrome://extensions` 打开「允许访问文件网址」**：主窗口是 `file://` 页面，而宿主自己调 `session.defaultSession.extensions.loadExtension(extensionPath, { allowFileAccess: true })`（`electron/extensions/extensionManager.js:49-50`、`:107-108`）加载扩展，`file://` 主窗口因此照常注入——插件的 `matches` 再负责只匹配主窗口。这一条已在真实客户端复核（[#10 真机证据](../../docs/validation/ticket-7c-real-client-install.md)：面板在 `file://` 页面上注入成功）。宿主不经过 Chromium 的扩展管理界面，所以那个开关既不需要、也找不到。

**替换安装会先删掉目标目录**（宿主行为），要保留旧版本就先自己复制一份备份。

**从旧版本更新**：先退出 MoeKoe Music，备份原插件目录及其扩展存储，再用安装包内的文件覆盖同名目录，重启客户端。保留 `moekoe-multi-playlist` 这个目录名和原扩展存储，已有列表无需重新导入。

生成与校验：

```powershell
cd prototypes/version-adapter
npm run build:package -- --out C:\Users\USER\.codex\scratch\moekoe-package
npm run verify:package -- C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.4.zip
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

**播放栏的歌手与封面**

- 从「播放全部」承接在线歌曲时，会把原生队列已有的歌手和封面存入单独的缓存。点播仍优先使用宿主同一首歌已有的资料。
- 点播或恢复在线歌曲时，如果需要查询，开播最多等 600 毫秒。查询最多保留 10 秒。有效结果晚到时，只补当前同账号、同一首在线歌曲缺失的字段。已切歌时，结果留在原歌曲的缓存里，供下次点播使用。
- 旧列表不用重新导入，缺失的资料会在点播时按歌曲 hash 查询。接口未返回资料、请求失败或超过查询上限时，播放栏仍可能显示默认歌手或封面。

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

本节分两类写：**仍在真实客户端未验证的**，与**已验证、但属于宿主行为边界或观测注意事项的**。每条都给出证据出处（`docs/validation/` 的具体文件与小节）；**没有出处的一律按未验证读**，不要在文档或口头上说成已通过。

- 真实托盘图标点击（**已验证**：`docs/validation/ticket-7d-real-playback-and-system-entries.md` §7.4，`:412` 起）—— 用真实鼠标经 UIA 点托盘菜单「下一首」，点前《谁伴我闯荡》`paused: true`、`currentTime 250.42`，点后《一丝不挂》`paused: false`、`currentTime 55.34`，宿主队列仍是 491 首、未变。
- 任务栏缩略图按钮点击（**未验证**，观测手段限制）：同文件 §7.5（`:423` 起）记 `list_windows` 里始终没有 `TaskListThumbnailWnd`，缩略图按钮点不到，因此这条没有真机证据；终态见 `docs/validation/final-acceptance-matrix.md:392`（终态表第 43 行）。
- 实体媒体键（**不适用**，不是未验证）：`docs/validation/final-acceptance-matrix.md:350`（终态表第 1 行）记 ASAR 内 `MediaPlayPause`/`MediaNextTrack`/`MediaPreviousTrack`/`MediaStop` 四者计数**全为 0**，宿主根本没有注册系统媒体键——这不是插件的缺口，插件也拿不到这些按键。终态「不适用」，不再挂「待验证」。
- 真实云盘鉴权与真实文件权限（**未验证**，真实层未取证）：隔离环境用的是夹具，不是真账号真文件。`docs/validation/final-acceptance-matrix.md:364`（第 15 行）记终态「部分通过」——规则与形状已证（不序列化 `File`/句柄，靠 `localSong:<hash>`；`/user/cloud/url` 走宿主），但真实 `FileSystemFileHandle`、`queryPermission`/`requestPermission` 弹窗、真实 IndexedDB `folderHandles`、真实云盘登录态**全部没跑**；`:389`（第 40 行）记 `folderHandles` 存的是包装记录，直接调 `.queryPermission()` 抛 `h.queryPermission is not a function`；`:399`（第 50 行）记全仓 `requestPermission` 调用 **0 次**（只有 `queryPermission`），所以本地条目在宿主没打开过权限时无法自己申请。这三行合起来就是「真实层没有证据」，因此这条**继续按未验证读**。
- 宿主原生「下一首播放」仍可能建立宿主内部的待播状态。这是宿主自己的队列，插件不接管、不清理，也不为它预设重载。**真机复现仍然没有做**（`docs/validation/final-acceptance-matrix.md:391` 第 42 行「未做」）；能拿出来的只有隔离证据：13 条历史真机场景已从 `skip` 恢复成可跑的活证据，入口 `npm run test:retired`（`docs/validation/ticket-7y-retired-sessions.md:45-58`），而真机轮本身仍被阻断、一条未取（同文件 `:3-4`）。
- 本包已在真实客户端安装过（`docs/validation/ticket-7c-real-client-install.md:20`）：主窗口是 `file://` 页面，`aside[data-moekoe-writable]` 存在，`data-ready` 给出账号 [REDACTED_ACCOUNT_ID]、五个列表、`imported: {"count":491,"skipped":0}`（真实账号、真实队列 491 首、不截断）；终态见 `docs/validation/final-acceptance-matrix.md:354`（终态表第 5 行，「真机已由 #10 复核注入成功」）。仓库里仍然不提交 ZIP 二进制，包要自己按 §10 打。**限定**：`ticket-7c-real-client-install.md:297-307` 那批 `getComputedStyle` 读数（`position: static`、`height 12166.6px`、透明背景）是 **#13 重做面板样式之前**的现场，只能说明「当时没样式」，不能拿来当样式生效的证据；样式生效的真机证据是下面两条。
- **面板在真实客户端里的位置、可见性与配色**（**已验证**：`docs/validation/ticket-7d-real-playback-and-system-entries.md` §3，`:158-171`）：在真机 1536×912、`devicePixelRatio 1.25` 上七项全过，实测读数——`:164` `getComputedStyle(aside).position === "fixed"`、`display: grid`、`z-index 2147483000`、`border-radius 12px`、`font-size 13px`，`parentElement === document.body`；`:165` `rect {top:177.6, bottom:816, left:1156, right:1516, width:360, height:638.4}` 全在视口内（`fullyInViewport === true`、`scrollY/scrollX === 0`）；`:166` 显示前后 `body.scrollHeight` 都是 912、**没有把页面撑高**；`:167` 宿主播放条 `div.player-container` 是 `rect {top:830, bottom:912, height:82}`，面板底边 816 ⇒ **留 14 px 间隙**，`document.elementFromPoint(1300, 860)` 命中 `div.player-container`（没挡住控制条）；`:168` 收起后 360×638.4 → **81.6×34**（`{left:1434.4, top:782, right:1516, bottom:816}`），其余 9 个子元素 `display: none`，点把手可恢复；`:169` 配色跟随宿主主色：读到的 `--primary-color` 是 `#FF69B4`，面板内联 `--moekoe-panel-accent: #FF69B4`（这是全文件唯一的内联样式写入）。同一组几何在 `docs/validation/ticket-7g-real-client-round.md:113-114` 另有独立记录（`rect {x:1156, y:177.6, w:360, h:638.4, bottom:816.0}`、`innerHeight 912`、`body.scrollHeight 912`）。终态见 `docs/validation/final-acceptance-matrix.md:357`（终态表第 8 行，「已解决」）。**读数注意**：`:175` 真机读到 `border-left` 是 2.4px 而非 3px，是 dpr 1.25 的设备像素对齐（3 CSS px → 3.75 设备 px → 3 设备 px → 2.4 CSS px），不是样式没生效。
- **宿主是否真的注入 `content_scripts[].css`**（**已验证**：`docs/validation/ticket-7d-real-playback-and-system-entries.md:164`、`docs/validation/ticket-7g-real-client-round.md:114`）：宿主 `app.asar` 的 `electron/extensions/extensionManager.js` 第 49–50 行只调用 `session.defaultSession.extensions.loadExtension(extensionPath, { allowFileAccess: true })`，自己不解析 `content_scripts`（`electron/extensions/utils.js` 的 `parsePermissions` 只读 `permissions`/`moekoe_permissions`），注入交给 Electron/Chromium 的扩展加载器；这一层转手在真机上确实生效——`getComputedStyle(aside).position` 读到 `fixed`、`display` 读到 `grid`、`z-index` 读到 2147483000（`docs/validation/ticket-7d-real-playback-and-system-entries.md:164`、`docs/validation/ticket-7g-real-client-round.md:114`），而这些声明**只**写在 `panel.css` 里，页面对 `[data-moekoe-writable]` 一条规则都没有。终态见 `docs/validation/final-acceptance-matrix.md:357`。隔离侧（复制运行时 + `loadExtension()` 装起来的夹具页）读到同样的值。
- 真机上若 `panel.css` 没有生效，现象会是「面板出现在右下角但没有边框/背景」（结构在、样式缺）。排查顺序：插件目录里是否真的有 `panel.css`（少一个文件管理器也会照装不误）→ 装完是否刷新过页面 → Console 里读 `getComputedStyle(document.querySelector('[data-moekoe-writable]')).position`，是 `fixed` 说明样式进了。**不要拿 `document.styleSheets` 当判据**：内容脚本注入的样式表在页面 CSSOM 里既不出现也不可枚举（探针实测 `styleSheets` 命中数为 0，而 `getComputedStyle` 读得到全部声明）。
- **弹窗（整份替换选取器）里按 `Esc` 取消**（**已验证**：`docs/validation/ticket-7k-real-client-round.md` §C，`:237-316`；`docs/validation/ticket-7p-real-round3.md` §3.1，`:121-138`）：#16 现场是「按键确实到了页面、弹窗却没关」，原因是当时只在弹窗元素上挂了 `keydown`，而 div 拿不到焦点、键根本到不了那个元素。#17 改成 `document` 级捕获阶段监听 + 弹出时 `tabindex="-1"` 并 `focus()`。真机复验在 `docs/validation/ticket-7k-real-client-round.md` §C：§C.3（`:237-248`）焦点在弹窗内时投递真实 `Escape`（`Input.dispatchKeyEvent`，`windowsVirtualKeyCode 27`），900 ms 后 `hidden=true`、`active=false`、提示 `已取消同步`、焦点回 `BODY`；§C.4（`:250-260`）焦点先在 `body` 时同样能关，且不自弹；§C.5（`:262-270`）`Esc` 不触发宿主快捷键（`playing` 一直 true、`current.hash` 未变、进度 82.403345 → 86.924279 继续前进）；§C.7（`:308-316`）两次 `Esc` 后存储规范哈希都是 `1DF3E2C0…`、`diffCount 0` ⇒ **零写入**。**同一路径上当场复现过一个缺陷**：§C.6（`:272-306`）「`Esc` 取消后选取器被重新打开」，5 次自然路径复现 2 次；根因是取消与在飞观测应答的先后（见 `docs/validation/ticket-7l-adopt-reopen-race.md`），已开 #21 修掉。修后真机复验在 `docs/validation/ticket-7p-real-round3.md` §3.1（`:121-138`）：三轮不同 queueKey，`Esc` 后 +100 ms 即 `active=false`、`hidden=true`、提示 `已取消同步`、焦点回 `BODY`，随后 10 s 采样 `reopened` 全 `false`、存储零写入，#7k 的 C.6 现场未再出现（同文件 `:322` 判定表）。终态见 `docs/validation/final-acceptance-matrix.md:403`（终态表第 54 行）。

## 8. 已知限制汇总

这一节把「不是缺陷、但用户会遇到的边界」集中列出来。每条都指到证据文档或源码；只写**当前版本**的限制，修掉一条就删一条。

1. **面板没有虚拟滚动**：491 首的列表会整份渲染成 DOM。`docs/validation/ticket-7c-panel-styles.md:48` 记面板内 `button,input,select,[role=button]` 共 `999` 个；`:156` 记塞入 491 行后歌曲区 `clientHeight 107 / scrollHeight 12823`，靠歌曲区自己滚动而不是面板变高。滚动容器由 `test/panel-style.test.mjs` 的用例钉住。
2. **播放确认要等最多 28 次 × 200 ms 采样**（预算 `PLAY_CONFIRM_BUDGET_MS = 5600`）：`docs/validation/ticket-7i-play-confirmation.md:147-150` 记这个预算与三个常量的推导；`:36` 记位置来自宿主自己持久化的 `localStorage['player_progress']`（200 ms 节流镜像），**只读一个键、不订阅、不包装、不写宿主**。上限读数见 `docs/validation/ticket-7v-side-effects-audit.md:235`（29 次 `snapshot`、28 次 200 ms 等待、墙钟 ≈5.6 s + 往返）。即：最坏情况下面板要等约 5.6 秒才给结论。
3. **未登录时每秒轮询一次只读快照**：`docs/validation/ticket-3-five-lists-persistence.md:118` 记 `snapshot` 回 `{ok:false, kind:'signed-out'}` 后按 1 s 间隔轮询（隔离世界订阅不到页面 Store）；代码在 `mv3-writable/isolated.js:945`（`POLL_MS = 1000`）。同文件 `:139` 记**这条轮询兜底在真实客户端未验证**（真实登录多半伴随页面重载）。
4. **只浏览列表也会写存储**（源码确认，非产品限制）：`adapter.mjs:browse()` 里 `doc.browsing = index; persist(account.id);`，而 `browsing` 在 `lists` 文档形状内（`list-store.mjs:80` 的 `sameKeys(... 'browsing,current,lists,records')`），所以切一次浏览列表，`lists` 的规范哈希就会变。观测时别把「哈希变了」当成写入歌曲。`docs/validation/ticket-7x-batch-real.md:222-228` 记了这条坑（当轮哈希变了但字节数不变、成员数没变，变的是 `records`，来自点播路径）。
5. **浮层可能极短窗口内显示上一拍的数字**：观测是事件驱动的（`MutationObserver` → `queueTick()`），宿主连续重画时「用这 N 首」会先停在上一拍。`docs/validation/ticket-7x4-playall-stale-picker.md:91` 记 E4 采样里是 264 ms 与 3.9 s 两级，并明确「这期间数字可能是旧的，但**确认一定安全**」——确认时按 key 复查（`adapter.mjs` 里 `adoptQueue` 的 key 复查），不会把错的队列写进去。
6. **真机档 `waitFor` 是 20 s 硬超时**，个别用例在全份里会偶发红：`test/mv3-electron.cjs:21-25`（`const until = Date.now() + 20000; … throw new Error('Timed out waiting for diagnostic session')`）。实例见 `docs/validation/ticket-7l-adopt-reopen-race.md:129`（同一用例单跑 3.6 s 通过、全份里 23.5 s 超时）。这是夹具的时间上限，不是产品行为。
7. **`reasonOf` 只把 `bridge timeout` 一句英文翻成中文**：`mv3-writable/isolated.js:408-416` —— 只有 `BRIDGE_TIMEOUT = 'bridge timeout'` 会变成「与页面通信超时，请刷新页面后重试」，其余错误剥掉 `{}"` 后原样显示（宿主/CSS 侧抛出的英文短句会照原样出现在提示里）。`docs/validation/ticket-7q-notice-lines.md:126` 记了这次只加一句归一化的改法。
8. **列表条目上限 `LIMITS.items = 500`**：`list-store.mjs:13` 的 `LIMITS`、`:35` 的 `listShape`（超限整份 `null`）；`list-store.mjs:addItem()` 直接 `items.push(...)`，**不做截断**。`docs/validation/final-acceptance-matrix.md:380`（终态表第 31 行）把终态记作「已知限制（产品边界）」，分两条路径：**用户自己加歌**超限仍整份拒绝（`listShape` 对 `items.length > LIMITS.items` 返回 `null`），Worker 回「数据形状不符合限制：拒绝写入」（`worker-bridge.txt:48`），不静默截断；**首次导入**原本会静默存不下来，#40 改成按 500 截断并回 `truncated`/`hint`，面板显示「宿主队列 N 首，已保留前 500 首」。`docs/validation/ticket-7e2-queue-adoption.md:59`、`:63` 另记同步/采纳路径的超限语义同样是「整份拒绝，绝不截断」。真实队列 491 首时只剩 9 个空位。
9. **封面只在播放时取，没有预热**：`mv3-writable/isolated-lists.mjs:42-52` 记后台预热已按 #31/7u 整段删除（原因：真机实测打开一个 491 首列表会连发约 49 次 `/privilege/lite`、持续约 53 秒），`:111` 非在线来源直接回 `null`。所以打开列表时行内没有封面，点播后才出现。证据 `docs/validation/ticket-7u-no-prewarm.md`。
10. **没有导入导出**：本版不提供列表数据的导出/导入备份，数据只在 `chrome.storage.local`，卸载即丢（见 §6）。`docs/validation/ticket-3-five-lists-persistence.md:137` 记按 Out of Scope 未做；裁决来源 `docs/requirements/multi-playlist.md:119`（Q29）、`docs/requirements/multi-playlist-issue-spec.md:92`（ID72）。
11. **宿主在途的云盘请求切账号后仍会开播**：插件无权取消宿主自己的请求，只能保证不把旧账号的结果写进新账号、不顶掉新账号的记录。`docs/validation/final-acceptance-matrix.md:358`（终态表第 9 行）记能力层判 `stale-account` 正确、但宿主 `addCloudMusicToQueue` 结果回来后仍开播（`started.length === 1`），并注明「真机证据缺」。

## 9. 测试

```powershell
npm test          # 纯 Node 规则测试
npm run test:all  # 全份：纯 Node + 隔离 Electron
```

| 命令 | 覆盖 | 实测 |
| --- | --- | --- |
| `npm test` | 23 个纯 Node 文件 | 399 项通过，0 失败，0 跳过 |
| `npm run test:all` | 25 个文件（含 `mv3-session`、`prepare-runtime`） | 450 项通过，0 失败，13 跳过（约 195 秒） |
| `npm run test:mv3` | `mv3-session` + `prepare-runtime` | 子集，需要 Electron |

- 上表为本次歌手与封面修复后的运行结果。新增用例后，以 `package.json` 和实际运行输出为准。
- `test:all` 是**人工维护的显式文件名清单**（`package.json` 里逐个列出）。新增测试文件必须手工加进去，否则不会被跑到。
- `test:all` 带 `--test-concurrency=1` 逐个文件串行跑：几个 Electron 场景共用同一份复制运行时，并行会互相干扰。
- `mv3-session` 与 `prepare-runtime` 需要 `MOEKOE_TEST_ELECTRON` 指向复制运行时的 `MoeKoe Music.exe`；缺这个变量会**明确失败并说明原因**，不会静默跳过。
- 打包相关的测试在 `test/package.test.mjs`（35 项）：正常包通过、四种坏包各报错、两次构建字节一致、ZIP 内字节等于 git blob 的 LF 字节、生成物与源码重新生成一致、包内条目从五个变六个（`panel.css`）。
- 面板样式与收起行为在 `test/panel-style.test.mjs`（7 项）：manifest 的 `css` 声明、`panel.css` 的定位与封顶、配色不写死粉色、类名与 `data-collapsed` 收放、491 首时的滚动容器、六条目打包与 git blob 字节、以及「面板自己不插 `<style>`」。
- 面板的**真实渲染几何**在 `test/mv3-session.test.mjs` 的 `lists-file-host` 一栏（测试项数不变，断言加在这一条里）：复制运行时 + 真实 1.7.2 `dist` 的 file 页上量到 `position: fixed`、`display: grid`、面板 rect 全在视口内、页面未被滚动、面板隐藏前后 `body.scrollHeight` 相同、中心点 `elementFromPoint` 命中面板自己、底边离视口底 96px、塞 491 行后歌曲区 `scrollHeight` 12823 / `clientHeight` 107 而面板高度仍被自身 `max-height` 封住、点「收起」后 `data-collapsed="true"` 且只剩 82×34 的把手、点把手恢复原高度。反证：把 `panel.css` 的 `position: fixed` 临时改成 `static`，这一条立即红（`rect.top` 538 = `innerHeight`、`body.scrollHeight` 867 vs 538、`elementFromPoint` 命中不到面板）。
- 13 项 skip 全部来自 `test/mv3-session.test.mjs` 的 `retiredPending` 场景（插件待播已取消，场景保留为历史记录），不是被跳过的失败。

## 10. 生成物与打包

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

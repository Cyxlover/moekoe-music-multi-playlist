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

（Windows 即上面的路径；其他平台是 MoeKoe Music 的 userData 目录下 `extensions/`。）目录里必须**直接**是 `manifest.json` 和四个脚本，不要再套一层。

**装完要刷新页面或重启客户端**，内容脚本才会重新注入；禁用/替换后同样。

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

查看方式：DevTools → Elements 选中这个 `aside` 看属性，或在 Console 里执行 `document.querySelector('[data-moekoe-writable]').dataset`。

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

## 8. 测试

```powershell
npm test          # 纯 Node 规则测试
npm run test:all  # 全份：纯 Node + 隔离 Electron
```

| 命令 | 覆盖 | 实测 |
| --- | --- | --- |
| `npm test` | 12 个纯 Node 文件 | 188 项，188 pass / 0 fail / 0 skip |
| `npm run test:all` | 14 个文件（含 `mv3-session`、`prepare-runtime`） | 251 项，238 pass / 0 fail / 13 skip，exit 0（约 173 s） |
| `npm run test:mv3` | `mv3-session` + `prepare-runtime` | 子集，需要 Electron |

- `test:all` 是**人工维护的显式文件名清单**（`package.json` 里逐个列出）。新增测试文件必须手工加进去，否则不会被跑到。
- `test:all` 带 `--test-concurrency=1` 逐个文件串行跑：几个 Electron 场景共用同一份复制运行时，并行会互相干扰。
- `mv3-session` 与 `prepare-runtime` 需要 `MOEKOE_TEST_ELECTRON` 指向复制运行时的 `MoeKoe Music.exe`；缺这个变量会**明确失败并说明原因**，不会静默跳过。
- 打包相关的测试在 `test/package.test.mjs`（34 项）：正常包通过、四种坏包各报错、两次构建字节一致、ZIP 内字节等于 git blob 的 LF 字节、生成物与源码重新生成一致。
- 13 项 skip 全部来自 `test/mv3-session.test.mjs` 的 `retiredPending` 场景（插件待播已取消，场景保留为历史记录），不是被跳过的失败。

## 9. 生成物与打包

`mv3-writable/` 下两类文件要分清：

| 文件 | 来源 |
| --- | --- |
| `worker.js` | `node build-worker.mjs` ← `../list-store.mjs` + `worker-bridge.txt` |
| `lists-bundle.js` | `node build-isolated.mjs` ← `../adapter.mjs`、`../list-store.mjs`、`../isolated-lists.mjs`、`../menu-lists.mjs` |
| `capability-main.js` | `node build-main.mjs` ← `../adapter.mjs` + `capability-bridge.txt` |
| `manifest.json`、`isolated.js` | 手写源文件，不是生成物 |

改了对应源文件就要在 `mv3-writable/` 里重跑那条 build。**不变量：生成物必须逐字节等于用当前源码重新生成的结果。**

判定生成物是否新鲜用 `git hash-object`，**不要用磁盘 SHA-256**：本仓库 `core.autocrlf=true`，工作树里的 CRLF 与 blob 里的 LF 字节不同，磁盘哈希会对不上。

打包只放五个文件：`manifest.json`、`worker.js`、`lists-bundle.js`、`isolated.js`、`capability-main.js`，统一放在顶层目录 `moekoe-multi-playlist/` 下（恰好一层，`manifest.json` 直接在里面——宿主只认 `parts.length === 2` 且文件名是 `manifest.json`）。`build-*.mjs`、`*-bridge.txt`、`test/`、`docs/` 一律不进包。

`build-package.mjs` 手写 ZIP 结构（固定时间戳、条目按名字排序、`deflateRawSync` level 9），并在读源文件时把 CRLF 归一化成 LF，所以 ZIP 内的字节就是 git blob 的字节，**每次构建的 SHA-256 相同**，证据可复核。写完盘前会先用 `verify-package.mjs` 自检。

`verify-package.mjs` 一次报出全部问题：条目结构、顶层目录唯一性、`manifest.json` 可解析且 `manifest_version === 3`、manifest 引用的每个资源都在包内、无多余/可疑文件、无零字节文件、无路径穿越、无账号痕迹与远程 URL、CRC 与 ZIP 结构完整。

## 相关文档

- [当前范围（功能描述的唯一依据）](../../docs/requirements/limited-v1-scope.md)
- [规格镜像](../../docs/requirements/multi-playlist-issue-spec.md)
- [打包与 README 证据](../../docs/validation/ticket-7b-package-and-readme.md)
- [file:// 注入证据](../../docs/validation/ticket-7a-file-injection.md)

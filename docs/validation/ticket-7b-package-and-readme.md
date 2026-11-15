# 票 #7b：本地安装包与中文 README 证据

日期：2026-11-16。分支 `implement/ticket-9`，基线 `integration/multi-playlist` @ `ad7044d`。

**本文是打包与文档证据，不含真实安装。** 本票没有把插件装进任何真实客户端，也没有改动 `E:\酷狗音乐概念版\` 下的任何文件；真实安装验证是后续 7c 的工作。

## 1. 结论

- 生成物：`C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`
- 字节数：**42454**
- SHA-256：**`5f11d02ce436c189d4e3b2e98387c8a526b8c3f76a9c25287c9cb174eace91e7`**
- 结构：恰好一层顶层目录 `moekoe-multi-playlist/`，`manifest.json` 直接在顶层目录里，共 5 个文件条目，无目录条目。
- **哈希可复现**：同一天连跑两次构建（第二次输出到另一个目录 `…\run2`），两次 SHA-256 都是 `5f11d02c…91e7`，字节数都是 42454（`identical=True`）。可复现来自三个确定性来源：ZIP 内条目名排序固定、时间戳写成常量（`DOS_DATE` 固定 2026-01-01、`DOS_TIME` 为 0）、压缩用固定 level 的 `deflateRawSync`。
  （本节数字对应 `plugin_id` 定为 `moekoe-multi-playlist` 之后的最终包；同一份证据的上一版 `plugin_id` 还是 `moekoe-multi-playlist-writable-prototype`，包为 42467 字节、SHA-256 `b6f9cb37edfde555841d5e9c9ccae519589a078413495a7521e79a4e8b9104f6`，改名理由见第 3 节。）
- 仓库内**没有**提交 ZIP 二进制：`git status --porcelain` 为空，`git ls-files` 里没有任何 `.zip`。

## 2. 条目清单（逐条）

解开 ZIP 后每个条目的字节数与 SHA-256，以及它与 `git cat-file blob HEAD:prototypes/version-adapter/mv3-writable/<文件>` 的对照：

| ZIP 内条目 | 字节数 | SHA-256 | 与 git blob 一致 |
| --- | --- | --- | --- |
| `moekoe-multi-playlist/manifest.json` | 761 | `db2445c934c78ce4be977916c803dff0a268a32b143ec01a0f1299cb8d62cebf` | 是（761 B） |
| `moekoe-multi-playlist/worker.js` | 18141 | `5ab40e320129cba4794df2dfe1bea344469e90a4e37b32b3d2263ee4473a9fb8` | 是（18141 B） |
| `moekoe-multi-playlist/lists-bundle.js` | 56233 | `f9f71f7b3ae5cbdb91dd50246c15d9240ab5db3b5c875a6422861001aa04e443` | 是（56233 B） |
| `moekoe-multi-playlist/isolated.js` | 18705 | `1399c1bd18715880d5cb66b5c85056868488ecb688eaec7778e81238f8d18840` | 是（18705 B） |
| `moekoe-multi-playlist/capability-main.js` | 23728 | `ef284ad61f9870a59fe1d306539c29d94b9c378bcf27c6013c7bdeb08943ba18` | 是（23728 B） |

「与 git blob 一致」这一列是刻意核对的：本仓库 `core.autocrlf=true`，工作树里这些文件是 CRLF，而 blob 里是 LF。若直接把工作树字节打进 ZIP，同样的源码在不同机器/不同 checkout 设置下会得到不同 SHA-256，证据就不可复核。`build-package.mjs` 的 `readNormalized()` 在读入时把 CRLF 归一化成 LF（并拒绝孤立 `\r`），所以包内字节等于 blob 字节——上表两列逐条相同即为证明。

包内不含：`build-*.mjs`、`*-bridge.txt`、`capability-bridge.txt`、`test/`、`docs/`、任何夹具、任何账号数据、任何临时产物。

### 2.1 独立工具复核

上表是自家脚本读出来的。为了排除「自家脚本和自家打包器犯同一个错」，再用一个与打包器无关的工具解一遍：`Expand-Archive`（PowerShell / .NET 的 ZIP 实现，不是本仓库的代码）解到另一个目录后，得到的是同一个顶层目录 `moekoe-multi-playlist\` 和同样五个文件，字节数与 SHA-256 与上表逐条相同：

```
moekoe-multi-playlist\capability-main.js  23728 B  ef284ad61f9870a59fe1d306539c29d94b9c378bcf27c6013c7bdeb08943ba18
moekoe-multi-playlist\isolated.js         18705 B  1399c1bd18715880d5cb66b5c85056868488ecb688eaec7778e81238f8d18840
moekoe-multi-playlist\lists-bundle.js     56233 B  f9f71f7b3ae5cbdb91dd50246c15d9240ab5db3b5c875a6422861001aa04e443
moekoe-multi-playlist\manifest.json          761 B  db2445c934c78ce4be977916c803dff0a268a32b143ec01a0f1299cb8d62cebf
moekoe-multi-playlist\worker.js           18141 B  5ab40e320129cba4794df2dfe1bea344469e90a4e37b32b3d2263ee4473a9fb8
```

也就是说这个手写 ZIP 不是「只有自家解析器认得」的形态，第三方工具照样解得出、解出一致结果。

## 3. manifest 关键字段

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `manifest_version` | 3 | 宿主 `validateManifest` 强制 |
| `name` | 多播放列表 | 管理器列表显示名；`test/mv3-electron.cjs` 的期望名已同步 |
| `version` | 1.0.0 | |
| `description` | 在 MoeKoe Music 1.7.2 中保留五个播放列表：右键添加到指定列表、浏览与点播、记住每个列表上次播放的歌曲。 | 管理器列表显示的就是它（`getExtensionInfo` 的 `description: manifest.description \|\| ''`） |
| `permissions` | `["storage"]` | 只有 storage。宿主 `checkMoeKoePermissions` 在 `permissions.moekoe.length < 1` 时直接放行 |
| `plugin_id` | `moekoe-multi-playlist` | 与顶层目录名一致。改名理由：v1.0.0 交付物不该带 `prototype` 字样；宿主 `nativeHostManager.js:540` 的 `getPluginId` 是 `manifest?.plugin_id \|\| directory \|\| extensionId`，本插件没有 native host，该字段只被 `extensionIPC.js:137` 原样回显给管理器 UI，而扩展 ID 取自加载路径，所以改名不影响已装实例的识别（不会变成两个扩展）。校验脚本与测试都盯住这个值 |
| `moekoe` | `true` | |
| `minversion` | `1.7.2` | |
| `background.service_worker` | `worker.js` | |
| `content_scripts[0]` | `js: ["capability-main.js"]`、`world: "MAIN"`、`run_at: "document_idle"` | |
| `content_scripts[0].matches` | `["http://127.0.0.1/*", "file:///*/resources/app.asar/dist/index.html*"]` | **7a 成果，保持原样** |
| `content_scripts[1]` | `js: ["lists-bundle.js","isolated.js"]`、`run_at: "document_idle"` | |
| `content_scripts[1].matches` | 同上两条 | **7a 成果，保持原样** |

**没有**声明：`host_permissions`、`web_accessible_resources`、`moekoe_native_hosts`、`moekoe_invalid`。前两条是票面要求；`moekoe_native_hosts` 不声明是因为宿主 `validateNativeHostManifest` 在 `manifest?.moekoe_native_hosts === undefined` 时直接返回 `null` 放行，声明了反而要额外满足 `moekoe:nativeHost` 权限。

四个运行时文件里没有远程脚本、没有远程资源：`worker.js`/`isolated.js`/`lists-bundle.js`/`capability-main.js` 中 `http://`、`https://` 命中数为 0。

## 4. 校验脚本覆盖的坏包（4 种 → 实际 28 种）

票面要求「多一层目录、缺 manifest、引用资源缺失、混入 `.txt`/`.mjs`」四种各自报错并各有测试。实际覆盖 **28 种**，额外 24 种的理由：这四类都是**结构性错误**，而「结构对但内容有害」和「结构对但宿主会拒绝」的包同样会让用户拿到一个装不上或装错的包，且这些场景在真实分发中比票面四种更常见（Windows 压缩工具产出的反斜杠条目、`Compress-Archive` 产生的目录条目、`-main` 后缀、manifest 漂移）。校验器一次返回全部错误，不做「第一个错就停」。

`test/package.test.mjs` 共 34 项 = 6 项正向/结构断言 + 28 项坏包。

### 4.1 票面要求的四种（报错原文）

```
### ① 多一层目录 → ok=false
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist/inner/capability-main.js（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist/inner/isolated.js（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist/inner/lists-bundle.js（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist/inner/manifest.json（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist/inner/worker.js（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- 缺少顶层 manifest.json：宿主要求条目名恰好是「moekoe-multi-playlist/manifest.json」
```

```
### ② 缺 manifest.json → ok=false
- 缺少顶层 manifest.json：宿主要求条目名恰好是「moekoe-multi-playlist/manifest.json」
```

```
### ③ manifest 引用资源缺失 → ok=false
- manifest 引用的资源不在包内：missing-worker.js
```

```
### ④ 混入 .txt → ok=false
- ZIP 内出现不允许的扩展名：moekoe-multi-playlist/capability-bridge.txt（.txt 不是运行时文件）
```

```
### ④ 混入 .mjs → ok=false
- ZIP 内出现不允许的扩展名：moekoe-multi-playlist/build-worker.mjs（.mjs 不是运行时文件）
```

（④ 拆成 `.txt` 与 `.mjs` 两条独立用例：前者对应散落的构建输入，后者对应构建脚本本身，报错里的扩展名不同，覆盖的是两个分支。）

### 4.2 额外覆盖的 24 种（报错原文）

```
### ⑤ manifest_version=2 → ok=false
- manifest_version 必须是 3，实际：2（宿主会直接拒绝）
```

```
### ⑥ 多余 .js → ok=false
- ZIP 内出现不允许的文件：extra.js（只允许 manifest.json、worker.js、lists-bundle.js、isolated.js、capability-main.js）
```

```
### ⑦ 零字节文件 → ok=false
- ZIP 内出现零字节文件：moekoe-multi-playlist/isolated.js
```

```
### ⑧ 路径穿越 → ok=false
- ZIP 条目名含绝对路径或 .. 路径穿越：moekoe-multi-playlist/../evil.js
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist/../evil.js（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 内出现不允许的文件：../evil.js（只允许 manifest.json、worker.js、lists-bundle.js、isolated.js、capability-main.js）
```

```
### ⑨ 绝对路径 → ok=false
- ZIP 条目名含绝对路径或 .. 路径穿越：/evil.js
- ZIP 顶层目录不唯一：、moekoe-multi-playlist（宿主只安装第一个含 manifest.json 的目录）
- 缺少顶层 manifest.json：宿主要求条目名恰好是「<插件目录>/manifest.json」
```

```
### ⑩ 反斜杠条目名 → ok=false
- ZIP 条目名使用反斜杠：moekoe-multi-playlist\capability-main.js（Windows 压缩工具的常见产物，宿主按 / 切分，会认不出目录）
- ZIP 条目名使用反斜杠：moekoe-multi-playlist\isolated.js（Windows 压缩工具的常见产物，宿主按 / 切分，会认不出目录）
- ZIP 条目名使用反斜杠：moekoe-multi-playlist\lists-bundle.js（Windows 压缩工具的常见产物，宿主按 / 切分，会认不出目录）
- ZIP 条目名使用反斜杠：moekoe-multi-playlist\manifest.json（Windows 压缩工具的常见产物，宿主按 / 切分，会认不出目录）
- ZIP 条目名使用反斜杠：moekoe-multi-playlist\worker.js（Windows 压缩工具的常见产物，宿主按 / 切分，会认不出目录）
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist\capability-main.js（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist\isolated.js（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist\lists-bundle.js（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist\manifest.json（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 条目不是「一层插件目录 + 文件名」两层结构：moekoe-multi-playlist\worker.js（宿主只认 parts.length === 2 且 parts[1] === manifest.json）
- ZIP 顶层目录不唯一：moekoe-multi-playlist\capability-main.js、moekoe-multi-playlist\isolated.js、moekoe-multi-playlist\lists-bundle.js、moekoe-multi-playlist\manifest.json、moekoe-multi-playlist\worker.js（宿主只安装第一个含 manifest.json 的目录）
- 缺少顶层 manifest.json：宿主要求条目名恰好是「<插件目录>/manifest.json」
```

```
### ⑪ 条目名重复 → ok=false
- ZIP 条目名仅大小写不同：moekoe-multi-playlist/worker.js / moekoe-multi-playlist/worker.js（Windows 上是同一个文件）
- ZIP 条目名重复：moekoe-multi-playlist/worker.js
```

```
### ⑫ 仅大小写不同 → ok=false
- ZIP 条目名仅大小写不同：moekoe-multi-playlist/Worker.js / moekoe-multi-playlist/worker.js（Windows 上是同一个文件）
- ZIP 内出现不允许的文件：Worker.js（只允许 manifest.json、worker.js、lists-bundle.js、isolated.js、capability-main.js）
```

```
### ⑬ 两个顶层目录 → ok=false
- ZIP 顶层目录不唯一：another-plugin、moekoe-multi-playlist（宿主只安装第一个含 manifest.json 的目录）
- 缺少顶层 manifest.json：宿主要求条目名恰好是「<插件目录>/manifest.json」
```

```
### ⑭ 顶层以 -main 结尾 → ok=false
- ZIP 顶层目录名以 -main 结尾：moekoe-multi-playlist-main（宿主会执行 replace(/-main$/, '')，安装目录名会变成别的）
```

```
### ⑮ host_permissions → ok=false
- manifest 不得声明 host_permissions（本版不需要任何主机权限）
```

```
### ⑯ web_accessible_resources → ok=false
- manifest 不得声明 web_accessible_resources（本版不向页面暴露资源）
```

```
### ⑰ moekoe_native_hosts → ok=false
- manifest 不得声明 moekoe_native_hosts（会触发宿主本地进程校验）
```

```
### ⑱ permissions 多余 → ok=false
- permissions 必须恰好是 ["storage"]，实际：["storage","tabs"]
```

```
### ⑲ 缺中文 description → ok=false
- manifest 缺少中文 description（管理器插件列表显示的就是它）
```

```
### ⑳ name/version 不符 → ok=false
- manifest 的 name 必须是「多播放列表」，实际："MoeKoe writable bridge prototype"
- manifest 的 version 必须是 1.0.0，实际："0.0.1"
```

```
### ㉑ manifest 非法 JSON → ok=false
- manifest.json 不是合法 JSON：Unexpected end of JSON input
```

```
### ㉒ 账号痕迹 → ok=false
- 文件内容含疑似账号或凭据痕迹：moekoe-multi-playlist/worker.js 命中「Bearer 令牌」
```

```
### ㉓ 远程 URL → ok=false
- 文件内容含远程 URL：moekoe-multi-playlist/isolated.js（本版不得引入远程脚本或远程资源）
```

```
### ㉔ 非 ZIP → ok=false
- 包不是有效的 ZIP：找不到 EOCD 结束记录
```

```
### ㉕ CRC 损坏 → ok=false
- ZIP 结构损坏：moekoe-multi-playlist/capability-main.js 的 CRC/解压校验失败（invalid bit length repeat）
- ZIP 结构损坏：中央目录声明 5 个条目，实际解出 4 个
- manifest 引用的资源不在包内：capability-main.js
- ZIP 缺少必需文件：capability-main.js
```

```
### ㉖ 目录条目 → ok=false
- ZIP 内存在目录条目：moekoe-multi-playlist/（本包只放文件条目）
- ZIP 内出现不允许的文件：（只允许 manifest.json、worker.js、lists-bundle.js、isolated.js、capability-main.js）
- ZIP 内出现零字节文件：moekoe-multi-playlist/
```

```
### ㉗ 空 ZIP → ok=false
- ZIP 内没有任何条目
```

## 5. README 覆盖的小节

`prototypes/version-adapter/README.md` 已整体重写为中文产品说明（原 89 行原型说明被替换），小节如下：

1. 兼容范围（1.7.2 / 前端脚本 `index-8oha73DT.js` / 指纹 `5a10f849…` 失配即拒绝 / `file://` 主窗口 / 两条 matches / 只有 storage）
2. 安装（管理器安装、手动解压到 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\`、装完刷新、替换先备份、生成与校验命令）
3. 五个列表与使用规则（列表本身、添加、来源冲突、浏览/点播/整理、播放模式、首次接入、失败）
4. 调试（`data-ready`/`data-view`/`data-failed`/`data-waiting`/`data-probe`/`data-menu`，以及「插件不写 console」）
5. 禁用与卸载（恢复原生界面、卸载丢数据）
6. 数据风险：本版没有导入导出（存在扩展自己的 `chrome.storage`，卸载即丢，按账号分区，不提供跨账号复制）
7. 未验证项与宿主行为边界（托盘/缩略图、实体媒体键、真实云盘鉴权与文件权限、在途云盘请求切账号后仍开播、宿主原生「下一首播放」、未在真实客户端安装）
8. 测试（12 文件 188 项 / 14 文件含 Electron / test:all 是人工维护清单 / 需要 `MOEKOE_TEST_ELECTRON` / package.test.mjs 34 项）
9. 生成物与打包（三条 build 的输入输出、手写源文件、用 `git hash-object` 判定新鲜度、ZIP 只放五个文件、可复现说明）

每一条功能描述都能在 `docs/requirements/limited-v1-scope.md` 找到出处；找不到出处的（真实托盘/媒体键/云盘鉴权/在途请求）一律放进第 7 节「未验证项」，没有写成已验证。

## 6. 测试数字

| 命令 | 文件数 | 项数 | pass | fail | skip | exit |
| --- | --- | --- | --- | --- | --- | --- |
| `npm test` | 12 | 188 | 188 | 0 | 0 | 0 |
| `npm run test:all` | 14 | 251 | 238 | 0 | 13 | 0 |

`test:all` 是人工维护的显式文件名清单；本票把 `test/package.test.mjs` 手工加进了 `test` 与 `test:all` 两处，`npm test` 从 11 文件/154 项变成 12 文件/188 项，`test:all` 从 13 文件变成 14 文件。

`test:all` 需要 `MOEKOE_TEST_ELECTRON` 指向复制运行时的 `MoeKoe Music.exe`；缺变量时 `prepare-runtime.test.mjs:11` 明确失败而不是跳过。它带 `--test-concurrency=1` 串行跑（多个 Electron 场景共用同一份复制运行时）。

13 项 skip 全部来自 `test/mv3-session.test.mjs:882` 的 `retiredPending` 场景（插件待播已取消，场景保留为历史记录），与 7a 基线一致。

## 7. 发现的问题（本票不修，交主代理决定是否另开票）

1. **宿主解压存在 zip-slip**（`electron/extensions/extensionManager.js:372-391`）：解压循环用 `entryName.startsWith(pluginEntry + '/')` 过滤，然后 `relativePath = entryName.substring(pluginEntry.length + 1)`、`path.join(targetDir, relativePath)`，**既没有 `..` 归一化，也没有 `path.resolve(targetPath).startsWith(targetDir)` 这类兜底校验**。一个条目名为 `moekoe-multi-playlist/../../x.js` 的 ZIP 会把文件写到插件目录之外。这是**宿主的缺陷，不是本插件的**，本票不改宿主。就本插件而言：`verify-package.mjs` 已经拒绝路径穿越条目（`..`、绝对路径，见第 4.2 节用例 ⑧ ⑨，各有测试），所以**本插件自己产出的包不会触发它**——但这只保住了本插件自己的包。用户若把**别的**恶意 ZIP 交给宿主安装，本插件管不了，宿主也不会拦，这不属于本插件范围，此处仅记为**宿主风险**。
2. **宿主只认第一个命中的 manifest 条目**（同文件 `:328`）：`parts.length === 2 && parts[1] === 'manifest.json'` 命中即 break，包里若有多个候选目录，装哪个取决于条目顺序。本包结构固定不会触发，但这是分发时的隐性风险。
3. **宿主会静默改写安装目录名**：`:360` 的 `pluginEntry.replace(/-main$/, '')`。顶层目录若叫 `xxx-main`，安装目录就变成 `xxx`，与 ZIP 里看到的目录名不一致。校验器因此禁止 `-main` 结尾（用例 ⑭）。
4. **测试脚手架与复制运行时是硬耦合**：`test/mv3-session.test.mjs:53` 用 `validateEntry(copiedApp, fs.readFile('test/mv3-electron.cjs'))` 要求复制运行时里的 `resources/app/index.cjs` 与仓库的 `test/mv3-electron.cjs` **逐字节相同**。本票把 manifest 的 `name` 改成「多播放列表」后必须同步 `test/mv3-electron.cjs:65` 的期望扩展名，同步之后就**必须重新刷新复制运行时的 `index.cjs`**，否则 34 个 mv3 场景全部红，报错是 `Refresh the isolated test entry before running`（不会提示「你改了期望名」）。已刷新，但这是隐性的手工步骤，未来改这个文件的人会再踩一次。

另外记录：7a 与 6 的证据文档里 `loadedName` 仍是旧名 `MoeKoe writable bridge prototype`，那是当时的实测记录，历史证据不改写；插件更名发生在 7b。

## 8. 未做到 / 边界

- **没有真实安装**：没有把 ZIP 装进 `E:\酷狗音乐概念版\` 的客户端，没有在真实 1.7.2 里验证加载、指纹核对、面板与菜单。这是 7c。
- **没有上架、Release、推送**：本票不 push、不建 PR、不做任何 `gh` 写操作。
- **没有改产品功能代码**：`git diff --name-only ad7044d..HEAD` 共 8 个文件——本票新增的 3 个（`build-package.mjs`、`verify-package.mjs`、`test/package.test.mjs`）、改动的 3 个（`package.json` 脚本与测试清单、`mv3-writable/manifest.json` 元数据、`test/mv3-electron.cjs` 一行期望名）、以及 2 个文档（本文件与 `prototypes/version-adapter/README.md`）。也就是说**运行时与产品逻辑文件一个都没动**：`adapter.mjs`、`list-store.mjs`、`isolated-lists.mjs`、`menu-lists.mjs`、`isolated.js`、`worker.js`、`lists-bundle.js`、`capability-main.js` **一个字节都没改**，所以第 2 节的 blob 对照同时也是「生成物没被本票动过」的证明。
- ZIP 外的分发包形态（签名、更新源、商店元数据）不在本票范围。

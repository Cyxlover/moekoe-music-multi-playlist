# MoeKoe Music 独立插件：架构研究与后续计划

研究日期：2026-11-14（Asia/Shanghai）。本阶段仅分析与文档整理。

## 结论与证据边界

可以以官方 moekoe-helper 为参考，开发独立的 Manifest V3 插件。模板已有配置、消息、页面角标的最小闭环，但不提供多播放列表功能。涉及主程序播放队列读写时，必须先确认接口；本次没有验证出可供扩展直接调用的公开队列切换 API。

**本地实际情况**：`F:\MoeKoe Music plugin` 在本阶段开始时只有 `AGENTS.md` 和 `docs/agents/{issue-tracker,triage-labels,domain}.md`，这四份文件均已阅读；没有 manifest、background、content、popup、package.json 或应用功能源码，也没有本地模板版本可核对。Git 远程是 `Cyxlover/moekoe-music-multi-playlist`，main 尚无提交。用户随后明确选择“先按官方 moekoe-helper 模板研究，保留当前目录”。因此，下述模板分析来自官方远程快照，**不是当前本地仓库的已实现功能**。

本次没有安装插件、启动或修改 MoeKoe Music，没有执行插件功能测试，没有创建远程任务、提交、推送、部署或发布。

证据标识：

- **源码确认**：在下列固定提交中读到实现，属于静态证据。
- **文档说明**：官方文档所描述的规范或操作，仍须在目标客户端核验。
- **方案建议**：后续设计方向，尚未实现。
- **待验证**：缺少目标客户端实测或稳定接口契约，不作完成承诺。

## 1. 研究基线与来源

官方模板固定提交：[`0250bb2`](https://github.com/MoeKoeMusic/moekoe-helper/commit/0250bb2aa89fac68ab3feecfc262519ae85d7832)，manifest 中插件版本为 1.2.0。完整读取了 README.md、manifest.json、background.js、content.js、popup.html、popup.js；icons/ 三张 PNG 只核查目录与引用，不包含功能代码，未做视觉检查。

主程序 main 固定提交：[`b548261`](https://github.com/MoeKoeMusic/MoeKoeMusic/commit/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4)。另核对 [v1.7.2](https://github.com/MoeKoeMusic/MoeKoeMusic/releases/tag/v1.7.2) 对应提交 `4dac953bb3b6833625908ccdc946c8898a78ddfa`：本报告引用的 extensionManager、extensionIPC、extensions、nativeHostManager、utils、preload、main、apiService、kugouApiService、createRequest、createServer、ExtensionManager.vue 的文件对象与 main 相同。package.json 不完全相同，故不把 main 所有内容视为 release 的内容；两个 package 都标记主程序版本 1.7.2，均声明 Electron 范围 ^42.11.18。**实际安装包的 Electron/Chromium 版本未测，依赖范围不是运行版本证明。**

已读取的主程序相关文件：package.json、electron/main.js、electron/appServices.js、electron/defaultSettings.json、electron/preload.cjs、electron/extensions/ 下的五个 JS、electron/services/apiService.js、electron/services/kugouApiService.js、electron/util/kugouapi/createRequest.js、createServer.js、plugins/extensions/README.md、src/views/Settings.vue、src/components/ExtensionManager.vue、src/utils/request.js、src/stores/musicQueue.js、src/components/player/SongQueue.js。模板六个核心文本文件已完整读取；主程序按相关函数和调用链审查，不声称对每个主程序文件逐行审计。

官方教程的逐项摘记、Chromium 限制及文档疑点见 [官方文档研究](official-plugin-docs.md)。

主要原始资料：

- [基础插件教程](https://music.moekoe.cn/guide/basic-plugin-development.html)
- [进阶插件教程](https://music.moekoe.cn/guide/advanced-plugin-development.html)
- [迁移到 1.7.2+](https://music.moekoe.cn/guide/migrate-plugin-to-1.7.2.html)
- [官方调试说明](https://music.moekoe.cn/debug-mode.html)
- [官方 WebSocket API](https://music.moekoe.cn/websocket-api.html)
- [Electron 扩展支持范围](https://www.electronjs.org/docs/latest/api/extensions)
- [Chrome 内容脚本](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
- [Chrome 扩展 Worker 生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)

## 2. 插件运行架构

### 2.1 主程序如何承载插件（源码确认）

1. 主程序启动时先等待插件系统初始化，再创建主窗口，以避免初次加载漏注入内容脚本。
2. 扩展管理器扫描插件目录中的子目录，读取 manifest，检查相关权限，通过 `session.defaultSession.extensions.loadExtension(path, {allowFileAccess: true})` 加载解包扩展。
3. 主窗口加载后，Chromium 按 manifest 执行 content_scripts；后台按 MV3 service_worker 声明运行。
4. 插件管理器根据 action.default_popup 及文件是否存在显示入口；点击入口后，主程序创建独立 BrowserWindow，加载 `chrome-extension://<运行时扩展ID>/<popup路径>`。这与普通 Chrome 浏览器工具栏弹窗的承载方式不同。
5. “刷新插件”会卸载、重新加载扩展；该管理操作没有同步刷新所有现有页面，内容脚本需要另行刷新页面或重启客户端才能可靠重新注入。

来源：[启动顺序](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/main.js#L48-L67)、[加载器与目录](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/extensions/extensionManager.js#L15-L72)、[弹窗承载](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/extensions/extensionIPC.js#L211-L261)、[刷新入口](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/ExtensionManager.vue#L332-L354)。

### 2.2 模板的消息与数据流（源码确认）

```mermaid
flowchart LR
    P["popup.html + popup.js"] -->|"get-state / save-settings / reset-settings"| B["background.js：Service Worker"]
    B -->|"读取、保存 helperDemoSettings"| S["chrome.storage.local"]
    S -->|"storage.onChanged"| C["content.js：页面隔离世界"]
    C -->|"添加、更新、移除角标"| D["MoeKoe 页面 DOM"]
    C -->|"report-page"| B
    B -->|"settings + 最近页面状态"| P
```

对应消息的完整名称：

- `helper-demo:get-state`：后台返回设置和 latestPageState。
- `helper-demo:save-settings`：规范化 enabled/badgeText 并保存。
- `helper-demo:reset-settings`：恢复默认设置。
- `helper-demo:report-page`：内容脚本上报 title、URL、hasAppRoot；后台补充时间与可能存在的 sender.tab.id。

这些是**模板自己定义的消息协议**，不是 MoeKoe Music 的官方音乐控制 API。[来源：background.js](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/background.js)。

## 3. 五个核心文件的职责

| 文件 | 实际职责 | 已确认的限制 |
| --- | --- | --- |
| manifest.json | MV3 清单；声明 Worker、内容脚本、弹窗、图标、storage 权限及 MoeKoe 自定义元信息 | minversion 为 null；没有 host_permissions 或 moekoe_permissions；广泛页面匹配不是后台网络权限的替代品 |
| background.js | onInstalled 初始化设置；处理四类消息；读写本地设置；维护最近页面状态 | 没有 DOM；latestPageState 仅在内存，Worker 结束即可丢失；不是永久运行的服务 |
| content.js | document_end 注入；读配置；创建页面角标；监听配置变化；上报页面标题等 | 默认 ISOLATED；只在 init 检查歌词/视频 hash；没有监听路由变化；上报不代表持续播放器状态 |
| popup.html | 360px 宽设置面板；开关、文案、状态、保存和重置按钮；加载 popup.js | 是界面结构和样式，没有内联 JS 或播放列表实现 |
| popup.js | 绑定按钮；向后台发消息；显示设置和最近页面信息；处理 runtime.lastError | 仅初始化时读取一次最近状态，没有持续订阅；默认设置定义与其他脚本重复 |

来源：[manifest.json](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/manifest.json)、[background.js](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/background.js)、[content.js](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/content.js)、[popup.html](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/popup.html)、[popup.js](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/popup.js)。

其他源码观察，作为后续开发注意点，本阶段不修复：

- 角标 ID 固定，并先查重，降低重复 DOM 节点风险；但脚本重复执行后的监听器生命周期没有成套清理机制。
- #app 检测只证明元素存在，不证明 Vue/Pinia 或播放器已就绪。
- 最近状态是全局一份，多窗口可能互相覆盖；tabId 允许为 null。
- 配置读取与写入封装没有检查 storage 回调里的 runtime.lastError，不能仅凭 Promise resolve 证明存储成功。
- popup 渲染标题和 URL 前做了 HTML 转义。后续新增来自外部的数据也要保持明确的文本/HTML边界。
- `chrome.storage.local` 与播放器网页 localStorage 属于不同存储，不可据此推断已接入主程序播放队列。[源码同上；Worker 生命周期见 Chrome 官方资料。]

## 4. API、权限与版本兼容

### 4.1 可确认的 API 分层

| 层次 | 可核对的接口 | 使用边界 |
| --- | --- | --- |
| Chromium 扩展 | 模板使用 chrome.storage.local、storage.onChanged、runtime.sendMessage、onMessage、onInstalled、lastError | 模板源码确认使用；Electron 官方仅承诺部分 Chrome API，仍需在目标客户端验证整个闭环 |
| 页面/扩展窗口 preload | window.kugouapi.request(path, payload)、getDevice()；window.electronAPI.getApiModeUrl() | 在加载该 preload 的页面 MAIN 世界和插件 BrowserWindow 中有源码定义；普通 ISOLATED 内容脚本和 Worker 不可假定直接访问 |
| 本地 HTTP/WS | API 模式服务；WS welcome、lyrics、playerState，control 的 toggle/next/prev | 要求服务开启、端点有效；不是任意队列管理协议 |
| Native Host | moekoe_native_hosts 声明；electronAPI.nativeHost.getStatus/send/onMessage | 进阶功能；经用户在内置管理器授权，由隐藏扩展 bridge 页连接；不是 chrome.runtime.connectNative 的同名替代承诺 |

来源：[preload](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/preload.cjs)、[API IPC](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/kugouApiService.js)、[WS实现](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/apiService.js)、[NativeHost](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/extensions/nativeHostManager.js)、[Electron官方支持表](https://www.electronjs.org/docs/latest/api/extensions)。

注意：`generateNewDevice` 虽被 preload 暴露，主进程会拒绝来自扩展页面的设备重置；不把“存在方法”视为“插件获准执行”。[来源](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/kugouApiService.js)。

### 4.2 kugouapi.request 的源码契约

源码将路径去掉查询串后转换成 API 模块名，例如斜杠转换为下划线，再调用捆绑的 kugoumusicapi 模块。参数来自路径查询参数和 payload.params；认证 cookie 合并设备信息、URL cookie、payload.cookie 以及 headers.authorization / headers.Authorization 的内容。**调用存在不证明某个具体路径存在，也不证明自动继承当前登录态。**

正常返回模块的结果；找不到模块时返回包含 status:404、body、cookie、headers 的对象；模块抛错时 catch 后直接返回 e。路径解析等发生在 try 之外的错误仍可能导致 IPC reject。因此调用方需要同时处理异常和返回对象中的失败，不能统一假设 Axios 风格、response.data 或成功 Promise 即业务成功。

认证如何取得、哪些 cookie/设备字段适用于具体功能、结果对象能否完整跨 IPC 序列化、业务接口是否需要登录，均须后续验证。本阶段没有读取用户 token 或执行账户操作。

来源：[createRequest.js](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/util/kugouapi/createRequest.js)、[主程序自己注入认证的方式](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/utils/request.js)。

### 4.3 1.7.2 兼容重点

1. 官方 v1.7.2 发布说明明确提示插件接口发生变化。不能把旧版 localhost:6521 服务、旧认证/数据返回方式当成新版契约。
2. 内置 kugouapi IPC 与对外 HTTP/WS API 模式是两条路径；内置 IPC 调用不等于 HTTP 服务已开启。
3. getApiModeUrl() 源码返回 {http, ws}，API 模式关闭时返回 null。源码默认服务为 127.0.0.1:6520、WS 路径 /moekoe，但设置可变；返回端点本身也不能证明服务正在监听。
4. permissions/moekoe_permissions 中 moekoe:apiMode 会参与设置检查；API 模式为 auto 时，主程序在启动扫描到需要该权限的扩展后启动服务。关闭时该权限检查不通过。只安装或热重载不保证触发同样的启动流程，需列入重启验证。
5. 若最终功能依赖 1.7.2 新增能力，应声明适当 minversion 并实测最低版本。当前模板 minversion:null 只是未声明下限，不代表兼容所有版本。已读管理器 UI 会显示版本过低警告，不能把这一字段视为所有加载路径的强制拦截。
6. manifest.plugin_id 是业务标识；Chromium 运行时 extension.id 是另一标识。后续应设独立、稳定的 plugin_id，不沿用模板业务 ID；插件目录或身份变化后的存储连续性待测。

来源：[发布说明](https://github.com/MoeKoeMusic/MoeKoeMusic/releases/tag/v1.7.2)、[端点获取](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/main.js#L363-L373)、[启动扫描](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/main.js#L103-L111)、[权限解析](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/extensions/utils.js)、[管理界面](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/ExtensionManager.vue)。

### 4.4 执行世界与权限设计

- **源码/规范确认**：模板没有 world 字段，Chrome 默认是 ISOLATED。它能操作共享 DOM 并访问允许的扩展 API，但不能直接读取页面世界的 kugouapi、electronAPI 或 Vue 对象。MAIN 脚本能进入页面世界，但不能假定同样具有 chrome.runtime 等扩展接口。[Chrome内容脚本规范](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
- **待验证的方案**：若功能确实需要页面 preload API，可考虑 ISOLATED 内容脚本 ↔ 经白名单校验的 DOM/postMessage 桥 ↔ MAIN 适配层，或者由带 preload 的扩展页面承担调用。必须在目标 Electron 实测 world、桥、生命周期和消息字段；不直接复制把 MAIN 与 chrome.runtime 混用的示例。
- **已确认的模板权限**：只有 permissions:["storage"]；content_scripts.matches 为 `<all_urls>`、run_at 为 document_end；icons/* 是 web_accessible_resources；没有后台网络 host_permissions。
- **方案建议**：先以实现功能所需的最小权限设计；静态内容注入匹配、后台跨源访问 host_permissions、MoeKoe 自定义权限分别评估；不能因模板使用 `<all_urls>` 就默认新插件也需要这么广。
- **MV3 约束**：Worker 不访问 DOM、不依赖 localStorage 或永久全局变量；popup 采用本地外部 JS。后续新增脚本和远程资源需遵守 MV3 CSP，并核对宿主实际行为。插件不因运行于 Electron 就直接获得 require/fs/child_process。[Worker文档](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)、[MoeKoe窗口配置](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/extensions/extensionIPC.js#L220-L239)

## 5. 如何在内置管理器安装、测试与调试

以下是**后续人工/联调流程**，本阶段没有实际执行安装或修改客户端。

### 5.1 本地目录方式

1. 先确认目标客户端版本，并备份已有插件数据和同名插件目录。
2. 打开 MoeKoe Music → 设置 → 插件（部分版本称插件管理）→ 打开插件目录。
3. 将独立插件文件夹放入该目录，文件夹根部直接有 manifest.json。
4. 点击刷新插件，检查是否出现在已安装列表、是否成功加载以及权限/最低版本提示。
5. 对内容脚本，再刷新播放器页面或完整重启客户端；不能仅以列表出现认定注入成功。
6. 对声明 action.default_popup 的插件，点击打开弹窗验证界面。

实际目录以管理器打开结果为准：**正式客户端**源码使用 app.getPath('userData')/extensions；**主程序开发模式**才使用源码仓库的 plugins/extensions。不能要求用户修改主程序安装目录或重建播放器。[路径与加载源码](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/extensions/extensionManager.js#L15-L18)

### 5.2 ZIP 方式

通过设置 → 插件 → 安装插件选择 ZIP。已确认安装器寻找**恰好一级目录下**的 manifest，结构应为：

```text
moekoe-music-multi-playlist.zip
└─ moekoe-music-multi-playlist/
   ├─ manifest.json
   ├─ background.js
   ├─ content.js
   ├─ popup.html
   ├─ popup.js
   └─ icons/
```

上面只是将来包结构的示意，当前没有生成包。ZIP 根直接放 manifest 或再嵌套两层不符合已读安装器逻辑。同名目标目录会先被替换，失败路径还会清理解压目录，故开发时应保留仓库源码并先备份，避免把客户端插件目录作为唯一副本。本阶段限制“不删除现有文件”，因此没有调用这些安装/卸载操作。[安装器源码](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/extensions/extensionManager.js#L315-L411)

### 5.3 三处调试上下文

| 上下文 | 检查内容 | 操作与证据状态 |
| --- | --- | --- |
| 播放器页面 / content.js | Console错误、角标DOM、实际URL/hash、主窗口/附属窗口、页面MAIN与隔离世界区分 | 官方调试页给出 Windows/Linux Ctrl+Shift+I，macOS Command+Option+I；当前客户端快捷键未实测 |
| 插件 popup | popup.js 异常、runtime.lastError、消息响应、按钮与设置 | 先打开插件弹窗，再尝试该窗口开发者工具；是否可直接用快捷键打开需实测，不假定管理器已有“检查Worker”按钮 |
| background Worker | 安装事件、消息处理、存储结果、休眠重启 | 官方文档支持用 --remote-debugging-port=9222 开启远程调试；后续需确认目标客户端能枚举扩展 Worker 目标，不把 Chrome 的 chrome://extensions 当成 MoeKoe 内置页面 |

主进程日志可辅助诊断加载与 manifest 错误；官方调试页示例 Windows 路径是 `C:\Users\<YourUsername>\AppData\Roaming\moekoemusic\logs\main.log`。版本、便携配置或启动参数可能改变 userData，实际位置应现场确认。源码也暴露 openLogPath/exportLog；这不代表模板 popup 已提供日志按钮。[官方调试说明](https://music.moekoe.cn/debug-mode.html)、[preload](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/preload.cjs#L43-L48)

### 5.4 最小联调清单（全部待执行）

- [ ] 记录目标 MoeKoe、Electron/Chromium、OS、网络模式及 API 模式版本信息。
- [ ] 不改主程序，安装原版模板，确认 manifest 和 Worker 加载。
- [ ] 主窗口角标出现；歌词/视频窗口不出现；hash 路由切换符合期望。
- [ ] popup 能读取状态；修改开关/文案后 content 同步；恢复默认生效。
- [ ] 关闭再开 popup、刷新页面、完整重启后检查设置持久化和临时状态语义。
- [ ] Worker 被终止/唤醒后仍可响应；不把空 latestPageState 当配置损坏。
- [ ] 改动脚本后执行“刷新插件 + 刷新页面/重启”，确认无旧监听器、旧DOM残留。
- [ ] 明确区分断网、未登录、API模式关闭、未知API路径、消息无响应、storage失败。
- [ ] 若选择 MAIN/ISOLATED 桥，验证双向通信、字段白名单、响应关联和超时。
- [ ] 若选择 API 模式，验证首次安装/重启/关闭/自动模式、实际 HTTP/WS 端点与权限。
- [ ] 插件升级、独立 plugin_id、目录变化后的存储兼容性另列迁移验收。
- [ ] 功能代码完成后再设计有意义的测试，不为这次文档研究伪造运行结果。

## 6. 播放列表能力的证据边界

仓库名字表达开发方向，不足以确定“多个列表”是收藏歌单、多个本地快照，还是主程序可切换的多条播放队列。

源码内的 `src/stores/musicQueue.js` 确实定义了 Pinia 的 queue、addSong、setQueue、getQueue、removeSong、clearQueue；`SongQueue.js` 会操作这个队列。但它们是**播放器内部模块**，没有在已读 preload 或 WS 协议中被导出为插件公共 API。读到 setQueue 的源码，不等于插件可调用 window.setQueue，也不证明直接改网页 localStorage 会同步当前内存队列。

后续只有在用户指定功能后，才决定是否需要队列操作。若需要，应先做最小能力验证，再决定可接受的适配层；若只能依赖内部 Vue/Pinia 结构或 DOM 自动化，必须如实说明版本脆弱性。找不到可靠入口时，说明能力缺口或缩小功能，不修改主程序填补缺口。

来源：[musicQueue.js](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/stores/musicQueue.js)、[SongQueue.js](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/SongQueue.js)、[preload](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/preload.cjs)、[WS](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/apiService.js)。

## 7. 后续开发计划（用户指定功能后启动）

| 阶段 | 工作 | 完成标准 |
| --- | --- | --- |
| 需求明确 | 明确列表类型、列表切换行为、播放进度/当前曲目保留、排序、存储、入口、账户关联和数据丢失预期 | 用户认可具体功能及验收例子；不依据仓库名自行扩展需求 |
| 模板基线 | 用户允许进入实现阶段后，选定模板快照导入本仓库；设置独立 plugin_id、名称、版本和最低支持版本 | 原版消息/存储闭环在目标客户端通过；仍不修改主程序 |
| 能力验证 | 仅针对需要的 API，验证执行世界、认证、返回值、播放器读取/写入入口 | 每个拟用接口有 owning source 和最小实测记录；未知能力不进入功能承诺 |
| 方案与规格 | 设计 UI、数据结构/版本迁移、消息协议、持久化及宿主适配边界 | 将插件自有数据和播放器内部状态区分；权限需求明确；说明版本兼容范围 |
| 最小功能 | 先实现一条端到端用户流程，再扩展边界场景 | 正常流程、消息失败、存储失败、重载/重启均符合验收 |
| 验收与交付 | 执行目标版本/窗口/主题/路由矩阵，整理安装调试说明 | 用户功能验收通过；部署、市场上架、Release、推送须后续明确授权，本阶段不执行 |

建议的模块边界是：popup 处理用户输入，background 处理插件消息和持久化，content 处理页面UI和生命周期，额外宿主适配层集中处理经验证的 MoeKoe 能力。是否增加 bridge、独立HTML或其他文件，由功能决定，不在当前阶段预建功能代码。

## 8. 本阶段交付与未完成验证

已交付：

- 本报告：官方模板核心文件分析、主程序加载链路、API/权限/版本边界、安装调试步骤和后续计划。
- [官方文档研究](official-plugin-docs.md)：三份官方教程及 Chrome/Electron 规范的补充证据。
- 根目录 AGENTS.md：保留已有技能路由，补充项目边界、证据要求及确认过的工程约束。

未完成且明确待验证：本地实际模板（当前无源码）、用户安装的客户端及运行版本、模板消息/存储/注入实测、MAIN/ISOLATED桥、具体音乐API与认证、多播放列表的宿主能力、Worker远程调试入口、升级存储兼容性。

研究结论足以进入功能需求讨论；不把静态分析当成已运行通过。等待用户指定插件功能。


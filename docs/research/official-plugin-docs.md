# MoeKoe Music 官方插件文档研究

研究日期：2026-11-14。本文只记录官方文档、官方模板和 Chromium/Electron 文档的阅读结果，没有启动 MoeKoe Music、安装插件、登录账号或执行音乐操作。客户端源码的独立静态核对见 [插件架构与计划](./plugin-architecture-and-plan.md)；本文不把教程示例等同于已验证的运行契约。

## 结论与证据等级

可以以官方 `moekoe-helper` 作为 Manifest V3 插件结构的参考；它演示配置、消息通信、DOM 角标和页面状态上报，不能据此认定已有歌单管理或播放器队列 API。音乐数据访问优先研究 1.7.2 迁移文档中的 `kugouapi.request()`。页面主世界、隔离世界、扩展页、后台 service worker 是四个不同的调用环境，必须先确定调用落在哪一层。来源：[基础教程](https://music.moekoe.cn/guide/basic-plugin-development.html)、[官方基础模板](https://github.com/MoeKoeMusic/moekoe-helper)、[迁移教程](https://music.moekoe.cn/guide/migrate-plugin-to-1.7.2.html)。

本文使用三个标记：

- **文档确认**：已看到官方文本如此描述，仍不代表目标安装版本实测可用。
- **模板静态确认**：已直接读到官方模板的字段或代码，未运行。
- **推断／待验证**：由执行环境或示例推导的实现建议，或仍需客户端验证的行为。

## 已读取的一手来源

| 来源 | 本次用途 |
| --- | --- |
| [基础插件开发](https://music.moekoe.cn/guide/basic-plugin-development.html) | MV3、manifest、插件目录、zip、弹窗 |
| [进阶插件开发](https://music.moekoe.cn/guide/advanced-plugin-development.html) | Native Host、`moekoe_permissions`、API 模式 |
| [迁移到 1.7.2+](https://music.moekoe.cn/guide/migrate-plugin-to-1.7.2.html) | 无端口请求、参数、返回值和世界隔离 |
| [调试模式](https://music.moekoe.cn/debug-mode.html) | DevTools、启动参数、默认日志位置 |
| [WebSocket API](https://music.moekoe.cn/websocket-api.html) | 状态事件、播放控制边界 |
| [Web API 入口](https://music.moekoe.cn/api-docs.html) | KuGouMusicApi 来源及稳定性说明 |
| [官方基础模板](https://github.com/MoeKoeMusic/moekoe-helper/tree/0250bb2aa89fac68ab3feecfc262519ae85d7832) | README、manifest、background、content、popup |
| [官方 Native Host 模板](https://github.com/MoeKoeMusic/moekoe-native-host-demo/tree/e1b9cd3ddbb6933a06b2b562a27ebea9a0d6d5b5) | 扩展桥接页、授权、JSON Lines |
| [Chrome content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts) | 隔离世界、DOM 通信 |
| [Chrome manifest/content_scripts](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts) | `world`、`run_at`、匹配和 frame |
| [Chrome scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting) | 程序化注入和权限 |
| [Chrome 权限声明](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions) | host_permissions 与静态脚本匹配 |
| [Chrome MV3 CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy) | 本地脚本、内联脚本和资源限制 |
| [Chrome service worker 生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) | 休眠、唤醒与状态持久化 |
| [Electron 扩展支持](https://www.electronjs.org/docs/latest/api/extensions) | 兼容范围和 API 限制 |

三篇主教程亦完整读取了站点仓库的 Markdown 原文：[basic](https://github.com/MoeKoeMusic/MoeKoeMusicWeb/blob/34b9afba534fac727b50f6108e684fd39018496b/docs/guide/basic-plugin-development.md)、[advanced](https://github.com/MoeKoeMusic/MoeKoeMusicWeb/blob/34b9afba534fac727b50f6108e684fd39018496b/docs/guide/advanced-plugin-development.md)、[migration](https://github.com/MoeKoeMusic/MoeKoeMusicWeb/blob/34b9afba534fac727b50f6108e684fd39018496b/docs/guide/migrate-plugin-to-1.7.2.md)。站点仓库 `main` 和 Native Host 模板 `master` 的 SHA 通过 `git ls-remote` 在本次研究时记录；分支和在线文档之后可能继续变化。文档不是特定客户端发行包的版本锁定说明。

## 基础插件、清单和安装

**文档确认：**插件采用 Manifest V3，入口是插件根目录的 `manifest.json`。MoeKoe 字段包括稳定业务标识 `plugin_id`、适配标识 `moekoe`、最低客户端版本 `minversion`；`permissions` 是 Chrome 扩展权限。声明 `action.default_popup` 后，管理页提供打开弹窗入口。基础教程给出的 `minversion: 1.6.6` 是示例值，不能据此推导 1.7.2 新 API 对旧版可用。来源：[基础教程](https://music.moekoe.cn/guide/basic-plugin-development.html)。

**模板静态确认：**官方基础模板的实际清单是 `version: 1.2.0`、`plugin_id: moekoe-helper-demo`、`minversion: null`、权限仅 `storage`。`content_scripts` 匹配 `<all_urls>`、运行于 `document_end`，没有声明 `world`；图标通过 `web_accessible_resources` 暴露。模板默认世界因此应按 Chromium 规则理解为 `ISOLATED`，不能直接在现有 content.js 中使用页面的 `window.kugouapi`。来源：[固定版本 manifest](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/manifest.json)、[Chrome 世界默认值](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts)。

**模板静态确认：**background 以 `chrome.runtime.onMessage` 处理配置和页面上报；配置保存在 `chrome.storage.local`，最近页面状态只在内存中。content.js 注入角标、读取存储、监听配置改变，并在初始化时跳过歌词／视频 hash 路由。它没有音乐数据适配层或跨世界桥。对 SPA 路由持续切换的生命周期还需要自行设计。来源：[background.js](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/background.js)、[content.js](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/content.js)。

**文档确认的本地安装流程：**设置 → 插件 → 打开插件目录 → 放入完整插件文件夹 → 刷新插件。zip 必须有一个顶层插件目录，且该目录下有 `manifest.json`。模板 README 另称其插件目录为 `plugins/extensions`，安装后刷新页面或重启应用；这些是相对目录说明，不应先假定实际 Windows 安装路径。来源：[基础教程安装部分](https://music.moekoe.cn/guide/basic-plugin-development.html#安装和调试)、[模板 README](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/README.md)。

### 三种权限／资源规则不能混用

`content_scripts.matches` 决定静态脚本注入哪些页面；`host_permissions` 用于扩展页／service worker 的跨源请求等目标站点权限，以及配合程序化注入；`permissions` 则声明 storage、scripting 等 API 权限。静态声明的脚本不因缺少 host_permissions 就必然不能注入，反过来 `<all_urls>` 的 content_scripts 匹配也不表示拥有全部网络请求和 API 权限。MoeKoe 的 `moekoe_permissions` 是客户端自定义的另一层。来源：[Chrome 权限声明](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions)、[MoeKoe 进阶权限](https://music.moekoe.cn/guide/advanced-plugin-development.html)。

MV3 默认扩展页 CSP 只允许打包在插件内的脚本，不允许内联 JavaScript、内联事件处理器或 eval 式执行，也不应引用 CDN 脚本。模板 popup.html 采用 `<script src="popup.js">`，这是本地独立 JS 文件；其中的 `<style>` 是 CSS，不能据此认定违反“禁止内联脚本”。MAIN 注入另受目标页面 CSP 约束。来源：[Chrome MV3 CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy)、[固定版本 popup.html](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/popup.html)、[Chrome content script CSP](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#content_security_policy)。这些是 Chromium 规则，目标客户端实际策略仍需验证。

MV3 service worker 无 DOM／window，也不是常驻后台页。Chrome 文档说明空闲后可终止、事件到来可唤醒，全局变量随终止丢失。因此持久配置和恢复状态应保存到适当存储，不能只放在 background 内存；不应把模板中的最近页面状态或进阶模板的连接变量当作永不丢失的业务状态。具体休眠时间和保持连接的行为依赖内置 Chromium 版本，不把 Chrome latest 的秒数当成目标客户端实测。来源：[Chrome service worker 生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)、[迁移教程环境说明](https://music.moekoe.cn/guide/migrate-plugin-to-1.7.2.html#在哪里可以使用)。

## 1.7.2 请求与权限边界

**文档确认：**从 1.7.2 起不应依赖旧 `http://127.0.0.1:6521`。首选页面主世界的 `kugouapi.request(path, payload?)`，不需要 API 模式或新增 MoeKoe 权限；路径从 `/` 开始，不带协议、域名和端口。结果已经解析，不是 `Response`，不可继续调用 `.json()`。`getDevice()` 另用于读取设备；`generateNewDevice()` 仅设置页可调用，插件应预期被拒。来源：[迁移教程](https://music.moekoe.cn/guide/migrate-plugin-to-1.7.2.html)。

**文档确认的参数语义：**`payload.params` 放参数，路径查询串与之合并且 params 优先；`cookie` 接受字符串或对象；`headers.Authorization`／`authorization` 被当作 Cookie 解析。设备标识由客户端补入。教程同时提醒新接口不自动继承浏览器登录 Cookie，不能把“无需额外权限”理解成“无需有效登录态”。来源：[迁移教程原文参数部分](https://github.com/MoeKoeMusic/MoeKoeMusicWeb/blob/34b9afba534fac727b50f6108e684fd39018496b/docs/guide/migrate-plugin-to-1.7.2.md#参数说明)。

**文档确认的错误描述：**结果通常为 `{status, body, cookie, headers}`，未知路径可能得到 `status: 404`；教程称请求错误可能作为对象返回。实现时要校验对象形状、传输状态和接口自己的业务错误，不能仅用 try/catch 代表成功，也不能由单个 `status === 200` 示例认定所有酷狗业务请求成功。源码静态结果见 [架构报告](./plugin-architecture-and-plan.md)；真实接口响应和登录态仍未测。来源：[迁移教程返回值](https://github.com/MoeKoeMusic/MoeKoeMusicWeb/blob/34b9afba534fac727b50f6108e684fd39018496b/docs/guide/migrate-plugin-to-1.7.2.md#返回值)。

**文档确认：**确实要 HTTP／WebSocket 时声明 `moekoe_permissions: ["moekoe:apiMode"]`，短名 `apiMode` 等价。通过主世界的 `electronAPI.getApiModeUrl()` 获取 `{http, ws}` 或 `null`，不能写死端口。默认地址示例为 HTTP `127.0.0.1:6520`、WS `/moekoe`，用户配置可以改变它。来源：[进阶教程 API 模式](https://music.moekoe.cn/guide/advanced-plugin-development.html#访问本地-api-服务-moekoe-apimode)。

| API 模式设置 | 官方文档描述 |
| --- | --- |
| `auto`（默认） | 检测到插件申请 apiMode 才启动本地服务 |
| `on` | 始终启动 |
| `off` | 服务关闭，申请该权限的插件不被加载 |

修改入口是设置 → 系统 → API模式，文档要求重启生效。故 apiMode 对申请它的插件是加载前提，不能设计成“关闭时仍加载、在插件内弹提示”的可选功能。纯数据请求不应为了沿用旧 fetch 就默认申请此权限。来源：[进阶教程](https://music.moekoe.cn/guide/advanced-plugin-development.html#客户端的行为)。

## 执行环境与桥接

| 环境 | 官方描述／可推导的边界 |
| --- | --- |
| 默认 content script（ISOLATED） | 能操作共享 DOM；无法读取页面主世界变量；支持一部分 Chrome 扩展 API |
| 页面 MAIN 脚本 | 与页面 JS 共享环境，按 MoeKoe 文档可访问 preload 暴露的 kugouapi／electronAPI；不能直接假定有扩展 runtime/storage |
| 扩展 popup／独立页 | MoeKoe 文档宣称可直接访问 preload API；扩展 API 是否可用还受客户端加载配置影响 |
| MV3 background service worker | 没有 window，不能直接调用 window.kugouapi；与页面通过扩展消息协作 |

来源：[迁移教程可用范围](https://music.moekoe.cn/guide/migrate-plugin-to-1.7.2.html#在哪里可以使用)、[Chrome content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)、[Chrome 世界规则](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts)。

**推断／建议：**保留隔离层负责扩展存储、UI 和 runtime 消息；需要页面能力时使用很窄的 MAIN 适配器，再以 DOM 事件／`window.postMessage` 跨世界。Chrome 官方给出了 postMessage 连接页面和隔离脚本的模式。消息应验证来源、类型、请求编号及允许动作；不把登录票据、任意 IPC 或任意脚本执行作为公开桥能力。若功能完全位于 popup，可先验证 popup 直接调用，避免额外桥。来源：[Chrome 页面通信示例](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#communication_with_the_embedding_page)。此处是设计建议，尚无本地实现。

**文档确认：**`chrome.scripting.executeScript` 需要 `scripting` 以及目标页面权限；MAIN 是与页面 JS 共享的世界。不能把教程的注入片段当作无需权限的通用替代方案，也不能把 Chrome 最新支持表直接等同于 MoeKoe 内置 Electron 版本。来源：[Chrome scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting)。

## Native Host 的适用范围

**文档确认：**Native Host 是本地可执行程序能力，仍以 MV3 为基础，额外使用 `moekoe_native_hosts` 和 `moekoe:nativeHost`。程序放在插件目录内，只能用相对路径，不得用绝对路径或 `../` 越界；支持 win32／darwin／linux，Windows 必须 `.exe`。用户须手动授权，插件不能自行授权。stdin/stdout 使用逐行 JSON，日志走 stderr，文档建议单条不超过 64 KB。来源：[进阶教程 Native Host 部分](https://music.moekoe.cn/guide/advanced-plugin-development.html)。

**模板静态确认：**官方进阶模板默认分支是 `master`，实际桥接文件名为 `native-bridge.html/js`。bridge 运行在 `chrome-extension://` 扩展上下文且带 preload，使用 runtime Port 连接 background，并通过 `electronAPI.nativeHost` 接主进程；这不是页面 MAIN content script。模板用 `auto_start: true`，教程示例用 false，两者是配置差异。来源：[进阶模板 manifest](https://github.com/MoeKoeMusic/moekoe-native-host-demo/blob/e1b9cd3ddbb6933a06b2b562a27ebea9a0d6d5b5/manifest.json)、[native-bridge.js](https://github.com/MoeKoeMusic/moekoe-native-host-demo/blob/e1b9cd3ddbb6933a06b2b562a27ebea9a0d6d5b5/native-bridge.js)。

**推断：**只做歌单界面、保存配置、请求内置音乐数据，不因名称叫“进阶插件”就需要 Native Host。应等出现确切的本地进程需求再引入它；它也不是自动获得主播放器内部队列控制的方式。官方 Native Host README 同样建议已有歌曲、歌词、播放状态不要塞进私有 native 通道。来源：[进阶模板 README](https://github.com/MoeKoeMusic/moekoe-native-host-demo/blob/e1b9cd3ddbb6933a06b2b562a27ebea9a0d6d5b5/README.md)。

## WebSocket 与 Web API 的已知范围

**文档确认：**WS 依赖 API 模式，消息 `{type,data}`。服务器事件包括 welcome、lyrics、playerState，后两者涉及当前歌曲、歌词和以秒计的进度。控制只列出 `toggle`／`next`／`prev`；未知命令不保证有错误回复，连接和解析失败应由调用方处理。这份协议没有“任意歌曲入队、替换队列、读取全部歌单”的承诺，不能据此设计完整多歌单播放器控制。来源：[WebSocket API](https://music.moekoe.cn/websocket-api.html)。

**文档确认：**站点 Web API 入口转向 KuGouMusicApi 文档，同时明确该 API 文档并非酷狗官方支持契约、可能变化。插件教程中的 `/playlist/detail?...` 是请求形式示例，不足以确认客户端所捆绑 API 的真实模块名、参数、分页和业务响应。实现前必须以目标版本内置模块和真实只读响应确定。来源：[Web API 入口](https://music.moekoe.cn/api-docs.html)。

## 安装调试的可操作检查

**文档确认：**Windows/Linux 用 `Ctrl+Shift+I`，macOS 用 `Command+Option+I` 打开开发者工具；启动参数可用 `--remote-debugging-port=9222`。Windows 默认日志示例为 `%APPDATA%\moekoemusic\logs\main.log`，macOS 为 `~/Library/Logs/moekoemusic/main.log`，Linux 为 `~/.config/moekoemusic/logs/main.log`。这些是官方默认路径，应先核对真实安装的 userData／日志位置。来源：[调试模式和错误排查](https://music.moekoe.cn/debug-mode.html)。

建议首次联调顺序（尚未执行）：

1. 记录实际客户端版本、安装包来源、页面 URL、内置 Electron/Chromium 版本。
2. 用官方模板验证目录／zip 加载、popup、存储与 content script 注入。
3. 分别观察 popup、ISOLATED、MAIN、background 中 API 的存在性；不在日志里输出 Cookie 或设备标识。
4. 用已核对的只读内置 API 验证请求参数与响应；分别记录未登录、已登录和错误路径。
5. 验证刷新插件、页面刷新和重启的差异；验证副窗口／歌词／视频窗口和 SPA 路由清理。
6. 仅当确需 apiMode 时，独立验证 auto/on/off 与安装后重启；仅当确需 native 时，独立验证手动授权和撤权。

以上步骤由官方安装、世界隔离和调试说明推导，不是实测记录。

## 文档冲突、示例边界与未完成验证

| 项目 | 观察与处理 |
| --- | --- |
| MAIN 结果转发 | 迁移文档把 MAIN 与插件页并列，并建议用 runtime 消息回传，容易误读为 MAIN 直接有 chrome.runtime。Chrome 官方要求页面与 content script 通过共享 DOM 通信；需要隔离脚本中转，或从扩展端使用 executeScript 的结果。不能原样套用一句示例。 |
| API 模式“手动开启” | 迁移方式表说需要用户开启，进阶文档又说默认 auto 按权限自动启动。更准确应表述为用户不得设 off，auto 或 on 可以满足条件；启动时机另须按具体版本核对。 |
| 错误与参数示例 | 教程宣称 params／Cookie／错误对象语义，但不包含全部接口业务错误；参数说明允许 params 合并，FAQ 又建议查询参数优先留在路径。应按真实模块建立最小适配契约。 |
| 旧新端口 | 6521 是旧示例，6520 是新默认示例，都不应当常量契约；使用 getApiModeUrl。 |
| minversion | 基础模板实际为 null，基础教程示例 1.6.6，新 API 模式建议 1.7.2；它们不是同一功能的最低版本承诺。 |
| WS 示例固定地址 | 正文要求动态获取端点，末尾示例仍硬编码默认地址；实现遵循动态端点说明。 |
| Electron 兼容 | Electron 官方明确只支持扩展 API 子集，不承诺任意 Chrome 扩展；latest 文档也不代表目标安装包。 |

本表来源：[迁移文档](https://music.moekoe.cn/guide/migrate-plugin-to-1.7.2.html)、[进阶文档](https://music.moekoe.cn/guide/advanced-plugin-development.html)、[基础模板 manifest](https://github.com/MoeKoeMusic/moekoe-helper/blob/0250bb2aa89fac68ab3feecfc262519ae85d7832/manifest.json)、[Chrome content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)、[Chrome scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting)、[WS 文档](https://music.moekoe.cn/websocket-api.html)、[Electron 扩展支持](https://www.electronjs.org/docs/latest/api/extensions)。

尚未完成的运行验证包括：目标客户端发行包与当前主分支是否一致、popup preload 实际暴露范围、`file://`／自定义协议注入匹配、世界桥可用性、API 模块与登录态、歌单分页和字段、队列控制入口、插件重载后的监听器清理、安装与卸载行为。上述项目未因阅读完文档而自动通过。源码层已确认和仍不明确的事项，应查看 [架构与计划](./plugin-architecture-and-plan.md)，避免把本报告中“官方说法”提升为客户端验收结论。

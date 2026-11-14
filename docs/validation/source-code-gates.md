# G1 / G2 / G3 源码能力门槛核查

日期：2026-11-14。性质：**只读静态源码核查；三个 gate 均未通过运行验证，全部功能验收未执行。** 用户反馈客户端目前不能正常显示，本轮未操作 UI、启动/刷新客户端或调用真实播放接口。

## 结论

软件源码确实实现了账号、原生在线歌曲菜单和三来源播放，但没有因此形成完整的插件公共契约。在独立 MV3 插件、不改主程序、不直接调用 Vue/Pinia 私有对象、只由官方原菜单承载的约束下，本轮没有证实能满足完整规格的新入口。

| Gate | 源码确有的能力 | 当前判定 |
| --- | --- | --- |
| G1 账号隔离 | 内部 UserInfo.userid、三种登录成功赋值、两处退出清除；登录多账号选择页会显示候选 UID | **未通过**：没有确认当前账号公共方法或登录/退出插件事件；候选 UID 不是已登录身份 |
| G2 原菜单与歌曲身份 | 首页、搜索、新歌、歌单详情的 Vue ContextMenu；菜单内部取得歌曲对象 | **存在明确缺口**：本地、云盘及队列行没有同样的官方歌曲右键入口；DOM 未输出稳定歌曲身份；没有发现插件菜单注册契约 |
| G3 完整混合队列 | 内部完整队列、三来源分派、持久快照、WS 基本控制、URL hash 解析/入队路径 | **未通过**：没有发现公开完整队列替换和三来源任意条目播放契约；URL 路径也不能静态认定实际开播 |

这些结论只针对下述版本、文件范围和所读调用链，不宣称对所有版本或所有可能路径证明“不可能”。没有模板导入、功能代码、安装、测试、打包、部署或发布。

## 1. 证据基线与搜索范围

实际资源：`E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar`，长度 44,284,535 字节，SHA256 `f7aa9df0e31b7174bbaaa43c4a0935607073abce5e8c373b9273ba7f3deaab59`。本轮在内存中读取 ASAR 头及文件段，没有解包落盘。包内 `package.json` 的 version 为 `1.7.2`。

官方对照固定为 [b54826180ff6b11b5f2e9e7672ad33b11cfd92d4](https://github.com/MoeKoeMusic/MoeKoeMusic/tree/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4)，通过 GitHub connector 读取递归树及 `src/`、`electron/` 下全部 103 个 `.vue/.js/.cjs` 文件：81 个前端文件、22 个 Electron 文件。全文做有界关键词搜索，关键 owning 函数及调用方另行阅读；不把全文搜索等同逐行审计。

实际包中的这 22 个 Electron 文件均读取并逐文件对照：21 个在规范化 CRLF/LF 后一致，包括 `main.js`、`preload.cjs`、`extensions/` 的五个文件、`apiService.js`、`kugouApiService.js`、`createRequest.js`、`createServer.js`。唯一不同是 `appServices.js`：实际包 L248 为 `lyricsWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });`；官方 L248–251 另有 `skipTransformProcessType: true`。其前后内容一致，这个歌词窗差异不增加账号、歌曲菜单或队列入口；也不能据此声称整个发行包等同固定提交。[官方差异位置](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/appServices.js#L245-L255)

实际打包前端为 `dist/assets/index-8oha73DT.js`（853,914 字节）；没有对应 `.map`。检查其账户存储、UID 候选列表、QueueList、ContextMenu、LocalMusic、CloudDrive、URL listener、current_song 与 WS 上报片段。下文 byte 为 UTF-8 **零基字节偏移**，方便在同一 SHA256 安装资源中定位；不是未压缩源码行号，也没有据片段核对推及整个前端完全一致。

全量搜索覆盖：`ipcMain.on/handle/once`、`ipcRenderer`、`webContents.send`、`addEventListener`、`CustomEvent`、`dispatchEvent`、`postMessage`、`defineExpose`、`contextmenu/ContextMenu/openContextMenu`、`userid/UserInfo/clearData`、DOM `data-*`、queue/currentSong/localStorage。22 个 Electron 文件共有 47 处 `ipcMain.on/handle` 注册位置，逐类检查对应 handler；没有遗漏通用 preload IPC 桥而只看具名 electronAPI。

包内 `node_modules/kugoumusicapi/module/` 枚举到 236 个 JS 模块名；仅额外读取 `user_info.js` 的入参实现，没有穷尽审计第三方全部模块、依赖库或远端服务。源码没有读取任何实际用户资料、登录存储、token 或 Cookie；报告中的字段名都是程序符号。

## 2. G1：稳定账号身份与登录生命周期

### 源码存在什么

`MoeAuthStore = defineStore('MoeData', ...)` 内部保存 `UserInfo`；`setData` 赋值、`clearData` 清空，持久化策略列出 localStorage `MoeData`。账号密码登录、手机登录、扫码确认分别调用 `MoeAuth.setData({ UserInfo: response.data })` 后路由跳转。Header 和 Sidebar 的退出均先确认、再 `MoeAuth.clearData()` 和跳转；这些函数没有发送账号变化 IPC 或 DOM CustomEvent。

- [store.js L18–65](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/stores/store.js#L18-L65)
- [Login.vue L199–215](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Login.vue#L199-L215)、[L257–287](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Login.vue#L257-L287)、[L335–351](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Login.vue#L335-L351)
- [Header.vue L154–160](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/Header.vue#L154-L160)、[SidebarNavigation.vue L323–329](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/SidebarNavigation.vue#L323-L329)

新增 DOM 证据：登录页多账号选择区域显示 `UID：{{ account.userid }}`，但这是请求失败返回 `info_list` 后待选择的账号列表。它不能证明当前已登录账号；扫码、密码登录也不必经过这个区域。常驻 Sidebar 只显示昵称/头像/欢迎语，Header 只有头像与登录/退出入口，Library 个人资料显示昵称、等级等，没有当前 userid 的稳定 DOM 属性。不能靠昵称、头像、登录按钮是否存在推导账号归属。

- [Login.vue L17–37](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Login.vue#L17-L37)、[L278–282](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Login.vue#L278-L282)
- [SidebarNavigation.vue L27–55](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/SidebarNavigation.vue#L27-L55)、[Header.vue L34–47](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/Header.vue#L34-L47)、[Library.vue L12–49](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Library.vue#L12-L49)

### 是否公共插件契约

完整 preload 确实还有 `window.electron.ipcRenderer.send/invoke/on/...` 通用桥，不应误述为“只有 electronAPI 的几个方法”。但通用桥只能访问已有 owning handler，不能凭一个任意 channel 名创建账号 getter。22 个 Electron 文件没有找到当前 userid 查询或账号切换通知 handler；`electronAPI` 具名方法也没有该能力。内部 Store 持久化不等于安全公开的账号接口，本轮没有读取 `MoeData` 的真实内容。

[preload.cjs L1–59](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/preload.cjs#L1-L59)

`kugouapi.request → kugouapi:request → createRequest → api[module]` 不自动从页面 UserInfo 注入账号。createRequest 合并设备及调用方明确传入的 cookie/Authorization；宿主页面自己的 request 层才从 UserInfo 组装认证。因此不能猜测 `/user/info` 能无凭证返回当前客户端账号。实际包该模块也明确从调用参数取 userid/token，缺省 userid 为 0；读取模块源码没有调用它。

- [kugouApiService.js L6–17](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/kugouApiService.js#L6-L17)
- [createRequest.js L28–67](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/util/kugouapi/createRequest.js#L28-L67)、[request.js L7–25](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/utils/request.js#L7-L25)

实际 bundle：`MoeData` 定义 L11 byte176934，`clearData(){this.UserInfo=null}` byte177198，候选 UID L58 byte670593，与上述账号链相符。**G1 未通过**：观察候选列表或退出点击不能替代可靠的当前身份及所有登录/退出/切换检测。

## 3. G2：官方歌曲菜单、载荷与 DOM 身份

### 在线入口与完整调用链

全量 `contextmenu/ContextMenu` 搜索定位到以下歌曲入口；不是只核对旧报告中的搜索页：

| 页面 | 调用链及进入 ContextMenu 的载荷 |
| --- | --- |
| 首页每日推荐 | `.song-item @contextmenu.prevent → showContextMenu → contextMenuRef.openContextMenu`；构造 `{OriSongName:filename, FileHash:hash, cover, timeLength}`，并非完整原对象。[Home.vue L9–18](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Home.vue#L9-L18)、[L62–70](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Home.vue#L62-L70) |
| 单曲搜索、综合搜索 | `SongSearchList @contextmenu → emit('song-contextmenu',event,song)`；综合组件再转 emit；Search 补 cover/timeLength/OriSongName 后把原 song 传入。[SongSearchList.vue L1–19](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/search/SongSearchList.vue#L1-L19)、[ComplexSearchResults.vue L205–207](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/search/ComplexSearchResults.vue#L205-L207)、[Search.vue L113–119](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Search.vue#L113-L119) |
| 发现页新歌 | 复用 SongSearchList；补充相同字段后传 song。[DiscoverNewSongContent.vue L171–177](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/discover/DiscoverNewSongContent.vue#L171-L177) |
| 歌单/相关详情歌曲行 | `@contextmenu.prevent → showContextMenu`；构造 OriSongName/FileHash/fileid/userid/timeLength/cover/mvhash，另传 listid。这里 userid 是歌单创建人，不能当当前账号。[PlaylistDetail.vue L163–166](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/PlaylistDetail.vue#L163-L166)、[L856–866](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/PlaylistDetail.vue#L856-L866) |

`ContextMenu.openContextMenu(event,song,Id)` 保存内部 `contextSong`；DOM 只渲染菜单项，没有把对象、FileHash 或 fileid 放到属性/事件 detail。现有右侧子菜单针对账号收藏歌单，内部请求 `/user/playlist` 并执行收藏，不是本机多播放列表。`defineExpose({openContextMenu})` 供 Vue 父组件 ref 使用；`song-contextmenu` 是 Vue emit，不能当作 content script 可订阅的 DOM CustomEvent。

[ContextMenu.vue L1–25](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/ContextMenu.vue#L1-L25)、[L64–87](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/ContextMenu.vue#L64-L87)、[L123–167](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/ContextMenu.vue#L123-L167)

### 本地、云盘与身份缺口

LocalMusic、CloudDrive 全文没有 `contextmenu` 或 `ContextMenu` 引用；直接、冒泡的全局菜单处理也未在上述 103 个文件中找到。其歌曲行均绑定 click，批量选择/删除菜单是另一种语义；QueueList 行同样只有播放、删除操作。不能把 Chromium 默认菜单或托盘菜单算作官方歌曲菜单。

- [LocalMusic.vue L111–150](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/LocalMusic.vue#L111-L150)
- [CloudDrive.vue L104–143](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/CloudDrive.vue#L104-L143)
- [QueueList.vue L11–30](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/QueueList.vue#L11-L30)

身份存在于内部：本地条目有 cacheKey/folderId/relativePath、`hash: cachedTrack?.hash || local_${cacheKey}`、文件 handle；云盘有 hash、fileid/kv_id。歌曲行 `:key`、RecycleScroller 的 `key-field` 是 Vue/组件键，不是 HTML `data-*`；行上显示的序号、歌名、歌手、时长不能唯一恢复内部对象。在线歌行与菜单也未输出可依赖的歌曲 data-hash/data-id。全量 data 属性搜索发现歌单封面的 `data-playlist-id`，它是歌单标识，不能替代当前账号或具体曲目身份。

- [LocalMusic.vue L791–813](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/LocalMusic.vue#L791-L813)
- [CloudDrive.vue L423–438](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/CloudDrive.vue#L423-L438)、[PlaylistDetail.vue L7](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/PlaylistDetail.vue#L7)

全文 `CustomEvent/dispatchEvent/postMessage` 搜索只找到 sidebar 折叠、设置、音频输出、响度和引导事件；没有发现歌曲上下文载荷广播、菜单注册或队列替换消息。扩展管理五文件负责装载/权限/nativeHost，没有向 ContextMenu 注册项目的调用链。此结论不是对 Electron 全部 Chrome API 支持情况的推断。

实际 bundle 的 ContextMenu L57 byte619981、SongSearchList 事件 byte637451、CloudDrive L60 byte790636、LocalMusic L61 byte806000 对应这些组件。可观察官方已打开 `.context-menu` 并不等于能从 DOM 可靠得到歌曲对象；插入一项也不等于功能闭环。**G2 存在明确来源覆盖缺口**，不得在无入口页面自建菜单，也不得将部分在线菜单冒充三来源覆盖。

## 4. G3：完整队列、当前歌曲、三来源与 URL 候选入口

### 内部已经实现的范围

`useMusicQueueStore` 有 `getQueue/setQueue/addSong/removeSong/clearQueue`，持久化键 `MusicQueue`。QueueList 通过 RecycleScroller 只渲染部分条目；点击内部对象后依据 `isCloud/isLocal` 发 Vue emit，PlayerControl 调对应方法并最终 `playSong`。上一首/下一首也按三来源分派。`PlayerControl.defineExpose` 和文件注释“对外暴露接口”里的“外部”是组件父调用者；没有自动挂在 window，也不是 Chrome 扩展消息协议。

- [musicQueue.js L3–39](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/stores/musicQueue.js#L3-L39)
- [QueueList.vue L48–79](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/QueueList.vue#L48-L79)
- [PlayerControl.vue L1241–1270](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1241-L1270)、[L1928–1960](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1928-L1960)

`MusicQueue` 持久快照是完整队列读取的静态线索，不能说宿主完全没有完整队列数据。但未证明插件可在目标世界可靠读取并随时同步，也没有从 storage 写回运行中 Store 的公开 listener/replace 契约；写 localStorage 不等于更改当前 Pinia 队列。不能以强制刷新恢复存储替代不中断首次接入和运行中切换。

`current_song` 另用于重启恢复和官方自定义托盘的显示；playSong 后写入，本地分支去掉 file/handle 并清空 url。主进程 `current-song-updated` 只触发托盘刷新，未广播完整 song 给插件；`tray-menu-state` 发给专用菜单窗口，不能假定扩展页面能订阅。`new Audio()` 在 composable 内创建，模板没有可供 DOM 直接控制的 audio 元素；也不能把歌名显示当当前稳定歌曲身份。

- [PlayerControl.vue L1055–1066](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1055-L1066)、[L1733–1770](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1733-L1770)
- [customTrayMenuService.js L57–59](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/customTrayMenuService.js#L57-L59)、[L214–216](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/customTrayMenuService.js#L214-L216)、[L244–273](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/customTrayMenuService.js#L244-L273)
- [AudioController.js L3–8](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/AudioController.js#L3-L8)

### HTTP / WS / IPC 的实际边界

WS `control` 的 switch 只有 toggle/next/prev；状态有 playerState 和 lyrics，lyrics 可含 currentSong，但发送端检查已有音源、playing 及 `apiMode === 'on'`。因此暂停、首次连接、auto 模式都不能据此假定有完整当前曲快照，更没有队列替换和按任意 index/hash 播放指令。HTTP createServer 由 kugoumusicapi 导出模块生成数据路由，不是运行中播放器 Store 的代理。

- [apiService.js L113–147](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/apiService.js#L113-L147)
- [PlayerControl.vue L505–518](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L505-L518)
- [createServer.js L10–21](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/util/kugouapi/createServer.js#L10-L21)、[L56–103](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/util/kugouapi/createServer.js#L56-L103)

通用 preload `.send` 是 renderer→main，不能直接触发同名 renderer `.on`；main 必须有对应 handler 再转发。额外核对到 `desktop-lyrics-action` 与 `tray-menu-action` 转发的仍是基本上一首、下一首、播放暂停等宿主窗口控制，没有完整队列 getter/setter。它们是内部窗口协作代码，不为插件新增任意音乐命令。

[main.js L230–264](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/main.js#L230-L264)、[customTrayMenuService.js L344–363](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/customTrayMenuService.js#L344-L363)

### 新查到的 moekoe URI：有解析/入队链，不能认定实际点播可用

源码接受的示例形式是 `moekoe://share?hash=<在线歌曲hash>`；这是从 URL parser 推导的语法，**不是本轮确认的官方插件协议文档契约**。`moekoe://share?listid=...` 是另一分支，仅跳歌单页；不能替换为本机队列。客户端分享歌曲目前生成的是 HTTPS 分享页，而非直接生成这个 hash URI。

调用链：`registerProtocolHandler` 注册 moekoe → `handleArgv/handleUrl` 读取 searchParams.hash/listid/code → `mainWindow.webContents.send('url-params',...)` → `PlayerControl.setupMediaShortcuts` 的 listener → `songQueue.privilegeSong(hash)` → `addSongToQueue(...)`。启动时还存在 did-finish-load 延迟转发路径。

- [appServices.js L738–824](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/appServices.js#L738-L824)（实际包该段行号比官方少3行）
- [PlayerControl.vue L1526–1550](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1526-L1550)
- [utils.js L303–315](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/utils/utils.js#L303-L315)

必须区分两个同名入口：listener 调用的是 L602 从 `useSongQueue` 解构出来的内部 `addSongToQueue`，它解析地址、更新 currentSong/队列并返回 `{song}`；监听器没有接着 `playSong(result.song)`。真正供父组件点击使用的 defineExpose 包装则 await 返回后明确调用 playSong。相关 currentSong watch 只重置时间线/封面，没有补上启动音频。实际 bundle L57 byte582839 也显示 listener 调准备函数后结束。

- [PlayerControl.vue L601–617](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L601-L617)、[L818–821](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L818-L821)、[L1934–1947](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1934-L1947)
- [OnlineMusicQueue.js L247–262](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/OnlineMusicQueue.js#L247-L262)

对原队列的源码作用：新 hash 插当前曲之后；当前曲不在队列时追加末尾；已存在则不移动队列，仅更新 currentSong。没有替换完整队列、来源参数、云盘 fileid 或本地 handle，也没有成功播放确认。当前证据只能称“在线歌曲解析/入队候选入口”，不能称“已经能指定歌曲播放”。本轮没有实际打开该 URI 或触发任何音频。

### 三来源仍不能合并为一个可公开调用的契约

云盘内部 `addCloudMusicToQueue` 请求 `/user/cloud/url`，由宿主 request 层带账号；本地内部通过 file/handle 或 IndexedDB `LocalMusicDB/folderHandles` 的 `localSong:<hash>` 恢复文件，并检查/申请读权限，再创建 blob URL。持久快照中的空 URL 或 JSON 化 handle 本身不能替代恢复链。内部许多队列查找仅比较 hash，插件要求的跨来源同名/同内容独立身份仍需单独验证。

- [CloudMusicQueue.js L5–53](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/CloudMusicQueue.js#L5-L53)
- [LocalMusicQueue.js L69–115](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/LocalMusicQueue.js#L69-L115)、[L143–190](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/LocalMusicQueue.js#L143-L190)

现有“添加到下一首”还会丢弃 isLocal/isCloud/handle 等来源信息，NextSong 消费路径统一走在线 addSongToQueue；不能直接复用为三来源 FIFO 优先播放方案。

[SongQueue.js L25–49](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/SongQueue.js#L25-L49)、[PlayerControl.vue L1183–1194](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1183-L1194)

实际 bundle：MusicQueue 定义 L48 byte400076、current_song 写入 L53 byte574954、current-song-updated byte575035、apiMode 上报条件 byte566681。它们证实安装包有对应内部机制；不构成插件已获完整稳定快照、已能写运行队列或已完成来源恢复的证据。**G3 未通过**。

## 5. 验证边界

本轮新增价值是查清完整 IPC 与 DOM/组件边界、补全在线菜单的实际范围、辨认候选 UID 的语义、找到持久快照和 moekoe URI，并顺着调用链排除“方法名字像播放就算可用”的误判。没有发现能在当前全部约束下关闭三个 gate 的完整通路。

目标客户端显示异常，所以未验证实际 DOM、隔离世界/preload 可见性、账号变化、菜单插入、快照时序、URI 效果、任何播放或混合来源重启恢复。全部基础功能验收仍未执行。保留用户完整需求；不静默删减来源、不自建菜单、不读取私有 Vue/Pinia 对象、不修改安装资源，也不把能加载的插件空壳作为功能交付。

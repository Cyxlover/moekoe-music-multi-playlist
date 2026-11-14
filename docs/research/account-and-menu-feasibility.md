# 账号、菜单和混合队列：只读可行性补充

日期：2026-11-14。证据性质：固定源码和实际安装包的静态核查，未调用功能接口。
产品选择见[访谈记录](../requirements/multi-playlist.md)，完整目标与验收见[已确认规格](../requirements/multi-playlist-spec.md)。

## 实际安装版本

运行进程指向 `E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe`，文件属性 FileVersion 为 1.7.2、ProductVersion 为 1.7.2.0；安装包 app.asar 内 package.version 为 1.7.2。
EXE 内有 Electron/42.11.18 和 Chrome/148.0.7778.280 字符串；这是静态证据，未读取进程内 process.versions。
实际包中的 preload.cjs、apiService.js 与官方固定提交 b548261 对应文本规范化换行后一致；未据此认定所有安装包文件均一致。
核查没有启动、刷新或操作客户端，没有解包落盘、安装依赖或读取用户凭证。

## 1. 账号识别：尚未确认公共插件契约

主程序的 UserInfo 在 MoeAuthStore 内部，持久化到页面 localStorage 的 MoeData；请求层读取内部 UserInfo.userid。
这证明宿主内部有账号字段，不证明插件有受支持的账号读取接口，也不授权插件读取登录票据。

- [store.js L18–65](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/stores/store.js#L18-L65)
- [request.js L7–20](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/utils/request.js#L7-L20)

完整 preload 中未找到读取当前 userid 的方法；已读登录/退出/Store路径没有确认账号变化的公共插件事件。
通用 kugouapi.request 合并设备信息和调用方提供的认证信息，不能据此推断自动带有宿主账号。

- [preload.cjs](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/preload.cjs)
- [createRequest.js L47–63](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/util/kugouapi/createRequest.js#L47-L63)

结论：可靠识别账号及检测切换是账号列表集隔离的前提。不能用昵称、头像或设备ID替代稳定账号ID；不能把私有 Store 当公共API。
若合法边界内无法确定当前账号，应报告缺口并保持原播放器工作，不把数据写进猜测的账号空间。

## 2. 原生右键菜单：覆盖范围存在具体缺口

在线搜索歌曲行通过 Vue emit 传递 song 对象，由父组件调用原 ContextMenu；该过程不是公开 DOM 消息协议。

- [SongSearchList.vue L1–19](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/search/SongSearchList.vue#L1-L19)
- [Search.vue L113–118](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/Search.vue#L113-L118)
- [ContextMenu.vue L64–72](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/ContextMenu.vue#L64-L72)

LocalMusic.vue 和 CloudDrive.vue 完整文本没有 contextmenu 或 ContextMenu 引用，歌曲行是点击播放，另有批量菜单。
这是对这两个源码页面的观察，不是对客户端所有事件路径的穷尽证明。

- [LocalMusic.vue L112–147](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/LocalMusic.vue#L112-L147)
- [CloudDrive.vue L104–139](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/CloudDrive.vue#L104-L139)

Q36 已明确：必须由官方原生菜单承载。因而本地/云盘原菜单接入属于当前具体能力缺口；不以补自建菜单或独立面板解决，也不把在线页面可接入当作三类来源全覆盖。

菜单对应曲目的稳定身份也未确认可由允许的DOM路径获得。
本地对象的 cacheKey/folderId/relativePath/hash/handle、云盘对象的 hash/fileid 在内部对象中，Vue :key 不是HTML数据属性。

- [LocalMusic.vue L791–808](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/LocalMusic.vue#L791-L808)
- [CloudDrive.vue L423–438](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/CloudDrive.vue#L423-L438)

不能通过同名/歌手猜测曲目、读取私有Vue对象或把虚拟列表已渲染的少数行当完整队列来绕过该缺口。

## 3. 混合队列：内部能播放不等于插件能接管

原 QueueList 的点击事件以及上一首/下一首按 isCloud/isLocal 分派内部播放路径。

- [QueueList.vue L54–79](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/QueueList.vue#L54-L79)
- [PlayerControl.vue L1241–1264](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1241-L1264)

本地文件播放还涉及文件对象、句柄和权限恢复；临时 blob: URL 或歌曲显示名不足以实现重启恢复。
内部 addToNext 只写普通歌曲字段，没有保留完整的本地/云盘来源信息，不能直接复用为三类来源通用下一首契约。

- [LocalMusicQueue.js L86–115](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/LocalMusicQueue.js#L86-L115)
- [SongQueue.js L25–49](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/SongQueue.js#L25-L49)

已确认 WS 控制范围仅 toggle/next/prev，没有任意队列快照、替换和指定曲目播放的契约。
实际包歌词/当前曲目定时上报还依赖 apiMode === 'on'、已有音频源且正在播放；auto 启动服务不能证明状态事件完整。

- [apiService.js L113–125](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/electron/services/apiService.js#L113-L125)
- [主研究报告](plugin-architecture-and-plan.md)

结论：混合队列完整读写、稳定曲目身份、指定歌曲播放、当前歌曲同步及本地文件重启恢复仍待验证。
这些缺口不取消用户功能目标，也不代表已经证明所有可能路径均不可行；但在缺口关闭前不能承诺完整功能已可实现或可交付。


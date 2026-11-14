# 取消待播后的普通队列与 file 页面隔离验证

日期：2026-11-15。用户已取消插件待播：在线右键添加仅向目标列表末尾追加、同来源身份去重，不插队、不立即播放或切换。此前的 `addToNext`、待播清理、重排和相应重载实验保留为历史证据，不再作为插件功能或新门槛；相关历史测试已标记跳过，不在后续默认测试中执行。

## 环境与证据边界

沿用[隔离原型](version-adapter-prototype.md)的原安装包和主 JS 双指纹、原扩展管理器、复制版 Electron 42.11.18、独立临时 userData 与合成账号。普通播放测试使用 localhost 的静音 PCM、窗口静音及 Electron `media-started-playing` 事件，按宿主当前曲的 hash 和来源标志记录；真实音乐服务、真实账号、物理输出均未使用。

file 页面测试仅将经指纹核对的 ASAR `dist` 资源复制到临时 profile，在副本 HTML 注入合成 preload 和测试 CSP；主 JS 字节未改。BrowserWindow 按已读目标安装包的主窗口设置 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: false`、`webSecurity: false`，但只允许测试文件、隔离扩展和本地测试地址的请求。前述环境不是用户当前客户端或真实 preload；测试不是安装或交付。

## 已观察到的行为

| 场景 | 隔离结果 | 不能据此推断 |
| --- | --- | --- |
| 暂停状态下追加普通在线条目 | 生产 MusicQueue 原有 online/local/cloud 的三条来源身份与顺序保留，新增在线条目位于末尾；合成账号、当前曲、暂停状态、模式不变，无新增歌曲准备请求 | 五列表持久化、去重、非当前列表隔离或用户账号竞态已实现 |
| 播放时追加普通条目 | 静音合成 A 的媒体开始后追加普通条目，A 保持当前曲和播放中，没有新增媒体启动，模式不变 | 真实用户音频、所有异步竞态或所有页面入口已经验证 |
| 分别点播三类来源 | 生产组件分别经在线、本地 `File`/Blob 和合成云盘 API 路径启动三次静音媒体；每次 `media-started-playing` 与当前曲来源一致，合成账号和模式不变 | 真实本地句柄及权限、云盘鉴权、离线和重启恢复已验证 |
| 不同 hash 的三来源顺序推进 | 测试设置 `[online:A, local:fixture, cloud:CLOUD_X, online:D]`，顺序模式下按这四项自然启动静音媒体，来源与模式保持正确 | 同 hash 冲突、其他模式及真实资源已通过 |
| 同 hash 在线和云盘 | 在线 A 已在宿主队列时，点播同 hash 的云盘 A，当前曲成为云盘 A 并实际启动，但原生队列仍只保留在线 A 和 D | 插件一定无法用其他合法适配方案维护来源身份 |
| 同 hash 顺序推进 | 测试直接把宿主队列设为 `[online:A, cloud:A, online:D]`，顺序模式下实际启动 `online:A → cloud:A → cloud:A`，没有到 D；源码按 hash 查找当前下标，命中第一项 | 已穷尽所有不改宿主的方案；该问题与已取消的插件待播无关 |
| 简单轮换宿主队列的反例 | 从上述队列播放到 cloud:A 后，测试把宿主队列轮换为 `[cloud:A, online:D, online:A]`；模式保持顺序，随后确实到 D，但 D 后又播放 online:A，未在原末尾停止 | 所有可能的投影或更完整适配都不可行；此轮换只是被证伪的候选，不是插件方案 |
| 单实例引用与顺序后缀投影 | 测试仅为当前播放器实例的 `currentSong` ref 添加可恢复的自有访问器，按来源和 hash 把宿主队列投影为当前曲起的后缀。顺序模式实际启动 `online:A → cloud:A → online:D`，末曲结束停止；到 D 时运行队列及 `localStorage.MusicQueue` 均只有 `[online:D]`，测试清理后恢复完整队列 | 保留了宿主完整队列、正常退出以外的恢复、宿主队列界面，或可以用于正式插件；投影会改变宿主实际队列及其持久状态 |
| 同一候选的列表循环与上一首 | 列表循环模式实际启动 `online:A → cloud:A → online:D → online:A`；顺序模式播放到 cloud:A 时点原生上一首，实际播放 online:D，未回到 online:A | 已支持原生上一首、其他模式或完整列表；两个模式的局部自然推进通过不能抵消上一首反例 |
| 原诊断加载 file 页面 | 固定生产前端的 file 副本完成 Vue 挂载；现有清单只匹配 localhost，诊断控件没有注入 | 真实客户端不支持扩展或无法实现 file 注入 |
| 测试限定的 file 诊断 | 临时扩展副本改为 `file:///*` 匹配并调整 file 消息与 XHR 语义后，原管理器加载成功，MAIN、ISOLATED、Worker 完成只读诊断；合成账号和三来源摘要正确 | 原清单已通过、全文件权限安全、真实客户端和 preload 已通过 |

同 hash 结果是当前独立风险：仅以来源复合键保存插件自己的列表，不会自动改变宿主内部按 hash 定位当前曲目的方式；不得伪造请求 hash。需要验证可恢复的宿主适配或其他符合约束的方案，不得把该反例扩大为所有方案不可能。

上述投影仅存在于测试进程，未修改 Vue 原型、音频或宿主文件；不改变歌曲 hash 或播放模式。它捕获一次逻辑列表，清理时整体恢复该快照，因此运行中编辑可能被覆盖；中途退出时持久化的后缀可能丢失前面的宿主条目。账号更替、异步任务、随机模式、真实队列 UI 和插件卸载等生命周期均未通过验证，不能投入使用。[固定源码的自然结束和上一首/下一首](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1101-L1157)分别在播放器闭包直接按 hash 查索引；已核对的实例暴露字段没有来源索引解析器替换入口。随机历史也在播放器内部按索引维护，而 `setQueue` 只替换数组，故轮换或截短队列不能假定随机历史仍正确。固定源码与指定指纹 bundle 对照过相关分支，但未证明不存在其他合法接缝。当前缺口是保留完整队列、来源身份及模式时，可靠定位同 hash 的当前来源并执行正确的上一首、下一首和自然结束；不能把投影反例扩展为所有方案绝对不可能。

只改某个队列数组的自有 `findIndex` 也不是已验证方案：[在线添加](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/OnlineMusicQueue.js#L220-L235)和[云盘添加](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/CloudMusicQueue.js#L49-L64)在同一队列用相似的 hash 谓词查待添加目标；[本地添加](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/LocalMusicQueue.js#L178-L193)还用结果覆盖队列项。该本地添加谓词与播放器当前曲定位一样在回调中读取 `currentSong.value.hash`，因此观察 ref getter 本身不能可靠区分目的；`setQueue` 和批量添加还会替换数组。此为源码分析，未以猜测调用栈或修改数组方法制作插件，也未判定不存在其他接缝。

本插件不再调用原生 `addToNext`；用户仍可能通过 MoeKoe 自身功能使用原生“下一首”。[此前隔离观察](native-next-playback-experiment.md)表明宿主自己的私有状态可能跨队列清空等操作残留；这些是外部兼容边界，不是要求插件实现、删除或接管原菜单，也不能假定其始终为空。

## file 变体的安全和兼容限制

现有的诊断清单是 localhost 专用；file 实验在临时副本中替换匹配范围、`file:` 的 XHR 状态判断和 `postMessage` 目标。file URL 的消息不能仅靠来源证明可信；本测试变体只传只读合成摘要，并未成为可安装插件。不能将 `file:///*` 与基于路径后缀的测试保护当成可发布的最小权限或可信授权方案。目标构建身份、实际页面范围、页面 CSP、同页面伪造消息、扩展禁用/重载和真实 preload 边界仍须单独设计并验证。

后续在隔离 profile 内把生产前端副本放入 `.../resources/app.asar/dist/index.html` 形状的普通目录，临时清单使用 `file:///*/resources/app.asar/dist/index.html` 而非所有 file，目标页只读诊断往返通过；同目录 `unrelated.html` 未出现诊断控件。再次载入目标页后仅有一个控件且诊断往返通过；修改临时 JS 副本的字节后 SHA-256 失配被拒绝，删除脚本的 `src` 后结构检查也拒绝。非法 `write` 动作和带额外字段的请求未收到桥响应。这些测试在原管理器加载、复制 Electron、合成 preload 和禁止外连的条件下完成；没有接触安装文件。

此实验只收窄内容脚本匹配，不证明文件访问权限只覆盖这一页：实际管理器启用 `allowFileAccess`，匹配规则中的 `*` 也可以匹配其他目录内同名路径。浏览器 [match patterns](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns) 和 Electron [`allowFileAccess`](https://www.electronjs.org/docs/latest/api/extensions-api) 将两者分别处理。file 的不透明 origin 和 `postMessage('*')` 不能认证页面脚本；同页观察或伪造合法形状消息仍未解决，不能授予任何写入能力。测试变体仍要求合成环境标记，真实 ASAR file 页面、真实 preload、文件路径身份、插件禁用/重启和跨版本均未验证，当前清单没有改为正式 file 版。

## 测试记录与未完成项

普通追加、播放中追加、三来源点播及同 hash 反例均先以对应会话断言运行，因缺少场景观测失败，接入隔离探针后定向命令通过。file 原诊断测试先因缺少 file 页观测失败，创建临时生产资源副本后通过；file 测试变体最初报告 `script unavailable`，原因是测试 CSP 禁止本地 XHR，允许仅同源连接并继续由 Electron 请求过滤限制地址后通过。所有结果仅是所列隔离行为，不是完整功能验收。

投影测试逐项先观察缺失断言或场景失败，再增加仅测试用的单实例访问器和媒体观察，分别运行 `node --test --test-name-pattern='scoped current-song projection can stop' test/mv3-session.test.mjs`、`node --test --test-name-pattern='projection can keep the original list loop' test/mv3-session.test.mjs`、`node --test --test-name-pattern='sequential suffix projection changes' test/mv3-session.test.mjs`。新增持久化观察先失败为 `persistedDuring` 未定义，再记录宿主持久化结果后通过。命令从 `prototypes/version-adapter` 运行，须按照 [README](../../prototypes/version-adapter/README.md) 准备隔离 runtime，并将当前测试入口复制到该 runtime；不得启动已安装程序。

窄 file 测试 `node --test --test-name-pattern='narrowed file match' test/mv3-session.test.mjs` 首先因缺少目标页观测失败；加入临时匹配和路径形状后通过。再依次增加重新加载及拒绝、非法消息、错误指纹的断言，各次先因相应观测字段缺失失败，接入真实隔离观察后通过；指纹试验只修改 profile 中的 JS 副本并在 finally 恢复。

还需在获得用户允许的可用环境验证真实 file 页扩展生命周期、真实账户切换及旧异步结果、本地文件句柄恢复、云盘鉴权、不同来源相同 hash 的可靠推进、歌曲级记录和当前列表同步。五列表产品功能、去重、错误回滚和 UI 尚未因本报告自动完成。

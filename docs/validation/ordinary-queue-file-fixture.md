# 取消待播后的普通队列与 file 页面隔离验证

日期：2026-11-15。用户已取消插件待播：在线右键添加仅向目标列表末尾追加、同来源身份去重，不插队、不立即播放或切换。此前的 `addToNext`、待播清理、重排和相应重载实验保留为历史证据，不再作为插件功能或新门槛；相关历史测试已标记跳过，不在后续默认测试中执行。

同日用户进一步选择：同列表同宿主 hash 只用一种来源，跨来源冲突须明确选择保留、替换或取消；不同列表可分别保留。先前同列表多来源共存实验是宿主历史反例，不再要求插件实现该共存路线。完整冲突交互与持久化尚未实现。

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
| 普通清空的有限正向观察 | 无旧请求和宿主原生待播时，实际静音 A 播放后调用实例 `pause` 和 `clearQueue`，1.6 秒内队列为空、播放状态为暂停、无新增媒体启动、顺序模式不变 | 已实现确认交互和记录清理、在途请求取消或宿主原生待播清除 |
| 随机历史与普通排序 | 随机模式建立两次原生下一首历史后，把 `[A,C,D]` 轮换成 `[D,A,C]`；排序过程当前曲和播放状态不变，但原生上一首不是排序前实际的上一首，模式仍为随机 | 用户要求插件重写随机算法；具体结果说明宿主按位置保留的随机历史遇队列排序会变化 |
| 重新选择当前随机模式 | 相同排序后点击宿主 active 随机模式项，150ms 内当前曲、播放状态、完整队列和模式保持，未新增媒体启动。源码中同模式 `setPlaybackMode` 会清空随机历史 | 历史被保留或重建、所有并发和 UI 状态安全，或产品已决定自动重置历史 |
| 单曲循环时普通追加 | 单曲模式实际启动静音 A 后普通追加条目，跨过 2.8 秒观察窗口后仍是 A、播放状态为真，未观察到新媒体启动，模式为 2，普通队列保留 A、D 与新增项 | 真实音频和所有系统入口已通过；循环次数未由该媒体事件单独计数 |
| 账号切换时旧宿主播放任务 | 实际播放 A，显式点播 B 并暂缓合成 URL 响应；暂停并切换合成账号后，旧账号代次的插件内存列表写入被拒绝，释放旧宿主请求后 B 仍实际启动 | 插件代次校验能取消已经进入宿主的播放任务；真实账号隔离和清空时旧任务安全已通过 |
| 账号切换后整页重载候选 | 合成账号 B 的 MoeData 持久化后重载页面，旧文档的合成 XHR 被取消，释放后没有 B 启动或自动开播；账号、模式、音量和监听/控件数符合预期。测试自有旧账号哨兵仍在 | 真正的插件列表持久化或真实 IPC 请求取消已通过；在未清宿主存储时新页面仍恢复显示旧当前曲 A 和旧队列 `[A,D]`，所以并未实现新账号隔离 |
| 账号切换的受控私有存储候选 | 仅在独立合成 profile，备份完整 `current_song` 值；确认新账号代次和宿主 `clearQueue` 已落盘、值未被其他操作改动后，仅移除该已核对的键再重载。释放旧合成请求后无旧曲启动，新账号当前曲为空、队列为空、模式3/音量35不变，监听/控件数及旧账号测试哨兵保持 | 真实账号原子切换、旧账号五列表保存恢复、真实 IPC 取消或产品已采用重载；该私有存储候选有页面重载代价且仅适用于明确的账号会话结束 |

同 hash 结果说明既有队列冲突必须保留原数据并提示处理：仅以来源复合键保存插件自己的列表，不会自动改变宿主内部按 hash 定位当前曲目的方式；不得伪造请求 hash。新规则不再要求修复同列表同 hash 多来源共存路径。

新的内存原型仅在添加时拒绝同列表、不同来源的同 hash 写入并保留原列表；同来源重复不增项，不同列表可存不同来源。缺少宿主 hash 时目前保守拒绝，因为无法验证是否冲突。此拒绝不是保留/替换/取消 UI、首次接入冲突处理、持久化或当前曲保护的实现；后续须在完整会话与来源票完成。

上述投影仅存在于测试进程，未修改 Vue 原型、音频或宿主文件；不改变歌曲 hash 或播放模式。它捕获一次逻辑列表，清理时整体恢复该快照，因此运行中编辑可能被覆盖；中途退出时持久化的后缀可能丢失前面的宿主条目。账号更替、异步任务、随机模式、真实队列 UI 和插件卸载等生命周期均未通过验证，不能投入使用。[固定源码的自然结束和上一首/下一首](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1101-L1157)分别在播放器闭包直接按 hash 查索引；已核对的实例暴露字段没有来源索引解析器替换入口。随机历史也在播放器内部按索引维护，而 `setQueue` 只替换数组，故轮换或截短队列不能假定随机历史仍正确。固定源码与指定指纹 bundle 对照过相关分支，但未证明不存在其他合法接缝。新规则已取消同列表同 hash 共存要求，因此该候选停止探索并仅作为历史证据。

只改某个队列数组的自有 `findIndex` 也不是已验证方案：[在线添加](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/OnlineMusicQueue.js#L220-L235)和[云盘添加](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/CloudMusicQueue.js#L49-L64)在同一队列用相似的 hash 谓词查待添加目标；[本地添加](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/LocalMusicQueue.js#L178-L193)还用结果覆盖队列项。该本地添加谓词与播放器当前曲定位一样在回调中读取 `currentSong.value.hash`，因此观察 ref getter 本身不能可靠区分目的；`setQueue` 和批量添加还会替换数组。此为源码分析，未以猜测调用栈或修改数组方法制作插件，也未判定不存在其他接缝。

本插件不再调用原生 `addToNext`；用户仍可能通过 MoeKoe 自身功能使用原生“下一首”。[此前隔离观察](native-next-playback-experiment.md)表明宿主自己的私有状态可能跨队列清空等操作残留；这些是外部兼容边界，不是要求插件实现、删除或接管原菜单，也不能假定其始终为空。

## file 变体的安全和兼容限制

现有的诊断清单是 localhost 专用；file 实验在临时副本中替换匹配范围、`file:` 的 XHR 状态判断和 `postMessage` 目标。file URL 的消息不能仅靠来源证明可信；本测试变体只传只读合成摘要，并未成为可安装插件。不能将 `file:///*` 与基于路径后缀的测试保护当成可发布的最小权限或可信授权方案。目标构建身份、实际页面范围、页面 CSP、同页面伪造消息、扩展禁用/重载和真实 preload 边界仍须单独设计并验证。

后续在隔离 profile 内把生产前端副本放入 `.../resources/app.asar/dist/index.html` 形状的普通目录，临时清单使用 `file:///*/resources/app.asar/dist/index.html` 而非所有 file，目标页只读诊断往返通过；同目录 `unrelated.html` 未出现诊断控件。再次载入目标页后仅有一个控件且诊断往返通过；修改临时 JS 副本的字节后 SHA-256 失配被拒绝，删除脚本的 `src` 后结构检查也拒绝。非法 `write` 动作和带额外字段的请求未收到桥响应。这些测试在原管理器加载、复制 Electron、合成 preload 和禁止外连的条件下完成；没有接触安装文件。

此实验只收窄内容脚本匹配，不证明文件访问权限只覆盖这一页：实际管理器启用 `allowFileAccess`，匹配规则中的 `*` 也可以匹配其他目录内同名路径。浏览器 [match patterns](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns) 和 Electron [`allowFileAccess`](https://www.electronjs.org/docs/latest/api/extensions-api) 将两者分别处理。file 的不透明 origin 和 `postMessage('*')` 不能认证页面脚本；同页观察或伪造合法形状消息仍未解决，不能授予任何写入能力。测试变体仍要求合成环境标记，原安装客户端中的 file 页面、真实 preload、文件路径身份、插件禁用/重启和跨版本均未验证，当前清单没有改为正式 file 版。

后续进一步在独立 profile 内逐字复制原 ASAR 并重新核对完整 SHA-256，以真正的 `file:///.../resources/app.asar/dist/index.html` 打开其中未改动的原页面。测试专有 preload 在页面脚本运行前通过 Electron `webFrame` 注入仓库自有合成 sandbox，替代真实 preload、账号、网络和媒体；原扩展管理器载入临时窄匹配诊断副本。此时 MAIN、ISOLATED、Worker 的只读诊断成功，非法动作及额外字段请求未收到响应；页面重新载入后仍只有一个控件且诊断再次往返。另一独立会话只把临时扩展的预期 JS 指纹改错，ASAR 字节不变，诊断明确报告指纹不匹配并拒绝。两次均使用独立 userData/sessionData/logs、本地请求过滤和复制 Electron，未启动原安装程序或读取真实账号。

此结果证明的是复制运行时、原管理器和 ASAR file 地址在合成 preload 下的组合，而非完整客户端启动或真实 preload/权限通过。测试 preload 的 `webFrame` 只用于设置本地测试替身，不是插件向页面注入代码的方案；扩展仍是临时只读变体。实际账号、插件禁用及 Worker 自然挂起/唤醒、目标安装身份、同页消息伪造与对所有 file 的实际访问能力仍未验证或未解决。

另在该隔离 session 中测试扩展会话移除：仅移除这一个诊断扩展，刷新 ASAR 页面后扩展列表无该项，控件和 MAIN 桥标记均不存在；随后由原管理器重新加载，再刷新页面，控件唯一，点击前输出为空、点击后诊断往返成功。测试临时延迟 Worker 回复，并在内容脚本发出第二次请求后立即移除扩展；等待超过延迟后新页面没有旧结果。测试观察到的是请求已发出及页面结果，并未证明 Worker 已实际接收或自然挂起。页面退出时拒绝尚未返回的 Worker 回调另有隔离脚本测试；真实禁用/卸载界面、Worker 自然生命周期和其他扩展并存仍未验收。

## 测试记录与未完成项

普通追加、播放中追加、三来源点播及同 hash 反例均先以对应会话断言运行，因缺少场景观测失败，接入隔离探针后定向命令通过。file 原诊断测试先因缺少 file 页观测失败，创建临时生产资源副本后通过；file 测试变体最初报告 `script unavailable`，原因是测试 CSP 禁止本地 XHR，允许仅同源连接并继续由 Electron 请求过滤限制地址后通过。所有结果仅是所列隔离行为，不是完整功能验收。

投影测试逐项先观察缺失断言或场景失败，再增加仅测试用的单实例访问器和媒体观察，分别运行 `node --test --test-name-pattern='scoped current-song projection can stop' test/mv3-session.test.mjs`、`node --test --test-name-pattern='projection can keep the original list loop' test/mv3-session.test.mjs`、`node --test --test-name-pattern='sequential suffix projection changes' test/mv3-session.test.mjs`。新增持久化观察先失败为 `persistedDuring` 未定义，再记录宿主持久化结果后通过。命令从 `prototypes/version-adapter` 运行，须按照 [README](../../prototypes/version-adapter/README.md) 准备隔离 runtime，并将当前测试入口复制到该 runtime；不得启动已安装程序。

窄 file 测试 `node --test --test-name-pattern='narrowed file match' test/mv3-session.test.mjs` 首先因缺少目标页观测失败；加入临时匹配和路径形状后通过。再依次增加重新加载及拒绝、非法消息、错误指纹的断言，各次先因相应观测字段缺失失败，接入真实隔离观察后通过；指纹试验只修改 profile 中的 JS 副本并在 finally 恢复。

ASAR 测试分别执行 `node --test --test-name-pattern='unmodified asar file page|asar file diagnostic rejects' test/mv3-session.test.mjs`：先因缺少 file 结果/拒绝或重载等观测而失败，逐项接入真实 ASAR 加载与测试观察后通过。错误指纹位于临时扩展副本，完整 ASAR 与宿主原始资源均未修改。

新增单曲与扩展生命周期分别运行 `node --test --test-name-pattern='ordinary append leaves the current track looping|removing and reloading the diagnostic extension' test/mv3-session.test.mjs`：新增断言先因缺少会话结果失败，再增加隔离观察后通过。扩展会话测试还先因缺少待发请求的观测字段失败，增加测试专用延迟与观察后通过。

本轮逐项先运行新增断言，分别观察到旧原型未拒绝冲突/缺少 hash（`Missing expected exception`）和媒体会话缺少场景结果（`ordinary` 未定义），接入最小拒绝与隔离观察后通过。定向命令依次使用 `node --test --test-name-pattern='cross-source hash conflict|missing host hash' test/adapter.test.mjs` 及 `node --test --test-name-pattern='sorting the ordinary queue keeps audio|selecting the active random mode|pausing and clearing an ordinary|account generation rejects an old list write while' test/mv3-session.test.mjs`；结果只覆盖列出的合成场景。

账号重载候选另以 `node --test --test-name-pattern='synthetic account switch reload' test/mv3-session.test.mjs` 先因 `ordinary` 结果未定义失败，加入隔离会话后通过，并断言旧曲与旧队列确实仍被恢复。实验没有删除 `current_song` 或 `MusicQueue`：宿主 PlayerControl 初始化会读取前者和恢复音频源，MusicQueue 会持久化后者。旧账号哨兵是测试单独写入的字符串，并非插件列表存储实现。整页重载会中断页面交互且未验证真实 preload、真实账号、真实 IPC、身份切换原子性，不能作为已批准的产品事务，也不得用于普通浏览、添加或整理。

曾核查通过实例 `currentSong` 赋空，再等待宿主自行持久化的候选。[SongQueue](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/SongQueue.js#L4-L15)确实定义空曲对象，但 [PlayerControl 的 currentSong watcher](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L571-L583)只重置进度与歌词相关状态；`current_song` 在播放成功和本地封面恢复时写入，在初始化时读取。固定指纹 bundle 中的所有 `current_song` 引用也只对应这些写入和读取，未发现赋空时自动写回。故该候选缺少所需持久化前提，未予实现。

随后经用户授权，仅对隔离合成 profile 验证单键清理：`node --test --test-name-pattern='synthetic account switch with an owned' test/mv3-session.test.mjs` 先因缺少会话结果失败，实施以上实验步骤后通过。备份仅在测试进程保留；清理 profile 后不向新账号回写旧当前曲，不触碰真实数据。这个实验使用普通 XHR 来模拟旧请求，与真实 preload/IPC 的取消或副作用不能等同；产品仍须解决保存失败、崩溃中断、账号变化竞态、既有异常数据和自有五列表事务。

还需验证真实 file 页扩展生命周期、真实账户切换及旧异步结果、本地文件句柄恢复、云盘鉴权、来源冲突选择、歌曲级记录和当前列表同步。五列表产品功能、持久化、错误回滚和 UI 尚未因本报告自动完成；真实来源和账号须另获授权后在可用环境验收。

## #2 验收逐条自检（2026-11-15）

按 [GitHub #2](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/2) 当前 12 条验收顺序核对；以下为实现者自检，不是正式代码审查。隔离结果均不代表真实客户端验收。

| 条目 | 本票现有证据及状态 |
| --- | --- |
| 1. 固定构建和隔离 | 已记录 ASAR、JS、复制 EXE 指纹、合成账号/资源、触发步骤和不启动原程序的隔离前提。 |
| 2. 原生入口与模式 | **部分通过（含一项「不适用」）**：宿主原生入口通道（`webContents.send('play-next-track')`/`('play-previous-track')`）实测驱动普通队列 A→D→A，每首有独立时间戳且晚于我发送的时刻；顺序自然推进、单曲模式静音循环、随机排序有证据。四个系统入口的 click 经源码核对全部收敛到这条同一 IPC（托盘菜单项、任务栏缩略图、全局快捷键 `Alt+CommandOrControl+Left/Right`、macOS TouchBar），渲染侧由 PlayerControl 内部同一个 `ln()` 处理。**不适用**：实体媒体键——`MediaPlayPause`/`MediaNextTrack`/`MediaPreviousTrack`/`MediaStop` 在 ASAR 中计数为 0，宿主未接系统媒体键。**移交 #7**：真实点击托盘/缩略图按钮（本轮只发送它们 click 里的同一条 IPC）；故障路径仍未验证。 |
| 3. 追加、排序、点播恢复、清空 | **部分通过**：新增「指定曲从头点播」与「从记录恢复」实测——A 已播到 1.49 s，点播 D 后同一媒体元素 src 切到 track=D 且 currentTime 从 0.09 s 重新增长；记录在 D 时恢复把 D 交给宿主，元素同样从 0.09 s 起播，空列表恢复只回提示、媒体启动计数不变。本轮再补：**随机/列表循环/单曲循环三种模式**下恢复都真实起播记录曲且模式不变；恢复后记录随真实推进更新（D→C）；删除记录曲后回退到原后一首（`recordAfter:"C"`）、否则前一首（`recordAfter:"A"`），回退目标也真实起播。**确认清空**：`requestClear`→用户确认→`confirmClear` 后才 `pause`+清队列+清记录，模式不变；非当前列表清空不影响当前播放；在途播放意图在调用宿主**之前**被拒（`deferredAfter.state="rejected"`，`started` 只有 `["A"]`）。队列 `[A,D]`、模式 `3` 均不变，全程无错误曲先播。**仍缺**：真实确认交互 UI（属 #4）、真实账号下的清空事务。 |
| 4. 来源身份与实际开播 | 不同 hash 的合成在线、本地和云盘按顺序实际启动静音媒体，且不改请求 hash；真实文件、云盘鉴权及重启恢复属于 #5 和最终验收，不能由合成媒体代替。 |
| 5. 不越界接管 | 本轮没有修改宿主或安装资源，也没有在真实宿主全局劫持 Audio、原型、定时器或 IPC。隔离测试用 sandbox 替身与单实例投影均仅为实验，不是交付适配。已识别的宿主陷阱：宿主 PlayerControl 卸载时 `removeAllListeners('play-previous-track'/'play-next-track'/'volume-up')`，故插件只包装 exposed 方法、不挂同名 IPC 监听。 |
| 6. 可重复证据及缺口 | 本报告提供运行命令、正反例与逐条观察值（本轮新增第三轮证据节）。**本票仍未完成、不由本报告宣布通过**，也未被用来解锁 #3–#7 的门槛；真实客户端主窗口、真实账号事务与真实点击记为缺口并移交 #7。 |
| 7. 官方模板及 MV3 最小诊断 | 固定模板来源和差异见 [#2 诊断报告](ticket-2-mv3-diagnostic.md)；原管理器在隔离实例载入只读 MV3 诊断，非正式安装包。 |
| 8. 目标运行时跨世界通信 | 原管理器、复制的对应 Electron、逐字 ASAR file 页的限定诊断往返通过。**真实 preload**：从只读 ASAR 抽出 `electron/preload.cjs` 原件装载，暴露面与源码逐键相符（`electron`/`electronAPI` 20 键/`kugouapi`、`platform=win32`），`kugouapi.request` 经测试自有的 `ipcMain.handle('kugouapi:request')` 真实往返。本轮新增三世界可写桥实测：ISOLATED 面板捕获用户意图 → MAIN 纯能力层执行 `snapshot`/`append`/`play`/`pause` → Worker 持久层以 `sender.id === chrome.runtime.id` 校验并落盘；页面世界无扩展 runtime（`pageRuntime:false`）、多字段消息被拒、写入仅发生在点击插件自有节点且跨整页重载保留。**仍缺／移交 #7**：当前客户端主窗口（本轮是复制运行时 + 合成页 fixture）与同页消息可信性（同页脚本仍可伪造合法形状消息直达能力层，其效果与宿主页面自身能力等价）。 |
| 9. 只读数据边界 | 诊断只回传合成账号 ID 和各来源计数，不提供存储命名空间或任意写操作。本轮补齐可写侧边界：存储键 `moekoe-multi-playlist:prototype`、命名空间、账号代次、形状与上限（5 列表/500 项/hash 128/name 200/id 128/account 64/source 枚举）全部由 Worker 决定，页面无法指定；7 项 Worker 单元测试覆盖越界形状、过期代次、他账号与非本扩展 `sender`，并经变异验证。 |
| 10. 指纹与结构拒绝 | 在 ASAR file 页实测错误预期指纹拒绝；缺失脚本、多个活动播放器、账号/结构失配另有隔离或规则证据；可写层 MAIN 侧写入前也校验 build 指纹。真实客户端版本和写入事务 **未通过**。 |
| 11. API 与权限 | 逐项核对见「扩展 API 与权限逐项核对」：诊断原型 manifest 无 `permissions`、无 `host_permissions`，只用到 `chrome.runtime.id`、`chrome.runtime.onMessage.addListener`、`chrome.runtime.sendMessage`（均不需声明权限）；可写原型声明且只用到 `chrome.storage.local.get/set`（理由：MV3 Service Worker 内存不可依赖，列表与代次必须持久化）。两个原型都无远程脚本、无第三方依赖。**未通过**：`content_scripts.matches` 目前只匹配 `http://127.0.0.1/*`（fixture 专用），本轮用 `host-origin` 实测它**不覆盖**宿主的 `localhost` 来源，也不覆盖 ASAR `file://` 页；正式最小权限清单须按「ASAR file 页 + localhost:8080 + testnet 域」三类来源设计。 |
| 12. 重载与退出清理 | 页面重载及隔离扩展会话移除后刷新、再加载通过，非法字段/动作与失配被拒绝；整页重载后写入保留且面板唯一（无重复注入）。本轮新增 Worker 生命周期实测：空闲 45 秒后实例令牌改变、内存计数器归零（真实被销毁并重启），持久化列表原样恢复。**未通过**：真实管理界面禁用/卸载、自然挂起的精确触发条件、真实页面生命周期。 |

后续 #3 负责五列表状态/冲突事务，#4 负责在线菜单与整理 UI，#5 负责本地与云盘真实资源恢复，#6 负责完整账号和异常会话，#7 负责整体与真实资源验收；这些分工不撤销上表中 #2 仍须证明的宿主接入及安全边界。

## 宿主原生入口与真实 preload（2026-11-15 第二轮）

本轮把「宿主接入能力」中此前只有合成替身的两项换成真实对象：装进 BrowserWindow 的是从只读 ASAR 抽出的 `electron/preload.cjs` 原件，驱动队列的是宿主自己 `webContents.send` 的原生入口通道。

### 可复现命令

```powershell
$env:MOEKOE_TEST_ELECTRON = 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'
cd prototypes\version-adapter
Copy-Item -Force test\mv3-electron.cjs 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs'
node --test --test-name-pattern='real extracted preload|designated song' test/mv3-session.test.mjs
node --test test/mv3-session.test.mjs   # 整套 43 项，30 pass / 0 fail / 13 skip
npm test                                # adapter 15 + isolated 3 + preflight 1 = 19 pass
```

副本条目 `resources\app\index.cjs` 必须与工作树 `test\mv3-electron.cjs` 字节一致，否则 `validateEntry` 以 `Refresh the isolated test entry before running` 拒绝运行。本轮实测该条目 54054 B、SHA-256 `1AAD6AA8D1153667CA880B9B6D48E195015DC176A60C0F13ED9B277E95C8A2D5`；改动测试条目后此值随之变化，不属于固定指纹，只有 ASAR/前端脚本/复制 EXE 三个指纹是固定的。

### 观察结果

真实 preload 装载后的暴露面（在隔离运行时的页面里探针读取，与 `electron/preload.cjs` 源码逐键比对）：

```json
{"sandbox":true,"top":["electron","electronAPI","kugouapi"],
 "ipc":["send","invoke","on","once","removeListener","removeAllListeners"],
 "platform":"win32","api":[20 keys],"nativeHost":["getStatus","send","onMessage"],
 "kugou":["generateNewDevice","getDevice","request"]}
```

原生入口驱动普通两首队列（fixture 音源改 8 秒，避免 1.2 秒自然结束造成假阳性）：

- 开局 `addSongToQueue('A','A','','fixture')` → 观测到 A 开播；
- 记下时刻后 `win.webContents.send('play-next-track')` → 观测到 D 开播，且该次开播时间戳落在我发送之后 3000 ms 内；
- `win.webContents.send('play-previous-track')` → 观测到 A 再次开播，时间戳晚于发送时刻；
- `started` = `["A","D","A"]`，`afterNext.current` = `D` 且 `playing` 为真，队列全程 `["A","D"]`，模式 `3`→`3`；`mediaAttempts` 为 `null`（未启用计数替身）；`blockedRequests` 0。
- `kugouapi.request` 的真实往返由测试自有的 `ipcMain.handle('kugouapi:request')` 承担，`ipcRoutes` 记录到 `/song/url`、`/privilege/lite` 等。

指定曲从头点播（直接读宿主自己的媒体元素，而不是读包装调用）：

- 先让 A 播起来：`beforeProbe` = `{src:"…track=A&tone=long", time:1.49, paused:false, duration:8}`；
- 点播 D：`startProbe` = `{src:"…track=D&tone=long", time:0.09, paused:false, duration:8}`；
- 700 ms 后 `laterProbe` = `{…time:0.79}`，`currentAfter` = `D`，队列仍 `["A","D"]`，模式 `3`→`3`，媒体启动只有两次。

即：宿主对同一个媒体元素换 src 后 currentTime 回到 0，随后继续增长——这是「点击指定曲从头播放」的真实观察证据，不是准备阶段返回值推断。

从记录歌曲恢复（同一套观测）：

- 建两条列表：索引 2 为 `[A,D]` 且记录在 D，索引 3 为空，索引 4 有歌但无记录；
- 空列表 `restore(3)` 返回 `{kind:'empty', hint:'列表为空'}`，媒体启动计数 `1 → 1` 不变（只有先前为保证有当前曲而播的 A）；
- 无记录列表 `restore(4)` 规划 `{kind:'first', hash:'A'}`；
- 记录列表 `restore(2)` 返回 `{kind:'record', hash:'D'}`，把 D 交给宿主 `addSongToQueue` 后：`probe` = `{src:"…track=D&tone=long", time:0.09, duration:8}`，400 ms 后 `laterProbe` = `{…time:0.49}`，`currentAfter` = `D`，队列 `["A","D"]`，模式 `3`→`3`，`started` = `["A","D"]`。

（上述 `time` 读数为本次运行的落点，存在约 0.01 s 的媒体时钟抖动，判据见第三轮第 2 节的区间说明。）

### 本轮测试结果

（以下为第二轮当时的快照，项数已被第三轮取代；秒数未逐次记录，只看项数与通过/失败数。）

- `node --test test/mv3-session.test.mjs`：44 项，31 pass / 0 fail / 13 skip（跳过的仍是已取消的插件待播与 file 变体历史项）。
- `npm test`：19 pass / 0 fail（adapter 15 + isolated 3 + preflight 1）。
- 副本条目当次 SHA-256 `0347649D3202AE6EE07FA6F87DC53A22A04A1330FBDD5143B3C2AE1B2C9A2601`（换行口径见第三轮「换行与指纹」一段）。

### 扩展 API 与权限逐项核对

`prototypes/version-adapter/mv3-diagnostic/manifest.json`：`manifest_version` 3，无 `permissions`、无 `host_permissions`，`background.service_worker` 为 `worker.js`，两条 content script 分别装 `main.js`（`world: MAIN`）与 `isolated.js`（默认 ISOLATED）。

对 `mv3-diagnostic/*.js` 逐个匹配 `chrome.[a-zA-Z.]+` 得到的全部用法只有三项：`chrome.runtime.id`（Worker 校验 `sender.id`）、`chrome.runtime.onMessage.addListener`（Worker 接消息）、`chrome.runtime.sendMessage`（ISOLATED 向 Worker 申请许可）。三项都不需要声明权限，也没有 storage/host/moekoe 权限。`prototypes/version-adapter/package.json` 无任何依赖（adapter、serve、测试全部用 node 内置模块），无远程脚本。

新增理由与仍缺的部分：`content_scripts.matches` 当前是 `http://127.0.0.1/*`，只覆盖 fixture。第三轮 `host-origin` 实测确认它**不覆盖**宿主的 `localhost` 来源（`injectedOnLocalhost:false`、`injectedOnLoopback:true`），也不覆盖生产环境实际使用的 ASAR `file://` 页（宿主主窗口 URL 由 `networkMode` 决定，见第三轮第 6 节）。上线清单须按「ASAR file 页 + `http://localhost:8080` + `https://app.testnet.music.moekoe.cn`」三类来源重新设计并逐项核对 Electron 扩展管理器的匹配行为，属于 #3 之后的事；本轮不把原型清单改成正式超集。

可写原型 `prototypes/version-adapter/mv3-writable/manifest.json` 在诊断原型之上只多声明一项权限：`"permissions": ["storage"]`。理由是 MV3 Service Worker 的内存状态会丢失（第三轮第 5 节实测到实例被销毁重启），五列表、记录与账号代次必须持久化。逐项匹配其三个 world 的 `chrome.*` 用法得到：Worker 用 `chrome.runtime.id`、`chrome.runtime.onMessage.addListener`、`chrome.storage.local.get`、`chrome.storage.local.set`；ISOLATED 用 `chrome.runtime.sendMessage`；MAIN 层**不使用任何扩展 API**。没有新增 `host_permissions`，`storage` 之外无其他权限，无远程脚本，无第三方依赖。

### 可写桥的防伪造结论（未通过）

现状：ISOLATED 与 Worker 之间有扩展侧校验（`sender.id === chrome.runtime.id`、`sender.tab` 存在、`sender.url` 前缀、消息键集合精确等于 `action`），页面脚本无法冒充这条链——页面没有该扩展的 `chrome.runtime`。但**写操作不可能放在这条链上**：宿主队列对象（`$pinia._s`、`PlayerControl`）只在 MAIN world 可见，而 MAIN world 与页面共享同一个 JS 世界。

因此「MAIN 收到某条消息就执行写入」的方案一定可以被同页脚本伪造：任何 `window.postMessage` 的形状、任何 nonce、任何 MessageChannel 端口移交，页面都能观察到并复用；把凭据藏在 MAIN 闭包里也无效，因为页面能直接调用 MAIN 暴露的函数。本轮没有找到在此宿主上既能让 MAIN 拿到宿主对象、又能让页面无法伪造授权的机制，故不设计「看起来正当」的桥，只把结论记为缺口：

- 已成立：跨世界通道的**身份**可以证（ISOLATED/Worker 侧的 `sender` 校验）。
- 未成立：跨世界**写入授权**的防伪造；本轮未验证任何写操作。

若产品接受「宿主页面本身是可信的，威胁模型只覆盖宿主脚本缺陷与其它扩展」，则可以把契约降级为「固定动作+固定字段+账号代次+build 指纹校验」，但这是产品决策，不是本文档能宣布的通过。

**后续（第三轮）**：用户批准按重画的信任边界实现可写桥——ISOLATED 为可信 UI 层、Worker 为可信持久层、MAIN 为纯能力层，并明确记录「同页脚本可绕过插件 UI 直接操作宿主队列、其效果与宿主自身能力等价」这一残留风险。该实现与其实测见下文「第三轮」第 4 节；它**不是**对上文防伪造结论的推翻，也不写「认证成立」。

### 本轮明确未通过／未验证

- 实体媒体键：ASAR 内不存在 `MediaPlayPause`/`MediaNextTrack`/`MediaPreviousTrack` 任何字符串，宿主没有接系统媒体键，这一入口在本宿主上不可能通过。
- 真实点击任务栏缩略图按钮与托盘菜单项：本轮只发送了它们 click 处理里同一条 IPC，没有驱动真实 UI 点击。
- 当前客户端主窗口：所有观察都在复制的运行时 + 合成页 fixture 上，原安装正在运行且被禁止操作。
- 运行时「从记录歌曲恢复」的空列表提示、第一首回退与记录曲起播已补上（见上）；但随机/单曲模式下的恢复、以及恢复后记录随播放推进的更新仍未验证。
- 确认清空 UI 与记录清理、在途清空、Worker 自然挂起/唤醒。

## 第三轮：确认清空、模式矩阵恢复、可写桥、Worker 生命周期与宿主来源（2026-11-15）

本轮按「能力集」口径推进 #2：证明 #3–#7 依赖的宿主接入能力在隔离环境成立，真实客户端主窗口、真实账号事务与真实托盘点击记为缺口并移交 #7。以下全部为隔离证据，**不是真实环境验收**。

### 可复现命令

```powershell
$env:MOEKOE_TEST_ELECTRON = 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'
cd prototypes\version-adapter
Copy-Item -Force test\mv3-electron.cjs 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs'
node --test --test-name-pattern='confirming a clear|host itself completes' test/mv3-session.test.mjs
node --test --test-name-pattern='recorded song in random|playback record follows|falls back to the next song' test/mv3-session.test.mjs
node --test --test-name-pattern='writable write needs the click|worker being left idle' test/mv3-session.test.mjs
node --test --test-name-pattern='origin-string specific' test/mv3-session.test.mjs
node --test test/mv3-session.test.mjs   # 整套 54 项：41 pass / 0 fail / 13 skip
npm test                                # adapter 19 + isolated 3 + preflight 1 + writable worker 7 = 30 pass
```

副本条目 `resources\app\index.cjs` 必须与**运行测试的那个工作树**里的 `test\mv3-electron.cjs` 字节一致，否则 `validateEntry` 以 `Refresh the isolated test entry before running` 拒绝运行。

**换行与指纹（重要，勿误判为「指纹不符」）**：`core.autocrlf=true`，同一个 git blob 在不同检出下磁盘字节不同。`test/mv3-electron.cjs` 的 blob 是 LF：69713 B、SHA-256 `1A65AFF6CB2500F0E28BDF5DBD0E244DB5BE47D1EE53980A51C18ADF6E6D8F18`；CRLF 检出（例如集成分支工作树）为 70553 B、SHA-256 `E448F7CC36D3DCBB4B88BC1E442EDC5A1A12845945ACA7581616905FF5F1698D`。从 CRLF 工作树直接 `Copy-Item` 到副本会得到 CRLF 那个哈希。**判定标准是两端逐字节相等**（LF 对 LF、或 CRLF 对 CRLF 都可通过），不是某个固定值；`validateEntry` 比的就是工作树当前磁盘字节。本轮实测数值按**LF 归一后**记录（上面 69713 B 那组）；每改一次测试条目此值都变，**它不是固定指纹**，固定指纹只有 ASAR、前端脚本与复制 EXE 三个。

### 1. 确认清空当前列表

统一模型：确认清空 = 用户确认（`requestClear` → 用户接受 → `confirmClear`，令牌一次性）→ `pause` + 清宿主队列 → 清记录 → 记录代次 `epochs[index] += 1` 使未提交的播放意图作废 → 模式不变。

`ordinary-confirm-clear` 观察值：

```json
{"setup":{"otherClear":{"itemsAfter":0,"recordAfter":null},
          "request":{"token":"clear-2","index":2,"items":2},
          "currentListBefore":["A","D"],"recordBefore":"D"},
 "afterOtherClear":{"current":"A","playing":true,"queue":["A","D"],"starts":1},
 "deferred":{"token":"play-1","state":"pending"},
 "cleared":{"confirmed":{"index":2,"items":0,"record":null},"items":[],"record":null},
 "deferredAfter":{"state":"rejected","error":"播放意图已失效：拒绝播放"},
 "started":["A"],"queueAfter":[],"playingAfter":false,"currentAfter":"A",
 "modeBefore":"3","modeAfter":"3"}
```

要点：① 非当前列表（索引 3）的确认清空不影响当前播放的 A（`afterOtherClear.playing` 为真、队列仍 `["A","D"]`）；② 当前列表清空后队列为空、播放状态为假、记录为 `null`、模式仍 `3`；③ 在途播放意图在**调用宿主之前**被拒（`deferredAfter.state = "rejected"`），`started` 只有 `["A"]`，没有错误曲先播。

**宿主观察（不是插件保证）**：`currentAfter` 仍是 `"A"`——宿主 `pause()` + `clearQueue()` 之后 `currentSong` 仍保留上一首。测试断言就写 `"A"`，并在代码注释里标注这是观察到的宿主行为。

`ordinary-clear-host-pending` 单独证明宿主自身的边界：`started:["A","B"]`、`queueAfter:["B"]`、`playingAfter:true`——**宿主已经在解析中的播放请求不会被 `clearQueue` 撤回**。这正是插件必须自持播放意图（`beginPlay`/`commitPlay`）的原因；本票不声称能取消已进入宿主的请求。

### 2. 模式矩阵下的恢复

`ordinary-restore-random` / `ordinary-restore-list` / `ordinary-restore-single` 三种模式各跑一次真实会话（0=随机、1=列表循环、2=单曲循环、3=顺序）：

- `started` = `["A","D"]`；`probe` = `{src:"…track=D&tone=long", time≈0.08–0.09, paused:false, duration:8}`；400 ms 后 `laterProbe.time` ≈ 0.48–0.49；
- `modeBefore == modeAfter`，分别为 `'0'`/`'1'`/`'2'`；队列 `["A","D"]` 不变。

时间读数是**区间**而非固定值：random 实测 0.09 / 0.49，list 与 single 实测 0.08 / 0.48（同一断言，媒体时钟与采样时机抖动，不是断言放宽）。断言本身判的是「换 src 后 currentTime 回到近 0 并继续增长」：`time < 0.5` 且 `laterProbe.time > probe.time`（`test/mv3-session.test.mjs:229-230`），与该曲实际落在 0.08 还是 0.09 无关。

即「恢复按钮从记录歌曲开头开始播」在随机、列表循环、单曲循环下都有真实媒体启动证据，且模式不被改写。

### 3. 记录随真实播放推进、删除回退

`ordinary-record-advance`：宿主队列 `[D,C]`、列表 2 = `[D,C]` 记录在 D；恢复把 D 交给宿主 → 真实推进到 C 开播 → `recordAfterAdvance` = `{hash:"C"}`（`recordWhenD` 为 `{hash:"D"}`）。`started` = `["A","D","C"]`。

`ordinary-record-removal`：列表 2 = `[A,D,C]` 记录 D，列表 4 = `[A,D]` 记录 D；删除记录曲后 `droppedTwo` = `{removed:"D", recordAfter:"C", length:2}`（原后一首优先）、`droppedFour` = `{removed:"D", recordAfter:"A", length:1}`（无后一首则前一首）。随后分别点播回退目标：`started` = `["A","C","A"]`，`probe` 的 `track=C`、`time≈0.08`（同一断言 `time < 0.5`，实测落点随媒体时钟抖动，见上节说明），剩余列表 `["A","C"]` 与 `["A"]`。

教训（写入排查记录）：`addSongToQueue` 只能启动**宿主队列里已有**的曲目；removal 场景最初以 `Timed out waiting for diagnostic session` 失败，就是因为回退目标 C 不在宿主队列里，先 `setQueue` 再点播即可。

### 4. 可写桥最小原型（按新信任边界）

目录 `prototypes/version-adapter/mv3-writable/`（`manifest.json`、`worker.js`、`isolated.js`、`capability-bridge.txt` → 构建产物 `capability-main.js`、`build-main.mjs`）：

- **ISOLATED = 可信 UI 层**：面板与按钮由插件自己创建并持有，用户意图只从自己的节点捕获；来自 `window` 的 message 一律按**不可信数据**处理，只校验形状、从不当作指令。
- **Worker = 可信持久层**：只接受 `sender.id === chrome.runtime.id`；存储键 `moekoe-multi-playlist:prototype`、命名空间、账号代次、形状与上限（5 列表 / 500 项 / hash 128 / name 200 / id 128 / account 64 / source ∈ {online,local,cloud}）全部由 Worker 决定，页面无从指定。
- **MAIN = 纯能力层**：只做 `snapshot`/`append`/`play`/`pause` 四个原子动作，写入前校验 build 指纹，不做策略、不接受任意存储键、不持有凭据。

`writable-append` 真实会话观察值：

```json
{"ready":{"accountId":"900000001","generation":1,"first":0},
 "pageRuntime":false,
 "beforeForgery":2,
 "forgedAppend":{"ok":true,"queue":3},
 "forgedMalformedAnswered":false,
 "afterForgery":3,
 "clicked":{"snapshot":3,"added":["online:B"],"generation":1,
            "saved":{"ok":true,"generation":1},"queue":4},
 "afterReload":{"accountId":"900000001","generation":1,"first":1},
 "panelsAfterReload":1}
```

含义：① `pageRuntime:false`——页面世界没有扩展 `chrome.runtime`，不能触达 Worker；② 形状合法的页面消息**确实**能直达纯能力层并把宿主队列从 2 加到 3（`forgedAppend.ok === true`）——这是**已记录的残留风险**：同页脚本可以绕过插件 UI 直接操作宿主队列，但其效果与宿主页面本来就能做的事等价，**不是本插件引入的能力**；③ 多一个字段的消息 `forgedMalformedAnswered:false`，被拒；④ 真正的列表写入只发生在点击插件自有节点时（`clicked.added = ["online:B"]`，队列 2→4）；⑤ 整页重载后写入仍在（`generation` 1、首列表长度 1），且只有一个面板（无重复注入）。

Worker 单元测试 `test/writable-worker.test.mjs`（7 项）覆盖：非本扩展 `sender` 被忽略、存储键/命名空间永远由 Worker 决定（调用方传 `key`/`namespace` 也无效）、过期代次拒绝、他账号拒绝、7 类越界形状拒绝、未知动作拒绝、新账号开新代次且不继承旧列表。

**变异验证（本轮重做并逐项复现）**：临时把 `worker.js` 的两处校验去掉——第 58 行 `if (!sender || sender.id !== chrome.runtime.id) return false;` 改成 `if (!sender) return false;`，并整行删除第 50 行 `if (stored.generation !== message.generation) return …`——然后 `node --test test/writable-worker.test.mjs`：

```text
ℹ tests 7    ℹ pass 4    ℹ fail 3
✖ a sender that is not this extension is ignored
✖ a save with a stale generation is refused and changes nothing
✖ a new account id starts a fresh generation and does not inherit the old lists
```

即 **7 项中 3 项失败，且正是这三项**（失败原因与所删校验一一对应：来源校验、代次校验、代次推进）。单独去掉来源校验只失败 1 项（`a sender that is not this extension is ignored`）。随后按备份恢复 `worker.js`，`git status --porcelain` 无输出、文件与 HEAD blob 逐字节一致（LF 3753 B、SHA-256 `15C0765CF2631F4FF496C0199C1A6EE809CB41BD6DEA3B1EC3CBA058E97B8627`），恢复后 7/7 pass。变异只用于确认断言会咬，未提交、未改动任何测试断言。

**措辞纪律**：以上只证明「跨世界通道的身份可以证（`sender.id`）」与「固定动作+固定字段+账号代次+build 指纹的写入契约可用」，**不构成「认证成立」**，也不声称同页脚本无法伪造授权。

### 5. Worker 自然挂起/唤醒

`writable-lifecycle`（本次约 47.5 s）观察值：

```json
{"idle":{"before":{"instance":"83bc99f6-6462-4976-8a8b-c31ab0224184","answered":4,"generation":1,"first":1},
         "after":{"instance":"945dd796-f09c-43df-a5c5-6f9c92543a4b","answered":1,"generation":1,"first":1},
         "seconds":45}}
```

即：空闲 45 秒后 Worker **实例令牌改变、内存计数器归零**（真实被销毁并重启），而持久化列表原样恢复（`generation` 1、首列表长度 1）。内存态确实会丢，状态只在 `chrome.storage.local`——与 MV3 约束一致。

**令牌值每轮随机，不可比对字面值**：`INSTANCE` 由 `crypto.randomUUID()` 在每次 worker 模块求值时生成，上面两个 UUID 只是本次运行的取值；别人重跑得到别的值（例如合并代理实测 `6b4db4da…`/`0033e86e…`）属正常。可断言且已断言的只有「**变了**」（`before.instance !== after.instance`）与「存储仍在」（`generation`/`first` 不变）。未证明的部分：这不是「自然」挂起的精确触发条件复现（由测试拉长空闲窗口观察），也未覆盖浏览器/宿主强制终止策略差异。

### 6. 宿主来源匹配结论（只写结论，未改原型清单）

宿主主窗口 URL 由 `networkMode` 决定（ASAR `electron/appServices.js:101-111`，源码确认）：

- `isDev` 或 `networkMode == 'devnet'` → `mainWindow.loadURL('http://localhost:8080')`
- `networkMode == 'testnet'` → `mainWindow.loadURL('https://app.testnet.music.moekoe.cn')`
- 其余（主网默认）→ `mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))`，即 ASAR 内的 `file://`

新增只读场景 `host-origin`，在同一个真实扩展宿主里分别用两个 origin 打开同一份 fixture：

```json
{"hostOrigin":{"injectedOnLocalhost":false,"injectedOnLoopback":true,
               "pattern":"http://127.0.0.1/*","loadedName":"MoeKoe isolated diagnostic prototype"},
 "blockedRequests":0,"runtime":{"electron":"42.11.18"}}
```

结论：`matches: ["http://127.0.0.1/*"]` 只覆盖 loopback，**不覆盖宿主的 `localhost` 来源**（`localhost` 与 `127.0.0.1` 是不同 origin 字符串）。因此上线清单必须按实际部署形态覆盖三类来源：ASAR 内 `file://` 页（生产形状路径匹配已在 `file-narrow` 场景实测生效，`matchedTargetPath:true`、同目录 `unrelated.html` 未注入）、`http://localhost:8080`（开发网）、`https://app.testnet.music.moekoe.cn`（测试网）。本轮**不**把原型清单改成正式超集，具体清单与最小权限设计随 #3 之后处理。

### 已识别的宿主陷阱与规避方式

1. 宿主 PlayerControl 卸载时执行 `window.electron.ipcRenderer.removeAllListeners('play-previous-track')` / `('play-next-track')` / `('volume-up')`。这是 **removeAllListeners**，插件若把监听挂在同名通道上会被连带清掉（或反过来清掉宿主自己的）。规避：插件只包装 exposed 方法（`pause`/`addSongToQueue`/…），不挂同名 IPC 监听。本仓实现遵守这一点；测试里的 `watchIpcListener` 只是测试侧合成观测，不是插件代码。
2. 四个系统入口（托盘菜单项、任务栏缩略图按钮、全局快捷键 `Alt+CommandOrControl+Left/Right`、macOS TouchBar）的 click 全部收敛到同一条 `mainWindow.webContents.send('play-next-track')`；渲染侧由 PlayerControl 内部同一个 `ln()` 处理。因此「原生下一首/上一首」能力可以用这一条 IPC 验证，但**真实点击**未驱动。
3. `MediaNextTrack`/`MediaPreviousTrack`/`MediaPlayPause`/`MediaStop` 在 ASAR 中计数为 0（`globalShortcut` 出现 26 次，注册的都是普通组合键）——宿主未接系统媒体键，实体媒体键入口在本宿主上**不适用**。

### 本轮测试结果与提交

- `node --test test/mv3-session.test.mjs`：**项数固定 54**，结果 41 pass / 0 fail / 13 skip；耗时随机器负载浮动，本轮与合并代理的多次实测落在**约 140–160 s**（本机 141 s / 142.5 s / 156 s）。**判据是项数与通过/失败数，不是秒数**（跳过项仍是已取消的待播与 file 变体历史项）。
- `npm test`：30 pass / 0 fail（adapter 19 + isolated 3 + preflight 1 + writable worker 7）。
- 提交：`411bc1b` 确认清空与播放意图、`eae5d9d` 模式矩阵恢复与记录、`63767b4` 可写桥原型、`05ceb9d` Worker 挂起/唤醒、`726a06c` 来源匹配实验、`e1283e2` 本文档第三轮证据节。
- 定向回归口径：以上数字是**两套**测试各自的整套结果，不是把多批定向测试数量相加。

### 本轮明确未通过／未移交清单

- 真实客户端主窗口、真实账号事务、真实托盘/缩略图点击：隔离环境不可得，**移交 #7**。
- 实体媒体键：**不适用**（宿主能力缺口，附 ASAR 查证结论）。
- 可写桥的防伪造「认证」：未成立，也未声称成立；残留风险已记录（同页脚本可直接操作宿主队列）。
- 确认清空的产品 UI（确认弹窗/文案/取消路径）、五列表持久化、冲突选择 UI：属 #3/#4。
- Worker 自然挂起的精确触发条件、真实扩展禁用/卸载界面、跨版本行为：未验证。


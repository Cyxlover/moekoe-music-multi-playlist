# v1.0.0 发布说明

状态：**v1.0.0**（`integration/multi-playlist` 已完成、PR #52 待合并；本文件是说明文档，不含安装包二进制）。本文件面向使用者，写清这一版能做什么、已知限制、哪些没覆盖、以及验证口径。每条结论都指到票号或 `docs/validation/` 里的具体文档；指不到出处的写「未核对」。

## 1. 这是什么

「多播放列表」是 MoeKoe Music **1.7.2** 的独立 Chromium **Manifest V3** 插件（`manifest_version: 3`、`plugin_id: moekoe-multi-playlist`、`minversion: 1.7.2`、权限只有 `storage`）。它在宿主音乐页面右侧加一个面板，让你给每个账号维护五个自己的播放列表，并把「加歌 / 点播 / 从宿主队列整份覆盖」都做在**宿主自己的队列**上：插件不接管播放、不建第二套队列、不改宿主的主程序文件。

**怎么装**：不在这里重抄步骤（细节会随版本过期）。看 `prototypes/version-adapter/README.md` **§2「安装」**（管理器安装与手动解压两条路，以及装完必须刷新页面或重启客户端才重新注入），卸载看同文件 **§5「禁用与卸载」**，打包看 **§10「生成物与打包」**。

## 2. 能做什么

### 多列表与列表管理

- **每账号五个列表，持久在 `chrome.storage.local`**，切账号各一套；首次接入会把宿主当时的队列导入列表 1，并在面板告诉你导入多少、跳过多少（#3，`docs/validation/ticket-3-five-lists-persistence.md`）。
- **结果行随成功命令清空，失败提示只被同类结果替换**，不会一失败就永久挂着（#25，`docs/validation/ticket-7q-notice-lines.md`）。
- **空列表与「正在播放」都有文字提示**（#43，`docs/validation/ticket-13-spec-hints.md`）。

### 加歌

- **在线歌曲右键「添加到播放列表」**，加进去之后可以拖动排序、删除整理（#4，`docs/validation/ticket-4-online-menu-and-lists.md`）。
- **右键写进去的是你当下指着的那一行**：早先版本会错写成上一首，已在 #41 修掉（`docs/validation/ticket-41-online-menu-identity.md`）。
- **换页面/换路由后，这一页的第一次右键就有插件项**（#49，`docs/validation/ticket-7x9-first-menu.md`）。
- **贴底、贴边那一行也点得到**：子菜单会翻到上方、宿主菜单会被夹回视口，最后又把判据从「在视口内」换成「点得到」（#34 / #44 / #50，`docs/validation/ticket-7x2-submenu-flip.md`、`ticket-7x7-menu-clamp.md`、`ticket-7x10-reachable-clamp.md`）。

### 点播与跟随

- **点歌之后面板立刻把那一行显示成「正在播放」**，不等下一轮观测（#23，`docs/validation/ticket-7n-playing-highlight.md`）。
- **宿主自己换歌时面板跟着挪**，只挪「正在播放」这一行（#33，`docs/validation/ticket-7x-host-song-follow.md`）。
- **播放条与歌单页封面的来源规则**：只给在线歌曲取封面，本地与云盘不取（#27，`docs/validation/ticket-7s-covers.md`）。
- **播放条歌手来源**：`#51` 已修完并合进集成，**含在本版**——从面板点播在线歌曲时，取图那一次 `/privilege/lite` 顺带取回 `singername` 并写进封面缓存，播放条不再回落到宿主的 `MoeJue` 兜底；终包上三个样本（主样本「成立措、勒毛索南卓玛 - 金山之家」、同一行复播、对照「华旦」）歌手全对，复播的 `/privilege/lite` 为 0 行（负缓存里已带 `singer`），没有任何一处 `MoeJue`（`docs/validation/ticket-51-playback-author.md` §10）。取不到 `singername` 时仍会回落，见同文件 §6 与本文 §4。

### 队列替换选取器

- **宿主整体替换队列时**，插件给你选一个列表整份覆盖，并在确认时按 key 复查防误判（#14，`docs/validation/ticket-7e2-queue-adoption.md`）。
- **取消之后弹窗不会自己回来**：回合竞态已修，修后有真机复验（#21，`docs/validation/ticket-7l-adopt-reopen-race.md`，复验见 `ticket-7p-real-round3.md` §3.1）。
- **「播放全部」时的陈旧选取器**：数字可能落后一拍，但确认动作一定安全（#36，`docs/validation/ticket-7x4-playall-stale-picker.md`）。

### 账号与失败处理

- **账号切换、会话恢复与播放失败**各有明确落点：切换时先停播放再切会话，未登录时面板进入只读等待并每秒重试（#6，`docs/validation/ticket-6-accounts-sessions-and-failures.md`）。
- **两条高优先缺陷已修**（#15，`docs/validation/ticket-7f-defect-fixes.md`）。
- **整包指纹每个页面只验一次**（失败不缓存、重载重验），**DOM 观测加 300 ms 去抖**；这一轮同时出了副作用审计（#32，`docs/validation/ticket-7v-bridge-cache.md`、`docs/validation/ticket-7v-side-effects-audit.md`）。

### 真机轮覆盖范围（#37 四格各一句）

- **A 格（#33 面板跟随宿主换歌）**：三条路径（播放条「下一首」、队列点选、原生媒体快捷键）里两条有效，队列点选那条观测无效；同时如实记了「零写入不成立」的归因。
- **B 格（#34 子菜单贴底）**：缺陷——插件项自己先落到视口外；后续由 #44 夹回视口、#50 换成「点得到」判据并复验。
- **C 格（#35 歌词窗口）**：歌词窗口不出现第二个面板。
- **D 格（#41 右键身份）**：身份逐行正确，但插件项约 1 s 后自己撤掉、换路由后第一击没有插件项；后续由 #41 返工与 #49 修掉并复验。
- 四格与后续各轮的原始读数都在 `docs/validation/ticket-7x-batch-real.md`。

## 3. 已知限制

1. **面板没有虚拟滚动**：491 首的列表会全部渲染（隔离环境量到 999 个可交互控件、`clientHeight 107 / scrollHeight 12823`），长列表的滚动与首次绘制都会变慢（`docs/validation/ticket-7c-panel-styles.md`）。
2. **未登录时每秒轮询一次**只读快照，没有为省电做退避；这条兜底本身在真实客户端未验证（`docs/validation/ticket-3-five-lists-persistence.md`）。
3. **封面只在播放时取，没有预热**：第一次看到某首歌的图会有一次请求延迟；早先的预热方案实测「打开 491 首的列表会连发约 49 次 `/privilege/lite`、持续约 53 秒」，已整段删除（`docs/validation/ticket-7u-no-prewarm.md`）。
4. **`LIMITS.items = 500`**：自己加歌超过 500 首会被**整份拒绝**（不静默截断）；首次导入超过 500 首则按 500 截断并回提示（`docs/validation/final-acceptance-matrix.md` 终态表第 31 行）。
5. **播放确认最多 28 次 × 200 ms 采样**（上限约 5.6 s）：这段时间面板的进度读的是宿主自己持久化的镜像，不是插件写入（`docs/validation/ticket-7i-play-confirmation.md`）。
6. **只浏览一个列表也会写一次存储**（`browsing` 是持久字段）：这是源码事实，写在这里是为了让「操作前后逐字节比」的读数不被误读（`prototypes/version-adapter/adapter.mjs` 的 `browse()`）。
7. **浮层的数字可能落后一拍**（取决于宿主重画节奏，量到 264 ms 与 3.9 s 两级）：确认动作本身有 key 复查兜底，安全性不受影响（`docs/validation/ticket-7x4-playall-stale-picker.md`）。
8. **失败文案只翻译已知的一类**（`bridge timeout` → 「与页面通信超时，请刷新页面后重试」），其他异常按原文展示（只去掉首尾的括号与引号）（`docs/validation/ticket-7q-notice-lines.md`）。
9. **本版没有导入导出**：数据在 `chrome.storage.local`，卸载即丢，请自行备份（`prototypes/version-adapter/README.md` §6）。

## 4. 本版未覆盖

- **任务栏缩略图点击**：未验证（观测手段限制——`list_windows` 里始终没有 `TaskListThumbnailWnd`，`docs/validation/ticket-7d-real-playback-and-system-entries.md` §7.5）。注意**托盘「下一首」是另一条**，已在真机上复验（同文件 §7.4）。
- **实体媒体键**：不适用，不是缺口——宿主 ASAR 内 `MediaPlayPause` / `MediaNextTrack` / `MediaPreviousTrack` / `MediaStop` 四个符号计数全为 0，宿主根本没有注册系统媒体键（`docs/validation/final-acceptance-matrix.md` 终态表第 1 行）。
- **13 条宿主原生「下一首」历史场景**：已从 `skip` 恢复成可跑的隔离证据（入口 `npm run test:retired`，13 条全绿、约 42 s）。真机侧已跑过 5 条（`docs/validation/ticket-7y-retired-real.md` §2、§6 结论表）：`native-fifo` 真机复现 1 条；`native-select`、`native-stale`、`native-reload` **真机无法取证** 3 条（分别缺稳定的队列行选中入口、缺 hold 在途请求与强制 remount 两个钩子、缺 hold 钩子）；`native-repeat` **真机否证** 1 条。其余 6 条**造不出**（同文件 §3：缺夹具钩子或真机无对应入口——`native-clear` 缺 `clear()`、`native-play-all` 缺 `playAllD()`、`native-switch` 无「切换预置队列」入口、`native-reorder` 只能拖拽且会写队列、`file-reload` 与 `file-clear` 依赖 `file://` 夹具页），另 2 条**需授权**（同文件 §4：`boundary` 要人为制造越界输入、`native-remount` 要强制重建播放器组件）。
- **`#51` 播放条歌手来源已修并含在本版**，但仍有回落路径：接口不回 `singername`、离线或取图超时（>600 ms）、换设备或清掉扩展存储之后，播放条仍显示宿主兜底串 `MoeJue`；同曲不同 hash 的双 hash 场景在真机上还没验（`docs/validation/ticket-51-playback-author.md` §6）。
- **真实云盘鉴权与真实文件权限**：未取证（`docs/validation/final-acceptance-matrix.md` 终态表第 15、40、50 行：`queryPermission` 在包装记录上不可用、全仓 `requestPermission` 调用 0 次）。

## 5. 验证口径

- **门禁数字**：`npm test` 22 个文件、**393 项**全绿（本文件定稿时在 `23483a0` 上复跑，`duration_ms 2534.2145`）；`npm run test:all` 24 个文件 / **457 项 / 444 pass / 0 fail / 13 skip / exit 0**。`#51` 合并前在 `implement/ticket-51` 分支上的一次完整运行是 457 / 444 / 0 / 13（`duration_ms 193557.0118`，`docs/validation/ticket-51-playback-author.md` §9.4）；合并后（`23483a0`，`#51d`）复跑同样是 457 / 444 / 0 / 13（`duration_ms 188969.1282`）。
- **13 条 skip 是什么**：全部是 `test/mv3-session.test.mjs` 的 `retiredPending`（宿主原生「下一首」历史场景，`test/mv3-session.test.mjs:1048`），不是失败、不是缺陷；单独入口 `npm run test:retired` 跑这 13 条，13/13 绿。
- **真机证据在哪**：`docs/validation/ticket-7c-real-client-install.md`（安装与注入）、`ticket-7d-real-playback-and-system-entries.md`（面板几何、托盘、媒体键、系统项）、`ticket-7g-real-client-round.md`、`ticket-7k-real-client-round.md`（Esc 与回弹）、`ticket-7p-real-round3.md`（Esc 修后复验）、`ticket-7x-batch-real.md`（#37 四格与后续各轮）、`ticket-7x5-real-matrix.md`、`final-acceptance-matrix.md`（跨票终态表，改判主索引）。
- **口径**：本版在真实客户端按轮次复验；**覆盖范围与未取证项见 `docs/validation/final-acceptance-matrix.md` 与各轮 `ticket-*` 证据文档**（以各文档的「未覆盖」/「观测限制」一节为准）——本文件不复述单项结论，只指路；证据文档里写「未做」「未取证」的，这里不会被写成已通过。

## 相关文档

- `prototypes/version-adapter/README.md`：安装、使用规则、禁用与卸载、调试、未验证项、已知限制、测试、生成物与打包。
- `docs/planning/implementation-run.md`：执行记录与各票终态。
- `docs/validation/final-acceptance-matrix.md`：跨票遗留项终态表。

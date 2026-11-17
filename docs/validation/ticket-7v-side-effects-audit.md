# #32（7v）插件可观察副作用全面审计

> 目的：把插件**已经实现**的全部「用户能观察到的副作用」查清楚、量化成数字，让用户逐条确认或否决。
> 后果：本文档的唯一价值是准确。数字错一个、把「未确认」写成「已确认」、把估算写成事实，这份文档就废了。
> 审计对象：`implement/ticket-32` 分支 HEAD `6ff0a79` 的插件源码（`prototypes/version-adapter/*.mjs` 与
> `mv3-writable/{capability-bridge.txt,worker-bridge.txt,isolated.js,panel.css,manifest.json}`）。
> 审计方式：**只读代码**。所有数字都从下面列出的行号推得；推不出来的写明「需真机观测」，并集中列在 §4。

## 1. 结论

一句话：**副作用本身都不隐蔽，隐蔽的是它们的「放大器」**——能力层每收到一个动作，都会先把整个前端包
（`dist/assets/index-8oha73DT.js`，853,914 B）重新取一遍并重算 SHA-256（`capability-bridge.txt:148-151`，
字节读取在 `:18-26`）。于是「1 秒一次的未登录轮询」「每批 DOM 变动」「每次点击」「每次播放采样」每一个都变成
一次整包下载 + 一次哈希。主表 30 行里有 5 行因此被判为「需用户决定」。

统计（按 §2 的 30 行，逐行点过）：**已明确授权 18 行**、**未单独确认 10 行**、**与用户决定冲突 2 行**
（第 2、8 行：封面预热与它的 `/privilege/lite` 请求——#31 已记用户决定「只在播放时读取就行了」，
而 `6ff0a79` 里预热仍在，见 `isolated-lists.mjs:130-159` 与 `isolated.js:373`）；
风险分档 **需用户决定 5 行**、**可接受但应告知 17 行**、**无感知 8 行**。

最该先解决的一件事：**预热（#31）已经在代码里被用户否决了**，但审计出来的代价不止「多几次封面请求」——
预热挂在 `paint()` 上（`isolated.js:373`），而 `paint()` 在每条命令后都跑，所以它的重启判定与整包校验会叠加。

上面 5 行「需用户决定」已由用户逐条裁决（2026-11-17，经上级代理转达，见 §6）：**现在没有待决定行**。
表内取值保持审计时（`6ff0a79`）的原样，裁决结果单列在 §6，不回头改写审计快照。

## 2. 主表

> 表内「授权状态 / 风险」是审计时（`6ff0a79`）的快照。第 1、2、4、7、8 行原判「需用户决定」，
> 已由 §6 全部裁决；本表不改写，以免把「事后决定」伪装成「当时已授权」。

| # | 副作用 | 类别 | 位置（文件:行） | 量（数字/频率/上限） | 用户会看到什么 | 授权状态 | 风险 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 未登录轮询 | 定时器 | `isolated.js:788-807` | 1 次 / 1000 ms；每轮 1 次 `snapshot` 能力调用；登录成功后 ≤1 s 内退出 | 面板不出现（只写 `data-waiting`，`:803`） | 未单独确认 | 需用户决定 |
| 2 | 封面预热 | 定时器 + 网络 | `isolated-lists.mjs:50-52,130-159`；`isolated.js:373` | 每次 `paint()` 触发；≤50 首/轮；间隔 350 ms；单轮 ≥17.5 s + 请求时间；切列表/换账号/关面板即停 | 间接：点歌时封面已在 | 与用户决定冲突（#31） | 需用户决定 |
| 3 | 在线菜单装载重试 | 定时器 | `capability-bridge.txt:261-273` | 500 ms/次；≤240 次（≈120 s）；装成功即 `clearInterval` | 无 | 未单独确认 | 可接受但应告知 |
| 4 | MutationObserver 观测 | 定时器 + 网络 | `isolated.js:777-783,817` | 每次 `body` 子树 childList 变动 → `menuTick` + `queueTick`；`queueTick` 每批 1 次 `snapshot` 能力调用（1 在飞 + 1 待办，`:706-733`） | 无 | 未单独确认 | 需用户决定 |
| 5 | 播放确认采样 | 定时器 | `isolated.js:192-237` | ≤29 次 `snapshot`；间隔 200 ms；预算 5600 ms；成功最短 600 ms（≥3 次采样） | 行尾出现「（正在播放）」 | 已明确授权 #18 | 可接受但应告知 |
| 6 | 能力调用超时定时器 | 定时器 | `isolated.js:140-155` | 每次调用 1 个 `setTimeout`：默认 5000 ms，封面 600 ms；`pagehide` 全清（`:838-839`） | 无 | 未单独确认 | 无感知 |
| 7 | 每次能力调用重取整包校验 | 网络 | `capability-bridge.txt:18-26,148-151` | 每次能力调用 1 次 XHR，853,914 B + SHA-256；`perform` 路径不缓存（只有菜单那条 `:268` 备忘） | 网络面板里同一 URL 反复出现 | 未单独确认 | 需用户决定 |
| 8 | `/privilege/lite` 封面请求 | 网络 | `cover-store.mjs:118-121`；`capability-bridge.txt:134-146` | 一次一首、串行；单请求 600 ms 预算；预热 ≤50 次/轮；正缓存命中不再请求 | 间接 | 与用户决定冲突（#31） | 需用户决定 |
| 9 | 宿主入队：在线 | 宿主数据 | `capability-bridge.txt:170,183` | 每次点歌 / 每次菜单追加 1 次 `addSongToQueue`；不直连网络 | 歌开始播 / 队列末尾多一条 | 已明确授权 #2、#4 | 可接受但应告知 |
| 10 | 宿主入队：本地 | 宿主数据 | `capability-bridge.txt:186-203` | 每次 1 次；先判文件可用，不合法就不碰宿主 | 本地歌开始播 | 已明确授权 #5 | 可接受但应告知 |
| 11 | 宿主入队：云盘 | 宿主数据 | `capability-bridge.txt:205-213` | 每次 1 次；前后各读一次账号代次比对 | 云盘歌开始播 | 已明确授权 #5 | 可接受但应告知 |
| 12 | 列表根写入 | 存储 | `worker-bridge.txt:19,107`；`adapter.mjs:240-253` | 每个改列表的命令 1 次**整根** `chrome.storage.local.set`；≤5 列表 × 500 首 ≈ ≤2 MB/账号 | 只有失败时显示「保存失败：…」 | 已明确授权 #3 | 可接受但应告知 |
| 13 | 首次导入 | 存储 | `list-store.mjs:168-183`；`adapter.mjs:269,301-303` | 全局仅 1 次；整份宿主队列覆盖「列表 1」 | 「已把当前队列导入列表 1：N 首」 | 已明确授权 #3 | 可接受但应告知 |
| 14 | 封面缓存写入 | 存储 | `worker-bridge.txt:26-28,46-54`；`cover-store.mjs:99-114` | 每取到一张就**整份**重写；上限 2000 条；正缓存 30 d / 负缓存 7 d；单 URL ≤512；超限淘汰最旧（`at` 升序） | 无 | 已明确授权 #27 | 可接受但应告知 |
| 15 | `localStorage` 读 | 存储（读） | `capability-bridge.txt:109-116` | 每次 `snapshot` 1 次 `getItem('player_progress')`；**从不写** | 无 | 已明确授权 #18 | 无感知 |
| 16 | IndexedDB 读 | 存储（读） | `adapter.mjs:115-145` | 只在本地歌点播前读 1 条 `localSong:<hash>`；不建库、不写、不迁移 | 无 | 未单独确认 | 无感知 |
| 17 | 面板注入 | 宿主可见 UI | `isolated.js:32-94,128-132,814`；`panel.css:25-47` | 1 个 `<aside>`；右下 20 px / 96 px；宽 ≤360 px；高 ≤min(70vh,640 px)；`z-index: 2147483000` | 右下角一块面板 | 已明确授权 #13 | 可接受但应告知 |
| 18 | `panel.css` 注入 | 宿主可见 UI | `manifest.json:13`；`panel.css:1-425` | 12,462 B；**全部**选择器限定在 `aside[data-moekoe-writable]` 内；无 `!important`、无 `:root`/`body`、无 `@keyframes` | 无 | 已明确授权 #13 | 无感知 |
| 19 | 面板重绘 | 宿主可见 UI | `isolated.js:293-374` | 每条成功命令、清空首击（`:309`）、选取器收起（`:651,688`）各 1 次；5 行 × 3 按钮 + N 行；500 首 ≈ ≥1500 节点 | 面板刷新 | 未单独确认 | 可接受但应告知 |
| 20 | 在线右键菜单注入 | 宿主可见 UI | `menu-lists.mjs:157-195`；`isolated.js:756-774` | 宿主菜单出现时注入 1 个父项 + 5 个列表项；同一 root 幂等（`menu-lists.mjs:186`） | 右键菜单里多「添加到播放列表」 | 已明确授权 #4 | 可接受但应告知 |
| 21 | 包装宿主 `openContextMenu` | 宿主数据（对象） | `capability-bridge.txt:230-257` | 每个 `ContextMenu` 组件 1 个 wrapper；宿主换回则重装（`:239`）；只读参数、原样透传 | 无 | 已明确授权 #4 | 可接受但应告知 |
| 22 | 菜单内键盘拦截 | 宿主可见 UI | `menu-lists.mjs:142-153` | 仅菜单内：方向键 / Enter / Space 的 `preventDefault` + `stopPropagation` | 菜单里按方向键不会误触播放器快捷键 | 已明确授权 #4 | 可接受但应告知 |
| 23 | 选取器 Esc 全局捕获 | 宿主可见 UI | `isolated.js:524-551` | 仅选取器打开期间挂 `document` 捕获阶段监听；只吃 Esc，关掉即摘 | 按 Esc 关选取器 | 未单独确认 | 可接受但应告知 |
| 24 | 选取器抢焦点 | 宿主可见 UI | `isolated.js:559` | 选取器每次首次出现时 `focus(adoptBox)` 1 次 | 光标跳进面板 | 未单独确认 | 可接受但应告知 |
| 25 | 托盘 / 窗口标题 | 宿主可见 UI | 插件 0 处写入；宿主自己做，见 `ticket-7t-host-first-audit.md:57-59` | 0 次写入；插件只把真 `img`/`author` 传给宿主入队方法 | 标题正常显示「歌名 - 歌手」 | 已明确授权 #22 | 无感知 |
| 26 | 账号切换时暂停 | 宿主数据 | `isolated-lists.mjs:37-40,189-202` | 仅在检测到账号变化、且此前已有账号时 1 次 `pause` | 音乐停止 | 已明确授权 #6 | 可接受但应告知 |
| 27 | 清空当前列表先暂停 | 宿主数据 | `isolated-lists.mjs:433-443` | 仅当清的就是当前列表时 1 次 `pause`；清其他列表不碰播放 | 音乐停止、列表清空 | 已明确授权 #3 | 可接受但应告知 |
| 28 | 整份重写宿主队列 | 宿主数据 | 全树 `setQueue`/`clearQueue`/`queue.push`/`splice` **0 命中**（对照 `ticket-7t-host-first-audit.md:30`） | 0 次 | 无（#7r 的 `img:""` 事故不会重演） | 已明确授权（#7r 教训） | 无感知 |
| 29 | 订阅宿主 `auth` store | 宿主数据（读） | `adapter.mjs:56-59,67,217` | 每次 `connectHost` 订阅 1 个，`finally host.dispose()` 撤销 | 无 | 未单独确认 | 无感知 |
| 30 | DOM 契约属性写入 | 宿主可见 UI | `isolated.js:34,410,457,493-496,612,751,796-820` | 每次命令 / 每轮轮询 / 每次菜单各 1 次 `data-*` JSON 写；单条 ≈ 数百 B ~ 1 KB | 无（DevTools 可见） | 已明确授权 #13 | 无感知 |

## 3. 五类明细

### 3.1 定时器 / 轮询 / 循环（主表 1–6）

全树只有 5 个定时器源和 1 个 MutationObserver，**没有** `requestAnimationFrame`、**没有** `await sleep()` 之外的
自递归 `setTimeout`。逐个：

**（a）未登录轮询**（#6）——`isolated.js:788-807`。`POLL_MS = 1000`（`:788`），循环体 `while (opened.ok !== true && !closed)`（`:792`）。
每轮做的事：`await delay(1000)`（`:804`）→ `opened = await ui.open()`（`:806`）。`ui.open()` 内部先 `sync()`
（`isolated-lists.mjs:304-310`）→ `attach()`（`:177-204`）→ 一次 `capability('snapshot')`；未登录时 MAIN 直接返回
`{ok:false, kind:'signed-out'}`（`capability-bridge.txt:156-160`），所以**不读磁盘、不读存储、不发音乐接口请求**，
唯一的网络是那次能力调用自己带的整包校验（见 3.2）。停止条件：`opened.ok === true`（登录成功，最长再等 1 s）、
`closed`（`pagehide`）、或 `kind` 不是 `signed-out`（`:795-801` 转「列表读取失败」）。**登录后立即停**——循环条件
在 `:792`，登录成功后下一轮 `open()` 返回 `ok:true` 就退出，本轮 `delay` 最多多耗 1 s。

**（b）封面预热**（#27 引入、#31 已否决）——`isolated-lists.mjs:50-52,130-159`，调用点 `isolated.js:373`。
`PREWARM_MAX = 50`（`:52`）、`PREWARM_GAP_MS = 350`（`:51`）、`COVER_BUDGET_MS = 600`（`:50`）。
签名 = `accountId|browsing|hash 列表`（`:126`），签名没变就立即 return（`:141`）；变了一轮最多 50 首，每首之间
`await sleep(350)`（`:156`），所以**单轮最短 49 × 350 ms ≈ 17.2 s，加 50 次请求时间**。停止条件在
`stillCurrent()`（`:145,149,154`）：面板 `closed`、账号变了、或这一轮的 `warmRun` 令牌过期、或签名又变了。
注意 `sleep()` 只有一个定时器槽（`:60` 的 `warmTimer`），**只有最新那个 sleep 能被 `close()` 清掉**（`:496-501`）；
已经在飞的 `await fetchCover()` 不会被中断，只是回来后被 `stillCurrent()` 丢掉。

**（c）在线菜单装载重试**——`capability-bridge.txt:261-273`。`setInterval(..., 500)`（`:272`），
`menuAttempts > 240` 放弃（≈120 s 上限）。这个循环只在**当前页面菜单组件还没装载出来**时跑；
每次尝试会调 `verifyBuild`（`:268`，此处有 `menuProof` 备忘，成功后不再重复）。
装载成功或超时后 `clearInterval`（`:272` 分支 + `pagehide` `:292`）。

**（d）MutationObserver**——`isolated.js:777-783`，`observer.observe(document.body, { childList: true, subtree: true })`（`:817`）。
**每一次** body 子树的结构变动都会同步触发一次 `menuTick()` + `queueTick()`。观察本身没有节流；
节流在下一层：`queueTick` 用 `queueTickBusy`/`queueTickPending`（`:713,729-732`）保证「1 个在飞、1 个待办」，
所以最坏是**一串变动持续期间每秒几十次回调、但只有 1 次能力调用在飞，且每次飞完还会补跑 1 次**。
`menuTick` 在 `.context-menu` 不存在时只调 `menu.hide()`（`:760`），不发能力调用。

**（e）播放确认采样**（#18）——`isolated.js:192-237`。`PLAY_CONFIRM_INTERVAL_MS = 200`（`:192`）、
`PLAY_CONFIRM_SPAN_MS = 600`（`:193`）、`PLAY_CONFIRM_BUDGET_MS = 5600`（`:194`）、
`PLAY_CONFIRM_SAMPLES = Math.floor(5600/200) = 28`（`:212`）。循环 `attempt` 从 0 到 28（`:217`）⇒ **最多 29 次
`snapshot`、28 次 200 ms 等待、墙钟上限 ≈5.6 s + 29 次往返**。成功判定要同时满足「位置严格前进」和
「已等够 600 ms」（`:234`）⇒ **成功时最短 ≈600 ms / 3 次采样**。失败不重试（`:235-236` 抛 `宿主没有真正开始播放：…`）。

**（f）能力调用超时定时器**——`isolated.js:144-155`。每次 `capability()` 起 1 个 `setTimeout`（`:146`），
默认 5000 ms、封面 600 ms，`finally` 里清；`pagehide` 兜底清全部（`:838-839`）。没有泄漏。

**本类最值得先问用户的三条**
1. 未登录时「每 1 秒问一次登录状态」要保留吗？（面板要能在登录后自动出现，就至少需要某种检测；现在的代价不是轮询本身，而是每轮那次整包校验。）
2. #31 的预热删除，是否**同时**打算删掉「预取封面」这个能力，还是保留「只在你点到某一首时才取」？（现有实现在播放前会先等封面，最多 600 ms。）
3. 播放确认的 5.6 s 上限：如果宿主启动很慢，你是想让它一直等下去，还是 5.6 s 后报「没真正开始播放」？（#18 已按后者授权，这里再确认一次上限。）

### 3.2 网络请求（主表 7–8）

**（a）域与路径。** 插件自己**不直连任何服务器**：MV3 侧只有 `chrome.storage`，页面侧只有两处出网——
`capability-bridge.txt:18-26` 的 `XMLHttpRequest`（取本站自己的前端包），和 `capability-bridge.txt:134-146`
通过 `api.request(route, {})`（`:142`）打宿主的 `/privilege/lite?hash=…`（路由拼装在 `cover-store.mjs:118-121`）。
没有 `fetch()`，没有第三方域名，没有 WebSocket。

**（b）一次几条 / 频率 / 上限。** 封面请求严格串行（`isolated-lists.mjs:148-157`，每首之间 350 ms），
单请求 600 ms 预算（`:100`），一轮最多 50 条（`:52`）——真机记录见 `ticket-7s-covers.md`：491 首未预热列表
≈49 条 / ≈53 s。整包校验那条：**每次能力调用 1 条**，853,914 B，`perform` 路径没有缓存（`:150`），
只有菜单装载那条备忘（`:268`）。按主表统计，一次点歌 ≈ 4 条（封面 1 + 播放 1 + 确认采样的 29 次 `snapshot` 各自 1 条，
实际是 31 条整包校验 + 1 条封面）——这是本次审计最重的一处。

**（c）失败处理。** 整包校验失败 ⇒ `{ok:false, error:'build fingerprint mismatch'}`，整条命令失败，
面板显示「操作失败：…」；`bytes()` 接受 `status 200` 或 `0`（`:24`，`file://` 场景），其它状态抛
`script unavailable`。封面：超时 ⇒ `cover timeout`（`isolated.js:148`），业务非 200 / `status!==1` / 空数组 ⇒
`failed` 且**不写缓存**（`cover-store.mjs:136-159`）；只有「宿主明确说没有图」才写负缓存 7 天。

**本类最值得先问用户的三条**
1. 每次动作都重下一遍 853,914 B 的前端包来验指纹——这个「每动作一次」是你想要的强度，还是「每次页面加载一次」就够？
2. 封面请求要不要设一个**每轮总预算**（现在只有「50 条 + 350 ms 间隔」，慢接口能把一轮拖到几十秒，`ticket-7s-covers.md:140` 已记）？
3. 未登录轮询每轮也带一次整包校验，要不要在「未登录」状态下直接跳过校验（代价是登录判定更快返回，但少一道验证）？

### 3.3 写存储（主表 12–16）

**（a）写哪些键。** 只有两个：`moekoe-multi-playlist:lists`（`worker-bridge.txt:9`）和
`moekoe-multi-playlist:covers`（`:26`）。`localStorage` **只读不写**（`capability-bridge.txt:111`），
`sessionStorage` 0 处，IndexedDB **只读**（`adapter.mjs:115-145`，且库里没有 `LocalMusicDB` 就根本不开）。

**（b）多大 / 多久写一次。** 列表根：**每次改列表的命令写一次整根**（`worker-bridge.txt:107`，
经 `adapter.mjs:240-253` 的串行 `enqueue`）。上限 `LIMITS = { items: 500, name: 200, id: 128, hash: 128, account: 64 }`
（`list-store.mjs:13`），5 个列表 × 500 首 ⇒ ≤2500 条/账号，按注释的 ~900 B/条估 ≈2 MB/账号。
超限不是截断——`listShape` 对 `items.length > LIMITS.items` 返回 null（`list-store.mjs:35`），整个账号文档被拒
（`too-many`，`:287`），也就是说**第 501 首会让保存失败而不是静默丢弃**。封面缓存：每取到一张就整份重写
（`worker-bridge.txt:46-54`），上限 2000 条（`cover-store.mjs:18`），注释估 ≈2.4 MB。

**（c）保留多久 / 何时清。** 列表根：永久，**没有任何删除路径**（全树 `chrome.storage.local.remove`/`clear` 0 命中）。
封面：正缓存 30 天、负缓存 7 天（`cover-store.mjs:21`），读的时候顺手剪过期（`worker-bridge.txt:36-41`），
超 2000 条按 `at` 升序淘汰最旧、同 `at` 按 hash 升序（`cover-store.mjs:99-114`）——**淘汰的是最久没被写过的**，
不是最久没被读过的。损坏时整份缓存放弃并重来（`parseCovers:60-71`），列表根损坏则**保留原样并报错**
（`checkRoot:94-112` + `worker-bridge.txt:57-61`），符合 #3 的「不自动清空覆盖」。

**（d）首次导入。** `list-store.mjs:168-183`：全局只做一次（`root.imported.done`，`:170`），把当时宿主的整份队列
覆盖进「列表 1」（`:178`），并把导入标记持久化（`:181`）。没有等待、没有重试——注释 `:162-167` 明说了这点。

**本类最值得先问用户的三条**
1. 每个命令整根重写（最多 ~2 MB）能接受吗？还是改成只写变化的那一个列表？
2. 单列表 500 首上限是我们自己加的护栏，第 501 首会「保存失败」而不是「丢掉最旧的」——你要哪种？
3. 插件从不删除自己的存储键：卸载/重装后旧数据会一直留着（`chrome.storage.local` 卸载不清），要不要加一个显式「清空全部数据」入口？

### 3.4 改动宿主可见 UI（主表 17–25、30）

**（a）面板本身。** `isolated.js:32-94` 造一个 `<aside data-moekoe-writable>`，登录确认后 `mount()` 追加到
`document.body` 末尾（`:128-132`，调用点 `:814`）。`panel.css:25-56` 的根规则：`all: initial`（`:26`）先把自己
和宿主样式隔离，`position: fixed`（`:28`）、`right: 20px; bottom: 96px`（`:29-30`）、
**`z-index: 2147483000`（`:31`）**、`width: min(360px, calc(100vw - 40px))`（`:44`）、
`max-height: min(70vh, 640px)`（`:45`）。遮挡范围 = 右下角这块 360 × ≤70vh 的矩形，**矩形之外不挡点击**
（全文件没有 `pointer-events` 规则，也没有全屏遮罩）。会不会影响宿主布局：`position: fixed` 不参与文档流，
`ticket-7c-panel-styles.md` 在夹具里量到 `body.scrollHeight` 增量为 0；真机未量（见 §4.2）。

**（b）CSP 与样式泄漏。** 样式走 `manifest.json:13` 的 `css` 字段注入，**不往页面插 `<style>`**——`panel.css:1-6`
的头注释写明理由：页面 CSP 是 `script-src 'self'`，插件插入的 `<style>` 可能被拒。全文件**每一个**选择器都带
`aside[data-moekoe-writable]` 前缀（grep 结果为 0 个例外），没有 `!important`、没有 `:root`/`html`/`body` 选择器、
没有 `@keyframes`，所以不会改到宿主任何元素的样式。唯一的行内样式是 `isolated.js:115` 设的一个 CSS 变量
`--moekoe-panel-accent`（读宿主主题色，`inheritAccent()` `:106-123`），只作用于面板自己的子树。

**（c）右键菜单。** `menu-lists.mjs:157-195` 克隆宿主自己的 `<li>`（连 `data-v-*` 作用域属性一起复制，`:19-27,55-59`），
加一个父项「添加到播放列表」和 5 个列表项；`menu-lists.mjs:186` 用 `current.root === root && current.item.isConnected`
保证同一个菜单根不会重复注入。`hide()`（`:196`）只移除自己插的节点。键盘拦截（`:142-153`）**只在菜单内**对
方向键 / Enter / Space 做 `preventDefault` + `stopPropagation`，这是 #4 的验收项之一（菜单方向键不能触发播放器快捷键）。

**（d）托盘 / 窗口标题——插件 0 处写入。** 全树 grep `tray`/`setTitle`/`document.title` 在插件源码里 **0 命中**。
宿主自己写 `set-tray-title`（`名称 - 歌手`）和 `document.title`，见 `ticket-7t-host-first-audit.md:57-59`、`:90`。
#22 的改动是**把真 `img`/`author` 传给宿主入队方法**（`capability-bridge.txt:170,183,209`），让宿主自己那张标题/封面
显示对的东西——不是我们另写一份，因此也**不存在和我们打架的写**。

**本类最值得先问用户的三条**
1. 面板固定在右下 20/96 px、`z-index: 2147483000`：这个位置和层级要不要先在真机上确认不挡宿主底部播放条/弹层？（`ticket-7c-panel-styles.md:242,253` 明说这两项都还没在真机量过。）
2. 每条命令都重绘整个面板（500 首 ≈ ≥1500 节点），可接受吗？还是要改成只更新变化的那几行？
3. 选取器一出现就抢焦点（`isolated.js:559`）——这是有意的吗？会不会打断你正在用键盘做的操作？

### 3.5 修改宿主数据（主表 9–11、21、26–29）

**（a）调了哪些宿主写方法。** 只有三个入队方法和一个暂停：
`addSongToQueue`（`capability-bridge.txt:170` 菜单追加、`:183` 在线点歌）、
`addCloudMusicToQueue`（`:209`）、`addLocalMusicToQueue`（`:198`）、`pause`（`:161`，两处调用：账号切换
`isolated-lists.mjs:37-40`、清空当前列表 `:437`）。
**`setQueue` / `clearQueue` / 直接改 `queue` 数组：全树 0 命中**（与 `ticket-7t-host-first-audit.md:30` 一致）。

**（b）写什么字段、何时写。** 在线：`(hash, name, img, author)`；本地：一个对象，字段由 `adapter.mjs:149-164`
的 `localSourceFact` 组装；云盘：`(hash, name, author, timeLength, img)`。写之前不动宿主：
在线/云盘路径先读 `metadata(host, hash)`（`:90-102`）拿宿主的 `img`/`author`/`timeLength`，再决定传什么
（`chosen.img ?? meta.img`，`:183`）；本地路径先 `localSourceFact` + `localPlayGuard`（`:190-191`），
不合法就**在碰宿主之前**拒绝（`:192`）。写之后各做一次落位校验：在线/云盘比对「当前曲」是否变成目标
（`:201-202`、`:212-213`），云盘还额外比对调用前后的账号代次（`:210-211`）。

**（c）会不会覆盖宿主原有内容。** 三个入队方法都是**追加**语义（宿主自己的实现），插件不传整份队列、不删不排；
唯一「改变宿主现有内容」的是 `pause`，两处都只在「账号变了」和「你确认清空当前列表」时发生，且清空别的列表时
不暂停（`isolated-lists.mjs:437` 的 `stopping` 判定）。

**（d）包装 `openContextMenu`。** `capability-bridge.txt:230-257` 把宿主 `ContextMenu.exposed.openContextMenu`
包一层：读参数（`song.hash || song.FileHash`、`song.OriSongName || song.name`，`:245-246`）、长度超限就跳过（`:247-248`）、
然后 `Reflect.apply(original, this, arguments)`（`:251`）原样透传。宿主若在之后换掉这个方法，下次会重新包（`:239`）；
`host.dispose()`（`:217`）在每次能力调用结束时收尾。**它不改变宿主的菜单行为**，只是顺手记下这次右键点的是哪首歌。

**（e）订阅 `auth` store。** `adapter.mjs:56-59` 每次 `connectHost` 订阅一次 `$subscribe`（`detached: true, flush: 'sync'`），
`:67` 的 `dispose()` + `:217` 的 `finally` 保证撤销。这块只**读**，不写宿主。

**本类最值得先问用户的三条**
1. 账号切换时自动 `pause`（`isolated-lists.mjs:37-40`）——如果当时正在放歌，你希望它停、还是继续放完再切？
2. 清空「当前列表」会先暂停播放（`:437`）：这对，但清空**别的**列表完全不碰播放，这个区别符合你的预期吗？
3. 云盘点歌会在调用前后各读一次账号代次来做防串号校验（`capability-bridge.txt:210-211`）——多这一次读换一层保护，值得吗？

## 4. 六处必须核实项 · 结论

### 4.1 未登录轮询（#6）
间隔 **1000 ms**（`isolated.js:788`）。一次读什么：一次 `snapshot` 能力调用，MAIN 侧读到「没有 accountId」就直接返回
`{ok:false, kind:'signed-out'}`（`capability-bridge.txt:156-160`）——**不读列表、不读封面缓存、不发音乐接口请求**；
但这 1 次调用仍然会先跑一遍整包校验（`:150`）。登录后**立即停**（`:792` 循环条件），最坏多等 1 s。
每轮还写一个 `data-waiting` 属性（`:803`）供无头验证用。

### 4.2 播放确认采样（#18）
上限 **29 次 `snapshot` / 28 次 200 ms 等待 / 墙钟 ≈5.6 s + 往返**（`isolated.js:192-237`）；成功最短 **≈600 ms（3 次采样）**。
读的是 MAIN 侧的 `localStorage.getItem('player_progress')`（`capability-bridge.txt:111`）+ 宿主 `playing`/`current`
（`summary()` `:117-123`）。失败不重试。**注意**：这 29 次采样各自都会重新取一次 853,914 B 的前端包（见 3.2），
所以一次点歌的真实网络开销不是「1 条封面」，而是「1 条封面 + 31 条整包」。

### 4.3 封面缓存（#27）
键 `moekoe-multi-playlist:covers`。上限 **2000 条**（`cover-store.mjs:18`）；正缓存 **30 天**、负缓存 **7 天**（`:21`）；
单条 URL **≤512 字符**（`:24`，超了按 `missing` 处理，`:150-153`）。**超上限淘汰最旧**：按 `at` 升序排，同 `at` 按
hash 升序，删掉多出来的那些（`:99-114`）——淘汰依据是**最后写入时间**，不是最后读取时间，所以常看的老封面
只要没被重写也会被淘汰。每次写入都整份重写（`worker-bridge.txt:46-54`）。

### 4.4 托盘标题（#22）
**插件不写**（0 命中）。宿主自己写 `set-tray-title`（`名称 - 歌手`）与 `document.title`，见
`ticket-7t-host-first-audit.md:57-59`。因此**不存在重复写、也不存在打架**；#22 做的事是让宿主拿到真
`img`/`author`（`capability-bridge.txt:170,183,209`），从而宿主自己显示对的内容。

### 4.5 消息桥频率与面板每次重绘的代价
桥 = `window.postMessage`（`isolated.js:154` → `capability-bridge.txt:279-289`；回程 `:288` → `isolated.js:170-177`）。
「每条能力调用 1 去 1 回 + 1 个超时定时器」；`receive` 校验「键集合恰好是 `action,channel,id,payload`」+ uuid（`:279-287`），
所以不会误吃页面上别的 `postMessage`。`queueTick` 的触发频率：每次 body 子树 childList 变动（`:777-783`），
但被 `queueTickBusy`/`queueTickPending`（`:713,729-732`）压成「1 个在飞 + 1 个待办」。
面板每画一次的代价：`rows.replaceChildren`（`:296`）重建 5 行 × 3 按钮 = 15 个按钮 + 5 个 div；
`songs.replaceChildren`（`:320`）重建 N 行，每行 1 个 div + 1 个按钮 + 1 个「正在播放」span 或「移除」按钮，
外加 click / dragstart / dragover / drop 四个监听器（`:326-348`）——500 首就是 **≥1500 节点、≥2500 监听器**，
**整块重建**（不是 diff）。读的存储：`paint()` 本身只读 `view`（内存），不读 `chrome.storage`；`chrome.storage`
只在 `open()`（`isolated-lists.mjs:315-324` 的 `loadCovers`）和每次保存时读写。

### 4.6 面板注入本身
1 个 `<aside>`（`isolated.js:32-94`），`z-index: 2147483000`（`panel.css:31`），选区弹层 `2147483001`（`:296`）。
遮挡范围 = 右下 360 × ≤70vh，`pointer-events` 无规则 ⇒ 矩形外不挡。是否影响宿主布局：`position: fixed`（`:28`）
不占文档流，夹具量到 `body.scrollHeight` 增量 0（`ticket-7c-panel-styles.md`）；真机未量。CSP：样式走 manifest `css`
（`manifest.json:13`），不插 `<style>`，`panel.css:1-6` 记录了这个理由；插件侧没有内联脚本、没有 `eval`。

## 5. 需真机观测（本文不当作事实的项）

以下数字**代码推不出来**，必须在真实客户端量，不能引用本文当结论：

1. 面板右下 96 px 与 `z-index: 2147483000` 是否真的不挡宿主底部播放条/弹层（`ticket-7c-panel-styles.md:242,253` 已记未量）。
2. 面板在真机上让 `body.scrollHeight` 的增量（夹具是 0，真机未测）。
3. 一次能力调用的整包 XHR 在真机上的耗时与缓存命中情况（本文只给字节数与「每次调用 1 条」的事实）。
4. 一次点歌的端到端墙钟（本文只给上限 5.6 s + 往返，实际取决于宿主启动速度）。
5. `/privilege/lite` 真机延迟分布（`ticket-7s-covers.md` 记过 38–150 ms 与一次 3245 ms 的样本，样本量不足以当分布）。
6. `chrome.storage.local` 实际占用量（2 MB / 2.4 MB 都是按注释里的单条大小估的，不是实测）。

## 6. 用户决定（2026-11-17）

§2 里判「需用户决定」的 5 行，用户已逐条裁决。记录在这里，**不回填 §2**——那张表是审计当时的快照，
把它改成「已授权」会让后来的人看不出这些决定是事后做的。

| 主表行 | 副作用 | 用户决定 | 原话/来源 | 实现落点 |
| --- | --- | --- | --- | --- |
| 1 | 未登录轮询 | **保持 1 秒，不改** | 上级代理转达用户裁决（2026-11-17） | 无代码改动 |
| 2 | 封面预热 | **取消**，只在播放时读封面 | 用户「只在播放时读取就行了」（#31 正文记录；转达引用 m04958） | `isolated-lists.mjs` 预热与 `isolated.js:373` 的调用（#31 实施） |
| 4 | MutationObserver 观测 | **加 300 ms 去抖**（只加在触发端） | 上级代理转达用户裁决（2026-11-17） | `isolated.js:777-783` |
| 7 | 每次能力调用重取整包校验 | **每页只校验一次，之后复用缓存**；不加时间节流 | 上级代理转达用户裁决（2026-11-17），理由：`file://` 下前端包在页面存续期间不会变 | `capability-bridge.txt:18-26`、`:148-151` |
| 8 | `/privilege/lite` 封面请求 | **跟随第 2 行取消**；播放路径仍允许一次（600 ms 预算不变） | 同第 2 行（m04958） | 同第 2 行 |

三条需要改代码的决定（第 4、7 行与第 2/8 行的取消）的**实施与证据**记在
`docs/validation/ticket-7v-bridge-cache.md`：每条先写一条能红的用例，改完跑绿，再做变异验证
（去掉缓存 ⇒ 整包用例必须红；去掉去抖 ⇒ 去抖用例必须红）。既有用例里任何因「每页只读一次」而失效的
XHR 次数断言，都要在那份文档里逐条写明「从什么改成什么、为什么」，这是判断有没有削弱测试的唯一依据。

第 1 行按决定不动，因此不加测试。

## 7. 收尾验证数字（2026-11-17）

审计与三条决定落地之后跑出的实际数字，只有跑过的才写在这里：

| 项 | 值 | 日志/来源 |
| --- | --- | --- |
| `npm test`（18 个文件，无宿主运行时） | 310 tests / 310 pass / 0 fail / 0 skipped，exit 0 | 前台 `npm run test` |
| `test:all`（20 个文件，含集成） | 373 tests / **360 pass** / 0 fail / 0 cancelled / 13 skipped / 0 todo，exit 0，`duration_ms` 200,242.98（墙钟 200.9 s） | `C:\Users\USER\.codex\worktrees\testall-7v-final.log` |
| 13 条 skipped | 已取消的待播实验（`# 用户已取消插件待播，保留历史证据但停止实验`） | 同上 |
| 安装包 | 84,210 B，sha256 `54bc4cd1f5d9deabb560e4c9e5a8ac9408b58cbb9376d6b5128aef1fe0878331`，`verify-package` = `ok: true` / `errors: []` | `npm run build:package` + `node verify-package.mjs <zip>` |

`test:all` 的集成部分跑在隔离复制运行时
`C:\Users\USER\.codex\scratch\moekoe-copied-runtime`（`MOEKOE_TEST_ELECTRON` 指向它），
真实安装在 `E:\酷狗音乐概念版\` 的那份只被读取，没有杀任何进程。
第 6 节三条改代码决定的红→绿原文、变异验证、被作废断言的逐条改写，记在
`docs/validation/ticket-7v-bridge-cache.md`。


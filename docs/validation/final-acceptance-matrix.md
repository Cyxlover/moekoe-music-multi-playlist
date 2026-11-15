# 验收矩阵与交付记录（#12 / 7e）

本文件是 Issue [#12](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/12)（7e 回归父规格验收矩阵并产出交付记录）的主交付物。它把父规格 `docs/requirements/multi-playlist-issue-spec.md` 的 78 条用户故事、23 条实现决策、12 条测试决策逐条对着**已有证据**结账，并把散落在各票关闭评论里的「部分通过 / 未验证 / 移交」收敛成一张不漏项的终态表。

**本文件不产生任何新证据。** 所有结论都指向既有测试、既有证据文档或既有 issue 评论。凡是证据只到隔离层的，就写隔离层，不写成「真实环境已验证」；凡是只做过源码阅读的，就写源码确认，不写成「已实现并测试」。

- 分支：`implement/ticket-12`，基线 `d9b5f81`
- 本票为纯文档票：不改产品代码（`adapter.mjs`、`list-store.mjs`、`isolated-lists.mjs`、`menu-lists.mjs`、`mv3-writable/*`），不改任何测试文件。
- 并行票 #11（7d 真实三来源开播）尚未产出证据文档。**凡依赖真实播放的条目在本表里标注「待 #11」**，状态按当前真实层级判定，不预先升格，等 #11 结果后再补一轮。

---

## 第 1 节 证据层级定义

四层，逐层说明「这一层能证明什么 / 不能证明什么」。矩阵里每条的「层级」列只能填这里定义的值。

### L1 规则 / 单元测试

- 跑法：`cd prototypes/version-adapter && npm test`
- 规模：**13 个文件 / 196 项 / 196 pass**（#13 关闭评论「验证」节；`package.json` 的 `test` 脚本 13 个显式文件名）
- **能证明**：数据规则（列表形状、上限、去重、冲突三选、记录跟随身份、order 变换）、持久化边界（只存四字段、不序列化 `File`/句柄/私有对象/临时地址、版本与损坏数据的拒绝语义）、身份与来源匹配、账号代次与 epoch 失效、打包与清单校验（`verify-package.mjs` 的 28 类坏包）。
- **不能证明**：真实浏览器里的任何行为、真实 Vue/Pinia 对象可读、宿主方法真的被调用、真实播放。L1 绿了不等于装进客户端能用。

### L2 生产前端隔离测试

- 跑法：`cd prototypes/version-adapter && npm run test:all`（带 `--test-concurrency=1`）
- 规模：**15 个文件 / 259 项 / 246 pass / 0 fail / 13 skip**（#13 关闭评论「验证」节）。13 条 skip 全部是 `test/mv3-session.test.mjs` 的 `retiredPending`（插件待播已被用户取消，每条带 reason）。
- 做法：载入从只读 ASAR 抽出的**真实 1.7.2 `dist` 原始字节**（853 914 B，指纹 `5a10f849…d3ee`），复用复制的运行时 Electron，替换账号/队列/preload/音乐服务，禁用音频与外部请求（`blockedRequests 0`）。
- **能证明**：真实 Chromium 里的注入、ISOLATED/MAIN 世界隔离、真实 Vue/Pinia 对象读取、真实宿主方法调用与宿主自报状态、`file://` 页几何、菜单挂在真实 `.context-menu` 上、Worker 往返。
- **不能证明**：真实账号与真实鉴权、真实文件权限弹窗、真实音频解码与输出、真实扩展装载（L2 里扩展是夹具装载的）、真机视觉。

### L3 真实扩展

- 证据：`docs/validation/ticket-7c-real-client-install.md`（#10）+ 其后续 #13 的真机复验（**尚未做**）
- **能证明**：宿主加载链路（宿主日志 `成功加载插件: 多播放列表 (doiejbiaefndbbonfdbfgiefgalocnhk)`）、真实 `file://` 页注入、真实账号下的持久化与跨重启留存、真实卸载与恢复、Worker 真实挂起→唤醒。
- **不能证明**：真实播放。真实客户端里从头到尾**没有点过播**。

### L4 真实播放

- 证据：**无**。#11（7d 真实三来源开播）正在做，尚未产出证据文档。
- **能证明**：真实账号、真实音频、真实系统入口下，音频真的进入期望状态。
- **不能证明**：无（L4 是播放类条目的最高层级）。
- 判定纪律（来自 Testing Decision 10）：**音频必须真的进入期望状态；准备结果和隔离断言不足以通过这一层。** L2 里 `mediaStarted 2` / `currentTime 0.003556 → 0.434918` 只能证明「宿主真的启动了媒体」，那是静音 wav，不是真实歌曲。

> 层级不是「越来越好」的分数，而是四个互不替代的证明面。一条用户故事在 L2 通过、在 L4 无证据时，本表写作「通过（L2），待 #11」，**不写作「通过」**。

---

## 第 2 节 78 条用户故事的逐条矩阵

状态只能取 `通过` / `部分通过` / `未通过` / `不适用`。判定口径：

- `通过` = 该条所述的**行为**在标注的层级上被断言过，且有可核对的失败反证（变异/坏包/红→绿）或原始 dump。
- `部分通过` = 核心成立，但有一块明确缺口，缺口写在「注」里。
- `未通过` = 该条行为不成立，或**没有对应实现**。没有实现的直接写「未实现」。
- `不适用` = 该条在当前范围内不成立。本表正文 0 条；已取消的待播相关要求不进本表，见附录 A。
- 「待 #11」= 该条已按当前层级判定过，但它的最终验收需要 L4，等 #11 补。

层级列：`1` / `2` / `3` / `1–2` / `2–3` / `—`（未实现或未验证）。

| # | 用户故事（简写） | 状态 | 证据 | 层级 | 注 |
|---|---|---|---|---|---|
| 1 | 每账号独立 5 个列表 | 通过 | `list-store.mjs:13`（`LIST_COUNT`/`LIMITS`）、`list-store.test.mjs`；`ticket-7c-real-client-install.md` §5.4 真实账号 [REDACTED_ACCOUNT_ID] 的五列表清单 | 1,3 | 每账号固定 5 个，不可增删；真实客户端已看到 |
| 2 | 不同账号数据隔离、不混用 | 通过 | `list-store.test.mjs`（账号键形状 `LIMITS.account=64`）、`adapter.test.mjs`；`ticket-6-accounts-sessions-and-failures.md` §3.1 夹具双账号 900000001/900000002 | 1–2 | 隔离是数据层规则，L1/L2 足够。**真实两账号切换未做**（#6 §6 限制 7），那条归 59/61 |
| 3 | 固定 5 个且可重命名 | 通过 | `list-store.mjs:251 renameList`、`adapter.mjs:338 rename`、`isolated-lists.mjs:199 rename`、`mv3-writable/isolated.js:48-51,:270`；`list-store.test.mjs` | 1–2 | 名称上限 `LIMITS.name=200`，空/超长拒绝 |
| 4 | 在原播放队列面板内管理列表 | 部分通过 | `mv3-writable/isolated.js:66`（`box.append(label, hint, rows, songs, nameInput, renameButton, refreshButton, :output, collapseButton, handle)`）、`ticket-7c-panel-styles.md` §3；`ticket-7c-real-client-install.md` §5.2 | 2–3 | 管理入口是**插件自建的浮层 `aside`**，挂在 `document.body` 上，不是塞进宿主原队列面板内部。功能齐备（列表行/歌曲行/改名/恢复/刷新/收起），但「沿用原面板操作习惯」这一条只做到同页同屏，没做到同容器 |
| 5 | 清楚看到当前列表和浏览列表 | 通过 | `adapter.mjs:315 current()`、`:316 browsing()`、`:346 view()`；`isolated-lists.test.mjs`、`isolated-panel.test.mjs` | 1–2 | `data-view` 里两者分开呈现 |
| 6 | 点选列表名称只浏览 | 通过 | `adapter.mjs:307 browse`、`isolated-lists.mjs`；`ticket-6-accounts-sessions-and-failures.md` §3.1 | 1–2 | 浏览不写 `current`、不停播 |
| 7 | 点击某首歌曲才切换所属列表 | 通过 | `adapter.mjs:330 selectSong` + `:451 commitPlay`（#6 设计决定 1：准备成功 ≠ 开播成功） | 1–2 | 只有真开播后才写 `current` |
| 8 | 点击的歌曲从开头播放 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3（点播 D 后 `currentTime` 从 0.09 s 重新增长）；`ticket-7a-file-injection.md` §5（`mediaStarted 2`、`currentTime 0.003556 → 0.434918`） | 2 | **待 #11**：真实歌曲、真实解码与输出。L2 是静音 wav |
| 9 | 每个列表记住上次播放的歌曲 | 通过 | `adapter.mjs:389 doc.records[index]`、`:407 recordOf`；`list-store.test.mjs`、`list-session.test.mjs` | 1–2 | 记录随身份不随索引 |
| 10 | 播放记录不保存秒数 | 通过 | `list-store.mjs:29`（记录形状只有 `source/id/hash/name`）、`:211,:219`；`list-store.test.mjs` | 1 | 形状里根本没有时间字段，超集会被 `sameKeys` 拒绝 |
| 11 | 每个列表提供「从上次歌曲播放」按钮 | 通过 | `isolated-lists.mjs:177-181`（记录曲 → 第一首 → 空列表只提示）、`isolated.js` 播放按钮；`isolated-panel.test.mjs` | 1–2 | |
| 12 | 无记录时从第一首开始 | 通过 | `list-store.mjs restorePlan`、`isolated-lists.mjs:177-181`；`list-store.test.mjs` | 1–2 | |
| 13 | 空列表只提示为空 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3（空列表恢复只回提示、媒体启动计数不变） | 2 | |
| 14 | 歌曲播过后仍留在列表中 | 通过 | `adapter.mjs:396 note`（记录推进不动 items）；`ordinary-queue-file-fixture.md:195` 第三轮 §3 | 1–2 | 播放与记录都不删条目 |
| 15 | 在线原生右键菜单有「添加到播放列表」 | 通过 | `ticket-4-online-menu-and-lists.md` §1.1/§1.2/§三；场景 `lists-online-menu`（真实 `ContextMenu` 渲染的 `.context-menu`） | 2 | **待 #11**：真实账号下在真实歌曲行上真右键。当前是合成歌曲数据 + 真实菜单/真实行/真实事件链 |
| 16 | 悬停后向右展开 5 个列表 | 通过 | `ticket-4-online-menu-and-lists.md` §1.4（父 `li` 内嵌 `ul.submenu`）、§三（悬停展开成立） | 2 | |
| 17 | 子菜单显示重命名后的实际名称 | 通过 | `menu-lists.mjs`、`isolated.js:322`（`menu.show(root, view.lists, …)` 传 `view.lists` 的实际 `name`）；`menu-lists.test.mjs` | 1–2 | 名称来自 store，不是常量 |
| 18 | 新增界面跟随播放器主题和风格 | 部分通过 | `ticket-4-online-menu-and-lists.md` §1.5（抄作用域属性 `data-v-272840cd`）、§八 2；`ticket-7c-panel-styles.md` §3.3 设计决定 5（主色 `var(--moekoe-panel-accent, #4a6fa5)`） | 2 | 差两块：①无明暗两种主题的像素比对；②面板继承的四个宿主 CSS 变量名（`--el-color-primary` / `--moekoe-theme-color` / `--theme-color` / `--primary-color`）来自源码阅读，真机存在哪个未验（#13 §8 限制 3） |
| 19 | 父菜单移入子菜单时保持展开 | 通过 | `ticket-4-online-menu-and-lists.md` §1.4、§三 | 2 | |
| 20 | 键盘导航不触发播放器快捷键 | 通过 | `ticket-4-online-menu-and-lists.md` §1.7（`stopPropagation` 拦冒泡 keydown）、§三 | 2 | 依赖宿主用冒泡注册 keydown；宿主改捕获阶段则失效（§八 3） |
| 21 | 已有原生菜单功能保持可用 | 通过 | `ticket-4-online-menu-and-lists.md` §七（原三项「添加到歌单 / 分享 / 添加到下一首」都在） | 2 | 只做受控包装，不替换宿主菜单 |
| 22 | 本地/云盘沿用原操作，不新增右键添加菜单 | 通过 | `docs/adr/0004-online-only-add-menu.md`；`menu-lists.mjs` 只覆盖在线入口；`ticket-5-local-and-cloud-restore.md` §7 | 1–2 | 这是**刻意不做**，不是缺口 |
| 23 | 在线、本地、云盘都在目标范围内 | 通过 | `adapter.mjs:507-509`（`isLocal`/`isCloud`/在线三分支）、`:66 capabilities().sources`；`local-cloud-sources.test.mjs`；`ordinary-queue-file-fixture.md:82` 自检 4 | 1–2 | **待 #11**：真实三来源混合连续推进。真实账号下的三来源开播无证据（#5 §6 限制 4） |
| 24 | 右键对应准确歌曲身份（虚拟滚动/过滤/排序后） | 部分通过 | `ticket-4-online-menu-and-lists.md` §1.6（四个入口身份都来自源对象，不来自显示文本）、§八 1、§九 | 2 | 差：只有 `Home` 入口做了端到端；搜索/歌手/专辑/新歌速递仅源码确认；真实分页/虚拟滚动未验证。**待 #11** |
| 25 | 任意目标列表统一末尾追加 | 通过 | `adapter.mjs:366 append`（ID13）、`list-store.mjs:219 items.push`；`append-rules.test.mjs` | 1–2 | |
| 26 | 添加不中断或重播当前曲 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3；`append-rules.test.mjs` | 2 | 追加不碰宿主队列，当前曲不受影响 |
| 27 | 暂停中添加不自动开播 | 通过 | `append-rules.test.mjs`、`isolated-session.test.mjs`；#6 验收 9 通过 | 1–2 | 添加路径不调 `play` |
| 28 | 连续添加 B、C 依次追加末尾 | 通过 | `append-rules.test.mjs`、`list-store.test.mjs` | 1 | 顺序即 `push` 顺序 |
| 29 | 添加后由当前模式自然决定后续，不引入优先待播 | 通过 | `addToNext` 在产品码 0 次（#6/#8/#9/#13 四票越界扫描均 0）；`ticket-4-online-menu-and-lists.md` §2.4 | 1–2 | 插件不建优先队列。宿主的原生「下一首播放」仍可能自建内部待播，那是宿主行为（见 §5 第 9 行） |
| 30 | 向非当前列表追加到其末尾 | 通过 | `adapter.mjs:366 append`（不区分是否当前列表）；`append-rules.test.mjs` | 1–2 | |
| 31 | 向非当前列表添加保留其播放记录 | 通过 | `adapter.mjs:407 recordOf`、`list-store.test.mjs`（append 不动 `records`） | 1–2 | |
| 32 | 无论当前或其他目标列表均末尾追加 | 通过 | 同 25/30；`append-rules.test.mjs` | 1 | 与 25 是同一实现的两种表述，均保持 |
| 33 | 同来源同曲在同列表只保留一份 | 通过 | `list-store.mjs identify`/`indexOfItem`；`list-store.test.mjs`、`append-rules.test.mjs` | 1 | 去重键是来源 + 可靠身份 |
| 34 | 同来源已存在只提示，保留位置和记录 | 通过 | `adapter.mjs:396 note`、`:407`；`append-rules.test.mjs`、`isolated-panel.test.mjs` | 1–2 | 只提示不移动 |
| 35 | 重复添加不建立任何优先标记 | 通过 | 产品码无待播结构（`intents`/`confirmations` 只做令牌失效，不承载顺序）；多票越界扫描 `addToNext` 0 次 | 1–2 | |
| 36 | 重复添加正在播放的同来源歌曲只提示「正在播放」 | 通过 | `isolated-panel.test.mjs`；`ordinary-queue-file-fixture.md:82` 自检 3 | 2 | |
| 37 | 同来源只提示「已存在」；跨来源同 hash 让我选择 | 通过 | `adapter.mjs:380 resolve`、`list-store.mjs resolveConflict`（三选：保留原来源 / 改用新来源 / 取消）；`menu-lists.test.mjs`、`list-store.test.mjs` | 1–2 | 不自动替换 |
| 38 | 同一首歌可出现在不同列表 | 通过 | `list-store.test.mjs`（去重作用域是单列表）；`adapter.mjs:354 add` | 1 | |
| 39 | 同名不同 hash 可共存；同列表同 hash 跨来源让我选择；不同列表可各存不同来源 | 通过 | `list-store.mjs resolveConflict` + `adapter.mjs:380`；`list-store.test.mjs`、`append-rules.test.mjs` | 1–2 | hash 一律来自宿主，插件不伪造 |
| 40 | 可拖动条目并保存顺序 | 通过 | `isolated-lists.mjs:225-226 reorder`、`adapter.mjs:412 move`、`list-store.mjs moveItem`；`isolated-lists.test.mjs` | 1–2 | |
| 41 | 排序时当前音乐不中断且记录仍指向同一首 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3；`list-session.test.mjs`（记录跟身份） | 2 | **待 #11**：真实播放中的拖动。L2 用合成媒体 |
| 42 | 沿用播放器全局播放模式 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 2（顺序、单曲循环、随机三模式实测）；`adapter.mjs` 无模式写入口 | 2 | 插件不改模式、不存模式 |
| 43 | 单曲循环保持当前曲，追加不触发切歌/模式变化 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 2 与 `:241` 第三轮 §2；#6 验收 10 部分通过（追加有真 Electron 证据） | 2 | **待 #11**：真实单曲循环 + 真实播放失败未注入（#6 §6 限制 4） |
| 44 | 随机/顺序/列表循环沿用宿主，不维护额外优先调度 | 通过 | 同 42；`addToNext` 0 次；`native-next-playback-experiment.md`（历史实验，已不作为要求） | 2 | **待 #11**：随机模式下「排序后续播」未断言（#4 §九） |
| 45 | 主动点歌从所选歌曲开头 | 通过 | 同 8；`isolated-lists.mjs:156 capability('play', …)` | 2 | **待 #11** |
| 46 | 真正切换播放列表时使用目标列表及其记录 | 通过 | `adapter.mjs:318 activate`、`:330 selectSong`、`:410 restore`；`list-session.test.mjs` | 1–2 | **待 #11** |
| 47 | 仅浏览另一列表不改变当前播放 | 通过 | `adapter.mjs:307 browse`；`ticket-6` §3.1 | 1–2 | **待 #11** |
| 48 | 切换或重启不删歌、不回滚已保存顺序 | 通过 | `ticket-6-accounts-sessions-and-failures.md` §3.1/§3.3（Node 重启 + Electron 真页面重载）；#6 验收 3 通过 | 2 | |
| 49 | Worker 挂起和唤醒不丢已保存列表 | 通过 | `ticket-7c-real-client-install.md` §6.1/§6.2（真实客户端，空闲 90 秒后 `service_worker` target 消失，点刷新后令牌变化、491 首仍在，两轮）；`ticket-6` §3.4 | 3 | 这是本表少数真正拿到 L3 的条目 |
| 50 | 可移除单曲且不删除源文件 | 通过 | `adapter.mjs:421 remove`、`list-store.mjs removeItem`（只动 `items`，无任何文件系统调用）；`list-store.test.mjs` | 1–2 | 产品码无 `fs`/无句柄删除 |
| 51 | 清空列表前获得确认 | 通过 | `adapter.mjs:465 requestClear` → `:473 cancelClear`/`:474 confirmClear`（两段）；`isolated.js` 确认 UI；`adapter.test.mjs`、`isolated-panel.test.mjs` | 1–2 | |
| 52 | 当前播放条目不提供删除按钮，普通条目仍可移除且音乐不中断 | 通过 | `isolated-lists.mjs`（当前曲保护）、`ticket-4` §五 5.2 变异（当前曲保护真的会红）；`isolated-panel.test.mjs` | 2 | |
| 53 | 确认清空当前列表后停止并清内容和记录 | 通过 | `adapter.mjs:474 confirmClear`（清 `items`、清 `records`、`epochs++`）、`ordinary-queue-file-fixture.md:217` 第三轮 §1（`pause`+清队列+清记录，模式不变；在途意图在调用宿主**之前**被拒，`deferredAfter.state="rejected"`） | 2 | **待 #11**：真实播放中确认清空、以及清空后重建不回流旧曲（#4 §九） |
| 54 | 整理其他列表不影响当前音乐 | 通过 | `ordinary-queue-file-fixture.md:217`（非当前列表清空不影响当前播放）；`append-rules.test.mjs` | 2 | **待 #11** |
| 55 | 移除记录曲后优先原后一首，否则前一首 | 通过 | `ordinary-queue-file-fixture.md:82` 自检 3（`recordAfter:"C"` / `"A"`，回退目标也真实起播）；`list-store.test.mjs restorePlan` | 1–2 | **待 #11** |
| 56 | 原生「播放/播放全部」更新真正的当前列表而不影响其余列表 | **未通过** | **未实现**：`adapter.mjs` 的方法面（`:288-:496`）没有任何「采纳宿主队列为当前列表」的入口；能力层 `mv3-writable/capability-bridge.txt:11` 的 `ACTIONS` 只有 `snapshot/context/append/play/pause`。唯一相关的是 `note()`（`:396`，宿主自然推进时更新记录）与首启 `importQueue`（ID7） | — | 这条在规格 ID8 里有明确要求（「沿用已确认的首次接入与原生播放操作更新当前列表」），但**没有对应实现，也没有任何验收**。`native-next-playback-experiment.md:45` 只是历史实验里调过宿主自己的 `addPlaylistToQueue([D], false)`，不是插件采纳它。→ 报主代理决定是否另开票，本票不改代码 |
| 57 | 首次使用时原队列接入列表 1 且音乐不中断 | 部分通过 | `ticket-7c-real-client-install.md` §5.3/§5.4 + `imported:{count:491,skipped:0}`（真实账号、真实队列 491 首、不截断）；`ticket-3-five-lists-persistence.md` §「首次导入（ID7）」 | 2–3 | 「不截断」在 L3 已证；「音乐不中断」**只在 L2 证过**，真实客户端首次接入时没有在播歌曲，所以不中断这一半没有真机证据。**待 #11** |
| 58 | 切换到新账号获得 5 个空列表，不导入旧队列 | 部分通过 | `adapter.mjs openAccount`、`list-store.mjs:130 emptyAccount`；`ticket-6` §3.1（夹具账号 900000001→900000002） | 2 | 差：**真实账号切换从未做过**（#6 §6 限制 7）。所有账号都是夹具构造的。**待 #11** |
| 59 | 返回旧账号恢复其自己的列表和记录 | 部分通过 | 同 58；`ticket-6` §3.1（旧账号落盘、可恢复） | 2 | 同上，真实账号未切换 |
| 60 | 未登录时原播放器照常工作、多列表不启用、不产生访客数据 | 通过 | `ticket-6-accounts-sessions-and-failures.md` §3.2（退出登录不建访客列表集）、设计决定 5（`kind==='signed-out'` 才轮询）；`isolated-session.test.mjs` | 1–2 | |
| 61 | 退出或切换账号时保存旧数据且暂停原播放 | 通过 | `ticket-6` §3.1/§3.2 + 设计决定 3（`stopPlayback()` 先 `await session.settled()` 再 `capability('pause')`） | 2 | 真实账号切换未做（同 58） |
| 62 | 重启恢复名称/歌曲/顺序/记录/当前/浏览，插件不主动开播 | 通过 | `ticket-6` §3.3（新页面 + 新 Worker 实例）；`ticket-7c-real-client-install.md` §5.6/§9.1（跨重启只导入一次，`imported` 为 `null`）；#6 验收 2 通过 | 2–3 | **待 #11**：真实重启后的恢复（#5 §6 限制 4） |
| 63 | 保存失败被明确报告 | 通过 | `adapter.mjs:303 status()`、`:304 onSaveError`；`ticket-6` §3.9；#6 验收 11 通过 | 1–2 | |
| 64 | 损坏或未知版本数据不被自动清空覆盖 | 通过 | `list-store.mjs listShape`/`accountShape`（形状不符返回 `null`）；`ticket-6` §3.9；`list-store.test.mjs` | 1–2 | 保留原样并报错，不重写 |
| 65 | 旧账号异步结果在账号切换后被拒绝 | 通过 | `adapter.mjs` 的 `generation`/`epochs`（`:446`、`:455`、`:478`）；`ticket-6` §3.5；`ticket-4` §5.1 变异（账号代次过期拒绝提交真的会红） | 1–2 | |
| 66 | 手动点歌失败时说明原因并尽量保留原播放 | 部分通过 | `ticket-6` §3.7、§2.4 验收 8 通过；`isolated-panel.test.mjs` | 2 | 差：失败全是**合成载荷**，真实断网/真实文件撤权/真实云盘鉴权失效都没跑过（#6 §6 限制 1）。**待 #11** |
| 67 | 播放失败沿用 MoeKoe 原有处理、保留条目、不新增重试上限 | 通过 | #6 验收 9 通过；`grep` 证据见 `ticket-6` §5.3；产品码无跳过计数/轮次上限 | 1–2 | **待 #11**：真实失败下的宿主重试行为 |
| 68 | 本地文件丢失、权限失效、云盘无权限有可理解提示 | 部分通过 | `ticket-6` §3.7（三种失败各保留条目与稳定来源身份）；`ticket-5` §六 1/2 | 2 | 差：三种失败都是注入的合成应答；真实文件系统撤权与真实云盘鉴权失效未验。**待 #11** |
| 69 | 本地歌曲重启恢复依赖稳定来源和合法文件权限，不依赖过期临时地址 | 部分通过 | `list-store.mjs` 形状只存 `source/id/hash/name`（不含 URL/句柄，ID11）；`ticket-5` §2.1（不序列化 `File`，靠宿主身份键 `localSong:<hash>`） | 1–2 | 规则与形状已证；**真实 `FileSystemFileHandle`、真实 `queryPermission`/`requestPermission` 弹窗、真实 IndexedDB `folderHandles` 都没跑过**（#5 §6 限制 1）。**待 #11** |
| 70 | 禁用或卸载并刷新后恢复原界面、保留当时原生队列 | 部分通过 | `ticket-7c-real-client-install.md` §8.1-§8.5（`electronAPI.uninstallExtension` 返回 `success/removedFromSession/removedFiles` 全 true；卸载后刷新原生界面完全恢复、无面板、文档高度回落 912、原生队列仍 491） | 3 | 差：**「禁用」路径未实测**，只测了卸载（#10 §12 限制 1）。**待 #11**：禁用按钮的真机复验 |
| 71 | 卸载不会合并其他列表或其他账号的歌曲 | 通过 | `ticket-7c-real-client-install.md` §9.1（重装后 `imported` 为 `null`，列表 1 仍 491 首、记录 `671F9C8F…` 保住，无合并）、§3.2（第三方插件 6 个文件字节与 SHA-256 逐条不变） | 3 | 单账号环境，跨账号合并无法在该环境证伪 |
| 72 | 中文说明清楚说明卸载及存储清理的数据风险 | 通过 | `README.md` §7「未验证项」与卸载/存储清理说明（#9 §5，205 行 9 节）；首版无导入导出已写明（ID21） | 1 | |
| 73 | 获得中文安装、使用、调试和卸载说明 | 通过 | `README.md`（205 行、9 节，整体重写为中文，#9 §5） | 1 | |
| 74 | 安装包符合官方目录要求，可用内置管理器安装 | 部分通过 | `ticket-7b-package-and-readme.md` §2/§2.1/§4（六条目、一层顶级目录 `moekoe-multi-playlist/`、`manifest.json` 在顶层、28 类坏包被拒）；`ticket-7c-real-client-install.md` §4（真实客户端装载成功） | 1–3 | 差：**客户端运行中经管理器 UI 的完整安装流程没走**，本票是「解压到目录 + 重启」（#10 §12 限制 2）。包结构本身已被校验器与真机装载双证 |
| 75 | 构建不匹配或适配失效时停止接管并保留数据 | 通过 | `adapter.mjs:30 BUILD` 指纹校验 + 结构探测；`ticket-7a-file-injection.md` §4.1；`ordinary-queue-file-fixture.md:82` 自检 10（错误指纹被拒 `build fingerprint mismatch`，恢复后立刻 `ok:true`） | 2 | 差一层：**真实客户端上版本失配的拒绝路径没在真机触发过**（#2 自检 10「真实客户端版本和写入事务未通过」）。保留数据这一点由「拒绝接管即不写入」保证 |
| 76 | 重载和退出时移除自己的菜单、监听及包装，不产生重复入口 | 部分通过 | `ordinary-queue-file-fixture.md:82` 自检 12（页面重载与会话移除后刷新再加载通过、整页重载后写入保留且面板唯一）；`ticket-6` §3.6（同页二次注入）、§2.4 验收 6 部分通过 | 2 | 差：**SPA 路由切换未验证** —— 路由切换时 `pagehide` 不触发，监听与观察器会留到页面卸载；且「宿主替换 `body` 子节点导致面板被摘掉」未验证，面板不会自动重挂（#6 §6 限制 3）。**待 #11** |
| 77 | 只申请必要权限、不记录登录票据 | 通过 | `mv3-writable/manifest.json`（`permissions: ["storage"]`，无 `host_permissions`、无 `web_accessible_resources`、无远程脚本）；`adapter.mjs:50-53` 只取 `userid` 的字符串形式，不复制账号对象；`ticket-7b-package-and-readme.md` §3 | 1–3 | 只存账号 ID（`LIMITS.account=64`），无票据、无昵称/头像/设备 ID 代身份（ID5） |
| 78 | 技术门槛有可复现的通过标准和停止条件 | 通过 | 各票证据文档的「已知限制 / 未做到 / 移交」节 + 复现命令（`ordinary-queue-file-fixture.md:60`、`ticket-3` :231「复现」、`ticket-4` :477「十、复现」、`ticket-7b` §4 坏包对照、`ticket-7c-panel-styles.md` §5.4 变异反证） | 1–3 | 每票都写清了停在哪、为什么停、谁接手 |

### 2.1 统计

| 状态 | 条数 | 条目编号 |
|---|---|---|
| 通过 | 65 | 1,2,3,5–17,19–23,25–55,60,61,63,64,65,67,71,72,73,75,77,78 |
| 部分通过 | 12 | 4,18,24,57,58,59,66,68,69,70,74,76 |
| 未通过 | 1 | 56（未实现） |
| 不适用 | 0 | — |
| **合计** | **78** | |

另：**22 条标注「待 #11」**（8,15,23,24,41,43,44,45,46,47,53,54,55,57,58,62,66,67,68,69,70,76）。这 22 条不是「没做」，而是**在当前层级已经判过、但最终验收需要 L4 真实播放**。其中 57/58/66/68/69/70/76 同时是「部分通过」，其余按当前层级记为「通过」。

「待 #11」的判定标准只有一条：该条的用户可观察结果**只有在真实账号 + 真实音频 + 真实系统入口下才算数**。凡是能在 L1/L2 用规则或真实前端字节断言完毕的（例如 33 去重、10 不存秒数、77 权限清单），一律不挂「待 #11」。

**没有一条被判为「不适用」**：已取消的待播相关要求本来就不在这 78 条里（见附录 A），不是从这 78 条里划掉的。

# 矩阵引用锚点对照表（#47）

本文件是 #47 的收尾产物：把 `docs/validation/final-acceptance-matrix.md` 里原来的 **71 处 `文件:行`** 逐条列出，写明「原引用 / 该行现在是什么（基线 `ce90e01`）/ 改成了什么 / 判定」。

- 基线：`ce90e01`（#46 合入后，`adapter.mjs` 601 行）。判定用的「现在是什么」全部取自该提交的代码，不是估算。
- 改后形态见矩阵开头的「### 引用约定（#47）」：产品代码写 `` `文件:符号` ``，行号只作附注。
- **改后校验**：矩阵内 `文件:行` 形式的产品代码引用 **71 → 0 处**；新写入的 **65 个唯一符号锚点**逐一在对应文件里 `Contains` 命中（0 缺失）。
- 证据文档（`docs/validation/*`、`docs/requirements/*`）与历史记录里的行号按约定保持原样，不在本表统计内。

判定口径：

| 判定 | 含义 | 条数 |
|---|---|---|
| 仍正确（改符号） | 被引行确实落在所述符号/逻辑内，只是按新约定换成符号 | 11 |
| 漂移 | 被引行现在是别的内容，目标符号在文件里另有其行 | 57 |
| 跨文件错指 | 目标符号根本不在被引文件里 | 1 |
| 文件不存在 | 引的是宿主源码，不在本仓 | 2 |
| **合计** | | **71** |

## 1. 逐条对照（71 处）

「矩阵行」是改动前（`ce90e01`）矩阵里的行号。Δ = 目标符号实际行号 − 原引用行号。

| # | 矩阵行 | 原引用 | 该行现在是什么（`ce90e01`） | 改成 | 判定 | Δ |
|---|---|---|---|---|---|---|
| 1 | L85 | `list-store.mjs:13` | `export const LIMITS = Object.freeze({ items: 500, …` | `list-store.mjs:LIMITS`（另补 `list-store.mjs:LIST_COUNT`） | 仍正确（改符号） | 0 |
| 2 | L87 | `list-store.mjs:251` | `if (rest.every((entry, index) => entry.key === …`（`classifyQueue` 内） | `list-store.mjs:renameList()` | 漂移 | +145 |
| 3 | L87 | `adapter.mjs:338` | `return index;`（`browse()` 内） | `adapter.mjs:rename()` | 漂移 | +25 |
| 4 | L87 | `isolated-lists.mjs:199` | `conflict: null`（`offerView` 内） | `isolated-lists.mjs:rename()` | 漂移 | +142 |
| 5 | L87 | `mv3-writable/isolated.js:48-51` | `label.textContent = '列表';` | `mv3-writable/isolated.js:renameButton` | 漂移 | +10 |
| 6 | L88 | `mv3-writable/isolated.js:94` | `const adoptConfirm = document.createElement('button');` | `mv3-writable/isolated.js:box.append()` | 漂移 | +10 |
| 7 | L89 | `adapter.mjs:315` | `async ready() {` | `adapter.mjs:current()`（另改 `browsing()`、`view()`） | 漂移 | +25 |
| 8 | L90 | `adapter.mjs:307` | `}` | `adapter.mjs:browse()` | 漂移 | +25 |
| 9 | L91 | `adapter.mjs:330` | `async close() { if (detached) …` | `adapter.mjs:selectSong()` | 漂移 | +25 |
| 10 | L93 | `adapter.mjs:389` | `// 菜单点选统一走这里：往目标列表末尾追加…` | `adapter.mjs:note()` 内的 `doc.records[index]` 写入 + `adapter.mjs:recordOf()` | 漂移 | +39 |
| 11 | L94 | `list-store.mjs:29` | `return { source: value.source, id: value.id, hash: …` | `list-store.mjs:entryShape` | 仍正确（改符号） | 0 |
| 12 | L95 | `isolated-lists.mjs:177-181` | `// 第一次在已登录状态启用时导入了几首…` | `isolated-lists.mjs:resume()` | 漂移 | +143 |
| 13 | L96 | `isolated-lists.mjs:177-181` | 同上 | `isolated-lists.mjs:resume()`（另改 `list-store.mjs:restorePlan()`、`indexOfItem()`） | 漂移 | +143 |
| 14 | L98 | `adapter.mjs:396` | `if (typeof item.hash !== 'string' …`（`append` 的校验） | `adapter.mjs:note()` | 漂移 | +25 |
| 15 | L101 | `isolated.js:322` | `const request = await ui.requestClear(list.index);` | `mv3-writable/isolated.js:menuTick()`（`menu.show(...)` 在 `:908`） | 漂移 | **+561**（到 `menu.show` 为 +586） |
| 16 | L107 | `adapter.mjs:507-509` | `epochs[pending.index] += 1;` | `adapter.mjs:describeSong()`（三分支在 `:593-595`；到 `describeSong()` 定义行 `:580` 为 +73） | 漂移 | +86 |
| 17 | L109 | `adapter.mjs:366` | `const saved = renameList(doc.lists, index, name);` | `adapter.mjs:append()` | 漂移 | +25 |
| 18 | L109 | `list-store.mjs:219` | `const describedEntry = raw => {` | `list-store.mjs:addItem()`（`items.push` 在 `:364`） | 漂移 | +141（到 `items.push` 为 +145） |
| 19 | L114 | `adapter.mjs:366` | 同 #17 | `adapter.mjs:append()` | 漂移 | +25 |
| 20 | L115 | `adapter.mjs:407` | `assertLease(account, lease);` | `adapter.mjs:recordOf()` | 漂移 | +25 |
| 21 | L118 | `adapter.mjs:396` | 同 #14 | `adapter.mjs:note()` | 漂移 | +25 |
| 22 | L121 | `adapter.mjs:380` | `const { account, doc } = selected();` | `adapter.mjs:resolve()` | 漂移 | +25 |
| 23 | L122 | `adapter.mjs:354` | `// 失败的播放不许提交当前列表变更（规格 16）…` | `adapter.mjs:add()` | 漂移 | +25 |
| 24 | L123 | `adapter.mjs:380` | 同 #22 | `adapter.mjs:resolve()` | 漂移 | +25 |
| 25 | L124 | `isolated-lists.mjs:225-226` | （空行） | `isolated-lists.mjs:reorder()` | 漂移 | +143 |
| 26 | L124 | `adapter.mjs:412` | `const record = doc.records[index];` | `adapter.mjs:move()` | 漂移 | +25 |
| 27 | L129 | `isolated-lists.mjs:156` | `}`（`attach` 收尾） | `mv3-writable/isolated.js:perform()` | **跨文件错指** | 跨文件 |
| 28 | L130 | `adapter.mjs:318` | `if (!account.id) { readyState = …` | `adapter.mjs:activate()` | 漂移 | +25 |
| 29 | L131 | `adapter.mjs:307` | 同 #8 | `adapter.mjs:browse()` | 漂移 | +25 |
| 30 | L134 | `adapter.mjs:421` | `note(index, song, lease) {` | `adapter.mjs:remove()` | 漂移 | +25 |
| 31 | L135 | `adapter.mjs:465` | `const wanted = describeSong(song);` | `adapter.mjs:requestClear()` → `adapter.mjs:cancelClear()` / `confirmClear()` | 漂移 | +25 |
| 32 | L137 | `adapter.mjs:474` | `// 宿主真的开播之后才走到这里…` | `adapter.mjs:confirmClear()` | 漂移 | +25 |
| 33 | L140 | `isolated-lists.mjs:95-99` | `// 中途换了账号：这次结果属于上一个账号的上下文…` | `isolated-lists.mjs:recordNative()` | 漂移 | +116 |
| 34 | L140 | `adapter.mjs:396-406` | 同 #14 | `adapter.mjs:note()` | 漂移 | +25 |
| 35 | L140 | `test/isolated-lists.test.mjs:159` | `test('a native start updates the record of the current list…` | 用例 `` `a native start updates the record of the current list and leaves browsing alone` `` | 仍正确（改符号） | 0 |
| 36 | L142 | `list-store.mjs:130` | `return DEFAULT_NAMES.map(name => ({ name, items: [] }));`（`emptyLists`） | `list-store.mjs:emptyAccount()` | 漂移 | +3 |
| 37 | L147 | `adapter.mjs:303` | `const { state, firstImport } = await openAccount(id);` | `adapter.mjs:status()`、`adapter.mjs:onSaveError()` | 漂移 | +25 |
| 38 | L150 | `isolated.js:205-228` | `// 失败原因分三种，都落到同一句「宿主没有真正开始播放：…」` | `mv3-writable/isolated.js:confirmStarted()` | 仍正确（改符号） | 0 |
| 39 | L152 | `capability-bridge.txt:12` | （空行） | `capability-bridge.txt:LIMITS` | 漂移 | +8 |
| 40 | L152 | `list-store.mjs:13` | 同 #1 | `list-store.mjs:LIMITS` | 仍正确（改符号） | 0 |
| 41 | L152 | `adapter.mjs:108-113` | `'stale-account': '账号已切换：这次云盘解析结果作废…'` | `adapter.mjs:permissionOf()` | 漂移 | +20 |
| 42 | L159 | `adapter.mjs:30` | `if (url.origin !== document.location.origin) throw …`（`verifyBuild` 内） | `adapter.mjs:BUILD` | 漂移 | **−26** |
| 43 | L161 | `adapter.mjs:50-53` | `const route = hash.replace(/^#\/?/, '')…`（`isLyricsWindow` 内） | `adapter.mjs:identity()` | 漂移 | +20 |
| 44 | L272 | `adapter.mjs:30` | 同 #42 | `adapter.mjs:BUILD` | 漂移 | −26 |
| 45 | L273 | `adapter.mjs:39` | `//   lyricsWindow.loadFile(path.join(__dirname, …` | `adapter.mjs:connectHost()` 的 `roots` 探测 | 漂移 | +20 |
| 46 | L276 | `mv3-writable/isolated.js:94` | 同 #6 | `mv3-writable/isolated.js:box.append()` | 漂移 | +10 |
| 47 | L278 | `adapter.mjs:380` | 同 #22 | `adapter.mjs:resolve()` | 漂移 | +25 |
| 48 | L278 | `list-store.mjs:26` | `if (!plain(value) \|\| !sameKeys(value, 'hash,id,name,source')) null` | `list-store.mjs:entryShape` 的 `sameKeys(...)` | 仍正确（改符号） | 0 |
| 49 | L278 | `adapter.mjs:522` | `const kind = classifyQueue(previous, entries).kind;` | `adapter.mjs:describeSong()` 的 `song.hash` | 漂移 | +64 |
| 50 | L280 | `adapter.mjs:307` | 同 #8 | `adapter.mjs:browse()` | 漂移 | +25 |
| 51 | L280 | `isolated-lists.mjs:177-181` | 同 #12 | `isolated-lists.mjs:resume()` | 漂移 | +143 |
| 52 | L281 | `adapter.mjs:366` | 同 #17 | `adapter.mjs:append()` | 漂移 | +25 |
| 53 | L281 | `list-store.mjs:219` | 同 #18 | `list-store.mjs:addItem()` | 漂移 | +141 |
| 54 | L282 | `adapter.mjs:412` | 同 #26 | `adapter.mjs:move()` | 漂移 | +25 |
| 55 | L282 | `isolated-lists.mjs:225-226` | 同 #25 | `isolated-lists.mjs:reorder()` | 漂移 | +143 |
| 56 | L284 | `adapter.mjs:434` | `// 恢复：记录歌曲（从头开始）→ 第一首 → 空列表只提示…` | `adapter.mjs:beginPlay()` / `adapter.mjs:commitPlay()` | 漂移 | +25 |
| 57 | L284 | `isolated.js:205-228` | 同 #38 | `mv3-writable/isolated.js:confirmStarted()` | 仍正确（改符号） | 0 |
| 58 | L285 | `adapter.mjs:421` | 同 #30 | `adapter.mjs:remove()` | 漂移 | +25 |
| 59 | L287 | `mv3-writable/capability-bridge.txt:11` | `window.__moekoeCapabilityBridge = true;` | `capability-bridge.txt:ACTIONS`（并补全第 6 个动作 `cover`） | 漂移 | +4 |
| 60 | L287 | `worker.js:336-337` | `// 才能用 resolveConflict 落地用户的选择。…` | `worker.js:onMessage()`（`sender` 校验在 `:678`） | 漂移 | **+341**（到 `sender` 校验为 +342） |
| 61 | L354 | `extensionManager.js:49-51` | 宿主源码，不在本仓 | `` `extensionManager.js` 的 `loadExtension` ``（不写行号；摘录见 `docs/research/plugin-architecture-and-plan.md` §2.1） | 文件不存在 | — |
| 62 | L370 | `extensionManager.js:372-391` | 宿主源码，不在本仓 | `` `extensionManager.js` 解压循环 ``（不写行号；摘录见 `docs/validation/ticket-7b-package-and-readme.md` §7） | 文件不存在 | — |
| 63 | L372 | `test/mv3-session.test.mjs:53` | `await validateEntry(copiedApp, await fs.readFile(…` | `` `test/mv3-session.test.mjs` 的 `validateEntry`（用例在 `:53`） `` | 仍正确（改符号） | 0 |
| 64 | L385 | `isolated-lists.mjs:95-99` | 同 #33 | `isolated-lists.mjs:recordNative()` | 漂移 | +116 |
| 65 | L385 | `adapter.mjs:396-406` | 同 #14 | `adapter.mjs:note()` | 漂移 | +25 |
| 66 | L385 | `test/isolated-lists.test.mjs:159` | 同 #35 | 用例名 | 仍正确（改符号） | 0 |
| 67 | L397 | `isolated.js:205-228` | 同 #38 | `mv3-writable/isolated.js:confirmStarted()` | 仍正确（改符号） | 0 |
| 68 | L398 | `capability-bridge.txt:12` | 同 #39 | `capability-bridge.txt:LIMITS` | 漂移 | +8 |
| 69 | L398 | `list-store.mjs:13` | 同 #1 | `list-store.mjs:LIMITS` | 仍正确（改符号） | 0 |
| 70 | L399 | `adapter.mjs:108-113` | 同 #41 | `adapter.mjs:permissionOf()` | 漂移 | +20 |
| 71 | L400 | `adapter.mjs:78-80` | `if (next !== account) { account = next; generation++; …` | `adapter.mjs:LOCAL_KEY` 与 `adapter.mjs:localHandleRecord()` | 漂移 | +22 |

## 2. 顺带改掉的、原本不是「行号」的两处内容过时

这两条不是引用形态问题，是**判定依据过期**，一并改掉（父票指定范围）：

1. **`LIMITS.hash` 64 vs 128**（原故事 68、§5 第 49/50 行）：原记为「现存缺陷」。实际上限已只由 `list-store.mjs:LIMITS` 注入、模板里只剩 `__MOEKOE_LIMITS__`（`capability-bridge.txt:LIMITS`），两个修复提交都在集成分支上。改后写成「**修复前**的形态是…，已修，真机未复验」，不删历史证据。
2. **故事 76 的缺口只写了一般**（故事 76、决策 21、测试决策 11、§5 第 14 行）：原只写「SPA 路由切换未验证」。补上另一半：**函数包装的还原本身也没有真机证据** —— `ticket-39-wrapper-restore.md` §6 限制 1 自述「本票没有真机验证…『真机上重载后包装确实不在了』需要真机确认」。

## 3. 两处结构重写（原表格整块只有行号，无法逐行替换）

- **§5.1（`adapter.mjs` 的 Map 泄漏）**：原表按 `:177`/`:178`/`:446`/`:454-456`/`:470`/`:473`/`:477-479` 定位，标题写「530 行」。改成按符号（`beginPlay()`、`commitPlay()`、`requestClear()`、`cancelClear()`、`confirmClear()`）并更新为 601 行，附注行号取当前 tip 实测值。
- **§5.2（`mv3-diagnostic/main.js` 私有入口）**：原表 9 行全是裸行号（`:5`/`:15`/`:18`/`:39`/`:42`/`:43`/`:45`/`:47`/`:60`）。改成 3 行按符号（`unref()`、`activeComponents()`、`connectHost()`），括号里保留每个私有入口的附注行号。该文件自 #2 后未改动，**这 9 处的行号本来就是对的**，改符号只是统一形态。

## 3.1 分区间残留（复核用）

矩阵各节在改动后的产品代码引用情况（正则 `(?<![\w/.-])[\w./-]+\.(mjs|js|txt|css|json):\d+`）：

| 节 | 行范围 | 改前行号引用 | 改后行号引用 | 说明 |
|---|---|---|---|---|
| 第 1 节 证据层级定义 | 27–79 | 0 | 0 | 只有规范文字 |
| 第 2 节 78 条用户故事 | 80–271 | 43 | 0 | 主战场 |
| 第 3 节 23 条实现决策 | 272–315 | 17 | 0 | |
| 第 4 节 12 条测试决策 | 316–350 | 0 | 0 | 原本就没有 |
| 第 5 节 跨票遗留项 | 351–516 | 11 | 0 | 含 §5.1/§5.2 两张纯行号表（已改符号） |
| 第 6 节 发布前条件 | 517–565 | 0 | 0 | |
| 第 7 节 更新说明 | 566–600 | 0 | 0 | |
| 附录 A/B | 601–630 | 0 | 0 | |
| **合计** | | **71** | **0** | |

证据文档（`ticket-*`、`ordinary-queue-file-fixture.md`、`native-next-playback-experiment.md`、`docs/requirements/*.md`）的行号按「引用约定」保持原样，因此矩阵里仍能看到 20 处 `*.md:行`（实测：`ordinary-queue-file-fixture.md` 16 处、`native-next-playback-experiment.md` 2 处、`docs/requirements/multi-playlist-issue-spec.md` 2 处）——**它们不是产品代码引用，不在 71 处统计口径内**，且属于当时快照，不随代码变动维护。


## 4. 校验记录

| 项 | 结果 |
|---|---|
| 改动前 `文件:行` 引用（矩阵，`ce90e01`） | 71 处 / 46 个唯一 |
| 改动后 `文件:行` 引用（正则 `(?<![\w/.-])[\w./-]+\.(mjs\|js\|txt\|css\|json):\d+`） | **0 处** |
| 新写入的唯一符号锚点 | 65 个 |
| 符号在对应文件里命中 | 65 / 65（0 缺失） |
| 改动文件 | 仅 `docs/validation/final-acceptance-matrix.md` |
| `npm test`（`prototypes/version-adapter/`） | 358 pass / 0 fail / 0 skip（改前改后一致） |

## 5. 未处理项（留给后续，不属本票）

- `docs/planning/implementation-run.md` 等其它文档里的 `文件:行` 引用未纳入本票范围，仍会继续漂移。
- 矩阵里**证据文档**（`ticket-*`、`ordinary-queue-file-fixture.md`）的行号按「引用约定」保持原样，它们是当时快照，不需要跟随代码变动。

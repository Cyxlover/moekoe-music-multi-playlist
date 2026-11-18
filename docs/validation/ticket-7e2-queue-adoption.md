# 票 7e-2：宿主整体替换队列时由用户选一个列表并整份覆盖

日期：2026-11-16。分支 `implement/ticket-14`，基线 `d9b5f81`（= 集成分支 `integration/multi-playlist` 的 tip；`git merge integration/multi-playlist` 报 `Already up to date`，没有产生合并提交）。

**本文只写本机能复现的东西。凡是「隔离里测不到、只能由真实客户端证明」的，都在第 5、6 节点明为未验证，不升级为通过。**

## 1. 问题与目标

宿主（酷狗概念版 1.7.2）自己的「全部播放 / 播放全部」不是「往队列里加一首」，而是**把整个播放队列换成另一批歌**。在这之前插件完全不知道这件事发生了：

- `isolated-lists.mjs` 只做「起播某首已在某列表里的歌 → 记下它」（`recordNative` → `session.note`），`note()` 还要求那首歌本来就在列表里；
- `adapter.mjs` 的方法面里没有「用宿主队列替换某个列表」的入口；
- `capability-bridge.txt` 的 `ACTIONS` 只有 `snapshot / context / append / play / pause`，`rawQueue()` 只在首次导入时被读一次。

结果就是规格第 56 条（「原生播放/播放全部要更新真正的当前列表」）在 #12 的回归里判为未通过。

用户 2026-11-16 的决定：**检测到整体替换时，由用户在选取器里自己挑一个列表；挑中的那一个被新队列整份覆盖；不挑就什么都不写。**

本票的目标，以及明确不做的事：

| 要做 | 明确不做 |
| --- | --- |
| 只在「整份换掉」时问用户 | 不自动覆盖、不默认落到当前列表 |
| 只改被选中的那一个列表的 `items` 与 `records` | 不改 `doc.current`、不改 `doc.browsing`（同步是数据操作，不是播放操作） |
| 记录按歌曲身份重建 | 不指向「索引相同但歌不同」的那一首 |
| 超上限整份拒绝 | 不静默截断、不部分同步 |
| 跨来源同 hash 让用户选来源 | 不静默合并、不按歌名合并、不伪造 hash |
| 取消之后同一次替换不再反复弹 | 不重复弹、不重复写、不推高代次 |

覆盖是**不可撤销**的数据操作：新队列整份替换旧内容，旧内容不留副本。这一点写进选取器文案（`选一个列表，用这 N 首整份覆盖它；其余列表不会变`），也写进确认按钮的语义——按下去之后没有「撤销」。

## 2. 设计决定

### 2.1 判定只看可观测状态：`queueKey` + `classifyQueue`（五态，只有 `replace` 弹）

`prototypes/version-adapter/list-store.mjs:218-221` 的 `queueKey(entries)` 把条目数组压成 `JSON.stringify` 的 `source:id` 数组；空队列返回 `''`（拿不到队列时按空处理，不是「未知」）。

`prototypes/version-adapter/list-store.mjs:229-248` 的 `classifyQueue(before, after)` 把两次快照的差异归成五态：

| ��� | 判据 | 行为 |
| --- | --- | --- |
| `same` | 长度相同、逐位 key 相同 | 不问 |
| `insert` | `after.length === before.length + 1`，且删掉**第一处差异**后与 `before` 逐位相同 | 不问、不写（下一首播放、单曲追加） |
| `reorder` | 长度相同、排序后的 key 集合相同 | 不问（宿主轮转队列只换了顺序） |
| `empty` | `after.length === 0` | 不问（没有可同步的内容） |
| `replace` | 以上都不是 | **弹选取器** |

为什么只有 `replace` 弹：判据是**队列条目的身份与顺序的前后对比**，不看调用了哪个函数、也不看调用次数。宿主「播放全部」把 [A,D] 换成 [B,C] 时，长度与内容都不再满足 `insert`（多一首）或 `reorder`（同一批歌换序），只会落到 `replace`；而「下一首播放」只多出一首、插件自己 `append` 根本不改宿主队列，都进不了这一格。

`reorder` 单列而不算 `replace` 是刻意的：整队列轮转在宿主里很常见，把它当替换会天天弹窗。代价见第 6 节（重排同时换了内容时可能漏弹）。

### 2.2 `adoptPlan` 只产计划，绝不在这一层改数据

`prototypes/version-adapter/list-store.mjs:271-312` 的 `adoptPlan(list, entries, options)`：条目数组进、结论出，四个出口：

| `kind` | 条件 | 载荷 |
| --- | --- | --- |
| `empty` | 过滤 + 去重后没有合法条目 | —— |
| `too-many` | `items.length > LIMITS.items`（`= 500`） | `{count, limit}`，**整份拒绝，绝不截断** |
| `conflict` | 同一 hash 出现两种以上来源，且 `options.sources[hash]` 不在这些来源里 | `{hash, sources}` |
| `adopt` | 其余 | `{items, record, count}` |

「超限」的语义沿用 #12 §5 第 31 行：**整份拒绝不是截断**。501 首时 `list-store` 的 `listShape` 本来也会拒收（`items.length > LIMITS.items` 直接返回 null，Worker 拒绝写入），所以选取器必须在写之前就说明白。

跨来源同 hash 走的是既有规则（`planAdd`/`resolveConflict` 的 `CONFLICT_CHOICES = ['keep','replace','cancel']` 语义）：新队列里出现 `hash=dup` 的 online 与 cloud 两条时，`adoptPlan` 返回 `conflict` 并要求用户选一个来源；用户选定后只保留那一个来源的那一条。

### 2.3 记录按身份重建：`adoptRecord`

`prototypes/version-adapter/list-store.mjs:252-267`：

1. 原记录曲**仍在新队列里** → 继续指向它（按 `identify` 比对 `source:id`，不是按位置）；
2. 否则按记录曲在**旧列表**里的下标，向后找第一个仍然活下来的幸存者；
3. 再向前找；
4. 都没有 → `null`（宁可没有记录，也不指向索引相同但歌不同的那一首）。

规则与既有的 `removeItem`/`restorePlan` 一致，所以「整份覆盖之后按记录恢复」仍然是同一套语义。

### 2.4 会话层：`observeQueue` / `dismissQueue` / `adoptionPlan` / `adoptQueue`

`prototypes/version-adapter/adapter.mjs:504-547`（都在 `accountLists()` 的返回方法面里）：

- `observeQueue()`（`:504-514`）：把 `adapter.rawQueue()` 描述成条目数组 → `queueKey` → 与**本账号**上一份基线比 → 返回 `{kind, key, asked}`。基线按账号存在内存 `Map` 里；第一次观测只登记、返回 `same`。它**不写任何列表**。
- `dismissQueue(key)`（`:516-521`）：把「这份队列已经问过了」记进 `asked`（按账号）。这是要求 5 的幂等闸门。
- `adoptionPlan(index, options)`（`:523-529`）：只算计划，给选取器拿 `count` / `tooMany` / `conflict` 用来显示文案与禁用确认。
- `adoptQueue(index, lease, options, key)`（`:532-547`）：**唯一会写的地方**。顺序是
  `selected()` → `assertLease(account, lease)` → `assertIndex(index)` → 重新读一次宿主队列 →
  `queueKey(entries) !== key` 就 `throw new Error('队列已变化：拒绝同步')` → `adoptPlan` →
  按 `too-many` / `conflict` / `empty` 原样返回 → 否则写
  `doc.lists[index].items = plan.items`、`doc.records[index] = plan.record`、`epochs[index] += 1`、`persist(account.id)`。

三个关键点：

1. **双次租约校验 + `queueKey` 复查**。选取器从弹出到点确认之间可能过了很久：账号可能切了（第 8 条），宿主队列也可能又变了（弹窗到确认之间用户自己操作了播放器）。前者由 `assertLease` 拒（`账号已切换：拒绝过期操作`），后者由 `queueKey` 比对拒（`队列已变化：拒绝同步`）——**不用过期快照去覆盖一个已经不同的队列**。
2. **不动 `doc.current` / `doc.browsing`**。「同步是数据操作，不是播放操作」：覆盖哪个列表与「当前列表」无关，用户选中列表 3 之后仍然停在原来的当前/浏览列表上。
3. `epochs[index] += 1` 与清空用的是同一个「列表内容变了」的版本号，因此**未完成的播放意图会随之作废**，不会出现「确认这份覆盖之后把旧意图落到新内容上」。

### 2.5 隔离层：把「待办」交给面板，写入仍然只有一个入口

`prototypes/version-adapter/isolated-lists.mjs`：

- `noteQueue()`（`:158-168`）：每次 `sync()` 之后看一眼 `observeQueue()`。`kind === 'replace' && !asked` 时记下 `pendingAdopt = {key, lease}`；已经被取消过的那一次、或旧账号遗留的待办，一律清掉（要求 5、8）。它**只登记事实，一个列表都不写**。
- `offerView()`（`:105-121`）：把待办变成面板能直接画的东西 `{key, lease, count, tooMany, conflict}`；`adoptionPlan` 抛错时（列表还没就绪）先不给数量，不影响后面重算。
- `queueOffer()`（`:313-324`）：**只读观测**——`attach()`（幂等）→ `settled()` → `noteQueue()` → 返回完整视图（含 `offer`）。它**不走 `sync()`**，因此不会经过 `recordNative`：这条链路会被面板的 `MutationObserver` 反复调用，一旦顺手记录宿主当前曲，用户什么都没做记录也会跟着漂（见 §3.5）。
- `adoptQueue(index, lease, key, options)`（`:322-334`）：`assertCurrent(lease)` → `settled()` → `attach()` → **再** `assertCurrent(lease)` → `session.adoptQueue(...)` → `settled()`；只有 `adopted` / `empty` 才清掉待办，超限或缺来源时选取器留在原地等用户处理。
- `dismissQueue(key)`（`:336-343`）：交给会话层记 `asked`，并把完整视图交回面板（面板把每次结果都当新 view 用，所以这里不能只回一个布尔值）。

账号切换时 `attach()` 会把 `pendingAdopt` 清空——上一个账号的待办不会漂到新账号上；旧租约的确认也会被 `assertCurrent` 拒掉，面板随即收起。

### 2.6 面板：独立浮层、五个实际名称、明确取消路径、键盘不外冒

`prototypes/version-adapter/mv3-writable/isolated.js`（577 行）新增第 11 个子节点 `adoptBox`（`div.moekoe-panel__adopt`），既有子节点顺序与 `data-*` 语义一字未改，新状态全部走新字段 `data-moekoe-adopt-row` / `dataset.adopt`（`data-moekoe-adopt-source` 不是常驻元素：**只有跨来源同 hash 冲突时**才渲染出那两个来源按钮；其余情况下来源说明写成 `hint` 里的一句话）：

- 五个列表行按**实际名称 + 各自歌曲数**渲染（`列表 3 (2)` 这种形式），不做任何默认名兜底；
- 取消路径两条：`取消` 按钮与 `Esc`。`Esc` 是 **`document` 级监听、捕获阶段**（#17 修复）：弹窗弹出时带 `tabindex="-1"` 并被 `focus()`，所以**弹窗获得焦点时有效**；用户把焦点放在别处（真机 #16 的现场就是焦点在 `body`）时同样有效，因为监听挂在 `document` 上而不是弹窗元素上。取消后 `hint` 写 `已取消同步`，弹窗关闭时把这条监听摘掉（关掉之后同一个 `Esc` 会重新冒到宿主）；
- `adoptKeydown` 对选取器里的其余 keydown 一律 `stopPropagation()` + `preventDefault()`：宿主的 `PlayerControl` 在 `document` 上按**冒泡阶段**注册 keydown（空格=播放/暂停、左右=上一首/下一首），焦点在选取器里按空格绝不能变成播放。`Esc` 由上面那条 `document` 捕获阶段监听先吃掉，宿主的冒泡监听收不到；其余按键照旧在元素上拦；
- 超 500 首时文案 `队列 N 首超过上限 500，无法同步` 且确认按钮 `disabled`；
- 跨来源同 hash 时列出可选的来源按钮，没选来源就禁用确认。

`prototypes/version-adapter/mv3-writable/panel.css`（425 行）里 `.moekoe-panel__adopt` 是 `position: fixed` 的独立浮层（`z-index: 2147483001`，压在面板 `2147483000` 之上），**不参与面板的 grid**、`[hidden]` 时 `display: none`，因此它出现时 `document.body.scrollHeight` 不变——#13 钉住的差值 0 没有被破坏。

`capabilities()` 的 `playbackTested` / `automaticArbitration` 两个取值、manifest 的两条 `matches`、权限列表都没有改；没有新增权限，也没有新增运行时文件。

## 3. 验证

### 3.1 新增测试（35 条，全部先红后绿）

| 文件 | 条数 | 基线 → 现在 | 覆盖什么 |
| --- | --- | --- | --- |
| `prototypes/version-adapter/test/list-store.test.mjs` | +8 | 15 → 23 | `queueKey` 的顺序/来源敏感；`classifyQueue` 五态；`adoptPlan` 的记录重建、超限整份拒绝、去重、跨来源冲突 |
| `prototypes/version-adapter/test/adapter.test.mjs` | +10 | 19 → 29 | 观测不改数据；插入不弹；插件自己的追加不算替换；只覆盖被选中的列表且两个游标不动；记录按身份；501 首拒绝；冲突需要选择；同一替换只问一次、取消后不再问；切账号后被拒；队列变了被拒 |
| `prototypes/version-adapter/test/isolated-lists.test.mjs` | +9 | 24 → 33 | 能力层报新队列 → 出待办且落盘逐字节不变；点第 3 个只第 3 个变；取消不改不重问；插入不弹；插件自己播放不算替换；切账号丢弃待办并拒确认；501 首；跨来源要选来源；**观测只读（退回项回归，见 §3.6）** |
| `prototypes/version-adapter/test/isolated-panel.test.mjs` | +8 | 23 → 31 | 面板真的画出五个实际名称；点第 3 个的端到端；取消文案与幂等；插入不弹；插件自己播放不弹；超限禁用确认；跨来源选来源；切账号后自动关闭 |

`npm test`：**231 pass / 0 fail / 0 skipped，12 个文件，1607.8 ms**（本票改动前基线是 196 pass）。这一条是本机实测值。

### 3.2 红 → 绿原文（逐字）

**(a) 第 2 片，两条测试预期写错（实现是对的，夹具不真实）**

```
✖ an adopted queue rebuilds the record by identity, never by position
  AssertionError [ERR_ASSERTION]: 原记录曲仍在新队列里，就继续指向它
  actual: null
  expected: { hash: 'b', id: 'b', name: 'b', source: 'online' }
```

根因：用例里用 `lists.add(1, { hash: 'b' }, lease)` 没给 `name`，`describeSong` 把 name 补成 `''`；`adoptPlan` 用 `entryShape(options.record)` 校验记录时 `text(name, LIMITS.name)` 要求非空，于是记录被当成「没有记录」。持久化模式下 `accountShape` 同样用 `entryShape` 校验 items/records，空名字的数据本来就存不进去——所以这是夹具不真实。改成 `{ hash, name: hash }` 后绿。

```
✖ a cross-source hash inside the new queue needs an explicit choice
  AssertionError [ERR_ASSERTION]: 用户选定来源之后才落地，且只采用那一个来源
  actual: [{ source: 'cloud', id: 'dup', hash: 'dup', name: 'cloud dup' }]
  expected: [{ source: 'online', id: 'dup', … }, { source: 'online', id: 'cloud', … }]
```

根因：我把期望写成 `stored('dup','cloud')`（那是两首 online 歌）；实际宿主队列只有两条 `dup`（online + cloud 各一），选定 cloud 后应只剩一首。改成单条期望后绿。

**(b) 第 4 片，三条**

```
✖ cancelling writes nothing, never repeats itself, and a genuinely new replacement asks again
  AssertionError [ERR_ASSERTION]: 取消要在面板上留一句「已取消同步」
  false !== true
```

根因：`isolated-lists.dismissQueue()` 当时只回 `{ok:true, dismissed}`，而面板的 `command()` 会把返回值整个当成新 view——`hint` 之外字段被清空，重画时立刻把提示盖掉。改成交回完整视图后绿。

```
✖ a play the plugin itself started never looks like a replacement
  TypeError: Cannot read properties of undefined (reading 'click')
```

根因：种子里 `browsing=3`（列表 4），歌曲面板显示的是列表 4 的 H/I，点不到 `• A`。用例先点「列表 1」再点 `• A` 后绿。

```
✖ a cross-source hash inside the new queue needs an explicit source choice before anything is written
  AssertionError [ERR_ASSERTION]: 同 hash 跨来源要显式选，不许静默合并
  actual: null
```

根因：面板测试的 `answer()` 把宿主原对象直接回给隔离层，`{hash:'dup', fileid:7, isCloud:true}` 丢了 `isCloud`、被 `describeSong` 当成在线、id 变成 `'7'`，于是不再是「同 hash」。改成 `songs.map(describeSong)`（与真 `capability-main.js` 的 snapshot 一致）后绿。

**(c) 第 5 片，两条（都是真实 Chromium 里）**

```
✖ the writable extension injects into the production-shaped file:// main window and round-trips …
  AssertionError [ERR_ASSERTION]: RUNFAIL "(async () => { const m = await import('./adapter.mjs'); …"
  :: Failed to fetch dynamically imported module: file:///…/resources/app.asar/dist/adapter.mjs
```

根因：file 夹具只拷了 `adapter.mjs`，它 `import` 的 `list-store.mjs` 没拷，动态 import 在解析依赖时失败。`test/file-fixture.mjs` 里两份一起放进夹具后绿。

```
✖ the writable extension injects into the production-shaped file:// main window and round-trips …
  AssertionError [ERR_ASSERTION]: 取消了却没有留下提示：{"hintAfter":"已把当前队列导入列表 1：2 首"}
```

根因：`paint()` 的提示分支把「首次导入」排在 `adoptNotice` 前面，一次性提示把「已取消同步」盖掉了；另外 `closeAdopt()` 只重画选取器、没有重画面板，提示要等命令排队跑完才出现。改成「失败 > 保存失败 > 选取器结果 > 首次导入」的优先级，并在 `closeAdopt()` 里立刻 `paint()` 后绿。

### 3.3 变异反证（三处，全部还原并核对 blob）

| 变异 | 改哪 | 红 | 报错原文（节选） |
| --- | --- | --- | --- |
| A 判定逻辑 | `classifyQueue` 把「只多一首」也判成整份替换 | `list-store` 21/23（2 红）；`adapter`+`isolated-lists`+`isolated-panel` 89/92（3 红） | `actual: { kind: 'replace' }` / `expected: { kind: 'insert', item: { source: 'online', id: 'X', … } }` |
| B 不自动写 | `noteQueue()` 观测到替换就直接 `session.adoptQueue(0, …)` | `isolated-lists`+`isolated-panel` 57/63（6 红） | `只弹出、没确认：五个列表的条目与记录逐字节不变`；`取消了就什么都不写：五个列表与记录逐字节不变` |
| C 只动被选中列表 | `adoptQueue()` 把新内容写进全部五个列表 | `adapter`+`isolated-lists`+`isolated-panel` 89/92（3 红） | `其余四个列表一个元素都不许动`；`only the list the user picked is overwritten, and both cursors stay exactly where they were` |

三处变异用 `git checkout --` 还原后逐一核对：`adapter.mjs` / `list-store.mjs` / `isolated-lists.mjs` 的 `git hash-object` 与 `HEAD:` 全部相同（`same=True`），随后 `npm test` 重回 230 pass / 0 fail（那是退回修复之前的数字；加上退回项的回归用例后是 231 pass）。

### 3.4 全份

`npm run test:all`（`MOEKOE_TEST_ELECTRON` 指向复制运行时）在修复之后连跑三次，每次跑前重新把 `test/mv3-electron.cjs` 覆盖到复制运行时并核对 SHA-256（131186 B / `043797F2FF133AC135076AB7B6A8FEF38403D39D8287725F87813E4EABF1F4A2`），每次跑前 `MoeKoe Music` / `electron` 进程数为 0：

| 次 | tests | pass | fail | skipped | duration | exit |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 294 | 281 | 0 | 13 | 203938.2 ms | 0 |
| 2 | 294 | 281 | 0 | 13 | 209172.8 ms | 0 |
| 3 | 294 | 281 | 0 | 13 | 202704.4 ms | 0 |

13 条 skip 全部是 `test/mv3-session.test.mjs:994` 的 `retiredPending`（用户已取消插件待播，保留历史证据但停止实验），与本票无关。本票自始至终没有启动真实客户端。

修复之前那次全量（`ab4d508`）是 `293 / 280 / 0 / 13`——比现在少一项，因为那时还没有退回项的回归用例。加上那条用例后总数成为 294。

### 3.5 退回项：观测路径必须只读（必现缺陷，不是抖动）

**现象。** 合并代理在合并前的 `test:all` 上抓到 `writable-lifecycle` 必现红（两次跑里红一次，随后连续复现），失败固定在 `test/mv3-session.test.mjs:543`：

```
AssertionError [ERR_ASSERTION]: a new page restores current, browsing and names
+ actual - expected
  {
    browsing: 1,
    current: 0,
    names: [ '列表 1', '通勤', '列表 3', '列表 4', '列表 5' ],
+   records: [ 'D', null, null, null, null ]
-   records: [ 'A', null, null, null, null ]
  }
  at sessionTest (…/test/mv3-session.test.mjs:543:14)
```

`current`、`browsing`、五个列表名两侧完全一致，只有 `records[0]` 一个格子不同：刷新前是 `A`（宿主刚播完的那首），刷新后变成 `D`（同一个 45 秒空档里宿主**更早**播过的那首）。

**根因。** 我在第 4 片把面板的观测挂到了 `MutationObserver` 上：

- `mv3-writable/isolated.js:517-521` 观测器回调从只调 `menuTick()` 变成 `menuTick()` + `queueTick()`；
- `mv3-writable/isolated.js:558` 启动后立刻 `void queueTick()`。

`queueTick()` → `isolated-lists.mjs` 的 `queueOffer()` → 当时它是 `sync()`，而 `sync()` 的最后两步是 `recordNative(snapshot); noteQueue();`，`recordNative()` 会把**宿主此刻正在播的歌**写进当前列表的 `records` 并 `persist`。于是「宿主重画自己的界面」这种和插件无关的 DOM 变化，都会变成一次「用宿主当前曲覆写记录」的写入；45 秒空档里宿主换过曲（先 `choose` 播 `D`、再宿主播 `A`），记录就随宿主实时漂移，跨页面刷新前后被切成两种值。#13 基线稳定，是因为那时观测器只挂 `menuTick()`，根本没有这条写入路径。

**修法。** `prototypes/version-adapter/isolated-lists.mjs` 的 `queueOffer()` 不再走 `sync()`：

```js
    async queueOffer() {
      try {
        const snapshot = await attach();
        await session.settled();
        noteQueue();
        return view(snapshot);
      } catch (error) { return failed(error); }
    },
```

观测路径现在只做三件事：`attach()`（幂等：取快照、账号变了推进代次）、等已有写入落地、`noteQueue()`（只登记队列现状与待办）。它不调用 `recordNative`、不推 `epochs`、不 `persist`。`recordNative` 只保留在用户操作路径（`choose` / `resume` / `append` / `remove` / `clear` / `adoptQueue`，以及用户主动点「刷新」的 `refresh()`）。`view()` 与 `menuTick()` 本来就没有写副作用，已逐条核过。

**红 → 绿（同一台机、同一份复制运行时、同一份入口副本）。** 修复前（tip `ab4d508`）单独跑该场景：

```
RUN 1 : ℹ tests 1 | ℹ pass 0 | ℹ fail 1
RUN 2 : ℹ tests 1 | ℹ pass 0 | ℹ fail 1
RUN 3 : ℹ tests 1 | ℹ pass 0 | ℹ fail 1
   AssertionError [ERR_ASSERTION]: a new page restores current, browsing and names
```

3 跑 3 红，说明它是**必现缺陷**而不是抖动。修复后（tip `5a2b744`）同一个场景：

```
RUN 1 : ℹ tests 1 | ℹ pass 1 | ℹ fail 0 | ℹ duration_ms 49116.0
RUN 2 : ℹ tests 1 | ℹ pass 1 | ℹ fail 0 | ℹ duration_ms 49147.9
RUN 3 : ℹ tests 1 | ℹ pass 1 | ℹ fail 0 | ℹ duration_ms 49016.2
```

3 跑 3 绿。修复前后的命令：

```
$env:MOEKOE_TEST_ELECTRON='C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'
node --test --test-name-pattern='the stored lists survive the worker being left idle' test/mv3-session.test.mjs
```

（跑前都把 `test/mv3-electron.cjs` 覆盖到复制运行时的 `resources\app\index.cjs` 并核对 SHA-256。修复前那一组用的是 `ab4d508` 的入口副本，修复后用 `5a2b744` 的；副本与仓库不一致时该场景会在 `test/mv3-session.test.mjs:91` 报 `Refresh the isolated test entry before running`，那一类红一律作废、不算证据。）

### 3.6 只读性回归测试（`5a2b744`）

`prototypes/version-adapter/test/isolated-lists.test.mjs` 末尾新增一条用例 `observing the host queue never writes a record, however often it happens`（41 行，纯追加，未改动任何既有用例）：

- **怎么造「两次观测之间宿主换曲」**：用 `workerStore({ seed })` 起真 Worker，种子里列表 1 有 `A`、`B`、`D` 三首且记录是 `A`；`hostStub` 的当前曲先是 `A`。`await lists.open()` 之后记下 `store.doc()` 的深拷贝与 `store.writes.length`，然后 `host.setCurrent({hash:'D'})` → `await lists.queueOffer()` → `host.setCurrent({hash:'B'})` → `await lists.queueOffer()` → 再 `await lists.queueOffer()`。队列条目一首没变（只是当前曲在换），所以 `offer` 应当一直是 `null`。
- **断言了什么**：
  - `first.offer === null`、`second.offer === null`——换曲不是整份替换，不该弹选取器；
  - `store.doc().accounts['900000001'].records.map(record => record.id ?? null)` 深等 `['A', null, null, null, null]`——记录一格都不许动；
  - `store.writes.length === writesBefore`——观测不该产生任何存储写入；
  - `store.doc()` 深等观测前的深拷贝——五个列表、记录、游标逐字节相同；
  - `host.plays.length === 0`、`host.pauses.length === 0`——观测也不许碰播放或暂停宿主。

- **红 → 绿原文**。修复前（`queueOffer()` 还走 `sync()`）：

```
✖ observing the host queue never writes a record, however often it happens (4.2ms)
  AssertionError [ERR_ASSERTION]: 观测不是写操作：宿主换了曲，记录一格都不许动
  + actual - expected
    actual: [ { source: 'online', id: 'B', hash: 'B', name: 'B' }, null, null, null, null ]
    expected: [ 'A', null, null, null, null ]
```

`actual` 是最后一次观测时宿主正播的 `B`——两次观测之间记录被写了两次（`D` 再 `B`）。修复后：

```
ℹ tests 33 | ℹ pass 33 | ℹ fail 0
```

该文件其余 32 条用例全程未改，条数从 32 变 33 只因为这一条。

## 4. 生成物与打包

`git hash-object`（`core.autocrlf=true`，所以一律用 `git hash-object` 与 `HEAD:` 比对，不用磁盘 SHA-256）：

| 文件 | worktree | `HEAD:` |
| --- | --- | --- |
| `mv3-writable/lists-bundle.js` | `141270d356cae953a00f984ba3b9460e095e0c66` | 同值 |
| `mv3-writable/worker.js` | `0a8f89c02d643b2ae5b20f73828c045695a4dc01` | 同值 |
| `mv3-writable/capability-main.js` | `3a94db0b1c217c82393fc59ea50256c07e061c4f` | 同值 |
| `mv3-writable/isolated.js` | `9639edbcd2bd1377d04bb40e686bb7d4262a834c` | 同值 |
| `mv3-writable/panel.css` | `dbc51102960e11badc156e5eed67ae515f4df22a` | 同值 |

（`capability-main.js` 与 `worker.js` 本票没改；`lists-bundle.js` 因为改了 `adapter.mjs` 与 `isolated-lists.mjs` 而重建，`worker.js` 重建后内容不变。退回项修复只动了 `isolated-lists.mjs`，所以只有 `lists-bundle.js` 跟着变：`141270d3…` → `62ec81cf…`，`isolated.js` 与 `panel.css` 不变。）

**重打包**：运行时文件清单没变（`PACKAGE_ENTRIES` 仍是 6 项，没有新增文件），但 `lists-bundle.js` 内容变了，所以重打了包。旧包（退回项修复之前那次，56371 B / `c920f71c…`）先改名留档为 `moekoe-multi-playlist-1.0.0-before-7e2-fix.zip`，新包：

| 项 | 值 |
| --- | --- |
| 路径 | `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip` |
| 字节数 | `56582` |
| SHA-256 | `fbc83ddf5a070787c0f457c6125d39160b6fc7d60e29157cf753d2e4b6a73ffe` |
| 连打两次 | 两次 SHA-256 完全相同（`fbc83ddf…`），说明打包可复现 |
| `verifyPackage().ok` | `true`，`errors: []` |

六个条目与 `git cat-file blob HEAD:` 逐字节相同（`same=true`，右侧为包内/仓库字节数）：

| 条目 | bytes | 结果 |
| --- | --- | --- |
| `moekoe-multi-playlist/manifest.json` | 783 / 783 | 相同 |
| `moekoe-multi-playlist/panel.css` | 12037 / 12037 | 相同 |
| `moekoe-multi-playlist/worker.js` | 24129 / 24129 | 相同 |
| `moekoe-multi-playlist/lists-bundle.js` | 70837 / 70837 | 相同 |
| `moekoe-multi-playlist/isolated.js` | 31300 / 31300 | 相同 |
| `moekoe-multi-playlist/capability-main.js` | 23728 / 23728 | 相同 |

## 5. 证据分级

| 标记 | 含义 |
| --- | --- |
| 【真】 | 在用户真实客户端（`E:\酷狗音乐概念版\MoeKoe Music\`）里取得。**本文没有任何一条属于这一类**：本票不启动、不操作真实客户端。 |
| 【隔离】 | 在复制运行时（`C:\Users\USER\.codex\scratch\moekoe-copied-runtime\`）+ 真实 1.7.2 `app.asar` 的 `dist` 夹具里取得，走真实 Chromium 与真实 `loadExtension()`。 |
| 【规则】 | 纯函数或纯 Node 环境（`node --test`）里的判定与数据结构证据，没有渲染。 |
| 【源码】 | 只读解析 `app.asar` 与仓库源码得到，是代码事实，不是运行时证据。 |

按条目分级：

- 判定五态、`adoptPlan` 四出口、`adoptRecord` 的身份回退、超 500 整份拒绝、跨来源冲突需要选择、取消幂等、切账号后拒绝：**【规则】**（`list-store` / `adapter` / `isolated-lists` / `isolated-panel` 四份 Node 测试）。
- 选取器是 `position: fixed` 浮层、挂在同一个 `aside` 内、`z-index` 压过面板、`body.scrollHeight` 差 0、列五个实际名称与各自数量、`Esc` 取消后写「已取消同步」、选取器里的 keydown 不冒到 `document`（反证：`document.body` 上的同样事件必须收到 `['KeyX']`）、未选列表时确认按钮禁用：**【隔离】**（`lists-file-host` 场景，真实 Chromium + 复制运行时 + 真实 `app.asar` 的 `dist`）。换队列用的是固定 1.7.2 `dist` 里 `PlayerControl.exposed.addPlaylistToQueue` 的真实方法，不是合成钩子。
  - #17 之后这条更严了：`Esc` 是在 `document.body` 上派发、冒泡到 `document` 验的（真机按键路径），并发制替身在 `document` 冒泡阶段断言「一条都收不到」；关掉之后再派一次，替身必须重新收到 `['Escape']`（证明监听已摘）。**本票里 `Esc` 的部分按修复后的真实行为重新表述，真机仍未复验**。
- 观测路径只读（观测两次、宿主在中间换了两次曲，记录/存储写入/播放调用全部不变）、`writable-lifecycle` 的 45 秒空档后刷新视图与刷新前一致：**【隔离】** + **【规则】**（前者是 `isolated-lists.test.mjs` 的 Node 用例，后者是 `test:all` 里真实 Chromium 的 `writable-lifecycle` 场景）。
- 宿主「全部播放」确实把队列整份换掉、`ACTIONS` 里没有替换入口、`note()` 要求歌曲已在列表里：**【源码】**（`app.asar` 内 `PlayerControl` / `MusicQueue` 与仓库源码）。

**本票的隔离证据证明的是结构与规则，真实客户端的选取器行为未验证**：真实的「全部播放」按钮点击、真实账号数据下的呈现与竞态，需要真实客户端才能确认，留给 #11 或后续真机任务。本票不声称已完成真机验收。

全量回归（`test:all`）在修复后连跑三次，三次都是 `294 / 281 pass / 0 fail / 13 skip`、exit 0，耗时 203938 / 209173 / 202704 ms；明细见 §3.4。

## 6. 已知限制

1. `adoptRecord` 在整份覆盖后**可能返回 `null`**：原记录曲与整条列表都不在新队列里时，按「不许指向索引相同但歌不同」的规则宁可清空记录。用户下次恢复会落到第一首（`restorePlan` 的既有语义）。
2. `asked` 是**进程内 `Map`**（按账号）。页面重载或 Worker 重启后同一个 `queueKey` 会再弹一次；这是有意的取舍（不知道用户是否已经处理过），代价是同一份队列在重载后可能被问第二次。
3. `classifyQueue` 把「同一批歌换了顺序」判为 `reorder`、不弹。如果宿主在一次操作里**既重排又换了歌单内容**，有可能被判成 `reorder` 而漏弹；判据就是「排序后的 key 集合是否相同」，这条写在这里以便日后核对。
4. 面板照旧**全量渲染** DOM（491 首就 491 行），歌曲区靠容器滚动，未做虚拟滚动。这是 #13 已记录的限制，本票没有改变它。
5. 选取器与宿主原生「全部播放」按钮之间没有优先级仲裁：用户在选取器开着时再点一次「全部播放」，`queueKey` 复查会拒绝旧确认（`队列已变化：拒绝同步`），但两次替换的真实竞态顺序**未在真实客户端验证**。#17 只改了这句话的呈现——会话层把该错误归成 `kind:'stale'`，面板写中文短句「宿主队列已变化，已取消本次同步；请重新选择列表」并重读五个列表数字，**拒绝逻辑本身一字未改**。
6. `observeQueue` 的基线由面板的观测推进（`isolated.js` 里 `MutationObserver` 回调与启动后首次各调一次 `queueTick()`，以及用户在面板上的任一操作）。观测路径**只读**：它只登记队列现状（`noteQueue()`），不写记录、不推 `epochs`、不落盘（见 §3.5）。因此宿主换队列若既不改 DOM 也没有后续面板操作，选取器会等到下一次观测才出现；真实客户端里宿主重画自己的列表，实际路径上是立刻触发。

本票隔离证据只证明结构与规则；真实客户端的选取器行为尚未验证，将由后续真机任务补证。

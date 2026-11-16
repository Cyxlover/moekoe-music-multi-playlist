# #21（7l）取消之后弹窗自己回来：在飞观测应答与作废标记的竞态

## 1. 票据与范围

- 票据：#21「7l 取消覆盖选取器后弹窗自己重开并卡住」，父票 #7。
- 工作树：`C:\Users\USER\.codex\worktrees\moekoe-ticket-21\MoeKoe Music plugin`；分支 `implement/ticket-21`；基线 `e980ed8`（`integration/multi-playlist` 当时的 tip）。
- 实现提交：`014d03b`（用例 1，先红）、`fd90719`（用例 2，先红）、`41af3bf`（反向用例，先红）、`ea83661`（会话层修复）、`ae8cbb3`（夹具 id 修正）、`6670560`（面板层修复）、`af2098c`（钉子用例）。
- 一句话：用户按 `Esc` 取消覆盖选取器之后，**先前发起的那次观测应答**在路上回来，会话层把同一份 offer 又挂回去，面板看到「当前没有 offer」就照开，之后 `queueTick` 因 `if (adoptOffer) return` 一路短路，弹窗再也关不掉。
- 本票**不**启动、不操作真实客户端；不 push、不建 PR、不做 `gh` 写操作。
- 本票**不动**：`adapter.mjs` 的 `adoptQueue`/`queueKey`/`classifyQueue`/`adoptPlan` 语义（尤其 `adoptQueue` 的「队列已变化：拒绝同步」保护一字未改）、`commitPlay`/`beginPlay` 与记录语义、`manifest.json` 的 `matches`/`permissions`。`kind:'stale'` 的语义也没变。

## 2. 问题现场

真机（#21 报告，人工 5 次尝试复现 2 次）：

- 用户在宿主里让队列整体换掉 → 插件弹出覆盖选取器 → 用户按 `Esc` 取消。
- 弹窗随后**自己重新打开**，并且卡住：不再响应列表选择，最长一次超过 30 秒，用户得**再按一次 `Esc`** 才关得掉。
- 现场转储：`C:\Users\USER\.codex\scratch\moekoe-7k-dumps\stuck-panel-b1.json`。

真机症状对应的可判定形状（本票用可控桩把它变成确定性的）：

1. 面板收起之后，`data-adopt.active` 又变回 `true`，`key` 仍是**已取消的那一份**；
2. 提示仍是「已取消同步」（取消确实落地了，所以它不是「没取消」）；
3. 之后的每一次观测都进不了弹窗（`queueTick` 短路），于是「卡住」。

## 3. 根因：两条链路，缺一不可

### 3.1 面板层 `prototypes/version-adapter/mv3-writable/isolated.js`

- 取消（Esc）走 `closeAdopt`（本票改动后 `:528-550`）。原实现在 `:529` 是 `if (!adoptOffer) return;`，紧接着就把 `adoptOffer = null`。
- 观测走 `queueTick`（`:583-601`），原 `:586` 是 `if (adoptOffer) return; // 已经在问用户了，不再重复问`。
- 弹窗重开走 `openAdopt`（`:519-525`），原判据只有 `const same = adoptOffer && adoptOffer.key === offer.key;`。

链路：Esc 一落 `adoptOffer` 立刻为空 → 在飞的 `queueOffer()` 应答回来时 `queueTick` 的短路条件**已经不成立** → `openAdopt(seen.offer)` 把陈旧 offer 重新挂上 → 从这一刻起每一次 `queueTick` 都命中 `if (adoptOffer) return`，**没有第二条路径能再把它关掉**（只有用户再按一次 Esc）。这就是「弹窗自己回来 + 卡住」。

### 3.2 会话层 `prototypes/version-adapter/isolated-lists.mjs`（构建进 `lists-bundle.js`）

- `queueOffer()`（`:317-324`）：`attach()` → `session.settled()` → `noteQueue()` → 返回视图。应答窗口就在 `attach()` 之后。
- `noteQueue()`（`:158-168`）：`seen.kind === 'replace' && !seen.asked` 才登记 `pendingAdopt`；`asked` 来自 adapter。
- `dismissQueue(key)`（`:349-357`）：先 `await sync()`（attach → settled → recordNative → noteQueue），**然后**才 `session.dismissQueue(key)`。
- adapter 侧：`observeQueue()`（`adapter.mjs:504-514`）用 `asked.get(owner) === key` 算 `asked`；`dismissQueue(key)`（`adapter.mjs:516-521`）才把 key 记进去。

链路：用户 Esc 之后，`asked` 要等一整轮 attach/settled 往返才落地。这段缝里在飞的观测应答按「同一份队列、还没问过」处理，既不清理也不作废 `pendingAdopt` ⇒ `view.offer` 仍带着那份 key ⇒ 面板照开。**只修面板或只修会话层都不够**：前者挡不住会话层把 offer 又发出来，后者挡不住面板自己按「当前没有 offer」重开。

## 4. 修法

两层都用**按 queueKey 的作废记账**，且都不依赖 `adoptOffer` 是否为空：

- 面板 `isolated.js:404-405`：`const voidedKeys = new Set(); const isVoided = key => typeof key === 'string' && key !== '' && voidedKeys.has(key);`
- `closeAdopt` 在清 `adoptOffer` **之前**记 key：`isolated.js:535` → `if (typeof offer.key === 'string' && offer.key !== '') voidedKeys.add(offer.key);`
- `openAdopt` 第一行就不收作废的 offer：`isolated.js:520` → `if (!offer || isVoided(offer.key)) { adoptOffer = null; paintAdopt(); return; }`
- `queueTick` 的短路只对**还活着**的待办生效：`isolated.js:597` → `if (adoptOffer && !isVoided(adoptOffer.key)) return;` —— 陈旧的 `adoptOffer` 哪怕还挂着，也绝不把观测永久短路。
- 会话层 `isolated-lists.mjs:17-18`：`const cancelledKeys = new Set(); const isCancelled = ...`；`offerView()`（`:112`）首行 `if (!pendingAdopt || isCancelled(pendingAdopt.key)) return null;`；`noteQueue()`（`:168-169`）开头清掉作废待办、登记条件加 `&& !isCancelled(seen.key)`；`dismissQueue` **入口**（`:362`）就 `cancelledKeys.add(key)`，不等 `sync()` 回来。

**为什么键必须是 `queueKey`，不能是时间窗或布尔标记：**

- 布尔（「刚取消过」）会把**真的**新替换也一起吞掉：用户取消一次之后，宿主又「播放全部」换了一份完全不同的队列，那是新事件，必须重新问（反向用例守的就是这条）。
- 时间窗（「N 毫秒内的应答都丢掉」）没有语义：它既可能放过迟到的旧应答（窗口太短），也可能吞掉用户真的等到的下一次替换（窗口太长），而且时序在真机上是不可预测的。
- `queueKey` 是 `list-store.mjs:218-221` 的 `JSON.stringify(entries.map(e => e.key))`，正好是「这一份队列」的身份：同一份 key 就是同一次替换（作废），不同 key 就是新事件（照问）。取消只作废「这一次」，语义与要求 5 完全一致。

**作废记账的清理点**：只在 `attach()` 的换账号分支里（`isolated-lists.mjs:76`，位于 `:65` `if (snapshot.accountId !== accountId)` 之内）。上一个账号的作废 key 不该压着新账号不问；而同一次登录里的普通 attach/观测**不会**碰它。这条位置由钉子用例 `af2098c` 钉死。

**没有改**：`adoptQueue` 的 `key` 复查（`adapter.mjs:532-547`「队列已变化：拒绝同步」）、`kind:'stale'` 的归类与文案、`command()` 的串行语义。

## 5. 三条用例：红 → 绿

三条都用**能控制应答时机的桩**造竞态，不靠真机碰运气：

- 面板夹具：`holdSnapshots(true)` 把能力层 `snapshot` 应答扣在手里，`releaseSnapshots(order)` 决定「取消自己的那次往返」与「取消之后又发起的观测」谁先落地（默认 `newest-first`）。
- 会话夹具：把 `host.capability` 包一层，`hold = true` 时把 snapshot 应答挂起，`settle()` 由测试逐个放行。

### 5.1 用例 1（`014d03b`，`test/isolated-panel.test.mjs`）

`a queue reply that lands after Esc never reopens the picker, and later ticks keep it shut`

红（修复前）：

```
AssertionError [ERR_ASSERTION]: 取消之后才回来的应答不许把选取器重新打开

true !== false
 at ... test/isolated-panel.test.mjs:949:10
```

绿（修复后）：`✔ a queue reply that lands after Esc never reopens the picker, and later ticks keep it shut`。断言 `data-adopt.active === false`、弹窗不存在、提示仍是「已取消同步」、存储零写入，再推一个 tick 仍不重开。

### 5.2 用例 2（`fd90719`，`test/isolated-lists.test.mjs`）

`a queue reply that lands after dismissQueue with the same key does not hang the picker back up`

红（修复前）：

```
AssertionError [ERR_ASSERTION]: 取消之后才落地的同一份 offer 不许重新挂回来
+ { conflict: null, count: 2, key: '["online:X","online:Y"]', lease: { generation: 1, id: '900000001' }, tooMany: null }
- null
 at ... test/isolated-lists.test.mjs:705:10
```

绿（修复后）：`✔ a queue reply that lands after dismissQueue with the same key does not hang the picker back up`。同 key 迟到的 `noteQueue` 不再重新登记 `pendingAdopt`，`queueOffer()` 也不再返回同一份 offer。

### 5.3 反向用例（`41af3bf`，`test/isolated-panel.test.mjs`）

`after a cancel, a genuinely different queue still opens a usable picker`

红（修复前）：

```
AssertionError [ERR_ASSERTION]: 数字要是新队列的 3 首，不是取消掉的那份的 2 首
2 !== 3
 at ... test/isolated-panel.test.mjs:980:10
```

绿（修复后）：`✔ after a cancel, a genuinely different queue still opens a usable picker`。取消之后宿主真的换成另一份（不同 `queueKey`）时，选取器**应当**再次弹出，且是活的：数字是新的 3 首，选列表确认后新队列真的写进存储。

## 6. 钉子用例（`af2098c`）

`在同一次登录里反复观测不会抹掉「已取消」的记账，只有换账号才重新问`

钉的是 `cancelledKeys.clear()` 的**位置**：它必须待在 `attach()` 的换账号分支里（`isolated-lists.mjs:65-78`）。取消 → 再推两次 `queueOffer`（同账号）→ 迟到的同一份 offer 仍不得挂回来，整条路径零写入；换账号后新队列照常问。谁把这个 clear 挪到每次 attach 都会跑的地方，这条就红。

## 7. 一个坑：夹具的请求 id 会撞号（`ae8cbb3` 单独提交的理由）

反向用例一度卡在「确认没有生效、`data-view` 一直没有值」。追下去发现不是产品行为：

- 夹具原本用 `crypto: { randomUUID: () => String(requests.length + 1) }` 生成请求 id。
- `holdSnapshots` 把被扣住的请求从 `requests` 里取出来之后，`requests.length` 归零，于是**第二条在途请求拿到同一个 id**；面板按 id 记 `pending`（`isolated.js:135` `const pending = new Map()`、`:145` `pending.set(id, ...)`、`:171` `pending.delete(m.id)`），后一条覆盖前一条，先到的那条**永远等不到回应** ⇒ `command()` 的串行队列真的挂住。
- 真机 `crypto.randomUUID()` 本来就唯一，所以这只可能是夹具问题；改成自增序号即可。

这件事单独成一个提交，就是为了让以后读 diff 的人一眼看出**它是夹具修正，不是产品改动**（产品那条在 `6670560`）。

## 8. 测试结果

- 三个核心测试文件：`node --test test/isolated-panel.test.mjs test/isolated-lists.test.mjs test/adapter.test.mjs` = **102 tests / 102 pass / 0 fail**。
- 全份（前台，`MOEKOE_TEST_ELECTRON` 指向运行时副本；跑前已把 `test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs` 并核 SHA-256 相等：`C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`）：

```
ℹ tests 309
ℹ pass 296
ℹ fail 0
ℹ cancelled 0
ℹ skipped 13
```

基线 305 / 292 / 0 / 13，本票新增 3 条用例 + 1 条钉子 + 1 条会话层用例，全部计入 296 → 数目自洽。

## 9. 生成物 = 源码

改的是 `isolated-lists.mjs`，所以重跑了 `node mv3-writable/build-isolated.mjs`。判定用 `git hash-object`（工作树是 CRLF，磁盘 SHA-256 会骗人）：

- 工作树 `mv3-writable/lists-bundle.js` blob：`d0c8808e8b6fb73f83263c6e133d1d7b4919f491`
- `HEAD:prototypes/version-adapter/mv3-writable/lists-bundle.js` blob：`d0c8808e8b6fb73f83263c6e133d1d7b4919f491` → **一致**
- 工作树 `mv3-writable/isolated.js` blob：`8ecbeb8b7467e2811a681d199d3348c53637d6a5`

`worker-bridge.txt` 未改，`worker.js` 无需重跑 `build-worker.mjs`。

## 10. 重新打包

旧包先改名留档（`C:\Users\USER\.codex\scratch\moekoe-package.old-20261116-230601`），再 `node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package` 连跑两次：

- 两次 ZIP SHA-256 相同：`52AB6176AD061E05624AF1B9C95ED41AAD897A439EE57593D094742B140B4D38`（62103 字节）→ 可复现。
- `node verify-package.mjs <zip>` → `"ok": true`，`"errors": []`。
- 六个条目与 `git cat-file blob HEAD:<path>` 逐字节比（`git hash-object --no-filters` 全部等于 HEAD blob id，且字节数相同）：

| 条目 | 字节 | SHA-256 |
| --- | --- | --- |
| `moekoe-multi-playlist/manifest.json` | 783 | `fb53bdd25529e644a4e5df18d5cd9f25f466b28b0144a521ca9dc26e63bc1766` |
| `moekoe-multi-playlist/panel.css` | 12037 | `1e9ae40661565165760b518c5b4a1279cad364de29a00a8cb2db85acb9bea4db` |
| `moekoe-multi-playlist/worker.js` | 24129 | `43bd86b0e6695607000c3553510d2eccf504649851b68819d16e85db53517eaa` |
| `moekoe-multi-playlist/lists-bundle.js` | 72476 | `0f1b30b91633b77f86b12156a53deac0dd0e79c591b822ebdb9472f352c6d3df` |
| `moekoe-multi-playlist/isolated.js` | 41068 | `300cc189d1582b9c2c43f04ea1a063b16f6265367f392113c700427940cbeea4` |
| `moekoe-multi-playlist/capability-main.js` | 25888 | `2341950121a980d334c08930930f45f9228549172346ef9d21159a9358041577` |

## 11. 分级与未完成项

【隔离】面板层与会话层的作废记账、`queueTick` 短路条件、`openAdopt` 拒收作废 key，全部由隔离用例（假 DOM + 真 Worker + 假 MAIN 能力层、可控应答时机）确认。

【源码】两条链路（`isolated.js` 与 `isolated-lists.mjs`/`adapter.mjs`）的行号来自本票实际读到的文件，不是推测；`adoptQueue` 的 key 复查保护与 `kind:'stale'` 归类均未改动（diff 可核）。

未做 / 明确留给后续：

- **真机未复验**：本票只做隔离验证，真实客户端上的「5 次里 2 次」需要在合并后用同一手法再跑一轮，由 **#20** 补。
- 未 push、未开 PR、未做任何 `gh` 写操作。
- 不启动、不操作真实客户端。

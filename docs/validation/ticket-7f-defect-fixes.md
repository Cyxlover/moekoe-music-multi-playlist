# #15（7f）两条高优先缺陷的修复证据

## 1. 票据与范围

- 票据：#15「7f 修复真实客户端验收发现的两条高优先缺陷」，父票 #7。
- 工作树：`C:\Users\USER\.codex\worktrees\moekoe-ticket-15\MoeKoe Music plugin`；分支 `implement/ticket-15`；基线 `b43b49a984ccd64c2107b86e008c5861a20419f3`（集成分支 `integration/multi-playlist` 当时的 tip，含 #14）。
- 本票只修两条：

| # | 缺陷 | 现场 |
| --- | --- | --- |
| 1 | 断网时把失败报成 `play` 成功，并写脏 `records[current]` | #11 §9.2 |
| 2 | 两处 `LIMITS.hash` 不一致（`capability-bridge.txt` 64 / `list-store.mjs` 128） | #11 §10.8 |

另外三条（v1 从不调 `requestPermission`、`localHandleRecord` 键格式混杂、`data-view` 快照滞后一拍）按用户裁决只登记、不修，见 §7。

本票**不**启动、不操作真实客户端；不碰 `E:\酷狗音乐概念版\`；不 push、不建 PR、不做 `gh` 写操作。

## 2. 缺陷现场

### 2.1 缺陷 1：断网把失败报成成功（#11 §9.2，行 482–489）

`docs/validation/ticket-7d-real-playback-and-system-entries.md` §9.2 标题即「断网失败路径【真】（发现产品缺陷，只记录不修）」。原文（行 486–489）：

> - 插件侧结果：`data-view.effect = {kind:"play", hash:"CF652DD52EF0AC8B4449CB39FF04A7DD"}` —— 插件把这次播放判为**成功**；`listCounts [491,4,0,0,0]`（条目保留，符合"失败要保留条目"）。
> - 但**记录被写脏**：`recordsAfter[0]` 从 `E5CC5B3EFAF927A85B97EDADD3266239` 变成 `CF652DD52EF0AC8B4449CB39FF04A7DD` —— 给一首根本没播起来的歌记了"当前曲"。
> - 宿主侧事实：`current_song` 仍是上一首云盘 `3E00DF5DFB494158C17EB37370C15EC6`，`player_progress = "0"`，队列 491 —— **宿主实际没有切到那首歌**。Media 域在约 5 秒内出现**几十次** `playerCreated` → `kLoad http://fs.youthandroid2.kugou.com/...flac` → `kWebMediaPlayerDestroyed` 的循环（宿主自己在上游取流失败后反复重建播放器重试）。
> - 结论：**断网时插件把失败报成 `play` 成功并写了列表记录**，违反规格 16/18「返回的 song 对象 ≠ 真正开播、不得把失败当成功」。这是**产品缺陷**……

对应 `docs/requirements/multi-playlist-issue-spec.md` 行 86 的用户故事 66（#12 矩阵第 66 条）：

> 66. 作为用户，我希望手动点歌失败时说明原因并尽量保留原播放，以便知道发生了什么。

违反的决策（同文件行 117 / 119）：

> 16. **副作用与失败**：既有三来源播放包装可能在解析成功前暂停音频，且返回歌曲对象不等于实际开播。……必须验证完整状态及失败恢复，不能只检查返回值……

> 18. **失败处理**：沿用 MoeKoe 原有播放失败与重试规则，不新增自动跳过计数或“一轮列表”上限。插件保留条目并显示可理解的失败状态；覆盖断网、鉴权、文件丢失及权限失效，不伪报开播成功。

移交记录：#11 §12 行 582 第 1 项「断网时把失败报成成功并写列表记录（§9.2，高优先）」。

一处核对更正：#15 票面写「§10.1 与 §10.8」，但 §10.1（行 499）是「为什么必须用夹具（这不是取证缺陷）」，不含断网读数；断网的现场记录在 **§9.2**。本文按 §9.2 引用。

### 2.2 缺陷 2：两处 `LIMITS.hash` 不一致（#11 §10.8，行 554–564）

改前两处上限（本票核对）：

- `prototypes/version-adapter/list-store.mjs:13`：`export const LIMITS = Object.freeze({ items: 500, name: 200, id: 128, hash: 128, account: 64 });`
- `prototypes/version-adapter/mv3-writable/capability-bridge.txt:12`：`const LIMITS = { name: 200, hash: 64, id: 128 };`

#11 §10.8 行 560 的实测（原文摘录）：

> - `prototypes/version-adapter/mv3-writable/capability-bridge.txt:12` 的 `LIMITS.hash = 64`，`:37 entry()` 要求 `text(value.hash, LIMITS.hash)`；而 `list-store.mjs:13` 的 `LIMITS.hash = 128` —— **两处 LIMITS 不一致**……真实本地 hash 是 `local_<folderId>:<相对路径>`，实测 22 首长度为 62/72/73/73/74/74/82/82/94/96/96/98/102/104/104/106/106/108/110/114/116/120，只有《丁 咔》那首是 62 ≤ 64。用 102 字符的《抽风了》点播时 `entry()` 返回 null → 面板 `hint = 播放失败：unsupported payload`、`effect = {kind:'failed', reason:null, error:'unsupported payload'}`。

也就是说：22 首里**只有 1 首**（62 字符）能过桥，其余 21 首在跨世界桥就被判 `unsupported payload`，永远到不了会话层。用户可见后果是「多数本地歌从面板点播失败，且失败原因是一句与上限无关的 `unsupported payload`」。

移交记录：#11 §12 行 583 第 2 项。

## 3. 设计决定

### 3.1 校验放在 `mv3-writable/isolated.js` 的 `perform`，不放 `isolated-lists.mjs` 的 `commitPlayEffect`

- 落点：`prototypes/version-adapter/mv3-writable/isolated.js:205`（`const perform = async effect => {`），确认逻辑在同文件 `:180`–`:200`。
- 为什么不是 `commitPlayEffect`：`test/isolated-lists.test.mjs` 有十来处直接调 `commitPlayEffect` 而**根本不发 `play`**，并断言 `host.plays.length === 0`。把「必须真开播」塞进会话层，会把这些既有用例整片打红——那不是修缺陷，是把既有契约改掉。票面明确「不许削弱任何既有断言」，因此校验必须放在只有真实播放路径才会经过的地方。
- 为什么 `perform` 合适：它是唯一同时握着「会话交出的意图条目」与「宿主回报」的一层；上游 `isolated-lists` 只负责决定提交与否，判定失败就自然不 `commit`，因此 `doc.current` / `doc.records` / `doc.lists` 一个字节都不会变，不需要在会话层再加回滚逻辑。

### 3.2 确认判据是 `capability('snapshot')` 轮询，30 次 × 170 ms ≈ 5.1 s

- 判据（`sameSong`，`isolated.js:183`）：`current.hash === item.hash`，且条目带 `source` 时 `current.source === item.source`。`snapshot` 读的是宿主自己的 `player.currentSong` 经 `describeSong` 的投影，是**可观测事实**，不是调用返回值。
- 为什么必须有最大次数：断网时宿主会进入 §9.2 记录的那种「重建播放器」循环，`snapshot` 可能永远对不上。没有上限就是无限等待，违反票面「不许无限等待」。
- 为什么是 5 s：§9.2 的实测是宿主在**约 5 秒内**反复 `playerCreated → kLoad → kWebPlayerDestroyed`。等到超过这个窗口仍未切歌，宿主自己那轮重试已经走完，继续等只是把失败拖长。170 ms × 30 ≈ 5.1 s，与宿主节奏同量级；**不新增**插件自己的跳过策略或重试计数（规格 18），只是给「确认」设一个观测上限。
- `snapshot` 返回 `ok:false` 或抛错时视为「还没确认到」，继续下一轮，不中断、不抛出、不写宿主状态。

### 3.3 上限用构建期占位符注入，不运行时 import、不两边各写 128

- `capability-bridge.txt:12` 现在是 `const LIMITS = __MOEKOE_LIMITS__;`；`build-main.mjs:6` `import { LIMITS } from '../list-store.mjs';`，`:17` 生成 `Object.freeze({ name: …, hash: …, id: … })`，`:18` 缺占位符直接 `throw`，`:19`–`:20` 替换并用正则断言注入后的形状，再写出 `capability-main.js`。
- 为什么不是运行时 `import`：`capability-bridge.txt` 会被拼进 `capability-main.js`，在 MAIN world 作为经典脚本执行，没有模块解析器；运行时 import 在这个环境里根本不可用。
- 为什么不是「两边都改 128 + 一致性断言」：那仍然是两份事实，只靠测试提醒。§10.8 这次漂移正是这么发生的（一处改 128、另一处留 64，测试当时没钉住）。构建期注入让 64 这个值在源文件里**不存在**，漂移无从发生。

### 3.4 错误文本带字段名与实际上限

桥里新增 `unsupported(payload)`：按 `['hash','name','id']` 找超限字段，返回 `unsupported payload: <字段> <实际长度> 字符超过上限 <上限>`；找不到具体字段时回落为原来的 `unsupported payload`。面板原样显示这行文本（规格 18 要求「显示可理解的失败状态」）。用户看到的不再是一句没有信息量的 `unsupported payload`，而是「hash 129 字符超过上限 128」。

## 4. 验证

### 4.1 缺陷 1：红 → 绿

测试：`test/isolated-panel.test.mjs`，用例
`a play the host accepted but never started is reported as a failure, not a success`（提交 `951f278` 引入）。
夹具选项 `playAcceptedOnly`：宿主 `play` 返回 `{ ok: true, playing: true }` 但**不更新当前曲**，模拟「请求收下了、没真开播」。

修复前红（`isolated-panel.test.mjs:484`）：

```
✖ a play the host accepted but never started is reported as a failure, not a success (4.6299ms)
  AssertionError [ERR_ASSERTION]: 宿主没真的开播就不许报成功

  'play' !== 'failed'

      at TestContext.<anonymous> (...prototypes/version-adapter/test/isolated-panel.test.mjs:484:10) {
    actual: 'play',
    expected: 'failed',
    operator: 'strictEqual',
  }

ℹ tests 32
ℹ pass 31
ℹ fail 1
```

修复后（提交 `be87805`）：该文件 **32 tests / 32 pass / 0 fail**；`isolated-lists.test.mjs` **33/33**、`adapter.test.mjs` **29/29** 全绿。

用例断言的内容：`plays.length === 1`（确实发了一次）、`effect.kind === 'failed'`、`effect.reason === 'not-started'`、面板显示「播放失败：…」、`items`/`records`/整个存档 JSON 逐字节不变、`doc().current` 与 `painted.current` 不变、`pauses` 为空、`playing` 仍为 `true`。

### 4.2 缺陷 2：红 → 绿

测试：`test/capability-limits.test.mjs`（新增，已加入 `package.json` 的 `test` 与 `test:all`），三条用例把**真实生成物** `mv3-writable/capability-main.js` 装进 `node:vm`，只替换浏览器 API（`crypto.subtle.digest`、`XMLHttpRequest`、定时器），宿主是假 Vue 树。

修复前红（生成物里 `hash: 64`）：

```
✖ a 65-128 character hash passes the bridge and reaches the host play entry
  AssertionError [ERR_ASSERTION]: unsupported payload
  false !== true                      actual: false, expected: true

✖ a hash one character over the limit is refused and the message names the real limit
  AssertionError [ERR_ASSERTION]: 报错没写出实际上限：unsupported payload
  actual: 'unsupported payload', expected: /128/

✖ the hash limit has one source: list-store.mjs, injected into the generated bridge
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
  + actual - expected
    {
  +   hash: 64,
  -   hash: 128,
      id: 128,

ℹ tests 3 / ℹ pass 0 / ℹ fail 3
```

修复后（提交 `043ed50`）：**3 tests / 3 pass / 0 fail**。三条分别钉住：

1. 66 字符的真实本地 hash（`local_1732345678901-ab12cd34ef56:《丁 咔》/专辑/1-《丁 咔》-1080P 高清-AVC.aac`）与 128 字符的 online hash 都能过桥，`played.ok === true`，宿主 `play` 收到 `{source:'local', hash:…}`，`played.current.hash/source` 与目标一致；
2. 129 字符被拒，`ok:false`，`error` 匹配 `/128/`，宿主 `plays` 为空；
3. 生成物里的 `LIMITS` 与 `list-store.mjs` 导出的三项 `deepEqual`；模板必须含 `__MOEKOE_LIMITS__`，且模板里不许再出现 `/hash: \d+/`。

### 4.3 变异验证（两条都必须红）

**变异 A：把桥的 hash 上限改回 64。** 在 `build-main.mjs` 的注入表达式里临时写 `hash: 64`，重建生成物 → 生成物为 `const LIMITS = Object.freeze({ name: 200, hash: 64, id: 128 });`。

```
✖ a 65-128 character hash passes the bridge and reaches the host play entry
  AssertionError [ERR_ASSERTION]: unsupported payload: hash 66 字符超过上限 64

✖ a hash one character over the limit is refused and the message names the real limit
  AssertionError [ERR_ASSERTION]: 报错没写出实际上限：unsupported payload: hash 129 字符超过上限 64

✖ the hash limit has one source: list-store.mjs, injected into the generated bridge
  LIMITS mismatch

ℹ tests 3 / ℹ pass 0 / ℹ fail 3
```

还原：从仓库外备份拷回 `build-main.mjs`（SHA-256 `aa06d631467d2c8192458768cd2c29cd3def7e438b5948120bbac2b9d30bd15a`，与备份相同），重建后 `git hash-object capability-main.js` = `2d963b3780e7c3e23822164d92c1095411a44db0`，与 `HEAD:` 同值，3/3 回绿。

**变异 B：把「必须真开播」改回「请求发出即成功」。** 在 `mv3-writable/isolated.js` 的 `perform` 里短路掉 `confirmStarted`（`play` 返回 `ok:true` 就直接 `return { kind: 'play', hash: item.hash };`）。

```
✖ a play the host accepted but never started is reported as a failure, not a success (7.1745ms)
  AssertionError [ERR_ASSERTION]: 宿主没真的开播就不许报成功
  actual: 'play', expected: 'failed'

ℹ tests 32 / ℹ pass 31 / ℹ fail 1
```

同一变异下 `test/isolated-lists.test.mjs` + `test/adapter.test.mjs` = **62 tests / 62 pass / 0 fail**：这个缺陷只在面板/播放路径上被钉住，会话层契约不受影响（这正是 3.1 选择的落点所在的层）。

还原：`git checkout -- prototypes/version-adapter/mv3-writable/isolated.js` 后 `git hash-object` = `HEAD:` = `418dd20a39f5bb03f60788d5e2949295759be9e7`，`git status --porcelain` 为空。

### 4.4 `npm test`

```
ℹ tests 235
ℹ pass 235
ℹ fail 0
ℹ skipped 0
ℹ duration_ms 1354.714
EXIT=0
```

（`test` 清单 13 → 14 个文件，新增 `test/capability-limits.test.mjs`；`test:mv3` 未动。）

### 4.5 `test:all`

跑前：`test/mv3-electron.cjs` 与 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs` 的 SHA-256 均为 `043797f2ff133ac135076ab7b6a8fef38403d39d8287725f87813e4eabf1f4a2`（131186 B）；`MoeKoe Music` / `electron` 进程数 **0**；`MOEKOE_TEST_ELECTRON` 指向 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe`。

```
ℹ tests 298
ℹ pass 285
ℹ fail 0
ℹ skipped 13
ℹ duration_ms 172176.4169
EXIT=0
```

跑后进程数仍为 **0**。

相对 #14 合入时的 294 / 281 / 13，多出 **4 项**：`test/capability-limits.test.mjs` 3 条 + `isolated-panel.test.mjs` 新用例 1 条；通过数相应 281 → 285。`test:all` 清单 15 → 16 个文件。

### 4.6 生成物 blob（`git hash-object`，不是磁盘 SHA-256）

| 文件 | 修复前（`b43b49a`） | 修复后（`HEAD`） |
| --- | --- | --- |
| `manifest.json` | — | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` |
| `panel.css` | — | `dbc51102960e11badc156e5eed67ae515f4df22a` |
| `worker.js` | — | `0a8f89c02d643b2ae5b20f73828c045695a4dc01` |
| `lists-bundle.js` | — | `62ec81cf963575889dfbd6c94703395693aa2366`（本票未动） |
| `isolated.js` | `9639edbcd2bd1377d04bb40e686bb7d4262a834c` | `418dd20a39f5bb03f60788d5e2949295759be9e7` |
| `capability-main.js` | `3a94db0b1c217c82393fc59ea50256c07e061c4f` | `2d963b3780e7c3e23822164d92c1095411a44db0` |

`node mv3-writable/build-main.mjs` 连跑两次，`git hash-object` 均为 `2d963b3780e7c3e23822164d92c1095411a44db0`，等于 `git rev-parse HEAD:prototypes/version-adapter/mv3-writable/capability-main.js`。生成物第 197 行为 `const LIMITS = Object.freeze({ name: 200, hash: 128, id: 128 });`，无 `__MOEKOE_LIMITS__` 残留。

### 4.7 打包对照

旧包已改名留档为 `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0-before-7f-fix.zip`（未删除）。

| | 旧包（#14） | 新包（本票） |
| --- | --- | --- |
| 字节 | 56582 | **57991** |
| SHA-256 | `fbc83ddf5a070787c0f457c6125d39160b6fc7d60e29157cf753d2e4b6a73ffe` | `84734828eef79f8dc55bccc452c1234a5cf2bd92d27afbf0a213c912f5ec7547` |
| `manifest.json` | 783 | 783 |
| `panel.css` | 12037 | 12037 |
| `worker.js` | 24129 | 24129 |
| `lists-bundle.js` | 70837 | 70837 |
| `isolated.js` | 31300 | **33428** |
| `capability-main.js` | 23728 | **24895** |

- 两次构建（`r7f-a`、`r7f-b` 两个目录）字节数与 SHA-256 **完全相同**：57991 B / `84734828…`。
- `node verify-package.mjs <zip>`：`ok: true`，`errors: []`。
- 六个条目逐个与 `git cat-file blob HEAD:prototypes/version-adapter/mv3-writable/<name>` 逐字节比较：**全部 `equal=True`**（`manifest.json` 783、`panel.css` 12037、`worker.js` 24129、`lists-bundle.js` 70837、`isolated.js` 33428、`capability-main.js` 24895）。

## 5. 证据分级

| 结论 | 级别 |
| --- | --- |
| 宿主 `play` 返回 `ok:true` 但当前曲未变时，面板报 `failed` 且存档逐字节不变 | 【隔离】 |
| 90 次快照轮询（30 × 170 ms ≈ 5.1 s）耗尽后放弃提交 | 【隔离】 |
| 129 字符 hash 被拒且报错含「128」 | 【隔离】 |
| 生成物 `LIMITS.hash` 与 `list-store.mjs` 同值、模板无写死数字 | 【隔离】+【源码】 |
| 桥的 `LIMITS` 只由 `build-main.mjs` 注入 | 【源码】 |
| `perform` 是唯一同时持有意图条目与宿主回报的层 | 【源码】 |
| 断网时宿主在约 5 s 内反复重建播放器（5 s 窗口的依据） | 【真】（#11 §9.2，不是本票新测） |
| 真实本地 hash 长度 62–120、>64 过不了桥（缺陷 2 的依据） | 【真】（#11 §10.8，不是本票新测） |

**本票没有新的【真】结论。** 本票新产生的全部证据都是【隔离】（`node:vm` 里跑真实生成物 / 假宿主）或【源码】（读构建脚本与适配器）。#11 的【真】只作为缺陷现场输入，不被本票升格复用。

## 6. 未验证边界

**隔离证据证明规则与结构；真实断网与真实本地点播的复验由后续真机任务做，本票不声称已完成真机验收。**

尚未验证、必须在后续真机任务中复验的：

1. **真实断网**：在真实客户端断网后从面板点在线歌，`effect.kind` 应为 `failed` 且 `records`/`current` 不变；宿主那轮约 5 s 的重建循环是否与本票 5.1 s 的确认窗口匹配，只有真机能证明。
2. **真实本地点播**：缺陷 2 的用户可见后果是「多数本地歌能从面板点播」。本票只证明 66/128 字符的 hash 能过桥到达宿主 `play` 入口；真实客户端里点《抽风了》（102 字符）能否真正开播，仍受 §7 第 1 条（`requestPermission` 从不调用）限制，本票**不声称**已通过。
3. **真实包安装**：57991 B 的新包未安装到真实客户端，安装后注入、面板渲染与播放行为未验证。
4. **失败后的播放器状态**：见 §7 第 4 条——本票未实现显式恢复。

## 7. 已知限制与移交

1. **v1 从不调用 `requestPermission`**（#11 §10.8 行 562）：`adapter.mjs` 的 `permissionOf` 只调 `handle.queryPermission`，全仓 `requestPermission` 出现 0 次；23 条 `localSong:` 句柄权限全是 `prompt`，`localPlayGuard` 永远不放行。**按用户裁决只登记不修**；后果是即便 hash 过了桥，多数本地歌仍可能停在 `no-record`。这是后续真机任务的首要门槛。
2. **`localHandleRecord` 键格式混杂**（#11 §10.8 行 561）：22/26 个 key 是旧格式 `localSong:<文件名>_<字节数>_<时间戳>`，只有 1 个是 `<full hash>`。**只登记不修**。
3. **`data-view` 快照滞后一拍**（#11 §4.4/§5.8）：`playing`/`currentSong` 要等下一次面板操作才刷新，不能当失败判据。本票的判定读的是能力层 `snapshot`（宿主实时状态），不依赖 `data-view`；但面板显示仍可能滞后一拍。**只登记不修**。
4. **失败后的播放器状态：本票未实现显式恢复动作。** 隔离夹具里「`play` 返回 `ok:true` 但不换曲」的情形下，宿主 `playing` 仍为 `true`、`pauses` 为空（新用例断言 `pauses.length === 0`），因此没有「已被暂停」的中间态需要恢复；本票的判定路径也只读 `snapshot`、不写宿主状态。真实断网时宿主是否先暂停音频、失败后播放器是否停在半死状态，隔离夹具无法证明——**移交后续真机任务核对**，届时应按规格 16「失败恢复」补上恢复动作与断言。
5. **真机复验要一次性覆盖**：#14 的原生队列覆盖选择器、本票缺陷 1（断网报失败）、本票缺陷 2（本地 hash 过桥）应在**同一轮**真机任务里验证完，避免反复替换宿主真实队列（每次替换都要备份与逐位还原，成本高且有风险）。
6. **宿主自身行为不归本票**：断网时宿主的 `playerCreated → kLoad → kWebPlayerDestroyed` 重建重试循环属宿主实现，插件未介入（#11 §12 第 9 项）。

## 8. 提交

| 提交 | 内容 |
| --- | --- |
| `951f278` | `test(7f): 钉住宿主未真正开播时必须报失败`（新增红测试 + 夹具 `playAcceptedOnly` 选项） |
| `be87805` | `fix(7f): 宿主没真的开播就不提交播放，靠快照轮询确认身份`（`isolated.js` `perform` + 确认轮询；夹具假时钟） |
| `043ed50` | `fix(7f): 载荷上限只从 list-store 注入，桥不再另写一份 hash 上限`（`build-main.mjs` 注入、桥占位符与 `unsupported()`、生成物、`capability-limits` 测试、`package.json` 清单） |
| 本文档 | 单独一笔提交 |

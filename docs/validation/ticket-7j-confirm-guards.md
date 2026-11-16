# #19（7j）给 7i 的三条防御分支补测试

## 1. 票据与范围

- 票据：#19「7j 给 7i 的三条防御分支补测试（读不到位置、跨度不足、回退重取）」，父票 #7；前置 #18（7i，见[播放确认证据](ticket-7i-play-confirmation.md)）。
- 工作树：`C:\Users\USER\.codex\worktrees\moekoe-ticket-19\MoeKoe Music plugin`；分支 `implement/ticket-19`；基线 `336c9cc`（`integration/multi-playlist` 当时的 tip，含 #18 的合并）。
- 一句话：#18 把播放确认改成「`playing === true` **且**播放位置严格推进、跨度 ≥600ms」，其中三处「宁可判失败」的分支没有任何测试钉住；本票只加测试，把这三处变成一改就红。
- 本票**不改产品代码**。`git diff --stat 336c9cc..HEAD` 只有两个文件：

  ```text
   prototypes/version-adapter/package.json            |   4 +-
   .../test/play-confirm-guards.test.mjs              | 258 +++++++++++++++++++++
   2 files changed, 260 insertions(+), 2 deletions(-)
  ```

  `mv3-writable/isolated.js`、`adapter.mjs`、`capability-bridge.txt`、`lists-bundle.js` 一字未动，生成物无需重建；`test/isolated-panel.test.mjs` 也一字未动（#17 正在改它）。
- 本票**不**启动真实客户端、不操作真实账号/队列；不 push、不建 PR、不做 `gh` 写操作。

## 2. 结论分级（全文通用）

| 标记 | 含义 |
| --- | --- |
| 【隔离层·纯 Node】 | `node --test` 里用 `vm.runInNewContext` 跑**真实的** `mv3-writable/isolated.js`，存储是**真 Worker**（`mv3-writable/worker.js`），只有 MAIN 侧能力层是桩。不使用真实 Chromium，也不读真实客户端数据。 |
| 【隔离】 | 在复制运行时（`C:\Users\USER\.codex\scratch\moekoe-copied-runtime\`）里走真实 Electron 与真实 `loadExtension()`。 |
| 【源码确认】 | 只读源码/字节偏移核对，未运行。 |

本票的三条新用例属【隔离层·纯 Node】；同一次 `test:all` 里的 `mv3-session` 与 `prepare-runtime` 走复制运行时，属【隔离】。

## 3. 三条用例与断言要点

文件：`prototypes/version-adapter/test/play-confirm-guards.test.mjs`。三条用例共用同一现场：列表 2 里有 B，记录里 B 已在放、当前列表是列表 1，宿主正在放 A；点一下列表 2 里的 B。能力层桩在**播放调用被接受之后**才让 `position` 按测试给的序列取值（用完后一直返回最后一个值＝位置停住），`'missing'` 表示该次快照**根本不带** `position` 字段、`null` 表示字段在但读不出来；播放前的快照一律报 0。

| 用例名 | `positions` 序列 | 钉住 `isolated.js` 的哪一处 | 断言要点 |
| --- | --- | --- | --- |
| `a playback position that cannot be read never counts as started playback` | `['missing', null, 'missing', 3]` | `at = typeof snapshot.position === 'number' && isFinite(...) ? snapshot.position : null` 及其后的 `if (at === null) { base = null; continue; }` | `effect.kind === 'failed'`、`reason === 'not-started'`、`error` 匹配 `/播放位置/`、面板显示「播放失败：…」；整份存档 / 条目 / 记录 / 当前列表 / 界面 `current` / 宿主队列逐字节不变，`pauses` 为空，`playing` 仍为 true |
| `a position that only creeps forward under the 600ms span is not started playback` | `[1, 1.2, 1.4, 1]` | `PLAY_CONFIRM_SPAN_MS = 600` 与 `waited - base.waited >= PLAY_CONFIRM_SPAN_MS` | 确认窗口的采样次数 ≥ 4（600ms ÷ 200ms，即**不许在第 4 次采样之前放行**）；随后同样要求 `failed` + 零写入 |
| `a position that falls back must re-base the span instead of borrowing the old baseline` | `[5, 2, 2, 5.4, 2]` | `if (base === null \|\| at < base.at) { base = { at, waited }; continue; }` 里的 `at < base.at` | 以回退后的 2.0 为新基准，那次 5.4 只在新基准之上待了一拍（跨度不足），必须 `failed` 且零写入 |

用例 1 的形状值得记一笔：**不能只写成「全都读不到」**。若把 `null` 当成 0（变异 M1），全 `null` 的场景会先得到 `base = {0, 0}`、之后一路 0，位置依旧不推进、照样判失败，用例不会红，等于钉不住。必须让「读不到」与「读得到但一动不动」交替出现，M1 才会拿 0 当基准、把后面那个不动的读数当成一次「推进」而误判成功。

## 4. 三个变异：改动点与红原文

变异只在仓库外的副本 `C:\Users\USER\.codex\scratch\t19v\repo\`（`prototypes/version-adapter` 两层结构完整，`build-*.mjs` 的相对路径才能解析）里做，每个变异只跑新文件，跑完即还原。**变异从未进入本仓库的任何提交。**

### 4.1 M1：读不到位置当 0

```diff
-      const at = typeof snapshot.position === 'number' && Number.isFinite(snapshot.position) ? snapshot.position : null;
+      const at = typeof snapshot.position === 'number' && Number.isFinite(snapshot.position) ? snapshot.position : 0;
```

红的是用例 1，另两条仍绿（该次 `pass 2` / `fail 1`）：

```text
✖ a playback position that cannot be read never counts as started playback (13.0068ms)
  AssertionError [ERR_ASSERTION]: 宿主没真的出声就不许报成功
  'play' !== 'failed'
      at assertNothingWritten (file:///…/test/play-confirm-guards.test.mjs:207:10)
      at TestContext.<anonymous> (file:///…/test/play-confirm-guards.test.mjs:232:3)
```

注意原文是 `'play' !== 'failed'`——变异把「没读到位置」当成了证据，于是**直接报成功**，不只是丢掉一条错误文案。

### 4.2 M2：确认跨度归零

```diff
-  const PLAY_CONFIRM_SPAN_MS = 600;
+  const PLAY_CONFIRM_SPAN_MS = 0;
```

```text
✖ a position that only creeps forward under the 600ms span is not started playback (6.4894ms)
  AssertionError [ERR_ASSERTION]: 必须在跨过 600ms 之后才允许判成功
  false !== true
      at TestContext.<anonymous> (file:///…/test/play-confirm-guards.test.mjs:245:10)
```

要点是它**在第一次推进就放行**了（采样 2 次就结束），所以先是「采样次数 ≥ 4」这条断言红，`failed` 那条根本轮不到。

**附带红**：这个变异下用例 3 也红，原文同样是 `'play' !== 'failed'`。原因在用例 3 的构造上不可避免：要在「已回退重取基准」的现场里让 M3 露出假成功，必须出现一次**高于旧基准**的推进（5.4），而把跨度改成 0 会立刻把这次推进当成成功。换言之 M2 的附带红是用例 3 为钉住 M3 付的代价，不是用例 3 越界。

```text
✖ a position that falls back must re-base the span instead of borrowing the old baseline (5.2545ms)
  AssertionError [ERR_ASSERTION]: 宿主没真的出声就不许报成功
  'play' !== 'failed'
```

### 4.3 M3：去掉回退重取基准

```diff
-      if (base === null || at < base.at) { base = { at, waited }; continue; }
+      if (base === null) { base = { at, waited }; continue; }
```

红的是用例 3，另两条仍绿（`pass 2` / `fail 1`）：

```text
✖ a position that falls back must re-base the span instead of borrowing the old baseline (5.2477ms)
  AssertionError [ERR_ASSERTION]: 宿主没真的出声就不许报成功
  'play' !== 'failed'
      at assertNothingWritten (file:///…/test/play-confirm-guards.test.mjs:207:10)
      at TestContext.<anonymous> (file:///…/test/play-confirm-guards.test.mjs:257:3)
```

同样是**假成功**：拿回退前的 5.0 当基准后，5.4 比旧基准高、且距第一次采样已满 600ms，于是 `at > base.at && waited - base.waited >= 600` 成立，误判开播。

## 5. 为什么原来的用例钉不住

票面记录：合并代理把三处逐个改成放行，原有 34 条用例**全绿**。机制上和现有夹具的形状有关——`test/isolated-panel.test.mjs` 的两个相关夹具各自只覆盖一个角落：

- `stallPlay`（current 已改、`playing` 报 true、位置**恒为 0**）：位置是**读得到**的 0，`at === null` 分支永不进入，所以改 M1 不红；位置从不动，`at > base.at` 永不成立，所以改 M2 不红；位置从不后退，所以改 M3 不红。
- 「真的在推进」那条：位置一路向前，在第一次推进时就已经满足判据，跨度阈值放在 0 还是 600 结果相同；位置也不后退。

也就是说三条分支各自需要一个**新形状**才碰得到：读不到（并混着不动的读数）、只小步推进后停住、以及先回退再冒一下。这就是本票补的三条。

## 6. 变异没有留在仓库里

`prototypes/version-adapter/mv3-writable/isolated.js` 在三个位置取出的 blob 完全一致，说明工作树、本票 tip 与基线是同一份内容：

```text
worktree blob : 6e8cc10b5a3f7a824f7efd22bf2fe9bc44985044
HEAD blob     : 6e8cc10b5a3f7a824f7efd22bf2fe9bc44985044   (1ea8b25)
336c9cc blob  : 6e8cc10b5a3f7a824f7efd22bf2fe9bc44985044   (基线)
```

实际改动范围（`git diff --stat 336c9cc..HEAD`）只有 `package.json` 与新增的测试文件。

## 7. 全份测试

`test:all` 是全份唯一入口；跑前把 `test/mv3-electron.cjs` 覆盖到复制运行时的 `resources\app\index.cjs` 并核对 SHA-256 相等：

```text
src : 043797F2FF133AC135076AB7B6A8FEF38403D39D8287725F87813E4EABF1F4A2
dst : 043797F2FF133AC135076AB7B6A8FEF38403D39D8287725F87813E4EABF1F4A2
```

`$env:MOEKOE_TEST_ELECTRON` 指向 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe`，前台执行 `npm run test:all`：

| | tests | pass | fail | skip | duration |
| --- | --- | --- | --- | --- | --- |
| 基线 `336c9cc` | 300 | 287 | 0 | 13 | — |
| 本票 tip `1ea8b25` | **303** | **290** | **0** | **13** | 178109.59 ms |

差的正好是本票新增的三条（287 + 3 = 290）；skip 仍是 13，没有用例从跑变成不跑。

## 8. 未覆盖

- 三条用例证明的是 `confirmStarted` 的判据在**给定快照序列**下的行为；快照本身由桩给出。真实宿主在拖动进度条、换歌归零、媒体源打不开等情形下到底报什么 `position`，属于能力层与宿主的实测范围，本票不涉及。
- 真机未复验。

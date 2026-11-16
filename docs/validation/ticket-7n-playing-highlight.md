# #23（7n）点歌之后面板立刻显示正在播放：命令开始时的快照不该用来画这一轮

## 1. 票据与范围

- 票据：#23「7n 点歌之后面板立刻显示正在播放（不再需要手动刷新）」，父票 #7。
- 工作树：`C:\Users\USER\.codex\worktrees\moekoe-ticket-23\MoeKoe Music plugin`；分支 `implement/ticket-23`；基线 `a4c509d`。
- 一句话：用户在插件面板里点一首歌，歌**已经在播**（宿主底部播放条在走），面板里那一行却毫无变化；必须再点面板右下角「刷新」，那一行后面才出现「（正在播放）」与右侧的播放标记。用户原话：「这不合理，应该在我点击歌曲时就立刻显示正在播放」。
- 本票**不**启动、不操作真实客户端；不 push、不建 PR、不做 `gh` 写操作；不改 `E:\酷狗音乐概念版\`。
- 本票**不动**：`list-store.mjs`、`adapter.mjs`、`isolated-lists.mjs`、`worker-bridge.txt`、`worker.js`、`capability-bridge.txt`、`capability-main.js`、`manifest.json`、`panel.css`。实际改动只有 `mv3-writable/isolated.js` 与 `test/isolated-panel.test.mjs`（`git diff --name-only a4c509d..HEAD` 只有这两个文件）。

## 2. 根因（已核对到行）

`prototypes/version-adapter/mv3-writable/isolated.js` 的 `command()` 里，命令成功之后被渲染的那份 `view` 是：

- 基线 `isolated.js:351`：`view = { ...result, effect: await perform(result.effect) };`
- `isolated.js:361` 之后再 `paint()`（基线行号；修复后为 `isolated.js:378`）。

`result` 来自会话层 `isolated-lists.mjs` 的 `choose()`（`:221-229`），它的 `view(snapshot)` 用的是**命令开始那一刻** `sync()` 取到的快照：

- `isolated-lists.mjs:102`：`currentSong: snapshot && snapshot.current ? snapshot.current : null,`

而 `paint()` 靠 `playingIdentity()`（`isolated.js:254`，即 `identityOf(view?.currentSong)`）和 `isPlaying`（`isolated.js:291`）决定哪一行高亮、哪一行写「（正在播放）」。

于是这一轮 `paint()` 画的是**点歌之前**的 `currentSong`：即使 `perform()` 已经返回 `{ kind: 'play', hash }`（宿主真的出声了），画面仍停在旧曲上。用户再点「刷新」会重新 `sync()`，那时才拿到新的 `currentSong` —— 这就是「必须刷新才对」的全部原因。

`perform()` 的成功返回点在基线 `isolated.js:249`：`return { kind: 'play', hash: item.hash };`，它前面紧跟的就是 `confirmStarted(item)` 的判定（基线 `:245-249`），也就是 #18（7i）建立的「宿主真的出声了」证据。

## 3. 为什么不能提前乐观更新

宿主的 `currentSong` 是**乐观**写的：`addSongToQueue` 在取到音频 URL 之前就把 `currentSong.hash` 改成目标歌（源码核对见 `docs/validation/ticket-7i-play-confirmation.md`）。所以：

- 「当前曲 == 目标」+ 「`playing === true`」可以同时成立而一点声音都没有（#18 现场：半断网时宿主自己的 kLoad 失败还在重试）。
- 若在 `perform()` **之前**（或不管 `perform()` 的结果）就更新 `view.currentSong`，面板会在没出声时把那一行标成「正在播放」，并把「移除」按钮换成播放标记 —— 这正是 #18 修掉的「假开播成功」缺陷，用户会以为歌在放、其实没放。

因此更新点只有一个：`effect.kind === 'play'` 之后，也就是 `confirmStarted` 已经通过、`perform` 已经如实回报成功的那一刻。

## 4. 修法（`mv3-writable/isolated.js`，共两处）

1. `isolated.js:254-259` 新增一个只做形状归一的小函数（与会话层 `describeSong` 的形状一致）：

```js
  // 会话层给的 currentSong 就是 describeSong 的形状（source/id/hash/name，见 isolated-lists.mjs:102）。
  // 点歌成功后就地更新当前曲时保持同一形状：identityOf 认的是 source + ':' + id，
  // 所以 id 必须原样带上（不是 hash），否则高亮认不出这一行。
  const describeItem = item => item
    ? { source: item.source, id: String(item.id), hash: item.hash || '', name: item.name || '' }
    : null;
```

2. `isolated.js:357-366` 在 `perform` 之后、`commitPlayEffect` 与 `paint()` 之前就地更新当前曲：

```js
        const requested = result.effect;
        view = { ...result, effect: await perform(requested) };
        // #23（7n）：result 里的 currentSong 是命令**开始时** sync() 取到的快照，画的是点歌之前的那一首；
        // 而走到这里的 'play' 已经过了 confirmStarted（宿主真的出声了，规格 16/18）。
        // 此刻就把当前曲换成刚播的这一首，紧接着的 paint() 才能立刻把该行标成正在播放，
        // 不必等用户再点一次「刷新」。只在 'play' 之后更新：失败（宿主不收 / 没确认到出声）
        // 一律不动，高亮维持原样 —— 提前乐观更新就是 #18 修掉的「假开播」。
        if (view.effect && view.effect.kind === 'play' && requested && requested.item) {
          view = { ...view, currentSong: describeItem(requested.item) };
        }
```

边界核对：

- **只在 `kind === 'play'` 之后**：`kind: 'failed'`（宿主不收、`not-started`、桥超时）与 `kind: 'hint'`（空列表）都进不了这个分支，`currentSong` 与高亮一字不动。
- **不自己写列表状态**：`view.current` / `view.lists` 仍只由 `ui.commitPlayEffect(result.effect.token)` 的返回决定（`isolated.js:367-371`），这条路径没有碰 `current`、`lists`、`records`。
- **形状与 `isolated-lists.mjs:102` 一致**：`{ source, id, hash, name }`，且 `id` **不换成 hash** —— 身份判定是 `identityOf = item => item.source + ':' + item.id`（`isolated.js:253`）。
- **不改 `view.playing`**：它仍是这份快照报告的宿主播放状态；高亮与「（正在播放）」只看 `currentSong`。这样修法的影响面最多就是「哪一行高亮」。

## 5. 用例（每条都先红后绿）

新增 3 条，都在 `prototypes/version-adapter/test/isolated-panel.test.mjs`：

| # | 用例 | 守什么 |
| --- | --- | --- |
| 1 | `clicking a song marks that row as playing right away, without pressing refresh` | 正向：点歌成功后**没有**调用 `refresh()`，`data-view.currentSong` 就是刚点的那首、该行立刻写出「（正在播放）」与播放标记，上一首的高亮立刻撤掉 |
| 2 | `a song click the host never really starts leaves the playing highlight exactly where it was` | 反向：宿主把 `current` 乐观改成目标歌、位置一动不动（`stallPlay`）时，`currentSong` 保持原值、一行都不许被标成正在播放 |
| 3 | `the playing highlight of a cloud entry follows its id, not its hash` | 字段名：云盘条目 `id: 'kv_9'` / `hash: 'H9'`，高亮必须按 `id` 认出这一行（按 hash 认就认不出来） |

夹具沿用既有 `panel()`（真 Worker + 假 MAIN 能力层），新增用例只用了它已有的 `stallPlay` 开关，没有改夹具行为。

### 5.1 用例 1 —— 撤掉修复即红

```
$ git checkout a4c509d -- prototypes/version-adapter/mv3-writable/isolated.js
$ node --test --test-name-pattern="pressing refresh" test/isolated-panel.test.mjs
✖ clicking a song marks that row as playing right away, without pressing refresh (17.0224ms)
ℹ tests 1
ℹ pass 0
ℹ fail 1
  AssertionError [ERR_ASSERTION]: 点歌成功之后当前曲要当场变成刚点的那首
  + actual - expected
    {
  +   hash: 'A',
  +   id: 'A',
  +   name: 'A',
  -   hash: 'Z',
  -   id: 'Z',
  -   name: 'Z',
      source: 'online'
    }
```

修复后：

```
✔ clicking a song marks that row as playing right away, without pressing refresh (4.2449ms)
ℹ tests 1
ℹ pass 1
ℹ fail 0
```

### 5.2 用例 3 —— 撤掉修复即红；把 `id` 写成 `hash` 也红

撤掉修复（同上一条命令，`--test-name-pattern="cloud entry follows its id"`）：

```
✖ the playing highlight of a cloud entry follows its id, not its hash (5.2575ms)
  AssertionError [ERR_ASSERTION]: 当前曲按 describeSong 的形状给全字段，id 不许换成 hash
  + actual - expected
    {
  +   hash: 'A',
  +   id: 'A',
  +   name: 'A',
  +   source: 'online'
  -   hash: 'H9',
  -   id: 'kv_9',
  -   name: '云盘 X',
  -   source: 'cloud'
    }
```

再把修复里的 `id: String(item.id)` 临时改成 `id: String(item.hash || item.id)`（唯一的字段名错误），这一条也红，而正向用例仍绿 —— 说明它确实钉住了「id 不换 hash」：

```
✖ the playing highlight of a cloud entry follows its id, not its hash (6.7533ms)
  AssertionError [ERR_ASSERTION]: 当前曲按 describeSong 的形状给全字段，id 不许换成 hash
  + actual - expected
    {
      hash: 'H9',
  +   id: 'H9',
  -   id: 'kv_9',
      name: '云盘 X',
      source: 'cloud'
    }
（同一轮的 ✔ clicking a song marks that row as playing right away, without pressing refresh）
```

修复还原后：

```
✔ the playing highlight of a cloud entry follows its id, not its hash (7.0270ms)
✔ clicking a song marks that row as playing right away, without pressing refresh (21.3999ms)
```

### 5.3 用例 2 —— 对「修法本身」不可能红，它的红来自越界突变

反向用例守的是「别越界」：在正确修法下它本来就该绿（旧代码根本不更新 `currentSong`，所以撤掉修复它也是绿的）。它的红必须由**越界的修法**证明。为此临时把修复改成乐观更新 —— 在 `perform()` **之前**就写 `currentSong`，且失败也不撤销：

```js
        const requested = result.effect;
        view = { ...result };
        // 临时突变（只为证明反向用例能红）：在确认之前就乐观更新，且失败也不撤销。
        if (requested && requested.item) {
          view = { ...view, currentSong: describeItem(requested.item) };
        }
        view = { ...view, effect: await perform(requested) };
```

```
$ node --test --test-name-pattern="never really starts" test/isolated-panel.test.mjs
✖ a song click the host never really starts leaves the playing highlight exactly where it was (13.0491ms)
ℹ tests 1
ℹ pass 0
ℹ fail 1
  AssertionError [ERR_ASSERTION]: 播放失败时当前曲必须保持原值
  + actual - expected
    {
  +   hash: 'B',
  +   id: 'B',
  +   name: 'B',
  -   hash: 'A',
  -   id: 'A',
  -   name: 'A',
      source: 'online'
    }
```

也就是说：只要有人把更新点挪到确认之前（#18 的「假开播」形状），这条用例立刻红。突变已还原（`git checkout -- prototypes/version-adapter/mv3-writable/isolated.js`），最终提交里没有这段代码。

修复还原后：

```
✔ a song click the host never really starts leaves the playing highlight exactly where it was (6.2168ms)
```

### 5.4 既有行为没回退

- `test/isolated-panel.test.mjs` 全份 42/42 绿（原 39 条 + 新增 3 条）。
- `test/isolated-lists.test.mjs` 35/35 绿，其中「clicking a song hands back the song to start and only makes its list current once the host really started it」（`:114-141`）仍然通过：`chosen.current` 先为旧值、`commitPlayEffect` 之后才变新值 —— 会话层一字未改。

## 6. 提交清单

| 提交 | 内容 |
| --- | --- |
| `8d496c0` | 新增点歌后立刻显示正在播放的用例（先红） |
| `f72c9a5` | 点歌成功后就地更新当前曲，面板立刻显示正在播放 |
| `cae6ac5` | 补一条按 id 而不是 hash 认高亮的用例 |
| （本文档） | 证据文档 |

## 7. 门禁

`npm run test:all`（唯一全份入口）前台跑，`timeoutMs` 600000，跑前把本工作树 `test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`：

```
src  C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347  135544 bytes
dst  C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347  135544 bytes
equal = True
```

`$env:MOEKOE_TEST_ELECTRON = 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'`。

结果（唯一一次全份运行，未重跑）：

```
ℹ tests 313
ℹ suites 0
ℹ pass 300
ℹ fail 0
ℹ cancelled 0
ℹ skipped 13
ℹ todo 0
ℹ duration_ms 189670.7226
```

- 基线（集成树 `a4c509d`）：310 tests / 297 pass / 0 fail / 13 skip。
- 本票：**313 tests / 300 pass / 0 fail / 13 skip**，比基线多 3 条全绿（就是 §5 的三条新用例）；skip 数与基线的 13 条相同，没有新增被跳过的用例。
- 本轮**没有**出现 `Timed out waiting for diagnostic session` 之类的抖动，也没有为此改超时或改驱动器。

### 7.1 关于跑门禁时真实客户端在运行

票面那句「确认无 `MoeKoe Music`/`electron` 进程」的本意是**没有残留的测试运行时会占着共享目录/端口**，不是「用户的软件必须关掉」。这次跑门禁时用户的真实客户端确实在运行，两者允许并存，依据是：

1. Electron 宿主套件用的是 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe` + 全新临时 `userData` + 由 `unusedPort()` 现挑的空闲端口（`test/mv3-session.test.mjs:22-26`，`server.listen(0, '127.0.0.1')`），并且断言 `realExe !== 已安装的 exe`。正在运行的那 5 个是 `E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe`（PID 48208/58904/59088/59096/59168），**可执行文件与 profile 都不同**，不会互相附着。
2. 对已安装目录只做只读 SHA-256 校验（`test/mv3-session.test.mjs` 的 `archive` 默认值），不写、不启动它。

所以跑前实际检查的是下面三条，而不是「有没有 MoeKoe 进程」：

| 检查 | 结果 |
| --- | --- |
| `moekoe-copied-runtime` 路径下有没有进程在跑（有就是残留的测试实例） | 无 |
| `electron.exe` 进程 | 无 |
| `%TEMP%` 下 `moekoe-mv3-fixture-*` 残留目录 | 0 个 |
| 目标端口是否被占用 | 由 `unusedPort()` 每次现挑空闲端口，不存在固定端口 |

真实客户端的 5 个进程**一个都没碰**，也没有按路径批量杀进程（那是票面明令禁止的）。本轮与真实客户端并存运行，未观察到超时抖动；若将来出现，处理方式是先单独重跑那一条并如实记录，而不是放宽超时或改驱动器。

## 8. 运行时文件与安装包

- 六个运行时文件相对基线**逐字节未变**：
  `git diff --stat a4c509d..HEAD -- mv3-writable/capability-main.js mv3-writable/capability-bridge.txt mv3-writable/worker.js mv3-writable/lists-bundle.js mv3-writable/manifest.json mv3-writable/panel.css` → 空。
- `isolated.js` 是手写源、不受 `build-*.mjs` 管辖，改它不需要重跑 build；六个运行时文件都没动，所以**包内容不变**。
- 既有包对照：`C:\Users\USER\.codex\scratch\moekoe-package-archive\moekoe-multi-playlist-1.0.0.baseline-a4c509d.zip` = **62397 B**，
  SHA-256 **DEB5B6B6986C91BE8FBF82970FFBE7C6DF2D53E3BBDA408E37741151E6EF7C2D**（与基线 `a4c509d` 的包一致）。

## 9. 未验证项

- **真机未验证**：本票全部证据来自隔离层（vm 假 DOM + 真 Worker + 假 MAIN 能力层）与既有 Electron 宿主套件，没有在真实客户端里点过一次歌。
- `view.playing` 有意保持快照值（本票只更新 `currentSong`）：若宿主在点歌前报 `playing: false`，点歌成功后 `data-view.playing` 仍是旧值，而某一行已经高亮。真机上是否需要在同一处一并更新它，留待有真机证据时再定。

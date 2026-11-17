# #33（7x）宿主自己换歌时面板跟随：只挪「正在播放」那一行

## 1. 票据与范围

- 票据：#33「7x 宿主自己换歌时，面板的『正在播放』不跟随」，父票 #7。
- 工作树：`C:\Users\USER\.codex\worktrees\moekoe-ticket-33\MoeKoe Music plugin`；分支 `implement/ticket-33`；基线 `6f2a45b`（`integration/multi-playlist` 的 tip）。
- 一句话（用户真机现场）：用**宿主自带的快捷键**切歌，右侧面板「正在播放」那一行不动；必须点一次面板右下角的「刷新」，高亮才跳过去。
- 本票**不**启动、不操作真实客户端；不 push、不建 PR、不做 `gh` 写操作、不关票、不写 issue 评论；不碰 `E:\酷狗音乐概念版\`。
- 本票的改动只有两个文件：`prototypes/version-adapter/mv3-writable/isolated.js`（手写面板）与 `prototypes/version-adapter/test/isolated-panel.test.mjs`（用例），外加本文档。`git diff --name-only 6f2a45b..HEAD`：

```
prototypes/version-adapter/mv3-writable/isolated.js
prototypes/version-adapter/test/isolated-panel.test.mjs
docs/validation/ticket-7x-host-song-follow.md
```

- **真机未验证**（详见 §10）。

## 2. 根因（已核对到行）

面板刷新「哪一行是当前曲」只有两条路：

1. `sync()` —— 打开面板、点「刷新」、以及每条命令开始时的 `attach()`（`isolated-lists.mjs` 的 `sync()`：`attach → settled → recordNative → noteQueue`）；它把 `snapshot.current` 写进 `view(snapshot).currentSong`（`isolated-lists.mjs:102`：`currentSong: snapshot && snapshot.current ? snapshot.current : null,`）。
2. #23 那条 —— 我们自己点歌、并且 `confirmStarted()` 确认宿主真的出声之后，在 `command()` 里就地写 `view.currentSong`（`isolated.js:458-460`）。

宿主自己换歌（它自己的快捷键、它自己的「下一首」、它自己播完自动进下一首）两条都不走：

- 它不是我们的命令，`command()` 不跑；
- `queueTick()`（`isolated.js:751`）只问「队列是不是被整份换掉了」——`ui.queueOffer()` 返回的 `offer` 有没有新 key。它**从来不把同一份应答里的 `current` 用到 `view.currentSong` 上**，尽管会话层已经把它交回来了（`isolated-lists.mjs:102`，`queueOffer()` 直接 `return view(snapshot)`）。

所以 `view.currentSong` 会一直停在「上一次 `sync()` 或上一次我们点歌」的那一刻，而 `paint()` 只按 `playingIdentity()`（=`identityOf(view.currentSong)`，`isolated.js` 的 `identityOf`）决定哪一行高亮、哪一行写「（正在播放）」（`paint()` 里的 `isPlaying`）。结论：画面不动，直到用户手动点「刷新」触发一次 `sync()`。

## 3. 只动显示：为什么不能顺手写状态

宿主换歌**不是**「我们在列表里换位置」。因此修复必须满足下面五条，缺一条就是别的票：

- **不写 `doc.current` / `doc.browsing` / 列表内容 / `chrome.storage`。** 宿主换歌既没有让我们切列表，也没有让我们切浏览位置。`current` 只由「我们自己的 `choose()` + 宿主真的开播」后的 `commitPlayEffect()` 改。
- **不乐观更新、不写播放记录。** `snapshot.current` 只是宿主报的当前曲。它不是「我们现在放成功了一首」的证据；写记录（`records[]`）仍然只发生在会话层 `recordNative()`（我们自己的命令路径）与 #23 之后的 `commitPlayEffect()`。
- **身份按 `source + ':' + id`，不按 hash。** 同一首歌在宿主里可能同时有两个 hash（`FileHash`/`HQFileHash`），按 hash 认会把同一首认成两首（对表陷阱见 `docs/validation/ticket-7k-real-client-round.md`）。这里沿用既有的 `identityOf`。
- **只在真的变了才重画。** `paint()` 是整块重建（500 首要 ≥1500 个节点），而观测跟着宿主的 DOM 变化跑，一秒能来好几次。
- **不许多发能力调用。** 这一轮本来就要为「队列有没有被整体换掉」取一次 `snapshot`；宿主的 `current` 就在同一份应答里。再加一次 XHR 是浪费，也会在真机上放大桥的往返。

另外三条来自现场：

- 宿主当前曲变空（停止播放/清空）时，要把「正在播放」标记清掉，不许留着上一首的名字；
- 命令在飞期间不许抢着重画（会与 #23 刚标好的高亮打架）；
- 切账号时清空，别把上一个账号的歌名留在新账号的面板上。

## 4. 修法（`mv3-writable/isolated.js`，四处）

### 4.1 一行「视图发布」抽出来（`:406-414`，与 `:476` 复用）

`command()` 里原本内联写 `box.dataset.view` 的那段 JSON 抽成 `publishView()`，命令成功路径与新的跟随路径共用同一形状，`data-view.currentSong` 不会与画面脱节：

```js
  const publishView = () => {
    box.dataset.view = JSON.stringify({
      accountId: view.accountId, current: view.current, browsing: view.browsing,
      lists: view.lists, effect: view.effect, save: view.save,
      hint: hint.textContent, playing: view.playing, currentSong: view.currentSong
    });
  };
```

### 4.2 命令的深度与代次（`:383-384`、`:420-421`、`:497`）

```js
  let commandDepth = 0;
  let commandEpoch = 0;
```

在 `command()` 的 `run` 里、`try` 之前：`commandDepth += 1; commandEpoch += 1;`；`run` 落地（成功/失败都算）时减回去：

```js
  const settled = () => { commandDepth = Math.max(0, commandDepth - 1); };
  run.then(settled, settled);
```

### 4.3 `followHostSong(seen)`（`:734-750`）

```js
  const followHostSong = seen => {
    if (!view || view.ok !== true) return false;
    // 命令在飞：这一轮的重画由命令自己说了算，旧快照不许抢（会与 #23 刚标好的高亮打架）。
    if (commandDepth > 0) return false;
    // 换账号：上一个账号的歌名一首都不许留到新账号的面板上。
    const next = seen.accountId === view.accountId && seen.currentSong ? seen.currentSong : null;
    const before = identityOf(view.currentSong);
    const after = identityOf(next);
    // 没变就一个字节都不动：paint() 是整块重建（500 首 ≥1500 节点）。
    if (before === after) return false;
    // 当前曲变空（宿主停止播放）时同样是「变了」：清掉标记，不留上一首的名字。
    view = { ...view, currentSong: next ? describeItem(next) : null };
    paint();
    publishView();
    return true;
  };
```

四处判断一一对上 §3：`view.ok`（面板还没读成功就什么都不做）、`commandDepth`（命令在飞不抢）、`accountId`（换账号清空）、`identityOf` 比较（没变不重画）。`next` 为空时同样走「变了」这条分支 —— 于是空当前曲会清掉标记。

### 4.4 `queueTick` 里接上它（`:759`、`:764`）

```js
    // 观测发起时记下代次：应答回来时若已经开过新命令，它读到的就是「命令之前的世界」。
    const epoch = commandEpoch;
    try {
      const seen = await ui.queueOffer();
      if (closed || seen.ok !== true) return;
      // 只采信「发起之后一条命令都没开始过」的观测（命令在飞同样跳过）。
      if (epoch === commandEpoch) followHostSong(seen);
```

**一次新的能力调用都没有**：`seen` 就是这一轮为了「队列有没有被整体换掉」本来就取的那份 `snapshot`，`followHostSong` 只是把它的 `current` 用起来。会话层 `isolated-lists.mjs` 一字未改 —— 它早就把 `current` 交回来了（`:102`），所以没有重拼 `lists-bundle.js`（§8.2 有哈希对照）。

## 5. 用例（五条，先红后绿）

都在 `prototypes/version-adapter/test/isolated-panel.test.mjs`。夹具新增一个 `setCurrent(song)`（`:266`）：它**只**改夹具里代表宿主 `player.currentSong` 的那个内部值（连同 `playing`/位置重置），等价于用户在真机上按了一下宿主自己的切歌键 —— 队列、列表、插件的命令一概不经过。

| # | 用例 | 守什么 |
| --- | --- | --- |
| 1 | `a song the host changes by itself moves the playing row, without a refresh and without writing anything` | 正向：宿主换歌后不点「刷新」，新的一行立刻出现「（正在播放）」，旧的那一行立刻失去标记；同时 `data-view.currentSong` 跟上；`doc` 一整份 JSON 不变、存储零写入（`save`/`cover-put` 计数不变）、`doc.current`/`doc.browsing`/列表条目都不变、`plays`/`pauses` 都是空、`records[1]` 仍是 `null` |
| 2 | `an observation that sees the same current song paints nothing, and one real change paints exactly once` | 反向：把 `songs.replaceChildren` 换成计数器；连续三次「宿主重画、当前曲没变」的观测 ⇒ 0 次重画；真的换了 ⇒ 恰好 1 次；再观测一次仍 1 次 |
| 3 | `the host clearing its current song clears the playing row` | 约束 6：`current` 变空 ⇒ 一处「（正在播放）」都不留、`currentSong` 为 `null`、`doc` 不变、没有 `play`/`pause` |
| 4 | `switching accounts drops the previous account song from the panel` | 约束 8：宿主换了账号 ⇒ 面板不再指着上一个账号的歌（`currentSong` 为 `null`），也不许因此发出 `play` |
| 5 | `an observation that lands while a command is in flight does not fight that command` | 约束 7：改名命令卡在保存上时，宿主换歌的观测落地不许抢着重画；命令本身仍正常落地（结果行不是「操作失败」）；命令结束后下一轮观测照常跟随 |

### 5.1 红（撤掉修复：`78f2d57` 的测试 + 未修的 `isolated.js`）

```
$ git checkout 78f2d57 -- prototypes/version-adapter/mv3-writable/isolated.js prototypes/version-adapter/test/isolated-panel.test.mjs
$ node --test --test-name-pattern="host changes by itself|same current song paints nothing|host clearing its current song|switching accounts drops|lands while a command is in flight" prototypes/version-adapter/test/isolated-panel.test.mjs

✖ a song the host changes by itself moves the playing row, without a refresh and without writing anything (19.5116ms)
✖ an observation that sees the same current song paints nothing, and one real change paints exactly once (11.6586ms)
✖ the host clearing its current song clears the playing row (8.282ms)
✖ switching accounts drops the previous account song from the panel (8.6657ms)
✖ an observation that lands while a command is in flight does not fight that command (11.0744ms)
ℹ tests 5
ℹ pass 0
ℹ fail 5
ℹ skipped 0
✖ failing tests:
✖ a song the host changes by itself moves the playing row, without a refresh and without writing anything (19.5116ms)
  AssertionError [ERR_ASSERTION]: 换歌之后新的一行要立刻标成正在播放
  0 !== 1
    actual: 0,
    expected: 1,
✖ an observation that sees the same current song paints nothing, and one real change paints exactly once (11.6586ms)
  AssertionError [ERR_ASSERTION]: 真变了才画，而且只画一次
  0 !== 1
    actual: 0,
    expected: 1,
✖ the host clearing its current song clears the playing row (8.282ms)
  AssertionError [ERR_ASSERTION]: 当前曲空了就一处高亮都不许留
  1 !== 0
    actual: 1,
    expected: 0,
✖ switching accounts drops the previous account song from the panel (8.6657ms)
  AssertionError [ERR_ASSERTION]: 换了账号就不许再指着上一个账号的歌
  1 !== 0
    actual: 1,
    expected: 0,
✖ an observation that lands while a command is in flight does not fight that command (11.0744ms)
  AssertionError [ERR_ASSERTION]: 命令结束后下一轮观测照常跟随宿主
  0 !== 1
    actual: 0,
    expected: 1,
```

五条全红，且红在各自的核心断言上：正向用例红在「新的一行没被标上」，空当前曲与换账号两条红在「旧标记没撤」，反向用例红在「真变了一次都没画」，命令在飞那条红在最后一句「命令结束后下一轮观测照常跟随」。

行尾补一句：撤掉修复时正向用例的红在第 3 句断言（`0 !== 1`），说明它先撞的是「新行没被标上」，不是前面那些「不许写存储」的守卫 —— 那些守卫在旧代码下本来就成立（旧代码根本不写），所以它们的红必须由**越界修法**证明，见 §6。

### 5.2 绿（HEAD）

```
$ node --test --test-name-pattern="host changes by itself|same current song paints nothing|host clearing its current song|switching accounts drops|lands while a command is in flight" prototypes/version-adapter/test/isolated-panel.test.mjs

✔ a song the host changes by itself moves the playing row, without a refresh and without writing anything (19.0392ms)
✔ an observation that sees the same current song paints nothing, and one real change paints exactly once (11.3197ms)
✔ the host clearing its current song clears the playing row (7.5225ms)
✔ switching accounts drops the previous account song from the panel (7.9194ms)
✔ an observation that lands while a command is in flight does not fight that command (11.8591ms)
ℹ tests 5
ℹ pass 5
ℹ fail 0
ℹ skipped 0
```

整份面板用例：

```
$ node --test prototypes/version-adapter/test/isolated-panel.test.mjs
ℹ tests 67
ℹ pass 67
ℹ fail 0
ℹ skipped 0
```

（本票新增 5 条，原 62 条全部仍绿。）

## 6. 变异验证

每条变异都是就地改 `isolated.js`、只跑相关用例、然后 `git checkout -- prototypes/version-adapter/mv3-writable/isolated.js` 还原（还原后 `git status --porcelain` 为空，整份 67/67 绿）。

### 6.1 去掉身份比较 ⇒ 每轮无条件重画：反向用例红

```
$ # 删掉 isolated.js:744 `if (before === after) return false;`
$ node --test --test-name-pattern="same current song paints nothing" prototypes/version-adapter/test/isolated-panel.test.mjs

✖ an observation that sees the same current song paints nothing, and one real change paints exactly once (25.8683ms)
ℹ tests 1
ℹ pass 0
ℹ fail 1
✖ failing tests:
✖ an observation that sees the same current song paints nothing, and one real change paints exactly once (25.8683ms)
  AssertionError [ERR_ASSERTION]: current 没变时一轮都不许重画
    actual: 3,
    expected: 0,
```

三次「没变」的观测画了三次 —— 正是约束 4 说的浪费（500 首 ≥1500 节点 × 每秒数次）。

### 6.2 去掉换账号清空：换账号用例红

```
$ # 把 :739 改成 `const next = seen.currentSong || null;`
$ node --test --test-name-pattern="switching accounts drops" prototypes/version-adapter/test/isolated-panel.test.mjs

✖ switching accounts drops the previous account song from the panel (27.5629ms)
ℹ tests 1
ℹ pass 0
ℹ fail 1
  AssertionError [ERR_ASSERTION]: 换了账号就不许再指着上一个账号的歌
```

### 6.3 去掉 `commandDepth > 0` 守卫：当日**观测不到**差异（如实记录）

```
$ # 删掉 :737 `if (commandDepth > 0) return false;`
$ node --test --test-name-pattern="host changes by itself|same current song paints nothing|host clearing its current song|switching accounts drops|lands while a command is in flight" prototypes/version-adapter/test/isolated-panel.test.mjs

✔ a song the host changes by itself moves the playing row, without a refresh and without writing anything
✔ an observation that sees the same current song paints nothing, and one real change paints exactly once
✔ the host clearing its current song clears the playing row
✔ switching accounts drops the previous account song from the panel
✔ an observation that lands while a command is in flight does not fight that command
ℹ tests 5
ℹ pass 5
ℹ fail 0
ℹ skipped 0
```

**红 0 条。** 结论不粉饰：这条守卫是**兜底**，当日夹具证明不了它。原因查清了两条：

1. 用例 5 用 `holdSave` 把保存扣在手里，而 `ui.queueOffer()` 内部要走会话层的 `settled()`，它得等这次保存落地 —— 也就是说「保存被扣住」的那段时间里，观测**根本回不来**，谈不上抢画。所以删掉深度守卫，用例 5 看到的还是「什么都没发生」。
2. **`epoch` 那道闸在同一个场景里也一样测不到。** 把 `if (epoch === commandEpoch) followHostSong(seen);` 换成无条件 `followHostSong(seen);`，同样五条全绿：

```
$ # 变异：epoch 判断换成无条件调用
$ node --test --test-name-pattern="lands while a command is in flight" prototypes/version-adapter/test/isolated-panel.test.mjs

✔ an observation that lands while a command is in flight does not fight that command (17.3981ms)
ℹ tests 1
ℹ pass 1
ℹ fail 0
```

原因同一条：`settled()` 把观测挡在门外，两道闸当日都轮不到出手。所以用例 5 现在守的是**行为**（观测落地不许抢命令的重画、命令本身要正常落地、命令结束后照常跟随），而不是某一道闸的实现细节；它会在「有人让观测在命令期间真的落地」时红（比如把 `queueOffer()` 改成不走 `settled()`）。

保留两道闸的理由：`epoch` 挡「观测发起之后又开过新命令」的旧快照，`commandDepth` 挡「命令还没结束、但视图已经被观测改掉」的那一小段（#23 的 `commitPlayEffect` 之前就有 await，这一段只有深度守卫看得住）。两行比较的成本，换的是命令路径将来多接一个 await 时的安全。

**这两道闸当天都没有可复现的红，谁要删它们得先补一条能让观测真的在命令期间落地的用例。**

## 7. 提交清单

| 提交 | 内容 |
| --- | --- |
| `78f2d57` | `test(7x)`：五条用例先红（1 file, +126） |
| `7d452ed` | `fix(7x)`：`followHostSong` + `publishView` + 深度/代次（2 files, +55 −6） |
| （本文档） | `docs(7x)`：证据文档 |

## 8. 生成物与打包

### 8.1 生成物：`lists-bundle.js` 没变（本票只改手写源）

`isolated.js`、`manifest.json`、`panel.css` 是手写源，不由脚本生成；`lists-bundle.js`/`worker.js`/`capability-main.js` 由 `build-isolated.mjs`/`build-worker.mjs`/`build-main.mjs` 从 `../*.mjs` 与 `*.txt` 拼出。本票没有改 `isolated-lists.mjs`、`menu-lists.mjs`、`adapter.mjs`、`list-store.mjs`、`cover-store.mjs` 中的任何一个（会话层早就把 `current` 交回来了，见 §4.4）。

按要求重跑了一次拼装并对照 blob：

```
$ node prototypes/version-adapter/mv3-writable/build-isolated.mjs
$ git hash-object prototypes/version-adapter/mv3-writable/lists-bundle.js
1add82b5c6115821e47987b58bdea1a7f846c5ba
$ git rev-parse HEAD:prototypes/version-adapter/mv3-writable/lists-bundle.js
1add82b5c6115821e47987b58bdea1a7f846c5ba
$ git status --porcelain
（空）
```

两边一致，且重拼后工作树仍干净 —— 生成物与源同步，没有「手改生成物」也没有「生成物落后于源」。

### 8.2 重打包

脚本在 `prototypes/version-adapter/`（不在 `mv3-writable/` 下）：

```
$ cd prototypes/version-adapter
$ node build-package.mjs
  "zip": "C:\\Users\\USER\\AppData\\Local\\Temp\\moekoe-package\\moekoe-multi-playlist-1.0.0.zip",
  "bytes": 84103,
  "sha256": "26646e5c5e550545b96bcdb92a0c613c09ae763e9126a03c22ca2f8ed41d44fa",
$ node verify-package.mjs C:\Users\USER\AppData\Local\Temp\moekoe-package\moekoe-multi-playlist-1.0.0.zip
  "ok": true,
  "errors": [],
```

六条目（`PACKAGE_ENTRIES`）齐全，字节数与 SHA-256：

| 条目 | 字节 | SHA-256 |
| --- | --- | --- |
| `moekoe-multi-playlist/manifest.json` | 783 | `fb53bdd25529e644a4e5df18d5cd9f25f466b28b0144a521ca9dc26e63bc1766` |
| `moekoe-multi-playlist/panel.css` | 12037 | `1e9ae40661565165760b518c5b4a1279cad364de29a00a8cb2db85acb9bea4db` |
| `moekoe-multi-playlist/worker.js` | 36947 | `ea6be2321e84378bd37eb9585eb34ae4bc4103d6f3c3942aab0323dd93a80645` |
| `moekoe-multi-playlist/lists-bundle.js` | 88028 | `e7ebabf8b875e04bdeb425cd4534d899411e20f7752ef71d592bd5fe912de4fb` |
| `moekoe-multi-playlist/isolated.js` | 55461 | `6c18e16a7492c8e4a2cf0fad966f59b4820bb3496748b380b4762f200228bdcb` |
| `moekoe-multi-playlist/capability-main.js` | 41496 | `9f08477c4c0a713a987fd674696956d6bcdd1f5336ca2662871bc392638fbadb` |

### 8.3 包内条目与 `git hash-object` 逐条相等

把 ZIP 解到临时目录，对包内文件与仓库文件各算一次 blob（仓库 `core.autocrlf=true`，包内是 `build-package.mjs` 归一后的 LF，blob 才是可比的）：

```
manifest.json        repo=9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0  zip=9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0  EQUAL
panel.css            repo=dbc51102960e11badc156e5eed67ae515f4df22a  zip=dbc51102960e11badc156e5eed67ae515f4df22a  EQUAL
worker.js            repo=8c7db00e2c0e11fe521189735d5fb33f69b0e14e  zip=8c7db00e2c0e11fe521189735d5fb33f69b0e14e  EQUAL
lists-bundle.js      repo=1add82b5c6115821e47987b58bdea1a7f846c5ba  zip=1add82b5c6115821e47987b58bdea1a7f846c5ba  EQUAL
isolated.js          repo=75cdbb59cdb868ed786445a0ee67e3b3ec9f1ddb  zip=75cdbb59cdb868ed786445a0ee67e3b3ec9f1ddb  EQUAL
capability-main.js   repo=d339891b506ed07deb48c6d617df230b7d657908  zip=d339891b506ed07deb48c6d617df230b7d657908  EQUAL
```

`isolated.js` 的 blob `75cdbb59…` 就是含本票修复的 HEAD 版本 —— 修复确实进了包。

## 9. 门禁

`npm run test:all`（唯一全份入口）前台跑，跑前把本工作树 `test/mv3-electron.cjs` 覆盖到复制运行时并核 SHA-256：

```
src  C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347
dst  C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347
equal = True
```

`$env:MOEKOE_TEST_ELECTRON = 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'`。

跑之前先查了一遍「独占」条件（`test:all` 里的 Electron 宿主套件与另一个代理共享 `moekoe-copied-runtime`，两条一起跑会互相踩出假失败）：

| 检查 | 结果 |
| --- | --- |
| 有没有第二个 `npm run test:all` / `node --test` 在跑 | 无 |
| `moekoe-copied-runtime` 下有没有残留的测试实例 | 无（在跑的 5 个 `MoeKoe Music.exe` 都是用户真实客户端 `E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe`，带 `--remote-debugging-port=9333`，与复制运行时不是同一个可执行文件，也没碰它们） |
| `%TEMP%\moekoe-mv3-fixture-*` 残留 | 0 个 |

结果（本轮唯一一次干净运行，未重跑）：

```
ℹ tests 371
ℹ suites 0
ℹ pass 358
ℹ fail 0
ℹ cancelled 0
ℹ skipped 13
ℹ todo 0
ℹ duration_ms 191860.2332
```

- 基线（集成树 `6f2a45b`）：366 tests / 353 pass / 0 fail / 13 skip。
- 本票：371 / 358 / 0 / 13 —— 比基线多 5 条，全部是 §5 的新用例；`skip` 13 与基线相同，没有新增被跳过的用例；`fail 0`。
- 另有一次在本票早期跑出的 371 / 358 / 0 / 13 与之相同，但那一次有另一条 `test:all` 同时在跑，按「不拿并发结果当证据」的规矩**只认上面这一次**，并在此如实注明那次的存在。

## 10. 已知限制

- **真机未验证**：全部证据来自隔离层（vm 假 DOM + 真 Worker + 假 MAIN 能力层）。宿主快捷键的真实触发路径（Electron 全局快捷键 → 宿主自己的 store → 它自己的播放条重画）没有在真实客户端上按过一次。真机上依赖「宿主重画 → 页面有 DOM 变化 → 观察器回调」这一条既有链路（`MutationObserver(document.body, {childList:true, subtree:true})`）。
- **待办选择器打开时这一轮不跟随**：`queueTick()` 开头就有一条 `if (adoptOffer && !isVoided(adoptOffer.key)) return;`（#21/#24 的既有行为：正在问用户要不要同步时不再发起观测）。所以「同步提示条」挂着的时候宿主换了歌，面板要等到用户处理完那条提示才会跟上。这是有意的：那段时间面板本来就不该动，免得用户在做选择时高亮跳走。
- **`view.playing` 不跟**：本票只更新 `currentSong`。宿主暂停/继续（当前曲没换）不会重画，`data-view.playing` 仍是那一轮快照的值；高亮只看 `currentSong`，所以画面不会错，但 `data-view.playing` 可能滞后。要不要跟着刷，等有真机证据再定。
- **`commandDepth` 与 `commandEpoch` 两道闸当日都没有可复现的红**（§6.3）：它们是兜底，当日夹具里 `settled()` 把观测挡在门外，两道闸都轮不到出手。用例 5 守的是行为，不是它们的实现。
- 记录（`records[]`）仍然只有我们自己点歌并确认出声后才写。宿主自己换歌**不**写记录，也不改 `doc.current` —— 这正是本票的设计约束，不是缺陷。

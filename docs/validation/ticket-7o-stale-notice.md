# 7o 选取器的失败/取消提示不再常驻面板底部（票 #24）

- 票据：[#24](https://github.com/ranxianglei/MoeKoe-Music-plugin/issues/24)「7o 选取器的失败/取消提示不再常驻面板底部」，父票 #7，前置 #23（已并入基线）。
- 分支：`implement/ticket-24`（工作树 `C:\Users\USER\.codex\worktrees\moekoe-ticket-24\MoeKoe Music plugin`）。
- 基线：`0986b88`（已含 #22、#23）。`git merge integration/multi-playlist` → `Already up to date.`（没有产生 merge 提交）。
- 本票提交：`0b1016c` → `edcd482` → `074d4c1`（见 §6）。
- 改动面：`git diff --name-only 0986b88 HEAD` 只有两个文件 —— `prototypes/version-adapter/mv3-writable/isolated.js`、`prototypes/version-adapter/test/isolated-panel.test.mjs`。`adapter.mjs` / `isolated-lists.mjs` / `list-store.mjs` / `worker.js` / `capability-main.js` / `manifest.json` / `panel.css` 一个都没动，因此不需要重跑 `build-isolated.mjs`/bundle 构建；但 `isolated.js` 是 `PACKAGE_ENTRIES` 的成员，**必须重打包**（见 §8）。

## 1. 现场

2026-11-17 用户实拍（截图 m03784 / m03786，面板右下角）：一次「整体替换」被宿主正确地拒绝了，面板底部显示出那句话 ——

```
宿主队列已变化，已取消本次同步；请重新选择列表
```

拒绝本身是对的（#17 的 `kind:'stale'`），问题在它之后：**这行字再也不走了**。用户后续点列表名、点歌、刷新列表、重命名，它都还在。用户报告原文：

> 右下角那行一直没清。

票面给的行号基于更早的 `isolated.js`（约 620 行），已经漂移；本票按实际文件（基线 743 行）重新核对，下文行号均以基线 `0986b88` 为准。

## 2. 根因：两个变量只有写入点，没有终点

面板底部提示是一条**单一状态位链**，优先级写在 `paint()`（基线 `isolated.js:330-336`）：

```js
const failed = view.effect && view.effect.kind === 'failed';
hint.textContent = failed ? '播放失败：' + view.effect.error
  : view.save ? '保存失败：' + view.save
    : adoptProblem ? adoptProblem        // ← 被拒说明：「宿主队列已变化，已取消本次同步；请重新选择列表」
      : adoptNotice ? adoptNotice        // ← 「已取消同步」/「已同步到列表 N」
        : view.imported ? '已把当前队列导入列表 1：' + view.imported.count + ' 首'
          : '';
```

链本身没问题。问题在**入链的那两位没有生命周期**：

| 变量 | 谁写它 | 谁清它（基线） |
| --- | --- | --- |
| `adoptProblem` | `confirmAdopt()` 被拒时 `adoptProblem = readable(result)`（基线 `:588`）；`paintAdopt()` 里点列表行时 `adoptProblem = ''`（`:480`）；`queueTick()` 看到新 offer 时 `adoptProblem = ''`（`:625`） | 只有「开新选取器」和「重新选行」两条路 |
| `adoptNotice` | `closeAdopt()` 写 `'已取消同步'`（`:557`）、dismiss 回执再写一次（`:563-564`）、`confirmAdopt()` 成功写 `'已同步到「X」'`（`:582`）、失败时 `adoptNotice = adoptProblem`（`:589`） | **从来不清**，只会被下一次写入覆盖 |

于是「被拒说明」要占住底部提示行，只能等用户**再打开一次选取器**或者**再点一次列表行**；如果用户只是点列表、点歌、刷新、重命名，`paint()` 每帧都会重新读同一个非空字符串。`adoptNotice` 更糟：连覆盖都要等下一次选取器动作，所以「已取消同步」同样可以陪用户一整场。

现有 42 条用例为什么没抓到：它们全部只断言**当时显示**（例如 `:970` 断言 Esc 后 `named(ui.box,'已取消同步').length > 0`、`:1228` 断言被拒后 hint 含那句话），没有一条断言**之后应该消失**。缺的不是文案，是「这条文案活多久」的契约。

## 3. 为什么清空点只能是「下一条成功命令」

`closeAdopt()`（基线 `:543-565`）的顺序是先写、先画，再异步：

```js
adoptProblem = '';
adoptNotice = '已取消同步';
paintAdopt();
if (view) paint();                 // ← 用户此刻就该看到「已取消同步」
if (dismiss) void command(async () => {
  const result = await ui.dismissQueue(offer.key);
  adoptNotice = result.ok === true ? '已取消同步' : '取消失败：' + String(result.error ?? '未知原因');
  return result;
});
```

因此有三种清空时机要排除：

1. **「关掉弹窗就立刻清」** —— 直接违反 #21：`closeAdopt()` 刚写下的 `'已取消同步'` 会在同一次同步流程里被抹掉，用户根本看不到即时的取消反馈（这正是 #21 专门修出来的东西）。
2. **「进 `command()` 之前清」** —— 同样的问题：dismiss 那条命令一进队列就会把 `closeAdopt()` 已经画出来的那句话清掉，中间还要等 `dismissQueue` 的往返。
3. **「按值比较再清」** —— dismiss 的回执会**重写同一个字符串** `'已取消同步'`，比较相等就会把刚落地的结果误清。

剩下的确定性事件只有「这一轮命令成功了」。而「这一轮」必须把**命令自己刚写下的结论**排除在外，否则 confirmAdopt 的「已同步到「列表 N」」和被拒原因会在同一条命令里被自己清掉。这就是 `keepAdopt` 的来由：它只给 `closeAdopt` 的 dismiss 命令和 `confirmAdopt` 的 adopt 命令，别处一律不带。

## 4. 改法

`prototypes/version-adapter/mv3-writable/isolated.js`（`0986b88..HEAD`：22 insertions / 5 deletions，7 个 hunk）：

```js
const command = (next, options) => {
  // #24（7o）：选取器自己的两条命令（Esc/取消的 dismissQueue、确认同步的 adoptQueue）带
  // keepAdopt —— 它们在同一轮里刚写下的结论正是这一轮要显示的东西，
  // 在这里清掉就等于抹掉 #21 的「已取消同步」和成功后的「已同步到某列表」。
  const keepAdopt = Boolean(options && options.keepAdopt);
  const run = queue.then(async () => {
    // … result.ok !== true 的失败路径原样不动 …
```

成功路径里，`commitPlayEffect` 之后、`paint()` 之前（新 `:384-388`）：

```js
// #24（7o）：选取器的说明只绑那一次选取器动作，不许常驻面板底部。
// 判据是这一轮命令成功（result.ok === true）—— effect.kind === 'hint'（空列表）也算成功，
// 所以「点空列表」同样会清掉上一轮的「已取消同步」，这是刻意的（用例里钉死了）。
// 只清这两位：view.effect / view.save 属于失败事实，一个字段都不许在这里动。
if (!keepAdopt) { adoptProblem = ''; adoptNotice = ''; }
```

两条选取器命令带上豁免（新 `:574-578`、`:610-615`）：

```js
const result = await ui.dismissQueue(offer.key);
adoptNotice = result.ok === true ? '已取消同步' : '取消失败：' + String(result.error ?? '未知原因');
return result;
// #24（7o）：这条命令自己就在写「已取消同步」，不许被成功路径的清空抹掉（#21 的即时反馈）。
}, { keepAdopt: true });
```

```js
paintAdopt();
return result;
// #24（7o）：这条命令刚写下「已同步到某列表」或「被拒的原因」，两者都要活到下一次
// 成功命令为止 —— 不许在同一条命令里被清掉（被拒的那句尤其要留着让用户读）。
}, { keepAdopt: true });
```

`queueTick()` 的 offer 分支（基线 `:625` 只有一句 `adoptProblem = '';`）改成同时清两位，并加 `isVoided` 守卫：

```js
if (seen.offer) {
  // 新的一次整体替换：上一轮留下的「被拒说明 / 取消回执」都不该跟着弹出来（#24 验收 4）。
  // 作废的那一份（#21）不算新事件：它的应答迟到落地时，面板上那句「已取消同步」必须留着。
  if (!isVoided(seen.offer.key)) { adoptProblem = ''; adoptNotice = ''; }
  openAdopt(seen.offer);
}
```

边界核对：

- **#21 取消链路未被削弱**：`closeAdopt()` 仍然是「先写 `adoptNotice`、立刻 `paint()`、再异步 `dismissQueue`」，清空点没有提前到关闭弹窗那一刻；dismiss 命令带 `keepAdopt`，迟到的回执仍会覆盖文案。既有用例 `:1005`（作废应答落地后仍断言 `已取消同步` 在场）与 `test/mv3-session.test.mjs:496` 全绿，是本条的旁证。
- **失败事实不会被误清**：清空只动 `adoptProblem` / `adoptNotice` 两个局部变量，`view.effect` 与 `view.save` 一个字段都没碰；`paint()` 的优先级链一个字没改，`failed` 分支依旧排在最前。`isolated.js` 全文里 `dataset.view` 的成功写盘形状也没变（仍是 `{accountId,current,browsing,lists,effect,save,hint,playing,currentSong}`，没有 `ok` 字段）。
- **`effect.kind === 'hint'` 算成功是刻意的**：`perform()` 对 hint 直接返回 `{kind:'hint',hint}`，不碰播放，`isolated-lists.mjs:231-240` 的 `resume` 对空列表也照样 `ok: true`。所以「点空列表 → 提示为空」这一轮会清掉上一轮的「已取消同步」。这条语义在用例 4 里写死，没有留给读者猜。
- **没有引入定时器**：全票没有新增 `setTimeout`/`setInterval`；`pagehide`（新 `:746-759`）仍然只有 `if (timer) clearTimeout(timer)` 那一个定时器。
- **`data-*` 语义未变**：`aside[data-moekoe-writable]`（`:34`）与 `data-ready`/`data-view`/`data-adopt`/`data-failed`/`data-waiting`/`data-collapsed` 六个属性的写入点全部原样。

## 5. 四条用例的红与绿

用例都追加在 `prototypes/version-adapter/test/isolated-panel.test.mjs` 末尾（新文件 1389 行），配套加了两个小工具：`const bottomHint = box => String(box.children[1].textContent);` 与 `adoptSeedWithEmptyFourth()`（与既有 `adoptSeed()` 相同，只把列表 4 留空）。选择器一律用既有助手（`listRows`/`songRows`/`named`/`adoptRows`/`adoptConfirmButton`/`view`），够不着的状态才读 `box.dataset.view` —— 不用内存变量，避免把用例写成实现的白盒镜像。

### 5.1 三条自然红（片 1，提交 `0b1016c` 之前跑）

`node --test test/isolated-panel.test.mjs` → **tests 45 / pass 42 / fail 3**（当时只有三条新用例，第 4 条还没写）：

```
ℹ tests 45
ℹ pass 42
ℹ fail 3

test at test\isolated-panel.test.mjs:1312:1
✖ a refused adoption stops occupying the bottom hint line after the next successful command (5.0602ms)
  AssertionError [ERR_ASSERTION]: 被拒说明只属于那一次选取器动作，下一条成功命令之后不该还占着底部

  true !== false
      at TestContext.<anonymous> (.../test/isolated-panel.test.mjs:1326:10)

test at test\isolated-panel.test.mjs:1330:1
✖ the cancel receipt leaves the bottom hint line after the next successful command (4.7268ms)
  AssertionError [ERR_ASSERTION]: 回执只属于那一次选取器动作

  true !== false
      at TestContext.<anonymous> (.../test/isolated-panel.test.mjs:1339:10)

test at test\isolated-panel.test.mjs:1346:1
✖ an empty-list hint is still a successful command, so it clears the previous cancel receipt (4.6122ms)
  AssertionError [ERR_ASSERTION]: 成功命令（哪怕是 hint）都要清掉上一轮的回执

  true !== false
      at TestContext.<anonymous> (.../test/isolated-panel.test.mjs:1359:10)
```

三条都红在同一件事上：`includes('…') === true`，也就是「那句话还在」。**不是**红在找不到选取器、找不到按钮之类的夹具问题上 —— 这三条在基线源码上能把整套流程（打开选取器 → 被拒 / Esc → 再走一条成功命令）跑完，只是最后那行字不走。

`payload` 说明：四条用例都断言「失败/被拒当时必须显示」，再断言「之后应该消失」，同一份用例里前后两半互为对照，避免用「反正显示为空」蒙对。

### 5.2 第 4 条（反向守卫）在基线源码上本来就是绿的

第 4 条 `a play failure keeps the bottom hint line through the following successful command` 是针对「别清过头」的守卫：先造一次真实失败（`failPlay: { error: '在线接口不可用：宿主请求失败（net::ERR_INTERNET_DISCONNECTED）' }`，`named(songRows(ui.box)[0], '• A', 'button')[0].click()`），断言底部就是 `播放失败：在线接口不可用：宿主请求失败（net::ERR_INTERNET_DISCONNECTED）` 且 `view(ui.box).effect.kind === 'failed'`；随后点第二首（同样是 `ok: true` 但同样播放失败）让清空逻辑必然跑过一次，再断言同一句话**一个字都没少**。

用基线源码跑 HEAD 的用例文件（临时 worktree `0986b88` + 复制 HEAD 的测试文件，跑完即删）：

```
✖ a refused adoption stops occupying the bottom hint line after the next successful command
✖ the cancel receipt leaves the bottom hint line after the next successful command
✖ an empty-list hint is still a successful command, so it clears the previous cancel receipt
ℹ tests 46
ℹ pass 43
ℹ fail 3
```

第 4 条在基线源码上就是绿的 —— 这是刻意承认的事实：一条「不许越界」的守卫，在没越界的实现上本来就该绿，它**不可能**因为「根因还在」而自然打红。

### 5.3 第 4 条的红只能来自越界突变（按 7n §5.3 写法）

为了证明第 4 条确实能红（而不是一条永远绿的摆设），临时把清空行改成越界版本（顺手把失败事实也清了）：

```js
if (!keepAdopt) { adoptProblem = ''; adoptNotice = ''; view = { ...view, effect: null, save: null }; }
```

`node --test test/isolated-panel.test.mjs` → **tests 46 / pass 29 / fail 17**，目标用例如期打红：

```
✖ a play failure keeps the bottom hint line through the following successful command
```

其余 16 条连带红，典型如 `actual: null, expected: { kind: 'play', hash: 'Z' }`（第 250 / 270 / 297 / 318 行附近）与 `AssertionError [ERR_ASSERTION]: 保存失败必须显示`（第 334 行附近）。**爆炸半径大本身就是结论**：`view.effect` / `view.save` 是面板上所有失败事实的唯一来源，谁在「顺手清一下」的位置动它，红的不是一条用例而是一片 —— 这正是本票把清空严格限制在 `adoptProblem` / `adoptNotice` 两位上的理由。

突变代码**没有进入任何提交**：取证后立即还原，`git diff` 确认 `isolated.js` 与 `edcd482` 完全一致（`git hash-object` = `fdbcb42840ffe2af8d5be5e41117dd8095f1284f`）后才提交第 4 条用例。原始日志：`C:\Users\USER\.codex\scratch\t24-mutation.txt`。

### 5.4 绿

```
✔ a refused adoption stops occupying the bottom hint line after the next successful command (4.646ms)
✔ the cancel receipt leaves the bottom hint line after the next successful command (3.7269ms)
✔ an empty-list hint is still a successful command, so it clears the previous cancel receipt (3.6929ms)
✔ a play failure keeps the bottom hint line through the following successful command (4.6871ms)
ℹ tests 46
ℹ pass 46
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 332.2072
```

片 2（修好、三条用例转绿）与片 3（补第 4 条）两次绿都是 46/46，既有 42 条一条没红 —— #21 的取消链路、#17 的被拒说明、#18 的播放失败显示都还在。

## 6. 提交清单

| 提交 | 类型 | 内容 |
| --- | --- | --- |
| `0b1016c` | test（先红） | 三条用例 + `bottomHint` 工具 + `adoptSeedWithEmptyFourth`；45 tests / 42 pass / 3 fail |
| `edcd482` | fix | `command(next, options)` + `keepAdopt`；成功路径清两位；两条选取器命令豁免；`queueTick` 加 `isVoided` 守卫并补清 `adoptNotice`；三处注释 |
| `074d4c1` | test（反向守卫） | 第 4 条用例；配套刻意突变取证（29 pass / 17 fail），突变未入库 |

## 7. 门禁：`npm run test:all`

唯一全份入口，前台跑，`timeoutMs` 600000：

```
npm run test:all 2>&1 | Tee-Object -FilePath C:\Users\USER\.codex\scratch\t24-all.txt
```

跑前三件事：

1. `test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧 SHA-256 相等：`C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`，135544 B（相等已核）。
2. `$env:MOEKOE_TEST_ELECTRON = 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'`。
3. 残留检查：`moekoe-copied-runtime` 路径下进程 0 个、`%TEMP%\moekoe-mv3-fixture-*` 0 个。

结果：

| | tests | pass | fail | cancelled | skipped |
| --- | --- | --- | --- | --- | --- |
| 票面基线（未在本票重跑，见下） | 320 | 307 | 0 | 0 | 13 |
| **本次实测** | **324** | **311** | **0** | **0** | **13** |

`duration_ms 179535.5158`。与票面预期「你加 4 条后应约 324 / 311 / 0 / 13」逐位一致（+4 条用例、+4 条通过，`skipped 13` 与 `fail 0` 不变）。基线数字取自票面记录，本票没有专门在基线提交上重跑全份（重跑会引入一次与本票无关的 3 分钟）；能佐证它的是增量的严格对齐：只有被测文件从 42 条涨到 46 条，其余 17 个测试文件未改。

### 7.1 关于真实客户端

`E:\酷狗音乐概念版\` 的进程在本次全程**允许并存**（跑测试前后各查一次，5 个进程始终在，一个都没碰）。残留检查只针对 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\` 这一个路径，**没有按进程名或路径批量杀过任何进程**。跑后复查同样是 0 / 0。

## 8. 打包

### 8.1 旧包归档

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`（打包前，7n 之后的包） | 63795 | `671B1B2633AEEF22DB80D948CFE07F5D028C03344D1092B232E717F4BC5FCF35` |

已挪到 `C:\Users\USER\.codex\scratch\moekoe-package-archive\moekoe-multi-playlist-1.0.0.after-7n-before-7o.zip`（同字节、同 SHA-256）。该包里 `isolated.js` 的 git blob 是 `5dd54988a372a26ed8af1cfe54caa6e406c9febc`，与基线 `0986b88` 的 `isolated.js` 一致 —— 确认它就是本票改动之前的包，不是更早的。

### 8.2 新包

从 `prototypes/version-adapter` 跑两次（`build-package.mjs` 与 `verify-package.mjs` 都在这个目录下，不在 `mv3-writable/` 下）：

```
node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package
```

| | 字节 | SHA-256 |
| --- | --- | --- |
| 第 1 次 | 64533 | `c9286ab540a5470fb0b14dc20438b82d4a4e656358c8c986252bac2c96292e56` |
| 第 2 次 | 64533 | `c9286ab540a5470fb0b14dc20438b82d4a4e656358c8c986252bac2c96292e56` |

两次一致（可复现：固定 DOS 时间戳、条目名排序、deflate level 9）。

`node verify-package.mjs <新包>`：

```json
{
  "zip": "C:\\Users\\USER\\.codex\\scratch\\moekoe-package\\moekoe-multi-playlist-1.0.0.zip",
  "ok": true,
  "bytes": 64533,
  "topDir": "moekoe-multi-playlist",
  "entries": [
    { "name": "moekoe-multi-playlist/capability-main.js", "size": 28733, "sha256": "5ba75a015743d768aa411cdbb445666fcef2ae93a8b613b48d8c4e7c1d6acb4e" },
    { "name": "moekoe-multi-playlist/isolated.js",        "size": 45167, "sha256": "b6ef108e98b8765bc8888f7f9ce742ab96bc8c2c4dd83bfe5b93dbf226b5288a" },
    { "name": "moekoe-multi-playlist/lists-bundle.js",    "size": 72476, "sha256": "0f1b30b91633b77f86b12156a53deac0dd0e79c591b822ebdb9472f352c6d3df" },
    { "name": "moekoe-multi-playlist/manifest.json",      "size": 783,   "sha256": "fb53bdd25529e644a4e5df18d5cd9f25f466b28b0144a521ca9dc26e63bc1766" },
    { "name": "moekoe-multi-playlist/panel.css",          "size": 12037, "sha256": "1e9ae40661565165760b518c5b4a1279cad364de29a00a8cb2db85acb9bea4db" },
    { "name": "moekoe-multi-playlist/worker.js",          "size": 24129, "sha256": "43bd86b0e6695607000c3553510d2eccf504649851b68819d16e85db53517eaa" }
  ],
  "errors": []
}
```

### 8.3 六条目新旧对照

字节一律取**解包后条目长度（LF 归一）**，不是工作树磁盘字节：`isolated.js` 磁盘 45927 B、包内 45167 B，差的正是 760 个 CRLF。`git blob` 一列用 `git hash-object` 口径（`blob <len>\0` + 内容），可与 `git rev-parse HEAD:<path>` 直接比。

| 条目 | 旧包字节 | 旧包 git blob | 新包字节 | 新包 git blob | HEAD blob | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| `manifest.json` | 783 | `9e6894a0…` | 783 | `9e6894a0…` | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` | 未变 |
| `panel.css` | 12037 | `dbc51102…` | 12037 | `dbc51102…` | `dbc51102960e11badc156e5eed67ae515f4df22a` | 未变 |
| `worker.js` | 24129 | `0a8f89c0…` | 24129 | `0a8f89c0…` | `0a8f89c02d643b2ae5b20f73828c045695a4dc01` | 未变 |
| `lists-bundle.js` | 72476 | `d0c8808e…` | 72476 | `d0c8808e…` | `d0c8808e8b6fb73f83263c6e133d1d7b4919f491` | 未变 |
| `isolated.js` | 43138 | `5dd54988…` | **45167** | **`fdbcb428…`** | `fdbcb42840ffe2af8d5be5e41117dd8095f1284f` | **唯一变化（+2029 B）** |
| `capability-main.js` | 28733 | `a8c7a003…` | 28733 | `a8c7a003…` | `a8c7a003f4c84f96d931d89e55202850a1f612f9` | 未变 |

六条目的新包 git blob **逐条等于** HEAD 的 blob，说明包内容与仓库源码一一对应、没有漏打包或多打包；只有 `isolated.js` 相对旧包变了。整包 63795 → 64533 B（+738，压缩后）。

## 9. 证据分级

| 结论 | 级别 |
| --- | --- |
| 底部提示链的优先级与两个变量的写入点、清理点（§2 的表） | 【源码】读 `isolated.js` 基线逐行核对 |
| 根因是「`adoptProblem` 只有两条清理路径、`adoptNotice` 从不清」 | 【源码】+【隔离】用例在基线上以「那句话还在」打红，直接复现 |
| 修法生效：下一条成功命令清两位、hint 也算成功、两条选取器命令豁免、新选取器清两位 | 【隔离】`node --test test/isolated-panel.test.mjs` 46/46；`npm run test:all` 324/311/0/13 |
| #21 取消链路与 #17 被拒说明未被削弱 | 【隔离】既有 42 条全绿（含 `:1005` 作废应答用例、`:1228` 被拒用例）+ `test/mv3-session.test.mjs:496` |
| 失败事实（`播放失败：…` / `保存失败：…`）不会被顺手清掉 | 【源码】清空只动两个局部变量 +【隔离】第 4 条守卫用例 + §5.3 突变 |
| 真机上「点列表/点歌/刷新/重命名之后那行字消失」 | 【未验证】 |

## 10. 未验证项与已知限制

- **真机未验证**。本票全部证据来自 node 隔离夹具（假 DOM + 真 Worker 存储 + 假 MAIN 能力层）与源码核对，**没有启动也没有操作真实客户端**（`E:\酷狗音乐概念版\` 全程只读存在性检查，5 个进程未动）。用户最初看到的那台 1.7.2 + 插件的现场，本票没有复测。
- 因此「用户点一次列表名之后底部那行字确实消失」这件事，目前只有隔离证据。真机复核的最小步骤：装新包 → 制造一次被拒的整体替换（改队列后立刻确认）→ 看到那句中文 → 点任一列表名 → 底部应为空（或变成该动作自己的提示）。
- 本票没有改「播放失败」的显示时长：`view.effect` 仍会被下一条命令整体替换（`perform(null)` 返回 `null`），所以「播放失败：…」在用户做一次浏览类操作后也会消失。这是**既有行为**，不在本票范围；如果后续要它更持久，需要另一个状态位，不能靠清空逻辑顺带实现。
- `skipped 13` 全部是既有的、需要真实 Electron 环境的用例，与票面基线同数，本票没有新增跳过。
- 面板外观（`panel.css`）未动；提示行的**内容**会变短（不再常驻），但这属于本票要的效果，不是样式变更。

## 11. 移交

- 新包产物：`C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`（64533 B，SHA-256 `c9286ab5…`），`verify-package` `ok: true / errors: []`。按项目范围**没有安装到任何客户端**，也没有生成发布包。
- 旧包留档：`C:\Users\USER\.codex\scratch\moekoe-package-archive\moekoe-multi-playlist-1.0.0.after-7n-before-7o.zip`（63795 B，`671B1B26…`）。
- 工作树：`implement/ticket-24` @ `074d4c1`，`git status` 干净，未 push、未建 PR、未做任何 `gh` 写操作、未关票。
- 下一步建议：把真机复核（§10 的第一条）并入 #7 的实机轮次；若复核发现「点歌之后」仍有一帧残留，再单独开票，不要在清空逻辑里加特例。

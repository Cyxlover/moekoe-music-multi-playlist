# #25（7q）两行文字：结果行随成功命令清空、失败提示只被同类结果替换

- 票：#25（`Cyxlover/moekoe-music-multi-playlist`）
- 工作树：`C:\Users\USER\.codex\worktrees\moekoe-ticket-25\MoeKoe Music plugin`
- 分支：`implement/ticket-25`，基线 `308f43f`（=`integration/multi-playlist` tip，开工时 `git merge` 为 `Already up to date.`）
- 提交：`2fb8c92`（六条用例先红 + 命名清算 + 假阳性守卫改写）、`7a518b7`（修复）
- 改动范围：`mv3-writable/isolated.js`、`test/isolated-panel.test.mjs` 两个文件（`panel.css` 未改，理由见 §2.6）

## 1 问题与真机现场

### 1.1 面板里有两行会被误认为「同一件事」

`mv3-writable/isolated.js:94` 的 DOM 追加顺序决定了两行的身份：

```
box.append(label, hint, rows, songs, nameInput, renameButton, refreshButton, output, collapseButton, handle, adoptBox);
```

- `hint` 是 `children[1]`，样式 `.moekoe-panel__hint`，位置是**标题下第二行**（`panel.css:35-42` 的 grid 第二行 `"hint hint"`）。
- `output` 是 `children[7]`，样式 `.moekoe-panel__output`，grid 区域是**最后一行**（`panel.css:35-42` 网格模板的最后一项 `"output output";`，在第 42 行）。

命名的历史包袱：`test/isolated-panel.test.mjs` 里曾有一个助手叫 `bottomHint`，读的却是 `children[1]`（真正的第二行）。「bottom」指的是面板底部那行，读的却是标题下那行 —— 下面 §1.3 的假阳性就是被这个错位喂出来的。

### 1.2 真机现场（引自 `docs/validation/ticket-7p-real-round3.md` D 节）

D.2 的实测 rect（同一块面板，两行相距 256 px）：

| 行 | rect | 当场内容 |
| --- | --- | --- |
| `hint` | `[1170,529,333,18]` | `已取消同步` |
| `output` | `[1170,785,333,18]` | `宿主队列已变化，已取消本次同步；请重新选择列表` |

截图：`C:\Users\USER\.codex\scratch\moekoe-7p-shots\d-output-visible.png`（对应 `d-picker-1.png` → `d-reject.png` → `d-after-success.png` 这条链路）。

D.1 的链路里，「被拒」当下两行确实都在说那句中文（这是当时的**有意**设计：状态行给出状态，结果行给出这次命令的结果）；随后点列表名（一次**成功**的浏览命令）后，`d-after-success.png` 里 `hint` 已经空了 —— 但面板最底下那行**仍然留着那句拒绝说明**，一直留到下一次失败或者重开面板。

D.3 的 `d-persist.mjs` 原始输出证明了第二个缺陷：一次失败的播放之后点「刷新」（成功命令），hint 变空、`dataset.view.effect` 变 `null`，「播放失败：…」这句**永久消失**，可那次失败的事实一次都没有被新的播放结果覆盖过。

### 1.3 三个具体缺陷（逐个对应到代码）

1. **成功路径从不碰 `output`**。旧 `command()` 只在 `result.ok !== true` 时写 `output.textContent = readable(result)`（旧 `:358-363`，现 `:371`）；成功路径从 `:364` 起整体替换 `view` 就结束了。于是「被拒说明」是唯一一类会永久驻留的结果行文案。
2. **失败提示被任何一条成功命令冲掉**。旧 `paint()` 的提示链只读 `view.effect`，而 `:366`（现 `:393`）的 `view = { ...result, effect: await perform(requested) };` 对**每条**成功命令都整体替换 `view` —— 而浏览/刷新/排序/重命名/移除/清空/选取器这些命令返回的结果里根本没有 `effect` 字段（`isolated-lists.mjs` 只有 `choose` 与 `resume` 会带 `effect`，见 `isolated-lists.mjs:221-240`），`perform(undefined)` 返回 `null`，于是 `view.effect` 一律变 `null`。`:334-340` 注释承诺的「失败与保存失败是持久事实」在播放这一类上并不成立。
3. **测试假阳性**。旧用例 `a play failure keeps the bottom hint line through the following successful command`（旧 `:1367-1389`）第二次点的是**另一首歌**，而夹具让它**照样播放失败**：`view.effect.kind` 仍是 `'failed'`，提示自然还在。它读的是 `bottomHint`（= `children[1]`），也从来没检查过 `children[7]`。这条守卫从未覆盖「真正成功的非播放命令之后」。

## 2 两行文字的职责表与设计决定

### 2.1 职责表（本票钉下来的契约）

| 行 | DOM | 语义 | 什么时候必须为空 | 什么时候必须非空 |
| --- | --- | --- | --- | --- |
| `hint` | `children[1]` | **状态**：跨命令成立的持久事实（播放失败、保存失败）与选取器/导入的一次性回执 | 没有任何待说的事实 | `播放失败：…` 活到下一次**播放尝试**出结果；`保存失败：…` 活到下一次保存出结果；`已取消同步` / `已同步到列表 N` 只在它自己那一轮 |
| `output` | `children[7]` | **最近一次命令的直接结果** | 该命令成功（含终态失败被下一次成功命令覆盖） | 该命令失败，且必须是可读中文（不含 `{`、`}`、裸「拒绝同步」） |

例外（沿用 7o 的结论，本票不改）：终态失败 `列表读取失败：…`（`isolated.js:748`）与菜单错误（`isolated.js:720`）写在 `command()` 之外，属于「这块面板整体读不出来」，会一直留着，只在下一次成功命令把它清掉 —— 这恰好符合「最近一次命令的直接结果」。

### 2.2 决定一：`output` 的写入统一收进 `command()`

成功路径新增 `output.textContent = '';`（`isolated.js:383`），失败路径保持 `output.textContent = readable(result)`（`:371`）。理由：结果行只有一个写者，才不会出现「某一类命令想不起来清」这种漏。

### 2.3 决定二：`playProblem` 单独存一份，不去改 `view.effect` / `view.save` 的语义

新增模块状态 `let playProblem = '';`（`:272`），`paint()` 的提示链改成（`:343-351`）：

```js
const failed = view.effect && view.effect.kind === 'failed'
  ? String(view.effect.error ?? '未知原因')
  : playProblem;
```

`command()` 里只有真的发生了一次播放尝试才替换它（`:388-392`）：

```js
if (requested && requested.kind === 'play') {
  playProblem = effect && effect.kind === 'failed' ? String(effect.error ?? '未知原因') : '';
}
```

为什么不是「让 `view.effect` 跨命令留着」：`persist` 出来的 `box.dataset.view`（`:390-394` 旧、现 `:395-399`）里 `effect` 字段是**本轮命令**的结果，测试与真机脚本都按这个语义读（`d-persist.mjs` 就读它）。把上一轮的失败塞回 `view.effect` 会让「这次命令做了什么」和「历史上出过什么事」混成一个字段，`dataset.view` 的形状与含义都变了。所以：**`view.effect` 保持「这一轮」，持久事实另开一格**。

### 2.4 决定三：`effect.kind === 'hint'`（空列表）不算一次播放尝试

`resume` 在列表为空时返回 `{ kind: 'hint', hint: … }`（`isolated-lists.mjs:238`），它**根本没走到宿主**。所以它既不清掉上一条播放失败，也不覆盖它 —— 上一次「播放失败」的事实仍然成立。只有 `kind === 'play'`（真的把歌交给宿主）才算一次尝试。

### 2.5 决定四：`保存失败` 不需要这份缓存

会话层 `adapter.mjs` 的 `saveError` 对同一账号本来就是粘性的：`:188` `let saveError = null;`，`:235` 只有同账号下一次成功保存才清，`:248-250` 失败时写入，`:308` `status()` 每次都照实带出来。所以 `view.save` 天然跨命令存活，刷新/浏览都冲不掉它（既有用例 `a save the worker refuses is shown on the panel` 与新增用例 ⑤ 都钉着这一点）。再加一份缓存就是重复状态，反而会引入两个真相。

### 2.6 决定五：`panel.css` 未改

`.moekoe-panel__output` 已有 `max-height: 3em`（`panel.css:228-238`）与 `:empty { display:none }`（`:240-242`）。清空成 `''` 之后这一行自动不占位，不需要新的样式规则。这也是本票没有动 CSS 的原因。

### 2.7 决定六：`hint` 的优先级与 #24 的 `keepAdopt` 一个字没改

提示链的顺序（失败 > 保存失败 > 选取器刚给出的结果 > 首次导入）与 `keepAdopt` 的清空时机（`isolated.js:388` 的 `if (!keepAdopt) { adoptProblem = ''; adoptNotice = ''; }`）都保持原样。#24 的语义是「选取器刚给出的回执必须活到它自己那一轮结束」，本票只动了 `output` 与「失败事实在哪存」，与它正交。

## 3 六条测试的红 → 绿

新增/改写的用例全部在 `prototypes/version-adapter/test/isolated-panel.test.mjs`（助手 `hintOf`/`outputOf` 在 `:1305-1306`）。

| # | 用例（含行号） | 先红？ | 红原文 |
| --- | --- | --- | --- |
| ① | `a refusal line in the output row is cleared by the next successful command`（`:1475`） | **红** | `AssertionError [ERR_ASSERTION]: 成功命令之后结果行必须清空，不许留着上一次的拒绝说明` / `+ actual - expected` / `+ '宿主队列已变化，已取消本次同步；请重新选择列表'` / `- ''`（`:1489:10`） |
| ② | `the output row explains a refusal in readable Chinese`（`:1493`） | 绿（旧代码本就满足） | — |
| ③ | `a play failure survives a successful command that is not a play`（`:1395`） | **红** | `AssertionError [ERR_ASSERTION]: 普通成功命令不许把「播放失败：…」清掉` / `+ actual - expected` / `+ ''` / `- '播放失败：在线接口不可用：宿主请求失败（net::ERR_INTERNET_DISCONNECTED）'`（`:1411:10`） |
| ④ | `a play failure goes away once a later play really starts`（`:1414`） | 绿（旧代码本就满足） | — |
| ⑤ | `a save failure survives a successful command and goes away after a real save`（`:1429`） | 绿（旧代码本就满足） | — |
| ⑥ | `the picker keeps its own notice inside the same round`（`:1450`） | 绿（#24 语义本就正确） | — |

红原文取自提交 `2fb8c92` 之后、修复 `7a518b7` 之前的运行：`node --test test/isolated-panel.test.mjs` → `tests 51 / pass 49 / fail 2`，两条都是 `AssertionError`（不是语法错）。

**②④⑤⑥ 在基线上没有红，必须说清楚为什么，以及为什么还值得留：**

- ②：失败路径原本就一直写 `readable(result)`，所以「失败时结果行是可读中文」本来就成立。它留在这里是为了钉住**修复不会把这条路改坏**（比如把结果行改成吐 JSON —— 见 §4 的变异 E），以及钉住「不许出现 `{`/`}`/裸『拒绝同步』」。
- ④：「下一次播放成功就让提示消失」在旧代码里靠 `view` 整体替换**恰好**成立。可它和 ③ 是一对张力：把 ③ 修好（失败要跨命令存活）最容易顺手把 ④ 弄坏（失败永远不清）。变异 C 就证明了 ④ 会红。
- ⑤：`saveError` 在会话层粘性，`view.save` 天然跨命令存活。它钉住的是「未来谁把 `playProblem` 的思路照搬给保存、反而把 `view.save` 短路掉」这类回退 —— 变异 D 证明它会红。
- ⑥：#24 的 `keepAdopt` 本来就对。它作为**反向守卫**存在：本票所有改动都不许把「选取器刚给出的回执」提前清掉 —— 变异 F 证明它会红。

四条「无红」用例的反向证据由 §4 的补充变异补齐，而不是靠事后编造红字。

绿证据：修复后 `node --test test/isolated-panel.test.mjs` → **tests 51 / pass 51 / fail 0 / skipped 0**（含 #18/#21/#23/#24 的全部既有用例）。

## 4 变异实验

全部变异在**仓库外**的整份拷贝上做（`C:\Users\USER\.codex\scratch\t25v\prototypes\version-adapter`，跑完即删；仓库工作树全程 `git status --porcelain` 为空），每次只改一处，跑 `node --test test/isolated-panel.test.mjs`。

### 4.1 票面要求的两条

| 变异 | 内容 | 结果 |
| --- | --- | --- |
| **M1** | 删掉 `command()` 成功路径的 `output.textContent = '';` | `tests 51 / pass 50 / fail 1` → 红：`a refusal line in the output row is cleared by the next successful command`，`AssertionError: 成功命令之后结果行必须清空，不许留着上一次的拒绝说明` |
| **M2** | 整段删掉 `if (requested && requested.kind === 'play') { playProblem = … }` | `tests 51 / pass 50 / fail 1` → 红：`a play failure survives a successful command that is not a play`，`AssertionError: 普通成功命令不许把「播放失败：…」清掉` |

M2 没有连带打红 ④ —— 因为删掉更新块后 `playProblem` 恒为 `''`，④ 退回旧行为（成功播放本来就会整体替换 `view`）。这条张力由变异 C 单独覆盖。

### 4.2 补充变异（为 ②④⑤⑥ 补上「它会红」的证据）

| 变异 | 内容 | 被打红的用例 | 断言原文 |
| --- | --- | --- | --- |
| A | 同 M1（在仓库内做的等价实验） | ① | 成功命令之后结果行必须清空，不许留着上一次的拒绝说明 |
| B | `paint()` 的 `: playProblem;` 改成 `: '';`（失败持久期退回「只读本轮 `view.effect`」） | ③ | 普通成功命令不许把「播放失败：…」清掉 |
| C | 播放成功后不清 `playProblem`（只在失败时赋值） | ④ | 下一次播放成功之后，上一条「播放失败：…」必须消失 |
| D | 摘掉提示链里的 `保存失败：` 分支 | ⑤ + 既有 `a save the worker refuses is shown on the panel` | 保存失败要当场说出来 / 保存失败必须显示 |
| E | 失败路径 `output.textContent = readable(result)` 改成 `JSON.stringify(result)` | ② + ① + 既有 `a refused adoption is explained in Chinese…` | 结果行要看见「宿主队列已变化」这句人话 / 被拒的当下结果行要显示可读原因 / 用户文案里不许出现 JSON |
| F | `if (!keepAdopt) {` 改成 `if (true) {`（选取器回执立刻被清） | ⑥ + 7 条 #24/#21 既有用例 | 选取器刚给出的回执必须在自己那一轮里就在（#24 keepAdopt），`'' !== '已取消同步'` |

## 5 全量回归

| 时点 | tests | pass | fail | skip | 命令 |
| --- | --- | --- | --- | --- | --- |
| 基线 `308f43f` | 324 | 311 | 0 | 13 | `npm run test:all` |
| 本票 `7a518b7` | **329** | **316** | **0** | **13** | `npm run test:all`（前台，`duration_ms` 206603.4664） |

差值 `+5 / +5 / 0 / 0`，来源单一：`test/isolated-panel.test.mjs` 从 **46** 条变 **51** 条。新增 6 条用例（①②④⑤⑥ 新增、③ 是就地改写旧假阳性守卫），删除 1 条（旧假阳性守卫本体）→ 净 +5。

删除那一笔的理由（票面要求逐条说明）：旧用例 `a play failure keeps the bottom hint line through the following successful command` 断言「第二条命令之后提示还在」，可第二条命令点的是**另一首歌且夹具仍让播放失败**，`view.effect.kind` 仍是 `'failed'`；它读的还是 `children[1]` 而非结果行。它证明的是「播放又失败一次，提示当然还在」，与标题声称的「成功命令之后」无关。改写后的 ③ 把第二条命令换成点「刷新」（该次 `view.effect === null`），并断言 `dataset.view.effect.kind !== 'failed'`。

跑门禁前的前置动作：`test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧核对 `135544 B` / `C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`；`moekoe-copied-runtime` 下无残留 electron 进程、`%TEMP%` 下无 `moekoe-mv3-fixture-*`。

## 6 生成物与打包对照

`isolated.js` 是 `PACKAGE_ENTRIES` 里的第三个业务条目，所以本票必须重打包。

| 包 | 字节 | SHA-256 |
| --- | --- | --- |
| 旧包（7p 后） | 64533 | `C9286AB540A5470FB0B14DC20438B82D4A4E656358C8C986252BAC2C96292E56` |
| 新包（本票） | **65371** | **`080406F4D32DF224E752D1968671BEA8DE19695089109A16009CB92D589EF5B8`** |

- 旧包已归档：`C:\Users\USER\.codex\scratch\moekoe-package-archive\after-7p-before-7q.zip`（64533 B，与上表同哈希）。
- 构建：在 `prototypes/version-adapter` 下 `node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package`。同一 HEAD 连跑两次，两次 SHA-256 相同（`080406F4…5B8`），构建可复现。
- `node verify-package.mjs <zip>` → `"ok": true`，`"bytes": 65371`，`"errors": []`，`topDir: moekoe-multi-playlist`。

六条目逐字节对照（包内解压后的条目长度 **vs** `git cat-file blob HEAD:prototypes/version-adapter/mv3-writable/<file>`；长度取解压后字节数，不取工作树磁盘字节 —— 工作树是 CRLF，会比 blob 多出与行数相等的字节）：

| 条目 | 包内长度 | 包内 blob | `HEAD:` blob | 结论 |
| --- | --- | --- | --- | --- |
| `manifest.json` | 783 | `9e6894a09a7a…` | `9e6894a09a7a…` | SAME |
| `panel.css` | 12037 | `dbc51102960e…` | `dbc51102960e…` | SAME |
| `worker.js` | 24129 | `0a8f89c02d64…` | `0a8f89c02d64…` | SAME |
| `lists-bundle.js` | 72476 | `d0c8808e8b6f…` | `d0c8808e8b6f…` | SAME |
| `isolated.js` | 47577 | `3df382b1bb06…` | `3df382b1bb06…` | SAME |
| `capability-main.js` | 28733 | `a8c7a003f4c8…` | `a8c7a003f4c8…` | SAME |

（blob 值按 `sha1("blob <len>\0" + bytes)` 现算，与 `git rev-parse HEAD:<path>` 比对；六条全 SAME 说明包内字节就是提交里的字节。）

`panel.css` 与 `lists-bundle.js` 长度与 7p 时相同 —— 本票没有改它们，符合预期。

## 7 未验证边界与已知限制

1. **本票是隔离验证，真机的 `output` 清空时机、长时播放中的提示行为、以及 `playProblem` 在真实断网反复失败下的表现未复验，由后续真机任务做。** 本票所有结论来自隔离环境（真 Worker + 假 DOM + 假 MAIN 能力层）；7p 的 D 节说明隔离层能复现这两处缺陷，但「清空之后真机上的视觉跳动、`output` 从占位变成 `:empty` 的过程是否引起面板高度抖动」没有截图为证。
2. `bottomHint` → `hintOf` 的改名只是**命名纠正**，读的仍是 `children[1]`；同时新增 `outputOf` 读 `children[7]`。没有任何断言的语义被顺手改动（这一点由「改名前后的同一批 #24 断言全绿」支撑）。
3. 票面「同一句话不许同时在 `hint` 与 `output` 出现」与 #24 的既有断言（被拒当下 `hint` 必须含那句 `STALE_ADOPT`）直接冲突。本票**没有**执行这一条：`confirmAdopt` 的失败分支仍把同一句写进 `hint`（`adoptProblem`）与 `output`（`readable(result)`）。理由是 #24 的语义（状态行说清状态、选取器结果自己那一轮必须可读）与真机 D.1 的行为一致，改掉它属于跨票范围。见收尾报告第 8 项，交主代理裁决。
4. 空列表 `resume`（`kind:'hint'`）不清 `playProblem` 是**有意**的，但这条只由 ③④ 的间接断言覆盖，没有专门的用例断言「空列表提示之后播放失败仍在」。若后续有人改 `resume` 的返回形状，这里最薄。
5. 本票没有改 `panel.css`（§2.6），所以「结果行为空时不留白」依赖的是既有的 `:empty { display:none }`，未在真机复验其渲染。

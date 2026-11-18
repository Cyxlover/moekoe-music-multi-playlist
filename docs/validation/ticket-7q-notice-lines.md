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

1. **成功路径从不碰 `output`**。旧 `command()` 只在 `result.ok !== true` 时写 `output.textContent = readable(result)`（旧 `:358-363`，现 `:389`）；成功路径从 `:364` 起整体替换 `view` 就结束了。于是「被拒说明」是唯一一类会永久驻留的结果行文案。
2. **失败提示被任何一条成功命令冲掉**。旧 `paint()` 的提示链只读 `view.effect`，而 `:366`（现 `:411`）的 `view = { ...result, effect: await perform(requested) };` 对**每条**成功命令都整体替换 `view` —— 而浏览/刷新/排序/重命名/移除/清空/选取器这些命令返回的结果里根本没有 `effect` 字段（`isolated-lists.mjs` 只有 `choose` 与 `resume` 会带 `effect`，见 `isolated-lists.mjs:221-240`），`perform(undefined)` 返回 `null`，于是 `view.effect` 一律变 `null`。`:334-340` 注释承诺的「失败与保存失败是持久事实」在播放这一类上并不成立。
3. **测试假阳性**。旧用例 `a play failure keeps the bottom hint line through the following successful command`（旧 `:1367-1389`）第二次点的是**另一首歌**，而夹具让它**照样播放失败**：`view.effect.kind` 仍是 `'failed'`，提示自然还在。它读的是 `bottomHint`（= `children[1]`），也从来没检查过 `children[7]`。这条守卫从未覆盖「真正成功的非播放命令之后」。

## 2 两行文字的职责表与设计决定

### 2.1 职责表（本票钉下来的契约）

| 行 | DOM | 语义 | 什么时候必须为空 | 什么时候必须非空 |
| --- | --- | --- | --- | --- |
| `hint` | `children[1]` | **状态**：跨命令成立的持久事实（播放失败、保存失败）与选取器/导入的一次性回执 | 没有任何待说的事实 | `播放失败：…` 活到下一次**播放尝试**出结果；`保存失败：…` 活到下一次保存出结果；`已取消同步` / `已同步到列表 N` 只在它自己那一轮 |
| `output` | `children[7]` | **最近一次命令的直接结果** | 该命令成功（含终态失败被下一次成功命令覆盖） | 该命令失败，且必须是可读中文（不含 `{`、`}`、裸「拒绝同步」） |

例外（沿用 7o 的结论，本票不改）：终态失败 `列表读取失败：…`（`isolated.js:778`）与菜单错误（`isolated.js:750`）写在 `command()` 之外，属于「这块面板整体读不出来」，会一直留着，只在下一次成功命令把它清掉 —— 这恰好符合「最近一次命令的直接结果」。

### 2.2 决定一：`output` 的写入统一收进 `command()`

成功路径新增 `output.textContent = '';`（`isolated.js:401`），失败路径保持 `output.textContent = readable(result)`（`:389`）。理由：结果行只有一个写者，才不会出现「某一类命令想不起来清」这种漏。

### 2.3 决定二：`playProblem` 单独存一份，不去改 `view.effect` / `view.save` 的语义

新增模块状态 `let playProblem = '';`（`:272`），`paint()` 的提示链改成（`:343-351`）：

```js
const failed = view.effect && view.effect.kind === 'failed'
  ? String(view.effect.error ?? '未知原因')
  : playProblem;
```

`command()` 里只有真的发生了一次播放尝试才替换它（`:408-410`）：

```js
if (requested && requested.kind === 'play') {
  playProblem = effect && effect.kind === 'failed' ? String(effect.error ?? '未知原因') : '';
}
```

为什么不是「让 `view.effect` 跨命令留着」：`persist` 出来的 `box.dataset.view`（`:390-394` 旧、现 `:435-439`）里 `effect` 字段是**本轮命令**的结果，测试与真机脚本都按这个语义读（`d-persist.mjs` 就读它）。把上一轮的失败塞回 `view.effect` 会让「这次命令做了什么」和「历史上出过什么事」混成一个字段，`dataset.view` 的形状与含义都变了。所以：**`view.effect` 保持「这一轮」，持久事实另开一格**。

### 2.4 决定三：`effect.kind === 'hint'`（空列表）不算一次播放尝试

`resume` 在列表为空时返回 `{ kind: 'hint', hint: … }`（`isolated-lists.mjs:235`），它**根本没走到宿主**。所以它既不清掉上一条播放失败，也不覆盖它 —— 上一次「播放失败」的事实仍然成立。只有 `kind === 'play'`（真的把歌交给宿主）才算一次尝试。

### 2.5 决定四：`保存失败` 不需要这份缓存

会话层 `adapter.mjs` 的 `saveError` 对同一账号本来就是粘性的：`:188` `let saveError = null;`，`:235` 只有同账号下一次成功保存才清，`:248-250` 失败时写入，`:308` `status()` 每次都照实带出来。所以 `view.save` 天然跨命令存活，刷新/浏览都冲不掉它（既有用例 `a save the worker refuses is shown on the panel` 与新增用例 ⑤ 都钉着这一点）。再加一份缓存就是重复状态，反而会引入两个真相。

### 2.6 决定五：`panel.css` 未改

`.moekoe-panel__output` 已有 `max-height: 3em`（`panel.css:228-237`）与 `:empty { display:none }`（`:240-242`）。清空成 `''` 之后这一行自动不占位，不需要新的样式规则。这也是本票没有动 CSS 的原因。

### 2.7 决定六：`hint` 的优先级与 #24 的 `keepAdopt` 一个字没改

提示链的顺序（失败 > 保存失败 > 选取器刚给出的结果 > 首次导入）与 `keepAdopt` 的清空时机（`isolated.js:433` 的 `if (!keepAdopt) { adoptProblem = ''; adoptNotice = ''; }`）都保持原样。#24 的语义是「选取器刚给出的回执必须活到它自己那一轮结束」，本票只动了 `output` 与「失败事实在哪存」，与它正交。

## 3 六条测试的红 → 绿

新增/改写的用例全部在 `prototypes/version-adapter/test/isolated-panel.test.mjs`（助手 `hintOf`/`outputOf` 在 `:1341-1342`；第一轮时在 `:1305-1306`，此后各轮夹具与用例增加把它推到现位置）。

| # | 用例（含行号） | 先红？ | 红原文 |
| --- | --- | --- | --- |
| ① | `a refusal line in the output row is cleared by the next successful command`（`:1511`） | **红** | `AssertionError [ERR_ASSERTION]: 成功命令之后结果行必须清空，不许留着上一次的拒绝说明` / `+ actual - expected` / `+ '宿主队列已变化，已取消本次同步；请重新选择列表'` / `- ''`（`:1525:10`） |
| ② | `the output row explains a refusal in readable Chinese`（`:1529`） | 绿（旧代码本就满足） | — |
| ③ | `a play failure survives a successful command that is not a play`（`:1431`） | **红** | `AssertionError [ERR_ASSERTION]: 普通成功命令不许把「播放失败：…」清掉` / `+ actual - expected` / `+ ''` / `- '播放失败：在线接口不可用：宿主请求失败（net::ERR_INTERNET_DISCONNECTED）'`（`:1447:10`） |
| ④ | `a play failure goes away once a later play really starts`（`:1450`） | 绿（旧代码本就满足） | — |
| ⑤ | `a save failure survives a successful command and goes away after a real save`（`:1465`） | 绿（旧代码本就满足） | — |
| ⑥ | `the picker keeps its own notice inside the same round`（`:1486`） | 绿（#24 语义本就正确） | — |

红原文取自提交 `2fb8c92` 之后、修复 `7a518b7` 之前的运行：`node --test test/isolated-panel.test.mjs` → `tests 51 / pass 49 / fail 2`，两条都是 `AssertionError`（不是语法错）。

**②④⑤⑥ 在基线上没有红，必须说清楚为什么，以及为什么还值得留：**

- ②：失败路径原本就一直写 `readable(result)`，所以「失败时结果行是可读中文」本来就成立。它留在这里是为了钉住**修复不会把这条路改坏**（比如把结果行改成吐 JSON —— 见 §4 的变异 E），以及钉住「不许出现 `{`/`}`/裸『拒绝同步』」。
- ④：「下一次播放成功就让提示消失」在旧代码里靠 `view` 整体替换**恰好**成立。可它和 ③ 是一对张力：把 ③ 修好（失败要跨命令存活）最容易顺手把 ④ 弄坏（失败永远不清）。变异 C 就证明了 ④ 会红。
- ⑤：`saveError` 在会话层粘性，`view.save` 天然跨命令存活。它钉住的是「未来谁把 `playProblem` 的思路照搬给保存、反而把 `view.save` 短路掉」这类回退 —— 变异 D 证明它会红。
- ⑥：#24 的 `keepAdopt` 本来就对。它作为**反向守卫**存在：本票所有改动都不许把「选取器刚给出的回执」提前清掉 —— 变异 F 证明它会红。

四条「无红」用例的反向证据由 §4 的补充变异补齐，而不是靠事后编造红字。

绿证据：修复后 `node --test test/isolated-panel.test.mjs` → **tests 51 / pass 51 / fail 0 / skipped 0**（含 #18/#21/#23/#24 的全部既有用例）。

### 3.1 补记（第二轮）：抛异常路径 —— 桥不应答时两行都得说话

上面六条覆盖的是 `result.ok !== true`（`isolated.js:387`）与成功路径（`:401`）。合入后的代码审查指出还有第三条路没管：`command()` 的 `catch` 以前只写 `box.dataset.view` 就 `return`（不写结果行、不 `paint()`、不动 `playProblem`）。桥 5 秒不应答时（`capability()` 里 `reject(new Error('bridge timeout'))`，`isolated.js:142-150`），用户点歌后看到的是「点了歌，然后什么都没发生」：结果行被成功路径清成空、状态行停在上一条、高亮不动 —— 同一类「失败了却不说话」，只是走的是异常而不是 `ok:false`。

改法（提交 `35df86d`，`isolated.js:441-457`）：catch 里补三件事 —— `output.textContent = '操作失败：' + reasonOf(error)`；真播放尝试时 `playProblem = reason`，让状态行也说「播放失败：…」；`if (view) paint()`。`reasonOf` 把 `bridge timeout` 翻成「与页面通信超时，请刷新页面后重试」，其它异常只取 `message` 并剥掉 `{`/`}`/`"`（不把异常对象或 JSON 塞给用户）。`box.dataset.view` 的 `{ok:false,error}` 形状一个字没改。`requested` 提到 `try` 外声明（`let requested = null;`），catch 才看得见这一轮想做什么。

| # | 用例（含行号） | 先红？ | 红原文 |
| --- | --- | --- | --- |
| ⑦ | `a bridge that never answers a play says so on both lines instead of going silent`（`:1551`） | **红** | `AssertionError [ERR_ASSERTION]: 桥不应答必须给用户一句话，而不是把结果行留成空` / `false !== true` / `at TestContext.<anonymous> (...test/isolated-panel.test.mjs:1542:10)` |

红是提交 `03504a4` 之后、修复 `35df86d` 之前的运行：`tests 52 / pass 51 / fail 1`，是断言失败而不是语法错。绿：修复后 `tests 52 / pass 52 / fail 0`。红原文里的 `:1542:10` 是 `03504a4` 当时的行号；该用例后来补了两行（点歌前的存档快照），现行 HEAD 里同一条断言在 `:1565`。

怎么在夹具里造出「桥超时」而不用真等六秒：`panel({ dropPlay: true })` 让 `answer()` 跳过这一条 `play` 请求（请求被吞、不记 `plays`、永不 responde）；`runTimers()` 又故意只跑 `ms < 5000` 的定时器（`BRIDGE_TIMEOUT_MS = 5000`），所以另加 `runBridgeTimeouts()` 显式跑掉已经排到 5s 的那一个。整条用例约 10ms。

用例断言不只看「有字」：超时前 `outputOf === ''`（不许提前编文案）；超时后 `outputOf` 以 `操作失败：` 开头、含「与页面通信超时」、不含 `{`/`}`/`"`；`hintOf` 含「播放失败：」；`view(ui.box).ok === false` 且 `error` 是字符串；存档与点歌前的快照 `deepEqual`（没送达的播放不许改存档）；`ui.plays` 为空。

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

### 4.3 第二轮（异常路径）的变异

| 变异 | 内容 | 被打红的用例 | 断言原文 |
| --- | --- | --- | --- |
| M3 | 删掉 catch 里的 `output.textContent = '操作失败：' + reason;` | ⑦ | `桥不应答必须给用户一句话，而不是把结果行留成空` |
| M4 | 删掉 catch 里的 `if (view) paint();` | ⑦ | `这是一次播放尝试，状态行也要说实话：""` |
| M5 | 删掉 catch 里的 `if (requested && requested.kind === 'play') playProblem = reason;` | ⑦ | `这是一次播放尝试，状态行也要说实话：""` |

三次都是 `tests 52 / pass 51 / fail 1`，只打红 ⑦ 一条，说明这三件事各自都被用例钉住了（去掉任何一件，用户看到的都会少一句话）。

M4 第一次跑法有误，记下来免得复算的人困惑：`.Replace('if (view) paint();', '')` 在整份文件里命中**两处**（`result.ok !== true` 分支与 catch），连带打红 #24 的两条（`__hint 要写清一句话`、`被拒的当下要把话说清楚`），成了 `pass 49 / fail 3`。改用唯一锚点（连同上一行 `if (requested && …) playProblem = reason;` 一起匹配）只删 catch 那一次，才只剩 ⑦ 一条 —— 上表记的就是这次。

## 5 全量回归

| 时点 | tests | pass | fail | skip | 命令 |
| --- | --- | --- | --- | --- | --- |
| 基线 `308f43f` | 324 | 311 | 0 | 13 | `npm run test:all` |
| 本票 `7a518b7` | **329** | **316** | **0** | **13** | `npm run test:all`（前台，`duration_ms` 206603.4664） |
| 本票第二轮 `35df86d` | **330** | **317** | **0** | **13** | `npm run test:all`（前台，`duration_ms` 190464.9005） |
| 本票第四轮 `d095f58` | **333** | **320** | **0** | **13** | `npm run test:all`（前台，`duration_ms` 181803.9898） |

第四轮相对第二轮 `+3 / +3 / 0 / 0`，来源单一：`test/isolated-panel.test.mjs` 从 **52** 条变 **55** 条（§8 的三条异常路径用例）。

第二轮相对第一轮 `+1 / +1 / 0 / 0`，来源单一：`test/isolated-panel.test.mjs` 从 **51** 条变 **52** 条（§3.1 的 ⑦）。

第一轮的差值 `+5 / +5 / 0 / 0`，来源单一：`test/isolated-panel.test.mjs` 从 **46** 条变 **51** 条。新增 6 条用例（①②④⑤⑥ 新增、③ 是就地改写旧假阳性守卫），删除 1 条（旧假阳性守卫本体）→ 净 +5。

相对基线 `308f43f`（324 / 311 / 0 / 13）总计 `+6 / +6 / 0 / 0`，与「新增 6 条、改写 1 条」对得上：51 条里含 6 条新增，52 条里再含 1 条新增；删除的那条旧守卫被 ③ 顶替，所以总数净增 6。

删除那一笔的理由（票面要求逐条说明）：旧用例 `a play failure keeps the bottom hint line through the following successful command` 断言「第二条命令之后提示还在」，可第二条命令点的是**另一首歌且夹具仍让播放失败**，`view.effect.kind` 仍是 `'failed'`；它读的还是 `children[1]` 而非结果行。它证明的是「播放又失败一次，提示当然还在」，与标题声称的「成功命令之后」无关。改写后的 ③ 把第二条命令换成点「刷新」（该次 `view.effect === null`），并断言 `dataset.view.effect.kind !== 'failed'`。

跑门禁前的前置动作：`test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧核对 `135544 B` / `C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`；`moekoe-copied-runtime` 下无残留 electron 进程、`%TEMP%` 下无 `moekoe-mv3-fixture-*`。

## 6 生成物与打包对照

`isolated.js` 是 `PACKAGE_ENTRIES` 里的第三个业务条目，所以本票必须重打包。

| 包 | 字节 | SHA-256 |
| --- | --- | --- |
| 旧包（7p 后） | 64533 | `C9286AB540A5470FB0B14DC20438B82D4A4E656358C8C986252BAC2C96292E56` |
| 第一轮（`7a518b7`） | 65371 | `080406F4D32DF224E752D1968671BEA8DE19695089109A16009CB92D589EF5B8` |
| **第二轮（`35df86d`）** | 66137 | `3FFAF91082711CB7BF1F3DB0D18522AB6493227AEDFA6F0551DAC71AC3693C6B` |
| 第四轮（`d095f58`） | 66395 | `038B9B24CECA3E8D6885E17CD9F5E5578CB6FC8CF088DEC205CA4FE63151EAB1` |
| **第五轮（`e66d2bd`，现行）** | **66521** | **`2AAB7C5E26587C681D29D9DFDF12791311B7C69D17E9BD7826D54986B90A217C`** |

- 旧包已归档：`C:\Users\USER\.codex\scratch\moekoe-package-archive\after-7p-before-7q.zip`（64533 B，与上表同哈希）；第一轮 65371 B 归档为 `after-7q-merge-before-7q-round2.zip`，第二轮 66137 B 归档为 `after-7q-round3-before-7q-round4.zip`，第四轮 66395 B 归档为 `after-7q-round4-before-comment.zip`。
- 构建：在 `prototypes/version-adapter` 下 `node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package`。同一 HEAD 连跑两次，两次 SHA-256 相同（`2AAB7C5E…217C`），构建可复现。
- `node verify-package.mjs <zip>` → `"ok": true`，`"bytes": 66521`，`"errors": []`，`topDir: moekoe-multi-playlist`。

六条目逐字节对照（包内解压后的条目长度 **vs** `git cat-file blob HEAD:prototypes/version-adapter/mv3-writable/<file>`；长度取解压后字节数，不取工作树磁盘字节 —— 工作树是 CRLF，会比 blob 多出与行数相等的字节）：

| 条目 | 包内长度 | 包内 blob | `HEAD:` blob | 结论 |
| --- | --- | --- | --- | --- |
| `manifest.json` | 783 | `9e6894a09a7a…` | `9e6894a09a7a…` | SAME |
| `panel.css` | 12037 | `dbc51102960e…` | `dbc51102960e…` | SAME |
| `worker.js` | 24129 | `0a8f89c02d64…` | `0a8f89c02d64…` | SAME |
| `lists-bundle.js` | 72476 | `d0c8808e8b6f…` | `d0c8808e8b6f…` | SAME |
| `isolated.js` | 50461 | `004f71815ea9…` | `004f71815ea9…` | SAME |
| `capability-main.js` | 28733 | `a8c7a003f4c8…` | `a8c7a003f4c8…` | SAME |

（上表是第五轮 `e66d2bd` 的实测值：`isolated.js` 由第二轮的 49548 → 第四轮的 50213（`0517ab190280a6920d33f97af8d14bc05e5eea5d`）→ 第五轮的 50461（`004f71815ea98118187322cb1c7811c78d173425`，只多了两行注释），其余五条长度与 blob 一字未变 —— 第四、五轮只动了 `isolated.js`、测试文件与这份文档。）

第二轮的值（`isolated.js` 49548 / `ebd53471c3fefacce74a0bac864db5e99f50d686`，其余五条同上表）留在这里便于复算：第二轮只动了 `isolated.js` 与测试文件。

`panel.css` 与 `lists-bundle.js` 长度与 7p 时相同 —— 本票没有改它们，符合预期。`manifest.json` / `worker.js` / `capability-main.js` 同理。

一处容易踩的坑（第一轮实测）：用 PowerShell `git cat-file blob … | Set-Content -NoNewline -Encoding utf8` 落盘会加 BOM 并把 LF 变 CRLF，算出来的长度会凭空多出「行数 + 3」，看起来像包内字节和提交不一致。改用 `cmd /c "git cat-file blob … > file"` 走二进制重定向后，六条长度与 blob 完全相等、SHA-256 也相等。报字节数一律用**解压后的条目长度**（`verify-package.mjs` 输出的 `size`），不用工作树磁盘字节：工作树是 CRLF，`isolated.js` 磁盘 50358 B 而包内 49548 B，差 810 = 行数。

## 7 未验证边界与已知限制

1. **本票是隔离验证，真机的 `output` 清空时机、长时播放中的提示行为、以及 `playProblem` 在真实断网反复失败下的表现未复验，由后续真机任务做。** 本票所有结论来自隔离环境（真 Worker + 假 DOM + 假 MAIN 能力层）；7p 的 D 节说明隔离层能复现这两处缺陷，但「清空之后真机上的视觉跳动、`output` 从占位变成 `:empty` 的过程是否引起面板高度抖动」没有截图为证。
2. `bottomHint` → `hintOf` 的改名只是**命名纠正**，读的仍是 `children[1]`；同时新增 `outputOf` 读 `children[7]`。没有任何断言的语义被顺手改动（这一点由「改名前后的同一批 #24 断言全绿」支撑）。另外，两条既有用例的**标题**也跟着改名：`a refused adoption stops occupying the bottom hint line after the next successful command` → `…the state line…`、`the cancel receipt leaves the bottom hint line after the next successful command` → `…the state line…`。改的只是措辞 —— 名字里的「bottom」本来指的就是状态行（`children[1]`），留着会继续误导；被断言的元素、阈值与断言条数一条都没变。而那条假阳性用例（`a play failure keeps the bottom hint line through the following successful command`）是**被替换**、不是改名，见 §1 第 3 条。
3. 票面「同一句话不许同时在 `hint` 与 `output` 出现」与 #24 的既有断言（被拒当下 `hint` 必须含那句 `STALE_ADOPT`）直接冲突。本票**没有**执行这一条：`confirmAdopt` 的失败分支仍把同一句写进 `hint`（`adoptProblem`）与 `output`（`readable(result)`）。理由是 #24 的语义（状态行说清状态、选取器结果自己那一轮必须可读）与真机 D.1 的行为一致，改掉它属于跨票范围。见收尾报告第 8 项，交主代理裁决。
4. 空列表 `resume`（`kind:'hint'`）不清 `playProblem` 是**有意**的，但这条只由 ③④ 的间接断言覆盖，没有专门的用例断言「空列表提示之后播放失败仍在」。若后续有人改 `resume` 的返回形状，这里最薄。
5. 本票没有改 `panel.css`（§2.6），所以「结果行为空时不留白」依赖的是既有的 `:empty { display:none }`，未在真机复验其渲染。
6. **第二轮补的异常路径同样是隔离验证**：`bridge timeout` 在夹具里是「把请求吞掉 + 手动跑掉 5s 定时器」造出来的，不是真的让桥卡住五秒。真机上桥超时的实际耗时、超时前那五秒里面板的中间态（结果行仍为空、状态行仍是上一条）没有截图为证。真机若在超时后立刻又发一次成功命令，两行会按本票规则各自更新 —— 这条顺序也没有真机证据。
7. 本票前几轮**只报告不修**的其余「失败了却不说话」的路径 —— 其中前两条已在**第四轮修掉**（§8），列在这里保留原始判断依据：
   - `:801` `void start().catch(error => { box.dataset.ready = … })` —— **已修**（§8.1 第 3 条）：`start()` 抛异常时只写 `dataset.ready`，用户看不到任何中文说明；如果抛在 `mount()` 之前，面板根本不出现。改法是把面板挂出来再写一句 `列表读取失败：…`。
   - `:750` `output.textContent = JSON.stringify({ menu: … })` —— **已修**（§8.1 第 1 条）：在线菜单的异常路径把 JSON 写进结果行，违反「用户文案不许出现 `{`/`}`」；它会被下一条成功命令清掉，但清掉之前是不可读的。
   - `:702` `catch {}`（`queueTick`）与 `:216` `catch { continue; }` —— 观测失败**有意**不打扰用户（注释写明「下一次 DOM 变化还会再试」）。这是设计选择，不是缺陷，**本票保留不改**：这两处是只读轮询，静默是对的。
   - `:474` 探活失败只写 `box.dataset.probe` —— 调试用途，可接受，保留。

## 8 第四轮：异常路径也说话（`bridge timeout` / 启动失败 / 菜单异常）

### 8.1 三处缺口与改法

第一至三轮只覆盖了「命令返回 `ok:false`」与「命令抛异常」两条路。第四轮补的是**异常被翻译成字符串**与**故障发生在命令之外**的两类：

| # | 位置 | 改前 | 改后 |
| --- | --- | --- | --- |
| 1 | `isolated.js:750`（`menuTick` 的 `catch`） | `output.textContent = JSON.stringify({ menu: … })` | `output.textContent = '菜单操作失败：' + reasonOf(error)` |
| 2 | `isolated.js:778`（`start()` 里永久失败分支） | `'列表读取失败：' + String(opened.error ?? '未知原因')` | `'列表读取失败：' + reasonOf(opened.error)` |
| 3 | `isolated.js:801`（`start().catch`） | 只写 `box.dataset.ready`，不挂面板、不写结果行 | 先 `mount()`、再写 `'列表读取失败：' + reasonOf(error)`；`dataset.ready` 的 `{ok:false,error}` 形状不变 |
| 4 | `isolated.js:362`（`readable`） | `String(result?.error ?? '未知原因')` | `reasonOf(result?.error)` |
| 5 | `isolated.js:368-375`（`reasonOf`） | 只认 `error.message === 'bridge timeout'` | 先归一化成 `raw` 再比对，字符串与 `Error` 都翻成同一句中文；其余异常仍剥掉 `{}"` |

第 4、5 条是第 3 条测试**实测出来**的，不是我预判的：`isolated-lists.mjs` 的 `refresh()`/`open()` 把桥超时 `catch` 成 `{ok:false, error:'bridge timeout'}`（字符串，不是 `Error`），于是它走的是 `result.ok !== true` 分支的 `readable()`，`reasonOf` 根本轮不到。第一次跑新用例时结果行上写的就是英文 `"bridge timeout"`（见 8.3 第一条红原文）。

为什么 `reasonOf` 要归一化：`capability()` 的超时 `reject` 是 `Error('bridge timeout')`，列表层的 `failed()` 把 `message` 原样塞进 `result.error`。同一个故障在命令层是 `Error`、在结果层是字符串，翻译必须两种都认，否则英文会从这条缝漏出去。

### 8.2 三条新用例与夹具改动

`test/isolated-panel.test.mjs` 夹具新增（都是可选参数，缺省不改变任何既有用例的行为）：

- `dropAction` / `setDropAction(action)`：把「桥吞掉某条请求」从 `play` 推广到任意动作。实现是 `const dropped = (dropPlayNow && item.message.action === 'play') || (dropActionNow && item.message.action === dropActionNow); if (dropped) continue;`，`dropPlay` 的原语义保持不变。
- `breakLists` / `setBreakLists(on)`：让 `createLists` 自己抛（`列表模块没有起来：宿主环境缺失`），用来造「`start()` 直接 reject」而非「`open()` 回 `ok:false`」。
- `appended`：假 `document.body.append` 从空函数改成记入数组 —— `mount()` 唯一的对外效果就是这一次 append，「面板到底挂出来没有」要能被断言。

三条用例（全部在文件末尾；加上 §3.1 的第二轮第七条 ⑦，本票新增用例合计 4 条 —— 本节这一轮只加这 3 条，`isolated-panel` 由 52 增至 55，不是 54）：

| 编号 | 用例名 | 钉住的是什么 |
| --- | --- | --- |
| ⑧ | `a non-play command that times out explains itself in the output row and leaves the failure line alone` | 非播放命令被桥吞掉后，结果行说「与页面通信超时」；状态行的「播放失败：…」一个字节不许动 |
| ⑨ | `a start() that rejects still mounts the panel and says so in the output row` | `start()` reject 时面板必须挂出来，结果行写「列表读取失败：<原因>」，`dataset.ready` 形状不变 |
| ⑩ | `a bridge that never answers the first read says so in Chinese, not "bridge timeout"` | 首次读取（`open()` 里的 snapshot）超时，结果行必须是中文，不许漏 `bridge timeout` |

### 8.3 红 → 绿原文

红是**真跑出来的**：把 `isolated.js` 退回上一轮提交 `531c2c1` 的字节（其余文件不动），跑 `node --test test/isolated-panel.test.mjs` → `tests 55 / pass 52 / fail 3`，三条新用例各自红在自己的断言上：

```
✖ a non-play command that times out explains itself in the output row and leaves the failure line alone
  AssertionError [ERR_ASSERTION]: 非播放命令超时也要在结果行说话，并且翻成中文："bridge timeout"

✖ a start() that rejects still mounts the panel and says so in the output row
  AssertionError [ERR_ASSERTION]: 启动失败也要在结果行说一句人话：""

✖ a bridge that never answers the first read says so in Chinese, not "bridge timeout"
  AssertionError [ERR_ASSERTION]: 内部英文短语不许漏到面板上："列表读取失败：bridge timeout"
```

三条红都把**实际值**打了出来（`"bridge timeout"`、`""`、`"列表读取失败：bridge timeout"`），不是「断言为假」这种没有信息量的失败，也不是语法错。换回修复后的文件再跑：`tests 55 / pass 55 / fail 0 / duration_ms 530.1821`。

### 8.4 变异

| 变异 | 内容 | 结果（每次 `tests 55`） |
| --- | --- | --- |
| M6 | 把 `readable` 换回 `String(result?.error ?? '未知原因')` | `pass 54 / fail 1`，只打红 ⑧：`非播放命令超时也要在结果行说话，并且翻成中文："bridge timeout"`（⑩ 不动，因为它走的是 `:778`，那条仍用 `reasonOf`） |
| M7 | 在 `start().catch` 的第一行后加 `return;`（不再挂面板、不再写结果行） | `pass 54 / fail 1`，只打红 ⑨：`启动失败也要在结果行说一句人话：""` |
| M8 | 把 `:778` 换回 `String(opened.error ?? '未知原因')` | `pass 54 / fail 1`，只打红 ⑩：`内部英文短语不许漏到面板上："列表读取失败：bridge timeout"` |
| M9 | 删掉 catch 里的 `if (requested && requested.kind === 'play')` 条件（无条件写 `playProblem`） | **`pass 55 / fail 0`，一条都没红** —— 见下 |

M9 是这次唯一「没被打红」的变异，必须如实记下来：今天进 `command()` 的 `catch` 的**唯一**路径是播放（`perform()` 里的 `capability('play')` 超时），所以 `requested.kind === 'play'` 恒为真，变异与否行为相同。它不是死代码（列表层将来若改成让异常穿透，或者别的命令开始直接调 `capability()`，它就会生效），但目前**没有用例能区分它**。⑧ 覆盖的是另一条路：被拒分支（`ok:false`）本就不碰 `playProblem`，所以 ⑧ 里的「状态行一个字节没动」并不能给这条守卫作证。这条守卫留着，但已知它是「无测试可证」的防御性代码。

**已决议（主代理第四轮裁决）：保留该守卫，并在 `isolated.js:452-453` 加两行注释写明它是防御性的。** 删掉的理由不成立 —— 它挡的正是「列表层日后让非播放异常穿透」那一刻：若那时无条件写 `playProblem`，一次刷新超时就会替掉上一条真实的播放失败，等于把本票刚关掉的静默改口重新打开。注释内容为「今天进这里的只有播放超时，所以恒真、无用例可区分（#25 文档 §8.4 已记）／保留是因为列表层若将来让非播放异常穿透，这里就不能替上一次失败改口」。加注释只改字节、不改逻辑，`node --test test/isolated-panel.test.mjs` 复跑仍 **55/55**。

### 8.5 为什么不给 `:750`（菜单异常）补夹具

`menuTick` 的 `catch` 里的那句中文（§8.1 第 1 条）**没有测试覆盖**，主代理第四轮裁决不补，理由要写具体 —— 要在隔离环境里给它造红，需要同时凑齐四件事：

1. 给夹具的 vm 上下文补 `createOnlineMenu` 桩（现在只给了 `__moekoeLists.createLists`，`menu` 恒为 `null`）；
2. 让假 `document.querySelector('.context-menu')` 返回一个节点（现在恒返回 `null`，`menuTick` 在 `if (!root) return;` 早退）；
3. 让 `capability('context')` 答出带 hash 的上下文，才能走到 `await capability('context')` 之后再失败；
4. **驱动 `menuTick` 本身** —— 它由 `observer`（`MutationObserver` 回调）驱动，而夹具里的 `MutationObserver` 是空壳（`observe() {}`，只把回调记下来），这条 tick 在隔离测试里根本不会自己跑。

四条加起来的维护成本（一条永久存在的「模拟宿主菜单」通道）大于收益（catch 里的一行文案）。所以本票记录为**已知缺口**，不补夹具；该行的正确性目前由代码审阅 + 与 `:778`/`readable` 共用同一个 `reasonOf` 保证。

### 8.6 全量与生成物

- `npm run test:all`（前台，`MOEKOE_TEST_ELECTRON=C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe`，`timeoutMs` 600000）：**`tests 333 / pass 320 / fail 0 / cancelled 0 / skipped 13 / todo 0 / duration_ms 181803.9898`**。前置仍是那次覆盖：`test/mv3-electron.cjs` → `moekoe-copied-runtime\resources\app\index.cjs`，两侧 `135544 B` / `C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`；`%TEMP%` 下 `moekoe-mv3-fixture-*` 计数 0。
- 包：**66521 B / `2AAB7C5E26587C681D29D9DFDF12791311B7C69D17E9BD7826D54986B90A217C`**（第五轮加注释后的现行包），连跑两次同哈希，`verify-package.mjs` → `ok:true / bytes 66521 / errors:[]`。第四轮的 66395 B（`038B9B24…EAB1`）归档为 `C:\Users\USER\.codex\scratch\moekoe-package-archive\after-7q-round4-before-comment.zip`；第二轮 66137 B 归档为 `after-7q-round3-before-7q-round4.zip`。
- 六条目：`isolated.js` **50461** B / blob `004f71815ea98118187322cb1c7811c78d173425`（= `git rev-parse HEAD:prototypes/version-adapter/mv3-writable/isolated.js`；比第四轮多 248 B，就是那两行注释），其余五条与 §6 表一致、全部 SAME。
- **第五轮没有重跑 `test:all`**（主代理裁定可接受）：这一轮只加了注释与文档、没有改任何逻辑，`node --test test/isolated-panel.test.mjs` 复跑仍 **55/55**；`test:all` 的数字仍以第四轮的 `333 / 320 / 0 / 13` 为准（注释不改变行为）。

### 8.7 与第一至三轮的关系

第一至三轮的六条测试（①–⑥）与第二轮 ⑦ 全部仍绿，`#18`（真开播才报成功）、`#21`（作废键）、`#23`（即时高亮）、`#24`（`keepAdopt`）无一条被改动 —— 第四轮只碰 `command()` 之外的异常翻译与 `start()` 的兜底，`view` / `dataset.view` / `perform()` / `keepAdopt` 的语义一律未动。

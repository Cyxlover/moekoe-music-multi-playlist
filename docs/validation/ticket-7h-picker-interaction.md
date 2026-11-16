# #17（7h）弹窗交互修复：Esc 真的能取消、拒绝能看懂、文档对齐

对应 issue：#17（7h）。分支 `implement/ticket-17`，起点 `336c9cc`，收尾前已合入集成 tip `42b1c9f`（#19 合入后的 `integration/multi-playlist`）。

本票只动交互层与文案，**没有动任何同步/播放/记录语义**：`adapter.mjs` 的 `adoptQueue` / `queueKey` / `classifyQueue` / `adoptPlan` 一字未改，`commitPlay` / `beginPlay` / 记录语义未改，`manifest.json` 的 `matches` / `permissions` 未改，`worker.js` / `list-store.mjs` 未改。

---

## 1. 三处现场原文（问题是什么）

### 1.1 A：`Esc` 到不了弹窗（#16 现场）

真机探针记录（#16 的 `escSeen: 1`，也就是按键确实发生过、到了页面，但弹窗没关）：

```
escSeen: 1
adopt.closed: null
```

原因不是「没处理 Esc」，而是**处理函数的挂载位置错了**：`isolated.js` 里只有

```js
adoptBox.addEventListener('keydown', adoptKeydown);
```

`adoptBox` 是个 `div`，没有 `tabindex`、也从来没有 `focus()` 过，所以它**永远拿不到键盘焦点**，`keydown` 根本不会以它为 target 派发；宿主 `PlayerControl` 又在 `document` 上按**冒泡阶段**注册 keydown，用户按键时事件只走 `document`，弹窗那边什么都收不到。

当时的测试之所以是绿的，是因为它**对弹窗元素自身派发** `onkeydown({ code: 'Escape' })` —— 这只能证明「键到了元素上处理函数会跑」，证明不了真机上键到不了。

### 1.2 B：拒绝时把原始 JSON 当用户文案，且数字不刷新

`adoptQueue` 的 `queueKey` 复查在同一份队列被再次替换时抛 `new Error('队列已变化：拒绝同步')`。这条错误经 `command()` 的失败分支原样落进用户能看见的地方：

```js
if (result.ok !== true) { output.textContent = JSON.stringify(result); box.dataset.view = JSON.stringify(result); return result; }
```

真机上用户看到的是一串 `{"ok":false,"kind":null,"error":"队列已变化：拒绝同步"}`，`__hint` 是空的；而且弹窗里那五个列表数字和「用这 N 首」的 N 还是打开那一刻画的，**已经过期**（用户刚在面板上移除过一首，数字还是旧的）。用户既看不懂发生了什么，也不知道该点什么。

会话层给这条错误带的是 `kind: null`，面板无法据此分类，所以只能照原样吐 JSON。

### 1.3 C：文档比实现多写了一个元素

`docs/validation/ticket-7e2-queue-adoption.md` §2.6 把 `data-moekoe-adopt-row` / `data-moekoe-adopt-source` / `dataset.adopt` 并列为「新状态全部走新字段」，读起来像三个常驻字段。实现里 `data-moekoe-adopt-source` **只在跨来源同 hash 冲突时**才渲染出来，其余情况下来源说明是 `hint` 里的一句话，没有这个元素。

同一文件 §2.6 与 §5 把取消路径写成「`取消` 按钮与 `Esc`」而没写前提，`prototypes/version-adapter/README.md` 则完全没有提弹窗与 Esc —— 与 A 修好之后的真实行为不对齐。

---

## 2. 改法

### 2.1 A：`document` 级捕获阶段监听 + 弹出时聚焦

`prototypes/version-adapter/mv3-writable/isolated.js`：

1. 构造时给弹窗 `adoptBox.tabIndex = -1;`（可编程聚焦，但不进 Tab 序列）。用属性而不是 `setAttribute`，因为 `test/panel-style.test.mjs` 的假元素没有 `setAttribute`。
2. `paintAdopt()` 里：在 `adoptBox.hidden = !active` 之前记 `wasActive`，从隐藏变可见时 `adoptBox.focus()`；随后 `bindDocumentKeys(active)`。
3. 新增 document 级监听，**捕获阶段**：

```js
const documentKeydown = event => {
  const code = event.code || event.key;
  if (code !== 'Escape' && code !== 'Esc') return;
  event.stopPropagation();
  if (typeof event.preventDefault === 'function') event.preventDefault();
  closeAdopt(true);   // 等同点「取消」
};
let documentBound = false;
const bindDocumentKeys = on => {
  if (on === documentBound) return;
  documentBound = on;
  if (on) document.addEventListener('keydown', documentKeydown, true);
  else document.removeEventListener('keydown', documentKeydown, true);
};
```

4. 弹窗关闭（`paintAdopt()` 的 inactive 分支）时 `bindDocumentKeys(false)` 摘掉监听；`pagehide` 里也摘一次。

要点：

- **捕获阶段**，所以它先于宿主 `PlayerControl` 的冒泡阶段监听拿到事件；`stopPropagation()` 让宿主的空格/左右键逻辑收不到这个 Esc。用 `stopPropagation` 而不是 `stopImmediatePropagation`：宿主可能还有别的捕获阶段监听（音量、媒体键），没必要一并掐掉。
- **只拦 `Escape`/`Esc`**；其余键直接 `return`，不 prevent、不 stop —— 元素级 `adoptKeydown` 对弹窗内的空格等按键照旧拦截，行为没变。
- 挂 `document` 而不是弹窗元素，所以**焦点在哪儿都能关**（真机 #16 的现场就是焦点在 `body` 上）。
- 没有挂宿主同名 IPC 监听，没有动 Vue 原型 / Audio / 定时器。

### 2.2 B：会话层归一成 `kind:'stale'`，面板写中文短句并重读数字

`prototypes/version-adapter/isolated-lists.mjs`（**只加分类，不改保护逻辑**）：

```js
} catch (error) {
  const result = failed(error);
  if (String(error?.message ?? error).includes('队列已变化')) result.kind = 'stale';
  return result;
}
```

本票**没有**改 `noteQueue()`。`42b1c9f..0f9010b` 里 `isolated-lists.mjs` 的改动只有上面 `catch` 块那 8 行，`noteQueue()` 函数体与基线逐字相同。拒绝之后仍能重新确认，由新增用例的最后一条断言钉住（重选列表 → 再确认 → 真的落地且弹窗收起），不是靠补位。

`prototypes/version-adapter/mv3-writable/isolated.js`：

- `const STALE_ADOPT = '宿主队列已变化，已取消本次同步；请重新选择列表';` 与 `readable(result)`（`kind === 'stale'` 时用它，否则用 `result.error`）；
- `command()` 的失败分支不再把 JSON 写进 `output`，改 `output.textContent = readable(result)` 并 `paint()`（`box.dataset.view = JSON.stringify(result)` 保留完整对象，供调试）；
- `paint()` 的 hint 优先级变成 `failed > save > adoptProblem > adoptNotice > imported`；
- `paintAdopt()` 在 active 分支把 `adoptProblem` 拼在选取器 hint 前面；
- `confirmAdopt()` 收到 `ok !== true` 时：写 `adoptProblem`，`await ui.queueOffer()` 重读，`view` 换成新的一份，`openAdopt(seen.offer)` 重画五个数字与 N，**弹窗保持打开**（不清空 `adoptOffer`）。

`adoptQueue` 的「双次 `assertCurrent` + `queueKey` 复查」一个字没动 —— 拒绝仍然拒绝，只是说得清楚。

### 2.3 C：文档按真实行为改写

- `docs/validation/ticket-7e2-queue-adoption.md`：§2.6 的字段句改成「`data-moekoe-adopt-row` / `dataset.adopt`，`data-moekoe-adopt-source` **只在跨来源同 hash 冲突时**才渲染，其余情况下来源说明写成 `hint` 里的一句话」；取消路径改写为「`document` 级、捕获阶段，**弹窗获得焦点时有效**，焦点不在弹窗上时同样有效」；§5 的【隔离】条目补上「`Esc` 在 `document.body` 上派发、替身在冒泡阶段收不到、关掉后监听摘除」；§6 第 5 条补上「#17 只改呈现，拒绝逻辑未改」。
- `prototypes/version-adapter/README.md`：§3 补一条弹窗与取消的说明（含「**弹窗获得焦点时有效**」与拒绝时的中文短句）；§7 未验证项补一条「弹窗里按 `Esc` 取消（真机未复验）」，写清 #16 现场与 #17 的改法。

---

## 3. 红 → 绿原文

三条新用例都先红后绿。红是把修复 stash 掉/临时注掉之后跑出来的原文，不是事后补写。

### 3.1 A（`test/isolated-panel.test.mjs`：`Escape pressed while the focus is still outside the picker cancels it, and the document listener is gone afterwards`）

红（实现前，断言当时写成 `getAttribute('tabindex')`；下一条是同一断言改成 `tabIndex` 属性后的写法，**不是断言被改过，是同一断言的两种写法**）：

```
✖ Escape pressed while the focus is still outside the picker cancels it, and the document listener is gone afterwards (3.8658ms)
  AssertionError [ERR_ASSERTION]: 选取器要能被聚焦（div 默认拿不到键盘）
    generatedMessage: false,
    actual: null,
    expected: '-1',
```

红（定稿形态：把 `tabIndex` / `focus()` / `bindDocumentKeys` 三行临时注掉再跑，断言写成 `tabIndex` 属性的同一条件）：

```
✖ Escape pressed while the focus is still outside the picker cancels it, and the document listener is gone afterwards (11.0056ms)
  AssertionError [ERR_ASSERTION]: 选取器要能被聚焦（div 默认拿不到键盘）
    actual: undefined,
    expected: -1,
```

绿：`ℹ tests 36 / ℹ pass 36 / ℹ fail 0`。

### 3.2 B（`a refused adoption is explained in Chinese, refreshes the five counts and the N, and keeps the picker open`）

红一（两个源文件都 stash 掉 —— 类别都没有）：

```
✖ a refused adoption is explained in Chinese, refreshes the five counts and the N, and keeps the picker open (4.4424ms)
  AssertionError [ERR_ASSERTION]: 拒绝要带可判定的类别，面板才知道怎么解释
    actual: null,
    expected: 'stale',
```

红二（只 stash `mv3-writable/isolated.js`，会话层已经给 `kind:'stale'` —— 类别有了，但面板还不会说话）：

```
✖ a refused adoption is explained in Chinese, refreshes the five counts and the N, and keeps the picker open (4.3099ms)
  AssertionError [ERR_ASSERTION]: __hint 要写清一句话
    actual: false,
    expected: true,
```

绿：`ℹ tests 36 / ℹ pass 36 / ℹ fail 0`。

用例场景（对应 §1.2 的现场）：弹窗打开 → 面板上「移除」落地（列表 4 从 1 首变 0 首）→ 宿主在**没被观测到**的情况下又整份换了队列 → 点确认 → 断言 `dataset.view` 是 `{ok:false, kind:'stale', error:'队列已变化：拒绝同步'}`、`__hint` 含「宿主队列已变化，已取消本次同步；请重新选择列表」、hint 与 output **都不含 `{`、不含裸「拒绝同步」**、五个数字刷成 `[2,1,3,0,2]`、行文本刷成「列表 4 (0)」、选取器 hint 是「用这 2 首」、`pick === null`、存储里一个字段都没写、弹窗仍是 active；随后重新选列表并确认才真的写入。

### 3.3 真机形状（`test/mv3-electron.cjs` + `test/mv3-session.test.mjs`，`lists-file-host` 场景）

原来的探针对弹窗元素自身派发 Esc，改后按真机路径走：在 `document.body` 上派发、冒泡到 `document`；同时在 `document` 冒泡阶段挂替身监听器（与宿主 `PlayerControl` 同位置同阶段）。断言：`tabIndex === -1`、弹出后焦点在弹窗内、`Esc` 被 `preventDefault`、替身**一条都收不到**；关掉后再派一次，替身必须重新收到 `['Escape']`；再换一次队列把弹窗叫回来，**先把焦点丢回 `body`**（#16 的真实形状）再按 Esc，仍要能关且存储零写入。

单跑：`✔ the writable extension injects into the production-shaped file:// main window and round-trips the capability layer and the worker (3236.9275ms)`，`tests 1 / pass 1 / fail 0`。

---

## 4. 全量回归（`test:all`）

跑前：`test/mv3-electron.cjs` 与 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs` 的 SHA-256 均为 `c42407ccc43786a6799523c164cdf37aaf598c51c0136eadb34936f1c869d347`（135544 B）；`MOEKOE_TEST_ELECTRON` 指向 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe`；已合入集成 tip `42b1c9f`。

```
ℹ tests 305
ℹ pass 292
ℹ fail 0
ℹ cancelled 0
ℹ skipped 13
ℹ duration_ms 177082.0886
EXIT=0
```

相对合入 #19 之后的基线 303 / 290 / 0 / 13，多出 **2 项**（`isolated-panel.test.mjs` 的两条新用例，A 与 B 各一条），通过数 290 → 292。没有新增测试文件，所以 `package.json` 的 `test` / `test:all` 两份清单**没有改动**。

`npm test`（纯 Node 14 个文件）：`239 / 239 pass / 0 fail`。

---

## 5. 生成物

本票改了 `isolated-lists.mjs`（仅 `kind:'stale'` 归一，8 行），所以必须重跑 `node mv3-writable/build-isolated.mjs`。判定用 `git hash-object`（`core.autocrlf=true`，工作树是 CRLF，磁盘 SHA-256 不作数）：

| | `prototypes/version-adapter/mv3-writable/lists-bundle.js` |
| --- | --- |
| 起点 `336c9cc` | `62ec81cf963575889dfbd6c94703395693aa2366` |
| 收尾（重新生成后） | `beb5f108e2685401b15b39da4031b447b39f2344` |

重新生成后 `git status --porcelain` 为空，`git hash-object <工作树文件>` 与 `git rev-parse HEAD:<同一路径>` 都是 `beb5f108e2685401b15b39da4031b447b39f2344` —— 生成物 = 源码。

### 5.1 打包

`isolated.js` / `isolated-lists.mjs` / `lists-bundle.js` 都变了，所以按票面重打包（`node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package`，连跑两次字节数与 SHA-256 相同）：

| | 值 |
| --- | --- |
| ZIP | `moekoe-multi-playlist-1.0.0.zip` |
| 字节 | 61190 |
| SHA-256 | `6ac328c06dc6477edc870842fbaf42502dc523cfb2b5133f2fd3685f19464ed1` |
| `verify-package.mjs` | `ok: true`、`errors: []` |

六条目逐个与 `git cat-file blob HEAD:prototypes/version-adapter/mv3-writable/<f>` 比字节，全部 equal、CR 计数 0：

| 条目 | 字节 | blob |
| --- | --- | --- |
| `manifest.json` | 783 | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` |
| `panel.css` | 12037 | `dbc51102960e11badc156e5eed67ae515f4df22a` |
| `worker.js` | 24129 | `0a8f89c02d643b2ae5b20f73828c045695a4dc01` |
| `lists-bundle.js` | 71312 | `beb5f108e2685401b15b39da4031b447b39f2344` |
| `isolated.js` | 39942 | `4bd8b7a7af2553c52ed18bc80bd12c0bc852fda9` |
| `capability-main.js` | 25888 | `fdbb8a23ce8423cad7f2206827d8ad59bca67301` |

旧包 59555 B / `7922119a6d6460d1c26ec7899de533ac7af55672ed7252b02dc64f39c3404df5`（#18 那一版）已改名留档为 `moekoe-multi-playlist-1.0.0-before-7h-fix.zip`。

---

## 6. 分级

| 结论 | 分级 |
| --- | --- |
| `Esc` 在 `document` 捕获阶段被吃掉、不冒到宿主替身监听器、关掉后监听摘除、焦点在 `body` 时同样能关 | **【隔离】**（复制运行时 + 真实 1.7.2 `app.asar` 的 file 夹具，真实 Chromium + 真实 `loadExtension()`） |
| 弹窗弹出时 `tabIndex === -1`、焦点在弹窗内 | **【隔离】** |
| 拒绝写中文短句、五个数字与 N 刷新、弹窗保持打开、零写入 | **【规则】**（Node 假 DOM，`isolated-panel.test.mjs`） |
| `kind:'stale'` 的归一 | **【规则】**（Node） |
| `adoptQueue` 的保护逻辑未变（双次 `assertCurrent` + `queueKey` 复查） | **【源码】**（仓库源码） |
| 文档与实现对齐（`data-moekoe-adopt-source` 只在冲突时出现） | **【源码】**（`isolated.js` 的 `paintAdopt()`） |

---

## 7. 没做/没改

- 没有改 `adapter.mjs` 的任何语义（`adoptQueue` / `queueKey` / `classifyQueue` / `adoptPlan`），没有改 `commitPlay` / `beginPlay` / 记录语义。
- 没有改 `manifest.json` 的 `matches` / `permissions`，没有改 `worker.js` / `list-store.mjs`。
- 没有挂宿主同名 IPC 监听，没有改 Vue 原型 / Audio / 定时器，没有新增内联样式（`panel-style.test.mjs` 的 `style.*` 白名单仍是只有 `style.setProperty`）。
- 没有启动真实客户端、没有 push、没有开 PR、没有做任何 `gh` 写操作。
- 没有新增测试文件，因此 `package.json` 未改。

**真机未复验。** 上面所有【隔离】结论都来自复制运行时 + 真实 `app.asar` 的 file 夹具，真实客户端里「弹窗里按 Esc 真的会关」仍需真机任务确认。

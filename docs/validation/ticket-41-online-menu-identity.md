# #41：右键「添加到播放列表」写进去的是上一首歌

真机现场（歌单详情页）：右键「一生有你 / 水木年华」→ 点「列表 4」→ 列表 4 从 0 变 1，
读回来是「周杰伦 - 晴天」（`B3A52A7A…`）；连续右键五行，`aside.dataset.menu.context`
五次全是同一首「周杰伦 - 发如雪」。规格依据：
`docs/requirements/multi-playlist-issue-spec.md:110`（ID9：「来源识别必须来自稳定对象或经验证的
渲染行关联……每次打开菜单绑定账号代次与上下文」）与 `:44`（故事 24：「右键操作对应准确歌曲身份，
以便虚拟滚动、过滤和排序后也不会加错歌」）。

本文把三处现场逐一落到可观察的判定上：**注入到菜单里的那一项，绑的是哪首歌**。

## 结论分级速览

- **隔离层实测**：菜单模块层（`menu-lists.mjs`）的身份绑定、以及隔离层 `menuTick` 的重试与
  迟到应答作废，都由纯 Node 测试用「注入时记录下来的 context」与「点击时传给 `addTo` 的歌曲」
  两个可观察量判定。新增 5 条测试，先红后绿，红/绿数字见第四节。
- **源码确认**：宿主每个页面各自挂一个 `ContextMenu` 实例（`q(kA,{ref_key:'contextMenuRef',…})`），
  exposed 只有 `openContextMenu`，第 2 参就是该行的歌曲上下文 —— 与 #4 的核对结论一致，未变。
- **待验证**：真实客户端里的端到端表现（本票未连真机，只在本仓库的隔离夹具上判定）。

## 一、三处现场（改之前）

### 1. 身份放在模块级变量里，由闭包去读

`prototypes/version-adapter/mv3-writable/isolated.js`（改前 `:749-756`）：

```js
const menu = typeof api.createOnlineMenu === 'function' ? api.createOnlineMenu({
  document,
  onPick: index => command(() => ui.addTo(index, menuSong(), menuLease, undefined)),
  onDecide: (index, choice) => command(() => ui.addTo(index, menuSong(), menuLease, choice))
}) : null;
let menuSong = () => null;
let menuLease = null;
```

`menuSong` 是**模块级** `let`，`menuTick` 每注入一次就换一次值。点击回调读的是「此刻这个变量的值」，
而不是「当初注入这一项时的值」—— 两次注入交叠时，先挂上的那一项会读到后来那次的身份。

### 2. 宿主复用同一个 `.context-menu` 节点时，只换 context 不换项

`prototypes/version-adapter/menu-lists.mjs`（改前 `:222`）：

```js
if (current && current.root === root && current.item.isConnected) { current.context = context; return true; }
```

宿主关掉菜单再打开时，Vue 可能复用同一个 `.context-menu` 节点（同一 root、item 仍 connected）。
这条提前返回只更新 `current.context`，注入项本身与它的点击回调仍是上一次的 —— 而点击时身份又来自
现场 1 的模块级变量，两条路径一起把旧歌写了进去。

### 3. 第一次右键拿不到上下文，静默放弃

`isolated.js`（改前 `:766-784`）里 `const answer = await capability('context');`
之后紧跟 `if (answer.ok !== true || !answer.context || !answer.context.hash) return;` —— 一次不成就
什么都不加。真机上「菜单节点先出现、MAIN 侧的包装稍后才记下这首歌」是正常时序，
于是第一次右键没有插件项，用户重开一次才有；而重开又触发现场 2。

同一段还有第二个窗口：`await` 期间宿主可能已经换了一个菜单节点，而代码**没有**再确认
`root` 还是当前屏幕上的那一个，迟到的应答会被挂到新菜单上。

## 二、改了什么

### `menu-lists.mjs`：身份跟着注入走

- `pick(index, name, bound, token)` / `decide(index, choice, bound, token)` 改为接收**注入那一刻**
  绑定的 `bound`（context 的浅拷贝，可携带调用方的 `lease`）与代次 `token`。
- `build(root, lists, bound, token)` 把 `bound` 与 `token` 关进每个 `li[data-moekoe-list]` 的 click 回调：
  ```js
  entry.addEventListener('click', () => { void pick(list.index, list.name, bound, token); });
  ```
- `let ticket = 0;` 每次重建 `ticket += 1`；回调落地后 `if (token !== ticket) return;` ——
  **晚到的旧应答不许把提示画到新菜单上**（否则用户会看到上一次操作的「已添加」）。
- 提前返回条件收紧为：
  ```js
  if (current && current.root === root && current.item.isConnected && sameContext(current.context, context)) {
    current.lists = lists;
    return true;
  }
  ```
  其中 `sameContext` 比 `hash` 与 `name`。hash 不同就 `removeNodes()` 后整项重建，不再只换 context。

### `isolated.js`：短重试 + 迟到应答作废

- 菜单接线改为身份随 `bound` 传递，模块级 `menuSong` / `menuLease` 删除：
  ```js
  onPick: (index, bound) => command(() => ui.addTo(index, { hash: bound.hash, name: bound.name }, bound.lease, undefined)),
  onDecide: (index, choice, bound) => command(() => ui.addTo(index, { hash: bound.hash, name: bound.name }, bound.lease, choice))
  ```
- `menuTick` 对上下文短重试（`CONTEXT_RETRY_MS = 120`、`CONTEXT_RETRIES = 2`），拿不到才放弃，
  并把事实写进 `dataset.menu.contextMissing`（真机取证用），不再静默。
- 应答落地前确认菜单还是原来那一个：
  ```js
  if (document.querySelector('.context-menu') !== root) return;
  ```
- 新增 `menuTickBusy` 防重入，`menuDelay` 自带 `menuRetryTimer`（**不复用**面板轮询的模块级
  `timer`，否则 `pagehide` 会清错对象）。
- `pagehide` 清理补上 `clearTimeout(menuRetryTimer)` 与 `menuRoot/menuContext` 清空。

## 三、观察到的结果（隔离夹具，纯 Node）

真机现场的三条都能在夹具里确定性地造出来。菜单模块层用 `test/menu-lists.test.mjs` 的自建假 DOM
（真实形状：`div.context-menu > ul > li(添加到歌单)[i + 文本 + i + ul.submenu]`，`insertBefore`
缺参照会照抛 `NotFoundError`）；隔离层用 `test/isolated-panel.test.mjs` 的 vm 夹具（真
`isolated.js` + 真 Worker，假 MAIN 能力层）。

| 观察 | 测试名 | 结果 |
| --- | --- | --- |
| 同一节点换歌后整项重建并绑新歌 | `the same menu node reused for another song rebinds the item instead of keeping the old song` | 通过 |
| 挂起中的点击不许把旧歌写进新菜单 | `a menu item built for one song never writes another song even after the menu moves on` | 通过 |
| 冲突行不跟着换歌 | `a conflict row asked about one song never lingers on the next song` | 通过 |
| 首次拿不到上下文要重试 | `a menu whose context was not captured yet gets one more chance instead of no item at all` | 通过 |
| 迟到应答不许挂到新菜单 | `an answer that arrives after the menu was replaced never lands on the new menu` | 通过 |

关键断言（不是「调用了几次」，而是「写进去的是哪首歌」）：

- 换歌：`menu.context().hash === 'B'`、注入项**换了节点**（`addedItem !== first`）、
  点第 0 项后 `picked === [{ index: 0, hash: 'B' }]`。
- 交叠：第一次点击挂起（`releaseFirst`）期间 `show({hash:'B'})`，放行后
  `picked === [{ index: 1, hash: 'A' }]`（写的是**当初右键的那首**），且新菜单 `hint` 为空。
- 冲突行：A 的冲突行出现后换到 B，新项里 `[data-moekoe-menu-conflict]` 数为 0、hint 空；
  再点旧按钮得到 `decided === [{ index: 0, choice: 'replace', hash: 'A' }]`。
- 重试：`contextCalls() === 2`、`menuShows().length === 1`、绑 `MENU_A`、五个真名齐全、
  `contextMissing === false`。
- 迟到应答：旧节点 `isConnected === false` 之后，`menuShows()` 里**没有一条**是
  `root === 新节点 && hash === 'OLD_SONG'`；下一次观测挂上去的是 `NEW_SONG`。

## 四、先红后绿

红（改之前）——把三份源码退回基线 `8a30fee` 后跑：

```
node --test test/menu-lists.test.mjs test/isolated-panel.test.mjs
ℹ tests 81  ℹ pass 76  ℹ fail 5
```

五条失败正是上表五行（`menu-lists` 3 条 + `isolated-panel` 2 条）。
只退 `menu-lists.mjs` 时 `test/menu-lists.test.mjs` = 14 tests / 11 pass / 3 fail，三条新测试全红。

绿（改之后）：

```
node --test test/menu-lists.test.mjs      → 14 tests / 14 pass / 0 fail
node --test test/isolated-panel.test.mjs  → 67 tests / 67 pass / 0 fail
npm test                                  → 320 tests / 320 pass / 0 fail
```

全份（前台，`MOEKOE_TEST_ELECTRON` 指向复制运行时，跑前已把 `test/mv3-electron.cjs`
逐字节覆盖到 `resources/app/index.cjs`，两侧 SHA-256 均为
`B99D71B497E1B16AE0AD47A85E2F1B87F6A65999142EC6DC4939C2D3A525CC67`）：

```
npm run test:all → 384 tests / 371 pass / 0 fail / 13 skipped / 0 cancelled / 0 todo
```

基线（本分支 `8a30fee` 上把五条新测试也退回）：`379 / 366 / 0 / 13`。
委派单里写的 375/362/0/13 是 #35 合入时的数字，本分支起点已比它多 4 条（集成过程中并入），
所以按本分支实测值报告：**新增 5 条测试**。

## 五、生成物与打包

- 只改了手写源：`menu-lists.mjs`、`mv3-writable/isolated.js`。
- `mv3-writable/lists-bundle.js` 由 `node mv3-writable/build-isolated.mjs` 重拼，未手改。
  判定用 `git hash-object`（LF blob，仓库 `core.autocrlf=true`）：
  `f98746609e3a84f983e3ccaa325a0adcb73a001f`（重跑一次仍是同值、`git status` 无变化）。
- `npm run build:package` 后 `verifyPackage()` 复核：
  `{"ok":true,"errors":[],"warnings":[],"topDir":"moekoe-multi-playlist","count":6}`。

## 六、已知限制与移交

1. **没有连真机**。本票的判定全部发生在隔离夹具里：`menu-lists` 层用自建假 DOM，`menuTick` 层用
   vm + 假 MAIN 能力层。真机上「宿主何时调用 openContextMenu、MAIN 何时答得出来」的实际时序，
   仍只有现场记录（第一次右键没有插件项）为依据，没有在真客户端复现修复后的行为。
2. **宿主复用节点这条路径是推断 + 夹具**。真实 Vue 是否真的复用同一个 `.context-menu` 节点，
   只能从现场（连续右键五行拿到同一首）反推；夹具里显式复用同一节点来钉住这条分支，
   但不等于证明了宿主一定复用。
3. **`CONTEXT_RETRY_MS = 120` / `CONTEXT_RETRIES = 2` 是凭现场调的**，没有测量过真机上
   MAIN 捕获到上下文的实际延迟分布。真机若首次仍偶发没有插件项，应先量这段延迟再改数字。
4. **交叠点击的判定依赖 `ticket` 代次**：它保证「旧应答不画提示到新菜单」，但用户如果在新菜单
   上点的是**同一个列表**，两次写入都会真的发生（一次绑旧歌、一次绑新歌）—— 这不是缺陷，
   是两次独立操作；本票只保证每次写入绑的是它自己那首歌。
5. **`dataset.menu.contextMissing` / `seen` 只是取证字段**，不是产品行为，也不进任何判定。
6. 移交后续整体验收：真实客户端上的端到端复测（右键五行分别写入，读回逐条核对），
   以及虚拟滚动 / 过滤 / 排序之后的行匹配 —— 这条在 #4 已记为移交 #7，本票未改。

### 插件项注入延迟：919–1162 ms（是延迟，不是缺陷）

同桌面上还有一条容易被误判成「有时没有插件项」的观察，单独记在这里。

- **实测值**：宿主菜单出现后 **919–1162 ms**，插件项才出现。五行的逐行读数：
  `1162 / 1102 / 1036 / 974 / 919` ms。
- **成因**：注入前必须先问一次身份，即 `isolated.js` 的 `menuTick()` 向 MAIN 发一次 `context`
  请求、等一次应答；而右键之后渲染进程正被这次跨世界往返占住（同期 `evaluate` 每帧约 600 ms
  可作佐证），所以这段等待直接体现为用户看得见的空档。
- **定性**：这是**延迟，不是缺陷**，本票不改。它的用户可见后果是「右键后立刻看菜单」会看到
  4 项而不是 5 项，过一秒左右第 5 项才补上 —— 也就是现场反馈里的「有时候没有插件项」。
  身份正确性不受影响：补上的那一项绑的是这一行那首歌（见 §三、§四）。
- **若将来要压这段延迟**：方向是把 `context` 从「发请求等应答」改成**本地同步读取或预热**
  （例如 MAIN 侧在 `openContextMenu` 被调用时就把身份推给 ISOLATED，而不是等 ISOLATED 来问）。
  **不在本票范围**；本票只把重试上限（`CONTEXT_RETRY_MS = 120`、`CONTEXT_RETRIES = 2`）
  保持在「宁可晚一点，也不要挂错歌」这一侧。


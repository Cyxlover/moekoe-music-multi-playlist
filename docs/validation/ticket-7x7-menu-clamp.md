# 票 #44（7x7）验证记录：追加插件项之后把宿主菜单夹回视口

分支 `implement/ticket-44`，基线 `0364e80`（集成分支 `integration/multi-playlist` 的 merge 点），本轮 tip 见文末。分级：【真】真机实测、【隔离】隔离环境（vm 里的生成物 + 桩宿主）、【规则】纯规则单测、【源码】读源码得出。

本票只做一件事：**我们注入的那一项追加到宿主菜单末尾之后，菜单自己漏出视口底边的问题，由我们自己在注入的节点上收掉。** 不改宿主 CSS、不改宿主 DOM 结构、不给宿主节点加事件监听、不用 `!important`。

## 1. 票面与根因

【真】#34（7x2）修的是**子菜单**（`.submenu`）展开后漏出底边。真机复验时发现还有更早一层：**子菜单根本没机会展开**。

现场（2026-11-18 凌晨，`#/PlaylistDetail`，94 首歌单，`scrollTop 3036 / max 4336`，右键最靠下那行「英雄回来的岁月」，track-title 矩形 `[805,828]`，点击点 `(298,817)`）：

| 观测 | 值 |
| --- | --- |
| 第一次右键 | 宿主菜单 `[746,904]`，**没有**插件项（那是 #41 的 D2，不在本票范围） |
| 重试（菜单已在屏内） | 宿主菜单 `[746,943]`（高 198），插件项 `[903,942]` |
| 插件项中心 | `py = 922` |
| `window.innerHeight` | `912` |

`922 > 912`：**插件项中心落在视口外**，`document.elementFromPoint` 取不到它 → 指针进不去 → 没有 `mouseenter` → `toggleSubmenu(true)` 不执行 → 子菜单一直 `display:none`（五个 `li` 的矩形全是 `0,0,0,0`）→ 一个都点不到。

【源码】根因：宿主 `ContextMenu` 的 `p()` 只在**创建菜单时**夹一次自己的尺寸（上下留 `DA = 8`，高度上限 `OA = 170`），我们这一项是之后 `ul.append(item)` 进去的，**宿主不会再夹第二次**。菜单于是从 904 长到 943，越过 `912 - 8 = 904` 这条线。

所以正确的不变量不是「子菜单在视口内」，而是「**插件项和子菜单都够得着**」。夹取必须发生在「追加之后、插件项还不可达」这个时刻。

## 2. 改法

只动 `prototypes/version-adapter/menu-lists.mjs`（+ 测试），新增三个模块级函数，接线两处。

| 位置 | 做了什么 |
| --- | --- |
| `prototypes/version-adapter/menu-lists.mjs:102` `function fitMenu(root, view)` | 量 `root.getBoundingClientRect()`：底边超过 `innerHeight - EDGE` 就整体上移（写内联 `top`）；上移后顶边会出界则夹到 `EDGE`，并改收 `max-height = innerHeight - 2*EDGE`。装得下就一条内联样式都不写（`shift === 0` 直接返回）。返回一份「我们写了什么 + 原来是什么」的记录 |
| `prototypes/version-adapter/menu-lists.mjs:129` `function revealItem(item, view)` | 夹完再量插件项；只要不完全落在 `[EDGE, innerHeight - EDGE]` 就 `item.scrollIntoView({ block: 'nearest' })`。滚动交给浏览器（它会滚最近的可滚动祖先），**不自己算 scrollTop** |
| `prototypes/version-adapter/menu-lists.mjs:140` `function restoreMenu(root, fit)` | 关闭时还原，但**只在当前内联值仍是我们写的那一份时**还原：宿主若在两次打开之间自己重新定位过，让路，不覆盖宿主的新值 |
| `prototypes/version-adapter/menu-lists.mjs:298` `ul.append(item)` 之后 | 接线：`const view = document?.defaultView ?? globalThis; const menuFit = fitMenu(root, view); revealItem(item, view);`，`menuFit` 存进 `current` |
| `prototypes/version-adapter/menu-lists.mjs:155` `removeNodes()` | 先 `restoreMenu(current.root, current.menuFit)` 再摘节点 |
| `prototypes/version-adapter/mv3-writable/lists-bundle.js` | **重新生成**（`node prototypes/version-adapter/mv3-writable/build-isolated.mjs`），没有手改 |

**坐标基准（一处刻意的保守设计）**：不直接写 `rect.top + shift`。宿主的内联 `top` 是它自己坐标系里的值，我们是外人，不该替它决定基准（真机上 `.context-menu` 若是 `fixed` 两者相等，若是 `absolute` 且页面滚过就差一个 `scrollY`）。所以先按客户区坐标算出目标顶边，再把**差值**加回宿主原本的内联值；宿主没写过内联 `top` 时退回 `rect.top` 当基准。

横向一律不碰（宿主的 `.submenu-left` 已经在做）；子菜单仍走 #34 的 `fitInViewport()`，它量的是**夹取之后**的坐标系，两者天然叠好。

## 3. 六条验收用例：红 → 绿

测试都在 `prototypes/version-adapter/test/menu-lists.test.mjs`，用手写假 DOM（【规则】）。本票给假 DOM 补了三样几何：`elementFromPoint`（返回最深的、带盒子的那个节点）、`contains`、以及会**跟着内联样式动**的矩形桩 —— 位置随 `style.top` 平移、高度被 `style.max-height` 压住，于是「上移之后底边还在不在视口里」是量出来的，不是把期望值抄一遍。

红（实现之前，原文）：

```
ℹ tests 22
ℹ pass 14
ℹ fail 8
```

| # | 用例 | 红原文（verbatim） | 绿 |
| --- | --- | --- | --- |
| 1 | `the menu is lifted so the added item itself stays inside the viewport`（`menu-lists.test.mjs:418`） | `AssertionError [ERR_ASSERTION]: 插件项底边仍在视口外：bottom=942` | ✔ |
| 2 | `the menu is lifted by exactly the overshoot`（`:430`） | `AssertionError [ERR_ASSERTION]: 夹取后菜单底边必须正好落在 innerHeight - EDGE，误差 0` + `943 !== 904` | ✔ |
| 3 | `the added item is still hit-testable at its own centre after the clamp`（`:441`） | `AssertionError [ERR_ASSERTION]: 插件项中心必须在视口内：y=922.5` | ✔ |
| 4 | `a menu taller than the viewport is pinned to the top edge and capped instead of pushed off`（`:467`） | `AssertionError [ERR_ASSERTION]: 上移会把菜单顶边顶出上沿，必须夹回 EDGE` + `'' !== '8px'` | ✔ |
| 5 | `hiding the menu clears the inline clamp completely`（`:480`） | `AssertionError [ERR_ASSERTION]: 夹具自检：hide 之前确实写过内联样式` + `'' !== '8px'`（见下方说明） | ✔ |
| 6 | #34 那四条子菜单用例（票面写作「三条」，实际是四条） | 修复前后**都绿**（`✔ a submenu hanging 120px below the viewport is lifted back inside it` / `✔ a submenu that already fits keeps no inline offset at all` / `✔ closing clears the inline fit so the next open measures from zero again` / `✔ a submenu taller than the room above it is pinned to the top edge and capped, not pushed off-screen`） | ✔ |

**关于第 5 条的诚实说明**：这条的**主体断言**（`hide 之后必须是空串，不是 0px / auto`）在「实现之前」是**不可能红的** —— 没实现时根本没人写内联样式，清不清都是空串。它的红来自**变异 B**（删掉关闭时那行还原），原文见 §4。实现之前先红的是它的夹具自检（「hide 之前确实写过内联样式」），这条自检的作用是防止用例变成永远为真的空转。

另有两条**加出来的**用例（票面只要求六条，这两条是「别让实现走捷径」的靶子，属于只增不减）：

- `a menu that already fits keeps no inline offset at all`（`:453`）：菜单整块在视口里时 `style.top` / `maxHeight` 都必须是空串、且不许滚。没有它，「无条件上移」也能让上面几条全绿（见变异 C）。
- `hiding puts the host own inline position back, and never clobbers a newer one`（`:492`）：宿主先写过 `top:746px` 时，关闭要还原成 `746px`；宿主在两次打开之间改成 `500px` 时，关闭**不许**把它抹回我们的旧值。
- `a capped menu scrolls the added item into view`（`:509`）：收高度之后插件项还看不见时，`scrollIntoView` 必须被调用一次且参数是 `{ block: 'nearest' }`。
- `opening the submenu measures from the clamped menu position, not the original one`（`:527`）：子菜单按夹取**之后**的坐标算（同一块子菜单在夹取前会溢出 26px，夹取后 831..891 已装得下，所以一条内联样式都不该写）。

绿：

```
ℹ tests 23
ℹ pass 23
ℹ fail 0
```

## 4. 变异

每次变异都用 `git checkout HEAD -- prototypes/version-adapter/menu-lists.mjs` 还原，并核对 `git hash-object --path=` 与 `HEAD:` 相等。

| 变异 | 做法 | 结果 |
| --- | --- | --- |
| A | 在 `fitMenu` 的矩形守卫之后立刻 `return fit;`（等于删掉「上移」那段） | `ℹ tests 22 / ℹ pass 14 / ℹ fail 8`，八条红原文与 §3 的红完全一致（`插件项底边仍在视口外：bottom=942`、`943 !== 904`、`插件项中心必须在视口内：y=922.5`、`上移会把菜单顶边顶出上沿…`、`夹具自检：hide 之前确实写过内联样式`、`滚完插件项仍未完全可见：{"top":444,"bottom":484,…}`、`夹具自检：菜单已经上移 39`） |
| B | 删掉 `removeNodes()` 里的 `restoreMenu(current.root, current.menuFit);` | `ℹ tests 22 / ℹ pass 20 / ℹ fail 2`；红原文：`AssertionError [ERR_ASSERTION]: hide 之后必须是空串，不是 0px / auto`、`AssertionError [ERR_ASSERTION]: 还原宿主原本的内联 top` |
| C | 删掉 `if (shift === 0) return fit;`（装得下也照写） | `ℹ tests 23 / ℹ pass 22 / ℹ fail 1`；红原文：`AssertionError [ERR_ASSERTION]: 装得下就不该写内联 top` |

A 证「上移」那段是必需的；B 证「关闭时清空」是必需的（也是第 5 条真正的红）；C 证反向用例真的会咬人。

## 5. 全量回归

【隔离】跑法：先 `Copy-Item prototypes\version-adapter\test\mv3-electron.cjs C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs -Force`，两侧 SHA-256 相等才继续（本轮两侧都是 `B99D71B497E1B16AE0AD47A85E2F1B87F6A65999142EC6DC4939C2D3A525CC67`）。跑之前确认没有别的 `node --test` 在跑（合并代理的最终门禁会写 `%TEMP%\final-gate-batch.txt`，当时该文件不存在、进程列表里没有 `node --test`）。前台单跑，`--test-concurrency=1`：

```
ℹ tests 417
ℹ pass 404
ℹ fail 0
ℹ cancelled 0
ℹ skipped 13
ℹ todo 0
ℹ duration_ms 191579.0851
```

**与票面给的基线不一致，如实记录**：票面写的基线是 `366 / 353 / 0 / 13`，本树实测是 `417 / 404 / 0 / 13`。差额 51 不是本票造成的 —— 本票只加了 9 条用例（8 + 1），而 `0364e80` 上的静态 `test(` 计数是 406（tip 是 415），也就是基线本身应该是 `408 / 395 / 0 / 13`。`366` 那组数字来自更早的轮次（#34 时全量是 `370 / 357 / 0 / 13`），此后 #42/#43/#28 等工作合进来把用例数推上去了。**本票的净增量是 9 条、失败 0**。

## 6. 生成物与打包

【规则】生成物判定一律 `git hash-object --path=`（不用 `--no-filters`，本仓库 `core.autocrlf=true`），并与 `HEAD:` 比对：

| 文件 | `git hash-object --path=` | 与 `HEAD:` |
| --- | --- | --- |
| `prototypes/version-adapter/mv3-writable/lists-bundle.js` | `53ee78cfeda579b6a58b141ff020e4cb9ca94cdd` | 相等 |
| `prototypes/version-adapter/mv3-writable/isolated.js` | `cbaddb6582a1f4975478b6021a97a98795d2c9b6` | 相等（本票未改） |
| `prototypes/version-adapter/mv3-writable/worker.js` | `0cb6dcdf8e55…` | 相等（本票未改） |
| `prototypes/version-adapter/mv3-writable/capability-main.js` | `a003d7250ee6…` | 相等（本票未改） |

`build-isolated.mjs` 连跑两次，`lists-bundle.js` 的 blob 都是 `53ee78cf…`（确定性），包内 0 处手改痕迹；`fitMenu` / `revealItem` / `restoreMenu` 在生成物里分别落在 `lists-bundle.js:1565` / `:1592` / `:1603`，接线在 `:1764`。

【规则】打包（`node build-package.mjs --out <仓库外目录>`，连打两次）：

| 项 | 值 |
| --- | --- |
| ZIP | `C:\Users\USER\.codex\scratch\moekoe-ticket44-package\moekoe-multi-playlist-1.0.0.zip` |
| 字节数 | **92790** |
| ZIP SHA-256 | `09F4F9E98B65F7FB66D1635EBEC91AA70015E755773D83C8BCB891EF0F338849` |
| 第二次打包 | 92790 B / 同一个 SHA-256（逐字节相同） |
| `node verify-package.mjs <zip>` | `"ok": true`，`"errors": []`，6 个条目 |

六条目逐个核对（包内 sha256 == 工作区 LF 内容 sha256；blob == `HEAD:`）：

| 条目 | 包内字节 | 包内 SHA-256 | 工作区 LF sha256 | `HEAD:` blob |
| --- | --- | --- | --- | --- |
| `manifest.json` | 783 | `fb53bdd25529…` | 同 | `9e6894a09a7a…` |
| `panel.css` | 12037 | `1e9ae4066156…` | 同 | `dbc51102960e…` |
| `worker.js` | 38033 | `3213b3aa68eb…` | 同 | `0cb6dcdf8e55…` |
| `lists-bundle.js` | 97978 | `4e3a11d82a51…` | 同 | `53ee78cfeda5…` |
| `isolated.js` | 60699 | `a43942338ec0…` | 同 | `cbaddb6582a1…` |
| `capability-main.js` | 47676 | `eaff9dc9eb54…` | 同 | `a003d7250ee6…` |

本票只改了 `lists-bundle.js` 一个条目（其余五个与上一轮完全相同），说明打包没有夹带别的东西。

## 7. 已知限制 / 没做没改

- **还没有真机复验**【真】。全部证据是【规则】（假 DOM 单测）+【隔离】（`test:all` 里的 Electron 场景回归）。§1 的现场数据来自**上一轮的包**（7x5/7s 那一版，85097 B / `1790457C…`），**不是**本轮 tip 打出来的包（92790 B / `09F4F9E9…`）。真机复验延后到下一轮，届时要在同一位置（94 首歌单、滚到底、右键最后一行）重跑一次并记录 `elementFromPoint` 的结果。
- **只在 `show()` 夹一次**。之后 `setHint` / `askConflict` 往子菜单里追加 `<li>` 会让菜单长高，可能再次溢出；这一轮不重夹（与 #34 的同类残留边界一致）。真机若观察到「点了之后菜单又被顶出去」，那是另一张票。
- **没做**：没有给宿主节点加任何事件监听（`mouseenter` / `mouseleave` / `keydown` 仍只挂在我们自己注入的 `li` 上）；没有改宿主 CSS 与 DOM 结构；没有 `!important`；只写 `top` 与 `max-height` 两条内联声明；横向没碰。
- **没改**：`README.md`（票面没要求，状态说明写在这里）；`docs/requirements/*`；宿主的任何文件。
- **没验证的假设**：真机上 `.context-menu` 的定位方式（`fixed` 还是 `absolute`）。改法已经用「只改位移」回避了这个假设，但假 DOM 里两者无法区分 —— 真机复验时若菜单在**页面滚动后**位置跳变，说明这个假设仍然渗进了实现。

## 8. 教训

- **假 DOM 的 `style` 必须默认空串**。`CSSStyleDeclaration` 没设过的属性读出来是 `''`；用普通对象的话「从没写过」是 `undefined`，「关闭时被清空」与「本来就没写」就分不开了。
- **矩形桩要跟着内联样式动**。桩如果只会返回写死的坐标，断言就退化成把期望值抄一遍，实现随便写都能过。
- **宿主的内联 `top` 是绝对坐标，子菜单的内联 `top` 是相对偏移**。同一个 `style.top`，两处语义完全不同；桩必须分开建模，否则测试会替实现圆谎。
- **反向用例才挡得住捷径**。「装得下就一条都不写」这条没有测试时，无条件偏移的实现也能全绿（变异 C 就是这么被抓出来的）。
- **票面给的基线可能已经过期**。跑完全量先核对数字与票面对不对得上，对不上要查清差额来源（本轮是合并进来的其它票），别默默把自己的增量算进去。

## 9. 提交清单

| 提交 | 内容 |
| --- | --- |
| `b087002` | `test(7x7):` 八条红用例 + 假 DOM 的几何补件（`elementFromPoint` / `contains` / `scrollTop` / 菜单与插件项的矩形桩 / `layoutOnAppend`） |
| `f1710bf` | `fix(7x7):` `fitMenu` / `revealItem` / `restoreMenu` + 接线，`lists-bundle.js` 重新生成 |
| `ee56c9f` | `test(7x7):` 反向用例「装得下就不许写内联样式」（变异 C 的靶子） |
| `4d26241` | `fix(7x7):` 夹取只改位移、不替宿主决定基准坐标，`lists-bundle.js` 重新生成 |
| 本条 | `docs(7x7):` 本文件 |

tip：`4d26241`（本文件提交之后以 `git log` 为准）。`git status --porcelain` 为空。

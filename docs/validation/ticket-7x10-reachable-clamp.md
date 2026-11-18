# 票 #50（7x10）验证记录：把「在视口内」换成「点得到」

分支 `implement/ticket-50`，基线 `3c89fa6`，本轮 tip 见文末。分级：【真】真机实测、【隔离】隔离环境（生成物 + 桩宿主）、【规则】纯规则单测、【源码】读源码得出。

本票只做一件事：**我们注入的那一项和它展开的子菜单，必须真的能被指针够到。** 不改宿主 CSS、不改宿主 DOM 结构、不给宿主节点加事件监听、不用 `!important`、不写死任何宿主类名。

## 1. 现场与根因

【真】#44（7x7）把宿主菜单夹回了视口，「菜单底边 ≤ `innerHeight - 8`」这一关确实过了。用户仍然说最后一行的歌右键点不到。真机复验（2026-11-18 凌晨，`#/PlaylistDetail`，`innerHeight 912`）把两层分开看清了：

| 观测 | 值 | 归属 |
| --- | --- | --- |
| 我们的子菜单 | `705–903`，内联 `top:-27px`，超出底边 `-9`（在视口内） | #34 的夹取，**是对的** |
| 用户看到的 71px 溢出 | `786–983`，**无内联 top** | 宿主自己的子菜单（挂在第一项「添加到歌单」上），不是我们注入的节点 |

宿主子菜单那 71px 属于宿主行为：不是我们注入的节点，本票不动，也不该动。

真正坏掉的是另一个点：宿主菜单 `746–904`，插件项 `863–902`——**矩形全在视口内，中心点却点不到**。

【源码】根因是层叠上下文。宿主把 `.context-menu` 放在 `DIV.detail-page` 里，它的祖先 `DIV.page-route-view` 带 `will-change: opacity`，这会新建一个层叠上下文，把菜单的 `z-index:1000` 关在这棵子树里；播放条 `DIV.player-container`（`position:fixed`、`z-index:98`、`832–912`）在这棵子树之外，于是照样压在上面。命中链：

```
IMG(840–904) → DIV.album-art → DIV.player-bar(832–912) → DIV.player-container
```

所以 `innerHeight - EDGE`（= 904）是**错误的下界**：892、902 都在视口里，却都被盖住。`document.elementFromPoint` 在插件项中心取到的是播放条封面，指针进不去，`mouseenter` 不触发，子菜单永远不展开。

结论：不变量不是「矩形在视口内」，而是「**这个点现在归我**」。

## 2. 改法

只动 `prototypes/version-adapter/menu-lists.mjs`（+ 测试），全部新增函数 + 三处接线。

| 位置 | 做了什么 |
| --- | --- |
| `prototypes/version-adapter/menu-lists.mjs:102` `function coverDepth(document, rect, subtree)` | 问浏览器「这个点现在归谁」：`elementFromPoint` 命中的不在自己的子树里，就返回被盖深度 `ceil(rect.bottom - 遮挡物顶边) + EDGE`；量不到返回 `0`（不判、不动），遮挡物没有盒子则至少挪一个 `EDGE` |
| `prototypes/version-adapter/menu-lists.mjs:93` `function hitAt(document, rect)` | 没有 `elementFromPoint`（旧环境 / 假 DOM）或没命中就返回 `null` —— 宁可什么都不做，也不凭空虚构遮挡物 |
| `prototypes/version-adapter/menu-lists.mjs:113` `function insideBox(rect, box)` | 子项是否落在子菜单自己的可见框里（被 `max-height` 切在框外的，整体挪多少都没用）。0.5px 容差，量不到不判死 |
| `prototypes/version-adapter/menu-lists.mjs:218` `function fitMenu(root, view, item, document)` | 第一段仍是 #44 的视口夹取（改走 `setMenuTop`）；第二段：命中测试不通过就整体上移「被盖深度 + EDGE」，最多 `ATTEMPTS = 3` 次；到顶就夹回 `EDGE` 并改收 `max-height`；仍挪不开就在插件项上写 `data-moekoe-fit="cramped"`，挪得开就删掉标记 |
| `prototypes/version-adapter/menu-lists.mjs:155` `function fitInViewport(submenu, view, options)` | 第一段仍是 #34 的纵向夹取；第二段对每个 `options.entries` 里的列表项做同样的命中测试，上移 ≤3 次，到顶则收 `max-height` 到遮挡物顶边之上，并把「第 N 项现在点不到」写进 `data-moekoe-unreachable`（逗号分隔下标） |
| `prototypes/version-adapter/menu-lists.mjs:135` / `:145` `setMenuTop` / `setSubmenuTop` | 两种内联 `top` 语义必须分开：宿主菜单的内联 `top` 是**客户区绝对坐标**（`ContextMenu.p()` 写 `top:<clientY>px`），子菜单的内联 `top` 是**相对 CSS 锚点 `top:0` 的偏移**。两者都只把差值加回原值，不替对方决定基准 |
| `prototypes/version-adapter/menu-lists.mjs:127` `function clearFit(submenu)` | 关闭时清 `top`、`max-height` 与不可达标记，下一次从零开始量 |
| `prototypes/version-adapter/menu-lists.mjs:374` `toggleSubmenu(true)` | 接线：`fitInViewport(current.submenu, document?.defaultView ?? globalThis, { document, entries: current.entries, subtree: current.item })` |
| `prototypes/version-adapter/menu-lists.mjs:445` `show()` 里 `ul.append(item)` 之后 | 接线：`const menuFit = fitMenu(root, view, item, document);` |
| `prototypes/version-adapter/menu-lists.mjs:289` `removeNodes()` | 先 `restoreMenu(current.root, current.menuFit)` 再摘节点，并清掉两个标记 |
| `prototypes/version-adapter/mv3-writable/lists-bundle.js` | **重新生成**（`node prototypes/version-adapter/mv3-writable/build-isolated.mjs`），没有手改 |

两个标记都写在**我们自己注入的节点**上（`data-moekoe-fit` 在插件项 `<li>`，`data-moekoe-unreachable` 在子菜单 `<ul>`），绝不写到宿主的 `.context-menu` 根上。

**为什么不写死宿主类名**：把 `.player-container` / `.player-bar` 当作下界，等于把一处会静默失效的耦合钉进来——宿主改个类名、换个容器、把播放条改成可折叠，代码就悄悄回到 bug 状态，而且没有任何测试会红。命中测试问的是浏览器「这个点归谁」，宿主怎么改都不影响判断。

横向一律不碰（宿主 `.submenu-left` 已在做）。

## 3. 八条用例：红 → 绿

测试都在 `prototypes/version-adapter/test/menu-lists.test.mjs`（【规则】）。本票给假 DOM 补的几何：`coverLayer()`（后挂载、`left/right` 铺到 4000 的遮挡层）、`stubEntries()`（子项跟着子菜单走）、以及 `FIELD = { top: 746, height: 197, offset: 157, itemHeight: 39, innerHeight: 912 }` 这组真机数字。

红（实现之前，原文）：

```
ℹ tests 31
ℹ suites 0
ℹ pass 25
ℹ fail 6
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

| # | 用例 | 红原文（verbatim） | 绿 |
| --- | --- | --- | --- |
| 1 | `the added item is lifted out from under the layer that covers it, not just into the viewport`（`menu-lists.test.mjs:598`） | `AssertionError [ERR_ASSERTION]: 插件项中心命中的是压在它上面的层（DIV）：hover 与点击都落不到它身上` | ✔ |
| 2 | `the lift clears the covering layer entirely, and by exactly cover depth + EDGE`（`:611`） | `AssertionError [ERR_ASSERTION]: 插件项整块都得挪到遮挡物顶边之上，只挪中心点不算：bottom=903` | ✔ |
| 3 | `every list in the submenu is hit-testable at its own centre after it opens`（`:623`） | `AssertionError [ERR_ASSERTION]: 第 3 项点不到，命中的是 DIV` | ✔ |
| 4 | `a submenu that cannot clear the layer is capped and says which rows are unreachable`（`:645`） | `AssertionError [ERR_ASSERTION]: 可用高度收到遮挡物顶边之上，剩下的交给宿主的 overflow:auto` + `'' !== '52px'` | ✔ |
| 5 | `a menu that cannot clear the layer records that it did not fit`（`:666`） | `AssertionError [ERR_ASSERTION]: 夹不开就要留「空间不足」标记，不许假装调得动` + `null !== 'cramped'` | ✔ |
| 6 | `a menu that nothing covers is not moved an extra pixel`（`:678`） | （反向用例，实现前即绿——它就是防「无条件偏移」的那一条） | ✔ |
| 7 | `hiding clears the reachability markers along with the inline fit`（`:689`） | `AssertionError [ERR_ASSERTION]: 夹具自检：展开时确实不可达` + `null !== '1,2,3,4'` | ✔ |
| 8 | `the clamp never hard-codes a host class name as a boundary`（`:709`） | （规则用例，读源码断言不得出现宿主类名，实现前即绿） | ✔ |

用例 7 的红是**夹具自检**先红：实现之前根本不存在这个标记，所以先红在「夹具前提不成立」这一步，而不是红在断言标记被清掉。这是诚实的红，不是被改过的红。

绿：`ℹ tests 31 / ℹ pass 31 / ℹ fail 0`。

已有关卡#34 的四条、#44 的九条全部保持绿，没有一条被削弱或改写。本文件在基线时是 23 条，现在是 31 条，新增 8 条。

验收对位：①→用例 1；②→用例 3；③→用例 4 + 用例 5；④→用例 7（`hide` 之后两个内联样式必须是空串）；⑤→上面「已有关卡全绿」；⑥→第 5、6 节。

## 4. 变异

每条都手动改坏、跑测试、再 `git checkout HEAD -- prototypes/version-adapter/menu-lists.mjs` 还原，还原后 blob 核回 `9bbd6679039af0c5284e1f6539ecc918c0965b7c`（= `HEAD`）。

| 变异 | 改法 | 结果 | 红原文 |
| --- | --- | --- | --- |
| A | 在 `fitMenu` 第二段之前插入 `return fit;`，删掉按命中测试上移那一段 | `ℹ tests 31 / pass 28 / fail 3`（用例 1、2、5） | `插件项中心命中的是压在它上面的层（DIV）：hover 与点击都落不到它身上`；`插件项整块都得挪到遮挡物顶边之上，只挪中心点不算：bottom=903`；`夹不开就要留「空间不足」标记，不许假装调得动` + `null !== 'cramped'` |
| B | 注释掉 `removeNodes()` 里的 `restoreMenu(current.root, current.menuFit)`，关闭时不清内联样式 | `ℹ tests 31 / pass 28 / fail 3`（用例 7 + #44 的两条） | `'8px' !== ''`；`'707px' !== '746px'`；`'8px' !== ''` |
| C | 把 `if (still.length) submenu.setAttribute(UNREACHABLE_ATTR, …)` 改成 `if (false) …`，不写不可达标记 | `ℹ tests 31 / pass 29 / fail 2`（用例 4、7） | `null !== '1,2,3,4'`；`null !== '1,2,3,4'` |

三个变异都让对应的用例真的红了，说明这些断言是有咬合的，不是摆设。

## 5. 全量回归

`prototypes/version-adapter/test/mv3-electron.cjs` → `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧 SHA-256 相等：

```
B99D71B497E1B16AE0AD47A85E2F1B87F6A65999142EC6DC4939C2D3A525CC67
```

跑之前确认没有别的 `node --test` 在跑（当时在跑的 node 是 DSH web、billion-context、computer-use MCP、额度挂件，均与测试无关；`%TEMP%\final-gate-batch.txt` 是当天 5:04 的陈旧残留）。

前台单次 `npm run test:all`（`MOEKOE_TEST_ELECTRON` 指向复制运行时的 exe，`--test-concurrency=1`）：

```
ℹ tests 437
ℹ pass 424
ℹ fail 0
ℹ skipped 13
ℹ todo 0
ℹ duration_ms 228539.6049
```

孤立跑 `npm test`（纯 Node，不含 Electron 用例）：`ℹ tests 373 / ℹ pass 373 / ℹ fail 0`。

## 6. 生成物与打包

`lists-bundle.js` 由 `node prototypes/version-adapter/mv3-writable/build-isolated.mjs` 生成，连跑两次，`git hash-object --path=` 两次一致：

```
a7298da806fd5e55f3758713e51e8827c4209236
```

按 `HEAD` 重打包，连打两次字节完全一致：

| 项 | 值 |
| --- | --- |
| zip | `C:\Users\USER\AppData\Local\Temp\moekoe-package\moekoe-multi-playlist-1.0.0.zip` |
| 字节 | `99100` |
| SHA-256 | `6834D20EC8DDCFDF7F5E3A6DB4B1194979B8CA90EC33E17936A8B9387F2510F4` |
| `verify-package.mjs` | `"ok": true`，`"errors": []`，条目数 6 |

六条目逐个 `git hash-object --path=` 与 `HEAD:` 比对，全等：

| 条目 | 字节 | blob（`HEAD:` 同值） |
| --- | --- | --- |
| `manifest.json` | 783 | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` |
| `panel.css` | 12037 | `dbc51102960e11badc156e5eed67ae515f4df22a` |
| `worker.js` | 38033 | `0cb6dcdf8e5575a3e32e8e012477645884f96ebc` |
| `lists-bundle.js` | 104895 | `a7298da806fd5e55f3758713e51e8827c4209236` |
| `isolated.js` | 67788 | `0ce0b3a7f30e8768669f09a218583ff54ed68268` |
| `capability-main.js` | 51552 | `a14816d8839300c4ffa13f4034a3ae1f700313b7` |

（包内条目字节数是 WORKING-TREE 口径，`git hash-object --path=` 按 `core.autocrlf=true` 归一后再比，所以字节数与 blob 不等长是预期的。）

越界词在 `menu-lists.mjs` 里零命中：`player-container` 0、`player-bar` 0、`album-art` 0、`detail-page` 0、`page-route-view` 0；样式赋值里带 `important` 的行 0（文件里唯一一处 `!important` 是注释第 66 行「不用 `!important`」）。

## 7. 已知限制 / 没做没改

- **真机未复验**。本节所有【真】几何来自 2026-11-18 凌晨那一轮的现场采集（当时装的是 7x5/7s 包，`85097 B` / `1790457C…`），**不是**本节第 6 节这个新包的实测。新包的实机复验推迟，需要在真实账号上再右键最后一行确认一次。
- **命中测试是打开时量一次的**。子菜单打开之后再追加的提示行 / 冲突行（`setHint` / `askConflict` 往 `<ul>` 里加 `<li>`）会把它撑高几行，可能重新盖到底边——那一次不会自动重夹。
- **`ATTEMPTS = 3` 是硬上限**。遮挡物在 3 次上移内仍盖住，就收高度并记「不可达」，不会无限试。
- **`data-moekoe-unreachable` 只是如实记录**，插件目前没有消费它的界面（不在本票范围）。写它是因为票面明确要求「不许假装成功」。
- 宿主自己那个 71px 溢出的子菜单**没修也没碰**——不是我们注入的节点。
- 宿主 CSS、宿主 DOM 结构、宿主节点上的事件监听，一处都没动。

## 8. 教训

- **「在视口里」和「点得到」是两件事**。#44 的夹取逻辑没错，错在不变量选窄了：矩形在视口内只是必要条件。真正该问浏览器的是 `elementFromPoint`。
- **改函数签名必须 grep 全部调用点**。本轮把 `coverDepth(document, target, rect, subtree)` 收成 `(document, rect, subtree)` 时漏了 `reachableIn` 那一处，`boxOf(entry)` 被当成 `document` 传进去，3 条用例立刻红（`第 3 项点不到`）。JS 里参数错位是静默的。
- **假 DOM 的每个桩都要能承受 `null`**。命中测试让「没有盒子」变成常态（旧夹具不桩插件项），不 null 容忍的话，老用例是崩掉而不是保持绿。
- **标记只写自家节点**。`data-moekoe-fit` / `data-moekoe-unreachable` 挂在我们的 `<li>` 和 `<ul>` 上，宿主 `.context-menu` 上什么都不留。
- **反向用例是必需的**。「本来就点得到时一条内联样式都不许写」这一条，把「无条件偏移」那种假绿挡住了。

## 9. 提交清单

| 提交 | 内容 |
| --- | --- |
| `c2b5a6b` | `test(7x10):` 8 条用例 + 假 DOM 几何扩展（红：6 条） |
| `18d2240` | `fix(7x10):` 命中测试求下界 + 收高度 + 如实标记点不到的项 |
| `32ae349` | `chore(7x10):` 按源文件重建 `lists-bundle.js`（生成物，blob `a7298da8`） |

本轮 tip 见 `git log --oneline -1`。

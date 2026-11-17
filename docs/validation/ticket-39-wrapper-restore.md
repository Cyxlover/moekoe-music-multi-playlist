# 票 #39（7v）验证记录：菜单包装可还原、按当前实例重装、清理幂等

分支 `implement/ticket-39`，基线 `6f2a45b`（集成分支 `integration/multi-playlist` 的 tip）。分级：【源码】读源码得出、【隔离】隔离环境（vm 里跑生成物 `capability-main.js` + 桩宿主）、【规则】纯规则单测、【真】真机实测（本票未做，见 §6）。

本票修的是 #4 留下的缺陷：**插件装了 `ContextMenu.exposed.openContextMenu` 的包装，却从不拆。**

## 1. 现场

`6f2a45b` 上的 `capability-main.js`：

- `:603` `captured.set(owner, { original, wrapper });`、`:604` `owner.exposed.openContextMenu = wrapper;` —— 装上了，并记下了宿主原函数。
- `:626-641` 的 `pagehide` 清理只做三件事：摘 `message` 监听、`clearInterval(menuTimer)`、`delete window.__moekoeCapabilityBridge`。**`captured` 里记着的原函数一次都没用上。**

后果有两层：

1. **重载/退出时包装还留在宿主对象上。** 故事 76 要求「重载和退出时移除插件自己的菜单、监听及包装，以便不产生重复入口或残留影响」。
2. **路由换页时包装留在已经卸载的实例上，新页面的实例完全没有包装。** 宿主每个页面各挂一个 `ContextMenu` 实例（`q(kA,{ref_key:'contextMenuRef',ref:s,playerControl:e.playerControl})`，Home / DiscoverNewSongContent / PlaylistDetail / Search 各自一处，源码核对见 `docs/validation/ticket-4-online-menu-and-lists.md`）：离开页面时旧实例随页面卸载，新页面是新实例、方法没被包装，而 `installMenuCapture` 只在 `menuTick` 首次装上时跑一次就停表（`menuTimer` 被 `clearInterval`）。

全仓 grep `popstate` / `pushState` / `history.` 在 `prototypes/` 下 **0 命中** —— 插件从来没有感知过路由。

## 2. 三条要求与实现

规格原文：`docs/requirements/multi-playlist-issue-spec.md:96`（故事 76）与 `:122`（「清理仅移除本插件拥有的监听、观察器、菜单和函数包装」）。

改动只在**源**：`prototypes/version-adapter/mv3-writable/capability-bridge.txt`（`:220-302` 与 `:336-354`）。`capability-main.js` 由 `node mv3-writable/build-main.mjs` 重拼，没有手改。

### 2.1 按引用还原，宿主换过就不动

```
const captured = new WeakMap();      // owner -> { original, wrapper }
const capturedOwners = new Set();    // 只为让 WeakMap 可遍历（WeakMap 不可枚举）
```

`releaseMenuCapture(owner)`（`capability-bridge.txt:245`）：

1. 没有记录就 `return false`（幂等的第一层）；
2. 先 `forgetCapture(owner)` 把它从 `captured` 与 `capturedOwners` 同时删掉 —— **不会长期攥着已卸载的组件**；
3. 若 `contextOwner === owner`，把它占着的 `lastContext` 一并清掉；
4. 读**当前**属性：`if (current !== record.wrapper) { restoreSkips += 1; return false; }` —— **宿主已经把该属性换成别的函数时不动它**，只记一笔；
5. 否则 `owner.exposed.openContextMenu = record.original;`（引用相等地写回）。

`restoreSkips` 通过 `context` 动作的应答暴露成 `skippedRestores`（`:165`），所以「清理没有覆盖宿主」在真机上也是可观察的，而不是只停在代码注释里。

### 2.2 路由变化：每次按当前组件树重新确认「谁在用」

**没有**加 `popstate`/`hashchange` 监听。理由：

- 宿主的实际路由是 **hash** 变化（`pushState` 在 bundle 里只有 1 处，且带 `e.indexOf('#')` 分支；`#/` 出现 3 次），而 `hashchange` 计数为 0 —— vue-router 自己在 `popstate` 里处理，插件去监听等于依赖实现细节；
- 事件的触发与否和「组件树里现在是谁」并不等价（`replaceState` 不触发 `popstate`）。

改成：**`context` 动作（每次菜单打开前都会走一次）按 `host.components()` 重新定位 owner**（`capability-bridge.txt:264`）：

1. 找到当前组件树里那个 `__name === 'ContextMenu'` 且 `exposed.openContextMenu` 是函数的实例；
2. **先把其它所有已捕获的 owner 释放掉**（`:274` 的循环）—— 离开的页面当场还原，不会因为「不是当前 owner 了」就漏掉；
3. 当前 owner 已有记录且属性仍是我们的 wrapper → 直接算装好了（`return true`）；
4. 属性已不是我们的 wrapper（宿主自己换过函数）→ 丢掉旧记录，**按当前函数重新装**；否则包装会把调用转给已经不用的旧函数；
5. 没记录 → 正常装。

因此「包装挂着的对象不是当前页面在用的那个」在每次菜单打开时都会被纠正，而不是等到某个事件。

### 2.3 清理幂等

```
let cleaned = false;
function cleanup() {
  try { window.removeEventListener('message', receive); } catch { }
  if (menuTimer) { clearInterval(menuTimer); menuTimer = null; }
  if (!cleaned) { releaseAllCaptures(); cleaned = true; }
  menuHost = null; lastContext = null; contextOwner = null;
  delete window.__moekoeCapabilityBridge;
}
window.addEventListener('pagehide', cleanup, { once: true });
```

- `releaseAllCaptures()` 遍历 `[...capturedOwners]`，每个都包 `try/catch`，`catch` 里只 `forgetCapture`；
- **每个对象都按引用判断**，所以重复调用是空操作；
- `removeEventListener` 也包了 `try`：第二次调用同样不抛；
- `cleaned` 只用来跳过整轮遍历，不是正确性的依赖。

## 3. 红 → 绿

按流程先写用例并单独提交（`test(39)`），再改实现（`fix(39)`）。

新文件 `prototypes/version-adapter/test/wrapper-restore.test.mjs`（180 行，8 条）跑的是**真的生成的** `capability-main.js`（经 `test/bridge-harness.mjs` 放进 `vm`），宿主 `ContextMenu` 由测试提供 —— 断言看的是宿主对象上的属性引用，不是插件自己回报了什么。

夹具随之改了两处（`test/bridge-harness.mjs`）：

- `bootBridge({ contextMenus })`：原来的 `appRoot._vnode.component.subTree` 只有 `playerComponent` 一个子节点，`activeComponents` 看不到任何 `ContextMenu`；现在改成 `{ children: [...] }`，由 `setMenus(list)` 替换，用来模拟路由换页。
- `window.removeEventListener` 原来是空实现，现在按真实语义从 `listeners` 里 `splice`。**空实现会让「清理后仍然收消息」这类缺陷看不出来。**返回值也相应扩出 `window / listeners / document / appRoot / scene / setMenus / outbox`。

先红（把 `capability-main.js` 换回基线 `6f2a45b` 的版本 —— `git hash-object` = `d339891b506ed07deb48c6d617df230b7d657908`，跑同一份测试）：

```
ℹ tests 8
ℹ pass 3
ℹ fail 5
✖ pagehide puts the host function back by reference instead of leaving our wrapper on it
✖ cleanup can run again without throwing
✖ a function the host swapped in gets wrapped afresh instead of losing capture
✖ a route change rebinds the wrapper to the page that is actually on screen and releases the old one
✖ pagehide after a route change restores every page it ever wrapped
```

失败原文示例：`AssertionError [ERR_ASSERTION]: 清理后必须按引用还原成宿主原函数`、`重复清理之后仍然是宿主原函数`、`离开的页面必须被还原，不能留着包装`、`Expected "actual" to be reference-equal to "expected"`。

三条没红的是**反向保护**，本来就应该在基线上也通过：`cleanup never overwrites a function the host put back by itself`（基线根本不还原，所以「不覆盖」自然成立）、`cleanup also drops the message listener it installed`（基线确实摘了监听）、`the wrapper still passes the host arguments through untouched`（基线的包装本来就透传）。留着它们是为了万一将来「还原」写成盲写，能立刻红。

绿（当前 tip）：

```
node --test test/wrapper-restore.test.mjs
ℹ tests 8   ℹ pass 8   ℹ fail 0
```

八条与三条要求的对应：

| # | 测试名 | 观察的是什么 |
| --- | --- | --- |
| 要求 1 | `pagehide puts the host function back by reference instead of leaving our wrapper on it` | 清理后 `target.openContextMenu === 宿主原函数`（引用相等） |
| 要求 1 | `cleanup never overwrites a function the host put back by itself` | 宿主自己换了函数，清理后仍是宿主那个函数 |
| 要求 3 | `cleanup can run again without throwing` | 同一个 handler 再调两次不抛，且仍是原函数 |
| 要求 3 | `cleanup also drops the message listener it installed` | 清理前 1 个 `message` 监听，清理后 0 个 |
| 延伸 | `a function the host swapped in gets wrapped afresh instead of losing capture` | 宿主换函数后 `context` 动作重装；调用转给宿主**当前**函数；还原也还原成当前函数 |
| 要求 2 | `a route change rebinds the wrapper to the page that is actually on screen and releases the old one` | `setMenus([新页面])` 后旧页面引用还原、新页面被包装；新页面右键捕获到的是新歌 |
| 要求 2 | `pagehide after a route change restores every page it ever wrapped` | 换页后再清理，两个页面都还原 |
| 反向 | `the wrapper still passes the host arguments through untouched` | 原方法只被调一次、第 3 个参数照传、返回值原样透传 |

踩过的坑：桥的上下文对象来自 `vm` 沙箱（另一个 realm），`assert.deepEqual(answer.context, {...})` 会因原型不同而失败，**而 `actual` 与 `expected` 打印出来一模一样**。改成逐字段断言（`assert.equal(answer.context.hash, ...)`）。

## 4. 生成物与打包

- `node mv3-writable/build-main.mjs` 重拼 `capability-main.js`（705 行，44486 B），**没有手改**。
- `git hash-object prototypes/version-adapter/mv3-writable/capability-main.js` = `52a8d152484f19935379ffc5e46694d392f9fe7f`；再跑一次 build 后同值，`git status` 干净 —— 生成物与源码同步。
- 用仓库的 `build-package.mjs` 重打包到仓库外，再用 `verify-package.mjs` 核：

```
{"ok":true,"errors":[],"warnings":[],"topDir":"moekoe-multi-playlist","count":6}
```

## 5. 全份测试

跑前把仓库侧 `test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧 SHA-256 均 `C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`（相等）。

`npm run test:all`（前台）：

```
ℹ tests 374   ℹ pass 361   ℹ fail 0   ℹ skipped 13   ℹ cancelled 0   ℹ todo 0
```

基线是 366 / 353 / 0 / 13，**新增 8 条**（`test/wrapper-restore.test.mjs` 的八条，全部计入 pass）。

## 6. 已知限制与移交

1. **本票没有真机验证。** 全部证据来自「真的生成物 + 桩宿主」的隔离环境：宿主 `ContextMenu` 组件是测试造的，`components()` 遍历与属性引用是真实的，但「真机上重载后包装确实不在了」需要真机确认（重载后重新注入、右键仍然只有一份入口）。移交真机轮。
2. **路由变化的检测点绑在 `context` 动作上。** 也就是说：离开页面后，**下一次菜单打开之前**旧实例上的包装还在（虽然旧实例已经卸载、拿不到新右键）。真正的即时还原要等 `pagehide`，或者等下一次 `context`。这是有意的取舍：不加路由事件监听（理由见 §2.2），代价是「卸载到下次右键之间」有一段残留窗口。残留对象是已卸载的组件实例，不影响当前页面行为，但严格说故事 76 的「退出时移除」在 SPA 内部换页这一层是「下次打开菜单时移除」。若要更强的保证，需要一个可靠的组件卸载信号（例如 `onUnmounted` 钩子），那需要另外的宿主接口核对。
3. **`skippedRestores` 只是计数。** 它告诉我们「有宿主对象在我们清理时已经不是我们的 wrapper 了」，但不记录是哪个实例、为什么。真机取证够用，做自动化诊断不够。
4. **没有覆盖「包装期间宿主抛异常」** 的还原路径：`releaseMenuCapture` 里读属性包了 `try/catch`，但没有任何测试构造一个读属性就抛的宿主对象。
5. 与 #4 相同的前提仍然成立：包装只碰 `exposed.openContextMenu` 这一个方法，不碰组件内部状态、不改原型、不挂同名 IPC 监听。

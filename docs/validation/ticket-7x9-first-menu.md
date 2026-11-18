# #49（7x9）：换路由后这一页的第一次右键没有「添加到播放列表」

## 结论分级速览

- **源码确认**：`installMenuCapture()` 只装到「调用那一刻组件树里的那个 `ContextMenu` 实例」，
  而它的两个安装时机都不在「宿主处理这次右键之前」：`context` 动作发生在菜单已经开出来之后；
  500 ms 轮询在第一次装成功后就 `clearInterval` 停表。
- **现场观察（由真机代理记录）**：路由切换后第一次右键必定没有插件项，第二次正常；决定性读数
  是 `capture.calls` 第一击 +0、第二击 +1。
- **本票实测（隔离夹具，纯 Node）**：捕获阶段监听挂上之后，「宿主随后要调用时已经是包装」这条
  成立；11 条 `wrapper-restore` 用例全绿；`npm test` 361/361；`test:all` 425 / 412 / 0 fail / 13 skip。
- **待验证**：真实客户端上复验 6 条验收（客户端由真机代理独占，本票未连真机）。

## 一、现象与判据

真机代理给出的两条读数把「丢」与「调用了但没拿到身份」区分开了：

| 观察 | 第一击 | 第二击 |
| --- | --- | --- |
| `capture.calls` 增量 | **+0** | **+1** |
| `probe.asked` | 3 | 1 |
| 插件项 | 无 | 有 |

`calls` 只可能由我们包装过的 `openContextMenu` 增加，所以第一击是**宿主这次右键根本没经过包装**；
若是「包装调用了但载荷没有 hash」，`calls` 会 +1 并留下 `rejected`，而本轮 `rejected` 全程为 0。
`asked = 3` 是隔离层的 1 次询问 + 2 次重试全部拿不到身份。

## 二、根因

`capability-main.js` 里包装的安装时机只有两条：

1. `context` 动作：`if (action === 'context') { installMenuCapture(host); … }` ——
   这是隔离层在 `document.querySelector('.context-menu')` 之后才发出的询问，**菜单已经开出来了**；
2. 启动时的 500 ms 轮询 `menuTick()`（上限 240 次），**装上就 `clearInterval(menuTimer)` 停表**。

宿主每个页面各挂一个 `ContextMenu` 实例（`q(kA,{ref_key:'contextMenuRef',…})` 在 Home、
DiscoverNewSongContent、PlaylistDetail、Search 各一处），路由切换时旧实例卸载、新实例挂上。
此时轮询早已停表，新实例只能等「菜单已开出来 → 隔离层来问身份」才被装 ——
而那次询问发生在宿主已经调用过**未包装**的 `openContextMenu` 之后，所以这一击必然丢。

## 三、改了什么

只改 MAIN 世界那一处安装时机（`prototypes/version-adapter/mv3-writable/capability-bridge.txt`）：

```js
function primeMenuCapture() {
  if (cleaned) return;
  try {
    if (menuHost) { installMenuCapture(menuHost); return; }
    if (!menuProof) { void menuTick(); return; }
    menuHost = connectHost(document, menuProof);
    installMenuCapture(menuHost);
  } catch {
    try { menuHost = null; } catch { /* 忽略 */ }
  }
}
document.addEventListener('contextmenu', primeMenuCapture, { capture: true });
```

要点：

- **捕获阶段**先于目标与冒泡。宿主自己的 `oncontextmenu` 挂在行元素上、走冒泡
  （`yc(t=>Ve(t,e),['prevent'])`，即 Vue 的 `withModifiers` 先 `preventDefault`），
  所以 document 捕获阶段跑完时，宿主随后调用的已经是包装过的函数。
- **不新增定时器**：仍然只有启动时那一个 `setInterval`，捕获监听只复用已经建立的连接。
  `installMenuCapture` 里那两处 `clearInterval(menuTimer)` 一个字都没改。
- **拿不到宿主就静默返回**：`connectHost` 抛错、组件树里找不到实例、属性读取抛错，都只把
  `menuHost` 归零，不抛错、不 `preventDefault`，宿主自己的菜单照常弹出（有用例钉住）。
- **不动既有守卫**：`installMenuCapture` 未改一行 —— 换页时先按引用还原其它 owner、
  宿主换过函数就按当前函数重装、拿不到 hash 就不记身份，全部原样。
- **与 #39 的还原语义共存**：清理函数新增
  `document.removeEventListener('contextmenu', primeMenuCapture, { capture: true })`，
  与按引用还原包装、停轮询、移除消息监听一起做；清理仍然幂等（`cleaned` 标志 + 按引用判断）。

## 四、先红后绿

先红（`fix` 之前跑新增用例）：

```
✖ the first right-click after a route change is already wrapped before the host handles it
  AssertionError [ERR_ASSERTION]: 捕获阶段结束时，宿主随后要调用的必须已经是插件包装（否则这一击就是 +0 calls）
✖ the capture listener is dropped by the same cleanup that restores the wrapper
  AssertionError [ERR_ASSERTION]: 桥在 document 上挂了一个捕获监听
  0 !== 1
```

两条新用例：

- `the first right-click after a route change is already wrapped before the host handles it`
  ——`setMenus([newPage])` 换页后 `fireContextMenu()`（夹具按捕获阶段执行 document 监听），
  断言此刻 `newPage.exposed.openContextMenu !== newPage.original`；随后宿主调用它、
  隔离层才来问身份，拿到的必须是这次右键那一首（`HASH_FIRST`），且宿主原方法被调用一次。
- `the capture listener is dropped by the same cleanup that restores the wrapper`
  ——清理后 `docListeners.contextmenu` 为空，包装同时按引用还原。

第三条 `a right-click with no reachable host never breaks the hosting menu` 是反向保护：
`roots = []` 让 `connectHost` 真的抛错，断言捕获监听不抛错、也不 `preventDefault`。

绿后：`node --test test/wrapper-restore.test.mjs` → **11 tests / 11 pass / 0 fail**；
`npm test` → **361 tests / 361 pass / 0 fail / 0 skipped**；
`npm run test:all`（前台）→ **425 tests / 412 pass / 0 fail / 13 skipped / 0 cancelled / 0 todo**
（`duration_ms 224079`）。

## 五、生成物与打包

- 只改了手写源 `mv3-writable/capability-bridge.txt`；`mv3-writable/capability-main.js`
  由 `node mv3-writable/build-main.mjs` 重拼，未手改。
- 生成物一致性判据（`git hash-object --path=`，LF blob，仓库 `core.autocrlf=true`）：
  `bd20238227945c3852da37526fde4edde5a497d1`，与 `git rev-parse HEAD:…/capability-main.js` 同值。
- 打包：`npm run build:package -- --out C:\Users\USER\.codex\scratch\moekoe-ticket-49-package`
  → `moekoe-multi-playlist-1.0.0.zip`，**94976 B**，
  SHA-256 `0B0A753189C98BFA2AF43F787E94366ADDDE9ABD329E5AA055BCAF3D61F06110`；
  `verify-package.mjs` → `ok: true`、`topDir: moekoe-multi-playlist`。
- 六条目尺寸：`capability-main.js` 50379、`isolated.js` 64219、`lists-bundle.js` 97673、
  `manifest.json` 783、`panel.css` 12037、`worker.js` 38033；对应 HEAD blob
  `bd20238` / `45b2a01` / `948d664` / `9e6894a` / `dbc5110` / `0cb6dcd`。

## 六、验收对照

| 票面验收 | 本票证据 | 状态 |
| --- | --- | --- |
| 1. 换路由后第一击有插件项、`capture.calls` +1 | `the first right-click after a route change is already wrapped before the host handles it`（断言捕获阶段结束时已是包装） | 夹具成立；真机待复验 |
| 2. keep-alive 来回切两次，每次第一击成立 | 同一条用例的机制：每次捕获阶段都按当前 `components()` 重新定位并装；反复换 `setMenus` 不产生残留（`pagehide after a route change restores every page it ever wrapped` 亦在） | 夹具成立；真机待复验 |
| 3. 首次进入搜索页的第一次右键成立 | 用例里新页面**从未**被 `context` 询问过就被包装（旧页面才问过），等价于「首次进入某页」 | 夹具成立；真机待复验 |
| 4. 取不到身份的行仍必须无插件项、context 为空、零写入 | `isolated-panel` 的 #41 三条守卫用例原样保留全绿（`a menu whose context could not be captured drops the previous song instead of keeping it` 等） | 成立（既有用例未改弱） |
| 5. 既有用例一条不许改弱 | `isolated-panel`（68）、`menu-lists`（14）、`wrapper-restore`（11）、`bridge-cache` 全绿 | 成立 |
| 6. `npm test` 全绿、生成物与打包核对 | 361/361/0；`bd20238`；包 94976 B、`ok:true`、六条目对齐 HEAD | 成立 |

## 七、已知限制与移交

1. **没连真机**。本票所有判定都在隔离夹具里：`bridge-harness.mjs` 把真的 `capability-main.js`
   装进 `vm`，宿主对象由测试提供；`fireContextMenu()` 按捕获阶段的语义执行 document 监听。
   真机上「捕获阶段确实先于宿主行元素上的处理函数」属于浏览器事件模型的既有语义，
   但换路由后第一击是否真的出项，仍需真机复验（客户端由真机代理独占）。
2. **捕获阶段只解决「包装装晚了」**。若宿主某条路由的 `ContextMenu` 实例在组件树里
   遍历不到（例如被 `suspense`/`keep-alive` 藏起来且 `activeComponents` 边界之外），
   第一击仍会丢 —— 那种情况要另开一票，本票不动 `activeComponents` 的遍历边界。
3. **`primeMenuCapture` 是同步的**：它只在 `menuHost` 或 `menuProof` 已就绪时同步安装，
   否则退回 `void menuTick()`（异步）。页面刚加载、宿主尚未装配完时的那一次右键仍可能丢，
   与本次修复的范围不同（真机上首次装配完成前用户通常还没进到列表页）。
4. **接管的是 document 捕获阶段**：与宿主未来若也改用捕获阶段注册的监听之间，顺序按注册先后；
   本插件不调用 `stopPropagation`，只做安装，所以不改变宿主菜单行为。这一条是前提，
   如果将来的宿主版本在捕获阶段自己 `stopPropagation`，需要重新核对。
5. 移交整体验收（#7）：真实客户端上「换路由 → 第一击」× 两条路由 × 两轮，以及
   keep-alive 两次来回切、首次进入搜索页的第一击。

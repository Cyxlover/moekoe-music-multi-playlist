# 票 #34（7x2）验证记录：注入子菜单的纵向落点

分支 `implement/ticket-34`，基线 `6f2a45b`（集成分支 `integration/multi-playlist` 的 tip），本轮 tip 见文末。分级：【真】真机实测、【隔离】隔离环境（vm 里的生成物 + 桩宿主）、【规则】纯规则单测、【源码】读源码得出。

本票只做一件事：**在歌曲列表里右键靠近屏幕底部的歌时，我们注入的「添加到播放列表」子菜单不许向下漏出视口。**

## 1. 现场与决定

用户报的现象：右键靠近视口底部的歌，子菜单往下展开、超出屏幕，底下的几项选不中。

【源码】宿主 CSS（`app.asar` 抽出的 `dist/assets/index-BZ6NvI_m.css`）：

```css
.submenu{...;max-height:320px;position:absolute;top:0;left:100%;overflow:hidden auto;...}
.context-menu.submenu-left .submenu{left:auto;right:100%}
```

两条结论直接来自这两行：

1. **只有横向翻转，没有纵向翻转。** `.submenu-left` 只改 `left`/`right`，纵向永远是 `top:0`——子菜单顶边钉在父项上、往下长。
2. **宿主的子菜单挂在第一项上，我们挂在最后一项上。** 宿主那个 `li` 在菜单顶部附近，`top:0 + 320px` 基本不会溢出；我们的注入项被放在菜单末尾（`menu-lists.mjs` 的 `buildItem` 保证「最后一项」），父项本身就在视口下半部分，子菜单从它的下沿再往下 320px，必然出界。

宿主没有提供子菜单定位 API，也不允许改宿主 CSS / DOM 结构，所以**只能在注入的节点上加内联样式**。内联样式本来就优先于类选择器，不需要 `!important`。

决定：在 `toggleSubmenu(show)` 打开时量一次矩形，超出就整体上移；上移把顶边顶出上沿时再夹一次并把 `max-height` 收到可用高度（宿主 `.submenu` 已有 `overflow:hidden auto`，滚动交给它，不自己实现）。关闭时清掉内联 `top`/`max-height`，下一次从零开始算。横向一律不动。

## 2. 改动范围

| 位置（当前行号） | 做了什么 |
| --- | --- |
| `prototypes/version-adapter/menu-lists.mjs:67` | 新增 `const EDGE = 8;`（离视口上下沿留的余量，与票面的 8px 对齐） |
| `prototypes/version-adapter/menu-lists.mjs:69` `function clearFit(submenu)` | 新增：把 `style.top` / `style.maxHeight` 置空串 |
| `prototypes/version-adapter/menu-lists.mjs:75` `function fitInViewport(submenu, view)` | 新增：先 `clearFit`（每次从零量），取 `view.innerHeight`，读 `getBoundingClientRect()`，算 `shift`、夹上沿、写内联样式 |
| `prototypes/version-adapter/menu-lists.mjs:169` `function toggleSubmenu(show)` | 改：`menu-lists.mjs:172` 一行——`if (show) fitInViewport(current.submenu, document?.defaultView ?? globalThis); else clearFit(current.submenu);`（该行上一行仍是 `display: block` / `none`） |
| `prototypes/version-adapter/mv3-writable/lists-bundle.js` | **重新生成**（`node prototypes/version-adapter/mv3-writable/build-isolated.mjs`），没有手改；`fitInViewport` 落 `lists-bundle.js:1511`、`EDGE` 落 `:1503`、调用行落 `:1608` |
| `prototypes/version-adapter/test/menu-lists.test.mjs` | 加 4 条用例 + 夹具（见 §3）；假 DOM 的 `style` 改成缺省读 `''` 的 Proxy，新增 `stubRect()` 与 `view.innerHeight` |

`menu-lists.mjs` 201 → 237 行（+36 / −0），`menu-lists.test.mjs` 338 → 455 行（+121 / −4）。整票 diff：3 个文件、+189 / −4 行。

**为什么视口从 `document.defaultView` 取**：`createOnlineMenu({ document, onPick, onDecide })` 的签名没有视口参数，而 `document` 本来就是注入的（测试用假 DOM 拿到了它）。真浏览器里 `document.defaultView` 就是这个页面的 `window`，`window.innerHeight` 即视口高。不改签名，假 DOM 也不用为量视口再造一层。

**为什么先 `clearFit` 再量**：不先清掉上一轮的内联 `top`，量到的矩形是「上次已经上移过」的位置，偏移会一轮轮叠加，越开越靠上。

**为什么空间足够时一个样式都不写**：`shift === 0` 直接 `return`，不写 `top: 0px`。写了就变成给宿主常量 `top:0` 加一条无意义的内联覆盖，之后的样式排查会把它当线索。

## 3. 红 → 绿

按流程先写用例并单独提交（`test(7x2)`），再改实现（`fix(7x2)`）。

夹具的两个前提（跑测试之前先解决，否则用例量不到东西）：

- **假 DOM 的 `style` 必须能区分「没写过」与「写过又清掉」。** 原来的假 `style` 对象未设属性读 `undefined`，把 `undefined` 与 `''` 混在一起；改成用 Proxy 让缺省读 `''`，与真 `CSSStyleDeclaration` 一致。
- **假 DOM 没有排版，`getBoundingClientRect` 默认不存在。** 模块量不到矩形就不许动样式（`.getBoundingClientRect?.()` 兜住）。要几何的用例用 `stubRect()` 装一块**会跟着内联样式动的矩形**：位置随 `style.top` 平移、高度被 `style.maxHeight` 压住，与浏览器里这两条声明的作用一致。于是「上移之后底边还在不在视口里」是量出来的，不是把期望值抄一遍。

| 用例 | 先红？ | 红原文（摘） | 绿 |
| --- | --- | --- | --- |
| `a submenu hanging 120px below the viewport is lifted back inside it`（`prototypes/version-adapter/test/menu-lists.test.mjs:243`） | 是 | `AssertionError [ERR_ASSERTION]: 底边漏在视口外时必须整体上移（内联 top 为负），实际：` / `actual: ''` / `expected: /^-\d+(\.\d+)?px$/` | 绿 |
| `a submenu that already fits keeps no inline offset at all`（`:266`） | **否**（守护反向条件，见下） | —— | 绿 |
| `closing clears the inline fit so the next open measures from zero again`（`:284`） | 是 | `AssertionError [ERR_ASSERTION]: 上移量应当等于超出量，实际：` / `actual: ''` / `expected: '-128px'` | 绿 |
| `a submenu taller than the room above it is pinned to the top edge and capped, not pushed off-screen`（`:308`） | 是 | `AssertionError [ERR_ASSERTION]: 仍然要往上移，实际：` / `actual: false` / `expected: true` | 绿 |

红原文（`git checkout 2dcfb12 -- …` 之后 `node --test test/menu-lists.test.mjs`，即实现尚未修好时）：

```
ℹ tests 11
ℹ pass 8
ℹ fail 3
  AssertionError [ERR_ASSERTION]: 底边漏在视口外时必须整体上移（内联 top 为负），实际：
    actual: '',
    expected: /^-\d+(\.\d+)?px$/,
  AssertionError [ERR_ASSERTION]: 上移量应当等于超出量，实际：
    actual: '',
    expected: '-128px',
  AssertionError [ERR_ASSERTION]: 仍然要往上移，实际：
    actual: false,
    expected: true,
```

第 2 条**按设计在修好之前就是绿的**：它守的是「空间足够时不许无条件偏移」，而「还没写这个功能」天然满足它。它只有被一个**真的会无条件写样式**的实现打红才有意义——见 §5 的变异 C，删掉 `if (shift === 0) return;` 之后它立刻红（`actual: '0px'` / `expected: ''`）。

绿：`node --test test/menu-lists.test.mjs` → **tests 11 / pass 11 / fail 0**。

## 4. 验收：四条用例各钉什么

票面的三条要求 + 一条我自己加的边界，逐条对应：

1. **底边超出必须上移，且移够。** `:243` 的夹具是「顶边 700、高 320、底边 1020 / 视口 900」——比票面说的 120 px 超出量还多 8 px（1020 − 900 = 120，扣掉 8px 余量是 128）。断言：内联 `top` 匹配 `/^-\d+(\.\d+)?px$/`（负值、带单位）、`rect.bottom <= innerHeight - 8`、`rect.top >= 8`（上移不许反过来把顶边顶出上沿）。
2. **空间足够时不许动。** `:266` 夹具「顶边 200、高 320、底边 520」，先自检 `rect.bottom === 520` 证明它确实装得下，再断言 `style.top === ''` 且 `style.maxHeight === ''`。
3. **关闭时清空。** `:284` 断言打开时 `top` 正好是 `'-128px'`（1020 − (900 − 8) = 128，**上移量 = 超出量**，不是拍一个固定值）；`mouseleave` 之后 `display === 'none'`、`top`/`maxHeight` 都是 `''`；**再打开仍是 `'-128px'`**（不许在上一次偏移上叠加）。
4. **太矮时夹上沿并收高度。** `:308` 把视口压到 300，320 高的子菜单怎么上移都装不下。断言：`top` 仍为负、`rect.top === 8`（夹回上沿）、`maxHeight === '284px'`（= 300 − 上下各 8）、`rect.bottom <= 292`、**`style.overflow === ''`**（滚动交给宿主已有的 `overflow:auto`，不自己实现）。

横向在 `:261`/`:262` 用两条断言钉死：`style.left === ''`、`style.right === ''`——宿主 `.submenu-left` 已经在做，重复实现会让两套逻辑打架。`:263` 钉「`top` 里没有 `important`」。

## 5. 变异

每条变异都是改 `prototypes/version-adapter/menu-lists.mjs`，跑 `node --test test/menu-lists.test.mjs`，然后 `git checkout HEAD -- prototypes/version-adapter/menu-lists.mjs` 还原并核 blob（还原后 `30e1803e4a4b159d047710b2b7e8b3ee0caa3541`，与 HEAD 相同）。

| 变异 | 改动 | 结果 | 红的是哪条 |
| --- | --- | --- | --- |
| A | 在矩形读取之后插入 `return;`，等于**删掉上移那段** | tests 11 / pass 8 / fail 3 | 与 §3 的红完全相同的三条断言（内联 `top` 为负、上移量 = 超出量、仍然要往上移） |
| B | 从 `toggleSubmenu` 里**删掉 `else clearFit(current.submenu)`** | tests 11 / pass 10 / fail 1 | `AssertionError [ERR_ASSERTION]: 关闭时必须清掉内联 top，下一次从零开始量` / `actual: '-128px'` / `expected: ''` |
| C | 删掉 `if (shift === 0) return;`（**额外加做**） | tests 11 / pass 10 / fail 1 | `空间足够时不许无条件偏移` / `actual: '0px'` / `expected: ''` |

A 与 B 是票面点名的两条：删掉上移 → 红；删掉关闭清样式 → 红。C 用来证明第 2 条反向用例**真的会咬人**（否则它只是一条恒绿的装饰）。

三处变异都只红在该红的那几条上（A 的其余 8 条、B 与 C 的其余 10 条全部照常通过），说明用例之间没有互相借力。

## 6. 全量回归

前台 `npm run test:all`（`--test-concurrency=1`，`MOEKOE_TEST_ELECTRON='C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'`）：

```
ℹ tests 370
ℹ pass 357
ℹ fail 0
ℹ skipped 13
ℹ todo 0
ℹ duration_ms 181071.688
```

基线 **366 / 353 / 0 / 13**（`6f2a45b`），本轮 **370 / 357 / 0 / 13**：+4 tests / +4 pass，正好是 §3 那四条，skip 与 fail 不变。耗时 181.5 s。

跑之前按流程把 `prototypes/version-adapter/test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧 SHA-256 都是 `C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`（本来就一致，仍然覆盖了一次，避免上一轮遗留）。

【隔离】这一轮没起任何复制运行时的进程（`Get-Process` 里没有来自 `moekoe-copied-runtime` 的进程），用户自己的客户端全程没动。

`npm test`（纯 Node，不含两个 mv3 文件）在**重新生成 bundle 之前**红过一条 `生成的运行时文件与源文件一致（防止 ZIP 装旧代码）`——那是生成物过期，不是产品问题；重建之后 307 / 307 全绿。

## 7. 生成物与打包

判定生成物与源码一致**只用 `git hash-object` 的 LF blob**（仓库 `core.autocrlf=true`，工作树是 CRLF）。

`build-isolated.mjs` 只跑一次不够，**跑两次比对 blob**：两次都是 `5bc6b01e5d6778e232ba00ac42021c6573373150`（改动前是 `1add82b5c6115821e47987b58bdea1a7f846c5ba`），说明重生成是确定性的。`lists-bundle.js` 里 `fitInViewport`/`clearFit`/`EDGE` 各有命中；这三个名字在 `adapter.mjs`、`list-store.mjs`、`isolated-lists.mjs`、`cover-store.mjs` 里都没有，拼接不会撞名。

| 条目 | 包内字节 | 包内 SHA-256 | HEAD blob（`git hash-object`） |
| --- | --- | --- | --- |
| `manifest.json` | 783 | `fb53bdd25529e644a4e5df18d5cd9f25f466b28b0144a521ca9dc26e63bc1766` | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` |
| `panel.css` | 12037 | `1e9ae40661565165760b518c5b4a1279cad364de29a00a8cb2db85acb9bea4db` | `dbc51102960e11badc156e5eed67ae515f4df22a` |
| `worker.js` | 36947 | `ea6be2321e84378bd37eb9585eb34ae4bc4103d6f3c3942aab0323dd93a80645` | `8c7db00e2c0e11fe521189735d5fb33f69b0e14e` |
| `lists-bundle.js` | **90263** | `3a05359f83def43deaeabbbe97a6c9e845edc8219d629df84587ff7516e9e46f` | `5bc6b01e5d6778e232ba00ac42021c6573373150` |
| `isolated.js` | 52002 | `306d3ab3acc23a52b8a8d92bc6f7700a901cbfe8c8124e40c87d66871664eb3a` | `7ad855a7fd08025919fbfe09e0a32b152a9f8d69` |
| `capability-main.js` | 41496 | `9f08477c4c0a713a987fd674696956d6bcdd1f5336ca2662871bc392638fbadb` | `d339891b506ed07deb48c6d617df230b7d657908` |

包内 `lists-bundle.js` 的 SHA-256 与 `git cat-file -p HEAD:prototypes/version-adapter/mv3-writable/lists-bundle.js` 直接算出来的 SHA-256 **逐字节相同**（`3A05359F…`，90263 B），即 ZIP 里装的就是 HEAD 的 LF blob，不是工作树的 CRLF 副本。其余五条与 7u 文档的记录一致——本票只动了 `lists-bundle.js` 这一条。

包：`C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`
- **83770 B**（改前 82766 B；包内 `lists-bundle.js` 88028 → 90263 B，+2235 B 未压缩字节就是 §2 那 36 行子菜单定位代码，ZIP 只涨 1004 B 是 DEFLATE 的效果），ZIP SHA-256 `9D808A5A2A8F1B731C4A1955986D086A3F6046BA37C9D389CE8BB421F8A64730`
- `npm run verify:package -- <zip>` → `ok: true`、`errors: []`、`entries` 6 条
- **连跑两次字节完全相同**（第二次输出到 `C:\Users\USER\.codex\scratch\moekoe-package-run2\`，同为 83770 B / `9D808A5A…`）
- 改动前的包已归档为 `C:\Users\USER\.codex\scratch\moekoe-package-archive\moekoe-multi-playlist-1.0.0.before-7x2.zip`（82766 B / `0FA5ADD53BBC27EAF3AA77C2278910B2D18DD1276317B8361B14DF70D9FC2E00`）

## 8. 没做 / 没改

- **没有改宿主 CSS、没有改宿主 DOM 结构**：注入项之外一个节点都没有增删，`.submenu` 的 `max-height:320px` / `top:0` / `left:100%` / `overflow:hidden auto` 原样依赖。
- **没有重复实现横向翻转**：`.submenu-left` 已经在做，我们用两条断言（`style.left === ''`、`style.right === ''`）钉住不许碰。
- **没有自己实现滚动**：宿主 `.submenu` 已有 `overflow:hidden auto`，我们只收 `max-height`（`:326` 断言 `style.overflow === ''`）。
- **没有用 `!important`**（`:263` 断言）。
- **没有改 `adapter.mjs` / `capability-main.js` / `worker.js` / `isolated.js`**（见 §7 的 blob 表：五条与基线一致）。
- **没有改 `README.md`**：§7/§8 不在本票范围，未验证状态记在本文件 §9。
- 没动 `E:\酷狗音乐概念版\` 下任何文件；没有关任何既有进程；不 push、不建 PR、不做 gh 写、不关票。

## 9. 未验证边界与残余风险

- **子菜单纵向落点未在真机复验。** 本轮全部结论来自【规则】单测（假 DOM + 会跟着内联样式动的矩形桩）与【源码】读宿主 CSS。真机上「右键底部那首歌，子菜单整体上移、最后一项能点中」仍需下一轮真机确认——票面这条是可选，纪律又要求不碰真实客户端，所以没做。
- **只在打开那一刻量一次。** `fitInViewport` 跑在 `mouseenter` 那一刻。之后如果子菜单自己长高（`setHint()` 会往 `ul` 里追加提示行，`menu-lists.mjs:114`；`askConflict()` 追加冲突行，`menu-lists.mjs:125`），盒子会多出一行到两行，但不会重新量、也不会重新夹。极端情形：本来就贴着底边、又刚好触发冲突行，最后一行仍可能漏出若干像素。下一轮若真机发现，做法是在追加行之后再调一次 `fitInViewport`（同一次打开内可以重复调用，它自带 `clearFit`）。
- **`window.innerHeight` 是视口，不是父容器。** 宿主把菜单放在 `position:fixed` 的浮层里吗？本轮没有为「菜单是否被祖先的 `overflow` 裁剪」做任何处理——按 `.submenu{position:absolute}` 的定位链，参照块是最近的定位祖先，若将来宿主改成一个很小的 `overflow:hidden` 容器，`innerHeight` 就不再是正确的边界。宿主当前源码里没这个容器，属于**观察到的现状**，不是保证。
- **缩放/高 DPI 未覆盖。** `getBoundingClientRect` 返回的是 CSS 像素，与 `innerHeight` 同一坐标系，理论上无关；但没有在非 100% 缩放下实测。
- **触屏/键盘打开路径未单独覆盖。** 用例走 `mouseenter`；宿主菜单若也能用键盘展开子菜单，注入项也跟着宿主的事件走，本轮没有另开口子。

## 10. 教训

- **假 `style` 对象必须让「没写过」与「清空过」可区分。** 原来读出来的是 `undefined`，`undefined === ''` 为假、`top` 断言却可能因为都把值 `String()` 之后看着像空而假绿。改成缺省读 `''` 的 Proxy 之后，`clearFit` 的效果才是真的被量到。
- **矩形桩要跟着内联样式动，否则断言只是在抄期望值。** `stubRect()` 让 `top` 随 `style.top` 平移、高度被 `style.maxHeight` 压住，「上移 128 之后底边是多少」由夹具算出来，用例断言的是结果而不是实现。
- **反向用例天生在功能存在之前是绿的，必须用变异证明它会咬人。** 第 2 条（空间足够不许偏移）在红阶段就是 pass；只有变异 C（删掉 `shift === 0` 的提前返回）把它打红，它才有资格算证据。
- **`git checkout <commit> -- <files>` 可以让红原文随时重放。** 红原文不是当时截图存下来的，而是在写文档时用 `git checkout 2dcfb12 -- …` 重新跑出来的同一份输出——以后复核这条用例的人也能重放，不必信文档里的转抄。

## 11. 提交清单

```
5250818 fix(7x2): 子菜单靠视口底边时上移，太矮则夹到上沿并收高度
2dcfb12 test(7x2): 子菜单靠底边时不许漏出视口（红：3 条）
```

文档提交（`docs(7x2): …`）在本文件写完之后，见仓库 `git log` 的下一笔。

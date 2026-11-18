# #4：在线歌曲右键追加与列表整理

本票交付两件事：**包装宿主真实的在线右键菜单**（悬停「添加到播放列表」向右展开五个真实列表名），
和**在面板里整理列表**（拖动排序、普通移除、两段确认清空）。
每条结论都标了分级：源码确认 / 客户端实测（隔离 Electron + 真实前端）/ 隔离层实测（纯 Node）/
方案建议 / 待验证。源码阅读不写成「客户端跑通」。

## 结论分级速览

- **源码确认**：真实菜单是 ASAR 里 `__name:"ContextMenu"` 的 SFC，exposed 只有一个 `openContextMenu`，
  第 2 个参数就是歌曲上下文对象。四个在线入口都在**行元素**上绑 `contextmenu`，把该行的源对象交给
  handler，handler 再从源对象字段（`hash`/`FileHash`/`originalData.fileid`）构造载荷。
- **客户端实测**：真实前端（ASAR 的 `dist` 渲染器）里，从**真实 Home 歌曲行**派发 `contextmenu`
  打开**宿主真实菜单**后，我们的项出现在同一 `.context-menu` 末尾，带真实五个列表名、可悬停展开，
  点选后目标列表 +1 首且宿主播放状态一个字节都没变。
- **隔离层实测**：冲突三选、过期租约拒绝、确认清空先停播放、拖动排序落盘等，都由会话层与面板层测试
  用「可观察结果」（存储内容、真实媒体启动事件、播放器当前曲、提示文案）判定。
- **待验证 / 移交 #7**：搜索、歌手、专辑、新歌速递四个入口的端到端右键；深色主题的**像素级**外观；
  三个来源混在同一列表下的整体行为。

## 一、真实菜单的只读源码核对（硬约束 1）

核对对象：`E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar`
（44284535 B，SHA-256 `f7aa9df0e31b7174bbaaa43c4a0935607073abce5e8c373b9273ba7f3deaab59`，
与既有验证文档记录的哈希一致）。只读解出 `/dist/**` 到仓库外临时目录，未改动安装目录。

前端脚本 `/dist/assets/index-8oha73DT.js`：853914 B，SHA-256
`5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee` —— 与适配层 `BUILD.sha256`
完全一致，所以「我读的这份源码」就是「原型要适配的那一份」。

### 1.1 owning 实现

检索字符串（可直接在解出的 bundle 里 `indexOf` 复现）：

| 检索串 | 命中处 |
| --- | --- |
| `` __name:`ContextMenu` `` | char **580554**，组件定义起点 |
| `` [[`__scopeId`,`data-v-272840cd`]] `` | char **583825**，组件收尾——**作用域 ID 就是 `data-v-272840cd`** |
| `openContextMenu` | **5** 处：`582544`（`t({openContextMenu:m})`，即 exposed）+ 4 个调用点 |
| `` document.addEventListener(`keydown`,Sn) `` | **全 bundle 只有 1 处**，char **551275**（`PlayerControl` 挂载段） |
| `` class:`submenu` `` | **全 bundle 只有 1 处**，char **580495** —— 在组件起点 580554 **之前** |

关于子菜单那个 props 常量：`` TA={key:0,class:`submenu`} `` 出现在 char **580495**，也就是
**在组件定义起点 580554 之前**——它是编译器提升出来的**模块级 vnode props 常量**，紧挨着
`` kA=kd({__name:`ContextMenu`,...}) `` 声明。它的**使用处**在 char **583026**：
`` i.isAuthenticated&&o.value?(W(),G(`ul`,TA,[...])) `` —— 即「已登录且父项悬停」时才创建那个 `ul`。
`submenu` 这个词在 bundle 里只命中两次：580495 的 `` class:`submenu` `` 与 582695 的 `submenu-left`
（后者是 `.context-menu` 的翻转类名 `` {"submenu-left":l.value} ``，不是子菜单本身）。
所以「子菜单」不能靠 583xxx 段的模板串定位，要看 580495 的常量与 583026 的使用点。

组件头（原文）：

```js
kA=kd({__name:`ContextMenu`,props:{playerControl:Object},emits:[`songRemoved`],setup(e,{expose:t,emit:n}){
  let r=wd(),i=Hh(),a=B(!1),o=B(!1),s=B({x:0,y:0}),c=B(null),l=B(!1),u=B([]),d=B(0),f=B(null),
```

- `a` = 菜单是否可见，`o` = 「添加到歌单」子菜单是否展开，`s` = `{x,y}` 定位，
  `u` = 从 `/user/playlist` 拉到的用户歌单，`d` = 调用方传进来的 listid，`f` = 歌曲上下文载荷。

### 1.2 exposed 只有一个方法，签名是 `(event, song, listid?)`

```js
m=(e,t,n)=>{e.preventDefault(),a.value=!0,o.value=!1,d.value=n,
  s.value={x:e.clientX,y:e.clientY},f.value=t,Kn(p)},
...
t({openContextMenu:m}),
```

- 第 1 参 `e`：事件对象（读 `preventDefault` / `clientX` / `clientY`）。
- 第 2 参 `t`：**歌曲上下文对象**，存进 `f.value`。
- 第 3 参 `n`：可选 listid，存进 `d.value`，只给「取消收藏」用。

包装点因此是确定的：**包 `exposed.openContextMenu`，观察 `arguments[1]`**。不猜、不读私有 ref。

### 1.3 载荷字段（宿主自己怎么用，就怎么算数）

模板与 handler 里出现的读取：`f.value.mvhash`、`f.value.fileid`、`f.value.userid`、
`f.value.OriSongName`、`f.value.FileHash`、`f.value.cover`、`f.value.timeLength`。

原菜单操作（**全部保留**，我们只在末尾追加一项，不动它们）：

| 项 | handler | 行为 |
| --- | --- | --- |
| 添加到歌单 | ``v=(e,t)=>{...Hx(`/playlist/tracks/add?listid=${e}&data=...`)}`` | 加到宿主的云歌单 |
| 播放 MV | `w` | `playerControl?.pause?.()` 后开视频播放器 |
| 分享 | ``_=e=>{e&&(Ub(e.OriSongName,e.FileHash),h())}`` | 打开分享 |
| 取消收藏 | ``y=async()=>{...await Hx(`/playlist/tracks/del?listid=${d.value}&fileids=${f.value.fileid}`)...}`` | 从宿主云歌单删除并 `emit('songRemoved')` |
| 添加到下一首 | ``S=async e=>{...b.playerControl.addToNext(e.FileHash,...)}`` | 宿主 `addToNext`；**插件不调用** |

### 1.4 渲染方式：所有项在同一个 `ul`，子菜单是嵌在父 `li` 里的 `ul.submenu`

模板编译结果（逐项照抄，`auth` = `i.isAuthenticated`）：

```
div.context-menu[.submenu-left if l] > ul > [
  li(@mouseenter=g,@mouseleave=C)[
    i.fa-solid.fa-plus,
    ' '+(auth ? $t('tian-jia-ge-dan') : $t('qing-xian-deng-lu'))+' ',
    i.fa-solid.fa-chevron-right,
    auth && o ? ul.submenu > li(key=listid, title=name, @click=v) : ''
  ],
  (f.value.mvhash ? li(@click=w)[i.fa-video, ' 播放MV '] : ''),
  li(@click=_(f.value))[i.fa-share-nodes, ' 分享'],
  (auth && d.value && f.value.userid === UserInfo.userid ? li(@click=y)[i.fa-heart, ' 取消收藏'] : ''),
  (auth ? li(@click=S(f.value))[i.fa-arrow-right, ' 添加到下一首'] : '')
]
```

结论：

- 「添加到歌单」的子菜单是**父 `li` 的后代**，显隐由父 `li` 的 `mouseenter`/`mouseleave` 切换 `o.value`。
  我们的项照这个结构做，**指针移进子菜单时父项不会消失**（DOM containment 天然成立，不靠约定）。
- 所有项在同一个 `ul` 里，所以「插到 `ul` 末尾」就是「排在宿主所有项之后」。
- 关闭逻辑：`T=e=>{e.target.closest(`.context-menu`)||h()}` 挂在 document 的 click 上；
  另有 document `scroll` → 关闭。**点击发生在 `.context-menu` 内部不会触发关闭**，冲突三选可以就地显示。
- `DA=8`、`OA=170` 是贴边夹取与 `submenu-left` 翻转的阈值——我们的项复用宿主 `ul.submenu` 的定位，
  左右翻转由宿主的 `.context-menu.submenu-left` 类统一决定，不自算坐标。

### 1.5 主题：抄作用域属性就够，不写一行 CSS

`/dist/assets/index-BZ6NvI_m.css`（265076 B，SHA-256
`9de736993a6cc5b392e3793c195c82b0b2c734a8e08263bac3a1a952a581d561`）里的相关规则：

```css
.context-menu[data-v-272840cd]{z-index:1000;box-sizing:border-box;background-color:#fff;border:1px solid #ddd;border-radius:10px;min-width:120px;max-width:calc(100vw - 16px);position:fixed;box-shadow:0 2px 5px #00000026}
.context-menu ul[data-v-272840cd]{margin:0;padding:0;list-style:none}
.context-menu li[data-v-272840cd]{cursor:pointer;white-space:nowrap;border-radius:10px;padding:8px 14px;position:relative}
.context-menu li[data-v-272840cd]:hover{background-color:var(--background-color)}
.submenu[data-v-272840cd]{scrollbar-width:none;background-color:#fff;border:1px solid #ddd;border-radius:10px;max-height:320px;padding:5px 0;position:absolute;top:0;left:100%;overflow:hidden auto;box-shadow:0 2px 5px #00000026}
.submenu li[data-v-272840cd]{text-overflow:ellipsis;width:150px;overflow:hidden}
.context-menu.submenu-left .submenu[data-v-272840cd]{left:auto;right:100%}
html.dark .context-menu{color:#999;background-color:#1d1d1d;border:none;border-radius:5px}
html.dark .context-menu ul{color:#999;background-color:#1d1d1d;border:none;border-radius:5px}
html.dark .context-menu li:hover{background-color:#2a2a2a!important}
```

暗色规则**没有 `data-v` 作用域**，因此对后注入的节点自动生效；而 `html.dark .context-menu ul`
（特异性 0,2,2）压过 `.submenu[data-v-272840cd]`（0,2,0），所以子菜单底色在暗色下也跟原生一致。
**结论（源码确认）**：只要注入的 `li` 抄到 `data-v-272840cd` 并处在 `.context-menu` 内，
明暗两套主题都与宿主逐条一致，插件不需要自带任何样式。

### 1.6 四个在线入口：身份都来自源对象，不来自显示文本

`openContextMenu` 的 4 个调用点（括号内是所属组件与起始 char）：

| char | 组件 | 代码 |
| --- | --- | --- |
| 592777 | `Home`（起 592591） | `s=(e,t)=>{s.value&&s.value.openContextMenu(e,{OriSongName:t.filename,FileHash:t.hash,cover:t.sizable_cover?...})}` |
| 600060 | `DiscoverNewSongContent`（起 598377） | `v=(e,t)=>{c.value&&(t.cover=...,t.timeLength=t.Duration,t.OriSongName=t.FileName\|\|t.OriSongName\|\|t.SongName,c.value.openContextMenu(e,t))}` |
| 700961 | `PlaylistDetail`（起 692997，**同时服务歌手与专辑**） | `Ve=(e,t)=>{g.value&&g.value.openContextMenu(e,{OriSongName:t.OriSongName,FileHash:t.hash,fileid:t.originalData.fileid,userid:...,timeLength:t.timelen,cover:t.cover,mvhash:t.mvhash},o.value?null:c.value.listid)}` |
| 722349 | `Search`（起 721805） | `m=(e,t)=>{u.value&&(t.cover=...,t.timeLength=t.Duration,t.OriSongName=t.FileName,u.value.openContextMenu(e,t))}` |

行的 `contextmenu` 绑定（`oncontextmenu`，`yc(handler,['prevent'])` 是 Vue 的 `withModifiers`，
先 `preventDefault()` 再调 handler）：

- `Home`：`div.song-item` @594346，`onContextmenu: yc(t=>c(t,e),['prevent'])`，`e` 是该行源对象。
- `SongSearchList`（搜索结果与发现页共用）：`ul>li.result-item`，`emits:['song-click','song-contextmenu']`，
  `onContextmenu: yc(t=>n('song-contextmenu',t,e),['prevent'])`。
- `PlaylistDetail`：`div.li` @709893，`key:e.trackKey`，`onContextmenu: yc(t=>Ve(t,e),['prevent'])`。

**判断（源码确认）**：四个入口都是「行元素 → 该行源对象 → 从源对象字段构造载荷」，
不存在按显示歌名或按已渲染行序号反查的路径。插件的包装在 `openContextMenu` 上，拿到的第 2 个参数
就是这份载荷，**过滤、排序、虚拟滚动之后仍然是同一份源对象**——因为它不经过 DOM 文本。
49 个组件里**没有 `AlbumDetail`**：专辑详情复用 `PlaylistDetail`，所以专辑入口与歌单详情共用同一个 `Ve`。

### 1.7 方向键为什么能被拦住

`PlayerControl` 的全局快捷键处理器 `Sn`（char 546270）：

```js
Sn=e=>{if(![`INPUT`,`TEXTAREA`].includes(document.activeElement.tagName))switch(e.code){
  case`Space`:e.preventDefault(),cn();break;
  case`ArrowLeft`:ln(`previous`);break;
  case`ArrowRight`:ln(`next`);break;
  case`Escape`:Ee.value&&Ae(z.value.hash,F.currentTime);break;
  case`KeyC`:(e.ctrlKey||e.metaKey)&&Ee.value&&(e.preventDefault(),xn())}}
```

注册处 char 551275：`document.addEventListener(`keydown`,Sn)` —— **第三个参数缺省，即冒泡阶段**。
所以注入项在自己的节点上 `preventDefault()+stopPropagation()`，事件就到不了 document，
Space 不会播放/暂停、ArrowLeft/ArrowRight 不会上一首/下一首。

⚠️ **前提条件（已知限制）**：这个结论依赖宿主用**冒泡**注册。若将来宿主改成
`addEventListener('keydown', Sn, true)`（捕获阶段），在子节点 `stopPropagation` 就拦不住，
需要改成在 `document` 捕获阶段抢先处理。本票按 `1.7.2` 的现状实现，并在
`menu-lists.test.mjs` 的假 DOM 里把监听器挂在 `document.body` 上模拟冒泡注册来验证。

### 1.8 同一挂载段的其它监听（「不挂同名 IPC」的依据）

551275 之后同一段还有 `` document.addEventListener(`click`,Rn) ``、
`` window.addEventListener(`settings-change`,Bn) ``、`` window.addEventListener(`resize`,yn) ``。

`PlayerControl` 卸载时清掉的 IPC 监听**一共 8 个**，全部落在 char **552760–553210** 这不到 500 字符的
区间里（逐条照抄原文）：

```
552760: removeAllListeners(`play-previous-track`)
552830: removeAllListeners(`play-next-track`)
552896: removeAllListeners(`volume-up`)
552956: removeAllListeners(`volume-down`)
553018: removeAllListeners(`toggle-play-pause`)
553086: removeAllListeners(`toggle-mute`)
553148: removeAllListeners(`toggle-like`)
553210: removeAllListeners(`toggle-mode`)
```

（另有 1 处 `` removeAllListeners(`generate-statusbar-image`) `` 在 char 125035，属于别的组件，与播放控制无关。）

**这意味着「插件挂宿主同名监听会被静默清掉」的风险比原先记述的更大**：不只是播放上一首/下一首
与音量加，连 `volume-down`、`toggle-play-pause`、`toggle-mute`、`toggle-like`、`toggle-mode`
一共 8 个频道都会在 `PlayerControl` 卸载时被一次性抹掉。任何依赖这些频道接收宿主事件的设计，
只要宿主重挂载一次（切账号、热重载、页面重建）就会悄悄失效，而且**不会报错**。
所以插件**只包装 exposed 方法，一个同名 IPC 监听都没挂**；需要跨世界通知时走自己的
`postMessage` 通道 + 限定动作，不占用宿主的频道。

## 二、设计决定

### 2.1 菜单怎么包装（私有访问只在一处）

- **MAIN**（`mv3-writable/capability-bridge.txt` + `adapter.mjs` 的宿主适配段 → `capability-main.js`）
  负责**唯一**的私有对象访问：找 `component.type.__name === 'ContextMenu'` 且 exposed 上有
  `openContextMenu` 函数的实例，把 `owner.exposed.openContextMenu` 换成一个只观察的 wrapper：
  读 `song.hash || song.FileHash` / `song.OriSongName || song.name`（长度按 `LIMITS.hash=64`、
  `LIMITS.name=200` 截断），写进模块内的 `lastContext`，然后**原样 `Reflect.apply(original, this, arguments)`**。
  wrapper 不改参数、不改返回、不吞异常；不写任何属性标记。
- 插件侧通过既有的限定动作 `context` 取回 `{hash, name}`，动作集合仍是
  `Set(['snapshot','context','append','play','pause'])`。
- **ISOLATED**（`menu-lists.mjs`，纯 DOM，不含 chrome/host 引用）负责渲染与点击。
  `isolated.js` 用 `MutationObserver` 观察 `document.body`，一旦 `.context-menu` 出现就取 `context`，
  若拿到了可靠 `hash` 才注入；拿不到就**什么都不加**（宁可不出现，也不猜身份）。
- 注入位置：真实 `.context-menu > ul` 的**末尾**；克隆宿主的「添加到歌单」`li` 当模板
  （`cloneNode(true)` 不带事件监听），清掉文字后写入自己的文案，**抄下所有 `data-v-*` 作用域属性**，
  再把自建 `ul.submenu` 挂上去，里面五个 `li[data-moekoe-list=index]` 的文案是**会话里的真实列表名**。
- 隔离边界：MAIN 拿不到列表名，也不能替面板写列表；列表名与写路径只在 ISOLATED + Worker 里。

### 2.2 身份与冲突

- 身份 = `describeSong()`：`online` 用 `hash || FileHash`，`local` 用 `cacheKey`，`cloud` 用
  `fileid || kv_id || hash`；空则抛 `缺少可靠来源身份`。**不伪造 hash、不按歌名合并、不用数组下标**。
- 追加判定拆成「只判断」与「才落地」两步（`list-store.mjs:190` `planAdd`）：
  先扫**跨来源同 hash**（`{kind:'conflict', existing, at}`），再判同来源重复（`{kind:'duplicate'}`），
  否则 `{kind:'append'}`。判断函数**不改列表**——所以「问用户的时候存储里仍是原条目」是可断言的。
- 三选落地 `resolveConflict`（`list-store.mjs:202`）：`keep` / `replace` / `cancel`，
  `replace` 原位替换并返回 `previous`（记录若指向被替换的那条，跟着换成新身份）；
  若 replace 会造出同来源重复则明确抛
  `改用新来源会造成同来源重复：请先移除已存在的那一条`，**不静默删一条**。

### 2.3 冲突在菜单里怎么呈现

冲突行是追加到**我们自己那一项的 `ul.submenu` 里**（`menu-lists.mjs:108`
`current.submenu.append(li)`），不是加到外层 `.context-menu > ul`。也就是说它出现在
「添加到播放列表」展开的那五个列表名下面一行，与触发它的那个列表项挨在一起；
它仍然处在外层 `.context-menu` 之内，所以 §1.4 的关闭逻辑不会因为点它而关掉菜单。

那一行是 `li[data-moekoe-menu-conflict]`，文案
「「列表 N」已用其他来源存在：」+ 三个按钮**保留原来源 / 改用新来源 / 取消**
（`data-moekoe-menu-conflict-choice` 分别为 `keep` / `replace` / `cancel`）。
选完（`clearConflict()`，`menu-lists.mjs:84`）会把这行从子菜单里移除，
并给出结果提示：`已改用新来源` / `保留原来源，未改动` / `已取消，未改动`。

### 2.4 拖动排序怎么落地

面板里每个歌曲行 `draggable=true`；`dragstart` 记下 `{index, item}`，`dragover` 只
`preventDefault()`，`drop` 调 `ui.reorder(index, item, position)` →
`accountLists.move` → `moveItem` 按**身份**移动 → `persist`。
**正在播放的那一条也允许拖动**（只改顺序），但它只显示 `（正在播放）` 文案 + 「正在播放」徽标，
**不渲染「移除」按钮**（规格 17）。别的条目有「移除」，点了只改列表条目。

### 2.5 清空两段确认

面板「清空」第一下只把按钮变成「确认清空」（`armedClear`），第二下才
`ui.requestClear(index)` → 拿一次性令牌 → `ui.confirmClear(token, index)`。
若目标正是当前列表，`confirmClear` **先 `capability('pause')` 再清条目与记录**
（`isolated-lists.mjs:195-200`，其中 `:199` 就是 `if (stopping) await capability('pause');`）；
清其他列表完全不碰播放。全局模式自始至终没被插件写过。

### 2.6 账号代次

MAIN 每次 `perform` 都新建一个 `connectHost`，generation 恒为 0，传过去没有意义。
所以租约由 **ISOLATED 在收到菜单上下文那一刻**用 `ui.lease()` 抓（`{id, generation}`，`isolated-lists.mjs:75`），
点击时 `assertCurrent` 用实时账号 + 代次比对（`:76`），不一致就
`账号已切换：拒绝过期操作`。A→B→A 也会因代次推进而被拒。

## 三、每条验收对应的测试与真实观察

测试文件都在 `prototypes/version-adapter/test/`。
「客户端实测」= 隔离 Electron 载入**真实前端 dist** 的 `lists-online-menu` 场景；
「隔离层」= 纯 Node，靠存储内容、真实媒体启动事件、播放器当前曲判定。

| # | 测试名 | 判定 | 真实观察 |
| --- | --- | --- | --- |
| 1 | 客户端实测：`the hosting online menu gets one appended item, five real list names and never leaks a key to the player` | **通过** | `hostItems:['添加到歌单','分享','添加到下一首']`（原操作一个不少）、`ours:1`、`label` 含「添加到播放列表」、`scope:''`（`data-v-272840cd` 已抄到）、`submenuClass:'submenu'`、悬停前 `submenuDisplay:'none'`、`names` = `['列表 1'..'列表 5']` 且 index `0..4` |
| 1 | 隔离层：`the added item sits last in the real menu, copies its scope attribute and lists the five real names` | 通过 | 追加项是 `ul` 的**最后一个**直接子节点；三个原项原样保留；子项也带作用域属性 |
| 1 | 隔离层：`the submenu is closed until the parent is entered and the parent stays put when the pointer moves into it` | 通过 | `mouseenter` → `display:'block'` 且 `item.focused`；`mouseleave` → `'none'` |
| 1 | 隔离层：`menu arrow keys never reach the document-level player shortcut listener` | 通过 | 七个键都 `preventDefault+stopPropagation`；挂在 `document.body` 的监听**一次都没收到**；ArrowRight 真展开、ArrowLeft 真收起 |
| 1 | 客户端实测（同上场景的 `arrowKeysStayInMenu`） | 通过 | `startedDuring:0`、`current:null`、`playing:false`、`menuStillOpen:true` |
| 1 | 客户端实测（同上场景的 `hoverOpensSubmenu`） | 通过 | `openedDisplay:'block'`、`inside:{itemConnected:true, entryInside:true, stillOpen:true}` |
| 2 | 客户端实测（Home 入口）+ §1.6 源码核对 | **部分** | Home 走通：真实行 → 真实菜单 → 我们的项。搜索/歌手/专辑/新歌速递**只有源码确认**，没有端到端实测 |
| 3 | 客户端实测（`appendToNonCurrentList`） | **通过** | `counts:[2,1,0,0,0]`、`startedDuring:0`、`hostCurrent` 与 `before.current` 相同、`hostPlaying` 不变、`queueSame:true`、`record0` 不变、`current` 与 `browsing` 不变 |
| 3 | 隔离层：`a menu pick appends to a non-current list and leaves playback completely alone` | 通过 | 存储里列表 3 是 `[online('X','X 歌名')]`；`host.plays`、`host.pauses` 都空；`host.current.hash==='A'` 且 `playing===true` |
| 3 | 隔离层：`appending from the menu only ever touches the target list` | 通过 | 其它列表与 records 一字未动 |
| 4 | 隔离层：`appending a song already in the target list only reports it and moves nothing` | 通过 | `{status:'duplicate', hint:'已存在'}`，长度不变 |
| 4 | 客户端实测（`sameSongTwice`） | 通过 | `hint:'已在「列表 2」中，未重复添加'`、counts 不变、`startedDuring:0` |
| 4 | 隔离层：`the same hash can live in two lists with different sources` / `a list may hold different versions from different sources as long as the hash differs` | 通过 | 同 hash 可分居两列表；不同 hash 不同来源可同列表混合 |
| 5 | 隔离层：`a same-hash song from another source asks first and only writes the choice it is given` | 通过 | 询问时存储**仍是原条目**；`replace` 后变成 `[{source:'cloud',id:'cloud-x',hash:'X',name:'X 云盘'}]`；`host.plays` 空 |
| 5 | 隔离层：`a same-hash song from another source asks first and only writes the choice it is given` / `the three conflict choices only do what they say and never silently rewrite the list` / `resolving with keep or cancel leaves the list and the record untouched` | 通过 | 三选各自只做声明的事；`keep`/`cancel` 不动列表与记录 |
| 5 | 隔离层：`replacing a conflict refuses when the new source is already in the same list` | 通过 | 抛「改用新来源会造成同来源重复」而不是删掉一条 |
| 5 | 隔离层：`resolving a conflict with replace keeps the position and moves the record with the identity` | 通过 | 位置不变；记录跟着新身份走 |
| 5 | 隔离层：`a conflict choice is rejected when there is nothing to resolve, or when it is not a real choice` | 通过 | 无冲突 / 非法选择都抛明确错误 |
| 6 | 隔离层：`dragging a song in the panel saves the new order and never touches playback` | 通过 | 存档 items id 顺序 `['Y','Z','X']`，面板文本 `['• Y','• Z','• X']`，`plays`/`pauses` 全空 |
| 6 | 隔离层：`clicking a list name browses it without starting playback or changing the current list` | 通过 | 只改 browsing |
| 6 | 隔离层：`a pick from a menu opened before an account switch is refused and writes nothing` | 通过 | `/过期操作/`；新账号五个列表全空、records 全 null；老账号分区不变；`host.plays` 空 |
| 6 | 隔离层 + 客户端实测：`a menu context captured before an account switch is refused` / `staleMenuAfterAccountSwitch` | 通过 | 客户端实测 `hint:'添加失败：账号已切换：拒绝过期操作'`、`survived:true`（菜单还在）、`hadEntry:5`、新账号 `counts:[0,0,0,0,0]` |
| 6 | 隔离层：`buildItem falls back to the first menu item and never invents a scope attribute` | 通过 | 找不到宿主模板时退回第一个 `li`，且不编造 `data-v-*` |
| 7 | 客户端实测（`lists-online-menu` 全链） | **部分** | 「右键选中 → 会话 → 保存 → 播放效果 → 提示」贯通：`counts` 变化 + `hint:'已添加到「列表 2」'` + `startedDuring:0`（没有错误曲短暂开播）。**「重开页面后列表 2 仍有那一首」没有直接断言**——场景在重载前切到了 900000002，重载后看到的是新账号的空列表；持久化本身由 `writable-lifecycle` 与 `each account keeps its own five lists across an account switch and a reload` 覆盖 |
| 7 | 隔离层：`showing twice on the same menu adds one item, and a re-rendered menu gets one again` | 通过 | 同一 root 连开两次只有一项；重渲染后再注入仍只有一项 |
| 7 | 客户端实测：`each account keeps its own five lists across an account switch and a reload` / `the stored lists survive the worker being left idle for 45 seconds and report whether it restarted` | 通过 | 重载后列表 1 仍是 2 首（不重复导入）；Worker 空闲 45 s 后实例令牌变化、列表原样回来 |
| 8 | 隔离层：`dragging a song in the panel saves the new order and never touches playback` | 通过 | 顺序落盘且 `plays`/`pauses` 空 |
| 8 | 隔离层：`reorder and removal keep following song identity, not array position` | 通过 | 记录跟身份走，不跟下标 |
| 8 | **随机模式后续行为** | **部分** | 没有一条「插件列表在随机模式下排序后再续播」的断言；`sorting the ordinary queue keeps audio playing but changes random previous history` 是 #2 的宿主普通队列观察，不能冒充本票结论 |
| 9 | 隔离层：`reorder and removal keep following song identity, not array position` | 通过 | 排序后记录仍指同一首 |
| 9 | 会话层 + 既有宿主层：`removing the recorded song falls back to the next song, else the previous one, and that song really starts`（#2 交付） | 通过 | 删记录曲优先原后一首，否则剩余前一首；空列表清记录 |
| 10 | 隔离层：`the playing entry has no per-song delete, and removing another entry keeps the music playing` | 通过 | 首行有 `（正在播放）` + `span`「正在播放」、**无「移除」**；第二行有「移除」，点后 items 变 `['A']`、`pauses` 空、`plays` 空、`view.playing===true` |
| 10 | 「不删源文件」 | 通过（构造性） | 添加与移除只写插件自己的存储，代码路径里没有任何宿主文件/收藏 API；测试断言的是存储内容与播放状态 |
| 11 | 隔离层：`clearing the current list stops the host first; clearing another list does not` | 通过 | 先清其他列表：`stopped:false`、`pauses` 空、`playing===true`、`current.hash==='A'`；再清当前列表：`stopped:true`、`pauses===[true]`、`playing===false`、records 全 null |
| 11 | 隔离层：`a clear that was never confirmed changes nothing` | 通过 | 只 `requestClear` 后 counts 不变、`pauses` 空、`playing===true` |
| 11 | 隔离层：`clearing the current list takes two clicks, stops playback and leaves the mode alone` | 通过 | 第一下只改文案；第二下 items `[]`、`records[0]===null`、`pauses===[true]`、存档里**没有** `mode` 字段 |
| 11 | 隔离层：`clearing another list leaves the current music untouched` | 通过 | 列表 1 仍 `['A']`、`records[0].id==='A'`、`pauses` 空、`playing===true` |
| 11 | 「重建后不得出现错误旧曲回流」 | 部分（由 #2 传递） | 令牌一次性 + `epochs[index] += 1` 作废未提交播放意图，见 `ordinary-queue-file-fixture.md` 的 `deferredAfter.state="rejected"`；本票没有新增一条针对「清空后重建」的客户端断言 |
| 12 | 隔离层：`a save the worker refuses is shown on the panel instead of disappearing` / `a save the worker refuses is shown on the panel` | 通过 | 面板 `hint` 出现 `保存失败：...`；`view.save` 非空 |
| 12 | 隔离层：`a refused save is shown in the menu instead of looking like success` | 通过 | 菜单提示 `添加失败：代次已过期：拒绝写入`，**不伪装成功** |
| 12 | 「不删本地/云盘文件、不改收藏」 | 通过（构造性） | 同 #10 |
| 13 | 客户端实测：`the stored lists survive the worker being left idle for 45 seconds and report whether it restarted` | 通过 | Worker 实例令牌前后不同、持久化列表原样；面板与实际播放状态一起被读回 |
| 13 | 客户端实测：`each account keeps its own five lists across an account switch and a reload` | 通过 | 两账号各自 `counts`/`current`/`browsing`/列表名互不串 |
| 13 | 「三来源组合」 | **未通过（本票不做）** | 按任务书口径，三来源组合留在整体验收 #7；**本票的在线子集不得当作全来源通过** |

## 四、红 → 绿记录

按 `tdd` 的顺序记录，每条都是先写出会红的断言再补实现。

1. **`test/append-rules.test.mjs` 首次运行**：
   `SyntaxError: The requested module '../list-store.mjs' does not provide an export named 'CONFLICT_CHOICES'`。
   → 在 `list-store.mjs` 补 `planAdd` / `CONFLICT_CHOICES` / `resolveConflict`。
2. **会话层未实现时**：`TypeError: lists.append is not a function` 等 6 条红
   → 在 `adapter.mjs` 补 `append(index, song, lease)`（`:258`）与 `resolve(index, song, lease, choice)`（`:272`）。
   其间还红过一次**我自己的期望算错**：目标列表下标写成 0 而实际是 1，已改成 `[0,1,1,0,0]`。
3. **`test/isolated-lists.test.mjs` 的新用例**首次运行：
   - 过期租约那条一开始「假通过」风险很高——初版在 `host.switchTo()` 后**不 refresh** 就 `addTo`，
     被拒的原因是 `列表未就绪：等待账号数据加载`，**根本没验到租约**。
     改成 `switchTo('900000002'); setQueue(hostSongs('D')); await lists.refresh();` 之后才用旧租约点选，
     这时唯一能挡住它的就是 `assertCurrent`。
4. **`ReferenceError: MutationObserver is not defined`**（4 条红，全在假 DOM 里）
   → `isolated.js` 改成 `typeof MutationObserver === 'function' ? new MutationObserver(...) : { observe(){}, disconnect(){} }`。
5. **真实 DOM 才抛的错（最难的一条）**：客户端场景里真实 `.context-menu` 出现了，
   但 `[data-moekoe-online-menu]` 一直是 0。诊断链：
   - MAIN 捕获有效（`context` 动作返回 `{ok:true, context:{hash:'DIAG_HASH',...}}`）；
   - ISOLATED 的 `menuTick` 也拿到了上下文；
   - 结论落在 `menu.show()` 中途抛错，堆栈：
     `NotFoundError: Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.`
     `buildItem → build → show → menuTick`。
   原因：`buildItem` 先把文字节点当参照 `textAnchor`，再 `stripText(item)` 把它移除，
   然后 `item.insertBefore(label, textAnchor)`——参照已不是子节点。**手写假 DOM 当时找不到参照就静默 `push`**，
   所以 7 条纯 DOM 测试全绿却漏掉了它。
   → 实现改成「先记文字后面那个节点当参照，再清文字」；
   同时把假 DOM 的 `insertBefore` 收紧成**找不到参照就抛同样的错**，并新增断言
   「文案仍在两个图标之间」（`shape.slice(0,3) === ['i', ITEM_LABEL, 'i']`）。
6. **`panelSongs()` 把「移除」按钮也当歌名**：面板加了移除按钮后，
   隔离场景取到空串歌曲名 → `clickSong` 抛错 → `Script failed to execute`。
   → 只把 `• ` 开头的按钮算歌曲；并给 `executeJavaScript` 包一层，失败时把出错的代码片段写到 stderr。
7. **`step()` 判据**：一开始 `steps.openFromRow` 没有 `ok` 字段，`assert.equal(..., true)` 拿到 `undefined`。
   改成 `value?.ok ?? true` —— 不能无条件 `ok:true`，否则「没跑完」会被当成通过。

## 五、变异（负向）验证：两条测试真的会红

方法：临时改坏实现 → 跑到红 → `git checkout --` 或改回 → 跑到绿。
（`node -e` 在 PowerShell 里被引号和 `!` 吃掉过多次，最终都用编辑工具改。）

### 5.1 「账号代次过期拒绝提交」真的会红

改坏 `isolated-lists.mjs` 的 `assertCurrent`：把第一处 `if` 改成 `if (false)`。

```
node --test test/isolated-lists.test.mjs
→ 16 tests / 15 pass / 1 fail
✖ a pick from a menu opened before an account switch is refused and writes nothing
  actual: true, expected: false        # refused.ok 变真
```

恢复后 16 pass / 0 fail。

同一条规则在会话层还有第二道闸：去掉 `adapter.mjs` 的 `assertLease`（`if (false) throw ...`）→
**44 tests / 42 pass / 2 fail**，红的正是
`append-rules.test.mjs:162 a menu context captured before an account switch is refused` 与
`list-session.test.mjs:252 a stale account lease cannot write into the stored document`。

### 5.2 「当前曲保护（清空当前列表先停播放）」真的会红

改坏 `isolated-lists.mjs` 的 `if (stopping) await capability('pause');`：改成空块。

```
node --test test/isolated-lists.test.mjs
→ 16 tests / 15 pass / 1 fail
✖ clearing the current list stops the host first; clearing another list does not
```

恢复后 16 pass / 0 fail。

## 六、生成物与源码同步

本仓库的不变量：`worker.js` / `lists-bundle.js` / `capability-main.js` 是生成物，禁手改。
判定用 **`git hash-object`（LF blob）**，不用磁盘 SHA-256 —— 仓库 `core.autocrlf=true`，
磁盘字节会被 CRLF 改写而哈希漂移。

```
$ git hash-object mv3-writable/worker.js mv3-writable/lists-bundle.js mv3-writable/capability-main.js
77ccfb55dd3a892cb29d49ae14aa53cb7922b639
f7eb860167c04b48c994f85b33d7efdd5783c697
09543294b967ed3bc3e28a1fa129f6eaddd503b8
$ node mv3-writable/build-worker.mjs; node mv3-writable/build-isolated.mjs; node mv3-writable/build-main.mjs
$ git hash-object mv3-writable/worker.js mv3-writable/lists-bundle.js mv3-writable/capability-main.js
77ccfb55dd3a892cb29d49ae14aa53cb7922b639
f7eb860167c04b48c994f85b33d7efdd5783c697
09543294b967ed3bc3e28a1fa129f6eaddd503b8   # 完全一致，git status 无改动
```

本票改过 `list-store.mjs` 与 `capability-bridge.txt`，两个都重跑过 build 并一起提交。

## 七、合成 vs 真实：明确说明

- **真实的部分**：`lists-online-menu` 场景载入的是 **ASAR 里的真实前端 dist**（指纹在场景启动前核对过
  `5a10f849...`），右键菜单是宿主自己的 `ContextMenu` 组件渲染的 `.context-menu`；
  从**真实 `Home` 组件渲染出的 `.song-item` 行**上派发 `contextmenu`，由宿主自己的
  `yc(t=>c(t,e),['prevent'])` handler 调 `exposed.openContextMenu`。
  我们的注入在真实 `.context-menu > ul` 里，原三项（添加到歌单 / 分享 / 添加到下一首）都在。
- **合成的部分**：**歌曲数据本身是夹具**。`sandbox.js` 在 `?menu=1` 时让 `/everyday/recommend`
  返回两首歌（`MENU_A`/`MENU_B`）。这是为了让真实 `Home` 有行可渲染——宿主没有网络、
  真实账号不能碰。**这不是合成菜单**：菜单、行元素、右键链路、事件顺序全部是宿主的。
- **不能据此推断的**：真实登录账号下的 `/user/playlist` 歌单子菜单（宿主那部分我们只保留不干预）、
  真实网络数据下的分页/虚拟滚动行为、真实窗口的像素级外观（明暗主题）。
- **一条需要解释的输出**：`lists-online-menu` 的 `consoleLog` 里有
  `Executing inline script violates the following Content Security Policy directive: "script-src 'self'" … blocked`。
  这是**真实前端自身**的行为（`serve.mjs` 的 CSP 是 `default-src 'self'`，而 ASAR 的 `index.html`
  里有内联脚本，在夹具的 CSP 下被浏览器拦下），**不是我们的注入**，也不影响菜单真实性：
  被拦的是内联脚本，我们的 content script 走 `chrome-extension:` 与既有白名单，菜单与行都正常渲染
  （同一场景里 `hostItems`、`ours:1`、五个列表名、悬停展开、点选追加全部成立）。
  记录在此以免后来者把它误当成菜单链路的缺陷。

## 八、已知限制

1. **只有 Home 入口做了端到端**。搜索、歌手、专辑、新歌速递的右键**源码确认**成立（都从源对象取身份），
   但没有在隔离 Electron 里逐个跑通。四个入口共用同一个 `openContextMenu`，包装层是同一个，
   风险主要在各自载荷字段是否都带 `hash`/`FileHash`——`Home` 的 `filename`/`hash`/`time_length` 与
   `PlaylistDetail` 的 `OriSongName`/`hash`/`timelen` 字段名不同，wrapper 两个都读，但未逐个实测。
2. **主题只做到「规则上一致」**：作用域属性抄到了（客户端断言 `scope === ''` 即 `data-v-272840cd` 存在），
   CSS 规则逐条核对过，但没有截图比对明暗两种主题的实际像素。
3. **方向键拦截依赖宿主用冒泡注册 keydown**。若宿主改捕获阶段，`stopPropagation` 方案失效（§1.7）。
4. **隔离世界与页面共享 DOM**：同页脚本可以伪造 `moekoe-capability-request` 消息。能力层只在
   `location.hostname === '127.0.0.1' && window.__prototypeSandbox?.synthetic` 下工作，
   并且**不能弯折消息形状、不能代替面板写列表**（`writable-append` 场景持续断言这一点）。
   本票**不声称**「消息认证成立」，这是 #2 已记录的同源残留风险。
5. **面板只是验证载体**，不是最终 UI。列表功能最终的入口形态仍待 #7 决定。
6. **多窗口并发写后写者覆盖**（#3 已记录），本票未改变。
7. **真实客户端 / 真实账号未验证**（授权范围不允许）。所有「客户端实测」都是复制运行时 + 合成夹具。

## 九、移交 #7 的缺口

| 缺口 | 现状 | 移交建议 |
| --- | --- | --- |
| 搜索 / 歌手 / 专辑 / 新歌速递四个入口的端到端右键 | 只有源码确认（§1.6） | 在真实登录状态下逐入口跑一次「右键 → 悬停 → 加入列表 3 → 列表 3 +1 首」 |
| 深色主题像素级外观 | CSS 规则核对 + 作用域属性断言 | 明暗两种主题各截一张 `.context-menu` 展开子菜单的图 |
| 三来源混在同一列表的整体行为 | 单来源子集已通过 | 按任务书在 #7 的整体验收里补 |
| 随机模式下「列表排序后再续播」 | 未断言 | 补一条：随机模式播放中拖动列表，等自然续播，验证记录与当前曲仍指同一首 |
| 清空后「重建列表再播放」不回流旧曲 | 由 #2 的 `epochs` 证据传递 | 补一条端到端：清空当前列表 → 重建 → 恢复播放，验证不会出现清空前的曲 |
| 真实网络数据下的分页 / 虚拟滚动 | 未验证 | 真实账号下滚到第 3 页再右键，验证身份仍来自源对象 |

## 十、复现

```powershell
$env:MOEKOE_TEST_ELECTRON = 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'
# 改了 test/mv3-electron.cjs 之后必须逐字节复制到副本入口，否则会报
#   AssertionError: Refresh the isolated test entry before running
Copy-Item prototypes\version-adapter\test\mv3-electron.cjs `
  'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs' -Force
cd prototypes\version-adapter
npm run test:all
```

单独跑在线菜单场景：

```powershell
$env:MOEKOE_DUMP_RESULT = '1'   # 把原始观察 JSON 打到 stderr
node --test --test-name-pattern='hosting online menu' test/mv3-session.test.mjs
```

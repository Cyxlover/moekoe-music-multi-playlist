# #28（7t）宿主优先审计

> 目的：回答「插件里还有哪些地方在重复实现宿主已有的机制」。
> 规则：每一行必须写清「宿主自己怎么做（函数名 + 偏移或 ASAR 文件:行）/ 我们现在怎么做（文件:行）/ 判定 + 理由」。
> **没有偏移或行号的条目，视为没做。**

## 1. 结论

一句话：**审计完 9 处后，真正还在重复造轮子的只剩 1 处**——来源分类缺宿主那条 `hash.startsWith('local_')` 兜底（§2.6，尚未实施）；封面与歌手已在 #27 改用宿主，另有 2 处本来就是宿主路径，4 处是宿主确实没有等价机制的观察层与多列表。

统计（按 §2 的 9 行判定）：**改用宿主 3 行**（§2.1 封面、§2.2 歌手、§2.6 来源分类）、**保留自建 4 行**（§2.4 播放进度、§2.5 多列表、§2.7 hash 优先级、§2.9 播放失败判定）、**已是宿主路径 2 行**（§2.3 播放入队、§2.8 托盘/窗口标题）。其中 §2.1、§2.2 已由 #27 落地；§2.6 需另开子票（见 §3）。

## 2. 审计表

### 2.1 封面

- **宿主自己怎么做**：`privilegeSong` 定义在 bundle `@417650`（`async e => await Hx('/privilege/lite', {hash: e})`）；唯一调用点在 `@547402` 的「URL 参数启动播放」分支，取 `t.albumname`、`Nb(t.info.image, 480)`、`t.singername`。封面模板由 `Nb = (e, t) => e ? e.replace('{size}', t) : './assets/images/ico.png'`（`@335618`）统一换尺寸。
- **我们现在怎么做**：`capability-main.js:254-263` 的 `coverOf` 认条目 `img` 优先、`cover` 次之；`metadata(host, hash)` 只从宿主队列条目与同 hash 的 `currentSong` 取。
- **判定**：**改用宿主**。已由 #27 实施（`/privilege/lite` → `info.image` → `.replace('{size}',480)`），不新增接口、不改 schema。

### 2.2 歌手

- **宿主自己怎么做**：同一响应里的 `singername`（规范，如 `刘嘉亮`）；宿主自己入队时用 `e?.SingerName`（`@600167`）。
- **我们现在怎么做**：条目 `author`（来自宿主队列条目）。
- **判定**：**改用宿主**（与封面共用同一份缓存，#27 已把 `singer` 设为可选字段）。

### 2.3 播放入队

- **宿主自己怎么做**：`addSongToQueue(a,o,s,c,…)`（`@413950`/`@416365`，第 3 参 img、第 4 参 author）；`addCloudMusicToQueue(i,a,o,s,c,…)`（`@418636`）；`addLocalMusicToQueue` 同族。
- **我们现在怎么做**：`adapter.mjs:46` 先校验这三个方法存在，再直接调用；产品代码里 `setQueue`/`.queue =`/`queue.push`/`splice` 均 0 命中。
- **判定**：**已是宿主路径**。

### 2.4 播放确认（进度）

- **宿主自己怎么做**：`PlayerControl.expose` 只有 11 个键，无 `currentTime`/`progress`/`audio`；进度写在 `localStorage['player_progress']`，由 `ne(()=>{…}, 200)` 节流（`@530650` 附近）。
- **我们现在怎么做**：`isolated.js` 读 `localStorage['player_progress']`，配合 200 ms 采样、600 ms 跨度、5600 ms 预算。
- **判定**：**保留自建**（宿主没有可观测的进度接口；见 #18 记录）。

### 2.5 多列表

- **宿主自己怎么做**：没有「多列表」概念。`defineStore` 全库仅 3 次：`MoeData`（`@176892`）、`MusicQueue`（`@367436`）、`listen-time`（`@367754`）。
- **我们现在怎么做**：`list-store.mjs` 纯规则 + `chrome.storage.local`。
- **判定**：**保留自建**。

### 2.6 队列条目来源分类

- **宿主自己怎么做**：队列条目是普通对象，来源靠**条目自身的布尔标记**判定，不靠 hash 形态猜。`QueueList` 里的判定函数是 `c=e=>!!e?.isLocal||String(e?.hash||``).startsWith(``local_``)`（`@385797`，另有 4 处同款前缀判断 `@403421`/`@535576`/`@536438`/`@537359`），云盘只看 `e.isCloud`（`@385966`），三分支点播为 `e.isCloud?i(``addCloudMusicToQueue``,e.hash,e.name,e.author,e.timeLength,e.img):c(e)?i(``addLocalMusicToQueue``,{...e,isLocal:!0}):i(``addSongToQueue``,e.hash,e.name,e.img,e.author)`（`@385966`）。标记由入队时写入：在线条目 `let x={id:t.queue.length+1,hash:a,playHash:v.hash||a,resolvedQuality:v.quality||``,qualityLabel:Iw(v.quality),qualityOptions:y.map(e=>({...e})),mixsongid:b,name:o,img:s,author:c,timeLength:_.timeLength,url:_.url[0],loudnessNormalization:{...}}`（`@415916`）——**没有** `local`/`cloud`/`fileid`/`type` 字段；云盘条目多一个 `isCloud:!0`（条目构造 `@418613`，`isCloud:!0` 落在 `@418673`）；本地条目多 `isLocal:!0,file:c,handle:i.handle`（`@524008`）。本地 hash 由 `KO=e=>e.hash?e.hash:e.file?``local_${e.name}_${e.file.size}_${e.file.lastModified}``:`` ``` （`@521283`）生成，句柄另存 IndexedDB 键 `localSong:<hash>`（`@521572`）。
- **我们现在怎么做**：来源判定在 `adapter.mjs:576` —— `const source = song.isLocal ? 'local' : song.isCloud ? 'cloud' : 'online';`，生成物 `capability-main.js:174` 是同一行；持久化条目回放由 `adapter.mjs:559-561` 的 `hostSong` 自己补 `isLocal:true` / `isCloud:true` / 裸 `{hash,name}`。**没有** `hash.startsWith('local_')` 兜底。（注：`list-store.mjs:229` 的 `classifyQueue` 判的是两次观测的队列差分 `same`/`insert`/`reorder`/`empty`/`replace`，与来源分类无关。）
- **判定**：**改用宿主**（补上宿主自己那条 `|| String(e?.hash||'').startsWith('local_')` 兜底）。宿主对该形态做了双保险，我们只认标记：一旦条目的 `isLocal` 丢失（持久化对象被裁剪、或从 `localSong:` 记录重建），我们会把本地歌当在线歌走 `addSongToQueue`，拿 `local_…` 去查在线 URL。改动量一行，需另开子票。

### 2.7 hash 优先级

- **宿主自己怎么做**：优先级只出现在**「从原始列表对象入队」**这一步，写成一条可复用的箭头函数 `Pe=e=>e?.HQFileHash||e?.SQFileHash||e?.FileHash`（`@790150`），`@600094`（新歌速递）与 `@722683`（搜索页）各内联一份同样的 `HQFileHash||SQFileHash||FileHash`。原始对象里没有 `hash` 字段，只有三档 hash（`FileHash:`/`HQFileHash:`/`SQFileHash:` 见 `@599262`/`@599280`/`@599323`）。而**队列条目里存的只有一种 hash**：入队时把选中的那个直接写进 `hash:a`，位置 `@415916`，去重也用它 `t.queue.findIndex(e=>e.hash===a)`（`@416281`）。右键菜单载荷是另一回事：载荷里只有 `FileHash`（`@592819`/`@701006`），宿主自己的菜单动作也只用它——「添加到下一首」`S=async e=>{let t=e?.OriSongName.split(`` - ``);b.playerControl.addToNext(e.FileHash,t[1],e.cover,t[0],e.timeLength)}`（`@581986`，`addToNext:(e,a,o,s,c)` 的形参序为 hash/name/img/author/timeLength，定义见 `@525464`）、分享 `Ub(e.OriSongName,e.FileHash)`（`@581416`）、添加到歌单 `|${t.FileHash}`（`@581570`）。
- **我们现在怎么做**：我们**不实现优先级**。在线身份直接取 `song.hash || song.FileHash`：`adapter.mjs:579`（`online` 分支的 identity）与 `adapter.mjs:581`（`hash:` 字段），生成物在 `capability-main.js:179`，菜单载荷捕获在 `capability-main.js:393`（`const hash = song && (song.hash || song.FileHash);`）。
- **判定**：**保留自建**（现状与宿主等价，无需改）。理由：我们经手的 hash 只有两个来源——①宿主自己建好的队列条目 `hash`（宿主已按 HQ→SQ→File 选完并写死，我们原样搬回去，`capability-main.js:331`）；②右键菜单载荷（宿主自己的三个菜单动作也都只用 `FileHash`，见上一段）。我们从不从原始列表对象自己挑 hash，所以没有优先级可挑。**留给将来的约束**：一旦新增「从列表页原始对象直接入队」，必须照宿主用 `Pe` 那条 HQ 优先，不许用 `.hash`（原始对象根本没有这个字段）。

### 2.8 托盘标题 / 窗口标题

- **宿主自己怎么做**：两处都是宿主自己在切歌成功那一行顺手写的，格式统一是 `名称 - 歌手`。托盘走 IPC：在线 `window.electron.ipcRenderer.send(``set-tray-title``,o+`` - ``+c)`（`@413858`，`o`=name、`c`=author）、云盘同款 `(a+`` - ``+o)`（`@417882`）、本地 `(i.displayName||i.name)+`` - ``+(i.author||``未知艺术家``)`（`@523378`）。窗口标题在 PlayerControl 里：`if(e.name&&e.author?document.title=e.name+`` - ``+e.author:e.name&&(document.title=e.name),...)`（`@539732`，缺歌手时只写歌名；`@539778` 是相邻的重算分支）。
- **我们现在怎么做**：**一行都没写**。全树 `grep` `set-tray-title`/`tray`/`document.title` 在插件代码里 0 命中；唯一的 `title` 是面板自己的 DOM 标题 `label.className = 'moekoe-panel__title'`（`isolated.js:37`）与采纳提示 `adoptTitle.textContent = '宿主队列已整体替换'`（`isolated.js:77`），都不碰宿主标题。
- **判定**：**已是宿主路径**（无需改动）。标题是宿主的展示职责，我们只借它的 `addSongToQueue` 入队，标题由宿主在同一次调用里自己算——这正是「基于原软件」而不是复制一份命名规则。

### 2.9 播放失败判定

- **宿主自己怎么做**：判定发生在 `SongQueue` 内部，逐档音质循环里三种「这一档不行」——`if(t.status!==1){_=t;continue}`（`@414860`）、`if(t.extName==``mp4``)` 转下一档音质（`@414890`）、`if(!t.url||!t.url[0]){_=t;continue}`（`@414970`）——循环走完仍无可用结果就是整首失败：`if(!_||_.status!==1)return console.error(``[SongQueue] 获取音乐URL失败:``,_)`（`@415297`，判据 `_.status!==1` 的起点在 `@415250`），随后 `_.status==3` 写「暂无版权」（`@415370`），队列为空返回 `{error:!0}`、非空返回 `{error:!0,shouldPlayNext:!0}`（`@415519`）由宿主自己 3 秒后切下一首。风控/登录失效是抛异常不是返回：`e.response?.data?.error?.includes(``验证``)||e.response?.data?.status==2` 时 `throw`（`@414633`、`@415056`、`@416590` 三处）。`PlayerControl` 侧只转述：`console.log(``[PlayerControl] 歌曲无法播放``)`（`@543080`/`@553672`/`@555040`/`@555658`）。换句话说，宿主**只用返回值里的 `error`/`shouldPlayNext` 表达失败**，不提供「这次到底有没有出声」的信号。
- **我们现在怎么做**：两层都不复制宿主的音质/风控判断。①读宿主的返回值：`capability-main.js:347` `if (outcome && outcome.error === true) return { ok: false, kind: 'host-failed', … }`；②只认可观察的落点：`capability-main.js:349-350`（`landed.source !== 'local' || landed.hash !== chosen.hash` → `not-started`）、`:360-361`（云盘同款）；③云盘额外拿账号代次对账 `capability-main.js:359` + `adapter.mjs:103-105` 的 `isSameAccount`（`adapter.mjs:101-102` 记着「宿主没有为云盘分支做 stale 守卫」）；④面板侧再用出声证据确认 `isolated.js:208-232` 的 `confirmStarted`（`playing===true` 且播放位置严格递增、跨度 ≥600 ms），文案表 `isolated.js:191-196`；本地另有 `adapter.mjs:93-99` 的 `localPlayGuard` 先拦「解析不出文件」那条会毁掉当前播放的宿主路径。
- **判定**：**保留自建**。宿主 `PlayerControl.expose` 只有 11 个键、其中没有任何失败或进度信号，成功与失败只能从返回值 + 落点 + 进度间接观察；我们写的不是「另一套音质/风控规则」，而是宿主缺的那一层观察证据，删掉就等于回到「调用返回了就当放出来了」。

## 3. 需要另开子票的条目

1. **§2.6 来源分类补 `local_` 前缀兜底（唯一一条）**。要改的就是 `adapter.mjs:576` 那一句：

   ```js
   const source = song.isLocal ? 'local' : song.isCloud ? 'cloud' : 'online';
   ```

   改成宿主同款的两段判定——宿主在 `@385797` 写作 `c=e=>!!e?.isLocal||String(e?.hash||``).startsWith(``local_``)`，即标记之外再看 hash 前缀。生成物 `capability-main.js:174` 与 `adapter.mjs:559-561` 的 `hostSong` 是同一处语义，改的时候三处要一致（生成物由 `build-main.mjs` 重拼，不许手改）。影响面：`isLocal` 丢失的本地条目会被当在线歌走 `addSongToQueue`，拿 `local_<name>_<size>_<lastModified>` 去查在线 URL（宿主的 hash 生成见 `@521283`）。验收：给一条只有 `hash:'local_x_1_2'`、没有 `isLocal` 的条目，`describeSong` 必须返回 `source:'local'`。

其余 8 行**不需要子票**：§2.1/§2.2 已由 #27 落地；§2.3/§2.8 本来就是宿主路径；§2.4/§2.5/§2.7/§2.9 判定保留自建（理由见 §4），改动只会让插件多复制一份宿主规则、或者丢掉宿主没有的观察证据。

## 4. 「保留自建」的理由

四条各自一句话说清宿主为什么替不了：

- **§2.4 播放进度**：宿主把位置只写进 `localStorage['player_progress']`（`@532447`，`ne(()=>{…},200)` 节流；换歌由 `xt` 写 `'0'`，`@534559`），`PlayerControl.expose` 的 11 个键里没有 `currentTime`/`progress`/`audio`（`@553449`）——**不可观测**，我们只能读它自己写的那个键，读不到就回 `null`，绝不拿 0 冒充「在放」。
- **§2.5 多列表**：宿主只有单一 `MusicQueue`（`defineStore` 全库仅 3 个，其中队列在 `@367436`，持久化键 `MusicQueue`），没有「多列表」概念可借——宿主没有等价机制。
- **§2.7 hash 优先级**：宿主的 `HQFileHash||SQFileHash||FileHash`（`@790150`）只在「从原始列表对象入队」时才用；我们经手的 hash 全部来自宿主已选好的队列条目 `hash` 或右键载荷里的 `FileHash`，而宿主自己的菜单动作也只用 `FileHash`（`@581416`/`@581570`/`@581986`）——**已经等价**，自建即搬运，不是另立规则。
- **§2.9 播放失败判定**：宿主只用返回值 `{error:!0}` / `{error:!0,shouldPlayNext:!0}`（`@415519`）表达失败，且会自己 3 秒后切下一首；它没有「这次到底有没有出声」的信号。我们补的是**观察证据**（`capability-main.js:349-350` 落点、`:359` 账号代次、`isolated.js:208-232` 播放位置递增），不复制它的音质/风控判断——删除这层等于把「调用返回了」当成「放出来了」。

另有两行不是「保留自建」，但同样不改：**§2.3 播放入队**与**§2.8 托盘/窗口标题**本来就是宿主路径（`adapter.mjs:46` 只校验方法存在后直接调用；标题全树 0 命中），没有重复实现可拆。

## 5. 没能确认的

1. **偏移口径没有统一（重要）**。我全程用 `[System.IO.File]::ReadAllText()` 的**字符偏移**：宿主 bundle 853914 字节 / 809120 字符 / 61 行，无 CRLF。§2.1–2.5 骨架里的偏移与我实测相差数十字符且**差值不固定**（例：`privilegeSong` 骨架 `@417650`、我实测 `@417684`，差 34；`Nb` 定义骨架 `@335618`、我实测 `@335595`，差 23）。方向一致但幅度不一，疑似「去掉换行后计数」的差异。本票**没有**重算骨架那 5 行，只保证 §2.6–2.9 是我自己用同一口径实测的；跨节比较偏移时请以本节说明为准。
2. **`ne(()=>{…},200)` 是否节流没有读到定义体**。只能确认它在 `updateCurrentTime` 回调之外、第二参是 200（`@530650` 一带），回调体内 `localStorage.setItem('player_progress',F.currentTime)`（`@532447`）。「200 ms 节流写」是据此与实测能读到值推出来的，**不是**从 `ne` 源码确认的。
3. **`/privilege/lite` 的调用点数**：§2.1 骨架写「唯一调用点 `@547402`」，我实测到的是 `@414447`（`addSongToQueue` 内）、`@417684`（`privilegeSong` 定义）、`@593657`（每日推荐组件）三处；`@547402` 这一处我没有独立确认上下文，所以「唯一调用点」这个说法本票**未核实**。
4. **`OriSongName` 的拼接顺序**：从 `addToNext(e.FileHash,t[1],e.cover,t[0],e.timeLength)`（`@581986`）与 `addToNext:(e,a,o,s,c)` 的形参序 hash/name/img/author/timeLength（`@525464`）推出 `t[0]`→歌手、`t[1]`→歌名，但各页生成 `OriSongName` 的 map 没有逐处核对。这条没有写进审计表（§2.2 仍按「条目 `author`」记录），故列在此。
5. **宿主来源分类没有穷举**：§2.6 的结论基于 `QueueList` 判定函数（`@385797`）、5 处 `startsWith(``local_``)`、三处入队构造与 `isCloud:!0`/`isLocal:!0` 的写点。bundle 里 `isCloud`/`isLocal` 还有别的读点未逐个看过，所以「只靠这两个标记 + 前缀」是**就所见代码而言**。
6. **`isLocal` 丢失这种形态是否真的会发生**：本票纯静态读码，没有在真实客户端制造或观察到该状态；§2.6 判「改用宿主」的依据是宿主自己在该判定上写了前缀兜底（说明作者认为标记不可靠），而不是我们观测到了丢失。子票验收用例是构造出来的。
7. **运行时全部未验证**：本票没有启动客户端、没有连 CDP、没有跑任何宿主调用；所有「宿主会怎么写/怎么切」都是 bundle 静态阅读，与 `docs/validation/` 下已有的运行证据是两回事。

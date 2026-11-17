# 票 #26｜7r 封面来源调查（源码侧结论）

- 分支：`implement/ticket-26`，基线 `9f6449b`（本轮**未改动**工作树任何既有文件，只新增本文件）
- 调查对象：宿主 1.7.2 打包产物 `E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar`（44 284 535 B，**只读**）
- 解包与检索留痕：`C:\Users\USER\.codex\scratch\moekoe-26-asar\`（`asar-tool.ps1` / `find.ps1` / `slice.ps1` + `extracted\`）
- 主 bundle：`dist/assets/index-8oha73DT.js`（853 914 B / 809 120 字符），下文**所有偏移均为该文件内的字符偏移**
- 本轮**不碰**真实客户端（CDP、`localStorage`、`$pinia._s` 实测由另一路调查负责），本文只出源码结论

> 说明：票面写的 `E:\酷狗音乐概念版\resources\app.asar` 路径不存在；实际路径是 `E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar`（宿主进程 `MoeKoe Music.exe` 的 `Path` 指向 `E:\酷狗音乐概念版\MoeKoe Music\`）。

---

## 0. 一句话结论

**宿主从不「另发详情请求」拿封面，也从不做 `hash → 封面` 的查表补全**：封面是在**点播入口处**由调用方（歌单/搜索/排行等列表项）把 `img` 字符串**原样传进** `addSongToQueue(hash, name, img, author, …)`，然后写进 `currentSong.img` 和队列条目 `img`。因此——

- 宿主自己点播时封面**有**，来源是**歌单/列表对象自带**（`trans_param.union_cover` / `sizable_cover` / `Image` 等字段，`{size}` 替换成 480）；
- 插件现在 `addSongToQueue(hash, name, undefined, author)` 把 `img` 传成 `undefined`，播放条就只能落占位图标（`<i class="fas fa-music">`）；
- 只读约束下**有**可行路径，且不止一条，见第 6 节。

---

## A. 播放条怎么渲染封面？【源码】

播放器状态工厂 `ok()`（`@525241`）里 `currentSong` 的初值就是带空串的：

```js
function ok(e,t,n=null){let r=B({name:``,author:``,img:``,url:``,hash:``,playHash:``,resolvedQuality:``,qualityLabel:``,qualityOptions:[]}),i=B([]),a=B(null),o=Bw(e,t,r,a),…
```

`PlayerControl` 在 `@534315` 解构它：

```js
ut=ok(a,s,n),{currentSong:z,NextSong:dt,addSongToQueue:ft,addCloudMusicToQueue:pt,addLocalMusicToQueue:mt,addLocalPlaylistToQueue:ht,addToNext:gt,getPlaylistAllSon…}=ut
```

### A.1 底部播放条（album-art，`@556857`，即 529131+27726）

```js
K(`div`,uk,[K(`div`,{class:`album-art`,onClick:t[4]||=e=>V(Ae)(V(z).hash,u.value)},
[V(z).img?(W(),G(`img`,{key:0,src:V(z).img,alt:`Album Art`},null,8,dk)):(W(),G(`i`,fk)), …])
```

- 绑定表达式：`src: V(z).img`（`z` = `currentSong`）
- 无值时回落：`G(`i`,fk)`，其中 `fk={key:1,class:`fas fa-music`}`（定义在 `@527937`）——**是一枚字体图标，不是图片**
- `dk=[`src`]`（`@527926`）是该 `img` 的 patchFlag

### A.2 播放页/全屏歌词（vinyl 分支 `@562136`，square 分支 `@562330`）

```js
K(`img`,{src:V(z)?.img||`./assets/images/!.png`,alt:`Album Art`,class:`vinyl-cover`},null,8,Bk)
```

`cover-fade` 过渡里 `vinyl` / `square` 两个分支各写了一次同一表达式（`src:V(z)?.img||`./assets/images/!.png``）。→ 播放页回落到占位图片 `./assets/images/!.png`（注意：**与队列入口的 `./assets/images/ico.png` 不是同一张**）。

### A.3 歌词背景（`@529631`，即 setup 开头 500 字符内）

```js
b=X(()=>z.value?.img||`https://random.MoeJue.cn/randbg`)
```

→ 背景图回落是**网络随机图** `https://random.MoeJue.cn/randbg`（不是本地占位）。另有 `/images?hash=` 的「歌词背景封面」轮播，见 D.2，那是另一套数据。

### A.4 恢复历史当前曲时对 `img` 的处理（`@550273`）

```js
let t=localStorage.getItem(`current_song`);if(t)try{let e=JSON.parse(t);
Yt(e)&&(e.isLocal=!0,e.url=``,Jt(e.img)&&(e.img=`./assets/images/ico.png`)),z.value=e,
Yt(e)&&bt(e).then(t=>{if(!t||z.value.hash!==e.hash)return;z.value.img=t; …})
```

- 只有**本地曲**（`Yt`）才会在恢复时补封面（从本地文件读图 `bt`），且 `Jt(img)`（判空）时替换成本地占位图；
- **在线曲恢复时不会补 `img`**——`current_song` 里存什么就是什么。

**A 结论【源码】**：播放条 / 播放页 / 歌词背景三处都只认 `currentSong.img` 一个字段，无任何「按 hash 反查封面」的兜底。

---

## B. 谁往 `MusicQueue.queue` 里塞条目？各自有没有 `img`？【源码】

### B.0 store 本身（`@367436`）

```js
hS=sl(`MusicQueue`,{state:()=>({queue:[]}),actions:{addSong(e){this.queue.push(e)},setQueue(e){this.queue=e},
getQueue(){return this.queue},removeSong(e){this.queue.splice(e,1)},clearQueue(){this.queue=[]}},
persist:{enabled:!0,strategies:[{key:`MusicQueue`,storage:localStorage,paths:[`queue`]}]}})
```

- `addSong` = 裸 `push`，`setQueue` = 整体覆盖，`clearQueue` = 清空。**store 不做任何字段补全**。
- `persist` 用 `pinia-plugin-persistedstate` 把 `queue` 原样存进 `localStorage['MusicQueue']`——**队列里 `img` 是什么，重启后还是什么**。

### B.1 逐条生产者（每条都核对过 `img`）

| # | 偏移 | 代码 | 条目 `img` |
| --- | --- | --- | --- |
| 1 | `@413950` | `addSongToQueue:async(a,o,s,c,l=!0,u=``,d=[])=>{…n.value.img=s,…}` | **= 第 3 个实参 `s`（原样）** |
| 2 | `@416365` | 同一函数末尾：`let x={id:t.queue.length+1,hash:a,playHash:…,name:o,img:s,author:c,timeLength:_.timeLength,url:_.url[0],…}`；`t.queue.findIndex(e=>e.hash===a)===-1` 时 `t.addSong(x)` 或 `t.queue.splice(e+1,0,x)` | **= 实参 `s`（原样）** |
| 3 | `@418636` | `addCloudMusicToQueue(i,a,o,s,c,…)`：`n.value.img=c`；`let f={id:…,hash:i,name:a,author:o,img:c,timeLength:s\|\|0,url:d.data.url,isCloud:!0}` | **= 第 5 个实参 `c`** |
| 4 | `@417503` | `addPlaylistToQueue`：`e.push({id:…,hash:t.hash,name:t.name,img:t.cover?.replace(`{size}`,480)\|\|`./assets/images/ico.png`,author:t.author,timeLength:t.timelen})` | **`cover` 换 480，否则 `ico.png`** |
| 5 | `@523910` | `addLocalMusicToQueue`：`n.value.img=u`；`let f={id:…,img:n.value.img,author:…,timeLength:i.timelen\|\|i.duration*1e3\|\|i.timeLength\|\|0,url:d,isLocal:!0,file:c,handle:i.handle}` | **= 本地曲封面 `u`（`ik()` 读文件内嵌图）** |
| 6 | `@524882` | `addLocalPlaylistToQueue`：`img:JO(t)`，`id:…` 后 `a.push(o)`，最后 `t.queue=…map((e,t)=>({...e,id:t+1}))` | **= `JO(t)`** |
| 7 | `@525283` | `addToNext`（`ok()` 内）：`t.queue.splice(…,0,{id:…,hash:e,name:a,img:o,author:s,timeLength:c})` | **= 实参 `o`** |

除此之外**没有**任何 `queue.push` / `this.queue=` / `.queue=` 的写入点（全库扫描：`queue.push(` 0 处、`.queue=` 0 处；`addSong(` 4 处全部落在上面 1/2/5/6 内）。

### B.2 调用方给的是什么 `img`（决定成败的地方）

| 调用点 | 代码 | 传入 `img` |
| --- | --- | --- |
| `@709858` Library 歌单/专辑曲目点击 | `onClick:n=>D.value?qe(t,n):Pe(e.hash,e.name,e.cover,e.author)` | `xe/Se/Ce()` 映射出的 `e.cover`，来自 `trans_param.union_cover.replace(`{size}`,480)` / `sizable_cover` / `e.cover` |
| `@699133` | `Pe=(e,t,n,r)=>{P.playerControl.addSongToQueue(e,t,n,r)}` | 上一行 |
| `@722647` 搜索页 | `v=e=>{_(e?.HQFileHash\|\|e?.SQFileHash\|\|e?.FileHash,e?.OriSongName,e?.Image?.replace(`{size}`,480)\|\|`./assets/images/ico.png`,e?.SingerName)}` | 搜索结果 `Image` → 480，**兜底 `ico.png`** |
| `@599865` 发现页 | `_(e?.HQFileHash\|\|…,e?.OriSongName,e?.Image?.replace(`{size}`,480)\|\|`./assets/images/ico.png`,e?.SingerName)` | 同上 |
| `@608972` 排行榜 | `addSongToQueue(r.deprecated.hash,r.songname,t.$getCover(r.trans_param.union_cover,480),r.author_name)` | `$getCover(union_cover,480)` |
| `@790314` 听歌识曲 | `Fe=e=>({hash:Pe(e),name:e?.SongName,img:e?.Image,author:e?.SingerName})` | `e?.Image`（**不替换 `{size}`，也不兜底**） |
| `@619552` 签到/FM 等 | `addPlaylistToQueue(f.value.map(e=>({…,cover:e.image?.replace(`{size}`,480),…})))` | 批量 `addPlaylistToQueue` |

**B 结论【源码】**：宿主的**每一条**队列写入路径都把 `img` 从调用方透传下去，**没有任何一条会主动产出 `img:""`**。

### B.3 那 491 条 `img:""` 是哪来的？（关键）【真·本地文档】

不是宿主产的，是**我们自己上一轮验证时用 `setQueue` 重建出来的**。`docs/validation/ticket-7g-real-client-round.md`（第 423 行，E.1 节）：

> 按基线 `queue-before-b.txt`（491 行 / 31842 B / sha `A4F360…AAE21`）用 Pinia `MusicQueue.setQueue` 重建，条目 `{id, hash, name, author, img:'', timeLength:0}`，`id` 按 1..491 重排

同文件 E.3 第 2 项（如实登记）又写明：

> **队列条目的 `img` 与 `timeLength`**：基线 dump 只记 `id/hash/name/author` 四列，没有封面和时长，所以重建后这 491 条的 `img` 为空串、`timeLength` 为 0。……用户下次点播后宿主会重新补全。

⇒ 票面事实「491 首全部 `img` 为空」是**验证副作用的快照**，不是「宿主队列条目不带封面」的设计证据。`ticket-7k-real-client-round.md:70/642` 记的是这份被重建后的队列，因此不能用来推「宿主设计如此」。

⚠️ 但要注意一个**同向的真问题**：即便宿主自己产的条目有 `img`，插件走的仍是 `addSongToQueue(hash, name, undefined, author)`，`img` 传 `undefined` —— 这条路**在宿主逻辑里等价于「没有封面」**（播放条 `<i class="fas fa-music">`、播放页 `!.png`）。所以「插件点播没封面」这半仍然是真缺陷，只是病因在**插件取值**，不在宿主。

---

## C. 有没有「hash → 歌曲对象」的现成只读缓存？【源码】

### C.1 `$pinia._s` 的键只有三个

全库只有 3 次 `defineStore` 调用（别名 `sl`，其实现位于 `@89764`；`createPinia` 字面量 0 次）：

| 偏移 | store 名 | state | 是否存歌曲对象 |
| --- | --- | --- | --- |
| `@176892` | `MoeData` | `{UserInfo:null,Config:null,Device:null}`，persist `paths:['UserInfo','Config','Device']` | **否**（账号、配置、设备） |
| `@367436` | `MusicQueue` | `{queue:[]}`，persist `paths:['queue']` | 是，但只有**队列**这 491 条，且是 `{id,hash,name,author,img,timeLength}`（无 `cover`、无 `originalData`） |
| `@367754` | `listen-time` | `{listenTime}`（setup 式 store） | **否** |

```js
hS=sl(`MusicQueue`,{state:()=>({queue:[]}),…})            // @367436
_S=sl(`listen-time`,()=>{let e=B(0),t=X(()=>e.value),…})   // @367754
Hh=sl(`MoeData`,{state:()=>({UserInfo:null,Config:null,Device:null}),…}) // @176892
```

### C.2 带 `cover` 的曲目对象都在**组件局部 ref**，不在 store

例：Library（`@694300` 起）把 `/playlist/track/all` 的原始响应映射成局部数组：

```js
xe=e=>e.filter(e=>!!e.hash).map(e=>({trackKey:…,hash:e.hash||``,…,cover:e.trans_param.union_cover?.replace(`{size}`,480)||``,timelen:e.timelength||0,…,originalData:e}))
Se=e=>…map(e=>{…,cover:e.trans_param?.union_cover?.replace(`{size}`,480)||``,…})
Ce=e=>…map(e=>({…,cover:e.cover?.replace(`{size}`,480)||``,…}))
```

这些 `l.value` / `u.value` / `r.value` 就在 `Library` 组件的 `setup` 里，**不写 pinia**，组件卸载即丢。

⇒ **C 结论【源码】**：宿主**没有**「hash → 歌曲对象」的常驻只读缓存。`MoeData` 是账号/配置；`MusicQueue` 只有 `img`（且可能是空的）；带 `cover` 的完整歌单对象只存在于「当前正在看的歌单页」组件局部（且只有正在浏览的那个歌单/专辑/歌手）。

---

## D. 宿主有没有「按 hash 取歌」的请求？页面世界能不能调？【源码】

### D.1 渲染层请求封装（`@357836`）

```js
var Bx=async(e,t)=>{let n=await kugouapi.request(e,Rx(t)),r=n.body||{data:void 0,error_code:0,error_msg:`body is undefined`,status:0},
i=await Lx(n,e=>Bx({...e}),(e,t)=>Bx(e,{params:t,__skipRisk:!0}));return i.handled?i.data:r},
Vx=()=>`kugouapi`in window,Hx=async(e,t={},n={},r=null,i=null)=>{try{let i=Vx()?await Bx(e,{params:t,...n}):await zx.get(e,{params:…})
```

- 判定：`Vx()=\`kugouapi\`in window`；在 Electron 宿主里恒为真 → 走 `window.kugouapi.request(path, {params})`，**否则**退回 axios（浏览器 API 服务模式）。
- 返回：`n.body`，即业务体（`{status,data,error_code,…}`）。

### D.2 `electron/preload.cjs` 无条件把 `kugouapi` 暴露到页面世界

`electron/preload.cjs:50-59`：

```js
const moekoeAPI = { …, kugouapi: {
    generateNewDevice: () => ipcRenderer.invoke('kugouapi:generate-new-device'),
    getDevice: () => ipcRenderer.invoke('kugouapi:get-device'),
    request: (path, payload) => ipcRenderer.invoke('kugouapi:request', path, payload)
} }
Object.entries(moekoeAPI).forEach(([apiKey, api]) => { contextBridge.exposeInMainWorld(apiKey, api); });
```

主进程 `electron/services/kugouApiService.js:7`：

```js
ipcMain.handle('kugouapi:request', async (_, path, payload) => createRequest(path, payload));
```

`electron/util/kugouapi/createRequest.js:6,28-46,66-73`：

```js
const coventPath = (p) => p.split('?')[0].slice(1).replace(/\//g, '_');   // '/images?hash=x' → 'images'
const module = api[coventPath(path)];
if(!module) return { status: 404, body: { data:null, status:0, error_code:0, error_msg:'Not Found' }, cookie: [], headers: {} }
const params = { ...getParamsFromSearch(path), ...payload?.params, cookie: { ...device, KUGOU_API_DEV:…, … , ...parseCookieStr(payload?.cookie), … } }
const result = await module(params);   // 返回 { status, body, cookie, headers }
```

- **页面世界可见性**：`contextBridge.exposeInMainWorld('kugouapi', …)` ⇒ 页面 MAIN world 的 `window.kugouapi` 存在（插件 MAIN 世界脚本与页面同世界，本仓 `capability-main.js` 已在 MAIN 世界访问 `__vue_app__`，同一世界可直接用）。
- **权限**：`ValidMoekoePermissions = ['moekoe:nativeHost','nativeHost','moekoe:apiMode','apiMode']`（`electron/extensions/utils.js:6`），`kugouapi:request` **不在** `getSenderExtensionId` 的拦截分支里（只有 `kugouapi:generate-new-device` 有来源校验）⇒ **调用 `kugouapi.request` 不需要新增任何 moekoe 权限**。
- **查询串也能用**：`getParamsFromSearch(path)` 把 `path` 里的 query 并入参数，所以 `/images?hash=xxx` 与 `/images` + `{params:{hash}}` 等价。
- **路径白名单**：路径按 `coventPath` 映射到 `kugoumusicapi` 的模块名（`node_modules/kugoumusicapi/module/*.js`），**存在则能调，不存在返回 404 `Not Found`**。

### D.3 与「封面」相关的模块（`node_modules/kugoumusicapi/module/`）

| 模块文件 | 对应 path | 入参 | 出参里的封面字段 | 宿主是否使用 |
| --- | --- | --- | --- | --- |
| `images.js` | `/images` | `hash`（可逗号多值）、`album_id`、`album_audio_id`、`count` | `GET https://expendablekmr.kugou.com/container/v2/image?data=[{album_id,hash,album_audio_id}]&album_image_type=-3&author_image_type=3,4,5&count=5&isCdn=1` | **是**，仅歌词背景封面（`@535637`） |
| `song_url.js` | `/song/url` | `hash`、`quality`、`ppage_id` | 无（只 URL/时长/响度） | 是（`@414767`、`@415180`） |
| `privilege_lite.js` | `/privilege/lite` | `hash`（放 query string 或 `payload.params`，**顶层不行**，见 F.2 坑 1） | `data[0].info.image`（`{size}` 模板）、`singername`、`albumname`、`album_audio_id`；另有 `relate_goods[].hash/quality` | **是**，两处用法不同：URL 参数启动播放时取 `info.image` 当封面（`@547317`）；音质候选与 `album_audio_id` 取自同一响应（`@414442`，**登录态才请求**，未登录走 `/song/url` + `free_part:1`，`@415160`） |
| `playlist_track_all.js` | `/playlist/track/all` | `id`、`page`、`pagesize` | `trans_param.union_cover`（**需歌单 id**） | 是（`@416961`、`@696864`） |
| `audio.js` | `/audio` | `hash`（POST `/v1/audio/audio`，`data:[{hash,audio_id:0}]`） | 未使用/未验证 | **否**（宿主一次都没调；`/audio` 只命中 `/rank/audio`、`/artist/audios`、`/audio/match`） |
| — | `/song/detail` | — | — | **模块不存在**（全库 `/song/detail`、`songDetail` 命中 0），调用会 404 |

⇒ **D 结论【源码 + 真机】**：宿主**没有**「点播时另发一次歌曲详情请求」这回事；能把 `hash` 直接换成封面的现成模块是 **`/privilege/lite`**（`privilege_lite.js`，入参只要 `hash`，出参 `data[0].info.image` 带 `{size}` 模板，真机等距抽 6 条 6/6 命中——见 F 节）。**本文件早先写的 `/images` 是死路**：宿主只拿它做歌词背景（`@535637`），实测对任意 hash 返回空 `data`，不可用。`/song/detail` 在 1.7.2 里根本不存在。

---

## E. 副作用追认（那 491 条 `img:""` 是我们自己造成的）

本条不改变 A–D 的源码结论，但改变**票面前提**的定性，必须单独立账。

### E.1 事实链【真·本地文档】

1. 上一轮 7g 的 E.1 节（`docs/validation/ticket-7g-real-client-round.md:423`）原文：

   > 按基线 `queue-before-b.txt`（491 行 / 31842 B / sha `A4F3600F85F977767CD3B284698953F3FD93249911E208B8FE654CB4342AAE21`）用 Pinia `MusicQueue.setQueue` 重建，条目 `{id, hash, name, author, img:'', timeLength:0}`，`id` 按 1..491 重排

2. 同一文件 E.3 第 2 项自述：

   > **队列条目的 `img` 与 `timeLength`**：基线 dump 只记 `id/hash/name/author` 四列，没有封面和时长，所以重建后这 491 条的 `img` 为空串、`timeLength` 为 0。

3. `MusicQueue` 是 `persist` 的（`@367436`，`strategies:[{key:`MusicQueue`,storage:localStorage,paths:[`queue`]}]`），`setQueue(e){this.queue=e}` 整体覆盖后会**立即写回 `localStorage['MusicQueue']`**。

### E.2 推论

⇒ 那次「按四列重建」把**宿主原本带 `img` 的队列条目覆盖掉了**：宿主自己点播时写进条目的封面 URL（B.2 全部调用点都取值，`{size}` 换 480）在 7g 的 E.1/E.2 还原里被丢弃，且丢弃结果被持久化，重启也不会自己回来。

### E.3 由此必须改的三件事

1. **真机现在 491 条 `img` 全空是我们造成的**，不能作为「宿主队列条目不带封面」的证据。票面（issue #26 「背景事实」）与 `docs/validation/ticket-7k-real-client-round.md:70`、`:642` 的表述都建立在被污染的快照上，**需在下一次修订时改口径**（本轮只在本文档指出，不改 7k 文档）。
2. 后续任何验证：**禁止再用 `setQueue` 重建用户队列**。要模拟队列变化只能用「不落盘」的方式（内存内改、只读遍历、注入假对象），或先做**可还原的字节级备份并验证还原**。
3. 判据要换成宿主自己的入口：要问「宿主自己点播有没有封面」，只能看**宿主自己**通过歌单页点播后 `currentSong.img` 的值与播放条像素，不能看被我们重建过的队列。

### E.4 定性

这是**验证过程污染用户数据**的流程缺陷（先备份后写入、只记四列就回填、回填后不复核封面），**不是产品缺陷**。产品侧的真缺陷仍然是 B.3 结尾那条：插件用 `addSongToQueue(hash, name, undefined, author)` 传 `undefined`，在宿主逻辑里等价于「没有封面」。

---

## F. 修正：`/privilege/lite` 的 `info.image`（本文件早先漏检）

本节推翻 D.3 关于 `/privilege/lite`「无封面」的判断、以及 D 结论里「`/images` 可用」的说法。A–E 的既有文字保持原样（错的那句在 D 里已带修正指向）。

### F.1 为什么漏了（检索方法的盲区，不是读得不够仔细）

我按「封面」这个词族检索：`cover`、`coverUrl`、`union_cover`、`sizable_cover`、`albumPhoto`、`img`。`/privilege/lite` 的返回里那个字段叫 **`info.image`**——`image` 不在词表里，所以命不中。更关键的是**过早收敛**：我在 `@414442` 看到宿主用 `Rw(e)` 只取 `relate_goods[].hash/quality` 与 `album_audio_id`，就判定「这条通道与封面无关」，没有再去展开完整出参结构。

**方法教训**：判断某个接口有没有某个字段，不能靠在已知调用点的用法上反推——调用点只消费它需要的那几个字段，没消费的字段依然可能在响应里。要按「接口」逐个列出全部出参键，或直接在真机上打一次看 `Object.keys`。

### F.2 实测数据【真】（父代理在真实客户端执行）

调用形式：`window.kugouapi.request('/privilege/lite?hash=' + hash, {})`。

- `FC2FBAE2…`（FileHash，即宿主队列里「你到底爱谁」那条）：`status 200` / `body.status 1` / `dataLen 1` / **166 ms**；`data[0].info.image = http://imge.kugou.com/stdmusic/{size}/20250125/20250125121812555268.jpg`，`{size}` 换 480 实测可加载且为 480×480；同一响应里还有 `singername 刘嘉亮`、`albumname 你到底爱谁 (台湾版)`、`album_audio_id 128020464`、`album_id "0"`。
- `53F8DEBD…`（HQFileHash）：**53 ms**，响应 `hash` **原样回显**（不归并到 FileHash），`info.image` 是同一张。
- **覆盖面**：491 条等距抽 6，**6/6 都有 `info.image`**，耗时 38–150 ms。
- **坑 1（形式）**：**参数必须放 query string 或 `payload.params`，顶层不行。** `createRequest.js:47-49` 合并参数时只取 `{ ...getParamsFromSearch(path), ...payload?.params, cookie }`，所以 `request('/privilege/lite', {hash})` 里的顶层 `hash` 会被静默丢弃（`module` 拿不到 hash → **502 / `error_code -1`，5 ms** 就返回）；写成 `request('/privilege/lite?hash=' + hash, {})` 或 `request('/privilege/lite', {params:{hash}})` 都能成功。
- **坑 2（判据）**：假 hash `AAAAAAAABBBBBBBBCCCCCCCCDDDDDDDD` 也返回 `200` / `body.status 1` / `dataLen 1`（3245 ms）⇒ **不能用 HTTP 状态或 `body.status` 判「查到了」**，只能看 `info.image` 是否非空（或看时延）。

### F.3 源码侧的宿主调用点（偏移 = `dist/assets/index-8oha73DT.js` 字符偏移，本轮复核）

- 定义 `@417650`：`privilegeSong:async e=>await Hx(\`/privilege/lite\`,{hash:e})`，挂在 `MusicQueue` store 的 actions 上（紧接 `addLocalPlaylistToQueue` 之后）。
- **唯一把 `info.image` 当封面用**的调用 `@547317`（「URL 参数启动播放」分支）：
  ```js
  ut.privilegeSong(t.hash).then(e=>{if(e.status==1){let t=e.data[0];ft(t.hash,t.albumname,Nb(t.info.image,480),t.singername)}})
  ```
  `Nb=(e,t)=>e?e.replace(\`{size}\`,t):\`./assets/images/ico.png\``（`@335595`）——**兜底图与 B 节其他入队路径是同一张**，说明这条路径在宿主眼里就是「第 3 个参数 = 封面」的普通入队，最终仍走 `addSongToQueue`。
- 音质路径 `@414442`（`g` 即 `isAuthenticated` 为真才进）：`let e=await Hx(\`/privilege/lite\`,{hash:a}); … y=Rw(e); let t=Number(e?.data?.[0]?.album_audio_id)`；`Lw`/`Rw`（`@413190`）只挑 `data` 与 `relate_goods` 的 `hash/level/quality`，**没有消费 `info.image`** ⇒ 这条路径不产生封面。
- 未登录分支 `@415160`：`else if(f.free_part=1,_=await Hx(\`/song/url\`,f),…)`。
- 另一处同名封装 `@593652`：`p=async e=>await Hx(\`/privilege/lite\`,{hash:e})`。

### F.4 对第 6 节候选的影响

- **候选 1 的通道应换成 `/privilege/lite`**：入参只有 `hash`（不必先有 `album_audio_id`，比 `/images` 少一层依赖），出参 `info.image` 直接是 CDN 模板 URL。代价项（必须联网 / 要改 schema 才能落 cover / 无需新增权限 / 完全不动宿主状态）**全部不变**。
- **候选 4 `/audio` 不必再试**。
- 第 7 节第 1、2 项（`/images` 响应字段、是否需要登录 cookie）**已由上测回答**（`/images` 空 `data` ⇒ 死路；`/privilege/lite` 在已登录客户端 6/6 有图）。
- **仍未答的一项**：匿名（无登录 cookie）时 `/privilege/lite` 是否返回 `info.image` —— 上面的样本全部来自已登录客户端。这直接决定用户未登录时要不要回落到「借歌单页局部 `cover`（候选 2）」或直接显示占位。

### F.5 与 E 节的关系

本条修正**不影响** E 节关于 7g 污染用户队列的定性：那是「写操作 + 持久化覆盖」的流程问题，与「从哪个接口取封面」是两件事。E.3 第 1 条提到的 7k 文档 `:70`、`:642` 改口径——**已移交 7k 轮处理**，本文件不再跟踪。

---

## 5. 三个原始问题（Q1/Q2/Q3）的源码侧回答

| 票面问题 | 源码侧回答 |
| --- | --- |
| Q1 宿主自己点播有没有封面 | **有**。封面在点播入口由列表项 `img`/`cover` 传入（B.2 全部调用点都取值），播放条渲染 `currentSong.img`（A.1）。宿主的「歌单页能看到封面」与「播放条有封面」是**同一个字符串**。 |
| Q2 有没有 hash→歌曲对象缓存 | **没有**（C）。只有 `MoeData`/`MusicQueue`/`listen-time` 三个 store；带 `cover` 的完整曲目对象只在歌单页组件局部。 |
| Q3 宿主封面从哪来 | **从歌单/列表对象带过来**（`union_cover`/`sizable_cover`/`Image`，`{size}`→480），不是点播时另发请求，也不是独立缓存。 |

（Q1 的「真机截图 + `currentSong` 实测」由另一路调查补；本文不声称已做真机观测。）

---

## 6. 只读约束下「按 hash 拿封面」可行吗？【源码 + 推断】

约束回顾：只读宿主、不写宿主、不订阅、不包装（不改 `setQueue`/不包 `addSongToQueue`/不监听事件）。

**结论：可行。** 因为封面在宿主内部**不作为可读缓存常驻**（C），只读内存拿不到；但页面世界有**未加权限门槛**的 `/privilege/lite` 通道（D.2、F.3），能由 `hash` 直接换出封面 URL（`info.image`）。

> **本节已按 §F 修正**：候选 1 原写的 `/images` 实测是死路（返回空 `data`），通道改为 `/privilege/lite`；候选 4 不必再试；第 7 节第 1、2 项已由 §F.2 回答。候选 2/3 与「不建议的路径」结论不变。

### 候选 1（推荐）：`kugouapi.request('/images', {hash})`，结果落插件自己的记录/缓存

- 取法：MAIN 世界调 `await window.kugouapi.request('/images', {params:{hash, count:1}})` → `body.data[0]` 里的图片字段（宿主先用 `Et()`（`@535033`）从 `author[].imgs` / `album[].imgs` 收集，再由 `Tt()`（`@534794`）按 `sizable_portrait||sizable_cover||url||img||cover||portrait` 的顺序挑出 URL）。
- 代价：
  - **联网**：必须。断网 ⇒ 无封面，需回落占位；已取过的可落本地缓存，断网用缓存。
  - **schema**：**要改**（插件记录/队列镜像里要新增 `cover` 字段或独立 cover 缓存表），因为现有 `{id,hash,name,author,img,timeLength}` 里没有可写的封面位。
  - **权限**：**不需要新增** moekoe 权限、不需要 host_permissions（走宿主 IPC，不是 `fetch`）。但需要 MAIN 世界桥（本仓已有）。
  - **风险**：多一次外部请求（每次点播 1 次）；`/images` 的返回结构需要逐字段核对（本文只到源码层面，未实测响应）。
  - **只读性**：完全不动宿主状态（不写队列、不动 `currentSong`）。

### 候选 2：点播时先读「宿主正在浏览的歌单页」的组件局部数据

- 取法：从 `activeComponents`/组件树里找到当前 `Library`（或发现页/搜索页）实例，读它的 `u.value`/`l.value`（`map` 后的 `{hash,…,cover,…}`），按 hash 命中后把 `cover` 传给 `addSongToQueue`。
- 代价：
  - **联网**：不需要额外请求（复用宿主已拉的列表）。
  - **权限**：无新增。
  - **schema**：不必改（`img` 直接传对即可）；但只对**当前屏幕上那个歌单**有效，退出该页就丢。
  - **脆弱性**：依赖组件内部 ref 名（`u.value`/`l.value` 这类压缩名），跨版本极易失效；且 `setupState` 里的压缩键名不稳定 ⇒ **只适合做兜底，不适合做主干**。
  - **只读性**：纯读，不写宿主。

### 候选 3：`/playlist/track/all` 重拉歌单再按 hash 建表（批量预取）

- 取法：拿到歌单 id（`/user/playlist`）后 `kugouapi.request('/playlist/track/all', {params:{id, page, pagesize:300}})`,按 `hash → trans_param.union_cover` 建本地表。
- 代价：
  - **联网**：必须，且是 300/页的批量拉取（491 首 ≈ 2 页）。
  - **schema**：要改（需要一张 `hash → cover` 的持久缓存，否则每次启动重拉）。
  - **权限**：无新增。
  - **适用**：适合「导入歌单」这种一次性批量场景，不适合单曲点播的即时需求。
  - **风险**：歌单归属账号、隐私边界比单曲 `/images` 大。

### 候选 4（不推荐）：`/audio`（`kmr/v1/audio/audio`）按 hash 取详情

- `audio.js` 存在且入参就是 `{hash}`，但**宿主从未调用**，响应里有沒有封面**未验证**。
- 代价：联网 + 未知响应结构 + 未验证 ⇒ 只能作为候选 1 失效时的备选，需要先实测。

### 汇总对照

| 候选 | 是否联网 | 断网行为 | 改 schema | 新权限 | MAIN 世界依赖 | 稳定性 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 `/images` + 本地缓存 | 是（每曲 1 次） | 用缓存，否则占位 | 要 | 否 | 要（已有） | 高（公开模块 + 宿主自用） |
| 2 读歌单页组件局部 | 否（复用） | 天然有（列表已在本机） | 不必 | 否 | 要 | 低（压缩 ref 名） |
| 3 `/playlist/track/all` 预取 | 是（批量） | 用缓存 | 要 | 否 | 要 | 中（需歌单 id） |
| 4 `/audio` 详情 | 是 | 未知 | 要 | 否 | 要 | 未验证 |

### 不建议的路径（明确排除）

- **改宿主队列条目的 `img`**（`setQueue`/直接改 `queue` 元素）：违反「不写宿主」；且会污染 `localStorage['MusicQueue']` 持久化。
- **包装 `addSongToQueue` 补 `img`**：违反「不包装」；也是上一轮已放弃的做法。
- **等宿主自己补全**：`addSongToQueue` 内部**不会**按 hash 反查封面（A/B 已证），等待不会发生。【推断】`ticket-7g` E.3 里「用户下次点播后宿主会重新补全」这句，在**宿主自己的点播入口**上成立（那里是列表项带着 `img` 进来的），在**插件的 `undefined` 传参**上不成立。

---

## 7. 未能由源码回答的（需真机/实测）

1. `/images` 的真实响应字段（`data[].album[].imgs[]`？`author[].imgs[]`？`sizable_cover`？）——只有宿主 `Et()` 的提取顺序，没有实包样本。
2. `/images` 是否需要登录 cookie 才有图（`createRequest` 会带上设备 cookie；匿名是否返回图未验证）。
3. 宿主自己在歌单页点播时播放条的实际像素表现（Q1 真机截图）。
4. 1.7.2 之外版本是否仍是同一份 bundle（本文只覆盖当前安装的这一份）。

---

## 8. 本轮做过 / 没做

**做过**：只读解包 `app.asar`（`FileShare.ReadWrite` 读取，未写入 `E:\`）；提取并检索 `dist/assets/index-8oha73DT.js`、`electron/preload.cjs`、`electron/services/kugouApiService.js`、`electron/util/kugouapi/createRequest.js`、`electron/extensions/utils.js`、`node_modules/kugoumusicapi/module/{images,audio,playlist_track_all}.js`；读本地既有验证文档 `docs/validation/ticket-7g-real-client-round.md`、`docs/validation/ticket-7k-real-client-round.md`；新增本文件。

**没做**：没有连 CDP、没有操作真实客户端、没有播放任何歌曲、没有读写 `localStorage`、没有改宿主任何文件或配置、没有改动工作树既有文件、没有 commit/push、没有 `gh` 写操作、没有跑任何 `kugouapi.request` 实包实验。

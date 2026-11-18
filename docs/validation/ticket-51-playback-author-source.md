# #51（7y）播放条歌手来源：宿主侧逐字取证

状态：**只读源码取证**，未改任何产品代码，真机未验证。
取证对象：`E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar` 内的 `dist/assets/index-8oha73DT.js`。

## 1. 方法与可复现性

- 只读解包（不启动、不连接客户端）：自制 asar 头解析器读出该条目，
  落盘副本 853914 B，`sha256 = e38c70594e1c1e4ba2ba0609f85e33672b4152f49bee31f941ac89c24829c11e`。
- 该副本 `length`（字符数）**809120**。下文所有偏移都是**字符偏移**（`String#indexOf`），不是字节偏移；
  中文是多字节，两者不可混用。票面提到的 557922 在这个口径下差 1 个字符。
- 引文一律逐字复制，包含宿主自己的反引号字符串写法（bundle 里模板字符串用反引号，
  嵌套处被 esbuild 转义成 `\``）。为避免混淆，下文引文保持原样，不做「美化」。

## 2. 现象锚点：播放条的 `MoeJue`

字符偏移 **557923**（`MoeJue` 全文仅出现 2 次，另一次在 529653，是歌词背景域名
`https://random.MoeJue.cn/randbg`，与本票无关）：

```
K(`div`,{class:`artist`,onClick:t[7]||=yc(e=>Vn(V(z).author),[`stop`])},R(V(z)?.author||`MoeJue`),1)
```

即：播放条歌手 = `currentSong.author`，为空时落到 `MoeJue`。**宿主没有任何按 hash 反查歌手的兜底**，
所以「入队时 author 传什么，播放条就显示什么」。

## 3. ① 歌单页（PlaylistDetail）的右键上下文全文

`openContextMenu` 调用点，字符偏移 **700962**：

```
Ve=(e,t)=>{g.value&&g.value.openContextMenu(e,{OriSongName:t.OriSongName,FileHash:t.hash,fileid:t.originalData.fileid,userid:o.value?null:c.value.list_create_userid,timeLength:t.timelen,cover:t.cover,mvhash:t.mvhash},o.value?null:c.value.listid)}
```

**七个键，没有歌手。** 行模板（同一组件，字符偏移 709859 附近）：

```
onContextmenu:yc(t=>Ve(t,e),[`prevent`])
```

**同一个行对象 `e` 上的点播路径却带歌手**：

```
onClick:n=>D.value?qe(t,n):Pe(e.hash,e.name,e.cover,e.author)
...
Pe=(e,t,n,r)=>{P.playerControl.addSongToQueue(e,t,n,r)}
```

行对象的构造（字符偏移 694600 起的映射，逐字）：

```
hash:e.hash||``,remark:e.remark||``,OriSongName:e.audio_name+` - `+e.author_name,name:e.audio_name||``,author:e.author_name||``,album:e.album_name||``,cover:e.trans_param.union_cover?.replace(`{size}`,480)||``,timelen:e.timelength||0,isSQ:!!e.hash_flac,isHQ:!!e.hash_320,privilege:e.privilege||0,mvhash:e.mvhash||``,originalData:e
```

结论：**歌单页的歌手是有的（`author_name` → 行对象 `author`），但被右键载荷的字面量丢掉了。**

## 4. ② 搜索结果页的右键上下文全文

`openContextMenu` 调用点，字符偏移 **722350**：

```
m=(e,t)=>{u.value&&(t.cover=t.Image?.replace(`{size}`,480)||`./assets/images/ico.png`,t.timeLength=t.Duration,t.OriSongName=t.FileName,u.value.openContextMenu(e,t))}
```

与歌单页相反：**搜索结果把行对象原文递进去**，只就地补了三个键（`cover` / `timeLength` / `OriSongName`）。
搜索结果列表是 API 原样（`a.value=e.data.lists`，无字段裁剪），宿主自己的点播路径读 `SingerName`：

```
_(e?.HQFileHash||e?.SQFileHash||e?.FileHash,e?.OriSongName,e?.Image?.replace(`{size}`,480)||`./assets/images/ico.png`,e?.SingerName)
```

结论：**搜索结果页的上下文里有 `SingerName`**（原对象还带 `FileName` / `Image` / `Duration`）。

### 4.1 另外两页（票面要求「分别确认」，一并给出）

发现页 / 新歌速递，字符偏移 **600061**：同样是原文传递 + 补三键，点播读 `SingerName`：

```
v=(e,t)=>{c.value&&(t.cover=t.Image?.replace(`{size}`,480)||`./assets/images/ico.png`,t.timeLength=t.Duration,t.OriSongName=t.FileName||t.OriSongName||t.SongName,c.value.openContextMenu(e,t))}
y=e=>{_(e?.HQFileHash||e?.SQFileHash||e?.FileHash,e?.OriSongName,e?.Image?.replace(`{size}`,480)||`./assets/images/ico.png`,e?.SingerName)}
```

首页 / 每日推荐，字符偏移 **592844**：又是构造字面量，**四个键，无歌手**：

```
c=(e,t)=>{s.value&&s.value.openContextMenu(e,{OriSongName:t.filename,FileHash:t.hash,cover:t.sizable_cover?.replace(`{size}`,480)||`./assets/images/ico.png`,timeLength:t.time_length})}
```

而同一行的点播传的是 `e.author_name`（字符偏移 594313）：

```
onClick:n=>o(e.hash,e.ori_audio_name,t.$getCover(e.sizable_cover,480),e.author_name),onContextmenu:yc(t=>c(t,e),[`prevent`])
```

### 4.2 四个页面的对照（这是本票最关键的结论）

| 页面 | 右键载荷 | 载荷里有没有歌手 | 行对象里有没有歌手 |
| --- | --- | --- | --- |
| 搜索结果 Search | 原对象 + 补 3 键 | **有**（`SingerName`） | 有 |
| 发现页 Discover | 原对象 + 补 3 键 | **有**（`SingerName`） | 有 |
| 歌单页 PlaylistDetail | 7 键构造字面量 | **没有** | 有（`author` ← `author_name`） |
| 首页每日推荐 Home | 4 键构造字面量 | **没有** | 有（`author_name`） |

即：**「入列表时记住歌手」只在搜索/发现两页成立；歌单页与首页的右键载荷里根本没有歌手字段**，
要靠「入列表时抓上下文」覆盖全部来源是做不到的——除非改用别的通道（行对象不可达，见 §7）。

## 5. ③ 宿主队列条目全文

### 5.1 在线（`addSongToQueue`，字符偏移 413632）

签名：`addSongToQueue:async(a,o,s,c,l=!0,u=``,d=[])=>`，`a=hash, o=name, s=img, c=author, l=是否重置进度, u=音质, d=候选音质`。

入队条目（逐字）：

```
let x={id:t.queue.length+1,hash:a,playHash:v.hash||a,resolvedQuality:v.quality||``,qualityLabel:Iw(v.quality),qualityOptions:y.map(e=>({...e})),mixsongid:b,name:o,img:s,author:c,timeLength:_.timeLength,url:_.url[0],loudnessNormalization:{volume:_.volume||0,volumeGain:_.volume_gain||0,volumePeak:_.volume_peak||1}};
```

要点：
- `author` 就是第 4 参 `c`，**逐字写入，不校验、不回填**；传 `''` 就存 `''`。
- `timeLength` **不是参数**，来自 `/song/url` 应答的 `_.timeLength`。
- 同 hash 去重只按 `hash`：`if(t.queue.findIndex(e=>e.hash===a)===-1){…插入…}else n.value=x;`
  —— 同 hash 再入队**不会更新队列条目**，只把 `currentSong` 换成新条目。
- 入队前就先写了 currentSong：`n.value.author=c,n.value.name=o,n.value.img=s,n.value.hash=a,n.value.playHash=a`。
- 副带副作用：`window.electron.ipcRenderer.send(`set-tray-title`,o+` - `+c)`（托盘标题 `名字 - 歌手`）。

### 5.2 云盘（`addCloudMusicToQueue`，字符偏移 417740）

签名：`addCloudMusicToQueue:async(i,a,o,s,c,l=!0)=>`，`i=hash, a=name, o=author, s=timelen, c=img`。条目：

```
let f={id:t.queue.length+1,hash:i,name:a,author:o,img:c,timeLength:s||0,url:d.data.url,isCloud:!0};
```

### 5.3 本地（`addLocalMusicToQueue`，字符偏移 523213）

```
let f={id:i.id||t.queue.length+1,hash:n.value.hash,name:n.value.name,img:n.value.img,author:n.value.author,timeLength:i.timelen||i.duration*1e3||i.timeLength||0,url:d,isLocal:!0,file:c,handle:i.handle};
```

其中 `n.value.author=i.author||`未知艺术家`` —— 本地来源有兜底串；在线/云盘没有。

### 5.4 插队（`addToNext`，字符偏移 525465）

```
{id:t.queue.length+1,hash:e,name:a,img:o,author:s,timeLength:c}
```

### 5.5 队列页再次点播（字符偏移 386095）

```
e.isCloud?i(`addCloudMusicToQueue`,e.hash,e.name,e.author,e.timeLength,e.img):c(e)?i(`addLocalMusicToQueue`,{...e,isLocal:!0}):i(`addSongToQueue`,e.hash,e.name,e.img,e.author)
```

即队列条目自己带着 `author` 与 `img` 回灌，条目被补齐过一次之后就能自洽。

> 说明：本节是**源码层**的条目形状（入队构造处逐字）。宿主队列的运行时 dump 需要真机，
> 客户端当前被另一条工作线独占，本次没有取；上表字段与 #7d 的既有真机 dump
> （`{id,hash,name,img,author,timeLength}`）一致。

## 6. ④ 同一首歌的两种 hash 与 author 一致性

- 搜索结果/发现页的点播路径**从不读 `hash`**，只读三档：`HQFileHash||SQFileHash||FileHash`
  （字符偏移 722648、600061 附近）——这反过来说明那两个页面的行对象即便有 `hash`，也不是宿主认的那一个。
- 歌单页与首页的行对象只有一个 `hash`（歌单页映射 `hash:e.hash||``，首页 `e.hash`），点播与右键都用它。
- 队列去重只比 `hash`（`t.queue.findIndex(e=>e.hash===a)`）。

**结论**：同一首歌在「搜索/发现页点播」与「我们按上下文记下的 hash」之间**可能出现不同 hash**
（宿主取 HQ，我们只拿得到 `FileHash`，见 §7 的裁剪），此时它会被当成两首歌同时留在队列里。
是否真的发生取决于搜索结果原对象有没有 `hash` 键——**这一条只能真机 dump，源码无法判定**。
author 一致性：同一行对象上只有一份歌名字段，同一来源内不存在两种写法；跨来源（搜索 vs 歌单）
歌手串是否逐字相同**也需要真机 dump**。

## 7. 我们这侧的裁剪：上下文没有完整带到会话层

**答：没有。两处裁剪，会话层只拿得到 `{hash, name}`。**

1. 桥（MAIN）`prototypes/version-adapter/mv3-writable/capability-bridge.txt:338-352`
   （`installMenuCapture` 的包装函数）：

   ```
   captureKeys = song && typeof song === 'object' ? Object.keys(song).slice(0, 24).join(',') : typeof song;
   const hash = song && (song.hash || song.FileHash);
   const name = song && (song.OriSongName || song.name);
   …
   lastContext = { hash, name: typeof name === 'string' ? name.slice(0, LIMITS.name) : '' };
   ```

   只留 `hash` 与 `name`；`SingerName` / `author` / `cover` / `Duration` 全部丢弃（`captureKeys` 只记了字段名）。
   `action === 'context'` 的应答（`:201-210`）也只回这几个字段。

2. 隔离层 `prototypes/version-adapter/mv3-writable/isolated.js:856-857`：

   ```
   onPick: (index, bound) => command(() => ui.addTo(index, { hash: bound.hash, name: bound.name }, bound.lease, undefined), …)
   onDecide: (index, choice, bound) => command(() => ui.addTo(index, { hash: bound.hash, name: bound.name }, bound.lease, choice), …)
   ```

   即便桥多带了字段，这里也只把 `hash` 与 `name` 交给 `isolated-lists.mjs` 的 `addTo(index, song, lease, choice)`。

另外 `isolated.js:172` 的形状校验也按 `hash` / `name` 两个字符串判：

```
if (action === 'context') return result.context === null || (result.context && typeof result.context.hash === 'string' && typeof result.context.name === 'string');
```

所以要按票面方向（入列表时记住歌手）做，**必须同时改这两处**：桥的捕获字段 + 会话层的 `addTo` 载荷，
`list-store.mjs` 的条目 schema 才谈得上加 `author`。

## 8. 未验证项（真机）

1. 宿主队列条目的运行时全文（源码形状见 §5，运行时 dump 未取）。
2. 搜索结果原对象是否带 `hash` 键（决定 §6 的双 hash 是否真会发生）。
3. 跨来源歌手串是否逐字相同（搜索 `SingerName` vs 歌单 `author_name`）。
4. `MoeJue` 之外，播放页（非播放条）是否有独立的歌手兜底——本次只核到播放条模板一处。

以上四项都需要在**正在运行的客户端**上只读观察，客户端当前被另一条工作线独占，未执行。

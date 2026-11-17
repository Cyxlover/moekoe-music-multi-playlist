# #28（7t）宿主优先审计

> 目的：回答「插件里还有哪些地方在重复实现宿主已有的机制」。
> 规则：每一行必须写清「宿主自己怎么做（函数名 + 偏移或 ASAR 文件:行）/ 我们现在怎么做（文件:行）/ 判定 + 理由」。
> **没有偏移或行号的条目，视为没做。**

## 1. 结论

（待填）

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

- **宿主自己怎么做**：（待填）
- **我们现在怎么做**：（待填）
- **判定**：（待填）

### 2.7 hash 优先级

- **宿主自己怎么做**：宿主搜索页点歌时取 `e?.HQFileHash || e?.SQFileHash || e?.FileHash`（`@600167`）。
- **我们现在怎么做**：（待填）
- **判定**：（待填）

### 2.8 托盘标题 / 窗口标题

- **宿主自己怎么做**：（待填）
- **我们现在怎么做**：（待填）
- **判定**：（待填）

### 2.9 播放失败判定

- **宿主自己怎么做**：（待填）
- **我们现在怎么做**：（待填）
- **判定**：（待填）

## 3. 需要另开子票的条目

（待填）

## 4. 「保留自建」的理由

（待填）

## 5. 没能确认的

（待填）

# #11（7d）真实三来源开播与系统控制入口验收

本文记录 GitHub Issue #11 的真机验收过程与证据。分级标记：

- **【真】** —— 在用户真实客户端、真实账号、真实音频上观察到的事实（截图 / CDP 读数 / 宿主日志原文）。
- **【真+构造前置】** —— 音频、来源、hash 全部真实，唯一非产品路径的动作是「条目怎么进入列表」；每条都注明构造点与生产可达性。
- **【隔离】** —— 来自仓库内隔离夹具（复制运行时 / 786×538 视图），不是真机。
- **【源码】** —— 来自 `app.asar` 或插件源码阅读的推断，未在真机观测。

票据要求「不得以返回值/日志代替实际播放证据」。本文中凡判定「真实开播」的结论，都同时给出**当前曲身份**（hash + 来源）与**音频确实在走**的独立观测（媒体元素 `currentTime` 递增 / Chromium `Media` 域的 `kPlay`、`kPipelineStateChange:kPlaying`）。

---

## 1. 环境与前置

### 1.1 票据与工作树

| 项 | 值 |
| --- | --- |
| 票据 | #11 「7d 真实三来源开播与系统控制入口验收」（父票 #7，依赖 #13） |
| 工作树 | `C:\Users\USER\.codex\worktrees\moekoe-ticket-11\MoeKoe Music plugin` |
| 分支 | `implement/ticket-11` |
| 基线 | `d9b5f81`（`git merge integration/multi-playlist` → `Already up to date.`） |
| 测试 | 本票不写产品代码，TDD 不适用 |

### 1.2 真实客户端

| 项 | 值 |
| --- | --- |
| 可执行文件 | `E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe` |
| FileVersion / ProductVersion | 1.7.2 / 1.7.2.0 |
| 字节数 | 235526656 |
| SHA-256 | `052A101B66C2BA9345C02D46EEC08CA1A0491FB9ABE8E665AB89BDCA7611C05C` |
| `resources\app.asar` | 44284535 B，SHA-256 `F7AA9DF0E31B7174BBAAA43C4A0935607073ABCE5E8C373B9273BA7F3DEAAB59` |
| 运行时 | Chrome/148.0.7778.280，Electron/42.11.18，UA 含 `moekoemusic/1.7.2` |
| 主窗口 | `file:///E:/…/resources/app.asar/dist/index.html#/`，标题「MoeKoe 萌音」 |
| 视口 | 1536×912 CSS px，`devicePixelRatio` 1.25 |
| 用户数据目录 | `C:\Users\USER\AppData\Roaming\moekoemusic` |
| 宿主日志 | `C:\Users\USER\AppData\Roaming\moekoemusic\logs\main.log` |

### 1.3 账号与队列基线

| 项 | 值 |
| --- | --- |
| 账号 | `[REDACTED_ACCOUNT_ID]`（昵称「[REDACTED_NICKNAME]」） |
| 宿主队列 | **491 首 / 491 个唯一 hash** |
| 队首 / 队尾 | `CF652DD52EF0AC8B4449CB39FF04A7DD 伤心太平洋` / `27B4DE1C10B514711F4913ED2E5F85DB 彩虹天堂` |
| 队列快照 | `C:\Users\USER\.codex\scratch\moekoe-7d-backup\queue-before.txt`（491 行，31842 B，SHA-256 `A4F3600F85F977767CD3B284698953F3FD93249911E208B8FE654CB4342AAE21`） |
| 主题 | `localStorage.settings.themeColor = "pink"` |
| 播放模式 | `player_playback_mode = "0"` |

### 1.4 插件安装状态

包 `C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`：47051 B，SHA-256 `3AFDC3CB4538C6C565549B4460A9AEF26DA874CA075624EFEFCB639F2F94480A`，6 个条目（含 `panel.css`）。

安装到 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\` 后按 CRLF→LF 归一化取 `git hash-object`，与 #13 记录的 LF blob 完全一致：

| 文件 | 字节 | blob |
| --- | --- | --- |
| `manifest.json` | 783 | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` |
| `panel.css` | 9549 | `26b7c5d7b699f4fde84bb124ffe3cd8ef0e2dc5c` |
| `worker.js` | 18141 | `77ccfb55dd3a892cb29d49ae14aa53cb7922b639` |
| `lists-bundle.js` | 56233 | `1ced16d213bfef9446f91b3089aba90546e50e10` |
| `isolated.js` | 21839 | `70206dea80637c84e7cbae7932855da7a38afd69` |
| `capability-main.js` | 23728 | `3a94db0b1c217c82393fc59ea50256c07e061c4f` |

扩展 id `doiejbiaefndbbonfdbfgiefgalocnhk`；插件数据键 `chrome.storage.local["moekoe-multi-playlist:lists"]`。

> 安装采用冷启动（安装完再启动客户端），而非热重载。宿主在 `ready` 阶段注册扩展后创建窗口，冷启动必然注入；#10 §8.4 的「复制回去 + 刷新页面无效」由此规避。

### 1.5 备份与回滚

备份目录 `C:\Users\USER\.codex\scratch\moekoe-7d-backup\`，**46 个文件 / 883224 B**：

| 目录 | 文件数 | 字节 |
| --- | --- | --- |
| `config.json` | 1 | 1568 |
| `extensions\` | 11 | 277176 |
| `Local Extension Settings-storage-before\` | 6 | 249110 |
| `Local Storage-storage-before\` | 10 | 226115 |
| `IndexedDB-storage-before\` | 12 | 117539 |
| `Session Storage-storage-before\` | 6 | 11716 |

清单 `MANIFEST-sha256.txt`（逐文件 sha256 + 字节 + 相对路径），回滚步骤 `RESTORE.md`。插件列表数据文件 `Local Extension Settings-storage-before\doiejbiaefndbbonfdbfgiefgalocnhk\000003.log` = 248321 B，SHA-256 `6A91475223B3661FA3B7F692FC70EC51467668BE74D411D607A43B857BEB1259`。

回滚命令（客户端必须先退出，`Get-Process -Name 'MoeKoe Music'` 为 0）：

```powershell
$bk = 'C:\Users\USER\.codex\scratch\moekoe-7d-backup'
$ud = "$env:APPDATA\moekoemusic"
Copy-Item "$bk\extensions\*" "$ud\extensions\" -Recurse -Force
Copy-Item "$bk\config.json" "$ud\config.json" -Force
foreach ($d in 'Local Extension Settings','Local Storage','IndexedDB','Session Storage') {
  $src = Join-Path $bk "$d-storage-before"
  $dst = Join-Path $ud $d
  if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
  Copy-Item $src $dst -Recurse -Force
}
```

最短路径（只想撤掉本插件）：只删 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\`；**不要**删 `Local Extension Settings\doiejbiaefndbbonfdbfgiefgalocnhk\`（那是用户的列表数据，卸载扩展不会碰它）。

### 1.6 观测方法（本票新增，可复用于 #12）

1. **CDP 页面世界**：客户端以 `--remote-debugging-port=9333` 启动，`Runtime.evaluate`（`awaitPromise`、`returnByValue`、`userGesture`）读取 DOM 与 `localStorage`。辅助脚本 `C:\Users\USER\.codex\scratch\moekoe-7d-cdp\cdp.mjs`，命令 `eval` / `evalfile` / `shot` / `targets` / `worker eval` / `media` / `playstate`。截图走 `Page.captureScreenshot`，不移动桌面指针。
2. **媒体元素真实状态**（关键发现）：宿主的音频元素是 `let n = new Audio()` 创建后**从未挂到 DOM**（`app.asar` 内 `Tw({onSongEnd,updateCurrentTime})` 里 `new Audio; n.crossOrigin='anonymous'`，再经 `createMediaElementSource` → `createGain` → `destination` 走 Web Audio 图）。因此 **`document.querySelector('audio')` 恒为 `null`**，任何「读 `audio.currentTime`」的验收脚本在本客户端都不成立。可用的读取方式：`Runtime.queryObjects` 以 `HTMLMediaElement.prototype` 为原型捞出页面堆里的实例，再用 `Runtime.callFunctionOn` 读 `paused` / `currentTime` / `duration` / `readyState` / `src` / `isConnected`（`cdp.mjs playstate`）。
3. **Chromium `Media` 域**（`Media.enable` + 事件流，`cdp.mjs media`）：给出 `kPlay` / `kPause` / `kPipelineStateChange`（`kResuming`→`kPlaying`）/ `kBufferingStateChanged` / `kAudioTracks`（codec、采样率、声道）/ `kTotalBytes` / `kMaxDuration`。这是与 DOM 无关的独立解码管线证据，适合做「音频真的在走」的旁证。
4. **宿主日志**：`[PlayerControl] 外部调用addSongToQueue: …`、`[SongQueue] 获取到音乐URL: …`、`[AudioController] play事件: playing=true`、`[PlayerControl] 成功开始播放歌曲`。仅作旁证。
5. **截图**：`cdp.mjs shot`，PNG 1536×912@1.25（2048×1216 位图）。

> 观测基线：`main.log` 在开始验证前为 334380 B / 4524 行（2026-11-16 05:05:16），后续每次取证按「新行」读取。

---

## 2. 侦察结论

先行只读侦察，结论来自真实客户端。

### 2.1 三来源统计【真】

| 来源 | 数量 | 判定依据 |
| --- | --- | --- |
| 在线（`source:"online"`） | **491** | 插件当前列表 1 的 491 条全部 `source:"online"`；`hash` 以 `local_` 开头的条目 0 条；带 `fileid`/`isCloud` 的条目 0 条 |
| 本地 | **0**（不在列表里）／**22**（宿主本地库真实存在） | `#/LocalMusic` 页显示「本地歌曲数: 22」，文件夹「烟曲」，22 行均带真实文件大小（7.55 MB / 4.14 MB / 6.45 MB …）；IndexedDB `LocalMusicDB v2` 的 `musicTracks` 有 22 条记录 |
| 云盘 | **0**（不在列表里）／**164**（宿主云盘真实存在） | `#/CloudDrive` 页显示「云盘歌曲数: 16」「1.54 GB / 60 GB（可用: 58.46 GB）」「上传云盘歌曲 ( 164 )」，已登录，列出 164 首真实曲目（如 `fripSide - only my railgun.mp3`、`茅野愛衣、戸松遥、早見沙織 - secret base….mp3`） |

**「列表里 0 首本地/云盘」是票面 §5 要求先报告的情形，已向父代理报告并取得裁决（见 §2.5）。**

### 2.2 本地歌曲的数据形态与权限【真】

- 本地曲的宿主 `hash` 形如 `local_1780804189713-571zfd8y7o3:<相对路径>`，即 `local_<folderId>:<relativePath>`，由宿主在 `addLocalMusicToQueue` 里用 `KO(item)` 现算，插件**不得自行拼装**。
- `LocalMusicDB v2` 有 `musicTracks`（22 条）与 `folderHandles`（25 条）。`folderHandles` 里存的是包装记录（形如 `{id:"folderHistory",folders:[{id,handle,name:"烟曲",timestamp}],timestamp}`），对包装记录直接调 `.queryPermission()` 会抛 `h.queryPermission is not a function`（它们不是裸 handle）。权限仍在的可靠证据是：`#/LocalMusic` 能列出 22 首并显示真实字节数，`musicTracks` 也有 22 条带 `size`/`lastModified` 的记录。
- `musicTracks` 单条字段：`cacheKey / folderId / relativePath / hash / name / displayName / author / album / year / genre / track / size / lastModified / type / handle / duration / timelen / bitrate / sampleRate / coverBlob / coverState / qualityInfo`。

### 2.3 云盘登录状态【真】

`#/CloudDrive` 无需登录即可进入并已显示配额与 164 首曲目，说明用户云盘处于登录态。ASAR 内云盘解析路径为 `/user/cloud/url`（另有 `/user/cloud/del`、`/user/cloud/match`、`/user/cloud/upload`）【源码】。

### 2.4 宿主队列与插件列表的差异【真】

- 宿主 `localStorage.MusicQueue` = `{"queue":[…]}`，每项只有 `id / hash / name / img / author / timeLength`——**没有来源字段**。所以「来源」只能由插件侧 `describeSong()` 依据 `isLocal` / `isCloud` / 云盘 `fileid` 判定，宿主队列本身无法表达三来源。
- 491 首**无重复 hash**（`dupHashCount: 0`）。但存在**同名不同 hash**：`爱情码头` 出现在队位 34（`B47479970DDE5312419CE2DB6A854551`）与队位 37（`47E1B66648543854C417FD776DC15279`），都是郑源、都是在线——这是 §6-D 第一段的真实素材。
- 插件当前列表 1（491）+ 记录：`record[0] = 生如夏花`（hash `671F9C8FC9D654891EABC63C68E80695`，`source:"online"`，列表内序号 93）；列表 2–5 均为 0 首、记录为 `null`；`active = {accountId:"[REDACTED_ACCOUNT_ID]", generation:1}`；`imported = {accountId:"[REDACTED_ACCOUNT_ID]", done:true}`（首次挂载导入已消费）。
- 宿主 `current_song`：`{id:492, hash:"671F9C8FC9D654891EABC63C68E80695", playHash:"B6B3654C586D1D70E4BA6E3828BD3DC2", resolvedQuality:"flac", qualityLabel:"FLAC"}`。

### 2.5 为什么「列表里出现本地/云盘条目」无法走 v1 支持的 UI【源码】

1. ADR 0004 / `limited-v1-scope.md`：新增右键菜单**只给在线歌曲**（`menu-lists.mjs` 自身没有 `isLocal`/`isCloud` 过滤——在线限制是**入口摆放**，不是代码里的状态规则）。
2. `planAdd` 的 `conflict` 条件是「同 hash + 不同来源」，只允许在线入列表时永远无法触发。
3. `note()` 要求 `indexOfItem(...) >= 0`，否则抛 `记录歌曲不在列表中`，所以记录永远不会自己变成 local/cloud。
4. 首次挂载导入（`importQueue`）已消费（`imported.done = true`），导入的是全在线队列。
5. 把用户真实队列改成含本地/云盘，属于红线（禁止清空/改造用户真实队列）。

据此向父代理报告并取得裁决：**授权在严格条件下构造「列表 2 含一首真实本地曲 + 一首真实云盘曲」的前置**（详见 §3、§4），并要求先试一条更真实的路。

---

## 3. 面板浮层真机复验（#13 移交项）

#13 只在隔离夹具（786×538）里测过几何，本节在**真机 1536×912 / dpr 1.25** 上复验七项。全部【真】。

| # | 检查项 | 期望 | 实测 | 结论 |
| --- | --- | --- | --- | --- |
| 1 | 存在且为浮层 | `position: fixed` | `aside[data-moekoe-writable]` 存在，`parentElement === document.body`，`children.length === 10`，`getComputedStyle().position === "fixed"`，`display: grid`，`z-index: 2147483000`，`border-radius: 12px`，`font-size: 13px`，`padding-left: 12px`，`background rgb(255,255,255)`，`color rgb(31,36,48)` | 通过 |
| 2 | 整体在视口内 | `rect` 全在视口且 `rect.top < innerHeight` | `rect {top:177.6, bottom:816, left:1156, right:1516, width:360, height:638.4}`；视口 1536×912；`window.scrollY === 0`、`scrollX === 0`；`fullyInViewport === true`；`rect.top(177.6) < innerHeight(912)` | 通过 |
| 3 | 不撑高页面 | 有无面板时 `document.body.scrollHeight` 差 0 | `withPanel 912` / `withoutPanel 912`（临时 `style.display='none'` 量完后已还原为 `grid`），**差 0**；`document.documentElement.scrollHeight` 也是 912 | 通过 |
| 4 | 不遮挡底部播放控制条 | 面板底边应高于控制条顶边；点击控制条位置应命中控制条 | `div.player-container`：`position: fixed`，`rect {top:830, bottom:912, left:0, right:1536, height:82}`；面板 `bottom 816` → **留 14 px 间隙**。`document.elementFromPoint(1300, 860)` → `div.player-container`（不落在面板内）；`elementFromPoint(1300, 500)` → 面板内 `button`；`elementFromPoint(1300, 180)` → `aside.moekoe-panel`。截图 `01-panel-default-expanded.png` 可见控制条（生如夏花 FLAC + 暂停键）完整露出 | 通过 |
| 5 | 收起/展开可用 | 收起后只剩把手，点把手恢复 | 点 `children[8]`（按钮文案「收起」，`class="moekoe-panel__collapse"`）：`data-collapsed: "false"` → `"true"`；面板 rect 由 360×638.4 变为 **81.6×34**（`{left:1434.4, top:782, right:1516, bottom:816}`）；其余 9 个子元素 `display: none`；面板 `background: rgba(0,0,0,0)`、`border-left: 0px`；把手（`children[9]`）文案「播放列表」，`display: inline-block`。点把手：`data-collapsed` 回到 `"false"`，rect 回到 360×638.4，`.moekoe-panel__songs` 恢复 `display: flex` 且仍有 491 行 | 通过 |
| 6 | 继承宿主主题主色 | 用户 `themeColor=pink` 应体现为面板强调色 | `:root` 候选变量实测：`--el-color-primary ""`、`--moekoe-theme-color ""`、`--theme-color ""`、**`--primary-color: "#FF69B4"`**；面板内联样式恰为 `--moekoe-panel-accent: #FF69B4;`（全文件唯一的内联样式写入）；`getComputedStyle().borderLeft` = `2.4px solid rgb(255, 105, 180)`，即视觉上的粉色左强调边 | 通过 |
| 7 | 三张截图 | 默认位置 / 展开态 / 收起态 | `01-panel-default-expanded.png`（645111 B）、`02-panel-collapsed.png`（648677 B）、`03-panel-reexpanded.png`（637017 B），均在 `C:\Users\USER\.codex\scratch\moekoe-7d-shots\` | 通过 |

补充观测：

- 歌曲区确实是内部滚动：`.moekoe-panel__songs` `clientHeight 349` / `scrollHeight 12771` / `overflow-y: auto`，491 行不会把面板撑高（面板高度恒定 638.4）。列表区同理由 `max-height` 约束。
- `panel.css` 第 49 行声明 `border-left: 3px solid …`，真机 `getComputedStyle` 读到 **2.4px**。这不是样式被覆盖：Chromium 在 dpr 1.25 下把边框宽度对齐到整设备像素（3 CSS px → 3.75 设备 px → 取 3 设备 px → 2.4 CSS px）。验收时不要把它误读成「样式没生效」。
- 与 #13 §7 的边界一致：`document.styleSheets` 不能作为样式是否生效的判据（内容脚本注入的样式表在页面 CSSOM 里不可枚举）；本节的判据是 `getComputedStyle` 的**计算值**。
- `data-collapsed` 是面板唯一的收起状态载体（`setCollapsed()` 只写这个 attribute），本节观测与 #13 隔离夹具结论一致。

---

## 4. A：在线来源真实开播【真】

### 4.1 操作步骤

1. 面板列表 1（491 首）的第 2 行，`children[3]` 里第 1 行是「• 伤心太平洋」、第 2 行是「• 我的心太乱」，点击 `rows[1].children[0]`（行内 `button[draggable]`）。
2. 点击前读取宿主身份与音频元素状态（`audio.paused / currentTime / src`）作为对照。
3. 用 CDP 一次性开启 `Media` 域 → 执行点击 → 等 7 s 收集事件，避免"事后才开域"漏掉 `kStarting/kPlaying`。
4. 点击后再连续读两次音频元素状态（间隔 2 s），确认 `currentTime` 是**递增**而不是停在 0。

### 4.2 观测数字

| 项目 | 点击前 | 点击后 |
| --- | --- | --- |
| 宿主 `current_song.hash` | `671F9C8FC9D654891EABC63C68E80695`（生如夏花） | `552E2FE73186DC636493E286DADF170A`（我的心太乱） |
| 宿主 `current_song.playHash` | `B6B3654C586D1D70E4BA6E3828BD3DC2` | `2304DBAC29D927B83E54D90FE83F8884` |
| 宿主 `resolvedQuality` | FLAC | FLAC |
| `player_progress` | `219.143189` | `25.788437`（回到新曲开头） |
| `audio.paused` | `true` | `false` |
| `audio.currentTime` | `219.31029` | `23.382879`，+2 s 后 `25.769960` |
| `audio.duration` | `294.653333` | `294.786667` |
| `audio.src` 片段 | `…/v3/b6b3654c586d1d70e4ba6e3828bd3dc2/…us[REDACTED_ACCOUNT_ID]_…` | `…/v3/2304dbac29d927b83e54d90fe83f8884/…us[REDACTED_ACCOUNT_ID]_…` |
| 宿主队列长度 / 首尾 | 491 / 伤心太平洋·彩虹天堂 | 491 / 伤心太平洋·彩虹天堂（未变） |
| 面板 `listRecords[0]` | `671F9C8FC9D654891EABC63C68E80695` | `552E2FE73186DC636493E286DADF170A` |

`Media` 域事件（6 条，按时序）：`kPause` → `kPipelineStateChange kStarting` → `kPipelineStateChange kPlaying` → `kBufferingStateChanged BUFFERING_HAVE_ENOUGH` → `kBufferingStateChanged BUFFERING_HAVE_ENOUGH` → `kPlay`；同批 `kAudioTracks` 报 `codec: flac` / `44100` / `STEREO` / `Signed 16-bit`，`kAudioDecoderName FFmpegAudioDecoder`，`kFrameUrl` 指向本插件的 `index.html`。

### 4.3 结论：通过

判据按票面 §2 的三条同时成立：

- **身份**：`current_song.hash` 从 `671F…` 变为 `552E…`，且 `audio.src` 路径段里的 `2304dbac29d927b83e54d90fe83f8884` 恰是本曲的 `playHash` 小写形式、URL 里带 `us[REDACTED_ACCOUNT_ID]` 本账号——不是上一首的残留 URL。
- **音频真的在走**：`paused:false`，`currentTime` 22.38→25.77 单调递增，`readyState:4`；`Media` 域同时给出 `kPlaying` 与 `kPlay`，并且解码是真的（FFmpegAudioDecoder + flac 轨道参数）。
- **副作用为零**：队列 491 首、首尾不变；插件只把列表 1 的记录推进到新曲（规格 12）。

### 4.4 观察项（只记录，不修，交 #12）

面板 `data-view` 是**快照**，不是实时视图：点歌瞬间刷新一次，若宿主切换慢于快照，会看到落后一拍的读数。实测点击后立刻读：`currentSong` 仍是「生如夏花」、`playing:false`；下一次面板操作（点「刷新」）后变为「我的心太乱」、`playing:true`。这不是播放失败，是视图刷新时机；写证据或用例时不要拿"点完立刻读到的 panel 字段"当失败判据。

### 4.5 日志观测方法更正（票面 §2 的前提在本版本不成立）

票面 §2 列了 `[PlayerControl] 外部调用addSongToQueue` / `[SongQueue] 获取到音乐URL` / `[AudioController] play事件: playing=true` 等行，暗示它们在宿主日志里。实测：

- `C:\Users\USER\AppData\Roaming\moekoemusic\logs\main.log` 全文 **0 条**匹配 `PlayerControl|SongQueue|AudioController`（本票起始 334380 B / 4524 行；A 之后 334932 B / 6692 行）。这些是**渲染进程** `console.log`，不写主进程日志。
- main.log 里可用的旁证是 `内置 API 输出: [OK] …`：A 的点击后出现 `/song/climax?hash=552E2FE73186DC636493E286DADF170A`（05:16:01.269）与 `/song/url`（05:15:59.738），hash 与点击曲一致。
- 因此本票改用 CDP `Runtime.consoleAPICalled` + `Log.entryAdded` 抓渲染进程 console（见 §5.3 的实测输出）。这条通道在 B 里给出票面期待的全部关键行；日志仍然只作旁证，主判据是 §4.2 的音频状态。

## 5. B：本地来源真实开播【真】

### 5.1 先写死一个结论：v1 的插件列表永远不会自动出现 local/cloud 条目

这是本票取证时必须交代清楚的前提，**不是本票的取证缺陷**：它是「入口规则」与 `note()` 语义共同决定的。

- 入口规则：`docs/adr/0004-online-only-add-menu.md` 与本文件 §2.5 一致——只有在线歌曲有新的右键「添加到播放列表」入口，本地/云盘没有。
- `note()` 语义：`prototypes/version-adapter/adapter.mjs` 的 `note(index, song, lease)` 先做 `const at = indexOfItem(...)`，`at < 0` 时抛 `记录歌曲不在列表中`；`prototypes/version-adapter/isolated-lists.mjs:95-99` 的 `recordNative(snapshot)` 把这个异常 `catch` 掉。所以**记录只能指向已存在的列表成员**，绝不会因为宿主播了一首本地歌就凭空生成条目。
- `importQueue` 是一次性的（`root.imported.done`），本账号已消费（`imported {accountId:"[REDACTED_ACCOUNT_ID]", done:true}`），导入的 491 首全是 `source:"online"`。

结论：要让"列表里有 local/cloud 条目"这个**状态**出现，只能靠夹具前置（见 §8）。在那之前，B/C 的"开播"部分可以走纯真实路径。

### 5.2 授权路径：从宿主自己的「本地音乐」页点一首真实本地歌

前置（源码，ASAR 只读）：`#/LocalMusic` 的逐行处理只调 `addLocalMusicToQueue`，其实现是 `let p=t.queue.findIndex(e=>e.hash===n.value.hash); if(p===-1){ let e=t.queue.findIndex(e=>e.hash===o); e===-1?t.addSong(f):t.queue.splice(e+1,0,f) }`——**当前曲之后插入，不清队列**。故本操作在授权范围内。

- 队列快照（播放前）：`queue-before.txt`，491 行，SHA-256 `A4F3600F85F977767CD3B284698953F3FD93249911E208B8FE654CB4342AAE21`。
- 点击对象：本地音乐页第 1 行 `1-“传统也罢，分一根抽吧”——丁真抒情单曲《抽风了》-1080P 高清-AVC.aac`。真实文件：`LocalMusicDB / musicTracks` 里 `size: 7918408`、`hasHandle: true`、`hash: local_1780804189713-571zfd8y7o3:“传统也罢，分一根抽吧”——丁真抒情单曲《抽风了》/1-…aac`。
- 点击时宿主当前曲：`BD75BF3249AB27FF08F9812ACC01CBBA`（没那么简单），位于队列第 383 位。

### 5.3 渲染进程 console（18 行，按序）

```
[LocalMusic] 开始播放本地音乐: 1-“传统也罢，分一根抽吧”——丁真抒情单曲《抽风了》-1080P 高清-AVC.aac
[PlayerControl] 外部调用addLocalMusicToQueue: 1-“传统也罢，分一根抽吧”——丁真抒情单曲《抽风了》-1080P 高清-AVC.aac
[AudioController] pause事件: playing=false
[PlayerControl] 暂停事件
[SongQueue] 创建本地音乐URL: blob:file:///87cf420c-2376-4334-a29e-253f112a8c32
[PlayerControl] 开始播放歌曲: 1-“传统也罢，分一根抽吧”——丁真抒情单曲《抽风了》-1080P 高清-AVC.aac
[PlayerControl] 歌曲无响度规格化数据
[AudioController] Web Audio 未启用，跳过响度规格化
[AudioController] 设置播放速度: 1
[PlayerControl] 设置音频源: blob:file:///87cf420c-2376-4334-a29e-253f112a8c32
[AudioController] play事件: playing=true
[PlayerControl] 播放事件
MediaImage src can only be of http/https/data/blob scheme: file:///…/dist/assets/images/ico.png   (warning，宿主既有)
[PlayerControl] 成功开始播放歌曲
[PlayerControl] 本地音乐播放成功: 1-“传统也罢，分一根抽吧”——丁真抒情单曲《抽风了》-1080P 高清-AVC.aac
[听歌时长] 刷新成功 2125333
[听歌时长] 已上报 CSCC 事件 switch
[听歌时长] 已同步时长 2125333
```

这正是票面 §2 期待的那一类关键行——它们在渲染进程 console，不在 main.log（见 §4.5）。仍按票面要求：**日志只作旁证**。

### 5.4 Media 域与字节数交叉验证

新 `player` 被创建（旧 player 收到 `kWebMediaPlayerDestroyed`），事件序列：`kPause` → `kWebMediaPlayerDestroyed` → `playerCreated` → `kWebMediaPlayerCreated origin_url file:///` → `kLoad url blob:file:///87cf420c-…` → `kPipelineStateChange kStarting` → `kPipelineStateChange kPlaying` → `kDurationChanged 6837.265407` → `kBufferingStateChanged BUFFERING_HAVE_ENOUGH` ×2 → `kPlay`。

属性：`kAudioDecoderName FFmpegAudioDecoder`、`kAudioTracks` = `codec: aac` / `44100` / `STEREO` / `Float 32-bit planar`、**`kTotalBytes 0x78d348` = 7918408**。

7918408 与 `LocalMusicDB / musicTracks` 里该文件的 `size` **完全相等**——即真正被解码的是磁盘上那个真实文件，不是占位数据。

### 5.5 音频与身份

- `audio` 元素：`{paused:false, currentTime:38.51042, duration:6837.265407, readyState:4, ended:false, muted:false, volume:0.1024, connected:false, src:"blob:file:///87cf420c-2376-4334-a29e-253f112a8c32"}`。
- 宿主 `current_song.hash` = `local_1780804189713-571zfd8y7o3:“传统也罢，分一根抽吧”——丁真抒情单曲《抽风了》/1-“传统也罢，分一根抽吧”——丁真抒情单曲《抽风了》-1080P 高清-AVC.aac`，`name` 同名，`id:492`。
- 来源判定：hash 带 `local_` 前缀 → 插件 `describeSong()` 会判为 `source:"local"`（`hash||cacheKey`）。

### 5.6 队列未被清空（逐行证明）

| 对比项 | 结果 |
| --- | --- |
| 播放前 / 后行数 | 491 → 492 |
| 新增行 | 1 条，位于第 384 位（即原当前曲第 383 位之后），内容为上述本地 hash |
| 丢失行 | **0** |
| 剩余 491 行顺序 | 与原快照逐条相同（`orderEqual = True`） |

随后按宿主自身的队列语义移除这一条（`splice` + `setQueue` + id 重排为 1..491），队列回到 **491 行**，与 `queue-before.txt` 逐行比较 `identical = True`（`queue-restored.txt`）。首尾仍为 伤心太平洋 / 彩虹天堂。

关于两个哈希：`queue-before.txt` 的 `A4F3600F…` 是**带尾换行**的原始快照；`queue-restored.txt` 按行写出后为**无尾换行**变体，哈希 `B8CB1BFD5EB2F89148BD4A368DFE86F82D2B8CD45F6977F52ADC1A7BEBA58070`。二者逐行内容完全相同（按行 join 比较 `identical = True`，差异只在文件末尾换行），即**还原是精确的**。

### 5.7 副作用观察：`setQueue` 会停音频（我的还原动作，不是插件行为）

我用 `setQueue` 还原队列时宿主把音频暂停了（`paused:true`，`currentTime` 停在 42.63）。随后点播放条「暂停/播放」按钮恢复（`paused:false`，42.97 继续走）。

这条印证 #16 的提醒——**替换队列数组不等于证明播放不受影响**。需要说明：插件的追加路径从不调用 `setQueue`（`append` 只改插件自己的存储），所以这不是插件缺陷；是我为了把用户队列还原到 491 首而用的一次性动作。

### 5.8 面板视角

本地歌不是任何列表的成员 → `listRecords[0]` 保持 `552E2FE73186DC636493E286DADF170A` 不变，与 §5.1 的 `note()` 语义一致；插件**没有**谎报"本地歌已开始播放"（它只报列表记录）。

点「刷新」后，面板跟上了宿主自然切换到的「再度重相逢」（列表 1 成员）：`currentSong` 变为 `296DC4DB8D4587624B1C970CFBB81E70`（source `online`），`listRecords[0]` 同步变为同一 hash——说明宿主自然续播会在下一次同步时被正确记录。

### 5.9 结论：通过（开播层面）

本地来源的**真实开播**成立：身份是带 `local_` 前缀的真实 hash、音频是 `blob:` 真实文件（字节数与磁盘一致）、`paused:false` 且 `currentTime` 递增、`Media` 域给出 `kPlaying/kPlay`、宿主队列 491 首一首未失。

"从插件列表里点本地条目"这一入口属于状态构造，归入 §8 夹具前置，另行标注。

## 6. C：云盘来源真实开播【真】

### 6.1 路径与前置

云盘页 `#/CloudDrive` 已登录（`云盘歌曲数: 16`，`1.54 GB / 60 GB`），列表共 164 首（虚拟滚动，命中最外层 `RecycleScroller` 时只渲染 8 行）。点击第 1 行：`Lemon-《Unnatural》日剧主题曲-米津玄師-40602735.mp3`，真实 hash `3E00DF5DFB494158C17EB37370C15EC6`、`fileid: 1`、`timelen: 255555`。

前置（源码，ASAR 只读）：`addCloudMusicToQueue` 与本地同构——`t.queue.findIndex(e=>e.hash===i)===-1` 时 `t.queue.splice(e+1,0,f)`／`t.addSong(f)`，**同样不清队列**；URL 解析走 `Hx('/user/cloud/url',{hash:i})`，`d.status!==1` 或 `d.data.url` 为空时置 `获取音乐失败` 并 `shouldPlayNext`。故本操作在授权范围内。

点击前快照：`queue-before-cloud.txt`，491 行，SHA-256 `B8CB1BFD5EB2F89148BD4A368DFE86F82D2B8CD45F6977F52ADC1A7BEBA58070`；当时宿主当前曲 `DFC5A40EEBA6C3FCA39D1C38FFC6F582`（有形的翅膀，队列第 127 位，0 基），`player_progress 89.757567`。

### 6.2 渲染进程 console（17 行，关键 5 行照录）

```
[PlayerControl] 外部调用addCloudMusicToQueue: Lemon-《Unnatural》日剧主题曲-米津玄師-40602735.mp3
[SongQueue] 获取云盘歌曲: 3E00DF5DFB494158C17EB37370C15EC6 Lemon-《Unnatural》日剧主题曲-米津玄師-40602735.mp3
[AudioController] pause事件: playing=false
[SongQueue] 获取到云盘音乐URL: http://musiccloundbssdlbig.kugou.com/202611160751/94e11abede032c96b1586fb26b1b9444/3e00df5dfb494158c17eb37370c15ec6
[PlayerControl] 设置音频源: http://musiccloundbssdlbig.kugou.com/202611160751/94e11abede032c96b1586fb26b1b9444/3e00df5dfb494158c17eb37370c15ec6
[AudioController] play事件: playing=true
[PlayerControl] 成功开始播放歌曲
```

这直接印证了 `/user/cloud/url` 的真实解析：URL 路径段 `3e00df5dfb494158c17eb37370c15ec6` 就是本曲 hash 的小写形式。

### 6.3 Media 域

`kPause` → 旧 player `kWebMediaPlayerDestroyed` → 新 `playerCreated` → `kWebMediaPlayerCreated origin_url file:///` → `kLoad url http://musiccloundbssdlbig.kugou.com/202611160751/…` → `kStarting` → `kPlaying` → `kDurationChanged 255.51093` → `BUFFERING_HAVE_ENOUGH` ×2 → `kPlay`。

属性：`kAudioDecoderName FFmpegAudioDecoder`、`kAudioTracks` = `mp3 / 44100 / STEREO / Signed 16-bit planar`、`kBitrate 192092`、`kTotalBytes 0x5d9db0` = 6135216、`kIsStreaming false`、`kIsRangeHeaderSupported true`。

### 6.4 音频与身份

| 项目 | 点击前 | 点击后 |
| --- | --- | --- |
| 宿主 `current_song.hash` | `DFC5A40EEBA6C3FCA39D1C38FFC6F582`（有形的翅膀） | `3E00DF5DFB494158C17EB37370C15EC6`（Lemon-《Unnatural》…） |
| `player_progress` | `89.757567` | `35.551063`（回到新曲开头） |
| `audio.paused` | `false` | `false` |
| `audio.currentTime` | —（新源） | `33.15828`，+2 s 后 `35.494215` |
| `audio.duration` | — | `255.51093` |
| `audio.src` | `…b6b3654c…/…quflac…` | `http://musiccloundbssdlbig.kugou.com/202611160751/…/3e00df5dfb494158c17eb37370c15ec6` |
| 队列长度 | 491 | 492 |

队列对比（忽略被重排的 `id` 列，比 `hash|name|author`）：**新增 1 条、缺失 0 条、其余 491 条顺序完全一致**（`orderEqual = True`）；新增行在 0 基第 128 位，即原当前曲（127）之后。

随后按宿主自身语义移除该行（`splice` + `setQueue` + `id` 重排）：`{ok:true, removed:{index:128, hash:"3E00DF5D…"}, lenBefore:492, lenAfter:491}`，`queue-restored-cloud.txt` 与 `queue-before-cloud.txt` 的 `hash|name|author` 序列 **identical = True**（491 行，diffCount 0，SHA-256 仍为 `B8CB1BFD5EB2F89148BD4A368DFE86F82D2B8CD45F6977F52ADC1A7BEBA58070`）。

### 6.5 结论：通过

- 身份：`current_song.hash` = 云盘真实 hash，`audio.src` = `/user/cloud/url` 解析出的真实云盘直链，路径段含同一 hash。
- 音频：`paused:false`、`currentTime` 33.16→35.49 递增、`Media` 域 `kPlaying`+`kPlay`、mp3 轨道真实解码。
- 队列：491 首未损，新增 1 条后精确回滚。

### 6.6 未做的部分

- **云盘登录失效路径**：未做。理由：在不改动用户账号数据、不登出真实账号的前提下，无法让 `/user/cloud/url` 返回非 1 状态；断网会让所有来源一起失败（放在 §9 的 F 里做一次），不能单独代表"云盘鉴权失效"。按票面要求记为「未做」并给理由，不用合成数据替代。
- 云盘列表分页到 164 首：未验证（`RecycleScroller` 多实例、虚拟滚动未定位正确实例，只拿到首屏 8 行与首 60 行数据）。

### 6.7 观察项

同一 `setQueue` 还原动作，在 B（本地 blob 源）之后音频被暂停，在 C（云盘 http 源）之后**没有**暂停（`paused:false`，125.49→127.89 继续走）。两次结果不同，说明"`setQueue` 会停音频"不是必然规律，具体触发条件未查明；只如实记录两次原始读数，不据此下结论。另：C 还原后宿主 `current_song` 仍指向那首已不在队列里的云盘歌（`currentIndex = -1`），宿主继续播放它——这与「队列是队列、当前曲是当前曲」的实现一致。

---

## 7. E：系统控制入口（托盘 / 任务栏缩略图 / 全局快捷键 / 实体媒体键）

### 7.1 三个入口在源码上收敛到同一组 IPC

对本机 `app.asar`（`F7AA9DF0E31B7174BBAAA43C4A0935607073ABCE5E8C373B9273BA7F3DEAAB59`）做 Latin1 保字节偏移扫描（`[System.Text.Encoding]::GetEncoding(28591)`）所得：

- **托盘菜单**（`tray = new Tray(getIconPath('tray-icon.ico'))`，`tray.setToolTip('MoeKoe Music')`，`Menu.buildFromTemplate([...])`）中三项文案取 `t('prev-track')` / `t('pause')` / `t('next-track')`，accelerator 分别为 `Alt+CommandOrControl+Left` / `Alt+CommandOrControl+Space` / `Alt+CommandOrControl+Right`，`click` 分别 `mainWindow.webContents.send('play-previous-track' | 'toggle-play-pause' | 'play-next-track')`。
- **任务栏缩略图**：`export function setThumbarButtons(mainWindow, isPlaying = false) { const buttons = [ { tooltip: t('prev-track'), icon: getIconPath('prev.png'), click: () => { mainWindow.webContents.send('play-previous-track'); … } }, { tooltip: t('pause') /* 或 t('play') */, click: () => { mainWindow.webContents.send('toggle-play-pause'); … } }, { tooltip: t('next-track'), icon: getIconPath('next.png'), click: () => { mainWindow.webContents.send('play-next-track'); … } } ]; … mainWindow.setThumbarButtons(buttons); }`，且仅在 `if (process.platform === 'win32') { setThumbarButtons(mainWindow); }` 时注册（`createWindow` 内）。
- 符号计数：`setThumbarButtons` = 9、`play-next-track` = 9、`play-previous-track` = 9、`new Tray` = 1、`setContextMenu` = 1、`tray.setToolTip` = 2、`globalShortcut` = 26。
- 注意：源码里的菜单文案是 i18n key（`t('next-track')`），ASAR 中**没有**中文字面量“下一首”（`下一首` 计数 0），文案来自语言包。

**结论【源码】**：托盘「下一首」、任务栏缩略图「下一首」、全局快捷键「下一首」发送的是同一个 `play-next-track` IPC，渲染进程由同一个监听器处理；三者只差触发方式。因此下面用真实按键把该 IPC 的落点验证到"真的换歌且真的出声"，只能证明这条链路本身可用，**不能**替代"用户真的点了托盘/缩略图"。

### 7.2 全局快捷键：真机通过【真】

本机 `config.json` 的 `settings.shortcuts`：`mainWindow: "Ctrl+Shift+S"`、`quitApp: "Ctrl+Q"`、`prevTrack: "Alt+Ctrl+Left"`、`nextTrack: "Alt+Ctrl+Right"`、`playPause: "Alt+Ctrl+Space"`、`volumeUp: "Alt+Ctrl+Up"`、`volumeDown: "Alt+Ctrl+Down"`、`mute: "Alt+Ctrl+M"`。

用真实按键（`WScript.Shell.SendKeys`）同时用 CDP 抓渲染进程 console 与 Media 域事件：

| 按键 | 时间 | 渲染进程 console 关键行 | 按键后音频与身份 |
| --- | --- | --- | --- |
| `^%{RIGHT}`（Ctrl+Alt+Right） | 07:57:06 | `[PlayerControl] 从队列播放下一首` → `当前歌曲索引: 0` → `目标歌曲索引: 162` → `开始播放目标歌曲: 沉默是金` → `[SongQueue] 获取歌曲: B8998ACCE42295A457337E7108F0EC41 沉默是金` → `[SongQueue] 获取到音乐URL: …/v3/86c3b6add58778d271dfce49a0b27e94/…` → `[AudioController] play事件: playing=true` | Media：`kLoad`/`kStarting`/`kPlaying`/`kDurationChanged 249.626508`/`kPlay`，flac 44100，`kTotalBytes 0x1a98179`。按键前为 伤心太平洋 `CF652DD52EF0AC8B4449CB39FF04A7DD`（progress 61.09） |
| `^%{LEFT}`（Ctrl+Alt+Left） | 08:34:25 | `[PlayerControl] 从队列播放上一首` → `当前歌曲索引: 226` → `目标歌曲索引: 486` → `开始播放目标歌曲: 擦干你的泪水` → `[SongQueue] 获取歌曲: BF8425DE6CFFDA98D44E328D12B287B2` → URL `…/v3/7cfb64a94da6eb7e68947e0c9c146d28/…` | `current_song {hash:"BF8425DE6CFFDA98D44E328D12B287B2", playHash:"7CFB64A94DA6EB7E68947E0C9C146D28", name:"擦干你的泪水"}`，progress 7.657531，`{paused:false, currentTime:8.022937, duration:240.973333, src:…/7cfb64a9…}` |

**结论：通过【真】**。两个方向都满足"身份真的变成前/后一首 + 音频真的在播 + `audio.src` 的 hash 段等于 `playHash` 小写"。

诚实记录：`下一首` 按键后的即时状态读数被一段约 37 分钟的上游报错空档污染（期间宿主自然播到 青花瓷 `37A8F50A9EC3B267C3CC6BEC633D9C4A`，progress 189），所以下一首只能以按键当次的 console+Media 事件定案；`上一首` 是干净的即时读数。

### 7.3 票面描述与源码实际不一致

票面 E 项写的是裸 `Alt+Left` / `Alt+Right`；本机实际绑定是 `Alt+Ctrl+Left` / `Alt+Ctrl+Right`（源码模板为 `Alt+CommandOrControl+Left/Right`）。裸 `Alt+←/→` 在本机不成立。此后一律按实测的 `Alt+Ctrl+←/→` 取证。

### 7.4 托盘菜单「下一首」真机点击：通过【真】

- 定位：托盘图标 `name=" MoeKoe Music"`、`automationId="NotifyItemIcon"`、`className="SystemTray.NormalButton"`、`controlType=Button`，矩形 `{x:1434,y:1068,w:50,h:50}`（中心 `(1459,1093)`），patterns `Invoke/ScrollItem`。它藏在「显示隐藏的图标」溢出层里，需先展开溢出层才能点到。
- 操作（真实鼠标，全部按 UIA 给出的中心点点击，不盲点）：
  1. `click (1559,1170)` —— `显示隐藏的图标`（`automationId=SystemTrayIcon`），展开溢出层，截图确认图标网格出现（`C:\Users\USER\AppData\Local\Temp\windows-computer-use-36882d9b29a94478a0db53d379080514.png`）。
  2. `rclick (1459,1093)` —— 在 MoeKoe 托盘图标上右键，弹出**真实托盘菜单**（`C:\Users\USER\AppData\Local\Temp\windows-computer-use-8914f5d0e7054b179443f37dee1d6211.png`）。菜单项照录：显示/隐藏 `Ctrl+Shift+S`、上一首 `Alt+Ctrl+向左箭头`、暂停 `Alt+Ctrl+空格键`、**下一首 `Alt+Ctrl+向右箭头`**、项目主页、反馈 bug、检查更新、重启应用、退出程序 `Ctrl+Q`。
  3. `click (1548,844)` —— 点菜单里的「下一首」。
- 点前打点：宿主 `current_song` = 《谁伴我闯荡》`8C93B8355FCE21E3343680A17E61AB03`，`playHash 09A97261C60699493AB6E5E79EB06615`，音频 `{paused:true, currentTime:250.423875, duration:255}`，队列 491。
- 点后打点：宿主 `current_song` = 《一丝不挂》`9C5E7874115AD59E50A63AD604E39634`，`playHash FDB5F3AD0A3CC3593BAA898FFAE947EE`，progress `54.740756`，音频 `{paused:false, currentTime:55.340685, duration:242.28, readyState:4, src:"http://fs.youthandroid2.kugou.com/202611161018/036b2d540d1fd7f254397b3eaa073d3b/v3/fdb5f3ad0a3cc3593baa898ffae947ee/..."}`（src 的 hash 段 = playHash 小写，与身份一致）。队列仍 491、首尾未变（`伤心太平洋` / `彩虹天堂`）。
- 结论：**通过【真】** —— 一次真实鼠标点击托盘菜单「下一首」后，宿主真的换了歌（hash/playHash 都变）且音频真的在播（`paused:false`、`currentTime` 递增）。**本次是真实鼠标点击**，不以 `webContents.send('play-next-track')` 的调用记录冒充用户点击。

### 7.5 任务栏缩略图按钮真机点击：未通过（观测手段限制）

- 任务栏按钮 `MoeKoe Music - 1 个运行窗口`（`Appid: cn.MoeKoe.Music`，`{x:1376,y:1140,w:55,h:60}`，中心 `(1404,1170)`）可点、可把客户端窗口提到前台并恢复播放（已实测）。
- 卡点（逐条照录）：把指针悬停到该按钮后，`list_windows includeInvisible maxWindows 80` 里**始终没有** `TaskListThumbnailWnd`；同一时刻出现的只有大量 `tooltips_class32`（pid 22984）、离屏的 `XamlExplorerHostIslandWindow`（「任务切换」）、1×1 的 `ThumbnailDeviceHelperWnd`、以及 hwnd 132996 的离屏溢出窗口 `TopLevelWindowForOverflowXamlIsland`。两次悬停截图（`C:\Users\USER\AppData\Local\Temp\windows-computer-use-ec6d4abb03e44fafb491787f10f8f8a6.png`、`...\68ecadea8bbf4b9eb0f18e15bab610f9.png`、`...\6dbe666c1fc74ee5ac35c4fd4a772826.png`）均无预览。
- 原因是**观测环境限制**：本会话有全屏计算机使用叠加层，且每次工具调用后前台会被 DSH/Codex 叠加层夺回，合成悬停无法维持 DWM 缩略图预览的驻留；拿不到预览里的 `上一首/播放暂停/下一首` 三个按钮，也就无法做"点缩略图『下一首』"的成对观测。
- 源码侧已确认 `setThumbarButtons` 三个按钮存在，且在 `process.platform === 'win32'` 时于 `createWindow` 内注册（§7.1）。
- 结论：**观测环境限制，不能据此判定产品缺陷；本项未通过，不冒充通过。** 缺的是一次"真点了缩略图『下一首』→ 宿主换歌且出声"的成对观测。

### 7.6 实体媒体键：不适用

ASAR 中 `MediaNextTrack` / `MediaPreviousTrack` / `MediaPlayPause` / `MediaStop` 计数**全部为 0**；`globalShortcut` 26 次全部是普通组合键（`Alt+CommandOrControl+*`、`CmdOrCtrl+Shift+S`、`Ctrl+Q` 等），没有 `globalShortcut.register('MediaNextTrack', …)` 之类的注册。即宿主根本没有接管系统媒体键，按媒体键不会有任何宿主行为，故判**不适用**，依据为上述源码计数。

### 7.7 原生「下一首播放」内部待播：未做

宿主自身的「下一首播放」会在宿主内部建一条待播（host-internal pending）。本轮未对"用户在宿主里手工点下一首播放在插件当前列表场景下是否影响普通队列"做真机复现：该操作需要用户手工介入宿主菜单，且属于宿主内部行为、插件不介入。按票面允许的口径记「未做」，并在 §12 移交项里交给 #12 的矩阵。

---

## 8. D：混合列表同名不同 hash【真】

### 8.1 目的

验「列表里同名的两首歌，点哪条就播哪条」，即宿主/插件是按 **hash** 而不是按 **name** 定位。

### 8.2 操作与读数

面板当前浏览列表 1（491 行）。用 `d-click.js` 依次点两个同名条目（`• 爱情码头`，郑源），每次点后立即读宿主 `current_song` 与音频状态：

| 步骤 | 面板行（0 基） | 宿主 `current_song.hash` | progress | 说明 |
| --- | --- | --- | --- | --- |
| 点第 33 行 | `• 爱情码头` | `B47479970DDE5312419CE2DB6A854551` | `1.395025` | 命中第一条同名曲 |
| 点第 36 行 | `• 爱情码头`（同名同作者、不同 hash） | `47E1B66648543854C417FD776DC15279` | `1.984179` | 命中第二条同名曲 |

两者共用同一 `playHash` `BC97F6F1EAC5A6E5A384957C9D26A51D`（同一音源文件），随后音频读数：
`{paused:false, currentTime:2.629632, duration:300.4, readyState:4, src:".../v3/bc97f6f1eac5a6e5a384957c9d26a51d/..."}` —— 真的在播，且 src 的 hash 段与 `playHash` 小写一致。

### 8.3 结论

**通过【真】**：两条同名曲分别点到各自不同的宿主 hash（`B474…` / `47E1…`），音频都真的进入 playing，证明定位键是 hash 而不是名字；同名不会串台。

### 8.4 同列表跨来源同 hash 三选：不适用

- 本地 hash 形如 `local_1780804189713-571zfd8y7o3:<相对路径>`，**结构上不可能等于 32 位 MD5**，故「local × online」「local × cloud」同 hash 在数学上不可能出现。
- online ∩ cloud：本账号在线 491 首、云盘 164 首，云盘侧只枚举到前 60 首（`cloud3.json`，见 §2.3 与 §11），**交集为 0**；未能穷举全部 164 首（`/user/cloud` 带 `timestamp` 仍返回空 list、`RecycleScroller` 多实例未定位正确实例）。
- 因此「同列表跨来源同 hash 三选」判 **不适用**，理由：**用户账号内不存在跨来源同 hash 的真实歌曲对，在不伪造 hash 的前提下无法构造**。不伪造 hash 强行凑一条。

---

## 9. F：失败与模式

### 9.1 单曲循环下的追加「不断音、不插队、不自动开播」：未做（入口无法触发）

- 能测的部分：把播放模式真的切到「单曲循环」（点播放条模式按钮 → 菜单里点「单曲循环」），`localStorage.player_playback_mode` 由 `"0"` 变为 **`"2"`**，并在整个观测窗口内保持；窗口期内《伤心太平洋》`CF652DD52EF0AC8B4449CB39FF04A7DD` 连续播放，音频 `currentTime` 从 `161.886046` 单调走到 `168.568885`（`paused:false`, `readyState:4`, src 不变），队列 491 未动 —— 说明单曲循环本身不打断。
- **缺的那一步**：这一项要验的是「在单曲循环下，通过插件入口**追加**一条后不断音」，必须先能触发插件那条「添加到播放列表」右键入口。实测打不开：
  1. 首页「每日推荐」的 `div.song-item` 行（`div.song-info > div.song-title`，如「因为了解」`(533,611)`）用**可信右键**（`Input.dispatchMouseEvent` 的 `mousePressed/mouseReleased button:right`）点击后，DOM 里只出现常驻容器（`app-header` / `player-container` / `moekoe-panel`），**没有任何上下文菜单**（`menuItems` 无「添加到播放列表」，`hasAddEntry=false`）。
  2. 队列抽屉（`.queue-popup`）里的行右键同样无菜单。
  3. 早期用合成 `MouseEvent('contextmenu')` 也打不开（合成事件被宿主忽略）。
- 结论：**未做（入口无法触发）**。本项「单曲循环下追加不切歌」的 UI 路径在本机真实客户端上无法走到，只保留了「单曲循环本身不断音」的旁证。追加语义本身在隔离夹具（`docs/validation/ordinary-queue-file-fixture.md`，ticket #2/#13）里已有断言，但那不是真实客户端证据，不拿来冒充。

### 9.2 断网失败路径【真】（发现产品缺陷，只记录不修）

脚本 `C:\Users\USER\.codex\scratch\moekoe-7d-cdp\f2-offline.mjs`：在**同一个 CDP 会话**里 `Network.enable` + `Network.emulateNetworkConditions({offline:true, latency:0, downloadThroughput:0, uploadThroughput:0})`（会话级设置，换连接即失效，所以必须同会话），再点面板列表 1 第 0 行（在线《伤心太平洋》），抓 9 秒，最后恢复在线。

- 插件侧结果：`data-view.effect = {kind:"play", hash:"CF652DD52EF0AC8B4449CB39FF04A7DD"}` —— 插件把这次播放判为**成功**；`listCounts [491,4,0,0,0]`（条目保留，符合"失败要保留条目"）。
- 但**记录被写脏**：`recordsAfter[0]` 从 `E5CC5B3EFAF927A85B97EDADD3266239` 变成 `CF652DD52EF0AC8B4449CB39FF04A7DD` —— 给一首根本没播起来的歌记了"当前曲"。
- 宿主侧事实：`current_song` 仍是上一首云盘 `3E00DF5DFB494158C17EB37370C15EC6`，`player_progress = "0"`，队列 491 —— **宿主实际没有切到那首歌**。Media 域在约 5 秒内出现**几十次** `playerCreated` → `kLoad http://fs.youthandroid2.kugou.com/...flac` → `kWebMediaPlayerDestroyed` 的循环（宿主自己在上游取流失败后反复重建播放器重试）。
- 结论：**断网时插件把失败报成 `play` 成功并写了列表记录**，违反规格 16/18「返回的 song 对象 ≠ 真正开播、不得把失败当成功」。这是**产品缺陷**，按父代理要求只记录不修，列入 §12 移交项。宿主的重建重试循环也一并记录（宿主行为，非插件）。

### 9.3 账号切换时宿主在途云盘请求仍开播：未做

不改账号数据、不登出真实账号是本票红线，因此没有做真实账号切换。该项在 `docs/validation/ordinary-queue-file-fixture.md` 的隔离夹具里已有结论（`ordinary-clear-host-pending`：插件无权取消已进入宿主的播放任务），本票如实记为**未做（会触碰真实账号数据，超出授权）**，并把该已知结论原样移交 §12。

---

## 10. 夹具前置下的条目级真机取证【真+构造前置】

### 10.1 为什么必须用夹具（这不是取证缺陷）

**v1 的插件列表永远不会自动出现 local/cloud 条目，这是入口规则与 `note()` 语义共同决定的，不是本票的取证缺陷。** 三条依据：

1. `docs/requirements/limited-v1-scope.md` 与 ADR 0004：只有**在线**歌曲有新的右键「添加到播放列表」入口，本地/云盘没有新入口。
2. `prototypes/version-adapter/adapter.mjs` 的 `note(index, song, lease)`：`const at = indexOfItem(...); if (at < 0) throw new Error('记录歌曲不在列表中')` —— 只能给"已在列表里的成员"写记录，绝不可能把一首新的本地/云盘歌写进列表。
3. 首次挂载的 `importQueue` 已消费（`imported.done = true`），且当时宿主队列 491 首全是在线。

因此要验「列表里的一条 local/cloud 记录 → 按 source 分发到宿主对应入口 → 真实开播」这条链，只能先把条目放进列表。按父代理 m00212 的授权与七条严格条件做，**只构造"条目怎么进的列表"这一步前置，音频/来源/hash 全部是真的**。

### 10.2 写入内容

- 目标：`chrome.storage.local` 的**唯一键** `moekoe-multi-playlist:lists`（插件自己的键），先整段备份到 `C:\Users\USER\.codex\scratch\moekoe-7d-backup\storage-lists-before-fixture.json`（61943 B，SHA-256 `07F7D7BDBF8351194496D915131B9267D301C47A56266008E1F403C41A207817`）。
- 只改 `accounts.<[REDACTED_ACCOUNT_ID]>.lists[1].items`（列表 2），**列表 1 的 491 首逐字节不动**，`records / active / imported / version` 不动。
- 四条条目，每条**严格四字段** `{hash, id, name, source}`（`list-store.mjs` 的 `entryShape` 用 `sameKeys` 精确比对，多一个字段就判损坏；`id` 必须等于 `hash`）：
  1. 本地：`hash=id=local_1780804189713-571zfd8y7o3:《丁 咔》/1-《丁 咔》-1080P 高清-AVC.aac`，`name=1-《丁 咔》-1080P 高清-AVC.aac`，`source=local`
  2. 云盘：`hash=id=3E00DF5DFB494158C17EB37370C15EC6`，`name=Lemon-《Unnatural》日剧主题曲-米津玄師-40602735.mp3`，`source=cloud`
  3. 在线：`hash=id=B47479970DDE5312419CE2DB6A854551`，`name=爱情码头`，`source=online`
  4. 在线：`hash=id=47E1B66648543854C417FD776DC15279`，`name=爱情码头`，`source=online`
- 前后对比（`backup-store.mjs` 读回）：写入前 `listCounts [491,0,0,0,0]`、`record0 E5CC5B3EFAF927A85B97EDADD3266239`；写入后 `listCounts [491,4,0,0,0]`、`record0` 未变 —— 列表 1 仍是 491。

### 10.3 写入过程踩的两个真坑（记下来给 #12）

1. `chrome.storage.local` 里这个键存的是**对象**不是字符串（`worker-bridge.txt:18-19` 的 `read/write` 直接存取对象；`list-store.mjs:95 checkRoot` 第一句 `if (!plain(value)) return { reason: '根数据不是对象' }`）。第一版写成字符串 → 面板 `data-view.output = "列表读取失败：已存数据损坏：拒绝写入"`，`listCounts/listRecords/current/browsing/playing` 全 null。改成写对象即恢复。
2. 把整段 JSON 塞进 argv → `spawnSync ... ENAMETOOLONG`。改成把表达式写文件、再 `node cdp.mjs worker evalfile <file>`（`cdp.mjs:93-98` 的 `evalfile` 对 worker 也生效）。
3. worker 空闲即退出（`ERR no extension service_worker target`）。可靠唤醒法：`worker-eval.mjs <exprFile> --reload` —— 先 reload 页面（内容脚本启动会唤醒 MV3 worker），再轮询 `/json/list` 抓 `type === 'service_worker'` 目标后求值。

### 10.4 条目级真机取证 · 本地条目【真+构造前置】

前置又加了一步（也是父代理 m00466 授权的真实点击）：先到宿主「本地音乐」页点一首**真实**本地歌 `1-《丁 咔》-1080P 高清-AVC.aac`，让宿主队列里有一条活的本地条目（`current_song.hash` 变成该 `local_…` hash，队列 491→492，progress 2.143086 真在播）。这样 `localSourceFact` 才能走 `state === 'file'` 分支。

随后从**插件面板**点列表 2 第 0 行（本地条目）：

- 渲染进程 console 14 行，首行 `[PlayerControl] 外部调用addLocalMusicToQueue: 1-《丁 咔》-1080P 高清-AVC.aac`，含 `[SongQueue] 创建本地音乐URL: blob:file:///55d4ed83-9a09-4c7d-9a6a-237937bcfe54`、`[PlayerControl] 设置音频源: <同 blob>`、`[AudioController] play事件: playing=true`、`[PlayerControl] 成功开始播放歌曲`、`[PlayerControl] 本地音乐播放成功: …`。
- Media 6 条：`kLoad url blob:file:///55d4ed83-…` → `kStarting` → `kPlaying` → `kDurationChanged 245.813566` → `BUFFERING_HAVE_ENOUGH` ×2 → `kPlay`；属性 `kAudioDecoderName FFmpegAudioDecoder`、`kAudioTracks` = `aac / 48000 / STEREO / Float 32-bit planar`、**`kTotalBytes 0x4e135b = 5116763`，与该文件在 IndexedDB 里的 `size` 精确相等**（证明解码的是磁盘上那个真文件）、`kBitrate 166524`、`kIsStreaming false`。
- 音频：`{paused:false, currentTime:32.115925, duration:245.813566, readyState:4, src:"blob:file:///55d4ed83-9a09-4c7d-9a6a-237937bcfe54"}`；宿主 `current_song` 仍是该本地 hash、progress 32.114322；队列仍 492（宿主 `addLocalMusicToQueue` 找到同 hash 行就**原地更新**，不新增）；面板 `current:1`（列表 2 成为当前列表）、`playing:true`、`currentSong.source:"local"`、`listRecords[1]` 写成该本地 hash，`listRecords[0]` 仍 `E5CC5B3E…` 未动。

### 10.5 条目级真机取证 · 云盘条目【真+构造前置】

从插件面板点列表 2 第 1 行（云盘条目）：

- console 14 行，含 `[PlayerControl] 外部调用addCloudMusicToQueue: Lemon-《Unnatural》…`、`[SongQueue] 获取云盘歌曲: 3E00DF5DFB494158C17EB37370C15EC6 …`、`[SongQueue] 获取到云盘音乐URL: http://musiccloundbssdlbig.kugou.com/202611161130/52fe11cb448bfcdaef43998782f69040/3e00df5dfb494158c17eb37370c15ec6`（路径段 = hash 小写，证明 `/user/cloud/url` 真解析）、`[AudioController] play事件: playing=true`。
- Media 6 条：`kLoad <云盘直链>` → `kStarting` → `kPlaying` → `kDurationChanged 255.51093` → `kPlay`；`mp3 / 44100 / STEREO / Signed 16-bit planar`、`kTotalBytes 0x5d9db0 = 6135216`、`kBitrate 192092`。
- 音频：`{paused:false, currentTime:28.941822, duration:255.51093, src:"<云盘直链>"}`；宿主 `current_song {id:493, hash:3E00DF5D…}`、progress 28.935172、队列 493（云盘分支在当前曲之后插入）；`listRecords[1]` 变成 `3E00DF5DFB494158C17EB37370C15EC6`。

### 10.6 与 §5/§6 的差别（别混为一谈）

§5、§6 证明的是「宿主自己的页面点本地/云盘歌能开播」；§10.4/§10.5 证明的是「**插件列表里的一条 local/cloud 记录 → 按 `source` 分发到宿主对应入口 → 真实开播**」这条完整链，这才是本票验收项 1 要的东西。

### 10.7 队列与存储的精确还原（逐位对齐）

- 队列：`restore-fixture-queue.js` 经 `document.querySelector('[id="app"]').__vue_app__.config.globalProperties.$pinia._s.get('MusicQueue')` 过滤掉那两条 hash、`id = i+1`、`setQueue` → `{removedCount:2, lenBefore:493, lenAfter:491}`；`queue-restored-fixture.txt` = **491 行 / 31842 B / SHA-256 `A4F3600F85F977767CD3B284698953F3FD93249911E208B8FE654CB4342AAE21`**，与 `queue-before-fixture.txt`、以及票初的 `queue-before.txt` **三者完全相同**。
- 插件存储：`node set-store.mjs ..\moekoe-7d-backup\storage-lists-before-fixture.json` 写回后读回 `counts [491,0,0,0,0]`、`list2 []`、`record0 E5CC5B3E…`；随后 `node backup-store.mjs ..\moekoe-7d-backup\storage-lists-final.json` 导出，`Get-FileHash` 两次比对：备份 `07F7D7BDBF8351194496D915131B9267D301C47A56266008E1F403C41A207817` = 还原后 `07F7D7BDBF8351194496D915131B9267D301C47A56266008E1F403C41A207817`，**61943 B 完全一致**。
- 说明：§9.2 的断网测试又把列表 1 的 `records[0]` 写成了 `CF652DD5…`，所以这次还原是**第二次**还原；上面的 SHA-256 就是第二次还原后的实测值。

### 10.8 夹具条目的点播被本地守卫拒绝：v1 从不调用 requestPermission（能力缺口）

在**没有**先让宿主队列出现一条活本地条目之前，从插件面板点列表 2 的第 0 行（本地条目）**完全播不起来**：

- 观测：`consoleCount 0 / mediaCount 0`（消息根本没到宿主），面板 `effect = {kind:'failed', reason:'no-record', error:'本地文件记录已不存在：宿主找不到这首歌的文件，请从本地音乐重新加入队列'}`。
- 根因链（源码）：
  - `prototypes/version-adapter/mv3-writable/capability-bridge.txt:12` 的 `LIMITS.hash = 64`，`:37 entry()` 要求 `text(value.hash, LIMITS.hash)`；而 `list-store.mjs:13` 的 `LIMITS.hash = 128` —— **两处 LIMITS 不一致**（见 §12 移交项）。真实本地 hash 是 `local_<folderId>:<相对路径>`，实测 22 首长度为 62/72/73/73/74/74/82/82/94/96/96/98/102/104/104/106/106/108/110/114/116/120，只有《丁 咔》那首是 62 ≤ 64。用 102 字符的《抽风了》点播时 `entry()` 返回 null → 面板 `hint = 播放失败：unsupported payload`、`effect = {kind:'failed', reason:null, error:'unsupported payload'}`。
  - 换用 62 字符的《丁 咔》后过了 payload 这一关，却卡在 `adapter.mjs:149 localSourceFact(hash, queue)`：宿主队列里没有该 hash 的活条目时，它退回 `localHandleRecord(hash)`（`adapter.mjs:78-80`：`LOCAL_DB='LocalMusicDB'`、`LOCAL_STORE='folderHandles'`、`LOCAL_KEY='localSong:'`），按 `localSong:<hash>` 去 `folderHandles` 找句柄；而 26 个 key 里 22 个是**旧格式** `localSong:<文件名>_<字节数>_<时间戳>`，只有 1 个是 `<full hash>` 格式 —— 找不到 → `reason:'no-record'`。
  - 即使键能对上，`localPlayGuard`（`adapter.mjs:93-99`）要求 `state === 'handle' && permission === 'granted'` 才放行；`permissionOf`（`adapter.mjs:108-113`）**只调 `handle.queryPermission`**，全仓 `requestPermission` 出现 **0 次**。实测 23 条 `localSong:` 句柄的 `queryPermission` 全是 `prompt`（granted 0 / denied 0）。
  - 对照实验：带 `userGesture:true` 主动调 `requestPermission({mode:'read'})` 能返回 `granted`，随后 `getFile()` 成功（`size 7918408`）。
- 结论：**这不是夹具缺陷，是 v1 从不请求权限（能力缺口）**。因此本票**不声称**「从插件面板点播本地条目」在真实客户端已通过；§10.4 的通过是在"宿主队列里已有该曲活条目 + 权限已被宿主自己打开过"的真实前提下取得的，条件写清、不夸大。

---

## 11. 未通过 / 不适用 / 未做 清单

| 项 | 状态 | 理由（一句话） |
| --- | --- | --- |
| 7.5 任务栏缩略图「下一首」 | 未通过（观测环境限制） | 悬停任务栏按钮后始终无 `TaskListThumbnailWnd`，前台被叠加层夺回，拿不到预览按钮；不能据此判产品缺陷 |
| 9.1 单曲循环下追加不切歌 | 未通过（入口无法触发） | 真实客户端上打不开在线歌曲的宿主右键菜单（首页行/队列行/合成事件三种都试过），走不到"追加"这一步 |
| 7.6 实体媒体键 | 不适用 | ASAR 中 `MediaNextTrack/MediaPreviousTrack/MediaPlayPause/MediaStop` 计数全 0，宿主未接管系统媒体键 |
| 8.4 同列表跨来源同 hash 三选 | 不适用 | 用户账号内不存在跨来源同 hash 的真实歌曲对（本地 hash 结构上不可能等于 MD5；online∩cloud 已查 60/164 交集 0），不伪造 hash 就构造不出来 |
| 7.7 原生「下一首播放」内部待播 | 未做 | 需用户手工介入宿主菜单且属宿主内部行为，插件不介入；移交 #12 |
| 9.3 账号切换在途云盘请求 | 未做（超出授权） | 会触碰真实账号数据；隔离结论见 `ordinary-queue-file-fixture.md` |
| 6.6 云盘登录失效路径 | 未做（超出授权） | 不改账号数据/不登出真实账号就无法让 `/user/cloud/url` 返回非 1 |

## 12. 移交项（给 #12 的矩阵）

1. **断网时把失败报成成功并写列表记录**（§9.2，高优先）：`effect.kind='play'` + `records[0]` 被改写为未真正开播的 hash，违反规格 16/18。
2. **两处 `LIMITS.hash` 不一致**（§10.8，高优先）：`capability-bridge.txt:12` = 64，`list-store.mjs:13` = 128；真实本地 hash 大多 62–120 字符，>64 的直接 `unsupported payload`。
3. **v1 从不调用 `requestPermission`**（§10.8）：`permissionOf` 只 `queryPermission`，全仓 `requestPermission` 0 次；23 条本地句柄权限全是 `prompt` → `localPlayGuard` 永远不放行。
4. **`localHandleRecord` 的键格式混杂**（§10.8）：22/26 个 key 是旧格式 `localSong:<文件名>_<字节数>_<时间戳>`，1 个是 `<full hash>` → `no-record`。
5. **面板 `data-view` 是快照、滞后一拍**（§4.4/§5.8）：`playing/currentSong` 要等下一次面板操作才刷新，不能当作失败判据。
6. **宿主 `setQueue` 是否停音频不确定**（§5.7 vs §6.4）：B 之后停、C 之后没停，两次读数相反，只记录不下结论。
7. **云盘 164 首未穷举**（§8.4）：`/user/cloud` 带 `timestamp` 仍返回空 list、`RecycleScroller` 多实例未定位正确实例，只拿到首屏 8 行与前 60 行。
8. **缩略图/托盘复测方法**（§7.4/§7.5）：托盘可按 `find query="MoeKoe"` 取 `NotifyItemIcon` 中心点后 `rclick` 得到真菜单；缩略图需要能维持 DWM 悬停的环境（无叠加层抢前台）。
9. **宿主自带失败重试循环**（§9.2）：断网时宿主在 ~5 s 内反复 `playerCreated → kLoad → kWebMediaPlayerDestroyed`，属宿主行为，插件未介入。

## 13. 收尾状态（真实客户端与环境）

- 真实客户端：取证结束后优雅退出（`Ctrl+Q`），`Get-Process -Name 'MoeKoe Music'` = **0**；插件目录 `%APPDATA%\moekoemusic\extensions\moekoe-multi-playlist\` **保留安装**（6 个文件，未卸载）。
- 宿主队列：491 首，`queue-final.txt` 491 行 / 31842 B / SHA-256 `A4F3600F85F977767CD3B284698953F3FD93249911E208B8FE654CB4342AAE21`，与票初 `queue-before.txt` 完全一致（首《伤心太平洋》、尾《彩虹天堂》）。
- 插件存储：已还原到夹具前的 61943 B / SHA-256 `07F7D7BD…`，`listCounts [491,0,0,0,0]`。
- 账号：仍是 `[REDACTED_ACCOUNT_ID]`（`[REDACTED_NICKNAME]`），未切换、未登出。
- 播放模式：测试中曾切到单曲循环 `"2"`，结束后已还原为原来的 `"0"`。
- 备份与回滚：`C:\Users\USER\.codex\scratch\moekoe-7d-backup\`（46 文件 / 883224 B，含 `MANIFEST-sha256.txt` 与 `RESTORE.md` 可照抄恢复命令）；最短回滚 = 删除 `extensions\moekoe-multi-playlist` 一个目录即可，**不要**删 `Local Extension Settings\doiejbiaefndbbonfdbfgiefgalocnhk\`。

## 14. 测试记录

跑前已确认 `MoeKoe Music` / `electron` 进程数均为 0；`MOEKOE_TEST_ELECTRON` 指向复制运行时 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe`；按 #13 的规矩先把本仓库 `prototypes/version-adapter/test/mv3-electron.cjs` 逐字节复制到 `<副本>\resources\app\index.cjs`（两侧 SHA-256 都是 `72788F304BF534D09654C9159CAC757A50748A389FD77D55AB79D288DBDA69CB`，否则 preflight 会抛 `Refresh the isolated test entry before running`）。

在 `prototypes/version-adapter` 下执行 `npm run test:all`：

```text
ℹ tests 259
ℹ pass 246
ℹ fail 0
ℹ skipped 13
ℹ duration_ms 171775.1933
exit code 0
```

与 #13 基线（259 / 246 / 0 / 13）完全一致；13 项 skip 全部是 `mv3-session.test.mjs` 的 `retiredPending`（插件待播功能已取消，场景保留为历史记录），与本票无关。本票只改文档，未动产品代码。

---

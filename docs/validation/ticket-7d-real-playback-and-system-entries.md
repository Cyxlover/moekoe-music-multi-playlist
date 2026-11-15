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

（§4 起为 A–F 逐项验证，见后续提交。）

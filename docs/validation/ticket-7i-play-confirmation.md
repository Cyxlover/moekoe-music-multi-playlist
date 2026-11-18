# #18（7i）播放确认：只认「在出声」的正向证据

## 1. 票据与范围

- 票据：#18「7i 播放确认只认『在出声』的正向证据」，父票 #7。
- 工作树：`C:\Users\USER\.codex\worktrees\moekoe-ticket-18\MoeKoe Music plugin`；分支 `implement/ticket-18`；基线 `553e8ee`（`integration/multi-playlist` 当时的 tip，含 #15/#16 的合并）。实现提交 `abfd112`。
- 一句话：`confirmStarted` 原来只证明「宿主认为自己在播」（`snapshot.current` 等于目标歌），证明不了「用户在听」。本票把判据换成**正向的在出声证据**——`playing === true` 且播放位置在两次采样之间严格递增——并让失败原因进到面板可见文案。
- 本票**不**启动、不操作真实客户端；不碰 `E:\酷狗音乐概念版\`；不 push、不建 PR、不做 `gh` 写操作。
- 本票**不动**记录语义：`adapter.mjs` 的 `commitPlay`/`beginPlay`、`list-store.mjs`、`adoptQueue` 一族、`worker.js`、`manifest.json` 的 `matches`/`permissions` 全部原样。

## 2. 现场（#16 的 7g §C 第 11 项）

`docs/validation/ticket-7g-real-client-round.md` §C.2（真机，`c-offline-leg.json`）：

> - 面板 `data-view` 的 `currentSong` **全程仍是** `给我一点温柔 / B5E47ED8…`；`error` 全程 `null`；`hint` 只有空串。
> - `<audio>`：`P,0,0,0` → `P,0,0,4`（错误码 4，媒体源不可用），`currentTime` 始终 `0` ⇒ **从未真正播放**。
> - 存储 diff **只有 3 条**：`.doc.records[0].hash` / `.id` / `.name` 被改成了那首没播起来的歌。

同文 §C.4 已经指出本票要补的缺口：

> - `prototypes/version-adapter/mv3-writable/isolated.js:190 confirmStarted(item)` 的判据是 `capability('snapshot')` 里的 `snapshot.current` 与目标 `hash + source` 相同（`:183 sameSong`）。
> - 隔离用例 `isolated-panel.test.mjs` 的 `playAcceptedOnly` 夹具里 `snapshot.current` **不变**，所以那条用例仍然绿：它证明的是「宿主收下但快照不动 → 报失败」，覆盖不到「宿主收下且快照动了，但媒体流打不开」。

根因（源码核对，见 §3.4 的偏移）：宿主的 `currentSong` 是**乐观**写——`SongQueue.addSongToQueue` 在 `await` 取音频地址**之前**就把 `hash/playHash/name/author` 写进当前曲（bundle 偏移 ~413631）。所以「当前曲 == 目标」可以在一点声音都没有的情况下成立。

违反的决策（`docs/requirements/multi-playlist-issue-spec.md`）：

> 16. 既有三来源播放包装可能在解析成功前暂停音频，且返回歌曲对象不等于实际开播。……必须验证完整状态及失败恢复，不能只检查返回值……

> 18. 插件保留条目并显示可理解的失败状态；覆盖断网、鉴权、文件丢失及权限失效，**不伪报开播成功**。

## 3. 只读核对：播放位置从哪里读

### 3.1 结论

`PlayerControl.expose({...})` 上**没有任何**播放位置字段。位置改从宿主**自己持久化**的 `localStorage['player_progress']` 读——那是宿主 `audio.currentTime` 的 200ms 节流镜像，只读一个键，不订阅、不包装、不写宿主。

核对对象：`E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar` 内 `dist/assets/index-8oha73DT.js`（853914 B，抽出后 SHA-256 `5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee`，与 `dist/BUILD.sha256` 一致）。ASAR 全程只读，只做抽取。下面所有「偏移」是该 bundle（LF、UTF-8）的**字节偏移**，可用 `indexOf` 直接定位；同时给出可 `grep` 的原文片段，因为偏移会随宿主版本变化而失真。

### 3.2 `PlayerControl.expose({...})` 的 11 个键（偏移 553449）

`grep -o 't({playing:le,pause:'` 命中 1 处：

```
），t({playing:le,pause:()=>{Tn()},addSongToQueue:async(e,t,n,r)=>{…
```

11 个键按出现顺序：

| # | 键 | 说明 |
| --- | --- | --- |
| 1 | `playing` | Vue ref `le`（内部状态） |
| 2 | `pause` | `() => { Tn() }` |
| 3 | `addSongToQueue` | 在线来源 |
| 4 | `addLocalMusicToQueue` | 本地来源 |
| 5 | `addLocalPlaylistToQueue` | 本地歌单 |
| 6 | `getPlaylistAllSongs` | `_t` |
| 7 | `addPlaylistToQueue` | `vt` |
| 8 | `addToNext` | `gt` |
| 9 | `addCloudMusicToQueue` | 云盘来源 |
| 10 | `addCloudPlaylistToQueue` | 云盘歌单 |
| 11 | `currentSong` | Vue ref `z`（**乐观**写） |

**没有** `currentTime`、**没有** `progress`、**没有** `audio`、**没有** `duration`。`prototypes/version-adapter/adapter.mjs:46` 的形状校验至今只要求其中 4 个函数，本票没有放宽或收紧它。

一处**容易误判**的地方，先说清：同文件偏移 532469 附近确有 `audio:F`，但那不是暴露面——

```
…}},200)}),{playing:le,isMuted:ue,volume:de,changeVolume:fe,audio:F,playbackRate:pe,…}=P
```

这是 `PlayerControl` 自己的 `setup` 里对宿主内部组合式函数 `P`（音频控制器返回值）的**解构**，`F` 是那个 `new Audio` 元素；`t({...})` 才是 expose 调用，它只挑了 §3.2 表里的 11 个键，`audio` 没进暴露面。所以「expose 上有 audio」是误读。

### 3.3 音频元素不在 DOM 里

```
function Tw({onSongEnd:e,updateCurrentTime:t}){let n=new Audio;n.crossOrigin=`anonymous`;…}
```

（偏移 ~397700）元素只被赋给内部变量、绑定事件，**从不 `appendChild`**。因此 `document.querySelector('audio')` 在真实客户端取不到——这也是 7g 真机轮用 CDP Media 域、而不是查 DOM 的原因。

### 3.4 位置：`localStorage['player_progress']`

宿主把 `audio.currentTime`（秒，浮点字符串）自己落到这个键上。四处写入 + 一处读取，全部核对过：

| 作用 | 偏移 | 原文片段 |
| --- | --- | --- |
| 节流写入（**位置来源**） | 532469 | `localStorage.setItem(`player_progress`,F.currentTime)},200)` |
| 启动恢复 | 551010 / 551057 | `t&&localStorage.getItem(`player_progress`)){let e=localStorage.getItem(`player_progress`);F.currentTime=e,console.log(`[PlayerControl] 恢复播放进度:`,e)` |
| 在线取址成功时归零 | 416259 | `if(l&&localStorage.setItem(`player_progress`,0),t.queue.findIndex(e=>e.hash===a)===-1)` |
| 云盘取址成功时归零 | 418713 | `if(l&&localStorage.setItem(`player_progress`,0),t.queue.findIndex(e=>e.hash===i)===-1)` |
| 本地取址成功时归零 | 524068 | `a&&localStorage.setItem(`player_progress`,0);let p=t.queue.findIndex(…)` |

写入点的宿主上下文（偏移 ~532300 起的同一个表达式）：

```js
P = Tw({ onSongEnd: M, updateCurrentTime: ne(() => { … localStorage.setItem(`player_progress`, F.currentTime) }, 200) })
```

即：`AudioController`（`Tw`）在 audio 的 `timeupdate` 上回调，回调被 `ne(fn, 200)` 节流 200ms，末尾把当时的 `F.currentTime` 写进这个键。同一回调还驱动进度条（`He.value = u.value / F.duration * 100`）和系统媒体会话（`lt.updatePositionState(F.currentTime, F.duration, Dn.value)`）。

于是「位置在递增」在这个键上只有一个来源：`timeupdate` 在真实前进。换歌时宿主把它写成 `0`，播完/暂停不再前进。

**读法（`prototypes/version-adapter/mv3-writable/capability-bridge.txt:70-77`）**：

```js
const position = () => {
  try {
    const raw = window.localStorage.getItem('player_progress');
    if (typeof raw !== 'string' || raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch { return null; }
};
```

读不到（键不存在、空串、非数字、`localStorage` 本身不可用）一律回 `null`。**绝不拿 0 冒充「在放」**：0 和「没读出来」必须能区分，否则半断网下那首从未开始的歌会拿到 0 → 0「不递增」被当成正常采样，或者反过来把 0 当成正在播放的证据。

`capability-bridge.txt:78-84` 的 `summary()` 因此多一个 `position` 字段：

```js
const summary = host => ({
  accountId: host.account().id,
  queue: host.rawQueue().map(entry => describeSong(entry)),
  current: current(host),
  playing: unref(host.player.playing) === true,
  position: position()
});
```

`position()` 回 `null` 也有一个现成用例：`test/capability-limits.test.mjs` 在 `vm` 里跑真生成物 `capability-main.js`，那个沙箱 `window` 没有 `localStorage`，靠 `try/catch` 回 `null` 才不炸。

### 3.5 为什么不用进度条 DOM

`div.progress` 的 inline `width: He+'%'`（`He = u.value / F.duration * 100`，`u.value = F.currentTime`）由**同一个**回调驱动，信息量严格少于 `player_progress`（先除以 `duration` 再乘 100，再被浏览器取整成布局像素），且依赖选择器命中一个会被重渲染的节点。既然目标键就在同一行代码里，没有理由绕道 DOM。

### 3.6 旁证

`docs/validation/ticket-7d-real-playback-and-system-entries.md` #10 一节记录过 `player_progress` 在真实客户端当时冻结在 `0.976735`——键存在、单位是秒、值不前进就是没在放，与本节的读法一致。

## 4. 判据设计（`mv3-writable/isolated.js`）

### 4.1 采样与预算

| 常量 | 值 | 理由 |
| --- | --- | --- |
| `PLAY_CONFIRM_INTERVAL_MS` | 200 | 与宿主写位置的节流周期同量级；比它更快只会反复读到同一个值 |
| `PLAY_CONFIRM_SPAN_MS` | 600 | 两次采样至少要跨过 3 个写入周期，才排除「刚好在边界上读到同一个快照」 |
| `PLAY_CONFIRM_BUDGET_MS` | 5600 | 28 次采样 × 200ms。与 §9.2 的 7 秒观察窗同量级，用户不会感到明显等待 |
| `PLAY_CONFIRM_SAMPLES` | 28 | `Math.floor(BUDGET / INTERVAL)`，由预算推导，不写死第二个数字 |

**为什么不用 `Date.now()` 量跨度**：每轮循环都真的 `await delay(INTERVAL)`，所以 `attempt × INTERVAL` 是实际跨度的**下界**。拿标称值当跨度只会更保守（真实跨度只会更长），也不可能因为时钟漂移/系统睡眠把一次没出声的播放判成出声。

### 4.2 判据（`isolated.js:205-228`）

```js
const confirmStarted = async item => {
  let base = null;
  let sawTarget = false;
  let sawPlaying = false;
  for (let attempt = 0; attempt <= PLAY_CONFIRM_SAMPLES; attempt += 1) {
    if (attempt > 0) await delay(PLAY_CONFIRM_INTERVAL_MS);
    if (closed) return { started: false, why: 'closed' };
    let snapshot = null;
    try { snapshot = await capability('snapshot'); } catch { continue; }
    if (!snapshot || snapshot.ok !== true) { base = null; continue; }
    if (!sameSong(snapshot.current, item)) { base = null; continue; }
    sawTarget = true;
    if (snapshot.playing !== true) { base = null; continue; }
    sawPlaying = true;
    const at = typeof snapshot.position === 'number' && Number.isFinite(snapshot.position) ? snapshot.position : null;
    if (at === null) { base = null; continue; }
    const waited = attempt * PLAY_CONFIRM_INTERVAL_MS;
    if (base === null || at < base.at) { base = { at, waited }; continue; }
    if (at > base.at && waited - base.waited >= PLAY_CONFIRM_SPAN_MS) return { started: true };
  }
  return { started: false, why: sawTarget ? (sawPlaying ? 'position' : 'playing') : 'current' };
};
```

- **三个条件同时成立才算成功**：`current` 是这首、`playing === true`、位置严格递增且跨度 ≥ 600ms。少一个都不算。
- **位置回退就重取基准**（`at < base.at`）：宿主换歌时把键写回 `0`，或者用户拖了进度条往回。重取基准的代价只是"再等 600ms"，绝不会让一个没出声的播放被误判成功。
- **`playing !== true` 也清掉基准**：播放中途被暂停再恢复，之前那段递增不能拿来凑跨度。
- 采样本身失败（`snapshot.ok !== true`、能力层抛错）也清基准，继续数预算——不从失败里提取任何"进度"。
- 位置读成 `null`（宿主没写、或读不到）时**不算递增**，也不当成 0。

### 4.3 失败原因（`isolated.js:188-193`、`242-245`）

```js
const NOT_STARTED = {
  current: '当前曲一直没切到这首',
  playing: '宿主报告的状态不是在播放',
  position: '播放位置没有推进',
  closed: '面板已卸载，没能确认'
};
…
const confirmation = await confirmStarted(item);
if (!confirmation.started) {
  return { kind: 'failed', reason: 'not-started', error: '宿主没有真正开始播放：' + (NOT_STARTED[confirmation.why] || NOT_STARTED.position) };
}
return { kind: 'play', hash: item.hash };
```

`why` 取「最后一步走到的位置」，所以失败句说的是**哪一步没成**，不是一个笼统的"超时未确认"。面板侧无需改动：`paint()` 本来就把 `view.effect.error` 拼进 `hint.textContent`（`'播放失败：' + error`），`box.dataset.view` 里同时保留完整 `effect` 对象；本票只换了 `error` 的措辞，没有新增 CSS 类名，`panel.css` 未改。

## 5. 改动清单

| 文件 | 改动 |
| --- | --- |
| `prototypes/version-adapter/mv3-writable/capability-bridge.txt` | 新增 `position()`（70-77 行）并在 `summary()` 里加 `position` 字段（78-84 行） |
| `prototypes/version-adapter/mv3-writable/capability-main.js` | 由 `node mv3-writable/build-main.mjs` 重建，不手改 |
| `prototypes/version-adapter/mv3-writable/isolated.js` | 常量 184-186、`NOT_STARTED` 188-193、`confirmStarted` 205-228、`perform` 的确认分支 242-245 |
| `prototypes/version-adapter/test/isolated-panel.test.mjs` | 夹具加 `playingNow`/`spot`/`sample()`/`stallPlay`（`panel()` 签名与 `answer()`）；新增两条用例（535、578 行） |

手写源 `isolated.js` 不进 `build-isolated.mjs`，本次未动 `isolated-lists.mjs`/`list-store.mjs`/`adapter.mjs`/`menu-lists.mjs`，故没有重跑 `build-isolated.mjs`。`package.json` 未改（没有新增测试文件）。

## 6. 夹具与新用例

### 6.1 两个形状

`test/isolated-panel.test.mjs` 的假 MAIN 现在维护三样状态：`playingNow`（宿主报告的播放状态）、`spot`（播放位置，秒）、`stalled`（是否"报了在放但一声不响"）。每被 `snapshot` 采样一次，`sample()` 就把 `spot` 加 0.3——相当于 `timeupdate` 在真实前进；`stalled` 为真时位置冻住不动。

| 形状 | 夹具开关 | 宿主行为 |
| --- | --- | --- |
| A（本票重点） | `stallPlay: true` | `play` 返回 ok，`current` 立刻改成目标歌，`playing` 报 `true`，**位置一动不动** |
| B | 默认 | `play` 返回 ok，`current` 改成目标歌，`playing` 报 `true`，位置每次采样 +0.3 |

已有用例 `a play the host accepted but never started is reported as a failure, not a success`（`playAcceptedOnly`）保持不变，它覆盖的是更早的形态（`current` 都不动）。

### 6.2 红：把修复 stash 掉，形状 A 判成了成功

```
git stash push -m "ticket-18 fix (for red run)" -- prototypes/version-adapter/mv3-writable/isolated.js prototypes/version-adapter/mv3-writable/capability-bridge.txt
node --test --test-name-pattern="playback position" test/isolated-panel.test.mjs
```

```
✖ a host that flips the current song but never moves the playback position is a failure (12.1456ms)
✔ a host whose playback position really advances is confirmed and the record is committed (6.4312ms)
ℹ tests 2
ℹ pass 1
ℹ fail 1

test at test\isolated-panel.test.mjs:535:1
✖ a host that flips the current song but never moves the playback position is a failure (12.1456ms)
  AssertionError [ERR_ASSERTION]: 位置没动就是没出声，不许报成功

  'play' !== 'failed'

      at TestContext.<anonymous> (…/test/isolated-panel.test.mjs:563:10)
    actual: 'play',
    expected: 'failed',
```

这就是 7g §C 第 11 项的复现：旧判据在「`current` 已经是目标歌、`playing` 也是 true、位置一点没动」时返回 `{kind:'play'}`，`commitPlay` 照写 `records`/`current`。红得准——失败点在 `effect.kind`，不是别的地方。

**形状 B 在修复前是绿的**（上面第二行 `✔`）。这要如实说：旧判据只看 `current`，所以它把"真出声"和"假出声"都判成功，形状 B 不是它的反例。形状 B 的价值是**回归保护**——它盯着新判据别把成功路径也一起否掉。为了证明它不是永远绿的摆设，做一次变异：只把跨度常量改成远超预算

```
(Get-Content isolated.js -Raw) -replace 'const PLAY_CONFIRM_SPAN_MS = 600;','const PLAY_CONFIRM_SPAN_MS = 60000;'
```

```
✔ a host that flips the current song but never moves the playback position is a failure (11.8221ms)
✖ a host whose playback position really advances is confirmed and the record is committed (5.9022ms)
  AssertionError [ERR_ASSERTION]: 真的出声了才判成功
  + actual - expected
    {
  +   error: '宿主没有真正开始播放：播放位置没有推进',
  +   kind: 'failed',
  +   reason: 'not-started'
  -   hash: 'B',
  -   kind: 'play'
    }
      at TestContext.<anonymous> (…/test/isolated-panel.test.mjs:595:10)
```

即：把判据调到没有播放能通过时，形状 B 立刻红。变异已还原（`PLAY_CONFIRM_SPAN_MS = 600`，见 §5 的提交）。

### 6.3 绿：修复在场

```
node --test test/isolated-panel.test.mjs
…
✔ a host that flips the current song but never moves the playback position is a failure (6.7187ms)
✔ a host whose playback position really advances is confirmed and the record is committed (4.0829ms)
…
ℹ tests 34
ℹ pass 34
ℹ fail 0
ℹ duration_ms 274.178
```

形状 A 断言了什么（`test/isolated-panel.test.mjs:535`）：

- `effect.kind === 'failed'`、`reason === 'not-started'`；
- `effect.error === '宿主没有真正开始播放：播放位置没有推进'`——指名道姓是位置没动，不是笼统超时；
- 这句中文**在面板可见文案里**：`named(ui.box, '宿主没有真正开始播放：播放位置没有推进')` 有命中，且 `view.hint === '播放失败：宿主没有真正开始播放：播放位置没有推进'`；
- `JSON.stringify(ui.doc())` 整份存档、`lists[1].items`、`records`、`current`、宿主队列**逐字节不变**；
- `pauses` 为空（不许靠暂停掩盖没开播），原来在放的那首 `playing` 仍是 `true`。

形状 B 断言（`:578`）：`effect` 深等于 `{kind:'play',hash:'B'}`、`hint` 为空、`current === 1`、`records[1]` 深等于 `online('B','B')`、`plays` 深等于一条投放记录。即**只有真的出声才落记录、才提交当前列表**。

## 7. `test:all`

环境：`MOEKOE_TEST_ELECTRON=C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe`；跑前把 `test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`（SHA-256 `043797F2FF133AC135076AB7B6A8FEF38403D39D8287725F87813E4EABF1F4A2`，与源文件一致）；`E:\` 上的真实客户端进程照旧运行，未启动、未操作、未按路径杀；复制运行时无进程占用。

```
ℹ tests 300
ℹ suites 0
ℹ pass 287
ℹ fail 0
ℹ cancelled 0
ℹ skipped 13
ℹ todo 0
ℹ duration_ms 177002.0355
```

- 287 + 13 = 300，**0 fail**。
- 13 个 skip 全部是 `test/mv3-session.test.mjs` 的 `retiredPending`（`skip: '用户已取消插件待播，保留历史证据但停止实验'`，`:994`）：995-1005 共 11 条、1013-1014 共 2 条。与"用户已取消待播"的范围决定一致，不是本轮新增的跳过。
- `isolated.js` 的判据改动**没有**让任何 Electron 场景变红：`ordinary-*`、`lists-*`、`native-*`、`writable-*` 全部通过。夹具 `serve.mjs` 默认 `tone` 约 1.2 秒（`longTone` 约 8 秒，`:78` 的场景清单用它），本轮担心过"1.2 秒的音在 600ms 确认窗内自然结束并自动切下一首"会让确认采样到下降沿，实测 0 fail，该风险未触发（真机上仍是已知限制，见 §9）。

## 8. 生成物与安装包

### 8.1 `capability-main.js` 与源码同步

判据一律用 `git hash-object`（工作树 `core.autocrlf=true`，磁盘 SHA-256 无意义）。

| 文件 | 改前 blob（`553e8ee`） | 改后 blob（`abfd112`） |
| --- | --- | --- |
| `mv3-writable/capability-bridge.txt` | `ca7b409e6b53b12e0a7d57db4066660e5bf65151` | `959128865f0f5a7a13911609be8748d7abf51316` |
| `mv3-writable/capability-main.js` | `2d963b3780e7c3e23822164d92c1095411a44db0` | `fdbb8a23ce8423cad7f2206827d8ad59bca67301` |
| `mv3-writable/isolated.js` | `418dd20a39f5bb03f60788d5e2949295759be9e7` | `6e8cc10b5a3f7a824f7efd22bf2fe9bc44985044` |

**「生成物 = 源码」**：提交后重跑 `node mv3-writable/build-main.mjs`，`git status --porcelain` 输出为空——重新构建的字节与已提交的完全一致；同时 `git hash-object mv3-writable/capability-main.js` 与 `git rev-parse HEAD:prototypes/version-adapter/mv3-writable/capability-main.js` 都是 `fdbb8a23ce8423cad7f2206827d8ad59bca67301`。

### 8.2 重打包

旧包 `C:\Users\USER\.codex\scratch\moekoe-package\r7f-b\moekoe-multi-playlist-1.0.0.zip`（#15 的产物，57991 B）改名为 `moekoe-multi-playlist-1.0.0-before-7i-fix.zip` 留档；新包按 `node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package` 生成。

```
zip:    C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip
bytes:  59555
sha256: 7922119a6d6460d1c26ec7899de533ac7af55672ed7252b02dc64f39c3404df5
```

`node verify-package.mjs <zip>` → `ok: true`，`errors: []`。六个条目与 `HEAD` 的 git blob **逐字节相同**（把 ZIP 展开后，与 `git cat-file blob HEAD:<path>` 的原始字节 `Buffer.equals` 比较；`build-package.mjs` 已把工作树的 CRLF 归一成 LF，所以包内字节 = blob 字节，这也是 `test/package.test.mjs:96` 一直盯的性质）：

| 条目 | 字节 | git blob | sha256（包内 = blob） |
| --- | --- | --- | --- |
| `manifest.json` | 783 | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` | `fb53bdd25529e644a4e5df18d5cd9f25f466b28b0144a521ca9dc26e63bc1766` |
| `panel.css` | 12037 | `dbc51102960e11badc156e5eed67ae515f4df22a` | `1e9ae40661565165760b518c5b4a1279cad364de29a00a8cb2db85acb9bea4db` |
| `worker.js` | 24129 | `0a8f89c02d643b2ae5b20f73828c045695a4dc01` | `43bd86b0e6695607000c3553510d2eccf504649851b68819d16e85db53517eaa` |
| `lists-bundle.js` | 70837 | `62ec81cf963575889dfbd6c94703395693aa2366` | `0bd82c1c4acf054f60ad3706dd2c26736fa420c83d825f6dc918318def444e0a` |
| `isolated.js` | 36066 | `6e8cc10b5a3f7a824f7efd22bf2fe9bc44985044` | `835f7ad596b7eba97cb9f5d678181abca5055713292b3951e9392118afa5a969` |
| `capability-main.js` | 25888 | `fdbb8a23ce8423cad7f2206827d8ad59bca67301` | `2341950121a980d334c08930930f45f9228549172346ef9d21159a9358041577` |

包比 #15 的产物（57991 B）大 1564 B，全部来自这三处源码改动，没有新增文件、没有新增 CSS。

## 9. 已知限制与边界

1. **这是隔离证据，不是真机结论。** 本文所有判断来自 `node --test`（`isolated-panel.test.mjs` 的假 MAIN + 真生成物的 `capability-limits.test.mjs`）与真实 Electron 夹具跑**真 1.7.2 bundle** 的 `mv3-session`/`mv3-electron` 场景。**真机复验（真实客户端、真实断网、真实短音）由后续真机轮做**——尤其 7g §C 第 11 项的现场必须重跑一次，才算这条缺陷关闭。
2. **`player_progress` 是 200ms 节流后的近似值**，不是当前瞬间的 `currentTime`。600ms 跨度要求跨过至少 3 个写入周期就是为了吃掉这个粗粒度；代价是最快也要 ~600ms 才能判成功（旧判据最快一拍就能返）。
3. **用户拖动进度条会让位置跳变**。往**前**拖会更快满足判据（此时确实在出声，可接受）；往**后**拖会触发"位置回退 → 重取基准"，结果是判成功更晚，甚至可能耗尽预算报 `播放位置没有推进`。这是一个已知的误判方向：**只会更晚，不会更早**，不会把没出声的判成功。
4. **短音风险**：宿主若在 600ms 内播完一首（自然结束 → 自动切下一首），采样可能看到位置归零、`current` 换人，从而判失败。本轮 Electron 场景（默认 1.2 秒音）实测 0 fail，风险未触发；真机上"极短音"仍可能误报失败。真机轮应专门确认一次，若成立，再考虑把跨度判据改成"同一首歌内、位置递增过的最大差值"。
5. **位置与 `current` 不同源**：位置来自宿主持久化的键，`current` 来自 Vue ref。两者在同一帧内不保证一致（换歌瞬间可能读到新 `current` + 旧位置）。判据用"位置回退就重取基准"覆盖了这个窗口——它降低的是成功率，不是正确性。
6. **`playing` 仍然只是宿主自己的声明**，本票没有推翻它（也无法推翻）：真正的证据是位置。`playing === true` 只是把"宿主自己都没说在放"这种更明确的情况提前排除，好让失败句说得更准。
7. 位置只读一个键：不订阅 `storage` 事件、不包装 `setItem`、不写宿主。宿主改了这个键名或单位（秒 → 毫秒），判据会退化成"永久失败"（位置读不到 → `null` → 不递增），**不会**退化成假成功——这是刻意的失败方向。

## 10. 本票没做的事

- 没有改 `adapter.mjs` 的 `commitPlay`/`beginPlay` 与记录语义；没有改 `list-store.mjs`、`adoptQueue` 一族、`worker.js`、`manifest.json`。
- 没有改 `panel.css`（失败文案复用既有 `moekoe-panel__hint`，无需新类名）。
- 没有改 `package.json`（没有新增测试文件，两条用例加在既有 `test/isolated-panel.test.mjs` 里）。
- 没有启动、操作真实客户端；没有对 `E:\酷狗音乐概念版\` 做任何写操作（ASAR 只读抽取到仓库外）；没有 push/PR/`gh` 写操作。
- 没有做真机复验（见 §9.1）。

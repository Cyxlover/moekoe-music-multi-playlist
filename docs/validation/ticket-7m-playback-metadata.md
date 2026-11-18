# #22（7m）播放时把真实歌手与封面交给宿主

## 1. 用户现场与本票范围

用户在真实客户端（#7d 之后的一轮人工试用）发现：**从插件的播放列表点播之后，宿主的播放条与播放页把歌手显示成 `fixture`，封面显示成宿主自己的默认占位图**。同一现象也出现在右键菜单「添加到播放列表」之后——因为那条路径同样走 `addSongToQueue`。

- 用户明确要求：**插件自己的面板不需要显示歌手/封面**，只要宿主这两个页面正常显示。所以本票**不碰面板渲染**（`isolated.js`、`panel.css` 一字未改），也不改插件的列表条目 schema。
- 用户另外提出想做「在原软件基础上添加队列」（用宿主原播放列表面板 + `addPlaylistToQueue` 整体替换），已决定**先按最小修复做一版**，架构重做另议。**本票只做最小修复。**
- 本票**未**启动、未操作真实客户端；未 push、未建 PR、未做任何 `gh` 写操作；未改 `E:\酷狗音乐概念版\`。

现场 `fixture` 的确切来源（改前 `prototypes/version-adapter/mv3-writable/capability-bridge.txt`，三处硬编码）：

| 位置（改前行号） | 改前原文 | 落到宿主的哪个字段 |
| --- | --- | --- |
| `:105` 菜单「添加到播放列表」 | `await host.player.addSongToQueue(target.hash, target.name, '', 'fixture');` | 第 4 参 → `author`=`fixture`，第 3 参 → `img`=空串（默认占位图） |
| `:115` 从插件列表在线点播 | `if (chosen.source === 'online') { await host.player.addSongToQueue(chosen.hash, chosen.name, '', 'fixture'); ... }` | 同上 |
| `:138` 云盘点播 | `await host.player.addCloudMusicToQueue(chosen.hash, chosen.name, '', 0, '');` | 第 3 参 `author`=空、第 4 参 `timelen`=0、第 5 参 `img`=空 |

## 2. 宿主签名（源码核对，标偏移）

宿主 `dist/assets/index-8oha73DT.js`（1.7.2 锁定版本）：

偏移 **413631**（在线队列入口）：

```js
addSongToQueue: async (a, o, s, c, l=!0, u='', d=[]) => { …
  n.value.author=c, n.value.name=o, n.value.img=s, n.value.hash=a, n.value.playHash=a, …
  window.electron.ipcRenderer.send('set-tray-title', o+' - '+c);
```

偏移 **417984**（云盘队列入口）：

```js
addCloudMusicToQueue: async (i,a,o,s,c,l=!0) => { …
  n.value.author=o, n.value.name=a, n.value.hash=i, n.value.img=c, …
```

即：**在线入口第 3 参是封面 `img`、第 4 参是歌手 `author`；云盘入口第 3 参 `author`、第 4 参 `timelen`、第 5 参 `img`**。传 `''` 与 `'fixture'` 就原样落到 `currentSong`（播放条与播放页读它）与托盘标题上。

字段名有两种，都要认：

- 宿主队列条目的封面字段是 `img`（#7d 真机 dump 的条目形状：`{id, hash, name, img, author, timeLength}`；云盘条目另带 `url`、`isCloud`）。
- **在线原始歌曲对象**的封面字段是 `cover`，形如 `https://…{size}.jpg`，宿主自己用 `cover.replace('{size}', 480)` 补尺寸。

## 3. 修法

### 3.1 取元数据：只读、字段级独立降级

`capability-bridge.txt:73-94` 新增三个取值器和 `metadata(host, hash)`：

```js
const coverOf = value => {
  if (!value || typeof value !== 'object') return undefined;
  if (typeof value.img === 'string' && value.img !== '') return value.img;
  if (typeof value.cover === 'string' && value.cover !== '') return value.cover.replace('{size}', 480);
  return undefined;
};
const authorOf = value => value && typeof value.author === 'string' && value.author !== '' ? value.author : undefined;
const timeOf = value => value && typeof value.timeLength === 'number' && Number.isFinite(value.timeLength) && value.timeLength > 0 ? value.timeLength : undefined;
// 三个字段各自独立降级：队列条目缺封面时，同 hash 的 currentSong 还能补上；都没有就是 undefined。
const metadata = (host, hash) => {
  const found = { author: undefined, img: undefined, timeLength: undefined };
  const take = value => { … };
  const same = value => Boolean(value) && typeof value === 'object' && (value.hash || value.FileHash) === hash;
  try { for (const item of host.rawQueue()) if (same(item)) take(item); } catch { /* 队列读不到就只用 currentSong */ }
  try { const item = unref(host.player.currentSong); if (same(item)) take(item); } catch { /* 读不到就不传 */ }
  return found;
};
```

**降级顺序（票面第 6 条）**：

1. `host.rawQueue()` 里 `(value.hash || value.FileHash) === hash` 的条目——取它的 `img`／`cover`／`author`／`timeLength`；
2. 队列里没有（或该条缺某个字段）→ 同 hash 的 `unref(host.player.currentSong)`；
3. 两处都没有 → **不传该字段**（`undefined`），由宿主走它自己的默认分支：`img` 回宿主默认图、`author` 留空由宿主 UI 显示默认文案、`timelen` 走宿主自己的兜底。

关键点是**三个字段各自独立降级**，不是整条记录二选一：队列条目有 `author` 但没封面时，`author` 用队列的、`img` 继续去 `currentSong` 里找。全部读取都包在 `try/catch` 里，读不到就当没有——**绝不编占位符**（不是 `''`、不是 `'fixture'`、不是 `0`）。

### 3.2 三处调用改成传真实值

```js
// 菜单追加（:133-140）
const meta = metadata(host, target.hash);
await host.player.addSongToQueue(target.hash, target.name, meta.img, meta.author);

// 在线点播（:148-152）
const meta = metadata(host, chosen.hash);
await host.player.addSongToQueue(chosen.hash, chosen.name, meta.img, meta.author);

// 云盘点播（:174-176）
const cloudMeta = metadata(host, chosen.hash);
await host.player.addCloudMusicToQueue(chosen.hash, chosen.name, cloudMeta.author, cloudMeta.timeLength, cloudMeta.img);
```

参数位置严格按第 2 节的签名：在线是 `(hash, name, img, author)`，云盘是 `(hash, name, author, timelen, img)`。

### 3.3 为什么本地入口不动（票面第 5 条）

`addLocalMusicToQueue(song)` 那条分支（`capability-bridge.txt:153-171`）**一字未改**：宿主自己会用 `qO(coverBlob)` 与 `file` 现算封面，插件的职责只是把「它自己已经有的东西」交回去（内存里的活条目含它的 `File`，或刚验过权限的句柄）。**插件不许自己造 `blob:` URL**，也没有在本地分支上调用 `metadata()`。

### 3.4 没动的东西（票面第 7、8 条）

- **只读**：`metadata()` 只调 `host.rawQueue()`（本来就返回浅拷贝）与 `unref(host.player.currentSong)`。不写宿主、不订阅、不包装、不加 `MutationObserver`。
- **播放语义零改动**：#18 的 `PLAY_CONFIRM_*` 位置递增确认、账号代次校验（`isSameAccount`）、`kind:'failed'`／`'not-started'`／`'stale-account'` 归一等全部原样。diff 里这三段没有任何行变化。
- **未改**：`adapter.mjs`（含 `hostSong` 返回形状与 `describeSong`）、`list-store.mjs` 的条目 schema（仍是 `hash,id,name,source` 四字段，**本票不做 v1→v2 迁移**）、`isolated.js`、`panel.css`、`manifest.json`、`isolated-lists.mjs`、`worker-bridge.txt`、`worker.js`、`test/mv3-electron.cjs`。
- **`summary(host)` 形状未变**：`queue: host.rawQueue().map(entry => describeSong(entry))` 原样保留，面板不依赖显示字段。

## 4. 契约变更：`local-cloud-sources.test.mjs` 那条精确字段断言

### 4.1 改前（基线 `a4c509d`，`test/local-cloud-sources.test.mjs:54-69`）逐字

```js
test('the persisted description round-trips through the host object and carries nothing else', () => {
  const cases = [
    [{ source: 'local', id: 'LOCAL_A', hash: 'LOCAL_A', name: 'local A' }, ['hash', 'isLocal', 'name']],
    [{ source: 'cloud', id: 'CLOUD_B', hash: 'CLOUD_B', name: 'cloud B' }, ['hash', 'isCloud', 'name']],
    [{ source: 'online', id: 'ONLINE_C', hash: 'ONLINE_C', name: 'online C' }, ['hash', 'name']]
  ];
  for (const [entry, keys] of cases) {
    const shape = hostSong(entry);
    assert.deepEqual(Object.keys(shape).sort(), keys, entry.source + ' 交给宿主的只有来源标记、hash 与名字');
    assert.deepEqual(describeSong(shape), entry, '往返必须还原出同一条描述');
    const text = JSON.stringify(shape);
    assert.equal(text.includes('blob:'), false);
    assert.equal(text.includes('handle'), false);
    assert.equal(text.includes('file'), false, '绝不把 File 带进可恢复数据');
  }
});
```

### 4.2 改后（本票 `8ed59e4`）逐字

循环体**一行未改**，只在同一个 `test()` 内、循环之后**追加**一段：

```js
  // #22（7m）：显示用的歌手与封面是**播放时**从宿主队列/currentSong 只读取来的临时值，
  // 不进持久化描述。宿主对象只带身份（来源标记 + hash + 名字），所以列表存下来、
  // 换账号、换版本之后仍能重建同一条身份；真实 author/img 由 bridge 的 metadata() 在
  // 点播/追加那一刻现取现用，取不到就不传，让宿主走默认分支。
  for (const entry of cases.map(([e]) => e)) {
    const shape = hostSong(entry);
    for (const key of ['author', 'img', 'cover', 'timeLength']) {
      assert.equal(Object.hasOwn(shape, key), false, entry.source + ' 的持久化描述不该带显示字段 ' + key);
    }
  }
```

### 4.3 为什么这是契约变更，不是放宽

1. **原来的三条 `deepEqual(Object.keys(shape).sort(), keys)` 一条没动、一个字符没松**——「交给宿主的只有来源标记、hash 与名字」这条**仍然逐字成立**。若是放宽，删的应该是这条；实际删的是零。
2. 追加的断言方向是**收紧**，不是放松：原断言约束的是「键集合等于这三个」，从集合论上已经蕴含「不含 `author`／`img`」。新增的 12 条 `hasOwn` 断言在今天的 `hostSong` 上是**冗余为真**的——它的价值是把「显示元数据不进持久化描述」这条**设计意图**从「恰好没多写」变成**显式契约**，一旦有人日后往 `hostSong` 里塞 `img` 就会立刻红。
3. 也就是说：**产品行为没有变化**（`hostSong` 一字未改，`adapter.mjs` 不在本票改动范围内），变的只是测试**表达**的范围——原来的措辞读起来像「宿主对象不许带任何多余东西」，现在明确拆成两件事：
   - **身份**（来源标记 + hash + 名字）走持久化，跨账号、跨版本可重建；
   - **显示元数据**（author／img／cover／timeLength）**只在播放那一刻现取现用**，永不落盘。
4. 这个拆分正是本票修复的根据：如果显示字段进了持久化描述，`metadata()` 就没有存在必要（直接读持久化描述即可），而那样会把「用户当时看到的封面」冻结进磁盘——换版本后封面 URL 失效、换账号后串号。所以「显示元数据不落盘」是本票**要求**的契约，不是本票**放宽**的后果。

### 4.4 新增断言的非空证明

`hasOwn` 断言在当前形状上恒真，因此必须证明它**不是永真式**——把一个污染形状喂给同样的断言：

```text
A. 当前 hostSong 形状通过新断言: {"hash":"ONLINE_C","name":"online C"}
B. 污染形状被判红（证明断言非空）: persisted 不该带 author
   true !== false
```

改前改后的 `git diff` 只有 `1 file changed, 10 insertions(+)`——**零删除**。

## 5. 三条新用例的红→绿

新用例文件：`prototypes/version-adapter/test/playback-metadata.test.mjs`（7 条）；共用 vm 夹具抽到 `test/bridge-harness.mjs`（原 `capability-limits.test.mjs` 的 `bootBridge` 原样搬出，三条既有用例逻辑未动，只是 import 改了）。

### 5.1 绿（HEAD 含修复，`node --test test/playback-metadata.test.mjs`）

```text
✔ 在线点播把宿主队列里那一首的真实歌手与封面交给 addSongToQueue (6.9804ms)
✔ 菜单「添加到播放列表」的追加路径同样带真实歌手与封面 (1.3001ms)
✔ 云盘点播把 author / timelen / img 三个真实值交给 addCloudMusicToQueue (1.6519ms)
✔ 队列条目只有在线原始对象的 cover 模板时按宿主自己的规则补 480 尺寸 (1.1546ms)
✔ 队列里没有这一首时退到同 hash 的 currentSong，仍不编占位符 (1.0437ms)
✔ 队列与 currentSong 都没有这一首时不传该字段（undefined），不拿空串或占位符冒充 (1.06ms)
✔ 产品代码里不再出现 fixture 占位符（模板与生成物都要 0） (0.1629ms)
ℹ tests 7
ℹ pass 7
ℹ fail 0
```

### 5.2 红（把产品代码两文件退回基线 `a4c509d` 后同一命令）

```text
✖ 在线点播把宿主队列里那一首的真实歌手与封面交给 addSongToQueue (7.8322ms)
✖ 菜单「添加到播放列表」的追加路径同样带真实歌手与封面 (2.0631ms)
✖ 云盘点播把 author / timelen / img 三个真实值交给 addCloudMusicToQueue (1.7692ms)
✖ 队列条目只有在线原始对象的 cover 模板时按宿主自己的规则补 480 尺寸 (1.4954ms)
✖ 队列里没有这一首时退到同 hash 的 currentSong，仍不编占位符 (1.3161ms)
✖ 队列与 currentSong 都没有这一首时不传该字段（undefined），不拿空串或占位符冒充 (1.459ms)
✖ 产品代码里不再出现 fixture 占位符（模板与生成物都要 0） (0.2517ms)
ℹ tests 7
ℹ pass 0
ℹ fail 7
```

逐条断言差异（同一次运行）：

```text
AssertionError [ERR_ASSERTION]: 第 3 参是封面 img
  actual: '',   expected: 'https://img.example/cover/480.jpg'          ← 在线点播：封面是空串

AssertionError [ERR_ASSERTION]:
  actual: '',   expected: 'https://img.example/cover/480.jpg'          ← 菜单追加：封面是空串

AssertionError [ERR_ASSERTION]: 第 3 参是歌手 author
  actual: '',   expected: '真歌手'                                      ← 云盘点播：作者是空串

AssertionError [ERR_ASSERTION]:
  actual: '',   expected: 'https://img.example/480.jpg'                ← cover 模板没补 480

AssertionError [ERR_ASSERTION]:
  actual: '',   expected: 'https://img.example/cover/480.jpg'          ← currentSong 兜底没生效

AssertionError [ERR_ASSERTION]: 封面交给宿主的默认分支
  actual: '',   expected: undefined                                     ← 该不传时传了空串

AssertionError [ERR_ASSERTION]: capability-bridge.txt 里还有 fixture
  actual: 4,    expected: 0                                             ← 静态防回归
```

红→绿的命令完全相同（`node --test test/playback-metadata.test.mjs`），唯一变量是 `mv3-writable/capability-bridge.txt` 与 `mv3-writable/capability-main.js` 两文件回退到基线。测试文件与实现文件是分开提交的（`8bd2370` 测试先落、`7b53880` 实现后落），所以「先红后绿」在提交序上也可查。

## 6. `fixture` 计数为 0 的证明

```text
bridge fixture count = 0
main   fixture count = 0
```

对应静态用例（`playback-metadata.test.mjs:97-101`）同时检查模板与生成物：

```js
assert.equal((bridgeTemplate.match(/fixture/g) || []).length, 0, 'capability-bridge.txt 里还有 fixture');
assert.equal((mainSource.match(/fixture/g) || []).length, 0, 'capability-main.js 里还有 fixture（重跑 build-main.mjs）');
```

注意：改前模板里 `fixture` 的出现是 **4 次**（两处调用 + 两处注释里的证据文档文件名 `ordinary-queue-file-fixture.md`）。注释里的文件名也算产品代码，一并改成 `ordinary-queue-file-*.md`。测试夹具里的 `fixture` 字样（历史用例的注释、`test/mv3-electron.cjs` 的路径）**不在产品代码里**，未清也不该清。

## 7. 生成物、全量测试与打包

### 7.1 生成物（`git hash-object` 比对，不用磁盘 SHA-256）

工作树是 CRLF，磁盘 SHA-256 会与 blob 差几十字节，所以一律用 `git hash-object`（带 clean 过滤）与 `HEAD:` 的 blob 比：

```text
                       基线 a4c509d                              HEAD (7b53880 之后)
capability-bridge.txt  959128865f0f5a7a13911609be8748d7abf51316  61ca7c62878c5b6290b805e910d035232ed85f96
capability-main.js     fdbb8a23ce8423cad7f2206827d8ad59bca67301  a8c7a003f4c84f96d931d89e55202850a1f612f9
```

一致性证明：

```text
worktree bridge hash-object: 61ca7c62878c5b6290b805e910d035232ed85f96
HEAD     bridge blob:        61ca7c62878c5b6290b805e910d035232ed85f96
worktree main   hash-object: a8c7a003f4c84f96d931d89e55202850a1f612f9
HEAD     main   blob:        a8c7a003f4c84f96d931d89e55202850a1f612f9
```

中途还验证了**重建幂等**：`git checkout HEAD --` 两文件后重跑 `node mv3-writable/build-main.mjs`，`git hash-object` 仍是 `a8c7a003f4c84f96d931d89e55202850a1f612f9`（重跑不改字节）。

### 7.2 `npm run test:all`（唯一全份入口，前台，`timeoutMs` 600000）

跑前准备（票面第 4 条）：

- 确认无 `MoeKoe Music`／`electron` 进程占用复制运行时：`Get-CimInstance Win32_Process` 按 `ExecutablePath` 前缀筛 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime`，**结果为空**。
- 机器上另有 5 个 `MoeKoe Music` 进程，`ExecutablePath` 全是 `E:\酷狗音乐概念版\MoeKoe Music\MoeKoe Music.exe`（真实客户端，非复制运行时），**未动**。
- `Copy-Item -Force` 本工作树 `test/mv3-electron.cjs` → `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧 SHA-256 相等：
  `C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`（src = dst）。
- `$env:MOEKOE_TEST_ELECTRON = 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'`。

数字：

| 轮次 | tests | pass | fail | skip | 结论 |
| --- | --- | --- | --- | --- | --- |
| 基线（集成树 `a4c509d`） | 310 | 297 | 0 | 13 | 票面给定 |
| 本票第 1 次 | 317 | 303 | **1** | 13 | 一条偶发红，见 7.3 |
| 本票第 2 次（干净） | **317** | **304** | **0** | **13** | +7 条新用例，其余未回归 |

317 = 310 + 7（新文件 7 条）；304 = 297 + 7；skip 与 fail 的基线不变。

### 7.3 如实记录：本票期间观察到一次套件内时序抖动

第 1 次 `test:all` 有一条红：

```text
✖ the writable extension injects into the production-shaped file:// main window and round-trips
  the capability layer and the worker (23273.0849ms)
  AssertionError [ERR_ASSERTION]: 第二次整份替换没有重新弹出选取器：
  {"reopenError":"Timed out waiting for diagnostic session"}
      at sessionTest (file:///…/test/mv3-session.test.mjs:505:14)
```

处理与判断：

- 单条重跑（`--test-name-pattern="round-trips the capability layer"`）**3.3 秒绿**；
- 第 2 次全量 `fail 0`；
- 该用例走的是「整份替换 → 选取器重开」的驱动器路径，本票**未触碰** `test/mv3-electron.cjs` 的驱动器、也未触碰 `mv3-session.test.mjs`、`isolated-lists.mjs`、`adapter.mjs` 的队列替换/选取器逻辑（本票只改 `capability-bridge.txt` 的元数据取值与三处调用参数）。
- 因此判定为**套件内时序抖动，与本票改动无因果关系**。**如实记录，不声称已根除**；也没有为了让这条变绿而改超时或改夹具（那样会把问题藏起来）。

### 7.4 打包

旧包先改名留档（存档到构建输出目录之外，避免混进新包目录）：

```text
C:\Users\USER\.codex\scratch\moekoe-package-archive\moekoe-multi-playlist-1.0.0.baseline-a4c509d.zip
62397 B / DEB5B6B6986C91BE8FBF82970FFBE7C6DF2D53E3BBDA408E37741151E6EF7C2D
```

（与票面记录的旧包字节、SHA-256 逐字相同。）

新包 `node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package`，**连跑两次**：

```text
run1: bytes 63351  sha256 7bef1c10a443aae936c9c7dacb8b169ce70bb6e35ca01364cf3f7c87d963f11a
run2: bytes 63351  sha256 7BEF1C10A443AAE936C9C7DACB8B169CE70BB6E35CA01364CF3F7C87D963F11A
```

两次一致（ZIP 可复现；`package.test.mjs` 的「两次构建字节完全一致」也在 `test:all` 里绿）。

`node verify-package.mjs`：`ok: true`、`errors: []`、`topDir: "moekoe-multi-playlist"`、6 个条目、`bytes: 63351`。

### 7.5 六条目与 `git cat-file blob HEAD:` 逐字节比对

| 条目 | 包内字节 | git blob（`HEAD:prototypes/version-adapter/mv3-writable/…`） | 逐字节相同 |
| --- | --- | --- | --- |
| `manifest.json` | 783 | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` | 是 |
| `panel.css` | 12037 | `dbc51102960e11badc156e5eed67ae515f4df22a` | 是 |
| `worker.js` | 24129 | `0a8f89c02d643b2ae5b20f73828c045695a4dc01` | 是 |
| `lists-bundle.js` | 72476 | `d0c8808e8b6fb73f83263c6e133d1d7b4919f491` | 是 |
| `isolated.js` | 41864 | `3d3abad85714bea55e53179f0ce0ff68e5364c1b` | 是 |
| `capability-main.js` | 28733 | `a8c7a003f4c84f96d931d89e55202850a1f612f9` | 是 |

比对方式：`Expand-Archive` 解出包内六文件，`git cat-file blob HEAD:<path> > tmp` 取 LF 原始字节，两侧 `ReadAllBytes` + `SequenceEqual`，再各自算 SHA-256 对照（六条 SHA-256 全部两侧相等）。

### 7.6 新旧包对照：本票只改了一个运行时文件

| 条目 | 旧包字节 | 新包字节 | 字节完全相同 |
| --- | --- | --- | --- |
| `manifest.json` | 783 | 783 | 是 |
| `panel.css` | 12037 | 12037 | 是 |
| `worker.js` | 24129 | 24129 | 是 |
| `lists-bundle.js` | 72476 | 72476 | 是 |
| `isolated.js` | 41864 | 41864 | 是 |
| `capability-main.js` | 25888 | **28733** | 否（本票唯一改动的运行时文件） |

包体增大 954 B（62397 → 63351），全部来自 `capability-main.js` 的 +2845 B，其余五个文件字节不变——与「本票只改 `capability-bridge.txt` 及其生成物」的边界一致。

## 8. 证据分级

- **【源码确认】** 宿主 `addSongToQueue`／`addCloudMusicToQueue` 的参数位置（偏移 413631／417984）；封面字段的两种命名（队列条目 `img`、在线原始对象 `cover` + `{size}` 模板）；宿主队列条目的真实形状（#7d 真机 dump）。以上均为读源码/读真机 dump 得出，未在本票内重新运行。
- **【隔离】** 本票新增的 7 条用例证明：**交给宿主的实参是真实值**（第 3/4 参顺序正确、云盘三参顺序正确、`cover` 模板补 480、队列未命中退到 `currentSong`、两处都没有时传 `undefined`）。vm 里的宿主是桩，被调用的桥代码是真的、被测的是**生成物** `capability-main.js`。
- **【未验证】** **「真实客户端里宿主的播放条与播放页把歌手与封面显示正确」本票未验证。** 本票按票面边界不启动、不操作真实客户端；这一条必须由后续真机轮（另派）补证：真实客户端上从插件列表点播在线/云盘各一首，看播放条与播放页的歌手文字与封面图是否为该曲目的真实值、托盘标题是否为「歌名 - 歌手」。**在真机轮给出证据之前，不得声称用户现场的显示缺陷已修复。**
- **【未验证】** 降级分支（队列与 `currentSong` 都没有该 hash）在真实客户端上会呈现成什么样（宿主默认图／默认文案）——本票只证明了「传 `undefined`」，没有真机截图。

## 9. 已知限制

1. **宿主队列里本来就没有封面的歌**：`coverOf` 会返回 `undefined` → 宿主走它的默认占位图。这是**正确**的降级（票面第 6 条），不是缺陷；用户会看到的仍是默认图，但歌手名会是真实的。
2. **云盘条目缺 `timeLength`**：`timeOf` 要求「有限正数」，缺失或 `0` 都返回 `undefined`，宿主自己兜底。改前固定传 `0`，改后对「本来就没有时长」的条目等价（宿主侧同样是 0/默认），对「有时长」的条目才真正改善。
3. **本地歌的 `blob:` 由宿主生成**：本地分支一字未改，插件不造 `blob:` URL；宿主用 `qO(coverBlob)` 与 `file` 现算。所以本地歌的封面正确性取决于宿主，与本票无关。
4. **`currentSong` 兜底有前提**：只有当前正在放的那一首 hash 相同才有用。别的歌正在放时，队列里又没有目标歌，就落到第 3 级（不传）。
5. **元数据是「播放那一刻」的快照**：队列条目里的 `img` 之后若被宿主改写，`currentSong` 里留下的是旧值。本票不订阅、不刷新，符合票面第 7 条的只读约束。
6. **`hostSong`／`describeSong` 的形状未变**，插件的列表与面板照旧只认身份（`hash,id,name,source`），所以**插件自己面板里仍然不显示歌手与封面**——这正是用户要求的范围。

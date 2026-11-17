# 7t2 本地来源判定补上宿主自己的 `local_` 前缀兜底（票 #29）

- 票据：[#29](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/29)「本地来源判定缺宿主自带的那条兜底」。
- 分支：`implement/ticket-29`（工作树 `C:\Users\USER\.codex\worktrees\moekoe-ticket-29\MoeKoe Music plugin`）。
- 基线：`d471fd9`（Merge #26）。
- 本票提交：`f690bef`（先红的用例）→ `289a098`（修复 + 重拼生成物）→ 本文档提交。
- 改动面：`adapter.mjs`（1 处判定）、`capability-main.js` / `lists-bundle.js`（build 脚本重拼，未手改）、`test/local-cloud-sources.test.mjs`（新增 4 个用例）、本文档。`worker.js` 重跑 build 后字节不变（blob 相同）。

## 1. 一句话与现场

宿主 bundle `@385797` 判本地歌的来源写的是两半：

```js
c = e => !!e?.isLocal || String(e?.hash || '').startsWith('local_')
```

本仓库 `prototypes/version-adapter/adapter.mjs` 的 `describeSong` 只有前半（只看 `isLocal`）。
于是「队列里那条本地歌丢了 `isLocal` 标记、只剩 `local_` 开头的 hash」时，它会被判成**在线歌**：
身份变成 `online:<hash>`，用户点自己列表里的这首本地歌就找不到条目，还会走错播放入口
（在线的 `addSongToQueue` 分支，而不是宿主的本地 `rk()` 路径）。本票把宿主那条兜底补齐。

## 2. 改动前

`adapter.mjs:576`（基线）：

```js
const source = song.isLocal ? 'local' : song.isCloud ? 'cloud' : 'online';
```

## 3. 改动后

`adapter.mjs:576-583`（现在）：

```js
// 本地判定与宿主一致：宿主 bundle 里是
// `!!e?.isLocal || String(e?.hash || '').startsWith('local_')`（@385797），
// 只认 isLocal 会让「只带 local_ hash、丢了标记」的本地队列条目落到在线分支走错播放入口。
// 在线歌的 hash 是 32 位十六进制，不可能以 local_ 开头，所以这条兜底不会误伤在线歌；
// 云盘仍只看 isCloud，不跟着这条兜底走。
const source = song.isLocal || String(song.hash || '').startsWith('local_')
  ? 'local'
  : song.isCloud ? 'cloud' : 'online';
```

只改这一句。`describeSong` 的其它部分（已知描述的原样归一、身份取值规则、错误抛出）与
`isCloud` 的判定一个字都没动；`list-store.mjs` 的 `classifyQueue` 判的是「两次观测的队列差分」，
与来源分类无关，也没动。

## 4. 三处语义核对

| 位置 | 现在的写法 | 与本票的关系 |
| --- | --- | --- |
| `adapter.mjs:581-583`（`describeSong`） | `song.isLocal \|\| String(song.hash \|\| '').startsWith('local_') ? 'local' : song.isCloud ? 'cloud' : 'online'` | 判定本体，与宿主 bundle `@385797` 的两半一致；本地在前，云盘、在线依次兜底 |
| `mv3-writable/capability-main.js:179-181`（重拼后；grep `startsWith('local_')` 可定位） | 同一句，一字不差 | 生成物，由 `node mv3-writable/build-main.mjs` 从 `adapter.mjs` + `capability-bridge.txt` 重拼；**没有手改**。重拼前该句在 `:174`，加了注释后降到 `:179` |
| `adapter.mjs:557-562`（`hostSong`） | `entry.source === 'local'` → `{ isLocal: true, hash, name }` | **不冲突**：`hostSong` 把本地描述写成 `isLocal: true`，`describeSong` 的第一半（`isLocal`）当场命中，前缀判定根本轮不到；反过来，`hostSong` 产出的三种形状里没有任何一种会被新判定改写来源（本地 → `isLocal:true`；云盘 → `isCloud:true` 且 hash 是 32 位十六进制；在线 → 无标记且 hash 是 32 位十六进制） |

顺带核过：`lists-bundle.js`（`build-isolated.mjs` 也从 `adapter.mjs` 拼 `describeSong`）同样重拼，
diff 只有这 9 行；`worker.js`（`build-worker.mjs`）重跑后 blob 不变，说明它不含这段判定。

## 5. 红 → 绿

新增 4 个用例写在既有的 `test/local-cloud-sources.test.mjs`（该文件已在 `package.json` 的
`test` 与 `test:all` 两个清单里，所以没有新文件、也不需要改清单）：

1. `{hash:'local_x_1_2', name:'x'}`（**没有** `isLocal`）→ `source:'local'`；
2. 往返：`describeSong(hostSong(describeSong({hash:'local_x_1_2'})))` 仍是同一条本地描述；
3. 反向防误伤：`{hash:'FC2FBAE2A1B2C3D4E5F60718293A4B5C'}`（32 位十六进制、无 `isLocal`）→ 仍 `online`；
4. 云盘不变：`{hash:'abc123', isCloud:true}` → 仍 `cloud`。

### 5.1 红（`f690bef`，只加用例、未改判定）

```
✖ a queue entry whose hash starts with local_ counts as local even without the isLocal flag (1.3364ms)
✖ a local_ prefixed entry stays local after the host round-trip (0.341ms)
# tests 20
# pass 18
# fail 2
# skipped 0
```

失败原文（用例 1）：

```
  actual: { source: 'online', id: 'local_x_1_2', hash: 'local_x_1_2', name: 'x' },
  expected: { source: 'local', id: 'local_x_1_2', hash: 'local_x_1_2', name: 'x' },
```

失败原文（用例 2）：

```
AssertionError [ERR_ASSERTION]: 先确认原始判定是本地
'online' !== 'local'
```

用例 3、4 此时已经是绿的（`18 = 16 个既有用例 + 用例 3 + 用例 4`）。

**与票面的偏差（如实记录）**：票面预期「1 红 3 绿」，实际是**2 红 3 绿**。
原因是用例 2 的往返也依赖同一处判定：`describeSong` 现在给的是 `online`，
`hostSong` 于是产出 `{hash:'local_x_1_2', name:undefined}`，再 `describeSong` 还是 `online`，
所以「往返之后仍是 local」不可能在修复前成立。要让它修复前变绿，只能把断言弱化成
「两次判定一致」（`online→online` 也满足），那就不锁行为、失去意义。因此**保留强断言**，
把红数据如实写成 2 红。这是用例设计使然，不是修复打得不准。

### 5.2 绿（`289a098` 之后）

```
# tests 20
# pass 20
# fail 0
# skipped 0
```

## 6. 变异验证

两次变异都在 `adapter.mjs` 上手工做，跑完立即从备份还原（还原后再次确认 20/20 全绿）。

### 变异 A：只去掉 `|| String(song.hash || '').startsWith('local_')`

```
not ok 6 - a queue entry whose hash starts with local_ counts as local even without the isLocal flag
not ok 7 - a local_ prefixed entry stays local after the host round-trip
# tests 20
# pass 18
# fail 2
# skipped 0
```

正是期望的形状：用例 1、2 变红，用例 3（32 位十六进制仍在线）、用例 4（云盘仍云盘）仍绿 ——
两个新反向用例单独就能锁住「不会顺手改坏在线/云盘」这件事。

### 变异 B：把改动的整句（含注释，共 8 行）删掉

```
not ok 1 - a local queue entry is identified by its host hash, never by its file or its temporary url
not ok 2 - two local songs with the same name but different hashes stay two different entries
not ok 3 - the same hash from two sources stays two distinguishable descriptions
not ok 4 - a cloud entry is identified by its hash because queue cloud objects carry no fileid
not ok 5 - a song without any stable identity is refused instead of guessed
not ok 6 - a queue entry whose hash starts with local_ counts as local even without the isLocal flag
not ok 7 - a local_ prefixed entry stays local after the host round-trip
not ok 8 - a 32-hex online hash is still online, not caught by the local_ prefix
not ok 9 - a cloud entry is still cloud regardless of the local_ fallback
not ok 10 - the persisted description round-trips through the host object and carries nothing else
# tests 20
# pass 10
# fail 10
```

即 `describeSong` 里 `source` 变成未声明标识符，凡走到来源判定的用例全部抛 `ReferenceError`
（10 红），剩下的 `localPlayGuard`/`isSameAccount`/本地句柄那半仍是 10 绿。这条变异说明：
新用例不是「只认字符串」，判定缺失时它们会红，不会假绿。

## 7. 全份 `npm run test:all`

环境与前置（跑前逐项核过）：

- `$env:MOEKOE_TEST_ELECTRON = 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'`（缺它会明确失败，不静默跳过）。
- `Copy-Item prototypes/version-adapter/test/mv3-electron.cjs → C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧 SHA-256 **相等**：`C42407CCC43786A6799523C164CDF37AAF598C51C0136EADB34936F1C869D347`（135544 B）。
- `MoeKoe Music` / `electron` 进程占用复制运行时数量 **0**。`E:\酷狗音乐概念版\` 上的真实客户端进程照旧在跑，未启动、未连接、未操作、未按路径杀。
- 前台执行（`timeoutMs` 1800000），未用后台任务。

数字：

```
ℹ tests 337
ℹ pass 324
ℹ fail 0
ℹ cancelled 0
ℹ skipped 13
ℹ todo 0
ℹ duration_ms 184194.7365
```

墙钟 184.7 s。基线（#26 之后、本票之前）是 333 项，本票新增 4 项 → 337；13 项 skip 是既有
的、需要真实客户端的用例，与本票无关。

一次**没有** `MOEKOE_TEST_ELECTRON` 的试跑曾出现 51 红（`Set MOEKOE_TEST_ELECTRON to the isolated
runtime copy` + `lists-bundle.js 与源文件不一致`），据此发现 `build-isolated.mjs` 也从
`adapter.mjs` 拼 `describeSong`，于是补跑了 `npm run build:isolated` / `npm run build:worker`。
这不是假失败被忽略，而是生成物确实需要同步重建：`lists-bundle.js` 的 diff 只有本票那 9 行，
`worker.js` 重建后 blob 与改动前完全相同。

## 8. 生成物 blob（`git hash-object`，LF blob，不用磁盘 SHA-256）

本仓库 `core.autocrlf=true`，工作树是 CRLF，所以一律用 git 的 LF blob 对比：

| 文件 | 改动前（`f690bef`） | 改动后（`289a098`） |
| --- | --- | --- |
| `mv3-writable/capability-main.js` | `a8c7a003f4c84f96d931d89e55202850a1f612f9` | `d406c423bb719caff288aa4baa88fa2d4eb3cfac` |
| `mv3-writable/lists-bundle.js` | `d0c8808e8b6fb73f83263c6e133d1d7b4919f491` | `1dd6a9a794290b25aec29a9ab93c461ddcf99ce0` |
| `mv3-writable/worker.js` | `0a8f89c02d643b2ae5b20f73828c045695a4dc01` | `0a8f89c02d643b2ae5b20f73828c045695a4dc01`（未变） |
| `adapter.mjs` | `22b798b6c9661d6e1a99d8e2d46e9ed9977115d3` | `38c4b31e6ed277008f03c96b733e77fda5218f33` |

`capability-main.js` 与工作树现状一致：`git hash-object prototypes/version-adapter/mv3-writable/capability-main.js`
= `d406c423bb719caff288aa4baa88fa2d4eb3cfac`，与 HEAD blob 相同。
`package.test.mjs` 的「生成的运行时文件与源文件一致」用例（会在临时目录里重跑三个 build 再逐字比对）
在全份跑里通过，等于再独立确认一次：生成物确实是 build 出来的，不是手改的。

## 9. 为什么这条兜底不会误伤在线歌

宿主的在线歌 hash 是**32 位十六进制**（大小写皆有可能，例如
`FC2FBAE2A1B2C3D4E5F60718293A4B5C`）：它是音频文件的 MD5/文件指纹，字符集只有 `0-9a-fA-F`，
长度固定 32。而 `local_` 前缀要求第 1～6 个字符依次是 `l`、`o`、`c`、`a`、`l`、`_` ——
`l`、`o`、`_` 都不在十六进制字符集里，所以**在线 hash 在结构上不可能以 `local_` 开头**。
判定顺序上本地在前也不影响：在线歌永远进不了第一个分支，仍按 `isCloud` 之后落到 `online`。
用例 3、4 就是把这条事实钉住了（改动前后都绿，且在变异 A 下仍绿）。

## 10. 边界与遗留

- **云盘不跟着前缀走**：云盘仍只看 `isCloud`。宿主队列里的云盘条目 hash 与在线歌同一取值空间
  （32 位十六进制），不会有 `local_` 前缀，所以这个判定顺序在现网数据下不会有歧义。
  理论上一个「`isCloud:true` 且 hash 以 `local_` 开头」的对象会被判成本地 —— 但只要
  `local_` 前缀是本地歌专属命名，这种对象就不存在；这里如实记下这个顺序约定，不改 `isCloud`。
- **「本地歌丢了 `isLocal`」这一形态在真实客户端还没有被观测过**：本票依据的是宿主 bundle
  `@385797` 自己的判定写法（宿主既认为这种条目是本地，我们就该与它同判），不是客户端实测复现。
  也就是说：修复方向有源码依据，触发场景（哪个界面/哪条路径会产生缺标记的本地队列条目）
  仍待真实客户端验证。本阶段不启动真实客户端，此项移交后续验证。
- 本票没有触碰 `classifyQueue`、`isCloud` 判定、`describeSong` 的其它分支，也没有重构。

## 11. 附：本票命令

```powershell
# 红
node --test --test-reporter=tap test/local-cloud-sources.test.mjs
# 修复后重拼生成物（不许手改）
node prototypes/version-adapter/mv3-writable/build-main.mjs
npm --prefix prototypes/version-adapter run build:isolated
npm --prefix prototypes/version-adapter run build:worker
# 全份（前台）
Copy-Item prototypes/version-adapter/test/mv3-electron.cjs 'C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs' -Force
$env:MOEKOE_TEST_ELECTRON='C:\Users\USER\.codex\scratch\moekoe-copied-runtime\MoeKoe Music.exe'
npm --prefix prototypes/version-adapter run test:all
```

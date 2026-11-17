# #32（7v）实施证据：整包指纹每页一次 + DOM 观测 300 ms 去抖

> 本文档只记录**已经发生的事实**：红输出、绿输出、变异结果、被改写的断言、包哈希。
> 数字全部来自本机命令输出（行号对应当前提交的源码）；没有观测过的写「未跑」。
> 审计本体（30 行主表 + 五类明细 + 六处核实项）在 `ticket-7v-side-effects-audit.md`，
> 用户裁决在它的 §6；本文档是 §6 里「要代码改动的三条」的落地证据。

- 分支：`implement/ticket-32`，基线 `6ff0a79`。
- 提交：`90b4750` 审计文档 → `1ec3cba` 失败测试 → `91e2115` 实现 + 生成物 → `366ccf0` 两条被作废的集成断言。
- 读者要看的是：**这套改动代价多少、误伤了多少既有断言、去掉它测试会不会叫**。

## 1. 结论

两处改动，都不改行为契约，只改**代价**：

| 改动 | 位置 | 改动前 | 改动后 |
| --- | --- | --- | --- |
| 整包指纹 | `mv3-writable/capability-bridge.txt:28-48`、`:170-172`、`:290-291` | 每个能力动作都 XHR 一遍 `dist/assets/index-8oha73DT.js`（853,914 B）并重算 SHA-256 | 每个 document 只验一次，成功结果缓存在闭包里；失败不缓存；并发动作合到同一个在飞 Promise |
| DOM 观测 | `mv3-writable/isolated.js:783-798` | `MutationObserver` 回调同步跑 `menuTick` + `queueTick`，一条变化一次能力往返 | 触发端 300 ms 去抖：窗口内多条变化只换一次观测；`:706-733` 的「1 在飞 + 1 待办」合流原样保留 |

代价的算术：改前，打开一个 491 首的列表要付 49 次封面请求 **外加**几十次 853,914 B 的整包读取
（面板每条命令 1 次、每批 DOM 变动 1 次、每次取图 1 次、每次播放采样 1 次）；
改后同一份 document 里整包读取恒为 **1 次**（桥装载时 `menuTick` 那一次，`capability-bridge.txt:281-291`）。
页面重载 = 新 document = 新闭包，缓存自然失效，不需要任何时间节流或失效逻辑。

## 2. 红 → 绿（原文）

### 2.1 红：`node --test test/bridge-cache.test.mjs`（3/3 失败）

```
test at test\bridge-cache.test.mjs:19:1
✖ the whole bundle is fetched once per document, however many actions run (6.2401ms)
  AssertionError [ERR_ASSERTION]: 同一 document 里后续动作一律复用已验过的结论
  
  4 !== 1
  
      at TestContext.<anonymous> (file:///.../prototypes/version-adapter/test/bridge-cache.test.mjs:29:10)

test at test\bridge-cache.test.mjs:32:1
✖ a failed verification is never remembered as a result (2.1365ms)
  AssertionError [ERR_ASSERTION]: 成功之后才允许记住
  
  3 !== 2

      at TestContext.<anonymous> (.../test/bridge-cache.test.mjs:41:10)

test at test\bridge-cache.test.mjs:44:1
✖ two actions that start together share one fetch (2.8305ms)
  AssertionError [ERR_ASSERTION]: 同时在飞的两次动作只许验一次
  
  3 !== 1
```

`4 !== 1` 就是审计表第 7 行的实测：两次 `snapshot` + 一次 `cover`，加上装载时那一次，
一共取了 **4** 遍整包。`3 !== 1` 是并发的两条观测各验一遍。

### 2.2 红：`node --test test/isolated-panel.test.mjs`（62 通过 / 1 失败）

```
test at test\isolated-panel.test.mjs:1210:1
✖ a burst of DOM changes inside 300ms produces exactly one observation (4.9991ms)
  AssertionError [ERR_ASSERTION]: 去抖窗口之内一条观测都不许发出去
  
  1 !== 0

      at TestContext.<anonymous> (.../test/isolated-panel.test.mjs:1215:10)
```

其余 62 条既有面板用例当时**全绿**——去抖没有提前破坏任何既有断言，只是新用例在等它。

### 2.3 绿

```
# node --test test/bridge-cache.test.mjs
✔ the whole bundle is fetched once per document, however many actions run (7.8471ms)
✔ a failed verification is never remembered as a result (2.2706ms)
✔ two actions that start together share one fetch (1.7833ms)
ℹ tests 3
ℹ pass 3
ℹ fail 0
ℹ skipped 0

# node --test test/isolated-panel.test.mjs
ℹ tests 63
ℹ pass 63
ℹ fail 0
ℹ skipped 0

# npm test（18 个文件）
ℹ tests 310
ℹ pass 310
ℹ fail 0
ℹ skipped 0
（exit 0）
```

`npm test` 基线是 306，本次 +4（`bridge-cache` 3 条 + 去抖 1 条）。

## 3. 变了什么

### 3.1 模板（源文件）

`mv3-writable/capability-bridge.txt`

```js
let buildProof = null;
let buildProofPending = null;
function verifiedBuild() {
  if (buildProof) return Promise.resolve(buildProof);
  if (buildProofPending) return buildProofPending;
  buildProofPending = verifyBuild(document, bytes).then(proof => {
    buildProof = proof;
    buildProofPending = null;
    return proof;
  }, error => {
    buildProofPending = null;
    throw error;
  });
  return buildProofPending;
}
```

- 只缓存**成功**：rejection 只清 `buildProofPending`，不动 `buildProof`（`capability-bridge.txt:43-46`）。
- `perform()` 的取值点由 `verifyBuild(document, bytes)` 换成 `await verifiedBuild()`（`:170-172`）。
- `menuTick()` 里原来私有的 `menuProof` 删掉，改用同一份缓存（`:281-291`）——两条路径不再各验一次。
- `cover` 动作仍走同一条前置校验（`:172-173`），所以取图不再额外读一遍整包。

`mv3-writable/isolated.js`

```js
const MUTATION_DEBOUNCE_MS = 300;
let mutationTimer = null;
const mutate = () => {
  if (closed) return;
  if (mutationTimer !== null) clearTimeout(mutationTimer);
  mutationTimer = setTimeout(() => {
    mutationTimer = null;
    if (closed) return;
    void menuTick().catch(() => {});
    void queueTick().catch(() => {});
  }, MUTATION_DEBOUNCE_MS);
};
const observer = typeof MutationObserver === 'function'
  ? new MutationObserver(mutate)
  : { observe() {}, disconnect() {} };
```

- 去抖只在**触发端**；`queueTickBusy` / `queueTickPending`（`:706-707`、`:713`、`:726-733`）没有改，
  它管的是「一条观测还没回来，又来一条」的合流，两层各管一段。
- `pagehide` 补了 `if (mutationTimer !== null) { clearTimeout(mutationTimer); mutationTimer = null; }`（`:849`），
  和原来清理 `timer` 的做法一致，卸载后不再有挂着的去抖定时器。

### 3.2 生成物

只用 `node mv3-writable/build-main.mjs` 与 `node mv3-writable/build-isolated.mjs` 重生成，
没有手改。判断「生成物与提交一致」用 `git hash-object`（不是磁盘 SHA-256：工作区是 CRLF，
落进 zip 的是 LF，两者字节数不同，见 §7 的注）。

| 文件 | git hash-object | 与 `HEAD:` |
| --- | --- | --- |
| `mv3-writable/capability-main.js` | `a672921161649726b65737ed0eeeaff94d16ce23` | 一致 |
| `mv3-writable/lists-bundle.js` | `ec801372461bb5959252fbc9eadf104249535ea0` | 一致（内容未变） |
| `mv3-writable/worker.js` | `8c7db00e2c0e11fe521189735d5fb33f69b0e14e` | 一致（内容未变） |
| `mv3-writable/isolated.js` | `50a52c72f8d6a5cd75098ebc27a30a9ee05637bd` | 一致 |
| `mv3-writable/panel.css` | `dbc51102960e11badc156e5eed67ae515f4df22a` | 一致（内容未变） |
| `mv3-writable/manifest.json` | `9e6894a09a7a9747deb7ffa3c6ee60eee182bbe0` | 一致（内容未变） |

`lists-bundle.js`、`worker.js` 没有变化是预期的：`capability-bridge.txt` 只进 `capability-main.js`，
`isolated.js` 是手写文件本身。

## 4. 被作废 / 改写的既有断言（逐条）

这是本文档最该被审的一段。改动只作废了 **1 条**断言，另有 **1 条**因去抖带来的时序变化而改写——
两条都没有删，都是改写并写明理由。**没有任何测试被移除、跳过或削弱断言强度。**

### 4.1 `test/mv3-session.test.mjs:373`（`lists-file-host`）：指纹篡改

- 改前：`assert.equal(file.fingerprint.mismatch.error, 'build fingerprint mismatch')`
- 改后：`assert.equal(file.fingerprint.mismatch.ok, true, '同文档第二次篡改应被缓存证明放行（每页只验一次的既定取舍）…')`
- 实测：改前那次 `test:all` 在这里 `actual: undefined`，实际返回
  `{ok:true, accountId:'900000001', queue:[A,D,C], current:{online,A}, playing:false, position:0.417396}`。
- 为什么必须改：同一 document 里第一次验成功后证明被缓存，之后即使 dist 文件被改，也不会再读一遍。
  这是「每页只验一次」的直接后果——**跨 document 的检测仍然成立**（页面重载后重新验一次，
  同用例的 `fingerprint.restored.ok === true` 仍断言着这条）。
- 为什么不是「删断言」：用例仍然钉住「篡改后会发生什么」，只是答案从「当场拒绝」变成「沿用已验结论」；
  真正的防线是 `verifyBuild` 自己的 SHA-256 比对（`adapter.mjs:26-35`），没有被改动。
- 风险边界要记住：**同一页面存活期间**换掉 dist 文件（只可能由用户或恶意程序在本地改文件）不会被发现。

### 4.2 `test/mv3-session.test.mjs:251`（`lists-cloud-account`）：`playingAfter`

- 改前：`assert.equal(observed.playingAfter, true)`
- 改后：`assert.equal(observed.playingAfter, false)`，上一行注释写明机制。
- 见 §5「行为变化」。

### 4.3 没有被连带作废的、看起来危险的几条（已逐条核对）

| 断言 | 为什么不受影响 |
| --- | --- |
| `test/mv3-session.test.mjs:126` `file.fingerprintRejected`（`file-narrow`） | 该场景加载的是 `mv3-diagnostic` 扩展，不是 `mv3-writable`（`mv3-session.test.mjs:36-37`：`writable` 只对 `writable-*`/`lists-*` 场景或显式 `options.writable` 为真）。诊断桥 `mv3-diagnostic/main-bridge.txt` 没有这份缓存。 |
| `test/mv3-session.test.mjs:139` `file.fingerprintRejected`（`asar-mismatch`） | 同上，诊断扩展。 |
| `test/mv3-electron.cjs:215-223` 的篡改块本身 | 只改了它下游的**断言**（§4.1），篡改/还原的动作、`blockedRequests === 0` 都没动。 |
| `test/capability-limits.test.mjs:54` 的 `const LIMITS = …` 正则 | 缓存函数加在 `LIMITS` 之前，注入行形状未变；`npm test` 310/310 里包含它。 |
| `test/package.test.mjs:127-151` 生成物一致性 | 生成物已重跑 build，六个文件 `git hash-object` 全部等于 `HEAD:`（§3.2）。 |

## 5. 行为变化：切账号时的 pause 现在真的按停

这是本次唯一一处**用户可感知**的时序变化，单列一节。

- 场景：账号 A 有一笔云盘解析在飞，用户切到账号 B，宿主的解析回来并自己起播。
- 改动前：`playingAfter = true`。切账号触发的 `pause` 由 observer **同步**跑，
  抢在宿主起播之前空放一枪，宿主随后照常播放——插件说要暂停，实际没停。
- 改动后：`playingAfter = false`。300 ms 去抖让这次 `pause` 落到宿主起播之后，真正把它按停。
- 依据规格 6「切账号保存旧数据并暂停」，**新行为更合规**：暂停是真的发生了，而不是发了一条没人听的命令。
- 复现性：基线 `90b4750`（另建 worktree `baseline-7v-check`）用
  `node --test --test-name-pattern="cloud resolve still in flight" test/mv3-session.test.mjs` 连跑 3 次全 PASS；
  本分支连跑 3 次全 FAIL。不是环境抖动，是本版引入的行为变化。

**已知风险（本票不下结论）**：去抖窗口内如果用户已经开始播放新账号的歌，这次延后最多 300 ms 的
`pause` 有可能把用户刚点的播放按停。留到 #37 的 E12（账号切换）真机验证；本票只记录这个可能性。

## 6. 变异验证

两条都做了，做完还原，还原后复跑仍是 3/3、63/63 全绿。

| 变异 | 结果 |
| --- | --- |
| `perform()` 里 `await verifiedBuild()` 换回 `await verifyBuild(document, bytes)` | `bridge-cache` **3 条全失败**：`4 !== 1`、`3 !== 2`、`3 !== 1` |
| `new MutationObserver(mutate)` 换回原来的内联回调 | **只有** `a burst of DOM changes inside 300ms produces exactly one observation` 失败（62 pass / 1 fail） |

一条教训值得留在这里：第一次做去抖变异时用 PowerShell `-replace "    ? new MutationObserver\(mutate\)"`
因缩进不匹配**静默没替换**，于是得到「63/63 绿」这个假阴性。改用不带缩进前缀的
`new MutationObserver\(mutate\)` 重做，并用 `Select-String` 确认行内容真的变了，才得到上面的正确结果。
**任何变异验证都要先证明替换发生了，再相信结果。**

## 7. 数字

| 项 | 值 | 怎么得到的 |
| --- | --- | --- |
| `npm test` | 310 tests / 310 pass / 0 fail / 0 skipped，exit 0 | 前台跑，见 §2.3 |
| `test:all`（改断言前，带复制运行时） | 373 tests / 358 pass / **2 fail** / 13 skipped | 两处失败即 §4 的两条，均已按裁决处理 |
| 改断言后两条目标的复跑 | tests 2 / pass 2 / fail 0 | `--test-name-pattern` 只跑这两条 |
| `test:all` 改断言后全量 | 373 tests / 360 pass / **0 fail** / 0 cancelled / 13 skipped / 0 todo，exit 0，`duration_ms` 200,242.98（墙钟 200.9 s） | 前台跑 `npm run test:all`，`MOEKOE_TEST_ELECTRON` 指向隔离复制运行时；日志 `C:\Users\USER\.codex\worktrees\testall-7v-final.log` |
| 基线 `test:all`（无 `MOEKOE_TEST_ELECTRON`） | 369 tests / 306 pass / 50 fail / 13 skipped | 50 条全部是缺运行时环境的既有失败，与本票无关 |
| 整包大小 | 853,914 B（`dist/assets/index-8oha73DT.js`） | `docs/research/version-pinned-adapter-proposal.md` |
| 安装包 | 84,210 B，sha256 `54bc4cd1f5d9deabb560e4c9e5a8ac9408b58cbb9376d6b5128aef1fe0878331` | `npm run build:package` |
| 安装包校验 | `ok: true`，topDir `moekoe-multi-playlist`，`errors: []` | `node verify-package.mjs <zip>` |

zip 内各文件（`verify-package` 的 `entries`）：

| 文件 | size | sha256 |
| --- | --- | --- |
| `capability-main.js` | 42,586 | `834e21d7d020183f207049bbc2be785ea710f85c2d292655c6e74956f3b8c9bf` |
| `isolated.js` | 53,062 | `dfeefb2a85d11efbc84600c54f2eacde91762a8b48f7f2827ff40230640ed728` |
| `lists-bundle.js` | 89,961 | `968d0affa85f9942d072b86854282dbac5927ab17e694399202951033eff1bd8` |
| `worker.js` | 36,947 | `ea6be2321e84378bd37eb9585eb34ae4bc4103d6f3c3942aab0323dd93a80645` |
| `panel.css` | 12,037 | `1e9ae40661565165760b518c5b4a1279cad364de29a00a8cb2db85acb9bea4db` |
| `manifest.json` | 783 | `fb53bdd25529e644a4e5df18d5cd9f25f466b28b0144a521ca9dc26e63bc1766` |

> 磁盘上的 `.js` 比 zip 里大（例如 `capability-main.js` 磁盘 43,083 B / zip 42,586 B），
> 差值是 CRLF：工作区签出是 CRLF，打包时统一成 LF。所以对比生成物一律用 `git hash-object`，
> 不要拿磁盘 SHA-256 去比 zip 里的 SHA-256。

## 8. 没做的事（免得被当成做过）

- **未登录轮询没碰**：`isolated.js` 的 `POLL_MS = 1000`（`:803`）与 `start()` 的等待循环原样保留，
  按用户裁决「保持 1 秒，不改」，本票不为它加测试。
- **封面预热没碰**：`isolated-lists.mjs` 的 `prewarm()` 与 `isolated.js` 里的调用点仍在——
  取消预热是 #31 的事，本票只改了触发它的观测节奏（去抖），没有删预热。
- **`test:all` 全量已跑**：见 §7（373 / 360 pass / 0 fail / 13 skipped，exit 0）。
- **没碰真实客户端**：集成测试跑在
  `C:\Users\USER\.codex\scratch\moekoe-copied-runtime` 这个隔离复制运行时上，
  真实安装在 `E:\酷狗音乐概念版\` 的那份只被读取（`app.asar` 的 sha256 是测试常量），没有杀任何进程。

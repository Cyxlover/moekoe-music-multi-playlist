# ticket 43（故事 13 空列表提示 + 故事 36 正在播放提示）：隔离验证

- 工作树：`C:\Users\USER\.codex\worktrees\moekoe-ticket-43\MoeKoe Music plugin`
- 分支：`implement/ticket-43`，基线 `0364e80`（`Merge #37-doc`），本文档完成时 HEAD `3e8786c`（`3e8786c30d7a1fa9b57643d43f958a004ce26203`）
- 需求源：`C:\Users\USER\.codex\scratch\moekoe-implementation-20261115\issue-43-spec-hints.md`（`gh issue view 43` 在本机连不上 api.github.com，用这份票面副本当需求源）
- 规格佐证：`docs/requirements/multi-playlist-issue-spec.md:33`、`:56`；`docs/requirements/multi-playlist-spec.md:94`、`:111`

本票只改了两处提示文字，**没有动任何行为**：添加照旧发生、列表与当前曲不变、播放记录不变、状态行（`hint`）的存活规则一个字没改。

---

## 1 问题

### 1.1 故事 13：空列表不说话

票面要求（报告原文）：

> 「用户点开一个空列表，面板要明确告诉用户这个列表还是空的。」
> 报告称 `isolated.js:362-370` 没有 `effect.kind === 'hint'` 分支、`:423` 成功即清空结果行，所以看不到提示；`test/isolated-panel.test.mjs:1446` 反过来断言提示为空 = 把 bug 固化。

我核到的事实（基线 `0364e80`，行号为该提交下的真实位置）：

- `isolated-lists.mjs` 的空列表恢复返回 `effect: { kind: 'hint', hint: '列表为空' }`（`list-store.mjs:393` 产生 `{ kind: 'empty', hint: '列表为空' }`）。
- `isolated.js` 的 `perform()` 认得它：`if (effect.kind === 'hint') return { kind: 'hint', hint: effect.hint };` —— 但结果**没有任何人读**。
- `paint()` 的提示链只看 `view.effect.kind === 'failed'`，没有 `'hint'` 分支。
- `command()` 成功路径先 `output.textContent = ''`（#25 定的「成功即清空结果行」），之后也不写回任何东西。
- 于是空列表这一轮：状态行空、结果行空，用户看到的是「点了没反应」。
- 既有用例 `an empty-list hint is still a successful command, so it clears the previous cancel receipt` 当时断言的正是「`hintOf(ui.box) === ''`」——它把 bug 固化成了期望。

### 1.2 故事 36：重复添加正在播放的歌，面板不说

票面要求（报告原文）：

> 「用户把正被宿主播放的那首歌加进列表时，面板要告诉用户这首歌正在播放。」
> 判定必须是**身份比较**（`source + ':' + id`），不是名字或 hash 比较；只影响提示文字，不许拒绝添加、不许写播放记录、不许改 `doc.current` / `doc.browsing`；与「已在某列表中」并存时取信息量更大的那条。

我核到的事实：

- 「已添加到「X」」/「已在「X」中，未重复添加」两种提示都只写在**菜单层**（`menu-lists.mjs:164-176` 的 `setHint`），面板一个字都不显示。
- 菜单上下文（`capability-main.js:686`）只带 `{ hash, name }`，**没有 source/id**；`adapter.mjs:590-611` 的 `describeSong` 把这种载荷归一成 `source: 'online'`、`id: hash`。
- `isolated-lists.mjs` 不能改（它会被 build 进禁改生成物 `mv3-writable/lists-bundle.js`），所以身份比较只能在 `isolated.js` 内按同一条规则复算。

---

## 2 改法

两处都只落在 `prototypes/version-adapter/mv3-writable/isolated.js`（手写源），并各自配了先红的测试。

### 2.1 故事 13：`effect.kind === 'hint'` 那条路

- 新增一句把内部措辞翻成人话的映射（放在 `reasonOf` 之后）：

  ```js
  const hintText = hint => (hint === '列表为空' ? '这个列表还是空的：先添加几首歌，再从这里恢复播放' : String(hint || '这一轮没有可执行的动作'));
  ```

- `command()` 成功路径在 `view = { ...result, effect };` 之后新增一行：

  ```js
  if (effect && effect.kind === 'hint') output.textContent = hintText(effect.hint);
  ```

- 关键点：**沿用 #25 的存活规则**，不为它新造持久期 —— 下一条成功命令照样把结果行清空（新用例的后半段就钉这一条）。状态行一个字符没动。

### 2.2 故事 36：`playing !== identityOfAdded(added)` 的身份比较

- 复用文件里既有的 `identityOf(item) = item.source + ':' + item.id`，按 `describeSong` 的同一条规则把菜单上下文还原成身份：

  ```js
  const identityOfAdded = added => identityOf({ source: String(added.hash || '').startsWith('local_') ? 'local' : 'online', id: String(added.hash) });
  ```

- 判定与新提示：

  ```js
  const addNotice = (added, outcome) => {
    if (!outcome || !view || !Array.isArray(view.lists)) return '';
    const list = view.lists[added.index];
    if (!list) return '';
    const playing = playingIdentity();
    if (!playing || playing !== identityOfAdded(added)) return '';
    if (outcome.status === 'appended') return '正在播放，已添加到「' + list.name + '」';
    if (outcome.status === 'duplicate') return '正在播放，已在「' + list.name + '」中，未重复添加';
    return '';
  };
  ```

  两种提示并存时取信息量更大的那条（「正在播放，已在「X」中，未重复添加」），不是让它们互相盖掉。

- `command()` 增加 `options.addTo`（只带 `index` 与 `hash`），成功路径在 hint 那一行之后写结果行：

  ```js
  const addTo = (options && options.addTo) || null;
  // ...
  if (addTo) { const notice = addNotice(addTo, result.outcome); if (notice) output.textContent = notice; }
  ```

- 两个入口都传：`onPick` 与 `onDecide` 分别是
  `command(() => ui.addTo(index, { hash: bound.hash, name: bound.name }, bound.lease, undefined), { addTo: { index, hash: bound.hash } })`
  与带 `choice` 的同形写法。
- 判定只读 `view.currentSong` 与 `view.lists`，**不写**任何东西：不拒绝添加、不写记录、不动 `current`/`browsing`/`currentSong`（用例逐条钉住）。

### 2.3 既有断言为什么反着、怎么改

- 改前（`test/isolated-panel.test.mjs`，用例 `an empty-list hint is still a successful command, so it clears the previous cancel receipt` 尾部）：只断言 `assert.equal(hintOf(ui.box), '')`，即「这一轮什么都没发生」——它把「空列表不说话」这个缺陷固化成期望。
- 为什么与规格相反：规格（`multi-playlist-spec.md:111`）要求「空列表恢复：提示『列表为空』」。原断言只检查了**状态行**为空；面板此时**结果行**也空，两者叠加正好就是用户看到的「点了没反应」。
- 改后：保留 `assert.equal(hintOf(ui.box), '')`（状态行确实不该被空列表占用，#24/#25 的语义），并新增
  `assert.equal(outputOf(ui.box).includes('空'), true, '空列表要在结果行说一句中文');`
  同文件其它断言一条没删、一条没弱化。
- 测试夹具另外补了两处（都只服务本票）：
  - `createOnlineMenu` 替身原来不接 handlers，改成记下 `menuHandlers`，并新增 `pickMenu(index)` —— 它取最后一次 `menu.show` 的上下文与 lease，走真菜单的同一条 `onPick` 路径点击，**不另造身份**。
  - 故事 36 的种子 `playingAddSeed()` 里显式写上 `account.records[0] = online('A')`（真机语义：用户上次确实播过 A），见 §4 的已知限制。

---

## 3 红→绿原文

### 3.1 故事 13

修复前（`9d592f8` 之前，`node --test test/isolated-panel.test.mjs`）：`tests 78 / pass 76 / fail 2`。

```
✖ an empty-list hint is still a successful command, so it clears the previous cancel receipt
✖ an empty list says so in the output row, and the next successful command clears it
  AssertionError [ERR_ASSERTION]: 空列表要在结果行说一句中文
  false !== true
      at TestContext.<anonymous> (.../test/isolated-panel.test.mjs:1760:10)
  AssertionError [ERR_ASSERTION]: 空列表要在结果行说一句中文
  false !== true
      at TestContext.<anonymous> (.../test/isolated-panel.test.mjs:1770:10)
```

修复后：`node --test test/isolated-panel.test.mjs` → `tests 78 / pass 78 / fail 0`。

变异 B（删掉 §2.1 新增的那一行，真跑）：`tests 5 / pass 3 / fail 2`（`--test-name-pattern="empty"`），红的正是上面两条，报错字仍是 `空列表要在结果行说一句中文`（`:1760:10` 与 `:1770:10`）——证明这两条断言确实钉住那一行，不是假绿。

### 3.2 故事 36

修复前（`a7fe772` 之后、`3e8786c` 之前，`--test-name-pattern="正在播放|same-named"`）：

```
✖ adding the song that is playing right now says so, a same-named other song does not
  AssertionError [ERR_ASSERTION]: 加的是当前正在播放的那一首，结果行就要说出来
  false !== true
      at TestContext.<anonymous> (.../test/isolated-panel.test.mjs:2375:10)
```

修复后：`node --test test/isolated-panel.test.mjs` → `tests 80 / pass 80 / fail 0`。

反向守卫那条（`a same-named song that is not playing gets no 正在播放 notice`，同名但 hash 不同）在基线即绿 —— 这是**故意**的：它守着「别把同名当同一首」。它的红证据靠变异取得：

- 变异 A（把 `playing !== identityOfAdded(added)` 去掉，只留 `if (!playing) return '';`，真跑）：`tests 2 / pass 1 / fail 1`

  ```
  ✖ a same-named song that is not playing gets no 正在播放 notice
    AssertionError [ERR_ASSERTION]: 同名但身份不同，不是正在播放的那一首
  ```

- 变异 C（把 `onPick` 改成「正在播放的那一首直接不添加」，真跑）：`tests 2 / pass 0 / fail 2`，红的正是故事 36 的两条 —— 证明「不许拒绝添加」这条约束有测试钉着。

---

## 4 已知限制

1. **本票没有真机验证。** 两条提示都只在隔离测试环境（真 Worker + 假 DOM + 假能力层）跑过；真实客户端里的面板时机、长时播放中的提示行为、以及菜单点击到结果行刷新之间的观感，都没有复验。真机复验留给后续真机任务。
2. **「同名不同身份才不提示」这条判据依赖 `identityOf`。** 面板侧的 `identityOfAdded` 是按 `adapter.describeSong` 的规则复算的（菜单载荷只有 `hash`/`name`，`capability-main.js` 的 `lastContext` 不带 source/id）。若将来菜单上下文的载荷或 `describeSong` 的归一规则改了，两边会同时漂移 —— 目前没有一条测试能把这种漂移直接钉住（它只能通过「加的是不是正在播放的那一首」这一行为间接反映）。
3. **`local_` 前缀之外没有本地/云盘身份来源。** 菜单按 ADR 0004 只对在线歌曲出现，所以 `identityOfAdded` 实际只产出 `online:<hash>`；`local_` 分支是防御性写法，没有用例覆盖。
4. **记录位的一个既有竞态（不在本票可改范围）。** 面板启动时的 `recordNative()` 写下的记录位会被随后的 `adapter.openAccount()`（`adapter.mjs:276-296` 整份重载 `docs.set(accountId, stored ?? emptyAccount())`）清掉。这是 `adapter.mjs` 层的行为，本票被禁止修改该文件。因此故事 36 的用例把记录位写进种子（真机语义也更真），断言「添加之后记录位与命令前逐字相同」。
5. **状态行与结果行的分工没有变。** 本票只往结果行写字；`hint`（状态行）的存活规则沿用 #24/#25，一个字没改 —— 相邻票的语义（#18 真开播才报成功、#21 作废键、#23 即时高亮、#24 `keepAdopt`、#25 两行职责）都没有被本票触碰。

---

## 5 门禁与生成物（供复算）

- `npm test`（`prototypes/version-adapter`）：`tests 347 / pass 347 / fail 0 / skipped 0 / duration_ms 2583.8154`。
- `npm run test:all`（前台，`timeoutMs` 600000；先把 `prototypes/version-adapter/test/mv3-electron.cjs` 覆盖到 `C:\Users\USER\.codex\scratch\moekoe-copied-runtime\resources\app\index.cjs`，两侧 SHA-256 均为 `B99D71B497E1B16AE0AD47A85E2F1B87F6A65999142EC6DC4939C2D3A525CC67`，138220 B）：
  `tests 411 / pass 398 / fail 0 / cancelled 0 / skipped 13 / duration_ms 192970.2767`。
  基线（本票开工前）为 `408 / 395 / 0 / 13`，差 `+3` 全来自 `isolated-panel`：故事 13 新增 1 条、故事 36 新增 2 条。
- 包：`C:\Users\USER\.codex\scratch\moekoe-package\moekoe-multi-playlist-1.0.0.zip`
  **92749 B / `C0144BFA209A53CAE01092071324C90D78C7D3D4ACE95CD815CCA604CBEB6499`**（连跑两次 `node build-package.mjs --out C:\Users\USER\.codex\scratch\moekoe-package` 同哈希）。
  `node verify-package.mjs <zip>` → `"ok": true`、`"bytes": 92749`、`"errors": []`。
  上一版包 91552 B / `FF5B13F470C9AC17E5E860C6E8038D8F4D50B217C6B926CDA18CC2C481F21946` 已归档到 `C:\Users\USER\.codex\scratch\moekoe-package-archive\moekoe-multi-playlist-1.0.0.before-43-hints.zip`（复核哈希相同）。
- 六条目（**解压后条目长度**，不是工作树磁盘字节；CRLF 会差出「行数」那么多），逐条 `git hash-object --path=prototypes/version-adapter/mv3-writable/<file> <解压文件>` 都对上 `git rev-parse HEAD:prototypes/version-adapter/mv3-writable/<file>`（全部 `SAME`）：

  | 条目 | 解压后字节 | 对 HEAD blob |
  | --- | --- | --- |
  | `manifest.json` | 783 | SAME |
  | `panel.css` | 12037 | SAME |
  | `worker.js` | 38033 | SAME |
  | `lists-bundle.js` | 94129 | SAME |
  | `isolated.js` | 64201 | SAME |
  | `capability-main.js` | 47676 | SAME |

---

## 6 提交清单

| 提交 | 一句话 |
| --- | --- |
| `7459c4b` | test(43) 空列表提示先红 |
| `9d592f8` | fix(43) 空列表也要在结果行说一句人话 |
| `8bb73cd` | wip(43) 断网前保存（坏用例） |
| `a7fe772` | test(43) 正在播放提示先红：走真菜单点击这条路 |
| `3e8786c` | fix(43) 加正在播放的那一首时，结果行说出「正在播放」 |

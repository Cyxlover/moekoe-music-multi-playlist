# #46（7z）删除无人调用的 `adapter.clear()`

## 结论前置

`prototypes/version-adapter/adapter.mjs` 里那条 `clear(index, lease)` 是**死代码**：它没有任何产品调用者，唯一"使用者"是两条测试断言。因此把它判成"产品清空列表缺少确认令牌"是误判——产品清空一直走 `requestClear()` → `confirmClear()` 的两步确认，从来没有第二条路径。

**处置**：删掉方法与依赖它的断言，不改成"给它加令牌"（那等于永久维护两条清空路径）。

## 三条证据（源码确认）

### 1. 清空有四条方法，只有第四条没令牌，而它没人用

| 行（删除前） | 方法 | 行为 |
| --- | --- | --- |
| `adapter.mjs:490-497` | `requestClear(index, lease)` | 发一次性令牌 `clear-${++confirmToken}`，写进 `confirmations`，**不动任何数据** |
| `adapter.mjs:498` | `cancelClear(token)` | 从 `confirmations` 删令牌 |
| `adapter.mjs:499-510` | `confirmClear(token, lease)` | 校验令牌 + 账号 `id`/`generation`，失效抛 `确认已失效：拒绝清空`；通过才清 `items`/`records` 并 `epochs[index] += 1` |
| `adapter.mjs:511-520` | `clear(index, lease)` | 只 `assertLease` + `assertIndex`，然后直接清 —— **没有令牌** |

第四条与第三条的差别不只是少一个令牌：它还绕过了"用户确认"这个产品语义（规格 ID17 / 故事 51 要求破坏性操作带令牌）。

### 2. 产品路径只走前三条

- 面板真实入口：`mv3-writable/isolated.js:316-325` 的两步按钮——第一下只 `armedClear = list.index; paint()`（按钮文字变"确认清空"，不动数据），第二下才 `await ui.requestClear(list.index)` 再 `return ui.confirmClear(request.request.token, list.index)`。
- 会话层：`isolated-lists.mjs:386-405` 的 `requestClear(index)` 只调 `session.requestClear(index, session.lease())`；`confirmClear(token, index)` 在确认后才调 `session.confirmClear(token, session.lease())`，并且清的是当前列表时先 `await capability('pause')`。

也就是说：**"清空"这个动作在产品里只有一个执行点，就是 `confirmClear`。**

### 3. 全仓没有别的调用者

删除前：

```
$ git grep -n 'clear(index'
prototypes/version-adapter/adapter.mjs:511:    clear(index, lease) {
prototypes/version-adapter/mv3-writable/lists-bundle.js:932:    clear(index, lease) {

$ git grep -n 'lists\.clear('
prototypes/version-adapter/test/adapter.test.mjs:125:  assert.deepEqual(lists.clear(0, lists.lease()), { items: 0, record: null });
prototypes/version-adapter/test/adapter.test.mjs:151:    () => lists.clear(0, stale),
```

两处都只在测试里。`lists-bundle.js` 是 `build-isolated.mjs` 从 `adapter.mjs` 生成的副本，不是独立调用者。

**一个容易误判的地方**：`test/mv3-electron.cjs` 里也有 `window.__nativeTrial.clear()`（`native-clear` 等场景），但它的定义是 `clear() { savedD = host.rawQueue().find(...); host.queue.clearQueue(); }`（`:1322`）——清的是**宿主队列**，与 `accountLists` 的列表无关。逐个 grep 过才没把它算进来。

## 删了什么

- `prototypes/version-adapter/adapter.mjs`：删掉 `:511-520` 整块 `clear(index, lease) {` … `},`（10 行）。
- `prototypes/version-adapter/test/adapter.test.mjs`：删 4 行。
  - 在 `removing the recorded song falls back to the following song, else the previous one, else null` 里删掉尾巴三行：`lists.note(0, { hash: 'one' }, lists.lease())`（本来只是为清空做准备）、`lists.clear(0, lists.lease())` 断言、`lists.items(0) === []`、`lists.restore(0) === { kind: 'empty' }`。
  - 在 `every list mutation rejects a stale account lease` 的 `for` 数组里删掉 `() => lists.clear(0, stale),` 一行。
- **用例数不变**：删的是断言，不是 `test(` 声明。`git diff HEAD~1 -- prototypes/version-adapter/test/adapter.test.mjs | grep '^-test('` 为空，`npm test` 仍 349 项。

### 覆盖没有变薄（这是删之前先确认过的）

- "空列表恢复只提示"仍由 `adapter.test.mjs:92` 的 `restore starts from the recorded song, else the first song, and only hints on an empty list` 覆盖（独立的用例，不依赖 `clear()`）。
- "移除记录曲的回退"仍由被删断言所在那条用例的前半段覆盖（`record: 'three'` / `record: 'one'` 两处断言都在）。
- "所有改状态的操作拒绝过期租约"仍由 `note`/`move`/`remove` 三条覆盖；被删掉的只是那条死方法的入口。

## 生成物是重跑生成器得来的，不是手改

`lists-bundle.js` 内嵌 `accountLists`，所以必须重建（`prototypes/version-adapter/mv3-writable/` 下 `node build-isolated.mjs`）：

| 文件 | 删除前 blob | 删除后 blob |
| --- | --- | --- |
| `lists-bundle.js` | `b6ab33c48a72c381389c57debc2190ef5d944e16` | `c4dae5a6f75feead69af12313e029fa8c403681b` |
| `worker.js` | `0cb6dcdf8e5575a3e32e8e012477645884f96ebc` | 不变 |
| `capability-main.js` | `9477646bd3bba53072c84d5864c691d45287a892` | 不变 |

`worker.js` 只由 `list-store.mjs` + `worker-bridge.txt` 生成、`capability-main.js` 从 `describeSong` 之后切，都不含 `accountLists`，所以不该变——实测也确实没变。连跑两次 `build-isolated.mjs`，`lists-bundle.js` 的 blob 两次相同（`c4dae5a6…`），说明重建是幂等的。

## 删后清空路径完好的证明（实测）

```
$ node --test test/adapter.test.mjs test/isolated-panel.test.mjs
ℹ tests 109
ℹ pass 109
ℹ fail 0
ℹ skipped 0
ℹ duration_ms 1415.7393
```

```
$ npm test
ℹ tests 349
ℹ pass 349
ℹ fail 0
ℹ skipped 0
ℹ duration_ms 2846.1369
```

```
$ git grep -n '\.clear(' -- adapter.mjs isolated-lists.mjs mv3-writable/isolated.js
adapter.mjs:87:    dispose() { ... listeners.clear(); }
adapter.mjs:330:    async close() { ... errorListeners.clear(); ... }
isolated-lists.mjs:154:      cancelledKeys.clear();
mv3-writable/isolated.js:1000:    pending.clear();
```

剩下四处全是 `Map`/`Set` 的清空，与列表清空无关；`git grep -n 'clear(index'` 与 `git grep -n 'lists\.clear('` 都是空。

仍然钉着两步确认的用例（都在上面跑过的文件里）：

- `adapter.test.mjs`：`clearing needs the confirmation the user accepted and changes nothing before it`（确认前 `items`/`recordOf` 原样、确认后才空）、`a clear confirmation is single use and dies with the account generation`（同一令牌第二次抛 `确认已失效`）。
- `isolated-panel.test.mjs`：`clearing the current list takes two clicks, stops playback and leaves the mode alone`、`clearing another list leaves the current music untouched`。
- `isolated-lists.test.mjs`（本票未跑，但未改动）：`clearing the current list stops the host first; clearing another list does not`、`a clear that was never confirmed changes nothing`。

## 如果将来真需要"单步清空"

**不要加第二条清空路径。** 正确的做法是把"用户已经确认过了"表达进现有的令牌机制，让 `confirmClear` 仍然是唯一的执行点：

1. 需要"一步清空"的场景（比如将来某个快捷菜单），先调 `requestClear(index, lease)` 拿令牌，紧接着用同一令牌调 `confirmClear(token, lease)`——两步在同一个用户手势里连续完成，数据只在 `confirmClear` 里被清。
2. 如果嫌两次调用啰嗦，就在会话层（`isolated-lists.mjs`）加一个 `clearConfirmed(index)` 之类的组合函数，内部仍是 `requestClear` + `confirmClear`，**而不是**在 `accountLists` 里再开一条直接改数据的路。

理由：令牌不只是"防止误触"，它同时承担了**账号代次校验**（换账号后旧确认失效）与**清空前的暂停时机**（`isolated-lists.mjs:399-401` 先 `pause` 再清）。第二条直接改数据的路径会把这两件事都绕过去，而这正是 `clear()` 被删掉的原因。

## 不能据此推断的部分

- **没有跑 `test:all`**：父代理要求排队（合并代理在用复制运行时），本票只跑了纯 Node 的 `adapter` + `isolated-panel` + `npm test`。Electron 隔离场景（`mv3-session`）本轮未跑，但本票没有改任何跑在 Electron 里的代码路径，删的是一条没人调用的方法。
- **没有在真实客户端验证**：本票是删死代码，产品行为面为零变化（清空仍走两步确认）。
- 没有据此宣布"规格轴 review 的 M6 已全部清零"——本票只处理 M6 里 `clear()` 这一条。

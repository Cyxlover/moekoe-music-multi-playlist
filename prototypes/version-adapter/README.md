# MoeKoe 1.7.2 内部适配原型

> 最新范围：用户已取消插件待播。以下原始待播实验保留为宿主原生行为的历史证据；普通队列、三来源和隔离 file 页的最新结果见[普通队列与 file 页面](../../docs/validation/ordinary-queue-file-fixture.md)。

这是**技术验证原型，不是可安装插件**。它回答：实际生产版是否保留可定位的账号、队列和菜单入口；仅包装播放方法能否控制原生下一首。

结论：账号/队列/在线菜单和只读 MV3 诊断接入在隔离环境中有进展；当前普通队列、账号在途请求、file 桥和生命周期仍未全部通过。仓库中的清单仅用于隔离诊断，没有安装 ZIP 或正式发布功能，不应复制进 MoeKoe 插件目录。

## 运行

需要 Node.js（本次使用 v24.13.0），不需要安装 npm 依赖。在本目录运行：

```powershell
npm start
```

打开 [隔离验证页](http://127.0.0.1:41873/)，点击“运行隔离验证”。此按钮会在本地测试前端内使用虚构账号、虚构条目并验证清理及拒绝过期写入。

单独复现下一首边界：点击“检查生产运行时”，等结果显示 ok:true 后，再点击“验证下一首入口边界”。两步必须等待前一步完成。

规则测试：

```powershell
npm run test:all
```

**只有 `npm run test:all` 才是全份测试**：它跑齐纯 Node 的全部规则测试、`test/mv3-session.test.mjs`（隔离 Electron，约 150 s）和 `test/prepare-runtime.test.mjs`，任一项失败即非零退出。它带 `--test-concurrency=1` 逐个文件跑：几个 Electron 场景共用同一份复制运行时，并行跑会互相干扰（实测并行时 `ordinary-record-removal` 出现 `无法唯一定位挂载根` 的假失败）。

| 命令 | 覆盖 | 说明 |
| --- | --- | --- |
| `npm run test:all` | 全部 10 个测试文件（141 项：128 pass / 13 skip） | **唯一全份入口** |
| `npm test` | 8 个纯 Node 文件（82 项） | 子集：不含隔离 Electron 与运行时准备 |
| `npm run test:mv3` | `mv3-session` + `prepare-runtime` | 子集：不含纯 Node 规则测试 |

`mv3-session` 与 `prepare-runtime` 都需要 `MOEKOE_TEST_ELECTRON` 指向复制运行时的 `MoeKoe Music.exe`；缺这个变量时测试会**明确失败并说明原因**，不会静默跳过。

### `mv3-writable/` 下的生成物

`worker.js`、`lists-bundle.js`、`capability-main.js` 由源码生成，不要手改。改了 `list-store.mjs`、`adapter.mjs`、`isolated-lists.mjs` 或对应的 `*-bridge.txt` 之后，必须在 `mv3-writable/` 里重跑：

```powershell
node build-worker.mjs; node build-isolated.mjs; node build-main.mjs
```

**不变量：生成物必须逐字节等于用当前源码重新生成的结果。** 破了它测试不会红，只会让测试跑旧产物。核对办法：重跑上面三条命令后 `git status` 对这三个文件应无输出（或 `git hash-object` 两次取值相同）。

停止：在运行服务的终端按 Ctrl+C。浏览器关闭不等于停止服务。

## 环境与隔离

- 服务仅监听 127.0.0.1。默认端口41873；需要时可设置 PORT。
- 从 `E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar` **只读、内存解析**前端。可用 MOEKOE_PROTOTYPE_ASAR 指向相同指纹资源。
- 完整ASAR与主JS必须匹配本次核对的指纹；不同构建拒绝运行，不能只改版本号绕过。
- 原始生产JS字节保持不变；仅给服务返回的测试HTML加入 sandbox.js。原安装没有被修改。
- sandbox.js只属于测试环境：虚构MoeData/MusicQueue、模拟preload和音乐API、禁用音频播放及WebSocket。CSP限制连接、图片、字体等只走本地，不发送真实音乐请求。
- 该 localhost 测试来源与真实客户端存储隔离，没有复制用户数据目录。账号列表模型只在内存存在。
- **不要把 sandbox.js、harness.mjs 或 serve.mjs 注入真实客户端。**它们会设置虚构状态，并非插件运行文件。
- 没有加载MV3扩展，尚未验证 ISOLATED↔MAIN 桥、Electron扩展装载、真实登录流程或物理音频。

## 文件

| 文件 | 用途 |
| --- | --- |
| adapter.mjs | 指纹验证、生产根/组件/Pinia定位、账号代次、只读队列、内存账号列表模型 |
| menu-probe.mjs | 对当前已挂载在线原菜单包装并添加5列表子菜单，验证来源载荷和清理 |
| serve.mjs | 安全范围内只读ASAR并提供本地隔离页 |
| sandbox.js | 测试前端的虚构数据、API和媒体隔离；不是插件代码 |
| harness.html / harness.mjs | 以按钮执行可见的隔离验证；不使用浏览器控制台注入 |
| test/adapter.test.mjs | 账号竞态、凭证最小读取、来源区分、拒绝失配及清理等规则测试 |
| results/ | 本轮实际浏览器验证JSON与截图 |

## 本轮结果与限制

- 9项Node规则测试通过；17项实际生产前端隔离断言通过。
- 账号切换、退出状态、跨账号旧操作拒绝、三来源队列快照读取、在线原菜单对象捕获及5列表子菜单得到隔离运行证据。
- 历史下一首实验触发 `/privilege/lite`、`/song/url` 的**本地模拟**请求，exposed包装调用为0；插件待播及其自动仲裁门槛已取消。
- 本地/云盘菜单行映射、三来源真实播放、队列写入回滚、MV3跨世界桥、持久化与完整生命周期没有通过验证。
- 17项断言验证的是适配原型，不等于规格里的26项功能验收通过。
- 菜单键盘导航会阻止方向键事件传播，避免触发宿主快捷键；这是隔离运行中发现并修正的问题。
- 菜单的桌面布局验证使用1280px测试视口；本原型不是面向窄屏的产品页面。
- 当前没有全局Audio/定时器/IPC劫持。sandbox.js 的媒体替身仅为隔离测试安全措施，不是宿主适配方案。

详细证据与下一步边界见[原型验证报告](../../docs/validation/version-adapter-prototype.md)。

## #2 的隔离 MV3 诊断

后续增加了只匹配 localhost fixture 的只读诊断扩展，并在复制的 1.7.2 Electron 运行时内复用原扩展管理器作隔离测试。它不是可安装交付；普通队列、账号及 file 桥仍有未完成项。运行前提、隔离限制、测试结果及未完成项见 [#2 诊断报告](../../docs/validation/ticket-2-mv3-diagnostic.md)。

另有显式启用的本地静音媒体探针，用来验证原生在线待播候选的实际媒体启动；默认诊断仍禁止播放。适用范围和测试边界见[原生下一首实验](../../docs/validation/native-next-playback-experiment.md)。

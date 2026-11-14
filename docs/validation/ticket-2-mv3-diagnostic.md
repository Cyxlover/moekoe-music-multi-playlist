# #2：隔离 MV3 诊断与仲裁门槛

> 最新更正：用户已取消插件待播，普通添加只追加目标列表末尾、不立即播放。旧的待播仲裁和重载清理不再是新插件功能门槛；现阶段证据及独立的三来源同 hash 风险见[普通队列与 file 页面](ordinary-queue-file-fixture.md)。用户自行触发的宿主原生待播仍是外部兼容边界，不能假定其内部状态为空。

> 后续更正（2026-11-15）：单曲循环不再由待播覆盖，自动失败沿用宿主规则。新的原生 `addToNext` 候选已得到一条隔离实际媒体启动证据，详见[在线待播实验](native-next-playback-experiment.md)；不能继续把单曲自然循环未接管当作独立阻塞。

日期：2026-11-14。结论：**只读诊断在隔离测试中通过；统一播放仲裁未通过，#2 保持未完成，#3–#7 仍受阻塞。**这不是可安装插件或实际客户端验收。

## 实际运行和隔离

- 测试只读原安装的 `resources/app.asar`，SHA-256 为 `f7aa9df0e31b7174bbaaa43c4a0935607073abce5e8c373b9273ba7f3deaab59`；原生产前端脚本独立验证 SHA-256 `5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee`。使用复制出的可执行文件及运行库，复制前后 EXE 的 SHA-256 为 `052a101b66c2ba9345c02d46eec08ca1a0491fb9abe8e665ab89bdca7611c05c`。测试确认 Electron 版本 `42.11.18`。
- 副本有自建 `resources/app`，不包含原程序 `app.asar`；测试先核对副本入口与仓库测试脚本相同、无副本 `app.asar`、EXE 不是安装位置，才启动。没有启动原安装的 EXE，也没有加载原程序的 main.js 或连接其单实例。每个测试使用新建临时 userData、sessionData、logs，并验证路径；清理前校验临时目录真实路径。子进程有 30 秒超时。
- 在 `ELECTRON_IS_DEV=0` 下，仅从原 ASAR 导入 `electron/extensions/extensionManager.js`，核对其插件目录恰为临时 userData 下的 `extensions`，从中加载本原型。测试核对 `getLoadedExtensions()` 的实际条目并执行诊断；不以加载函数正常返回代表成功。管理器源码中 `minversion` 未用于阻止此加载，清单标明 1.7.2 不构成兼容承诺。
- 页面是先前的 localhost 生产前端 fixture：账号、队列、preload、音乐 API 是虚构替身，媒体播放被禁用；服务器和页面 CSP 只允许本地资源。Electron 会话的 `webRequest` 只允许该测试端口及扩展协议，域名解析和代理另有限制；本次会话的拒绝请求计数为 0。测试没提供真实账号、票据或队列。上述隔离不能当作系统级网络防火墙证明。
- 原主窗口实际使用 `file://`，本测试只匹配 `http://127.0.0.1/*` 下的 fixture。没有执行真实主窗口加载、IPC、插件管理界面、系统媒体键、托盘或真实音频；不能把此结果称为目标客户端完整扩展兼容通过。

## 可运行原型

代码位于 [mv3-diagnostic](../../prototypes/version-adapter/mv3-diagnostic/manifest.json)。MV3 静态声明 MAIN 与 ISOLATED 内容脚本，以及无 DOM 的 Worker；没有额外 `permissions`、`host_permissions`、`moekoe_permissions`、远程脚本或运行依赖。该匹配范围专为测试，**不要安装到用户客户端**。

点击诊断时，隔离脚本先向 Worker 发仅包含 `action: diagnose` 的消息，之后向 MAIN 发带请求 ID 的限定动作。MAIN 核对构建指纹和活动 Vue/Pinia 结构，仅返回稳定虚构账号 ID、三种来源的数量，以及 `automaticArbitration: false`；账号对象和凭证不跨桥。未登录、构建或结构不符时返回固定错误，不进行写入或接管。诊断后立即释放订阅；页面退出时移除自有监听与界面。该原型没有存储命名空间或任意动作。

与[官方 moekoe-helper 固定模板 `0250bb2`](https://github.com/MoeKoeMusic/moekoe-helper/tree/0250bb2aa89fac68ab3feecfc262519ae85d7832)的[本地源码核对](../research/official-plugin-docs.md)相比：模板的内容脚本默认 ISOLATED、匹配 `<all_urls>`、在 `document_end` 运行；本诊断只匹配 localhost，使用 `document_idle` 并显式增加 MAIN 脚本。模板申请 `storage`、提供 popup 并保存配置；诊断不申请存储权限、无 popup，也不保存状态，增加了仅支持只读诊断的跨世界桥。模板的 `minversion` 为 `null`，本原型声明 `1.7.2`；声明不替代目标主窗口实测。原型不是模板的本地副本，比较基于固定版本文档与源码，未将后续未核对模板视为相同。

`postMessage` 通道对同一页面并非认证边界：恶意页面能够仿造符合字段形状的回应。隔离脚本拒绝额外字段和非预期值，但不能鉴别形状完全合法的伪造结果；因此此桥只用于本地合成只读诊断，不能用于授权、可信状态或写操作。

## 复现

需要 Windows、Node.js 和指纹匹配的已安装资源。以下准备动作只复制固定运行时文件到不存在的新目录，不修改源安装；需先创建目标父目录，并将路径按机器实际情况修改。副本不包含真实应用入口或原用户数据。此脚本只创建测试副本，不生成安装包。

```powershell
# 从当前仓库根目录开始；目标目录必须不存在。
Set-Location .\prototypes\version-adapter
$fixtureRuntime = Join-Path $env:TEMP 'moekoe-runtime-new'
.\test\prepare-runtime.ps1 -Destination $fixtureRuntime
$env:MOEKOE_TEST_ELECTRON = Join-Path $fixtureRuntime 'MoeKoe Music.exe'
node mv3-diagnostic/build-main.mjs
npm test
npm run test:mv3
```

修改测试入口后需将 `test/mv3-electron.cjs` 复制到该副本的 `resources/app/index.cjs`；测试会比较字节并拒绝旧入口。`MOEKOE_PROTOTYPE_ASAR` 可指定同指纹 ASAR；必须有与原安装结构相邻且同名的原 EXE 供“不能启动原安装”检查。副本由使用者自行保留或清理。

启动副本前还会检查 `resources/app/package.json` 的 `main` 解析到未重定向的 `index.cjs`；准备脚本在创建目标目录前拒绝任何父级 junction 或其他 reparse point，避免绕回安装目录。请求在等待 Worker 期间即占用诊断会话，页面退出使在途回复失效，过期定时器不能覆盖后续结果；收到回复前必须已经发出对应请求 ID。

## 结果与测试过程

- `npm test`：13 项通过，包括原有 9 项规则测试、3 项使用合成浏览器平台的诊断会话测试和 1 项启动入口负测。`npm run test:mv3`：6 个隔离 Electron 会话及 1 项 junction 目标拒绝测试通过。前者覆盖正常往返、拒绝含额外字段的伪造回复、脚本标识失配、页面重载后控件唯一、双击后经过原超时窗口仍保留成功结果，以及按钮拦截与合成键盘事件的对照；每次观察到 0 次媒体播放尝试。失配测试移除页面模块脚本的 `src`，验证的是标识缺失；它不是篡改脚本字节的运行测试。多活动播放器拒绝和订阅清理有既有规则测试，不等于扩展重载/卸载已完整验收。
- 第一轮先执行 `node --test test/mv3-session.test.mjs`，真实失败是缺少 `mv3-diagnostic/manifest.json`；实现后在隔离 Electron 中正常会话通过。第二轮加入带多余 `token` 字段的页面伪造回复，真实失败为结果 `accountId` 是伪造的 `999`；限定回复字段和值后，同一命令通过。此检查不声称抵抗符合完整形状的伪造。
- 中间 Edge 149 的独立测试未观察到扩展注入；后改用原版 Electron 副本。Electron 的临时非持久 session 明确拒绝扩展，改用临时 userData 下的 defaultSession；这些失败没有记为目标宿主通过。
- 在同一隔离会话对原生下一首按钮加可撤销的捕获监听，先观察无操作静默时段，再点击按钮并合成 `keydown`，其 `key` 和 `code` 均为 `ArrowRight`。只统计 `/privilege/lite` 与 `/song/url` 两条已核对的本地模拟准备接口：静默和拦截按钮阶段均无新增，键盘阶段有新增。探针退出时移除监听并销毁测试窗口，避免延迟重试继续运行；这只证明合成键盘路径绕过按钮拦截，不证明实体键、最终选曲或开播。该测试先因缺少分段结果失败，添加静默对照与过滤后通过；更早的实验只设置 `key` 未触发宿主，核对宿主使用 `event.code` 后才得到有效观察。
- 续接修复中，`node --test --test-name-pattern='without an issued' test/isolated-session.test.mjs` 首先实际失败：Worker 未返回时，没有请求 ID 的回复被显示为成功；增加已发出 ID 的条件后同命令通过。此为隔离脚本的合成平台测试，不解决页面伪造符合形状的合法 ID 回复的问题。

## 统一播放仲裁：仍未通过

已有[生产前端隔离复现](version-adapter-prototype.md)中，原生下一首绕过三个 exposed 播放包装，仅触发本地模拟准备请求；0 次媒体播放不能证明开播。进一步固定构建源码核查发现，按钮点击、键盘、IPC 和重试可绕开彼此的局部包装；自然结束在单曲循环和顺序末项时甚至不一定进入同一个 next 闭包。播放器私有音频、模式、推进函数和重试句柄没有在已核对实例接缝中找到可恢复的统一入口。此处是静态核查与既有动态复现，不是穷尽所有方案的证明。

本报告原实验尚未证明 A→B→C→原后续、三来源实际开播和实体系统事件。后续隔离实验已在顺序模式、校正队列条件下观察本地合成媒体 A→B→C→D；随机、暂停、旧待播清理等仍待验证。最新规格确认单曲循环继续原生循环、失败沿用宿主规则；当前曲保护，清空当前列表需停止并清除待播。组件重建的异步与监听风险、整页重载的隔离候选及无中断重排反例详见[在线待播实验](native-next-playback-experiment.md)。不得以按钮拦截、模拟请求成功或切换全局模式替代证据；#2 尚未因单一候选通过而完成。

用户最新范围只取消本地及云盘歌曲的右键添加入口；两者队列播放、记录和恢复仍在目标中，在线右键入口也仍保留。这里的三来源读取仅是隔离诊断，不代表上述目标已经实现或验证。

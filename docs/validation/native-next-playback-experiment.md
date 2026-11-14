# 在线待播原生路径：隔离播放实验

日期：2026-11-15。本记录只验证 #2 的候选接入，不是完整多列表实现。当前规则保留单曲自然循环和宿主失败处理；清空当前列表需停止并清除待播，具体权威规格见主需求文件。

## 隔离环境

沿用 [MV3 诊断实验](ticket-2-mv3-diagnostic.md)的 ASAR 与生产 JS 双指纹、复制版 Electron 42.11.18、原扩展管理器、独立临时 userData 和本地网络限制。只在 `?playback=1` 测试页启用本地合成在线 API 和 1.2 秒静音 PCM；窗口被 Electron 静音，媒体地址仅指向 localhost。该模式不替换 Audio 或其原型、不拦截播放调用，不启动安装目录下的 EXE。旧诊断页仍禁用媒体播放。

生产组件调用真实 Chromium 媒体引擎播放合成音频；Electron 的 `media-started-playing` 事件与宿主 `currentSong.hash` 一起记录各次媒体启动。播放器实际本地媒体开始不是模拟 API 返回结果，但这仍不是物理音频输出、真实酷狗资源或真实账号的证明。

## 顺序模式：候选通过一个场景

初始宿主队列 A、D，顺序播放模式 `3`；宿主开始实际播放 A 后，测试调用已核对的 `PlayerControl.exposed.addToNext` 加入 B、C，之后只使用该实例的 `MusicQueue.setQueue` 将可观察队列校正：

- 原生操作后的队列为 A、C、B、D；原生私有 `NextSong` 则按调用顺序消费 B、C。
- 校正后的队列为 A、B、C、D。真实本地媒体的启动事件和当前歌曲共同观察到 A→B→C→D，前后模式均为 `3`。
- 该场景说明顺序模式下补正队列顺序并复用宿主 FIFO **存在可行候选**；它不代表仅调用 `addToNext` 即满足需求，也不证明拖动重排能同步私有 FIFO。

运行（按实际位置设置隔离副本路径，事先遵循诊断报告的准备和入口检查）：

```powershell
Set-Location .\prototypes\version-adapter
$env:MOEKOE_TEST_ELECTRON = '<隔离副本绝对路径>\MoeKoe Music.exe'
node --test --test-name-pattern='online native next' test/mv3-session.test.mjs
```

新增测试先因会话未提供 `playback.started` 失败；接入合成音频与观测后同一命令通过。测试开始前需把当前 `test/mv3-electron.cjs` 复制到隔离副本的 `resources/app/index.cjs`；预检会拒绝不同入口。静音本地音频探针不会读真实账号和队列。

## 删除与清空：源码核对，尚非运行验收

固定源码 [QueueList.vue](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/QueueList.vue#L4-L25) 对当前 hash 对应的行不显示删除按钮；删除其他行通过复制队列、删除和 `setQueue`，清空按钮直接调用 `clearQueue`。[MusicQueue](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/stores/musicQueue.js#L18-L25) 的删除和清空只改队列数组；上述关键逻辑已在固定指纹的实际 ASAR bundle 中对照。

按 [PlayerControl 自然结束](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L409-L422)和[下一首分支](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1101-L1157)静态推导：清空不会由上述数组操作主动暂停音频；单曲循环维持原生循环；空队列的顺序模式在结束时满足 `-1 === -1` 而返回，其他非单曲模式走空队列提示。若通过内部操作移除当前曲而队列仍非空，待播优先；无待播时当前 hash 找不到，宿主选择队首，未必是被删曲原来后一首。以上是源码推导，没有逐场景实际验证弹窗、播放状态或重新开始行为。原生界面没有“删除当前曲”入口，不应声称只复用现有 UI 就支持该操作。

### 清空后重建队列会使旧待播回流

独立的顺序模式隔离会话使用相同的本地静音音频：播放 A，调用宿主原生 `addToNext(B)`，调用 `MusicQueue.clearQueue()` 后观察空数组，再通过 `setQueue([D])` 重建非空队列。点击原生下一首后，Electron `media-started-playing` 事件和宿主当前曲一起显示 B 开始播放，队列变为 `[D, B]`；前后模式均为 `3`。这证明该场景的清空没有清掉宿主私有待播，旧 B 在重建后被选中并重新进入队列；不能把原生清空解释成清空待播。此观察是隔离合成资源的实际媒体启动，不证明真实账号下的行为或决定用户应采用何种清空语义。

`node --test --test-name-pattern='clearing the native' test/mv3-session.test.mjs` 先因缺少此观察结果失败，加入相同隔离环境中的最小探针后通过；没有实现额外的清空或删除策略。

### 原生点歌和播放全部不能清除旧待播

在各自独立的静音音频会话中，先播放 A 并通过宿主 `addToNext(B)` 安排 B，然后分别使用已暴露的 `addSongToQueue(D)` 主动点歌、`addPlaylistToQueue([D], false)` 播放全部，或先用 `setQueue([D])` 替换当前队列再点播 D。三种操作均实际启动 D；此时点击原生下一首，媒体启动事件与当前曲共同显示 B 开始，得到 A→D→B。前后播放模式都为 `3`。这证实上述已测试入口和队列替换不能用于清理旧 B。

`node --test --test-name-pattern='native song selection' test/mv3-session.test.mjs` 和 `node --test --test-name-pattern='native play all' test/mv3-session.test.mjs` 分别先因尚无对应观察结果失败，接入各自隔离会话后通过。这里的通过是复现旧待播回流，不是满足“主动点歌清除旧待播”的产品验收。

[SongQueue](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/SongQueue.js#L16-L49)在创建实例时初始化私有 `NextSong`，但 [PlayerControl 的暴露接口](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1804-L1941)没有提供清除或重排该数组的操作。[PlayerControl 卸载](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1755-L1792)会调用 [AudioController.destroy](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/AudioController.js#L279-L286)，暂停并重载音频；明确清空、主动点歌和切换播放列表允许终止旧播放会话，因此可进一步研究实例重建，而普通整理仍不能用它打断当前歌曲。卸载还会调用 `ipcRenderer.removeAllListeners` 删除多个频道的全部监听，目标 preload 将其直接转发至 Electron IPC；可能影响其他监听者，须验证并限制，不能视为仅清理插件资源。组件重建、旧异步结果、模式与音量保持及新实例是否自动播放尚未通过验证。

目前没有在已核对的暴露方法和活动实例上找到可恢复、不中断当前曲的旧待播清除入口。这不是穷举全部可能实现方式，也不能推断随机模式等其他场景不可能；但仅调用目前验证过的原生 `addToNext`、点歌、播放全部或队列清空，不能保证主动点歌或真正切换列表后旧待播不回流。若最终清空规则也要求清除待播，相同缺口同样适用；清空的最终语义以更新后的权威规格为准。

## 仍需核查

随机模式、暂停添加、单曲循环下的待播行为、连续重复添加与手动重排、主动点歌和切换列表时清除旧待播，以及真实在线鉴权和系统入口均未在此实验通过。私有 `NextSong` 的插入、消费与清理边界尚需逐项证明；模式保持不变并不自动解决这些问题。#2 是否通过应依据更新后的权威规格及实际验证，不以本次候选单独认定。

# 版本锁定内部适配层：可评审提案与停止条件

日期：2026-11-14。状态：**proposed，未获批准、未实现、未运行验证**。

本报告回答“现在应该怎么办，想办法解决”。本轮只读官方固定源码及实际安装资源，只新增本文；没有读取真实账号票据、操作客户端、编写功能代码或改动安装包。当前规格及 ADR-0001 继续有效；本文不能自行放开限制。

## 结论

实际生产包仍保留一条可定位的内部接入线索：**外层 Vue 挂载容器 → 运行中组件树/Pinia → PlayerControl 暴露的三来源播放包装**。它比假设生产 DOM 有 `__vueParentComponent` 更具体，可以成为版本锁定的能力原型，但尚不能称为完整解决方案。

如用户愿意继续独立插件路线，至少需要重新批准两项边界：

1. 允许一个受版本限制的 MAIN 宿主适配层访问指定 Vue/Pinia 内部对象；业务其他模块不访问这些对象。
2. 本地、云盘和队列没有原歌曲菜单的页面，允许插件补充菜单，并明确它是插件菜单。当前证据没有证明能独立挂载原 ContextMenu，因此不能用“复用原组件”规避 Q36。

此外还须另行授权最小原型代码及实际客户端验证。**即使批准这两项，也不能承诺完整规格可交付**：待播优先、随机/单曲循环、当前曲移除后的推进、失败跳过存在第三组技术缺口。若不能找到可恢复的播放仲裁接缝，应停止该路线，不扩大成全局 Audio/IPC/原型猴补工程。

如果用户要求保留全部已确认行为，并且希望获得可维护的完整实现路径，更明确的工程方向是：在宿主 owning source 增加受限的账号、队列、播放仲裁和原菜单扩展契约，再由独立 MV3 插件使用。宿主改动可以提交给上游，或在用户明确允许后维护版本锁定的 fork；前者等待上游接受，后者需要放开“不改主程序”，也不能把 fork 称为官方发布。本轮没有修改或提交上游。

## 1. 证据基线

| 项目 | 本轮静态证据 |
| --- | --- |
| 实际资源 | `E:\酷狗音乐概念版\MoeKoe Music\resources\app.asar`，44,284,535 字节 |
| ASAR SHA-256 | `f7aa9df0e31b7174bbaaa43c4a0935607073abce5e8c373b9273ba7f3deaab59`，与前轮记录一致 |
| 实际前端 | 包内 `dist/assets/index-8oha73DT.js`，853,914 字节 |
| 前端 SHA-256 | `5a10f8495131c0f9ecc809937d9b2b246fbf55f36a0af3bf8a01b24fbbf1d3ee` |
| Vue 版本字面量 | 实际 bundle 保留 `3.5.44`；不是进程实测 |
| 官方对照 | [MoeKoeMusic 固定提交 b548261](https://github.com/MoeKoeMusic/MoeKoeMusic/tree/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4) |

ASAR 在内存解析，没有解包落盘。下文 byte 为实际前端 UTF-8 **零基字节偏移**，只适用于此文件哈希。官方源码用于解释 owning 调用链；没有宣称整个安装前端与该提交逐字一致。

## 2. 生产环境的具体接入候选

### 2.1 根容器与组件树

**源码确认（实际 bundle）：**

| 位置 | 短片段 | 含义 |
| --- | --- | --- |
| L2 byte45339 | `a.__vue_app__=c` | 挂载把 app 引用放在容器上 |
| L2 byte61103 | `t._vnode=e` | renderer 保存容器根 VNode |
| L3 byte86963 | `e.config.globalProperties.$pinia=i` | Pinia 安装在 app 的 globalProperties |
| L3 byte87094 | `_s:new Map` | Pinia 保留运行中 Store Map |
| L57 byte619857 | `ref_key:` 后为 `playerControl` | HomeLayout 保留 PlayerControl 的组件 ref |

这些代码在生产包内真实存在。相反，全文没有 `__vueParentComponent`、`__vue__` 或 `__v_cache` 字符串；app 对象有 `_instance:null`，没有找到相应赋值。因此不能采用开发环境文章常见的 DOM 调试属性或 `app._instance` 作为本版本前提。

候选入口应从**实际挂载的外层容器**定位 `container._vnode.component`，并验证它的 appContext 对应 `container.__vue_app__`，而非只找任意一个同名元素。`dist/index.html` 有挂载用 `#app`；[App.vue](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/App.vue#L1-L7) 又渲染一个 `id="app"`，不能凭 ID 唯一性作假设。[main.js](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/main.js) 确认创建 app、安装 Pinia、最后 mount。

**方案建议：**以有界遍历检查 `component.subTree`、VNode children、实际生效的 suspense 分支等，按 `type.__name` 和方法形状交叉识别组件。不能把固定数组下标、历史 KeepAlive 缓存或相同组件名当作唯一身份；必须限定本主窗口、当前挂载树及唯一活跃实例。此遍历尚未执行于客户端。

[HomeLayout.vue L19–38](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/layouts/HomeLayout.vue#L19-L38) 确认播放组件始终在布局中，路由页收到 `playerControl` prop。实际 bundle 的 HomeLayout 定义位于 L57 byte616968。可评审的两条候选链为：

- `outerContainer._vnode.component → 活跃组件树 → PlayerControl.component.exposed`。
- `outerContainer.__vue_app__.config.globalProperties.$pinia._s → get('MoeData') / get('MusicQueue')`。

也可用 HomeLayout 实例的 `refs.playerControl` 作交叉核对；Vue 暴露代理会解包 Ref，原始 `component.exposed` 和父 ref 的读写语义需要分别测试。生产 `<script setup>` 的局部变量常封闭在 render 闭包中，不能由“能拿到实例”推导出 `setupState` 含所有变量。

### 2.2 账号最小读数

[store.js L18–65](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/stores/store.js#L18-L65) 和实际 bundle L11 byte176934 确认 `MoeData` Store 有 `UserInfo`，登录赋值、退出清空。拟适配器只选择 `UserInfo?.userid`，并通过该 Store 的 `$subscribe` 检测身份变化；必须验证直接赋值、异步登录、退出和连续切换的订阅时序。

不把整个 UserInfo、`$state`、MoeData 持久化文本、Config、Device 或订阅回调的完整 state 克隆到插件。跨世界只传已校验的账号 ID 或未登录状态；不传 token、Cookie。订阅原始参数可以包含敏感状态，适配器不得打印或转发它们。本轮没有读取实际 Store 内容。

**待验证：**Store 已创建的时点、userid 类型、无效身份处理、同步订阅行为，以及旧账号异步任务是否能在身份变化前全部失效。不能只观察一次 userid 读取就把 G1 标为通过。

## 3. PlayerControl 暴露了什么，队列如何变化

**源码确认：**[PlayerControl.vue L1928–2071](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1928-L2071) 暴露：

| 类别 | 方法/状态及关键副作用 |
| --- | --- |
| 状态 | `playing`、`currentSong` |
| 暂停 | `pause()`，会进入宿主暂停逻辑 |
| 在线单曲 | `addSongToQueue(hash,name,img,author)`：清自动切换计时器、暂停音频、准备歌曲；有 `result.song` 时 await `playSong`；返回准备结果 |
| 本地单曲 | `addLocalMusicToQueue(localSong)`：同样暂停，调用本地准备及 `playSong`；返回 song 或 error |
| 云盘单曲 | `addCloudMusicToQueue(hash,name,author,timeLength,cover)`：同样暂停、准备并调用 `playSong`；失败可能启动原自动切换 |
| 批量/其他 | `addLocalPlaylistToQueue`、`getPlaylistAllSongs`、`addPlaylistToQueue`、`addToNext`、`addCloudPlaylistToQueue` |

实际 bundle L57 byte589534 的 expose 对象保留了上述单曲包装；其 `ft/mt/pt` 分别是内部准备函数，成功分支都调用压缩名 `on(...)` 的 playSong。它们与 URI listener 仅调用准备函数的路径不同，但仍是内部组件 API，不是官方插件协议。

`MusicQueue.getQueue/setQueue` 的 owning source 是 [musicQueue.js L3–25](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/stores/musicQueue.js#L3-L25)，实际 bundle L48 byte400076 保留该实现。`setQueue` 只替换数组，不会自动播放，也不会同步修复 PlayerControl 闭包内的随机历史、NextSong 或当前曲。不能把替换队列称为原子播放事务。

### 3.1 保持顺序的候选操作

三来源准备函数都先按 **hash** 在队列内查找；找到时不会插入新位置，未找到才插当前曲之后或末尾。本地找到后会合并更新该条目；在线/云盘找到后主要更新 currentSong。

- [OnlineMusicQueue.js L247–262](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/OnlineMusicQueue.js#L247-L262)
- [CloudMusicQueue.js L60–75](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/CloudMusicQueue.js#L60-L75)
- [LocalMusicQueue.js L197–216](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/LocalMusicQueue.js#L197-L216)

**方案建议：**显式点播另一列表时，先在同一账号事务中保存当前运行队列及当前曲，再 `setQueue` 安装目标顺序，随后调用对应来源的暴露包装。目标条目已在队列内时，准备函数通常不会再次插入，因而可望保持顺序。必须禁止并发操作，播放后检查完整队列和真正播放状态；失败时只能在账号及事务仍一致时恢复操作前队列。首次接入和仅添加歌曲不应调用这些会先暂停的包装。

这不是无副作用的可靠事务：在线/云盘准备期间就写 currentSong；`playSong` 自己 catch 音频错误，返回 `{song}` 不等于音频播放成功。包装还可能调度宿主的自动下一首。恢复数组不能保证恢复原音频、原秒数或计时器；不能对失败回滚作出超出证据的保证。[PlayerControl.vue L974–1077](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L974-L1077)

### 3.2 原始来源对象与播放业务复用

适配器可在 MAIN 内保留歌曲对象的原始来源字段，业务层另用“来源 + 稳定来源身份”作插件身份，避免把三来源都压扁成在线 hash/name。但不能声称宿主所有入口都支持完整原对象：在线/云盘单曲包装只收指定参数，云盘准备结果没有保留 fileid；额外来源元数据需作为插件条目旁路保留，并与宿主当前曲逐项对照。

本地包装接收完整对象，可继续交给宿主处理 file/handle、权限、URL、封面、音频和歌词。跨世界存储仅保留经过验证的可持久来源描述；文件句柄与 File 等能力对象保留在 MAIN/宿主，不能 JSON 化到 chrome.storage 后声称可恢复。宿主通过 `LocalMusicDB/folderHandles` 的 `localSong:<hash>` 恢复文件，但只有实际保存过句柄且权限仍有效时才有恢复条件。[LocalMusicQueue.js L69–115](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/LocalMusicQueue.js#L69-L115)、[L143–190](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/songQueue/LocalMusicQueue.js#L143-L190)

**硬缺口：**在线与云盘可能共享同一 hash；插件复合身份并不能修好宿主内部的 `findIndex(song.hash===hash)`。两种来源相同内容共存时，当前曲定位、去重与原生下一首可能混淆。不得擅自给宿主 hash 加前缀，否则会改变真实请求参数。原型必须包含同 hash 跨来源场景；未通过便不能声明三来源混合队列符合规格。

## 4. 菜单：在线可研究包装，无入口页面不能假装已有原组件

### 4.1 在线原菜单

[ContextMenu.vue L64–72](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/ContextMenu.vue#L64-L72) 的 `openContextMenu(event,song,Id)` 保存 song；[L167](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/ContextMenu.vue#L167) 只 expose 此方法。实际 bundle L57 byte621994 保留 expose。若允许私有适配，可研究在当前活跃实例 `exposed.openContextMenu` 外包装：按原 this/参数调用原方法，同时在 MAIN 保存本次菜单的可靠对象，注入的“添加到播放列表”只持有本次上下文的受限句柄。

它只能截获调用方已经传入的对象。例如首页可能已把原歌曲投影成少数字段，包装无法凭空恢复丢掉的来源信息。父组件是否缓存了旧函数引用、菜单打开/关闭与路由销毁是否可观测、Vue 重渲染是否移除新增 DOM、右侧子菜单是否可正确进入，均须实测。旧函数需逐实例保存，卸载只恢复仍由本插件持有的包装，不能覆盖其他修改。

### 4.2 本地、云盘和队列

**源码确认：**LocalMusic、CloudDrive 没有 ContextMenu 实例或右键绑定；HomeLayout 只挂 PlayerControl/路由/引导，也没有全局 ContextMenu。PlayerControl 的 QueueList 同样没有歌曲 ContextMenu。已经访问过在线页、KeepAlive 曾缓存一个在线菜单，不等于无入口页面有可见、可复用的官方菜单。

[LocalMusic.vue L111–150](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/LocalMusic.vue#L111-L150)、[CloudDrive.vue L104–143](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/views/CloudDrive.vue#L104-L143)、[HomeLayout.vue L1–39](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/layouts/HomeLayout.vue#L1-L39)、[QueueList.vue L11–30](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/QueueList.vue#L11-L30)

存在取得正确本地/云盘歌曲对象的**私有候选**：当前页面的 RecycleScroller `props.items` 是 filteredTracks；实际行 VNode 的 key 分别为 cacheKey/hash，VNode.el 对应真实行。可研究把右键 DOM 行与当前渲染 VNode.el 关联，再用 VNode.key 在此 scroller 的 items 中唯一匹配，而不是按显示文本/序号猜测。实际 bundle 云盘 L60 byte803135、本地 L61 byte822175 保留 items、key-field 与插槽行 key。虚拟复用期间对象匹配是否可靠仍待验证；这个 items 只是该页面当前已加载/过滤的数据，不是整个账号音乐库。

**未证明的建议必须排除：**拿到 ContextMenu 的 component.type，并不等于拿到与宿主同份 Vue 的 `h/render/createApp` 挂载入口。当前没有确认其模块导出该类型或 renderer；不能用复制官方源码、动态 eval bundle、调用裸 setup、复用不活跃缓存 DOM或另外捆绑一份 Vue，冒称已复用官方原组件。故本提案没有一条已证实的“原组件独立挂载”实施路径。

即便未来找到了这种挂载能力，原 ContextMenu 的收藏/分享/下一首按在线 `FileHash/OriSongName` 工作；本地歌曲不能因此获得对应云端功能。无授权本地上传语义，不能把本地 hash 填进在线收藏/分享；云盘收藏也不能只因有 hash 就认为适用。[ContextMenu.vue L94–132](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/ContextMenu.vue#L94-L132)；宿主 [PlaylistSelectModal.vue](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlaylistSelectModal.vue) 另有云盘不支持加入歌单的判断。新增菜单只能提供来源适用的动作，不能保留看似可点但实际错误的在线功能。

如果不修改宿主，现实的备用菜单路径就是用户另外批准插件补充菜单。它可以使用宿主主题样式和右侧悬停交互，但仍是插件菜单，需正式调整 Q36；不允许时 G2 继续阻塞完整目标。

## 5. 单一适配层仍未覆盖完整播放仲裁

这是决定是否值得开始完整实现的停止点，不能等功能写完再发现。

| 行为 | owning source 与缺口 |
| --- | --- |
| 三来源 FIFO 待播优先 | 原 NextSong 只存在线字段，其消费统一走在线准备；不能直接放本地/云盘对象。[SongQueue.js L25–49](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/SongQueue.js#L25-L49)、[PlayerControl.vue L1183–1204](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1183-L1204) |
| 随机/单曲循环下优先 | mode、audio、onSongEnd、playSongFromQueue 没有 expose。单曲模式设置 audio.loop，onSongEnd 遇该模式直接 return；只改队列顺序无法覆盖。[PlaybackMode.js](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/PlaybackMode.js)、[PlayerControl.vue L429–442](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L429-L442) |
| 原生下一首全部入口 | UI、键盘、IPC和自然结束调用 setup 闭包中的方法；替换 exposed 方法不会替换这些闭包。[PlayerControl.vue L1480–1525](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1480-L1525)；音频为 new Audio，ended 监听在 [AudioController.js L232–235](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/player/AudioController.js#L232-L235) |
| 移除当前曲后正确续播 | 原下一首按当前 hash 找索引，找不到就从0开始；清空还可能弹空队列提示。仅 setQueue 不等于“当前曲播完后接原后续/停止”。[PlayerControl.vue L1171–1233](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L1171-L1233) |
| 自动失败至多一轮 | 原自动切换计数上限为5，延迟3秒继续闭包内下一首；与任意长度列表的一轮上限不同。[PlayerControl.vue L729–748](https://github.com/MoeKoeMusic/MoeKoeMusic/blob/b54826180ff6b11b5f2e9e7672ad33b11cfd92d4/src/components/PlayerControl.vue#L729-L748) |

**当前判断：**一个窄适配层可以复用宿主的解析、鉴权、文件权限、音频与歌词，而不复制播放器业务；但它现有可见方法不足以仲裁所有推进路径。不能通过观察 currentSong 已变再强行切一次，把短暂播放错曲视为符合原需求；也不能用短期改变全局播放模式、把当前曲留在隐形队列、禁止某些原生快捷键等手段静默降低规格。

若最小原型找不到覆盖上述路径、可限制影响且可恢复的接缝，完整目标应转向宿主契约。不要仅因账号和手动点播演示成功就开始全面UI、持久化和打包。

## 6. 最小原型与自动拒绝策略（全部未执行）

阶段按证据递进，用户批准后才执行。它不是整套功能开发，也不自动授权部署。

1. **无写入探针**：目标主窗口验证 ISOLATED↔MAIN 桥、根容器、唯一 PlayerControl、Pinia 两个 Store、暴露方法及虚拟行身份；只返回能力布尔值与必要版本信息。账号测试只读取选择后的 userid，不输出真实值到日志。实例或路径不一致立即拒绝接管。
2. **账号与生命周期**：用户可用客户端后，以受控账号流程验证登录/退出/切换、页面刷新、重启、Worker休眠及旧异步结果失效；新增权限按实测需要收敛。
3. **完整队列/手动点播**：用户准备可恢复的在线、本地、云盘样本，至少包含来源同名、跨来源同 hash、本地重启恢复和失败样本。先读完整快照，再验证不打断的 setQueue/顺序变更、来源包装的真播放结果与失败恢复。需要播放/队列写入授权。
4. **仲裁止损试验**：在任何完整功能实现前，证明三来源 FIFO 覆盖随机/单曲循环、UI/键盘/系统媒体/托盘与自动结束，证明移除当前曲和一轮失败停止；若无合适接缝，记录失败并终止内部适配方案。
5. **菜单止损试验**：在线包装取得本次正确对象；本地/云盘/队列只有另获批准的插件补菜单时才测试，明确记录它不满足原 Q36。重排、过滤、虚拟滚动及多次路由切换不得错配歌曲，不适用原动作不得触发。

拟兼容策略：只认本报告安装前端指纹和经过验证的结构，不把“版本1.7.2”当完整指纹；管理器的 minversion 也不能限制未来版本。插件世界读取/计算实际资源指纹的方法仍需验证，做不到就不能宣称有可靠哈希校验。至少验证当前脚本 URL及方法/组件结构，并在无法确认精确兼容构建时拒绝启用，而非猜测继续。

拟失败策略：

- 所有检查完成前不改队列、不挂菜单、不订阅写入流程；任一必要能力失败，显示“该构建未验证，已停用接管”。
- 每次操作带账号代次和事务ID；响应过期即丢弃。身份变化先废止旧操作，避免把旧队列恢复到新账号。
- 订阅、MutationObserver、事件和包装函数逐实例登记；卸载/失败只清理本插件拥有的改动，恢复原函数引用，保留当前宿主队列；不回滚到首次启用的旧队列。
- 写入中失败只允许恢复同账号同事务的操作前队列，不自动重播、不宣称能恢复原播放秒数。若不能确认宿主计时器/音频仍受控，暂停后标明需刷新/重启；这不是运行中完全自动无痕回滚。
- 已发生宿主内部播放副作用时，数组恢复不足以保证完整恢复。原型若不能证明失败路径安全，应拒绝该操作，不以宽泛 try/catch 掩盖。

## 7. 三条路径如何选择

| 路径 | 需要调整/付出 | 能明确得到什么 | 当前建议 |
| --- | --- | --- | --- |
| 等待上游公开契约 | 上游开发、接受并发布账号/队列/菜单/仲裁能力；时间不可保证 | 长期可维护、独立插件可守住不直接私有对象的边界 | 严格保留现有限制时唯一可依赖的长期方向；现在不能承诺交付时间 |
| 版本锁定内部适配原型 | 用户批准私有适配、无原入口时插件补菜单，并另行批准原型/运行验证 | 可以具体验证G1、完整队列、三来源手动播放及局部菜单；完整推进仍有硬缺口 | 只适合限时证伪/验证，不能直接作为完整功能实施承诺 |
| 上游贡献或用户维护的宿主 fork + 独立插件 | 用户明确批准宿主源码调整/客户端替换；上游发布另有接受条件，fork需维护 | 在 owning source 增加精确接缝，能够按全规格设计播放仲裁、来源身份与原组件菜单入口 | 保留完整目标时技术路径最明确；不在本轮实施 |

宿主契约应至少覆盖：只返回 userid 的账号快照和变化代次；来源复合身份的完整队列快照/事务替换；指定来源歌曲播放及明确的开始/失败回执；所有 next/end/error/loop 路径统一的待播决策；本地合法句柄恢复；原 ContextMenu 的来源载荷和注册项，并在 LocalMusic/CloudDrive/QueueList 明确绑定来源适用的原组件菜单。这个契约属于后续设计建议，不是本轮发现的现存 API。

当前没有修改 [ADR-0001](../adr/0001-host-integration-boundary.md)、[已确认规格](../requirements/multi-playlist-spec.md)或 [AGENTS.md](../../AGENTS.md)。没有通过G1/G2/G3，也没有执行任一功能验收；路线选择、限制调整和后续开发都仍需用户明确决定。

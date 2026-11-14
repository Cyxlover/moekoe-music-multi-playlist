## Agent skills

### Issue tracker

任务和规格使用 GitHub Issues。创建、读取或更新任务前，阅读 `docs/agents/issue-tracker.md`。

### Triage labels

使用默认五种 triage 标签。分类或调整任务状态前，阅读 `docs/agents/triage-labels.md`。

### Domain docs

采用 single-context 布局。探索代码前，阅读 `docs/agents/domain.md`。

## Project scope

开发 MoeKoe Music 的独立 Chromium Manifest V3 插件；功能由用户指定。
需求规格已于2026-11-14获得用户最终确认，需求澄清阶段已结束；该确认不授权开始实施。
用户已选择路线A：允许1.7.2版本锁定私有对象适配。
菜单与来源范围见 `docs/adr/0004-online-only-add-menu.md`：仅在线歌曲新增右键添加；本地/云盘保留队列播放、记录及恢复。
播放、删除与清空按 `docs/research/native-playback-behavior.md` 的综合规则执行：当前曲保护；确认清空当前列表即停止并清内容和记录，保留模式；普通整理不断音。
最新范围见 `docs/requirements/limited-v1-scope.md`：取消插件待播，任意目标列表统一追加；同来源重复不移动，同列表同 hash 跨来源需明确冲突选择，只采用一种来源。进入实现前阅读当前 `docs/requirements/multi-playlist-issue-spec.md`。
当前授权原型代码和隔离验证，不安装到当前异常客户端、不操作真实账号/队列，不生成发布安装包。
具体范围及对旧限制的替代见 `docs/adr/0003-version-adapter-prototype.md`；按最新范围验证普通队列及来源能力；不再以已取消的待播仲裁作为门槛。
保留现有文件，不修改 MoeKoe Music 主程序，不执行部署或发布。

讨论需求或进入实现前，阅读 `docs/requirements/multi-playlist-spec.md`、
`docs/requirements/multi-playlist.md` 和 `GLOSSARY.md`；核对规格的最终确认状态。
已确认规格和36项访谈答案不等于功能开发授权；保持目标需求与已验证能力的区分。

## Technical evidence

设计插件接口、选择权限或调整版本兼容前，阅读
`docs/research/plugin-architecture-and-plan.md`；核对官方规范和文档冲突时，阅读
`docs/research/official-plugin-docs.md`。其中记录了固定源码提交和来源链接。
涉及账号隔离、原生菜单或三类来源混合播放时，还须阅读
`docs/research/account-and-menu-feasibility.md`，先处理其中的能力门槛。
用户授权的源码核查结果见 `docs/validation/validation-summary.md`；三项门槛均未验证通过，
不能把内部方法存在、源码核查完成或moekoe协议入口视为完整功能已可实现。
路线A的隔离原型和运行证据见 `prototypes/version-adapter/README.md` 及
`docs/validation/version-adapter-prototype.md`：账号/队列读取/在线菜单子集已在生产前端隔离环境验证，
原生下一首绕过 exposed 包装已复现；旧待播仲裁已取消，普通队列与来源验证仍未全部完成，尚非正式插件交付。

- 将结论区分为源码确认、文档说明、方案建议、待验证；源码阅读不等于客户端运行通过。
- 本阶段起始目录没有 moekoe-helper 功能源码。用户选择研究官方远程模板；
  后续取得本地模板时，先核对来源和差异，再把远程结论应用于本地实现。
- 使用 manifest_version: 3。Electron 只支持 Chrome 扩展 API 的一部分，
  对新增 API 先查 owning source，再在目标客户端验证；不编造音乐或队列 API。
- background 是 Service Worker：无 DOM/window，内存状态可丢失；持久状态使用存储。
- 模板 content_scripts 默认 ISOLATED。页面 MAIN、隔离内容脚本、扩展窗口与 Worker
  是不同环境；页面 preload API 不能假定在隔离脚本或 Worker 中可见。
- 源码确认 preload 暴露 kugouapi.request(path, payload)，但具体 API 路径、
  参数、认证和返回值须逐项核对；同时处理调用异常及返回对象中的业务错误。
- 原型允许在单一宿主适配模块访问已核对的Vue/Pinia对象，禁止散落猜测的内部调用。
- 需要跨世界调用时先验证桥接方案，限定消息动作与字段；
  不假定 MAIN 脚本拥有 chrome.runtime，也不因 Electron 宿主就依赖 Node.js 模块。
- 区分 permissions、host_permissions、content_scripts.matches 与 moekoe_permissions；
  按功能申请最小权限，使用本地打包脚本并遵守 MV3 CSP。
- HTTP/WS 模式使用 moekoe:apiMode 和 electronAPI.getApiModeUrl()；
  处理 null、服务未启动和重启要求，不写死端口。
- 已读 WS 实现的控制仅有 toggle/next/prev；内部 Pinia 队列方法没有因此成为插件公共 API。
- 若依赖 1.7.2 新能力，声明对应 minversion 并实测；minversion:null 不证明全版本兼容。
  独立稳定的 plugin_id 与 Chromium 运行时 extension.id 分别处理。
- 安装目录以管理器“打开插件目录”为准；ZIP 须为一层插件目录下有 manifest.json。
  刷新插件后另行刷新页面或重启，验证注入和监听器生命周期；安装替换前保留源码和备份。

# 多播放列表子任务发布记录

后续范围更新：用户取消本地/云盘右键添加菜单，保留其队列播放与恢复。Issue #1、#5、#7 已同步，见 [ADR-0004](../adr/0004-online-only-add-menu.md) 和 [远端更新记录](menu-scope-update-record.json)。下文数量和正文快照记录首次发布状态，不替代当前 Issue。

日期：2026-11-14。状态：**6 个子 Issue 已发布并回读验证；未开始任务实施**。

## 授权和来源

- 父规格：[Issue #1](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/1)。
- 用户先要求把 11 项合并，随后明确确认：“确认合并版，发布 6 个任务（推荐）”。
- 按 [to-tickets 技能](C:/Users/USER/.codex/plugins/cache/mattpocock/mattpocock-skills/1.3.2/skills/engineering/to-tickets/SKILL.md)执行发布步骤，正文依据[已确认合并版](multi-playlist-ticket-plan-consolidated.md)。
- 本次授权仅创建任务及其原生关系，不开始开发、功能验证、真实账号操作、插件安装、打包、部署或代码发布。

## 已发布任务

| 草稿编号 | Issue | 标题 | 原生直接阻塞项 | 验收项数 |
| --- | --- | --- | --- | --- |
| T1 | [#2](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/2) | 验证版本适配可行性：MV3 接入与统一播放仲裁 | 无 | 12 |
| T2 | [#3](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/3) | 实现可保存、可切换和可恢复播放的五个列表 | [#2](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/2) | 13 |
| T3 | [#4](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/4) | 完成在线歌曲右键添加、待播和列表整理 | [#3](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/3) | 13 |
| T4 | [#5](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/5) | 接通本地与云盘歌曲的完整使用流程 | [#4](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/4) | 12 |
| T5 | [#6](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/6) | 完善账号切换、会话恢复和播放失败处理 | [#5](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/5) | 12 |
| T6 | [#7](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/7) | 完成整体验收、中文说明和本地安装包 | [#6](https://github.com/Cyxlover/moekoe-music-multi-playlist/issues/6) | 8 |

依赖链：#2 → #3 → #4 → #5 → #6 → #7（箭头表示后项被前项阻塞）。六票均为 #1 的原生子 Issue，状态 OPEN，标签 ready-for-agent。

## 回读核对

- 仓库：Cyxlover/moekoe-music-multi-playlist，发布前确认无既有子任务，避免重复创建。
- 逐票核对标题、完整正文、OPEN 状态和唯一 ready-for-agent 标签；全部通过。
- 逐票读取 GitHub 原生 blocked_by，精确核对 5 条直接依赖；首票无阻塞。
- 读取父规格的原生子任务列表，结果恰为 #2、#3、#4、#5、#6、#7。
- 父规格标题、正文、状态及标签与发布前快照一致；只新增用户已批准的父子关系。
- 70 项验收条件完整保留；原父规格 78 条用户故事的拆分覆盖不变。
- [发布数据及验证快照](multi-playlist-ticket-publication-data.json)保存每票批准正文、实际编号、URL、前置草稿编号及核对结果，可用于追溯；不是另一个任务状态来源。

## 后续边界

首个承接入口为 #2。其成功标准包含 MV3 接入和统一播放仲裁两个门槛；加载扩展成功不能代替仲裁通过。失败需保留阻塞，不因完成核查而关闭门槛。

#3–#7 仍受技术门槛和完整实施阶段授权约束。ready-for-agent 不授予对当前异常客户端或真实账号的操作权限。本轮没有执行任何子任务，也没有更改功能代码、生成 ZIP、提交、推送或发布 Release。


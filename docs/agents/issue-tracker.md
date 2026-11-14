# Issue tracker: GitHub

任务和规格保存在 Cyxlover/moekoe-music-multi-playlist 的 GitHub Issues。
使用 gh CLI，在本仓库目录中执行。

## Conventions

- 创建：gh issue create --title "..." --body-file <文件路径>。
- 多行正文写入 UTF-8 临时文件，通过 --body-file 传入。
- 读取：gh issue view <编号> --json number,title,body,labels,comments。
- 列表：gh issue list --state open --json number,title,body,labels,assignees。
- 评论：gh issue comment <编号> --body-file <文件路径>；发布评论须有用户授权。
- 标签：gh issue edit <编号> --add-label "..." 或 --remove-label "..."；
  名称参见 triage-labels.md。
- 关闭：先记录已获授权的完成说明，再执行 gh issue close <编号>。
  对已关闭任务补充说明时，使用独立的评论命令。
- 子任务：gh issue create --parent <父任务编号> ...，
  或 gh issue edit <父任务编号> --add-sub-issue <子任务编号>。
  不支持原生子任务时，在子任务正文顶部记录 Part of #<父任务编号>，
  并在父任务中维护任务列表。
- 阻塞关系：gh issue create --blocked-by <编号>,<编号> ...，
  或 gh issue edit <任务编号> --add-blocked-by <阻塞任务编号>。
  不支持原生依赖时，在正文顶部记录 Blocked by: #<编号>, #<编号>。
  所有阻塞任务关闭后，该任务才可开始。
- 原生未关闭阻塞数：
  gh api repos/Cyxlover/moekoe-music-multi-playlist/issues/<编号> --jq .issue_dependencies_summary.blocked_by。

首次创建任务前，运行 gh repo view --json nameWithOwner，
确认目标为 Cyxlover/moekoe-music-multi-playlist。
若目标不同，先纠正远程仓库或显式指定 --repo。

## Pull requests as a triage surface

PRs as a request surface: no.

## 技能用语

- “publish to the issue tracker”：创建 GitHub Issue。
- “fetch the relevant ticket”：读取对应的 GitHub Issue。

## Wayfinding operations

- Map：使用一个带 wayfinder:map 标签的 Issue，
  正文记录 Notes、Decisions-so-far、Fog。
- Child ticket：作为 Map 的子任务，使用 wayfinder:<type> 标签；
  type 为 research、prototype、grilling 或 task。
  使用前创建缺失的 wayfinder 标签。
- Frontier：按 Map 中的顺序，选择尚未关闭、没有未关闭阻塞项、
  且未分配负责人的第一个子任务。
- Claim：开始工作前执行 gh issue edit <编号> --add-assignee @me。
- Resolve：记录获授权的答案说明，关闭子任务，
  再将结论摘要和任务链接补入 Map 的 Decisions-so-far。

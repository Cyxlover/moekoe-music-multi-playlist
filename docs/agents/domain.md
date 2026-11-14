# Domain Docs

## 探索代码前

本仓库采用 single-context 布局：

- 根目录 GLOSSARY.md：领域术语及定义。
- docs/adr/：架构决策记录；阅读与当前任务相关的 ADR。

文件不存在时直接继续。术语或决策明确后，由 domain-modeling
技能按需建立文档。

## 术语与决策

- 在任务标题、设计、假设、代码和测试命名中，使用 GLOSSARY.md
  已定义的术语，遵循其中的同义词约定。
- 若术语尚未定义，先核对项目已有用语；确有缺口时，
  记录为后续 domain-modeling 的输入。
- 提案与现有 ADR 冲突时，明确指出对应 ADR 和重新讨论的理由。

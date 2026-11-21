## MODIFIED Requirements

### Requirement: 实体与表结构

本包 SHALL 定义 19 张基础表实体（含 3 张 `*_change_log`），另有 5 个只读 `V*` 视图实体，TypeORM 默认命名策略把 PascalCase 类名转为 snake_case 表名（`BossInfo` → `boss_info`）。快照类实体 `BossInfo`/`CompanyInfo`/`JobInfo`/`UserInfo` MUST 以加密 id（`encryptBossId`/`encryptCompanyId`/`encryptJobId`/`encryptUserId`）为非自增主键；`CompanyInfo` 的 `scaleLow`/`scaleHigh` 与 `JobInfo` 的 `salaryLow`/`salaryHigh`/`salaryMonth` MUST 由解析工具从中文文案抽取为整数列，`JobInfo` 另 SHALL 以 `salaryType` 记录计薪方式、以 `salaryDesc` 保留原始薪酬文案。日志/记录类实体（`ChatStartupLog`、`MarkAsNotSuitLog`、`BossActiveStatusRecord`、`JobHireStatusRecord`、`AutoStartChatRunRecord`、`ChatMessageRecord`、`LlmModelUsageRecord`）SHALL 各自记录相应运行痕迹，`AiMatchRecord` SHALL 记录 AI 匹配结果；`MarkAsNotSuitLog` 另 SHALL 以 `notSuitReasons`（JSON 数组）记录命中的全部原因、以 `filterConditionSnapshotId` 引用筛选条件快照；`FilterConditionSnapshot`、`FilterHistory` 与 `FilterFavorite` 分别用于筛选条件快照、Prompt/正则历史与收藏；`AiFilterVerificationCache` 用于 AI 验证结果缓存。表间关系 SHALL 全部为"逻辑外键"——各实体以普通 `varchar` 列互相引用，MUST NOT 使用任何 `@ManyToOne`/`@JoinColumn` 关系装饰器或 `FOREIGN KEY` 约束。

#### Scenario: 岗位快照存加工后字段而非原始文案

- **WHEN** `saveJobInfoFromRecommendPage` 落地一条岗位快照
- **THEN** `job_info` 行 MUST 存储由解析工具抽取的 `salaryLow`/`salaryHigh`/`salaryMonth` 整数列与 `salaryType`
- **AND** MUST 同时保留原始 `salaryDesc` 文案

#### Scenario: 表间无数据库级引用完整性

- **WHEN** 写入一条引用了某 `encryptBossId` 的 `job_info` 行，而对应 `boss_info` 尚未存在
- **THEN** 写入 SHALL 成功且不受任何外键约束阻挡，表间关联仅在查询期由 `V*` 视图以 `LEFT JOIN` 显式拼接

## ADDED Requirements

### Requirement: 筛选条件历史与收藏的持久化

守护进程 SHALL 提供 `filter_history` 与 `filter_favorite` 两张表的读写端点，分别持久化 Prompt/正则的历史与收藏：

- 两张表字段一致：`id`、`kind`、`content`、`createdAt`、`updatedAt`、`lastUsedAt`；
- `id` MUST 为 `sha256(kind + '\n' + canonicalJson(content))`，在同一张表内实现内容去重；
- `kind` MUST 为 `prompt` 或 `regex`；
- `content` MUST 保存 Prompt 原文或正则字段集合的规范化 JSON；
- 两张表各自按 `lastUsedAt DESC` 排序；历史与收藏之间 MUST NOT 互相删除或覆盖；
- 端点 MUST NOT 接收或返回 cookie、密钥、简历正文等凭据内容。

#### Scenario: 保存相同内容去重

- **WHEN** 客户端两次保存内容相同（键序可不同）的 Prompt 到历史表
- **THEN** 历史表中 MUST 只有一行，`lastUsedAt`/`updatedAt` 取较新的一次

#### Scenario: 删除历史不影响收藏

- **WHEN** 一条 Prompt 同时存在于历史表与收藏表，用户请求删除历史
- **THEN** 历史表中该行 MUST 被删除，收藏表 MUST 保留同内容记录

#### Scenario: 两张表独立查询

- **WHEN** 客户端请求 Prompt 收藏
- **THEN** 端点 MUST 只查询 `filter_favorite` 且 `kind=prompt`，MUST NOT 混入历史表或 `kind=regex` 的记录

#### Scenario: 正则记录按字段回填

- **WHEN** 客户端保存一组只含城市与薪资字段的正则规则
- **THEN** `content` MUST 以字段名为键保存这些字段，未涉及的字段 MUST NOT 被写入或清空

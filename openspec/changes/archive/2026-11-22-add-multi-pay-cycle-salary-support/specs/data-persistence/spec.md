## ADDED Requirements

### Requirement: 薪酬类型列与依赖视图重建

`job_info` SHALL 在既有 `salaryLow`/`salaryHigh`/`salaryMonth` 之外新增：

- `salaryType`（可空整数）：按 `SalaryType` 记录该职位页面薪酬文案的计薪方式，`1`-`5` 见 `auto-chat-core`；历史行与无法归类的文案为 `null`；
- `salaryDesc`（可空文本）：保存页面原始薪酬文案，供原样回显。

落库时 MUST 同时写入解析后的数值列、`salaryType` 与原始 `salaryDesc`；MUST NOT 只保存其中一部分。依赖 `job_info` 的只读视图（`v_job_library`、`v_chat_startup_log`、`v_mark_as_not_suit_log`）SHALL 暴露 `salaryType` 与 `salaryDesc`，使 UI 能按类型回显。

新增列的迁移 MUST 遵循既有「先 `DROP VIEW IF EXISTS` 全部 `V*` 视图，再 `ALTER TABLE` 加列，最后从各视图实体的 `expression` 重新 `CREATE VIEW`」的套路；MUST NOT 假设 SQLite 会在底层表加列后自动扩展既有视图的列集合。

#### Scenario: 落库同时保存类型与原文

- **WHEN** 一条 `1000-1200元/天` 的职位快照落库
- **THEN** `job_info` 行 MUST 写入 `salaryType=4`、`salaryLow=1000`、`salaryHigh=1200`、`salaryDesc='1000-1200元/天'`

#### Scenario: 视图暴露新列

- **WHEN** UI 查询 `v_job_library`、`v_chat_startup_log` 或 `v_mark_as_not_suit_log`
- **THEN** 查询结果 MUST 包含 `salaryType` 与 `salaryDesc`

#### Scenario: 加列迁移重建视图

- **WHEN** 数据库从无 `salaryType`/`salaryDesc` 的版本升级
- **THEN** 迁移 MUST 先删除全部 `V*` 视图、再为 `job_info` 加列、最后重建视图
- **AND** 升级后既有的岗位库、开聊记录与不合适记录查询 MUST 不因视图缺列而失败

#### Scenario: 旧库已有历史行与旧视图升级

- **WHEN** 旧库已存在 `job_info` 历史行与 `SELECT job_info.*` 的旧视图
- **THEN** 迁移加列后旧行 MUST 保留原有数值，`salaryType`/`salaryDesc` MAY 为 `null`
- **AND** 重建后的视图 MUST 暴露 `salaryType`/`salaryDesc`

#### Scenario: 开聊与标记记录带出薪资字段

- **WHEN** 一条元/周职位产生开聊记录与不合适记录
- **THEN** `v_chat_startup_log` 与 `v_mark_as_not_suit_log` 查询结果 MUST 带出 `salaryType=3` 与原始 `salaryDesc`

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

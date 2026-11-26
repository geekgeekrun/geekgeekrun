## ADDED Requirements

### Requirement: LLM 模型登记表（llm_model）

`@geekgeekrun/sqlite-plugin` SHALL 新增基础表 `llm_model`（实体 `LlmModel`），用于保存所有使用过的模型的服务商维度信息。主键 `modelHashId` MUST 为内容哈希 `SHA-256(providerCompleteApiUrl + API-KEY 原文 + model)` 的十六进制字符串；表 MUST 另含 `providerCompleteApiUrl`、`model`、`providerApiSecret`（脱敏后的密钥）与可空的 `friendlyName`（用户别名）列。`providerApiSecret` MUST 以脱敏形式落库，MUST NOT 保存 API-KEY 原文。

每次 LLM 请求写入用量记录前，系统 SHALL 以该请求的服务商地址、密钥原文与模型名计算 `modelHashId` 并登记模型：`modelHashId` 已存在时 MUST 跳过、不重复写入；不存在时 MUST 插入一行。模型登记 MUST 与 `llm.json` 配置解耦——用户删除或修改配置中的模型条目 MUST NOT 删除或改写 `llm_model` 的既有行。

#### Scenario: 首次使用某模型时登记

- **WHEN** 一次 LLM 请求使用的 `modelHashId` 在 `llm_model` 中尚不存在
- **THEN** 系统 MUST 插入一行，写入服务商地址、模型名、脱敏密钥与可用的别名

#### Scenario: 同一模型重复使用不重复登记

- **WHEN** 同一服务商地址、同一 API-KEY 与同一模型名再次发起请求
- **THEN** 由三者算出的 `modelHashId` 与既有行相同，系统 MUST NOT 插入第二行

#### Scenario: 更换 API-KEY 视为不同模型条目

- **WHEN** 服务商地址与模型名不变、但用户更换了 API-KEY
- **THEN** 算出的 `modelHashId` MUST 变为新值，系统 MUST 为新密钥登记一行

#### Scenario: 删除模型配置不影响登记表

- **WHEN** 用户从 `llm.json` 删除某个模型条目
- **THEN** `llm_model` 中对应的历史行 MUST 原样保留

#### Scenario: 登记的密钥已脱敏

- **WHEN** 检查 `llm_model.providerApiSecret`
- **THEN** 该值 MUST 为脱敏后的形式（形如保留首尾各 4 位的 `abcd***wxyz`），MUST NOT 等于 API-KEY 原文

### Requirement: 用量记录经视图联表读取

`llm_model_usage_record` 的读取 SHALL 通过只读视图 `v_llm_model_usage_record` 完成：该视图以 `llm_model_usage_record` 为主表 `LEFT JOIN llm_model`（`modelHashId` 相等），同时暴露用量字段与模型维度字段（`providerCompleteApiUrl`、`model`、`providerApiSecret`、`friendlyName`）。任何新增的用量读取方 MUST 查询该视图，MUST NOT 分别查询两张基础表再自行拼接。

#### Scenario: 读取历史用量仍能拿到模型信息

- **WHEN** UI 或后台按 `v_llm_model_usage_record` 查询一条成功的历史用量
- **THEN** 该行 MUST 同时包含该次请求的 token 计数、时间与错误信息，以及对应模型的地址、模型名、脱敏密钥与别名

#### Scenario: 模型登记缺失时仍返回用量

- **WHEN** 某条用量记录的 `modelHashId` 在 `llm_model` 中不存在
- **THEN** 视图 MUST 仍返回该用量行，模型维度列取 `NULL`（`LEFT JOIN` 语义）

## MODIFIED Requirements

### Requirement: 实体与表结构

本包（守护进程侧的 `packages/daemon/src/entities/`）SHALL 定义 20 张基础表实体（含 3 张 `*_change_log`），另有 6 个只读 `V*` 视图实体，TypeORM 默认命名策略把 PascalCase 类名转为 snake_case 表名（`BossInfo` → `boss_info`）。快照类实体 `BossInfo`/`CompanyInfo`/`JobInfo`/`UserInfo` MUST 以加密 id（`encryptBossId`/`encryptCompanyId`/`encryptJobId`/`encryptUserId`）为非自增主键；`CompanyInfo` 的 `scaleLow`/`scaleHigh` 与 `JobInfo` 的 `salaryLow`/`salaryHigh`/`salaryMonth` MUST 由解析工具从中文文案抽取为整数列，`JobInfo` 另 SHALL 以 `salaryType` 记录计薪方式、以 `salaryDesc` 保留原始薪酬文案。日志/记录类实体（`ChatStartupLog`、`MarkAsNotSuitLog`、`BossActiveStatusRecord`、`JobHireStatusRecord`、`AutoStartChatRunRecord`、`ChatMessageRecord`、`LlmModelUsageRecord`）SHALL 各自记录相应运行痕迹，`AiMatchRecord` SHALL 记录 AI 匹配结果；`MarkAsNotSuitLog` 另 SHALL 以 `notSuitReasons`（JSON 数组）记录命中的全部原因、以 `filterConditionSnapshotId` 引用筛选条件快照；`FilterConditionSnapshot`、`FilterHistory` 与 `FilterFavorite` 分别用于筛选条件快照、Prompt/正则历史与收藏；`AiFilterVerificationCache` 用于 AI 验证结果缓存。模型登记实体 `LlmModel` SHALL 以内容哈希 `modelHashId` 为主键，保存服务商地址、模型名、脱敏密钥与可空别名，供用量记录以普通 `varchar` 列引用。`LlmModelUsageRecord` SHALL 增加 `modelHashId` 列并对其建索引，同时为降级兼容暂时保留 `providerCompleteApiUrl`/`model`/`providerApiSecret` 三列。表间关系 SHALL 全部为"逻辑外键"——各实体以普通 `varchar` 列互相引用，MUST NOT 使用任何 `@ManyToOne`/`@JoinColumn` 关系装饰器或 `FOREIGN KEY` 约束。

#### Scenario: 岗位快照存加工后字段而非原始文案

- **WHEN** `saveJobInfoFromRecommendPage` 落地一条岗位快照
- **THEN** `job_info` 行 MUST 存储由 `parseSalary` 解析出的 `salaryLow`/`salaryHigh`/`salaryMonth` 整数列，而非原始 `salaryDesc` 文案

#### Scenario: 表间无数据库级引用完整性

- **WHEN** 写入一条引用了某 `encryptBossId` 的 `job_info` 行，而对应 `boss_info` 尚未存在
- **THEN** 写入 SHALL 成功且不受任何外键约束阻挡，表间关联仅在查询期由 `V*` 视图以 `LEFT JOIN` 显式拼接

#### Scenario: 用量记录引用模型哈希

- **WHEN** 写入一条新的 `llm_model_usage_record`
- **THEN** 该行 MUST 携带当前请求模型的 `modelHashId`，且 `modelHashId` 列 MUST 有索引

### Requirement: 只读视图实体（V\*）

本包 SHALL 定义 6 个 TypeORM `@ViewEntity` 只读视图实体，把分散在多张基础表的字段用 `LEFT JOIN` 拼成可直接展示的宽表：`VBossLibrary`（`v_boss_library`）、`VCompanyLibrary`（`v_company_library`）、`VJobLibrary`（`v_job_library`）、`VChatStartupLog`（`v_chat_startup_log`）、`VMarkAsNotSuitLog`（`v_mark_as_not_suit_log`）、`VLlmModelUsageRecord`（`v_llm_model_usage_record`）。视图的 SQL MUST 写死在实体的 `expression` 字符串中，由迁移物化为真正的 `CREATE VIEW`。这些视图 SHALL 供 UI 的"岗位库/Boss 库/公司库/开聊记录/标记不合适记录"页面与 LLM 用量读取消费。`VMarkAsNotSuitLog` SHALL 额外 `LEFT JOIN` `filter_condition_snapshot`，暴露标记时的条件原文；`VLlmModelUsageRecord` SHALL 额外 `LEFT JOIN` `llm_model`，暴露模型维度字段。

#### Scenario: 岗位库视图拼接 Boss 与公司名

- **WHEN** UI 查询 `v_job_library`
- **THEN** 该视图 MUST 以 `job_info` 为主表 `LEFT JOIN` `boss_info` 与 `company_info`，附带 `bossName`、`companyName` 等派生列

#### Scenario: 用量视图拼接模型登记表

- **WHEN** 查询 `v_llm_model_usage_record`
- **THEN** 该视图 MUST 以 `llm_model_usage_record` 为主表 `LEFT JOIN` `llm_model`，附带 `providerCompleteApiUrl`、`model`、`providerApiSecret`、`friendlyName` 等模型维度列

### Requirement: 迁移驱动的 schema 演进

数据库 schema SHALL 以迁移为唯一真相来源。`migrations` 数组 MUST 在守护进程的 `packages/daemon/src/data/init-db.ts` 里按时间戳升序排列，`migrationsRun: true` 使 `initialize()` 时依次执行未运行者。本包 MUST 包含 15 个迁移：`Init`（逐条 `CREATE TABLE IF NOT EXISTS` 建基础表）、首次创建 5 个 `V*` 视图并重命名/放宽若干列的迁移、放宽 `boss_info.encryptCompanyId` 可空的迁移、为 `mark_as_not_suit_log` 加 `markOp` 列的迁移、为 `chat_startup_log`/`mark_as_not_suit_log` 加 `jobSource` 列并回填 `JobSource.expect` 的迁移、创建 `job_hire_status_record` 表的迁移、不合适原因与筛选条件快照迁移、筛选库两张表迁移、AI 匹配记录迁移、两次视图扩展迁移、开聊记录筛选条件迁移、薪酬类型迁移、AI 验证缓存迁移，以及本变更的「LLM 模型登记表」迁移：创建 `llm_model`、为 `llm_model_usage_record` 增加 `modelHashId` 列与索引、从既有用量行回填模型登记与哈希、把既有 `providerApiSecret` 就地脱敏，并创建 `v_llm_model_usage_record` 视图。凡改动被视图引用的表结构的迁移，MUST 遵循"先 `DROP VIEW IF EXISTS` 再改表再从视图实体 `viewMetadata` 重建视图"的固定套路。所有迁移的 `down()` SHALL 为空实现，即不支持回滚；密钥脱敏 MUST NOT 提供恢复明文的回滚路径。

#### Scenario: 全新库连续跑完全部迁移

- **WHEN** 对一个空库初始化 DataSource
- **THEN** 因 `migrationsRun: true`，全部 15 个迁移 MUST 按时间戳顺序连续执行，最终得到含全部基础表、视图与 `job_hire_status_record` 的一致 schema

#### Scenario: 改表迁移重建依赖视图

- **WHEN** 某迁移变更了被视图引用的底层表的列
- **THEN** 该迁移 MUST 先 `DROP VIEW IF EXISTS` 全部视图，改表后再从每个视图实体的 `expression` 重新 `CREATE VIEW`，以重新绑定底层表结构

#### Scenario: 既有库升级时回填并脱敏

- **WHEN** 含历史 `llm_model_usage_record` 行的旧库执行本变更的迁移
- **THEN** MUST 按 `(providerCompleteApiUrl, providerApiSecret 原文, model)` 去重登记 `llm_model` 行
- **THEN** MUST 为每条历史用量回填 `modelHashId`，并把其 `providerApiSecret` 改写为脱敏值

#### Scenario: 相同模型只登记一行

- **WHEN** 历史用量中有多条记录属于同一服务商地址、同一密钥与同一模型
- **THEN** `llm_model` MUST 只有一行，且这些用量行 MUST 指向同一个 `modelHashId`

# data-persistence Specification

## Purpose
本地 SQLite 数据面：由守护进程独占打开的 TypeORM DataSource、实体与迁移驱动的
schema 演进、通过 puppeteer hooks 被动落库的开聊/不合适/变更日志、不合适记录的
原因与条件快照，以及跨轮次回灌屏蔽集合——它决定下一轮哪些 boss 与职位不再重复处理。

## Requirements

### Requirement: TypeORM DataSource 初始化

`@geekgeekrun/sqlite-plugin` SHALL 通过导出的 `initDb(dbFilePath)` 自由函数创建并初始化一个 TypeORM `DataSource`，返回 `initialize()` 的 Promise。该 DataSource MUST 使用 `type: "better-sqlite3"` 驱动，将数据落入调用方传入的单个数据库文件，并注册全部实体与迁移。该 DataSource MUST 设置 `synchronize: false`（全部 DDL 交由迁移完成）与 `migrationsRun: true`（初始化时按序自动执行未运行的迁移）。本包 MUST 先经 `tsc` 编译到 `dist/`，`main` 指向 `dist/index.js`；`index.ts` 首行 MUST `import "reflect-metadata"`，且 `tsconfig.json` MUST 开启 `experimentalDecorators` 与 `emitDecoratorMetadata`。

自本变更起，**守护进程 SHALL 是该数据库文件的唯一打开方**。任务进程 MUST NOT 直接打开数据库——它们经插件 hook 被动产生的落库动作 SHALL 转为调用守护进程的端点完成。数据面迁移时记下的「一个写入方 + 若干任务写入方 + WAL」中间态在此终结。

落库失败时的处置 SHALL 有明确定义：它 MUST NOT 静默丢弃，也 MUST NOT 无限阻塞任务主流程。

#### Scenario: 首次打开数据库文件时建表并迁移

- **WHEN** 守护进程以某个数据库文件路径调用 `initDb(dbFilePath)`，且该文件为全新空库
- **THEN** DataSource 初始化后 MUST 因 `migrationsRun: true` 依次执行全部未运行的迁移，从而创建全部基础表与视图，而实体类本身不会因 `synchronize: false` 触发建表

#### Scenario: 同一文件被多个 DataSource 并发打开

- **WHEN** 检查系统中打开该数据库文件的进程
- **THEN** 有且只有守护进程持有 DataSource；任务进程与界面进程 MUST NOT 出现在其中

#### Scenario: 界面侧不再直接打开数据库

- **WHEN** 界面展示任意数据页
- **THEN** 该请求 SHALL 由守护进程的 DataSource 服务，界面所在进程 MUST NOT 自行打开数据库文件

#### Scenario: 任务落库经端点完成

- **WHEN** 任务在运行过程中产生需要持久化的事件
- **THEN** 该落库 SHALL 经守护进程的端点完成，任务进程 MUST NOT 自行打开数据库

#### Scenario: 落库失败不拖垮任务

- **WHEN** 一次落库调用失败（守护进程不可达或写入报错）
- **THEN** 系统 SHALL 按既定策略处置并留下可诊断的记录，MUST NOT 静默丢弃，MUST NOT 无限阻塞任务主流程

### Requirement: 通过 puppeteer hooks 被动持久化核心事件

`SqlitePlugin` SHALL 作为 puppeteer-extra 风格的插件类，在 `apply(hooks)` 中把落库逻辑注册（tap）到自动开聊核心暴露的一组 tapable hook 上，被动地由核心在合适时机触发，而非主动轮询。插件构造时 MUST 立即调用 `initDb` 并把 Promise 存入 `this.initPromise`，用 `minimist` 从进程参数解析 `--run-record-id`（缺省 `0`）存入 `this.runRecordId`；所有 hook 回调 MUST 以 `await this.initPromise` 开头以确保数据源就绪。插件 SHALL 至少挂接 `pageGotten`、`userInfoResponse`、`mainFlowWillLaunch`、`jobDetailIsGetFromRecommendList`（tap 两次，分别写岗位快照与招聘状态）、`newChatStartup`、`jobMarkedAsNotSuit` 这些 hook。`runRecordId` MUST 作为 `autoStartupChatRecordId` 写入 `chat_startup_log` 与 `mark_as_not_suit_log`，但本包 MUST NOT 向 `auto_start_chat_run_record` 表写入（该行由 CLI 核心侧创建并经 `--run-record-id` 回传）。

#### Scenario: 从推荐列表拿到岗位详情

- **WHEN** 核心触发 `jobDetailIsGetFromRecommendList` 并携带岗位详情
- **THEN** 插件 MUST 先调用 `saveJobInfoFromRecommendPage` 落地 Boss/公司/岗位/活跃状态四类数据，再调用 `saveJobHireStatusRecord` 以 `JobHireStatus.HIRING` upsert 招聘状态记录

#### Scenario: 用户信息响应缓存供后续事件使用

- **WHEN** `userInfoResponse` hook 触发
- **THEN** 插件 MUST upsert `UserInfo` 并把用户信息缓存到 `this.userInfo`，以便 `newChatStartup` / `jobMarkedAsNotSuit` 落库时解构其中的 `encryptUserId`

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

### Requirement: 变更日志（ChangeLog）双写与去重

Boss/Company/Job 三类实体 SHALL 采用"快照表 + 变更日志表"双写模式：快照表保存最新一版，`*_change_log` 表（`boss_info_change_log`/`company_info_change_log`/`job_info_change_log`）保存历次快照的完整 JSON 历史。三张变更日志实体结构一致，均含自增 `id`、外键 id、`updateTime`、`dataAsJson`（整个原始抓取对象 `JSON.stringify` 后的字符串）。落库时本包 MUST 先从对应 `*_change_log` 按 `updateTime DESC` 取最近一条（在 `try/catch` 内，查无记录或解析失败均置为 `null`），再用专用比较函数（`getBossInfoIfIsEqual` / `getCompanyInfoIfIsEqual` / `getJobInfoIfIsEqual`）比对"值得追踪"的关键字段子集，仅在不相等时才追加一行完整 JSON 快照；无论是否变更，MUST 都 upsert 一次快照表主记录。

#### Scenario: 首次保存必写一条初始变更日志

- **WHEN** 某实体从未有过变更日志（上一版为 `null`）而当前版非 `null`
- **THEN** 比较函数 MUST 返回"不相等"，从而必然写入一条初始变更日志行

#### Scenario: 关键字段未变化时不追加变更日志

- **WHEN** 上一版与当前版在被比较的关键字段（`postDescription` 先经空白归一化）上完全相等
- **THEN** 本包 MUST NOT 追加新的变更日志行，但 MUST 仍 upsert 一次刷新快照表主记录（仅 `boss_info` 快照含 `date` 列会刷新；`job_info`/`company_info` 无 `date` 列，仅重写既有列）

### Requirement: 不合适记录的全量原因与筛选条件快照

一次自动开聊可能同时命中多个不合适条件（公司名、活跃度、城市、工作经验、职位详情、薪资）。
`mark_as_not_suit_log` SHALL 在 `notSuitReasons` 中以 JSON 数组记录**全部**命中原因
（`MarkAsNotSuitReason` 整数），`markReason` 仍保留为实际执行标记时选中的主原因；
旧数据/手动标记没有数组时，服务端 SHALL 至少把主原因写入数组。

标记时生效的筛选条件 SHALL 保存为一份可对照的快照：`filter_condition_snapshot` 表以
`id = sha256(canonicalJson(content))` 为主键，`content` 为规范化 JSON（对象键递归排序），
`mark_as_not_suit_log.filterConditionSnapshotId` 引用该 id。语义相同、键序不同的条件
MUST 命中同一个 id；相同内容 MUST 只保留一行。快照内容 SHALL 同时包含 AI 筛选 Prompt
（`llmFilter`：匹配方式 `regex`/`ai`、是否启用与 Prompt 原文），以便回溯某条标记当时是正则还是大模型判定的。

#### Scenario: 一次命中多个条件时记录全部原因

- **WHEN** 某职位同时命中城市、薪资与活跃度条件，并触发了其中一条标记动作
- **THEN** 该条 `mark_as_not_suit_log.notSuitReasons` SHALL 包含这三个原因，`markReason` 为实际执行的那一个

#### Scenario: 相同筛选条件只落一份快照

- **WHEN** 两次标记携带语义相同、但对象键顺序不同的筛选条件
- **THEN** 两条 mark 记录 MUST 引用同一个 `filterConditionSnapshotId`，快照表 MUST 只有一行

#### Scenario: 界面按快照对照原因

- **WHEN** UI 查询 `v_mark_as_not_suit_log`
- **THEN** 视图 SHALL 暴露 `notSuitReasons`、`filterConditionSnapshotId` 与快照原文 `filterConditionContent`，供「全部原因」与「筛选条件」展示

### Requirement: 只读视图实体（V\*）

本包 SHALL 定义 6 个 TypeORM `@ViewEntity` 只读视图实体，把分散在多张基础表的字段用 `LEFT JOIN` 拼成可直接展示的宽表：`VBossLibrary`（`v_boss_library`）、`VCompanyLibrary`（`v_company_library`）、`VJobLibrary`（`v_job_library`）、`VChatStartupLog`（`v_chat_startup_log`）、`VMarkAsNotSuitLog`（`v_mark_as_not_suit_log`）、`VLlmModelUsageRecord`（`v_llm_model_usage_record`）。视图的 SQL MUST 写死在实体的 `expression` 字符串中，由迁移物化为真正的 `CREATE VIEW`。这些视图 SHALL 供 UI 的"岗位库/Boss 库/公司库/开聊记录/标记不合适记录"页面与 LLM 用量读取消费。`VMarkAsNotSuitLog` SHALL 额外 `LEFT JOIN` `filter_condition_snapshot`，暴露标记时的条件原文；`VLlmModelUsageRecord` SHALL 额外 `LEFT JOIN` `llm_model`，暴露模型维度字段。

#### Scenario: 岗位库视图拼接 Boss 与公司名

- **WHEN** UI 查询 `v_job_library`
- **THEN** 该视图 MUST 以 `job_info` 为主表 `LEFT JOIN` `boss_info` 与 `company_info`，附带 `bossName`、`companyName` 等派生列

#### Scenario: 用量视图拼接模型登记表

- **WHEN** 查询 `v_llm_model_usage_record`
- **THEN** 该视图 MUST 以 `llm_model_usage_record` 为主表 `LEFT JOIN` `llm_model`，附带 `providerCompleteApiUrl`、`model`、`providerApiSecret`、`friendlyName` 等模型维度列

### Requirement: 共享枚举定义

`enums.ts` SHALL 作为被多包共享的枚举字典，为落库的整数列提供语义。它 MUST 至少定义 `MarkAsNotSuitReason`（`UNKNOWN=0` … `COMPANY_NAME_NOT_SUIT=7`）、`MarkAsNotSuitOp`（`MARK_AS_NOT_SUIT_ON_BOSS=1`/`ON_LOCAL=2`/`NO_OP=3`）、`JobSource`（`expect=1`/`recommend=2`/`search=3`）、`JobHireStatus`（`HIRING=1`/`CLOSED=2`/`DELETED=3`）。`ChatStartupFrom`（定义在 `ChatStartupLog.ts`）SHALL 以 `AutoFromRecommendList = null` 作哨兵表示"自动来源"，`ManuallyFromRecommendList = 1` 表示手动。本枚举模块中部分枚举（如 `StrategyScopeOptionWhenMarkJobNotMatch` 等）SHALL 仅供其它包消费，在本包内部无引用。

#### Scenario: 自动开聊来源以 NULL 落库

- **WHEN** 自动开聊触发 `newChatStartup` 且未显式指定来源
- **THEN** `chat_startup_log.chatStartupFrom` 列 MUST 落库为 `NULL`（`ChatStartupFrom.AutoFromRecommendList`），手动来源时落库为 `1`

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

### Requirement: 持久层作为跨轮次记忆回灌屏蔽集合

`mainFlowWillLaunch` hook SHALL 在主流程启动前，根据配置的"标记不合适"策略把历史数据回灌到核心传入的内存屏蔽集合（`Set`），实现跨轮次去重与避让。仅当 `jobNotMatchStrategy`/`jobNotActiveStrategy`/`expectCityNotMatchStrategy` 中任一为 `MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL` 时才进入主体。进入后，本包 MUST 取近 7 天标记记录，按各子策略对应的 `markReason` 把命中的 `encryptJobId` 灌入 `blockJobNotSuit`；并取近 30 天开聊记录的岗位 id，用 `lodash/chunk` 每 200 个一批查其所属 Boss，把这些 Boss id 灌入 `blockBossNotNewChat`。

#### Scenario: 回灌近 30 天已聊 Boss 以避免重复开聊

- **WHEN** 主流程启动且近 30 天存在开聊记录
- **THEN** 本包 MUST 分批（每 200 个岗位 id 一批）查出这些岗位所属的 Boss id，并全部灌入 `blockBossNotNewChat`，使本轮不再对最近聊过的 Boss 重复开聊

#### Scenario: 无本地标记需求时不回灌标记集

- **WHEN** 三个策略均不为 `MARK_AS_NOT_SUIT_ON_LOCAL`
- **THEN** 回调 SHALL 不进入回灌主体，`blockJobNotSuit` 不被历史标记记录填充

### Requirement: 持久化写入按字段白名单接受入参

持久化写入函数 SHALL 只把**显式枚举的字段**写入实体，MUST NOT 将调用方传入的
对象整体展开到实体上。

该约束在写入能力经由 HTTP 端点暴露后成为必需：端点的请求体来自进程外，
若整体展开，任意键都会落到 ORM 实体上。其中**主键**尤其危险——主键一旦被设上，
保存操作会从「新增一行」变成「改写既有行」。

#### Scenario: 请求体中的多余字段不落入实体

- **WHEN** 写入请求的载荷中含有实体定义之外的字段
- **THEN** 这些字段 MUST NOT 被写入实体

#### Scenario: 请求体中的主键不能改写既有行

- **WHEN** 写入请求的载荷中含有一个已存在记录的主键
- **THEN** 该次写入 SHALL 新增一行，既有行 MUST NOT 被改写

### Requirement: 当前登录账号的持久化

系统 SHALL 在取得当前登录账号信息时将其持久化（账号标识与显示名），
使依赖它的只读视图能够解析出账号名。

此项不可省略：开聊记录与「标记不合适」两个只读视图均以左连接方式引用账号表并
取其显示名；账号表停止写入不会产生任何错误，但会让这些视图的账号名字段恒为空。

#### Scenario: 写入后视图可解析出账号名

- **WHEN** 已持久化某账号，且存在归属于该账号的开聊记录
- **THEN** 开聊记录视图中该行的账号名 SHALL 为该账号的显示名

#### Scenario: 同一账号重复写入不产生重复行

- **WHEN** 同一账号标识被多次写入
- **THEN** 账号表中 SHALL 只保留一行，且显示名为最后一次写入的值

### Requirement: AI 验证缓存的判定口径版本

系统 SHALL 把筛选提示词的**判定口径版本**纳入 AI 验证缓存的 key，使其与验证阶段、模型、用户 Prompt
和职位可见字段共同决定命中。判定口径（system 中的筛选语义）变化时，版本 MUST 提升；按旧口径写入的
结果 MUST NOT 因用户 Prompt、模型或职位字段未变而被再次命中，相关职位 SHALL 重新请求模型。

版本只影响 key 的组成，缓存表结构、容量上限、过期时间与 LRU 淘汰 MUST 保持不变；旧口径记录 MAY
保留到过期，MUST NOT 被新 key 命中。

#### Scenario: 只改判定口径也换 key

- **WHEN** 筛选判定口径更新，而用户 Prompt、模型与职位可见字段都未变
- **THEN** 按旧口径写入的记录 MUST NOT 被命中
- **AND** 相关职位 SHALL 重新请求模型
- **AND** 新结果 SHALL 按包含新版本的 key 写入

#### Scenario: 旧口径记录保留但不可命中

- **WHEN** 客户端用新版本 key 读取缓存，而库中只有旧口径的记录
- **THEN** 读取 SHALL 返回未命中，MUST NOT 报错
- **AND** 旧记录 SHALL 继续按原有过期与 LRU 规则清理

#### Scenario: 容量与过期不随版本变化

- **WHEN** 判定口径版本提升
- **THEN** 缓存容量上限、过期时间与淘汰顺序 MUST 保持原值
- **AND** MUST NOT 因版本变化清空整张表

### Requirement: AI 验证缓存的持久化

系统 SHALL 在守护进程数据库中维护 `ai_filter_verification_cache` 表，按内容哈希唯一标识每个职位的验证结果。每条记录 MUST 至少包含缓存 key、阶段、Prompt 哈希、模型、职位 id、职位字段哈希、判定 JSON、创建时间与最近使用时间。

同一 key MUST 只保留一条记录；重复写入 SHALL 更新判定与最近使用时间。缓存条目 MUST NOT 包含 API 密钥、Cookie 或模型思考内容。缓存 SHALL 有容量上限（10000 条）与过期时间（30 天），达到上限时 SHALL 按 `last_used_at` 淘汰最久未使用的记录。

守护进程 MUST 提供带鉴权的批量读取、批量写入与清理端点；缓存读写 MUST NOT 写入开聊、标记或 AI 匹配记录等业务表。

#### Scenario: 相同 key 只保留一条

- **WHEN** 两个进程用相同 key 先后写入缓存
- **THEN** 表中 SHALL 只有一条该 key 的记录
- **AND** 判定 JSON 与最近使用时间 SHALL 为后写入的值

#### Scenario: 批量读取返回命中并更新使用时间

- **WHEN** 客户端按一组 key 批量读取缓存
- **THEN** 系统 SHALL 返回命中的记录与判定
- **AND** SHALL 在节流范围内更新命中记录的 `last_used_at`

#### Scenario: 超过容量时淘汰最久未使用

- **WHEN** 写入后缓存总条数超过 10000
- **THEN** 系统 SHALL 删除 `last_used_at` 最旧的超额记录
- **AND** 最近被读取或写入的记录 SHALL 保留

#### Scenario: 过期记录被清理

- **WHEN** 某条缓存的 `last_used_at` 超过 30 天
- **THEN** 清理时 SHALL 删除该记录
- **AND** 再次读取该 key SHALL 视为未命中

#### Scenario: 缓存不包含敏感信息

- **WHEN** 一条验证结果被写入缓存
- **THEN** 记录中 MUST NOT 出现 API 密钥、Cookie 或模型思考内容
- **AND** 判定 JSON SHALL 只包含匹配状态、原因类别、匹配度、见解与理由

#### Scenario: 缓存读写不产生业务记录

- **WHEN** 客户端读取或写入验证缓存
- **THEN** 系统 MUST NOT 新增开聊记录或不合适标记记录
- **AND** MUST NOT 改变任何业务表

### Requirement: 预览职位快照的只读端点

守护进程 SHALL 提供只读的预览职位快照端点，返回构建 mock 预览所需的职位、招聘者、公司与活跃度原始快照。该端点 MUST NOT 写入任何表，MUST NOT 触发抓取或真实 BOSS 请求。

#### Scenario: 返回可直接构建预览的数据

- **WHEN** 本地预览服务请求职位快照
- **THEN** 守护进程 SHALL 返回职位 JSON、招聘者 JSON、公司 JSON 与活跃度状态
- **AND** 结果 SHALL 足以构建与开发环境一致的职位列表与详情

#### Scenario: 无可用职位时返回空集

- **WHEN** 数据库中没有任何可用职位
- **THEN** 端点 SHALL 返回空集而不是报错
- **AND** 调用方 SHALL 能据此回退到随包职位数据

#### Scenario: 快照端点保持只读

- **WHEN** 客户端请求职位快照
- **THEN** 系统 MUST NOT 写入业务表
- **AND** MUST NOT 发起真实 BOSS 网络请求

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

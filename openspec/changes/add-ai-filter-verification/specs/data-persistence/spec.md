## ADDED Requirements

### Requirement: AI 验证缓存的持久化

系统 SHALL 在守护进程数据库中维护 `ai_filter_verification_cache` 表，按内容哈希唯一标识每个职位的验证结果。每条记录 MUST 至少包含缓存 key、阶段、Prompt 哈希、模型、职位 id、职位字段哈希、判定 JSON、创建时间与最近使用时间。

缓存 key SHALL 同时包含筛选提示词的判定口径版本：判定口径（system 中的筛选语义）变化时，按旧口径写入的记录 MUST NOT 再被命中；表结构、容量上限、过期时间与 LRU 淘汰规则 MUST 保持不变。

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

#### Scenario: 判定口径变化后旧记录不再命中

- **WHEN** 筛选判定口径版本提升，而用户 Prompt、模型与职位字段都未变
- **THEN** 按旧口径写入的记录 MUST NOT 被读取命中
- **AND** 旧记录 MAY 保留到过期，由原有清理任务删除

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

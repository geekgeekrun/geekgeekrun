## ADDED Requirements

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

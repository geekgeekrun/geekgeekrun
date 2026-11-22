## ADDED Requirements

### Requirement: 模拟运行的 AI 判定缓存

以「用当前配置模拟运行」启动 AI 职位筛选时，系统 SHALL 在列表阶段与详情阶段先按内容哈希查找已有判定结果；命中时 MUST 直接采用且 MUST NOT 为该职位发起模型请求，未命中时才请求模型，并在成功后写入缓存。缓存的内容口径 MUST 与「测试筛选条件」的 AI 验证一致，使两者可以互相复用。

真实运行 MUST NOT 读写该缓存。缓存记录缺失、内容损坏或读取失败 MUST 按未命中处理；缓存写入失败 MUST 只记录日志，MUST NOT 中断列表筛选、详情判定、开聊或标记流程。

模拟运行产生的判定结果 SHALL 能在已打开的 mock 预览中查看；预览未打开时，运行结束 SHALL 给出可打开预览查看结果的提示。

#### Scenario: 命中缓存不调用模型

- **WHEN** 模拟运行遇到一个在当前 Prompt、模型、判定口径版本与职位字段下已有缓存结果的职位
- **THEN** 系统 SHALL 直接使用缓存结果
- **AND** MUST NOT 为该职位发起模型请求

#### Scenario: 未命中时请求并回写

- **WHEN** 模拟运行遇到缓存中不存在的职位
- **THEN** 系统 SHALL 按主流程的列表或详情阶段请求模型
- **AND** 成功取得判定后 SHALL 写入缓存

#### Scenario: 判定口径版本变化后重新请求

- **WHEN** 筛选判定口径版本变化，而用户 Prompt、模型与职位字段都未变
- **THEN** 模拟运行 MUST NOT 复用按旧口径写入的缓存
- **AND** SHALL 重新请求模型并回写新结果

#### Scenario: 真实运行不使用缓存

- **WHEN** 用户启动的是真实开聊而非模拟运行
- **THEN** 系统 MUST NOT 读取或写入该缓存
- **AND** 判定行为与开启缓存前保持一致

#### Scenario: 缓存读取失败按未命中

- **WHEN** 缓存记录缺失、无法解析或缺少必要字段
- **THEN** 系统 SHALL 视为没有缓存
- **AND** 正常请求模型并继续运行

#### Scenario: 缓存写入失败不中断运行

- **WHEN** 判定成功但缓存写入失败
- **THEN** 系统 SHALL 继续使用本次判定结果
- **AND** MUST NOT 因缓存写入失败终止运行或改变判定

#### Scenario: Prompt 或职位变化后不复用旧结果

- **WHEN** 模拟运行使用的 Prompt、模型或职位字段与缓存产生时不同
- **THEN** 系统 MUST NOT 采用旧缓存
- **AND** SHALL 重新请求模型

#### Scenario: 模拟结果在预览中可见

- **WHEN** 模拟运行产生了新的 AI 判定结果且 mock 预览已打开
- **THEN** 预览 SHALL 在后续刷新中展示这些职位的判定
- **WHEN** 模拟运行时 mock 预览未打开
- **THEN** 运行结束 SHALL 提示用户可以打开预览查看 AI 判定结果

#### Scenario: 模拟运行仍不写业务记录

- **WHEN** 模拟运行完成
- **THEN** 系统 MUST NOT 写入开聊记录或不合适标记记录
- **AND** MUST NOT 向真实 BOSS 站点发送请求

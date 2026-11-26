## MODIFIED Requirements

### Requirement: 退出原因注册表

协议包 SHALL 提供一份退出原因注册表，以**字符串 code** 为主键（如 `LOGIN_STATUS_INVALID`），每条 MUST 携带 `restartable`（该原因下是否应当重启）以及面向用户的说明文本。

注册表 MUST 覆盖当前两份枚举的并集。

注册表 SHALL 包含由守护进程合成的崩溃循环熔断原因 `RESTART_LIMIT_EXCEEDED`，其 `restartable` MUST 为否——它表达的是「系统已经判定这个任务不该再自动重启」。

#### Scenario: 覆盖两份枚举的并集

- **WHEN** 比较注册表的 code 集合与迁移前 CLI 侧、UI 侧枚举的名称集合
- **THEN** 注册表 SHALL 恰好等于两者的并集（含仅存在于 UI 侧的 `LLM_UNAVAILABLE`）

#### Scenario: 熔断原因不可重启

- **WHEN** 以 `RESTART_LIMIT_EXCEEDED` 询问是否应当重启
- **THEN** 判定结果 SHALL 为否
- **AND** 该原因 SHALL 带一条面向用户的说明，指出任务因反复崩溃已被停止自动重启

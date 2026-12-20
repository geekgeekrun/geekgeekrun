## ADDED Requirements

### Requirement: 守护进程侧的终态通知

守护进程 SHALL 在任务以**不可重启**原因结束时，额外发送一条钉钉文本通知，使无人值守的用户能在手机上看清「这一夜是怎么结束的」。用户主动停止与正常退出 MUST NOT 触发该通知。

通知内容 SHALL 至少包含：任务标识、退出原因 code 与其面向用户的说明、退出码或信号、累计重启次数。

未配置群机器人 access token（`dingtalk.json` 为空或缺失）时，守护进程 SHALL 静默跳过，MUST NOT 报错、MUST NOT 重试。通知发送失败（网络错误、非 2xx）MUST NOT 影响任务的收尾流程——它只是旁路信息，不是任务结束的一部分。

#### Scenario: 不可重启原因结束时发通知

- **WHEN** 任务以 `LOGIN_STATUS_INVALID`、`BROWSER_LAUNCH_FAILED`、`RESTART_LIMIT_EXCEEDED` 等不可重启原因结束
- **THEN** 守护进程 SHALL 向配置的钉钉群机器人发送一条包含原因与重启次数的文本通知

#### Scenario: 用户主动停止不发通知

- **WHEN** 任务以 `USER_STOPPED` 或 `NORMAL` 结束
- **THEN** 守护进程 MUST NOT 发送终态通知

#### Scenario: 未配置 token 时静默跳过

- **WHEN** `dingtalk.json` 中不存在可用的 access token
- **THEN** 守护进程 SHALL 跳过发送，MUST NOT 产生错误日志之外的副作用

#### Scenario: 通知失败不影响任务收尾

- **WHEN** 终态通知的请求失败或超时
- **THEN** 任务的退出处理 SHALL 照常完成，MUST NOT 因通知失败而改变退出原因或阻塞后续任务

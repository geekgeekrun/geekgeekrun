## ADDED Requirements

### Requirement: 启动前置状态可查询

MCP 服务 SHALL 提供一个只读工具，返回 Agent 开始求职前需要判断的两项状态：

- 用户协议是否已同意；
- 筛选条件是否已配置，以及筛选摘要。

该工具 MUST NOT 返回配置文件全文、守护进程令牌、cookie 或简历正文。筛选摘要 MAY 包含用户填写的城市、经验、薪资、职位正则与公司名单，因为这些是筛选条件本身，不属于凭据。

判定口径 SHALL 与配置页一致：任意一项筛选条件非空即视为「已配置」；全部为空即视为「未配置」，此时本地匹配不会额外限制职位。

#### Scenario: 协议未同意

- **WHEN** 协议标记文件 `<运行时目录>/storage/ui-first-launch-notice-flag` 不存在
- **THEN** 工具 SHALL 返回 `agreementAccepted: false`
- **AND** MUST NOT 代替用户写入该标记

#### Scenario: 筛选条件为空

- **WHEN** `boss.json` 中的城市、经验、薪资、职位正则、AI Prompt、排除公司、期望公司与组合筛选全部为空
- **THEN** 工具 SHALL 返回 `filters.configured: false`

#### Scenario: 筛选条件已配置

- **WHEN** 至少一项筛选条件非空
- **THEN** 工具 SHALL 返回 `filters.configured: true` 与对应字段的摘要
- **AND** 返回中 MUST NOT 包含 cookie、本地存储会话信息或简历正文

#### Scenario: 纯 MCP 客户端与本地读取结论一致

- **WHEN** 同一台机器上，Agent 经工具查询与直接读取 `boss.json` / 协议标记
- **THEN** 两边的 `agreementAccepted` 与 `filters.configured` 判定 SHALL 一致

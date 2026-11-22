## ADDED Requirements

### Requirement: 任务结束后的退出原因可读

MCP 服务 SHALL 在会话期间缓存守护进程广播的 `worker-exited` 事件，使 Agent 在任务结束后仍能读到最近一次退出原因。

缓存 SHALL 至少包含退出原因 code、面向用户的说明、结构化 detail 与退出时间；MUST 按 workerId 覆盖，并有 TTL 与条数上限。缓存的退出原因 MUST NOT 覆盖运行中任务的实时状态：只有当守护进程对状态查询返回 404（任务已不在 worker 表）时，才允许回退读取缓存。

#### Scenario: 任务退出后查询状态

- **WHEN** Agent 启动的任务已经退出，且 MCP 会话收到过对应的 `worker-exited` 事件
- **THEN** `get_task_status` SHALL 返回该任务的 `status: "exited"` 与 `lastExit`（code / message / detail / at）
- **AND** 返回值 MUST 标明来源为会话缓存，而不是守护进程的实时状态

#### Scenario: 运行中状态优先

- **WHEN** 任务仍在运行，且缓存里存在同一 workerId 的旧退出原因
- **THEN** 状态查询 SHALL 返回守护进程的实时状态
- **AND** MUST NOT 用旧退出原因覆盖它

#### Scenario: 没有缓存时保持原有错误

- **WHEN** 任务已退出，但 MCP 会话没有收到对应事件（例如事件通道曾断开）
- **THEN** 状态查询 SHALL 返回原有错误，MUST NOT 伪造退出原因

### Requirement: 凭据边界覆盖全部可调用端点

MCP 的凭据边界 SHALL 由回归测试覆盖**全部已注册工具**，而不是只检查已知的几个工具。测试 MUST 在隔离运行时中放入带敏感值的配置文件与凭据样例，遍历全部工具的输出与错误信息，断言其中不出现 cookie、本地存储会话信息或简历正文。

若某个守护进程端点会返回凭据或简历正文，而 MCP 又新增了调用它的工具，测试 MUST 失败，直到服务端完成脱敏或端点分级。

#### Scenario: 全部工具输出不含凭据

- **WHEN** 隔离运行时中存在带敏感值的 `resumes.json` 与 cookie storage，且 MCP 以只读/写模式注册全部工具
- **THEN** 遍历全部工具的输出与错误信息 MUST NOT 包含这些敏感值
- **AND** 工具清单 MUST NOT 包含读取配置文件正文或凭据文件的工具

#### Scenario: 已知端点缺口被记录

- **WHEN** 审计发现某个守护进程端点仍可返回简历正文或凭据
- **THEN** 该端点 MUST 在 MCP 的 Skill 与 README 中标记为界面专用/已知缺口
- **AND** 在该缺口关闭前，MUST NOT 为它新增 MCP 工具

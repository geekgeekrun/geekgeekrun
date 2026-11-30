## Purpose

定义本程序面向 Agent 的操作接口：Agent 能做什么、绝对不能拿到什么、以及 Agent 进程消失后它启动的任务如何收场。它把已有的本地服务端能力以 Agent 可消费的形式暴露出来，同时把凭据与写权限的边界固定为可测试的约束而非文档约定。

## Requirements

### Requirement: 凭据与简历原文不经该接口出口

登录凭据（cookie、本地存储中的会话信息）与简历正文 **MUST NOT** 出现在任何工具的返回值中，无论是直接返回、嵌在查询结果里、还是包含在错误信息与日志片段中。

接口 MAY 暴露关于凭据的**判断性信息**——是否存在、是否有效、何时采集、大致何时过期——但 MUST NOT 暴露其内容。

这条约束 SHALL 由覆盖全部工具输出的回归测试守住，MUST NOT 仅以文档形式存在。

#### Scenario: 遍历全部工具输出不含凭据

- **WHEN** 依次调用全部工具并检查其返回内容
- **THEN** 返回中 MUST NOT 包含 cookie 值、本地存储中的会话信息或简历正文

#### Scenario: 只暴露凭据的状态

- **WHEN** 调用方询问登录状态
- **THEN** 接口 SHALL 返回是否有效与采集时间等判断性信息，MUST NOT 返回凭据本身

#### Scenario: 日志与错误信息同样脱敏

- **WHEN** 调用方读取日志片段，或某次调用返回错误
- **THEN** 其中 MUST NOT 泄漏凭据内容

### Requirement: 写类能力默认关闭

修改系统状态的工具——启动任务、停止任务、修改配置、增删定时任务——SHALL 默认不可用，需要显式开启后才暴露给调用方。

未开启时，这些工具 MUST NOT 出现在工具列表中（而非「列出但调用报错」）——让 Agent 看见一个用不了的能力只会诱导它反复尝试。

只读能力（查询任务、查询记录、读取配置、读取日志）SHALL 默认可用。

#### Scenario: 默认只读

- **WHEN** 未显式开启写权限时列出可用工具
- **THEN** 列表中 SHALL 只包含只读工具，写类工具 MUST NOT 出现

#### Scenario: 显式开启后可写

- **WHEN** 显式开启写权限后列出可用工具
- **THEN** 写类工具 SHALL 出现并可正常调用

### Requirement: 接口只暴露既有能力，不提供逃生舱

该接口 SHALL 只暴露服务端已有的具体能力，MUST NOT 提供任意 SQL 执行、任意文件读写、任意命令执行一类的通用逃生舱工具。

每个工具的作用域 SHALL 是明确且有限的——这既是安全边界，也让 Agent 更容易正确使用。

#### Scenario: 不存在通用执行能力

- **WHEN** 检查工具列表
- **THEN** 其中 MUST NOT 包含可执行任意查询语句、任意文件路径读写或任意命令的工具

### Requirement: Agent 会话的归属与回收

MCP 服务进程 SHALL 作为一个会话接入守护进程。它启动的任务 SHALL 默认归属于该会话：**服务进程退出时，这些任务 SHALL 被停止**。

调用方 MAY 显式声明某个任务为常驻，此类任务 SHALL 不随会话退出而停止——这适用于「让它一直跑着，我先断开」的场景。

守护进程不在运行时，MCP 服务 SHALL 能将其拉起，复用与界面相同的拉起路径，MUST NOT 另起一套。

#### Scenario: Agent 退出回收其任务

- **WHEN** MCP 服务进程退出，且它启动过未声明常驻的任务
- **THEN** 这些任务 SHALL 被停止

#### Scenario: 常驻任务不随 Agent 退出

- **WHEN** 调用方显式声明某任务常驻，随后 MCP 服务进程退出
- **THEN** 该任务 SHALL 继续运行

#### Scenario: 守护进程不在时自动拉起

- **WHEN** MCP 服务启动而守护进程未在运行
- **THEN** 它 SHALL 拉起守护进程并接入，MUST NOT 直接失败

### Requirement: 长时任务以轮询而非阻塞呈现

任务是长时运行的。工具 MUST NOT 提供「启动并阻塞等待完成」的调用形态——那会让 Agent 挂在一次调用上数十分钟。

启动类工具 SHALL 立即返回任务标识，调用方经状态查询工具了解进展。状态查询 SHALL 能返回当前阶段、已处理数量与最新截图等足以判断进展的信息。

随附的使用说明 SHALL 明确告知这一交互方式。

#### Scenario: 启动立即返回

- **WHEN** 调用启动任务的工具
- **THEN** 它 SHALL 立即返回任务标识，MUST NOT 等待任务结束

#### Scenario: 状态查询足以判断进展

- **WHEN** 调用方查询某个运行中任务的状态
- **THEN** 返回 SHALL 包含足以判断进展的信息（当前阶段、已处理数量、最新截图等）

### Requirement: 工具只在其依赖的服务端能力就绪时注册

该接口 SHALL 只注册**其依赖的服务端端点确实存在**的工具。当某项服务端能力尚未实现时，
对应工具 MUST NOT 出现在工具列表中。

这与「写类能力默认关闭」遵循同一条原则，且后果更重：面对一个列出来却必然失败的工具，
Agent 不仅会反复尝试，还可能把错误信息当作数据、据此编造结论。宁可少暴露一个能力，
也不要暴露一个会骗人的能力。

能力就绪度 SHALL 与访问权限**分开控制**——二者正交，混用会导致「授予写权限」
意外暴露一批尚不可用的工具。

工具与服务端之间的标识（路由路径、查询名等）一致性 SHALL 由自动化测试针对
**真实服务端**验证，MUST NOT 依赖两侧手写字符串保持同步。该测试 SHALL 同时校验
「已注册的工具集合」与「被验证的工具集合」相等，使新增工具无法绕过验证。

#### Scenario: 依赖未实现端点的工具不出现在列表中

- **WHEN** 某工具依赖的服务端端点尚未实现，且未显式声明其已就绪
- **THEN** 该工具 MUST NOT 出现在工具列表中

#### Scenario: 声明就绪后工具才注册

- **WHEN** 显式声明相关服务端能力已就绪
- **THEN** 对应工具 SHALL 出现在工具列表中

#### Scenario: 每个已注册工具都能打通真实服务端

- **WHEN** 对工具列表中的每一个工具发起一次真实调用
- **THEN** 均 SHALL NOT 返回「端点不存在」或「标识无法识别」一类的错误

#### Scenario: 新增工具无法绕过契约验证

- **WHEN** 新增一个工具却未将其纳入契约验证
- **THEN** 验证 SHALL 失败并指出存在未被覆盖的工具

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

### Requirement: 筛选条件可由 Agent 配置

MCP SHALL 提供写类工具 `configure_filters`，接受用户描述的筛选条件与匹配方式（`regex` / `ai`），经守护进程写入 `boss.json`。

该工具 MUST 默认不注册，只有显式开启写权限（`--write` 或 `GGR_MCP_WRITE_ENABLED=true`）后才出现在工具列表中。

工具 MUST NOT 接受调用方自带的字段对象或整份 `boss.json`；字段的生成、规范化与写入 SHALL 全部在守护进程内完成。

#### Scenario: 默认不暴露

- **WHEN** 未开启写权限
- **THEN** 工具列表中 MUST NOT 出现 `configure_filters`

#### Scenario: 匹配方式缺失或非法

- **WHEN** 调用方未提供 `matchType`，或提供了 `regex` / `ai` 之外的值
- **THEN** 调用 MUST 失败并如实返回错误，MUST NOT 猜测匹配方式

#### Scenario: 大模型未配置

- **WHEN** 守护进程没有可用的大模型配置
- **THEN** 工具 MUST 返回可识别的 `LLM_CONFIG_MISSING` 错误
- **AND** Agent 应引导用户完成大模型配置后重试，MUST NOT 改用手写正则绕过

#### Scenario: 启动状态可判断模型配置

- **WHEN** 调用 `get_startup_state`
- **THEN** 返回值 SHALL 包含 `llmConfigured` 与 `filters.matchType`
- **AND** MUST NOT 包含 `llm.json` 正文、apiKey 或其它凭据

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

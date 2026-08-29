## MODIFIED Requirements

### Requirement: 锁文件作为服务发现

守护进程 SHALL 在运行时目录下维护一个锁文件，内容为 `{ pid, port, token, startedAt, version }` 的 JSON。客户端 SHALL 以该文件作为发现服务地址与令牌的唯一途径，MUST NOT 靠扫描端口或猜测路径。

锁文件 MUST 以仅属主可读写的权限（0600）创建——它承载令牌，等同于凭据。守护进程正常退出时 SHALL 删除该文件。

自本变更起，该文件同时承担**单例仲裁**职责：它 MUST 以原子方式创建，创建结果决定本实例是提供服务还是复用既有实例。完整的仲裁语义（四种情形、探活、陈旧锁接管、进程号复用的交叉核验）见 `daemon-lifecycle`。

#### Scenario: 启动后可从锁文件发现服务

- **WHEN** 守护进程启动完成
- **THEN** 锁文件 SHALL 存在，且其 `port` 与 `token` 足以成功访问 `/api/*`

#### Scenario: 锁文件权限受限

- **WHEN** 在支持 POSIX 权限位的平台上检查锁文件
- **THEN** 其权限 SHALL 为 0600（仅属主可读写）

#### Scenario: 正常退出清理锁文件

- **WHEN** 守护进程正常退出
- **THEN** 锁文件 SHALL 被删除

#### Scenario: 未抢到锁则复用既有实例

- **WHEN** 锁文件已存在且其记录的实例经探活确认存活
- **THEN** 本实例 SHALL 不再监听，以正常退出码退出，拉起方 SHALL 转而使用既有实例的地址与令牌

### Requirement: WebSocket 会话的建立与注销

服务端 SHALL 提供一个 WebSocket 端点用于向客户端单向广播事件。**一条连接即一个会话**：握手通过即注册，连接断开即注销，服务端 SHALL 始终能报出当前会话数。

自本变更起，会话 SHALL 同时是**归属主体**：会话断开时，归属于它的 task SHALL 被停止（语义见 `daemon-lifecycle`）。此前「会话的建立与注销不产生任何副作用」的约束就此解除——但仅限于其名下的 task，会话 MUST NOT 影响其它 owner 名下的任务。

事件名与消息载荷 SHALL 取自共享协议包的定义（见 `shared-protocol`），MUST NOT 在服务端内联字符串字面量。

#### Scenario: 握手鉴权失败不建立会话

- **WHEN** WebSocket 握手缺少有效令牌
- **THEN** 握手 SHALL 被拒绝，且会话数 SHALL 不增加

#### Scenario: 断开连接即注销会话

- **WHEN** 一个已建立的 WebSocket 连接断开
- **THEN** 会话数 SHALL 相应减少

#### Scenario: 会话不影响任务

- **WHEN** 在有任务正在运行时建立并随即断开一个会话，而这些任务**不归属于**该会话
- **THEN** 这些任务的运行状态 SHALL 完全不受影响

#### Scenario: 会话断开只影响自己名下的任务

- **WHEN** 一个会话断开，系统中同时存在归属于其它会话与声明为常驻的 task
- **THEN** 仅归属于该会话的 task SHALL 被停止，其余 SHALL 不受影响

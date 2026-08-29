# daemon-service Specification

## Purpose
定义守护进程对外的本地服务端契约：它以什么地址对外、谁有资格连、连的人怎么找到它、怎么确认它还活着，以及在新旧两套传输通道并存期间二者之间的隔离边界。它使守护进程从「只有同宿主进程能敲的一根管道」变成「一个有边界、可被浏览器与外部客户端访问的本地服务」。

## Requirements

### Requirement: 仅回环绑定与随机端口

守护进程 SHALL 在既有的 JSONL 端点之外，额外提供一个本地 HTTP + WebSocket 服务端。该服务端 MUST 绑定回环地址 `127.0.0.1`，MUST NOT 绑定 `0.0.0.0` 或任何对外可达的地址。

监听端口 SHALL 由操作系统分配（绑定端口 `0`），MUST NOT 使用固定端口。选择随机端口是为了避免与用户机器上的其它服务冲突，也因为端口占用状态在 Windows 上不足以作为「服务是否在运行」的判据。

#### Scenario: 非回环地址无法连接

- **WHEN** 从本机非回环网卡地址或局域网内其它主机尝试连接该端口
- **THEN** 连接 SHALL 失败（服务端未在该地址监听）

#### Scenario: 端口由系统分配

- **WHEN** 守护进程连续两次启动
- **THEN** 两次分配到的端口 SHALL 各自独立，客户端 MUST NOT 依赖任何固定端口值

### Requirement: 令牌与来源校验

所有 `/api/*` 请求与 WebSocket 握手 MUST 携带有效的 bearer token，缺失或不匹配 SHALL 以 401 拒绝。令牌 SHALL 在守护进程启动时生成，一个进程生命周期内固定，MUST NOT 跨进程复用。

服务端 MUST 同时校验请求的来源头部（`Origin` / `Host`）：来源不在允许集合内的请求 SHALL 以 403 拒绝。这是为了防止用户浏览器中的任意页面经 DNS rebinding 访问该本地端口——一旦 UI 搬进浏览器，仅靠令牌不足以构成边界。

`GET /healthz` SHALL 免除令牌校验（拉起方需要在拿到令牌之前先确认服务可用），但它 MUST 只返回最小存活信息，MUST NOT 返回令牌、任务列表、配置内容或任何用户数据。

#### Scenario: 缺少令牌被拒

- **WHEN** 不带 `Authorization` 头请求任一 `/api/*` 端点
- **THEN** 服务端 SHALL 返回 401，且 MUST NOT 执行任何业务逻辑

#### Scenario: 令牌错误被拒

- **WHEN** 携带一个与当前进程令牌不匹配的 bearer token 发起请求
- **THEN** 服务端 SHALL 返回 401

#### Scenario: 来源不合法被拒

- **WHEN** 请求携带不在允许集合内的 `Origin` 头
- **THEN** 服务端 SHALL 返回 403，即使令牌正确

#### Scenario: healthz 免鉴权且信息最小

- **WHEN** 不带令牌请求 `GET /healthz`
- **THEN** 服务端 SHALL 返回 200 与存活信息（进程号、版本、运行时长）
- **AND** 响应中 MUST NOT 包含令牌或任何用户数据

### Requirement: 锁文件作为服务发现

守护进程 SHALL 在运行时目录下维护一个锁文件，内容为 `{ pid, port, token, startedAt, version }` 的 JSON。客户端 SHALL 以该文件作为发现服务地址与令牌的唯一途径，MUST NOT 靠扫描端口或猜测路径。

锁文件 MUST 以仅属主可读写的权限（0600）创建——它承载令牌，等同于凭据。守护进程正常退出时 SHALL 删除该文件。

本阶段该文件**仅承担发布职责**：写入与删除。基于它的单例仲裁（抢锁、探活、接管陈旧锁、未抢到则复用既有实例）不属于本能力当前的范围，将在后续变更中定义。

#### Scenario: 启动后可从锁文件发现服务

- **WHEN** 守护进程启动完成
- **THEN** 锁文件 SHALL 存在，且其 `port` 与 `token` 足以成功访问 `/api/*`

#### Scenario: 锁文件权限受限

- **WHEN** 在支持 POSIX 权限位的平台上检查锁文件
- **THEN** 其权限 SHALL 为 0600（仅属主可读写）

#### Scenario: 正常退出清理锁文件

- **WHEN** 守护进程正常退出
- **THEN** 锁文件 SHALL 被删除

### Requirement: WebSocket 会话的建立与注销

服务端 SHALL 提供一个 WebSocket 端点用于向客户端单向广播事件。**一条连接即一个会话**：握手通过即注册，连接断开即注销，服务端 SHALL 始终能报出当前会话数。

会话的建立与注销 MUST NOT 产生任何副作用——本阶段它不启动、不停止、不影响任何 worker。会话与任务之间的归属关系不属于本能力当前的范围。

事件名与消息载荷 SHALL 取自共享协议包的定义（见 `shared-protocol`），MUST NOT 在服务端内联字符串字面量。

#### Scenario: 握手鉴权失败不建立会话

- **WHEN** WebSocket 握手缺少有效令牌
- **THEN** 握手 SHALL 被拒绝，且会话数 SHALL 不增加

#### Scenario: 断开连接即注销会话

- **WHEN** 一个已建立的 WebSocket 连接断开
- **THEN** 会话数 SHALL 相应减少

#### Scenario: 会话不影响任务

- **WHEN** 在有 worker 正在运行时建立并随即断开一个 WebSocket 会话
- **THEN** 该 worker 的运行状态 SHALL 完全不受影响

### Requirement: 新旧两扇门同进程并存且互不干扰

在新传输通道与既有 JSONL 通道并存期间，两者 SHALL 运行在同一个守护进程内、共生共死，但 MUST 各自独立记账：新服务端 MUST NOT 读取或修改 JSONL 侧的 worker 与客户端连接状态，JSONL 侧的行为、消息格式与连接分类 SHALL 一字不变。

新服务端启动失败 MUST NOT 导致 JSONL 通道不可用——既有调用方在本阶段完全不依赖新通道，不应因它的故障而受影响。

#### Scenario: 既有调用方不受影响

- **WHEN** 新服务端已启动，既有客户端经 JSONL 通道执行启动/停止/查询 worker
- **THEN** 其行为 SHALL 与新服务端引入前完全一致

#### Scenario: 新服务端启动失败时旧通道仍可用

- **WHEN** 新服务端因端口或依赖问题启动失败
- **THEN** 守护进程 SHALL 记录该失败，且 JSONL 通道 SHALL 仍可正常接受连接与消息

#### Scenario: 进程退出时两扇门一同关闭

- **WHEN** 守护进程退出
- **THEN** JSONL 端点与 HTTP/WebSocket 端点 SHALL 一并停止监听，锁文件 SHALL 被清理

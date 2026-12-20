# daemon-service Specification

## Purpose
定义守护进程对外的本地服务端契约：它以什么地址对外、谁有资格连、连的人怎么找到它、怎么确认它还活着。它使守护进程从「只有同宿主进程能敲的一根管道」变成「一个有边界、可被浏览器与外部客户端访问的本地服务」。

## Requirements

### Requirement: 仅回环绑定与随机端口

守护进程 SHALL 提供一个本地 HTTP + WebSocket 服务端。该服务端 MUST 绑定回环地址 `127.0.0.1`，MUST NOT 绑定 `0.0.0.0` 或任何对外可达的地址。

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

### Requirement: 退出原因上报与合成

守护进程 SHALL 提供一个端点接收任务的退出原因上报。任务在自行退出前 MUST 先上报，上报载荷至少包含**退出原因的字符串 code**，并可携带面向用户的说明与结构化上下文（如卡在哪一步、已处理多少条）。

上报 MUST 是**需要确认送达**的请求—响应，而非单向广播——任务要据此决定何时可以安全退出。任务 SHALL 在收到确认后再退出；确认在约定时限内未到达时，任务 MUST NOT 无限等待，SHALL 直接退出并接受守护进程的合成结论。

守护进程 SHALL 为两类没有有效上报的退出合成原因：

- 任务未上报即退出（崩溃、被强制终止、上报未送达）→ 合成一个**表示未上报崩溃**的原因，且该原因 SHALL 判定为可重启；
- 任务因用户主动停止而退出 → 守护进程在下发停止时即自行记录，SHALL 合成一个**表示用户主动停止**的原因，且该原因 SHALL 判定为不可重启。此结论 MUST NOT 依赖任务的上报——被强杀的任务根本没有机会上报。

这两个合成原因 MUST NOT 具有旧数字退出码——它们不是任务产生的退出码，而是守护进程的结论。

#### Scenario: 上报后确认再退出

- **WHEN** 任务提交退出原因并收到确认
- **THEN** 任务 SHALL 退出，守护进程 SHALL 以该原因作为本次退出的记录

#### Scenario: 确认超时不阻塞退出

- **WHEN** 任务提交退出原因后在约定时限内未收到确认
- **THEN** 任务 SHALL 直接退出，MUST NOT 无限等待

#### Scenario: 未上报即退出的合成

- **WHEN** 任务未提交任何退出原因就退出
- **THEN** 守护进程 SHALL 合成表示未上报崩溃的原因，并判定为可重启

#### Scenario: 主动停止的合成不依赖上报

- **WHEN** 用户主动停止一个任务，该任务被强制终止而未能上报
- **THEN** 守护进程 SHALL 记录为用户主动停止，并判定为不可重启

#### Scenario: 退出原因广播给客户端

- **WHEN** 一次任务退出的原因确定（无论来自上报还是合成）
- **THEN** 守护进程 SHALL 经事件通道广播该原因及其上下文，使界面可直接呈现而无需查表

### Requirement: 持久化写入端点

守护进程 SHALL 在 `/api/records/` 下提供 8 个写入端点，覆盖 sqlite-plugin 全部 8 类 hook 落库行为。每个端点 MUST 接受 JSON 格式的写入载荷并返回写入结果的摘要（如 upsert 的实体 id）。全部写入端点 SHALL 与读取端点共享同一套鉴权规则：bearer token + Origin/Host 校验。

端点列表：

| 方法 | 路径 | 对应的 sqlite-plugin 写入函数 |
|------|------|-----------------------------|
| POST | `/api/records/job-info` | `saveJobInfoFromRecommendPage`（BossInfo + CompanyInfo + JobInfo + 三份 ChangeLog） |
| POST | `/api/records/chat-startup` | `saveChatStartupRecord` |
| POST | `/api/records/mark-not-suit` | `saveMarkAsNotSuitRecord` |
| POST | `/api/records/boss-active` | `saveBossActiveStatusRecord` |
| POST | `/api/records/user-info` | `saveUserInfo`（upsert UserInfo） |
| POST | `/api/records/job-hire-status` | `saveJobHireStatusRecord` |
| POST | `/api/records/chat-message` | `saveChatMessage` |
| POST | `/api/records/llm-usage` | `saveLlmUsage` |

每个端点的请求体 SHALL 包含：
- **workerId**（必需）：发起写入的 worker 标识，用于守护进程归属追踪
- **taskId**（可选）：关联的任务 id，若可确定
- **data**（必需）：实际要写入的业务数据，结构与对应的实体一致

端点 MUST 执行写入时的数据比对逻辑（ChangeLog 去重、关键字段比对），这些逻辑此前在 sqlite-plugin 里实现，现在迁入守护进程的 service 层。

#### Scenario: job-info 端点完整写入 + ChangeLog 比对

- **WHEN** 收到 `POST /api/records/job-info`，请求体包含 `encryptBossId`、`brandName`、`encryptCompanyId`、`companyName`、`encryptJobId`、`jobTitle` 等字段
- **THEN** 守护进程 SHALL 依次 upsert BossInfo、CompanyInfo、JobInfo 主记录，并按 ChangeLog 比对规则决定是否追加 BossInfoChangeLog、CompanyInfoChangeLog、JobInfoChangeLog 行

#### Scenario: chat-startup 端点写入关联 runRecordId

- **WHEN** 收到 `POST /api/records/chat-startup`，请求体包含 `runRecordId` 与开聊上下文
- **THEN** 守护进程 SHALL 把 `runRecordId` 写入 `chat_startup_log.auto_start_chat_run_record_id` 列

#### Scenario: 写入端点拒绝伪造身份

- **WHEN** 一个已通过鉴权的客户端尝试以不属于自己的 `workerId` 发起写入
- **THEN** 守护进程 SHALL 校验 workerId 是否属于当前会话，不属于时返回 403

#### Scenario: 写入端点的数据比对沿用既有逻辑

- **WHEN** 某实体的关键字段比对函数判定"未变更"
- **THEN** 守护进程 SHALL 跳过该实体的 ChangeLog 追加，但 MUST 仍 upsert 一次刷新快照表主记录

### Requirement: 数据查询端点

守护进程 SHALL 提供 HTTP 端点，承接界面对本地数据库的全部查询：开聊记录、标记不合适记录、职位库、公司库、BOSS 库、按加密职位 id 查询历史等。

这些端点的**返回结构、分页语义与排序规则 MUST 与迁移前经工作线程执行的查询逐字段一致**——本变更是通道迁移，不是查询语义的重新设计。任何「顺手优化」都 MUST NOT 在本变更中进行。

分页参数缺省时的默认值（页码、每页条数）SHALL 与迁移前一致；返回体 MUST 同时携带数据、当前页码与总条数。

界面发起任务前用于取得运行记录标识的那一次**写入**，SHALL 一并由守护进程承担，MUST NOT 为它单独保留一条旧通道。

#### Scenario: 查询结果与旧通道逐字段一致

- **WHEN** 对同一份数据库内容，分别经 HTTP 端点与迁移前的工作线程通道执行同一查询
- **THEN** 两者返回的数据、页码与总条数 SHALL 逐字段一致

#### Scenario: 分页默认值不变

- **WHEN** 不传页码与每页条数发起查询
- **THEN** 服务端 SHALL 采用与迁移前相同的默认值

#### Scenario: 取运行记录标识的写入经同一通道

- **WHEN** 界面在启动任务前请求创建并取得运行记录标识
- **THEN** 该写入 SHALL 由守护进程执行并返回标识，MUST NOT 依赖已被移除的工作线程通道

### Requirement: 界面请求端点

守护进程 SHALL 提供一个端点，接收任务进程发起的界面请求：请求指明需要哪个界面模式及其参数，守护进程代为派生对应的界面进程，**该请求保持挂起直到界面进程结束**，然后把结果随响应返回。

请求 MAY 携带**可选的超时**。携带超时且该请求**派生了**界面进程时，守护进程 SHALL 在超时后终止该界面进程，并把该请求以「已超时」的明确结果返回，MUST NOT 因超时把请求当作成功完成。加入已有同模式界面进程的后续请求（不派生进程）不单独计时——它们跟随原进程的生命周期。

未携带超时即保持原有语义：一直挂起到界面进程结束。

派生出的界面进程 SHALL 与其它任务一样纳入归属与清理（见 `daemon-lifecycle`），其 owner 为发起请求的任务。

守护进程 SHALL 处置两类中断：界面进程异常结束时，挂起的请求 SHALL 以失败结果返回；发起请求的任务在界面进程仍在运行时消失，守护进程 SHALL 结束该请求并关闭该界面进程。

派生所需的**启动参数 SHALL 由界面进程显式告知**守护进程，而不由守护进程推断：
图形运行时在开发形态下需要额外的入口路径、在打包形态下不需要，而只有界面进程算得出
这个答案（守护进程不能依赖图形运行时，它在纯 Node 下也要能跑）。

该告知 MUST 能把「本形态确实不需要额外参数」与「没人按约定告知」区分开：
前者以**显式的空**表达，后者是装配错误。守护进程在缺少该告知时 MUST 拒绝派生并报错，
MUST NOT 以不完整的参数派生——那样派生出的进程可能**看起来起来了**
（例如图形运行时弹出自带的欢迎页），却不是任何人要的界面。

#### Scenario: 请求挂起直到界面关闭

- **WHEN** 任务发起界面请求且未携带超时
- **THEN** 该请求 SHALL 保持挂起，直到对应界面进程结束才带结果返回

#### Scenario: 超时终止界面进程并如实回报

- **WHEN** 任务发起携带超时的界面请求，且界面进程在超时前未结束
- **THEN** 守护进程 SHALL 终止该界面进程，并以明确的「已超时」结果返回该请求
- **AND** 结果 MUST NOT 被当作界面进程正常完成

#### Scenario: 超时只作用于携带超时的请求

- **WHEN** 同一界面模式先后收到「带超时」与「不带超时」的请求
- **THEN** 只有前者受超时约束；后者 SHALL 继续挂起到界面进程结束

#### Scenario: 加入既有界面进程的请求不单独计时

- **WHEN** 某界面进程已经在运行，随后一个携带超时的请求加入了它（未派生新进程）
- **THEN** 该请求 MUST NOT 因自身超时而终止这个并非它派生的界面进程

#### Scenario: 界面进程归属于发起方

- **WHEN** 界面进程已派生，随后发起请求的任务被停止
- **THEN** 该界面进程 SHALL 一并结束，挂起的请求 SHALL 以明确的失败结果收尾

#### Scenario: 界面进程异常结束

- **WHEN** 界面进程未能正常完成即结束
- **THEN** 挂起的请求 SHALL 以失败结果返回，MUST NOT 无限挂起

#### Scenario: 本形态不需要额外启动参数

- **WHEN** 界面进程告知「不需要额外启动参数」（显式的空）
- **THEN** 守护进程 SHALL 正常派生，不附加任何入口参数

#### Scenario: 无人告知启动参数时拒绝派生

- **WHEN** 守护进程未收到启动参数的告知
- **THEN** 它 SHALL 拒绝派生并返回明确的错误，MUST NOT 派生出一个参数不完整的界面进程

### Requirement: 运行时查询端点

守护进程 SHALL 提供端点，返回当前可用于运行任务的运行时候选列表，每项包含种类、路径、是否可用、以及不可用时的原因。

该端点 SHALL 反映**探测后的**实际结果，而非仅仅回显配置内容——用户需要知道的是「这个运行时现在能不能用」，而不是「我之前填了什么」。

#### Scenario: 返回探测后的可用性

- **WHEN** 客户端查询运行时列表
- **THEN** 返回项 SHALL 包含经探测确认的可用性判断，不可用项 SHALL 附带原因

#### Scenario: 配置路径失效时如实反映

- **WHEN** 配置中指定的路径已被删除
- **THEN** 该项 SHALL 标记为不可用并说明原因，而不是原样回显为可用

### Requirement: 会话身份在建连时下发给客户端

WebSocket 握手通过后，服务端 SHALL 主动向该连接下发其**会话标识**，
使客户端能够在后续请求中声明归属。会话标识 SHALL 由服务端生成，
MUST NOT 由客户端自报。

这是归属模型可落地的前提：若服务端生成会话标识却不下发，客户端在启动任务时
无从声明 `owner`，所有任务都会退化为「无归属」，`daemon-lifecycle` 中的
归属不变式在实现上无从成立。

客户端 SHALL 在**取得会话标识之后**才视为连接就绪——若在握手帧到达前就开始发起
带归属的请求，归属声明会静默丢失。服务端未在合理时限内下发时，
客户端 SHALL 继续以无归属方式工作，MUST NOT 因此阻塞。

#### Scenario: 建连后下发会话标识

- **WHEN** 一条 WebSocket 连接完成握手鉴权
- **THEN** 服务端 SHALL 向该连接下发包含会话标识的消息
- **AND** 不同连接 SHALL 取得互不相同的会话标识

#### Scenario: 客户端据此声明任务归属

- **WHEN** 客户端在取得会话标识后请求启动任务且未声明常驻
- **THEN** 该任务的 owner SHALL 为该会话

#### Scenario: 未取得会话标识时不阻塞

- **WHEN** 客户端已连接但未能取得会话标识
- **THEN** 客户端 SHALL 继续可用，其启动的任务按无归属处理，MUST NOT 挂起等待

### Requirement: 配置文件读写端点

守护进程 SHALL 提供配置文件的读写端点：列出可读写的配置文件及其修改时间与存在与否、按名读取一份配置、按名整体写入一份配置。读取不存在的文件 SHALL 以「缺省」返回（数据为空、修改时间为零），MUST NOT 报错——调用方本就按缺省处理。

可经本端点访问的文件 MUST 限定在一份显式白名单内。文件名来自请求参数，没有白名单就等于把运行时目录下的任意文件暴露给任何拿到令牌的本机进程。**凭据类存储文件（cookie、localStorage）MUST NOT 列入白名单**——它们不是用户在界面上编辑的配置，没有经本端点出入的理由。除白名单外，含路径分隔符或上跳（`..`）的名字 MUST 另被拒绝。

写入 MUST 是原子的（先写临时文件再改名），使读方不会看到写了一半的 JSON。写入成功后守护进程 SHALL 广播配置已变更事件，携带文件名与新的修改时间，供界面与任务进程感知热更新。

本端点 MUST NOT 做 schema 校验、MUST NOT 改动文件格式——写什么存什么，与既有行为一致。非法文件名与「文件存在但不是合法 JSON」两类失败 SHALL 以「调用方错误」类响应码返回，而非服务端故障。

#### Scenario: 读取尚不存在的配置

- **WHEN** 客户端读取一个白名单内、但磁盘上尚不存在的配置文件
- **THEN** 端点 SHALL 返回空数据与零修改时间，MUST NOT 以错误响应

#### Scenario: 白名单外的文件被拒绝

- **WHEN** 客户端请求读写凭据类存储文件，或任何不在白名单内的文件名
- **THEN** 端点 SHALL 以「调用方错误」拒绝，并在消息中列出允许的文件名

#### Scenario: 路径穿越被拒绝

- **WHEN** 请求的文件名含路径分隔符或 `..`
- **THEN** 端点 SHALL 拒绝该请求，MUST NOT 触及运行时配置目录之外的任何路径

#### Scenario: 写入后广播变更

- **WHEN** 一次写入成功落盘
- **THEN** 守护进程 SHALL 向所有已建立的会话广播配置已变更事件，携带文件名与新的修改时间

#### Scenario: 写入是原子的

- **WHEN** 写入过程中进程被杀
- **THEN** 目标文件 SHALL 要么是写入前的完整内容、要么是写入后的完整内容，MUST NOT 是被截断的半份 JSON

### Requirement: 定时任务端点

守护进程 SHALL 提供定时任务的增删改查端点：列出全部定时任务、按 id 读取一条、新建、按 id 局部更新、按 id 删除，以及**立即触发一条**而不打乱其既定节奏。

新建 MUST 要求 id 与任务名；间隔若给出 MUST 为正数。这三类校验失败 SHALL 以「调用方错误」类响应码返回。读取或立即触发一条不存在的定时任务 SHALL 以「未找到」返回。

定时任务的定义与调度状态（下次触发时刻、上次触发时刻、上次任务 id、上次失败原因）SHALL 存于同一份持久化表中，使守护进程重启后仍按原节奏继续。

#### Scenario: 新建缺少必填项

- **WHEN** 客户端新建定时任务但未给 id 或任务名，或给出的间隔不是正数
- **THEN** 端点 SHALL 以「调用方错误」拒绝，MUST NOT 写入任何内容

#### Scenario: 局部更新不丢其它字段

- **WHEN** 客户端只更新某条定时任务的一个字段（如启用开关）
- **THEN** 该条的其余字段与调度状态 SHALL 保持不变

#### Scenario: 立即触发一条

- **WHEN** 客户端对某条定时任务请求立即触发
- **THEN** 守护进程 SHALL 立刻按其任务名启动一次任务，并 SHALL NOT 因此改变其下次触发时刻

#### Scenario: 操作不存在的定时任务

- **WHEN** 客户端按一个不存在的 id 读取或立即触发
- **THEN** 端点 SHALL 以「未找到」返回

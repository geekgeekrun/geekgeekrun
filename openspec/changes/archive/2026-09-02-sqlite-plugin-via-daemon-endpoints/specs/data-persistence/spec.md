## MODIFIED Requirements

### Requirement: TypeORM DataSource 初始化

`@geekgeekrun/sqlite-plugin` 不再自行初始化 DataSource。守护进程 SHALL 是该数据库文件的**唯一打开方**，独享 `initDb(dbFilePath)` 创建的 DataSource 并注册全部实体、迁移与视图。该 DataSource MUST 使用 `type: "better-sqlite3"` 驱动，将数据落入调用方传入的单个数据库文件，并注册全部实体与迁移；MUST 设置 `synchronize: false`（全部 DDL 交由迁移完成）与 `migrationsRun: true`（初始化时按序自动执行未运行的迁移）。

`@geekgeekrun/sqlite-plugin` 在 worker 进程中的定位从"持久化层"变为"守护进程写入 API 的 HTTP 客户端"：它的 `SqlitePlugin` 类 SHALL 作为 puppeteer-extra 风格的插件类，在 `apply(hooks)` 中把每个需要落库的事件转发给守护进程的对应端点（见 `daemon-service` capability 新增的 8 个写端点）。插件 MUST NOT 在 worker 进程内持有任何数据库连接、实体类 import、TypeORM DataSource 或 better-sqlite3 原生模块。

守护进程不可达时的降级策略 SHALL 为**同步阻塞重试一次**：每次写入端点调用失败（连接超时或 HTTP 5xx）后立即重试一次，仍失败则放弃本次写入并在守护进程日志中记录错误。写入失败 MUST NOT 阻塞任务主流程——worker 进程的 puppeteer 自动化 SHALL 不因数据库不可达而中断。

#### Scenario: 首次打开数据库文件时建表并迁移

- **WHEN** 守护进程以某个数据库文件路径调用 `initDb(dbFilePath)`，且该文件为全新空库
- **THEN** DataSource 初始化后 MUST 因 `migrationsRun: true` 依次执行全部未运行的迁移，从而创建全部基础表与视图，而实体类本身不会因 `synchronize: false` 触发建表

#### Scenario: 同一文件被多个 DataSource 并发打开

- **WHEN** 检查系统中打开该数据库文件的进程
- **THEN** 有且只有守护进程持有 DataSource；任务进程与界面进程 MUST NOT 出现在其中

#### Scenario: 界面侧不再直接打开数据库

- **WHEN** 界面展示任意数据页
- **THEN** 该请求 SHALL 由守护进程的 DataSource 服务，界面所在进程 MUST NOT 自行打开数据库文件

#### Scenario: 任务落库经端点完成

- **WHEN** 任务在运行过程中产生需要持久化的事件
- **THEN** 该落库 SHALL 经守护进程的端点完成，任务进程 MUST NOT 自行打开数据库

#### Scenario: 落库失败不拖垮任务

- **WHEN** 一次落库调用失败（守护进程不可达或写入报错）
- **THEN** 系统 SHALL 按既定策略处置并留下可诊断的记录，MUST NOT 静默丢弃，MUST NOT 无限阻塞任务主流程

#### Scenario: worker 进程不再安装 better-sqlite3

- **WHEN** 在一个尚未安装 `better-sqlite3` 原生模块的干净环境中运行 worker
- **THEN** 插件加载和运行 SHALL 完全成功，不触发任何原生模块解析错误

### Requirement: 通过 puppeteer hooks 被动持久化核心事件

`SqlitePlugin` SHALL 作为 puppeteer-extra 风格的插件类，在 `apply(hooks)` 中把落库逻辑注册（tap）到自动开聊核心暴露的一组 tapable hook 上，被动地由核心在合适时机触发，而非主动轮询。插件构造时 MUST 连接守护进程端点（从环境变量 `GEEKGEEKRUND_DAEMON_PORT` / `GEEKGEEKRUND_DAEMON_TOKEN` 读取地址与令牌），所有 hook 回调 SHALL 直接发起 HTTP POST 请求到对应守护进程端点，MUST NOT 持有 DataSource 或通过 entityManager 直接写入。

插件 MUST 挂接以下 hook → 端点映射（端点定义见 `daemon-service`）：

| hook | 守护进程端点 |
|------|-------------|
| `pageGotten` | `POST /api/records/job-info` |
| `userInfoResponse` | `POST /api/records/user-info` |
| `mainFlowWillLaunch` | 无落库（仅触发守护进程查询历史做回灌） |
| `jobDetailIsGetFromRecommendList`（tap 两次）| `POST /api/records/job-info` + `POST /api/records/job-hire-status` |
| `newChatStartup` | `POST /api/records/chat-startup` |
| `jobMarkedAsNotSuit` | `POST /api/records/mark-not-suit` |

#### Scenario: 从推荐列表拿到岗位详情

- **WHEN** 核心触发 `jobDetailIsGetFromRecommendList` 并携带岗位详情
- **THEN** 插件 MUST 向守护进程 `POST /api/records/job-info`（BossInfo + CompanyInfo + JobInfo + 三份 ChangeLog）再 `POST /api/records/job-hire-status`（以 `JobHireStatus.HIRING` upsert 招聘状态记录）

#### Scenario: 用户信息响应缓存供后续事件使用

- **WHEN** `userInfoResponse` hook 触发
- **THEN** 插件 MUST 向守护进程 `POST /api/records/user-info` upsert `UserInfo` 并把用户信息缓存到内存，以便 `newChatStartup` / `jobMarkedAsNotSuit` 的 HTTP 请求请求体中携带 `encryptUserId`

#### Scenario: 插件不持有实体类引用

- **WHEN** 静态扫描插件的传递依赖
- **THEN** MUST NOT 出现 `typeorm`、`better-sqlite3`、`reflect-metadata`、`BossInfo`、`ChatStartupLog` 等实体类 import

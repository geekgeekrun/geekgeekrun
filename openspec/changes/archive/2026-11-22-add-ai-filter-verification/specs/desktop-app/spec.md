## ADDED Requirements

### Requirement: 打包版中的筛选预览与模拟入口

「测试筛选条件」与「用当前配置模拟运行」SHALL 在正式安装包中可见、可用，MUST NOT 因处于打包环境而隐藏或降级。

应用 SHALL 随包分发 mock 预览页的构建产物与一个本地 HTTP 服务，由该服务提供静态页面、`/wapi` 假后端、筛选预览与 AI 验证端点。开发环境使用的 Vite dev server 与正式包的本地服务 MUST 共用同一套请求处理逻辑与职位数据构建逻辑；同一组请求在两种环境下 SHALL 返回等价结果（时间戳、随机端口等易变字段除外）。

本地服务 MUST 只绑定回环地址，并在应用退出时停止。开发环境与正式包 SHALL 按同一顺序取职位数据：`MOCK_JOBS_SOURCE=json` 或 `MOCK_JOBS_JSON_PATH` 强制使用随包/指定 JSON；否则依次尝试守护进程只读快照、本机 `sqlite3` CLI 读取运行时库、随包 `data/jobs.json`。开发态首个数据请求 SHALL 等待一次守护进程快照；正式本地服务 SHALL 在开始监听前先取一次快照，并在运行期间定期刷新。

#### Scenario: 正式包显示两个入口

- **WHEN** 用户运行正式安装包并打开职位筛选配置页
- **THEN** 「测试筛选条件」与「用当前配置模拟运行」SHALL 可见且可点击
- **AND** MUST NOT 依赖 `packages/mock-boss-site` 源码目录存在

#### Scenario: 正式包打开预览

- **WHEN** 用户点击「测试筛选条件」
- **THEN** 应用 SHALL 启动随包分发的本地预览服务并打开预览窗口
- **AND** 预览窗口的尺寸、标题、配置热更新行为 SHALL 与开发环境一致

#### Scenario: 开发与正式响应一致

- **WHEN** 同一组职位、配置与 Prompt 分别请求开发环境的 dev server 与正式包的本地服务
- **THEN** 职位列表、职位详情、`/mock/filter-preview` 与 `/mock/state` 的结果 SHALL 等价
- **AND** AI 验证任务在注入相同模型响应时 SHALL 产生相同的判定结果

#### Scenario: 开发与正式使用同一取数顺序

- **WHEN** 同一环境下同时存在守护进程快照、SQLite CLI 与随包职位数据
- **THEN** 开发环境的 Vite dev server 与正式包的本地服务 SHALL 选择同一数据源
- **AND** 两者返回的职位列表与详情 SHALL 等价

#### Scenario: 无 SQLite CLI 时仍优先用守护进程快照

- **WHEN** 运行环境没有 `sqlite3` CLI
- **THEN** 服务 MUST NOT 直接回退到随包的 62 条初始数据
- **AND** SHALL 优先使用守护进程只读快照

#### Scenario: 守护进程不可达时逐级回退

- **WHEN** 本地预览服务无法从守护进程取得职位快照
- **THEN** 服务 SHALL 先尝试用 `sqlite3` CLI 读取运行时职位库
- **AND** 仍失败时 SHALL 使用随包分发的职位数据继续提供页面
- **AND** MUST NOT 因取数失败而拒绝打开预览

#### Scenario: 应用退出停止本地服务

- **WHEN** 应用退出或崩溃
- **THEN** 本地预览服务与其子进程 SHALL 被停止
- **AND** MUST NOT 遗留监听端口

#### Scenario: 只监听回环地址

- **WHEN** 本地预览服务启动
- **THEN** 它 MUST 只绑定 `127.0.0.1`
- **AND** MUST NOT 接受来自其它主机的连接

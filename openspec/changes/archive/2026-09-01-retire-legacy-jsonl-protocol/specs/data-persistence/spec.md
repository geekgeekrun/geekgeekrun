## MODIFIED Requirements

### Requirement: TypeORM DataSource 初始化

`@geekgeekrun/sqlite-plugin` SHALL 通过导出的 `initDb(dbFilePath)` 自由函数创建并初始化一个 TypeORM `DataSource`，返回 `initialize()` 的 Promise。该 DataSource MUST 使用 `type: "better-sqlite3"` 驱动，将数据落入调用方传入的单个数据库文件，并注册全部实体与迁移。该 DataSource MUST 设置 `synchronize: false`（全部 DDL 交由迁移完成）与 `migrationsRun: true`（初始化时按序自动执行未运行的迁移）。本包 MUST 先经 `tsc` 编译到 `dist/`，`main` 指向 `dist/index.js`；`index.ts` 首行 MUST `import "reflect-metadata"`，且 `tsconfig.json` MUST 开启 `experimentalDecorators` 与 `emitDecoratorMetadata`。

自本变更起，**守护进程 SHALL 是该数据库文件的唯一打开方**。任务进程 MUST NOT 直接打开数据库——它们经插件 hook 被动产生的落库动作 SHALL 转为调用守护进程的端点完成。数据面迁移时记下的「一个写入方 + 若干任务写入方 + WAL」中间态在此终结。

落库失败时的处置 SHALL 有明确定义：它 MUST NOT 静默丢弃，也 MUST NOT 无限阻塞任务主流程。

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

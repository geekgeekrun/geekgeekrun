## MODIFIED Requirements

### Requirement: TypeORM DataSource 初始化

`@geekgeekrun/sqlite-plugin` 是本项目唯一的 TypeScript 包，SHALL 通过导出的 `initDb(dbFilePath)` 自由函数创建并初始化一个 TypeORM `DataSource`，返回 `initialize()` 的 Promise。该 DataSource MUST 使用 `type: "better-sqlite3"` 驱动，将数据落入调用方传入的单个数据库文件（如 `<storageFilePath>/public.db`），并注册 19 项实体（14 张表实体 + 5 个 `V*` 视图实体）与 6 项迁移。该 DataSource MUST 设置 `synchronize: false`（关闭实体到表的自动同步，全部 DDL 交由迁移完成）与 `migrationsRun: true`（初始化时按序自动执行未运行的迁移）。本包 MUST 先经 `tsc` 编译到 `dist/`，`main` 指向 `dist/index.js`，其它包一律引用编译产物；`index.ts` 首行 MUST `import "reflect-metadata"`，且 `tsconfig.json` MUST 开启 `experimentalDecorators` 与 `emitDecoratorMetadata`，以支持 TypeORM 装饰器从字段类型反射列类型。

自本变更起，该数据库文件 SHALL 开启 WAL 日志模式，以支持「一个写入方与多个读取方并发」而不相互阻塞。

访问方的收敛 SHALL 分两步完成，本变更完成第一步：**界面侧的全部读取与其唯一的写入收归守护进程**，工作线程通道移除。**尚未迁移的任务进程仍直接打开该文件写入**——它们经插件的 hook 被动落库，改造会牵动 hook 契约与命令行链路。因此本变更后的状态是一个**有明确终点的中间态**：守护进程 + 若干任务写入方 + WAL。该中间态 MUST 在后续变更中收敛为「守护进程独占访问」，MUST NOT 无限期停留。

#### Scenario: 首次打开数据库文件时建表并迁移

- **WHEN** 调用方以某个数据库文件路径调用 `initDb(dbFilePath)`，且该文件为全新空库
- **THEN** DataSource 初始化后 MUST 因 `migrationsRun: true` 依次执行全部未运行的迁移，从而创建全部基础表与视图，而实体类本身不会因 `synchronize: false` 触发建表

#### Scenario: 同一文件被多个 DataSource 并发打开

- **WHEN** 守护进程与尚未迁移的任务进程各自对同一个 `public.db` 独立调用 `initDb`（或经插件内部再 `initDb`）
- **THEN** 该文件 SHALL 在 WAL 模式下被多方同时打开，读取方 SHALL 不被写入方阻塞；其数据一致性 SHALL 依赖 SQLite 的锁机制，而非单一连接

#### Scenario: 界面侧不再直接打开数据库

- **WHEN** 界面展示任意数据页
- **THEN** 该请求 SHALL 由守护进程的 DataSource 服务，界面所在进程 MUST NOT 自行打开数据库文件

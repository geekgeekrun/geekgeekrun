# unit-testing Specification

## Purpose
以 Vitest 覆盖除「BOSS 依赖主脚本」与「Electron 窗口/引导装配」之外的全部源码，并用覆盖率门槛把这条线钉住。它同时约束测试的隔离边界：不出网、不碰真实站点、不读写用户真实运行时目录。

## Requirements

### Requirement: Vitest 单元测试框架与 monorepo workspace

项目 SHALL 使用 **Vitest** 作为唯一单元测试框架，并在仓库根建立 Vitest workspace，按运行环境划分 project：`node` 环境用于非 UI 包及 UI 的 main/preload/common 纯逻辑；`happy-dom`（或等价 DOM 环境）用于 renderer 的 Vue 组件与 Pinia store。根 `package.json` MUST 提供 `test:unit` 与 `test:coverage` 脚本，覆盖率 provider 使用 `v8`。测试运行 MUST 不依赖网络、不访问真实 BOSS 直聘、不读写用户真实 `~/.geekgeekrun` 目录。

#### Scenario: 运行单元测试套件

- **WHEN** 执行 `pnpm test:unit`
- **THEN** Vitest 按 workspace 配置在对应环境下运行全部 `*.test.ts` / `*.spec.ts`
- **AND** 全程无网络请求、无真实浏览器、无对用户主目录的写入

#### Scenario: Vue 与 Node 代码在各自环境运行

- **WHEN** 被测文件为 renderer Vue 组件 / store
- **THEN** 该用例在 `happy-dom` 环境、经 `@vue/test-utils` 挂载运行
- **AND** 非 UI 包与 main/preload 纯逻辑在 `node` 环境运行

### Requirement: 被测范围与排除规则

单元测试 SHALL 覆盖所有非排除的 JS/TS/Vue 源文件。以下**完全依赖 BOSS 直聘、无法脱离真实站点**的主脚本 MUST 排除在测试与覆盖率统计之外：`packages/geek-auto-start-chat-with-boss/index.mjs`、`packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/**`、`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/**`。其余不可脱离 Electron/浏览器运行时且无纯逻辑可抽取的引导/入口文件（如 Electron 主入口、纯 Electron API 装配的窗口引导）MAY 计入 coverage 排除，但每个排除项 MUST 在配置中可见并有据可依。空包（`boss-auto-browse-and-chat`、`run-core-of-boss-auto-browse`，仅含 `node_modules`）不在范围内。

#### Scenario: BOSS 主脚本被排除

- **WHEN** 统计覆盖率
- **THEN** 三个 BOSS 依赖主脚本路径不计入分母、也不要求为其编写单测

#### Scenario: 非排除文件纳入覆盖

- **WHEN** 新增或修改一个非排除的源文件
- **THEN** 该文件纳入覆盖率统计，需有对应单测覆盖其可测逻辑

### Requirement: 全局覆盖率门槛

单元测试 SHALL 配置全局行覆盖率门槛 **≥80%**（对排除清单之外的范围）。`pnpm test:coverage` MUST 在低于门槛时以非零退出码失败，使其可用于 CI/提交 gate。

#### Scenario: 覆盖率达标通过

- **WHEN** 排除清单之外的整体行覆盖率 ≥80%
- **THEN** `pnpm test:coverage` 退出码为 0

#### Scenario: 覆盖率不足失败

- **WHEN** 整体行覆盖率 <80%
- **THEN** `pnpm test:coverage` 以非零退出码失败并报告未达标文件

### Requirement: 外部依赖的 mock 与隔离约定

针对副作用型依赖，单元测试 SHALL 采用隔离手段而非真实资源：文件系统与运行时目录用临时目录或 `vi.mock` 替身；网络（LLM 请求 `openai`、钉钉 webhook、GitHub Releases 轮询）MUST 被 mock，不发真实请求；数据库（`sqlite-plugin`）用内存或临时文件 SQLite 实例、测试后清理；Electron API 在 main/preload 单测中以替身注入。

#### Scenario: 网络调用被拦截

- **WHEN** 被测逻辑触发 LLM / 钉钉 / 更新检查等网络调用
- **THEN** 相应客户端被 mock，断言基于替身返回，无真实出网

#### Scenario: 数据库测试使用隔离实例

- **WHEN** 测试 `sqlite-plugin` 的持久化/变更日志逻辑
- **THEN** 使用内存或临时文件 SQLite 数据源，用例间互不污染，结束后清理

### Requirement: 原生模块 ABI 前置步骤的幂等与离线可用

单元测试依赖的原生模块（非 N-API，Electron 与 Node 需要各自 ABI 的二进制）在运行测试前 SHALL 被切换到 Node ABI。该前置步骤 MUST 先**探测当前状态**再决定是否动手：当该模块在当前 Node 运行时下已可正常加载时，SHALL 直接跳过，MUST NOT 发起任何网络请求。

这条与本 capability 既有的「测试运行 MUST 不依赖网络」互为表里：无条件重新下载会让离线环境下的测试必然失败，即使二进制本来就是对的。

该步骤 MUST NOT 依赖工具的可执行文件在 `PATH` 或某个 `node_modules/.bin` 下的解析结果——那类解析可能命中陈旧或损坏的副本，产生与真实原因无关的报错。它 SHALL 以明确的方式定位所需工具的真实入口。

当确需重建而重建失败时，系统 MUST 给出**可执行的**错误信息：至少说明当前 ABI 与期望 ABI 的差异，以及可行的补救方向；MUST NOT 只抛出底层模块解析栈。

#### Scenario: ABI 已正确时不触网

- **WHEN** 原生模块在当前 Node 运行时下已可加载，此时执行单元测试
- **THEN** 前置步骤 SHALL 跳过重建并立即返回
- **AND** 全程 MUST NOT 发起网络请求，离线环境下同样可跑通

#### Scenario: ABI 不匹配时才重建

- **WHEN** 原生模块因 ABI 不匹配而无法在当前 Node 下加载
- **THEN** 前置步骤 SHALL 执行重建

#### Scenario: 重建失败时的错误信息可据以行动

- **WHEN** 重建过程失败（如网络不可用）
- **THEN** 系统 SHALL 报出当前 ABI 与期望 ABI 及补救方向，MUST NOT 仅抛出底层模块解析栈

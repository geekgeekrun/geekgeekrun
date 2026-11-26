# shared-protocol Specification

## Purpose
为所有进程（CLI 守护与主脚本、UI 主进程与渲染层、worker、以及后续的 daemon 服务与 MCP 客户端）提供唯一一份跨进程协议定义：退出原因注册表、事件名常量与消息 DTO 类型。它取代此前散落在两个包里各自维护的退出码枚举与手写的重启白名单，使「某个退出意味着什么、该不该重启」只有一处答案。

## Requirements

### Requirement: 协议包的形态与可消费性

系统 SHALL 提供一个共享协议包 `@geekgeekrun/protocol`，作为跨进程协议定义的唯一事实来源。该包 MUST 以纯 ESM 形式发布源码且 **MUST NOT 依赖任何构建步骤**——运行时入口为 `.mjs`，类型经手写 `.d.ts` 提供。该包 MUST 可被以下四类消费方**直接引用而无需预编译**：CLI 侧的 `.mjs` 脚本、Electron 主进程 TypeScript、经打包器构建的渲染层、以及后续新增的服务端进程。

该包 MUST NOT 依赖 Electron、数据库、浏览器自动化引擎或任何原生模块——它承载的是定义而非行为，任何进程在任何运行时下都应当能加载它。

#### Scenario: CLI 的 .mjs 直接引用

- **WHEN** 纯 Node 运行时下的 `.mjs` 脚本引用该包
- **THEN** 引用 SHALL 无需任何编译或构建产物即可成功解析

#### Scenario: 包内无原生与环境依赖

- **WHEN** 在不存在 Electron、未编译 `better-sqlite3` 的环境中加载该包
- **THEN** 加载 SHALL 成功，且不触发任何原生模块解析

### Requirement: 退出原因注册表

协议包 SHALL 提供一份退出原因注册表，以**字符串 code** 为主键（如 `LOGIN_STATUS_INVALID`），每条 MUST 携带 `restartable`（该原因下是否应当重启）以及面向用户的说明文本。

注册表 MUST 覆盖当前两份枚举的并集。

注册表 SHALL 同时包含由守护进程合成的 `RESTART_LIMIT_EXCEEDED`，与由任务上报的 `DAILY_QUOTA_EXHAUSTED`；两者的 `restartable` MUST 为否——前者是「系统判定不该再自动重启」，后者是「当天再做也不会成功，需等额度重置」。

#### Scenario: 覆盖两份枚举的并集

- **WHEN** 比较注册表的 code 集合与迁移前 CLI 侧、UI 侧枚举的名称集合
- **THEN** 注册表 SHALL 恰好等于两者的并集（含仅存在于 UI 侧的 `LLM_UNAVAILABLE`）

#### Scenario: 额度用尽不可重启

- **WHEN** 以 `DAILY_QUOTA_EXHAUSTED` 询问是否应当重启
- **THEN** 判定结果 SHALL 为否
- **AND** 该原因 SHALL 带一条面向用户的说明，指出今日额度已用尽、需要次日再试

#### Scenario: 熔断原因不可重启

- **WHEN** 以 `RESTART_LIMIT_EXCEEDED` 询问是否应当重启
- **THEN** 判定结果 SHALL 为否
- **AND** 该原因 SHALL 带一条面向用户的说明，指出任务因反复崩溃已被停止自动重启

### Requirement: 「是否有意退出」与「是否应当重启」是两个独立判定

协议包 SHALL 把两个此前被混作一谈的问题分开表达，并各提供一个判定入口：

- **是否有意退出**：给定一个退出原因 code，判断它是否为注册表中已登记的、程序有意产生的退出。守护方据此决定「透传而非视为崩溃」。
- **是否应当重启**：给定一个退出原因 code，判断该原因下是否应当重启。

「是否应当重启」的判定 MUST 遵循**未登记即可重启**的默认规则：注册表中查不到的 code SHALL 一律判定为可重启。这保证新增的失败原因在未及登记时倾向于恢复运行，而不是静默地终止任务。

#### Scenario: 未登记的 code 默认可重启

- **WHEN** 以一个注册表中不存在的 code 询问是否应当重启
- **THEN** 判定结果 SHALL 为「可重启」

#### Scenario: 未登记的 code 不算有意退出

- **WHEN** 以一个不在注册表中的退出原因 code 询问是否为有意退出
- **THEN** 判定结果 SHALL 为否（调用方据此按未捕获的内部错误处理）

#### Scenario: 两个判定互不推导

- **WHEN** 某原因既是有意退出、又被标注为可重启（如 `COOKIE_INVALID`）
- **THEN** 两个判定 SHALL 各自独立返回其结果，MUST NOT 由其中一个推导另一个

### Requirement: 不可重启原因集合由注册表派生

守护进程判定重启时使用的「不可重启原因集合」SHALL 由注册表按 `restartable === false` 过滤得出，MUST NOT 由调用方手写列举。

#### Scenario: 新增终态原因自动纳入

- **WHEN** 注册表中新增一条 `restartable === false` 的原因
- **THEN** 守护进程的重启判定 SHALL 自动将该原因视为不可重启，无需修改任何调用方

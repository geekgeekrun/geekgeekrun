## ADDED Requirements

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

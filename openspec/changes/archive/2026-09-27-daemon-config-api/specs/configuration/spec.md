## MODIFIED Requirements

### Requirement: 配置与存储文件读写工具与自愈行为

`runtime-file-utils.mjs` SHALL 作为所有配置/存储访问的唯一入口，导出 `writeConfigFile` / `readConfigFile` / `readStorageFile` / `writeStorageFile` / `getPublicDbFilePath` 等函数。`writeConfigFile` MUST 仅在传入 `{ isSync: true }` 时同步写入，否则返回异步 Promise；`writeStorageFile` MUST 恒为异步；`readConfigFile` 与 `readStorageFile` MUST 为同步读取。`readStorageFile` / `writeStorageFile` SHALL 支持 `isJson` 开关（默认 `true`），为假时以纯文本读写。读取函数 MUST 具备自愈行为：读取前文件不存在则先调用对应 `ensure*` 补齐；`JSON.parse` 失败（文件损坏）时删除损坏文件并从模板重建后返回模板解析结果；若该文件未登记模板则返回 `null`。`getPublicDbFilePath()` SHALL 返回 `storage/public.db` 的绝对路径。

自本变更起，**界面进程对配置的读写 SHALL 优先经守护进程的配置端点**（见 `daemon-service`），而不再直接落盘。理由是守护进程此前观察不到配置变更：界面写了一半就崩、或两个进程同时写，任务进程就会读到不一致的状态。经端点之后写入是原子的，且变更会被广播。

该优先级 SHALL 是**可退化的**：守护进程不可达或以错误响应时，界面 SHALL 回落为经 `runtime-file-utils.mjs` 直接读写，并留下日志。界面的可用性不该绑死在守护进程上——宁可退化为「守护进程这次没看到」，也不要让保存按钮失效。退化 MUST NOT 是静默的。

#### Scenario: 损坏配置文件被静默重置

- **WHEN** `boss.json` 内容被写坏导致 `JSON.parse` 抛异常，且 `boss.json` 登记了模板
- **THEN** 系统删除损坏文件、从模板重建，并返回模板解析后的默认对象，而非让程序崩溃

#### Scenario: 读取未登记模板的文件返回 null

- **WHEN** 调用 `readConfigFile('resumes.json')` 而该文件缺失、且未登记于 `defaultConfigFileContentMap`
- **THEN** 系统无模板可兜底，返回 `null`

#### Scenario: 纯文本方式读写催单模板

- **WHEN** 以 `{ isJson: false }` 读写 `auto-reminder-*-template.md`
- **THEN** 系统按纯文本 `toString()` 读取、按原始字符串写入，不做 JSON 序列化

#### Scenario: 界面保存配置时经守护进程

- **WHEN** 用户在界面保存 `llm.json`、`resumes.json`、共用职位条件或 `boss.json` 等配置，且守护进程可达
- **THEN** 写入 SHALL 经守护进程的配置端点完成，守护进程 SHALL 广播配置已变更事件

#### Scenario: 守护进程不可达时退化为直接落盘

- **WHEN** 界面保存配置时守护进程不可达、或端点以错误响应
- **THEN** 系统 SHALL 回落为 `runtime-file-utils.mjs` 直接落盘使保存仍然成功，并 SHALL 记录一条说明退化原因的日志

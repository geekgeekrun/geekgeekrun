# configuration Specification

## Purpose
TBD - created by archiving change baseline-project-state. Update Purpose after archive.

## Requirements

### Requirement: 运行时目录布局与首次初始化

系统 SHALL 将全部运行时状态（用户配置、登录凭据、缓存、数据库）落在**运行时根目录**下，而非仓库或安装目录；仓库内只保存 `default-config-file/` 与 `default-storage-file/` 两套模板。运行时根目录 SHALL 由单一入口 `@geekgeekrun/utils/runtime-dir.mjs` 的 `getRuntimeFolderPath()` 统一解析：当环境变量 `GEEKGEEKRUN_HOME` 被设置且去除首尾空白后非空时，SHALL 采用它（展开前导 `~/` 后 `path.resolve` 为绝对路径）；否则 SHALL 回退为 `os.homedir()` 下的 `.geekgeekrun`。所有消费方 MUST 经该单一入口取得根目录，MUST NOT 各自硬编码 `os.homedir()/.geekgeekrun`。其下 `config/`（`configFolderPath`）与 `storage/`（`storageFilePath`）在根目录确定后派生。`ensureRuntimeFolderPathExist()` MUST 仅创建 `config` 与 `storage` 两个子目录；`cache/` 目录不由核心初始化创建，而是 UI 层在下载 Google Chrome for Testing 时独立使用。首次运行时 `ensureConfigFileExist()` 与 `ensureStorageFileExist()` SHALL 遍历登记文件列表，对任何缺失的文件写入其模板内容，且对已存在文件不作改动（幂等「缺则补、存则不动」），因此不会覆盖用户已有配置。默认情形（未设 `GEEKGEEKRUN_HOME`）的目录布局与行为 SHALL 与引入本能力前逐字节一致。

#### Scenario: 首次运行填充模板到用户目录

- **WHEN** 进程首次启动、未设置 `GEEKGEEKRUN_HOME`，且 `~/.geekgeekrun/config/boss.json` 尚不存在
- **THEN** 系统创建 `~/.geekgeekrun/{config,storage}` 目录，并把 `boss.json`、`dingtalk.json`、`target-company-list.json`、`llm.json`、`common-job-condition-config.json` 的模板内容写入 `config/`

#### Scenario: 环境变量指定运行时根目录

- **WHEN** 启动前设置 `GEEKGEEKRUN_HOME=/some/custom/dir`
- **THEN** 系统把 `config/`、`storage/`、`cache/`、`log/`、`chrome-extensions/`、`public.db` 全部落在 `/some/custom/dir` 下
- **AND** 用户真实 `~/.geekgeekrun` 不被读写

#### Scenario: 相对路径或 ~ 前缀被归一为绝对路径

- **WHEN** `GEEKGEEKRUN_HOME` 设为相对路径或以 `~/` 开头
- **THEN** 系统展开 `~/` 并解析为绝对路径后使用，避免不同工作目录下解析漂移

#### Scenario: 已存在的用户配置不被覆盖

- **WHEN** 运行时根目录中已存在一份被修改过的 `boss.json`，再次调用 `ensureConfigFileExist()`
- **THEN** 系统检测到该文件已存在，保留其现有内容，不写入模板

#### Scenario: 纯 CLI 路径不创建 cache 目录

- **WHEN** 仅以 CLI 方式运行、未经过 UI 的 Chromium 下载逻辑
- **THEN** 系统只创建 `config` 与 `storage`，运行时根目录下的 `cache` 不被创建

### Requirement: 运行时目录在进程树内的一致继承

主进程 SHALL 在进程**入口最早时机**（早于任何带模块加载期副作用、会计算运行时目录的模块被 import）调用 `normalizeRuntimeDirEnv()`，将解析出的**绝对**运行时根目录写回 `process.env.GEEKGEEKRUN_HOME`。系统 `spawn` 的所有子进程（守护进程、自动开聊/催单 worker、登录子进程）MUST 透传父进程环境变量，从而解析到与父进程**完全相同**的运行时根目录。同一进程树内 MUST NOT 出现两个不同的运行时根目录。

#### Scenario: 子进程继承父进程的运行时目录

- **WHEN** 父进程以自定义 `GEEKGEEKRUN_HOME` 启动，随后拉起守护/worker/登录子进程
- **THEN** 各子进程读写的 `config/`、`storage/`、`public.db` 均位于父进程相同的运行时根目录
- **AND** 例如登录子进程写回的 `boss-cookies.json` 出现在该自定义目录，而非各自的 `~/.geekgeekrun`

#### Scenario: 未显式设置时也保持进程树一致

- **WHEN** 未设置 `GEEKGEEKRUN_HOME`，父进程在入口归一化后再拉起子进程
- **THEN** 归一化已把默认绝对路径写入环境变量，子进程即便自身 `os.homedir()` 不同也解析到同一目录

#### Scenario: 归一化先于副作用模块加载

- **WHEN** 入口文件同时 import 了会在加载期建目录/迁移的模块（如 `runtime-file-utils.mjs`、登录扩展 `utils.mjs`）
- **THEN** `normalizeRuntimeDirEnv()` 在这些模块的加载期副作用执行之前完成，副作用作用于最终的运行时根目录

### Requirement: 共用配置缺失时的一次性升级迁移

当 `common-job-condition-config.json` 不存在但旧 `boss.json` 已存在（老用户升级到「共用配置」版本）时，`runtime-file-utils.mjs` 模块 SHALL 在被 import 加载期执行一次性迁移：从旧 `boss.json` 搬运同名字段进共用配置模板、把旧版单一正则 `expectJobRegExpStr` 回退拆分到三分字段、把旧 `target-company-list.json` 并入 `expectCompanies`，随后同步写出 `common-job-condition-config.json` 并为旧 `boss.json` 补 `fieldsForUseCommonConfig={}` 回写。全新安装（无旧 `boss.json`）MUST NOT 触发此迁移路径。

#### Scenario: 老用户升级触发迁移

- **WHEN** 模块加载时检测到 `common-job-condition-config.json` 缺失而 `boss.json` 已存在
- **THEN** 系统一次性搬运字段、并入公司名单、同步生成共用配置文件并回写旧 `boss.json` 的 `fieldsForUseCommonConfig`

#### Scenario: 全新安装不迁移

- **WHEN** 全新安装、`boss.json` 与 `common-job-condition-config.json` 均由模板首次初始化
- **THEN** 不执行升级迁移，直接使用模板默认内容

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

### Requirement: boss.json 自动开聊主配置字段

`boss.json` SHALL 作为自动开聊核心的主配置，覆盖推荐流筛选组合（`combineRecommendJobFilterType`、`anyCombineRecommendJobFilter`、`staticCombineRecommendJobFilterConditions`）、职位匹配正则（`expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr`，及旧版单一 `expectJobRegExpStr` 回退）、城市/薪资/工作年限过滤与不匹配策略、活跃度判定（`jobNotActiveStrategy`、`markAsNotActiveSelectedTimeRange`）、职位来源（`jobSourceList`）、节流（`isSageTimeEnabled` / `sageTimeOpTimes` / `sageTimePauseMinute`）、屏蔽公司名（`blockCompanyNameRegExpStr`）、AI 职位筛选方式（`jobFilterMatchType`：`regex` / `ai`）与 Prompt（`jobFilterLlmPrompt`，仅 `ai` 且非空时启用）、无回复催单（`autoReminder` 子对象）以及共用配置路由开关（`fieldsForUseCommonConfig`）。枚举型字段的数值含义 SHALL 引用 `sqlite-plugin/src/enums.ts` 的取值。系统 MUST 允许 `index.mjs` 以 `?? 默认值` 形式读取模板中未声明的键（如 `expectSalaryLow/High`、`expectWorkExpList` 等），这些键仅在 UI 写入后落盘，在此之前由代码默认值兜底，因此模板不是「全部可用配置」的完整清单。

#### Scenario: 旧版单一正则回退填充三分字段

- **WHEN** `boss.json` 仅填写了 `expectJobRegExpStr`，`expectJobName/Type/DescRegExpStr` 三者均为空，且 `fieldsForUseCommonConfig.jobDetail` 未开启（职位详情走 boss.json 私有来源）
- **THEN** 系统用旧版单一正则回退填充职位名、类别、描述三个分字段

#### Scenario: 模板未声明的键由默认值兜底

- **WHEN** 自动开聊核心读取 `expectSalaryLow` 等模板中不存在的键
- **THEN** 系统以代码内的默认值兜底，不因键缺失而报错

#### Scenario: 节流暂停时长为零时关闭节流

- **WHEN** `sageTimePauseMinute` 被设为 `0`
- **THEN** 系统关闭「贤者时间」节流

### Requirement: 共用职位条件与 fieldsForUseCommonConfig 路由

系统 SHALL 提供跨流程共享的 `common-job-condition-config.json`，供自动开聊与自动催单两条流程共用，其字段包括期望城市、职位名/类别/描述正则、期望公司名单、屏蔽公司名、职位详情匹配逻辑与薪资上下限及计算方式。`boss.json.fieldsForUseCommonConfig` MUST 作为布尔开关映射：对城市、公司、薪资、职位详情等字段组，若对应开关为真则从 `common-job-condition-config.json` 读取（共享），否则从 `boss.json` 读取（本流程私有）。对于 `expectCompanies` 字段组，当开关为假时来源 MUST 为独立文件 `target-company-list.json` 而非 `boss.json` 字段。催单流程 SHALL 额外对屏蔽公司名（`fieldsForUseCommonConfig.blockCompanyNameRegExpStr`）应用同样的路由判断。

#### Scenario: 开关为真时字段从共用配置读取

- **WHEN** `fieldsForUseCommonConfig.salary` 为真
- **THEN** 系统从 `common-job-condition-config.json` 读取 `expectSalaryLow/High/CalculateWay`，而非 `boss.json`

#### Scenario: 公司名单开关为假时来源为独立文件

- **WHEN** `fieldsForUseCommonConfig.expectCompanies` 为假
- **THEN** 系统从 `target-company-list.json` 读取期望公司名单，而非 `boss.json` 中的字段

### Requirement: llm.json、dingtalk.json 与公司名单文件

`llm.json` SHALL 为一个数组，每个元素描述一个 OpenAI 兼容供应商，字段含 `providerCompleteApiUrl`、`providerApiSecret`、`model`、`enabled`、`serveWeight`、`_extra`；催单流程 MUST 过滤掉 `enabled` 为假的项，并按 `serveWeight`（限制在 `[1,100]`、向下取整）做加权随机挑选，且当列表仅一项时强制 `enabled=true` 并使用单项默认权重。`dingtalk.json` SHALL 仅含 `groupRobotAccessToken` 一个字段，作为钉钉群机器人凭据供 CLI 与 UI 使用。`target-company-list.json` SHALL 为登记于首启种子列表的字符串数组（模板为空数组 `[]`），是被读取的真实运行时文件；`sample-company-list.json` MUST 不在首启种子列表中、不经 `runtime-file-utils.mjs` 装载，而是由渲染进程以 ESM `import` 引入的只读示例预设，供用户一键填入表单。

#### Scenario: 按权重加权随机挑选 LLM 供应商

- **WHEN** `llm.json` 含多个 `enabled` 为真的供应商且各自 `serveWeight` 不同
- **THEN** 系统按权重重复放入候选池后随机抽取，权重越高被选中概率越大

#### Scenario: target 与 sample 名单职责区分

- **WHEN** 系统需要读取运行时的期望公司名单
- **THEN** 系统读取会被首启种子的 `target-company-list.json`，而非仅供前端预设填充的 `sample-company-list.json`

### Requirement: 存储文件与按需生成模板

`storage/` 目录 SHALL 存放运行期产生/维护的状态。登记于首启种子的存储文件 MUST 包括 `boss-cookies.json`（模板 `[]`，BOSS直聘登录 cookie 数组）、`boss-local-storage.json`（模板 `{}`，localStorage 快照）与 `job-not-suit-reason-code-to-text-cache.json`（模板预置 7 条原因码→文案映射）。登录成功后系统 SHALL 写回 cookie 与 localStorage，启动时读回；cookie 失效时 MUST 被清空为 `[]`。此外系统 SHALL 支持不登记、按需生成的存储文件：SQLite 数据库 `public.db`（路径由 `getPublicDbFilePath()` 给出，供 `SqlitePlugin` 初始化）与催单提示模板 `.md`（以纯文本读写，读不到时用内置默认内容补齐）。

#### Scenario: 登录后写回并在启动时读回会话

- **WHEN** 用户完成登录
- **THEN** 系统把 cookie 写入 `boss-cookies.json`、localStorage 写入 `boss-local-storage.json`，并在下次启动时读回这两份文件恢复会话

#### Scenario: cookie 失效时清空

- **WHEN** 检测到登录 cookie 失效
- **THEN** 系统将 `boss-cookies.json` 清空为 `[]`

#### Scenario: 原因码缓存运行期补充回写

- **WHEN** 运行期遇到 `job-not-suit-reason-code-to-text-cache.json` 中尚无的新原因码
- **THEN** 系统读出现有映射、补充新码后写回该缓存文件

### Requirement: runtime.json 任务运行时配置

系统 SHALL 在运行时配置目录下支持一个任务运行时配置文件，字段包括**运行时种类**与**可执行文件路径**。该文件 SHALL 纳入既有的配置文件体系：缺失时按模板生成，内容非法时不阻断启动。

缺省语义 SHALL 是「使用本程序自带的运行时」——文件不存在、字段缺失、或种类无法识别时，系统的行为与该配置引入之前完全一致。该文件 MUST NOT 成为启动的必要条件。

路径字段 SHALL 允许为空（表示由种类推导默认路径）。配置的校验与失败回退语义见 `runner-runtime`。

#### Scenario: 文件缺失时按默认运行

- **WHEN** 运行时配置文件不存在
- **THEN** 系统 SHALL 按默认运行时启动任务，MUST NOT 因缺少该文件而失败

#### Scenario: 内容非法时自愈

- **WHEN** 该文件内容无法解析或字段取值非法
- **THEN** 系统 SHALL 回退到默认运行时并告知用户，MUST NOT 阻断应用启动

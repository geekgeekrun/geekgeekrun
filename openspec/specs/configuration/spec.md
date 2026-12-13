# configuration Specification

## Purpose
运行时状态的所有权与生命周期：运行时根目录的单一解析入口与进程树内继承，配置/存储
文件"缺则补、存则不动"的首次初始化与自愈式读写，`boss.json`、`llm.json`、
`dingtalk.json`、`runtime.json` 等文件的字段语义，以及历次配置结构调整（共享配置退役、
公司名单并入）留下的迁移规则。仓库里只保留模板，用户数据一律落在运行时目录。

## Requirements

### Requirement: 运行时目录布局与首次初始化

系统 SHALL 将全部运行时状态（用户配置、登录凭据、缓存、数据库）落在**运行时根目录**下，而非仓库或安装目录；仓库内只保存 `default-config-file/` 与 `default-storage-file/` 两套模板。运行时根目录 SHALL 由单一入口 `@geekgeekrun/utils/runtime-dir.mjs` 的 `getRuntimeFolderPath()` 统一解析：当环境变量 `GEEKGEEKRUN_HOME` 被设置且去除首尾空白后非空时，SHALL 采用它（展开前导 `~/` 后 `path.resolve` 为绝对路径）；否则 SHALL 回退为 `os.homedir()` 下的 `.geekgeekrun`。所有消费方 MUST 经该单一入口取得根目录，MUST NOT 各自硬编码 `os.homedir()/.geekgeekrun`。其下 `config/`（`configFolderPath`）与 `storage/`（`storageFilePath`）在根目录确定后派生。`ensureRuntimeFolderPathExist()` MUST 仅创建 `config` 与 `storage` 两个子目录；`cache/` 目录不由核心初始化创建，而是 UI 层在下载 Google Chrome for Testing 时独立使用。首次运行时 `ensureConfigFileExist()` 与 `ensureStorageFileExist()` SHALL 遍历登记文件列表，对任何缺失的文件写入其模板内容，且对已存在文件不作改动（幂等「缺则补、存则不动」），因此不会覆盖用户已有配置。默认情形（未设 `GEEKGEEKRUN_HOME`）的目录布局与行为 SHALL 与引入本能力前逐字节一致。

#### Scenario: 首次运行填充模板到用户目录

- **WHEN** 进程首次启动、未设置 `GEEKGEEKRUN_HOME`，且 `~/.geekgeekrun/config/boss.json` 尚不存在
- **THEN** 系统创建 `~/.geekgeekrun/{config,storage}` 目录，并把 `boss.json`、`dingtalk.json`、`llm.json` 的模板内容写入 `config/`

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

#### Scenario: 共享配置退役后不再生成旧文件

- **WHEN** 全新安装或旧版本升级后首次启动
- **THEN** 系统 MUST NOT 创建 `common-job-condition-config.json`；已存在的同名文件 SHALL 保留在磁盘上，但不再被任何流程读取

#### Scenario: 公司名单并入 boss.json 后不再补种独立文件

- **WHEN** 全新安装首次启动，或旧用户的 `target-company-list.json` 仍存在
- **THEN** 系统 MUST NOT 创建或改写 `target-company-list.json`
- **AND** 已存在的旧文件 SHALL 保留在磁盘上作为备份，但不再被任何流程读取或写入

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

- **WHEN** 用户在界面保存 `llm.json`、`resumes.json` 或 `boss.json` 等配置，且守护进程可达
- **THEN** 写入 SHALL 经守护进程的配置端点完成，守护进程 SHALL 广播配置已变更事件

#### Scenario: 守护进程不可达时退化为直接落盘

- **WHEN** 界面保存配置时守护进程不可达、或端点以错误响应
- **THEN** 系统 SHALL 回落为 `runtime-file-utils.mjs` 直接落盘使保存仍然成功，并 SHALL 记录一条说明退化原因的日志

### Requirement: boss.json 自动开聊主配置字段

`boss.json` SHALL 作为自动开聊核心的主配置，覆盖推荐流筛选组合（`combineRecommendJobFilterType`、`anyCombineRecommendJobFilter`、`staticCombineRecommendJobFilterConditions`）、职位匹配正则（`expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr`，及旧版单一 `expectJobRegExpStr` 回退）、城市/薪资/工作年限过滤与不匹配策略、期望投递公司（`expectCompanies`，字符串数组）、活跃度判定（`jobNotActiveStrategy`、`markAsNotActiveSelectedTimeRange`）、职位来源（`jobSourceList`）、节流（`isSageTimeEnabled` / `sageTimeOpTimes` / `sageTimePauseMinute`）、屏蔽公司名（`blockCompanyNameRegExpStr`）、AI 职位筛选方式（`jobFilterMatchType`：`regex` / `ai`）与 Prompt（`jobFilterLlmPrompt`，仅 `ai` 且非空时启用）、无回复催单（`autoReminder` 子对象）以及配置版本（`configVersion`，当前为 `1`）。枚举型字段的数值含义 SHALL 引用 `sqlite-plugin/src/enums.ts` 的取值。系统 MUST 允许 `index.mjs` 以 `?? 默认值` 形式读取模板中未声明的键（如 `expectSalaryLow/High`、`expectWorkExpList` 等），这些键仅在 UI 写入后落盘，在此之前由代码默认值兜底，因此模板不是「全部可用配置」的完整清单。

薪资配置 SHALL 新增计薪方式白名单 `expectSalaryTypeList`（`SalaryType` 整数数组，默认 `[1]`）以及四组元薪资范围：

- 类型 `2` 元/月：`expectSalaryMonthYuanLow` / `expectSalaryMonthYuanHigh`
- 类型 `3` 元/周：`expectSalaryWeekYuanLow` / `expectSalaryWeekYuanHigh`
- 类型 `4` 元/天：`expectSalaryDayYuanLow` / `expectSalaryDayYuanHigh`
- 类型 `5` 元/时：`expectSalaryHourYuanLow` / `expectSalaryHourYuanHigh`

类型 `1` 继续使用 `expectSalaryCalculateWay` / `expectSalaryLow` / `expectSalaryHigh`。`expectSalaryTypeList` 缺失或不是合法数组时 MUST 按 `[1]` 兜底；显式空数组 MUST 视为无效配置，运行前 MUST 提示并终止，MUST NOT 静默地一个职位都不投。四组元范围缺失时 MUST 视为该类型不设薪资限制。

「薪资筛选已启用」SHALL 定义为**至少一个期望薪资范围非空**；只勾选计薪方式但所有范围都为空时，不对薪资区间作额外限制。

本次变更 MUST NOT 递增 `configVersion`，也 MUST NOT 新增依赖版本号的迁移；旧配置只靠上述缺省规则兼容。

#### Scenario: 旧版单一正则回退填充三分字段

- **WHEN** `boss.json` 仅填写了 `expectJobRegExpStr`，`expectJobName/Type/DescRegExpStr` 三者均为空
- **THEN** 系统用旧版单一正则回退填充职位名、类别、描述三个分字段

#### Scenario: 模板未声明的键由默认值兜底

- **WHEN** 自动开聊核心读取 `expectSalaryLow` 等模板中不存在的键
- **THEN** 系统以代码内的默认值兜底，不因键缺失而报错

#### Scenario: 旧配置缺少计薪方式白名单

- **WHEN** `boss.json` 没有 `expectSalaryTypeList`
- **THEN** 系统 MUST 按 `[1]`（月薪 K）处理
- **AND** 类型 `2`-`5` 的职位 MUST 按未勾选类型处理

#### Scenario: 显式空白名单阻止运行

- **WHEN** `boss.json.expectSalaryTypeList` 为 `[]`
- **THEN** 系统 MUST 在运行前弹出「至少选择一种计薪方式」提示并终止
- **AND** MUST NOT 启动职位浏览，MUST NOT 产生任何开聊或标记

#### Scenario: 计薪方式配置随保存落盘

- **WHEN** 用户在配置页勾选类型 `1` 与 `4`，并为类型 `4` 填写 `1000-1200元/天`
- **THEN** 保存后的 `boss.json` MUST 包含 `expectSalaryTypeList: [1, 4]` 与 `expectSalaryDayYuanLow: 1000`、`expectSalaryDayYuanHigh: 1200`

#### Scenario: 不递增配置版本

- **WHEN** 用户保存包含新薪资字段的配置
- **THEN** `configVersion` MUST 保持 `1`，MUST NOT 因本次字段新增而变化

#### Scenario: 节流暂停时长为零时关闭节流

- **WHEN** `sageTimePauseMinute` 被设为 `0`
- **THEN** 系统关闭「贤者时间」节流

#### Scenario: 期望投递公司从 boss.json 读取

- **WHEN** 自动开聊 worker 启动并读取筛选配置
- **THEN** 期望公司名单 MUST 来自 `boss.json.expectCompanies`
- **AND** MUST NOT 读取 `target-company-list.json`

### Requirement: llm.json、dingtalk.json 与公司名单文件

`llm.json` SHALL 为一个数组，每个元素描述一个 OpenAI 兼容供应商，字段含 `providerCompleteApiUrl`、`providerApiSecret`、`model`、`enabled`、`serveWeight`、`_extra`；催单流程 MUST 过滤掉 `enabled` 为假的项，并按 `serveWeight`（限制在 `[1,100]`、向下取整）做加权随机挑选，且当列表仅一项时强制 `enabled=true` 并使用单项默认权重。`dingtalk.json` SHALL 仅含 `groupRobotAccessToken` 一个字段，作为钉钉群机器人凭据供 CLI 与 UI 使用。期望投递公司 SHALL 作为 `boss.json.expectCompanies` 字符串数组存储，是唯一活动的运行时来源；旧 `target-company-list.json` MUST NOT 登记于首启种子列表、MUST NOT 被程序写入或读取（迁移时除外），仅作为备份保留。`sample-company-list.json` MUST 不在首启种子列表中、不经 `runtime-file-utils.mjs` 装载，而是由渲染进程以 ESM `import` 引入的只读示例预设，供用户一键填入表单。

#### Scenario: 按权重加权随机挑选 LLM 供应商

- **WHEN** `llm.json` 含多个 `enabled` 为真的供应商且各自 `serveWeight` 不同
- **THEN** 系统按权重重复放入候选池后随机抽取，权重越高被选中概率越大

#### Scenario: target 与 sample 名单职责区分

- **WHEN** 系统需要读取运行时的期望公司名单
- **THEN** 系统读取 `boss.json.expectCompanies`，而非仅供前端预设填充的 `sample-company-list.json`
- **AND** 旧 `target-company-list.json` 不再作为运行时来源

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

### Requirement: 共享配置退役时的一次性合并迁移

当 `boss.json` 存在 `fieldsForUseCommonConfig` 且其中至少一个字段组为真时，系统 SHALL 通过两条显式路径完成一次性合并迁移；`runtime-file-utils.mjs` 在 import 加载期 MUST NOT 自动迁移：

- **UI 路径**：`fetch-config-file-content` 返回配置前，SHALL 按开关把共享值解析进返回的 `boss.json`（只读回填，MUST NOT 写盘）；主配置页保存时 SHALL 携带“完成迁移”标记，主进程保存处理器收到标记后 MUST 删除 `boss.json.fieldsForUseCommonConfig`，并由表单中已回填的值写入 `boss.json`。
- **脚本路径**：自动开聊 worker 与已读不回催单 worker 在读取任何配置之前 SHALL 调用迁移函数；没有开关时是 no-op，有开关时按下列规则合并并删除开关。

字段组合并规则：

- `city` 为真：把共享配置的 `expectCityList` 写入 `boss.json.expectCityList`；
- `salary` 为真：把共享配置的 `expectSalaryCalculateWay` / `expectSalaryLow` / `expectSalaryHigh` 写入 `boss.json` 同名字段；
- `jobDetail` 为真：把共享配置的 `jobDetailRegExpMatchLogic` / `expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr` 写入 `boss.json` 同名字段；
- `blockCompanyNameRegExpStr` 为真：把共享配置的同名字段写入 `boss.json`；
- `expectCompanies` 为真：把共享配置的 `expectCompanies` 字符串数组写入 `boss.json.expectCompanies`。

共享配置迁移 MUST 先完成 `boss.json` 配置版本迁移（如需要），再应用共享值；共享值中的公司名单覆盖版本迁移从旧文件得到的名单。未勾选的字段组 MUST 保持原值。共享文件缺失或无法解析时，系统 MUST NOT 编造或清空任何私有配置值，只移除开关。迁移 MUST 幂等：没有该开关时再次调用 MUST 不做任何写入。共享配置文件本身 MUST NOT 被删除。

#### Scenario: UI 回填共享值但不写盘

- **WHEN** `boss.json` 仍含 `fieldsForUseCommonConfig`，用户打开主配置页
- **THEN** `fetch-config-file-content` 返回的 `boss.json` SHALL 是已应用共享值的有效值
- **AND** 磁盘上的 `boss.json` MUST 保持原样，开关仍然存在

#### Scenario: UI 保存完成迁移

- **WHEN** 用户在主配置页点击保存，且页面加载时检测到遗留开关
- **THEN** 保存处理器 SHALL 写入表单中已回填的筛选值，并移除 `boss.json.fieldsForUseCommonConfig`
- **AND** 期望公司名单 SHALL 写入 `boss.json.expectCompanies`

#### Scenario: UI 只打开不保存

- **WHEN** 用户打开主配置页后关闭，没有点击保存
- **THEN** 系统 MUST NOT 改写 `boss.json`
- **AND** 开关保留，等待下一次 UI 保存或 worker 启动迁移

#### Scenario: worker 启动时迁移

- **WHEN** 自动开聊或已读不回催单 worker 启动，且 `boss.json` 存在遗留开关
- **THEN** worker MUST 在读取配置之前完成合并并移除开关
- **AND** 后续读取 MUST 只看到合并后的私有配置

#### Scenario: 模块加载不再自动迁移

- **WHEN** 任一进程 import `runtime-file-utils.mjs`，且 `boss.json` 存在遗留开关
- **THEN** 模块加载 MUST NOT 改写任何配置文件
- **AND** 迁移只由 UI 保存或 worker 启动显式触发

#### Scenario: 全部字段组勾选时完整合并

- **WHEN** `fieldsForUseCommonConfig` 的 `city`、`salary`、`jobDetail`、`blockCompanyNameRegExpStr`、`expectCompanies` 均为真
- **THEN** 共享配置中的城市、薪资、三正则与匹配逻辑、屏蔽公司正则被写入 `boss.json`
- **AND** 共享配置的期望公司数组被写入 `boss.json.expectCompanies`
- **AND** `boss.json.fieldsForUseCommonConfig` 被移除

#### Scenario: 只勾选部分字段组

- **WHEN** 仅 `salary` 与 `expectCompanies` 为真
- **THEN** 只合并薪资字段与公司名单；城市、职位详情正则、屏蔽公司正则保持 `boss.json` 原值

#### Scenario: 没有开关或全部为假

- **WHEN** `boss.json` 没有 `fieldsForUseCommonConfig`，或其所有字段组均为假
- **THEN** 系统不合并任何共享值；仅移除可能存在的空开关对象

#### Scenario: 共享文件缺失或损坏

- **WHEN** `fieldsForUseCommonConfig` 有真值，但 `common-job-condition-config.json` 不存在或不是合法 JSON
- **THEN** 系统不修改 `boss.json` 中的任何业务字段
- **AND** 迁移仍移除 `fieldsForUseCommonConfig`，且不因读取失败中断进程启动

#### Scenario: 重复加载保持幂等

- **WHEN** 同一运行时目录在迁移完成后再次调用迁移函数
- **THEN** 系统不再写 `boss.json`，文件内容保持不变

#### Scenario: 迁移后运行期只读私有配置

- **WHEN** 迁移完成且磁盘上仍保留 `common-job-condition-config.json`，自动开聊或催单流程启动
- **THEN** 两者 MUST 只从 `boss.json` 读取筛选字段
- **AND** MUST NOT 读取或引用 `common-job-condition-config.json`

### Requirement: boss.json 配置版本与公司名单合并迁移

`boss.json` SHALL 使用整数 `configVersion` 标识配置结构版本，当前版本为 `1`。`configVersion` 缺失、非整数或小于 `1` 时 MUST 按 `0` 处理。

`configVersion: 1` 是「全部结构迁移已完成」的完成标记，只有同时满足以下条件时才写入：

- 公司名单已从旧 `target-company-list.json` 迁移到 `boss.json.expectCompanies`（或已确认无需迁移）；
- `fieldsForUseCommonConfig` 已处理并移除，配置中不再残留共享配置开关。

公司名单迁移步骤本身 MUST NOT 写 `configVersion`；版本号由独立的完成步骤在全部迁移处理完后写入。UI 保存与 worker 启动是两条显式路径：

- **UI 路径**：`fetch-config-file-content` 返回前，用旧 `target-company-list.json` 回填返回的 `boss.json.expectCompanies`（只读，不写盘、不改版本号）；保存处理器在写 `boss.json` 前完成公司名单迁移、应用表单值、处理共享配置标记，最后仅当没有残留开关时写入 `configVersion: 1`。
- **脚本路径**：自动开聊 worker 在读取配置前、已读不回催单 worker 在读取配置前，调用统一迁移函数完成公司名单迁移与共享配置退役合并并移除开关，全部完成后写入 `configVersion: 1`。

迁移规则：

- 旧文件为合法字符串数组时，以其内容覆盖 `boss.json.expectCompanies`；
- 旧文件缺失或损坏时，保留 `boss.json.expectCompanies` 已有值；没有则写空数组，并记录日志；
- 迁移 MUST NOT 删除、改写或重新创建 `target-company-list.json`；
- `configVersion >= 1` 时 MUST NOT 再用旧文件覆盖 `boss.json.expectCompanies`；
- 任一迁移步骤未完成（尤其 `fieldsForUseCommonConfig` 仍在）时 MUST NOT 写 `configVersion: 1`；
- 迁移与保存 MUST 幂等：重复执行不改变已迁移的值。

未来 `boss.json` 结构变化时，SHALL 递增 `configVersion` 并按版本顺序执行新增迁移步骤；只有全部步骤完成才写入目标版本。

#### Scenario: 旧配置首次迁移

- **WHEN** `boss.json` 没有 `configVersion`，没有 `fieldsForUseCommonConfig`，且 `target-company-list.json` 为 `["A 公司","B 公司"]`
- **THEN** 迁移后 `boss.json.expectCompanies` SHALL 为 `["A 公司","B 公司"]`
- **AND** `boss.json.configVersion` SHALL 为 `1`
- **AND** `target-company-list.json` MUST 保持原内容不变

#### Scenario: UI 打开时回填但不写盘

- **WHEN** `boss.json` 的 `configVersion` 小于 `1`，用户打开主配置页
- **THEN** 表单中的期望公司 SHALL 显示旧文件里的名单
- **AND** 磁盘上的 `boss.json` MUST NOT 被改写

#### Scenario: UI 保存完成迁移

- **WHEN** 用户在主配置页保存，且 `configVersion` 小于 `1`，同时没有遗留共享配置开关
- **THEN** 保存处理器 SHALL 写入 `boss.json.expectCompanies` 与 `configVersion: 1`
- **AND** MUST NOT 写 `target-company-list.json`

#### Scenario: 已迁移配置不再被旧文件覆盖

- **WHEN** `boss.json.configVersion >= 1`，且旧 `target-company-list.json` 仍存在
- **THEN** 读取与保存 MUST 使用 `boss.json.expectCompanies`
- **AND** 旧文件内容 MUST NOT 覆盖 `boss.json.expectCompanies`

#### Scenario: 旧文件缺失

- **WHEN** `boss.json` 没有 `configVersion`，没有 `fieldsForUseCommonConfig`，且 `target-company-list.json` 不存在
- **THEN** 迁移 SHALL 保留 `boss.json.expectCompanies` 已有值；没有则写空数组
- **AND** `configVersion` SHALL 写入 `1`

#### Scenario: 旧文件损坏

- **WHEN** `target-company-list.json` 存在但不是合法 JSON
- **THEN** 迁移 MUST NOT 清空 `boss.json.expectCompanies` 已有值
- **AND** 旧文件 MUST 保留在磁盘上，供人工恢复

#### Scenario: 共享配置与公司名单同时迁移

- **WHEN** 配置同时存在 `fieldsForUseCommonConfig.expectCompanies = true` 与旧的 `target-company-list.json`
- **THEN** 系统 SHALL 先按版本迁移旧文件，再用共享配置的公司名单覆盖
- **AND** 最终 `boss.json.expectCompanies` SHALL 等于共享配置的名单
- **AND** 开关移除后才写入 `configVersion: 1`

#### Scenario: 共享配置迁移未完成时不写版本号

- **WHEN** `boss.json` 仍含 `fieldsForUseCommonConfig`，用户从催单页保存（该保存不提交筛选字段、不处理开关）
- **THEN** 公司名单可以按版本迁移，但 `configVersion` MUST 保持 `0`
- **AND** 开关 MUST 保留，等待主配置页保存或 worker 启动处理

#### Scenario: worker 完成全部迁移后写版本号

- **WHEN** 自动开聊或已读不回催单 worker 启动，配置中存在旧公司名单或 `fieldsForUseCommonConfig`
- **THEN** worker SHALL 完成公司名单迁移与共享配置合并、移除开关
- **AND** 全部完成后 SHALL 写入 `configVersion: 1`

#### Scenario: 未来版本递增

- **WHEN** `boss.json` 结构在后续版本变化并需要新的迁移
- **THEN** `configVersion` SHALL 递增，迁移按版本顺序执行
- **AND** 已处于更高版本的配置 MUST NOT 被旧迁移覆盖
- **AND** 只有该版本的全部迁移步骤完成才写入新的版本号

### Requirement: AI 匹配简历开关

`boss.json` SHALL 新增布尔字段 `jobFilterUseResume`，作为自动开聊「AI 匹配」是否使用简历的总开关。默认模板 MUST 写入 `false`；字段缺失或不是布尔 `true` 时 MUST 按 `false` 处理，未勾选时 AI 匹配的行为与现状完全一致（不携带任何简历）。

该字段 SHALL 只经 UI 的「使用简历进行匹配」复选框维护，并随 `/api/config` 的其他 `boss.json` 字段一起保存；界面保存路径 MUST 保留该字段（不得因白名单遗漏而被丢弃）。开关只决定是否使用简历；具体使用哪些简历由 `resumes.json` 中每份简历的 `enabled` 开关决定，启用简历的拼接与校验见 `resume-library` 与 `auto-chat-core`。

#### Scenario: 默认未开启

- **WHEN** 用户使用默认模板或旧版 `boss.json` 启动 AI 匹配
- **THEN** 系统 MUST 视为未勾选「使用简历进行匹配」
- **AND** 请求中 MUST NOT 携带简历

#### Scenario: 界面勾选后持久化

- **WHEN** 用户在 AI 匹配页勾选「使用简历进行匹配」并保存配置
- **THEN** `boss.json.jobFilterUseResume` MUST 写入 `true`
- **AND** 下一次运行 MUST 按勾选状态使用启用简历

#### Scenario: 非布尔值不视为开启

- **WHEN** `jobFilterUseResume` 为 `"yes"`、`1` 或缺失
- **THEN** 系统 MUST 按 `false` 处理

### Requirement: 组合推荐遍历方式的选项顺序与新用户默认值

配置页「筛选条件遍历方式」下拉 MUST 把「使用固定组合条件进行遍历」（`CombineRecommendJobFilterType.STATIC_COMBINE = 2`）放在第一项，「使用自由组合条件进行遍历」（`ANY_COMBINE = 1`）放在其后。选项顺序 MUST NOT 改变两个枚举的数值含义，已有配置的 `combineRecommendJobFilterType` MUST 按原值回显并在保存时原样写回。

新用户的 boss.json MUST 以固定组合（2）为默认值：首次初始化写入 `default-config-file/boss.json` 模板，OOBE 向导整体覆盖时同样以模板为底；`staticCombineRecommendJobFilterConditions` 默认 MUST 为空数组，其运行时行为 MUST 与自由组合空条件一致（只按基础条件遍历一次）。配置页加载与运行时对「字段缺失」的兜底 MUST 仍为自由组合（1），MUST NOT 改变旧配置的遍历行为。

#### Scenario: 新用户默认使用固定组合遍历

- **WHEN** 全新安装首次初始化 `boss.json`，或用户完成 OOBE 配置向导
- **THEN** `combineRecommendJobFilterType` 为 2（固定组合），`staticCombineRecommendJobFilterConditions` 为空数组
- **AND** 配置页下拉第一项为「使用固定组合条件进行遍历」，且默认选中该项

#### Scenario: 旧配置回显不受选项顺序影响

- **WHEN** 已有 `boss.json` 的 `combineRecommendJobFilterType` 为 1，用户打开配置页
- **THEN** 下拉仍选中「使用自由组合条件进行遍历」，保存时该值原样写回

#### Scenario: 旧配置缺字段时兜底仍为自由组合

- **WHEN** `boss.json` 缺少 `combineRecommendJobFilterType` 字段
- **THEN** 配置页与运行时均按自由组合（1）处理，与本次变更前行为一致

### Requirement: AI 列表筛选的每次分析职位数

`boss.json` SHALL 新增 `jobFilterListBatchSize` 字段（正整数，默认 15），控制 AI 职位筛选列表阶段单次发给大模型的职位数量。

- 配置页 AI 匹配标签页、AI 筛选 Prompt 输入框下方 MUST 提供「每次分析职位数」输入；留空或无效值（0、负数、小数、非数字）时 MUST 回落到 15。
- 取值归一化 MUST 集中在无 Node 专属依赖的 `job-filter-batch-size.mjs`，配置页加载、保存（`buildBossConfigFromPayload`）与 worker 启动读取三处 MUST 共用同一实现，MUST NOT 各写一份「无效按 15」。
- worker 列表判定 MUST 按该值分批请求模型；字段缺失或无效时 MUST 按 15 处理，行为与本次变更前一致。

#### Scenario: 配置每次分析职位数并生效

- **WHEN** 用户在配置页把「每次分析职位数」设为 10 并保存
- **THEN** `boss.json.jobFilterListBatchSize` 为 10，worker 列表判定按每次 10 个职位分批

#### Scenario: 无效值回落 15

- **WHEN** 输入被清空或 `boss.json` 里该字段为 0/负数/小数/缺失
- **THEN** 输入框显示 15、保存写回 15，worker 按 15 分批

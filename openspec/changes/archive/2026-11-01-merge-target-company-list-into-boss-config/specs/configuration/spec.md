## MODIFIED Requirements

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

### Requirement: boss.json 自动开聊主配置字段

`boss.json` SHALL 作为自动开聊核心的主配置，覆盖推荐流筛选组合（`combineRecommendJobFilterType`、`anyCombineRecommendJobFilter`、`staticCombineRecommendJobFilterConditions`）、职位匹配正则（`expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr`，及旧版单一 `expectJobRegExpStr` 回退）、城市/薪资/工作年限过滤与不匹配策略、期望投递公司（`expectCompanies`，字符串数组）、活跃度判定（`jobNotActiveStrategy`、`markAsNotActiveSelectedTimeRange`）、职位来源（`jobSourceList`）、节流（`isSageTimeEnabled` / `sageTimeOpTimes` / `sageTimePauseMinute`）、屏蔽公司名（`blockCompanyNameRegExpStr`）、AI 职位筛选方式（`jobFilterMatchType`：`regex` / `ai`）与 Prompt（`jobFilterLlmPrompt`，仅 `ai` 且非空时启用）、无回复催单（`autoReminder` 子对象）以及配置版本（`configVersion`，当前为 `1`）。枚举型字段的数值含义 SHALL 引用 `sqlite-plugin/src/enums.ts` 的取值。系统 MUST 允许 `index.mjs` 以 `?? 默认值` 形式读取模板中未声明的键（如 `expectSalaryLow/High`、`expectWorkExpList` 等），这些键仅在 UI 写入后落盘，在此之前由代码默认值兜底，因此模板不是「全部可用配置」的完整清单。

#### Scenario: 旧版单一正则回退填充三分字段

- **WHEN** `boss.json` 仅填写了 `expectJobRegExpStr`，`expectJobName/Type/DescRegExpStr` 三者均为空
- **THEN** 系统用旧版单一正则回退填充职位名、类别、描述三个分字段

#### Scenario: 模板未声明的键由默认值兜底

- **WHEN** 自动开聊核心读取 `expectSalaryLow` 等模板中不存在的键
- **THEN** 系统以代码内的默认值兜底，不因键缺失而报错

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

## ADDED Requirements

### Requirement: boss.json 配置版本与公司名单合并迁移

`boss.json` SHALL 使用整数 `configVersion` 标识配置结构版本，当前版本为 `1`。当 `configVersion` 缺失、非整数或小于 `1` 时，系统 SHALL 在下列两个显式时机执行公司名单迁移：

- **UI 路径**：`fetch-config-file-content` 返回前，用旧 `target-company-list.json` 回填返回的 `boss.json.expectCompanies`（只读，不写盘、不改版本号）；保存处理器在写 `boss.json` 前完成迁移并写入 `configVersion: 1`。
- **脚本路径**：自动开聊 worker 在读取配置前、已读不回催单 worker 在读取配置前，调用统一迁移函数完成迁移并写入 `configVersion: 1`。

迁移规则：

- 旧文件为合法字符串数组时，以其内容覆盖 `boss.json.expectCompanies`；
- 旧文件缺失或损坏时，保留 `boss.json.expectCompanies` 已有值；没有则写空数组，并记录日志；
- 迁移 MUST NOT 删除、改写或重新创建 `target-company-list.json`；
- `configVersion >= 1` 时 MUST NOT 再用旧文件覆盖 `boss.json.expectCompanies`；
- 迁移与保存 MUST 幂等：重复执行不改变已迁移的值。

未来 `boss.json` 结构变化时，SHALL 递增 `configVersion` 并按版本顺序执行新增迁移步骤。

#### Scenario: 旧配置首次迁移

- **WHEN** `boss.json` 没有 `configVersion`，且 `target-company-list.json` 为 `["A 公司","B 公司"]`
- **THEN** 迁移后 `boss.json.expectCompanies` SHALL 为 `["A 公司","B 公司"]`
- **AND** `boss.json.configVersion` SHALL 为 `1`
- **AND** `target-company-list.json` MUST 保持原内容不变

#### Scenario: UI 打开时回填但不写盘

- **WHEN** `boss.json` 的 `configVersion` 小于 `1`，用户打开主配置页
- **THEN** 表单中的期望公司 SHALL 显示旧文件里的名单
- **AND** 磁盘上的 `boss.json` MUST NOT 被改写

#### Scenario: UI 保存完成迁移

- **WHEN** 用户在主配置页保存，且 `configVersion` 小于 `1`
- **THEN** 保存处理器 SHALL 写入 `boss.json.expectCompanies` 与 `configVersion: 1`
- **AND** MUST NOT 写 `target-company-list.json`

#### Scenario: 已迁移配置不再被旧文件覆盖

- **WHEN** `boss.json.configVersion >= 1`，且旧 `target-company-list.json` 仍存在
- **THEN** 读取与保存 MUST 使用 `boss.json.expectCompanies`
- **AND** 旧文件内容 MUST NOT 覆盖 `boss.json.expectCompanies`

#### Scenario: 旧文件缺失

- **WHEN** `boss.json` 没有 `configVersion`，且 `target-company-list.json` 不存在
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

#### Scenario: 未来版本递增

- **WHEN** `boss.json` 结构在后续版本变化并需要新的迁移
- **THEN** `configVersion` SHALL 递增，迁移按版本顺序执行
- **AND** 已处于更高版本的配置 MUST NOT 被旧迁移覆盖

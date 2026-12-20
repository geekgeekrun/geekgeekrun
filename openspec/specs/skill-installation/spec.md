# skill-installation Specification

## Purpose

管理随应用分发的 Agent Skill：在「全局设置 → Skill 安装管理」中扫描、安装、升级、重装和删除本产品的内置 Skill，并在启动任务前做版本自检。

## Requirements

### Requirement: 全局设置入口

桌面应用 SHALL 在「全局设置」分组提供「Skill 安装管理」入口，并 MUST NOT 在主窗口左下角保留同名入口。

当任意**已安装 Agent 工具**的 Skill 版本低于应用内置版本时，该入口 SHALL 显示 NEW 标。

#### Scenario: 从全局设置打开

- **WHEN** 用户点击「全局设置 → Skill 安装管理」
- **THEN** 打开 Skill 管理对话框

#### Scenario: 本地落后时提示

- **WHEN** 某已安装工具存在可升级的 Skill
- **THEN** 「Skill 安装管理」入口显示 NEW 标

#### Scenario: 左下角不再有入口

- **WHEN** 主窗口左下方渲染版本与反馈链接
- **THEN** MUST NOT 出现 Skill 安装/升级入口

### Requirement: 十八种 Agent 工具的状态检测

应用 SHALL 支持 Trae、Trae CN、Qoder、Qoder CN、OpenClaw、Claude、ChatGPT、WorkBuddy、CodeBuddy、DeepSeek Harness、Kimi、千问办公、GLM / ZCode、MiniMax、豆包工作、NamiWork、Cursor、Cherry Studio 十八种工具，按固定路径表读取各自 Skill 目录。

平台可见性：Windows / macOS 显示全部十八种；Linux 不显示 Kimi、豆包工作、MiniMax（没有官方 Linux 桌面端），其余工具在 Linux 显示。扫描、安装、删除、启动前自检 MUST 与当前平台可见性一致。

每个工具 SHALL 呈现为以下状态之一：

- **已安装**：Skill 存在且版本等于内置版本；
- **可升级**：Skill 存在且版本低于内置版本；
- **本地版本更高（appOutdated）**：Skill 存在且带标记，版本高于内置版本（应用过旧）；
- **未安装**：Skill 不存在；
- **未识别**：同名 Skill 文件存在，但在 `metadata` 中**没有本程序的安装标记**（可能由其它应用创建），或版本号缺失/不可解析；
- **正在安装 / 正在删除**：操作进行中的临时状态。

状态优先级：未识别 > 本地版本更高 > 可升级 > 未安装；`appOutdated` 时 MUST NOT 自动写入。

状态 MUST 直接由 Skill 目录内容得出；MUST NOT 依赖 `~/.geekgeekrun` 或其它本地状态文件。

#### Scenario: 未识别

- **WHEN** 目标目录里存在同名 Skill，但 frontmatter 没有可解析的 version
- **THEN** 该工具状态为「未识别」

#### Scenario: 本地版本更高

- **WHEN** 目标目录里的 Skill 带 managed 标记，且版本高于内置版本
- **THEN** 该工具状态为「本地版本更高（appOutdated）」
- **AND** 自检/安装流程 MUST NOT 自动覆盖它

#### Scenario: 重启后状态一致

- **WHEN** 应用重启后再次打开管理对话框
- **THEN** 状态与 Skill 目录内容一致
- **AND** MUST NOT 读取任何安装记录

#### Scenario: WorkBuddy / CodeBuddy 使用独立目录

- **WHEN** 主目录下存在 `.workbuddy` 或 `.codebuddy`
- **THEN** WorkBuddy 的 Skill 目录为 `<home>/.workbuddy/skills`，CodeBuddy 为 `<home>/.codebuddy/skills`
- **AND** 两者与其它工具的目录互不重叠

#### Scenario: 新增工具使用独立目录

- **WHEN** 对应工具的数据目录存在
- **THEN** DeepSeek Harness 使用 `<home>/.dsh/skills`，Kimi 桌面版使用 `%APPDATA%/kimi-desktop/daimon-share/daimon/skills`，千问办公使用 `<home>/.qwenworkcn/skills`，GLM / ZCode 使用 `<home>/.zcode/skills`，MiniMax 使用 `<home>/.minimax/skills`
- **AND** 豆包工作使用 `%LOCALAPPDATA%/DoubaoWork/User Data/Default/.doubaowork/agent_mode/workspace/.user_skills`，或 `DOUBAO_SKILLS_DIR` 覆盖
- **AND** NamiWork 使用 `<home>/.namiwork/engine/.claude/skills`（兼容 `.namwork`），Cursor 使用 `<home>/.cursor/skills`
- **AND** Cherry Studio 在 Windows 使用 `%APPDATA%/CherryStudio/Data/Skills`，macOS 使用 `~/Library/Application Support/CherryStudio/Data/Skills`，Linux 使用 `$XDG_CONFIG_HOME/CherryStudio/Data/Skills`（默认 `~/.config/CherryStudio/Data/Skills`）

#### Scenario: Linux 不显示无桌面端的工具

- **WHEN** 当前平台为 Linux
- **THEN** 工具列表不包含 Kimi、豆包工作、MiniMax
- **AND** 扫描、安装、删除、启动前自检均不处理这三个工具

#### Scenario: Windows / macOS 显示全部工具

- **WHEN** 当前平台为 Windows 或 macOS
- **THEN** 十八种工具都出现在列表中

### Requirement: Skill 版本语义

内置 Skill（`geekgeekrun`）SHALL 在 `metadata.version` 中声明版本号，应用内置版本以它为准。

本地版本 SHALL 从目标 Skill 的 `metadata.version` 读取（兼容旧的顶层 `version`）；缺失或不可解析时 MUST NOT 按 `0.0.0` 冒充版本，应按「未识别」处理。

本地版本高于内置版本时 SHALL 进入「本地版本更高（appOutdated）」状态，MUST NOT 自动降级写入；只有用户显式选择「降级覆盖」时才允许以 `allowDowngrade` 写入。

#### Scenario: 本地缺失版本

- **WHEN** 目标 Skill 存在但没有 `metadata.version`
- **THEN** 该工具状态为「未识别」

#### Scenario: 本地版本更高

- **WHEN** 本地版本大于内置版本
- **THEN** 状态为 `appOutdated`，不显示 NEW、不自动覆盖写入

### Requirement: 启动前版本自检

应用 SHALL 提供两条等价入口：MCP 写类工具 `ensure_skill_version`（需要写权限）与 daemon `POST /api/skills/ensure`（需要令牌）。

报告 SHALL 包含 `appVersion`、`bundledVersion`、`latestRelease`（可空）与逐工具结果；状态为 `upToDate` / `updated` / `appOutdated` / `unmanaged` / `notInstalled` / `failed`。

自检 SHALL 只对「带 managed 标记且本地版本低于内置版本」的副本自动升级并原子写入；`appOutdated`、`unmanaged`、`notInstalled` MUST NOT 被写入。单个工具失败 MUST NOT 影响其它工具。

Skill 在开始操作前 SHALL 尝试调用该入口；入口不可用时 MAY 跳过自检，不阻塞主流程，也 MUST NOT 猜测版本。

#### Scenario: 本地落后自动升级

- **WHEN** 某工具带 managed 标记且版本低于内置版本
- **THEN** 报告 `status: "updated"`，并写入内置内容

#### Scenario: 本地更高不写

- **WHEN** 某工具带标记且版本高于内置版本
- **THEN** 报告 `status: "appOutdated"`，MUST NOT 写文件

#### Scenario: 未识别不写

- **WHEN** 同名 Skill 没有 managed 标记
- **THEN** 报告 `status: "unmanaged"`，MUST NOT 写文件

### Requirement: 本地版本更高时的用户选择

Skill 收到 `appOutdated` 后 MUST 停下来让用户选择，MUST NOT 自行覆盖、降级或继续操作任务。

用户可选：

1. **升级应用（默认推荐）**：展示应用版本、内置 Skill 版本与最新 Release；可代为下载安装包（先征得同意），但 MUST NOT 静默安装、MUST NOT 自动关闭正在运行的应用；升级需要重启应用，当前 MCP 会话会断开，选择后 SHALL 停止本次 Skill 操作；
2. **打开应用界面自行配置**：启动或聚焦 GeekGeekRun，引导到「Skill 安装管理」或配置页；后续 MUST NOT 由 Agent 操作；
3. **降级覆盖**：显式确认后，用应用内置版本覆盖本地较新副本（`allowDowngrade`）；只允许带 managed 标记的目标；SHALL 说明当前会话仍使用已加载的较新内容、只对下一次会话生效；
4. **终止运行**：结束 Skill 流程，MUST NOT 启动任何任务。

入口不可用时，SHALL 只提供 2 或 4，不猜测版本。

#### Scenario: 选择升级应用

- **WHEN** 用户选择升级应用
- **THEN** 只提供下载/Release 链接，不静默安装
- **AND** Skill 停止后续操作

#### Scenario: 选择降级覆盖

- **WHEN** 用户明确选择降级覆盖
- **THEN** 仅对 managed 目标写入应用内置版本
- **AND** 告知当前会话仍使用旧内容

#### Scenario: 选择终止

- **WHEN** 用户选择终止
- **THEN** 不启动任何任务，流程结束

### Requirement: 规范兼容的 frontmatter 与安装标记

公开源文件的 frontmatter SHALL 只使用 Agent Skills 规范定义的字段；自定义信息（`author`、`version`）MUST 放在 `metadata` 的 string→string 映射中，MUST NOT 引入自定义顶层键。

本程序写入本地 Skill 目录时，SHALL 在 `metadata` 中注入 `geekgeekrun-managed: "true"`；公开源文件 MUST NOT 带该标记。

没有该标记的同名 Skill MUST 按「未识别」处理，即使它有可解析的 `version`；覆盖或删除前 SHALL 要求用户确认。

#### Scenario: 非本程序写入

- **WHEN** 同名 Skill 存在且有 `metadata.version`，但 `metadata` 没有 `geekgeekrun-managed`
- **THEN** 该工具状态为「未识别」
- **AND** 安装/删除前必须确认

#### Scenario: 本程序写入

- **WHEN** 用户完成安装或升级
- **THEN** 写入的 `SKILL.md` 在 `metadata` 中带 `geekgeekrun-managed: "true"`

#### Scenario: 公开源文件保持干净

- **WHEN** 检查仓库 `skills/` 下的 SKILL.md
- **THEN** frontmatter 不含 `geekgeekrun-managed`
- **AND** `author` / `version` 位于 `metadata` 中

### Requirement: 管理表格与操作

对话框 SHALL 以表格展示：勾选、AI Agent、Skill 安装状态、操作。

表头勾选列 SHALL 提供全选复选框：全部选中、全部未选中、部分选中（中间态）；操作进行中 SHALL 禁用。

行内操作 SHALL 为：

- 未安装：安装；
- 可升级：升级、删除；
- 已安装：重装、删除；
- 未识别：安装、删除（执行前确认）；
- 本地版本更高（appOutdated）：下载新版应用、降级覆盖（执行前确认）、删除；
- 正在安装 / 正在删除：勾选与操作禁用，且取消勾选。

底部 SHALL 提供「一键安装/重装/升级」与「一键删除」，对勾选行批量执行。

操作过程中 MUST NOT 显示独立的进度或结果对话框；进度由行内状态表达。

操作结束后 SHALL 用 toast 反馈结果：

- 单条成功 → success toast（含工具名与操作名）；单条失败 → error toast（含工具名与原因）；
- 批量全部成功 → success toast，含成功数量；
- 批量全部失败 → error toast，含失败数量；
- 批量部分成功 → error toast，汇总「成功 X 个，失败 Y 个」，并可附第一条失败原因。

失败后 SHALL 重新扫描并恢复真实行状态。

#### Scenario: 行内升级

- **WHEN** 工具为可升级，用户点击「升级」
- **THEN** 该行进入「正在安装」并取消勾选、禁用勾选与操作
- **AND** 完成后重新扫描，状态变为「已安装」

#### Scenario: 批量操作

- **WHEN** 用户勾选多个工具并点击「一键安装/重装/升级」
- **THEN** 按各自状态执行安装、升级或重装
- **AND** 任一工具失败不影响其它工具
- **AND** 全部成功时用 success toast 提示成功数量

#### Scenario: 表头全选与中间态

- **WHEN** 用户点击表头全选复选框
- **THEN** 所有可操作行被选中；再次点击则全部取消
- **AND** 部分行被选中时表头显示中间态

#### Scenario: 批量部分成功

- **WHEN** 批量操作中部分工具成功、部分失败
- **THEN** 用 error toast 汇总成功与失败数量
- **AND** 提示中包含第一条失败原因

#### Scenario: 操作中关闭

- **WHEN** 安装或删除进行中，用户关闭对话框
- **THEN** 对话框立即关闭并取消尚未开始的操作
- **AND** 重新打开时以实际 Skill 目录为准

### Requirement: 打开Skill目录

目标工具的 Skill 目录（`<工具数据目录>/skills`）存在时，该行 SHALL 提供「打开Skill目录」操作，与本产品 Skill 是否安装无关；该行正在安装时也 SHALL 提供。

点击 SHALL 用操作系统默认文件管理器打开该目录，MUST NOT 修改、创建或删除任何文件。目录不存在或打开失败时 SHALL 提示错误。

Skill 目录不存在且不在安装中的行 MUST NOT 显示该操作。

#### Scenario: Skill 目录存在时打开目录

- **WHEN** 某工具下存在 `skills` 目录（即使里面没有本产品 Skill）
- **THEN** 操作列显示「打开Skill目录」
- **AND** 点击后由系统默认文件管理器打开该目录

#### Scenario: 目录不存在不显示

- **WHEN** 某工具下没有 `skills` 目录且不在安装中
- **THEN** 操作列不显示「打开Skill目录」

### Requirement: Skill 的简历库指引

`skills/geekgeekrun/SKILL.md` SHALL 说明简历库：入口在「全局设置 → 简历维护」，支持多份简历、启用开关、别名与文件导入；已启用简历用于 AI 匹配与已读不回催单。

Skill SHALL 说明 `jobFilterUseResume` 仅在 `jobFilterMatchType: "ai"` 时生效；没有有效简历时应用会按「不带简历」继续开聊，不会终止任务，Skill 应告知用户本次不会使用简历。通过 Agent 上传简历时 SHALL 说明用 `import_resumes` 一次写入本次全部简历：命中已有简历时复用并启用，其余历史简历停用但保留；不需要读取或比较历史列表。Agent MUST NOT 读取、打印或转发 `resumes.json` 的简历正文。

#### Scenario: 用户要求用简历做 AI 筛选

- **WHEN** 用户说「用我的简历做 AI 匹配」
- **THEN** 指引用户到「全局设置 → 简历维护」新增/导入并启用至少一份简历
- **AND** 用户确认后，Skill 才把 `jobFilterUseResume` 设为 `true`

### Requirement: Skill 的职位来源与组合条件指引

`skills/geekgeekrun/SKILL.md` SHALL 指导 Agent 直接修改 `boss.json` 的职位来源与固定组合条件：

- 来源顺序默认 `expect` → `search` → `recommend`；`search` 的关键词从用户求职期望生成，至少一个非空且不重复；允许依据实际投递/开聊效果调整顺序，并说明依据。
- 筛选默认使用固定组合条件（`combineRecommendJobFilterType = 2`）；所有字段可选，第一条默认空条件；相同条件去重，按第一次出现遍历。
- 写 `boss.json` 前先读完整文件，只改目标字段；拿不到完整内容时 MUST NOT 盲写。
- SHALL 提供 `salary` / `experience` / `degree` / `scale` 的 code 映射；`industry` 不确定时留空。

#### Scenario: 用户给出明确求职条件

- **WHEN** 用户说「找深圳 20-50K 的前端岗位」
- **THEN** 来源顺序为 expect、search、recommend，search 含前端相关关键词
- **AND** 固定组合条件第一条为空，随后一条包含深圳、20-50K 与用户明确给出的其它条件

### Requirement: Skill 的筛选条件直写指引

`skills/geekgeekrun/SKILL.md` SHALL 提供不依赖大模型的字符串/正则筛选写入路径：

- 当 `configure_filters` 不可用、`llmConfigured` 为 `false`，或用户明确不想用大模型时，Agent SHALL 直接改写 `boss.json` 的筛选字段，MUST NOT 仅要求用户去界面手动填写。
- SHALL 说明 `jobFilterMatchType: "regex"`、`expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr`、`jobDetailRegExpMatchLogic`、`expectCompanies`、`blockCompanyNameRegExpStr`、`expectCityList`、`expectWorkExpList`、薪资字段与 `markAsNotActiveSelectedTimeRange` 的取值和判定口径。
- SHALL 说明正则判定口径：命中才通过、应用固定加 `im` 标志、空字符串不限制、排除使用负向先行断言、非法正则在「全部命中」模式下会被静默放行。
- SHALL 说明排除词的否定说法（非外包 / 不是外包 / 不接受外包 / 无需驻场 / 外包勿扰）不能按朴素的 `^(?!.*(外包|驻场))` 处理；直接写 `boss.json` 时必须使用识别否定的模板，经 `configure_filters` 时由生成器自动升级。
- 当最终走字符串/正则（没有大模型，或路径 A 选择 regex）时，SHALL 先对齐能力边界：列出正则无法表达的条件（行业、公司规模/性质、融资阶段、大厂/独角兽、团队氛围、业务方向语义、技术栈语义等），明确告知这些条件会被丢弃并询问用户是否接受；用户不接受时 SHALL 建议改用 AI 匹配或到界面填写。
- SHALL 区分技术栈关键词与技术栈语义：具体技术词（React / Vue / Go / Java 等）可以写入名称/描述正则，但无法判断是否为主要技术栈；「主要使用」「只是提及」「与我的简历匹配」等语义条件正则无法表达，应告知会被丢弃或建议 AI 匹配。
- `expectCompanies`（公司白名单）MUST 始终为 `[]`；`blockCompanyNameRegExpStr`（公司黑名单）默认留空，只有用户点名具体公司时才写入，MUST NOT 从「外包/驻场」或行业/规模描述反推公司名。
- SHALL 要求写入前校验每个非空正则可被 JS 编译；写入前先读完整 `boss.json`；MCP 的 `get_config` 不含正文且 `update_config` 整份覆盖，拿不到全文 MUST NOT 盲写。
- SHALL 要求写入后重新调用 `get_startup_state` 验证 `filters.configured` 与 `matchType`。

#### Scenario: 没有大模型时配置正则筛选

- **WHEN** 用户给出职位名称/描述条件，且应用的 `llmConfigured` 为 `false`
- **THEN** Skill 指导 Agent 直接写 `boss.json` 的 regex 字段，而不是要求用户去界面填写
- **AND** 写入前校验正则合法，写入后确认 `filters.configured === true` 且 `matchType === "regex"`

#### Scenario: 条件只能近似表达

- **WHEN** 用户说「优先成都，西安/重庆/贵阳也可以；财务/会计/财会/出纳/审计等类似职位；总包 10w 以上；5-10 年；排除外包/驻场」，且没有大模型
- **THEN** Skill 告知「优先成都」的优先级不表达、「等等类似职位」只能按列出关键词字面匹配，并询问是否接受
- **AND** 用户接受后只写入城市集合、经验、薪资与名称/描述正则
- **AND** `expectCompanies` 保持 `[]`，`blockCompanyNameRegExpStr` 保持空（用户没有点名具体公司）

#### Scenario: 排除外包但描述写「非外包」

- **WHEN** 用户说不去外包 / 派遣，而职位描述里写「公司承诺非外包，不驻场」
- **THEN** Skill 要求使用识别否定说法的负向先行断言，MUST NOT 用 `^(?!.*(外包|派遣))` 误杀
- **AND** 写入前用样例自测：否定描述应通过，明确的外包描述应不通过

#### Scenario: 只有 MCP 且读不到全文

- **WHEN** Agent 只有 MCP，`get_config` 返回的清单不含 `boss.json` 正文
- **THEN** Skill 要求 Agent 不调用 `update_config` 盲写，并如实说明当前读不到全文

### Requirement: 删除

删除 SHALL 移除目标工具下的内置 Skill 目录，并在 Trae / Trae CN 的 `skill-config.json` 中移除本产品的 `managedSkills` 条目。

配置文件中的其它条目 MUST 保留；配置文件损坏时 MUST NOT 覆盖，应让该工具删除失败并报告。

#### Scenario: 删除已安装

- **WHEN** 用户对已安装工具执行删除
- **THEN** Skill 目录被移除
- **AND** 该工具状态变为「未安装」

#### Scenario: Trae 配置保留其它条目

- **WHEN** 删除 Trae CN 的 Skill
- **THEN** `skill-config.json` 只移除本产品条目，其它 `managedSkills` 与字段保持不变

### Requirement: Trae 配置兼容

Trae / Trae CN 写出的 `skill-config.json` 可能以 UTF-8 BOM 开头；读取时 SHALL 先去掉 BOM 再解析。

去掉 BOM 后仍不是合法 JSON 时 MUST NOT 覆盖原文件；安装或删除该工具 SHALL 失败并报告，其它工具不受影响。

#### Scenario: 带 BOM 的配置

- **WHEN** `skill-config.json` 以 UTF-8 BOM 开头且内容是合法 JSON
- **THEN** 安装/删除正常合并或移除本产品条目，其它 `managedSkills` 与字段保持不变

### Requirement: 未识别状态需确认

对「未识别」的工具执行安装或删除前，应用 SHALL 弹出确认，说明「检测到同名 Skill，但版本未知，可能由其它应用创建」，由用户决定是否继续。

批量操作包含未识别工具时 SHALL 汇总为一次确认。确认框 MUST 禁止点击遮罩或按 Esc 关闭。

#### Scenario: 未识别安装

- **WHEN** 用户对未识别工具点击安装
- **THEN** 先显示确认；用户取消时不写入任何文件

#### Scenario: 未识别删除

- **WHEN** 用户对未识别工具点击删除
- **THEN** 先显示确认；确认后才删除目录

### Requirement: 安装边界

安装器 MUST 只写入固定路径表中的技能目录（及 Trae 的 `skill-config.json`），MUST NOT 接受来自渲染层的任意路径。

本能力 MUST NOT 修改安装程序（NSIS 仓库、安装器构建脚本、electron-builder 打包配置），也 MUST NOT 安装或修改 Agent 工具本身。

#### Scenario: 不修改安装程序

- **WHEN** 实现该能力
- **THEN** 安装包产物与安装流程保持不变
- **AND** Skill 内容随应用主进程 bundle 分发

#### Scenario: 页面只传工具 id

- **WHEN** 渲染层发起扫描、安装或删除
- **THEN** 只能使用预定义的十七个工具 id
- **AND** 路径解析全部发生在主进程

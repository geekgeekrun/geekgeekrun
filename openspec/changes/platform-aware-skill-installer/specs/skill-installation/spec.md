## MODIFIED Requirements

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

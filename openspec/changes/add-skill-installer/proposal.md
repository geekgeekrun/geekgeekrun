## Why

产品的两个 Agent Skill（`geekgeekrun`、`geekgeekrun-launch`）现在只能手动复制到 Trae / Qoder / OpenClaw / Claude / ChatGPT 的技能目录，用户既不知道要装、也不知道装到哪里；Skill 更新后本地副本会长期停留在旧版本。

第一版交互把入口放在左下角，并用「选择 → 进度 → 结果」三段式对话框；实际使用中它更像一个**管理页**：用户需要看到每个 Agent 的当前状态、单独升级/重装/删除，也要能批量操作。因此推翻第一版交互，改为「全局设置 → Skill 安装管理」里的表格。

应用与本地 Skill 的版本会双向漂移：应用升级后 Skill 可能落后；用户回退/保留旧应用时，本地 Skill 又可能比应用新。两种情况都会让 Skill 描述的接口与正在运行的应用不一致。

## What Changes

- **入口移动**：删除主界面左下角的「安装/升级 AI Skill」；入口放到「全局设置」分组，改名为「Skill 安装管理」。本地存在可升级的 Skill 时，该入口仍显示 NEW 标。
- **对话框重做**：一个「Skill 安装管理」表格对话框，列为「勾选 / AI Agent / Skill 安装状态 / 操作」。
  - 状态：可升级、已安装、未安装、正在安装、正在删除、未识别；
  - 未识别 = 同名 Skill 文件存在，但版本号缺失/不可解析（可能由其它应用创建）；
  - 行内操作：未安装→安装；可升级→升级/删除；已安装→重装/删除；未识别→安装/删除（执行前弹窗确认）；
  - 正在安装/正在删除：该行勾选与操作禁用并取消勾选；
  - 底部「一键安装/重装/升级」「一键删除」对勾选行批量执行；
  - 表头勾选列提供全选/全不选，部分选中显示中间态；操作进行中禁用；
  - 不再有单独的进度/结果对话框；操作过程中行状态即进度；
  - 操作结束后用 toast 反馈：单条成功 success、单条失败 error；批量全成功提示数量，全失败/部分成功用 error toast 汇总成功与失败数量（部分成功附第一条失败原因）；
- **关闭即取消**：安装/删除过程中关闭对话框，正常取消剩余操作；重新打开按实际 Skill 目录重新扫描。
- **删除能力**：删除两个 Skill 目录；Trae / Trae CN 同时移除 `skill-config.json` 中本产品的条目，保留其它条目。
- **不落状态文件**：不在 `~/.geekgeekrun` 记录安装状态，始终直接读各 Agent 的 Skill 目录。
- **规范兼容的 frontmatter**：自定义信息（`author`、`version`）放进规范支持的 `metadata:` 映射；公开源文件不放任何自定义顶层键。
- **安装标记**：`geekgeekrun-managed` 不进公开源文件，由安装器在写入本地时注入到 `metadata`；「未识别」= 同名 Skill 没有该标记，或版本不可解析。
- **启动前版本自检**：新增 MCP 写类工具 `ensure_skill_version` 与 daemon 端点 `POST /api/skills/ensure`。只对「带 managed 标记且本地版本低于内置版本」的副本自动升级；本地版本更高时返回 `appOutdated`，**不自动降级**；未识别副本不写。
- **本地更高时让用户四选一**：升级应用（默认，可代为下载但不静默安装）→ 打开应用界面自行配置 → 降级覆盖（显式确认）→ 终止。选择后本次 Skill 驱动的操作停止，并说明当前会话仍使用已加载的旧/新内容。
- **管理界面新增「本地版本更高」状态**：本地 Skill 高于应用内置版本时不再算作「已安装」，在表格中单独显示，并提供下载新版应用、降级覆盖等入口。
- **行内打开Skill目录**：只要该工具的 Skill 目录存在（无论是否安装本产品 Skill，含安装中），操作列提供「打开Skill目录」，用系统默认文件管理器打开该目录；只读，不创建/修改文件。
- **兼容 Trae 配置的 UTF-8 BOM**：Trae / Trae CN 写出的 `skill-config.json` 带 BOM，读取时先去 BOM 再解析，避免把合法配置误判为损坏而拒绝安装/删除。
- **Skill 指引覆盖职位来源与组合条件**：允许 Agent 直接改 `boss.json`；来源默认 expect → search → recommend，筛选用固定组合条件，所有字段可选且第一条默认空条件。
- **Skill 指引覆盖多简历库**：说明「全局设置 → 简历维护」的多简历/启用/导入，以及 AI 匹配与已读不回对启用简历的使用；`jobFilterUseResume` 仅在 AI 匹配下生效，不读取简历正文；通过 Agent 上传简历时用 `import_resumes`，命中已有简历则复用启用、其余历史停用保留。
- 工具范围包含 Trae / Trae CN / Qoder / Qoder CN / OpenClaw / Claude / ChatGPT / WorkBuddy / CodeBuddy / DeepSeek Harness / Kimi / Kimi Code / 千问办公 / GLM / ZCode / MiniMax / 豆包工作 / NamiWork / AutoClaw / Cursor。
- 仍不改安装程序：Skill 内容由 `scripts/sync-skill-bundled-content.mjs` 从仓库 `skills/` 生成为普通 ESM，随 `@geekgeekrun/utils/skill-installer` 打进各进程 bundle（替代 Vite `?raw`），UI / daemon / MCP 共用同一份。

## Capabilities

### New Capabilities

- `skill-installation`: 全局设置入口、十九种 Agent 工具的状态检测、安装/升级/重装/删除、批量操作、未识别确认、关闭取消，以及启动前版本自检与本地版本更高时的用户选择。

### Modified Capabilities

（无）

## Impact

- `packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/GlabalConfigPart.vue`：新增「Skill 安装管理」入口（替换左下角入口）。
- `packages/ui/src/renderer/src/page/MainLayout/index.vue`：移除左下角入口与 NEW 标。
- `packages/ui/src/renderer/src/features/SkillInstaller/`：对话框改为管理表格；store 增加状态/操作模型与取消；新增「本地版本更高」状态与入口。
- `packages/utils/skill-installer/`（新增）：扫描/版本/安装/自检的共用实现，以及生成的 Skill 内容。
- `scripts/sync-skill-bundled-content.mjs`（新增）：把 `skills/*/SKILL.md` 生成为可被打包的 ESM 字符串。
- `packages/daemon/src/skills/`（新增）：`POST /api/skills/ensure` 自检/升级端点与报告类型。
- `packages/mcp-server/`：写类工具 `ensure_skill_version`。
- `skills/geekgeekrun*/SKILL.md`：启动自检步骤与四选一处理。
- `packages/ui/src/main/features/skillInstaller/`：扫描增加 `unknown`；新增删除；IPC 增加删除通道；安装/删除支持取消。
- 单元/组件/E2E 测试；不触碰 NSIS 仓库与安装器构建脚本。

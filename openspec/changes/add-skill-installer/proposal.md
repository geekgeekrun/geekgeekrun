## Why

产品的两个 Agent Skill（`geekgeekrun`、`geekgeekrun-launch`）现在只能手动复制到 Trae / Qoder / OpenClaw / Claude / ChatGPT 的技能目录，用户既不知道要装、也不知道装到哪里；Skill 更新后本地副本会长期停留在旧版本。

第一版交互把入口放在左下角，并用「选择 → 进度 → 结果」三段式对话框；实际使用中它更像一个**管理页**：用户需要看到每个 Agent 的当前状态、单独升级/重装/删除，也要能批量操作。因此推翻第一版交互，改为「全局设置 → Skill 安装管理」里的表格。

## What Changes

- **入口移动**：删除主界面左下角的「安装/升级 AI Skill」；入口放到「全局设置」分组，改名为「Skill 安装管理」。本地存在可升级的 Skill 时，该入口仍显示 NEW 标。
- **对话框重做**：一个「Skill 安装管理」表格对话框，列为「勾选 / AI Agent / Skill 安装状态 / 操作」。
  - 状态：可升级、已安装、未安装、正在安装、正在删除、未识别；
  - 未识别 = 同名 Skill 文件存在，但版本号缺失/不可解析（可能由其它应用创建）；
  - 行内操作：未安装→安装；可升级→升级/删除；已安装→重装/删除；未识别→安装/删除（执行前弹窗确认）；
  - 正在安装/正在删除：该行勾选与操作禁用并取消勾选；
  - 底部「一键安装/重装/升级」「一键删除」对勾选行批量执行；
  - 不再有单独的进度/结果对话框；操作过程中行状态即进度；
- **关闭即取消**：安装/删除过程中关闭对话框，正常取消剩余操作；重新打开按实际 Skill 目录重新扫描。
- **删除能力**：删除两个 Skill 目录；Trae / Trae CN 同时移除 `skill-config.json` 中本产品的条目，保留其它条目。
- **不落状态文件**：不在 `~/.geekgeekrun` 记录安装状态，始终直接读各 Agent 的 Skill 目录。
- 仍不改安装程序：Skill 内容经 Vite `?raw` 随主进程 bundle 分发。

## Capabilities

### New Capabilities

- `skill-installation`: 全局设置入口、七种 Agent 工具的状态检测、安装/升级/重装/删除、批量操作、未识别确认与关闭取消。

### Modified Capabilities

（无）

## Impact

- `packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/GlabalConfigPart.vue`：新增「Skill 安装管理」入口（替换左下角入口）。
- `packages/ui/src/renderer/src/page/MainLayout/index.vue`：移除左下角入口与 NEW 标。
- `packages/ui/src/renderer/src/features/SkillInstaller/`：对话框改为管理表格；store 增加状态/操作模型与取消。
- `packages/ui/src/main/features/skillInstaller/`：扫描增加 `unknown`；新增删除；IPC 增加删除通道；安装/删除支持取消。
- 单元/组件/E2E 测试；不触碰 NSIS 仓库与安装器构建脚本。

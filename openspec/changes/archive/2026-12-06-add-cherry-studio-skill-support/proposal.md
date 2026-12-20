## Why

Cherry Studio 是 devbox 上已安装的 Agent 客户端，其用户级 Skill 目录是
`%APPDATA%\CherryStudio\Data\Skills`（已确认目录内自带 7 个内置 Skill）。当前安装器
的 17 个工具不含它，用户只能手动复制 GeekGeekRun Skill，无法在「Skill 安装管理」
里扫描、安装、升级或删除。

## What Changes

- 工具表新增第 18 个工具 **Cherry Studio**（id `cherry-studio`），Skill 目录为
  `%APPDATA%\CherryStudio\Data\Skills`（测试/自定义 home 时落到
  `<home>/AppData/Roaming/CherryStudio/Data/Skills`）。
- 扫描、安装、升级、重装、删除与启动前版本自检自动覆盖该工具；管理表格新增一行。
- 不改变 Skill 内容、Skill 版本或安装器交互。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `skill-installation`：工具清单从 17 种改为 18 种，增加 Cherry Studio 的固定路径与状态检测。

## Impact

- `packages/utils/skill-installer/tools.mjs`、`tools.d.mts`
- `packages/ui/src/common/skillInstaller.ts`
- `packages/ui/src/main/features/skillInstaller/scan.test.ts`
- `openspec/specs/skill-installation/spec.md`（通过 delta 更新）
- 不新增依赖，不改安装程序，不改 Skill 正文。

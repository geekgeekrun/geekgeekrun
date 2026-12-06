## Context

安装器用 `packages/utils/skill-installer/tools.mjs` 的固定工具表定位 Skill 目录；UI、daemon 自检、扫描与安装都复用这份表。当前表没有平台信息，渲染层拿到的是全部 18 个工具。

其中 Kimi、豆包工作、MiniMax 没有 Linux 桌面端；在 Linux 上允许安装会落到
`~/Library/Application Support/...`（macOS 路径）。Cherry Studio 的 Linux 数据根是
`~/.config/CherryStudio`，当前解析器也对所有非 Windows 平台返回 macOS 的
`~/Library/Application Support/CherryStudio`。

## Goals / Non-Goals

**Goals：**

- 工具表成为平台可见性的唯一来源；UI、扫描、安装、删除、自检行为一致。
- Linux 不显示无桌面端的 Kimi、豆包工作、MiniMax；Windows / macOS 保持 18 个。
- 修正 Cherry Studio 的 Linux Skill 路径。

**Non-Goals：**

- 不改变任何工具在 Windows / macOS 上的既有路径。
- 不处理 Linux 上只有 CLI/信创版本的 WorkBuddy、DeepSeek Harness 的额外 UI 标记。
- 不改变 Skill 正文、版本或安装/删除交互。

## Decisions

### D1：`platforms` 元数据

`SkillTool` 增加可选的 `platforms?: readonly SkillPlatform[]`，默认表示全平台。工具表给
Kimi、豆包工作、MiniMax 标 `['win32', 'darwin']`。新增：

- `isToolSupportedOnPlatform(tool, platform = process.platform)`；
- `getSupportedSkillTools(platform = process.platform)`。

平台值先收敛为 `'win32' | 'darwin' | 'linux'`，与项目实际支持的桌面平台一致。

### D2：过滤位置

- `scanSkills({ platform? })` 只遍历当前平台支持的工具；
- `installSkills` / `deleteSkills` 在入口过滤掉不支持的工具 id，防止旧 UI 或直接调用写入错误目录；
- `ensureSkills({ platform? })` 通过 `scanSkills` 自动只处理支持项；
- 渲染层继续只渲染 `scanResult.tools`，不需要新增平台判断。
- `SKILL_TOOL_IDS` 仍保留全部 18 个 id 作为类型与契约的并集；可见性由 `platforms` 决定。

### D3：Linux 矩阵

Linux 隐藏：`kimi`、`doubao`、`minimax`。
保留：Trae / Trae CN / Qoder / Qoder CN / OpenClaw / Claude / ChatGPT / WorkBuddy /
CodeBuddy / DeepSeek Harness / 千问办公 / ZCode / NamiWork / Cursor / Cherry Studio。
其中 WorkBuddy 以国内版 Linux、DeepSeek Harness 以 CLI/Web 形态为准；如果后续确认也不支持，
只需改 `platforms`，不动 UI。

### D4：Cherry Studio 平台路径

`resolveCherryStudioPaths(home, platform)`：

- Windows：`%APPDATA%\CherryStudio\Data\Skills`；
- macOS：`~/Library/Application Support/CherryStudio/Data/Skills`；
- Linux：`$XDG_CONFIG_HOME/CherryStudio/Data/Skills`，未设置时 `~/.config/CherryStudio/Data/Skills`。

Windows / macOS 行为保持不变；测试或自定义 home 使用同一套平台规则，避免写真实用户目录。

### D5：测试

- `scanSkills` 分别传入 `win32` / `darwin` / `linux`，断言 18 / 18 / 15 个工具及被隐藏的 id；
- Cherry Studio 在 Linux 下解析到 `home/.config/CherryStudio/Data/Skills`；
- 现有 Windows 用例保持通过；UI 表格继续由扫描结果驱动，不需要前端平台分支。

## Risks / Trade-offs

- **平台矩阵可能过时**：工具新增 Linux 客户端后，用户会看不到；矩阵集中在工具表，一处修改即可。
- **Linux 上 partial 工具误判**：WorkBuddy 国际版、DeepSeek Harness 桌面端没有 Linux；当前选择保留，因为 CLI/国内版可用；如果要求严格按桌面端，可再收紧。
- **自定义数据目录**：Cherry Studio 允许改数据目录；安装器只能覆盖默认路径，改过目录的用户需要手动处理。
- **UI 验证范围**：单元测试覆盖平台过滤与路径；真实 Linux 桌面验证不在本次环境内。

## Migration Plan

无数据迁移。Windows / macOS 现有工具列表与路径不变；Linux 上首次不再显示 Kimi / 豆包 / MiniMax，已存在的这些目录不会被删除。

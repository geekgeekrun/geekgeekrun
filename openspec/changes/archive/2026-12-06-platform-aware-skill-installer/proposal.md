## Why

「Skill 安装管理」目前在 Windows、macOS、Linux 都显示全部 18 个工具。但 Kimi、豆包工作、MiniMax 没有 Linux 桌面端，在 Linux 上显示并允许安装会写入错误的 macOS 路径；Cherry Studio 在 Linux 上的实际目录是 `~/.config/CherryStudio/Data/Skills`，当前解析器也误用了 macOS 路径。

## What Changes

- 工具表新增 `platforms` 元数据；Linux 不呈现 Kimi、豆包工作、MiniMax，Windows / macOS 呈现全部 18 个工具。
- 扫描、安装、删除、启动前自检按当前平台过滤；渲染层只收到当前平台支持的工具，表格不再出现无效行。
- 修正 Cherry Studio 的 Linux 路径：`~/.config/CherryStudio/Data/Skills`，并支持 `XDG_CONFIG_HOME` 覆盖；Windows / macOS 路径保持不变。
- 不改变 Skill 内容、Skill 版本或安装器交互。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `skill-installation`：工具状态检测增加平台可见性；Cherry Studio 路径场景补齐 Windows / macOS / Linux。

## Impact

- `packages/utils/skill-installer/tools.mjs`、`tools.d.mts`
- `packages/utils/skill-installer/scan.mjs`、`install.mjs`、`ensure.mjs` 及对应类型
- `packages/ui/src/main/features/skillInstaller/scan.test.ts`
- `openspec/specs/skill-installation/spec.md`（通过 delta 更新）
- 不新增依赖，不改安装程序，不改 Skill 正文。

## Context

Skill 安装器通过 `packages/utils/skill-installer/tools.mjs` 的固定工具表定位各 Agent
的用户级 Skill 目录；UI、daemon 自检与扫描都复用这份表。Cherry Studio 在 devbox 上
已安装，实测用户级 Skill 根目录为：

`%APPDATA%\CherryStudio\Data\Skills`

目录内已有 `cherry-browser`、`find-skills`、`skill-creator` 等 7 个内置 Skill，说明
它就是 Cherry Studio 的 Skill 扫描根。当前工具表没有这一项，因此安装器既不会扫描
也不会写入它。

## Goals / Non-Goals

**Goals：**

- 把 Cherry Studio 作为第 18 个受支持工具，纳入扫描、安装、升级、重装、删除与版本自检。
- 保持路径解析集中、可测试，不改安装器交互与 Skill 正文。

**Non-Goals：**

- 不区分 Cherry Studio 的国内/国际版本（目前只有一个发行版和一个 Skill 根目录）。
- 不改变 Cherry Studio 自身的 Skill 市场或内置 Skill。
- 不修改安装程序（NSIS）与 Electron 打包配置。

## Decisions

### D1：路径解析

新增 `resolveCherryStudioPaths(home)`：

- Windows：`%APPDATA%\CherryStudio\Data\Skills`；
- macOS：`~/Library/Application Support/CherryStudio/Data/Skills`；
- 测试或自定义 `home`：`<home>/AppData/Roaming/CherryStudio/Data/Skills`，避免测试
  写入真实 `%APPDATA%`。

目录名大小写按实测保留：`CherryStudio`、`Data`、`Skills`。Windows 文件系统不区分
大小写，但大小写会影响文档与其它平台。

### D2：单一工具项

只增加一个 `cherry-studio` 工具项，不拆国内/国际版本。当前 Cherry Studio 没有像
CodeBuddy 那样的双发行版；如果将来出现独立数据目录，再按实际路径拆分。

### D3：数据驱动

工具表是 UI 表格、扫描、安装、删除、自检的唯一来源。新增一项后：

- `SKILL_TOOL_IDS` 从 17 项变为 18 项；
- 渲染层表格自动多一行；
- 安装器自动把两个内置 Skill 写入 `Data/Skills/<skill-name>/SKILL.md`；
- 现有 Trae `skill-config.json` 合并逻辑不涉及 Cherry Studio。

### D4：不改 Skill 内容

本次只增加目标目录，不修改 `skills/` 下的正文，也不提升 Skill 版本。版本仍由维护者
在发布前手动更新。

## Risks / Trade-offs

- **路径变更**：Cherry Studio 升级后若修改数据目录，安装器会写到一个不再被读取的位置。
  解析逻辑集中在 `resolveCherryStudioPaths`，后续只需改一处。
- **大小写**：Windows 不敏感，但 macOS/Linux 敏感；路径按实测大小写写入，避免跨平台问题。
- **UI 实机验证**：本机能确认目录存在且有内置 Skill，但 Cherry Studio 界面是否立即刷新
  仍需实机确认；作为任务保留。

## Migration Plan

无数据迁移。已有安装不受影响；新工具首次安装时创建
`Data/Skills/geekgeekrun/SKILL.md`，删除时只移除该目录。

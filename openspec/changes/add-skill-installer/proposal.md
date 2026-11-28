## Why

产品的两个 Agent Skill（`geekgeekrun`、`geekgeekrun-launch`）现在只能手动复制到 Trae / Qoder / OpenClaw / Claude 的技能目录，用户既不知道要装、也不知道装到哪里；Skill 更新后本地副本会长期停留在旧版本，Agent 拿到的操作规则与当前客户端不一致。

安装包本身不携带 Skill（只打 `packages/ui` 与 `mock-boss-site`），而且本次明确**不改安装程序**。所以需要把「安装/升级 Skill」做成应用内的一个入口：检测用户机器上装了哪些 Agent 工具、本地 Skill 是什么版本、一键写入或升级。

## What Changes

- 主界面左下角新增「安装/升级 AI Skill」入口；本地 Skill 落后时入口显示 NEW 标（类似现有版本更新提示）。
- 新增「安装/升级 AI Skill」对话框：
  - 列出七种工具：Trae、Trae CN、Qoder、Qoder CN、OpenClaw、Claude、ChatGPT；
  - 已安装/可升级的工具默认勾选且不可取消，可升级项带 NEW 标；未安装的默认不勾选、可勾选；
  - 确认后展示逐工具的安装/升级进度，可停止；结束后展示安装成功 / 升级成功 / 安装失败 / 升级失败的结果，确认关闭。
- Skill 内容随应用打包（构建期从仓库 `skills/` 内联，**不改 NSIS 安装器、不改 electron-builder 打包配置**）。
- 两个 Skill 的 frontmatter 增加 `version`，应用据此比较本地版本与内置版本；每次 Skill 内容变更需要同步升版本。
- Trae / Trae CN 额外合并 `skill-config.json` 的 `managedSkills`；Qoder / OpenClaw / Claude / ChatGPT 只写技能目录。
- ChatGPT 使用 OpenAI/Codex 的用户级标准目录 `~/.agents/skills`；若桌面版只支持在 Plugins → Skills 里上传，结果中给出提示，不谎报为完全生效。

## Capabilities

### New Capabilities

- `skill-installation`: 主界面入口、七种 Agent 工具检测、Skill 安装/升级、版本比较与结果反馈。

### Modified Capabilities

（无）

## Impact

- `skills/geekgeekrun/SKILL.md`、`skills/geekgeekrun-launch/SKILL.md`：增加 `version` frontmatter。
- `packages/ui/src/main/features/skillInstaller/`：工具路径表、版本比较、扫描、安装/升级、IPC。
- `packages/ui/src/main/utils/initPublicIpc.ts`：注册扫描/安装/取消 IPC。
- `packages/ui/src/renderer/src/page/MainLayout/index.vue`：入口与 NEW 标。
- `packages/ui/src/renderer/src/features/SkillInstaller/`（新增）：对话框（选择 → 进度 → 结果）与 store。
- 单元/组件/E2E 测试；不触碰 NSIS 仓库与安装器构建脚本。

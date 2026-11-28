## 1. 沿用第一版（已完成）

- [x] 1.1 两个 `SKILL.md` 增加 `version`（1.0.0），约定 Skill 内容变更同步升版本。
- [x] 1.2 主进程 `?raw` 导入两个 Skill，解析 frontmatter 与版本；单测断言版本一致。
- [x] 1.3 UI build / `verify:modules` 验证通过；静态校验已适配 `?raw` 查询串。
- [x] 1.4 七种工具路径表、`GEEKGEEKRUN_SKILL_HOME` 覆盖、版本比较、原子写、Trae 配置合并。

## 2. 状态模型（重做）

- [x] 2.1 `scan` 增加 `unknown`：同名 Skill 存在但版本缺失/不可解析；优先级 unknown > outdated > not-installed > installed 的判定落地。
- [x] 2.2 单测更新：未识别、可升级、已安装、未安装、部分存在等组合。

## 3. 主进程：删除与操作

- [x] 3.1 新增删除能力：删除两个 Skill 目录；Trae / Trae CN 从 `managedSkills` 移除本产品条目并保留其它条目；配置损坏时该项失败且不改原文件。
- [x] 3.2 单测：删除已安装/未识别、Trae 配置条目移除与保留、单项失败不影响其它。
- [x] 3.3 IPC：新增 `skill-installer:delete`；安装/删除均支持取消（关闭对话框触发）；移除不再需要的进度通道（行状态由渲染层维护）。
- [x] 3.4 确认不向 `~/.geekgeekrun` 写任何状态文件。

## 4. 渲染层（重做）

- [x] 4.1 删除 `MainLayout` 左下角入口与 NEW 标；在 `GlabalConfigPart` 的「全局设置」新增「Skill 安装管理」入口；存在已安装工具可升级时入口显示 NEW。
- [x] 4.2 对话框改为管理表格：勾选 / AI Agent / 状态 / 操作；状态含可升级、已安装、未安装、正在安装、正在删除、未识别。
- [x] 4.3 行内操作与批量按钮：未安装→安装；可升级→升级/删除；已安装→重装/删除；未识别→安装/删除（确认）；底部「一键安装/重装/升级」「一键删除」。
- [x] 4.4 操作中该行取消勾选并禁用勾选/操作；单飞期间其余操作与底部按钮禁用；关闭对话框即取消剩余操作并关闭。
- [x] 4.5 失败用 `ElMessage` 提示并恢复行状态；重新扫描以目录为准。
- [x] 4.6 组件测试：入口位置/NEW、状态渲染、行内操作、批量、未识别确认、操作中禁用/取消、关闭取消。

## 5. E2E

- [x] 5.1 更新 `e2e/skill-installer.spec.ts`：从「全局设置」打开；表格状态；单行安装/升级/重装/删除；批量安装与批量删除；未识别确认；关闭取消。
- [x] 5.2 E2E 只跑目标用例（`build:unpack` 后 `--workers=1 -g`）。

## 6. 验收

- [x] 6.1 `openspec validate add-skill-installer --strict` 通过。
- [x] 6.2 `pnpm test:unit`、`pnpm test:coverage`、`pnpm verify`、`pnpm verify:typecheck-ratchet`、`pnpm --filter geekgeekrun-ui build` 通过。
- [x] 6.3 `build:unpack` 后目标 E2E 通过。
- [ ] 6.4 实机验证：本机 Trae CN / Qoder CN 与装有国际版 Trae 的机器上各扫描、安装、升级、删除一次；确认 Trae 配置其它条目保留。
- [ ] 6.5 ChatGPT 实机确认：`~/.agents/skills` 是否被桌面版/Codex 读取；只支持 UI 上传时如实提示。

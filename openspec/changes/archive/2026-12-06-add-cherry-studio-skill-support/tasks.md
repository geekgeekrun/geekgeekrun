## 1. 工具表与路径

- [x] 1.1 `packages/utils/skill-installer/tools.mjs` 增加 `cherry-studio` 工具项、`SKILL_TOOL_IDS` 条目与 `resolveCherryStudioPaths`：Windows 为 `%APPDATA%\CherryStudio\Data\Skills`，自定义 home 为 `<home>/AppData/Roaming/CherryStudio/Data/Skills`。
- [x] 1.2 `packages/utils/skill-installer/tools.d.mts` 的 `SkillToolId` 增加 `'cherry-studio'`。

## 2. 渲染层契约

- [x] 2.1 `packages/ui/src/common/skillInstaller.ts` 的 `SKILL_TOOL_IDS` 增加 `'cherry-studio'`，工具数变为 18。

## 3. 测试

- [x] 3.1 `scan.test.ts` 工具数 17 → 18，id 列表增加 `cherry-studio`。
- [x] 3.2 新增 Cherry Studio 路径用例：自定义 home 下解析到 `AppData/Roaming/CherryStudio/Data/Skills`。
- [x] 3.3 跑 skill-installer 相关单测与类型检查棘轮。

## 4. OpenSpec

- [x] 4.1 新增 `specs/skill-installation/spec.md` delta：MODIFIED「十八种 Agent 工具的状态检测」，工具清单与「新增工具使用独立目录」场景加入 Cherry Studio。
- [x] 4.2 `openspec validate add-cherry-studio-skill-support --strict` 通过。

## 5. 实机验证

- [x] 5.1 devbox 上由安装器把 `geekgeekrun` 写入 `%APPDATA%\CherryStudio\Data\Skills`，确认 Cherry Studio 能读取；若界面需要重启才刷新，如实记录。
  - 2026-12-06 已确认目录存在且含 7 个内置 Skill；已把带 managed 标记的 `SKILL.md`（45,573 字节）写入 `Data\Skills\geekgeekrun`。
  - 用户登录 devbox 后，在 Cherry Studio 的 Skill 列表中看到 `geekgeekrun`；日志同时记录 14:16:29 `Adopted library skill into catalog`（folderName=geekgeekrun），确认直接写入的目录会被 Cherry Studio 采纳。

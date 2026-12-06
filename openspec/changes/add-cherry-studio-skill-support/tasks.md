## 1. 工具表与路径

- [ ] 1.1 `packages/utils/skill-installer/tools.mjs` 增加 `cherry-studio` 工具项、`SKILL_TOOL_IDS` 条目与 `resolveCherryStudioPaths`：Windows 为 `%APPDATA%\CherryStudio\Data\Skills`，自定义 home 为 `<home>/AppData/Roaming/CherryStudio/Data/Skills`。
- [ ] 1.2 `packages/utils/skill-installer/tools.d.mts` 的 `SkillToolId` 增加 `'cherry-studio'`。

## 2. 渲染层契约

- [ ] 2.1 `packages/ui/src/common/skillInstaller.ts` 的 `SKILL_TOOL_IDS` 增加 `'cherry-studio'`，工具数变为 18。

## 3. 测试

- [ ] 3.1 `scan.test.ts` 工具数 17 → 18，id 列表增加 `cherry-studio`。
- [ ] 3.2 新增 Cherry Studio 路径用例：自定义 home 下解析到 `AppData/Roaming/CherryStudio/Data/Skills`。
- [ ] 3.3 跑 skill-installer 相关单测与类型检查棘轮。

## 4. OpenSpec

- [ ] 4.1 新增 `specs/skill-installation/spec.md` delta：MODIFIED「十八种 Agent 工具的状态检测」，工具清单与「新增工具使用独立目录」场景加入 Cherry Studio。
- [ ] 4.2 `openspec validate add-cherry-studio-skill-support --strict` 通过。

## 5. 实机验证

- [ ] 5.1 devbox 上由安装器把 `geekgeekrun` 写入 `%APPDATA%\CherryStudio\Data\Skills`，确认 Cherry Studio 能读取；若界面需要重启才刷新，如实记录。

## 1. Skill 版本与打包

- [x] 1.1 给 `skills/geekgeekrun/SKILL.md` 与 `skills/geekgeekrun-launch/SKILL.md` 的 frontmatter 增加 `version`（初始 1.0.0），并在任务/文档里写明「Skill 内容变更必须同步升版本」。
- [x] 1.2 主进程新增内置 Skill 模块：用 `?raw` 导入两个 SKILL.md，解析 frontmatter（name/version/content），导出 bundle 列表与内置版本；单测断言两者版本一致且为 x.y.z。
      —— `bundled-skills.ts` + `bundled-skills.test.ts`。
- [x] 1.3 实测 electron-vite dev 与 build 都能解析该导入；若失败按 design D1 回退到预构建复制方案（仍不改安装器）。
      —— `pnpm --filter geekgeekrun-ui build` 通过，`out/main/index.js` 内可检索到 Skill 内容；`verify:modules` 已适配 Vite `?raw`（解析前剥查询串）。

## 2. 主进程：检测与安装

- [x] 2.1 `tools.ts`：七种工具的固定表（id、显示名、数据目录、技能目录、是否需要合并 Trae `skill-config.json`）；路径根按 `GEEKGEEKRUN_SKILL_HOME` → `os.homedir()` 解析。
- [x] 2.2 `version.ts`：解析 frontmatter 版本、比较 x.y.z、缺失按 0.0.0；单测覆盖相等/落后/领先/缺失/非法。
- [x] 2.3 `scan.ts`：返回 `{ bundledVersion, tools: [{ id, toolInstalled, status: 'installed'|'outdated'|'not-installed', installedVersion, skills }] }`；单测覆盖各状态组合（含七种工具的路径映射）。
- [x] 2.4 `install.ts`：按选中工具顺序执行；逐文件原子写；Trae 配置合并；失败隔离；`cancelRequested` 在工具之间生效；返回逐项结果（install/upgrade/noop/failed/stopped）。
- [x] 2.5 单测：安装、升级、本地版本更高时跳过、Trae 配置合并、损坏配置失败、取消、目标路径被文件占用导致失败。
      —— `install.test.ts` 覆盖安装/升级/noop/失败隔离/ChatGPT 提示/停止。

## 3. IPC 与渲染层

- [x] 3.1 新增 IPC：`skill-installer:scan`、`skill-installer:install`、`skill-installer:cancel`，安装进度经 `ev.sender.send('skill-installer:progress', …)` 推送；在 `initPublicIpc` 注册（进程内只注册一次）。
- [x] 3.2 `MainLayout` 左下角新增「安装/升级 AI Skill」入口（当前版本上方）；存在已安装工具的 Skill 落后时显示 NEW 标；打开时重新扫描。
- [x] 3.3 新增 `SkillInstaller` 对话框组件与 store：选择 → 进度 → 结果三态；复选框规则（installed/outdated 勾选禁用、outdated 带 NEW、未安装可勾选）；无选择/执行中禁用确认；进度文案与停止；结果分组；对话框禁止点遮罩/按 Esc 关闭。
- [x] 3.4 组件测试：入口 NEW 标、状态与复选框规则、确认/执行、结果分组。
      —— `SkillInstaller/index.test.ts` + `MainLayout/index.test.ts`。

## 4. E2E

- [x] 4.1 fixture 为技能安装设置独立的 `GEEKGEEKRUN_SKILL_HOME`（临时目录），不碰真实用户目录；预置假的工具数据目录与旧版本 Skill。
      —— `e2e/skill-installer.spec.ts` 用 `launchApp(runtimeDir, { GEEKGEEKRUN_SKILL_HOME })`。
- [x] 4.2 `e2e/skill-installer.spec.ts`：入口可见与 NEW 标 → 打开对话框 → 状态/勾选规则 → 安装 → 文件落盘 → 重开显示已安装；升级场景；停止场景（通过 `GEEKGEEKRUN_SKILL_INSTALL_DELAY_MS` 放慢）。
- [x] 4.3 E2E 只跑目标用例：`build:unpack` 后 `playwright test skill-installer.spec.ts --workers=1`，2 例通过（19.7s）。

## 5. 验收

- [x] 5.1 `openspec validate add-skill-installer --strict` 通过。
- [x] 5.2 `pnpm test:unit`（233 文件 / 2424 例）、`pnpm test:coverage`（行 85.91%，门槛 80%）、`pnpm verify`、`pnpm verify:typecheck-ratchet`（94 / 基线 100）、`pnpm --filter geekgeekrun-ui build` 全部通过。
- [x] 5.3 `build:unpack` 后目标 E2E 用例通过（入口/升级/安装/停止），说明打包产物内的 Skill 内容可读。
- [ ] 5.4 实机验证：在本机（Trae CN / Qoder CN）与一台装有国际版 Trae 的机器上各扫描/安装/升级一次；确认 Trae `skill-config.json` 未被破坏、其它条目保留。
- [ ] 5.5 ChatGPT 实机确认：`~/.agents/skills` 是否被 ChatGPT 桌面版/Codex 读取；若桌面版只支持 Plugins → Skills 上传，结果提示与文档都要写明，不谎报完全生效。

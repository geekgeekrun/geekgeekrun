## 1. 沿用第一版（已完成）

- [x] 1.1 两个 `SKILL.md` 增加 `version`（1.0.0），约定 Skill 内容变更同步升版本。
- [x] 1.2 主进程 `?raw` 导入两个 Skill，解析 frontmatter 与版本；单测断言版本一致。
- [x] 1.3 UI build / `verify:modules` 验证通过；静态校验已适配 `?raw` 查询串。
- [x] 1.4 七种工具路径表、`GEEKGEEKRUN_SKILL_HOME` 覆盖、版本比较、原子写、Trae 配置合并。

## 2. 状态模型（重做）

- [x] 2.1 `scan` 增加 `unknown`：同名 Skill 存在但版本缺失/不可解析；优先级 unknown > outdated > not-installed > installed 的判定落地。
- [x] 2.2 单测更新：未识别、可升级、已安装、未安装、部分存在等组合。
- [x] 2.3 增加 `geekgeekrun-managed: "true"` 安装标记：本程序写入带标记；同名但无标记一律未识别并需确认；单测覆盖「有版本但无标记」。
- [x] 2.4 frontmatter 迁移到规范字段：`author` / `version` 放进 `metadata`；公开源文件不带安装标记，改为安装器写入时注入；解析器支持 `metadata:` 嵌套并兼容旧顶层字段；测试覆盖嵌套解析、注入幂等与源文件干净。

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
- [x] 6.4 实机验证：本机 Trae CN / Qoder CN 与装有国际版 Trae 的机器上各扫描、安装、升级、删除一次；确认 Trae 配置其它条目保留。
  - 2026-12-05 已完成 Trae CN（host）与 Qoder CN（devbox）的扫描 → 安装/重装 → 模拟旧版本后升级 → 删除；Trae CN 的 7 个其它 managedSkills 条目保留。
  - 2026-12-06 用户人工验证通过（含国际版 Trae）。
- [x] 6.5 ChatGPT 实机确认：`~/.agents/skills` 是否被桌面版/Codex 读取；只支持 UI 上传时如实提示。
  - 2026-12-06 用户人工验证通过。

## 7. 启动前版本自检与本地版本更高处理（新增）

- [x] 7.1 daemon 新增 `POST /api/skills/ensure`：返回 `appVersion` / `bundledVersion` / `latestRelease`（可空）/ 逐工具结果；只对 managed 且本地 < 内置自动升级；`appOutdated` / `unmanaged` / `notInstalled` 不写；单项失败隔离。
  - 实现落在 `packages/utils/skill-installer/ensure.mjs`（UI/daemon/MCP 共用），控制器 `packages/daemon/src/skills/skills.controller.ts`；自检是异步的（内部 `installSkills` 为 async），所以 `ensureSkills` 也返回 Promise。
  - 端点接受可选 `downgradeToolIds`，只有显式列出才降级覆盖 `appOutdated`，默认不写。
- [x] 7.2 MCP 新增写类工具 `ensure_skill_version`（需 `--write`），调用同一端点；更新写权限清单、契约测试、入口工具清单与 README。
  - 工具接受可选 `downgradeToolIds`，契约测试把 `GEEKGEEKRUN_SKILL_HOME` 指向临时目录。
- [x] 7.3 状态模型增加 `appOutdated`（本地 > 内置）：管理表格显示「本地版本更高」，操作「下载新版应用 / 降级覆盖（确认）/ 删除」；单测与组件测试覆盖。
- [x] 7.4 安装流程增加 `allowDowngrade`：默认本地更高时 noop；只有用户显式选择降级覆盖时才写入。
  - IPC 载荷增加 `allowDowngradeIds`，渲染层只有「降级覆盖（二次确认）」才传；批量安装跳过 `appOutdated` 并提示。
- [x] 7.5 Skill 文档增加「启动自检」：有 `ensure_skill_version` 或端点时调用；`updated` 提示下次会话生效；`appOutdated` 让用户四选一（升级应用 / 打开应用界面 / 降级覆盖 / 终止）；无接口时跳过或引导应用界面。
  - 文档写明无 MCP 时可用锁文件 token 调 `POST /api/skills/ensure`；两者都没有则跳过，不得手写 Skill 文件。
- [x] 7.6 测试：ensure 端点各状态与 `latestRelease` 可空；无接口跳过；组件/入口；E2E 覆盖 `appOutdated` 提示、降级覆盖、打开应用入口。
  - `ensure.test.mjs` 覆盖各状态、降级开关与 `latestRelease` 透传；daemon e2e 覆盖鉴权、旧版本升级、`appOutdated` 不写、幂等与显式降级。
  - 组件测试覆盖「下载新版应用」触发 `open-external-link`、降级二次确认与批量跳过；E2E 覆盖 `appOutdated` 提示与降级覆盖。
  - 「无接口跳过」是 Skill 文档约定，不写进代码分支。
- [x] 7.7 验收：`openspec validate --strict`、全量单测/coverage、typecheck 棘轮、UI build、`build:unpack` + 目标 E2E。
  - 全量单测 236 个文件 / 2458+ 用例通过；行覆盖率 85.99%（门槛 80%）。
  - typecheck 棘轮 94/94；`verify:modules`、`verify:worker-clean` 通过；UI build + `build:unpack` 通过。
  - 目标 E2E：`本地版本更高时降级覆盖需确认`、`状态展示、行内升级/删除与 Trae 配置保留`、`批量安装/重装/升级` 均通过。

## 8. 行内「打开Skill目录」（新增）

- [x] 8.1 主进程新增 `skill-installer:open-dir`：只接受白名单工具 id，用 `shell.openPath` 打开 `<工具数据目录>/skills`；目录不存在时返回错误，不创建目录。
- [x] 8.2 渲染层 store/UI：只要该工具的 Skill 目录存在（`skillDirExists`，与是否安装本产品 Skill 无关）或该行正在安装，操作列显示「打开Skill目录」；点击失败用提示告知；该操作不参与单飞禁用。
- [x] 8.3 测试：主进程 IPC 成功/无效 id/目录不存在；组件测试按钮显示条件与 IPC 调用；E2E 断言按钮可见并真实点击一次。
- [x] 8.4 验收：`openspec validate --strict`、相关单测、`build:unpack` + 目标 E2E。
  - 相关单测 51 条通过；typecheck 棘轮 94/94；`build:unpack` 通过；目标 E2E（状态展示 + 打开目录真实点击）通过。
  - NSIS 安装包已重打并静默安装；安装包内含 `skill-installer:open-dir`，启动验证 health 0.17.5 / 内置 Skill 1.0.0。

## 9. Trae 配置 BOM 兼容（新增）

- [x] 9.1 读取 Trae / Trae CN 的 `skill-config.json` 时去掉 UTF-8 BOM；去 BOM 后仍非法才按损坏处理，保留原文件并报告。
- [x] 9.2 测试：带 BOM 的配置可正常升级/删除并保留其它条目；E2E 用带 BOM 的 Trae CN 配置跑升级与删除。
- [x] 9.3 验收：相关单测、`build:unpack` + 目标 E2E、重打并安装安装包。
  - install 单测 13 条通过；目标 E2E 用带 BOM 的 Trae CN 配置跑升级/删除通过；安装包已重打并安装，针对已安装 exe 的同一 E2E 通过。

## 10. Skill 指引：职位来源与组合条件（新增）

- [x] 10.1 更新 `skills/geekgeekrun/SKILL.md`：允许直接改 boss.json；来源顺序 expect → search → recommend 并生成搜索关键词；筛选优先固定组合条件，字段全可选、第一条空条件；补 code 映射与写回前读完整文件的约束。
- [x] 10.2 本次只更新 Skill 内容、版本号暂保持 1.0.0（由维护者手动升版），重新生成 `bundled-content.mjs`。
- [x] 10.3 更新受版本影响的单测/E2E，跑相关验证并重打安装包。
  - 相关单测 66 条通过；4 条 Skill 安装管理 E2E 在 `build:unpack` 与已安装 exe 上均通过（写入版本 1.0.0）。

## 11. Skill 指引：多简历库（feature/ui 合入后新增）

- [x] 11.1 更新 `skills/geekgeekrun/SKILL.md`：说明简历库入口、多简历/启用/导入、已启用简历用于 AI 匹配与已读不回；`jobFilterUseResume` 仅在 AI 匹配下生效，无启用简历不得置 true，不读取简历正文。
- [x] 11.2 更新 `skills/geekgeekrun-launch/SKILL.md` 首次配置：AI 匹配/已读不回前引导用户维护并启用简历。
- [x] 11.3 重新生成 `bundled-content.mjs` 并跑相关单测。
  - `bundled-content.mjs` 与 `skills/` 一致；skill-installer 相关单测 51 条通过；版本仍保持 1.0.0。

## 12. WorkBuddy / CodeBuddy 支持

- [x] 12.1 工具表增加 WorkBuddy（`~/.workbuddy/skills`）与 CodeBuddy（`~/.codebuddy/skills`），补充扫描路径测试与 OpenSpec 工具清单。
- [x] 12.2 实机验证：安装 WorkBuddy / CodeBuddy 后确认用户级 Skill 目录被读取；如只认项目级目录，再决定是否补充项目级写入。
  - 2026-12-06 用户人工验证通过。

## 13. 表头全选与操作结果 toast

- [x] 13.1 表头勾选列增加全选/全不选复选框，部分选中显示中间态；操作中禁用。
- [x] 13.2 单条成功/失败、批量全成功/全失败/部分成功统一用 toast 反馈；部分成功用 error toast 汇总数量并附第一条失败原因。
- [x] 13.3 组件测试覆盖全选、中间态与各类 toast；新增目标 E2E 并通过。

## 14. DeepSeek Harness / Kimi / 千问办公 / GLM / MiniMax / 豆包工作

- [x] 14.1 工具表增加六个工具：DeepSeek Harness（`~/.dsh/skills`）、Kimi（`~/.kimi/skills`、`~/.kimi-code/skills`，Kimi 桌面版 `%APPDATA%/kimi-desktop/daimon-share/daimon/skills`）、千问办公（`~/.qwenworkcn/skills`）、GLM / ZCode（`~/.zcode/skills`）、MiniMax（`~/.minimax/skills`）、豆包工作（`%LOCALAPPDATA%/DoubaoWork/User Data/Default/.doubaowork/agent_mode/workspace/.user_skills`，支持 `DOUBAO_SKILLS_DIR` 覆盖）。
- [x] 14.2 实机验证：各安装一次并确认工具能读取 Skill；豆包需先进入工作模式并选本地电脑生成 `.user_skills` 目录。
  - 2026-12-06 用户人工验证通过（DeepSeek Harness / Kimi / 千问办公 / GLM / MiniMax / 豆包工作）。Kimi Code 已移除，不在本项范围。

## 15. NamiWork 支持

- [x] 15.1 工具表增加 NamiWork（`~/.namiwork/engine/.claude/skills`，兼容 `.namwork`），补充扫描路径测试与 OpenSpec 清单。
- [x] 15.2 实机验证：安装 NamiWork 后确认其 Skill 页读取用户级目录；目录名存在 `.namiwork` / `.namwork` 两种写法，需以实际版本为准。
  - 2026-12-06 用户人工验证通过；目录以 `.namiwork` 为准。

## 15A. AutoClaw 不再支持

- [x] 15A.1 移除 AutoClaw 工具项与解析逻辑：官方仅支持 UI 导入，直接写文件系统无法进入 Skill Store；不再作为安装器支持目标。
## 16. Cursor 支持

- [x] 16.1 工具表增加 Cursor（`~/.cursor/skills`），补充扫描路径测试与 OpenSpec 清单。
- [x] 16.2 实机验证：安装 Cursor 后确认 `~/.cursor/skills` 被读取；云端 Agent 需在 Settings 中开启 Sync Skills。
  - 2026-12-06 用户人工验证通过。

## 17. 拆分 Kimi 与 Kimi Code

- [x] 17.1 将 `kimi` 固定为 Kimi 桌面版 `%APPDATA%/kimi-desktop/daimon-share/daimon/skills`；新增 `kimi-code` 使用 `$KIMI_CODE_HOME/skills`（默认 `~/.kimi-code/skills`），并支持 `KIMI_CODE_HOME` 覆盖。
- [x] 17.2 验证取消：Kimi Code 支持已移除（见 20.1）；Kimi 桌面版路径未在本次变更中重新验证。

## 18. Skill 指引：无大模型时的筛选条件直写

- [x] 18.1 更新 `skills/geekgeekrun/SKILL.md`：拆成路径 A（`configure_filters`）与路径 B（直接写 `boss.json`）；路径 B 补齐 `jobFilterMatchType`、三个正则、`jobDetailRegExpMatchLogic`、公司黑白名单、城市/经验/薪资/活跃度字段的取值与判定口径；删除「旧版本不要手写正则/Prompt」。
- [x] 18.2 补齐正则口径与安全边界：命中才通过、固定 `im`、空串不限制、排除用负向先行断言、写入前校验可编译（非法正则在「全部命中」下会静默放行）；先读完整 `boss.json`，MCP 的 `get_config` 不含正文、`update_config` 整份覆盖，拿不到全文不盲写。
- [x] 18.3 重新生成 `bundled-content.mjs`；版本仍保持 1.0.0（由维护者手动升版）。
- [x] 18.4 验证：`bundled-content.mjs` 与 `skills/` 一致；skill-installer 单测 9 条通过；`openspec validate add-skill-installer --strict` 与 `skill-installation` spec 校验通过。
- [x] 18.5 排除词否定识别：名称/描述不能写朴素的 `^(?!.*(外包|驻场))`，改为与 `exclude-keyword-regexp.mjs` 同款的否定感知模板；补模板、Node 自测命令与「非外包」OpenSpec 场景。
- [x] 18.6 能力边界与公司名规则：正则无法表达的行业/规模/性质/大厂/技术栈语义等条件先告知会被丢弃并询问是否接受；具体技术栈关键词可以写入正则但不能判断是否为主要技术栈；`expectCompanies` 始终留空，`blockCompanyNameRegExpStr` 仅用户点名具体公司时填；补「优先城市 / 类似职位」只能近似表达的示例与 OpenSpec 场景。

## 19. 合并 launch 到 geekgeekrun Skill

- [x] 19.1 把 `geekgeekrun-launch` 的安装、浏览器、启动、等待守护进程与首次配置指引压缩进 `geekgeekrun` 的「准备与启动」一节；description 同时覆盖安装/启动与操作触发，去掉跨 Skill 引用。
- [x] 19.2 删除 `skills/geekgeekrun-launch/`，重新生成 `bundled-content.mjs`；版本仍保持 1.0.0（由维护者手动升版）。
- [x] 19.3 安装器测试与 E2E 改为单个 Skill：状态文案、Trae 条目、删除断言；补「旧 launch 残留不算已安装」用例。
  - 单测 9 个文件 74 条通过（utils skill-installer、UI 主进程、渲染层）。
- [x] 19.4 同步主 spec / 增量 spec / design / proposal 的「两个 Skill」措辞；`openspec validate --strict` 与 spec 校验通过。
- [x] 19.5 目标 E2E：Kimi Code 已移除、工具数变为 17，重建 `build:unpack` 后跑 `skill-installer.spec.ts`。
  - 2026-12-06 全量运行 5 条用例通过：状态展示/行内升级删除与 Trae 配置、全选与 toast、降级覆盖、未识别安装、批量安装/重装/升级。
- [x] 19.6 description 补充 BOSS直聘 / 求职 / 找工作 / 投简历 / 批量开聊 / 自动开聊 / 筛选职位等触发词；用户没提 GeekGeekRun 但明确要在 BOSS直聘 上批量求职时也会命中。

## 20. 不再支持 Kimi Code

- [x] 20.1 从 `SKILL_TOOL_IDS`、`SKILL_TOOLS`、`SkillToolId`、渲染层工具 id 与扫描测试中移除 `kimi-code`；工具数回到 17，Kimi 仍只支持桌面版 `%APPDATA%/kimi-desktop/daimon-share/daimon/skills`。
- [x] 20.2 同步主 spec / 增量 spec / design / proposal 的工具清单与路径场景；`openspec validate --strict` 通过。

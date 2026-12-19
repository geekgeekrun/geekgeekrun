## Why

自 `c4ebdb08`（`master` 上次合并 `feature/ui`）以来，`feature/ui` 新增了 OOBE 配置向导、Skill 安装管理、Prompt/正则生成与筛选条件解读、AI 筛选验证与模拟运行、启动加载与失败重试、多简历库、多计薪方式等大量对客功能，但现有 GA4 埋点仍停留在旧版自动开聊、已读不回提醒、配置页与简历编辑等路径（约 250 个事件）。新功能基本没有事件，导致无法判断首次配置漏斗在哪一步流失、Skill 管理与 AI 辅助功能是否被使用、启动失败与模型调用失败的实际分布，也无法验证新功能的留存与降级路径。

这些新功能已趋于稳定并合入主线，正是补齐埋点、建立统一事件约定的窗口；继续拖延会让后续版本缺少可对比的基线数据。

## What Changes

- 明确桌面端埋点约定：沿用 `packages/ui/src/main/utils/gtag`（主进程直接调用 `gtag`，渲染进程经 `gtagRenderer` → IPC 转发）与 GA4 Measurement Protocol；事件名统一 `snake_case`（`gtag` 会把 `-` 转为 `_`），界面统一通过 `scene` 参数区分；参数只允许标量/枚举/计数，禁止上报简历正文、职位内容、Prompt 文本、API Key、Cookie 等敏感信息，错误只上报归类后的错误码。
- 不修改、不重命名、不删除任何既有事件；既有入口导航事件（`open_skill_installer_clicked`、`oobe_restart_clicked` 等）继续保留并作为新事件的前置条件。
- 为以下新功能组补齐事件（详细事件表见 `specs/analytics/spec.md`）：
  1. **OOBE 配置向导**：向导打开来源、屏幕浏览、浏览器/登录/大模型跳过与测试、AI 复核、Prompt 润色降级、配置保存成功/失败、搜索条件选择、跳过/退出、完成。
  2. **Skill 安装管理**：扫描结果、单行/批量安装/重装/降级/删除、结果汇总、打开 Skill 目录、跳转新版应用。
  3. **筛选条件创作（filter-authoring）**：Prompt 生成/润色/回填、Prompt 向导打开/步骤/完成/取消、Prompt→正则生成/校验错误/应用、筛选条件解读请求/成功/失败、历史/收藏抽屉打开/回填/收藏/删除、职位类型选择器使用。
  4. **AI 筛选验证与模拟运行**：打开 mock 筛选预览、模拟运行点击/校验拦截/启动/失败/结束。
  5. **启动加载与失败重试**：启动失败（含原因与是否可强制重启）、慢启动提示、重试/强制重启/退出点击、进入主面板就绪。
  6. **多简历库与 AI 匹配使用简历**：新增简历导入失败事件，补「AI 匹配使用简历」勾选与运行前简历拦截对话框的展示/选择事件；复用既有 20+ 个 `resume_*` 事件。
  7. **配置页新控件**：多计薪方式勾选变更、匹配方式切换、每次分析职位数变更。
- 不在本次范围：daemon、MCP server、worker 进程内的功能（当前没有可用的埋点通道，单独评估）；用户原数据与 AI 生成内容不上报。

## Capabilities

### New Capabilities

- `analytics`: 桌面端 GA4 埋点的统一约定（事件命名、scene、参数白名单、隐私与失败处理）以及自 `c4ebdb08` 以来新增功能的事件契约（OOBE、Skill 安装管理、筛选条件创作、AI 筛选验证与模拟运行、启动加载与重试、简历库补充、配置页新控件）。

### Modified Capabilities

（无）

## Impact

- 主要改动在 `packages/ui`：
  - `src/renderer/src/page/Oobe/**`、`src/main/features/oobe/**`、`src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts`
  - `src/renderer/src/features/SkillInstaller/**`
  - `src/renderer/src/features/filter-authoring/**`、`src/renderer/src/page/PromptWizard/**`
  - `src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/**`（含 `simulate-run-guard.ts`）、`src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts`
  - `src/renderer/src/page/BootstrapSplash/**`
  - `src/renderer/src/page/ResumeEditor/**`
  - 可能新增少量纯函数/事件常量模块与对应单测，便于断言事件名与参数。
- 不新增依赖，不改动 daemon / MCP / worker、数据库 schema、配置文件格式或 IPC 通道（仅复用既有 `gtag` IPC）。
- 埋点调用均为 fire-and-forget，上报失败不得影响业务流程或阻塞 UI。

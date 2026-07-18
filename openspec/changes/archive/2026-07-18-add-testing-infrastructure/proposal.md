## Why

项目当前**零自动化测试**（无 Vitest / Playwright / 任何 test 脚本）。11 个包、约 170 个源文件全靠手工验证，回归风险高——本会话已发现 5 个真实缺陷（见 `openspec/KNOWN-ISSUES.md`）即为佐证。引入单元测试 + E2E 测试，为后续变更建立自动化质量护栏。

> 说明：本提案的 Playwright 用作 **E2E 测试运行器**，与 `pilot-playwright-migration`（把产品**运行时**浏览器自动化从 Puppeteer 迁到 `playwright-extra`）是不同事项，仅工具同名。二者互不阻塞。

## What Changes

- 引入 **Vitest** 作为单元测试框架，在 monorepo 根建立 Vitest workspace，按运行环境分 project：
  - `node` 环境：非 UI 包（`utils`、`sqlite-plugin`、`dingtalk-plugin`、`laodeng`、`geek-auto-start-chat-with-boss` 的纯逻辑、`run-core-*`）与 `ui` 的 main/preload/common 纯逻辑
  - `happy-dom` 环境：`ui` renderer 的 Vue 组件（`@vue/test-utils`）、Pinia store、composables
- 引入 **Playwright** 作为 E2E 框架，用其 **Electron 支持**启动应用，覆盖**不依赖 BOSS 直聘**的 UI 窗口/流程（设置、LLM 配置、公司名单、首启提示、cookie 助手外壳等）的渲染与交互。
- 配置 **覆盖率门槛**（v8 provider，全局行覆盖率 **≥80%**），CI/本地 `test` 脚本执行并 gate。
- **测试范围排除**（完全依赖 BOSS 直聘、无法脱离真实站点的主脚本）：
  - `packages/geek-auto-start-chat-with-boss/index.mjs`（自动开聊主脚本 / mainLoop）
  - `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/**`（自动开聊 worker 主脚本）
  - `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/**`（已读不回提醒主脚本）
  - 其余不可脱离 Electron/浏览器运行时、且无纯逻辑可抽取的引导/入口文件，经 design 列明后计入 coverage 排除
- **不改动任何产品运行逻辑**；仅新增测试代码、测试配置与少量为可测性而做的纯函数抽取（若需要，随附）。

## Capabilities

### New Capabilities
- `unit-testing`: 基于 Vitest 的单元测试体系——workspace/多环境配置、被测范围与排除规则、覆盖率门槛、各层测试约定与 mock 策略（Electron/文件系统/网络/DB）
- `e2e-testing`: 基于 Playwright + Electron 的端到端测试——应用启动夹具、非 BOSS 依赖的 UI 流程用例、测试数据与运行时目录隔离

### Modified Capabilities
（无——新增测试体系，不改既有能力的行为规范。）

## Impact

- **新增**：根 `vitest.config.*` / workspace 配置、`playwright.config.*`、各包 `*.test.ts` / `*.spec.ts`、`e2e/` 用例目录；`package.json` 新增 devDependencies（vitest、@vitest/coverage-v8、@vue/test-utils、happy-dom、@playwright/test）与 `test` / `test:unit` / `test:e2e` / `test:coverage` 脚本。
- **不影响**：产品运行时代码路径、依赖运行时行为、数据库结构、配置模板。
- **约束**：测试 MUST 不触达真实 BOSS 直聘、不写用户真实 `~/.geekgeekrun`（用临时目录/mock 隔离）。
- **后续**：可据此把 `openspec/KNOWN-ISSUES.md` 中的缺陷补为回归测试；CI 流水线接入测试 gate（可另起变更）。

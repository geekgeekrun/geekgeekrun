# 迁移前对照基准（Pre-migration Green Baseline）

本文件固定「迁移前」的测试基线，作为 Puppeteer→Playwright 试点/全量迁移的**行为一致性对照锚点**：迁移后须让同一套测试仍全绿，任何红点即代表行为发生了偏移，需定位是「迁移引入的回归」还是「有意的行为变更（须同步更新用例与规范）」。

## 采集点

- 分支：`pilot-playwright-migration`
- 提交：`69f10b8`（= `feature/testing-infrastructure` 合入后，fast-forward，两分支一致）
- 环境：Windows、Node 20.16.0（node ABI 115）、Electron 39.2.7（ABI 140）、Playwright + Electron E2E、Vitest 4
- 采集日期：2026-07-19

## 结果（全绿）

| 套件 | 命令 | 结果 |
|---|---|---|
| 单测（Vitest） | `pnpm test:unit` | ✅ 609 passed / 76 files |
| E2E（Playwright + Electron） | `pnpm --filter geekgeekrun-ui build:unpack` 后 `npx playwright test` | ✅ 41 passed / 13 specs |

E2E 13 个 spec：smoke、first-launch-and-update、auto-chat-config、auto-start-chat、
run-stop-lifecycle、reminder-config、llm-config、llm-config-save、resume-editor、
common-job-condition、data-library、browser-assistant、（cookie 助手落盘用例并入 assistant 系列）。

## 复跑方式（迁移后回归）

> 两套测试**不可并行**：单测需 node-ABI 的 better-sqlite3，E2E 需 electron-ABI，同一份
> `node_modules` 二进制无法兼容两者。务必分开、按顺序跑。

```bash
# 1) 单测（会先把 better-sqlite3 切回 node ABI）
pnpm test:unit

# 2) E2E（先把 better-sqlite3 切到 electron ABI 并打进 asar，再跑 Playwright）
pnpm --filter geekgeekrun-ui build:unpack
npx playwright test
```

## 判定规则

- **全绿** → 迁移未改变被覆盖行为，视为通过对照。
- **出现红点** → 必须逐条归因：
  - 「迁移回归」：修迁移代码，使行为回到基线。
  - 「有意变更」：在提案/规范中记录该行为变更，并同步更新对应用例；不得为了让测试变绿而弱化断言。

## 覆盖边界（沿用既定隔离铁律）

测试不触达真实 BOSS 直聘、不出网、不读写用户真实 `~/.geekgeekrun`（经 `GEEKGEEKRUN_HOME`
临时目录 + 非登录 cookie + 本地 Chromium 隔离）。BOSS 站内主流程（自动开聊主流程、
已读不回提醒主流程）本就排除在测试之外——**迁移试点的登录采集/反检测验证需另行人工或
专项验证**（见 tasks.md 第 5 节），本基线不覆盖该部分。

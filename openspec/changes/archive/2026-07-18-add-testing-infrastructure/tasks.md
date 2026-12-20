## 1. 框架与配置搭建

- [x] 1.1 根 `package.json` 新增 devDependencies：`vitest`、`@vitest/coverage-v8`、`@vue/test-utils`、`happy-dom`、`@playwright/test`（用 pnpm 安装）
- [x] 1.2 创建 Vitest 多 project 配置（`node` 与 `web`/happy-dom 两类环境及各自 include glob）；注：vitest@4 用根配置 `test.projects` 取代已弃用的 `vitest.workspace.ts`
- [x] 1.3 配置覆盖率：v8 provider、全局 `lines >= 80`；`coverage.exclude` 列入三个 BOSS 主脚本、`**/*.d.ts`/`types.ts`、electron 主入口、`*.config.*`/`scripts/**`，逐项注明理由
- [x] 1.4 新增测试 setup 文件（`test/setup/home-isolation.ts`）：在 import 前将 `USERPROFILE`/`HOME` 指向临时目录（隔离 `runtime-file-utils` 模块级副作用）；worker 级由 `test.env` 兜底
- [x] 1.5 根 `package.json` 新增脚本：`test`、`test:unit`、`test:watch`、`test:coverage`、`test:e2e`

## 2. 单元测试 — node 环境（非 UI 包 + main/preload/common 纯逻辑）

- [x] 2.1 `utils`：`date`/`number`/`sleep`/`legacy-path`/`gpt-request`(mock openai)/`windows-only/file`(mock wmic)、`puppeteer/{block-navigation,local-storage,wait}`
- [x] 2.2 `geek-auto-start-chat-with-boss` 纯逻辑：`combineCalculator`/`sage-time`/`cityGroup`/`constant`/`runtime-file-utils`（HOME 隔离，覆盖初始化/自愈/一次性迁移）
- [x] 2.3 `dingtalk-plugin`：`index`（攒批/合并/空 token）、`service`（mock 网络）
- [x] 2.4 `laodeng/index.js`：插件实例化、toString 劫持、console 过滤（fake page/browser）
- [x] 2.5 `launch-bosszhipin-...`：`utils.mjs` 纯逻辑（`index.mjs` 浏览器启动主体交 E2E）
- [x] 2.6 `run-core-...`：`enums`（全覆盖）；`main.mjs`/`daemon-main.mjs` 因模块级副作用判定需 E2E/抽取（未强测，见 design D5）
- [x] 2.7 `ui/src/{main,common}` 纯逻辑：`common/**`、`main/utils/**`、`main/features` 可测逻辑（vi.mock electron）

## 3. 单元测试 — web/DB

- [x] 3.1 `sqlite-plugin`：enums/parser/handlers/index（内存 SQLite 真实建表 + 跑 migrations；test-helpers 修正 esbuild decorator metadata）
- [x] 3.2 renderer Pinia `store/**`（mock IPC/轮询）
- [x] 3.3 renderer `router`/`components/TextDiff`/`features/**`（9 组件，@vue/test-utils + el-table/el-select 轻量替身）

## 4. 覆盖率达标

- [x] 4.1 `pnpm test:coverage` 补齐未达标文件
- [x] 4.2 无法脱运行时且无纯逻辑的文件按 D5 计入 `coverage.exclude`（逐项注明）：`main/flow/**`、`main/window/**`、`main/features` 3 个开窗文件、`renderer/src/page/**`、preload、gtag、入口等 → 交 E2E
- [x] 4.3 可测范围行覆盖率 **88.06% ≥ 80%**，`pnpm test:coverage` 退出码 0
  （说明：门槛作用于「可测范围」——按用户选定的「分层达标 + 合理排除」，Electron 窗口/引导/整窗页面视图移交 E2E）

## 5. E2E（Playwright + Electron）

- [x] 5.1 `playwright.config.ts` + `e2e/`；运行前提：`build:unpack` + 桌面环境
- [x] 5.2 启动夹具 `_electron.launch`：注入 `USERPROFILE`/`HOME` 到临时目录、预置首启标志、测后整树杀进程 + 清理
- [~] 5.3 用例：启动+主窗口冒烟 ✓、LLM 配置窗口交互 ✓；设置/公司名单/首启/cookie 助手等窗口用例可后续按同模式扩充
- [x] 5.4 `pnpm test:e2e` 在桌面环境跑通（2 用例），不触达真实 BOSS / 不写真实用户目录
  （附带价值：E2E 首次跑通暴露并促成修复 sqlite-plugin 打包布局回归）

## 6. 校验与收尾

- [x] 6.1 运行 `openspec validate add-testing-infrastructure --type change --strict` 通过
- [x] 6.2 更新 `CLAUDE.md`：补测试脚本与「不触达真实 BOSS / 用户目录」隔离约定

## 1. 框架与配置搭建

- [x] 1.1 根 `package.json` 新增 devDependencies：`vitest`、`@vitest/coverage-v8`、`@vue/test-utils`、`happy-dom`、`@playwright/test`（用 pnpm 安装）
- [x] 1.2 创建 Vitest 多 project 配置（`node` 与 `web`/happy-dom 两类环境及各自 include glob）；注：vitest@4 用根配置 `test.projects` 取代已弃用的 `vitest.workspace.ts`
- [x] 1.3 配置覆盖率：v8 provider、全局 `lines >= 80`；`coverage.exclude` 列入三个 BOSS 主脚本、`**/*.d.ts`/`types.ts`、electron 主入口、`*.config.*`/`scripts/**`，逐项注明理由
- [x] 1.4 新增测试 setup 文件（`test/setup/home-isolation.ts`）：在 import 前将 `USERPROFILE`/`HOME` 指向临时目录（隔离 `runtime-file-utils` 模块级副作用）；worker 级由 `test.env` 兜底
- [x] 1.5 根 `package.json` 新增脚本：`test`、`test:unit`、`test:watch`、`test:coverage`、`test:e2e`

## 2. 单元测试 — node 环境（非 UI 包 + main/preload/common 纯逻辑）

- [ ] 2.1 `utils`：`date.mjs`、`number.mjs`、`sleep.mjs`、`legacy-path.mjs`、`gpt-request.mjs`（mock `openai`）、`windows-only/file.mjs`
- [ ] 2.2 `geek-auto-start-chat-with-boss` 纯逻辑：`combineCalculator.mjs`、`sage-time.mjs`、`cityGroup.mjs`、`constant.mjs`、`runtime-file-utils.mjs`（HOME 隔离 + 临时目录，覆盖首次初始化/自愈/一次性迁移）
- [ ] 2.3 `dingtalk-plugin`：`index.mjs`（攒批/合并/空 token 空操作，mock 网络）、`service.mjs`
- [ ] 2.4 `laodeng/index.js`：插件实例化、toString 劫持、console 过滤（mock page/browser）
- [ ] 2.5 `launch-bosszhipin-login-page-with-preload-extension`：可抽取的纯逻辑（`utils.mjs` 等；浏览器启动主体交 E2E 或按 D5 抽取/排除）
- [ ] 2.6 `run-core-of-geek-auto-start-chat-with-boss`：`enums.mjs`、`main.mjs`/`daemon-main.mjs` 的可测分支（退出码映射、rerunInterval 解析、hooks 组装；`child_process` mock）
- [ ] 2.7 `ui/src/{main,preload,common}` 纯逻辑：`common/**` 工具与枚举、`main/utils/**`（如 `overrideConsole`）、可脱 Electron 的 helper（`vi.mock('electron')`）

## 3. 单元测试 — web 环境（renderer）

- [ ] 3.1 `sqlite-plugin`：实体/枚举、`handlers.ts` 变更检测与 ChangeLog 去重、视图/查询 helper（内存或临时 SQLite 数据源，用例后清理）
- [ ] 3.2 renderer Pinia `store/**`：状态与副作用（mock IPC/轮询）
- [ ] 3.3 renderer `router/**`、`components/**`、`features/**` 关键组件：`@vue/test-utils` 浅挂载 + happy-dom，断言渲染与交互（Element Plus 按需注入/stub）

## 4. 覆盖率达标

- [ ] 4.1 运行 `pnpm test:coverage`，按报告补齐未达标文件的单测
- [ ] 4.2 对确实无法脱运行时且无纯逻辑可抽取的文件，按 D5 抽取纯函数或加入排除清单并注明理由
- [ ] 4.3 确认全局行覆盖率 ≥80%，`pnpm test:coverage` 退出码为 0

## 5. E2E（Playwright + Electron）

- [ ] 5.1 新增 `playwright.config.*` 与 `e2e/` 目录；E2E 前置构建产物（`build`/`build:unpack`）
- [ ] 5.2 应用启动夹具：`_electron.launch`，注入 `USERPROFILE`/`HOME` 到临时运行时目录，结束后清理
- [ ] 5.3 用例：启动 + 主窗口渲染冒烟；设置窗口；LLM 配置窗口（校验/保存，断言写入隔离目录）；目标公司名单编辑；首启提示；cookie 助手窗口外壳（不真实登录）
- [ ] 5.4 确认 `pnpm test:e2e` 通过，且不触达真实 BOSS 直聘 / 不写真实用户目录

## 6. 校验与收尾

- [ ] 6.1 运行 `openspec validate add-testing-infrastructure --type change --strict` 通过
- [ ] 6.2 更新 `CLAUDE.md` 常用命令：补测试脚本（`test:unit`/`test:coverage`/`test:e2e`）与「测试不触达真实 BOSS / 用户目录」约定

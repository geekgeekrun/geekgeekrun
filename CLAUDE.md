# CLAUDE.md

本文件为 AI 助手（Claude Code 等）在本仓库工作时提供指引。

## 项目概览

**牛人快跑 (geekgeekrun)** —— 基于 Puppeteer 的 BOSS直聘自动批量开聊工具，帮助求职者调研市场行情、批量开聊 BOSS。既可作为纯 CLI 脚本运行，也提供 Electron 桌面 UI。

- 语言 / 运行时：Node.js **20.16.0**（Volta 锁定），全量 **ESM**（`type: module`，多为 `.mjs`）
- 包管理器：**pnpm 8.x**（`engines` 限制 `>=8.15.9 <9.0.0`），monorepo 使用 `pnpm-workspace.yaml`
- 关键依赖：Puppeteer 24 + puppeteer-extra（stealth / anonymize-ua）、cheerio、dayjs、Electron、TypeORM + better-sqlite3、Vue 3 + Pinia（UI）

## Monorepo 结构（`packages/*`）

| 包 | 作用 |
|----|------|
| `run-core-of-geek-auto-start-chat-with-boss` | **CLI 主入口**。`daemon-main.mjs`（守护+自动重启）拉起 `main.mjs`（单次核心逻辑） |
| `geek-auto-start-chat-with-boss` | 自动开聊核心逻辑、配置/存储文件模板、job 过滤条件 |
| `laodeng` (`puppeteer-extra-plugin-laodeng`) | 自定义 puppeteer-extra 插件 |
| `launch-bosszhipin-login-page-with-preload-extension` | 带预加载扩展的登录页启动 |
| `sqlite-plugin` | 数据持久化，**TypeScript**（需 `tsc` 编译到 `dist/`），基于 TypeORM |
| `ui` (`geekgeekrun-ui`) | **Electron 桌面应用**，electron-vite + Vue 3 + Pinia，`src/{main,preload,renderer,common}` |
| `pm` | Electron 进程管理（daemon / worker 模型） |
| `dingtalk-plugin` | 钉钉通知 |
| `utils` | 共享工具（puppeteer 辅助、GPT 请求、日期/数字、Windows 专用） |
| `boss-auto-browse-and-chat`, `run-core-of-boss-auto-browse` | 目前仅有 `node_modules`，无源码（历史/占位，改动前先确认） |

## 常用命令

```bash
# 安装依赖（务必用 pnpm）
pnpm install

# 运行 CLI 主程序（守护模式，自动重启）
pnpm start
# 等价于 node packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs
# 单次运行（不守护）：在该包内 pnpm start:bare

# sqlite-plugin（TS，需先编译）
pnpm --filter @geekgeekrun/sqlite-plugin build   # 或 dev 监听

# UI（Electron）
pnpm --filter geekgeekrun-ui dev                 # 开发
pnpm --filter geekgeekrun-ui build               # 构建
pnpm --filter geekgeekrun-ui typecheck           # 类型检查（node + web）
pnpm --filter geekgeekrun-ui lint                # eslint --fix
pnpm --filter geekgeekrun-ui format              # prettier
pnpm --filter geekgeekrun-ui build:win           # 打包 Windows 安装包

# 测试（Vitest 单测 + Playwright E2E）
pnpm test                # = test:unit
pnpm test:unit           # Vitest 全量单测（node + happy-dom 两 project）
pnpm test:watch          # 监听模式
pnpm test:coverage       # 覆盖率 + 门槛 gate（可测范围行覆盖率 ≥80%）
pnpm test:e2e            # Playwright E2E（需先 pnpm --filter geekgeekrun-ui build:unpack + 桌面环境）
```

### 测试约定（详见 openspec/specs/unit-testing、e2e-testing）
- **框架**：单测 Vitest 4（根 `vitest.config.ts` 用 `test.projects` 分 node/web 环境），E2E Playwright + Electron。
- **隔离铁律**：测试**不得**触达真实 BOSS 直聘、不出网、不读写用户真实 `~/.geekgeekrun`。单测经 `test.env` + `test/setup/home-isolation.ts` 把 HOME/USERPROFILE 重定向到临时目录（规避 `runtime-file-utils` 模块级副作用）；E2E 经 fixture 注入隔离 HOME。
- **覆盖范围**：覆盖除「BOSS 依赖主脚本」与「Electron 窗口/引导/整窗页面视图」外的全部源码；后两类计入 `coverage.exclude`（逐项注明）并交 E2E。测试文件与源码同目录（`*.test.{ts,mjs}`）。
- **sqlite-plugin 单测**直接测 `src/*.ts`；`tsconfig.json` 已将 `*.test.ts` 与 `test-helpers.ts` 排除出 `tsc` 构建（否则会破坏 `dist/` 扁平布局）。

## 运行时数据与配置

- 运行时目录：`~/.geekgeekrun/`（`os.homedir()` 下），配置在 `~/.geekgeekrun/config/`
- 配置文件模板：`packages/geek-auto-start-chat-with-boss/default-config-file/`
  （`boss.json`、`dingtalk.json`、`llm.json`、`target-company-list.json`、`common-job-condition-config.json`）
- 存储模板（cookie / localStorage 等）：`.../default-storage-file/`
- 首次运行会用模板初始化用户目录下的实际配置（见 `runtime-file-utils.mjs`）
- 本地数据库 `database.sqlite` 已 gitignore
- 环境变量：`MAIN_BOSSGEEKGO_RERUN_INTERVAL`（守护重启间隔，默认 5000ms）

## 约定与注意事项

- **一律 ESM**：新文件用 `.mjs`（sqlite-plugin / ui 部分为 `.ts`）；JSON import 用 `assert { type: 'json' }`
- **workspace 内部依赖**用 `workspace:*`，跨包引用走包名（如 `@geekgeekrun/utils/sleep.mjs`）
- **只用 pnpm**，不要用 npm / yarn 装依赖（会破坏 workspace 与 lockfile）
- `patches/` 下有对 `find-chrome-bin`、`puppeteer-extra-plugin-anonymize-ua` 的 pnpm patch，改依赖时留意
- **原生模块 `better-sqlite3`（ABI 切换）**：它**不是 N-API**，Electron 与 Node 需要各自 ABI 的二进制，同一份 `node_modules` 副本无法兼容两者：
  - **Electron 侧**（`pnpm dev` / `build` / `build:unpack` / `build:win` / E2E 打包产物）需要 electron-vXXX。`pnpm dev` 等命令的前置步骤 `scripts/steps/build-sqlite-plugin.mjs` 会在最后执行 `npx electron-builder install-app-deps`，把 better-sqlite3 重建为 Electron ABI；`build:unpack`（`npmRebuild:false`）随后把它打进 `app.asar`。
  - **Node 侧**（`pnpm start` CLI、`pnpm test:*` vitest）需要 node-vXXX。这些脚本会先跑 `rebuild:better-sqlite3:node`（`scripts/rebuild-better-sqlite3-node.mjs` → `prebuild-install --force`）切回 node ABI。
  - 因此每个入口自愈到自己需要的 ABI；**不要**假设装一次就两边都能用。默认 `pnpm i` 装的是 node ABI 预编译；直接 `pnpm dev` 也没问题，因为其前置步骤会切到 Electron ABI。症状：ABI 不匹配时报「NODE_MODULE_VERSION 115 vs 140」。
- 平台：主要在 **Windows** 上开发运行（`utils/windows-only/`）；shell 为 PowerShell
- 分支：默认开发/PR 主分支是 **`feature/ui`**（`origin/HEAD` 指向它），当前工作分支可能是 `master`

## Spec-Driven Development (OpenSpec)

本项目使用 **OpenSpec** 做规范驱动开发，工作区在 `openspec/`。
- 发起变更：`/opsx:propose "想法"` → 实现：`/opsx:apply` → 归档沉淀：`/opsx:archive`
- 探索现状 / 厘清需求：`/opsx:explore`
- specs 增量生长，无需预先补齐全量规范；项目上下文见 `openspec/config.yaml`
- 已知代码缺陷 / 待修复 backlog 见 `openspec/KNOWN-ISSUES.md`（后续按需转成变更修复）

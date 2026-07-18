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
```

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
- 平台：主要在 **Windows** 上开发运行（`utils/windows-only/`）；shell 为 PowerShell
- 分支：默认开发/PR 主分支是 **`feature/ui`**（`origin/HEAD` 指向它），当前工作分支可能是 `master`

## Spec-Driven Development (OpenSpec)

本项目使用 **OpenSpec** 做规范驱动开发，工作区在 `openspec/`。
- 发起变更：`/opsx:propose "想法"` → 实现：`/opsx:apply` → 归档沉淀：`/opsx:archive`
- 探索现状 / 厘清需求：`/opsx:explore`
- specs 增量生长，无需预先补齐全量规范；项目上下文见 `openspec/config.yaml`
- 已知代码缺陷 / 待修复 backlog 见 `openspec/KNOWN-ISSUES.md`（后续按需转成变更修复）

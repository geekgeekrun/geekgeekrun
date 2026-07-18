# 牛人快跑（geekgeekrun）项目现状文档

> 生成时间：2026-07-18 ｜ 代码基线：commit `5921a97`（分支 `feature/openspec`）
> 范围：整个仓库（`packages/*` 全部子包） ｜ 深度：深入（对 15 个核心文件/函数做了逐行解读）
> 本文档由 AI 基于对当前工作树逐文件的实读生成；所有行号均对应上述基线 commit。
> 已知空白：`packages/boss-auto-browse-and-chat` 与 `packages/run-core-of-boss-auto-browse` 当前仅有 `node_modules`、无源码，未单列章节；`puppeteer-extra-plugin-stealth`（StealthPlugin）内部逻辑属第三方黑盒、不在仓库源码内，按黑盒处理；`packages/ui/electron-builder.yml` 的逐条打包字段未展开；少量琐碎工具与纯类型声明（`packages/utils/legacy-path.mjs`、`packages/utils/date.mjs`、`packages/ui/src/common/utils/performance.ts`、`packages/ui/src/common/types/*.ts`）及 lint/tsconfig 等工程配置未逐一展开；`packages/utils/windows-only/file.mjs`（`getExecutableFileVersion`）当前全仓无调用方，属死代码。

本文档面向需要快速、准确理解本仓库现状的工程师与 AI 助手：每个论断都带 `path:行号` 引用，每节声明其所依据的源文件，图表把概念映射到真实代码实体，术语表打通领域语言与代码标识符。文档中凡与 README/CLAUDE.md/注释不一致处，均以**代码实际行为**为准，并以 `> **注 ——**` 块标注差异。

---

## 目录

- [1 总览（Overview）](#sec-1)
  - [1.1 核心功能与能力](#sec-1-1)
  - [1.2 技术栈与运行时](#sec-1-2)
  - [1.3 monorepo 包结构](#sec-1-3)
  - [1.4 环境要求与安装](#sec-1-4)
- [2 架构（Architecture）](#sec-2)
  - [2.1 两种运行形态与共享核心](#sec-2-1)
  - [2.2 tapable 钩子与插件机制](#sec-2-2)
  - [2.3 Electron 三进程模型：UI / 守护进程 / worker](#sec-2-3)
  - [2.4 守护进程 IPC 协议](#sec-2-4)
  - [2.5 错误退出码与重启策略](#sec-2-5)
  - [2.6 数据流与持久化概览](#sec-2-6)
- [3 CLI 主入口与守护进程（run-core-of-geek-auto-start-chat-with-boss）](#sec-3)
  - [3.1 守护进程编排（daemon-main.mjs）](#sec-3-1)
  - [3.2 单次运行装配（main.mjs）](#sec-3-2)
  - [3.3 逐行解读：daemon-main.mjs](#sec-3-3)
  - [3.4 逐行解读：main.mjs](#sec-3-4)
- [4 自动开聊核心（geek-auto-start-chat-with-boss）](#sec-4)
  - [4.1 概览与模块装配](#sec-4-1)
  - [4.2 职位来源与筛选条件的组合与遍历](#sec-4-2)
  - [4.3 职位匹配的六个维度](#sec-4-3)
  - [4.4 标记不合适的三级策略与开聊触发](#sec-4-4)
  - [4.5 sage time（休整期）节流](#sec-4-5)
  - [4.6 逐行解读：packages/geek-auto-start-chat-with-boss/index.mjs](#sec-4-6)
- [5 已读不回自动复聊（Read-No-Reply Auto Reminder）](#sec-5)
  - [5.1 功能与运行形态（Purpose and run form）](#sec-5-1)
  - [5.2 聊天列表遍历与已读不回判定](#sec-5-2)
  - [5.3 跟进时限 / 跟进间隔节流与发送闸门](#sec-5-3)
  - [5.4 复聊内容生成：表情 vs LLM 回退策略](#sec-5-4)
  - [5.5 逐行解读：index.ts 的 mainLoop 遍历与复聊决策](#sec-5-5)
  - [5.6 逐行解读：boss-operation.ts 的发送原语与 LLM 复聊内容生成](#sec-5-6)
  - [5.7 死代码、命名与状态枚举备注](#sec-5-7)
- [6 会话管理与登录鉴权（Session Management & Login）](#sec-6)
  - [6.1 登录凭据的组成与存储（Cookie 与 localStorage）](#sec-6-1)
  - [6.2 凭据校验：结构校验与运行时有效性双层检测](#sec-6-2)
  - [6.3 BOSS 登录助手：CookieAssistant 窗口与预加载扩展子进程](#sec-6-3)
  - [6.4 登录流程时序（端到端）](#sec-6-4)
  - [6.5 Cookie 失效检测与处理插件（CookieInvalidHandlePlugin）](#sec-6-5)
  - [6.6 凭据消费：向真实浏览器注入 Cookie 与 localStorage（launchBossSite）](#sec-6-6)
  - [6.7 逐行解读：launch-bosszhipin-login-page-with-preload-extension/index.mjs](#sec-6-7)
- [7 浏览器自动化与反检测（Browser Automation & Anti-Detection）](#sec-7)
  - [7.1 puppeteer-extra 插件栈与 initPuppeteer 装配](#sec-7-1)
  - [7.2 反检测手段总览（三插件职责）](#sec-7-2)
  - [7.3 逐行解读：packages/laodeng/index.js](#sec-7-3)
  - [7.4 页面级工具：block-navigation / local-storage / wait](#sec-7-4)
  - [7.5 浏览器可执行文件查找与下载（DOWNLOAD_DEPENDENCIES）](#sec-7-5)
  - [7.6 依赖补丁（patches）](#sec-7-6)
- [8 外部集成：LLM 与钉钉通知（External Integrations: LLM & DingTalk）](#sec-8)
  - [8.1 LLM 请求封装与多模型加权回退](#sec-8-1)
  - [8.2 LLM 用量日志与数据落盘](#sec-8-2)
  - [8.3 LLM 配置窗口与「模拟测试」窗口](#sec-8-3)
  - [8.4 钉钉群机器人通知插件](#sec-8-4)
  - [8.5 配置项说明（llm.json / dingtalk.json）](#sec-8-5)
  - [8.6 逐行解读：packages/utils/gpt-request.mjs](#sec-8-6)
  - [8.7 逐行解读：packages/dingtalk-plugin/index.mjs](#sec-8-7)
- [9 配置系统（Configuration System）](#sec-9)
  - [9.1 运行时目录布局与初始化（Runtime Directory Layout & Initialization）](#sec-9-1)
  - [9.2 配置与存储读写工具（Config & Storage File I/O）](#sec-9-2)
  - [9.3 配置文件字段详解（Config File Fields）](#sec-9-3)
  - [9.4 存储文件（Storage Files）](#sec-9-4)
  - [9.5 逐行解读：runtime-file-utils.mjs](#sec-9-5)
- [10 数据模型与持久化（sqlite-plugin）](#sec-10)
  - [10.1 包结构与 DataSource 初始化](#sec-10-1)
  - [10.2 插件与 hooks 持久化机制](#sec-10-2)
  - [10.3 实体与表结构（ER 图）](#sec-10-3)
  - [10.4 变更日志（ChangeLog）机制](#sec-10-4)
  - [10.5 视图实体（V\*）](#sec-10-5)
  - [10.6 枚举定义（enums.ts）](#sec-10-6)
  - [10.7 数据库迁移演进](#sec-10-7)
  - [10.8 逐行解读：packages/sqlite-plugin/src/handlers.ts](#sec-10-8)
  - [10.9 逐行解读：packages/sqlite-plugin/src/index.ts（mainFlowWillLaunch）](#sec-10-9)
- [11 进程管理与 IPC（Process Management & IPC）](#sec-11)
  - [11.1 守护进程骨架与 IPC 传输层](#sec-11-1)
  - [11.2 worker 生命周期与自动重启](#sec-11-2)
  - [11.3 stoppedWorkers 竞态防护](#sec-11-3)
  - [11.4 客户端连接与回调匹配（`_callbackUuid` 机制）](#sec-11-4)
  - [11.5 worker 侧回路：启动握手、退出探测、截图与孤儿自杀](#sec-11-5)
  - [11.6 UI 主进程 ↔ 渲染进程 IPC](#sec-11-6)
  - [11.7 UI 只读数据库的 worker_threads 通道](#sec-11-7)
  - [11.8 逐行解读：`packages/pm/daemon.js`（`startWorker` 重启与竞态防护）](#sec-11-8)
- [12 Electron 主进程（Electron Main Process）](#sec-12)
  - [12.1 主进程职责与窗口总览](#sec-12-1)
  - [12.2 设置主窗口与应用菜单](#sec-12-2)
  - [12.3 自动更新检查（GitHub Releases 轮询）](#sec-12-3)
  - [12.4 首次启动提示与其它辅助窗口](#sec-12-4)
  - [12.5 桌面集成工具（截图 / console 覆写 / 命令 / GA 埋点）](#sec-12-5)
  - [12.6 逐行解读：flow/OPEN_SETTING_WINDOW/index.ts](#sec-12-6)
- [13 渲染进程界面（Renderer / Vue UI）](#sec-13)
  - [13.1 渲染进程启动与技术栈](#sec-13-1)
  - [13.2 路由与多窗口页面映射](#sec-13-2)
  - [13.3 Pinia 状态管理](#sec-13-3)
  - [13.4 主要页面分组解读](#sec-13-4)
  - [13.5 可复用特性组件（features / components）](#sec-13-5)
  - [13.6 渲染进程与主进程通信（简述）](#sec-13-6)
  - [13.7 逐行解读：src/renderer/src/router/index.ts](#sec-13-7)
- [14 开发与构建指南（Development & Build Guide）](#sec-14)
  - [14.1 环境要求与依赖安装](#sec-14-1)
  - [14.2 常用命令](#sec-14-2)
  - [14.3 electron-vite 构建配置](#sec-14-3)
  - [14.4 打包与跨平台产物](#sec-14-4)
  - [14.5 版本发布流程](#sec-14-5)
  - [14.6 CI：GitHub Actions 发布流水线](#sec-14-6)
  - [14.7 目录结构与工程约定](#sec-14-7)
- [15 术语表（Glossary）](#sec-15)

---


<a id="sec-1"></a>

## 1 总览（Overview）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [README.md](README.md)
- [package.json](package.json)
- [pnpm-workspace.yaml](pnpm-workspace.yaml)
- [CLAUDE.md](CLAUDE.md)
- [packages/geek-auto-start-chat-with-boss/package.json](packages/geek-auto-start-chat-with-boss/package.json)
- [packages/ui/package.json](packages/ui/package.json)
- [packages/sqlite-plugin/package.json](packages/sqlite-plugin/package.json)

</details>

**牛人快跑（geekgeekrun）** 是一款基于 Puppeteer 的 **BOSS直聘自动批量开聊工具**，目标用户是求职者，用于调研求职市场行情、批量向匹配的 BOSS（招聘方）发起沟通 `README.md:1-14`。项目既可作为纯命令行脚本运行（`pnpm start`），也提供一套 Electron 桌面应用界面。README 明确声明本程序的定位是「帮助求职者调研求职市场行情或寻找工作」，并附有大量与 BOSS直聘用户协议相关的风险免责声明 `README.md:13-14`、`README.md:172-183`。

本节先给出项目的核心功能、技术栈与仓库结构的总体视图。运行时的进程模型与数据流见 [2 架构](#sec-2)；命令行主入口的编排逻辑见 [3 CLI 主入口与守护进程](#sec-3)。

**Sources:** `README.md:1-14`, `package.json:1-6`

---

<a id="sec-1-1"></a>

### 1.1 核心功能与能力

项目对外提供两大自动化能力与一组辅助配置功能。

**自动开聊（Auto Start Chat）** —— 按用户设置的求职偏好，自动开聊「推荐职位列表」「按求职期望推荐的职位」以及「按关键词搜索到的职位」中匹配的 BOSS，可通过拖拽自定义搜索顺序 `README.md:42-45`。其匹配流水线为：选择职位来源与筛选条件 → 按公司名在列表中查找 → 对**工作地、薪资、工作经验、职位名称、职位类型、职位描述、BOSS活跃度**逐项匹配 → 命中则点击「开聊」，否则按「标记不合适」策略处理 `README.md:48-58`。标记不合适分三级策略（在 BOSS直聘上标记不合适 / 在本地数据库标记且 7 天内跳过 / 仅本次运行内跳过），实现细节见 [4 自动开聊核心](#sec-4)。当筛选条件或职位来源耗尽、或当天开聊次数用完时，程序会切换条件、切换来源或进入等待，形成一个不断循环的长期任务 `README.md:60-62`。

**已读不回自动复聊（Read-No-Reply Auto Reminder）** —— 在聊天列表中查找「对你消息已读不回」的 BOSS 并再次发送消息，支持「跟进时限」「跟进间隔」两个节流参数 `README.md:71-82`。发送内容二选一：`[盼回复]` 表情，或由大语言模型（结合简历与聊天上下文）生成的内容 `README.md:84-87`。该能力的实现见 [5 已读不回自动复聊](#sec-5)。

**辅助功能** —— BOSS 登录助手（简化 Cookie/登录凭证的获取，见 [6 会话管理与登录鉴权](#sec-6)）、大语言模型设置（支持配置多个备用模型以做随机化与故障回退，见 [8 外部集成：LLM 与钉钉通知](#sec-8)）、复聊提示词模板编辑、复聊提醒过程模拟，以及为关键配置提供的「配置模板」以降低上手门槛 `README.md:89-121`。

**运行数据记录与数据库浏览** —— 桌面端左侧「运行数据」分组提供五个数据浏览页：**开聊记录、标记不合适记录、职位库、BOSS库、公司库**，用于回看历史开聊/标记行为以及积累的职位、BOSS、公司数据 `packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/RunDataRecordPart.vue:3-9`；数据来源为本地 SQLite，详见 [10 数据模型与持久化](#sec-10)。

> **注 —— 领域用语约定**：BOSS直聘中「BOSS」指招聘方/HR，「牛人」指求职者；本文档沿用项目与产品原文用语。「开聊」指主动发起沟通，「已读不回」指对方已读消息但未回复。这些术语与其代码实体的对应见 [15 术语表](#sec-15)。

**Sources:** `README.md:40-121`, `README.md:163-170`

---

<a id="sec-1-2"></a>

### 1.2 技术栈与运行时

| 维度 | 选型 | 说明与引用 |
| :--- | :--- | :--- |
| 语言/运行时 | Node.js **20.16.0**（Volta 锁定） | `package.json:29-31` |
| 模块体系 | 全量 **ESM**（`"type": "module"`，多为 `.mjs`） | `package.json:6-7` |
| 包管理器 | **pnpm 8.x**（`engines` 限制 `>=8.15.9 <9.0.0`），monorepo | `package.json:32-34`、`pnpm-workspace.yaml:1-2` |
| 浏览器自动化 | Puppeteer **24.19.0** + puppeteer-extra（stealth / anonymize-ua） | `package.json:14-24` |
| HTML 解析 | cheerio `1.0.0-rc.12` | `package.json:15` |
| 配置解析 | json5、minimist | `package.json:17-18` |
| 桌面应用 | Electron + electron-vite + Vue 3 + Pinia | `packages/ui/package.json` |
| 数据持久化 | TypeORM + better-sqlite3（**TypeScript**，需 `tsc` 编译） | `packages/sqlite-plugin/package.json` |
| 钩子/插件机制 | tapable（`SyncHook` / `AsyncSeriesHook`） | `package.json:24` |

根 `package.json` 通过 `pnpm.patchedDependencies` 对两个依赖打了本地补丁：`find-chrome-bin@2.0.4` 与 `puppeteer-extra-plugin-anonymize-ua@2.4.6` `package.json:35-40`；补丁文件位于 `patches/` 目录，修改浏览器相关依赖时需留意，详见 [7 浏览器自动化与反检测](#sec-7)。

**Sources:** `package.json:1-41`, `pnpm-workspace.yaml:1-2`

---

<a id="sec-1-3"></a>

### 1.3 monorepo 包结构

仓库是一个 pnpm workspace，所有子包位于 `packages/*` 下 `pnpm-workspace.yaml:1-2`。各包职责概览：

| 包目录 | 包名 | 作用 |
| :--- | :--- | :--- |
| `run-core-of-geek-auto-start-chat-with-boss` | — | **CLI 主入口**：`daemon-main.mjs`（守护+自动重启）拉起 `main.mjs`（单次核心逻辑），见 [3](#sec-3) |
| `geek-auto-start-chat-with-boss` | `@geekgeekrun/geek-auto-start-chat-with-boss` | **自动开聊核心逻辑**、配置/存储文件模板、职位过滤条件，见 [4](#sec-4) |
| `laodeng` | `@geekgeekrun/puppeteer-extra-plugin-laodeng` | 自定义 puppeteer-extra 插件，见 [7](#sec-7) |
| `launch-bosszhipin-login-page-with-preload-extension` | — | 带预加载扩展的登录页启动，见 [6](#sec-6) |
| `sqlite-plugin` | `@geekgeekrun/sqlite-plugin` | 数据持久化（**TypeScript**，TypeORM），见 [10](#sec-10) |
| `ui` | `geekgeekrun-ui` | **Electron 桌面应用**，见 [12](#sec-12) 主进程 / [13](#sec-13) 渲染进程 |
| `pm` | `@geekgeekrun/pm` | Electron 进程管理（daemon / worker 模型），见 [11](#sec-11) |
| `dingtalk-plugin` | `@geekgeekrun/dingtalk-plugin` | 钉钉通知，见 [8](#sec-8) |
| `utils` | `@geekgeekrun/utils` | 共享工具（puppeteer 辅助、GPT 请求、日期/数字、Windows 专用），见 [7](#sec-7)/[8](#sec-8) |
| `boss-auto-browse-and-chat` | — | **仅有 `node_modules`，无源码** |
| `run-core-of-boss-auto-browse` | — | **仅有 `node_modules`，无源码** |

> **注 —— 空占位包**：`packages/boss-auto-browse-and-chat` 与 `packages/run-core-of-boss-auto-browse` 在当前工作树中不含任何源文件（仅存 `node_modules`），属于历史/占位目录；本文档不为其单列章节。已读不回自动复聊的实际实现并不在这两个包内，而在 UI 主进程流程 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/` 中，见 [5](#sec-5)。

包之间的内部依赖统一用 `workspace:*` 声明，跨包引用走包名（如 `@geekgeekrun/utils/sleep.mjs`）`packages/geek-auto-start-chat-with-boss/package.json:12-14`、`CLAUDE.md`。

**Sources:** `pnpm-workspace.yaml:1-2`, `packages/geek-auto-start-chat-with-boss/package.json:1-15`, `CLAUDE.md`

---

<a id="sec-1-4"></a>

### 1.4 环境要求与安装

**支持平台**（发行版层面）：Windows x86_64（最低 Windows 10 1507）、Linux x86_64（Ubuntu 20.04 + 默认桌面）、macOS（Apple Silicon 与 x86_64，Sonoma 14.0）`README.md:123-127`。项目主要在 Windows 上开发运行，平台相关代码集中在 `packages/utils/windows-only/` `CLAUDE.md`。

**终端用户安装**：从 GitHub Releases 下载对应平台安装包（Windows `.exe` / Linux `.deb` / macOS `.dmg`）；macOS 因发行包无签名，需在终端执行 `sudo spctl --master-disable` 与 `xattr -cr /Applications/GeekGeekRun.app` 解除限制 `README.md:129-148`。

**首次启动的浏览器内核准备**：桌面端在进入设置界面前（`pre-enter-setting-ui`）会检测本机是否有可用的 Puppeteer 浏览器；检测不到时，通过「浏览器助手」自动查找本机已装 Chrome/Chromium，或下载 Puppeteer 专用 Chromium 内核 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:581-598`、`packages/ui/src/main/window/browserAssistantWindow.ts:92-100`。下载由独立子进程 `--mode=downloadDependenciesForInit` 执行、经 fd 3 管道向进度窗汇报，10 秒内进度无变化即判网络异常中止 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts:12-53`；成功以退出码 0 结束，失败以退出码 **80**（`DOWNLOAD_ERROR`）结束并弹窗可重试 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts:8-10`、`packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts:87-108`。**因此首次启动需要可用网络以联网下载浏览器内核。** 完整机制见 [7 浏览器自动化与反检测](#sec-7)。

> **注 —— 首次启动的强制免责确认门**：桌面端进入设置界面前会检查 `~/.geekgeekrun/storage/ui-first-launch-notice-flag` 标记；不存在则弹出免责声明窗口并阻塞，用户必须点「同意」才写入标记并继续，关窗而未同意则直接 `app.exit(0)` 退出 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:565-580`、`packages/ui/src/main/features/first-launch-notice-window.ts:12-42`。这正是 README「本程序首次启动时，您还会再看到一次」免责声明的实现 `README.md:173`。

> **注 —— 匿名使用遥测**：桌面端内置基于 Google Analytics 4 Measurement Protocol 的事件上报，事件仅附带应用版本、构建哈希与操作系统信息，`client_id` 取自 `node-machine-id` 生成的设备指纹，不含可直接识别身份的个人信息 `packages/ui/src/main/utils/gtag/index.ts:55-81`、`packages/ui/src/main/utils/gtag/Analytics.ts:28-30`。惟当前仓库源码中的 `MEASUREMENT_ID` / `API_SECRET` 仍是占位符 `packages/ui/src/main/utils/gtag/Analytics.ts:7-8`，未在构建期注入真实凭据时该上报并不会真正送达 GA（埋点体系见 [12.5](#sec-12-5)）。

**开发者本地运行**（详见 [14 开发与构建指南](#sec-14)）：

```bash
pnpm install                 # 必须用 pnpm，勿用 npm/yarn
pnpm start                   # 运行 CLI 主程序（守护模式）
```

`pnpm start` 等价于 `node ./packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs` `package.json:8-10`。

**Sources:** `README.md:123-148`, `package.json:8-10`, `CLAUDE.md`

---

<a id="sec-2"></a>

## 2 架构（Architecture）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs](packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs)
- [packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs](packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs)
- [packages/run-core-of-geek-auto-start-chat-with-boss/enums.mjs](packages/run-core-of-geek-auto-start-chat-with-boss/enums.mjs)
- [packages/ui/src/main/index.ts](packages/ui/src/main/index.ts)
- [packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts](packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts)
- [packages/ui/src/main/features/run-common.ts](packages/ui/src/main/features/run-common.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts)
- [packages/ui/src/main/flow/LAUNCH_DAEMON.ts](packages/ui/src/main/flow/LAUNCH_DAEMON.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts)
- [packages/pm/daemon.js](packages/pm/daemon.js)
- [packages/ui/src/common/enums/auto-start-chat.ts](packages/ui/src/common/enums/auto-start-chat.ts)
- [packages/geek-auto-start-chat-with-boss/index.mjs](packages/geek-auto-start-chat-with-boss/index.mjs)

</details>

本项目有两条并行的运行形态，它们**共享同一份自动化核心** `mainLoop`（位于 `packages/geek-auto-start-chat-with-boss/index.mjs`），但用不同的进程编排、插件集合与 tapable 钩子注册表把核心「装配」起来：

1. **纯 CLI 脚本形态** —— `pnpm start` 启动 `daemon-main.mjs`，它以子进程方式拉起 `main.mjs`，后者装配钩子/插件并循环调用 `mainLoop` `daemon-main.mjs:16-51`、`main.mjs:43-91`。
2. **Electron 桌面应用形态** —— `packages/ui` 编译出的可执行文件按 `--mode` 参数自我分裂成多个进程角色（UI / 守护进程 / worker），worker 进程动态 `import` 同一个 `index.mjs` 并调用 `mainLoop` `packages/ui/src/main/index.ts:28-94`、`packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:95-131`。

本节先给出两种形态的总体结构，再拆解贯穿全局的三个横切机制：**tapable 钩子/插件系统**（[2.2](#sec-2-2)）、**Electron 三进程模型与守护进程 IPC**（[2.3](#sec-2-3)、[2.4](#sec-2-4)）、**错误退出码与重启策略**（[2.5](#sec-2-5)）。CLI 主入口自身的逐行编排见 [3](#sec-3)；核心自动化循环见 [4](#sec-4)。

```mermaid
graph TB
    subgraph CLI["CLI 脚本形态"]
        DM["daemon-main.mjs<br/>runWithDaemon()"]
        MM["main.mjs<br/>main()"]
        DM -->|"childProcess.spawn(node)"| MM
    end
    subgraph Electron["Electron 应用形态"]
        IDX["src/main/index.ts<br/>按 --mode 分发"]
        UIROLE["UI 进程<br/>openSettingWindow()"]
        DAEMON["守护进程<br/>pm/daemon.js"]
        WORKER["worker 进程<br/>GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN"]
        IDX --> UIROLE
        IDX -->|"--mode=launchDaemon"| DAEMON
        IDX -->|"--mode=geekAutoStartWithBossMain"| WORKER
        UIROLE -->|"launchDaemon()"| DAEMON
        DAEMON -->|"start-worker → spawn"| WORKER
    end
    CORE["mainLoop() / initPuppeteer()<br/>geek-auto-start-chat-with-boss/index.mjs"]
    MM --> CORE
    WORKER --> CORE
    HOOKS{{"tapable hooks<br/>SyncHook / AsyncSeriesHook"}}
    CORE -.emit.-> HOOKS
    HOOKS -.tap.-> SQLITE[("SqlitePlugin<br/>sqlite-plugin")]
    HOOKS -.tap.-> DING["DingtalkPlugin"]
    HOOKS -.tap.-> BROWSER["Puppeteer → zhipin.com"]
    CORE --> BROWSER
```

**Sources:** `daemon-main.mjs:16-51`, `main.mjs:43-91`, `packages/ui/src/main/index.ts:28-94`, `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:95-131`

---

<a id="sec-2-1"></a>

### 2.1 两种运行形态与共享核心

自动化核心 `packages/geek-auto-start-chat-with-boss/index.mjs` 对外导出四个关键符号：`initPuppeteer`（装配 puppeteer-extra 插件栈并返回浏览器工厂）`index.mjs:91-114`、`mainLoop`（主循环）`index.mjs:1697`、`closeBrowserWindow`（关闭浏览器）`index.mjs:1744`、`autoStartChatEventBus`（模块级事件总线）`index.mjs:82`。这四者被 CLI 与 Electron 两条路径以**几乎相同的方式**消费：先 `initPuppeteer()`，再在 `while (true)` 中反复 `await mainLoop(hooks)`，并按抛出的错误消息映射到退出码。

差异在于**装配层**：谁创建钩子、注册哪些插件、用什么进程模型承载。下表对比两条路径：

| 维度 | CLI 路径 | Electron worker 路径 |
| :--- | :--- | :--- |
| 入口文件 | `main.mjs` | `flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts` |
| 进程模型 | `daemon-main.mjs` 直接 spawn 子进程 | UI → 守护进程 → worker 三级 |
| 注册插件 | Dingtalk、Sqlite `main.mjs:38-41` | Dingtalk、Sqlite、Gtag、CookieInvalidHandle `.../index.ts:41-47` |
| 钩子注册表 | 15 个，含 `daemonInitialized` `main.mjs:48-64` | 16 个，含 `jobMarkedAsNotSuit`、`jobDetailIsGetFromRecommendList`，无 `daemonInitialized` `.../index.ts:104-121` |
| 浏览器可执行文件 | 依赖环境/默认查找 | 先 `getLastUsedAndAvailableBrowser()`，缺失则走浏览器助手 `.../index.ts:52-94` |
| 错误上报 | `console.error` | Electron `dialog` + 通过守护进程转发到 GUI `.../index.ts:135-139`、`67-93` |

**Sources:** `index.mjs:82-114`, `index.mjs:1697-1760`, `main.mjs:43-91`, `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:41-168`

---

<a id="sec-2-2"></a>

### 2.2 tapable 钩子与插件机制

项目用 [tapable](https://github.com/webpack/tapable)（webpack 同款钩子库）把「自动化核心」与「周边功能（持久化、通知、埋点、Cookie 失效处理）」解耦。装配方在启动时创建一个 `hooks` 对象（值为 `SyncHook` / `AsyncSeriesHook` 实例），把它交给各插件的 `apply(hooks)` 注册回调，再传入 `mainLoop(hooks)`；核心在关键节点用 `hooks.xxx.call(...)` / `hooks.xxx.promise(...)` / `callAsync(...)` 触发 `main.mjs:38-41`、`main.mjs:48-69`。

CLI 路径注册的钩子集合（`main.mjs:48-64`）：

| 钩子 | 类型 | 触发时机 |
| :--- | :--- | :--- |
| `daemonInitialized` | AsyncSeriesHook | 插件装配完成、进入主循环前 `main.mjs:66` |
| `puppeteerLaunched` | SyncHook(browser) | 浏览器启动后 |
| `pageGotten` / `pageLoaded` | SyncHook | 拿到页面 / 页面加载完成 |
| `cookieWillSet` | SyncHook(cookies) | 设置 Cookie 前 |
| `userInfoResponse` | AsyncSeriesHook(userInfo) | 抓到登录用户信息 |
| `mainFlowWillLaunch` | AsyncSeriesHook(args) | 主流程即将启动 |
| `newChatWillStartup` / `newChatStartup` | AsyncSeriesHook | 开聊前 / 开聊后 |
| `noPositionFoundForCurrentJob` / `noPositionFoundAfterTraverseAllJob` | SyncHook | 当前来源无职位 / 遍历完所有来源仍无职位 |
| `errorEncounter` | SyncHook(errorInfo) | 捕获错误 |
| `encounterEmptyRecommendJobList` | AsyncSeriesHook(args) | 推荐列表为空 |
| `sageTimeEnter` / `sageTimeExit` | AsyncSeriesHook(args) | 进入/退出休整期（sage time） |

> **注 —— 两套钩子注册表存在分歧，CLI 路径缺少 `jobMarkedAsNotSuit`**：核心 `index.mjs` 在「标记职位不合适」时会调用 `await hooks.jobMarkedAsNotSuit.promise(...)`（如 `index.mjs:1161`、`index.mjs:1181` 等十余处），且**未使用可选链**。但 CLI 路径的 `main.mjs:48-64` 并未声明 `jobMarkedAsNotSuit`（也没有 `jobDetailIsGetFromRecommendList`）；只有 Electron worker 路径 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:104-121` 声明了这两个钩子。这意味着 CLI 路径一旦走到标记不合适分支，`hooks.jobMarkedAsNotSuit` 为 `undefined`、`.promise` 会抛 `TypeError`。不过核心中这 12 处调用**全部包裹在 `try/catch` 内** `index.mjs:1160-1408`（ON_LOCAL 分支为空 `catch {}`，ON_BOSS 分支仅 `console.log(err)`），因此该 TypeError 会被就地吞掉、**不会导致进程崩溃**；其实际后果是「标记不合适」在 CLI 形态下**静默不落库**（ON_LOCAL 分支完全无声，ON_BOSS 分支的页面点击已完成、仅数据库持久化被跳过）。此外 `cookieWillSet` 在 CLI 中是 `SyncHook`、在 worker 中是 `AsyncSeriesHook`，`daemonInitialized` 仅存在于 CLI。**结论：Electron worker 路径是当前主力且更完整的装配；纯 CLI 路径已与核心的钩子契约脱节，属于半失修状态——运行完整开聊流程时不会崩溃，但会静默丢失「标记不合适」等持久化，功能不完整。** 精确的钩子↔落库映射见 [10](#sec-10)。

**Sources:** `main.mjs:38-69`, `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:41-122`, `index.mjs:1161-1181`

---

<a id="sec-2-3"></a>

### 2.3 Electron 三进程模型：UI / 守护进程 / worker

Electron 形态下，同一个可执行文件（`process.argv[0]`）按 `--mode` 反复自我 spawn，形成三种进程角色 `packages/ui/src/main/index.ts:26-94`：

- **UI 进程**（默认分支，`globalThis.GEEKGEEKRUN_PROCESS_ROLE = 'ui'`）：`launchDaemon()` 后 `openSettingWindow()`，承载所有渲染进程窗口 `packages/ui/src/main/index.ts:85-91`。
- **守护进程（daemon）**（`--mode=launchDaemon`）：`await import('@geekgeekrun/pm/daemon.js')`，即 `pm` 包的进程管理器 `packages/ui/src/main/flow/LAUNCH_DAEMON.ts:1-3`。
- **worker 进程**（`--mode=geekAutoStartWithBossMain` / `readNoReplyAutoReminderMain` 等内部模式）：真正执行 Puppeteer 自动化，运行结束通过守护进程把状态回传 UI `packages/ui/src/main/index.ts:31-59`。

启动链路：UI 进程调用 `launchDaemon()`，先确保一个持久化的管道名 `ipc-pipe-name`（存于 storage 文件），尝试 `connectToDaemon()`；连不上则 `spawn(process.argv[0], ['--mode=launchDaemon'], { detached, stdio: [...,'pipe'] })` 拉起守护进程，并通过 fd 3 上的 `DAEMON_READY` / `DAEMON_FATAL` 握手确认；若端口/管道冲突则换名重试一次 `launch-daemon.ts:10-92`。用户点击「开始自动开聊」后，UI 侧 `runCommon({ mode })` 向守护进程发送 `start-worker`，由守护进程 spawn worker 子进程 `run-common.ts:6-74`。

```mermaid
sequenceDiagram
    participant UI as "UI 进程<br/>index.ts (role=ui)"
    participant DAE as "守护进程<br/>pm/daemon.js"
    participant WK as "worker 进程<br/>GEEK_AUTO_START..._MAIN"
    UI->>UI: "launchDaemon() → ensureIpcPipeName()"
    UI->>DAE: "connectToDaemon() 失败 → spawn(--mode=launchDaemon)"
    DAE->>DAE: "server.listen(namedPipe/sock)"
    DAE-->>UI: "fd3: {type: DAEMON_READY}"
    UI->>DAE: "connectToDaemon() 成功"
    UI->>DAE: "user-process-register / get-status"
    UI->>DAE: "start-worker {workerId, command, args, env}"
    DAE->>WK: "spawn(electron, --mode=...Main --run-record-id)"
    WK->>DAE: "connectToDaemon() + ping"
    WK->>DAE: "worker-to-gui-message (prerequisite-step-by-step-check)"
    DAE-->>UI: "broadcastToGUI(worker-to-gui-message)"
    WK->>WK: "initPuppeteer() + while(true) mainLoop(hooks)"
    WK-->>DAE: "worker-screenshot / worker-to-gui-message"
    DAE-->>UI: "broadcast status / worker-exited"
```

worker 进程在启动时还会 `attachListenerForKillSelfOnParentExited()`，并监听 `process.on('disconnect')` 以在父进程消失时自杀，避免僵尸进程 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:98-101`、`201`。进程管理与 IPC 的完整细节见 [11](#sec-11)。

**Sources:** `packages/ui/src/main/index.ts:26-94`, `launch-daemon.ts:10-92`, `packages/ui/src/main/flow/LAUNCH_DAEMON.ts:1-3`, `run-common.ts:6-74`, `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:171-201`

---

<a id="sec-2-4"></a>

### 2.4 守护进程 IPC 协议

守护进程 `pm/daemon.js` 是一个 `net` 服务器，监听平台相关的 IPC 端点：Windows 用命名管道 `\\.\pipe\<name>`，其它平台用 `tmpdir()` 下的 `.sock` 文件 `packages/pm/daemon.js:35-43`、`connect-to-daemon.ts:12-18`。所有消息为 **JSONL**（每行一个 JSON），用 `split2` 按行切分以规避 TCP 分包 `packages/pm/daemon.js:52-75`。

请求/响应通过 `_callbackUuid` 配对：发送方 `sendToDaemon(msg, { needCallback: true })` 生成 UUID 并在 `waitForCallbackTaskMap` 中挂起 Promise，守护进程在响应里回带同一 UUID 触发 resolve `connect-to-daemon.ts:99-131`。守护进程识别的消息类型见下表：

| 消息 `type` | 方向 | 作用 | 引用 |
| :--- | :--- | :--- | :--- |
| `ping` / `pong` | 双向 | 连通性探测 | `daemon.js:108-114` |
| `user-process-register` | GUI→daemon | 注册为 GUI 客户端，接收广播 | `daemon.js:115-125` |
| `start-worker` | GUI→daemon | 按 `{workerId, command, args, env}` 启动 worker | `daemon.js:186-220` |
| `stop-worker` | GUI→daemon | 停止指定 worker（加入停止集合防竞态） | `daemon.js:222-230` |
| `get-status` | GUI→daemon | 拉取所有 worker 状态（含最新截图） | `daemon.js:232-239` |
| `check-should-exit` | worker→daemon | worker 询问是否应退出 | `daemon.js:131-144` |
| `worker-to-gui-message` | worker→daemon→GUI | 转发 worker 消息（如前置检查步骤状态） | `daemon.js:145-171` |
| `worker-screenshot` | worker→daemon | 缓存 worker 最新截图供 `get-status` 使用 | `daemon.js:172-183` |

守护进程启动成功后向 fd 3 写 `DAEMON_READY`，失败写 `DAEMON_FATAL` `packages/pm/daemon.js:463-484`；收到 `SIGTERM`/`SIGINT` 时逐个 `kill` 所有 worker 再关闭服务器 `packages/pm/daemon.js:487-507`。

**Sources:** `packages/pm/daemon.js:35-245`, `packages/pm/daemon.js:463-507`, `connect-to-daemon.ts:12-131`

---

<a id="sec-2-5"></a>

### 2.5 错误退出码与重启策略

自动化流程用**进程退出码**表达失败原因。CLI 与 UI 各维护一份枚举，二者基本一致，但 UI 版多一个 `LLM_UNAVAILABLE = 86`：

| 名称 | 码 | 含义 | CLI `enums.mjs` | UI `auto-start-chat.ts` |
| :--- | :--- | :--- | :--- | :--- |
| `NORMAL` | 0 | 正常 | ✓ | ✓ |
| `COOKIE_INVALID` | 81 | 无有效 Cookie | ✓ | ✓ |
| `LOGIN_STATUS_INVALID` | 82 | 登录状态失效 | ✓ | ✓ |
| `ERR_INTERNET_DISCONNECTED` | 83 | 断网 | ✓ | ✓ |
| `ACCESS_IS_DENIED` | 84 | 访问被拒 | ✓ | ✓ |
| `PUPPETEER_IS_NOT_EXECUTABLE` | 85 | 浏览器不可用 | ✓ | ✓ |
| `LLM_UNAVAILABLE` | 86 | 大模型不可用 | ✗ | ✓ |

**Sources:** `enums.mjs:1-17`, `packages/ui/src/common/enums/auto-start-chat.ts:1-9`

CLI 路径：`daemon-main.mjs` 若子进程以枚举内的错误码退出则**不重启**、直接透传退出；否则视为「未捕获的内部错误」，等待 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`（默认 5000ms）后重启 `daemon-main.mjs:32-49`、`daemon-main.mjs:7-14`。`main.mjs` 内层则用 `while (true)` 捕获 `mainLoop` 抛错，按错误消息匹配到 `LOGIN_STATUS_INVALID` / `ERR_INTERNET_DISCONNECTED` / `ACCESS_IS_DENIED` 时 `process.exit(对应码)`，其余错误关闭浏览器后延时重启 `main.mjs:67-90`。

Electron worker 路径：worker 用 `app.exit(code)` / `process.exit(code)` 退出；守护进程按 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 环境变量决定是否自动重启（默认 `{0}`，另由 `runCommon` 追加 `85, 82, 86`——即浏览器不可用、登录失效、大模型不可用三种为**终态不重启**），其余码延时 2000ms 重启 `run-common.ts:36-43`、`packages/pm/daemon.js:248-338`。

**Sources:** `daemon-main.mjs:7-49`, `main.mjs:67-90`, `run-common.ts:36-43`, `packages/pm/daemon.js:248-338`

---

<a id="sec-2-6"></a>

### 2.6 数据流与持久化概览

自动化过程中的所有结构化数据（登录用户、公司/职位/BOSS 信息及其变更日志、开聊记录、标记不合适记录、LLM 用量、聊天消息等）经 tapable 钩子交由 `SqlitePlugin` 落入本地 SQLite 数据库 `main.mjs:40`、`packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:43`。数据库路径由 `getPublicDbFilePath()` 决定，实际文件名为 `public.db`（位于运行时存储目录下，已 gitignore）`packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:253-254`；目录布局详见 [9 配置系统](#sec-9)。

在 UI 进程侧，读取库中数据（职位库、公司库、BOSS 库、开聊记录等页面）走的是**独立 worker 线程 + better-sqlite3** 的只读通道，避免阻塞主进程，见 [10](#sec-10) 与 [11](#sec-11)。配置与存储文件（`config/*.json`、`boss-cookies.json` 等）的初始化与读写见 [9 配置系统](#sec-9)。

```mermaid
graph LR
    CORE["mainLoop()<br/>index.mjs"] -->|"hooks.*.promise()"| SP["SqlitePlugin<br/>sqlite-plugin/src/index.ts"]
    SP -->|"TypeORM + better-sqlite3"| DB[("public.db<br/>运行时存储目录")]
    UIW["UI 只读查询<br/>OPEN_SETTING_WINDOW/utils/db"] -->|"worker_threads"| DB
    CORE -->|"读/写"| CFG[("~/.geekgeekrun/config/*.json<br/>storage/*.json")]
```

**Sources:** `main.mjs:40`, `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:43`, `packages/geek-auto-start-chat-with-boss/index.mjs:14`

---

<a id="sec-3"></a>

## 3 CLI 主入口与守护进程（run-core-of-geek-auto-start-chat-with-boss）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs](packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs)
- [packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs](packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs)
- [packages/run-core-of-geek-auto-start-chat-with-boss/enums.mjs](packages/run-core-of-geek-auto-start-chat-with-boss/enums.mjs)
- [packages/run-core-of-geek-auto-start-chat-with-boss/package.json](packages/run-core-of-geek-auto-start-chat-with-boss/package.json)

</details>

`run-core-of-geek-auto-start-chat-with-boss` 是**纯 CLI 形态的主入口包**。它自己不含自动化逻辑，只负责两件事：进程编排（守护+自动重启）与核心装配（创建钩子、注册插件、驱动主循环）。根 `package.json` 的 `pnpm start` 即指向本包的 `daemon-main.mjs` `package.json:8-10`。

本包共两层进程：外层 `daemon-main.mjs`（守护），内层 `main.mjs`（单次运行）。整体的进程模型、钩子机制、退出码策略已在 [2 架构](#sec-2) 给出全局视角；本节聚焦这两个文件的具体编排，并逐行解读。核心 `mainLoop` 的内部逻辑见 [4 自动开聊核心](#sec-4)。

```mermaid
graph TB
    START["pnpm start"] --> DM["daemon-main.mjs<br/>runWithDaemon()"]
    DM -->|"childProcess.spawn('node', ['main.mjs'])"| MM["main.mjs 子进程"]
    MM -->|"exit(错误码∈枚举)"| STOP["透传退出，不重启"]
    MM -->|"exit(其它码/崩溃)"| RESTART["sleep(rerunInterval) 后重启"]
    RESTART --> DM
    MM --> INIT["initPlugins(hooks)<br/>Dingtalk + Sqlite"]
    INIT --> LOOP["while(true) mainLoop(hooks)"]
```

**Sources:** `package.json:8-10`, `daemon-main.mjs:16-51`, `main.mjs:43-91`

---

<a id="sec-3-1"></a>

### 3.1 守护进程编排（daemon-main.mjs）

`daemon-main.mjs` 用 `childProcess.spawn('node', [main.mjs])` 拉起单次运行进程，`stdio` 配置为 `['inherit', 'inherit', 'inherit', 'pipe', 'ipc']`——即标准流继承父进程、额外开一个 fd 3 管道与一个 IPC 通道 `daemon-main.mjs:16-30`。子进程退出时：若退出码命中 `AUTO_CHAT_ERROR_EXIT_CODE` 枚举内的数值（如 81~85），打印原因并**原样透传退出**，不再重启；否则视作未捕获的内部错误，`await sleep(rerunInterval)` 后递归调用 `runWithDaemon()` 重启 `daemon-main.mjs:32-48`。

重启间隔来自环境变量 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`，非数字时回落到 5000ms，并原样通过 `env` 透传给子进程 `daemon-main.mjs:7-14`、`daemon-main.mjs:25-28`。

**Sources:** `daemon-main.mjs:7-51`

---

<a id="sec-3-2"></a>

### 3.2 单次运行装配（main.mjs）

`main.mjs` 是核心的**装配层**。启动即读取存储文件 `boss-cookies.json` 与配置 `dingtalk.json` `main.mjs:35-36`；若无任何 Cookie 则以 `COOKIE_INVALID`（81）退出 `main.mjs:44-47`。随后创建 15 个 tapable 钩子（见 [2.2](#sec-2-2) 的钩子表）`main.mjs:48-64`，通过 `initPlugins(hooks)` 注册 `DingtalkPlugin` 与 `SqlitePlugin` `main.mjs:38-41`、`main.mjs:65`，`await hooks.daemonInitialized.callAsync()` 后进入 `while (true)` 主循环 `main.mjs:66-90`。

`process.on('disconnect')` 监听父进程 IPC 断开并退出，保证守护进程消失时子进程不残留 `main.mjs:31-33`。

> **注 —— CLI 装配已与核心钩子契约脱节**：如 [2.2](#sec-2-2) 所述，`main.mjs:48-64` 的钩子集合缺少核心 `index.mjs` 实际会触发的 `jobMarkedAsNotSuit`（无可选链调用），因此纯 CLI 形态跑到「标记不合适」分支时会抛 `TypeError`；但该异常被核心内的 `try/catch` 就地吞掉（`index.mjs:1160-1408`），**不致崩溃**，实际表现为「标记不合适」**静默不落库**（详见 [2.2](#sec-2-2)）。日常分发以 Electron 形态为主（见 [12](#sec-12)），本包更接近历史/备用入口。

**Sources:** `main.mjs:31-91`

---

<a id="sec-3-3"></a>

### 3.3 逐行解读：daemon-main.mjs

**第 7–15 行 —— 重启间隔与 `__dirname`**

```javascript
7   const rerunInterval = (() => {
8     let v = Number(process.env.MAIN_BOSSGEEKGO_RERUN_INTERVAL)
9     if (isNaN(v)) {
10      v = 5000
11    }
12
13    return v
14  })()
15  const __dirname = url.fileURLToPath(new URL('.', import.meta.url))
```

用 IIFE 把环境变量解析为数字并做 `NaN` 回落，避免把非法值传进 `setTimeout`/`sleep`。第 15 行是 ESM 下重建 `__dirname` 的惯用法——ESM 没有 CommonJS 的 `__dirname`，须用 `import.meta.url` 还原，用于拼接兄弟文件 `main.mjs` 的绝对路径。

**第 16–30 行 —— 以子进程方式拉起 main.mjs**

```javascript
16  function runWithDaemon () {
17    const subProcessOfCore = childProcess.spawn(
18      `node`,
19      [path.join(
20        __dirname,
21        'main.mjs'
22      )],
23      {
24        stdio: ['inherit', 'inherit', 'inherit', 'pipe', 'ipc'],
25        env: {
26          ...process.env,
27          MAIN_BOSSGEEKGO_RERUN_INTERVAL: rerunInterval
28        }
29      }
30    )
```

关键在 `stdio` 的五个槽位：前三个 `inherit` 让子进程直接复用父进程的 stdin/stdout/stderr（日志直达终端）；第 4 槽 `'pipe'` 预留 fd 3（与 Electron 形态下守护进程用 fd 3 做握手一致，见 [2.4](#sec-2-4)，此处 CLI 并未实际读取）；第 5 槽 `'ipc'` 建立 Node IPC 通道，使子进程能感知父进程断开（对应 `main.mjs:31` 的 `disconnect`）。`env` 显式把归一化后的 `rerunInterval` 传下去，保证两层用同一间隔。

**第 32–48 行 —— 退出分类与重启**

```javascript
32    subProcessOfCore.once(
33      'exit',
34      async (exitCode) => {
35        if (
36          [
37            ...Object.values(AUTO_CHAT_ERROR_EXIT_CODE)
38          ].filter(it => typeof it === 'number').includes(exitCode)
39        ) {
40          console.log(`[Run core daemon] Child process exit with reason ${AUTO_CHAT_ERROR_EXIT_CODE[exitCode]}.`)
41          process.exit(exitCode)
42          return
43        }
44        console.log(`[Run core daemon] Child process exit with code ${exitCode}, an internal error may not be caught, and will be restarted in ${rerunInterval}ms.`)
45        await sleep(rerunInterval)
46        runWithDaemon()
47      }
48    )
```

`AUTO_CHAT_ERROR_EXIT_CODE` 是「双向枚举」（既能 `名称→码` 也能 `码→名称`，见 [3.4 之后的 enums 解读]与 `enums.mjs`）。第 37–38 行用 `Object.values(...).filter(typeof === 'number')` 只取数值码，判断本次退出码是否为「已知的、有意义的失败码」。是则打印可读原因并透传退出（把决定权交给更外层，如 Electron 守护进程或用户），**不重启**；否则认为是未预期崩溃，延时后 `runWithDaemon()` 递归重启。用 `once` 而非 `on` 确保一次退出只触发一次处理。

**第 51 行 —— 首次启动**

```javascript
51  runWithDaemon()
```

模块加载即自启动，无导出——本文件是可执行入口而非库。

**整体脉络**：`daemon-main.mjs` 是一个极简的「监督者」：spawn → 等待 exit → 按码分类（已知失败码透传退出、未知崩溃延时重启）→ 递归。它不理解任何业务，只保证「除非是有意义的失败，否则核心进程永远活着」。

**Sources:** `daemon-main.mjs:7-51`, `enums.mjs:1-17`

---

<a id="sec-3-4"></a>

### 3.4 逐行解读：main.mjs

**第 35–41 行 —— 读取凭据/配置与插件工厂**

```javascript
35  const bossCookies = readStorageFile('boss-cookies.json')
36  const { groupRobotAccessToken: dingTalkAccessToken } = readConfigFile('dingtalk.json')
37
38  const initPlugins = (hooks) => {
39    new DingtalkPlugin(dingTalkAccessToken).apply(hooks)
40    new SqlitePlugin(getPublicDbFilePath()).apply(hooks)
41  }
```

模块级同步读取 Cookie 与钉钉 token（`readStorageFile`/`readConfigFile` 见 [9 配置系统](#sec-9)）。`initPlugins` 把「钩子对象」交给两个插件：`DingtalkPlugin`（通知，见 [8](#sec-8)）与 `SqlitePlugin`（持久化，见 [10](#sec-10)）。插件通过 `apply(hooks)` 在各钩子上 `tap` 回调——这是核心与周边解耦的关键。

**第 43–66 行 —— Cookie 守卫、钩子注册表与装配**

```javascript
43  const main = async () => {
44    if (!bossCookies?.length) {
45      console.error('There is no cookies. You can save a copy with EditThisCookie extension.')
46      process.exit(AUTO_CHAT_ERROR_EXIT_CODE.COOKIE_INVALID)
47    }
48    const hooks = {
49      daemonInitialized: new AsyncSeriesHook(),
50      puppeteerLaunched: new SyncHook(['browser']),
...
63      sageTimeExit: new AsyncSeriesHook(['args'])
64    }
65    initPlugins(hooks)
66    await hooks.daemonInitialized.callAsync()
```

第 44–47 行是「无 Cookie 即快速失败」的守卫：`process.exit(81)` 让守护层识别为 `COOKIE_INVALID` 并停止重启（重启也无济于事）。第 48–64 行按名字建立钩子注册表，`SyncHook`/`AsyncSeriesHook` 的选择取决于回调是否需要异步串行等待。第 66 行触发 `daemonInitialized`——给插件一个「装配已就绪、可做初始化（如打开数据库连接、跑迁移）」的时机。

> **注**：如 [2.2](#sec-2-2)，此处的注册表缺少 `jobMarkedAsNotSuit` 等核心实际触发的钩子，是 CLI 与 worker 两条装配路径分歧的根源。

**第 67–90 行 —— 主循环与错误码映射**

```javascript
67    while (true) {
68      try {
69        await mainLoop(hooks)
70      } catch (err) {
71        if (err instanceof Error) {
72          if (err.message.includes('LOGIN_STATUS_INVALID')) {
73            process.exit(AUTO_CHAT_ERROR_EXIT_CODE.LOGIN_STATUS_INVALID)
74            break
75          }
...
84        }
85        closeBrowserWindow?.()
86        console.error(err)
87        console.log(`[Run core main] An internal error is caught, and browser will be restarted in ${rerunInterval}ms.`)
88        await sleep(rerunInterval)
89      }
90    }
```

内层 `while (true)` 是「同一进程内的软重启」：`mainLoop` 正常返回则立刻再跑一轮；抛错时，先按 `err.message` 是否包含特定标记映射到 `LOGIN_STATUS_INVALID`/`ERR_INTERNET_DISCONNECTED`/`ACCESS_IS_DENIED` 并 `process.exit(对应码)`（交给守护层做进程级处理，`break` 其实已不可达但作冗余保护）。非致命错误则 `closeBrowserWindow?.()`（可选链——`mainLoop` 可能尚未创建浏览器）后延时重试。这里体现两级重启的分工：**进程内软重试**处理浏览器闪退等瞬时故障，**进程级重启**（`daemon-main.mjs`）处理更彻底的崩溃。

**第 93–99 行 —— 顶层启动与兜底**

```javascript
93  (async () => {
94    try {
95      await main()
96    } catch(err) {
97      console.error(err)
98    }
99  })()
```

用立即执行的 async 函数承接顶层 `await`，并兜底捕获 `main()` 自身（而非 `mainLoop`）的异常，避免未处理的 Promise rejection 导致静默退出。

**整体脉络**：`main.mjs` 把「一次完整运行」定义为：校验凭据 → 建钩子 → 装插件 → 通知就绪 → 反复跑 `mainLoop`，并把不同故障翻译成分级的退出/重试动作。它是核心 `index.mjs` 在 CLI 世界里的宿主；在 Electron 世界里，等价宿主是 `flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts`（见 [12](#sec-12)），二者结构镜像但钩子/插件集合不同。

**Sources:** `main.mjs:31-99`, `enums.mjs:1-17`

---

<a id="sec-4"></a>

## 4 自动开聊核心（geek-auto-start-chat-with-boss）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/geek-auto-start-chat-with-boss/index.mjs](packages/geek-auto-start-chat-with-boss/index.mjs)
- [packages/geek-auto-start-chat-with-boss/combineCalculator.mjs](packages/geek-auto-start-chat-with-boss/combineCalculator.mjs)
- [packages/geek-auto-start-chat-with-boss/constant.mjs](packages/geek-auto-start-chat-with-boss/constant.mjs)
- [packages/geek-auto-start-chat-with-boss/cityGroup.mjs](packages/geek-auto-start-chat-with-boss/cityGroup.mjs)
- [packages/geek-auto-start-chat-with-boss/sage-time.mjs](packages/geek-auto-start-chat-with-boss/sage-time.mjs)
- [packages/geek-auto-start-chat-with-boss/internal-config/job-filter-conditions-20241002.json](packages/geek-auto-start-chat-with-boss/internal-config/job-filter-conditions-20241002.json)
- [packages/geek-auto-start-chat-with-boss/internal-config/job-filter-industry-filter-exemption-20241002.json](packages/geek-auto-start-chat-with-boss/internal-config/job-filter-industry-filter-exemption-20241002.json)
- [packages/sqlite-plugin/src/enums.ts](packages/sqlite-plugin/src/enums.ts)
- [packages/sqlite-plugin/src/utils/parser.ts](packages/sqlite-plugin/src/utils/parser.ts)
- [packages/utils/number.mjs](packages/utils/number.mjs)

</details>

本节讲解「自动开聊核心」包 `geek-auto-start-chat-with-boss` —— 项目真正与 BOSS直聘页面博弈的地方。它的职责链条是：把用户配置的**职位来源（Job Source）**与**筛选条件（Filter Condition）**展开成一条条待遍历的组合，逐条驱动页面切换来源、设置筛选、滚动加载职位列表，对每个候选职位按六个维度（工作地 / 薪资 / 经验 / 职位名 / 职位类型 / 职位描述，外加 BOSS 活跃度与公司名黑名单）做匹配判定，不匹配的按「标记不合适（Mark as Not Suit）」三级策略处理，匹配的则点击「立即沟通」触发开聊；期间由 sage time（休整期）做节流。

本包只导出纯逻辑与页面驱动，不负责浏览器如何启动、也不负责结果落库或通知：

- `initPuppeteer()`（浏览器启动与反检测插件装配）的实现虽物理上位于本文件，但归 [浏览器自动化与反检测](#sec-7)，本节仅引用不展开。
- `mainLoop(hooks)` 由外层 `main.mjs` / `daemon-main.mjs` 调用并注入全部 `hooks`，编排与守护重启见 [CLI 入口与守护](#sec-3)。
- 登录态失效事件 `LOGIN_STATUS_INVALID`、cookie/localStorage 的读写与会话流程见 [会话与登录](#sec-6)。
- `readConfigFile` / `boss.json` 等配置键的来源与默认值见 [配置系统](#sec-9)。
- 本节反复引用的枚举（`MarkAsNotSuitOp`、`MarkAsNotSuitReason` 等）、`parseSalary`、以及 `hooks.jobMarkedAsNotSuit` / `newChatStartup` 最终写入的实体，属于 [数据模型与持久化](#sec-10)；`hooks` 的钉钉 / GPT 消费方见 [外部集成（LLM 与钉钉）](#sec-8)。

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:1-42`, `packages/geek-auto-start-chat-with-boss/index.mjs:1697-1742`

---

<a id="sec-4-1"></a>

### 4.1 概览与模块装配

#### 目的与范围

`index.mjs` 在被 import 时会先执行一大段**模块级顶层代码**，把静态数据（城市表、内置筛选选项、行业豁免表）预处理成查表结构，并把 `boss.json` / `common-job-condition-config.json` 里的几十个配置项一次性读入、归一化成模块级常量。真正的运行时函数（`mainLoop`、`toRecommendPage` 等）都闭包引用这些常量。理解本包，先理解这段装配。

#### 三张静态查表

模块加载时构造三类查表，供后续「代码 ↔ UI 展示名 / UI 索引」互转：

- **`flattedCityList`**：把 `cityGroup.mjs` 里按首字母分组的城市（`zpData.cityGroup[].cityList[]`）拍平成一维数组，并给每个城市补回 `firstChar`，供设置城市筛选时按首字母定位 `cityGroupData?.zpData?.cityGroup` `packages/geek-auto-start-chat-with-boss/index.mjs:43-52`。`cityGroup.mjs` 本身是一份约 7493 行的静态 JSON 快照（`code:0 / message:"Success"` 的接口响应结构）`packages/geek-auto-start-chat-with-boss/cityGroup.mjs:1-8`。
- **`jobFilterConditionsMapByCode`**：遍历内置选项表 `job-filter-conditions-20241002.json` 的每个数组（`experienceList` / `salaryList` / `degreeList` / `scaleList` 等），建立 `code -> option` 映射 `packages/geek-auto-start-chat-with-boss/index.mjs:54-59`。该 JSON 是薪资、经验、学历、公司规模等**筛选项的取值字典** `packages/geek-auto-start-chat-with-boss/internal-config/job-filter-conditions-20241002.json:24-135`。
- **行业三连映射**：`job-filter-industry-filter-exemption-20241002.json` 是「行业」两级树（顶级类目 + `subLevelModelList` 子行业）`packages/geek-auto-start-chat-with-boss/internal-config/job-filter-industry-filter-exemption-20241002.json:1-326`。代码用一个全局游标 `industryFilterCursorIndex` 顺序遍历所有子行业，同时建立 `byCode` / `byIndex` / `codeToIndex` 三张表 `packages/geek-auto-start-chat-with-boss/index.mjs:61-76`。这里的 **index 就是页面上行业下拉项 `ka="sel-industry-<index>"` 的序号**，因此 `codeToIndex` 是「配置里的行业 code」翻译成「页面点击目标」的关键。

> **注 —— 为何行业要单列一套映射**：其余维度的选项 `ka` 后缀直接等于 `code`（如薪资 `sel-job-rec-salary-405`），唯独行业的 `ka` 后缀是**遍历顺序号**而非 `code`，故必须借助 `industryFilterConditionCodeToIndexMap` 转换 `packages/geek-auto-start-chat-with-boss/index.mjs:63-74`、`packages/geek-auto-start-chat-with-boss/index.mjs:636-641`。

#### 配置归一化

顶层代码把 `boss.json`（可被 `common-job-condition-config.json` 按 `fieldsForUseCommonConfig` 逐字段覆盖）读成一批常量，几个值得注意的归一化：

- **经验值合并**：若用户勾选了 `应届生` 或 `在校生`，统一替换为 BOSS 侧实际使用的 `在校/应届` `packages/geek-auto-start-chat-with-boss/index.mjs:170-180`。
- **正则回填**：老配置只有一个 `expectJobRegExpStr`；若新式三键（`expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr`）全空则用旧值回填三者 `packages/geek-auto-start-chat-with-boss/index.mjs:209-224`；若三者最终仍全空，则强制把匹配逻辑设为 `EVERY`（见 [4.3](#sec-4-3) 的「空正则=恒匹配」陷阱）`packages/geek-auto-start-chat-with-boss/index.mjs:226-234`。
- **活跃度阈值钳制**：`markAsNotActiveSelectedTimeRange` 默认 7，越界则回落 7；若为 0 则把 `jobNotActiveStrategy` 强制为 `NO_OP`（关闭活跃度过滤）`packages/geek-auto-start-chat-with-boss/index.mjs:192-207`。
- **公司黑名单正则**：`blockCompanyNameRegExpStr` 编译为不区分大小写的 `RegExp`，编译失败静默降级为 `null` `packages/geek-auto-start-chat-with-boss/index.mjs:285-302`。
- **三只全局 Set 作为去重记忆**：`blockBossNotNewChat`、`blockBossNotActive`、`blockJobNotSuit` 在整个进程生命周期内累积，用于「本轮已处理过的就别再进详情」`packages/geek-auto-start-chat-with-boss/index.mjs:313-315`。

```mermaid
graph TB
    subgraph "静态数据 static data"
        CG["cityGroup.mjs<br/>城市快照"]
        JFC["job-filter-conditions-*.json<br/>选项字典"]
        IFE["industry-filter-exemption-*.json<br/>行业两级树"]
    end
    subgraph "index.mjs 顶层装配"
        FLAT["flattedCityList<br/>index.mjs:43-52"]
        MAP1["jobFilterConditionsMapByCode<br/>index.mjs:54-59"]
        MAP2["industry*Map（byCode/byIndex/codeToIndex）<br/>index.mjs:61-76"]
        CFG["配置常量（expectXxx / 各 NotMatchStrategy）<br/>index.mjs:116-315"]
    end
    subgraph "运行时函数"
        ML["mainLoop()<br/>index.mjs:1697"]
        TRP["toRecommendPage()<br/>index.mjs:674"]
        SFC["setFilterCondition()<br/>index.mjs:485"]
    end
    CG --> FLAT
    JFC --> MAP1
    IFE --> MAP2
    ML --> TRP
    TRP --> SFC
    FLAT --> SFC
    MAP2 --> SFC
    CFG --> TRP
```

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:43-76`, `packages/geek-auto-start-chat-with-boss/index.mjs:116-315`, `packages/geek-auto-start-chat-with-boss/cityGroup.mjs:1-8`, `packages/geek-auto-start-chat-with-boss/internal-config/job-filter-conditions-20241002.json:24-135`, `packages/geek-auto-start-chat-with-boss/internal-config/job-filter-industry-filter-exemption-20241002.json:1-326`

---

<a id="sec-4-2"></a>

### 4.2 职位来源与筛选条件的组合与遍历

#### 目的与范围

「遍历什么」由两个正交维度决定：**职位来源**（推荐 / 期望 / 搜索）与**筛选条件组合**（城市 / 薪资 / 经验 / 学历 / 行业 / 规模的笛卡尔子集）。本小节讲这两者如何被展开成可迭代序列，以及三层循环如何把它们逐一喂给页面。

#### 职位来源的归一化

`jobSourceList` 被归一化成 `normalizedJobSource`：跳过未启用项、按 `type` 去重；`search` 类型展开其 `children`（每个非空关键词一项）；若最终为空，兜底为一条 `expect` `packages/geek-auto-start-chat-with-boss/index.mjs:236-279`。进入页面后，`toRecommendPage` 把每个来源翻译成带 `getIsCurrentActiveSource()` / `setToActiveSource()` 的 `computedSourceList` 项 —— `recommend` 点推荐 tab、`expect` 展开成多个期望职位 tab、`search` 则清空搜索框重新输入关键词回车 `packages/geek-auto-start-chat-with-boss/index.mjs:713-798`。来源在落库时映射为枚举 `JobSource`（`expect=1 / recommend=2 / search=3`）`packages/sqlite-plugin/src/enums.ts:33-37`。

#### 筛选条件组合：ANY_COMBINE vs STATIC_COMBINE

由 `combineRecommendJobFilterType` 二选一 `packages/geek-auto-start-chat-with-boss/index.mjs:125`、`packages/sqlite-plugin/src/enums.ts:39-42`：

- **`ANY_COMBINE`**：用 `combineFiltersWithConstraintsGenerator(anyCombineRecommendJobFilter)` 惰性生成笛卡尔积。每个维度先各自按约束枚举子集，再六重 `for` 嵌套 `yield` `packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:61-94`。
- **`STATIC_COMBINE`**：用 `formatStaticCombineFilters(staticCombineRecommendJobFilterConditions)` 把用户显式列出的条件去重（按 `getStaticCombineFilterKey` 序列化为 key）后转成 `{cityList, salaryList, ...}` 数组；若一条都没有则兜底一条全空条件 `packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:137-177`。

各维度的组合基数约束（BOSS直聘 UI 的真实限制）：

| 维度 | `combineWithZero` 上下界 | 含义 | 引用 |
| :--- | :--- | :--- | :--- |
| `cityList` | `0..1` | 至多选 1 个城市 | `combineCalculator.mjs:66` |
| `salaryList` | `0..1` | 至多选 1 个薪资档 | `combineCalculator.mjs:67` |
| `experienceList` | `0..length` | 任意子集 | `combineCalculator.mjs:68` |
| `degreeList` | `0..length` | 任意子集 | `combineCalculator.mjs:69` |
| `scaleList` | `0..length` | 任意子集 | `combineCalculator.mjs:70` |
| `industryList` | `0..3` | 至多选 3 个行业 | `combineCalculator.mjs:71` |

`combineWithZero` 有一处关键语义：若数组含 `0`（即「不限」的 code），`0` 不参与组合（被 `filter` 掉），从而「不限」永远单独成立而不与其它值叠加 `packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:40-59`；底层 `combine(arr, min, max)` 用迭代法生成 `[min, max]` 长度的全部组合，`min=0` 时会产出一个空组合 `[]`（即「全不限」）`packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:3-37`。

> **注 —— 复制粘贴的注释错位**：`combineFiltersWithConstraintsGenerator` 与 `calculateTotalCombinations` 中，`cityComb` 那行的行尾注释误写成 `// Salary: 0-1 个`（应为 City）`packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:66`、`packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:111`。仅注释错误，逻辑正确。

#### 把一条组合落到页面：setFilterCondition

`setFilterCondition(selectedFilters)` 用三条平行数组把「逻辑维度」对齐到「页面下拉」：`placeholderTexts`（占位文案）、`optionKaPrefixes`（选项 `ka` 前缀）、`conditionArr`（对应的取值数组）`packages/geek-auto-start-chat-with-boss/index.mjs:495-497`。城市是特例，走 `.city-select-dialog` 弹窗，且分两级定位：先在**热门城市**列表 `ul.city-list-hot li` 里按名称精确匹配 `packages/geek-auto-start-chat-with-boss/index.mjs:551-554`，匹配不到才回退到 `flattedCityList` 查该城市首字母 `firstChar`、点字母索引 `ul.city-char-list` 里对应字母、再在展开的 `.list-select-list a` 里按名称点选 `packages/geek-auto-start-chat-with-boss/index.mjs:555-573`；其余维度走悬停下拉 + 按 `ka` 点选，并先取消「已选但不在本条件内」的项、再补选缺失项（行业需 `code → index` 转换）`packages/geek-auto-start-chat-with-boss/index.mjs:602-667`。

> **注 —— 三条平行数组的顺序对齐**：`placeholderTexts` 为 `[城市, 薪资待遇, 工作经验, 学历要求, 公司行业, 公司规模]`，而 `conditionArr` 为 `[cityList, salaryList, experienceList, degreeList, industryList, scaleList]` —— 注意 `conditionArr` 把 industry 排在 scale **之前**，与 `placeholderTexts` 的「公司行业在公司规模之前」一致，`optionKaPrefixes` 同序 `packages/geek-auto-start-chat-with-boss/index.mjs:495-497`。改动任一数组都必须同步三者，否则维度会错位。

```mermaid
flowchart TD
    A["afterPageLoad while(true)<br/>index.mjs:801"] --> B["按 combineRecommendJobFilterType<br/>选 filterConditions<br/>index.mjs:822-825"]
    B --> C["iterateFilterCondition:<br/>for filterCondition<br/>index.mjs:828"]
    C --> D["findInCurrentFilterCondition:<br/>while(true)<br/>index.mjs:833"]
    D --> E{"是否需跳过空条件？<br/>index.mjs:856-870"}
    E -->|"是"| C
    E -->|"否"| F["切换来源 setToActiveSource<br/>index.mjs:872-893"]
    F --> G["setFilterCondition(filterCondition)<br/>index.mjs:895"]
    G --> H["continueFind：扫列表找开聊目标<br/>index.mjs:1068"]
    H -->|"开聊成功→回到 D 找下一个"| D
    H -->|"抛 CANNOT_FIND→下一条件"| C
    C -->|"for 遍历完"| I{"currentSourceIndex+1<br/>>= 来源数？<br/>index.mjs:1678"}
    I -->|"是"| J["重置 currentSourceIndex=0<br/>刷新推荐页<br/>index.mjs:1683-1688"]
    I -->|"否"| K["currentSourceIndex+=1<br/>index.mjs:1689-1692"]
    J --> A
    K --> A
```

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:236-279`, `packages/geek-auto-start-chat-with-boss/index.mjs:713-798`, `packages/geek-auto-start-chat-with-boss/index.mjs:822-870`, `packages/geek-auto-start-chat-with-boss/index.mjs:485-672`, `packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:40-94`, `packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:137-177`

---

<a id="sec-4-3"></a>

### 4.3 职位匹配的六个维度

#### 目的与范围

对每个候选职位，代码在**两个时机**做匹配：一是列表级预筛（只看列表能拿到的字段：薪资文案、城市），二是进入详情后的完整判定。本小节枚举全部匹配维度、判定函数与对应的「不匹配策略」配置键。

#### 列表级预筛（不进详情即可淘汰）

`updateJobListData()` 在每次刷新列表数据后立即做两件事：

1. **无效薪资淘汰**：对每条职位用 `parseSalary(it.salaryDesc)`，只要解析不出 `low` 或 `high`（如「面议 / 日结 / 兼职 / 实习」这类无 `N-Mk` 结构的文案）就加入 `blockJobNotSuit`，从此不再进入其详情 `packages/geek-auto-start-chat-with-boss/index.mjs:951-957`。`parseSalary` 靠正则 `/([\.\d]+)-([\.\d]+)k/i` 与 `/([\.\d]+)薪/` 抽取区间与月数 `packages/sqlite-plugin/src/utils/parser.ts:40-80`。
2. **NO_OP 维度的城市预淘汰**：当城市 / 经验 / 薪资中任一维度的策略是 `NO_OP`（不进详情、直接跳过）且该维度启用时，把列表里城市不在 `expectCityList` 的职位直接加入 `blockJobNotSuit` `packages/geek-auto-start-chat-with-boss/index.mjs:958-980`。

#### 详情级六维判定

进入详情后，`selectedJobData`（来自列表 vue 的 `currentJob`）与 `targetJobData`（来自 `.job-detail-box` vue 的 `data`）一起参与判定 `packages/geek-auto-start-chat-with-boss/index.mjs:1149-1150`。六个维度各自决定是否往 `notSuitReasonIdToStrategyMap` 里登记一条「原因 → 策略」：

| 维度 | 判定依据 | 判定位置 | 对应「不匹配策略」配置键 |
| :--- | :--- | :--- | :--- |
| 公司名黑名单 `companyName` | `blockCompanyNameRegExp.test(selectedJobData.brandName)` | `index.mjs:1410-1414` | `blockCompanyNameRegMatchStrategy` |
| BOSS 活跃度 `active` | `activeDescList` 索引落入 `markAsNotActiveSelectedTimeRange` 阈值内 | `index.mjs:1420-1432` | `jobNotActiveStrategy` |
| 工作地 `city` | `!expectCityList.includes(selectedJobData.cityName)` | `index.mjs:1433-1437` | `expectCityNotMatchStrategy` |
| 工作经验 `workExp` | `!expectWorkExpList.includes(selectedJobData.jobExperience)` | `index.mjs:1438-1442` | `expectWorkExpNotMatchStrategy` |
| 职位名/类型/描述 `jobDetail` | `!testIfJobTitleOrDescriptionSuit(...)` | `index.mjs:1443-1447` | `jobNotMatchStrategy` |
| 薪资 `salary` | `!checkIfSalarySuit(selectedJobData.salaryDesc)` | `index.mjs:1448-1452` | `expectSalaryNotMatchStrategy` |

**职位名/类型/描述**由导出函数 `testIfJobTitleOrDescriptionSuit(jobInfo, matchLogic)` 判定：分别用 `expectJobNameRegExpStr` / `expectJobTypeRegExpStr` / `expectJobDescRegExpStr` 测试 `jobName` / `positionName` / `postDescription`，再按 `matchLogic` 合并 —— `SOME` 取或、`EVERY`（默认）取与 `packages/geek-auto-start-chat-with-boss/index.mjs:452-483`、`packages/sqlite-plugin/src/enums.ts:28-31`。

> **注 —— 「空正则 = 恒匹配」陷阱**：在 `EVERY` 逻辑下，每个维度的初值是 `true`，只有当对应正则非空时才真正 `test`（`SOME` 逻辑下初值为 `false`）`packages/geek-auto-start-chat-with-boss/index.mjs:453-476`。因此三条正则全空 + `EVERY` ⇒ 恒返回 `true`（永远匹配）。顶层代码正是据此在三者全空时强制 `EVERY`，保证「没填正则」不会把所有职位判为不合适 `packages/geek-auto-start-chat-with-boss/index.mjs:226-234`。

**薪资**由 `checkIfSalarySuit(salaryDesc)` 判定，按 `expectSalaryCalculateWay` 分月薪 / 年包两种口径 `packages/sqlite-plugin/src/enums.ts:23-26`：月薪直接把职位区间 `[low, high]`（单位 K）与期望区间比；年包则把职位区间按 `low/high * 月数 / 10` 折算成「万/年」再比 `packages/geek-auto-start-chat-with-boss/index.mjs:987-1010`。两种口径都用 `hasIntersection` 判区间是否相交，且把 `null` 端点视为 `±Infinity`（即单边无约束）`packages/utils/number.mjs:1-16`。

> **注 —— 年包折算的月数默认取 12**：`checkIfSalarySuit` 在 `ANNUAL_PACKAGE` 口径下用 `salaryDataMonth = salaryData.month || 12`——职位薪资文案里没有「X薪」标注（`parseSalary` 抽不出月数）时按 12 个月折算年包，再乘 `1/10` 换算成「万/年」`packages/geek-auto-start-chat-with-boss/index.mjs:998`、`packages/geek-auto-start-chat-with-boss/index.mjs:1003-1005`。

> **注 —— 薪资未配置时恒相交**：期望上下界都为空时，`ourSalaryInterval` 归一化为 `[-Infinity, Infinity]`，与任何职位区间都相交，`checkIfSalarySuit` 恒真，故薪资维度不会误判 `packages/geek-auto-start-chat-with-boss/index.mjs:989-1008`、`packages/utils/number.mjs:3-15`。

**BOSS 活跃度**用 `constant.mjs` 的 `activeDescList` 做序数比较：该数组从「半年前活跃」（低）到「刚刚活跃」（高）递增，`index 0` 是空串 `packages/geek-auto-start-chat-with-boss/constant.mjs:1-3`。判定时把空的 `activeTimeDesc` 视为「半年前活跃」，再看其索引是否 `> 0 且 <= markAsNotActiveSelectedTimeRange`（默认 7=「本月活跃」），落入即视为「不够活跃」`packages/geek-auto-start-chat-with-boss/index.mjs:1420-1432`。

> **注 —— 活跃度未知按「不活跃」处理**：`activeTimeDesc === ''` 被改写为 `半年前活跃`（索引 1），因此活跃度缺失的 BOSS 会被判为不活跃候选 `packages/geek-auto-start-chat-with-boss/index.mjs:1420-1425`。

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:945-1010`, `packages/geek-auto-start-chat-with-boss/index.mjs:1410-1452`, `packages/geek-auto-start-chat-with-boss/index.mjs:452-483`, `packages/geek-auto-start-chat-with-boss/constant.mjs:1-3`, `packages/sqlite-plugin/src/utils/parser.ts:40-80`, `packages/utils/number.mjs:1-16`

---

<a id="sec-4-4"></a>

### 4.4 标记不合适的三级策略与开聊触发

#### 目的与范围

每个维度的「不匹配」并非立即淘汰，而是携带一个**操作策略** `MarkAsNotSuitOp`：在 BOSS 侧标记、在本地库标记、或什么都不做。多个维度可能同时命中，代码用固定优先级只执行其一，然后重扫列表。本小节讲这套三级策略、其作用域开关，以及匹配成功后的开聊点击链路。

#### MarkAsNotSuitOp 三级

| 值 | 枚举 | 语义 | 引用 |
| :--- | :--- | :--- | :--- |
| 1 | `MARK_AS_NOT_SUIT_ON_BOSS` | 在 BOSS 页面点「不合适」反馈，把职位从推荐流移除 | `enums.ts:13` |
| 2 | `MARK_AS_NOT_SUIT_ON_LOCAL` | 仅在本地库记一笔，不动 BOSS 页面 | `enums.ts:14` |
| 3 | `NO_OP` | 不标记（配合列表级预淘汰跳过） | `enums.ts:15` |

命中原因与策略登记在 `notSuitReasonIdToStrategyMap` 后，**执行顺序固定**：先找策略为 `ON_BOSS` 的原因执行其 handler，否则找 `ON_LOCAL`，再否则找 `NO_OP`；无论哪级，执行完都 `continue continueFind` 回到列表重新找下一个候选（被标记的职位此时已进 block set，会被跳过）`packages/geek-auto-start-chat-with-boss/index.mjs:1456-1475`。

每个原因的 handler（`companyName` / `active` / `city` / `workExp` / `jobDetail` / `salary`）结构一致：先把职位加进对应 block set，然后按该维度策略决定是「仅本地记录」（调 `hooks.jobMarkedAsNotSuit`，`markOp = ON_LOCAL`）还是「BOSS 侧标记」（先过 sage time，再调 `markJobAsNotSuitInRecommendPage(reason)`，`markOp = ON_BOSS`）`packages/geek-auto-start-chat-with-boss/index.mjs:1156-1408`。落库用的原因枚举 `MarkAsNotSuitReason`（`BOSS_INACTIVE=1` … `COMPANY_NAME_NOT_SUIT=7`）见 `packages/sqlite-plugin/src/enums.ts:1-10`。

`markJobAsNotSuitInRecommendPage(reasonCode)` 是 BOSS 侧标记的执行体：点「不合适」按钮 → 等 `negativefeedback/reasons.json` 并缓存 code→文案 → 按 `reasonCode` 在弹窗里择一原因（每种原因有一串**兜底选择链**，如「公司名不合适」优先选含「公司」的项，退而选「面试过/入职过」「重复推荐」「距离」「薪资」）→ 点确认 → 等 `negativefeedback/save.json` 抓回实际提交的 code `packages/geek-auto-start-chat-with-boss/index.mjs:317-450`。

#### 作用域开关：ALL_JOB vs ONLY_COMPANY_MATCHED_JOB

当启用了公司白名单（`targetCompanyList` 非空 ⇒ `enableCompanyAllowList`）时，默认只对**白名单内**的职位进详情。但若某维度把 `strategyScopeOptionWhenMarkJobXxxNotMatch` 设为 `ALL_JOB`，则连白名单外的职位也会进详情以便在 BOSS 侧标记不合适（把它从推荐流清走）`packages/sqlite-plugin/src/enums.ts:18-21`。这一取舍就发生在候选判定函数 `getTempTargetJobIndexToCheckDetail` 里（见 [4.6](#sec-4-6) 逐行解读）`packages/geek-auto-start-chat-with-boss/index.mjs:1011-1067`。

#### 开聊触发

若一个候选走完六维判定后**无任何标记原因**，还要再过两道闸：重测公司白名单与 block set（`enableCompanyAllowList` 下不匹配即跳过）`packages/geek-auto-start-chat-with-boss/index.mjs:1476-1489`；以及「立即沟通」按钮文案校验 —— 按钮 `innerHTML` 必须恰为 `立即沟通`，否则说明已沟通过，加入 `blockBossNotNewChat` 并跳过 `packages/geek-auto-start-chat-with-boss/index.mjs:1490-1494`。两闸皆过才认定为 `targetJobIndex` `packages/geek-auto-start-chat-with-boss/index.mjs:1495`。随后点击按钮，并由 `handleAddFriendResponse` 处理 `friend/add.json` 的各种返回（见 [4.6](#sec-4-6)）`packages/geek-auto-start-chat-with-boss/index.mjs:1521-1645`。

```mermaid
flowchart TD
    A["候选进入详情，六维判定<br/>填 notSuitReasonIdToStrategyMap<br/>index.mjs:1410-1452"] --> B{"有原因策略= ON_BOSS？<br/>index.mjs:1458"}
    B -->|"有"| BOSS["markJobAsNotSuitInRecommendPage<br/>BOSS 侧标记 + jobMarkedAsNotSuit<br/>index.mjs:1459-1462"]
    B -->|"无"| C{"有原因策略= ON_LOCAL？<br/>index.mjs:1464"}
    C -->|"有"| LOCAL["仅本地记录 jobMarkedAsNotSuit<br/>index.mjs:1465-1468"]
    C -->|"无"| D{"有原因策略= NO_OP？<br/>index.mjs:1470"}
    D -->|"有"| NOOP["加入 block set，跳过<br/>index.mjs:1471-1474"]
    D -->|"无"| E{"白名单/blockSet 再校验<br/>index.mjs:1476-1489"}
    BOSS --> RESCAN["continue continueFind<br/>重扫列表"]
    LOCAL --> RESCAN
    NOOP --> RESCAN
    E -->|"不通过"| RESCAN
    E -->|"通过"| F{"按钮文案 === 立即沟通？<br/>index.mjs:1490-1494"}
    F -->|"否"| G["blockBossNotNewChat.add<br/>跳过"]
    F -->|"是"| H["targetJobIndex = 候选<br/>点击开聊<br/>index.mjs:1495-1527"]
    G --> RESCAN
```

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:1156-1475`, `packages/geek-auto-start-chat-with-boss/index.mjs:317-450`, `packages/geek-auto-start-chat-with-boss/index.mjs:1476-1527`, `packages/sqlite-plugin/src/enums.ts:1-21`

---

<a id="sec-4-5"></a>

### 4.5 sage time（休整期）节流

#### 目的与范围

为降低被 BOSS 直聘风控识别的概率，`sage-time.mjs` 提供一个「每做够 N 次关键操作就强制歇一会儿」的节流闸 `waitForSageTimeOrJustContinue`，散布在来源切换、翻页、看详情、标记、开聊等每个关键动作前后。

#### 配置与归一化

模块加载时从 `boss.json` 读三项并归一化：`isSageTimeEnabled`（默认 `true`）、`sageTimeOpTimes`（非法或 `<1` 回落 100）、`sageTimePauseMinute`（非法或 `<0` 回落 15；`=== 0` 则直接关闭休整）`packages/geek-auto-start-chat-with-boss/sage-time.mjs:3-21`。

#### 计数与暂停

`waitForSageTimeOrJustContinue({tag, hooks})` 用两个模块级计数器 `recordedOpCount` / `totalEnabledTimes` 工作：未达阈值时打印日志并 `recordedOpCount++`；一旦 `recordedOpCount > sageTimeOpTimes`，触发 `hooks.sageTimeEnter` → `sleep(sageTimePauseMinute * 60 * 1000)` → `hooks.sageTimeExit`，然后把计数清零 `packages/geek-auto-start-chat-with-boss/sage-time.mjs:25-54`。调用点通过 `tag` 区分场景（`afterJobSourceChosen` / `afterJobListPageFetched` / `afterJobDetailFetched` / `beforeJobNotSuitMarked` / `beforeJobChatStartup` / `beforeJobChatStartupAfterTwiceConfirm`）`packages/geek-auto-start-chat-with-boss/index.mjs:889-892`、`packages/geek-auto-start-chat-with-boss/index.mjs:1516-1519`。

| 配置键 | 默认 | 归一化规则 | 引用 |
| :--- | :--- | :--- | :--- |
| `isSageTimeEnabled` | `true` | `?? true`；`pauseMinute===0` 时强制 `false` | `sage-time.mjs:8,19-21` |
| `sageTimeOpTimes` | 100 | `NaN` 或 `<1` ⇒ 100 | `sage-time.mjs:9-13` |
| `sageTimePauseMinute` | 15 | `NaN` 或 `<0` ⇒ 15 | `sage-time.mjs:14-18` |

> **注 —— 阈值是「严格大于」，实际到第 N+1 次才暂停**：判断条件是 `recordedOpCount > sageTimeOpTimes` 且仅在未触发分支里自增，因此默认要累计到第 101 次调用才真正暂停一次，然后清零重来 `packages/geek-auto-start-chat-with-boss/sage-time.mjs:33-52`。

**Sources:** `packages/geek-auto-start-chat-with-boss/sage-time.mjs:1-54`, `packages/geek-auto-start-chat-with-boss/index.mjs:889-892`, `packages/geek-auto-start-chat-with-boss/index.mjs:1516-1519`

---

<a id="sec-4-6"></a>

### 4.6 逐行解读：packages/geek-auto-start-chat-with-boss/index.mjs

本小节按源码顺序精读 `index.mjs` 中最难的控制流：入口装配、三层遍历骨架、候选判定、三级标记、开聊点击与二次确认。

**第 1697–1712 行 —— mainLoop：入口与浏览器装配**

```javascript
1697  export async function mainLoop (hooks) {
1698    if (!puppeteer) {
1699      await initPuppeteer()
1700    }
1701    try {
1702      browser = await puppeteer.launch({
1703        headless: false,
1704        ignoreHTTPSErrors: true,
1705        defaultViewport: {
1706          width: 1440,
1707          height: 900 - 140,
1708        }
1709      })
1710      hooks.puppeteerLaunched?.call(browser)
1711      page = (await browser.pages())[0]
1712      hooks.pageGotten?.call(page)
```

`mainLoop` 是本包唯一对外的运行入口，由 [CLI 入口与守护](#sec-3) 注入 `hooks` 后调用。它懒初始化 puppeteer（`initPuppeteer` 的插件装配归 [浏览器自动化与反检测](#sec-7)），以**有头**模式（`headless: false`）启动，视口固定 `1440 × 760`。全流程用 `?.call` / `?.promise` 调用 hooks，使得未注入某钩子时静默跳过 —— 这是本包与外层解耦的关键约定。之后设置 cookie（把 `sameSite` 统一改为 `unspecified`）、注入 localStorage，再进入 `toRecommendPage(hooks)` `packages/geek-auto-start-chat-with-boss/index.mjs:1713-1734`。任何异常都会 `closeBrowserWindow()` 关掉浏览器并重新抛出，交由外层守护重启 `packages/geek-auto-start-chat-with-boss/index.mjs:1738-1741`。

**第 703–711 行 —— 登录态校验**

```javascript
703    if (userInfoResponse?.code !== 0) {
704      autoStartChatEventBus.emit('LOGIN_STATUS_INVALID', {
705        userInfoResponse
706      })
707      writeStorageFile('boss-cookies.json', [])
708      throw new Error("LOGIN_STATUS_INVALID")
709    } else {
710      await storeStorage(page).catch(() => void 0)
711    }
```

进入推荐页后，先等 `getUserInfo.json`。一旦 `code !== 0` 即判定登录失效：通过模块级 `autoStartChatEventBus` 广播 `LOGIN_STATUS_INVALID`（供 UI/守护订阅，见 [会话与登录](#sec-6)），**清空** cookie 文件，再抛错让上层重登。校验通过则 `storeStorage` 顺手把最新 cookie/localStorage 落盘 `packages/geek-auto-start-chat-with-boss/index.mjs:1757-1772`。此前还有 403/error 页面检测会抛 `ACCESS_IS_DENIED` `packages/geek-auto-start-chat-with-boss/index.mjs:688-693`。

**第 713–736 行 —— computedSourceList：三类来源的统一抽象**

```javascript
713    const computedSourceList = []
714    for (const source of normalizedJobSource) {
715      switch (source.type) {
716        case 'recommend': {
717          computedSourceList.push({
718            type: source.type,
719            selector: RECOMMEND_JOB_ENTRY_SELECTOR,
720            async getIsCurrentActiveSource () {
...
729            async setToActiveSource() {
730              // not first navigation and should choose a job (except job)
731              // click first expect job
732              const expectJobTabHandler = await page.$(RECOMMEND_JOB_ENTRY_SELECTOR)
733              await expectJobTabHandler.click() // switch to first condition
734            }
735          })
736          continue
```

三种来源被抹平成同一副接口 `{getIsCurrentActiveSource, setToActiveSource}`，使主循环无需关心来源差异。`recommend` 与 `expect` 靠 `constant.mjs` 里的选择器（`RECOMMEND_JOB_ENTRY_SELECTOR` / `USER_SET_EXPECT_JOB_ENTRIES_SELECTOR`）定位 tab `packages/geek-auto-start-chat-with-boss/constant.mjs:5-7`；`expect` 会展开成页面上每个期望职位一项 `packages/geek-auto-start-chat-with-boss/index.mjs:738-767`；`search` 则清空搜索框重输关键词回车 `packages/geek-auto-start-chat-with-boss/index.mjs:768-796`。

**第 802–820 行 —— 每轮循环开头关闭「设置密保」弹窗**

`afterPageLoad` 主循环每一轮的第一件事，是探测并关掉 BOSS 直聘可能弹出的「设置密保」提示框，以免它挡住后续的来源切换与筛选点击：

```javascript
804    try {
805      setSecurityQuestionTipModelProxy = await page.waitForSelector('.dialog-wrap.dialog-account-safe', { timeout: 3 * 1000 })
806    }
807    catch(err) {
808      console.log(`cannot find set security question tip modal, just continue`)
809    }
810    if (
811      setSecurityQuestionTipModelProxy
812    ) {
813      await sleep(1000)
814      setSecurityQuestionTipModelProxy = await page.$('.dialog-wrap.dialog-account-safe')
815      const closeButtonProxy = await setSecurityQuestionTipModelProxy?.$('.close')
816
817      if (setSecurityQuestionTipModelProxy && closeButtonProxy) {
818        await closeButtonProxy.click()
819      }
820    }
```

`waitForSelector` 最多等 3 秒，等不到就 `catch` 掉、打印日志继续 `packages/geek-auto-start-chat-with-boss/index.mjs:802-809`；若确实弹出，`sleep(1000)` 后取其 `.close` 按钮点击关闭 `packages/geek-auto-start-chat-with-boss/index.mjs:810-819`。这是每轮都执行、却容易被忽略的一个页面交互。

**第 856–871 行 —— 空条件跳过**

```javascript
856    if (
857      (
858        combineRecommendJobFilterType === CombineRecommendJobFilterType.STATIC_COMBINE && filterCondition === null
859      )
860      ||
861      (
862        combineRecommendJobFilterType === CombineRecommendJobFilterType.ANY_COMBINE &&
863        isSkipEmptyConditionForCombineRecommendJobFilter &&
864        Object.keys(filterCondition).length &&
865        Object.keys(filterCondition).every(k => !filterCondition[k]?.length)
866      )
867    ) {
868      sleep(4000)
869      continue iterateFilterCondition
870    }
871    expectJobList = await page.evaluate(`document.querySelector('.c-expect-select')?.__vue__?.expectList`)
```

`ANY_COMBINE` 的第一条组合往往是「全不限」，若用户开了 `isSkipEmptyConditionForCombineRecommendJobFilter` 就跳过它。判断用 `Object.keys(...).every(k => !filterCondition[k]?.length)`（所有维度数组皆空）。

> **注 —— STATIC_COMBINE 的 null 分支是死代码**：`filterCondition === null` 永不成立，因为 `formatStaticCombineFilters` 即便在无条件时也返回一条**全空数组的对象**而非 `null` `packages/geek-auto-start-chat-with-boss/index.mjs:858`、`packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:166-176`。

> **注 —— 未 await 的 sleep**：第 868 行 `sleep(4000)` 缺少 `await`，`continue` 会立即执行，这 4 秒并不会真正等待（疑似笔误，影响轻微）`packages/geek-auto-start-chat-with-boss/index.mjs:868`。

**第 951–980 行 —— updateJobListData：列表级预筛**

```javascript
951                // skip invalid salaryData (兼职、日结、实习 etc)
952                jobListData.forEach(it => {
953                  const salaryData = parseSalary(it.salaryDesc)
954                  if (!salaryData.high || !salaryData.low) {
955                    blockJobNotSuit.add(it.encryptJobId)
956                  }
957                })
958                if (
959                  (
960                    expectCityNotMatchStrategy === MarkAsNotSuitOp.NO_OP &&
961                    Array.isArray(expectCityList) &&
962                    expectCityList.length
963                  ) ||
...
973                ) {
974                  console.log(`add job city not suit into blockJobNotSuit set`)
975                  for (const it of jobListData) {
976                    if (!expectCityList.includes(it.cityName)) {
977                      blockJobNotSuit.add(it.encryptJobId)
978                    }
979                  }
980                }
```

这是「能在列表就淘汰的，绝不进详情」的性能优化：无结构化薪资的职位直接拉黑；当城市/经验/薪资任一维度策略为 `NO_OP` 且启用时，把城市不符的职位也提前拉黑。注意这里 block set 用的是列表项字段 `it.encryptJobId` / `it.cityName`。

**第 1011–1067 行 —— getTempTargetJobIndexToCheckDetail：候选判定**

```javascript
1011              function getTempTargetJobIndexToCheckDetail () {
1012                return jobListData.findIndex(it => {
1013                  return !blockBossNotNewChat.has(it.encryptBossId) &&
1014                    !blockBossNotActive.has(it.encryptBossId) &&
1015                    !blockJobNotSuit.has(it.encryptJobId) &&
1016                    (
1017                      (
1018                        enableCompanyAllowList ?
1019                          [...expectCompanySet].find(
1020                            name => it.brandName?.toLowerCase?.()?.includes(name.toLowerCase())
1021                          )
1022                          :
1023                          true
1024                      ) || (
1025                        // enter job detail to mark as not suit for city filter
1026                        (
1027                          Array.isArray(expectCityList) &&
1028                          expectCityList.length &&
1029                          [
1030                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
1031                            MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
1032                          ].includes(expectCityNotMatchStrategy) &&
1033                          strategyScopeOptionWhenMarkJobCityNotMatch === StrategyScopeOptionWhenMarkJobNotMatch.ALL_JOB
1034                        ) ? !expectCityList.includes(it.cityName) : false
1035                      ) || (
...
1064                    )
1065                  })
1066                }
```

这是「进不进详情」的总闸。一个职位成为候选，必须同时满足：不在三只 block set 里；且**要么**命中公司白名单（或白名单未启用），**要么**触发了某个 `ALL_JOB` 作用域的标记需求（城市/经验/薪资/公司名）—— 后者正是 [4.4](#sec-4-4) 所说「即便公司不符，也进详情以便在 BOSS 侧清走」的实现。company 白名单匹配用**子串、不分大小写**的宽松包含 `packages/geek-auto-start-chat-with-boss/index.mjs:1019-1021`。

> **注 —— block set 的 key 疑似不一致（疑似 bug）**：候选判定用 `it.encryptBossId` 查 `blockBossNotNewChat` / `blockBossNotActive` `packages/geek-auto-start-chat-with-boss/index.mjs:1013-1014`，但写入这两个 set 时用的是详情数据的 `targetJobData.jobInfo.encryptUserId` `packages/geek-auto-start-chat-with-boss/index.mjs:1199`、`packages/geek-auto-start-chat-with-boss/index.mjs:1492`、`packages/geek-auto-start-chat-with-boss/index.mjs:1564`。若列表字段 `encryptBossId` 与详情字段 `encryptUserId` 取值不同，去重将失效。类似地，第 1482-1485 行用 `encryptId`（职位 id）去 `blockBossNotActive`（存的是 boss id）里查，几乎不可能命中 `packages/geek-auto-start-chat-with-boss/index.mjs:1482-1485`。无法在静态阅读下确认两字段是否等值，标记为疑点。

**第 1068–1110 行 —— continueFind：滚动翻页与「到底」判定**

`continueFind` 是最内层的翻页扫描循环，正好填在候选判定（1067）与三级标记（1456）之间。当 `getTempTargetJobIndexToCheckDetail()` 在当前已加载列表里找不到候选时，就靠鼠标滚轮下滚触发 BOSS 的下一页加载：

```javascript
1082                  while (
1083                    !requestNextPagePromiseWithResolver &&
1084                    !hasReachLastPage
1085                  ) {
1086                    scrolledHeight += increase
1087                    await page.mouse.wheel({deltaY: increase});
1088                    await sleep(100)
1089                    await requestNextPagePromiseWithResolver?.promise
1090                    hasReachLastPage = await page.evaluate(`
1091                      !(document.querySelector('.page-jobs-main')?.__vue__?.hasMore)
1092                    `)
1093                    if (hasReachLastPage) {
1094                      console.log(`Arrive the terminal of the job list.`)
1095                    }
1096                  }
```

每轮滚动步长 `increase = 40 + Math.floor(30 * Math.random())`（40–69px 随机）`packages/geek-auto-start-chat-with-boss/index.mjs:1080`，`page.mouse.wheel` 逐次下滚、每次 `sleep(100)` 并 `await` 翻页请求 promise，是否到底由列表 vue 的 `hasMore` 标志判定 `packages/geek-auto-start-chat-with-boss/index.mjs:1087-1092`。取到新一页后先过 sage time、`sleep(5000)`、再 `updateJobListData()` 刷新并重算候选 `packages/geek-auto-start-chat-with-boss/index.mjs:1098-1104`；若已到底仍无候选，则 `reject(CANNOT_FIND_EXCEPT_JOB_IN_THIS_FILTER_CONDITION)` 交外层换下一条筛选组合 `packages/geek-auto-start-chat-with-boss/index.mjs:1107-1110`。

**第 1456–1495 行 —— 三级标记与放行**

```javascript
1456                  // #region execute mark logic
1457                  // 1. find the one mark on Boss
1458                  const markOnBossCondition = Object.keys(notSuitReasonIdToStrategyMap).find(k => notSuitReasonIdToStrategyMap[k] === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS)
1459                  if (markOnBossCondition) {
1460                    await notSuitConditionHandleMap[markOnBossCondition]()
1461                    continue continueFind
1462                  }
1463                  // 2. if there is no condition to mark Boss, then find the one mark on local db
1464                  const markOnLocalDbCondition = Object.keys(notSuitReasonIdToStrategyMap).find(k => notSuitReasonIdToStrategyMap[k] === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL)
1465                  if (markOnLocalDbCondition) {
1466                    await notSuitConditionHandleMap[markOnLocalDbCondition]()
1467                    continue continueFind
1468                  }
1469                  // 3.
1470                  const noOpCondition = Object.keys(notSuitReasonIdToStrategyMap).find(k => notSuitReasonIdToStrategyMap[k] === MarkAsNotSuitOp.NO_OP)
1471                  if (noOpCondition) {
1472                    await notSuitConditionHandleMap[noOpCondition]()
1473                    continue continueFind
1474                  }
```

这是三级策略的裁决核心：每轮只处理**一个**原因（BOSS 优先 → 本地 → NO_OP），处理完即 `continue continueFind` 重扫列表。因为被处理的职位已进 block set，重扫时会跳过它、自然找到下一个候选 —— 这保证了「多维度同时不匹配」不会漏标，也不会在一个职位上重复标多次。全部原因都无（六维皆匹配）才继续往下走到放行闸与开聊 `packages/geek-auto-start-chat-with-boss/index.mjs:1476-1495`。

**第 1521–1539 行 —— 开聊点击与 friend/add 响应等待**

```javascript
1521          const startChatButtonInnerHTML = await page.evaluate('document.querySelector(".job-detail-box .op-btn.op-btn-chat")?.innerHTML.trim()')
1522
1523          await hooks.newChatWillStartup?.promise(targetJobData)
1524          const startChatButtonProxy = await page.$('.job-detail-box .op-btn.op-btn-chat')
1525          await sleep(500)
1526          //#region click the chat button
1527          await startChatButtonProxy.click()
...
1530            const addFriendResponse = await page.waitForResponse(
1531              response => {
1532                if (
1533                  response.url().startsWith('https://www.zhipin.com/wapi/zpgeek/friend/add.json') && response.url().includes(`jobId=${targetJobData.jobInfo.encryptId}`)
1534                ) {
1535                  return true
1536                }
1537                return false
1538              }
1539            );
```

点击「立即沟通」后，用 `waitForResponse` 精确匹配 `friend/add.json` 且 URL 带对应 `jobId`，避免误抓到别的职位的加好友响应。若响应体解析失败但页面已跳到 `chat` 页，则抛 `PAGE_JUMPED_TO_CHAT_PAGE`，由外层按「已成功开聊」处理（附带 `hasGoToChatPage` 以便 `goBack` 回列表）`packages/geek-auto-start-chat-with-boss/index.mjs:1541-1554`、`packages/geek-auto-start-chat-with-boss/index.mjs:1636-1645`。

**第 1581–1623 行 —— handleAddFriendResponse：二次确认与配额耗尽**

```javascript
1581          const handleAddFriendResponse = async (res, { hasGoToChatPage = false } = {}) => {
1582            if (res.code === 0) {
1583              await waitAndHandleChatSuccess({ hasGoToChatPage })
1584            }
1585            else if (
1586              res.zpData.bizCode === 1 &&
1587              res.zpData.bizData?.chatRemindDialog?.blockLevel === 0 &&
1588              /剩\d+次沟通机会/.test(res.zpData.bizData?.chatRemindDialog?.content)
1589            ) {
...
1594              const confirmButton = await page.waitForSelector('.chat-block-dialog .chat-block-footer .sure-btn')
1595              await confirmButton.click()
1596              const nextRes = await waitAddFriendResponse()
1597              await handleAddFriendResponse(nextRes)
1598            }
...
1612            else if (
1613              res.zpData.bizCode === 1 &&
1614              res.zpData.bizData?.chatRemindDialog?.blockLevel === 0 &&
1615              (
1616                res.zpData.bizData?.chatRemindDialog?.content === `今日沟通人数已达上限，请明天再试` ||
1617                /明天再来/.test(res.zpData.bizData?.chatRemindDialog?.content)
1618              )
1619            ) {
1620              await storeStorage(page).catch(() => void 0)
1621              throw new Error('STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT')
1622            }
```

BOSS 的加好友接口不是简单成功/失败，而是可能弹「剩 N 次沟通机会」「猎头提醒」等**二次确认弹窗**（`bizCode === 1`）。代码对这两类点确认后**递归**再等一次响应 `packages/geek-auto-start-chat-with-boss/index.mjs:1585-1611`；对「今日沟通人数已达上限 / 明天再来」则抛 `STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT` —— 该错误在外层被捕获后 `sleep` 一小时再重抛；因其消息不含 LOGIN/INTERNET/ACCESS 等关键字，`main.mjs` 主循环不会 `process.exit`，而是做进程内软重启（关闭并重开浏览器、重跑 `mainLoop`），子进程不退出、守护进程级重启不被触发 `packages/geek-auto-start-chat-with-boss/index.mjs:1653-1660`。成功（`code === 0`）则走 `waitAndHandleChatSuccess`：调 `hooks.newChatStartup`（携 `ChatStartupFrom.AutoFromRecommendList` 与 `JobSource`）、把 boss 加入 `blockBossNotNewChat`、落盘、关掉打招呼弹窗 `packages/geek-auto-start-chat-with-boss/index.mjs:1556-1580`。

> **注 —— 监听器移除可能未生效（疑似 bug）**：翻页监听里调用 `page.off(reqHandler)` / `page.off(resHandler)` 时只传了 handler 未传事件名 `packages/geek-auto-start-chat-with-boss/index.mjs:919`、`packages/geek-auto-start-chat-with-boss/index.mjs:926`。EventEmitter 的 `off(eventName, handler)` 需要事件名，此写法可能无法真正解绑，长时间运行有监听器累积风险。标记为疑点（依赖 puppeteer 事件实现，未运行验证）。

**第 1646–1693 行 —— 错误分诊与来源推进**

开聊/查找过程的错误在 `catch` 里分诊：`CANNOT_FIND_EXCEPT_JOB_IN_THIS_FILTER_CONDITION` 睡 25 秒后 `continue iterateFilterCondition`（换下一条筛选组合）；配额耗尽睡 1 小时后重抛；其余调 `hooks.errorEncounter` 后重抛 `packages/geek-auto-start-chat-with-boss/index.mjs:1646-1674`。当一个来源的所有筛选组合都遍历完，`for...of` 自然结束，外层据 `currentSourceIndex` 决定推进到下一个来源，或（已是最后一个来源）重置为 0 并刷新推荐页，重新开始整轮 `packages/geek-auto-start-chat-with-boss/index.mjs:1678-1693`。来源推进本身也被随机延时节流：换下一个来源前 `sleep((10 + 15 * Math.random()) * 1000)`（10–25 秒）`packages/geek-auto-start-chat-with-boss/index.mjs:1691`，已是最后一个来源、准备重置并 `goto` 回推荐页重启整轮前 `sleep((20 + 30 * Math.random()) * 1000)`（20–50 秒）`packages/geek-auto-start-chat-with-boss/index.mjs:1683`；连同 `CANNOT_FIND` 分支的 `sleepWithRandomDelay(25 * 1000)` `packages/geek-auto-start-chat-with-boss/index.mjs:1650`，三处延时共同拉长来源/组合切换节奏以规避风控。

#### 整体脉络

`index.mjs` 是一台四层嵌套的状态机：最外 `afterPageLoad while` 管「一轮来源循环」，`iterateFilterCondition for` 遍历筛选组合，`findInCurrentFilterCondition while` 在一条组合内**反复开聊直到耗尽**，最内 `continueFind while` 负责「扫列表 + 滚动翻页 + 逐个判定/标记，直到找到一个可开聊目标或到底」。数据流上，列表级预筛（薪资/城市）先淘汰一批，候选闸 `getTempTargetJobIndexToCheckDetail` 决定谁值得进详情，六维判定产出 `notSuitReasonIdToStrategyMap`，三级裁决对不合适者「标记 + 重扫」，六维全过者经两道放行闸后点击开聊，再由 `handleAddFriendResponse` 处理二次确认与配额边界。整条链路被 sage time 与大量随机 `sleep` 节流，异常统一收敛为几个具名 `Error` 交由外层守护决定重启还是换条件 —— 这正是本包与 [CLI 入口与守护](#sec-3) 分工的接缝。

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:674-1742`, `packages/geek-auto-start-chat-with-boss/constant.mjs:5-7`, `packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:166-176`, `packages/sqlite-plugin/src/enums.ts:1-42`

---

<a id="sec-5"></a>

## 5 已读不回自动复聊（Read-No-Reply Auto Reminder）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts](packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts)
- [packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/bootstrap.ts](packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/bootstrap.ts)
- [packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts](packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts)
- [packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/types.ts](packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/types.ts)
- [packages/ui/src/common/utils/chat-list.ts](packages/ui/src/common/utils/chat-list.ts)
- [packages/ui/src/common/utils/resume.ts](packages/ui/src/common/utils/resume.ts)
- [packages/ui/src/common/enums/auto-start-chat.ts](packages/ui/src/common/enums/auto-start-chat.ts)
- [packages/ui/src/common/constant.ts](packages/ui/src/common/constant.ts)
- [packages/geek-auto-start-chat-with-boss/default-config-file/boss.json](packages/geek-auto-start-chat-with-boss/default-config-file/boss.json)

</details>

「已读不回自动复聊（Read-No-Reply Auto Reminder）」是一条独立的自动化流程：在 BOSS直聘的聊天列表里找出「已读你的消息、但没有回复」的 BOSS，隔一段时间再发一条消息催一下。发送内容二选一——要么发一个内置的「盼回复」表情，要么由大语言模型（LLM，Large Language Model）结合简历与聊天上下文现场生成一句话；并有「跟进时限（rechat limit day）」「跟进间隔（throttle interval）」两道节流阀限制打扰频率。

尽管仓库里存在同名空包 `boss-auto-browse-and-chat` / `run-core-of-boss-auto-browse`（仅有 `node_modules`、无源码），本功能的**真实实现全部落在 UI 主进程的 flow 目录** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/` 内，作为 Electron 的一个 worker 子进程运行。

它与其它子系统的关系：进程如何被拉起见 [11 进程管理与 IPC](#sec-11)；浏览器 stealth 启动、页面注入与验证码处理见 [7 浏览器自动化](#sec-7)；LLM 请求与内容生成见 [8 外部集成（LLM 与钉钉）](#sec-8)；`boss.json > autoReminder.*` 配置项见 [9 配置系统](#sec-9)；聊天记录 / 岗位招聘状态的落库见 [10 数据模型](#sec-10)；配置页、提示词编辑与「模拟生成」界面见 [13 渲染进程界面](#sec-13)。整体分层见 [2 架构](#sec-2)。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:1-44`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:1-13`

---

<a id="sec-5-1"></a>

### 5.1 功能与运行形态（Purpose and run form）

#### 目的与范围

本子节说明这条流程「是什么进程、怎么被启动、进入主循环前要过哪些关」。判定与发送的核心逻辑放在 [5.2](#sec-5-2)–[5.4](#sec-5-4)，逐行细节见 [5.5](#sec-5-5)、[5.6](#sec-5-6)。

#### 作为 worker 子进程运行

该流程不是常驻服务，而是主进程按命令行 `--mode` 分发的一个内部 worker。用户侧入口 `mode=readNoReplyAutoReminder` 会先 `launchDaemon()` 起守护、再通过 `runCommon` 以 `mode=readNoReplyAutoReminderMain` 拉起真正的 worker 进程 `packages/ui/src/main/index.ts:76-80`；worker 进程侧则匹配到 `readNoReplyAutoReminderMain` 分支、动态 import 本流程的 `runEntry()` 并执行 `packages/ui/src/main/index.ts:55-59`。守护 / worker 模型详见 [11 进程管理与 IPC](#sec-11)。

`runEntry` 是流程总入口 `index.ts:693-819`：它先隐藏 dock、`app.whenReady()`、阻止 `window-all-closed` 退出、初始化公共 IPC 并 `connectToDaemon()` 握手 `index.ts:694-708`；随后定位可用浏览器可执行文件（`getLastUsedAndAvailableBrowser()`，找不到时走 `configWithBrowserAssistant({ autoFind: true })` 自动查找），失败则弹框并抛 `PUPPETEER_IS_NOT_EXECUTABLE` `index.ts:721-762`。每完成一步都通过 `sendToDaemon` 上报 `prerequisite-step-by-step-check`（`worker-launch` / `puppeteer-executable-check` …）给 GUI 展示前置检查进度 `index.ts:709-761`。

#### 无限重试外循环与退出码

`runEntry` 用 `while (true)` 反复调用 `mainLoop()`；一旦抛错，先关掉 boss 页、`checkShouldExit()` 判断是否应退出，否则按错误消息映射到 `AUTO_CHAT_ERROR_EXIT_CODE` 后 `process.exit()`，每轮 `finally` 里清空 `pageMapByName['boss']` 并 `sleep(rerunInterval)` `index.ts:763-816`。`rerunInterval` 取环境变量 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`，非数字时默认 5000ms `index.ts:683-690`。退出码枚举见下表（定义于 `auto-start-chat.ts:1-9`）：

| 枚举值 | 数值 | 触发场景 | 引用 |
| :--- | :--- | :--- | :--- |
| `NORMAL` | 0 | 正常退出 | `auto-start-chat.ts:2` |
| `COOKIE_INVALID` | 81 | cookie 格式不合法 | `auto-start-chat.ts:3` |
| `LOGIN_STATUS_INVALID` | 82 | 登录态失效 | `index.ts:780-782` |
| `ERR_INTERNET_DISCONNECTED` | 83 | 断网 | `index.ts:784-786` |
| `ACCESS_IS_DENIED` | 84 | 命中 403 / error 页 | `index.ts:788-790` |
| `PUPPETEER_IS_NOT_EXECUTABLE` | 85 | 未找到 / 无法启动 Chrome | `index.ts:792-799` |
| `LLM_UNAVAILABLE` | 86 | 无可用模型（`CANNOT_FIND_A_USABLE_MODEL`） | `index.ts:800-810` |

**Sources:** `packages/ui/src/main/index.ts:55-59`, `packages/ui/src/main/index.ts:76-80`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:683-819`, `packages/ui/src/common/enums/auto-start-chat.ts:1-9`

#### 浏览器启动与登录态注入（bootstrap.ts）

`bootstrap()` 经 `initPuppeteer()`（puppeteer-extra + stealth 插件，见 [7 浏览器自动化](#sec-7)）以 `headless:false`、视口 `1440×800` 启动浏览器；仅在 `NODE_ENV==='development'` 时开 devtools `bootstrap.ts:11-25`。`launchBoss()` 取首个页面，把 `boss-cookies.json` 逐条 `setCookie`（凡带 `sameSite` 的一律改写为 `'unspecified'`），再用 `setDomainLocalStorage` 注入 `boss-local-storage.json`，然后 `goto('https://www.zhipin.com/web/geek/chat')`；断网时抛 `ERR_INTERNET_DISCONNECTED` `bootstrap.ts:27-49`。页面存入 `pageMapByName['boss']`，并注册 `page.once('close')`：一旦聊天页被关，清空引用并 `kill()` 掉浏览器进程 `bootstrap.ts:50-56`。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/bootstrap.ts:1-57`

#### 进入主循环前的关卡

`mainLoop()` 在进入遍历循环前串联多道关卡 `index.ts:293-486`：① 若存在旧 `browser` 先 `SIGKILL` `index.ts:294-303`；② 校验 `boss-cookies.json` 格式（`checkCookieListFormat`），不合法则弹 `loginWithCookieAssistant()` 引导重登，反复直到通过 `index.ts:304-341`；③ 打开聊天页后按落地 URL 分流——落到 `/web/user/` 视为未登录、清 cookie 重登并抛 `THROW_FOR_RETRY` `index.ts:370-405`；落到 `403.html` / `error.html` 抛 `ACCESS_IS_DENIED` `index.ts:406-423`；落到 `verify-slider` 则等待 `zpAntispam/v2/geetest/validate` 响应，通过后存储并抛 `CAPTCHA_PASSED_AND_NEED_RESTART` `index.ts:424-458`；④ 关闭「设置密保」提示弹窗 `index.ts:472-486`。这些关卡的成败同样以 `prerequisite-step-by-step-check` 上报 GUI。

#### 运行形态时序

```mermaid
sequenceDiagram
    participant User as "用户 / GUI"
    participant Main as "主进程 src/main/index.ts"
    participant Daemon as "守护进程 launchDaemon()"
    participant Worker as "Worker runEntry()<br/>READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts"
    participant Boss as "BOSS直聘聊天页"

    User->>Main: "mode=readNoReplyAutoReminder"
    Main->>Daemon: "launchDaemon()"
    Main->>Worker: "runCommon(mode=readNoReplyAutoReminderMain)"
    Worker->>Worker: "校验浏览器可执行 getLastUsedAndAvailableBrowser()"
    Worker->>Boss: "bootstrap() + launchBoss() 注入 cookie 并打开聊天页"
    Worker->>Boss: "登录态 / 403 / 验证码 关卡校验"
    loop "mainLoop while(true) 遍历"
        Worker->>Boss: "读取 chat-user.list，命中已读不回候选"
        Boss-->>Worker: "conversation$ / records$"
        Worker->>Boss: "发送盼回复表情或 LLM 文案"
        Worker->>Worker: "saveCurrentChatRecord() 落库"
    end
```
**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:293-486`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/bootstrap.ts:11-56`, `packages/ui/src/main/index.ts:55-80`

---

<a id="sec-5-2"></a>

### 5.2 聊天列表遍历与已读不回判定

#### 目的与范围

本子节讲主循环如何遍历聊天列表、如何用一个 `findIndex` 谓词做「已读不回」的**粗筛**（列表侧），以及打开会话后如何做**细判**（会话侧）。发送阶段的节流与内容见 [5.3](#sec-5-3)、[5.4](#sec-5-4)。

#### 数据来源：读页面 Vue 组件内部状态

流程不调用任何 BOSS 后端 API，而是直接 `page.evaluate` 读取页面里 Vue 组件挂在 DOM 上的 `__vue__` 内部状态。列表数据来自 `.main-wrap .chat-user` 组件的 `list`，循环开始先 `waitForFunction` 等它变为数组，再取出为 `Array<ChatListItem>` `index.ts:492-500`。`ChatListItem` 的字段形状（`lastIsSelf` / `lastMsgStatus` / `lastText` / `unreadCount` / `updateTime` / `brandName` / `encryptJobId` 等）定义于 `types.ts:15-40`，配套的消息状态枚举 `MsgStatus` 中 `HAS_READ = 2` 是判定核心 `types.ts:5-10`。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:492-500`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/types.ts:5-40`

#### 游标遍历与虚拟列表滚动

列表是前端虚拟滚动列表，一次只渲染部分项。流程用模块内游标 `cursorToContinueFind`（初值 0，`index.ts:488`）从当前位置向后找候选：

- 命中候选（`toCheckItemAtIndex >= 0`）：把游标移到命中处，调用列表组件的 `scrollToIndex(toCheckItemAtIndex)` 让目标项进入视口，再定位对应 `li` 并 `click()` 进入会话，随后 `waitForResponse` 等 `wapi/zpchat/geek/historyMsg` 拉到历史消息 `index.ts:549-580`。
- 未命中（`< 0`）：读列表尾部 `.finished` 文案判断是否「没有（更多）」；若已到底则游标归零并 `scrollToIndex(0)` 回到顶部、`sleep(10000)` 后重来；否则把游标推到 `length - 1` 并 `scrollToBottom()` 触发加载更多，`sleep(3000)` 后 `continue` `index.ts:519-548`。

这样便实现「从头滚到尾、到尾再回头」的循环扫描，无需一次性加载整个列表。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:488-580`

#### 粗筛谓词：什么算「已读不回」候选

列表侧候选由 `friendListData.findIndex((it, index) => …)` 决定 `index.ts:501-517`。谓词从游标位置起（`index >= cursorToContinueFind`），叠加公司名黑名单、跟进时限两道过滤后，核心命中条件是下面「A 或 B」：

| 分支 | 判定条件 | 语义 | 引用 |
| :--- | :--- | :--- | :--- |
| 起点约束 | `index >= cursorToContinueFind` | 从游标处继续，避免回头重复处理 | `index.ts:503` |
| 公司黑名单 | 开启时 `!blockCompanyNameRegExp.test(it.brandName)` | 命中黑名单公司则跳过 | `index.ts:504-506` |
| 跟进时限 | `+new Date() - it.updateTime < rechatLimitDay*24h` | 超过时限的老会话不再打扰（见 [5.3](#sec-5-3)） | `index.ts:507-509` |
| A：我方末条已读 | `it.lastIsSelf && it.lastMsgStatus===HAS_READ && !it.lastText.includes('你撤回了') && !it.unreadCount` | 最后一条是我发的、已被读、没未读——典型「已读不回」 | `index.ts:510-514` |
| A′：无法确认已读的系统模板 | `canNotConfirmIfHasReadMsgTemplateList.some(re => re.test(it.lastText)) && !it.unreadCount` | 末条是特定系统提示文案，宽松地也当候选 | `index.ts:513-514` |
| B：开场问题待答 | `!it.lastIsSelf && it.lastText === '开场问题，期待你的回答'` | 对方抛了开场问题、等我回答 | `index.ts:515` |

其中 `canNotConfirmIfHasReadMsgTemplateList` 是一组正则，覆盖 `Boss还没查看你的消息`、`你与该职位竞争者PK情况`、`简历诊断提醒`、`附件简历还没准备好`、`设置合适的期望薪资范围` 五种系统文案 `index.ts:354-360`。

```mermaid
flowchart TD
    LoopTop["while(true) 顶部<br/>index.ts:491"] --> ReadList["读取 chat-user.list<br/>index.ts:496-500"]
    ReadList --> FindIdx["findIndex 粗筛谓词<br/>index.ts:501-517"]
    FindIdx --> Hit{"命中候选？"}
    Hit -->|"否 且列表已到底"| ToTop["游标归零 scrollToIndex(0)<br/>index.ts:526-536"]
    Hit -->|"否 且未到底"| LoadMore["游标推到末尾 scrollToBottom()<br/>index.ts:537-546"]
    ToTop --> LoopTop
    LoadMore --> LoopTop
    Hit -->|"是"| ScrollClick["scrollToIndex + click 进入会话<br/>index.ts:549-573"]
    ScrollClick --> WaitHistory["waitForResponse historyMsg<br/>index.ts:574-579"]
    WaitHistory --> FineJudge["会话侧细判（见 5.3）<br/>index.ts:582-627"]
```
**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:354-360`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:501-517`

#### 细判：进入会话后的二次确认

粗筛只看列表快照，进入会话后还要用真实历史消息二次确认。历史消息取自 `.message-content .chat-record` 组件的 `list$`，并用 `messageForSaveFilter` 过滤掉系统通知与自动打招呼 `index.ts:604-609`。`messageForSaveFilter` 的规则：`status !== 3`（非撤回）、`templateId === 1`，且消息类型属于 `text/sticker/image/sound/comDesc`（排除 `extend.greetingQuestionAnswer` 自动问答）或是特定 `dialog.type` 的对话卡片（简历、电话、地图等）`chat-list.ts:1-9`。细判的完整发送闸门条件见 [5.3](#sec-5-3)。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:604-609`, `packages/ui/src/common/utils/chat-list.ts:1-9`

> **注 —— 潜在空数组越界**：细判闸门直接访问 `historyMessageList[historyMessageList.length - 1].isSelf` `index.ts:616`。若某会话经 `messageForSaveFilter` 过滤后 `historyMessageList` 为空，则 `historyMessageList[-1]` 为 `undefined`，`.isSelf` 会抛 `TypeError`。该错误会被 `runEntry` 外层 `try/catch` 捕获并触发整轮重试（[5.1](#sec-5-1)），但会中断当轮遍历。粗筛谓词并不保证过滤后历史非空（例如整段会话只剩自动问答），因此这是一个疑似边界缺陷。

---

<a id="sec-5-3"></a>

### 5.3 跟进时限 / 跟进间隔节流与发送闸门

#### 目的与范围

本子节汇总所有「要不要发、隔多久才发、发给谁」的节流与过滤参数，以及会话侧的**发送闸门**（send gate）。这些值都来自 `boss.json > autoReminder.*`，配置系统详见 [9 配置系统](#sec-9)。

#### 配置读取与默认值

流程在模块加载时一次性读入并带默认值兜底 `index.ts:51-107`：

| 配置键（`autoReminder.*`） | 类型 | 代码默认 | 作用 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `throttleIntervalMinutes` | number | `10` | 跟进间隔（分钟）：距上次「我方发消息」不足该时长则不发 | `index.ts:51-52` |
| `rechatLimitDay` | number | `21` | 跟进时限（天）：`updateTime` 早于该天数的会话不再复聊 | `index.ts:53` |
| `recentMessageQuantityForLlm` | number | `8` | 喂给 LLM 的近期「我方消息」条数上限 | `index.ts:54-55` |
| `rechatContentSource` | enum | `LOOK_FORWARD_EMOTION`(1) | 复聊内容来源（表情 / LLM），见 [5.4](#sec-5-4) | `index.ts:56-58` |
| `rechatLlmFallback` | enum | `SEND_LOOK_FORWARD_EMOTION`(1) | LLM 失败时的回退策略，见 [5.4](#sec-5-4) | `index.ts:59-61` |
| `onlyRemindBossWithExpectJobType` | boolean | `!!expectJobTypeRegExpStr` | 仅提醒职位名匹配期望正则的 BOSS | `index.ts:68-70` |
| `onlyRemindBossWithoutBlockCompanyName` | boolean | `!!blockCompanyNameRegExp` | 仅提醒不在公司黑名单的 BOSS | `index.ts:88-90` |
| `openContentSource` | enum | `CONSTANT_CONTENT`(1) | 首次开场白来源（常量 / LLM），见 [5.4](#sec-5-4) | `index.ts:92-94` |
| `constantOpenContent` | string | 见下 | 常量开场白文案 | `index.ts:95-107` |

默认 `boss.json` 模板里的 `autoReminder` 仅含 `throttleIntervalMinutes`、`rechatLimitDay`、`geminiApiKey`、`rechatContentSource`、`recentMessageQuantityForLlm`、`rechatLlmFallback`、`onlyRemindBossWithExpectJobType` 七项 `boss.json:24-32`；`openContentSource`、`constantOpenContent`、`onlyRemindBossWithoutBlockCompanyName` 不在模板中，仅靠代码 `??` 兜底。

> **注 —— 数值字段的范围约束只在渲染层，worker 不做钳制**：配置页在读回配置时把 `recentMessageQuantityForLlm` 钳到 `[8, 20]` `packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:412-419`（输入框亦带 `:min="8"` `ReadNoReplyReminder.vue:222`）；`throttleIntervalMinutes` 则在失焦时被下限保护到 `3`（小于 3 即回填 3）`ReadNoReplyReminder.vue:260,698-705`。但 worker 侧只用 `readConfigFile('boss.json').autoReminder?.xxx ?? 默认值` 直接取值、不做任何范围校正 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:51-55`。因此手工直编 `boss.json` 写入越界值（如上下文条数填 50、跟进间隔填 0）时 worker 会原样采用，只有渲染层下次加载才纠回——UI 表单是这些数值的唯一护栏。

期望职位正则 `expectJobTypeRegExpStr` 与公司黑名单 `blockCompanyNameRegExpStr` 会依据 `fieldsForUseCommonConfig` 决定从 `boss.json` 还是从 `common-job-condition-config.json`（公共岗位条件）读取 `index.ts:63-90`；黑名单编译为忽略大小写的 `RegExp('…','im')`，非法则退化为 `null` `index.ts:78-87`。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:51-107`, `packages/geek-auto-start-chat-with-boss/default-config-file/boss.json:24-32`

#### `constantOpenContent` 的兜底文案

当配置为空时，`constantOpenContent` 会从常量 `DEFAULT_CONSTANT_OPEN_CONTENT_SEGS` 派生：若复聊来源是 LLM（`GEMINI_WITH_CHAT_CONTEXT`），用 `；` 连接两段（`您好，我对贵公司岗位很感兴趣…期待您的回复` + `接下来的聊天，我将根据我简历里的内容，向您进行自我介绍`）；否则只取第一段 `index.ts:95-107`、`constant.ts:4-7`。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:95-107`, `packages/ui/src/common/constant.ts:4-7`

#### 会话侧发送闸门

进入会话、二次确认后，是否真的发送由一个复合 `if` 决定 `index.ts:613-627`，须**同时**满足：

1. `!isJobClosed`——岗位仍在招（见下文岗位状态检查）；
2. `isExpectJobTypeMatch`——若开启期望职位过滤，`selectedFriend$.positionName` 匹配 `expectJobTypeRegExpStr`，取不到职位名则判不匹配 `index.ts:582-599`；
3. 历史末条 `isSelf` 且 `status === MsgStatus.HAS_READ`——最后一条是我发的且已读 `index.ts:616-617`；
4. 对方尚未真正回复——`conversationInfo.bothTalked === false`，或过滤后不存在任何「非我方」消息 `index.ts:618-623`；
5. 跟进间隔已过——`Date.now() - lastGeekMessageSendTime >= (throttleIntervalMinutes + 4*Math.random()) * 60000`，随机加 0–4 分钟抖动以「don't disturb too much」`index.ts:624-626`。

其中 `lastGeekMessageSendTime` 取历史里最后一条我方消息的 `time`（无则 0）`index.ts:611`。闸门不通过则 `cursorToContinueFind += 1` 跳过该项继续找下一个 `index.ts:674-676`。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:582-627`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:674-676`

#### 岗位是否关闭的检查（checkJobIsClosed）

闸门第 1 条依赖 `checkJobIsClosed()` `index.ts:201-290`：读会话 `conversation$.encryptJobId`，查本地 `JobHireStatusRecord`；若无记录、或记录为 `HIRING` 且距上次探测超 6 小时，则点开岗位详情页、用 `cheerio` 解析 `#main .job-banner .job-status`——文案为 `职位已关闭` → `CLOSED`，页面 `您访问的页面不存在` → `DELETED`，否则 `HIRING`，并 `saveJobHireStatusRecord` 落库；最终只要状态不是 `HIRING` 即视为已关闭、跳过提醒。岗位状态实体见 [10 数据模型](#sec-10)，`cheerio` 抓取属浏览器自动化范畴见 [7 浏览器自动化](#sec-7)。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:201-290`

#### 发送后落库

每处理完一个会话（无论是否发送），末尾 `saveCurrentChatRecord(pageMapByName.boss)` 会读 `userInfo` / `boss` / `records$`，把 BOSS 信息与聊天记录写入 sqlite（`BossInfo`、`ChatMessageRecord`）`index.ts:139-199`、`index.ts:677-679`。数据结构见 [10 数据模型](#sec-10)。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:139-199`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:677-679`

---

<a id="sec-5-4"></a>

### 5.4 复聊内容生成：表情 vs LLM 回退策略

#### 目的与范围

本子节讲闸门放行后「发什么」：两条路径（首次开场 vs 已聊过的复聊）、三个枚举（`OPEN_CONTENT_SOURCE` / `RECHAT_CONTENT_SOURCE` / `RECHAT_LLM_FALLBACK`）、以及 LLM 内容如何用简历 + 上下文生成。LLM 请求本身见 [8 外部集成](#sec-8)。

#### 两条路径：开场 vs 复聊

放行后先算 `messageList = 历史中 bizType!==101 的「我方」消息，取末尾 recentMessageQuantityForLlm 条` `index.ts:629-631`，再据其是否为空分流 `index.ts:632-673`：

- **`messageList` 为空（此前没发过实质消息，视为首次开场）** → 看 `openContentSource`：`CONSTANT_CONTENT` 直接 `sendMessage(constantOpenContent)`；否则 `getGptContent(messageList)` 生成后发送，出错则回退发 `constantOpenContent` `index.ts:632-648`。
- **`messageList` 非空（已聊过，走复聊）** → 看 `rechatContentSource`：`GEMINI_WITH_CHAT_CONTEXT` 走 `getGptContent` 生成并发送，出错时再看 `rechatLlmFallback`——`SEND_LOOK_FORWARD_EMOTION` 回退发盼回复表情，`EXIT_REMINDER_PROGRAM` 则 `throw err` 让流程退出；`rechatContentSource` 非 LLM 时直接 `sendLookForwardReplyEmotion` `index.ts:649-673`。

#### 相关枚举

| 枚举 | 值 | 含义 | 引用 |
| :--- | :--- | :--- | :--- |
| `OPEN_CONTENT_SOURCE` | `CONSTANT_CONTENT=1` | 开场白用常量文案 | `auto-start-chat.ts:21-24` |
| `OPEN_CONTENT_SOURCE` | `GEMINI_WITH_CHAT_CONTEXT=2` | 开场白由 LLM 生成 | `auto-start-chat.ts:21-24` |
| `RECHAT_CONTENT_SOURCE` | `LOOK_FORWARD_EMOTION=1` | 复聊发「盼回复」表情 | `auto-start-chat.ts:11-14` |
| `RECHAT_CONTENT_SOURCE` | `GEMINI_WITH_CHAT_CONTEXT=2` | 复聊由 LLM 结合上下文生成 | `auto-start-chat.ts:11-14` |
| `RECHAT_LLM_FALLBACK` | `SEND_LOOK_FORWARD_EMOTION=1` | LLM 失败时回退发表情 | `auto-start-chat.ts:16-19` |
| `RECHAT_LLM_FALLBACK` | `EXIT_REMINDER_PROGRAM=2` | LLM 失败时退出程序 | `auto-start-chat.ts:16-19` |

```mermaid
flowchart TD
    Gate["发送闸门放行<br/>index.ts:613"] --> Empty{"messageList 为空？<br/>index.ts:629-632"}
    Empty -->|"空（首次开场）"| OpenSrc{"openContentSource"}
    OpenSrc -->|"CONSTANT_CONTENT"| SendConst["sendMessage(constantOpenContent)<br/>index.ts:634"]
    OpenSrc -->|"GEMINI_WITH_CHAT_CONTEXT"| OpenLlm["getGptContent → sendMessage<br/>index.ts:638-639"]
    OpenLlm -->|"抛错"| OpenFb["回退 sendMessage(constantOpenContent)<br/>index.ts:643"]
    Empty -->|"非空（复聊）"| RechatSrc{"rechatContentSource"}
    RechatSrc -->|"LOOK_FORWARD_EMOTION"| Emo["sendLookForwardReplyEmotion<br/>index.ts:670"]
    RechatSrc -->|"GEMINI_WITH_CHAT_CONTEXT"| RechatLlm["getGptContent → sendMessage<br/>index.ts:651-654"]
    RechatLlm -->|"抛错"| Fb{"rechatLlmFallback"}
    Fb -->|"SEND_LOOK_FORWARD_EMOTION"| Emo2["sendLookForwardReplyEmotion<br/>index.ts:658"]
    Fb -->|"EXIT_REMINDER_PROGRAM"| ThrowErr["throw err（退出）<br/>index.ts:666"]
```
**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:629-673`, `packages/ui/src/common/enums/auto-start-chat.ts:11-24`

#### 表情发送：`sendLookForwardReplyEmotion`

发表情不是发文本，而是模拟点击：点开表情入口按钮 → 切到第 3 个表情分类（鸭子表情）→ 点标题为 `盼回复` 的表情图片，每步之间 `sleepWithRandomDelay` `boss-operation.ts:15-28`。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:15-28`

#### LLM 内容：简历 + 提示词 + 上下文

LLM 路径经 `getGptContent`（薄封装，`requestScene = readNoReplyAutoReminder`）调用 `requestNewMessageContent` `boss-operation.ts:271-278`。后者组装对话：① `system` 消息用 `rechat` 提示词模板，把占位符 `__REPLACE_REAL_RESUME_HERE__` 替换为简历 markdown；② `user` 消息用 `open` 提示词模板；③ 对每条历史我方消息，追加一对 `assistant`(该条内容) + `user`(要求「不得雷同」的续写指令)，形成 few-shot 去重上下文 `boss-operation.ts:137-175`。

> **注 —— 开场/复聊只分在 `index.ts` 选内容来源，一旦走 LLM，组装的 prompt 结构完全相同**：`requestNewMessageContent` 不接收「开场还是复聊」的标志、也不据此分支——无论此前有没有发过实质消息，它都先放 `system`（简历模板），再**无条件**把 `open` 模板作为首个 `user` 轮压入，最后回放历史我方消息的 few-shot `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:147-175`。也就是说，即便是「已聊过、走复聊」的场景，请求里同样带着那段「开场」指令；两条路径（见下方决策图）的差异只在 `index.ts` 选 `constantOpenContent` / 表情 / `getGptContent`，与 LLM 实际收到的 prompt 无关。

- **简历来源**：`readConfigFile('resumes.json')?.[0]`，经 `formatResumeJsonToMarkdown` 转成带 `# 姓名 / # 工作年限 / # 期望职位 / # 个人优势 / # 工作经历 / # 项目经历` 的 markdown `boss-operation.ts:148-149`、`resume.ts:25-79`。`resume.ts` 另有 `checkIsResumeContentValid`（校验首个工作 / 项目经历非空）`resume.ts:81-87` 与 `resumeContentEnoughDetect`（markdown 长度 > 800）`resume.ts:89-91`，供设置页判断简历是否够用（见 [13 渲染进程界面](#sec-13)）。
- **提示词模板**：`getValidTemplate({type})` 先读用户存储文件（`auto-reminder-resume-system-message-template.md` / `auto-reminder-open-message-template.md`），不存在则写入 `defaultPromptMap` 默认模板；`rechat` 模板必须含简历占位符，否则抛 `RESUME_PLACEHOLDER_NOT_EXIST` `boss-operation.ts:62-135`。
- **模型选择与配额**：`pickLlmConfigFromList` 从 `llm.json` 里按 `serveWeight`（1–100，加权随机）挑一个启用且未被拉黑的模型；单个模型时强制 enabled 并给默认权重；请求失败把该模型 id 加入 `blockModelSet` 换下一个，全灭则抛 `CANNOT_FIND_A_USABLE_MODEL` `boss-operation.ts:30-58`、`boss-operation.ts:182-235`。
- **响应解析**：期望 LLM 回 ```` ```json {"response": "..."} ``` ````，去掉 markdown 围栏后 `JSON.parse` 取 `response`，末尾去句号；解析失败 / 空内容均抛错并打点 `boss-operation.ts:238-263`。每次请求经 `recordGptCompletionRequest` 记录 token 用量 `boss-operation.ts:194-234`（见 [8 外部集成](#sec-8)、[10 数据模型](#sec-10)）。

> **注 —— 「Gemini」为历史命名，实为 provider 无关**：枚举成员 `GEMINI_WITH_CHAT_CONTEXT` `auto-start-chat.ts:12,23`、函数名 `getGptContent`、以及配置项 `autoReminder.geminiApiKey` 都带具体厂商 / GPT 字样，但真实实现是 provider 无关的：模型清单读自 `llm.json` 并经通用 OpenAI 兼容 `completes()` 调用 `boss-operation.ts:183,204-211`，与 Gemini / GPT 并无绑定。命名易误导。

> **注 —— 疑似未接线配置 `autoReminder.geminiApiKey`**：默认模板声明了 `autoReminder.geminiApiKey` `boss.json:27`，但本节所读的流程文件（`index.ts` / `boss-operation.ts`）中 LLM 密钥一律取自 `llm.json` 的 `providerApiSecret` `boss-operation.ts:196,207`，未见任何代码读取 `autoReminder.geminiApiKey`。疑为遗留死配置（全仓最终确认待补）。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:30-278`, `packages/ui/src/common/utils/resume.ts:25-91`

#### 与渲染进程复用同一套内容生成

设置窗口的 IPC 直接复用本模块的 `getValidTemplate`、`requestNewMessageContent`、`defaultPromptMap`、`writeDefaultAutoRemindPrompt`，为「提示词编辑 / 模拟生成复聊内容」界面服务 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:30-46`。界面侧详见 [13 渲染进程界面](#sec-13)。

**Sources:** `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:30-46`

---

<a id="sec-5-5"></a>

### 5.5 逐行解读：index.ts 的 mainLoop 遍历与复聊决策

本子节逐行解读主循环里「粗筛谓词 → 细判闸门 → 内容分流」这段决策核心（`index.ts` 的 `while (true)` 主体）。前置关卡见 [5.1](#sec-5-1)。

**第 501–517 行 —— 粗筛谓词**

```typescript
501    const toCheckItemAtIndex = friendListData.findIndex((it, index) => {
502      return (
503        index >= cursorToContinueFind &&
504        (onlyRemindBossWithoutBlockCompanyName && blockCompanyNameRegExp
505          ? !blockCompanyNameRegExp.test(it.brandName)
506          : true) &&
507        (rechatLimitDay && it.updateTime
508          ? +new Date() - it.updateTime < rechatLimitDay * 24 * 60 * 60 * 1000
509          : true) &&
510        ((((it.lastIsSelf &&
511          it.lastMsgStatus === MsgStatus.HAS_READ &&
512          !it.lastText.includes('你撤回了')) ||
513          canNotConfirmIfHasReadMsgTemplateList.some((regExp) => regExp.test(it.lastText))) &&
514          !it.unreadCount) ||
515          (!it.lastIsSelf && it.lastText === '开场问题，期待你的回答'))
516      )
517    })
```

`&&` 短路把四组条件串成一个谓词：游标起点、公司黑名单、跟进时限，最后是「A/A′ 或 B」命中式（[5.2](#sec-5-2) 已列表化）。注意时限与黑名单都写成三元 `条件 ? 判定 : true`——开关关闭时该项恒为 `true`（即不过滤），这样单个谓词就同时兼容「开 / 关」两态。`!it.unreadCount` 只约束 A/A′ 分支，B 分支（对方开场问题待答）不受未读数约束。

**第 519–548 行 —— 未命中时的滚动策略**

```typescript
519    if (toCheckItemAtIndex < 0) {
520      const isFinished = await pageMapByName.boss!.evaluate(
521        `(document.querySelector(
522          '.main-wrap .chat-user .user-list-content div[role=tfoot] .finished'
523          )?.textContent ?? '').includes('没有')`
524      )
525      if (isFinished) {
...
528        cursorToContinueFind = 0
...
536        await sleep(10000)
537      } else {
538        cursorToContinueFind = friendListData.length - 1
...
546        await sleep(3000)
547      }
548      continue
```

当前渲染窗口内找不到候选时，用列表尾部 `.finished` 文案区分两种「没找到」：`包含「没有」`说明列表已全部加载完且确无目标——游标归零、滚回顶部、长睡 10s 后重扫；否则说明只是还没加载到底——把游标推到当前末项、`scrollToBottom()` 触发虚拟列表加载更多，短睡 3s 后 `continue`。这实现了「滚到底 → 回到顶 → 再滚」的环形扫描。

**第 560–580 行 —— 定位并点入目标会话**

```typescript
560      const targetElProxy = await (async () => {
561        const jsHandle = (
562          await pageMapByName.boss?.evaluateHandle((encryptJobId) => {
563            const jobLiEls = document.querySelectorAll(
564              '.main-wrap .chat-user .user-list-content ul[role=group] li[role=listitem]'
565            )
566            return [...jobLiEls].find((it) => {
567              return it.__vue__.source.encryptJobId === encryptJobId
568            })
569          }, friendListData[toCheckItemAtIndex].encryptJobId)
570        )?.asElement()
571        return jsHandle
572      })()
573      await targetElProxy?.click()
574      await pageMapByName.boss!.waitForResponse((response) => {
575        if (response.url().startsWith('https://www.zhipin.com/wapi/zpchat/geek/historyMsg')) {
576          return true
577        }
578        return false
579      })
```

命中后不靠数组下标点击（虚拟列表 DOM 会复用），而是按 `encryptJobId` 在真实 `li` 里反查匹配项拿到 `ElementHandle` 再 `click()`——这样即便滚动导致 DOM 重排也能点对人。点击后 `waitForResponse` 阻塞到 `historyMsg` 接口返回，确保历史消息已加载再做细判。

**第 613–627 行 —— 发送闸门**

```typescript
613      if (
614        !isJobClosed &&
615        isExpectJobTypeMatch &&
616        historyMessageList[historyMessageList.length - 1].isSelf &&
617        historyMessageList[historyMessageList.length - 1].status === MsgStatus.HAS_READ &&
618        ((conversationInfo &&
619          Object.hasOwn(conversationInfo, 'bothTalked') &&
620          !conversationInfo.bothTalked) ||
621          !historyMessageList.filter(
622            (it) => !it.isSelf // not sent by me
623          ).length) &&
624        // don't disturb too much
625        Date.now() - lastGeekMessageSendTime >=
626          (throttleIntervalMinutes + 4 * Math.random()) * 60 * 1000
627      ) {
```

会话侧五重与门（[5.3](#sec-5-3) 已条列）。第 618–623 行是「对方是否真回复过」的核心判据：优先信任 `conversationInfo.bothTalked`（存在且为 `false` 才发），当该字段缺失时退化为「过滤后没有任何非我方消息」。第 625–626 行的 `4 * Math.random()` 给节流阈值叠加 0–4 分钟随机抖动，避免机械式整点打扰。

**第 629–673 行 —— 内容分流与发送**

```typescript
629        const messageList = historyMessageList
630          .filter((it) => it.bizType !== 101 && it.isSelf)
631          .slice(-recentMessageQuantityForLlm)
632        if (!messageList?.length) {
633          if (openContentSource === OPEN_CONTENT_SOURCE.CONSTANT_CONTENT) {
634            await sendMessage(pageMapByName.boss!, constantOpenContent)
635            gtag('rnrr_llm_content_sent')
636          } else {
...
643            await sendMessage(pageMapByName.boss!, constantOpenContent)
644            gtag('rnrr_look_forward_reply_emotion_sent', {
645              fallback: true
646            })
...
649        } else {
650          if (rechatContentSource === RECHAT_CONTENT_SOURCE.GEMINI_WITH_CHAT_CONTEXT) {
...
670            await sendLookForwardReplyEmotion(pageMapByName.boss!)
671            gtag('rnrr_look_forward_reply_emotion_sent')
```

`messageList` 只保留 `bizType !== 101` 的我方消息末 N 条：空 → 走开场分支，非空 → 走复聊分支（[5.4](#sec-5-4) 决策图）。闸门不通过的 `else` 分支只是 `cursorToContinueFind += 1` 跳过 `index.ts:674-676`。

> **注 —— 疑似打点错标**：开场常量分支发的是 `constantOpenContent`，却打点 `gtag('rnrr_llm_content_sent')`（标为 LLM 内容）`index.ts:634-635`；开场 LLM 失败回退发的也是 `constantOpenContent`，却打点 `rnrr_look_forward_reply_emotion_sent`（标为盼回复表情）`index.ts:643-646`。两处埋点名与实际发送内容不符，会污染分析口径。

**整体脉络**

一次主循环迭代 = 「读列表快照 → 粗筛谓词选一个候选 → 环形滚动或点入 → 等历史消息 → 五重闸门细判 → 空/非空分流发送 → 落库 → sleep」。粗筛在列表侧廉价过滤，闸门在会话侧用真实数据兜底，两层判定加上时限 / 间隔 / 随机抖动共同把「已读不回复聊」控制在克制的节奏上。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:491-680`

---

<a id="sec-5-6"></a>

### 5.6 逐行解读：boss-operation.ts 的发送原语与 LLM 复聊内容生成

本子节逐行解读「发什么、怎么发」的底层原语：表情点击、文本输入发送、以及 LLM 内容组装。概览见 [5.4](#sec-5-4)。

**第 15–28 行 —— 盼回复表情**

```typescript
15  export const sendLookForwardReplyEmotion = async (page: Page) => {
16    const emotionEntryButtonProxy = await page.$('.chat-conversation .message-controls .btn-emotion')
17    await emotionEntryButtonProxy!.click()
18    await sleepWithRandomDelay(1000)
19    const duckEmotionTabEntryProxy = await page.$(
20      '.chat-conversation .message-controls .emotion .emotion-tab .emotion-sort:nth-child(3)'
21    )
22    await duckEmotionTabEntryProxy!.click()
23    await sleepWithRandomDelay(1500)
24    const lookForwardReplyEmojiProxy = await page.$(
25      `.chat-conversation .message-controls .emotion .emotion-box img[title=盼回复]`
26    )
27    await lookForwardReplyEmojiProxy!.click()
28  }
```

纯 UI 模拟：三次 `page.$` + `click`（表情入口 → 第 3 个表情分类「鸭子」→ `title=盼回复` 的表情图），中间 `sleepWithRandomDelay` 模拟人手停顿。三处都用非空断言 `!`——选择器一旦因页面改版失配即抛 `TypeError`，由上层重试兜住。表情选择依赖 BOSS 表情面板第 3 个分类固定为该表情，属脆弱耦合。

**第 280–292 行 —— 文本发送**

```typescript
280  export async function sendMessage(page: Page, textToSend: string) {
281    const chatInputSelector = `.chat-conversation .message-controls .chat-input`
282    const chatInputHandle = (await page.$(chatInputSelector))!
283    await chatInputHandle.click()
284    await sleep(500)
285    await chatInputHandle.click()
286    await chatInputHandle.type(textToSend, {
287      delay: 50
288    })
289    await sleep(1000)
290    const sendButtonSelector = `.chat-conversation .message-controls .chat-op .btn-send:not(.disabled)`
291    await page.click(sendButtonSelector)
292  }
```

聚焦输入框（点两次以确保获得焦点）→ 逐字符 `type`（`delay:50` 模拟真人打字）→ 点未禁用的发送按钮。`:not(.disabled)` 确保只在按钮可用时点击，规避空内容误发。

**第 137–175 行 —— 组装 LLM 对话（简历 + 提示词 + few-shot）**

```typescript
147    const systemMessageTemplate = await getValidTemplate({ type: 'rechat' })
148    const resumeObject = (await readConfigFile('resumes.json'))?.[0]
149    const resumeContent = formatResumeJsonToMarkdown(resumeObject)
150    const chatList = [
151      {
152        role: 'system',
153        content: systemMessageTemplate.replace(RESUME_PLACEHOLDER, resumeContent)
154      }
155    ]
156    const openMessageTemplate = await getValidTemplate({ type: 'open' })
157    chatList.push({
158      role: 'user',
159      content: openMessageTemplate
160    })
161    // chatRecords = chatRecords.slice(chatRecords.length - _index)
162    for (const record of chatRecords) {
163      const assistantJsonContent = JSON.stringify({
164        response: record.text
165      })
166      chatList.push({
167        role: 'assistant',
168        content: `\`\`\`json\n${assistantJsonContent}\n\`\`\``
169      })
170      chatList.push({
171        role: 'user',
172        content:
173          '围绕我简历中关于自我介绍…务必确保本次所回复的内容不能与之前所回复的内容雷同或相似。…'
174      })
175    }
```

`system` 注入「简历 markdown + 生成规则」，`user` 注入开场指令；随后把「历史我方消息」逐条以 `assistant`(既往内容 JSON) + `user`(去重续写要求) 成对回放——本质是 few-shot：让模型看到自己「之前说过什么」，从而生成不雷同的新话术。历史内容被包成 ```` ```json {"response": …} ``` ```` 与系统提示要求的输出格式对齐。

**第 182–235 行 —— 模型轮询与失败换模**

```typescript
182    while (!res) {
183      let llmConfigList = await readConfigFile('llm.json')
...
189      llmConfig = pickLlmConfigFromList(llmConfigList, blockModelSet)
190      if (!llmConfig) {
191        throw new Error(`CANNOT_FIND_A_USABLE_MODEL`)
192      }
...
220      } catch (err) {
221        console.log('request failed', err)
222        blockModelSet.add(llmConfig.id)
...
229        await recordGptCompletionRequest(llmRequestRecord)
```

`while(!res)` 循环直到拿到结果或无模型可用：每轮 `pickLlmConfigFromList` 按 `serveWeight` 加权随机挑模型（`boss-operation.ts:30-58`），失败就把该模型加入 `blockModelSet` 下轮排除；全部拉黑则抛 `CANNOT_FIND_A_USABLE_MODEL`（上层映射为退出码 `LLM_UNAVAILABLE`，见 [5.1](#sec-5-1)）。无论成败都 `recordGptCompletionRequest` 记 token 用量（见 [10 数据模型](#sec-10)）。

**第 238–268 行 —— 解析响应**

```typescript
240      const rawMarkdownText = res?.message?.content
241      try {
242        textToSend = JSON.parse(
243          rawMarkdownText.replace(/^```json/m, '').replace(/```$/m, '')
244        )?.response
...
253      textToSend = textToSend?.replace(/。$/, '')
```

去掉 ```` ```json ```` 围栏后 `JSON.parse` 取 `.response`，末尾句号去掉。解析异常或空串都抛错并 `gtag` 打点，最终把结果包成 `{responseText, usedLlmConfig, recordInfo}` 返回；`getGptContent` 只透出 `responseText` `boss-operation.ts:271-278`。

**整体脉络**

`boss-operation.ts` 提供三类原语：两条「发送」原语（表情 / 文本，均为 UI 模拟点击）和一条「生成」链路（`getValidTemplate` 取提示词 → `formatResumeJsonToMarkdown` 拼简历 → few-shot 回放历史 → 加权选模 + 失败换模 → 解析 JSON）。`index.ts` 的决策层只负责「选哪条原语」，具体页面操作与 LLM 细节都收敛在此文件，也因此能被设置页 IPC 复用做「模拟生成」（[5.4](#sec-5-4)、[13 渲染进程界面](#sec-13)）。

> **注 —— 死代码 `_index`**：`boss-operation.ts` 内 `// let _index = 0`（60 行）、`// chatRecords = chatRecords.slice(...)`（161 行）、`// _index++`（237 行）三处均被注释，是一段废弃的「滑动窗口截取历史」逻辑，现已不生效。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:15-292`

---

<a id="sec-5-7"></a>

### 5.7 死代码、命名与状态枚举备注

#### 目的与范围

集中记录本流程中不影响运行、但易误导阅读的死代码与命名问题，便于维护者辨识。

> **注 —— 死代码：整段截图推送被注释**：`index.ts` 顶部 `import { pushCurrentPageScreenshot, SCREENSHOT_INTERVAL_MS }`（36 行）以及函数 `periodPushCurrentPageScreenshot` 及其调用（115–137 行）整段注释，原本应周期性把当前页截图推给 GUI，现已停用。

> **注 —— 死代码：`OPEN_LLM_FALLBACK` 枚举被注释**：`auto-start-chat.ts:26-29` 注释掉了 `OPEN_LLM_FALLBACK`（`SEND_CONSTANT_CONTENT` / `EXIT_REMINDER_PROGRAM`）。对应开场 LLM 失败路径在 `index.ts:641-647` 是硬编码「回退发常量文案」，并无可配置的开场回退策略——与复聊侧 `RECHAT_LLM_FALLBACK` 可配置形成不对称。

> **注 —— `RUNNING_STATUS_ENUM` 不由本流程消费**：`RUNNING_STATUS_ENUM`（`RUNNING=0` / `NORMAL_EXITED=1` / `ERROR_EXITED=2`）定义于 `auto-start-chat.ts:31-35`，但本主流程文件未引用它；实际消费方是渲染进程 `ReadNoReplyReminder.vue`、`RunningOverlay/index.vue`、`GeekAutoStartChatWithBoss/index.vue`，用于展示 worker 运行状态。相关界面见 [13 渲染进程界面](#sec-13)。

> **注 —— `types.ts` 中未直接使用的枚举成员**：`GoldGeekStatus` 与 `TipType` 仅作为 `ChatListItem` 字段的类型标注存在（`types.ts:1-13`），流程逻辑并未据其分支；判定真正用到的仅 `MsgStatus.HAS_READ`（`types.ts:7`）。

**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:36-137`, `packages/ui/src/common/enums/auto-start-chat.ts:26-35`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/types.ts:1-13`

---

<a id="sec-6"></a>

## 6 会话管理与登录鉴权（Session Management & Login）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs](packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs)
- [packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs](packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs)
- [packages/launch-bosszhipin-login-page-with-preload-extension/package.json](packages/launch-bosszhipin-login-page-with-preload-extension/package.json)
- [packages/ui/src/main/features/login-with-cookie-assistant.ts](packages/ui/src/main/features/login-with-cookie-assistant.ts)
- [packages/ui/src/main/features/cookie-invalid-handle-plugin.ts](packages/ui/src/main/features/cookie-invalid-handle-plugin.ts)
- [packages/ui/src/main/window/cookieAssistantWindow.ts](packages/ui/src/main/window/cookieAssistantWindow.ts)
- [packages/ui/src/main/window/browserAssistantWindow.ts](packages/ui/src/main/window/browserAssistantWindow.ts)
- [packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts](packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts)
- [packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts](packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts)
- [packages/ui/src/common/utils/cookie.ts](packages/ui/src/common/utils/cookie.ts)
- [packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs](packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs)
- [packages/geek-auto-start-chat-with-boss/default-storage-file/boss-cookies.json](packages/geek-auto-start-chat-with-boss/default-storage-file/boss-cookies.json)
- [packages/geek-auto-start-chat-with-boss/default-storage-file/boss-local-storage.json](packages/geek-auto-start-chat-with-boss/default-storage-file/boss-local-storage.json)
- [packages/utils/puppeteer/block-navigation.mjs](packages/utils/puppeteer/block-navigation.mjs)
- [packages/utils/puppeteer/local-storage.mjs](packages/utils/puppeteer/local-storage.mjs)
- [packages/ui/src/main/index.ts](packages/ui/src/main/index.ts)
- [packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs](packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs)
- [packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts](packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts)

</details>

本节讲清一件事：牛人快跑如何获得 BOSS直聘的登录身份、把它存到哪里、失效后如何自动补救，以及在后续自动化中如何把它「喂」回浏览器。所谓「登录」在本项目里并不是一次表单提交，而是**采集并复用一整份浏览器会话状态**——Cookie 列表加 localStorage 快照。这份状态由两条通路产生：用户主动触发的「BOSS 登录助手（CookieAssistant）」，以及自动开聊过程中检测到凭据失效后被动拉起的同一个助手。

凭据的落盘与读取复用了全局的运行时文件工具，配置系统的整体设计见 [9 配置系统](#sec-9)；采集与复用凭据都要先拉起 Puppeteer 浏览器并规避反爬，浏览器可执行文件的发现与反检测见 [7 浏览器自动化与反检测](#sec-7)；登录助手是一个独立子进程，它与 Electron 主进程之间的 fd-3 管道与 IPC 归属 [11 进程管理与 IPC](#sec-11)；CookieAssistant / BrowserAssistant 的渲染进程界面见 [13 渲染进程界面](#sec-13)；本节所处的整体进程与包结构见 [2 架构](#sec-2)。

**Sources:** `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:28-118`, `packages/ui/src/main/features/login-with-cookie-assistant.ts:4-23`, `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:363-384`

---

<a id="sec-6-1"></a>

### 6.1 登录凭据的组成与存储（Cookie 与 localStorage）

#### 目的与范围

一份可复用的 BOSS直聘登录身份由两部分构成，分别落盘为运行时目录 `~/.geekgeekrun/storage/` 下的两个 JSON 文件：`boss-cookies.json`（Cookie 列表）与 `boss-local-storage.json`（localStorage 键值快照）。存储目录路径由 `storageFilePath` 定义 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:178-181`，纳入统一管理的存储文件名清单 `storageFileNameList` 还包含一个缓存文件 `job-not-suit-reason-code-to-text-cache.json` `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:182`。

#### 默认模板与首次初始化

两个凭据文件的仓库内模板都是「空」的占位：`boss-cookies.json` 的内容是一个空数组 `[]` `packages/geek-auto-start-chat-with-boss/default-storage-file/boss-cookies.json:1`，`boss-local-storage.json` 是一个空对象 `{}` `packages/geek-auto-start-chat-with-boss/default-storage-file/boss-local-storage.json:1`。首次运行时 `ensureStorageFileExist()` 会在存储目录不存在对应文件时，用这些模板内容写入初始文件 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:189-203`。也就是说，全新安装后这两份凭据默认为空，必须先经过一次登录采集才会被真实数据填充。

#### 读写通道

凭据的读取统一走 `readStorageFile(fileName)`，写入统一走 `writeStorageFile(fileName, content)`：读取时若文件缺失会先补齐模板、若解析失败会删除损坏文件并回退到模板内容 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:205-236`；写入默认以 `JSON.stringify` 序列化后落盘 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:238-251`。凭据的三个典型触点分别是：登录助手采集完成后 `writeStorageFile('boss-cookies.json', cookies)` `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:114`、CLI 主流程启动时 `readStorageFile('boss-cookies.json')` `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:35`、以及打开真实站点时同时读取两份文件 `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:366-367`。这些工具函数的完整语义见 [9 配置系统](#sec-9)。

#### Cookie 对象的字段

写入 `boss-cookies.json` 的每个元素是 Puppeteer `page.cookies()` 返回的 Cookie 对象 `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:109`。项目自身的格式校验只强制其中 7 个字段（见 [6.2](#sec-6-2)），其余字段由 Puppeteer 附带：

| 字段 | 类型 | 含义 | 是否被 `checkCookieListFormat` 强制 |
| :--- | :--- | :--- | :--- |
| `name` | string | Cookie 名 | 是 |
| `value` | string | Cookie 值（登录态核心） | 是 |
| `domain` | string | 作用域名（如 `.zhipin.com`） | 是 |
| `path` | string | 作用路径 | 是 |
| `secure` | boolean | 仅经 HTTPS 发送 | 是 |
| `session` | boolean | 是否会话级（不持久化到磁盘） | 是 |
| `httpOnly` | boolean | 是否禁止 JS 读取 | 是 |
| `expires` | number | 过期时间戳（`page.cookies()` 附带） | 否 |
| `sameSite` | string | 同站策略；复用时被改写为 `unspecified`（见 [6.6](#sec-6-6)） | 否 |

必须字段集来自 `checkCookieListFormat` 内部的 `allExpectKeySet` `packages/ui/src/common/utils/cookie.ts:2-10`；`sameSite` 在注入回浏览器时的改写见 `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:377-380`。

> **注 —— localStorage 快照的写入路径不对称**：`boss-local-storage.json` 有明确的**消费**路径（`launchBossSite` 通过 `setDomainLocalStorage` 注入，见 [6.6](#sec-6-6)），但在本节涉及的登录采集代码里并未见到对应的**生产**路径——登录助手 `main()` 只采集并写回 Cookie，未采集 localStorage `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:109-114`。因此该文件在纯登录流程中通常保持为默认空对象 `{}`；其真实内容的**生产方**是自动开聊核心的 `storeStorage(page)`——它并行读取当前页 `page.cookies()` 与 `page.evaluate(() => JSON.stringify(window.localStorage))` 再写回这两个文件 `packages/geek-auto-start-chat-with-boss/index.mjs:1757-1772`，并在主循环多个节点被 `await storeStorage(page).catch(() => void 0)` 调用（用户信息校验通过后 `:710`、切换职位来源后 `:887`、成功开聊后 `:1566`、当日次数用尽分支 `:1621`），即 `boss-local-storage.json` 是自动开聊过程中从已登录直聘页「就地采下」的，逐行见 [4 自动开聊核心](#sec-4)。

**Sources:** `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:178-251`, `packages/geek-auto-start-chat-with-boss/default-storage-file/boss-cookies.json:1`, `packages/geek-auto-start-chat-with-boss/default-storage-file/boss-local-storage.json:1`, `packages/ui/src/common/utils/cookie.ts:2-10`, `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:109-114`

---

<a id="sec-6-2"></a>

### 6.2 凭据校验：结构校验与运行时有效性双层检测

#### 目的与范围

项目对「登录是否有效」做了**两层、语义不同**的判断：第一层是纯结构校验（Cookie 列表长什么样），第二层是运行时有效性（拿这份 Cookie 去请求用户信息接口能否成功）。两层分别对应自动开聊主流程里的两个 tapable 钩子（见 [6.5](#sec-6-5)）。

#### 第一层：结构校验 `checkCookieListFormat`

`checkCookieListFormat(cookies)` 返回真，当且仅当：`cookies` 是数组、长度非零、且每个元素都至少拥有 `name / value / domain / path / secure / session / httpOnly` 这 7 个键 `packages/ui/src/common/utils/cookie.ts:1-27`。实现上先比较键集合大小、再逐键检查是否存在 `packages/ui/src/common/utils/cookie.ts:14-25`。

> **注 —— 结构校验不等于登录有效**：`checkCookieListFormat` 只看字段是否齐全，**不检查 `value` 是否为真实登录态、也不检查 `expires` 是否过期**。一份字段齐全但早已失效的 Cookie 能通过这一层校验 `packages/ui/src/common/utils/cookie.ts:11-26`。真正的「登录是否有效」由第二层兜底。

#### 第二层：运行时有效性（userInfo 响应码）

第二层不看 Cookie 本身，而看用它发起的用户信息请求的业务码：在 `userInfoResponse` 钩子里，`userInfoResponse.code === 0` 才判为「登录有效」，否则视为失效并触发重新登录 `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:77-92`。两层校验分别对应发送给 GUI 的两个前置检查步骤 `id`：结构层是 `basic-cookie-check`、运行时层是 `login-status-check` `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:53-56`、`packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:84-88`。

**Sources:** `packages/ui/src/common/utils/cookie.ts:1-27`, `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:14-15`, `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:77-92`

---

<a id="sec-6-3"></a>

### 6.3 BOSS 登录助手：CookieAssistant 窗口与预加载扩展子进程

#### 目的与范围

「BOSS 登录助手」不是一个进程，而是三个协作单元：Electron 主进程里的 **CookieAssistant 窗口**（一个 `BrowserWindow`，负责 UI 与编排）、由它派生的**登录子进程**（`--mode=launchBossZhipinLoginPageWithPreloadExtension`，负责用 Puppeteer 真正跑一个 Chrome 完成扫码/登录），以及作为前置条件的 **BrowserAssistant 窗口**（负责在没有可用浏览器时找/下载浏览器）。三者的进程与窗口拓扑如下。

```mermaid
graph TB
    subgraph "Electron 主进程"
        CAW["CookieAssistant 窗口<br/>cookieAssistantWindow.ts"]
        LWCA["loginWithCookieAssistant()<br/>login-with-cookie-assistant.ts"]
        BAW["BrowserAssistant 窗口<br/>browserAssistantWindow.ts"]
        DISPATCH["运行模式分发<br/>src/main/index.ts:43-49"]
    end
    subgraph "登录子进程 (--mode=launchBoss...)"
        FLOW["launchBossZhipinLoginPageWithPreloadExtension()<br/>LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts"]
        MAIN["main()<br/>launch-...-preload-extension/index.mjs"]
    end
    CHROME[("Puppeteer Chrome<br/>+ EditThisCookie 扩展")]
    STORE[("boss-cookies.json<br/>~/.geekgeekrun/storage")]

    LWCA -->|"createCookieAssistantWindow()"| CAW
    CAW -->|"childProcess.spawn (stdio fd3+ipc)"| DISPATCH
    DISPATCH -->|"import & 调用"| FLOW
    FLOW -->|"main()"| MAIN
    MAIN -->|"puppeteer.launch()"| CHROME
    MAIN -->|"writeStorageFile()"| STORE
    CAW -.->|"无可用浏览器时 configWithBrowserAssistant()"| BAW
```

**Sources:** `packages/ui/src/main/window/cookieAssistantWindow.ts:10-137`, `packages/ui/src/main/index.ts:43-49`, `packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts:11-62`, `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:28-114`

#### CookieAssistant 窗口：编排者

`createCookieAssistantWindow()` 建一个 960×720、始终置顶片刻后取消置顶、自动隐藏菜单栏且可缩放的窗口（有系统边框 `frame: true`、`autoHideMenuBar: true`、`resizable: true`），开发态加载 `#/cookieAssistant` 路由、生产态加载本地 HTML `packages/ui/src/main/window/cookieAssistantWindow.ts:17-45`。窗口注册两个 IPC 监听：`launch-bosszhipin-login-page-with-preload-extension`（启动登录子进程）与 `kill-bosszhipin-login-page-with-preload-extension`（杀掉子进程）`packages/ui/src/main/window/cookieAssistantWindow.ts:118-129`。窗口关闭时会连带杀子进程并注销这两个监听，避免泄漏 `packages/ui/src/main/window/cookieAssistantWindow.ts:130-134`。

启动前先解决「用哪个浏览器」：`launchHandler` 调 `getLastUsedAndAvailableBrowser()`，若无则弹 BrowserAssistant 自动查找，仍无则弹错误框并中止 `packages/ui/src/main/window/cookieAssistantWindow.ts:58-82`。拿到可执行路径后，通过 `PUPPETEER_EXECUTABLE_PATH` 环境变量透传给子进程 `packages/ui/src/main/window/cookieAssistantWindow.ts:83-86`。子进程用 `childProcess.spawn(process.argv[0], [...,'--mode=launchBossZhipinLoginPageWithPreloadExtension'], { stdio: [null, null, null, 'pipe', 'ipc'] })` 派生——注意 `stdio` 的第 4 位（fd 3）是 `'pipe'`，这就是子进程回传采集结果的专用通道 `packages/ui/src/main/window/cookieAssistantWindow.ts:87-96`。

主进程通过 `JSONStream.parse()` 消费 fd-3 上的消息：收到 `BOSS_ZHIPIN_COOKIE_COLLECTED` 就 `webContents.send` 转发给渲染层；子进程退出则向渲染层发 `BOSS_ZHIPIN_LOGIN_PAGE_CLOSED` `packages/ui/src/main/window/cookieAssistantWindow.ts:97-116`。fd-3 帧协议的细节见 [11 进程管理与 IPC](#sec-11)，渲染层如何呈现这些事件见 [13 渲染进程界面](#sec-13)。

> **注 —— 重复调用可能泄漏窗口（疑似 bug）**：`createCookieAssistantWindow()` 在检测到已有窗口时只调用 `cookieAssistantWindow!.show()`，随后**无条件**用 `new BrowserWindow(...)` 覆盖同名变量，旧窗口被显示后即失去引用、不会关闭 `packages/ui/src/main/window/cookieAssistantWindow.ts:14-17`。相较之下，`createBrowserAssistantWindow()` 对已有窗口是先 `close()` 再新建 `packages/ui/src/main/window/browserAssistantWindow.ts:26-28`。两处「已存在」分支处理不一致，前者疑似会泄漏一个已显示的窗口。

#### `loginWithCookieAssistant()`：把窗口生命周期包成 Promise

`loginWithCookieAssistant()` 是登录助手的统一入口（被主动/被动两条路径共用）。它 `createCookieAssistantWindow()` 打开窗口，`ipcMain.once('cookie-saved', handler)` 等渲染层确认已保存，`handler` 置 `processDone = true` 并关闭窗口 `packages/ui/src/main/features/login-with-cookie-assistant.ts:4-13`。窗口 `closed` 时按 `processDone` 决议：成功则 `resolve(true)`，否则 `reject(new Error('USER_CANCELLED_LOGIN'))` `packages/ui/src/main/features/login-with-cookie-assistant.ts:14-21`。`USER_CANCELLED_LOGIN` 这个错误串是被动路径判断「用户取消」的关键信号（见 [6.5](#sec-6-5)）。

#### 预加载扩展（EditThisCookie）的落地机制

登录子进程启动的 Chrome 会预加载一个 `EditThisCookie` 扩展：`puppeteer.launch({ headless: false, pipe: true, enableExtensions: [editThisCookieExtensionPath] })` `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:31-35`。扩展目录 `editThisCookieExtensionPath` 位于 `~/.geekgeekrun/chrome-extensions/EditThisCookie` `packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs:23`。

`ensureEditThisCookie()` 负责把随包分发的 `EditThisCookie.zip` 解压到该目录，并用两个标志控制是否需要重解压：版本文件 `GEEKGEEKRUN_EDIT_VERSION`（当磁盘版本 `< APP_GEEKGEEKRUN_EDIT_VERSION`（当前为 `1`）时重解压）与完成标志文件 `EXTRACT_DONE`（缺失也触发重解压）`packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs:35-56`。需要重解压时先递归删除旧目录，`extractZip` 解压后写入空的 `EXTRACT_DONE` `packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs:57-81`。zip 源路径由 `app.getAppPath()` + `node_modules/<包名>/extensions/EditThisCookie.zip` 拼出 `packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs:26-33`，`extract-zip` 是该包的直接依赖 `packages/launch-bosszhipin-login-page-with-preload-extension/package.json:14`。

> **注 —— EditThisCookie 在自动流程里更像历史遗留的手动兜底**：登录浏览器虽预加载了该扩展，但自动化采集 Cookie 走的是 Puppeteer 的 `page.cookies()`，并不经过扩展 `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:109`。CLI 主流程在无 Cookie 时打印的提示 `'There is no cookies. You can save a copy with EditThisCookie extension.'` 揭示了它的本来用途——早期由用户手动用 EditThisCookie 导出 Cookie 存入 `boss-cookies.json` `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:44-46`。如今 UI 流程已自动化，扩展更多是保留给手动排障/兜底的入口。

#### BrowserAssistant 窗口：前置浏览器发现

BrowserAssistant 是登录的**前置条件窗口**：当没有可用浏览器时被 `configWithBrowserAssistant()` 拉起。它是一个 800×400 窗口，按 `autoFind` 参数加载 `#/browserAssistant` 或 `#/browserAutoFind` 路由 `packages/ui/src/main/window/browserAssistantWindow.ts:29-62`。它用 `registerHandleWithWindow` 注册四个随窗口生命周期自动注销的 IPC handler：`get-any-available-puppeteer-executable`、`get-last-used-and-available-browser`、`save-last-used-and-available-browser-info`、`download-browser-with-downloader` `packages/ui/src/main/window/browserAssistantWindow.ts:68-100`。浏览器可执行文件的发现/下载逻辑本身属于 [7 浏览器自动化与反检测](#sec-7)。

**Sources:** `packages/ui/src/main/window/cookieAssistantWindow.ts:10-137`, `packages/ui/src/main/window/browserAssistantWindow.ts:21-103`, `packages/ui/src/main/features/login-with-cookie-assistant.ts:4-23`, `packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs:23-82`, `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:31-35`, `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:44-46`

---

<a id="sec-6-4"></a>

### 6.4 登录流程时序（端到端）

#### 目的与范围

把 [6.3](#sec-6-3) 的静态拓扑展开成一条时间线：从渲染层点「登录」到 Cookie 落盘、窗口关闭、Promise 决议。参与者用真实模块名标注，便于按图索源。

```mermaid
sequenceDiagram
    participant R as "渲染层 CookieAssistant<br/>(#/cookieAssistant)"
    participant M as "主进程 cookieAssistantWindow.ts"
    participant S as "登录子进程 index.mjs main()"
    participant C as "Puppeteer Chrome"
    participant F as "boss-cookies.json"

    R->>M: "IPC launch-bosszhipin-login-page-with-preload-extension"
    M->>M: "getLastUsedAndAvailableBrowser() / 必要时拉 BrowserAssistant"
    M->>S: "spawn(--mode=..., stdio fd3+ipc)"
    S->>M: "fd3: {type:INITIALIZE_PUPPETEER}"
    S->>C: "puppeteer.launch(enableExtensions:[EditThisCookie])"
    S->>C: "blockNavigation(非 zhipin.com 一律 abort)"
    S->>C: "goto https://www.zhipin.com/web/user/"
    Note over C: "用户扫码 / 手机号登录"
    C-->>S: "response: qrcode/loginConfirm | dispatcher | login/phoneV2"
    C-->>S: "waitForNavigation()"
    S->>C: "点击 .header-home-logo 回首页 + 处理 security-check.html"
    S->>C: "page.cookies()"
    C-->>S: "cookies[]"
    S->>F: "writeStorageFile('boss-cookies.json', cookies)"
    S->>S: "loginEventBus.emit('cookie-collected', cookies)"
    S->>M: "fd3: {type:BOSS_ZHIPIN_COOKIE_COLLECTED, cookies}"
    M->>R: "webContents.send('BOSS_ZHIPIN_COOKIE_COLLECTED')"
    R->>M: "IPC cookie-saved"
    M->>M: "cookieAssistantWindow.close()"
    M->>R: "webContents.send('BOSS_ZHIPIN_LOGIN_PAGE_CLOSED')"
    Note over M: "window 'closed' → loginWithCookieAssistant resolve(true)"
```

**Sources:** `packages/ui/src/main/window/cookieAssistantWindow.ts:52-116`, `packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts:20-61`, `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:61-114`, `packages/ui/src/main/features/login-with-cookie-assistant.ts:13-21`

#### 登录子进程的启动握手

子进程入口 `launchBossZhipinLoginPageWithPreloadExtension()` 先注册 `process.on('disconnect', () => app.exit())` 使自身随父进程一同退出，并隐藏 dock 图标 `packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts:12-13`。随后打开 fd-3 写流，先发一帧 `{ type: 'INITIALIZE_PUPPETEER' }` 告知父进程开始初始化 `packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts:14-25`。它再次确认浏览器可执行文件（无则 `configWithBrowserAssistant({ autoFind: true })`，仍无则弹框并 `app.exit(1)`）并 `initPuppeteer()` `packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts:26-50`。最后订阅 `loginEventBus.once('cookie-collected', ...)`，把采集到的 Cookie 以 `BOSS_ZHIPIN_COOKIE_COLLECTED` 帧写回 fd-3，然后调用登录包的 `main()` `packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts:52-61`。

> **注 —— `initPuppeteer()` 被调用两次**：flow 入口先调一次 `initPuppeteer()` 做失败即退的守卫 `packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts:43-50`，随后 `main()` 内部又调了一次 `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:30`。两次初始化是否幂等取决于 `initPuppeteer` 的实现，详见 [7 浏览器自动化与反检测](#sec-7)。

#### 登录浏览器的锁定与成功判定

进入 `main()` 后有三处关键控制。其一，`browser.on('targetcreated', closeNewTabs)` 用一个 `WeakSet` 去重，给每个新标签页挂一次性的 `domcontentloaded → page.close()`，即自动关掉除首页外的所有新开标签，防止登录过程中弹窗/新窗口干扰 `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:37-51`。其二，`blockNavigation(page, req => !req.url().startsWith('https://www.zhipin.com'))` 拦截主框架的导航请求，凡不指向 `zhipin.com` 的一律 `abort`，把登录浏览器锁死在直聘域内 `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:61`、`packages/utils/puppeteer/block-navigation.mjs:1-24`。其三，登录成功的判定是「三选一响应 + 一次导航」：`Promise.race` 等 `qrcode/loginConfirm`、`qrcode/dispatcher`、`login/phoneV2` 三个响应之一，并配合 `page.waitForNavigation()` `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:64-91`。

判定成功后，代码点击 `.header-home-logo`（或退化为 `goto('https://www.zhipin.com/')`）回到首页、处理可能出现的 `security-check.html` 安全校验中转页，再 `page.cookies()` 采集、`emit('cookie-collected')` 并 `writeStorageFile` 落盘 `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:92-114`。另外，登录页一旦关闭，`page.once('close')` 会关掉浏览器并 `electron.app.quit()` 结束子进程，父进程据此感知登录窗口关闭 `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:55-59`。

**Sources:** `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:37-114`, `packages/utils/puppeteer/block-navigation.mjs:1-24`, `packages/ui/src/main/flow/LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts:12-61`

---

<a id="sec-6-5"></a>

### 6.5 Cookie 失效检测与处理插件（CookieInvalidHandlePlugin）

#### 目的与范围

前面几节讲的是「用户主动登录」。本节讲「被动补救」：在自动开聊主流程运行中一旦发现凭据不可用，如何**自动拉起同一个登录助手**并把新 Cookie 接回主流程。承载这套逻辑的是一个 tapable 插件 `CookieInvalidHandlePlugin`，它把自己挂到主流程的两个钩子上 `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:12-135`。

#### 钩子声明与插件注册（两条路径的差异）

自动开聊主流程有两套实现：纯 CLI 的 `main.mjs`，与 Electron worker 的 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`。两者都声明了 `cookieWillSet` 与 `userInfoResponse` 钩子，但**类型不同**：

| 钩子 | CLI (`main.mjs`) | Electron worker (`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts`) |
| :--- | :--- | :--- |
| `cookieWillSet` | `SyncHook(['cookies'])` `:53` | `AsyncSeriesHook(['cookies'])` `:108` |
| `userInfoResponse` | `AsyncSeriesHook(['userInfo'])` `:54` | `AsyncSeriesHook(['userInfo'])` `:109` |
| 是否注册本插件 | 否（`initPlugins` 只挂 Dingtalk/Sqlite） `:38-41` | 是（`new CookieInvalidHandlePlugin().apply(hooks)`） `:46` |

钩子声明见 `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:53-54` 与 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:108-109`；插件仅在 worker 路径注册 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:46`、`packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:38-41`。

> **注 —— 本插件是 worker/UI 专属，与 CLI 的 SyncHook 不兼容**：`CookieInvalidHandlePlugin` 用 `tapPromise` 注册 `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:14`、`packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:77`，而 `tapPromise` 只能挂在异步钩子上。CLI 的 `cookieWillSet` 是 `SyncHook`，若在 CLI 里注册本插件会抛错——但 CLI 根本没注册它，所以不会出问题。这也解释了为什么失效自动补救（弹登录窗）只在 Electron 版存在：CLI 无 Cookie 时是直接 `process.exit(COOKIE_INVALID)` 退出 `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:44-47`。插件依赖 Electron 的 `app`、窗口与 `sendToDaemon`，本身也无法脱离 UI 运行。

#### 两个钩子的处理逻辑

`cookieWillSet`（写 Cookie 前，结构层把关）：`while (!checkCookieListFormat(cookies))` 循环——只要结构不合法就关掉当前浏览器、`loginWithCookieAssistant()` 弹窗登录、`sleep(2000)` 后重新 `readStorageFile('boss-cookies.json')` 校验；一旦合法就**原地清空并回填** `cookies` 数组（`cookies.length = 0` 后逐个 `push`，保持引用不变，让主流程拿到新值）`packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:14-45`。若用户取消（`USER_CANCELLED_LOGIN`），上报 `basic-cookie-check: rejected` 并抛 `LOGIN_STATUS_INVALID`；正常通过则上报 `basic-cookie-check: fulfilled` `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:46-75`。

`userInfoResponse`（拿到用户信息响应后，运行时层兜底）：`code === 0` 则上报 `login-status-check: fulfilled` 直接返回 `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:78-92`；否则关浏览器、`writeStorageFile('boss-cookies.json', [])` 清空失效凭据、`loginWithCookieAssistant()` 重新登录 `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:93-113`。用户取消则上报 `login-status-check: rejected` 抛 `LOGIN_STATUS_INVALID`；登录成功也仍 `return Promise.reject(new Error('THROW_FOR_RETRY'))` `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:114-132`——用一个「重试」异常让整个主循环带着新凭据从头再跑一遍。

弹窗前后都对 macOS dock 做了 `app?.dock?.show()` / `app?.dock?.hide()` 包裹 `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:31-36`、`packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:108-113`。发给守护进程的前置检查消息（`worker-to-gui-message` / `prerequisite-step-by-step-check`）经 `sendToDaemon` 传递，其管道见 [11 进程管理与 IPC](#sec-11)。

```mermaid
flowchart TD
    A["主流程触发 cookieWillSet / userInfoResponse"] --> B{"哪个钩子?"}
    B -->|"cookieWillSet"| C{"checkCookieListFormat(cookies)?"}
    C -->|"合法"| D["上报 basic-cookie-check: fulfilled"]
    C -->|"不合法"| E["关浏览器 → loginWithCookieAssistant()"]
    E --> F{"用户取消?"}
    F -->|"是 USER_CANCELLED_LOGIN"| G["basic-cookie-check: rejected<br/>throw LOGIN_STATUS_INVALID"]
    F -->|"否"| H["readStorageFile 回填 cookies 数组"] --> C
    B -->|"userInfoResponse"| I{"userInfo.code === 0?"}
    I -->|"是"| J["上报 login-status-check: fulfilled"]
    I -->|"否"| K["关浏览器 → 清空 cookies → loginWithCookieAssistant()"]
    K --> L{"用户取消?"}
    L -->|"是"| M["login-status-check: rejected<br/>throw LOGIN_STATUS_INVALID"]
    L -->|"否"| N["reject THROW_FOR_RETRY (整轮重试)"]
```

**Sources:** `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:12-135`, `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:44-54`, `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:46-109`

---

<a id="sec-6-6"></a>

### 6.6 凭据消费：向真实浏览器注入 Cookie 与 localStorage（launchBossSite）

#### 目的与范围

采集与补救之外，凭据还有一个主要消费方：「打开 BOSS 官网」功能（`--mode=launchBossSite`）。它把存好的会话状态注入一个真实浏览器，让用户在已登录状态下手动浏览，同时后台记录数据。本节只关注其**凭据注入**部分；页面数据采集入库属于 [7 浏览器自动化与反检测](#sec-7) 与数据库章节。

#### 注入流程

`launchBossSite()` 先 `ensureEditThisCookie()`，再 `readStorageFile` 读出 `boss-cookies.json` 与 `boss-local-storage.json` `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:363-367`。启动带 EditThisCookie 扩展的浏览器后，逐个 `page.setCookie(...)` 注入 Cookie；注入前若 Cookie 含 `sameSite` 字段，一律改写为 `'unspecified'` `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:369-381`。localStorage 则通过 `setDomainLocalStorage(browser, 'https://www.zhipin.com/desktop/', bossLocalStorage)` 注入 `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:383-384`。

> **注 —— `sameSite` 改写是 Puppeteer 注入的适配**：`page.cookies()` 采集时可能带上 `Strict/Lax/None` 等值，直接回灌 `setCookie` 在部分组合下会被拒；统一改成 `'unspecified'` 规避这一约束 `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:377-380`。这也意味着复用时不保留原始的同站策略。

`setDomainLocalStorage` 的手法值得一提：它新开一页、开启请求拦截并对**所有**请求回一个 `200 text/plain ':)'` 的假响应，从而在不真正加载目标站的前提下让页面「处于」该 origin，再 `page.evaluate` 逐键 `localStorage.setItem` 写入，最后关页 `packages/utils/puppeteer/local-storage.mjs:1-18`。这样既快又不触发目标站脚本。

注入完成后，`launchBossSite` 通过 fd-3 与父进程做握手（`SUB_PROCESS_OF_OPEN_BOSS_SITE_READY` 等），并监听 `NEW_WINDOW` 指令开新标签 `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:386-413`；`targetcreated` 时挂请求监听器采集职位/聊天数据，`targetdestroyed` 且无剩余页面时杀浏览器进程 `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:415-432`。这些属进程编排与数据采集，详见 [11 进程管理与 IPC](#sec-11) 与 [7 浏览器自动化与反检测](#sec-7)。

**Sources:** `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:363-437`, `packages/utils/puppeteer/local-storage.mjs:1-18`

---

<a id="sec-6-7"></a>

### 6.7 逐行解读：launch-bosszhipin-login-page-with-preload-extension/index.mjs

本文件是登录采集的核心（119 行）。它导出 `main()`（在登录子进程内运行）和一个 `loginEventBus` 事件总线，负责启动受控浏览器、锁定在直聘域、判定登录成功、采集并落盘 Cookie。

**第 22–35 行 —— 事件总线与浏览器启动**

```javascript
22  import { EventEmitter } from 'node:events'
23
24  export const loginEventBus = new EventEmitter()
25
26  const __dirname = url.fileURLToPath(new URL('.', import.meta.url))
27
28  export async function main() {
29    await ensureEditThisCookie()
30    const { puppeteer } = await initPuppeteer()
31    const browser = await puppeteer.launch({
32      headless: false,
33      pipe: true,
34      enableExtensions: [editThisCookieExtensionPath]
35    })
```

`loginEventBus` 是本进程内 `main()` 与外层 flow 之间的解耦手段——`main()` 不直接写管道，只 `emit('cookie-collected')`，由 flow 订阅后再写 fd-3（见 [6.4](#sec-6-4)）。`main()` 先 `ensureEditThisCookie()` 确保扩展就位，再 `initPuppeteer()` 取 puppeteer 实例。启动参数三点关键：`headless: false`（必须有界面供扫码）、`pipe: true`（用管道而非 WebSocket 与浏览器通信）、`enableExtensions` 预加载 EditThisCookie。

> **注 —— `runtimeFolderPath` 导入未使用**：文件从 `./utils.mjs` 同时导入了 `runtimeFolderPath`、`ensureEditThisCookie`、`editThisCookieExtensionPath` `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:16-20`，但 `runtimeFolderPath` 在本文件中并未被引用，属可清理的死导入。

**第 37–51 行 —— 自动关闭多余标签**

```javascript
37    const closeAttachedSet = new WeakSet()
38    browser.on('targetcreated', async function closeNewTabs(target) {
39      let targetBrowser = target.browser();
40      const pages = await targetBrowser.pages()
41      console.log(pages)
42      for (let i = 1; i < pages.length; i++) {
43        const page = pages[i]
44        if (!closeAttachedSet.has(page)) {
45          closeAttachedSet.add(page)
46          page.once('domcontentloaded', () => {
47            page.close()
48          })
49        }
50      }
51    })
```

每当有新 target 产生，就遍历除首页（下标 0）外的所有页面，给每个尚未处理过的页面挂一次性的 `domcontentloaded → close`。用 `WeakSet` 记录已处理页面，避免对同一页重复挂监听。语义是：登录窗只允许存在第一个标签页，任何后续新开页（广告、跳转弹窗等）在内容加载后立即关闭，保证扫码流程不被打断。

> **注 —— 调试日志残留**：第 41 行 `console.log(pages)` 会在每次 `targetcreated` 时打印整个 pages 数组，属开发期遗留的噪声日志。

**第 53–62 行 —— 首页、退出联动与导航锁**

```javascript
53    const [page] = await browser.pages();
54
55    page.once('close', async () => {
56      browser.close()
57      const electron = await import('electron')
58      electron.app.quit()
59    })
60
61    const { dispose: disposeNavigationLock } = await blockNavigation(page, (req) => !req.url().startsWith('https://www.zhipin.com'))
62    await page.goto('https://www.zhipin.com/web/user/');
```

取首个页面作为登录页。`page.once('close')` 把「用户关掉登录页」这一动作联动为「关浏览器 + 退出 Electron 子进程」，从而让父进程（CookieAssistant 窗口）通过子进程 `exit` 感知到登录结束。`blockNavigation` 装上导航锁：谓词 `req.url()` 不以 `https://www.zhipin.com` 开头即为真，被拦截 `abort`（实现见 `packages/utils/puppeteer/block-navigation.mjs:5-15`）。随后 `goto` 直聘的用户登录页。注意 `disposeNavigationLock` 已解构出来但后续未调用——导航锁在整个登录期一直生效，直到进程退出。

**第 64–91 行 —— 登录成功的判定**

```javascript
64    const loginSuccessPromiseList = [
65      page.waitForResponse(
66        (response) =>
67          response.url().startsWith('https://www.zhipin.com/wapi/zppassport/qrcode/loginConfirm'),
68        {
69          timeout: 0
70        }
71      ),
72      page.waitForResponse(
73        (response) =>
74          response.url().startsWith('https://www.zhipin.com/wapi/zppassport/qrcode/dispatcher'),
75        {
76          timeout: 0
77        }
78      ),
79      page.waitForResponse(
80        (response) =>
81          response.url().startsWith('https://www.zhipin.com/wapi/zppassport/login/phoneV2'),
82        { timeout: 0 }
83      )
84    ]
85
86    Promise.all([
87      Promise.race(loginSuccessPromiseList),
88      page.waitForNavigation({
89        timeout: 0
90      }),
91    ]).then(async () => {
```

登录成功没有单一信号，代码用 `Promise.race` 等三种登录方式的任一后端响应：扫码确认（`qrcode/loginConfirm`）、扫码派发（`qrcode/dispatcher`）、手机号登录（`login/phoneV2`）。所有 `waitForResponse` 都 `timeout: 0`（无限等，因为用户操作耗时不可预测）。再用 `Promise.all` 把「命中某个响应」和「页面确实发生了一次导航」两个条件都满足，才认定登录成功——单看响应不够，还要看页面真的跳转了。

**第 91–114 行 —— 回首页、过安检、采集落盘**

```javascript
91    ]).then(async () => {
92      await sleep(2000)
93      const headerLogoAnchorHandler = await page.$('.header-home-logo')
94      return Promise.all([
95        headerLogoAnchorHandler ? headerLogoAnchorHandler.click() : page.goto('https://www.zhipin.com/'),
96        page.waitForNavigation({
97          timeout: 0,
98        })
99      ])
100   }).then(async () => {
101     if (
102       page.url().startsWith('https://www.zhipin.com/web/common/security-check.html')
103     ) {
104       await page.waitForNavigation({
105         timeout: 0,
106       })
107     }
108     await sleep(2000)
109     const cookies = await page.cookies()
110     loginEventBus.emit(
111       'cookie-collected',
112       cookies
113     )
114     return writeStorageFile('boss-cookies.json', cookies)
```

登录后不立即取 Cookie，而是先回首页把会话「坐实」：`sleep(2000)` 等页面稳定，找到 `.header-home-logo` 就点击、找不到就直接 `goto` 首页，并等一次导航。第二个 `.then` 处理一个易被忽略的中转：登录后可能被重定向到 `security-check.html` 安全校验页，此时再等一次导航把它走完。最后 `sleep(2000)` → `page.cookies()` 采集全部 Cookie → 先 `emit('cookie-collected')` 通知外层 flow 走管道回传，再 `writeStorageFile('boss-cookies.json', cookies)` 落盘。这里的「先 emit 再落盘」顺序意味着 UI 可能在磁盘写完前就收到通知，但两者都在同一微任务链上、时序差异可忽略。

**第 115–118 行 —— 兜底捕获**

```javascript
115   }).catch((err) => {
116     console.log(err)
117   })
118 }
```

整条 `Promise` 链尾部只 `console.log` 打印错误、不向上抛。也就是说，登录采集失败不会让子进程崩溃，用户可以关掉窗口重试；错误恢复的责任落在外层（用户重开登录窗，或被动路径的 `THROW_FOR_RETRY` 重试，见 [6.5](#sec-6-5)）。

#### 整体脉络

`index.mjs` 的 `main()` 是一台「受控扫码机」：`ensureEditThisCookie` 备好扩展 → 启动有头浏览器并锁死在直聘域、自动清理多余标签 → 用「三选一响应 + 导航」判定登录成功 → 回首页、过安检把会话坐实 → `page.cookies()` 采集，经 `loginEventBus` 通知外层并 `writeStorageFile` 落盘。它自身不碰管道、不碰 Electron 窗口，全靠 `loginEventBus` 与 `page.once('close')` 两个事件点与外层子进程 flow（[6.4](#sec-6-4)）解耦，采集结果最终服务于被动补救插件（[6.5](#sec-6-5)）和凭据消费方 `launchBossSite`（[6.6](#sec-6-6)）。

**Sources:** `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:1-119`, `packages/utils/puppeteer/block-navigation.mjs:1-24`, `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:238-251`

---

<a id="sec-7"></a>

## 7 浏览器自动化与反检测（Browser Automation & Anti-Detection）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/laodeng/index.js](packages/laodeng/index.js)
- [packages/laodeng/package.json](packages/laodeng/package.json)
- [packages/utils/puppeteer/block-navigation.mjs](packages/utils/puppeteer/block-navigation.mjs)
- [packages/utils/puppeteer/local-storage.mjs](packages/utils/puppeteer/local-storage.mjs)
- [packages/utils/puppeteer/wait.mjs](packages/utils/puppeteer/wait.mjs)
- [packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts](packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts)
- [packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts](packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts)
- [packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts](packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts)
- [packages/geek-auto-start-chat-with-boss/index.mjs](packages/geek-auto-start-chat-with-boss/index.mjs)（仅 `initPuppeteer()` 装配段，第 91–114 行）
- [patches/find-chrome-bin@2.0.4.patch](patches/find-chrome-bin@2.0.4.patch)
- [patches/puppeteer-extra-plugin-anonymize-ua@2.4.6.patch](patches/puppeteer-extra-plugin-anonymize-ua@2.4.6.patch)
- [packages/ui/src/common/constant.ts](packages/ui/src/common/constant.ts)（`EXPECT_CHROMIUM_BUILD_ID`）
- [packages/ui/src/main/constant.ts](packages/ui/src/main/constant.ts)（`cacheDir`）
- [packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs](packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs)（`blockNavigation` 调用方）
- [packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts](packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts)（`waitForPage` 调用方）

</details>

本项目用 Puppeteer 24 + puppeteer-extra 插件栈驱动一个**真实的** Chrome（Chrome for Testing）去操作 `zhipin.com`，并尽量规避风控/反爬（anti-bot / anti-detection）检测。本节讲三件事：

1. **插件栈装配** —— `initPuppeteer()` 如何把三个 puppeteer-extra 插件（`StealthPlugin`、自定义 `LaodengPlugin`、`AnonymizeUaPlugin`）挂到共享的 puppeteer-extra 实例上（[7.1](#sec-7-1)、[7.2](#sec-7-2)）；
2. **反检测的具体手段** —— 尤其是自研 `laodeng` 插件对 `Function.prototype.toString` 和 `console` 的劫持（逐行解读见 [7.3](#sec-7-3)）；
3. **页面级工具与浏览器分发** —— 拦截导航、注入 localStorage、等待页面（[7.4](#sec-7-4)），以及 Chrome 可执行文件的查找/下载（[7.5](#sec-7-5)）与依赖补丁（[7.6](#sec-7-6)）。

装配后的 `puppeteer` 实例由**自动开聊核心**消费——它负责 `launch`、拿到 `page`、设置 cookie 并调用本节的页面工具，详见 [4 自动开聊核心](#sec-4)；登录态与 localStorage 的注入时机见 [6 会话与登录](#sec-6)；`buildId`、`cacheDir` 等取值属于 [9 配置系统](#sec-9)；`DOWNLOAD_DEPENDENCIES` 作为独立 Electron 子进程运行、经 fd 3 管道回传进度，属于 [11 进程管理](#sec-11)；两个 pnpm 依赖补丁的全局背景见 [1 总览](#sec-1)。

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:84-114`, `packages/laodeng/index.js:1-157`

---

<a id="sec-7-1"></a>

### 7.1 puppeteer-extra 插件栈与 initPuppeteer 装配

#### 目的与范围

`initPuppeteer()` 是整个浏览器自动化的入口装配点。它在生产环境用**动态 `import()`** 并行加载 puppeteer-extra 与三个插件，取各自的 `default` 导出，然后依次 `puppeteer.use(...)` 注册，最后把这些引用返回给调用方 `packages/geek-auto-start-chat-with-boss/index.mjs:91-114`。

```javascript
91  export async function initPuppeteer () {
92    // production
93    const importResult = await Promise.all(
94      [
95        import('puppeteer-extra'),
96        import('puppeteer-extra-plugin-stealth'),
97        import('@geekgeekrun/puppeteer-extra-plugin-laodeng'),
98        import('puppeteer-extra-plugin-anonymize-ua')
99      ]
100   )
101   puppeteer = importResult[0].default
102   StealthPlugin = importResult[1].default
103   LaodengPlugin = importResult[2].default
104   AnonymizeUaPlugin = importResult[3].default
105   puppeteer.use(StealthPlugin())
106   puppeteer.use(LaodengPlugin())
107   puppeteer.use(AnonymizeUaPlugin({ makeWindows: false }))
```

这里的 `puppeteer` 变量拿到的是 **puppeteer-extra 的默认导出**（`importResult[0].default`），即那个支持 `.use()` 插件机制的包装实例，而不是原生 puppeteer `packages/geek-auto-start-chat-with-boss/index.mjs:95,101`。三次 `puppeteer.use()` 按 **Stealth → Laodeng → Anonymize** 的顺序注册；puppeteer-extra 在 `launch` 出浏览器、每次新建页面时会按注册顺序回调各插件的生命周期钩子（`onBrowser` / `onPageCreated` 等）`packages/geek-auto-start-chat-with-boss/index.mjs:105-107`。

三个插件的分工可用下图表示：

```mermaid
graph TB
    subgraph "initPuppeteer() —— packages/geek-auto-start-chat-with-boss/index.mjs:91-114"
        PE["puppeteer-extra (default)<br/>变量 puppeteer"]
        S["StealthPlugin()<br/>puppeteer-extra-plugin-stealth"]
        L["LaodengPlugin()<br/>@geekgeekrun/puppeteer-extra-plugin-laodeng"]
        A["AnonymizeUaPlugin({ makeWindows: false })<br/>puppeteer-extra-plugin-anonymize-ua"]
    end
    PE -->|"use() #1"| S
    PE -->|"use() #2"| L
    PE -->|"use() #3"| A

    Page["Chrome Page<br/>(zhipin.com)"]
    S -.->|"隐藏 navigator.webdriver 等指纹"| Page
    L -.->|"劫持 toString / 过滤 console"| Page
    A -.->|"改写 User-Agent (setUserAgent)"| Page
```

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:91-114`

> **注 —— `puppeteer` 变量的类型标注与实际值不符**：模块顶部把 `let puppeteer` 的 JSDoc 标为 `@type { import("puppeteer") }` `packages/geek-auto-start-chat-with-boss/index.mjs:84-87`，但运行时它实际持有的是 `puppeteer-extra` 的默认导出 `packages/geek-auto-start-chat-with-boss/index.mjs:101`。二者 API 大体兼容（都有 `launch`），该标注仅为编辑器补全服务，不代表真实模块来源，阅读时勿被误导。

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:84-114`

---

<a id="sec-7-2"></a>

### 7.2 反检测手段总览（三插件职责）

#### 目的与范围

本项目的反检测是**分层叠加**的：一层来自成熟的第三方 `stealth` 插件，一层来自自研 `laodeng` 插件，一层来自 UA 匿名插件。三者关注的检测面互不重叠。

| 层次 | 插件 / 机制 | 具体手段 | 关键位置 |
| :--- | :--- | :--- | :--- |
| 浏览器指纹（`navigator.webdriver`、`chrome` 对象、plugins/languages 等） | `StealthPlugin`（`puppeteer-extra-plugin-stealth`，第三方） | 打包了一组 evasion 模块，随 `puppeteer.use(StealthPlugin())` 一次性注册；本项目按黑盒使用，无自定义配置 | `packages/geek-auto-start-chat-with-boss/index.mjs:96,105` |
| 函数源码可探测性 + `console` 探测 | `LaodengPlugin`（自研，见 [7.3](#sec-7-3)） | 劫持 `Function.prototype.toString` 使被包装函数仍呈现 `[native code]`；过滤 `console` 的对象参数以阻断 DevTools/CDP 展开检测 | `packages/laodeng/index.js:30-39,87-110` |
| User-Agent 字符串 | `AnonymizeUaPlugin`（`puppeteer-extra-plugin-anonymize-ua`，已打补丁） | `stripHeadless`（默认开）去掉 `HeadlessChrome/` 标记；`makeWindows: false` 保留真实平台 token（见 [7.6](#sec-7-6)） | `packages/geek-auto-start-chat-with-boss/index.mjs:107`、`node_modules/puppeteer-extra-plugin-anonymize-ua/index.js:42-55` |

`StealthPlugin` 的内部 evasion 逻辑位于其 npm 包内（不在本仓库源码中），本文档将其视为一个「黑盒」——项目只调用无参的 `StealthPlugin()`，未传任何选项 `packages/geek-auto-start-chat-with-boss/index.mjs:105`。真正由本项目作者编写、可逐行审阅的反检测代码是 `laodeng` 插件，见下一节。

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:96,105-107`, `packages/laodeng/index.js:1-157`, `node_modules/puppeteer-extra-plugin-anonymize-ua/index.js:34-55`

---

<a id="sec-7-3"></a>

### 7.3 逐行解读：packages/laodeng/index.js

#### 目的与范围

`laodeng`（老登）是本项目**自研的 puppeteer-extra 插件**，包名 `@geekgeekrun/puppeteer-extra-plugin-laodeng`，入口即 `index.js`，以 CommonJS 编写 `packages/laodeng/package.json:2-5`。它做两件事：**(a)** 劫持页面里的 `Function.prototype.toString`，让所有被 hook/包装过的函数在被字符串化时仍表现为「原生」；**(b)** 过滤 `console` 的对象参数，阻断基于 DevTools/CDP 展开对象的自动化检测。整段脚本被序列化后注入**页面上下文**执行，因此不能闭包捕获任何 Node 侧变量。

**第 1–3 行 —— CommonJS 与基类**

```javascript
1  "use strict";
2
3  const { PuppeteerExtraPlugin } = require("puppeteer-extra-plugin");
```

插件继承 puppeteer-extra 的 `PuppeteerExtraPlugin` 基类。注意这里用 `require` 而非 `import`——虽然整个仓库以 ESM 为主，但 puppeteer-extra 的插件契约是 CommonJS，`package.json` 也把 `main` 指向 `./index.js` `packages/laodeng/package.json:5`。

**第 6–16 行 —— 保存原生 toString 与建立伪源码表**

```javascript
6  const stealthScript = () => {
7    "use strict";
...
11   const nativeFunctionToString = Function.prototype.toString;
...
16   const nativeSourceMap = new WeakMap();
```

`stealthScript` 是一个**自包含**函数：它会被 puppeteer 序列化后在页面里执行，所以内部不引用任何外部变量。第 11 行在任何篡改发生**之前**先抓住真正的 `Function.prototype.toString`——后续所有「看起来原生」的伪装都要靠它兜底。第 16 行的 `WeakMap` 用来把「被包装的函数」映射到「它应当对外呈现的伪原生源码字符串」；用 `WeakMap` 是为了让条目随函数被 GC 回收、且**不可枚举**（检测脚本无法遍历出这张表）。

**第 21–39 行 —— 劫持 Function.prototype.toString**

```javascript
21   const registerNativeSource = (fn, source) => {
22     try {
23       nativeSourceMap.set(fn, source);
24     } catch (_) {}
25   };
...
30   Object.defineProperty(Function.prototype, "toString", {
31     configurable: true,
32     writable: true,
33     value: function toString() {
34       if (nativeSourceMap.has(this)) {
35         return nativeSourceMap.get(this);
36       }
37       return nativeFunctionToString.call(this);
38     },
39   });
```

这是整个插件的**核心欺骗**。`registerNativeSource(fn, source)` 往表里登记「某函数应对外显示的源码」。随后 `Function.prototype.toString` 被重定义：对任意函数 `f` 调用 `f.toString()` 时，若 `f` 在表中，就返回登记好的伪源码；否则委托给真正的原生 `toString`。有了它，后面被包装/代理过的函数就能谎称自己是 `[native code]`，从而躲过「stringify 一个内置方法看它是不是被改过」这类检测。描述符只给了 `configurable`/`writable`，未设 `enumerable`（默认 `false`），与原生 `toString` 的不可枚举特性一致 `packages/laodeng/index.js:30-39`。

**第 44–47 行 —— 伪装 toString 自身**

```javascript
44   registerNativeSource(
45     Function.prototype.toString,
46     nativeFunctionToString.toString(),
47   );
```

劫持完 `toString` 后还要防「反向探测」：如果检测脚本执行 `Function.prototype.toString.toString()`，它不应看到上面那段 JS 函数体。于是这里把**被劫持的 toString** 的伪源码登记为**原生 toString 自己的源码字符串**（`nativeFunctionToString.toString()`），闭合了这层伪装 `packages/laodeng/index.js:44-47`。

**第 52–82 行 —— stealthify：包装函数但保持「原生外观」**

```javascript
52   const stealthify = (obj, prop, handler) => {
53     const original = obj[prop];
54     if (typeof original !== "function") return;
55
56     const wrapped = function (...args) {
57       return handler.call(this, original, args);
58     };
...
64     Object.defineProperty(wrapped, "name", {
65       ...namePropertyDescriptor,
66       value: prop,
67     });
...
70       Object.setPrototypeOf(wrapped, Object.getPrototypeOf(original));
...
74     registerNativeSource(wrapped, nativeFunctionToString.call(original));
...
77     const desc = Object.getOwnPropertyDescriptor(obj, prop);
78     Object.defineProperty(obj, prop, {
79       ...desc,
80       value: wrapped,
81     });
```

这是一个通用的「hook 工厂」：把 `obj[prop]` 换成 `wrapped`，而 `wrapped` 转调 `handler(original, args)`。关键在于让 `wrapped` **和原函数难以区分**——第 64–67 行把 `wrapped.name` 修正为原属性名（否则会暴露成匿名或 `wrapped`），第 70 行拷贝原型，第 74 行把 `wrapped` 的伪源码登记为**原函数的原生源码**（于是 `wrapped.toString()` 显示原生 `[native code]`），第 77–81 行沿用原属性描述符重定义。综合起来，被 hook 的方法在 `name`、`toString`、描述符层面都伪装成原生 `packages/laodeng/index.js:52-82`。

**第 87–110 行 —— stealth 化 console，过滤对象参数**

```javascript
87   const filterConsoleArgs = (args) =>
88     args.map((arg) => {
89       if (arg && typeof arg === "object") {
90         // 防止 getter / Proxy / 大对象触发
91         return {};
92       }
93       return arg;
94     });
95
96   [
97     "log",
98     "debug",
...
104    "debug",
105  ].forEach((name) => {
106    stealthify(console, name, (original, args) => {
107      // ❗不传递原始对象，避免 DevTools / CDP 展开
108      return original.apply(console, filterConsoleArgs(args));
109    });
110  });
```

`filterConsoleArgs` 把每个**对象类型**的参数替换成空对象 `{}`（第 89–92 行），再用 `stealthify` 把 `console` 的一批方法包装成「先过滤参数、再转调原方法」。目的（见第 107 行注释）是阻断一类反爬技巧：站点 `console.log` 一个带 getter 的对象，当 DevTools/CDP 展开该对象时 getter 被触发，从而判定「有人在调试/自动化」。把对象参数换成 `{}` 后就不会有真实引用被展开。副作用是页面里 `console` 打印对象的能力被「阉割」`packages/laodeng/index.js:87-110`。

> **注 —— `console.debug` 被重复包装**：第 96–105 行的方法名数组里 `"debug"` 出现了两次（第 98 行与第 104 行）`packages/laodeng/index.js:96-105`。`forEach` 会对 `console.debug` 调用两次 `stealthify`，即在已包装的函数上再包一层。功能上无害（第二层仍过滤参数并转调），但属冗余，疑为手写数组时的笔误。

**第 113–120 行 —— 给辅助函数也补上伪源码**

```javascript
117    registerNativeSource(
118      registerNativeSource,
119      "function registerNativeSource() { [native code] }",
120    );
```

最后把 `registerNativeSource` 自己也登记一份伪源码，这样即便检测脚本设法拿到并 stringify 这个辅助函数，也只会看到 `[native code]`，不留破绽 `packages/laodeng/index.js:113-120`。

**第 123–132 行 —— handle：双重注入**

```javascript
123  async function handle(p) {
124    // 1. 立即执行一次（针对当前已有的文档，防止错过）
125    try {
126      await p.evaluate(stealthScript);
127    } catch (e) {
128      // 如果当前页面还没准备好，忽略错误
129    }
130    // 2. 注册为新文档脚本（针对未来的导航）
131    await p.evaluateOnNewDocument(stealthScript);
132  }
```

对每个页面做**两次**注入：第 126 行 `evaluate` 立刻在**当前文档**执行一次（用 try/catch 兜底，页面可能尚未就绪）；第 131 行 `evaluateOnNewDocument` 把脚本注册为「每次导航后、页面脚本运行前」都会执行的启动脚本。二者结合，保证「已加载的文档」和「未来每一次导航」都被覆盖 `packages/laodeng/index.js:123-132`。

**第 134–157 行 —— Plugin 类与生命周期钩子**

```javascript
134  class Plugin extends PuppeteerExtraPlugin {
...
139    get name() {
140      return "laodeng";
141    }
142
143    async onBrowser(browser) {
144      const pages = await browser.pages();
145      for (const p of pages) {
146        await handle(p);
147      }
148    }
149
150    async onPageCreated(p) {
151      await handle(p);
152    }
153  }
154
155  module.exports = function (pluginConfig) {
156    return new Plugin(pluginConfig);
157  };
```

插件名为 `"laodeng"`（第 139–141 行）。`onBrowser`（第 143–148 行）在浏览器就绪时遍历**所有已存在的页面**逐一 `handle`；`onPageCreated`（第 150–152 行）对**之后新建的每个页面**再 `handle`。两个钩子合起来确保「插件挂载前就已存在的页面」（如初始 `about:blank`）和「后续新开页面」都被注入。导出为工厂函数（第 155–157 行），符合 puppeteer-extra 的插件契约 `packages/laodeng/index.js:134-157`。

#### 整体脉络

`laodeng` 是对第三方 `StealthPlugin` 的**精准补位**：`StealthPlugin` 负责抹平 `navigator` 指纹，`laodeng` 则专攻两处——**函数源码的可探测性**（劫持 `toString`，使任何 hook 都不会被「源码看起来不原生」出卖）和**`console`/DevTools 探测**（过滤对象参数）。它「立即注入 + `evaluateOnNewDocument`」再叠加「`onBrowser` + `onPageCreated`」的四重覆盖模式，与 [7.6](#sec-7-6) 里 `anonymize-ua` 补丁的思路如出一辙——都是为了不漏掉「插件挂载前就存在的页面」。

**Sources:** `packages/laodeng/index.js:1-157`, `packages/laodeng/package.json:1-27`

---

<a id="sec-7-4"></a>

### 7.4 页面级工具：block-navigation / local-storage / wait

#### 目的与范围

`packages/utils/puppeteer/` 下有三个小而关键的页面级工具，供各业务流程复用。它们分别解决「锁死页面不让跳走」「在目标域名下注入 localStorage」「轮询等待某个页面出现」三类需求。

| 工具（函数） | 签名 | 作用 | 主要调用方 |
| :--- | :--- | :--- | :--- |
| `blockNavigation` | `(page, predictor = (url) => true)` | 开启请求拦截，对主框架导航请求按 `predictor` 决定 `abort`/`continue`；返回 `{ dispose }` 以撤销 | 登录页启动，锁死不让离开 zhipin `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:61` |
| `setDomainLocalStorage` | `(browser, url, kv)` | 新开页 → 拦截并伪造 200 响应 → `goto(url)` → 逐项 `localStorage.setItem` → 关页 | 注入 `boss-local-storage.json` `packages/geek-auto-start-chat-with-boss/index.mjs:1723` |
| `waitForPage` | `(browser, predicate, { polling = 1000, timeout = 10000 })` | 每 `polling` ms 轮询 `browser.pages()`，命中 `predicate` 的页面即 resolve，超时 reject | 等待职位详情页打开 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:226` |

**blockNavigation —— 锁死导航**

`blockNavigation` 先 `page.setRequestInterception(true)`，然后对每个请求判断：若它是**主框架的导航请求**且 `predictor(req)` 为真，则 `req.abort('aborted')`；否则放行 `req.continue()`（放行时用 try/catch 吞掉可能的重复调用异常）`packages/utils/puppeteer/block-navigation.mjs:1-17`。它返回一个带 `dispose()` 的对象，用于移除监听并关闭拦截 `packages/utils/puppeteer/block-navigation.mjs:19-24`。真实调用方在登录页传入 `(req) => !req.url().startsWith('https://www.zhipin.com')`——即**只放行 zhipin 站内导航，其余一律拦截**，把用户锁在登录流程里 `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:61`。

> **注 —— 默认 `predictor` 的形参名有误导**：默认值写作 `predictor = (url) => true`，但调用处传入的实参是 `req`（请求对象），即 `predictor(req)` `packages/utils/puppeteer/block-navigation.mjs:1,6`。形参名叫 `url` 却拿到的是 `req`；且默认实现恒返回 `true`，意味着**若不传第二参数，将拦截一切主框架导航**（完全锁死）。所有真实调用方都显式传了以 `req` 为参数的判定函数，故此默认值实际未被依赖，但命名易致误读。

**setDomainLocalStorage —— 零网络地注入 localStorage**

```javascript
1  export const setDomainLocalStorage = async (browser, url, kv) => {
2    const page = await browser.newPage();
3    await page.setRequestInterception(true);
4    page.on('request', r => {
5      r.respond({
6        status: 200,
7        contentType: 'text/plain',
8        body: ':)',
9      });
10   });
11   await page.goto(url);
12   await page.evaluate(kv => {
13     Object.keys(kv).forEach(k => {
14       localStorage.setItem(k, kv[k]);
15     })
16   }, kv);
17   await page.close();
18 };
```

这个函数的巧思在于：要写 `zhipin.com` 域下的 localStorage，就必须有一个**该源（origin）下的文档**，但又不想真的去加载 zhipin 页面（慢、且可能触发风控）。于是它拦截该页的**所有**请求并统一伪造成 `200 text/plain` 的 `':)'` 响应（第 4–10 行），这样 `goto(url)` 会瞬间「加载完成」并停在目标 origin 上，随后 `evaluate` 逐项 `localStorage.setItem`，最后关页 `packages/utils/puppeteer/local-storage.mjs:1-18`。调用方传入的 `url` 恒为 `https://www.zhipin.com/desktop/`，`kv` 为 `boss-local-storage.json` 的内容，在设置 cookie 之后、进入主流程之前完成注入 `packages/geek-auto-start-chat-with-boss/index.mjs:280,1723`（会话恢复的完整时序见 [6 会话与登录](#sec-6)）。

**waitForPage —— 轮询等待页面**

`waitForPage` 用 `setInterval` 每 `polling` ms 取一次 `browser.pages()`，**从后往前**遍历（`i = length-1 → 0`，即优先命中最新打开的页），对满足 `await predicate(page)` 的页面 resolve；同时用 `setTimeout` 设超时，到点 reject 并附上超时毫秒数 `packages/utils/puppeteer/wait.mjs:1-31`。调用方在点击职位后等待「URL 匹配且页面已渲染出 `.job-banner` 或出现『页面不存在』」的新标签页，超时设为 15 秒 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:226-243`。

> **注 —— `waitForPage` 命中后未 `break`**：命中分支里 `clearInterval` 后直接 `resolve(currentPage)`，但没有 `break`/`return` 跳出 `for` 循环 `packages/utils/puppeteer/wait.mjs:22-28`。同一轮里若有多个页面满足条件，`resolve` 会被调用多次（Promise 只认第一次，无害）。另外代码对 `timeoutTimer`（一个 `setTimeout` 句柄）调用了 `clearInterval`——在 Node 里定时器句柄通用，可正常清除，同样无害。两处均为可读性/严谨性上的小瑕疵，不影响功能。

**Sources:** `packages/utils/puppeteer/block-navigation.mjs:1-25`, `packages/utils/puppeteer/local-storage.mjs:1-18`, `packages/utils/puppeteer/wait.mjs:1-31`, `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:61`, `packages/geek-auto-start-chat-with-boss/index.mjs:280,1723`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:218-243`

---

<a id="sec-7-5"></a>

### 7.5 浏览器可执行文件查找与下载（DOWNLOAD_DEPENDENCIES）

#### 目的与范围

自动化需要一个真实 Chrome。UI 端不假设用户机器上有可用浏览器，而是用 `@puppeteer/browsers` 管理一份指定版本的 **Chrome for Testing**（期望版本 `EXPECT_CHROMIUM_BUILD_ID = '139.0.7258.154'` `packages/ui/src/common/constant.ts:2`），缓存在 `cacheDir = ~/.geekgeekrun/cache` `packages/ui/src/main/constant.ts:4`。整套逻辑分三个文件：解析/下载（`puppeteer-executable/index.ts`）、历史记录（`browser-history.ts`）、下载进程入口（`DOWNLOAD_DEPENDENCIES/index.ts`）。

**浏览器解析优先级（getAnyAvailablePuppeteerExecutable）**

`getAnyAvailablePuppeteerExecutable()` 按以下顺序寻找一个可用浏览器，找到即（默认）落盘记录，全找不到则清掉历史并返回 `null` `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:98-131`：

```mermaid
flowchart TD
    Start["getAnyAvailablePuppeteerExecutable()"]
    C1{"ignoreCached?"}
    Last["getLastUsedAndAvailableBrowser()<br/>读 last-used-browser-record"]
    C2{"记录有效且文件存在?"}
    Cached["checkCachedPuppeteerExecutable()<br/>computeExecutablePath @ buildId"]
    C3{"缓存的 CfT 存在?"}
    Find["findAndLocateUserInstalledChromiumExecutableSync()<br/>find-chrome-bin findChrome({min})"]
    C4{"系统装有够新的 Chrome?"}
    Ret["返回 BrowserInfo (可选落盘)"]
    Null["removeLastUsedAndAvailableBrowserPath()<br/>返回 null"]

    Start --> C1
    C1 -->|"否"| Last --> C2
    C2 -->|"是"| Ret
    C1 -->|"是"| Cached
    C2 -->|"否"| Cached --> C3
    C3 -->|"是"| Ret
    C3 -->|"否"| Find --> C4
    C4 -->|"是"| Ret
    C4 -->|"否"| Null
```

**Sources:** `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:98-147`

即：**上次用过的记录 → 期望版本的缓存下载 → 系统自装 Chrome（find-chrome-bin，要求主版本 ≥ 期望主版本 + 1）**。系统查找由 `findAndLocateUserInstalledChromiumExecutableSync()` 完成，它动态 `import('find-chrome-bin')` 并以 `findChrome({ min: exceptChromiumMainVersion + 1 })` 检索，找不到则抛 `NO_EXPECT_CHROMIUM_FOUND` `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:133-147`。

**下载期望版本（checkAndDownloadPuppeteerExecutable）**

若期望版本未缓存（`checkCachedPuppeteerExecutable()` 用 `fs.existsSync` 判断 `computeExecutablePath` 的结果 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:20-48`），则：埋点 `need_download_browser` → `await options.confirmContinuePromise`（用户取消则抛 `USER_CANCEL_DOWNLOAD_PUPPETEER`）→ 先 `uninstall`（清掉可能损坏的残留）→ 再 `install`，且**下载源改用国内镜像** `https://registry.npmmirror.com/-/binary/chrome-for-testing`，同时透传 `downloadProgressCallback` `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:50-77`。若已缓存则改走 `getInstalledBrowsers` 按 `buildId` 命中 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:78-85`。

> **注 —— 下载完成后未落盘记录（死代码）**：`checkAndDownloadPuppeteerExecutable` 末尾对 `saveLastUsedAndAvailableBrowserInfo(...)` 的调用整段被注释掉了 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:86-93`。也就是说，「下载」这条路径本身不写 `last-used-browser-record`；记录的写入实际发生在 `getAnyAvailablePuppeteerExecutable` 命中缓存/系统浏览器时 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:114,121`。阅读时勿把这段注释当作生效逻辑。

**历史记录格式（browser-history.ts）**

记录文件为 `~/.geekgeekrun/storage/last-used-browser-record`，是三行纯文本：`executablePath`、`browser`、`CONFIG_VERSION`（当前为 `2`）`packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts:11-18,53-65`。读取时校验：文件存在、路径存在、版本号可解析且 `>= CONFIG_VERSION`，否则删除记录并返回 `null`——这套版本闸门让旧格式记录在升级后自动失效 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts:27-51`。

> **注 —— 写记录时可能因子目录缺失而失败**：`saveLastUsedAndAvailableBrowserInfo` 只在 `~/.geekgeekrun` 不存在时 `mkdir` 它，但目标文件在其下的 `storage/` 子目录里，代码并未确保 `storage/` 存在 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts:53-65`。若 `storage/` 尚未被其它流程创建，`writeFile` 会抛错——不过整段包在 try/catch 里，只打印 `lastUsedBrowserRecordFile write error` 而静默失败（记录写不成、但不影响主流程）。疑为潜在健壮性缺口。

**下载子进程入口（DOWNLOAD_DEPENDENCIES/index.ts）**

`downloadDependenciesForInit()` 是一个**独立 Electron 进程**的主逻辑：它 `app.dock?.hide()` 隐藏 Dock，通过 fd 3 建一条管道回传消息给父进程，先发 `NEED_RESETUP_DEPENDENCIES`，再调用 `checkAndDownloadPuppeteerExecutable`，在 `downloadProgressCallback` 里节流（500ms）地回传 `PUPPETEER_DOWNLOAD_PROGRESS`，并设一个 **10 秒停滞看门狗**：若进度长时间不变（多因下载中断网）就 reject `PROGRESS_NOT_CHANGED_TOO_LONG` `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts:12-89`。成功则埋点 `browser_download_finished` 并 `app.exit()`；失败则回传 `PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR`（带 name/message/stack），`sleep(1000)` 后以退出码 `80`（`DOWNLOAD_ERROR_EXIT_CODE.DOWNLOAD_ERROR`）退出 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts:8-10,90-108`。该进程如何被父进程拉起与监控，属于 [11 进程管理](#sec-11)。

**Sources:** `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts:1-109`, `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:1-147`, `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts:1-73`, `packages/ui/src/common/constant.ts:2`, `packages/ui/src/main/constant.ts:4`

---

<a id="sec-7-6"></a>

### 7.6 依赖补丁（patches）

#### 目的与范围

仓库根 `package.json` 的 `pnpm.patchedDependencies` 声明了两个补丁，pnpm 安装时自动应用 `package.json:36-38`。二者都与本节主题直接相关：一个修 Chrome 查找逻辑，一个补全 UA 匿名插件的覆盖面。它们在 [1 总览](#sec-1) 的依赖治理里也有登记。

**find-chrome-bin@2.0.4.patch —— 首个匹配 vs 最后匹配**

补丁把 `findChromeBinaryOnWin32` 里遍历候选前缀的 `prefixes.forEach(...)` 改成了 `for...of` 循环并在命中时 `break` `patches/find-chrome-bin@2.0.4.patch:5-21`。候选前缀顺序为 `[LOCALAPPDATA, PROGRAMFILES, PROGRAMFILES(X86)]`，后缀是 `\Google\Chrome\Application\chrome.exe` `node_modules/find-chrome-bin/src/win32/index.js:7-24`。

> **注 —— 补丁改变了「选哪一个 Chrome」的行为**：原实现用 `forEach`，每遇到一个可访问路径都覆盖 `result`，因此最终拿到的是候选列表中**最后一个**可访问的 Chrome；打补丁后 `for...of` 在**第一个**可访问路径就 `break`，拿到的是**第一个**匹配 `patches/find-chrome-bin@2.0.4.patch:9-19`。由于前缀顺序以 `LOCALAPPDATA` 打头，补丁实际让查找**优先选用户级安装（LOCALAPPDATA）**而非系统级；同时 `break` 带来短路，省去多余的 `canAccess` 检查。这是行为变更（非纯优化），改依赖版本时需留意。

**puppeteer-extra-plugin-anonymize-ua@2.4.6.patch —— 覆盖已存在的页面**

补丁把原插件的 `onPageCreated(page)` 重命名为 `handler(page)`，再新增 `onBrowser(browser)`（遍历所有已存在页面逐一 `handler`）和一个新的 `onPageCreated(page)`（转调 `handler`）`patches/puppeteer-extra-plugin-anonymize-ua@2.4.6.patch:17-37`。`handler` 内部逻辑不变：取浏览器 UA，`stripHeadless` 时把 `HeadlessChrome/` 换成 `Chrome/`，`makeWindows` 时把平台 token 换成 `(Windows NT 10.0; Win64; x64)`，最后 `page.setUserAgent(ua)` `node_modules/puppeteer-extra-plugin-anonymize-ua/index.js:42-55`。补丁的意义与 [7.3](#sec-7-3) 的 `laodeng` 一致：**让插件挂载前就已存在的页面（如初始页）也被改写 UA**，而不仅是之后新建的页面。

> **注 —— 为何 `makeWindows: false`（推断）**：装配处显式传 `AnonymizeUaPlugin({ makeWindows: false })` `packages/geek-auto-start-chat-with-boss/index.mjs:107`，而插件默认 `makeWindows: true` `node_modules/puppeteer-extra-plugin-anonymize-ua/index.js:34-40`。默认值会把 UA 里的平台 token 硬改成 Windows 10。关掉它意味着**保留真实操作系统的平台 token**。代码无注释说明，据行为推断：若强行伪造成 Windows，而 `navigator.platform` 等其它指纹仍是真实 OS，就会造成 UA 与其它信号**不一致**——这种矛盾恰是反爬系统重点识别的破绽；关掉 `makeWindows` 让 UA 与真实平台保持自洽更安全。`stripHeadless` 仍保持默认开启，作为一道无害的兜底（去掉可能出现的 `HeadlessChrome` 标记）`node_modules/puppeteer-extra-plugin-anonymize-ua/index.js:34-45`。

**Sources:** `package.json:36-38`, `patches/find-chrome-bin@2.0.4.patch:1-22`, `patches/puppeteer-extra-plugin-anonymize-ua@2.4.6.patch:1-40`, `node_modules/find-chrome-bin/src/win32/index.js:1-26`, `node_modules/puppeteer-extra-plugin-anonymize-ua/index.js:34-66`, `packages/geek-auto-start-chat-with-boss/index.mjs:107`

---

<a id="sec-8"></a>

## 8 外部集成：LLM 与钉钉通知（External Integrations: LLM & DingTalk）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/utils/gpt-request.mjs](packages/utils/gpt-request.mjs)
- [packages/dingtalk-plugin/index.mjs](packages/dingtalk-plugin/index.mjs)
- [packages/dingtalk-plugin/service.mjs](packages/dingtalk-plugin/service.mjs)
- [packages/dingtalk-plugin/package.json](packages/dingtalk-plugin/package.json)
- [packages/ui/src/main/features/llm-request-log.ts](packages/ui/src/main/features/llm-request-log.ts)
- [packages/ui/src/main/window/llmConfigWindow.ts](packages/ui/src/main/window/llmConfigWindow.ts)
- [packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts](packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts)
- [packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts](packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts)
- [packages/geek-auto-start-chat-with-boss/default-config-file/llm.json](packages/geek-auto-start-chat-with-boss/default-config-file/llm.json)
- [packages/geek-auto-start-chat-with-boss/default-config-file/dingtalk.json](packages/geek-auto-start-chat-with-boss/default-config-file/dingtalk.json)
- [packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts](packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts)
- [packages/sqlite-plugin/src/handlers.ts](packages/sqlite-plugin/src/handlers.ts)
- [packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs](packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs)
- [packages/ui/src/renderer/src/page/LlmConfig/index.vue](packages/ui/src/renderer/src/page/LlmConfig/index.vue)

</details>

本节讲两个彼此独立、分属不同子系统的外部集成：

1. **大语言模型（Large Language Model, LLM）** —— 供「已读不回自动复聊」在联系人已读却未回复时，用求职者简历自动生成一句提醒话术并发送。请求封装极薄（`packages/utils/gpt-request.mjs:3-26`），而**多模型加权随机与故障回退**的逻辑落在使用方 `boss-operation.ts`（`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:30-58`、`:182-235`）。
2. **钉钉（DingTalk）群机器人通知** —— 以 tapable 插件形式挂在自动开聊主流程的钩子上，在「开聊成功」「遇到错误」两类事件时把消息攒批后推送到钉钉群（`packages/dingtalk-plugin/index.mjs:49-72`）。

两者的共同点是都通过「OpenAI 兼容接口 / 钉钉机器人 HTTP 接口」访问外部服务，都由用户在配置文件里填写凭据；不同点是 LLM 走「主进程直接调用」、钉钉走「tapable 钩子插件」。tapable 插件机制本身见 [2 架构](#sec-2)；LLM 的调用时机与已读不回业务流程见 [5 已读不回自动复聊](#sec-5)；配置文件的读写与初始化见 [9 配置系统](#sec-9)；LLM 用量记录的表结构见 [10 数据模型](#sec-10)；LLM 配置页与「模拟测试」页的渲染层见 [13 渲染进程界面](#sec-13)。

```mermaid
graph TB
    subgraph "LLM 集成（主进程直调）"
        BossOp["requestNewMessageContent()<br/>boss-operation.ts"]
        Gpt["completes()<br/>utils/gpt-request.mjs"]
        LlmJson[("llm.json<br/>多模型配置数组")]
        Rec["recordGptCompletionRequest()<br/>features/llm-request-log.ts"]
        BossOp -->|"逐个候选尝试"| Gpt
        BossOp -->|"读取候选"| LlmJson
        BossOp -->|"每次请求落库"| Rec
    end
    subgraph "钉钉集成（tapable 插件）"
        Hooks["hooks.newChatStartup / errorEncounter"]
        Plugin["DingtalkPlugin<br/>dingtalk-plugin/index.mjs"]
        Svc["requestDingtalkNotify()<br/>dingtalk-plugin/service.mjs"]
        DingJson[("dingtalk.json<br/>groupRobotAccessToken")]
        Hooks -->|"tap"| Plugin
        Plugin -->|"攒批 2min 后推送"| Svc
        Plugin -.->|"构造时注入 token"| DingJson
    end
    Gpt -->|"OpenAI 兼容 HTTP"| Ext1["模型服务商<br/>DeepSeek / 火山 / 阿里云…"]
    Svc -->|"POST"| Ext2["oapi.dingtalk.com/robot/send"]
```

**Sources:** `packages/utils/gpt-request.mjs:1-26`, `packages/dingtalk-plugin/index.mjs:49-72`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:30-58`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:182-235`

---

<a id="sec-8-1"></a>

### 8.1 LLM 请求封装与多模型加权回退

#### 目的与范围

本子节说明 LLM 请求「怎么发」以及「多个模型如何随机与回退」。封装本体只做一件事，回退与随机由使用方 `requestNewMessageContent()` 承担。

#### 极薄的请求封装 `completes()`

`packages/utils/gpt-request.mjs` 是整个 LLM 集成对外的唯一出口。它直接使用官方 `openai` SDK：入参把 `baseURL`、`apiKey` 传给 `new OpenAI(...)` 构造，把 `model` 与调用方给的 `messages` 一起传给 `openai.chat.completions.create()`，返回完整 `completion` 对象 `packages/utils/gpt-request.mjs:3-25`。请求参数中有三个**硬编码**常量：`frequency_penalty: 0`、`max_tokens: 100`、`temperature: 0.1` `packages/utils/gpt-request.mjs:19-21`。

> **注 —— 未硬编码模型/接口，但硬编码采样参数**：`completes()` 不写死任何模型名或服务商地址，`model`/`baseURL`/`apiKey` 全部来自配置（`packages/utils/gpt-request.mjs:3-14`）。但 `max_tokens: 100` 意味着单次回复被截断在约 100 token 以内、`temperature: 0.1` 使输出高度确定，这两项无法经配置调整（`packages/utils/gpt-request.mjs:19-21`）。另外 `console.log(completion.choices[0].message.content)` 会把模型原始回复打印到 stdout（`packages/utils/gpt-request.mjs:24`）。

#### 多模型选择器 `pickLlmConfigFromList()`

`llm.json` 是一个**数组**，每个元素是一个候选模型。选择器在使用方文件里 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:30-58`：

- 若数组只有 1 个元素，强制把它 `enabled = true` 且 `serveWeight = SINGLE_ITEM_DEFAULT_SERVE_WEIGHT`（该常量值为 `1`，见 `packages/ui/src/common/constant.ts:1`）`boss-operation.ts:31-34`。
- 过滤掉 `!enabled` 或已在 `blockModelSet` 中（本轮已失败）的候选 `boss-operation.ts:35`；无候选则返回 `null` `boss-operation.ts:36-38`。
- 把每个候选的 `serveWeight` 夹逼到 `[1, 100]` `boss-operation.ts:39-46`。
- 按权重展开成「id 池」（权重多少就往池里放多少个该候选的 `id`），再 `Math.random()` 均匀取一个 —— 这即为**按权重加权随机**`boss-operation.ts:47-57`。

#### 故障回退循环 `requestNewMessageContent()`

真正的「回退」发生在 `while (!res)` 循环里 `boss-operation.ts:182-235`：每轮重新读 `llm.json`、（可选）按 `llmConfigIdForPick` 收窄候选、`pickLlmConfigFromList` 取一个模型；`completes()` 成功则记录 `usage` token 并跳出，失败则把该模型 `id` 加入 `blockModelSet` 并标记 `hasError`，回到循环头再选下一个 `boss-operation.ts:220-226`。当所有候选都被拉黑、选择器返回 `null` 时抛 `CANNOT_FIND_A_USABLE_MODEL` `boss-operation.ts:190-192`。无论成功失败，`finally` 里都调用 `recordGptCompletionRequest()` 落库一条用量记录 `boss-operation.ts:227-234`。

```mermaid
flowchart TD
    Start["requestNewMessageContent()<br/>boss-operation.ts:137"] --> Loop{"while (!res)"}
    Loop --> Read["读取 llm.json<br/>readConfigFile('llm.json')"]
    Read --> NarrowQ{"指定 llmConfigIdForPick?"}
    NarrowQ -->|"是"| Narrow["按 id 收窄候选"]
    NarrowQ -->|"否"| Pick
    Narrow --> Pick["pickLlmConfigFromList(list, blockModelSet)<br/>加权随机 boss-operation.ts:30"]
    Pick --> HasQ{"有可用模型?"}
    HasQ -->|"否"| Err["throw CANNOT_FIND_A_USABLE_MODEL"]
    HasQ -->|"是"| Call["completes()<br/>gpt-request.mjs:3"]
    Call --> OkQ{"请求成功?"}
    OkQ -->|"是"| Save["记录 usage token，res 赋值，跳出循环"]
    OkQ -->|"否"| Block["blockModelSet.add(id)<br/>标记 hasError"]
    Block --> Loop
    Save --> Parse["解析 JSON 回复 → responseText"]
    Call -.->|"finally 每轮都执行"| Log["recordGptCompletionRequest() 落库"]
```

回复内容随后被当作 ```` ```json ... ``` ```` 代码块解析，取 `response` 字段作为要发送的文本；解析失败或为空会触发 `gtag` 埋点并抛错 `boss-operation.ts:238-263`。

> **注 —— 回退依赖运行时 `id`，默认模板里并不存在**：`blockModelSet` 与 id 池都以 `it.id` 为键（`boss-operation.ts:35`、`:50`、`:222`），但默认配置模板 `llm.json` 并没有 `id` 字段（见 [8.5](#sec-8)）。`id` 是在 LLM 配置页保存时用 `uuid()` 现生成的（`packages/ui/src/renderer/src/page/LlmConfig/index.vue:279`、`:369-370`、`:473-474`）。手工直编、从未经 UI 保存的单模型配置里 `id` 为 `undefined`：首轮 `blockModelSet.has(undefined)` 为假仍可用，一旦失败 `blockModelSet.add(undefined)` 后即被拉黑，循环随即以 `CANNOT_FIND_A_USABLE_MODEL` 终止（`boss-operation.ts:190-192`），不会死循环。

**Sources:** `packages/utils/gpt-request.mjs:3-25`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:30-58`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:182-263`, `packages/ui/src/common/constant.ts:1`, `packages/ui/src/renderer/src/page/LlmConfig/index.vue:279`

---

<a id="sec-8-2"></a>

### 8.2 LLM 用量日志与数据落盘

#### 目的与范围

每次 LLM 请求（无论成功与否）都会写一条用量记录到本地 SQLite。本子节说明记录经过哪一层、写了哪些字段、以及涉及的安全隐患。

#### 记录路径

使用方在 `finally` 里调用 `recordGptCompletionRequest(llmRequestRecord)` `boss-operation.ts:230`。该函数在 `packages/ui/src/main/features/llm-request-log.ts:10-22`：懒加载 `getPublicDbFilePath()` 与 `initDb()`、用模块级 `dbInitPromise` 缓存一次性初始化，再把 `{ ...payload }` 原样交给 `saveGptCompletionRequestRecord(ds, [o])` `packages/ui/src/main/features/llm-request-log.ts:10-21`。底层 handler 只是 `new LlmModelUsageRecord()` 后逐键拷贝并 `repository.save()`，不做任何加工 `packages/sqlite-plugin/src/handlers.ts:316-331`。

`RequestSceneEnum`（请求场景枚举）标记这条记录来自哪个入口 `packages/ui/src/main/features/llm-request-log.ts:3-7`：

| 值 | 枚举名 | 含义 | 引用 |
| :--- | :--- | :--- | :--- |
| `1` | `testing` | LLM 配置「模拟测试」页触发 | `packages/ui/src/main/features/llm-request-log.ts:4` |
| `2` | `readNoReplyAutoReminder` | 已读不回自动复聊触发 | `packages/ui/src/main/features/llm-request-log.ts:5` |
| `3` | `geekAutoStartChatWithBoss` | 自动开聊场景（当前代码未见写入方） | `packages/ui/src/main/features/llm-request-log.ts:6` |

其中 `readNoReplyAutoReminder` 由 `getGptContent()` 传入 `boss-operation.ts:271-278`，`testing` 由 IPC `request-llm-for-test` 传入 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:520-524`。

#### 落库的字段

记录实体 `LlmModelUsageRecord` 定义在 `packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts:6-64`，含服务商地址、模型名、密钥、各类 token 计数、起止时间、是否出错、错误信息与场景码。使用方从 `completion.usage` 摘取 `completionTokens/promptTokens/promptCacheHitTokens/promptCacheMissTokens/totalTokens` `boss-operation.ts:213-219`。表结构详解见 [10 数据模型](#sec-10)。

> **注 —— 密钥以明文落库，且 `providerApiSecretMd5` 是空引用**：使用方把 `providerApiSecret`（原始 API 密钥）直接写进记录对象 `boss-operation.ts:194-202`，handler 不做脱敏或哈希 `packages/sqlite-plugin/src/handlers.ts:321-329`，实体 `providerApiSecret` 是可空明文列 `packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts:16-19`，故用户填写的模型密钥会**以明文存入本地数据库 `public.db`**。此外 `boss-operation.ts:178` 的类型写作 `Omit<LlmModelUsageRecord, 'id' | 'providerApiSecretMd5'>`，但实体上根本没有 `providerApiSecretMd5` 列 —— 这个 `Omit` 键是无效引用，其「Md5」的命名暗示曾计划哈希密钥，实际并未实现。

**Sources:** `packages/ui/src/main/features/llm-request-log.ts:1-22`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:178-234`, `packages/sqlite-plugin/src/handlers.ts:316-331`, `packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts:1-64`

---

<a id="sec-8-3"></a>

### 8.3 LLM 配置窗口与「模拟测试」窗口

#### 目的与范围

主进程有两个与 LLM 相关的 `BrowserWindow` 工厂，配合 `OPEN_SETTING_WINDOW` 的 IPC，实现「编辑模型配置」与「不发消息、仅试跑一次生成」两条交互。渲染层页面见 [13 渲染进程界面](#sec-13)。

#### 配置窗口 `createLlmConfigWindow()`

`packages/ui/src/main/window/llmConfigWindow.ts:5-45` 创建一个 576×410、不可缩放的模态子窗，加载渲染页 `#/llmConfig` `packages/ui/src/main/window/llmConfigWindow.ts:32-38`，用模块级 `llmConfigWindow` 保存单例、`closed` 时置空 `packages/ui/src/main/window/llmConfigWindow.ts:4`、`:40-42`。它由 IPC `llm-config` 打开 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:417-436`：该 handler 现场注册 `save-llm-config`，收到渲染层的配置后 `writeConfigFile('llm.json', configToSave)` 落盘并关窗，用 `Promise.withResolvers()` 把「保存/取消」桥接成一个 promise `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:423-435`。另有 `check-if-llm-config-list-valid` 做保存前校验：数组非空、每个 `providerCompleteApiUrl` 匹配 `^http(s)?://`、多于一个时至少一个 `enabled` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:494-508`。

#### 模拟测试窗口 `createReadNoReplyReminderLlmMockWindow()`

`packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts:6-52` 创建一个 600×800 的模态子窗，加载 `#/readNoReplyReminderLlmMock`，并把传入的 `autoReminderConfig` 逐键拼进 URL 的 `searchParams` 后再 `loadURL` `packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts:34-46`。它由 IPC `test-llm-config-effect` 打开 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:509-537`，并现场注册两个只在此窗生命周期内有效的 handler：`request-llm-for-test`（以 `RequestSceneEnum.testing` 调 `requestNewMessageContent`，即复用 [8.1](#sec-8-1) 的同一条回退链路）与 `get-llm-config-for-test`（回读 `llm.json`）；窗口 `closed` 时两者都被 `removeHandler` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:520-536`。

**Sources:** `packages/ui/src/main/window/llmConfigWindow.ts:1-45`, `packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts:1-52`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:417-537`

---

<a id="sec-8-4"></a>

### 8.4 钉钉群机器人通知插件

#### 目的与范围

`DingtalkPlugin` 是一个 tapable 插件，订阅自动开聊主流程的两个钩子，把事件消息**攒批**后每 2 分钟合并推送到钉钉群机器人。tapable 钩子体系本身见 [2 架构](#sec-2)。

#### 装配位置与凭据来源

插件在两处被 `new DingtalkPlugin(dingTalkAccessToken).apply(hooks)`：CLI 主流程 `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:39`（token 来自 `readConfigFile('dingtalk.json')` 的 `groupRobotAccessToken` `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:36`）与 UI 自动开聊流程 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:42`。`apply()` 首先做空 token 守卫：token 为空则打印一行日志后**直接 return，插件不做任何事** `packages/dingtalk-plugin/index.mjs:49-53`。

> **注 —— 钉钉与 LLM 分属不同子系统**：`DingtalkPlugin` 只装配在**自动开聊**流程（CLI `main.mjs` 与 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`），而 LLM 只在**已读不回**流程（`READ_NO_REPLY_AUTO_REMINDER_MAIN`）里被调用。两者不共处一条流水线：开聊成功/出错才发钉钉，生成复聊话术才用 LLM。

#### 订阅的钩子

| 钩子 | tap 方式 | 载荷 | 动作 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `errorEncounter` | `.tap`（SyncHook） | `errorInfo` | 把错误文本包成消息入队 | `packages/dingtalk-plugin/index.mjs:56-61` |
| `newChatStartup` | `.tap`（AsyncSeriesHook） | 第一参解构 `{jobInfo, bossInfo}` | 拼「品牌/BOSS/职位/薪资 + Chat has startup!」入队 | `packages/dingtalk-plugin/index.mjs:62-71` |

钩子定义见 `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:57`、`:60`；实际触发点在核心流程 `packages/geek-auto-start-chat-with-boss/index.mjs:1557`（`newChatStartup.promise(targetJobData, ...)`）与 `:1656`、`:1662`、`:1666`、`:1671`（`errorEncounter.call(...)`）。`newChatStartup` 的第一实参是 `targetJobData`，插件即从其上解构 `jobInfo`/`bossInfo` `packages/dingtalk-plugin/index.mjs:64`。

#### 攒批与推送

`setSendQueueTimer()` 用 `setTimeout` 递归调度 `sendMergedMessage`，间隔 `2 * 60 * 1000` 毫秒 `packages/dingtalk-plugin/index.mjs:11-13`、`:37`。触发时按队列长度分三种情形：空队列不发；单条时给内容追加时间戳与 `【geekgeekrun】` 落款后推送；多条时用 `-----` 分隔行合并成一条推送 `packages/dingtalk-plugin/index.mjs:14-33`。推送完清空队列并重排下一次 `packages/dingtalk-plugin/index.mjs:34-35`。实际 HTTP 由 `service.mjs` 完成：`requestDingtalkNotify()` 向 `https://oapi.dingtalk.com/robot/send` 拼上 `access_token` 查询参数、`POST` JSON body `packages/dingtalk-plugin/service.mjs:13-30`；`createTextMessage()` 构造 `{msgtype:'text', text:{content}}` 并带 `insertedTime` `packages/dingtalk-plugin/service.mjs:1-11`。

```mermaid
sequenceDiagram
    participant Core as "自动开聊主流程<br/>geek-auto-start-chat-with-boss/index.mjs"
    participant Hooks as "tapable hooks"
    participant Plugin as "DingtalkPlugin<br/>dingtalk-plugin/index.mjs"
    participant Queue as "collectedMessageList（模块级）"
    participant Timer as "sendQueueTimer（2 分钟）"
    participant Ding as "钉钉机器人<br/>oapi.dingtalk.com/robot/send"

    Core->>Hooks: newChatStartup.promise(targetJobData, …)
    Hooks->>Plugin: tap 回调({jobInfo, bossInfo})
    Plugin->>Queue: push(createTextMessage(…))
    Core->>Hooks: errorEncounter.call(errorInfo)
    Hooks->>Plugin: tap 回调(errorInfo)
    Plugin->>Queue: push(createTextMessage(errorInfo))
    Timer-->>Plugin: 每 2 分钟触发 sendMergedMessage()
    Plugin->>Queue: 读取全部并清空
    Plugin->>Ding: requestDingtalkNotify(token, 合并文本)
    Ding-->>Plugin: JSON 响应（console.log）
```

> **注 —— 模块级共享状态与 SIGINT 强退**：`sendQueueTimer` 与 `collectedMessageList` 是**模块级变量**而非实例字段 `packages/dingtalk-plugin/index.mjs:4-5`，多个 `DingtalkPlugin` 实例会共享同一队列与计时器。`apply()` 里 `SIGINT` 处理器先冲刷一次队列，再 `setTimeout` 5 秒后 `process.exit(0)`，源码自带 `FIXME: exit immediate without wait` 注释 `packages/dingtalk-plugin/index.mjs:38-44`。另 `package.json` 声明 `dependencies: {}`，但 `index.mjs` `import dayjs`，依赖的是 workspace 提升上来的 `dayjs`（`packages/dingtalk-plugin/package.json:12`、`packages/dingtalk-plugin/index.mjs:2`）。

**Sources:** `packages/dingtalk-plugin/index.mjs:1-72`, `packages/dingtalk-plugin/service.mjs:1-30`, `packages/dingtalk-plugin/package.json:1-13`, `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:36-39`, `packages/geek-auto-start-chat-with-boss/index.mjs:1557-1671`

---

<a id="sec-8-5"></a>

### 8.5 配置项说明（llm.json / dingtalk.json）

#### 目的与范围

本子节列出两个集成的配置模板字段。模板位于 `packages/geek-auto-start-chat-with-boss/default-config-file/`，首次运行时复制到用户目录，机制见 [9 配置系统](#sec-9)。

#### `llm.json`

模板是一个**只含单个元素的数组**，每元素形如 `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json:1-8`：

| 字段 | 类型 | 默认值 | 作用 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `providerCompleteApiUrl` | string | `""` | OpenAI 兼容 `baseURL`，须以 `http(s)://` 开头 | `.../llm.json:2`；校验 `ipc/index.ts:499` |
| `providerApiSecret` | string | `""` | 服务商 API 密钥（作 `apiKey`） | `.../llm.json:3` |
| `model` | string | `""` | 模型名（如 `deepseek-chat`） | `.../llm.json:4` |
| `enabled` | boolean | `true` | 是否参与候选池 | `.../llm.json:5`；过滤 `boss-operation.ts:35` |
| `serveWeight` | number | `100` | 加权随机权重，运行时夹逼到 `[1,100]` | `.../llm.json:6`；夹逼 `boss-operation.ts:39-46` |
| `_extra` | object | `{}` | 预留扩展字段（未见消费方） | `.../llm.json:7` |

模板中**没有 `id` 字段**；`id` 仅在经 UI 保存时由 `uuid()` 生成，而回退逻辑依赖它（见 [8.1](#sec-8-1) 的注）。渲染层还内置了若干服务商预设：DeepSeek（`https://api.deepseek.com/v1`）、火山引擎（`https://ark.cn-beijing.volces.com/api/v3`）、阿里云百炼（`https://dashscope.aliyuncs.com/compatible-mode/v1`）、free.v36.cm 与本地 Ollama `packages/ui/src/renderer/src/page/LlmConfig/index.vue:376-439`。

> **注 —— 渲染层预设中硬编码了第三方 API 密钥**：LLM 配置页的 `llmPresetList` 里，`free.v36.cm` 预设**直接写入**了一个明文密钥 `sk-P3kvkV6UZ9WMy6AH792480Fc5e1c4dAb8aE17b20FcAc4eC3` `packages/ui/src/renderer/src/page/LlmConfig/index.vue:421-430`。该预设为启用状态（非注释块，与其上被注释掉的 Ollama 预设 `:410-420` 不同），意味着这枚第三方密钥随源码与打包产物一起分发。详见 [13 渲染进程界面](#sec-13)。

#### `dingtalk.json`

模板只有一个字段 `packages/geek-auto-start-chat-with-boss/default-config-file/dingtalk.json:1-3`：

| 字段 | 类型 | 默认值 | 作用 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `groupRobotAccessToken` | string | `""` | 钉钉群机器人的 `access_token`；为空则插件整体不工作 | `.../dingtalk.json:2`；消费 `main.mjs:36`、空守卫 `dingtalk-plugin/index.mjs:50-53` |

**Sources:** `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json:1-8`, `packages/geek-auto-start-chat-with-boss/default-config-file/dingtalk.json:1-3`, `packages/ui/src/renderer/src/page/LlmConfig/index.vue:376-439`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:35-46`

---

<a id="sec-8-6"></a>

### 8.6 逐行解读：packages/utils/gpt-request.mjs

整个 LLM 请求封装只有 26 行，是集成的最小内核，值得逐行看清它做了什么、没做什么。

**第 1 行 —— 依赖官方 SDK**

```javascript
1  import OpenAI from "openai";
```

集成层不自己拼 HTTP，而是直接用官方 `openai` npm 包。这也解释了为何所有服务商都必须是「OpenAI 兼容接口」—— DeepSeek、火山、阿里云百炼、Ollama 的地址都以 `/v1` 或兼容路径结尾（`packages/ui/src/renderer/src/page/LlmConfig/index.vue:376-439`）。

**第 3–14 行 —— 入参与客户端构造**

```javascript
3  export async function completes(
4    {
5      baseURL,
6      apiKey,
7      model
8    },
9    messages
10  ) {
11    const openai = new OpenAI({
12      baseURL,
13      apiKey,
14    });
```

第一个参数是「模型三元组」`{baseURL, apiKey, model}`，第二个是 `messages`（对话数组）。`baseURL` 与 `apiKey` 用于构造客户端 —— 注意 `model` 不参与构造，留到下一步。每次调用都 `new` 一个新的 `OpenAI` 客户端，没有复用/连接池；在回退循环里逐个候选尝试时，这意味着每换一个模型就重建一次客户端（结合 `boss-operation.ts:204-211`）。

**第 16–22 行 —— 发起补全请求**

```javascript
16    const completion = await openai.chat.completions.create({
17      messages,
18      model,
19      frequency_penalty: 0,
20      max_tokens: 100,
21      temperature: 0.1
22    });
```

`messages` 与 `model` 由外部注入，而 `frequency_penalty`/`max_tokens`/`temperature` 三个采样参数写死在此。`max_tokens: 100` 是硬上限：因为业务只要「一句 10–40 字的提醒话术」（提示词见 `boss-operation.ts:63-99`），100 token 足够且能省钱；`temperature: 0.1` 让输出接近确定性，配合提示词里「不得与最近雷同」的约束由业务侧另行控制多样性，而非靠高温度。

**第 24–25 行 —— 打印并原样返回**

```javascript
24    console.log(completion.choices[0].message.content);
25    return completion;
```

返回**完整** `completion` 对象（含 `usage`），把「取 `choices[0]`、解析 JSON、读 `usage.*_tokens`」全部交给调用方（`boss-operation.ts:212-219`、`:240-243`）。第 24 行会把模型原文打到 stdout，便于调试但也会把生成内容泄进日志。

#### 整体脉络

`gpt-request.mjs` 是一层「几乎透明」的适配器：把项目内部的 `{baseURL, apiKey, model} + messages` 翻译成一次 OpenAI SDK 调用，仅固化三个采样参数，其余（选哪个模型、失败怎么办、token 怎么记、回复怎么解析）全部上抛给 `requestNewMessageContent()`。正因如此，多模型、加权随机、故障回退这些「集成智能」都不在这里，而在 [8.1](#sec-8-1) 描述的使用方。

**Sources:** `packages/utils/gpt-request.mjs:1-26`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:204-219`

---

<a id="sec-8-7"></a>

### 8.7 逐行解读：packages/dingtalk-plugin/index.mjs

钉钉插件的非显然之处集中在「攒批合并」与「模块级状态」，逐段看清。

**第 1–5 行 —— 依赖与模块级状态**

```javascript
1  import { requestDingtalkNotify, createTextMessage } from './service.mjs'
2  import dayjs from 'dayjs'
3
4  let sendQueueTimer = 0
5  let collectedMessageList = []
```

`sendQueueTimer`（计时器句柄）与 `collectedMessageList`（待发队列）是**模块级**变量，不随实例存在。这是本文件最需要留意的点：所有 `DingtalkPlugin` 实例共享同一队列/计时器，而非各自独立。

**第 11–37 行 —— 攒批计时器**

```javascript
11    setSendQueueTimer () {
12      const _this = this
13      const interval = 2 * 60 * 1000
14      function sendMergedMessage () {
15        if (collectedMessageList.length === 0) {
16        } else if (collectedMessageList.length === 1) {
...
23        } else {
...
34        collectedMessageList.length = 0
35        sendQueueTimer = setTimeout(sendMergedMessage, interval)
36      }
37      sendQueueTimer = setTimeout(sendMergedMessage, interval)
```

用 `_this` 闭包捕获实例，以便在 `sendMergedMessage` 里读到 `_this.dingtalkAccessToken`。三分支：空（第 15 行空体，什么都不做）、单条（追加时间戳与落款）、多条（`-----` 分隔合并）。关键在第 34–35 行：先清空队列、再用 `setTimeout` 递归重排 —— 这是一个「自我延续」的 2 分钟节流器，而非 `setInterval`，好处是每轮真正处理完才排下一轮。第 37 行是首次启动。

**第 38–44 行 —— SIGINT 冲刷**

```javascript
38      // FIXME: exit immediate without wait
39      process.on('SIGINT', () => {
40        sendMergedMessage()
41        setTimeout(() => {
42          process.exit(0)
43        }, 5000)
44      })
```

Ctrl+C 时先冲刷一次队列，再等 5 秒退出，尽量不丢最后一批消息。自带 `FIXME` 说明作者也清楚这里是「定时硬退」而非「等发送真正完成」。

**第 49–72 行 —— 装配与钩子订阅**

```javascript
49    apply (hooks) {
50      if (!this.dingtalkAccessToken) {
51        console.log(`[DingtalkPlugin] AccessToken is empty, which makes the plugin won't do anything.`)
52        return
53      }
54      this.destroySendQueueTimer()
55      this.setSendQueueTimer()
56      hooks.errorEncounter.tap(
57        'DingtalkPlugin',
...
62      hooks.newChatStartup.tap(
63        'DingtalkPlugin',
64        ({jobInfo, bossInfo}) => {
```

空 token 守卫（第 50–53 行）让「没配钉钉」成为无害的空操作。第 54–55 行先销毁再重建计时器，避免重复 `apply` 时叠加多个计时器（但因状态是模块级，仍只有一个句柄变量）。随后订阅两个钩子：`errorEncounter` 用 `.tap`（SyncHook）把错误文本入队；`newChatStartup` 也用 `.tap`，从第一参 `targetJobData`（见 `packages/geek-auto-start-chat-with-boss/index.mjs:1557-1563`）解构 `{jobInfo, bossInfo}`，拼成开聊成功通知。注意 `newChatStartup` 本体是 `AsyncSeriesHook`，此处用同步 `.tap` 注册是合法的（回调无异步返回即可）。

#### 整体脉络

`DingtalkPlugin` 把「事件」与「网络发送」解耦：钩子回调只负责把消息塞进模块级队列，真正的 HTTP 推送交给独立的 2 分钟节流器批量完成，从而避免每次开聊/报错都打一次钉钉接口、也天然做了合并。它对外只依赖 `service.mjs` 的两个纯函数（构造消息、发请求），凭据在构造时注入、空则整体禁用。真正要小心的是模块级共享状态与 `FIXME` 标注的退出时序。

**Sources:** `packages/dingtalk-plugin/index.mjs:1-72`, `packages/dingtalk-plugin/service.mjs:1-30`, `packages/geek-auto-start-chat-with-boss/index.mjs:1557-1563`

---

<a id="sec-9"></a>

## 9 配置系统（Configuration System）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs](packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs)
- [packages/geek-auto-start-chat-with-boss/default-config-file/boss.json](packages/geek-auto-start-chat-with-boss/default-config-file/boss.json)
- [packages/geek-auto-start-chat-with-boss/default-config-file/common-job-condition-config.json](packages/geek-auto-start-chat-with-boss/default-config-file/common-job-condition-config.json)
- [packages/geek-auto-start-chat-with-boss/default-config-file/dingtalk.json](packages/geek-auto-start-chat-with-boss/default-config-file/dingtalk.json)
- [packages/geek-auto-start-chat-with-boss/default-config-file/llm.json](packages/geek-auto-start-chat-with-boss/default-config-file/llm.json)
- [packages/geek-auto-start-chat-with-boss/default-config-file/target-company-list.json](packages/geek-auto-start-chat-with-boss/default-config-file/target-company-list.json)
- [packages/geek-auto-start-chat-with-boss/default-config-file/sample-company-list.json](packages/geek-auto-start-chat-with-boss/default-config-file/sample-company-list.json)
- [packages/geek-auto-start-chat-with-boss/default-storage-file/boss-cookies.json](packages/geek-auto-start-chat-with-boss/default-storage-file/boss-cookies.json)
- [packages/geek-auto-start-chat-with-boss/default-storage-file/boss-local-storage.json](packages/geek-auto-start-chat-with-boss/default-storage-file/boss-local-storage.json)
- [packages/geek-auto-start-chat-with-boss/default-storage-file/job-not-suit-reason-code-to-text-cache.json](packages/geek-auto-start-chat-with-boss/default-storage-file/job-not-suit-reason-code-to-text-cache.json)
- [packages/geek-auto-start-chat-with-boss/sage-time.mjs](packages/geek-auto-start-chat-with-boss/sage-time.mjs)
- [packages/sqlite-plugin/src/enums.ts](packages/sqlite-plugin/src/enums.ts)
- [packages/ui/src/main/features/common-job-condition.ts](packages/ui/src/main/features/common-job-condition.ts)
- [packages/ui/src/main/features/config-with-browser-assistant.ts](packages/ui/src/main/features/config-with-browser-assistant.ts)
- [packages/ui/src/main/window/commonJobConditionConfigWindow.ts](packages/ui/src/main/window/commonJobConditionConfigWindow.ts)
- [packages/ui/src/main/utils/initPublicIpc.ts](packages/ui/src/main/utils/initPublicIpc.ts)
- [packages/ui/src/main/constant.ts](packages/ui/src/main/constant.ts)
- [packages/ui/src/common/constant.ts](packages/ui/src/common/constant.ts)
- [packages/ui/src/common/enums/auto-start-chat.ts](packages/ui/src/common/enums/auto-start-chat.ts)
- [packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts](packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts)
- [packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts](packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts)
- [packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts](packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts)

</details>

牛人快跑的全部**运行时状态**——用户填写的配置、登录凭据、缓存——都落在用户主目录下的 `~/.geekgeekrun/`，而不在仓库或安装目录里。仓库内只存放**模板**（`default-config-file/`、`default-storage-file/`），首次运行时由 `runtime-file-utils.mjs` 把模板复制进用户目录，之后一切读写都针对用户目录中的实际文件。本节讲清楚四件事：运行时目录的布局与初始化时机（[9.1](#sec-9-1)）；配置/存储文件的读写工具函数与其自愈行为（[9.2](#sec-9-2)）；逐个配置文件的字段语义与「共用配置」路由机制（[9.3](#sec-9-3)）；存储文件与按需生成的模板（[9.4](#sec-9-4)）；最后对核心文件 `runtime-file-utils.mjs` 做逐行解读（[9.5](#sec-9-5)）。

这些配置的**消费方**分散在多个包：CLI 主入口 `run-core-of-geek-auto-start-chat-with-boss/main.mjs` 与自动开聊核心 `geek-auto-start-chat-with-boss/index.mjs`（消费 `boss.json` / 职位过滤条件，详见 [4 自动开聊核心](#sec-4)）；会话与登录相关的 cookie / localStorage 存储（详见 [6 会话与登录](#sec-6)）；`llm.json` / `dingtalk.json` 供外部集成使用（详见 [8 外部集成](#sec-8)）；而 Electron 渲染进程负责把这些配置渲染成可视化表单（详见 [13 渲染进程界面](#sec-13)）。配置系统在整体架构中的位置见 [2 架构](#sec-2)。

**Sources:** `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:1-28`, `CLAUDE.md`

---

<a id="sec-9-1"></a>

### 9.1 运行时目录布局与初始化（Runtime Directory Layout & Initialization）

#### 目的与范围

本子节说明 `~/.geekgeekrun/` 的目录结构、每个子目录由谁创建、以及模板到用户目录的初始化流程。

#### 目录布局

运行时根目录固定为 `os.homedir()` 下的 `.geekgeekrun`，其路径与两个子目录都是模块加载时即计算好的常量：`runtimeFolderPath` `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:24`、导出的 `configFolderPath`（`config/`）`packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:25-28`、导出的 `storageFilePath`（`storage/`）`packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:178-181`。此外 UI 侧另有一个独立常量 `cacheDir` 指向 `~/.geekgeekrun/cache` `packages/ui/src/main/constant.ts:4`。

```mermaid
graph TB
    Home["os.homedir()"]
    Root[".geekgeekrun/<br/>runtimeFolderPath<br/>runtime-file-utils.mjs:24"]
    Config["config/<br/>configFolderPath<br/>:25-28"]
    Storage["storage/<br/>storageFilePath<br/>:178-181"]
    Cache["cache/<br/>ui/src/main/constant.ts:4<br/>（Chromium 下载缓存）"]

    Home --> Root
    Root --> Config
    Root --> Storage
    Root --> Cache

    Config --> C1["boss.json"]
    Config --> C2["common-job-condition-config.json"]
    Config --> C3["dingtalk.json"]
    Config --> C4["llm.json"]
    Config --> C5["target-company-list.json"]
    Config --> C6["resumes.json（仅由 UI 写入）"]

    Storage --> S1["boss-cookies.json"]
    Storage --> S2["boss-local-storage.json"]
    Storage --> S3["job-not-suit-reason-code-to-text-cache.json"]
    Storage --> S4["public.db（SQLite）"]
    Storage --> S5["auto-reminder-*-template.md（按需生成）"]
```

**Sources:** `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:24-28`, `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:178-182`, `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:253-255`, `packages/ui/src/main/constant.ts:4`

#### 目录创建与初始化时机

目录本身由 `ensureRuntimeFolderPathExist()` 负责：它先建根目录，再遍历 `['config', 'storage']` 建两个子目录 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:122-135`。注意它**只建 `config` 与 `storage`**，`cache/` 不在其内——`cache/` 由 UI 的 Chromium 下载逻辑使用（见下方注）。

配置文件的填充由 `ensureConfigFileExist()` 完成：先确保目录存在，再遍历 `configFileNameList`，对任何缺失的文件写入其模板内容 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:136-150`。存储文件同理由 `ensureStorageFileExist()` 处理 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:189-203`。二者都是「缺则补、存则不动」的幂等写入，因此不会覆盖用户已有配置。

这些初始化函数在多个入口被显式调用：自动开聊核心在启动时连续调用 `ensureConfigFileExist()` 与 `ensureStorageFileExist()` `packages/geek-auto-start-chat-with-boss/index.mjs:78-79`；UI 主进程的公共 IPC 在读写存储前也会先 `ensureStorageFileExist()` `packages/ui/src/main/utils/initPublicIpc.ts:69-75`；首启提示窗口同样先确保存储文件存在 `packages/ui/src/main/features/first-launch-notice-window.ts:21`。此外 `readConfigFile` / `readStorageFile` 在读到文件不存在时会**惰性触发**对应的 `ensure*` 函数（见 [9.2](#sec-9-2)），因此即便没有显式初始化，首次读取也会自动补齐。

```mermaid
flowchart TD
    Start["进程启动 / 首次读取"]
    EnsureDir["ensureRuntimeFolderPathExist()<br/>建 .geekgeekrun/{config,storage}"]
    LoopCfg{"遍历 configFileNameList<br/>文件是否存在？"}
    WriteCfg["写入 defaultConfigFileContentMap[fileName]"]
    Skip["保留用户已有文件"]
    Done["配置就绪"]

    Start --> EnsureDir
    EnsureDir --> LoopCfg
    LoopCfg -->|"不存在"| WriteCfg
    LoopCfg -->|"已存在"| Skip
    WriteCfg --> Done
    Skip --> Done
```

**Sources:** `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:122-150`, `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:189-203`, `packages/geek-auto-start-chat-with-boss/index.mjs:78-79`, `packages/ui/src/main/utils/initPublicIpc.ts:69-75`

> **注 —— `cache/` 目录不由核心初始化创建**：`ensureRuntimeFolderPathExist()` 只创建 `config` 与 `storage` 两个子目录 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:126`，`~/.geekgeekrun/cache` 是 UI 层独立定义的常量 `packages/ui/src/main/constant.ts:4`，仅在下载 Google Chrome for Testing 时作为下载目录使用（配合 `EXPECT_CHROMIUM_BUILD_ID`，见 `packages/ui/src/main/window/browserDownloadProgressWindow.ts:96-97` 与 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts:25-26`）。纯 CLI 运行路径下不会创建 `cache/`。

---

<a id="sec-9-2"></a>

### 9.2 配置与存储读写工具（Config & Storage File I/O）

#### 目的与范围

`runtime-file-utils.mjs` 对外导出一组读写函数，是所有配置/存储访问的**唯一入口**。本子节梳理这些函数的签名、同步/异步差异、以及它们在解析失败时的「自愈」行为。

#### 导出的工具函数

| 函数 | 目标目录 | 同步/异步 | 关键行为 | 定义位置 |
| :--- | :--- | :--- | :--- | :--- |
| `writeConfigFile(fileName, content, {isSync})` | `config/` | `isSync` 为真时同步、否则异步 | `JSON.stringify(content)` 后写入 | `runtime-file-utils.mjs:29-44` |
| `ensureConfigFileExist()` | `config/` | 同步 | 缺失文件补写模板 | `runtime-file-utils.mjs:136-150` |
| `readConfigFile(fileName)` | `config/` | 同步 | 返回解析后的对象；解析失败自愈 | `runtime-file-utils.mjs:152-176` |
| `ensureStorageFileExist()` | `storage/` | 同步 | 缺失文件补写模板 | `runtime-file-utils.mjs:189-203` |
| `readStorageFile(fileName, {isJson})` | `storage/` | 同步 | `isJson` 默认 `true`；可读为纯文本 | `runtime-file-utils.mjs:205-236` |
| `writeStorageFile(fileName, content, {isJson})` | `storage/` | 异步（返回 Promise） | `isJson` 默认 `true`；可写纯文本 | `runtime-file-utils.mjs:238-251` |
| `getPublicDbFilePath()` | `storage/` | 同步 | 返回 `storage/public.db` 绝对路径 | `runtime-file-utils.mjs:253-255` |

注意 `writeConfigFile` 只在传入 `{ isSync: true }` 时走 `fs.writeFileSync`，否则返回 `fsPromise.writeFile` 的 Promise `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:32-43`；而 `writeStorageFile` 恒为异步 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:247-250`。`readConfigFile` / `readStorageFile` 均为同步读取。

#### 自愈（self-healing）读取

`readConfigFile` 与 `readStorageFile` 的健壮性设计相同：读取前若文件不存在，先调用对应 `ensure*` 补齐；`JSON.parse` 抛异常（文件损坏）时，**删除损坏文件并从模板重建**，再返回模板解析结果；若该文件没有登记模板，则返回 `null` `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:152-176`、`packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:205-236`。这意味着一个被写坏的 `boss.json` 会在下次读取时被静默重置为默认值，而非让整个程序崩溃。

#### 消费方一览

| 消费方 | 用途 | 引用 |
| :--- | :--- | :--- |
| CLI `main.mjs` | 读 `dingtalk.json`、`boss-cookies.json`、拿 DB 路径 | `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:11`、`:35-40` |
| 自动开聊核心 `index.mjs` | 读 `boss.json` / `common-job-condition-config.json` / `target-company-list.json`、读写 cookie 与原因码缓存 | `packages/geek-auto-start-chat-with-boss/index.mjs:14`、`:116-129`、`:1714-1769` |
| `sage-time.mjs` | 读 `boss.json` 的节流参数 | `packages/geek-auto-start-chat-with-boss/sage-time.mjs:1-7` |
| UI 公共 IPC | `read-storage-file` / `write-storage-file` / `fetch-config-file-content` | `packages/ui/src/main/utils/initPublicIpc.ts:68-129` |
| UI 共用职位条件窗口 | 保存 `common-job-condition-config.json` | `packages/ui/src/main/window/commonJobConditionConfigWindow.ts:47-53` |
| UI 自动催单流程 | 读 `boss.json.autoReminder`、`llm.json`、`resumes.json`、催单模板 | `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:51-89`、`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:109-207` |
| 登录页启动包 | 写 `boss-cookies.json` | `packages/launch-bosszhipin-login-page-with-preload-extension/index.mjs:114` |

UI 主进程通过 IPC 把这些工具函数暴露给渲染进程：`fetch-config-file-content` 会遍历 `configFileNameList` 逐个 `readConfigFile`，把结果聚合成 `{ config: { [fileName]: content } }` 返回给前端 `packages/ui/src/main/utils/initPublicIpc.ts:116-129`；`read-storage-file` / `write-storage-file` 则是存储文件的读写通道 `packages/ui/src/main/utils/initPublicIpc.ts:68-76`。渲染进程配置页面如何调用见 [13 渲染进程界面](#sec-13)。

**Sources:** `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:29-44`, `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:152-176`, `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:205-255`, `packages/ui/src/main/utils/initPublicIpc.ts:68-129`

---

<a id="sec-9-3"></a>

### 9.3 配置文件字段详解（Config File Fields）

#### 目的与范围

本子节逐个配置文件给出模板字段、类型、默认值、语义与消费位置。被登记为「首启种子」的配置文件由 `configFileNameList` 与 `defaultConfigFileContentMap` 共同定义 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:15-23`：

```
configFileNameList = ['boss.json', 'dingtalk.json', 'target-company-list.json', 'llm.json', 'common-job-condition-config.json']
```

许多枚举型字段的数值含义来自 `packages/sqlite-plugin/src/enums.ts`，下文表格的「含义」列直接引用其取值。

**Sources:** `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:15-23`, `packages/sqlite-plugin/src/enums.ts:1-48`

#### boss.json —— 自动开聊主配置

`boss.json` 是最核心、字段最多的配置文件，覆盖推荐流筛选、职位匹配策略、城市/薪资/工作年限过滤、催单（`autoReminder`）、节流（sage time）等。它由自动开聊核心 `index.mjs` 大量消费。模板字段如下：

| 键 | 类型 | 默认（模板） | 含义 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `combineRecommendJobFilterType` | number | `1` | 推荐流筛选组合方式；`1=ANY_COMBINE`、`2=STATIC_COMBINE` | `index.mjs:125`；枚举 `enums.ts:39-42` |
| `anyCombineRecommendJobFilter` | object | `{cityList,salaryList,...:[]}` | 任意组合模式下的候选筛选项集合 | `boss.json:3-10`；`index.mjs:127` |
| `staticCombineRecommendJobFilterConditions` | array | `[]` | 静态组合模式下的固定筛选条件列表 | `boss.json:11`；`index.mjs:128` |
| `isSkipEmptyConditionForCombineRecommendJobFilter` | boolean | `false` | 组合筛选时是否跳过空条件 | `boss.json:12`；`index.mjs:129-132` |
| `expectJobRegExpStr` | string | `""` | **旧版单一**职位正则；仅当三分字段为空时回退填充三者 | `boss.json:13`；`index.mjs:133`、`:214-224` |
| `expectJobNameRegExpStr` | string | `""` | 期望「职位名」正则 | `boss.json:14`；`index.mjs:209-213` |
| `expectJobTypeRegExpStr` | string | `""` | 期望「职位类别」正则 | `boss.json:15`；`index.mjs:209-213` |
| `expectJobDescRegExpStr` | string | `""` | 期望「职位描述」正则 | `boss.json:16`；`index.mjs:209-213` |
| `jobNotMatchStrategy` | number | `1` | 职位不匹配时的操作；`1=BOSS 端标记不合适`、`2=本地标记`、`3=不操作` | `boss.json:17`；`index.mjs:134`；枚举 `enums.ts:12-16` |
| `jobNotActiveStrategy` | number | `1` | BOSS 不活跃时的操作（同 `MarkAsNotSuitOp`） | `boss.json:18`；`index.mjs:202-204` |
| `markAsNotActiveSelectedTimeRange` | number | `7` | 判定「不活跃」的时间范围（天） | `boss.json:19`；`index.mjs:192-207` |
| `expectCityList` | array | `[]` | 期望城市列表 | `boss.json:20`；`index.mjs:137-142` |
| `expectCityNotMatchStrategy` | number | `3` | 城市不匹配操作（`MarkAsNotSuitOp`，默认不操作） | `boss.json:21`；`index.mjs:136` |
| `strategyScopeOptionWhenMarkJobCityNotMatch` | number | `2` | 城市不匹配标记作用域；`1=ALL_JOB`、`2=ONLY_COMPANY_MATCHED_JOB` | `boss.json:22`；`index.mjs:144`；枚举 `enums.ts:18-21` |
| `jobDetailRegExpMatchLogic` | number | `1` | 职位详情多正则匹配逻辑；`1=EVERY(且)`、`2=SOME(或)` | `boss.json:23`；`index.mjs:185-190`；枚举 `enums.ts:28-31` |
| `autoReminder` | object | 见下方子表 | 无回复自动催单参数 | `boss.json:24-32` |
| `jobSourceList` | array | `[{type:"expect",enabled:true}]` | 职位来源；类型 `expect/recommend/search` 对应 `JobSource` | `boss.json:33-38`；`index.mjs:236-249`；枚举 `enums.ts:33-37` |
| `isSageTimeEnabled` | boolean | `true` | 是否启用节流「贤者时间」 | `boss.json:39`；`sage-time.mjs:4-8` |
| `sageTimeOpTimes` | number | `100` | 触发节流前允许的操作次数 | `boss.json:40`；`sage-time.mjs:9-13` |
| `sageTimePauseMinute` | number | `15` | 节流暂停时长（分钟）；为 `0` 则关闭节流 | `boss.json:41`；`sage-time.mjs:14-21` |
| `blockCompanyNameRegExpStr` | string | `""` | 屏蔽公司名正则 | `boss.json:42`；`index.mjs:287-289` |
| `fieldsForUseCommonConfig` | object | `{}` | **共用配置路由开关**，见下方专题 | `boss.json:43`；`index.mjs:117` |

`autoReminder` 子对象字段：

| 键 | 类型 | 默认（模板） | 含义 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `throttleIntervalMinutes` | number | `10` | 催单节流间隔（分钟） | `boss.json:25`；`READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:51-52` |
| `rechatLimitDay` | number | `21` | 距上次沟通多少天内允许再次催单 | `boss.json:26`；`index.ts:53` |
| `geminiApiKey` | string | `""` | （见下方注：疑似未被读取的死配置） | `boss.json:27` |
| `rechatContentSource` | number | `1` | 催单内容来源；`1=盼回复表情`、`2=LLM 结合上下文` | `boss.json:28`；`index.ts:56-58`；枚举 `auto-start-chat.ts:11-14` |
| `recentMessageQuantityForLlm` | number | `8` | 送入 LLM 的最近消息条数 | `boss.json:29`；`index.ts:54-55` |
| `rechatLlmFallback` | number | `1` | LLM 失败回退；`1=发送盼回复表情`、`2=退出催单程序` | `boss.json:30`；`index.ts:59-61`；枚举 `auto-start-chat.ts:16-19` |
| `onlyRemindBossWithExpectJobType` | boolean | `true` | 仅催单符合期望职位类别的 BOSS | `boss.json:31`；`index.ts:68-70` |

**Sources:** `packages/geek-auto-start-chat-with-boss/default-config-file/boss.json:1-44`, `packages/geek-auto-start-chat-with-boss/index.mjs:116-302`, `packages/geek-auto-start-chat-with-boss/sage-time.mjs:3-21`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:51-70`

> **注 —— `boss.json` 模板是被消费键的「真子集」**：`index.mjs` 中有大量键以 `?? 默认值` 的形式读取，但并不出现在模板里，例如 `expectSalaryLow` / `expectSalaryHigh` / `expectSalaryCalculateWay` `packages/geek-auto-start-chat-with-boss/index.mjs:147-164`、`expectSalaryNotMatchStrategy` `:165`、`strategyScopeOptionWhenMarkSalaryNotMatch` `:167`、`expectWorkExpList` `:170`、`expectWorkExpNotMatchStrategy` `:182`、`strategyScopeOptionWhenMarkJobWorkExpNotMatch` `:183`、`blockCompanyNameRegMatchStrategy` `:302`。这些键只有在 UI 写入后才会真正落盘；在此之前靠代码里的默认值兜底。因此模板不能被当作「全部可用配置」的完整清单。

> **注 —— `autoReminder.geminiApiKey` 疑似死配置**：模板声明了该键 `packages/geek-auto-start-chat-with-boss/default-config-file/boss.json:27`，但全仓检索未发现任何代码读取 `geminiApiKey`；催单流程的 LLM 调用实际使用 `llm.json` 中的 `providerCompleteApiUrl` / `providerApiSecret`（见 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:183-207`）。该键可能是早期直连 Gemini 时代的遗留。

#### common-job-condition-config.json —— 共用职位条件

这是一份**跨流程共享**的职位筛选条件，供自动开聊与自动催单两条流程共用。它由 UI 的「共用职位条件」窗口保存 `packages/ui/src/main/window/commonJobConditionConfigWindow.ts:47-53`，并被 `index.mjs` 与催单流程按 `fieldsForUseCommonConfig` 开关选择性读取（见下方专题）。

| 键 | 类型 | 默认（模板） | 含义 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `expectCityList` | array | `[]` | 期望城市列表 | `common-job-condition-config.json:2`；`index.mjs:137-142` |
| `expectJobNameRegExpStr` | string | `""` | 期望职位名正则 | `:3`；`index.mjs:209-213` |
| `expectJobTypeRegExpStr` | string | `""` | 期望职位类别正则 | `:4`；`index.mjs:209-213`、催单 `index.ts:65-67` |
| `expectJobDescRegExpStr` | string | `""` | 期望职位描述正则 | `:5`；`index.mjs:209-213` |
| `expectCompanies` | array | `[]` | 期望公司名单（对应 `target-company-list.json`） | `:6`；`index.mjs:119-124` |
| `blockCompanyNameRegExpStr` | string | `""` | 屏蔽公司名正则 | `:7`；`index.mjs:287-289`、催单 `index.ts:72-76` |
| `jobDetailRegExpMatchLogic` | number | `1` | 职位详情匹配逻辑（`JobDetailRegExpMatchLogic`） | `:8`；`index.mjs:185-190` |
| `expectSalaryCalculateWay` | number | `1` | 薪资计算方式；`1=月薪(k)`、`2=年包(W)` | `:9`；`index.mjs:159-164`；枚举 `enums.ts:23-26` |
| `expectSalaryLow` | number\|null | `null` | 期望薪资下限 | `:10`；`index.mjs:147-152` |
| `expectSalaryHigh` | number\|null | `null` | 期望薪资上限 | `:11`；`index.mjs:153-158` |

**Sources:** `packages/geek-auto-start-chat-with-boss/default-config-file/common-job-condition-config.json:1-12`, `packages/geek-auto-start-chat-with-boss/index.mjs:116-289`, `packages/ui/src/main/window/commonJobConditionConfigWindow.ts:47-53`

#### 共用配置路由机制（fieldsForUseCommonConfig）

`boss.json` 的 `fieldsForUseCommonConfig` 是一个**布尔开关映射**：对某个字段组，若开关为真，则该字段从 `common-job-condition-config.json` 读取（共享），否则从 `boss.json` 读取（本流程私有）。自动开聊核心 `index.mjs` 对城市、公司、薪资、职位详情四组分别做此判断 `packages/geek-auto-start-chat-with-boss/index.mjs:117-190`；催单流程还额外对屏蔽公司名做判断 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:63-76`。

| 开关键 | 为真时从共用配置读取的字段 | 引用 |
| :--- | :--- | :--- |
| `fieldsForUseCommonConfig.city` | `expectCityList` | `index.mjs:137-142` |
| `fieldsForUseCommonConfig.expectCompanies` | `expectCompanies`（否则读 `target-company-list.json`） | `index.mjs:119-124` |
| `fieldsForUseCommonConfig.salary` | `expectSalaryLow/High/CalculateWay` | `index.mjs:147-164` |
| `fieldsForUseCommonConfig.jobDetail` | `expectJob{Name,Type,Desc}RegExpStr`、`jobDetailRegExpMatchLogic` | `index.mjs:185-213` |
| `fieldsForUseCommonConfig.blockCompanyNameRegExpStr`（仅催单） | `blockCompanyNameRegExpStr` | `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:72-76` |

```mermaid
flowchart TD
    Field["读取某字段组<br/>（city / salary / jobDetail / expectCompanies）"]
    Switch{"fieldsForUseCommonConfig[组名]<br/>为真？"}
    Common["从 common-job-condition-config.json 读取<br/>（跨流程共享）"]
    Own["从 boss.json 读取<br/>（本流程私有）"]
    Company{"expectCompanies 特例"}
    Target["从 target-company-list.json 读取"]

    Field --> Switch
    Switch -->|"是"| Common
    Switch -->|"否"| Own
    Own -.expectCompanies 组.-> Company
    Company -->|"开关为否"| Target
```

值得注意 `expectCompanies` 的特例：当开关为假（不使用共用配置）时，公司名单来源是**独立文件** `target-company-list.json` 而非 `boss.json` 里的字段 `packages/geek-auto-start-chat-with-boss/index.mjs:119-124`。这解释了 [9.1](#sec-9-1) 目录布局中 `target-company-list.json` 与共用配置里 `expectCompanies` 字段并存的原因——二者是同一份数据在两种路由下的两个来源。

**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:117-213`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:63-76`

#### llm.json —— LLM 供应商列表

`llm.json` 是一个**数组**，每个元素描述一个 OpenAI 兼容的模型供应商。催单流程会按 `serveWeight` 做加权随机挑选：将每个可用配置按权重（限制在 `[1,100]`、向下取整）重复放入候选池，再随机抽取 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:30-58`。

| 键 | 类型 | 默认（模板） | 含义 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `providerCompleteApiUrl` | string | `""` | OpenAI 兼容 API 的完整 baseURL | `llm.json:2`；`boss-operation.ts:193-206` |
| `providerApiSecret` | string | `""` | API 密钥 | `llm.json:3`；`boss-operation.ts:197-207` |
| `model` | string | `""` | 模型名 | `llm.json:4`；`boss-operation.ts` |
| `enabled` | boolean | `true` | 是否参与挑选（会被过滤） | `llm.json:5`；`boss-operation.ts:32-35` |
| `serveWeight` | number | `100` | 加权随机权重（限 `[1,100]`） | `llm.json:6`；`boss-operation.ts:39-52` |
| `_extra` | object | `{}` | 预留扩展字段 | `llm.json:7` |

**Sources:** `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json:1-8`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:30-207`

> **注 —— 挑选逻辑依赖模板中不存在的 `id` 字段**：加权池以 `llmConfig.id` 入池并按 `id` 回查 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:48-57`，但模板 `llm.json` 并无 `id` 字段。`id` 由设置窗口在保存时补齐（见 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts`）。当列表只有一项时代码会强制 `enabled=true` 且权重设为 `SINGLE_ITEM_DEFAULT_SERVE_WEIGHT`（=1）`boss-operation.ts:31-33`、`packages/ui/src/common/constant.ts:1`。

#### dingtalk.json —— 钉钉通知

结构最简单，仅一个字段。CLI 与 UI 均取 `groupRobotAccessToken` 作为钉钉群机器人凭据（详见 [8 外部集成](#sec-8)）。

| 键 | 类型 | 默认（模板） | 含义 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `groupRobotAccessToken` | string | `""` | 钉钉群机器人 access token | `dingtalk.json:2`；`run-core-of-geek-auto-start-chat-with-boss/main.mjs:36`；`packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:39` |

**Sources:** `packages/geek-auto-start-chat-with-boss/default-config-file/dingtalk.json:1-3`, `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:36`

#### 公司名单：target-company-list.json 与 sample-company-list.json

`target-company-list.json` 是一个字符串数组，模板为**空数组** `[]` `packages/geek-auto-start-chat-with-boss/default-config-file/target-company-list.json:1`；它是登记在 `configFileNameList` 中、会被首启种子的真实运行时文件，消费于 `index.mjs:119-124`。

`sample-company-list.json` 则是一份约 250 家知名中国科技公司的**内置示例名单** `packages/geek-auto-start-chat-with-boss/default-config-file/sample-company-list.json:1-4`。它**不在** `configFileNameList` 中，也不经 `runtime-file-utils.mjs` 装载；渲染进程直接以 ESM `import` 方式引入，作为「示例公司」预设项供用户一键填入表单 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts:2`、`:150-158`。

**Sources:** `packages/geek-auto-start-chat-with-boss/default-config-file/target-company-list.json:1`, `packages/geek-auto-start-chat-with-boss/default-config-file/sample-company-list.json:1-4`, `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts:2-158`

> **注 —— sample vs target 的关系**：`target-company-list.json`（空 `[]`）才是被 seed、被读取的运行时配置；`sample-company-list.json`（大列表）只是构建期打包进渲染进程的**只读预设**，用于填充前者。二者不是同一份文件的默认值与实例，勿混淆。此外，`common.ts` 内还硬编码了「大厂及关联企业」等多个预设名单 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts:159-198`，与 `sample-company-list.json` 内容高度重叠但各自独立维护。

> **注 —— `resumes.json` 是未登记的运行时配置文件**：它被 `readConfigFile('resumes.json')` / `writeConfigFile('resumes.json', …)` 读写 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:148`、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:447-488`，但既不在 `configFileNameList` 也不在 `defaultConfigFileContentMap` 中 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:15-23`。后果是：`ensureConfigFileExist()` 不会为它建模板文件，`fetch-config-file-content` 不会返回它，且当文件缺失时 `readConfigFile` 因无模板兜底而返回 `null`（调用侧统一用 `?.[0]` 防御）。它只由设置窗口在用户保存简历时创建。

---

<a id="sec-9-4"></a>

### 9.4 存储文件（Storage Files）

#### 目的与范围

`storage/` 目录存放的是运行期产生/维护的状态：登录凭据、缓存、SQLite 数据库、按需生成的 LLM 提示模板。被登记为首启种子的存储文件由 `storageFileNameList` 与 `defaultStorageFileContentMap` 定义 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:182-188`。

#### 登记的存储文件

| 文件 | 模板默认 | 含义 | 引用 |
| :--- | :--- | :--- | :--- |
| `boss-cookies.json` | `[]` | BOSS直聘登录 cookie 数组 | 模板 `boss-cookies.json:1`；读写见 `index.mjs:1714-1769`、`main.mjs:35`、`launch-.../index.mjs:114` |
| `boss-local-storage.json` | `{}` | BOSS直聘 localStorage 快照 | 模板 `boss-local-storage.json:1`；`index.mjs:1715`、`:1769` |
| `job-not-suit-reason-code-to-text-cache.json` | 7 条预置映射 | 「不合适」原因码→文案缓存 | 模板 `job-not-suit-reason-code-to-text-cache.json:1-9`；`index.mjs:341-345` |

cookie 与 localStorage 是登录会话的落点：自动开聊核心在登录后写回 `packages/geek-auto-start-chat-with-boss/index.mjs:1768-1769`，在启动时读回 `packages/geek-auto-start-chat-with-boss/index.mjs:1714-1715`；cookie 失效时会被清空为 `[]` `packages/geek-auto-start-chat-with-boss/index.mjs:707`、`packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:98`。完整的会话与登录机制见 [6 会话与登录](#sec-6)。

`job-not-suit-reason-code-to-text-cache.json` 模板预置了 7 条原因码到文案的映射（如 `"3":"学历不匹配"`、`"41":"职位停招/招满"`）`packages/geek-auto-start-chat-with-boss/default-storage-file/job-not-suit-reason-code-to-text-cache.json:1-9`，运行期会读出、补充新码后写回 `packages/geek-auto-start-chat-with-boss/index.mjs:341-345`、`packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:185-212`。

#### 按需生成的存储文件（未登记）

除上述三者外，还有两类存储文件不在 `storageFileNameList` 里，因此不会被 `ensureStorageFileExist()` 种子，而是在首次需要时按需写入：

- **SQLite 数据库 `public.db`**：路径由 `getPublicDbFilePath()` 给出（`storage/public.db`）`packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:253-255`，供 `SqlitePlugin` 初始化 `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:40`、`packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:43`。
- **催单提示模板 `.md`**：`auto-reminder-resume-system-message-template.md` 与 `auto-reminder-open-message-template.md`，以**纯文本**（`{ isJson: false }`）方式读写；读不到时用内置默认内容 `writeDefaultAutoRemindPrompt` 补齐 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:108-135`。这是 `readStorageFile` / `writeStorageFile` 的 `isJson` 参数在实战中的唯一非 JSON 用途。

**Sources:** `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:182-236`, `packages/geek-auto-start-chat-with-boss/index.mjs:341-345`, `packages/geek-auto-start-chat-with-boss/index.mjs:1714-1769`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:108-135`

> **注 —— `public.db` 与文档中的 `database.sqlite`**：代码中实际使用的 SQLite 文件名是 `public.db`（位于 `storage/`）`packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:254`。项目根 `CLAUDE.md` 提到「本地数据库 `database.sqlite` 已 gitignore」，此名称与代码不一致，可能是文档滞后或指代另一处（如 sqlite-plugin 开发期文件），以代码为准。

---

<a id="sec-9-5"></a>

### 9.5 逐行解读：runtime-file-utils.mjs

本文件是配置系统的心脏，共 255 行。除函数定义外，它还有一段**模块顶层副作用**——一次性迁移逻辑，这是本文件最容易被忽视也最需要解释的部分。以下按源码顺序解读关键片段。

**第 1–23 行 —— 导入模板并构建映射表**

```javascript
1  import fs from 'node:fs'
2  import fsPromise from 'node:fs/promises'
3  import path from 'node:path'
4  import os from 'node:os'
5
6  import defaultDingtalkConf from './default-config-file/dingtalk.json' assert {type: 'json'}
...
14 import defaultCommonJobConditionConfig from './default-config-file/common-job-condition-config.json' assert { type: 'json' }
15 export const configFileNameList = ['boss.json', 'dingtalk.json', 'target-company-list.json', 'llm.json', 'common-job-condition-config.json']
16
17 const defaultConfigFileContentMap = {
18   'boss.json': JSON.stringify(defaultBossConf),
...
23 }
```

模板通过 ESM 的 `assert { type: 'json' }` 在构建期静态导入，随后 `JSON.stringify` 成字符串存入 `defaultConfigFileContentMap`。之所以 stringify 后再存、写文件时又直接写字符串，是为了保证「种子写入」拿到的是模板的**规范化副本**而非可被后续代码篡改的对象引用。`configFileNameList` 同时决定了哪些文件会被种子、以及 `fetch-config-file-content` 会暴露哪些文件给渲染进程。

**第 45–120 行 —— 一次性迁移副作用（模块加载即执行）**

```javascript
45 if (
46   !fs.existsSync(
47     path.join(configFolderPath, 'common-job-condition-config.json')
48   )
49 ) {
50   let bossConfig = null
51   if (
52     fs.existsSync(
53       path.join(configFolderPath, 'boss.json')
54     )
55   ) {
56     fs.existsSync(
57       path.join(configFolderPath, 'boss.json')
58     )
59     try {
60       bossConfig = JSON.parse(
61         fs.readFileSync(
62           path.join(configFolderPath, 'boss.json')
63         )
64       )
65     }
66     catch {}
67   }
```

这是**整个文件唯一的顶层可执行语句块**：只要 `import` 了本模块，它就会立即运行一次。触发条件是「`common-job-condition-config.json` 尚不存在」——即老用户第一次升级到「共用配置」版本时。它读取旧的 `boss.json`，把其中与共用配置同名的字段迁移过去。

```javascript
68   if (bossConfig) {
69     Object.keys(defaultCommonJobConditionConfig).forEach(
70       key => {
71         if (Object.hasOwn(bossConfig, key)) {
72           defaultCommonJobConditionConfig[key] = bossConfig[key]
73         }
74       }
75     )
76     let {
77       expectJobRegExpStr,
78       expectJobNameRegExpStr,
...
91     }
92     Object.assign(defaultCommonJobConditionConfig, { ... })
93   }
```

迁移策略：遍历共用配置模板的每个键，若旧 `boss.json` 有同名键就搬过来（第 68–75 行）；接着处理**旧版单一正则的回退**（第 76–96 行）——若旧配置只填了 `expectJobRegExpStr` 而三个分字段都空，则把它同时填入 `Name/Type/Desc` 三者。这与 `index.mjs:214-224` 的运行时回退逻辑一致，保证老用户的单一正则不丢失。

```javascript
98    let targetCompanyList = null
99    if (fs.existsSync(path.join(configFolderPath, 'target-company-list.json'))) {
104     targetCompanyList = JSON.parse(fs.readFileSync(...))
109   }
110   if (targetCompanyList) {
111     defaultCommonJobConditionConfig.expectCompanies = targetCompanyList ?? []
112   }
113   writeConfigFile('common-job-condition-config.json', defaultCommonJobConditionConfig, { isSync: true })
114   if (bossConfig) {
115     if (!bossConfig.fieldsForUseCommonConfig) {
116       bossConfig.fieldsForUseCommonConfig = {}
117     }
118     writeConfigFile('boss.json', bossConfig, { isSync: true })
119   }
120 }
```

最后把旧 `target-company-list.json` 的内容并入共用配置的 `expectCompanies`（第 110–112 行），**同步**写出新的 `common-job-condition-config.json`（第 113 行），并给旧 `boss.json` 补上空的 `fieldsForUseCommonConfig` 后回写（第 114–119 行）。注意此处**直接修改了导入的模板对象** `defaultCommonJobConditionConfig`——因为它是模块级单例，这次修改也会影响后续 `defaultConfigFileContentMap` 里已 stringify 的副本之外的任何直接引用。由于该副作用只在 `common-job-condition-config.json` 缺失时触发一次，全新安装的用户不会走这条路径（`ensureConfigFileExist` 会直接种子模板）。

**第 122–150 行 —— 目录与配置种子**

```javascript
122 const ensureRuntimeFolderPathExist = () => {
123   if (!fs.existsSync(runtimeFolderPath)) {
124     fs.mkdirSync(runtimeFolderPath)
125   }
126   ;['config', 'storage'].forEach(dirPath => {
...
134 }
136 export const ensureConfigFileExist = () => {
137   ensureRuntimeFolderPathExist()
138   ;configFileNameList.forEach(fileName => {
140     if (!fs.existsSync(path.join(configFolderPath, fileName))) {
143       fs.writeFileSync(path.join(configFolderPath, fileName), defaultConfigFileContentMap[fileName])
147     }
149   })
150 }
```

`ensureRuntimeFolderPathExist` 只硬编码创建 `config` 与 `storage`（第 126 行），这是 `cache/` 不被创建的根因。两处 `;` 前缀（第 126、138 行）是 ESM 里防止自动分号插入（ASI）把 `forEach` 语句与上一行错误连接的防御性写法。`ensureConfigFileExist` 的种子是纯幂等的「缺则补」。

**第 152–176 行 —— readConfigFile 的自愈读取**

```javascript
152 export const readConfigFile = (fileName) => {
153   const joinedPath = path.join(configFolderPath, fileName)
154   if (!fs.existsSync(joinedPath)) {
157     ensureConfigFileExist()
158   }
160   let o
161   try {
162     o = JSON.parse(fs.readFileSync(joinedPath))
165   } catch {
166     fs.existsSync(joinedPath) && fs.unlinkSync(joinedPath)
167     if (defaultConfigFileContentMap[fileName]) {
168       ensureConfigFileExist()
169       o = JSON.parse(defaultConfigFileContentMap[fileName])
170     } else {
171       o = null
172     }
173   }
175   return o
176 }
```

三段式健壮读取：不存在→种子（第 154–158 行）；解析失败→删损坏文件、若有模板则重建并返回模板、否则返回 `null`（第 165–172 行）。`readStorageFile`（第 205–236 行）结构完全对称，只是多一个 `isJson` 开关：`isJson` 为假时把内容当纯文本 `toString()` 返回、兜底也返回原始字符串（第 218–232 行）。**这也是为什么读取一个未登记模板的文件（如 `resumes.json`）在缺失时会得到 `null`**——`defaultConfigFileContentMap[fileName]` 为 `undefined`，走第 170–171 行分支。

**第 238–255 行 —— 写存储与 DB 路径**

```javascript
238 export const writeStorageFile = async (fileName, content, { isJson } = {}) => {
239   isJson = isJson ?? true
240   const filePath = path.join(storageFilePath, fileName)
...
247   return fsPromise.writeFile(filePath, fileContent)
248 }
253 export const getPublicDbFilePath = () => {
254   return path.join(storageFilePath, 'public.db')
255 }
```

`writeStorageFile` 恒为异步、默认 JSON 序列化；`getPublicDbFilePath` 只是拼出 `storage/public.db` 的绝对路径，交由 sqlite-plugin 打开。

#### 整体脉络

`runtime-file-utils.mjs` 用三层保证配置系统「永远可读」：**模板层**（构建期静态导入 + stringify 副本）→ **种子层**（`ensure*` 幂等补齐目录与文件）→ **自愈读取层**（`read*` 在缺失/损坏时回落到模板或 `null`）。写入侧则区分同步/异步（`writeConfigFile` 可选、`writeStorageFile` 恒异步）与 JSON/纯文本（`isJson`）。唯一的「非纯函数」部分是第 45–120 行的顶层迁移副作用，它只在老用户升级、`common-job-condition-config.json` 缺失时执行一次，把旧 `boss.json` + `target-company-list.json` 的字段搬进新的共用配置文件。理解这一层，就能解释为什么某些键在模板里没有却能被安全读取、为什么 `resumes.json` 缺失返回 `null`、以及 `fieldsForUseCommonConfig` 何时被首次写入。

**Sources:** `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:1-255`, `packages/geek-auto-start-chat-with-boss/index.mjs:214-224`

---

<a id="sec-10"></a>

## 10 数据模型与持久化（sqlite-plugin）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/sqlite-plugin/src/index.ts](packages/sqlite-plugin/src/index.ts)
- [packages/sqlite-plugin/src/handlers.ts](packages/sqlite-plugin/src/handlers.ts)
- [packages/sqlite-plugin/src/enums.ts](packages/sqlite-plugin/src/enums.ts)
- [packages/sqlite-plugin/src/utils/parser.ts](packages/sqlite-plugin/src/utils/parser.ts)
- [packages/sqlite-plugin/src/entity/AutoStartChatRunRecord.ts](packages/sqlite-plugin/src/entity/AutoStartChatRunRecord.ts)
- [packages/sqlite-plugin/src/entity/BossActiveStatusRecord.ts](packages/sqlite-plugin/src/entity/BossActiveStatusRecord.ts)
- [packages/sqlite-plugin/src/entity/BossInfo.ts](packages/sqlite-plugin/src/entity/BossInfo.ts)
- [packages/sqlite-plugin/src/entity/BossInfoChangeLog.ts](packages/sqlite-plugin/src/entity/BossInfoChangeLog.ts)
- [packages/sqlite-plugin/src/entity/ChatMessageRecord.ts](packages/sqlite-plugin/src/entity/ChatMessageRecord.ts)
- [packages/sqlite-plugin/src/entity/ChatStartupLog.ts](packages/sqlite-plugin/src/entity/ChatStartupLog.ts)
- [packages/sqlite-plugin/src/entity/CompanyInfo.ts](packages/sqlite-plugin/src/entity/CompanyInfo.ts)
- [packages/sqlite-plugin/src/entity/CompanyInfoChangeLog.ts](packages/sqlite-plugin/src/entity/CompanyInfoChangeLog.ts)
- [packages/sqlite-plugin/src/entity/JobHireStatusRecord.ts](packages/sqlite-plugin/src/entity/JobHireStatusRecord.ts)
- [packages/sqlite-plugin/src/entity/JobInfo.ts](packages/sqlite-plugin/src/entity/JobInfo.ts)
- [packages/sqlite-plugin/src/entity/JobInfoChangeLog.ts](packages/sqlite-plugin/src/entity/JobInfoChangeLog.ts)
- [packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts](packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts)
- [packages/sqlite-plugin/src/entity/MarkAsNotSuitLog.ts](packages/sqlite-plugin/src/entity/MarkAsNotSuitLog.ts)
- [packages/sqlite-plugin/src/entity/UserInfo.ts](packages/sqlite-plugin/src/entity/UserInfo.ts)
- [packages/sqlite-plugin/src/entity/VBossLibrary.ts](packages/sqlite-plugin/src/entity/VBossLibrary.ts)
- [packages/sqlite-plugin/src/entity/VChatStartupLog.ts](packages/sqlite-plugin/src/entity/VChatStartupLog.ts)
- [packages/sqlite-plugin/src/entity/VCompanyLibrary.ts](packages/sqlite-plugin/src/entity/VCompanyLibrary.ts)
- [packages/sqlite-plugin/src/entity/VJobLibrary.ts](packages/sqlite-plugin/src/entity/VJobLibrary.ts)
- [packages/sqlite-plugin/src/entity/VMarkAsNotSuitLog.ts](packages/sqlite-plugin/src/entity/VMarkAsNotSuitLog.ts)
- [packages/sqlite-plugin/src/migrations/1000000000000-Init.ts](packages/sqlite-plugin/src/migrations/1000000000000-Init.ts)
- [packages/sqlite-plugin/src/migrations/1729182577167-UpdateChatStartupLogTable.ts](packages/sqlite-plugin/src/migrations/1729182577167-UpdateChatStartupLogTable.ts)
- [packages/sqlite-plugin/src/migrations/1732032381304-UpdateBossInfoTable.ts](packages/sqlite-plugin/src/migrations/1732032381304-UpdateBossInfoTable.ts)
- [packages/sqlite-plugin/src/migrations/1746092370665-AddColumnForMarkAsNotSuitLog.ts](packages/sqlite-plugin/src/migrations/1746092370665-AddColumnForMarkAsNotSuitLog.ts)
- [packages/sqlite-plugin/src/migrations/1752380078526-AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog.ts](packages/sqlite-plugin/src/migrations/1752380078526-AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog.ts)
- [packages/sqlite-plugin/src/migrations/1766466476822-AddJobHireStatusTable.ts](packages/sqlite-plugin/src/migrations/1766466476822-AddJobHireStatusTable.ts)
- [packages/sqlite-plugin/package.json](packages/sqlite-plugin/package.json)
- [packages/sqlite-plugin/tsconfig.json](packages/sqlite-plugin/tsconfig.json)

</details>

`@geekgeekrun/sqlite-plugin` 是本项目**唯一的 TypeScript 包**，承担所有本地持久化职责：它把 BOSS直聘页面抓取到的岗位（Job）、Boss、公司（Company）信息，以及"开聊记录（chat-startup log）""标记不合适记录（mark-as-not-suit log）""聊天消息（chat message）""大模型用量（LLM usage）"等运行痕迹写入一个基于 **better-sqlite3** 的本地数据库文件。持久化能力通过两条路径对外暴露：

1. 一个 **puppeteer-extra 风格的插件类** `SqlitePlugin`，在自动开聊核心（详见 [4 自动开聊核心](#sec-4)）运行时挂接到一组 tapable hook 上，被动地把抓取数据落库；
2. 一组**可直接调用的处理器函数**（`handlers.ts`），由 Electron 主进程侧的 DB worker 与各业务流程直接 `import`（详见 [11 进程管理与 IPC](#sec-11)）。

本包与其它子系统的关系：数据主要由自动开聊核心（[#sec-4](#sec-4)）与已读不回提醒流程（[#sec-5](#sec-5)）生产；配置（如"标记不合适"策略）来自配置系统（[#sec-9](#sec-9)）；查询侧的 `V*` 视图被 UI 的 DB worker 消费以驱动"岗位库/Boss 库/公司库"等页面（[#sec-11](#sec-11)）。整体架构定位见 [2 架构](#sec-2)。

本包是 TypeScript，`main` 指向编译产物 `dist/index.js`，因此使用前必须先经 `tsc` 编译（`build` 脚本）；其它包一律通过 `@geekgeekrun/sqlite-plugin/dist/...` 引用编译结果。

**Sources:** `packages/sqlite-plugin/src/index.ts:44-84`, `packages/sqlite-plugin/package.json:1-24`

本节按以下子节展开：

- [10.1 包结构与 DataSource 初始化](#sec-10-1) —— TS 构建、`initDb()`、DataSource 配置。**Sources:** `packages/sqlite-plugin/src/index.ts:44-84`
- [10.2 插件与 hooks 持久化机制](#sec-10-2) —— `SqlitePlugin.apply()` 挂接的六个 hook 与落库数据流。**Sources:** `packages/sqlite-plugin/src/index.ts:97-250`
- [10.3 实体与表结构（ER 图）](#sec-10-3) —— 14 张基础表的字段与逻辑关系。**Sources:** `packages/sqlite-plugin/src/entity/JobInfo.ts:1-56`
- [10.4 变更日志（ChangeLog）机制](#sec-10-4) —— 快照表 + 变更日志表的双写与去重。**Sources:** `packages/sqlite-plugin/src/handlers.ts:103-243`
- [10.5 视图实体（V\*）](#sec-10-5) —— 5 个只读 JOIN 视图。**Sources:** `packages/sqlite-plugin/src/entity/VChatStartupLog.ts:1-67`
- [10.6 枚举定义（enums.ts）](#sec-10-6) —— 状态/原因/来源枚举。**Sources:** `packages/sqlite-plugin/src/enums.ts:1-48`
- [10.7 数据库迁移演进](#sec-10-7) —— 6 个迁移按时间戳的 schema 变迁。**Sources:** `packages/sqlite-plugin/src/index.ts:73-80`
- [10.8 逐行解读：handlers.ts](#sec-10-8) —— `saveJobInfoFromRecommendPage` 深入解读。**Sources:** `packages/sqlite-plugin/src/handlers.ts:103-243`
- [10.9 逐行解读：index.ts（mainFlowWillLaunch）](#sec-10-9) —— 启动前拉取历史记录构建屏蔽集合。**Sources:** `packages/sqlite-plugin/src/index.ts:137-214`

---

<a id="sec-10-1"></a>

### 10.1 包结构与 DataSource 初始化

#### 目的与范围

说明本包如何构建、`initDb()` 如何建立 TypeORM 数据源（DataSource），以及关键连接选项的含义。

#### TypeScript 构建

本包是 monorepo 内唯一需要显式编译的包。`package.json` 的 `main` 指向 `dist/index.js`，`build` 脚本为 `rimraf dist && tsc --outDir dist`，`dev` 为带 `--watch` 的增量编译，且声明了 `postinstall` 钩子 `npm run build || exit 0`（安装后尝试编译，失败也不阻断安装）`packages/sqlite-plugin/package.json:5,19-23`。运行时依赖包括 `better-sqlite3@12.6.2`、`typeorm@0.3.28`、`reflect-metadata`、`lodash`、`cli-highlight` `packages/sqlite-plugin/package.json:6-12`。

`tsconfig.json` 开启了装饰器所需的两项开关 `experimentalDecorators` 与 `emitDecoratorMetadata`，`module`/`moduleResolution` 为 `Node16`，`target`/`lib` 为 `ES2020` `packages/sqlite-plugin/tsconfig.json:2-11`。`emitDecoratorMetadata` 是 TypeORM 实体能从 TS 字段类型反射出列类型的前提——这也解释了为何 `index.ts` 第一行必须 `import "reflect-metadata"` `packages/sqlite-plugin/src/index.ts:1`。

**Sources:** `packages/sqlite-plugin/package.json:1-24`, `packages/sqlite-plugin/tsconfig.json:1-12`

#### `initDb()` 与 DataSource 配置

`initDb(dbFilePath)` 创建并初始化一个 TypeORM `DataSource`，返回 `appDataSource.initialize()` 这个 Promise（即调用方拿到的是"初始化完成后的 DataSource"）`packages/sqlite-plugin/src/index.ts:44-84`。关键连接选项：

| 选项 | 值 | 含义 | 引用 |
| :--- | :--- | :--- | :--- |
| `type` | `"better-sqlite3"` | 使用 better-sqlite3 驱动（同步式 SQLite 绑定） | `index.ts:47` |
| `synchronize` | `false` | **关闭**实体到表的自动同步；全部 DDL 交由迁移完成 | `index.ts:48` |
| `logging` | `true` | 打开 SQL 日志（每条语句都打到控制台） | `index.ts:49` |
| `logger` | `"simple-console"` | 使用简单控制台日志器 | `index.ts:50` |
| `database` | `dbFilePath` | 数据库文件路径（由调用方传入） | `index.ts:51` |
| `entities` | 19 项 | 14 张表实体 + 5 个 `V*` 视图实体 | `index.ts:52-72` |
| `migrations` | 6 项 | 见 [10.7](#sec-10-7) | `index.ts:73-80` |
| `migrationsRun` | `true` | 初始化时**自动按序执行**未运行的迁移 | `index.ts:81` |

> **注 —— schema 完全由迁移驱动**：因为 `synchronize: false` 且 `migrationsRun: true`，表与视图的创建/变更**只**发生在迁移里（[10.7](#sec-10-7)），`entities` 数组里的实体类**不会**触发建表。实体元数据的作用是：让代码能 `getRepository(X)` 做读写，以及让迁移能从 `V*` 视图实体读出 `expression` / `tableName` 来物化视图（[10.5](#sec-10-5)、[10.7](#sec-10-7)）。`logging: true` 意味着生产运行也会输出全部 SQL，日志较为冗长。`packages/sqlite-plugin/src/index.ts:48-81`

`initDb` 是被导出的自由函数，Electron 侧的 DB worker 直接 `import { initDb } from '@geekgeekrun/sqlite-plugin'` 来自建数据源（`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts`），因此同一套建表/迁移逻辑在"CLI 核心"和"UI DB worker"两处复用（详见 [#sec-11](#sec-11)）。

> **注 —— 同一个 `public.db` 被约 6 处独立 `initDb` 打开、多数是写入方**：`getPublicDbFilePath()` 恒定返回 `<storageFilePath>/public.db` 这一个文件 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:253-255`，而全项目对它 `initDb`（或经 `new SqlitePlugin(...)`，其构造内部再 `initDb` `packages/sqlite-plugin/src/index.ts:91`）的入口不止"CLI 核心 + UI DB worker"两处，至少有六个且多数会写：① CLI 核心 `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:40`；② UI 自动开聊主流程 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:43`；③ LLM 用量日志 `packages/ui/src/main/features/llm-request-log.ts:17`；④ 浏览器助手 `packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:44`；⑤ 已读不回提醒 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:109`；⑥ 设置窗只读 DB worker `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts:16`。即持久层是"单文件、多 DataSource 并发打开"，其中 ①–⑤ 都会写，一致性依赖 SQLite 的文件级锁而非单一连接——并非严格的"单写多读"。

**Sources:** `packages/sqlite-plugin/src/index.ts:44-84`

---

<a id="sec-10-2"></a>

### 10.2 插件与 hooks 持久化机制

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/sqlite-plugin/src/index.ts](packages/sqlite-plugin/src/index.ts)
- [packages/sqlite-plugin/src/handlers.ts](packages/sqlite-plugin/src/handlers.ts)
- [packages/sqlite-plugin/src/entity/ChatStartupLog.ts](packages/sqlite-plugin/src/entity/ChatStartupLog.ts)

</details>

#### 目的与范围

`SqlitePlugin` 是一个"被 hook 驱动"的持久化插件。它不主动轮询，而是把落库逻辑注册（tap）到自动开聊核心暴露的 tapable hook 上，由核心在合适时机触发。本节列举这些 hook 及其落库动作。

#### 插件类的状态

`SqlitePlugin` 构造时立即调用 `initDb(dbFilePath)` 并把返回 Promise 存入 `this.initPromise`；同时用 `minimist` 从进程参数中解析 `--run-record-id`（缺省为 `0`）存入 `this.runRecordId` `packages/sqlite-plugin/src/index.ts:87-93`。`this.userInfo` 初始为 `null`，在 `userInfoResponse` hook 里被赋值 `packages/sqlite-plugin/src/index.ts:95,124`。所有 hook 回调都以 `const ds = await this.initPromise` 开头，确保数据源已就绪。

> **注 —— run 记录只读不写**：`runRecordId` 会作为 `autoStartupChatRecordId` 写入 `chat_startup_log` 与 `mark_as_not_suit_log`，用于把每次开聊/标记事件关联到某一次"自动开聊运行"。但**本包内没有任何代码向 `auto_start_chat_run_record` 表写入**——该表由本包注册与迁移，其行由 CLI 核心侧创建并通过 `--run-record-id` 回传（详见 [#sec-3](#sec-3)、[#sec-4](#sec-4)）。`packages/sqlite-plugin/src/index.ts:92,233,242`

**Sources:** `packages/sqlite-plugin/src/index.ts:86-95`

#### `apply(hooks)` 注册的 hook

| Hook | tap 方式 | 触发时机 | 落库动作 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `pageGotten` | `tap` | 拿到 page 时挂 `response` 监听 | 命中 `job/detail.json` 响应时保存岗位信息 + 招聘状态（HIRING） | `index.ts:98-116` |
| `userInfoResponse` | `tapPromise` | 拿到当前用户信息响应 | upsert `UserInfo`，并缓存到 `this.userInfo` | `index.ts:117-136` |
| `mainFlowWillLaunch` | `tapPromise` | 主流程启动前 | 读历史记录，向屏蔽集合 `blockJobNotSuit` / `blockBossNotNewChat` 灌入 id（见 [10.9](#sec-10-9)） | `index.ts:137-214` |
| `jobDetailIsGetFromRecommendList` | `tapPromise`（第 1 个） | 从推荐列表拿到岗位详情 | `saveJobInfoFromRecommendPage` | `index.ts:216-219` |
| `jobDetailIsGetFromRecommendList` | `tapPromise`（第 2 个） | 同上 | `saveJobHireStatusRecord`（HIRING） | `index.ts:221-228` |
| `newChatStartup` | `tapPromise` | 新开聊发生 | `saveChatStartupRecord` | `index.ts:230-237` |
| `jobMarkedAsNotSuit` | `tapPromise` | 岗位被标记为不合适 | `saveMarkAsNotSuitRecord` | `index.ts:239-249` |

注意 `jobDetailIsGetFromRecommendList` 被 **tap 了两次**（分别写"岗位快照"与"招聘状态记录"），二者独立注册、独立 `await ds` `packages/sqlite-plugin/src/index.ts:216-228`。`pageGotten` 与 `jobDetailIsGetFromRecommendList` 都会调用 `saveJobInfoFromRecommendPage`，前者来自网络响应拦截（`https://www.zhipin.com/wapi/zpgeek/job/detail.json` 且 `data.code === 0`），后者来自核心的解析结果 `packages/sqlite-plugin/src/index.ts:103-113,216-219`。

`newChatStartup` 与 `jobMarkedAsNotSuit` 的回调都带一个可选参数对象，默认值 `chatStartupFrom = ChatStartupFrom.AutoFromRecommendList`、`markFrom = ChatStartupFrom.AutoFromRecommendList`，据此区分"自动/手动"来源，并把 `this.runRecordId` 作为 `autoStartupChatRecordId` 一并落库 `packages/sqlite-plugin/src/index.ts:230-249`。

**Sources:** `packages/sqlite-plugin/src/index.ts:97-250`

#### hook → handler → 落库 数据流

```mermaid
sequenceDiagram
    participant Core as "自动开聊核心 index.mjs"
    participant Hooks as "tapable Hooks"
    participant Plugin as "SqlitePlugin.apply()<br/>index.ts"
    participant Handlers as "handlers.ts"
    participant DB as "better-sqlite3<br/>public.db"

    Core->>Hooks: "jobDetailIsGetFromRecommendList(jobInfo)"
    Hooks->>Plugin: "tapPromise 回调"
    Plugin->>Handlers: "saveJobInfoFromRecommendPage(ds, jobInfo)"
    Handlers->>DB: "读上一条 *ChangeLog（findOne，按 updateTime DESC）"
    Handlers->>DB: "若有变更则 insert *ChangeLog"
    Handlers->>DB: "upsert BossInfo / CompanyInfo / JobInfo"
    Handlers->>DB: "upsert BossActiveStatusRecord"
    Plugin->>Handlers: "saveJobHireStatusRecord(ds, {HIRING})"
    Handlers->>DB: "upsert JobHireStatusRecord"
    Core->>Hooks: "newChatStartup(jobInfo)"
    Hooks->>Plugin: "tapPromise 回调"
    Plugin->>Handlers: "saveChatStartupRecord(ds, jobInfo, userInfo, ...)"
    Handlers->>DB: "insert ChatStartupLog"
```

**Sources:** `packages/sqlite-plugin/src/index.ts:216-237`, `packages/sqlite-plugin/src/handlers.ts:103-269`

> **注 —— `userInfo` 缺失的隐患**：`newChatStartup` 与 `jobMarkedAsNotSuit` 都把 `this.userInfo` 作为第三参传给 handler，handler 内以 `{ encryptUserId }` 解构 `packages/sqlite-plugin/src/handlers.ts:248,274`。若 `userInfoResponse` hook 尚未触发（`this.userInfo` 仍为 `null`），解构 `null` 会抛 `TypeError`。正常时序下用户信息先于开聊到达，但此处对时序有隐式依赖，非防御式。`packages/sqlite-plugin/src/index.ts:95,232,241`

---

<a id="sec-10-3"></a>

### 10.3 实体与表结构（ER 图）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/sqlite-plugin/src/entity/UserInfo.ts](packages/sqlite-plugin/src/entity/UserInfo.ts)
- [packages/sqlite-plugin/src/entity/CompanyInfo.ts](packages/sqlite-plugin/src/entity/CompanyInfo.ts)
- [packages/sqlite-plugin/src/entity/BossInfo.ts](packages/sqlite-plugin/src/entity/BossInfo.ts)
- [packages/sqlite-plugin/src/entity/JobInfo.ts](packages/sqlite-plugin/src/entity/JobInfo.ts)
- [packages/sqlite-plugin/src/entity/ChatStartupLog.ts](packages/sqlite-plugin/src/entity/ChatStartupLog.ts)
- [packages/sqlite-plugin/src/entity/MarkAsNotSuitLog.ts](packages/sqlite-plugin/src/entity/MarkAsNotSuitLog.ts)
- [packages/sqlite-plugin/src/entity/BossActiveStatusRecord.ts](packages/sqlite-plugin/src/entity/BossActiveStatusRecord.ts)
- [packages/sqlite-plugin/src/entity/JobHireStatusRecord.ts](packages/sqlite-plugin/src/entity/JobHireStatusRecord.ts)
- [packages/sqlite-plugin/src/entity/AutoStartChatRunRecord.ts](packages/sqlite-plugin/src/entity/AutoStartChatRunRecord.ts)
- [packages/sqlite-plugin/src/entity/ChatMessageRecord.ts](packages/sqlite-plugin/src/entity/ChatMessageRecord.ts)
- [packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts](packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts)

</details>

#### 目的与范围

枚举全部 14 张基础表（表实体）的字段，并用 ER 图刻画它们之间的**逻辑**关系。TypeORM 默认命名策略把 PascalCase 类名转为 snake_case 表名（如 `BossInfo` → `boss_info`），与迁移 SQL 中的表名一致 `packages/sqlite-plugin/src/migrations/1000000000000-Init.ts:4-15`。

> **注 —— 全部为"逻辑外键"，无数据库级约束**：所有实体都用普通 `varchar` 列（`encryptBossId` / `encryptCompanyId` / `encryptJobId` / `encryptCurrentUserId`）互相引用，**没有任何 `@ManyToOne`/`@JoinColumn` 关系装饰器，也没有 `FOREIGN KEY` 约束**。表间关系只在查询期由 `V*` 视图用 `LEFT JOIN` 显式拼接（[10.5](#sec-10-5)）。下图中的连线表示"逻辑关联"，不代表数据库强制的引用完整性。`packages/sqlite-plugin/src/entity/BossInfo.ts:9-12`, `packages/sqlite-plugin/src/entity/JobInfo.ts:51-55`

#### 实体关系图

```mermaid
erDiagram
    UserInfo {
        varchar encryptUserId PK
        varchar name
    }
    CompanyInfo {
        varchar encryptCompanyId PK
        int scaleLow
        int scaleHigh
    }
    BossInfo {
        varchar encryptBossId PK
        varchar encryptCompanyId FK
    }
    JobInfo {
        varchar encryptJobId PK
        varchar encryptBossId FK
        varchar encryptCompanyId FK
    }
    ChatStartupLog {
        int id PK
        varchar encryptJobId FK
        varchar encryptCurrentUserId FK
        int autoStartupChatRecordId FK
    }
    MarkAsNotSuitLog {
        int id PK
        varchar encryptJobId FK
        varchar encryptCurrentUserId FK
        int autoStartupChatRecordId FK
    }
    BossActiveStatusRecord {
        int id PK
        varchar encryptBossId FK
    }
    JobHireStatusRecord {
        varchar encryptJobId PK
        int hireStatus
    }
    AutoStartChatRunRecord {
        int id PK
        datetime date
    }
    BossInfoChangeLog {
        int id PK
        varchar encryptBossId FK
    }
    CompanyInfoChangeLog {
        int id PK
        varchar encryptCompanyId FK
    }
    JobInfoChangeLog {
        int id PK
        varchar encryptJobId FK
    }
    ChatMessageRecord {
        int mid PK
        varchar encryptFromUserId
        varchar encryptToUserId
    }
    LlmModelUsageRecord {
        int id PK
        varchar model
    }

    CompanyInfo ||--o{ BossInfo : "encryptCompanyId"
    CompanyInfo ||--o{ JobInfo : "encryptCompanyId"
    BossInfo ||--o{ JobInfo : "encryptBossId"
    JobInfo ||--o{ ChatStartupLog : "encryptJobId"
    JobInfo ||--o{ MarkAsNotSuitLog : "encryptJobId"
    JobInfo ||--o| JobHireStatusRecord : "encryptJobId"
    UserInfo ||--o{ ChatStartupLog : "encryptCurrentUserId"
    UserInfo ||--o{ MarkAsNotSuitLog : "encryptCurrentUserId"
    BossInfo ||--o{ BossActiveStatusRecord : "encryptBossId"
    BossInfo ||--o{ BossInfoChangeLog : "encryptBossId"
    CompanyInfo ||--o{ CompanyInfoChangeLog : "encryptCompanyId"
    JobInfo ||--o{ JobInfoChangeLog : "encryptJobId"
    AutoStartChatRunRecord ||--o{ ChatStartupLog : "autoStartupChatRecordId"
    AutoStartChatRunRecord ||--o{ MarkAsNotSuitLog : "autoStartupChatRecordId"
```

`ChatMessageRecord` 与 `LlmModelUsageRecord` 在图中独立存在：前者以 `encryptFromUserId` / `encryptToUserId` 逻辑关联到用户 id 但未在任何视图里被 JOIN，后者是纯运行日志，二者都与"岗位/Boss/公司"主图无连线 `packages/sqlite-plugin/src/entity/ChatMessageRecord.ts:1-49`, `packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts:1-64`。

**Sources:** `packages/sqlite-plugin/src/entity/BossInfo.ts:1-22`, `packages/sqlite-plugin/src/entity/JobInfo.ts:1-56`, `packages/sqlite-plugin/src/entity/ChatStartupLog.ts:1-38`, `packages/sqlite-plugin/src/entity/MarkAsNotSuitLog.ts:1-49`

#### 核心"快照"实体字段

`BossInfo`（表 `boss_info`）—— Boss 的最新快照，主键为 `encryptBossId`（`@PrimaryColumn`，非自增）`packages/sqlite-plugin/src/entity/BossInfo.ts:1-22`：

| 列 | 类型 | 可空 | 含义 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `encryptBossId` | varchar | 否（PK） | Boss 加密 id | `BossInfo.ts:6-7` |
| `encryptCompanyId` | varchar | 是 | 所属公司加密 id | `BossInfo.ts:9-12` |
| `name` | varchar | 否 | Boss 姓名 | `BossInfo.ts:14-15` |
| `date` | datetime | 否 | 快照更新时间 | `BossInfo.ts:17-18` |
| `title` | varchar | 否 | Boss 头衔 | `BossInfo.ts:20-21` |

`CompanyInfo`（表 `company_info`）—— 公司快照，主键 `encryptCompanyId`；`scaleLow`/`scaleHigh` 由 `parseCompanyScale` 从 `scaleName` 解析而来（[10.8](#sec-10-8)）`packages/sqlite-plugin/src/entity/CompanyInfo.ts:1-34`：

| 列 | 类型 | 可空 | 含义 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `encryptCompanyId` | varchar | 否（PK） | 公司加密 id | `CompanyInfo.ts:6-7` |
| `name` | varchar | 否 | 公司名 | `CompanyInfo.ts:9-10` |
| `brandName` | varchar | 否 | 品牌名 | `CompanyInfo.ts:12-13` |
| `scaleLow` / `scaleHigh` | int | 是 | 规模人数区间下/上限 | `CompanyInfo.ts:15-23` |
| `stageName` | varchar | 是 | 融资阶段 | `CompanyInfo.ts:25-28` |
| `industryName` | varchar | 是 | 行业 | `CompanyInfo.ts:30-33` |

`JobInfo`（表 `job_info`）—— 岗位快照，主键 `encryptJobId`；`salaryLow`/`salaryHigh`/`salaryMonth` 由 `parseSalary` 解析（[10.8](#sec-10-8)）`packages/sqlite-plugin/src/entity/JobInfo.ts:1-56`：

| 列 | 类型 | 可空 | 含义 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `encryptJobId` | varchar | 否（PK） | 岗位加密 id | `JobInfo.ts:6-7` |
| `jobName` / `positionName` | varchar | 否 | 岗位名 / 职位类别名 | `JobInfo.ts:9-13` |
| `salaryLow` / `salaryHigh` / `salaryMonth` | int | 是 | 薪资下限/上限（k）、几薪 | `JobInfo.ts:15-28` |
| `experienceName` | varchar | 否 | 经验要求 | `JobInfo.ts:30-31` |
| `publishDate` | datetime | 是 | 发布日期 | `JobInfo.ts:33-36` |
| `degreeName` | varchar | 是 | 学历要求 | `JobInfo.ts:38-41` |
| `address` | varchar | 是 | 工作地址 | `JobInfo.ts:43-46` |
| `description` | varchar | 否 | 岗位描述（JD） | `JobInfo.ts:48-49` |
| `encryptBossId` / `encryptCompanyId` | varchar | 否 | 关联 Boss / 公司 | `JobInfo.ts:51-55` |

`UserInfo`（表 `user_info`）仅两列 `encryptUserId`(PK)、`name` `packages/sqlite-plugin/src/entity/UserInfo.ts:1-11`。

**Sources:** `packages/sqlite-plugin/src/entity/BossInfo.ts:1-22`, `packages/sqlite-plugin/src/entity/CompanyInfo.ts:1-34`, `packages/sqlite-plugin/src/entity/JobInfo.ts:1-56`, `packages/sqlite-plugin/src/entity/UserInfo.ts:1-11`

#### 日志 / 记录类实体字段

`ChatStartupLog`（表 `chat_startup_log`）—— 每次开聊一行，自增 `id` `packages/sqlite-plugin/src/entity/ChatStartupLog.ts:10-38`：

| 列 | 类型 | 可空 | 含义 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | int | 否（PK，自增） | 主键 | `ChatStartupLog.ts:12-13` |
| `encryptJobId` | varchar | 否 | 岗位 id | `ChatStartupLog.ts:15-16` |
| `encryptCurrentUserId` | varchar | 否 | 当前登录用户 id | `ChatStartupLog.ts:18-19` |
| `date` | datetime | 否 | 开聊时间 | `ChatStartupLog.ts:21-22` |
| `chatStartupFrom` | `ChatStartupFrom` | 是 | 开聊来源（自动/手动） | `ChatStartupLog.ts:24-27` |
| `autoStartupChatRecordId` | int | 是 | 关联 run 记录 id | `ChatStartupLog.ts:29-32` |
| `jobSource` | `JobSource` | 是 | 岗位来源（迁移新增） | `ChatStartupLog.ts:34-37` |

`MarkAsNotSuitLog`（表 `mark_as_not_suit_log`）—— 标记不合适日志，字段与 `ChatStartupLog` 类似，另有 `markReason`(`MarkAsNotSuitReason`)、`markOp`(`MarkAsNotSuitOp`)、`extInfo`(JSON 字符串) `packages/sqlite-plugin/src/entity/MarkAsNotSuitLog.ts:6-49`。

`BossActiveStatusRecord`（表 `boss_active_status_record`）—— Boss 活跃状态时序记录：`id`(PK,自增)、`encryptBossId`、`lastActiveStatus`(可空)、`updateTime` `packages/sqlite-plugin/src/entity/BossActiveStatusRecord.ts:4-19`。

`JobHireStatusRecord`（表 `job_hire_status_record`）—— 岗位招聘状态，主键 `encryptJobId`(非自增)、`hireStatus`(`JobHireStatus`)、`lastSeenDate` `packages/sqlite-plugin/src/entity/JobHireStatusRecord.ts:5-15`。

`AutoStartChatRunRecord`（表 `auto_start_chat_run_record`）—— 极简，仅 `id`(PK,自增) 与 `date` `packages/sqlite-plugin/src/entity/AutoStartChatRunRecord.ts:4-11`。

`ChatMessageRecord`（表 `chat_message_record`）—— 聊天消息归档，主键 `mid`(自增)，含 `encryptFromUserId`/`encryptToUserId`/`time`/`type`(`'text'|'image'|'resume'`)/`style`(`'sent'|'received'`)/`text`/`imageUrl`/`imageWidth`/`imageHeight` `packages/sqlite-plugin/src/entity/ChatMessageRecord.ts:5-49`。由已读不回提醒等 UI 流程写入（详见 [#sec-5](#sec-5)）。

`LlmModelUsageRecord`（表 `llm_model_usage_record`）—— 大模型（LLM）请求用量记录，`id`(PK,自增)，带联合索引 `@Index(["providerCompleteApiUrl", "model", "providerApiSecret"])`，记录 token 用量（`completionTokens`/`promptTokens`/`promptCacheHitTokens`/`promptCacheMissTokens`/`totalTokens`）、请求起止时间、`hasError`/`errorMessage`、`requestScene` `packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts:4-64`。

> **注 —— `requestScene` 的取值语义在 UI 包里**：`requestScene` 是可空整数列 `packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts:60-63`，实体本身不带枚举约束；其语义由调用方（UI 包）的 `RequestSceneEnum` 给出——`testing=1`（连通性测试）、`readNoReplyAutoReminder=2`（已读不回自动提醒）、`geekAutoStartChatWithBoss=3`（自动开聊）`packages/ui/src/main/features/llm-request-log.ts:3-7`，用于标记本次 LLM 调用来自哪条业务流程。故该枚举**不在**共享 `enums.ts`（[10.6](#sec-10-6)）中。

**Sources:** `packages/sqlite-plugin/src/entity/ChatStartupLog.ts:1-38`, `packages/sqlite-plugin/src/entity/MarkAsNotSuitLog.ts:1-49`, `packages/sqlite-plugin/src/entity/BossActiveStatusRecord.ts:1-19`, `packages/sqlite-plugin/src/entity/JobHireStatusRecord.ts:1-15`, `packages/sqlite-plugin/src/entity/AutoStartChatRunRecord.ts:1-11`, `packages/sqlite-plugin/src/entity/ChatMessageRecord.ts:1-49`, `packages/sqlite-plugin/src/entity/LlmModelUsageRecord.ts:1-64`

---

<a id="sec-10-4"></a>

### 10.4 变更日志（ChangeLog）机制

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/sqlite-plugin/src/handlers.ts](packages/sqlite-plugin/src/handlers.ts)
- [packages/sqlite-plugin/src/entity/BossInfoChangeLog.ts](packages/sqlite-plugin/src/entity/BossInfoChangeLog.ts)
- [packages/sqlite-plugin/src/entity/CompanyInfoChangeLog.ts](packages/sqlite-plugin/src/entity/CompanyInfoChangeLog.ts)
- [packages/sqlite-plugin/src/entity/JobInfoChangeLog.ts](packages/sqlite-plugin/src/entity/JobInfoChangeLog.ts)

</details>

#### 目的与范围

Boss / Company / Job 三类实体采用"**快照表 + 变更日志表**"双写模式：快照表（`boss_info`/`company_info`/`job_info`）保存"最新一版"，而 `*_change_log` 表保存"历次快照的完整 JSON 历史"，仅在检测到关键字段变化时才追加一行。

#### 变更日志表结构

三张变更日志实体结构完全一致：`id`(PK,自增)、外键 id（`encryptBossId`/`encryptCompanyId`/`encryptJobId`）、`updateTime`、`dataAsJson`（把整个原始对象 `JSON.stringify` 后存入的字符串）`packages/sqlite-plugin/src/entity/BossInfoChangeLog.ts:5-17`, `packages/sqlite-plugin/src/entity/CompanyInfoChangeLog.ts:5-17`, `packages/sqlite-plugin/src/entity/JobInfoChangeLog.ts:5-17`。

#### 双写与去重逻辑

对每类实体，`saveJobInfoFromRecommendPage` 的处理套路一致（以 Boss 为例）`packages/sqlite-plugin/src/handlers.ts:108-135`：

1. 从对应 `*_change_log` 仓库按 `updateTime DESC` 取**最近一条**，`JSON.parse(...).dataAsJson` 得到"上一版对象"；取不到（或解析失败）时置为 `null`（`try/catch` 包裹）`handlers.ts:110-119`。
2. 用专用比较函数判断"上一版"与"当前版"是否**关键字段相等**：`getBossInfoIfIsEqual` / `getCompanyInfoIfIsEqual` / `getJobInfoIfIsEqual` `handlers.ts:16-101`。
3. **不相等**才 `new *ChangeLog()` 并写入一行完整 JSON 快照 `handlers.ts:121-127`。
4. 无论是否变更，都会 `upsert` 一次快照表主记录 `handlers.ts:128-135`。

比较函数只比对"值得追踪"的字段子集，而非整对象：

| 比较函数 | 比对字段 | 引用 |
| :--- | :--- | :--- |
| `getBossInfoIfIsEqual` | `__ggr_encryptBrandId`, `brandName`, `title`, `name` | `handlers.ts:24-28` |
| `getCompanyInfoIfIsEqual` | `brandName`, `stage`, `scale`, `industry`, `introduce` + `labels`（排序后拼接比较） | `handlers.ts:42-50` |
| `getJobInfoIfIsEqual` | `encryptUserId`, `invalidStatus`, `jobName`, `positionName`, `locationName`, `experienceName`, `degreeName`, `salaryDesc`, `payTypeDesc`, `address`, `jobStatusDesc` + `postDescription`（归一化空白后比较）+ `showSkills`（排序拼接） | `handlers.ts:73-99` |

三个函数都遵循同一空值约定：`savedOne === currentOne` 直接返回 `true`；一方为 `null` 另一方非 `null` 返回 `false`（这保证首次保存——上一版为 `null`——必然写一条初始变更日志）`packages/sqlite-plugin/src/handlers.ts:16-23,32-41,63-72`。

`postDescription` 的比较先经 `cleanMultiLineTextForCompare` 归一化：去连续空行、折叠连续空白、去每行首尾空白，避免因排版空白差异误判为"变更" `packages/sqlite-plugin/src/handlers.ts:54-62,88-93`。

> **注 —— 比较字段与快照表字段并不一一对应**：比较函数读的是**原始抓取对象**（如 `brandComInfo.stage`/`scale`/`industry`/`introduce`/`labels`、`jobInfo.locationName`/`salaryDesc` 等），而快照表 `CompanyInfo`/`JobInfo` 存的是**加工后**字段（如 `stageName`、`scaleLow/High`、`salaryLow/High/Month`）。因此"变更判定"基于原始 JSON，"快照"基于解析结果，两者字段名不一致是正常的——变更日志表 `dataAsJson` 才是原始数据的忠实副本。`packages/sqlite-plugin/src/handlers.ts:42-50,159-170`

> **注 —— 三类变更日志只有 Job 的历史被读回展示**：`*_change_log` 表虽都在写入，但只有 `job_info_change_log` 的完整历史有对外读取方——UI 的 DB worker 以 `getJobHistoryByEncryptId` 按 `encryptJobId` 取出该岗位全部变更日志 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts:155-165`，经 IPC `get-job-history-by-encrypt-id` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:413-414` 供「岗位库」页的「查看岗位历史」弹窗使用 `packages/ui/src/renderer/src/page/MainLayout/JobLibrary.vue:208-273`。而 `boss_info_change_log` / `company_info_change_log` **没有任何历史读取方**：二者仅在写入侧被 `findOne`（取最近一条做变更比较）读取 `packages/sqlite-plugin/src/handlers.ts:110-119,140`，从不对外展示——这是本机制「写多读少」的具体落点。

**Sources:** `packages/sqlite-plugin/src/handlers.ts:16-101,103-214`

---

<a id="sec-10-5"></a>

### 10.5 视图实体（V\*）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/sqlite-plugin/src/entity/VBossLibrary.ts](packages/sqlite-plugin/src/entity/VBossLibrary.ts)
- [packages/sqlite-plugin/src/entity/VJobLibrary.ts](packages/sqlite-plugin/src/entity/VJobLibrary.ts)
- [packages/sqlite-plugin/src/entity/VCompanyLibrary.ts](packages/sqlite-plugin/src/entity/VCompanyLibrary.ts)
- [packages/sqlite-plugin/src/entity/VChatStartupLog.ts](packages/sqlite-plugin/src/entity/VChatStartupLog.ts)
- [packages/sqlite-plugin/src/entity/VMarkAsNotSuitLog.ts](packages/sqlite-plugin/src/entity/VMarkAsNotSuitLog.ts)

</details>

#### 目的与范围

5 个 `V*` 是 TypeORM `@ViewEntity`——只读的 SQL 视图（View）实体。它们把分散在多张基础表里的字段用 `LEFT JOIN` 拼成"可直接展示的宽表"，供 UI 的"库/记录"页面查询（详见 [#sec-11](#sec-11)）。视图的 SQL 写死在实体的 `expression` 字符串里，由迁移物化为真正的 `CREATE VIEW`（[10.7](#sec-10-7)）。

#### 视图与来源表映射

| 视图实体 | 视图名（TypeORM 默认命名） | JOIN 的基础表 | 用途 | 引用 |
| :--- | :--- | :--- | :--- | :--- |
| `VBossLibrary` | `v_boss_library` | `boss_info` ⟕ `company_info` | Boss 库（附公司名） | `VBossLibrary.ts:3-14` |
| `VCompanyLibrary` | `v_company_library` | `company_info`（`SELECT *`） | 公司库 | `VCompanyLibrary.ts:3-9` |
| `VJobLibrary` | `v_job_library` | `job_info` ⟕ `boss_info` ⟕ `company_info` | 岗位库（附 Boss/公司名） | `VJobLibrary.ts:3-14` |
| `VChatStartupLog` | `v_chat_startup_log` | `chat_startup_log` ⟕ `job_info` ⟕ `user_info` ⟕ `boss_info` ⟕ `company_info` | 开聊记录宽表 | `VChatStartupLog.ts:3-18` |
| `VMarkAsNotSuitLog` | `v_mark_as_not_suit_log` | `mark_as_not_suit_log` ⟕ `job_info` ⟕ `user_info` ⟕ `boss_info` ⟕ `company_info` | 标记不合适记录宽表 | `VMarkAsNotSuitLog.ts:3-22` |

```mermaid
graph LR
    subgraph "基础表"
        job_info["job_info"]
        boss_info["boss_info"]
        company_info["company_info"]
        user_info["user_info"]
        chat_startup_log["chat_startup_log"]
        mark_as_not_suit_log["mark_as_not_suit_log"]
    end
    subgraph "视图 V*"
        VJobLibrary["v_job_library"]
        VBossLibrary["v_boss_library"]
        VCompanyLibrary["v_company_library"]
        VChatStartupLog["v_chat_startup_log"]
        VMarkAsNotSuitLog["v_mark_as_not_suit_log"]
    end
    job_info --> VJobLibrary
    boss_info --> VJobLibrary
    company_info --> VJobLibrary
    boss_info --> VBossLibrary
    company_info --> VBossLibrary
    company_info --> VCompanyLibrary
    chat_startup_log --> VChatStartupLog
    job_info --> VChatStartupLog
    user_info --> VChatStartupLog
    boss_info --> VChatStartupLog
    company_info --> VChatStartupLog
    mark_as_not_suit_log --> VMarkAsNotSuitLog
    job_info --> VMarkAsNotSuitLog
    user_info --> VMarkAsNotSuitLog
    boss_info --> VMarkAsNotSuitLog
    company_info --> VMarkAsNotSuitLog
```

`VChatStartupLog` / `VJobLibrary` / `VMarkAsNotSuitLog` 均以 `job_info.*` 打头再拼接派生列（如 `bossName`、`companyName`、`userName`、`date`）`packages/sqlite-plugin/src/entity/VChatStartupLog.ts:4-17`, `packages/sqlite-plugin/src/entity/VJobLibrary.ts:4-13`。`VMarkAsNotSuitLog` 额外带出 `markFrom` / `markReason` / `extInfo` 三个标记相关列 `packages/sqlite-plugin/src/entity/VMarkAsNotSuitLog.ts:9-11`。

> **注 —— 视图列的 TS 类型多处不准**：`@ViewColumn` 上的 TS 类型标注仅供编译期参考，与底层 SQLite 实际存储无关，且明显有误——例如 `VBossLibrary.encryptBossId` 标为 `number`、`VBossLibrary.companyName` 标为 `number | null`，而其实际来源 `boss_info`/`company_info` 是 `varchar` `packages/sqlite-plugin/src/entity/VBossLibrary.ts:16-29`。`VChatStartupLog.experienceName` 标为 `number | null` 同理 `packages/sqlite-plugin/src/entity/VChatStartupLog.ts:38-39`。查询代码不应依赖这些类型。

**Sources:** `packages/sqlite-plugin/src/entity/VBossLibrary.ts:1-30`, `packages/sqlite-plugin/src/entity/VJobLibrary.ts:1-57`, `packages/sqlite-plugin/src/entity/VCompanyLibrary.ts:1-31`, `packages/sqlite-plugin/src/entity/VChatStartupLog.ts:1-67`, `packages/sqlite-plugin/src/entity/VMarkAsNotSuitLog.ts:1-77`

---

<a id="sec-10-6"></a>

### 10.6 枚举定义（enums.ts）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/sqlite-plugin/src/enums.ts](packages/sqlite-plugin/src/enums.ts)
- [packages/sqlite-plugin/src/entity/ChatStartupLog.ts](packages/sqlite-plugin/src/entity/ChatStartupLog.ts)

</details>

#### 目的与范围

`enums.ts` 是一个被多包共享的枚举模块，落库的整数列（如 `markReason`、`jobSource`、`hireStatus`）语义由这些枚举定义。

#### 枚举取值

| 枚举 | 取值 | 引用 |
| :--- | :--- | :--- |
| `MarkAsNotSuitReason` | `UNKNOWN=0`, `BOSS_INACTIVE=1`, `USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON=2`, `JOB_NOT_SUIT=3`, `JOB_CITY_NOT_SUIT=4`, `JOB_WORK_EXP_NOT_SUIT=5`, `JOB_SALARY_NOT_SUIT=6`, `COMPANY_NAME_NOT_SUIT=7` | `enums.ts:1-10` |
| `MarkAsNotSuitOp` | `MARK_AS_NOT_SUIT_ON_BOSS=1`, `MARK_AS_NOT_SUIT_ON_LOCAL=2`, `NO_OP=3` | `enums.ts:12-16` |
| `JobSource` | `expect=1`, `recommend=2`, `search=3` | `enums.ts:33-37` |
| `JobHireStatus` | `HIRING=1`, `CLOSED=2`, `DELETED=3` | `enums.ts:44-48` |
| `ChatStartupFrom`（定义在 `ChatStartupLog.ts`） | `AutoFromRecommendList=null`, `ManuallyFromRecommendList=1` | `ChatStartupLog.ts:5-8` |

`MarkAsNotSuitReason` 与 `MarkAsNotSuitOp` 用于 `index.ts` 的 `mainFlowWillLaunch` 屏蔽逻辑（[10.9](#sec-10-9)）与 `mark_as_not_suit_log` 列 `packages/sqlite-plugin/src/index.ts:36,148-190`。`JobHireStatus.HIRING` 在保存招聘状态时写入 `packages/sqlite-plugin/src/index.ts:109,225`。

> **注 —— 以 `null` 作枚举成员**：`ChatStartupFrom.AutoFromRecommendList = null` 是一个取值为 `null` 的 TS 枚举成员，被当作"自动来源"的哨兵：自动开聊时该列落库为 `NULL`，手动时为 `1` `packages/sqlite-plugin/src/entity/ChatStartupLog.ts:5-8`。同一枚举还被复用为 `MarkAsNotSuitLog.markFrom` 的类型 `packages/sqlite-plugin/src/entity/MarkAsNotSuitLog.ts:23`。

> **注 —— 本包未使用的枚举**：`StrategyScopeOptionWhenMarkJobNotMatch`、`SalaryCalculateWay`、`JobDetailRegExpMatchLogic`、`CombineRecommendJobFilterType` 定义在 `enums.ts` 但**在 sqlite-plugin 内部无任何引用** `packages/sqlite-plugin/src/enums.ts:18-42`。它们由其它包（`geek-auto-start-chat-with-boss`、`ui`）消费——即本文件是"共享枚举字典"，并非全部服务于持久化，故非死代码。

**Sources:** `packages/sqlite-plugin/src/enums.ts:1-48`, `packages/sqlite-plugin/src/entity/ChatStartupLog.ts:5-8`

---

<a id="sec-10-7"></a>

### 10.7 数据库迁移演进

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/sqlite-plugin/src/migrations/1000000000000-Init.ts](packages/sqlite-plugin/src/migrations/1000000000000-Init.ts)
- [packages/sqlite-plugin/src/migrations/1729182577167-UpdateChatStartupLogTable.ts](packages/sqlite-plugin/src/migrations/1729182577167-UpdateChatStartupLogTable.ts)
- [packages/sqlite-plugin/src/migrations/1732032381304-UpdateBossInfoTable.ts](packages/sqlite-plugin/src/migrations/1732032381304-UpdateBossInfoTable.ts)
- [packages/sqlite-plugin/src/migrations/1746092370665-AddColumnForMarkAsNotSuitLog.ts](packages/sqlite-plugin/src/migrations/1746092370665-AddColumnForMarkAsNotSuitLog.ts)
- [packages/sqlite-plugin/src/migrations/1752380078526-AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog.ts](packages/sqlite-plugin/src/migrations/1752380078526-AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog.ts)
- [packages/sqlite-plugin/src/migrations/1766466476822-AddJobHireStatusTable.ts](packages/sqlite-plugin/src/migrations/1766466476822-AddJobHireStatusTable.ts)

</details>

#### 目的与范围

迁移是 schema 的唯一真相来源（`synchronize:false`）。`migrations` 数组在 `index.ts` 里按时间戳升序排列，`migrationsRun:true` 会在 `initialize()` 时依次执行未运行者 `packages/sqlite-plugin/src/index.ts:73-81`。

#### 迁移清单（按执行顺序）

| # | 迁移类（时间戳） | 作用 | 引用 |
| :--- | :--- | :--- | :--- |
| 1 | `Init1000000000000` | 逐条 `CREATE TABLE IF NOT EXISTS` 建 13 张基础表（不含视图、不含 `job_hire_status_record`） | `1000000000000-Init.ts:4-19` |
| 2 | `UpdateChatStartupLogTable1729182577167` | 首次创建 5 个 `V*` 视图；重命名 `boss_active_status_record.updateDate`→`updateTime`；`lastActiveStatus`、`job_info.address` 改可空 | `1729182577167-...ts:17-56` |
| 3 | `UpdateBossInfoTable1732032381304` | 将 `boss_info.encryptCompanyId` 改可空；重建视图 | `1732032381304-...ts:17-44` |
| 4 | `AddColumnForMarkAsNotSuitLog1746092370665` | 给 `mark_as_not_suit_log` 加 `markOp` 列；重建视图 | `1746092370665-...ts:17-43` |
| 5 | `AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog1752380078526` | 给 `mark_as_not_suit_log` 与 `chat_startup_log` 加 `jobSource` 列并回填为 `JobSource.expect`；重建视图 | `1752380078526-...ts:18-58` |
| 6 | `AddJobHireStatusTable1766466476822` | 创建 `job_hire_status_record` 表（不动视图） | `1766466476822-...ts:3-6` |

#### "先删后建视图"的固定套路

迁移 2–5 都遵循相同结构：先遍历 `ViewEntities` 数组 `DROP VIEW IF EXISTS`，再改表结构，最后从每个视图实体的 `viewMetadata.expression` 重新 `CREATE VIEW` `packages/sqlite-plugin/src/migrations/1729182577167-UpdateChatStartupLogTable.ts:18-56`。之所以每次改表都要重建视图，是因为 SQLite 视图会引用底层表结构，列变更后需要重新绑定。视图名与 SQL 都取自实体元数据（`viewMetadata.tableName` / `expression`），若 `expression` 是函数还会 `expression(dataSource).getQuery()` 求值 `packages/sqlite-plugin/src/migrations/1729182577167-UpdateChatStartupLogTable.ts:48-55`。

迁移 5 在加列后会 `UPDATE ... SET jobSource=?` 用 `JobSource.expect`（=1）回填历史行——即历史数据被假定来自"期望岗位"来源 `packages/sqlite-plugin/src/migrations/1752380078526-AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog.ts:34,47`。

> **注 —— 迁移 2 命名与实际动作不符**：`UpdateChatStartupLogTable1729182577167` 顾名思义应改 `chat_startup_log`，但其 `up()` **完全没有触碰** `chat_startup_log`——它真正做的是首次建 5 个视图、重命名 `boss_active_status_record` 的列、并把 `job_info.address` 与 `lastActiveStatus` 改可空 `packages/sqlite-plugin/src/migrations/1729182577167-UpdateChatStartupLogTable.ts:17-56`。类名易误导。

> **注 —— 视图不在 Init 中创建**：`Init1000000000000` 只建基础表，5 个视图直到迁移 2 才首次创建 `packages/sqlite-plugin/src/migrations/1000000000000-Init.ts:4-16`, `packages/sqlite-plugin/src/migrations/1729182577167-UpdateChatStartupLogTable.ts:48-56`。全新库因 `migrationsRun:true` 会连续跑完全部迁移，最终状态一致，但阅读单个迁移时需注意此顺序依赖。

> **注 —— `down()` 全为空**：所有 6 个迁移的 `down()` 都是空实现，即**不支持回滚** `packages/sqlite-plugin/src/migrations/1000000000000-Init.ts:22-23`, `packages/sqlite-plugin/src/migrations/1766466476822-AddJobHireStatusTable.ts:9-10`。

> **注 —— `TableColumn` 用了非常规类型 `"number"`**：迁移 4、5 新增列时 `type: "number"` `packages/sqlite-plugin/src/migrations/1746092370665-AddColumnForMarkAsNotSuitLog.ts:29`, `packages/sqlite-plugin/src/migrations/1752380078526-AddJobSourceColumnForChatStartupLogAndMarkAsNotSuitLog.ts:30,42`，而 `Init` 里的整数列写的是 `integer` `packages/sqlite-plugin/src/migrations/1000000000000-Init.ts:6`。SQLite 采用类型亲和性（type affinity），`"number"` 会退化为 NUMERIC 亲和，功能上无碍，但与其余列的 `integer` 命名不一致。

**Sources:** `packages/sqlite-plugin/src/index.ts:73-81`, `packages/sqlite-plugin/src/migrations/1000000000000-Init.ts:1-24`, `packages/sqlite-plugin/src/migrations/1729182577167-UpdateChatStartupLogTable.ts:1-61`

---

<a id="sec-10-8"></a>

### 10.8 逐行解读：packages/sqlite-plugin/src/handlers.ts

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/sqlite-plugin/src/handlers.ts](packages/sqlite-plugin/src/handlers.ts)
- [packages/sqlite-plugin/src/utils/parser.ts](packages/sqlite-plugin/src/utils/parser.ts)

</details>

#### 目的与范围

`handlers.ts` 是本包的持久化核心，导出所有落库/查询函数。本节逐段解读其最复杂的 `saveJobInfoFromRecommendPage`（一次抓取同时落 Boss / 公司 / 岗位 / 活跃状态四类数据），并串起解析工具与查询函数。

**第 103–107 行 —— 拆解原始对象、打私有标记**

```typescript
103  export async function saveJobInfoFromRecommendPage(ds: DataSource, _jobInfo) {
104    const { bossInfo, brandComInfo, jobInfo } = _jobInfo;
105
106    bossInfo['__ggr_encryptBrandId'] = brandComInfo.encryptBrandId
107    bossInfo['__ggr_encryptBossId'] = jobInfo.encryptUserId
```

入参 `_jobInfo` 是 BOSS直聘岗位详情的原始结构，含三块：`bossInfo`（Boss）、`brandComInfo`（公司/品牌）、`jobInfo`（岗位）。第 106–107 行往 `bossInfo` 上挂两个 `__ggr_` 前缀的私有字段——把"品牌 id"和"Boss id"塞进 Boss 对象，供后续变更比较（`getBossInfoIfIsEqual` 会比对 `__ggr_encryptBrandId`）与 JSON 快照使用。注意 Boss 的 id 实际取自 `jobInfo.encryptUserId`（发布该岗位的招聘者即 Boss）。

**第 110–127 行 —— Boss 变更日志的读-比-写**

```typescript
110    const bossInfoChangeLogRepository = ds.getRepository(BossInfoChangeLog)
111    let lastSavedBossInfo
112    try {
113      lastSavedBossInfo = JSON.parse((await bossInfoChangeLogRepository.findOne({
114        where: { encryptBossId: jobInfo.encryptUserId },
115        order: { updateTime: "DESC" },
116      })).dataAsJson);
117    } catch {
118      lastSavedBossInfo = null
119    }
120    const isBossInfoEqual = getBossInfoIfIsEqual(lastSavedBossInfo, bossInfo)
121    if (!isBossInfoEqual) {
122      const changeLog = new BossInfoChangeLog()
123      changeLog.dataAsJson = JSON.stringify(bossInfo)
124      changeLog.encryptBossId = jobInfo.encryptUserId
125      changeLog.updateTime = new Date()
126      await bossInfoChangeLogRepository.save(changeLog)
127    }
```

这是 [10.4](#sec-10-4) 所述双写机制的具体实现。`try/catch` 同时兜住"查无记录"（`findOne` 返回 `null`，读 `.dataAsJson` 抛错）和"JSON 解析失败"两种情况，统一落到 `lastSavedBossInfo = null`——于是首跑必判"不等"、必写首条日志。仅当关键字段变化时（第 121 行）才追加一条完整 JSON 快照。

**第 128–135 行 —— Boss 快照 upsert**

```typescript
128    const boss = new BossInfo();
129    boss.encryptBossId = jobInfo.encryptUserId;
130    boss.encryptCompanyId = brandComInfo.encryptBrandId;
131    boss.name = bossInfo.name;
132    boss.title = bossInfo.title;
133    boss.date = new Date();
134    const bossInfoRepository = ds.getRepository(BossInfo);
135    await bossInfoRepository.save(boss);
```

`BossInfo` 主键是 `encryptBossId`（非自增），因此 `save` 语义是"存在则更新、不存在则插入"（upsert）。无论变更与否都会刷新一次快照（含 `date`）。公司/岗位两块（第 138–214 行）是同一套路，不再逐行展开，仅指出解析点。

**第 159–170 / 193–213 行 —— 借解析工具落"加工后"字段**

```typescript
165    const companyScale = parseCompanyScale(brandComInfo.scaleName);
166    company.scaleLow = companyScale[0];
167    company.scaleHigh = companyScale[1];
...
194    const jobSalary = parseSalary(jobInfo.salaryDesc);
```

`parseCompanyScale` 用正则从 `"100-499人"` 这类文案抽出 `[low, high]`，命中 `(\d+)人以上` 时返回 `[n, null]`，无法解析返回 `[null, null]` `packages/sqlite-plugin/src/utils/parser.ts:1-25`。`parseSalary` 从 `"20-40k·15薪"` 抽出 `{ low, high, month }`（`k` 不区分大小写、`薪` 前的数字为月数）`packages/sqlite-plugin/src/utils/parser.ts:40-80`。这解释了为何快照表存 `scaleLow/High`、`salaryLow/High/Month` 而非原始文案（[10.4](#sec-10-4) 的字段错位注即源于此）。

**第 221–240 行 —— Boss 活跃状态：更新还是追加**

```typescript
229    const existNewestRecordByBossId =
230      await bossActiveStatusRecordRepository.findOne({
231        where: { encryptBossId: boss.encryptBossId },
232        order: { updateTime: "DESC" },
233      });
234    if (
235      existNewestRecordByBossId &&
236      existNewestRecordByBossId.lastActiveStatus === bossInfo.activeTimeDesc
237    ) {
238      bossActiveStatusRecord.id = existNewestRecordByBossId.id;
239    }
240    await bossActiveStatusRecordRepository.save(bossActiveStatusRecord);
```

活跃状态采用"状态不变则原地更新、状态变化则新增一行"的时序压缩：取该 Boss 最近一条记录，若 `lastActiveStatus` 与当前 `bossInfo.activeTimeDesc` 相同，就把新对象的 `id` 设为旧记录 id（`save` 变成 UPDATE，仅刷新 `updateTime`）；否则不设 `id`（`save` 变成 INSERT，追加新状态段）。

#### 其余导出函数速览

| 函数 | 作用 | 引用 |
| :--- | :--- | :--- |
| `saveChatStartupRecord` | 插入一行 `chat_startup_log` | `handlers.ts:245-269` |
| `saveMarkAsNotSuitRecord` | 插入一行 `mark_as_not_suit_log`，`extInfo` 先 `JSON.stringify` | `handlers.ts:271-298` |
| `saveChatMessageRecord` | 批量 upsert `ChatMessageRecord`（供 UI 消息归档） | `handlers.ts:300-314` |
| `saveGptCompletionRequestRecord` | 批量 upsert `LlmModelUsageRecord`（供 LLM 用量日志） | `handlers.ts:316-332` |
| `getNotSuitMarkRecordsInLastSomeDays` | 取近 N 天标记不合适记录 | `handlers.ts:334-344` |
| `getChatStartupRecordsInLastSomeDays` | 取近 N 天开聊记录 | `handlers.ts:346-356` |
| `getBossIdsByJobIds` | 由岗位 id 批量查所属 Boss（返回完整 `JobInfo`） | `handlers.ts:358-368` |
| `saveJobHireStatusRecord` / `getJobHireStatusRecord` | 招聘状态 upsert / 单查 | `handlers.ts:370-390` |

> **注 —— 三个函数不经 hooks，直接被 UI 引用**：`saveChatMessageRecord`、`saveGptCompletionRequestRecord`、`getJobHireStatusRecord` 未被 `index.ts` 的 `apply(hooks)` 使用，而是由 UI 主进程通过 `@geekgeekrun/sqlite-plugin/dist/handlers` 直接 `import`——`saveGptCompletionRequestRecord` 用于 LLM 请求日志（`packages/ui/src/main/features/llm-request-log.ts`），`saveChatMessageRecord`/`getJobHireStatusRecord` 用于已读不回提醒流程（`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`，详见 [#sec-5](#sec-5)）。故 `handlers.ts` 实为本包的跨包 API 面，非死代码。`packages/sqlite-plugin/src/handlers.ts:300-332,379-390`

> **注 —— `Raw` 里内插 ISO 日期**：`getNotSuitMarkRecordsInLastSomeDays` / `getChatStartupRecordsInLastSomeDays` 用 `Raw(alias => `DATE(${alias}) >= DATE('${...toISOString()}')`)` 拼原生 SQL `packages/sqlite-plugin/src/handlers.ts:337-341,349-353`。内插值来自 `new Date().toISOString()`（无外部输入），无注入面；但这是绕过参数化的原生 SQL 片段，改动时需留意。

#### 整体脉络

`handlers.ts` 把"一次页面抓取"沉淀为四份产物：**最新快照**（`boss_info`/`company_info`/`job_info`，upsert）、**变更历史**（`*_change_log`，按关键字段去重追加）、**活跃状态时序**（`boss_active_status_record`，同状态压缩）与**招聘状态**（`job_hire_status_record`）。快照供 UI 展示、变更日志供追溯、活跃/招聘状态供后续流程判定。解析工具 `parser.ts` 负责把中文文案（规模、薪资）转成可比较的数值列，是"变更判定基于原始 JSON、展示基于加工列"这一设计的关键一环。

**Sources:** `packages/sqlite-plugin/src/handlers.ts:103-390`, `packages/sqlite-plugin/src/utils/parser.ts:1-80`

---

<a id="sec-10-9"></a>

### 10.9 逐行解读：packages/sqlite-plugin/src/index.ts（mainFlowWillLaunch）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/sqlite-plugin/src/index.ts](packages/sqlite-plugin/src/index.ts)
- [packages/sqlite-plugin/src/handlers.ts](packages/sqlite-plugin/src/handlers.ts)

</details>

#### 目的与范围

`mainFlowWillLaunch` 是 SqlitePlugin 里唯一"读多写少"的 hook：在主流程启动前，它根据配置的"标记不合适"策略，把历史数据回灌到核心的**屏蔽集合**（`Set`）里，从而让本轮跳过已标记不合适的岗位、已聊过的 Boss。策略枚举来源见 [10.6](#sec-10-6)，策略配置来源见 [#sec-9](#sec-9)。

**第 137–151 行 —— 策略门控**

```typescript
137    hooks.mainFlowWillLaunch.tapPromise(
138      "SqlitePlugin",
139      async ({
140        jobNotMatchStrategy,
141        jobNotActiveStrategy,
142        expectCityNotMatchStrategy,
143        blockJobNotSuit,
144        blockBossNotActive,
145        blockBossNotNewChat
146      }) => {
147        if (
148          jobNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL ||
149          jobNotActiveStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL ||
150          expectCityNotMatchStrategy === MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
151        ) {
```

回调收到三种策略枚举与三个由核心传入的空 `Set`（`blockJobNotSuit`/`blockBossNotActive`/`blockBossNotNewChat`）。只要**任一**策略为 `MARK_AS_NOT_SUIT_ON_LOCAL`（本地标记）就进入主体——即"有本地标记需求"才回灌历史。

**第 152–197 行 —— 按标记原因回灌岗位屏蔽集**

```typescript
152          const ds = await this.initPromise;
153          const last7DayMarkRecords = (await getNotSuitMarkRecordsInLastSomeDays(ds, 7)) ?? [];
```

取近 7 天的标记记录，按不同子策略把符合特定 `markReason` 的 `encryptJobId` 灌入 `blockJobNotSuit`：`jobNotMatchStrategy` 对应 `JOB_NOT_SUIT` 与 `USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON` `packages/sqlite-plugin/src/index.ts:155-171`；`jobNotActiveStrategy` 对应 `BOSS_INACTIVE` `packages/sqlite-plugin/src/index.ts:172-184`；`expectCityNotMatchStrategy` 对应 `JOB_CITY_NOT_SUIT` `packages/sqlite-plugin/src/index.ts:185-197`。注意各子块的进入条件是 `=== LOCAL || === ON_BOSS`，比主门控（仅 `LOCAL`）更宽——只要总门控放行，`ON_BOSS` 策略的原因也会被回灌。

**第 198–211 行 —— 分批查已聊 Boss，回灌"不重复开聊"集**

```typescript
198          const last30DayChatStartupRecords = (await getChatStartupRecordsInLastSomeDays(ds, 30)) ?? [];
199          const chattedJobIds = last30DayChatStartupRecords.map(it => it.encryptJobId)
200          if (chattedJobIds.length === 0) {
201            return
202          }
203          const chattedJobIdChunks = chunk(chattedJobIds, 200)
204          const chattedBossIds = [];
205          for (const chattedJobIdChunk of chattedJobIdChunks) {
206            const chattedBossIdChunk = ((await getBossIdsByJobIds(ds, chattedJobIdChunk)) ?? []).map(it => it.encryptBossId)
207            chattedBossIds.push(...chattedBossIdChunk)
208          }
209          for (const id of chattedBossIds) {
210            blockBossNotNewChat.add(id)
211          }
```

取近 30 天开聊记录的岗位 id，用 `lodash/chunk` 每 200 个一批查其所属 Boss（避免一次性 `IN (...)` 过大），再把这些 Boss id 灌入 `blockBossNotNewChat`——本轮即不再对最近聊过的 Boss 重复开聊。若近 30 天无开聊记录则提前 `return`。

> **注 —— `blockBossNotActive` 是死参数**：第 144 行解构了 `blockBossNotActive`，但整个回调体**从未使用**它 `packages/sqlite-plugin/src/index.ts:144`。真正被填充的只有 `blockJobNotSuit` 与 `blockBossNotNewChat`。此外，`jobNotActiveStrategy`（Boss 不活跃）分支把命中 `BOSS_INACTIVE` 的记录加入的是 `blockJobNotSuit`（按岗位屏蔽）而非某个"按 Boss 屏蔽"集合 `packages/sqlite-plugin/src/index.ts:176-183`——命名上略易混淆。

#### 整体脉络

`mainFlowWillLaunch` 把持久层变成了"跨轮次记忆"：上一轮标记的不合适岗位（近 7 天）与聊过的 Boss（近 30 天）在下一轮启动前被读回，写入核心的内存 `Set`，实现去重与避让。它与 [10.8](#sec-10-8) 的写入侧构成闭环——写入侧记录"做过什么"，本 hook 读出"下次别再做什么"。策略语义详见 [#sec-9](#sec-9)，屏蔽集合的消费方详见 [#sec-4](#sec-4)。

**Sources:** `packages/sqlite-plugin/src/index.ts:137-214`, `packages/sqlite-plugin/src/handlers.ts:334-368`

---

<a id="sec-11"></a>

## 11 进程管理与 IPC（Process Management & IPC）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/pm/daemon.js](packages/pm/daemon.js)
- [packages/pm/package.json](packages/pm/package.json)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts)
- [packages/ui/src/main/flow/LAUNCH_DAEMON.ts](packages/ui/src/main/flow/LAUNCH_DAEMON.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts)
- [packages/ui/src/main/features/run-common.ts](packages/ui/src/main/features/run-common.ts)
- [packages/ui/src/main/utils/worker.ts](packages/ui/src/main/utils/worker.ts)
- [packages/ui/src/main/utils/initPublicIpc.ts](packages/ui/src/main/utils/initPublicIpc.ts)
- [packages/ui/src/main/utils/attachListenerForKillSelfOnParentExited.ts](packages/ui/src/main/utils/attachListenerForKillSelfOnParentExited.ts)
- [packages/ui/src/main/utils/screenshot.ts](packages/ui/src/main/utils/screenshot.ts)
- [packages/ui/src/main/index.ts](packages/ui/src/main/index.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts)
- [packages/ui/src/main/window/mainWindow.ts](packages/ui/src/main/window/mainWindow.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/index.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/index.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts)
- [packages/ui/src/preload/index.ts](packages/ui/src/preload/index.ts)
- [packages/ui/src/preload/index.d.ts](packages/ui/src/preload/index.d.ts)

</details>

[2 架构](#sec-2) 的 2.3/2.4 已给出**三进程模型（UI / 守护 / worker）**与守护进程 IPC 协议的**消息表总览**；本节不再重复该表（消息类型与字段请回看 [2.4](#sec-2-4)），而是深入四条主线的实现细节：**守护进程（daemon）** 如何管理 worker 的整个生命周期与自动重启、`stoppedWorkers` 如何防护停止/重启竞态、客户端如何连接并用 `_callbackUuid` 做请求—响应配对、以及 UI 主进程与渲染进程之间的 IPC（含预加载桥接与只读数据库的 worker_threads 通道）。

被守护进程拉起的 worker 承载的正是自动开聊核心逻辑（见 [4 自动开聊核心](#sec-4)）；worker 通过 worker_threads 读取的是数据模型中的只读副本库（见 [10 数据模型](#sec-10)）；守护进程本身由 Electron 主进程拉起、消息经主进程转发给渲染界面（见 [12 Electron 主进程](#sec-12)、[13 渲染进程界面](#sec-13)）。

> **注 —— 两个"守护进程"不要混淆**：本节的"守护进程"指 UI 体系内的 `packages/pm/daemon.js`，它由 Electron 以 `--mode=launchDaemon` 子进程形式运行 `packages/ui/src/main/flow/LAUNCH_DAEMON.ts:1-5`、`packages/ui/src/main/index.ts:60-63`。它与纯 CLI 链路里的守护脚本 `packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs`（见 [4 自动开聊核心](#sec-4)）是**两套独立实现**：后者用 `MAIN_BOSSGEEKGO_RERUN_INTERVAL` 控制重启间隔，而本节的 pm 守护进程重启延迟是硬编码的 `2000ms` `packages/pm/daemon.js:325`。

**Sources:** `packages/pm/daemon.js:1-508`, `packages/pm/package.json:1-25`, `packages/ui/src/main/index.ts:28-94`, `packages/ui/src/main/flow/LAUNCH_DAEMON.ts:1-5`

---

<a id="sec-11-1"></a>

### 11.1 守护进程骨架与 IPC 传输层

#### 目的与范围

守护进程（daemon）是一个不带 GUI 的 Electron 进程，内部起一个 `net` 服务器监听命名管道 / Unix 套接字，所有客户端（UI 主进程、各 worker）以 JSONL（每行一个 JSON）协议双向通信。本子节说明传输层如何搭建、如何被拉起、以及连接是如何被"分类记账"的。

#### 无 GUI 守护外壳

`daemon.js` 顶部有一段 Electron 环境自适应代码：若通过 `require('electron')` 能拿到 `app`，则在 macOS 隐藏 Dock 图标、拦截 `window-all-closed` 事件不退出，从而以"无窗口后台进程"形态常驻 `packages/pm/daemon.js:1-25`。`package.json` 把它标注为 "Electron 多进程架构"，并提供 `start:daemon` / `start:worker` 脚本（`electron ./daemon` / `electron ./worker`），依赖仅 `JSONStream` 与 `split2` `packages/pm/package.json:1-25`。

> **注 —— worker.js 入口未随仓库提供**：`package.json` 声明了 `start:worker`/`dev:worker`（`electron ./worker`）`packages/pm/package.json:9-10`，但 `packages/pm/` 下实际的 worker 入口并非本节链路使用的对象——UI 体系里的 worker 是由 `daemon.js` 用 `spawn(command, args)` 启动的**独立 Electron 进程**（command 为 `process.argv[0]`，见 [11.5](#sec-11-5)），并不走 `pm/worker`。

#### 管道命名与地址

管道名来自环境变量 `GEEKGEEKRUND_PIPE_NAME`；缺省时生成 `geekgeekrun-d_<randomUUID()>` 并写回同名环境变量 `packages/pm/daemon.js:36-40`。地址按平台分叉：Windows 用命名管道 `\\.\pipe\<name>`，其它平台用 `os.tmpdir()` 下的 `<name>.sock` Unix 套接字 `packages/pm/daemon.js:41-43`。客户端侧 `getSocketPath()` 用**完全相同**的规则解析地址，保证两端一致 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:12-18`。

#### 启动握手：fd 3 带外通道

守护进程在启动早期就打开 `fs.createWriteStream(null, { fd: 3 })` 作为专用握手管道 `packages/pm/daemon.js:35`。服务器 `listen` 成功后向 fd 3 写 `{ type: 'DAEMON_READY' }`，`listen` 失败（`error` 事件）则写 `{ type: 'DAEMON_FATAL', error }` `packages/pm/daemon.js:463-484`。拉起方 `launchDaemon()` 正是靠读 `daemonProcess.stdio[3]` 来判定守护是否就绪——收到 `DAEMON_READY` 才 resolve，`DAEMON_FATAL` 则 reject `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts:35-64`。这条 fd 3 带外通道与后面的业务 socket 完全分离，专门解决"进程刚 spawn、socket 还没 listen"这段空窗期的就绪同步。

#### 连接分类与套接字记账

服务器为每个连接维护若干集合，把不同角色的连接分开记账 `packages/pm/daemon.js:45-49`：

| 数据结构 | 类型 | 记录内容 | 引用 |
| :--- | :--- | :--- | :--- |
| `workers` | `Map` | workerId → 进程信息（process/status/restartCount/runtimeStorage/命令行/最新截图…） | `packages/pm/daemon.js:45` |
| `userProcessClients` | `Set` | 已注册的 GUI/用户进程连接 socket | `packages/pm/daemon.js:46` |
| `stoppedWorkers` | `Set` | 被主动停止的 workerId，用于竞态防护（见 [11.3](#sec-11-3)） | `packages/pm/daemon.js:47` |
| `pidToProcessInfoMap` | `Map` | 子进程 pid → workerInfo（供 `exit` 回调反查） | `packages/pm/daemon.js:48` |
| `socketToWorkerIdSetMap` | `WeakMap` | 发起 `start-worker` 的 socket → 它启动的 workerId 集合（连接级归属） | `packages/pm/daemon.js:49` |

`socketToWorkerIdSetMap` 是理解生命周期的关键：**谁发的 `start-worker`，谁就"拥有"这个 worker**。当某连接 `close` 时，除了把它从 `userProcessClients` 移除、把匹配到的 `workerInfo.socket` 置空，还会取出该 socket 名下的 workerId 集合并逐个 `stopWorker()` `packages/pm/daemon.js:86-101`。也就是说，UI 主进程一旦断开，它启动的 worker 会被连带停止（避免留下孤儿任务）。

> **注 —— `workerInfo.socket` 是一段悬空引用**：`close` 处理器 `packages/pm/daemon.js:91-96`、`stopWorker` `packages/pm/daemon.js:386-388`、`exit` 回调 `packages/pm/daemon.js:283-285` 都会读/销毁 `workerInfo.socket`，但整个文件里从未把真实 socket 赋给它——唯一的赋值是 `close` 里把它置 `null` `packages/pm/daemon.js:94`，而 `startWorker` 中对应赋值被注释掉了（注释写着"稍后由工具进程注册"，但没有任何消息类型执行该注册）`packages/pm/daemon.js:352`。因此 `workerInfo.socket` 恒为 `undefined`，那几处 `socket.destroy()` 实为空操作。worker 自身连到守护进程的 socket 只用于轮询/推图/转发（见 [11.5](#sec-11-5)），并未与 `workerInfo` 关联。

#### 传输拓扑

```mermaid
graph LR
    subgraph "Electron 主进程"
        UI["UI main<br/>connect-to-daemon.ts"]
    end
    subgraph "守护进程 daemon.js"
        SRV["net.createServer()<br/>listen(ipcSocketPath)"]
        FD3["fd 3 握手管道<br/>DAEMON_READY/FATAL"]
    end
    subgraph "worker 进程（spawn）"
        W1["worker: geekAutoStartWithBossMain"]
        W2["worker: readNoReplyAutoReminderMain"]
    end

    UI -->|"JSONL over 命名管道/套接字"| SRV
    W1 -->|"JSONL"| SRV
    W2 -->|"JSONL"| SRV
    SRV -.->|"spawn(command,args)"| W1
    SRV -.->|"spawn(command,args)"| W2
    FD3 -.->|"启动就绪信号"| UI
```

**Sources:** `packages/pm/daemon.js:1-49`, `packages/pm/daemon.js:86-102`, `packages/pm/daemon.js:463-484`, `packages/pm/package.json:1-25`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:12-18`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts:35-64`

---

<a id="sec-11-2"></a>

### 11.2 worker 生命周期与自动重启

#### 目的与范围

本子节讲清楚一个 worker 从被启动、意外退出后自动重启、到被主动停止的完整状态机。竞态窗口的细节单独放在 [11.3](#sec-11-3)，`startWorker`/`stopWorker` 的逐行解读见 [11.8](#sec-11-8)。

#### 启动

`start-worker` 消息进入 `handleMessage` 后先幂等去重（`workers.has(workerId)` 则直接返回），随后调用 `startWorker({ workerId, command, args, env })`，并把该 workerId 记入**发起方 socket** 的归属集合 `packages/pm/daemon.js:186-219`。`startWorker` 用 `child_process.spawn` 启动进程，`stdio` 为 `['ignore','pipe','pipe']`，并在环境变量里注入 `GEEKGEEKRUND_WORKER_ID` 与 `GEEKGEEKRUND_RESTART_COUNT` `packages/pm/daemon.js:257-265`。启动信息（含 `restartCount`、`runtimeStorage`、命令行）写入 `workers` 与 `pidToProcessInfoMap`，最后 `broadcastStatus()` 推送给所有 GUI 客户端 `packages/pm/daemon.js:344-362`。

> **注 —— 「每种模式至多一个 worker」是双层幂等，守护进程侧只是其一**：除守护进程用 `workers.has(workerId)` 去重外，发起方 `runCommon({ mode })` 在请求启动前先 `sendToDaemon({ type: 'get-status' })` 拉取全部 worker，若已存在 `workerId === mode` 的运行任务则**完全跳过 spawn**，用 `minimist` 从该 worker 已存 `args` 里解析出 `run-record-id`、直接返回 `{ runRecordId, isAlreadyRunning: true }` `packages/ui/src/main/features/run-common.ts:15-34`；两个独立启动器进程据此在「任务已在运行」时 `process.exit(0)`、不重复拉起 `packages/ui/src/main/index.ts:67-84`。此外 `runCommon` 注册的 `worker-exited` 监听器仅在 `workerId === mode && !restarting && GEEKGEEKRUN_PROCESS_ROLE !== 'ui'` 时才 `process.exit(0)` `packages/ui/src/main/features/run-common.ts:60-70`——即只有这类短命启动器进程会随 worker 退出而退出，常驻 UI 进程（`role='ui'`）永不因某个 worker 停止而被拖垮。

#### 退出与自动重启判定

进程 `exit` 时，先按 pid 从 `pidToProcessInfoMap` 反查 workerInfo `packages/pm/daemon.js:277-281`。是否重启由**退出码**决定：`noAutoRestartExitCodeSet` 初始为 `{0}`，再并入 `env.GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 里逗号分隔的码；`shouldRestart = !noAutoRestartExitCodeSet.has(code)` `packages/pm/daemon.js:248-253`、`packages/pm/daemon.js:287`。满足 `shouldRestart && !stoppedWorkers.has(workerId)` 时，延迟 `2000ms` 后重启，且重启前会二次校验（见 [11.3](#sec-11-3)）`packages/pm/daemon.js:304-311`。

> **注 —— 进程级容错：断裂管道被吞、worker 崩溃转为退出码喂回重启**：所有角色共用的入口 `packages/ui/src/main/index.ts` 在最顶层装了一个 `uncaughtException` 处理器——遇 `EPIPE` / `ERR_STREAM_DESTROYED`（守护进程↔worker 管道断裂的典型错误）静默 `return`，其余错误照常 `throw` `packages/ui/src/main/index.ts:14-20`。这保证对端进程消失引发的 socket/管道写错误不会连累本进程崩溃——是整套「JSONL over 管道/套接字」架构在对端随时可能死亡时仍稳健的前提。与之互补，已读不回复聊 worker 主动把未捕获异常收敛成退出码：`process.once('uncaughtException' / 'unhandledRejection')` 一律 `process.exit(1)` `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:821-827`；因 `1` 不在「不自动重启」集合（见上表"其它非 0 → 是"），一次崩溃即被守护进程 2000ms 后自愈重启。

该"不自动重启"的退出码集合由 `run-common.ts` 注入，取自 `AUTO_CHAT_ERROR_EXIT_CODE`：

| 退出码 | 枚举（`common/enums/auto-start-chat.ts`） | 是否自动重启 | 来源 |
| :--- | :--- | :--- | :--- |
| `0` | `NORMAL` | 否（`Set([0])` 内建） | `packages/pm/daemon.js:249` |
| `82` | `LOGIN_STATUS_INVALID` | 否（env 注入） | `packages/ui/src/main/features/run-common.ts:38-42` |
| `85` | `PUPPETEER_IS_NOT_EXECUTABLE` | 否（env 注入） | `packages/ui/src/main/features/run-common.ts:38-42` |
| `86` | `LLM_UNAVAILABLE` | 否（env 注入） | `packages/ui/src/main/features/run-common.ts:38-42` |
| `81` | `COOKIE_INVALID` | 是 | `packages/ui/src/common/enums/auto-start-chat.ts:3` |
| `83` | `ERR_INTERNET_DISCONNECTED` | 是 | `packages/ui/src/common/enums/auto-start-chat.ts:5` |
| `84` | `ACCESS_IS_DENIED` | 是 | `packages/ui/src/common/enums/auto-start-chat.ts:6` |
| 其它非 0 | — | 是 | `packages/pm/daemon.js:287` |

> **注 —— 断网/拒绝访问会被重启，登录失效/缺浏览器不会**：`ERR_INTERNET_DISCONNECTED(83)`、`ACCESS_IS_DENIED(84)` 未被列入 no-restart 集合，因此 worker 以这些码退出后守护进程仍会 2 秒后重启；而 `LOGIN_STATUS_INVALID(82)`、`PUPPETEER_IS_NOT_EXECUTABLE(85)`、`LLM_UNAVAILABLE(86)` 属"人为需处理"类，退出后不重启（对照 worker 侧退出码用法 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:134-153`）。

#### 主动停止

`stop-worker` 调用 `stopWorker(workerId)`：**无论 worker 是否还在 `workers` 里，都先把 workerId 加入 `stoppedWorkers`**（这是竞态防护的核心，见 [11.3](#sec-11-3)），再 `process.kill('SIGTERM')`、从 `workers` 删除，并向 GUI 广播 `worker-disconnected` `packages/pm/daemon.js:366-402`。

#### 两种停止路径：硬杀与协作退出

除了 `SIGTERM` 硬杀，worker 还能**自愿退出**：worker 周期性发 `check-should-exit`，守护进程回 `shouldExit = stoppedWorkers.has(workerId) || !workers.has(workerId)` `packages/pm/daemon.js:131-144`。worker 侧据此在截图循环、主循环里自行 `return`/`app.exit()`（见 [11.5](#sec-11-5)）。因此一次"停止"通常是两条路同时生效：守护进程发 SIGTERM，worker 也在下一次轮询时得知应退出。

```mermaid
stateDiagram-v2
    [*] --> Running: start-worker 触发 startWorker()
    Running --> Exited: 子进程 exit(code)
    Running --> Stopping: stop-worker 触发 stopWorker() SIGTERM
    Stopping --> [*]: workers.delete 并广播 worker-disconnected
    Exited --> WaitRestart: shouldRestart 且 未在 stoppedWorkers
    Exited --> Stopped: 不重启 或 已在 stoppedWorkers
    WaitRestart --> Running: 2000ms 后 workers/stoppedWorkers 均无该 id
    WaitRestart --> Stopped: 期间被 stop-worker 标记则取消重启
    Stopped --> [*]: 清理 stoppedWorkers 标记
```

**Sources:** `packages/pm/daemon.js:186-219`, `packages/pm/daemon.js:248-363`, `packages/pm/daemon.js:366-402`, `packages/pm/daemon.js:131-144`, `packages/ui/src/main/features/run-common.ts:36-59`, `packages/ui/src/common/enums/auto-start-chat.ts:1-9`

---

<a id="sec-11-3"></a>

### 11.3 stoppedWorkers 竞态防护

#### 目的与范围

自动重启（2 秒延迟）与主动停止是两条异步路径，存在多个交错窗口。`stoppedWorkers` 这个 `Set` 就是为消除这些窗口而设计的"停止意图"标记，源码注释直言其用途是"防止竞态条件" `packages/pm/daemon.js:47`。

#### 竞态窗口与防护点

关键设计是：`stopWorker` 第一行就**无条件** `stoppedWorkers.add(workerId)`，即使此刻 workerInfo 已不存在 `packages/pm/daemon.js:369-373`。这样无论停止请求落在下面哪个时刻，都能被后续逻辑观察到：

- **窗口 A — worker 正在运行时收到 stop**：`stopWorker` 加标记后 `SIGTERM` + `workers.delete`；随后触发的 `exit` 回调因 `stoppedWorkers.has` 为真而不重启，并清理标记 `packages/pm/daemon.js:326-330`。
- **窗口 B — worker 已 `exit`、正处于 2000ms 重启延迟中收到 stop**：`exit` 回调里已排定 `setTimeout` 重启，但定时器到点后会**二次校验** `!workers.has(workerId) && !stoppedWorkers.has(workerId)`；因标记已被置上，重启被取消，转而清理标记并补发一条 `worker-exited{restarting:false}` `packages/pm/daemon.js:304-324`。
- **窗口 C — stop 先到、worker 尚未在表中**（例如 UI 抢跑）：`workerInfo` 为空，`stopWorker` 仍已把标记置上并直接广播 `worker-disconnected` 返回；日志明确写"不存在，但已标记为停止（防止重启）" `packages/pm/daemon.js:372-383`。
- **窗口 D — worker 意外 `exit` 但从未被 stop**：`stoppedWorkers` 无该 id，走正常重启分支 `packages/pm/daemon.js:304-311`。

#### 标记的生命周期（谁负责清理）

`stoppedWorkers` 的清理点分散在 `exit` 回调的多个分支：延迟重启被取消时清理 `packages/pm/daemon.js:312-315`、`exit` 时命中停止列表清理 `packages/pm/daemon.js:326-330`、以及 workerInfo 已不存在但标记仍在时清理 `packages/pm/daemon.js:331-337`。核心不变量是：**标记由"下一次相关的 exit 处理"负责摘除**，从而保证一次停止只压制一次重启，而不会永久禁止该 workerId 未来再被启动。

> **注 —— 窗口 C 的标记依赖后续 exit 来清理**：若一个 workerId 被 `stop-worker` 打上标记时其进程并不存在（窗口 C），此后又没有任何进程以该 id `exit`，则该标记会滞留在 `stoppedWorkers` 中。由于同一时刻 `start-worker` 对已存在 worker 会幂等去重 `packages/pm/daemon.js:193`，但对"仅有滞留停止标记、`workers` 中并无该 id"的情况并不检查 `stoppedWorkers`，故此场景通常无害；仅在极端交错下值得留意。

**Sources:** `packages/pm/daemon.js:47`, `packages/pm/daemon.js:277-337`, `packages/pm/daemon.js:366-383`

---

<a id="sec-11-4"></a>

### 11.4 客户端连接与回调匹配（`_callbackUuid` 机制）

#### 目的与范围

UI 主进程用 `connect-to-daemon.ts` 连接守护进程，并在其上实现了一套基于 `_callbackUuid` 的请求—响应配对，把"面向流的单向 JSONL"包装成 `await` 风格的调用。worker 进程复用同一模块连接同一守护进程。

#### 连接建立

`connectToDaemon()` 新建 `net.Socket`，用 `getSocketPath(process.env.GEEKGEEKRUND_PIPE_NAME)` 解析地址后 `connect`；连接成功即 `isConnected=true`、`daemonEE.emit('connect')`，并挂上 `split2()` 行分帧管道 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:21-33`。每收到一行就 `JSON.parse` 并 `daemonEE.emit('message', message)`，随后做回调配对（下段）`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:38-63`。连接建立/超时用同一个 `close`+`error` 组合判定：连上前 `close` → reject（"连接到守护进程超时"），连上后 `close` → `daemonEE.emit('close')` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:69-95`。

#### 请求—响应配对

`sendToDaemon(message, { needCallback, timeout })` 为每条消息生成 `_callbackUuid = randomUUID()` 并连同消息体写出（尾随 `\n`）`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:99-107`。当 `needCallback` 为真时，把 `{resolve, reject}` 以 `_callbackUuid` 为键存入模块级 `waitForCallbackTaskMap`，返回一个 Promise；可选 `timeout` 到点 reject `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:108-125`。守护进程在 `sendResponse` 时把**原样的 `_callbackUuid`** 回填到响应里 `packages/pm/daemon.js:451-460`；客户端收到后据此在 map 中找到并 `resolve`/`reject`，然后删除条目 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:43-53`。

这与守护进程给 GUI **主动广播**的消息（`broadcastToGUI` 用 `_callbackUuid = null`）形成对照 `packages/pm/daemon.js:437-448`：广播消息不带可匹配的 uuid，只经 `daemonEE.emit('message')` 派发给监听者（如 `worker-to-gui-message`、`worker-exited`、`status`），不会误触发任何等待中的 Promise。

```mermaid
sequenceDiagram
    participant Caller as 调用方 ipc-handler / run-common
    participant C as connect-to-daemon.ts sendToDaemon()
    participant D as daemon.js handleMessage()

    Caller->>C: sendToDaemon(msg, needCallback:true)
    Note over C: _callbackUuid = randomUUID()<br/>waitForCallbackTaskMap.set(uuid, resolve/reject)
    C->>D: 写出 {...msg, _callbackUuid} + 换行
    Note over D: 按 type 分派
    D-->>C: sendResponse(socket, _callbackUuid, resp)
    Note over C: message._callbackUuid 命中 map<br/>resolve(message) 并 delete
    C-->>Caller: Promise resolve(resp)

    Note over D,C: 另一路 broadcastToGUI 用 _callbackUuid=null 仅 emit(message)
    D-->>C: {type:worker-to-gui-message, _callbackUuid:null}
    C->>C: daemonEE.emit(message) 不匹配任何 Promise
```

> **注 —— `_isError` 拒绝分支当前不可达**：客户端在收到带 `_callbackUuid` 的响应时，会读取 `message._isError` 决定 `resolve` 还是 `reject` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:46-52`，但守护进程 `sendResponse` 从不写 `_isError` 字段，错误一律以 `{ error: ... }` 承载 `packages/pm/daemon.js:451-460`、`packages/pm/daemon.js:73`、`packages/pm/daemon.js:242`。因此该 reject 分支在现状代码下永不触发——业务错误会以 resolve 出的对象里带 `error` 字段的形式返回，调用方需自行判断。

> **注 —— 大量被注释掉的转发代码**：`connect-to-daemon.ts` 里 `mainWindow.webContents.send('daemon-message', …)`、`ipcMain.on('send-to-daemon' / 'start-worker', …)` 等均为注释 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:55-58`、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:78-81`、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:133-141`。现网转发改由 `mainWindow.ts` 监听 `daemonEE` 实现（见 [11.6](#sec-11-6)）。

**Sources:** `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:8-131`, `packages/pm/daemon.js:437-460`

---

<a id="sec-11-5"></a>

### 11.5 worker 侧回路：启动握手、退出探测、截图与孤儿自杀

#### 目的与范围

worker 进程复用 `connect-to-daemon.ts` 反向连接守护进程，形成一条独立于"UI→daemon"的回路，用于：宣告就绪、探测是否应退出、推送页面截图、以及在守护进程死亡时自我了断。

#### 启动握手

worker 由 `packages/ui/src/main/index.ts` 按 `--mode=<workerId>` 分派进入对应 flow `packages/ui/src/main/index.ts:28-63`。以 `geekAutoStartWithBossMain` 为例，`waitForProcessHandShakeAndRunAutoChat()` 依次 `initPublicIpc()`、`connectToDaemon()`、发一条 `ping`（带回调），再发一条 `worker-to-gui-message` 上报 `prerequisite-step-by-step-check`（`step.id='worker-launch'`，`status='fulfilled'`），最后进入 `runAutoChat()` `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:171-199`。守护进程收到该 `worker-to-gui-message` 时会把带 `step.id` 的 prerequisite 状态存进 `workerInfo.runtimeStorage.stepStatusMapByStepId` 后再广播给 GUI `packages/pm/daemon.js:145-170`，这样 `get-status` 也能带出这些步骤状态 `packages/pm/daemon.js:405-425`。

#### 退出探测（协作式）

`checkShouldExit()` 发 `check-should-exit`（携带 `process.env.GEEKGEEKRUND_WORKER_ID`）并返回守护进程算出的 `shouldExit` `packages/ui/src/main/utils/worker.ts:3-14`。截图循环每轮先 `checkShouldExit`，为真则停止推送 `packages/ui/src/main/utils/screenshot.ts:42-63`；主循环在捕获错误后也用它决定是 `app.exit()` 还是 `sleep(rerunInterval)` 重试 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:158-166`。

#### 截图推送

`PeriodPushCurrentPageScreenshotPlugin` 挂在 puppeteer `pageGotten` 钩子上，每 `SCREENSHOT_INTERVAL_MS = 2500` 毫秒把当前页截成 jpeg/base64（quality 60、非全页），以 `worker-screenshot` 发给守护进程 `packages/ui/src/main/utils/screenshot.ts:4-35`、`packages/ui/src/main/utils/screenshot.ts:37-66`。守护进程只把它缓存进 `workerInfo.latestScreenshot`/`latestScreenshotAt`，供 `get-status` 拉取 `packages/pm/daemon.js:172-183`、`packages/pm/daemon.js:419-421`。

> **注 —— 截图来源校验被注释**：`worker-screenshot` 分支里 `workerInfo.socket === socket` 的来源校验被注释掉 `packages/pm/daemon.js:173`，与 [11.1](#sec-11-1) 提到的 `workerInfo.socket` 悬空一致——即便想校验也无从比较。

#### 孤儿自杀

`attachListenerForKillSelfOnParentExited()` 记录 `process.ppid`，每 1000ms 用 `process.kill(parentPID, 0)` 探测父进程是否存活，一旦抛错即 `process.exit(0)` `packages/ui/src/main/utils/attachListenerForKillSelfOnParentExited.ts:3-23`。它在 worker flow 模块顶层即被调用（如 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:201`、`packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts:439`）。由于 worker 是守护进程 `spawn` 出来的，其 `ppid` 即守护进程 pid，故守护进程崩溃时 worker 能自动清理，不留孤儿。

#### worker 相关环境变量约定

| 变量 | 由谁写入 | 由谁读取 | 作用 |
| :--- | :--- | :--- | :--- |
| `GEEKGEEKRUND_PIPE_NAME` | `ensureIpcPipeName()` / `daemon.js` 兜底 | `daemon.js`、`connect-to-daemon.ts` | 三进程共享的管道/套接字名 | 
| `GEEKGEEKRUND_WORKER_ID` | `startWorker` 注入 | `worker.ts`、`screenshot.ts`、worker flow | worker 自报身份（用于 check-should-exit / 截图 / 上报） |
| `GEEKGEEKRUND_RESTART_COUNT` | `startWorker` 注入 | worker flow（见 [4](#sec-4)/[12](#sec-12)） | 当前重启计数 |
| `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` | `run-common.ts` 组装 | `daemon.js:250` | 追加"不自动重启"的退出码集合 |

**Sources:** `packages/ui/src/main/utils/worker.ts:1-15`, `packages/ui/src/main/utils/screenshot.ts:1-66`, `packages/ui/src/main/utils/attachListenerForKillSelfOnParentExited.ts:1-23`, `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:158-201`, `packages/pm/daemon.js:145-183`, `packages/pm/daemon.js:257-265`, `packages/ui/src/main/features/run-common.ts:36-47`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts:10-22`

---

<a id="sec-11-6"></a>

### 11.6 UI 主进程 ↔ 渲染进程 IPC

#### 目的与范围

渲染进程（Vue 界面，见 [13](#sec-13)）通过预加载脚本暴露的 `window.electron` 桥与主进程通信；主进程用 `ipcMain.handle/on` 注册处理器，并把守护进程的广播转成 `webContents.send` 推给界面。本子节梳理这三层：预加载暴露面、公共/业务 IPC 注册、以及 daemon→渲染的转发桥。

#### 预加载暴露面

预加载脚本极薄：在 `contextIsolated` 下用 `contextBridge.exposeInMainWorld` 暴露两个全局——`electron`（`@electron-toolkit/preload` 的 `electronAPI`）与 `api`（一个**空对象**）`packages/ui/src/preload/index.ts:1-22`。类型声明把 `window.electron` 标为 `ElectronAPI`、`window.api` 标为 `unknown` `packages/ui/src/preload/index.d.ts:1-10`。`electronAPI` 的成员如下：

| 暴露对象 | 主要成员 | 说明 |
| :--- | :--- | :--- |
| `window.electron.ipcRenderer` | `invoke` / `send` / `sendSync` / `postMessage` / `on` / `once` / `removeListener` / `removeAllListeners` / `sendTo` / `sendToHost` | 渲染进程调用主进程 `ipcMain.handle`/`on` 的**唯一通道**；`on` 返回一个反注册函数 |
| `window.electron.webFrame` | `insertCSS` / `setZoomFactor` / `setZoomLevel` | 页面样式/缩放 |
| `window.electron.webUtils` | `getPathForFile` | 由 `File` 取磁盘路径 |
| `window.electron.process` | `platform` / `versions` / `env`（只读） | 进程信息 |
| `window.api` | （空对象） | 预留自定义 API，**当前未挂任何方法** |

**Sources:** `packages/ui/src/preload/index.ts:1-22`, `packages/ui/src/preload/index.d.ts:1-10`, `node_modules/@electron-toolkit/preload/dist/index.d.ts:191-196`

> **注 —— 应用没有自定义 preload API**：所有业务调用都直接走原始 `window.electron.ipcRenderer.invoke(channel, payload)`（例如渲染进程 `store` 里 `ipcRenderer.invoke('get-task-manager-list')` `packages/ui/src/renderer/src/store/index.ts:27`、`RunningOverlay` 里 `ipcRenderer.on('worker-to-gui-message' / 'worker-exited')` `packages/ui/src/renderer/src/features/RunningOverlay/index.vue:168`、`packages/ui/src/renderer/src/features/RunningOverlay/index.vue:192`），`api` 对象始终为空，未做通道白名单封装。

#### 公共 IPC 注册（`initPublicIpc`）

`initPublicIpc()` 注册一批**与角色无关、每个 Electron 窗口进程都需要**的通道：`update-window-size`、`open-external-link`、`gtag`、`send-feed-back-to-github-issue`、`read-storage-file`、`write-storage-file`、`get-os-platform`、`choose-file`、`check-executable-file`、`fetch-config-file-content` `packages/ui/src/main/utils/initPublicIpc.ts:14-130`。它被几乎所有 flow 入口调用——设置窗口 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:37`、以及各 worker flow（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:176`、`READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:699`）——因此这些通道在主界面和后台 worker 窗口里都可用。

#### 业务 IPC 注册（`initIpc`）与任务控制

设置窗口就绪后依次 `initPublicIpc()` + `initIpc()` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:33-38`。`initIpc` 里与进程管理直接相关的通道有：

| 通道 | 动作 | 引用 |
| :--- | :--- | :--- |
| `run-geek-auto-start-chat-with-boss` | `runCommon({mode:'geekAutoStartWithBossMain'})` 启动 worker | `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:190-202` |
| `run-read-no-reply-auto-reminder` | `runCommon({mode:'readNoReplyAutoReminderMain'})` | `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:204-216` |
| `stop-geek-auto-start-chat-with-boss` | 等 `worker-exited` 后 `sendToDaemon(stop-worker)` | `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:218-243` |
| `stop-read-no-reply-auto-reminder` | 同上（另一 workerId） | `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:245-270` |
| `get-task-manager-list` | `sendToDaemon(get-status)` 拉全部 worker 状态 | `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:272-282` |
| `stop-task` | `sendToDaemon(stop-worker, {workerId})` | `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:285-295` |

#### daemon → 渲染进程的转发桥

守护进程的广播先到达主进程的 `daemonEE`（见 [11.4](#sec-11-4)），再由主进程转成 `webContents.send` 推给界面：`mainWindow.ts` 监听 `daemonEE` 的 `message`，把 `worker-to-gui-message` 直接转发给渲染进程 `packages/ui/src/main/window/mainWindow.ts:53-57`；`worker-exited` 则在各 run/stop 处理器内转发 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:197-198`、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:225-228`。设置窗口启动时也会向守护进程发 `ping` + `user-process-register`，把自己登记为 GUI 客户端 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:71-90`。

> **注 —— run 处理器的 `daemonEE` 监听器泄漏**：`run-geek-auto-start-chat-with-boss` / `run-read-no-reply-auto-reminder` 每次被调用都 `daemonEE.on('message', handler)` 但从不 `off()` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:193-200`、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:207-214`；多次启动会累积同名 handler。对应的 stop 处理器则正确地 `off()` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:226`、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:250`。`run-common.ts` 内部那一处 `daemonEE.on('message')` 同样未解绑 `packages/ui/src/main/features/run-common.ts:60-70`。

**Sources:** `packages/ui/src/main/utils/initPublicIpc.ts:14-130`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:33-90`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:190-295`, `packages/ui/src/main/window/mainWindow.ts:53-60`, `packages/ui/src/main/features/run-common.ts:1-74`

---

<a id="sec-11-7"></a>

### 11.7 UI 只读数据库的 worker_threads 通道

#### 目的与范围

设置界面要展示开聊记录、职位/公司/BOSS 库等，这些查询在主进程里通过 Node.js **worker_threads**（工作线程，注意与前面 OS 级 worker 进程不是同一概念）异步执行，避免 TypeORM/SQLite 阻塞主进程事件循环。查到的实体来自数据模型的只读副本库（见 [10 数据模型](#sec-10)）。

#### 线程创建与惰性初始化

`db/index.ts` 用 electron-vite 的 `?nodeWorker&url` 语法导入线程入口工厂 `createDbWorker` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/index.ts:1-4`。`initDbWorker()` 在"线程不存在或已退出"时创建线程，并等待线程发回 `DB_INIT_SUCCESS` 才 resolve，`DB_INIT_FAIL` 则 reject 并 `terminate()` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/index.ts:8-33`。线程 `exit` 时记下退出码并置空，下次查询自动重建，形成惰性重连 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/index.ts:13-16`。

#### `_uuid` 配对（与 `_callbackUuid` 同构）

`createWorkerPromise(data)` 先 `initDbWorker()`，再生成 `_uuid = randomUUID()` 并 `worker.postMessage({_uuid, ...data})`，随后挂一次性 `message` 监听，直到收到 `_uuid` 匹配的回执才 resolve 并解绑 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/index.ts:35-51`。这与守护进程侧的 `_callbackUuid`（见 [11.4](#sec-11-4)）是**同一种请求—响应配对模式**，只是载体从 TCP/pipe 换成了 worker_threads 的 `MessagePort`。对外导出的查询函数（`getAutoStartChatRecord`/`getMarkAsNotSuitRecord`/`getBossLibrary`/`getCompanyLibrary`/`getJobLibrary`/`getJobHistoryByEncryptId`/`saveAndGetCurrentRunRecord`）都是它的薄封装 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/index.ts:53-111`。

#### 线程侧：TypeORM 数据源与分派表

线程入口 `worker/index.ts` 先 `import 'reflect-metadata'`，用 `initDb(getPublicDbFilePath())` 打开**公开（只读副本）库**；成功则挂消息处理器并回 `DB_INIT_SUCCESS`，失败回 `DB_INIT_FAIL` 并 `process.exit(1)` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts:1-34`。`payloadHandler` 是一张 `type → 异步查询` 的分派表，各分页查询用 TypeORM 仓储在 `V*` 视图实体（`VChatStartupLog`/`VJobLibrary`/`VCompanyLibrary`/`VBossLibrary`/`VMarkAsNotSuitLog`）及 `JobInfoChangeLog`/`AutoStartChatRunRecord` 上执行 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts:36-173`。`attachMessageHandler` 收到消息后按 `type` 调用对应函数，把结果以 `{_uuid, data}` 回发 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts:175-189`。

```mermaid
sequenceDiagram
    participant R as 渲染进程 ipcRenderer.invoke(get-job-library)
    participant M as 主进程 ipc/index.ts getJobLibrary()
    participant T as db worker 线程 worker/index.ts

    R->>M: invoke(get-job-library, pageNo/pageSize)
    M->>M: createWorkerPromise(type:getJobLibrary)
    Note over M: initDbWorker() 惰性创建/复用<br/>_uuid = randomUUID()
    M->>T: postMessage({_uuid, type:getJobLibrary, ...})
    Note over T: payloadHandler[getJobLibrary](restObj)<br/>TypeORM findAndCount(VJobLibrary)
    T-->>M: postMessage({_uuid, data})
    Note over M: _uuid 命中 resolve(payload)
    M-->>R: PagedRes of VJobLibrary
```

> **注 —— "只读"并非绝对**：通道命名与库路径都强调"public / 只读副本"，但 `saveAndGetCurrentRunRecord()` 会向 `AutoStartChatRunRecord` **写入**一条运行记录 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts:166-172`（在 `run-common.ts` 启动任务前调用以取得 `runRecordId` `packages/ui/src/main/features/run-common.ts:35`）。除此写入外，其余分派项均为查询。

> **注 —— 两类 "worker" 概念并存**：本节前面的 worker 是守护进程 `spawn` 的**独立 Electron 进程**（承载浏览器自动化）；这里的 db worker 是主进程内的 **Node.js worker_threads 线程**（承载 SQLite 查询）。二者机制、隔离级别、生命周期完全不同，仅名字相近。

**Sources:** `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/index.ts:1-111`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts:1-189`, `packages/ui/src/main/features/run-common.ts:35`

---

<a id="sec-11-8"></a>

### 11.8 逐行解读：`packages/pm/daemon.js`（`startWorker` 重启与竞态防护）

本子节聚焦 worker 生命周期最难的两段：`startWorker` 的 `exit` 回调（自动重启 + 竞态二次校验）与 `stopWorker`（无条件打标记）。总览见 [11.2](#sec-11-2)，竞态窗口分析见 [11.3](#sec-11-3)。

**第 248–253 行 —— 启动参数与"不自动重启"集合**

```javascript
248	function startWorker({ workerId, command, args, env }, restartCount = 0) {
249	  const noAutoRestartExitCodeSet = new Set([0]);
250	  (env.GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE ?? '')
251	    .split(',')
252	    .map(n => parseInt(n))
253	    .forEach(n => noAutoRestartExitCodeSet.add(n))
```

`restartCount` 默认 0，重启时由调用处显式传入（见下）。`noAutoRestartExitCodeSet` 恒含 `0`（正常退出永不重启），再并入环境变量里逗号分隔的额外码——这个集合是 `startWorker` 每次调用时**就地重建**的闭包变量，因此其 `exit` 回调始终读到本次启动传入的 `env`。

**第 257–265 行 —— spawn 与环境注入**

```javascript
257	  const workerProcess = spawn(command, args, {
258	    stdio: ['ignore', 'pipe', 'pipe'],
259	    env: {
260	      ...process.env,
261	      ...env,
262	      GEEKGEEKRUND_WORKER_ID: workerId,
263	      GEEKGEEKRUND_RESTART_COUNT: restartCount.toString(),
264	    }
265	  });
```

`stdin` 忽略、`stdout`/`stderr` 收集用于日志。注入的 `GEEKGEEKRUND_WORKER_ID` 让 worker 能自报身份轮询退出（见 [11.5](#sec-11-5)），`GEEKGEEKRUND_RESTART_COUNT` 把重启计数带给 worker。注意 worker 继承了 `process.env`，其中已有 `GEEKGEEKRUND_PIPE_NAME`，故 worker 能连回同一守护进程。

**第 277–291 行 —— exit：反查、重启判定、计数、摘除**

```javascript
277	  workerProcess.on('exit', (code, signal) => {
278	    console.log(`工具进程 ${workerId} 退出，代码: ${code}, 信号: ${signal}`);
279	    const workerInfo = pidToProcessInfoMap.get(workerProcess.pid)
280	    if (workerInfo) {
281	      pidToProcessInfoMap.delete(workerProcess.pid)
282	      // 关闭工具进程的TCP连接
283	      if (workerInfo.socket) {
284	        workerInfo.socket.destroy();
285	      }
286	
287	      const shouldRestart = !noAutoRestartExitCodeSet.has(code) // && code !== null;
288	      // 使用当前的 restartCount 加1，而不是从 workerInfo 中取（因为可能已经被删除）
289	      const restartCount = (workerInfo.restartCount || 0) + 1;
290	
291	      workers.delete(workerId);
```

用 pid 反查而非 workerId，是因为 `workers` 里的条目可能已被 `stopWorker` 抢先删除（见 [11.3](#sec-11-3) 窗口 A）。第 283–285 行的 `socket.destroy()` 实为空操作（`workerInfo.socket` 恒 undefined，见 [11.1](#sec-11-1) 的注）。`shouldRestart` 只看退出码；`restartCount` 在局部重新计算并 `+1`，注释解释了为何不从可能已删的 `workerInfo` 取。

**第 294–325 行 —— 广播、延迟重启与竞态二次校验（核心）**

```javascript
294	      broadcastToGUI({
295	        type: 'worker-exited',
296	        workerId: workerId,
297	        code: code,
298	        signal: signal,
299	        restarting: shouldRestart && !stoppedWorkers.has(workerId),
300	        restartCount: restartCount
301	      });
302	
303	      // 如果进程意外退出（非正常停止），且不在停止列表中，自动重启
304	      if (shouldRestart && !stoppedWorkers.has(workerId)) {
305	        console.log(`工具进程 ${workerId} 意外退出，准备重启 (第${restartCount}次)`);
306	
307	        // 延迟重启，避免频繁重启
308	        setTimeout(() => {
309	          // 再次检查：确保worker不在停止列表中，且当前没有运行
310	          if (!workers.has(workerId) && !stoppedWorkers.has(workerId)) {
311	            startWorker({ workerId, command, args, env }, restartCount);
312	          } else if (stoppedWorkers.has(workerId)) {
313	            console.log(`工具进程 ${workerId} 在重启前被标记为停止，取消重启`);
314	            // 从停止列表中移除，因为已经处理完毕
315	            stoppedWorkers.delete(workerId);
316	            broadcastToGUI({
317	              type: 'worker-exited',
318	              workerId: workerId,
319	              code: code,
320	              signal: signal,
321	              restarting: false,
322	              restartCount: restartCount
323	            });
324	          }
325	        }, 2000);
```

广播里的 `restarting` 字段在**排定重启的当下**就据 `stoppedWorkers` 计算，让 GUI 立刻知道"是否会重启"。真正的重启放进 `setTimeout(…, 2000)`，2 秒后**再查一遍** `!workers.has && !stoppedWorkers.has` 才 `startWorker`——这道二次校验正是 [11.3](#sec-11-3) 窗口 B 的关键：延迟期间若 `stop-worker` 到达并打上标记，这里就转入 `else if` 取消重启、摘标记、补发 `restarting:false`。把 `restartCount` 透传给下一次 `startWorker` 实现了跨重启的计数累加。

**第 326–337 行 —— 停止/无信息两条清理支路**

```javascript
326	      } else if (stoppedWorkers.has(workerId)) {
327	        // 如果是在停止列表中，清理标记
328	        console.log(`工具进程 ${workerId} 已停止，清理停止标记`);
329	        stoppedWorkers.delete(workerId);
330	      }
331	    } else {
332	      // 如果workerInfo不存在，可能是已经被stopWorker删除
333	      // 检查停止列表，如果在则清理
334	      if (stoppedWorkers.has(workerId)) {
335	        stoppedWorkers.delete(workerId);
336	      }
337	    }
```

这两支覆盖"不重启"的收尾：要么退出码在 no-restart 集合但被标记停止（摘标记），要么 `workerInfo` 已被抢先删除（走 `else`，同样摘标记）。合起来保证 `stoppedWorkers` 的标记总有一次 `exit` 把它摘掉。

**第 366–402 行 —— stopWorker：无条件打标记是竞态防护的根**

```javascript
366	function stopWorker(workerId) {
367	  const workerInfo = workers.get(workerId);
368	
369	  // 无论workerInfo是否存在，都添加到停止列表，防止竞态条件
370	  stoppedWorkers.add(workerId);
371	  console.log(`停止工具进程: ${workerId} (已添加到停止列表)`);
372	  if (!workerInfo) {
373	    console.log(`工具进程 ${workerId} 不存在，但已标记为停止（防止重启）`);
374	    // 通知GUI客户端
375	    broadcastToGUI({
376	      type: 'worker-disconnected',
377	      workerId: workerId,
378	      message: `工具进程 ${workerId} 已停止`
379	    });
380	    // 延迟发送状态更新
381	    setTimeout(() => broadcastStatus(), 500);
382	    return;
383	  }
384	
385	  // 关闭工具进程的TCP连接
386	  if (workerInfo.socket) {
387	    workerInfo.socket.destroy();
388	  }
389	
390	  workerInfo.process.kill('SIGTERM');
391	  workers.delete(workerId);
```

第 370 行先于一切分支执行，且不依赖 `workerInfo` 是否存在——这正是它能同时封住 [11.3](#sec-11-3) 四个窗口的原因：哪怕 stop 抢在 start 前面（窗口 C），标记也已就位，未来的 `exit` 或延迟重启校验都会看到它。`workerInfo` 存在时才 `SIGTERM` + 从表删除；广播 `worker-disconnected` 后延迟 500ms 再 `broadcastStatus()`，给进程实际退出留一点时间以让状态更准确。

**整体脉络**

`startWorker` 与 `stopWorker` 合成一个"标记—校验"协议：`stopWorker` 只负责**表达停止意图**（无条件置 `stoppedWorkers` 标记 + 尽力 SIGTERM），而"这次退出到底要不要重启、标记何时摘除"全部延后到 `exit` 回调里裁决。重启被刻意延迟 2000ms 并在到点时二次读取 `workers`/`stoppedWorkers` 两个共享集合，从而把"退出—停止—重启"三条异步路径的所有交错都收敛到同一处判定点。整套机制不用锁，靠的是 Node.js 单事件循环下"标记先写、判定后读"的顺序保证。

**Sources:** `packages/pm/daemon.js:248-363`, `packages/pm/daemon.js:366-402`

---

<a id="sec-12"></a>

## 12 Electron 主进程（Electron Main Process）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/ui/src/main/index.ts](packages/ui/src/main/index.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts)
- [packages/ui/src/main/flow/OPEN_SETTING_WINDOW/app-menu.ts](packages/ui/src/main/flow/OPEN_SETTING_WINDOW/app-menu.ts)
- [packages/ui/src/main/window/mainWindow.ts](packages/ui/src/main/window/mainWindow.ts)
- [packages/ui/src/main/window/browserAssistantWindow.ts](packages/ui/src/main/window/browserAssistantWindow.ts)
- [packages/ui/src/main/window/browserDownloadProgressWindow.ts](packages/ui/src/main/window/browserDownloadProgressWindow.ts)
- [packages/ui/src/main/window/commonJobConditionConfigWindow.ts](packages/ui/src/main/window/commonJobConditionConfigWindow.ts)
- [packages/ui/src/main/window/cookieAssistantWindow.ts](packages/ui/src/main/window/cookieAssistantWindow.ts)
- [packages/ui/src/main/window/firstLaunchNoticeWindow.ts](packages/ui/src/main/window/firstLaunchNoticeWindow.ts)
- [packages/ui/src/main/window/llmConfigWindow.ts](packages/ui/src/main/window/llmConfigWindow.ts)
- [packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts](packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts)
- [packages/ui/src/main/window/resumeEditorWindow.ts](packages/ui/src/main/window/resumeEditorWindow.ts)
- [packages/ui/src/main/features/updater.ts](packages/ui/src/main/features/updater.ts)
- [packages/ui/src/main/features/first-launch-notice-window.ts](packages/ui/src/main/features/first-launch-notice-window.ts)
- [packages/ui/src/main/features/open-browser-download-window.ts](packages/ui/src/main/features/open-browser-download-window.ts)
- [packages/ui/src/main/features/common-job-condition.ts](packages/ui/src/main/features/common-job-condition.ts)
- [packages/ui/src/main/features/config-with-browser-assistant.ts](packages/ui/src/main/features/config-with-browser-assistant.ts)
- [packages/ui/src/main/features/login-with-cookie-assistant.ts](packages/ui/src/main/features/login-with-cookie-assistant.ts)
- [packages/ui/src/main/commands/index.ts](packages/ui/src/main/commands/index.ts)
- [packages/ui/src/main/utils/gtag/index.ts](packages/ui/src/main/utils/gtag/index.ts)
- [packages/ui/src/main/utils/gtag/Analytics.ts](packages/ui/src/main/utils/gtag/Analytics.ts)
- [packages/ui/src/main/utils/gtag/GtagPlugin.ts](packages/ui/src/main/utils/gtag/GtagPlugin.ts)
- [packages/ui/src/main/utils/overrideConsole.ts](packages/ui/src/main/utils/overrideConsole.ts)
- [packages/ui/src/main/utils/screenshot.ts](packages/ui/src/main/utils/screenshot.ts)
- [packages/ui/src/main/flow/utils/pipe.ts](packages/ui/src/main/flow/utils/pipe.ts)
- [packages/ui/src/main/constant.ts](packages/ui/src/main/constant.ts)
- [packages/ui/electron.vite.config.ts](packages/ui/electron.vite.config.ts)

</details>

本节讲 Electron **主进程**如何组织「窗口体系」与「桌面集成」：从 `--mode` 分发进入桌面模式后，设置主窗口如何拉起、应用菜单如何构建、九类 `BrowserWindow` 各自承载什么渲染页面、如何被触发；以及主进程侧的自动更新检查、首次启动提示、页面截图、`console` 覆写、命令与 GA 埋点等横切工具。

本节**只**关注窗口与桌面集成骨架，业务内幕交叉引用其它节：

- `--mode` 分发的完整语义见 [2 架构](#sec-2)，本节仅摘要 default 分支。
- 守护进程、IPC 通道与 preload 桥见 [11 守护进程与 IPC](#sec-11)（`sendToDaemon` / `daemonEE` / `initIpc` 均属该节）。
- 浏览器下载与 `DOWNLOAD_DEPENDENCIES` 子进程见 [7 浏览器依赖下载](#sec-7)；登录 / Cookie 采集业务见 [6 登录与 Cookie](#sec-6)。
- LLM 配置业务见 [8 LLM 配置](#sec-8)；已读不回与模型联调见 [5 已读不回提醒](#sec-5)；配置项语义见 [9 配置项](#sec-9)。
- 各窗口内部的 Vue 路由页面见 [13 渲染进程](#sec-13)。

**Sources:** `packages/ui/src/main/index.ts:1-94`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:1-92`

---

<a id="sec-12-1"></a>

### 12.1 主进程职责与窗口总览

#### 目的与范围

主进程的单一 TypeScript 入口是 `packages/ui/src/main/index.ts`。它先按需覆写 `console`，再用 `minimist` 解析命令行，取出 `--mode` 分发到不同「角色」`packages/ui/src/main/index.ts:23-29`。除若干供内部子进程使用的 mode（`geekAutoStartWithBossMain`、`downloadDependenciesForInit`、`launchBossZhipinLoginPageWithPreloadExtension`、`launchBossSite`、`readNoReplyAutoReminderMain`、`launchDaemon`）外，**桌面 UI 主进程**走的是 `default` 分支：置 `globalThis.GEEKGEEKRUN_PROCESS_ROLE = 'ui'`、`await launchDaemon()`、再动态 `import` 并调用 `openSettingWindow()` `packages/ui/src/main/index.ts:85-91`。分发全貌见 [2 架构](#sec-2)；`launchDaemon` 属 [11 守护进程与 IPC](#sec-11)。

主进程职责可归为四类：**窗口生命周期**（本节 12.1–12.4）、**桌面集成横切工具**（12.5：截图 / 日志 / 命令 / 埋点）、**与守护进程握手**（12.2 尾部，详见 [11](#sec-11)）、以及**拉起业务子进程**（`childProcess.spawn(..., '--mode=...')`，散落在若干窗口模块里，业务归 [6](#sec-6)/[7](#sec-7)）。

> **注 —— 无处理分支的 mode 会静默落入 UI**：`switch (runMode)` 没有为「未知 mode」单设错误分支；任何不认识的 `--mode` 值都会命中 `default` 而启动完整桌面 UI `packages/ui/src/main/index.ts:29-91`。这是刻意设计（无参启动即 UI），但也意味着拼错的 mode 不会报错。

#### 窗口清单

主进程共定义 9 个 `BrowserWindow` 工厂，全部位于 `packages/ui/src/main/window/`。除主窗口外，其余 8 个都是「模态子窗口」或「置顶辅助窗口」，通过 IPC 或 feature 包装函数按需拉起，并各自持有一个模块级单例引用（`export let xxxWindow`），关闭时置回 `null`。

| 窗口（单例变量） | 创建函数 `路径:行` | 渲染页面 / 路由 | 触发入口 |
|---|---|---|---|
| `mainWindow` | `createMainWindow` `window/mainWindow.ts:7` | 根路由（设置主界面，无 hash） | `openSettingWindow()` whenReady `flow/OPEN_SETTING_WINDOW/index.ts:33`；macOS `activate` 无窗时重建 `:43` |
| `llmConfigWindow` | `createLlmConfigWindow` `window/llmConfigWindow.ts:5` | `#/llmConfig` | IPC `llm-config`（mainWindow 模态子窗口）`ipc/index.ts:417` → [8](#sec-8) |
| `resumeEditorWindow` | `createResumeEditorWindow` `window/resumeEditorWindow.ts:5` | `#/resumeEditor` | IPC `resume-edit`（模态）`ipc/index.ts:439` |
| `commonJobConditionConfigWindow` | `createCommonJobConditionConfigWindow` `window/commonJobConditionConfigWindow.ts:6` | `#/commonJobConditionConfig` | `waitForCommonJobConditionDone()` `features/common-job-condition.ts:6` ← IPC `common-job-condition-config` → [9](#sec-9) |
| `cookieAssistantWindow` | `createCookieAssistantWindow` `window/cookieAssistantWindow.ts:10` | `#/cookieAssistant` | `loginWithCookieAssistant()` `features/login-with-cookie-assistant.ts:4` ← IPC `login-with-cookie-assistant` → [6](#sec-6) |
| `browserAssistantWindow` | `createBrowserAssistantWindow` `window/browserAssistantWindow.ts:21` | `#/browserAssistant` 或 `#/browserAutoFind`（`autoFind`） | `configWithBrowserAssistant()` `features/config-with-browser-assistant.ts:7`（多处调用）→ [7](#sec-7) |
| `browserDownloadProgressWindow` | `createBrowserDownloadProgressWindow` `window/browserDownloadProgressWindow.ts:22` | `#/browserDownloadProgress` | `openBrowserDownloadWindow()` `features/open-browser-download-window.ts:7`（常为 browserAssistant 的模态子窗口）→ [7](#sec-7) |
| `firstLaunchNoticeWindow` | `createFirstLaunchNoticeWindow` `window/firstLaunchNoticeWindow.ts:5` | `#/first-run-readme` | `waitForUserApproveAgreement()` `features/first-launch-notice-window.ts:24` ← IPC `pre-enter-setting-ui`（首启且标志缺失） |
| `readNoReplyReminderLlmMockWindow` | `createReadNoReplyReminderLlmMockWindow` `window/readNoReplyReminderLlmMockWindow.ts:6` | `#/readNoReplyReminderLlmMock?<autoReminderConfig>` | IPC `test-llm-config-effect`（模态）`ipc/index.ts:509` → [5](#sec-5) |

所有窗口的 `webPreferences` 一致：`preload: path.join(__dirname, '../preload/index.js')`、`sandbox: false`；页面加载遵循同一「开发用 `ELECTRON_RENDERER_URL`、生产用 `file://.../renderer/index.html`」的二分逻辑（见各 `window/*.ts` 的 load 分支，例如 `window/mainWindow.ts:44-48`）。preload 桥的能力见 [11](#sec-11)，路由背后的 Vue 页面见 [13](#sec-13)。

**Sources:** `packages/ui/src/main/index.ts:23-91`, `packages/ui/src/main/window/mainWindow.ts:7-48`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:417-599`, `packages/ui/src/main/features/common-job-condition.ts:6-28`, `packages/ui/src/main/features/login-with-cookie-assistant.ts:4-23`, `packages/ui/src/main/features/config-with-browser-assistant.ts:7-26`, `packages/ui/src/main/features/open-browser-download-window.ts:7-28`, `packages/ui/src/main/features/first-launch-notice-window.ts:24-42`

#### 窗口体系图

```mermaid
graph TB
    Entry["openSettingWindow()<br/>flow/OPEN_SETTING_WINDOW/index.ts"]

    subgraph "主界面 / Main"
        Main["mainWindow<br/>window/mainWindow.ts"]
    end

    subgraph "配置类模态子窗口 / Config (modal)"
        Llm["llmConfigWindow<br/>window/llmConfigWindow.ts"]
        Resume["resumeEditorWindow<br/>window/resumeEditorWindow.ts"]
        Cjc["commonJobConditionConfigWindow<br/>window/commonJobConditionConfigWindow.ts"]
    end

    subgraph "浏览器与登录辅助 / Browser & Login"
        BrowserAsst["browserAssistantWindow<br/>window/browserAssistantWindow.ts"]
        Download["browserDownloadProgressWindow<br/>window/browserDownloadProgressWindow.ts"]
        Cookie["cookieAssistantWindow<br/>window/cookieAssistantWindow.ts"]
    end

    subgraph "提示与测试 / Notice & Test"
        FirstRun["firstLaunchNoticeWindow<br/>window/firstLaunchNoticeWindow.ts"]
        LlmMock["readNoReplyReminderLlmMockWindow<br/>window/readNoReplyReminderLlmMockWindow.ts"]
    end

    Entry -->|"createMainWindow()"| Main
    Main -->|"IPC: llm-config"| Llm
    Main -->|"IPC: resume-edit"| Resume
    Main -->|"IPC: common-job-condition-config"| Cjc
    Main -->|"IPC: config-with-browser-assistant"| BrowserAsst
    Main -->|"IPC: login-with-cookie-assistant"| Cookie
    Main -->|"IPC: test-llm-config-effect"| LlmMock
    Main -->|"IPC: pre-enter-setting-ui"| FirstRun
    BrowserAsst -->|"download-browser-with-downloader"| Download
    Cookie -.->|"autoFind 无浏览器时"| BrowserAsst
```

**Sources:** `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:33`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:417-599`, `packages/ui/src/main/window/browserAssistantWindow.ts:92-100`, `packages/ui/src/main/window/cookieAssistantWindow.ts:58-73`

---

<a id="sec-12-2"></a>

### 12.2 设置主窗口与应用菜单

#### 设置窗口编排 `openSettingWindow()`

`openSettingWindow()` 是桌面模式的编排中枢：抢单实例锁、等 `app.whenReady()`、创建主窗口、装配 IPC、注册全局快捷键、并与守护进程握手 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:10-91`。它在 `default` 分支中被动态 import 调用（12.1）。逐行细节见下方 [12.6 逐行解读](#sec-12-6)。

`createMainWindow()` 负责主窗口本身 `packages/ui/src/main/window/mainWindow.ts:7-62`：固定 `1280×720`、`minWidth: 1280`、带边框、`autoHideMenuBar: true`、初始 `show: false` 等到 `ready-to-show` 再显示 `:9-29`。它做了三件主窗口独有的事：

1. **外链外开**：`setWindowOpenHandler` 拦截 `window.open`，一律 `shell.openExternal(details.url)` 后 `return { action: 'deny' }`，即所有站外链接交给系统浏览器而非新开 Electron 窗口 `packages/ui/src/main/window/mainWindow.ts:37-40`。
2. **开发期自动开 DevTools**：`NODE_ENV === 'development'` 时 `ready-to-show` 后延迟 500ms 调 `openDevTools(mainWindow)` `packages/ui/src/main/window/mainWindow.ts:30-35`。
3. **转发守护消息**：监听 `daemonEE` 上的 `worker-to-gui-message`，原样 `mainWindow.webContents.send(...)` 转发给渲染进程 `packages/ui/src/main/window/mainWindow.ts:53-57`；这是「worker 进度 → 主窗口界面」的桥，`daemonEE` 本体归 [11](#sec-11)。

主窗口是唯一在 macOS `activate` 且无窗口时会被重建的窗口 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:40-44`。

```mermaid
sequenceDiagram
    participant Idx as "index.ts (--mode 分发)"
    participant Flow as "openSettingWindow()"
    participant App as "Electron app"
    participant Win as "createMainWindow()"
    participant Daemon as "守护进程 sendToDaemon()"

    Idx->>Flow: "default 分支 (launchDaemon 后)"
    Flow->>App: "requestSingleInstanceLock()"
    Flow->>App: "app.whenReady()"
    App-->>Flow: "ready"
    Flow->>App: "setAppUserModelId('com.electron')"
    Flow->>Win: "createMainWindow()"
    Flow->>App: "initPublicIpc() / initIpc()"
    Flow->>App: "gtag('ui_ready')"
    Flow->>Daemon: "ping (needCallback)"
    Flow->>Daemon: "user-process-register (needCallback)"
```

**Sources:** `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:10-91`, `packages/ui/src/main/window/mainWindow.ts:7-62`

#### 应用菜单 `app-menu.ts`

应用菜单在 `openSettingWindow` 里以**副作用 import** `import './app-menu'` 装配 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:4`——模块被求值时便执行 `Menu.buildFromTemplate(template)` 与 `Menu.setApplicationMenu(menu)` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/app-menu.ts:63-64`，无导出函数。

菜单模板按平台分三段 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/app-menu.ts:6-62`：

- **App 菜单（仅 macOS）**：`about / services / hide / hideOthers / unhide / quit` 等标准 role，通过 `isMac ? [...] : []` 条件展开 `:8-25`。
- **Edit 菜单**：`undo / redo / cut / copy / paste`，macOS 额外含 `pasteAndMatchStyle / delete / selectAll` 与 `Speech`（`startSpeaking / stopSpeaking`）子菜单，非 macOS 只保留 `delete / selectAll` `:26-49`。
- **Help 菜单**：唯一的自定义项「为当前窗口打开调试工具」，快捷键 `CommandOrControl+Shift+I`，`click(_, win) { openDevTools(win) }` 对当前聚焦窗口开 DevTools `:50-61`（`openDevTools` 见 12.5）。

> **注 —— Help 用 `role` 而非 `label`，且首字母大写**：Help 菜单写作 `{ role: 'Help', submenu: [...] }` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/app-menu.ts:50-51`。Electron 标准的帮助 role 是小写 `'help'`；此处大写 `'Help'` 并不是文档化的 role 值，其「把菜单放到系统帮助位置」的语义未必生效，实际更像是被当作普通标签渲染。功能（点击开 DevTools）不受影响，但归类行为存疑。

> **注 —— Edit 菜单尾部多一个分隔符**：`Edit.submenu` 在平台条件块之后又追加了一个 `{ type: 'separator' }` `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/app-menu.ts:47`，使菜单底部出现一条悬空分隔线。纯属观感问题，不影响功能。

**Sources:** `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/app-menu.ts:1-64`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:4`, `packages/ui/src/main/commands/index.ts:3-5`

---

<a id="sec-12-3"></a>

### 12.3 自动更新检查（GitHub Releases 轮询）

#### 目的与范围

`features/updater.ts` 提供一个**纯查询式**的版本检查器 `checkUpdateForUi()`，被 IPC `check-update` 调用后把结果返给渲染进程 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:542-545`。它请求 GitHub Releases API `https://api.github.com/repos/geekgeekrun/geekgeekrun/releases` `packages/ui/src/main/features/updater.ts:8`，用带 `Accept: application/vnd.github+json`、`X-GitHub-Api-Version: 2022-11-28` 头的 `fetch` 拉取列表 `:57-72`。

比较逻辑：取第一个 `!draft && !prerelease` 的 release `:78`，把 `tag_name` 去掉 `^(ui-v)` 前缀得到版本号 `:82`，再用 `semver.gt(availableReleaseVersion, packageJson.version)` 判断是否更新 `:83-85`。命中则按平台挑选安装包资产并返回 `NewReleaseInfo`（版本号、release 页 URL、资产下载 URL、资产名、release note）`:88-100`，否则返回 `null`。

平台资产筛选 `findTargetAsset()` `packages/ui/src/main/features/updater.ts:23-52`：`win32` 取 `.exe`、`darwin` 取 `.dmg`、`linux` 取 `.deb`；若过滤后恰好 1 个直接返回，多个时**仅 darwin** 会按 `_${os.arch()}` 再筛 `:48-51`。

埋点：`fetch` 异常上报 `check_update_error`，命中更新上报 `update_found`（含 `currentVersion` / `newVersion`）`packages/ui/src/main/features/updater.ts:74,89-92`。

> **注 —— 并非 electron-updater**：尽管本模块承担「自动更新」职责，它**不使用** `electron-updater` 的 `autoUpdater`，既不下载也不安装，只返回「有无新版本 + 下载链接」，后续下载 / 安装动作由渲染进程与用户手动完成。文档若提到 electron-updater，应以此实现为准。

> **注 —— 多安装包时 win32/linux 会漏报更新**：`findTargetAsset` 中 `targetAsset` 只在 `os.platform() === 'darwin'` 分支被赋值 `packages/ui/src/main/features/updater.ts:47-51`。当某个 release 在 Windows/Linux 平台匹配到**多个**同后缀资产（`.exe`/`.deb` 数量 > 1）时，`targetAsset` 保持 `undefined`，函数返回 `null`，即「有新版本却报告无更新」。单资产（当前常态）不受影响，属潜在边界缺陷。

**Sources:** `packages/ui/src/main/features/updater.ts:1-103`, `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:542-545`

---

<a id="sec-12-4"></a>

### 12.4 首次启动提示与其它辅助窗口

#### 首次启动提示

首启协议门槛由 `features/first-launch-notice-window.ts` 把守 `packages/ui/src/main/features/first-launch-notice-window.ts:1-42`。标志文件 `~/.geekgeekrun/storage/ui-first-launch-notice-flag` 存在与否决定是否弹窗 `:12-19`；`createFirstLaunchNoticeApproveFlag()` 会先 `ensureStorageFileExist()` 再把 `buildInfo.version` 写入标志文件 `:20-23`。

`waitForUserApproveAgreement()` 用 Promise 包裹交互 `:24-42`：`createFirstLaunchNoticeWindow(...)` 弹出 `#/first-run-readme`，`ipcMain.once('first-launch-notice-approve', handler)` 收到同意后置 `processDone` 并关窗；窗口 `closed` 时若 `processDone` 为真则 `resolve(true)`，否则 `reject(USER_CANCELLED)`。调用方 `pre-enter-setting-ui` 捕获拒绝后 `app.exit(0)`——即用户不同意条款则直接退出 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:565-578`。

这一「Promise 包裹一次性 IPC + `closed` 收尾」的模式，是本项目模态窗口的**统一惯用法**——`login-with-cookie-assistant`（`cookie-saved`）、`config-with-browser-assistant`（`browser-config-saved`）、`common-job-condition`（`common-job-condition-config-done`）、`open-browser-download-window`（`browser-download-done`）无一例外 `packages/ui/src/main/features/login-with-cookie-assistant.ts:4-23`、`packages/ui/src/main/features/config-with-browser-assistant.ts:7-26`、`packages/ui/src/main/features/common-job-condition.ts:6-28`、`packages/ui/src/main/features/open-browser-download-window.ts:7-28`。

**Sources:** `packages/ui/src/main/features/first-launch-notice-window.ts:1-42`, `packages/ui/src/main/features/login-with-cookie-assistant.ts:1-23`, `packages/ui/src/main/features/config-with-browser-assistant.ts:1-26`, `packages/ui/src/main/features/common-job-condition.ts:1-28`, `packages/ui/src/main/features/open-browser-download-window.ts:1-28`

#### 简单展示型窗口

三个窗口只是「加载路由 + 单例引用 + 关闭置空」的薄壳，逻辑几乎相同：

- **`llmConfigWindow`**：`576×410`、不可缩放、模态 `#/llmConfig`；已存在则 `.show()` 复用；保存由 IPC `save-llm-config` → `writeConfigFile('llm.json')` 完成（在 IPC 层，不在窗口模块）`packages/ui/src/main/window/llmConfigWindow.ts:5-45`、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:417-437`。业务见 [8](#sec-8)。
- **`resumeEditorWindow`**：`960×720`、可缩放 `#/resumeEditor`；保存经 IPC `save-resume-content` 写入 `resumes.json` `packages/ui/src/main/window/resumeEditorWindow.ts:5-45`、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:439-464`。
- **`firstLaunchNoticeWindow`**：`960` 宽、`maxWidth: 960`、`minHeight: 320`、可缩放 `#/first-run-readme` `packages/ui/src/main/window/firstLaunchNoticeWindow.ts:5-43`。

`commonJobConditionConfigWindow` 略特殊：它在**窗口模块内部**直接注册 `ipcMain.handle('save-common-job-condition-config', ...)`，落盘后自关，并在 `closed` 时 `removeHandler` `packages/ui/src/main/window/commonJobConditionConfigWindow.ts:47-53`。配置语义见 [9](#sec-9)。

> **注 —— `commonJobConditionConfigWindow` 单例判断后未 `return`**：函数开头 `if (commonJobConditionConfigWindow) { commonJobConditionConfigWindow.show() }` 之后并未提前返回，而是继续用 `new BrowserWindow(...)` 覆盖同一变量 `packages/ui/src/main/window/commonJobConditionConfigWindow.ts:10-13`。`llmConfigWindow` / `resumeEditorWindow` / `cookieAssistantWindow` 等同样是「`show()` 后仍新建」`packages/ui/src/main/window/llmConfigWindow.ts:9-12`。因这些窗口都以模态方式打开、旧引用会被覆盖，实践中少见叠窗，但该单例保护并不严密。

#### 联调 Mock 窗口 `readNoReplyReminderLlmMockWindow`

它是唯一**用查询参数（而非 hash 之后的路由）传初始态**的窗口：以 `new URL(... '#/readNoReplyReminderLlmMock')` 为基，把 `autoReminderConfig` 的每个键值 `searchParams.append(k, v)` 后再 `loadURL(String(urlObj))` `packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts:34-46`。`600×800`、不可缩放、模态，由 IPC `test-llm-config-effect` 拉起，用于「已读不回」提醒的 LLM 效果试跑，关联的 `request-llm-for-test` / `get-llm-config-for-test` 处理器在窗口 `closed` 时清理 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:509-541`。业务详见 [5](#sec-5)。

#### 承载子进程的辅助窗口（骨架）

`cookieAssistantWindow`、`browserAssistantWindow`、`browserDownloadProgressWindow` 三者除窗口外还各自 `childProcess.spawn` 一个 `--mode=...` 子进程，并用 `JSONStream` 解析子进程 fd3 上的消息流，选择性转发给渲染进程：

- `cookieAssistantWindow`（`960×720`，短暂 `setAlwaysOnTop(true)→focus()→setAlwaysOnTop(false)` 抢焦点 `packages/ui/src/main/window/cookieAssistantWindow.ts:30-32`）拉起 `--mode=launchBossZhipinLoginPageWithPreloadExtension`，转发 `BOSS_ZHIPIN_COOKIE_COLLECTED`，退出时补发 `BOSS_ZHIPIN_LOGIN_PAGE_CLOSED` `packages/ui/src/main/window/cookieAssistantWindow.ts:52-134`。Cookie 采集业务见 [6](#sec-6)。
- `browserAssistantWindow`（`800×400`）用一个局部 `registerHandleWithWindow` 帮手注册四个「随窗口关闭而 `removeHandler`」的 IPC：`get-any-available-puppeteer-executable`、`get-last-used-and-available-browser`、`save-last-used-and-available-browser-info`、`download-browser-with-downloader`（后者转手打开下载进度窗）`packages/ui/src/main/window/browserAssistantWindow.ts:12-19,68-100`。
- `browserDownloadProgressWindow`（`600×200`）拉起 `--mode=downloadDependenciesForInit`，转发 `NEED_RESETUP_DEPENDENCIES` / `PUPPETEER_DOWNLOAD_PROGRESS`；子进程退出且 `computeExecutablePath` 指向的可执行文件存在（`buildId = EXPECT_CHROMIUM_BUILD_ID`，`cacheDir` 见 12.5）时 `resolve` 路径 `packages/ui/src/main/window/browserDownloadProgressWindow.ts:22-125`。下载业务见 [7](#sec-7)。

这三者的**子进程协议与业务语义**属 [6](#sec-6)/[7](#sec-7)，本节只登记它们作为窗口的存在与骨架。

**Sources:** `packages/ui/src/main/window/llmConfigWindow.ts:1-45`, `packages/ui/src/main/window/resumeEditorWindow.ts:1-45`, `packages/ui/src/main/window/commonJobConditionConfigWindow.ts:1-56`, `packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts:1-52`, `packages/ui/src/main/window/cookieAssistantWindow.ts:1-137`, `packages/ui/src/main/window/browserAssistantWindow.ts:1-103`, `packages/ui/src/main/window/browserDownloadProgressWindow.ts:1-126`

---

<a id="sec-12-5"></a>

### 12.5 桌面集成工具（截图 / console 覆写 / 命令 / GA 埋点）

#### `console` 覆写与日志落盘

`utils/overrideConsole.ts` 把 `console.log/warn/error` 各替换为「原样输出 + 追加写文件」的版本 `packages/ui/src/main/utils/overrideConsole.ts:6-75`。日志目录 `~/.geekgeekrun/log/`（不存在则递归创建），分别追加写 `log.log` / `warn.log` / `error.log`，每行前缀 `YYYY-MM-DD HH:mm:ss.SSS [level][PID=<pid>]`，参数逐个 `JSON.stringify`（失败则降级为错误串）`:11-74`。它在 `index.ts` 顶部按开关启用：`isUiDev`（`NODE_ENV === 'development'`）或 `GEEKGEEKRUN_ENABLE_LOG_TO_FILE === '1'` 时调用 `packages/ui/src/main/index.ts:7-11`。

> **注 —— `console.error` 的行首标签误写为 `[warn]`**：`console.error` 覆写里 `lineHead` 拼的是 `[warn]` 而非 `[error]` `packages/ui/src/main/utils/overrideConsole.ts:60`（`console.warn` 的第 44 行也是 `[warn]`，正确）。内容仍写入 `error.log`，只是行内标签会把 error 误标成 warn，排障时易混淆。属复制粘贴遗留 bug。

#### 命令 `commands/index.ts`

命令模块目前只有一个导出 `openDevTools(win)`，实现即 `win.webContents.openDevTools()` `packages/ui/src/main/commands/index.ts:1-6`。它被应用菜单的 Help 项（12.2）和主窗口开发期自动开 DevTools（12.2）共用。

#### 管道写入帮手 `flow/utils/pipe.ts`

`pipeWriteRegardlessError(pipe, chunk, option)` 是向子进程 fd3 写指令时的容错帮手 `packages/ui/src/main/flow/utils/pipe.ts:5-21`：用一个模块级 `WeakSet` 去重，为每个流只挂一次「吞掉 error」的监听器，再 `pipe.write(...)` 并在回调里记录写错误。它用于如 `open-site-with-boss-cookie` 向子进程发 `NEW_WINDOW` 指令等场景 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts:404-410`，目的是让子进程管道意外断裂时主进程不至崩溃。

#### 页面截图 `utils/screenshot.ts`

`pushCurrentPageScreenshot(page)` 把当前 Puppeteer 页面截成 `jpeg`（`quality: 60`、`encoding: 'base64'`、`fullPage: false`），封成 `data:image/jpeg;base64,...` 经 `sendToDaemon({ type: 'worker-screenshot', ... })` 上报，供主窗口显示 worker 实时画面 `packages/ui/src/main/utils/screenshot.ts:6-35`。`PeriodPushCurrentPageScreenshotPlugin` 是个 tapable 插件，在 `pageGotten` 钩子里以 `SCREENSHOT_INTERVAL_MS = 2500`（毫秒）自递归定时截图，遇 `checkShouldExit()` 为真或页面已关则停 `packages/ui/src/main/utils/screenshot.ts:37-66`。

> **注 —— 截图插件是死代码（当前未启用）**：`PeriodPushCurrentPageScreenshotPlugin` 的注册在自动开聊主流程里被**注释掉**了——`// new PeriodPushCurrentPageScreenshotPlugin().apply(hooks)` `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:45`（对照相邻的 `new GtagPlugin().apply(hooks)` `:44` 是启用的）。全仓无其它 `.apply(...)` 调用点，故 `worker-screenshot` 消息实际从不产生，主窗口的 worker 截图通道处于「有实现、无数据」状态。改动截图相关功能前需先解除该注释。

#### GA 埋点（GA4 Measurement Protocol）

埋点分三层：

- **`gtag/index.ts`** —— 默认导出 `gtag(name, params)` `packages/ui/src/main/utils/gtag/index.ts:64-81`：合并公共参数 `getCommonParams()`（`app_version` / `app_build_hash` / `os_info` / 时间戳 `t`，取自 `build-info.json` 与 `os`）`:55-62`，删除值为 `null/undefined` 的键，动态 `import('./Analytics')` 后 `fireEvent(name.replace(/-/g, '_'), params)`——即事件名里的 `-` 统一转 `_`。事件名类型用递归模板字面量类型 `ValidString<T>` 在**编译期**约束为「小写字母开头、以小写/数字结尾、仅含 `[a-z0-9_]`」`:4-53`。另有 `gtagPageView` / `gtagApplicationError` 两个辅助 `:84-106`。
- **`gtag/Analytics.ts`** —— GA4 Measurement Protocol 客户端 `packages/ui/src/main/utils/gtag/Analytics.ts:19-101`：`client_id` 用 `node-machine-id` 的 `machineId()`（机器级稳定标识）`:28-30`；会话 30 分钟无活动即新建，`sessionData` 仅存内存 `:34-58`；`fireEvent` 向 `https://www.google-analytics.com/mp/collect` POST 事件，开发期（`NODE_ENV === 'development'`）改用 `/debug/mp/collect` 并打印返回 `:61-98`；模块导出单例 `new Analytics(process.env.NODE_ENV === 'development')` `:101`。发送前 `fireEvent` 还会为缺省参数兜底：无 `session_id` 时取 `getOrCreateSessionId()`（值即当前毫秒时间戳字符串），无 `engagement_time_msec` 时填默认 `DEFAULT_ENGAGEMENT_TIME_MSEC = 100` `packages/ui/src/main/utils/gtag/Analytics.ts:9,50-57,70-72`——这两项是 GA4 Measurement Protocol 的「推荐参数」，只有带 `session_id` 与 `engagement_time_msec` 的事件才会被计入活跃用户与会话时长。
- **`gtag/GtagPlugin.ts`** —— tapable 插件，把自动开聊核心的钩子桥接为埋点事件：`newChatStartup → new_chat_startup`、`jobMarkedAsNotSuit → job_marked_as_not_suit`、`noPositionFoundForCurrentJob`、`noPositionFoundAfterTraverseAllJob`、`encounterEmptyRecommendJobList → encounter_empty_rec_job_list`、`sageTimeEnter/Exit` `packages/ui/src/main/utils/gtag/GtagPlugin.ts:4-40`。它在自动开聊主流程 `new GtagPlugin().apply(hooks)` 启用 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:44`（业务归 [5](#sec-5)）。

`MEASUREMENT_ID` / `API_SECRET` 在源码里是占位符 `<measurement_id>` / `<api_secret>` `packages/ui/src/main/utils/gtag/Analytics.ts:7-8`，**构建期**由 `electron.vite.config.ts` 的 `unplugin-replace` 用环境变量 `VITE_APP_GTAG_MEASUREMENT_ID` / `VITE_APP_GTAG_API_SECRET` 替换 `packages/ui/electron.vite.config.ts:18-32`。

> **注 —— `gtagPageView` 引用浏览器全局，非主进程可用**：`gtagPageView` 默认参数用了 `document?.title` 与 `location.href` `packages/ui/src/main/utils/gtag/index.ts:84-95`。这些是渲染进程/浏览器环境的全局，主进程无 `document`/`location`（`location` 未加可选链，若在主进程调用会抛错）。该辅助面向 renderer 语境，主进程侧应只用默认导出的 `gtag(...)`。

#### 缓存目录常量 `constant.ts`

`constant.ts` 只导出一个常量 `cacheDir = path.join(os.homedir(), '.geekgeekrun', 'cache')` `packages/ui/src/main/constant.ts:1-4`，被 `browserDownloadProgressWindow` 用作 `computeExecutablePath` 的 `cacheDir`（12.4）。浏览器缓存与下载语义见 [7](#sec-7)。

**Sources:** `packages/ui/src/main/utils/overrideConsole.ts:1-75`, `packages/ui/src/main/index.ts:7-11`, `packages/ui/src/main/commands/index.ts:1-6`, `packages/ui/src/main/flow/utils/pipe.ts:1-21`, `packages/ui/src/main/utils/screenshot.ts:1-66`, `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:44-45`, `packages/ui/src/main/utils/gtag/index.ts:1-106`, `packages/ui/src/main/utils/gtag/Analytics.ts:1-101`, `packages/ui/src/main/utils/gtag/GtagPlugin.ts:1-40`, `packages/ui/electron.vite.config.ts:18-32`, `packages/ui/src/main/constant.ts:1-4`

---

<a id="sec-12-6"></a>

### 12.6 逐行解读：flow/OPEN_SETTING_WINDOW/index.ts

本文件是桌面 UI 的编排入口（91 行），把「单实例锁 → whenReady → 建窗 → 装配 IPC → 全局快捷键 → 守护握手 → 退出清理」串成一条线。以下按源码顺序解读。

**第 1–8 行 —— 导入与副作用装配**

```typescript
1  import { app, BrowserWindow, ipcMain, globalShortcut } from 'electron'
2  import { electronApp, optimizer } from '@electron-toolkit/utils'
3  import { createMainWindow } from '../../window/mainWindow'
4  import './app-menu'
5  import initIpc from './ipc'
6  import gtag from '../../utils/gtag'
7  import initPublicIpc from '../../utils/initPublicIpc'
8  import { sendToDaemon, closeDaemonClient } from './connect-to-daemon'
```

第 4 行 `import './app-menu'` 是**副作用导入**：它没有绑定任何名字，纯粹为了让 `app-menu.ts` 顶层的 `Menu.setApplicationMenu(...)` 在此刻执行（12.2）。`initIpc` / `initPublicIpc` / `sendToDaemon` 属 [11](#sec-11)，此处只是拿来在下方装配。

**第 10–16 行 —— 单实例锁**

```typescript
10  export function openSettingWindow() {
11    // TODO: singleton lock; how can we check if there is another process should run as singleton with arguments?
12    if (!app.requestSingleInstanceLock()) {
13      // TODO: log
14      app.exit(0)
15    }
```

抢不到单实例锁（已有一个 UI 进程在跑）就 `app.exit(0)` 立即退出，保证桌面端单例。作者留的 TODO 点出一个已知局限：当前的单例判断**不区分启动参数**——不同 `--mode` 的进程之间是否也该受此约束，尚无处理。

**第 17–33 行 —— whenReady 后建主窗口**

```typescript
17    const whenReadyPromise = app.whenReady()
...
22    whenReadyPromise.then(() => {
23      electronApp.setAppUserModelId('com.electron')
...
29      app.on('browser-window-created', (_, window) => {
30        optimizer.watchWindowShortcuts(window)
31      })
32
33      createMainWindow()
```

`whenReadyPromise` 只 `await` 一次、复用于多个 `.then`，避免重复等待。`setAppUserModelId('com.electron')` 设定 Windows 任务栏聚合 ID；`optimizer.watchWindowShortcuts` 为每个新建窗口统一处理开发/生产下的快捷键（F12 开 DevTools、生产屏蔽 Ctrl+R）。随后 `createMainWindow()` 才真正建主窗（12.2）。

**第 35–47 行 —— 装配 IPC、activate 与就绪埋点**

```typescript
36      ipcMain.on('ping', () => console.log('pong'))
37      initPublicIpc()
38      initIpc()
39
40      app.on('activate', function () {
41        if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
42      })
43
46      gtag('ui_ready')
```

`initPublicIpc()` + `initIpc()` 一次性把全部 IPC handler 挂上（内容见 [11](#sec-11)）。`activate` 是 macOS 惯例：点 Dock 图标且无窗口时重建主窗。`gtag('ui_ready')` 上报 UI 就绪（12.5）。注意这些都在 `whenReady().then` 内，确保 Electron 初始化完成后才执行。

**第 52–54 行 —— 全部窗口关闭即退出**

```typescript
52    app.on('window-all-closed', () => {
53      app.quit()
54    })
```

与 Electron 官方模板「macOS 上保留应用」的写法不同，这里**任何平台**关完所有窗口都 `app.quit()`；注释虽保留了 macOS 例外的说明，但代码并未对 `darwin` 做区分。

**第 59–69 行 —— 全局「急停」快捷键**

```typescript
60    whenReadyPromise.then(() => {
62      globalShortcut.register('Command+Option+Shift+/', () => {
63        console.log('Command+Option+Shift+/ is pressed')
64        app.exit(0)
65      })
66      app.once('quit', () => {
67        globalShortcut.unregister('Command+Option+Shift+/')
68      })
69    })
```

注册一个全局快捷键 `Command+Option+Shift+/` 作为「立即退出」急停开关，并在 `quit` 时反注册以免残留。它是**全局**的（应用不在前台也生效），用途是无论卡在哪个窗口都能强杀整个应用。

**第 71–90 行 —— 守护进程握手与退出清理**

```typescript
71    whenReadyPromise.then(async () => {
72      await sendToDaemon({ type: 'ping' }, { needCallback: true })
80      await sendToDaemon({ type: 'user-process-register' }, { needCallback: true })
88    })
89    app.on('window-all-closed', closeDaemonClient)
90    app.on('before-quit', closeDaemonClient)
```

就绪后向守护进程先 `ping`（确认通路）再 `user-process-register`（把自己登记为「用户 UI 进程」），两次都 `needCallback` 等待回执。第 89–90 行在窗口全关或退出前调 `closeDaemonClient` 断开守护连接。握手协议与 `connect-to-daemon` 细节见 [11](#sec-11)。

**整体脉络**：`openSettingWindow()` 是一条「守卫 → 就绪 → 建窗 → 接线 → 兜底」的线性编排。它把**同步的守卫**（单实例锁）放最前，把所有**依赖 Electron 就绪**的动作（建窗、IPC、快捷键、守护握手）统一挂在同一个 `whenReadyPromise` 的多个 `.then` 上，把**退出清理**（`window-all-closed` / `before-quit`）挂在函数体尾部同步注册。它自身不含业务逻辑——真正的窗口行为在 `window/*.ts`（12.2、12.4），IPC 与守护通信在 [11](#sec-11)——本文件只负责把它们按正确时序拼起来。

**Sources:** `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:1-92`

---

<a id="sec-13"></a>

## 13 渲染进程界面（Renderer / Vue UI）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [packages/ui/src/renderer/index.html](packages/ui/src/renderer/index.html)
- [packages/ui/src/renderer/src/main.ts](packages/ui/src/renderer/src/main.ts)
- [packages/ui/src/renderer/src/App.vue](packages/ui/src/renderer/src/App.vue)
- [packages/ui/src/renderer/src/router/index.ts](packages/ui/src/renderer/src/router/index.ts)
- [packages/ui/src/renderer/src/store/index.ts](packages/ui/src/renderer/src/store/index.ts)
- [packages/ui/src/renderer/src/utils/mitt.ts](packages/ui/src/renderer/src/utils/mitt.ts)
- [packages/ui/src/renderer/src/utils/gtag.ts](packages/ui/src/renderer/src/utils/gtag.ts)
- [packages/ui/src/renderer/src/hooks/useBuildInfo.ts](packages/ui/src/renderer/src/hooks/useBuildInfo.ts)
- [packages/ui/src/renderer/src/env.d.ts](packages/ui/src/renderer/src/env.d.ts)
- [packages/ui/src/renderer/auto-imports.d.ts](packages/ui/src/renderer/auto-imports.d.ts)
- [packages/ui/src/renderer/components.d.ts](packages/ui/src/renderer/components.d.ts)
- [packages/ui/src/renderer/src/page/BootstrapSplash/index.vue](packages/ui/src/renderer/src/page/BootstrapSplash/index.vue)
- [packages/ui/src/renderer/src/page/FirstRunReadme/index.vue](packages/ui/src/renderer/src/page/FirstRunReadme/index.vue)
- [packages/ui/src/renderer/src/page/CookieAssistant/index.vue](packages/ui/src/renderer/src/page/CookieAssistant/index.vue)
- [packages/ui/src/renderer/src/page/BrowserAssistant/index.vue](packages/ui/src/renderer/src/page/BrowserAssistant/index.vue)
- [packages/ui/src/renderer/src/page/BrowserAutoFind/index.vue](packages/ui/src/renderer/src/page/BrowserAutoFind/index.vue)
- [packages/ui/src/renderer/src/page/BrowserDownloadProgress/index.vue](packages/ui/src/renderer/src/page/BrowserDownloadProgress/index.vue)
- [packages/ui/src/renderer/src/page/BrowserDownloadProgress/FailMessage.vue](packages/ui/src/renderer/src/page/BrowserDownloadProgress/FailMessage.vue)
- [packages/ui/src/renderer/src/page/LlmConfig/index.vue](packages/ui/src/renderer/src/page/LlmConfig/index.vue)
- [packages/ui/src/renderer/src/page/ResumeEditor/index.vue](packages/ui/src/renderer/src/page/ResumeEditor/index.vue)
- [packages/ui/src/renderer/src/page/ReadNoReplyReminderLlmMock/index.vue](packages/ui/src/renderer/src/page/ReadNoReplyReminderLlmMock/index.vue)
- [packages/ui/src/renderer/src/page/CommonJobConditionConfig/index.vue](packages/ui/src/renderer/src/page/CommonJobConditionConfig/index.vue)
- [packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/index.vue](packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/index.vue)
- [packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/PrepareRun.vue](packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/PrepareRun.vue)
- [packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/RunningStatus.vue](packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/RunningStatus.vue)
- [packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/RunningStatusForReadNoReplyReminder.vue](packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/RunningStatusForReadNoReplyReminder.vue)
- [packages/ui/src/renderer/src/page/MainLayout/index.vue](packages/ui/src/renderer/src/page/MainLayout/index.vue)
- [packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/BossPart.vue](packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/BossPart.vue)
- [packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/GlabalConfigPart.vue](packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/GlabalConfigPart.vue)
- [packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/RunDataRecordPart.vue](packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/RunDataRecordPart.vue)
- [packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue](packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue)
- [packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts](packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts)
- [packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/expectJobFilterTemplateList.ts](packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/expectJobFilterTemplateList.ts)
- [packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/components/CityChooser.vue](packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/components/CityChooser.vue)
- [packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue](packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue)
- [packages/ui/src/renderer/src/page/MainLayout/StartChatRecord.vue](packages/ui/src/renderer/src/page/MainLayout/StartChatRecord.vue)
- [packages/ui/src/renderer/src/page/MainLayout/MarkAsNotSuitRecord.vue](packages/ui/src/renderer/src/page/MainLayout/MarkAsNotSuitRecord.vue)
- [packages/ui/src/renderer/src/page/MainLayout/JobLibrary.vue](packages/ui/src/renderer/src/page/MainLayout/JobLibrary.vue)
- [packages/ui/src/renderer/src/page/MainLayout/BossLibrary.vue](packages/ui/src/renderer/src/page/MainLayout/BossLibrary.vue)
- [packages/ui/src/renderer/src/page/MainLayout/CompanyLibrary.vue](packages/ui/src/renderer/src/page/MainLayout/CompanyLibrary.vue)
- [packages/ui/src/renderer/src/page/MainLayout/TaskManager.vue](packages/ui/src/renderer/src/page/MainLayout/TaskManager.vue)
- [packages/ui/src/renderer/src/features/AnyCombineBossRecommendFilter/index.vue](packages/ui/src/renderer/src/features/AnyCombineBossRecommendFilter/index.vue)
- [packages/ui/src/renderer/src/features/StaticCombineBossRecommendFilter/index.vue](packages/ui/src/renderer/src/features/StaticCombineBossRecommendFilter/index.vue)
- [packages/ui/src/renderer/src/features/JobSourceDragOrderer/index.vue](packages/ui/src/renderer/src/features/JobSourceDragOrderer/index.vue)
- [packages/ui/src/renderer/src/features/FlyingCompanyLogoList/index.vue](packages/ui/src/renderer/src/features/FlyingCompanyLogoList/index.vue)
- [packages/ui/src/renderer/src/features/JobInfoSnapshot/index.vue](packages/ui/src/renderer/src/features/JobInfoSnapshot/index.vue)
- [packages/ui/src/renderer/src/features/JobInfoHistoryList/index.vue](packages/ui/src/renderer/src/features/JobInfoHistoryList/index.vue)
- [packages/ui/src/renderer/src/features/RunningOverlay/index.vue](packages/ui/src/renderer/src/features/RunningOverlay/index.vue)
- [packages/ui/src/renderer/src/features/TaskManager/List.vue](packages/ui/src/renderer/src/features/TaskManager/List.vue)
- [packages/ui/src/renderer/src/features/TaskManager/Item.vue](packages/ui/src/renderer/src/features/TaskManager/Item.vue)
- [packages/ui/src/renderer/src/components/TextDiff.vue](packages/ui/src/renderer/src/components/TextDiff.vue)
- 主进程窗口装载证据：[packages/ui/src/main/window/mainWindow.ts](packages/ui/src/main/window/mainWindow.ts) 等 `*Window.ts`（详见 [#sec-12](#sec-12)）

</details>

本节讲清 `packages/ui` **渲染进程**（Renderer，即用户看到的 Vue 界面）：技术栈与启动链路、`vue-router` 路由如何映射到多个 Electron 宿主窗口、Pinia 全局状态、各页面/分组的职责、可复用特性组件，以及界面与主进程的通信方式。

范围边界：主进程如何**创建**这些窗口（`BrowserWindow`、窗口尺寸/模态/预加载脚本）见 [#sec-12](#sec-12)；`window.electron` 桥接对象与各 IPC 通道的**定义与实现**见 [#sec-11](#sec-11)；electron-vite / UnoCSS / 自动导入的**构建配置**见构建章节（本节仅使用其产物）。业务侧的枚举与实体（`MarkAsNotSuitOp`、`VChatStartupLog` 等）来自数据持久化章节 [#sec-8](#sec-8)；自动开聊/已读不回复聊的核心运行逻辑分别见 [#sec-5](#sec-5)、[#sec-6](#sec-6)；大语言模型请求见 [#sec-9](#sec-9)；共享工具（日期换算、sleep 等）见 [#sec-10](#sec-10)。

本节导览：

- [13.1 渲染进程启动与技术栈](#sec-13-1) —— 挂载链路、element-plus/UnoCSS/自动导入、埋点与构建信息 hook。
- [13.2 路由与多窗口页面映射](#sec-13-2) —— 一张“路由 → 功能 → 宿主窗口”表 + 结构图，交叉引用 [#sec-12](#sec-12)。
- [13.3 Pinia 状态管理](#sec-13-3) —— `useUpdateStore` / `useTaskManagerStore` 两个轮询型 store。
- [13.4 主要页面分组解读](#sec-13-4) —— 引导页、主壳、两大配置页、运行数据页、独立配置窗口。
- [13.5 可复用特性组件](#sec-13-5) —— `features/**` 与 `components/TextDiff`。
- [13.6 渲染进程与主进程通信（简述）](#sec-13-6) —— `electron.ipcRenderer` 三类调用与推送，细节 → [#sec-11](#sec-11)。
- [13.7 逐行解读：src/renderer/src/router/index.ts](#sec-13-7)。

**Sources:** `packages/ui/src/renderer/src/main.ts:1-16`, `packages/ui/src/renderer/src/router/index.ts:1-192`

---

<a id="sec-13-1"></a>

### 13.1 渲染进程启动与技术栈

#### 目的与范围

说明界面从 HTML 入口到 Vue 应用挂载的完整链路，以及全局注入的框架与样式。

#### HTML 入口与内容安全策略

渲染进程的静态入口是 `packages/ui/src/renderer/index.html`：`<head>` 内声明了一条 CSP 元标签，限定 `default-src 'self'`、`script-src 'self'`、`style-src 'self' 'unsafe-inline'`、`img-src 'self' data:` `packages/ui/src/renderer/index.html:7-10`；`<body>` 仅有一个 `#app` 挂载点，并以 `type="module"` 引入 `/src/main.ts` `packages/ui/src/renderer/index.html:13-15`。`'unsafe-inline'` 之所以放开给样式，是因为大量组件用了内联 `:style`；脚本侧则严格限制为同源。

#### 应用挂载链路

`main.ts` 是启动核心：创建 Pinia 实例后，以链式 `createApp(App).use(pinia).use(router).use(ElementPlus).mount('#app')` 完成装配 `packages/ui/src/renderer/src/main.ts:12-13`。这一句同时决定了三件事——全局状态（Pinia）、路由（`vue-router`）、组件库（element-plus 全量注册）都在挂载前就绪。

紧随其后注册了一条主进程 → 渲染进程的全局提示监听：收到 `toast-message` 就调用 element-plus 的 `ElMessage(payload)` 弹出全局消息 `packages/ui/src/renderer/src/main.ts:14-16`，使任何主进程流程都能向界面弹 toast（通道细节 → [#sec-11](#sec-11)）。

全局样式与资源在 `main.ts` 顶部一次性引入：`normalize.css`（样式重置）、项目内 `./style/public.scss`、`element-plus/dist/index.css`、`virtual:uno.css`（UnoCSS 虚拟模块）、`animate.css`（动画类）`packages/ui/src/renderer/src/main.ts:6-10`。UnoCSS 的 presetUno/Attributify 在模板里体现为大量属性式原子类（如 `flex flex-col`、`mt10px`、`w-full`），本节各页面模板即以这种风格书写。

#### 根组件与语言/异步边界

`App.vue` 只做两件事：用 `el-config-provider :locale="zhCn"` 把 element-plus 全局语言设为简体中文 `packages/ui/src/renderer/src/App.vue:1-11`；用 `<Suspense>` 包裹 `<RouterView />` `packages/ui/src/renderer/src/App.vue:2-6`，为路由里大量的异步组件（`() => import(...)`，见 [13.2](#sec-13-2)）提供统一的挂起边界。它在 setup 顶层与 `onMounted` 各打一个埋点 `app_component_before_create` / `app_component_mounted` `packages/ui/src/renderer/src/App.vue:15-18`。

#### 埋点、事件总线、构建信息与类型声明

- **埋点** `gtag.ts`：`gtagRenderer(name, params)` 把事件名与参数（附带屏幕宽高、DPR）通过 `electron.ipcRenderer.send('gtag', ...)` 转发到主进程统一上报，整体裹在 try/catch 里，失败仅 `console.log` 不影响界面 `packages/ui/src/renderer/src/utils/gtag.ts:1-15`。全节几乎每个交互都调用它。
- **事件总线** `mitt.ts`：导出一个全局 `mitt()` 单例 `mittBus` `packages/ui/src/renderer/src/utils/mitt.ts:1-3`，用于跨组件、跨页面的轻量事件（典型：自动开聊配置保存后广播 `auto-start-chat-with-boss-config-saved`，见 [13.4](#sec-13-4)）。
- **构建信息** `useBuildInfo.ts`：从 `common/build-info.json` 读取版本信息，深拷贝后以 `shallowRef` 返回，供左侧栏展示“当前版本” `packages/ui/src/renderer/src/hooks/useBuildInfo.ts:1-9`。
- **类型声明**：`env.d.ts` 引入 `vite/client` 并声明 `*.vue` 模块 `packages/ui/src/renderer/src/env.d.ts:1-8`；`components.d.ts` 由 unplugin-vue-components 生成，仅登记了 `ElButton/ElForm/ElFormItem/ElInput` 与 `RouterLink/RouterView` 等少量全局组件 `packages/ui/src/renderer/components.d.ts:8-17`。

> **注 —— 自动导入声明为空**：`auto-imports.d.ts` 由 unplugin-auto-import 生成，但 `declare global {}` 体为空 `packages/ui/src/renderer/auto-imports.d.ts:7-9`。因此渲染进程里 `ref/computed/onMounted` 等几乎都是**显式** `import ... from 'vue'`（可在本节各页面 script 段落看到），并未依赖自动导入 API；构建侧配置见构建章节。

**Sources:** `packages/ui/src/renderer/index.html:1-17`, `packages/ui/src/renderer/src/main.ts:1-16`, `packages/ui/src/renderer/src/App.vue:1-19`, `packages/ui/src/renderer/src/utils/gtag.ts:1-15`, `packages/ui/src/renderer/src/utils/mitt.ts:1-3`, `packages/ui/src/renderer/src/hooks/useBuildInfo.ts:1-9`, `packages/ui/src/renderer/components.d.ts:1-17`, `packages/ui/src/renderer/auto-imports.d.ts:1-9`

---

<a id="sec-13-2"></a>

### 13.2 路由与多窗口页面映射

#### 目的与范围

`packages/ui` 是**单渲染进程构建、多 BrowserWindow 复用**的架构：所有页面都打包进同一个 `index.html`，主进程为不同用途各开一个窗口，并用 URL hash（`#/xxx`）把该窗口定位到对应路由。本小节给出路由清单与“路由 → 宿主窗口”映射；窗口的创建细节属 [#sec-12](#sec-12)。

#### 路由表与 hash 历史

路由用 `createWebHashHistory()` 创建 `packages/ui/src/renderer/src/router/index.ts:171-174`，这正是主进程能用 `loadURL(... + '#/route')` 精确定位窗口的前提。顶层路由包含：一批独立页面（`/first-run-readme`、`/cookieAssistant`、`/browserAssistant`、`/browserAutoFind`、`/browserDownloadProgress`、`/llmConfig`、`/resumeEditor`、`/readNoReplyReminderLlmMock`、`/commonJobConditionConfig`）、主壳 `/main-layout`（重定向到子路由 `GeekAutoStartChatWithBoss` 并带若干 children）、独立运行窗 `/geekAutoStartChatWithBoss`（含 children），以及根 `/`（`BootstrapSplash`）`packages/ui/src/renderer/src/router/index.ts:5-169`。除根路由外，各路由的 `meta.title` 会在 `afterEach` 中写入 `document.title` `packages/ui/src/renderer/src/router/index.ts:176-190`（逐行解读见 [13.7](#sec-13-7)）。

`/main-layout` 只有它的 children 是**懒加载 + `KeepAlive`**（见 [13.4](#sec-13-4) 主壳），根组件 `BootstrapSplash` 则是唯一被**静态 import** 的页面 `packages/ui/src/renderer/src/router/index.ts:2`，保证首屏无需等待分包。

#### 路由 → 功能 → 宿主窗口

下表把每条路由对应到功能与承载它的主进程窗口（窗口装载证据来自 `packages/ui/src/main/window/*.ts`，创建逻辑 → [#sec-12](#sec-12)）：

| 路由（hash） | 页面组件 | 功能 | 宿主窗口 |
| :--- | :--- | :--- | :--- |
| `/` | `BootstrapSplash/index.vue` | 启动闪屏，预热后跳 `/main-layout` | 主窗口 `mainWindow` |
| `/main-layout` → `/main-layout/GeekAutoStartChatWithBoss` | `MainLayout/index.vue` + children | 应用主壳（左导航 + 内容区） | 主窗口 `mainWindow` |
| `/main-layout/GeekAutoStartChatWithBoss` | `MainLayout/GeekAutoStartChatWithBoss/index.vue` | 自动开聊配置 + 内联运行浮层 | 主窗口 |
| `/main-layout/ReadNoReplyReminder` | `MainLayout/ReadNoReplyReminder.vue` | 已读不回复聊配置 + 内联运行浮层 | 主窗口 |
| `/main-layout/StartChatRecord` | `MainLayout/StartChatRecord.vue` | 开聊记录表 | 主窗口 |
| `/main-layout/MarkAsNotSuitRecord` | `MainLayout/MarkAsNotSuitRecord.vue` | 标记不合适记录表 | 主窗口 |
| `/main-layout/JobLibrary` | `MainLayout/JobLibrary.vue` | 职位库（含快照/变更/线上） | 主窗口 |
| `/main-layout/BossLibrary` | `MainLayout/BossLibrary.vue` | BOSS 库 | 主窗口 |
| `/main-layout/CompanyLibrary` | `MainLayout/CompanyLibrary.vue` | 公司库 | 主窗口 |
| `/main-layout/taskManager` | `MainLayout/TaskManager.vue` | 后台任务列表（导航入口隐藏） | 主窗口 |
| `/first-run-readme` | `FirstRunReadme/index.vue` | 首次使用必读/免责声明 | `firstLaunchNoticeWindow`（`#/first-run-readme` `packages/ui/src/main/window/firstLaunchNoticeWindow.ts:31`） |
| `/cookieAssistant` | `CookieAssistant/index.vue` | BOSS 登录/Cookie 助手 | `cookieAssistantWindow`（`#/cookieAssistant` `packages/ui/src/main/window/cookieAssistantWindow.ts:40`） |
| `/browserAssistant` | `BrowserAssistant/index.vue` | 浏览器可执行文件配置 + FAQ | `browserAssistantWindow`（`#/browserAssistant` `packages/ui/src/main/window/browserAssistantWindow.ts:52`） |
| `/browserAutoFind` | `BrowserAutoFind/index.vue` | 首次自动查找浏览器 | `browserAssistantWindow`（`#/browserAutoFind` `packages/ui/src/main/window/browserAssistantWindow.ts:52-54`） |
| `/browserDownloadProgress` | `BrowserDownloadProgress/index.vue` | 下载 Chrome for Testing 进度 | `browserDownloadProgressWindow`（`#/browserDownloadProgress` `packages/ui/src/main/window/browserDownloadProgressWindow.ts:50`） |
| `/llmConfig` | `LlmConfig/index.vue` | 大语言模型配置 | `llmConfigWindow`（`#/llmConfig` `packages/ui/src/main/window/llmConfigWindow.ts:33`） |
| `/resumeEditor` | `ResumeEditor/index.vue` | 简历编辑 | `resumeEditorWindow`（`#/resumeEditor` `packages/ui/src/main/window/resumeEditorWindow.ts:33`） |
| `/readNoReplyReminderLlmMock` | `ReadNoReplyReminderLlmMock/index.vue` | 复聊话术大模型效果预览 | `readNoReplyReminderLlmMockWindow`（`#/readNoReplyReminderLlmMock` `packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts:36`） |
| `/commonJobConditionConfig` | `CommonJobConditionConfig/index.vue` | 公共职位筛选条件 | `commonJobConditionConfigWindow`（`#/commonJobConditionConfig` `packages/ui/src/main/window/commonJobConditionConfigWindow.ts:35`） |
| `/geekAutoStartChatWithBoss/*` | `GeekAutoStartChatWithBoss/{index,RunningStatus,RunningStatusForReadNoReplyReminder,PrepareRun}.vue` | 独立全屏运行窗（见下方注） | 当前无主进程装载者 |

主窗口 `mainWindow` 装载渲染进程根 URL（无 hash），因此进入 `/` → `/main-layout`，是承载主壳与所有记录/库/内联配置页的窗口 `packages/ui/src/main/window/mainWindow.ts:44-47`。

> **注 —— 独立运行窗 `/geekAutoStartChatWithBoss/*` 当前未接线**：该路由子树（`index.vue` 依 `route.query.flow` 分流 `packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/index.vue:10-28`，以及 `RunningStatus.vue`、`RunningStatusForReadNoReplyReminder.vue`、`PrepareRun.vue`）在当前代码中没有任何进入路径：主进程 `window/` 下无窗口装载 `#/geekAutoStartChatWithBoss`，渲染进程内跳往它的 `router.push({ query:{ flow } })` 均被注释 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue:2161-2164`、`packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:693-696`。现行运行反馈改为在两大配置页**内联** `RunningOverlay` 对话框（见 [13.4](#sec-13-4)、[13.5](#sec-13-5)）。因此这套全屏运行页与 `PrepareRun`（`statusTextMap` 仅两条状态 `packages/ui/src/renderer/src/page/GeekAutoStartChatWithBoss/PrepareRun.vue:11-28`）应视为遗留/待清理流程。

#### 路由与宿主窗口结构图

```mermaid
graph TB
    subgraph MainWin["主窗口 mainWindow（根 URL 无 hash）"]
        Splash["/ 闪屏<br/>BootstrapSplash/index.vue"]
        Layout["/main-layout 主壳<br/>MainLayout/index.vue"]
        Gascwb["…/GeekAutoStartChatWithBoss 自动开聊配置"]
        Rnrr["…/ReadNoReplyReminder 复聊配置"]
        Records["…/StartChatRecord · MarkAsNotSuitRecord"]
        Libs["…/JobLibrary · BossLibrary · CompanyLibrary"]
        TaskMgr["…/taskManager 任务管理（入口隐藏）"]
        Splash --> Layout
        Layout --> Gascwb
        Layout --> Rnrr
        Layout --> Records
        Layout --> Libs
        Layout --> TaskMgr
    end
    subgraph NoticeWin["firstLaunchNoticeWindow"]
        FirstRun["/first-run-readme"]
    end
    subgraph CookieWin["cookieAssistantWindow"]
        Cookie["/cookieAssistant"]
    end
    subgraph BrowserWin["browserAssistantWindow"]
        BAssist["/browserAssistant"]
        BFind["/browserAutoFind"]
    end
    subgraph DownloadWin["browserDownloadProgressWindow"]
        BDown["/browserDownloadProgress"]
    end
    subgraph ConfigWins["独立配置窗口（各自一窗）"]
        Llm["/llmConfig"]
        Resume["/resumeEditor"]
        Cjc["/commonJobConditionConfig"]
        Mock["/readNoReplyReminderLlmMock"]
    end
    subgraph LegacyWin["无装载者（遗留）"]
        LegacyRun["/geekAutoStartChatWithBoss/*"]
    end
```

**Sources:** `packages/ui/src/renderer/src/router/index.ts:1-192`, `packages/ui/src/main/window/mainWindow.ts:44-47`, `packages/ui/src/main/window/cookieAssistantWindow.ts:40`, `packages/ui/src/main/window/browserAssistantWindow.ts:52-54`, `packages/ui/src/main/window/browserDownloadProgressWindow.ts:50`, `packages/ui/src/main/window/llmConfigWindow.ts:33`, `packages/ui/src/main/window/resumeEditorWindow.ts:33`, `packages/ui/src/main/window/commonJobConditionConfigWindow.ts:35`, `packages/ui/src/main/window/readNoReplyReminderLlmMockWindow.ts:36`, `packages/ui/src/main/window/firstLaunchNoticeWindow.ts:31`

---

<a id="sec-13-3"></a>

### 13.3 Pinia 状态管理

#### 目的与范围

渲染进程的全局状态极简——只有 `store/index.ts` 里两个用 setup 语法定义的 store，都是“定时向主进程拉取快照”的轮询型状态。

`useUpdateStore`（id `update`）持有 `availableNewRelease`，内部 `checkUpdate()` 通过 `ipcRenderer.invoke('check-update')` 拉取新版本信息，失败静默兜底为 `null` `packages/ui/src/renderer/src/store/index.ts:6-18`；store 创建即立刻查一次，并以 `setInterval(checkUpdate, 30 * 30 * 1000)`（900 秒）周期性刷新 `packages/ui/src/renderer/src/store/index.ts:18-19`。主壳左下角据此展示“最新版本”与下载/更新按钮（见 [13.4](#sec-13-4)）。

`useTaskManagerStore`（id `taskManager`）持有 `runningTasks`，`getRunningTasks()` 调用 `ipcRenderer.invoke('get-task-manager-list')` 并取 `res.workers` `packages/ui/src/renderer/src/store/index.ts:24-29`；对外暴露的 `getRunningTasks` 实为 `throttle(getRunningTasks, 2000)` 的节流版本，且 `setInterval(throttledGetRunningTasks, 2 * 1000)` 每 2 秒轮询一次 `packages/ui/src/renderer/src/store/index.ts:30-33`。`RunningOverlay`、`TaskManager` 列表、两大配置页都消费这份 `runningTasks`（据它判断是否有同名 worker 在跑，并驱动步骤浮层，见 [13.5](#sec-13-5)）。

> **注 —— store 靠副作用自启轮询**：两个 store 都在工厂函数体里直接 `setInterval` 并立即拉取一次，只要被 `useXxxStore()` 首次调用（Pinia 惰性实例化）就开始永久轮询、无对应清理。主壳因此在 `MainLayout/index.vue` 里显式 `const taskManagerStore = useTaskManagerStore(); void taskManagerStore` 以“仅为触发轮询”的方式实例化它 `packages/ui/src/renderer/src/page/MainLayout/index.vue:94-95`。

**Sources:** `packages/ui/src/renderer/src/store/index.ts:1-34`, `packages/ui/src/renderer/src/page/MainLayout/index.vue:84-95`

---

<a id="sec-13-4"></a>

### 13.4 主要页面分组解读

#### 目的与范围

按“职责/宿主窗口”把页面分成六组：引导与环境准备、应用主壳、两大配置页、运行数据展示页、独立配置窗口。每组只点明职责、关键交互与所触达的 IPC/子组件；通道细节 → [#sec-11](#sec-11)。

#### 引导与环境准备（各自独立窗口）

- **`BootstrapSplash`**：主窗口首屏。`onMounted` 打点后 `sleep(1500)`，`await ipcRenderer.invoke('pre-enter-setting-ui')` 做进入前的环境自检，无论成败最终 `router.replace('/main-layout')` `packages/ui/src/renderer/src/page/BootstrapSplash/index.vue:28-39`；图标带 `animate__bounce` 动画 `packages/ui/src/renderer/src/page/BootstrapSplash/index.vue:5-12`。
- **`FirstRunReadme`**：十条免责/风险声明的必读页，用 `ElCheckboxGroup` 逐条勾选 `packages/ui/src/renderer/src/page/FirstRunReadme/index.vue:10-104`；提交时校验是否勾满 10 条，未读项高亮并提示 `packages/ui/src/renderer/src/page/FirstRunReadme/index.vue:142-161`，通过后 `send('first-launch-notice-approve')`，取消则 `window.close()` `packages/ui/src/renderer/src/page/FirstRunReadme/index.vue:135-159`。
- **`CookieAssistant`**：BOSS 登录助手。“启动浏览器”走 `send('launch-bosszhipin-login-page-with-preload-extension')` `packages/ui/src/renderer/src/page/CookieAssistant/index.vue:183-187`，随后监听 `BOSS_ZHIPIN_COOKIE_COLLECTED` 自动回填 Cookie 文本、`BOSS_ZHIPIN_LOGIN_PAGE_CLOSED` 复位状态 `packages/ui/src/renderer/src/page/CookieAssistant/index.vue:224-235`；表单用 `checkCookieListFormat` 校验 JSON 格式 `packages/ui/src/renderer/src/page/CookieAssistant/index.vue:130-161`，保存经 `invoke('write-storage-file', {...})` 后 `send('cookie-saved')` `packages/ui/src/renderer/src/page/CookieAssistant/index.vue:201-211`；卸载时 `send('kill-bosszhipin-login-page-with-preload-extension')` 清理登录窗 `packages/ui/src/renderer/src/page/CookieAssistant/index.vue:236-243`。
- **`BrowserAssistant`**：浏览器可执行文件配置 + 大段 FAQ。核心动作：`invoke('get-any-available-puppeteer-executable', {...})` 自动检测、`invoke('choose-file', {...})` 手动选择、`invoke('check-executable-file', value)` 作表单校验、`invoke('save-last-used-and-available-browser-info', {...})` 保存并 `send('browser-config-saved')`、`invoke('download-browser-with-downloader')` 触发下载 `packages/ui/src/renderer/src/page/BrowserAssistant/index.vue:243-379`；FAQ 里对支持/不支持的浏览器版本做了详尽枚举，`EXPECT_CHROMIUM_BUILD_ID` 来自 `common/constant` `packages/ui/src/renderer/src/page/BrowserAssistant/index.vue:41-145,209`。
- **`BrowserAutoFind`**：首次运行时自动探测，失败则 `router.replace('/browserAssistant')` 转手动配置、成功则 `send('browser-config-saved')` `packages/ui/src/renderer/src/page/BrowserAutoFind/index.vue:32-51`。
- **`BrowserDownloadProgress`**：监听 `PUPPETEER_DOWNLOAD_PROGRESS` 更新进度条 `packages/ui/src/renderer/src/page/BrowserDownloadProgress/index.vue:34-40`，`invoke('setup-dependencies')` 下载（内置重试 2 次、间隔 5s），成功 `send('browser-download-done', executablePath)`，失败弹 `FailMessage.vue` 让用户重试/取消 `packages/ui/src/renderer/src/page/BrowserDownloadProgress/index.vue:44-99`。浏览器定位/下载归属环境准备子系统（见 [#sec-5](#sec-5)）。

#### 应用主壳 MainLayout + 左侧导航

`MainLayout/index.vue` 是主窗口内容框架：左侧 200px 渐变导航区 + 右侧 `RouterView`。右侧对子路由组件套 `KeepAlive`（`<component :is="Component" />`）以缓存各页状态 `packages/ui/src/renderer/src/page/MainLayout/index.vue:53-59`。左下角展示 `useBuildInfo()` 的当前版本、`useUpdateStore` 的“最新版本”与“从 GitHub 下载/了解更新内容”按钮，以及“项目首页/反馈问题”入口（分别 `send('open-external-link', ...)` / `send('send-feed-back-to-github-issue')`）`packages/ui/src/renderer/src/page/MainLayout/index.vue:12-51,75-92`。

导航分三组（`hr.group-divider` 分隔 `packages/ui/src/renderer/src/page/MainLayout/index.vue:6-10`）：

- **逛 BOSS** `LeftNavBar/BossPart.vue`：`RouterLink` 到“自动开聊”“已读不回自动复聊”（均配 `el-tooltip` 长文说明匹配逻辑），加“编辑登录凭据”（`invoke('login-with-cookie-assistant')`）、“手动逛”（防抖后 `invoke('open-site-with-boss-cookie', { url })`）`packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/BossPart.vue:5-125`。
- **全局设置** `LeftNavBar/GlabalConfigPart.vue`：“公共职位筛选条件”（`invoke('common-job-condition-config')`）、“编辑浏览器偏好”（`invoke('config-with-browser-assistant')`）、“配置大语言模型”（`invoke('llm-config')`）`packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/GlabalConfigPart.vue:54-83`。
- **运行数据** `LeftNavBar/RunDataRecordPart.vue`：到开聊记录/标记不合适记录/职位库/BOSS 库/公司库的 `RouterLink` `packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/RunDataRecordPart.vue:5-9`。

> **注 —— 隐藏的任务管理入口**：主壳里指向 `./TaskManager` 的 `RouterLink` 被 `v-show="false"` 隐藏 `packages/ui/src/renderer/src/page/MainLayout/index.vue:5`，尽管路由与页面都存在（`packages/ui/src/renderer/src/router/index.ts:74-80`）。另外 `MainLayout/index.vue:72` 调用了 `useRouter()` 却未使用返回值，属无副作用的多余调用。

#### 自动开聊配置页（核心，主窗口内）

`MainLayout/GeekAutoStartChatWithBoss/index.vue` 是全节最大的表单页（约 2552 行）。它用一个巨大的 `formContent` ref 承载所有配置：摸鱼模式、职位来源列表、推荐筛选遍历方式、期望/屏蔽公司、城市/薪资/工作经验、职位详情正则、活跃度等，字段默认值集中在 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue:1774-1818`。启动时 `invoke('fetch-config-file-content')` 读回 `boss.json` 等并做大量兼容/迁移填充（如旧字段 `expectJobRegExpStr` 拆分为 name/type/desc 三段）`packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue:1862-2004`。

关键交互：

- 表单校验规则、正则校验、薪资换算、公司/职位模板等逻辑抽到同目录 `common.ts`（正则合法性校验器 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts:71-148`、月薪/总包换算 `:240-274`、公司与屏蔽模板 `:150-198`、`normalizeCommaSplittedStr` `:276-282`），职位详情按职类模板见 `expectJobFilterTemplateList.ts:3-231`。
- “仅保存配置”/“保存并开始求职”两个按钮：都先 `formRef.validate()`，把 `__jobSourceList` 还原成配置结构后 `invoke('save-config-file-from-ui', ...)` 并 `mittBus.emit('auto-start-chat-with-boss-config-saved')`；后者随后 `runningOverlayRef.show()` 并 `invoke('run-geek-auto-start-chat-with-boss')`，捕获 `NEED_TO_CHECK_RUNTIME_DEPENDENCIES` 时回退 `/` 修复 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue:2106-2200`。
- 运行反馈用内联 `RunningOverlay`（`worker-id="geekAutoStartWithBossMain"`）+ 结束/关闭按钮 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue:1682-1712,2089`；`onMounted` 时若任务管理里已有同名 worker，则据其 `runtimeStorage` 复原 `runRecordId` 并展示浮层 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue:2091-2104`。“结束任务”走 `invoke('stop-geek-auto-start-chat-with-boss')` `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue:2374-2383`。
- 复杂子组件：来源拖序 `JobSourceDragOrderer`、两种推荐筛选 `AnyCombineBossRecommendFilter`/`StaticCombineBossRecommendFilter`、城市选择 `CityChooser`（见 [13.5](#sec-13-5)）；组合条件数由 `@geekgeekrun/geek-auto-start-chat-with-boss/combineCalculator.mjs` 计算 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue:1724-1728,1826-1843`。业务字段枚举（`MarkAsNotSuitOp` 等）来自 sqlite-plugin，见 [#sec-8](#sec-8)；开聊运行逻辑见 [#sec-5](#sec-5)。

#### 已读不回复聊配置页（主窗口内）

`MainLayout/ReadNoReplyReminder.vue` 结构与自动开聊页同源：`formContent.autoReminder` 承载开场白/跟进话术来源、跟进间隔与时限、携带上下文条数、模型兜底策略等 `packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:377-426`。它复用自动开聊的“职位类型正则/屏蔽公司正则”做提醒前二次校验（经 `fetch-config-file-content` + `mittBus` 监听 `auto-start-chat-with-boss-config-saved` 保持同步）`packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:428-467`。“开始提醒”前 `checkIsCanRun()` 依次校验简历有效性、LLM 配置、提示词占位符，任一失败弹 `ElMessageBox` 引导修复 `packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:512-608`；通过后同样 `invoke('run-read-no-reply-auto-reminder')` + 内联 `RunningOverlay`（`worker-id="readNoReplyAutoReminderMain"`）`packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:612-697`。相关外部动作：编辑简历/提示词（`invoke('resume-edit')`、`send('no-reply-reminder-prompt-edit', { type })`）、模拟预览（`send('test-llm-config-effect', { autoReminderConfig })`）`packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:733-780`。复聊运行逻辑见 [#sec-6](#sec-6)。

> **注 —— 三道硬闸之外还有一道可继续的「简历不足」软提醒，且整套校验仅在选用 LLM 时才跑**：`checkIsCanRun()` 的简历有效性 / LLM 配置 / 提示词占位符三项任一不过即 `return false` 阻断启动并弹框引导修复 `packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:512-608`。三项通过后，`handleSubmit` 再调 `resume-content-enough-detect`：若简历各段长度相加 < 800 字，弹出的是一个**可继续**的确认框（选「继续运行」仍会启动）`ReadNoReplyReminder.vue:655-671`——软提醒而非硬闸。此外上述全部校验（含软提醒）只在 `rechatContentSource` 或 `openContentSource` 为 `GEMINI_WITH_CHAT_CONTEXT`（任一路径选用 LLM）时执行；纯表情模式直接跳过、无需简历与模型 `ReadNoReplyReminder.vue:646-651`。

> **注 —— 注释掉的开场白兜底选项**：`openLlmFallbackOptions` 与相关枚举导入被整段注释保留 `packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:760-770`，属未启用的死代码。

#### 运行数据展示页（表格族，主窗口内）

五个记录/库页面共用同一套“`ElTable` + `ResizeObserver` 动态 `max-height` + `ElPagination` + 刷新按钮”骨架，仅列定义与取数通道不同：

| 页面 | 取数 IPC | 特有能力 |
| :--- | :--- | :--- |
| `StartChatRecord.vue` | `get-auto-start-chat-record` `:127-130` | 快照抽屉 `JobInfoSnapshot`、`open-site-with-boss-cookie` 看线上 `:170-174` |
| `JobLibrary.vue` | `get-job-library` `:147`；`get-job-history-by-encrypt-id` `:210-213` | 最新快照 + 变更记录对话框 `JobInfoHistoryList` `:96-117` |
| `MarkAsNotSuitRecord.vue` | `get-mark-as-not-suit-record` `:161-164` | 按 `MarkAsNotSuitReason` 分类展示标记原因 `:220-303` |
| `BossLibrary.vue` | `get-boss-library` `:73` | 仅公司/BOSS/身份三列 |
| `CompanyLibrary.vue` | `get-company-library` `:81`；`formatCompanyScale` `:59` | 规模/行业/融资 |

日期用 `@geekgeekrun/utils/date.mjs` 的 `transformUtcDateToLocalDate` 本地化（见 [#sec-10](#sec-10)），实体类型 `VChatStartupLog`/`VMarkAsNotSuitLog`/`JobInfoChangeLog` 来自 sqlite-plugin（见 [#sec-8](#sec-8)）`packages/ui/src/renderer/src/page/MainLayout/StartChatRecord.vue:99-107`、`packages/ui/src/renderer/src/page/MainLayout/JobLibrary.vue:121-129`、`packages/ui/src/renderer/src/page/MainLayout/MarkAsNotSuitRecord.vue:132-140`。`TaskManager.vue` 只是 `features/TaskManager/List.vue` 的薄封装 `packages/ui/src/renderer/src/page/MainLayout/TaskManager.vue:1-8`。

#### 独立配置窗口

- **`LlmConfig`**：管理“服务商-模型”列表与权重，顶部下拉给出各服务商获取 API Secret 的外链，并声明“暂不支持推理模型” `packages/ui/src/renderer/src/page/LlmConfig/index.vue:8-69`；`invoke('save-llm-config', ...)`、`invoke('fetch-config-file-content')`、`send('close-llm-config')`，还会随内容增删 `send('update-window-size', {...})` 自适应窗口高度 `packages/ui/src/renderer/src/page/LlmConfig/index.vue:327-528`。LLM 请求本身见 [#sec-9](#sec-9)。
- **`ResumeEditor`**：编辑作为提示词一部分的简历（姓名/工作年限/期望职位/期望薪资/个人优势/工作经历等）`packages/ui/src/renderer/src/page/ResumeEditor/index.vue:16-63`；`invoke('save-resume-content', ...)`、`invoke('fetch-resume-content')`、`send('close-resume-editor')` `packages/ui/src/renderer/src/page/ResumeEditor/index.vue:406-437`。保存并非无条件落盘：`handleSubmit` 先 `validate()`，再调 `resumeContentEnoughDetect()`——把简历经 `formatResumeJsonToMarkdown` 拼成 Markdown 后判断长度是否 `> 800`，不足则弹 `ElMessageBox.confirm`「简历内容可能不够充足…」，用户选「不，我再改改」即中止保存，确认后才 `invoke('save-resume-content')` `packages/ui/src/renderer/src/page/ResumeEditor/index.vue:409-433`。

> **注 —— 「充足度」与「有效性」是两个不同的简历校验**：`common/utils/resume.ts` 同时导出 `resumeContentEnoughDetect`（Markdown 长度 `> 800`，ResumeEditor 保存时的软提醒）`packages/ui/src/common/utils/resume.ts:89-91` 与 `checkIsResumeContentValid`（要求「至少 1 段项目名 + 至少 1 段工作公司名」非空）`packages/ui/src/common/utils/resume.ts:81-87`；后者才是已读不回页 `checkIsCanRun()` 里「校验简历有效性」所用，二者勿混。
- **`CommonJobConditionConfig`**：把期望公司、屏蔽公司正则、城市/薪资/职位详情等抽成“公共条件”，供两大配置页勾选“使用公共条件”复用；复用 `common.ts` 的模板与校验，保存 `send('common-job-condition-config-done')`、读取 `invoke('fetch-config-file-content')` `packages/ui/src/renderer/src/page/CommonJobConditionConfig/index.vue:712-715`。主进程随后广播 `common-job-condition-config-updated`，两大配置页监听刷新（见 `GeekAutoStartChatWithBoss/index.vue:2392-2403`）。
- **`ReadNoReplyReminderLlmMock`**：以聊天气泡形式预览大模型生成效果，`invoke('get-llm-config-for-test')` 取配置、`invoke('request-llm-for-test', {...})` 逐条请求，并标注每条消息实际使用的模型与 API 地址 `packages/ui/src/renderer/src/page/ReadNoReplyReminderLlmMock/index.vue:44-70,214,249,284`。

**Sources:** `packages/ui/src/renderer/src/page/BootstrapSplash/index.vue:1-41`, `packages/ui/src/renderer/src/page/FirstRunReadme/index.vue:1-231`, `packages/ui/src/renderer/src/page/CookieAssistant/index.vue:1-262`, `packages/ui/src/renderer/src/page/BrowserAssistant/index.vue:203-394`, `packages/ui/src/renderer/src/page/BrowserAutoFind/index.vue:32-53`, `packages/ui/src/renderer/src/page/BrowserDownloadProgress/index.vue:33-100`, `packages/ui/src/renderer/src/page/MainLayout/index.vue:1-96`, `packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/BossPart.vue:1-128`, `packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/GlabalConfigPart.vue:1-87`, `packages/ui/src/renderer/src/page/MainLayout/LeftNavBar/RunDataRecordPart.vue:1-14`, `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue:1716-2455`, `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/common.ts:1-283`, `packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue:353-814`, `packages/ui/src/renderer/src/page/MainLayout/StartChatRecord.vue:99-183`, `packages/ui/src/renderer/src/page/MainLayout/JobLibrary.vue:121-274`, `packages/ui/src/renderer/src/page/MainLayout/MarkAsNotSuitRecord.vue:132-303`, `packages/ui/src/renderer/src/page/MainLayout/BossLibrary.vue:50-114`, `packages/ui/src/renderer/src/page/MainLayout/CompanyLibrary.vue:54-122`, `packages/ui/src/renderer/src/page/LlmConfig/index.vue:1-70,327-528`, `packages/ui/src/renderer/src/page/ResumeEditor/index.vue:1-63,406-437`, `packages/ui/src/renderer/src/page/CommonJobConditionConfig/index.vue:1-80,712-715`, `packages/ui/src/renderer/src/page/ReadNoReplyReminderLlmMock/index.vue:1-70,214-284`

---

<a id="sec-13-5"></a>

### 13.5 可复用特性组件（features / components）

#### 目的与范围

`features/**` 放跨页复用的“业务化”组件，`components/` 放更通用的展示组件。它们大多以 `v-model` 或具名插槽对外，被 [13.4](#sec-13-4) 的页面组合使用。

- **`AnyCombineBossRecommendFilter`**：自由组合筛选。对 `modelValue`（`salaryList/experienceList/degreeList/industryList/scaleList` + 城市）做多选，选项来自 `job-filter-conditions-20241002.json` 与 `job-filter-industry-filter-exemption-20241002.json`，城市走内嵌 `CityChooser` `packages/ui/src/renderer/src/features/AnyCombineBossRecommendFilter/index.vue:132-149`。
- **`StaticCombineBossRecommendFilter`**：固定组合筛选，用 `el-table` 逐行编辑条件并支持上移/下移/删除；`getStaticCombineFilterKey` 计算重复键，`duplicatedMap` 把重复行高亮橙色并提示合并 `packages/ui/src/renderer/src/features/StaticCombineBossRecommendFilter/index.vue:200-280`。
  > **注 —— 字段拼写向后兼容**：构造时对历史数据里误拼的 `scaleList` 就地迁移为 `scale` `packages/ui/src/renderer/src/features/StaticCombineBossRecommendFilter/index.vue:227-233`。
- **`JobSourceDragOrderer`**：基于 `vuedraggable` 的职位来源拖序器，管理“推荐/期望/搜索”三类来源的启用与顺序，搜索类可增删关键词子项并给出空项/重复项提示；来源类型映射到 `JobSource` 枚举用于埋点 `packages/ui/src/renderer/src/features/JobSourceDragOrderer/index.vue:217-293`。
- **`CityChooser`**：城市选择弹窗，`slot` 暴露 `showDialog/clearValue`，支持单选（`el-radio`）/多选（`el-checkbox`）两种模式；城市数据取自 `@geekgeekrun/geek-auto-start-chat-with-boss/cityGroup.mjs`，按拼音首字母分组到 `热门城市` 与 `ABCDE…WXYZ` 标签页 `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/components/CityChooser.vue:167-243`。
- **`RunningOverlay`**：内联“运行步骤”浮层（`el-dialog` 绝对定位覆盖当前页）。它从 `common/prerequisite-step-by-step-check` 取步骤清单，监听主进程 `worker-to-gui-message`（按 `runRecordId` 过滤）实时更新每步 `todo/pending/fulfilled/rejected` 状态，并监听 `worker-exited` 依退出码切换“正常/异常退出”文案；`show/hide` 经 `defineExpose` 供父页调用，任务快照则来自 `useTaskManagerStore().runningTasks` `packages/ui/src/renderer/src/features/RunningOverlay/index.vue:57-213`。
- **`TaskManager/List.vue` + `Item.vue`**：读取 `useTaskManagerStore().runningTasks` 渲染每个 worker 的截图、workerId、状态、重启次数、运行时长、命令行与 PID，`Item` 提供 `invoke('stop-task', workerId)` 结束按钮 `packages/ui/src/renderer/src/features/TaskManager/List.vue:1-18`、`packages/ui/src/renderer/src/features/TaskManager/Item.vue:1-60`。

> **注 —— worker 截图通道当前无数据**：`Item.vue` 用 `<img :src="task.screenshot">` 展示实时画面、以 `task.screenshotAt` 显示截图时刻 `packages/ui/src/renderer/src/features/TaskManager/Item.vue:8,14`，但产出这些字段的周期截图插件 `PeriodPushCurrentPageScreenshotPlugin` 在自动开聊主流程里被注释、从未 `apply`（见 [12.5](#sec-12-5) 的死代码注），故 `task.screenshot` / `task.screenshotAt` 恒为空——上文列出的「截图」字段目前不产生画面。
- **`JobInfoSnapshot`**：只读展示单条职位快照（公司/职位/分类/时间/经验/薪资/描述/BOSS），按 `scene` 决定“开聊时间”还是“标记时间” `packages/ui/src/renderer/src/features/JobInfoSnapshot/index.vue:1-50`。
- **`JobInfoHistoryList`**：职位变更对比表。把历史快照按时间列铺开，允许选定某列作 diff 基准，逐字段用 `TextDiff` 高亮差异，变化行淡黄色底 `packages/ui/src/renderer/src/features/JobInfoHistoryList/index.vue:64-129`。
- **`FlyingCompanyLogoList`**：运行状态页背景的公司 logo“飞入”动画。用 `import.meta.glob('./resources/*.jpg')` 载图，借 `onanimationiteration` 回收/复用 `<img>` 队列并随机变换位置/缩放，营造循环飞入效果 `packages/ui/src/renderer/src/features/FlyingCompanyLogoList/index.vue:20-65`。
- **`components/TextDiff.vue`**：通用文本差异组件，用 `diff` 库的 `diffWords(a, b)`，并把相邻的“新增在前、删除在后”交换顺序以让删除块先渲染，`<del>/<ins>` 分别着色 `packages/ui/src/renderer/src/components/TextDiff.vue:24-32`。

> **注 —— `TextDiff` 的实际位置**：该组件位于 `components/` 而非 `features/`（`packages/ui/src/renderer/src/components/TextDiff.vue`），被 `features/JobInfoHistoryList/index.vue:49` 以相对路径 `../../components/TextDiff.vue` 引用。

**Sources:** `packages/ui/src/renderer/src/features/AnyCombineBossRecommendFilter/index.vue:1-161`, `packages/ui/src/renderer/src/features/StaticCombineBossRecommendFilter/index.vue:1-293`, `packages/ui/src/renderer/src/features/JobSourceDragOrderer/index.vue:1-357`, `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/components/CityChooser.vue:1-244`, `packages/ui/src/renderer/src/features/RunningOverlay/index.vue:1-264`, `packages/ui/src/renderer/src/features/TaskManager/List.vue:1-18`, `packages/ui/src/renderer/src/features/TaskManager/Item.vue:1-60`, `packages/ui/src/renderer/src/features/JobInfoSnapshot/index.vue:1-59`, `packages/ui/src/renderer/src/features/JobInfoHistoryList/index.vue:1-147`, `packages/ui/src/renderer/src/features/FlyingCompanyLogoList/index.vue:1-123`, `packages/ui/src/renderer/src/components/TextDiff.vue:1-55`

---

<a id="sec-13-6"></a>

### 13.6 渲染进程与主进程通信（简述）

#### 目的与范围

概述界面侧使用的通信原语与典型模式；桥接对象 `window.electron` 的暴露方式、各通道的主进程实现属 [#sec-11](#sec-11)。

渲染进程通过全局 `electron.ipcRenderer` 与主进程交互，三类用法在本节页面反复出现：

- **`invoke(channel, payload)` —— 请求/响应（Promise）**：用于取配置、取数据、执行动作，如 `fetch-config-file-content`、`save-config-file-from-ui`、`run-geek-auto-start-chat-with-boss`、`get-auto-start-chat-record`、`get-any-available-puppeteer-executable`、`save-llm-config` 等（散见 [13.4](#sec-13-4)）。
- **`send(channel, payload)` —— 单向通知**：如 `gtag` 埋点上报 `packages/ui/src/renderer/src/utils/gtag.ts:3-11`、`open-external-link`、`first-launch-notice-approve`、`cookie-saved`、`update-window-size` 等。
- **`on/once(channel, handler)` —— 主进程 → 渲染进程推送**：如全局 `toast-message` `packages/ui/src/renderer/src/main.ts:14-16`、登录 Cookie 采集 `BOSS_ZHIPIN_COOKIE_COLLECTED`、浏览器下载进度 `PUPPETEER_DOWNLOAD_PROGRESS`、运行步骤 `worker-to-gui-message` 与 `worker-exited`、公共条件更新 `common-job-condition-config-updated`、要求重查依赖 `need-to-check-runtime-dependencies`。这些监听大多在 `onUnmounted`/`once` 中及时移除（如 `RunningOverlay`、`CookieAssistant`）。

此外，跨组件但**不经过主进程**的渲染进程内部事件走 `mittBus`（[13.1](#sec-13-1)）；跨页面共享的运行/更新状态走 Pinia（[13.3](#sec-13-3)）。

**Sources:** `packages/ui/src/renderer/src/main.ts:14-16`, `packages/ui/src/renderer/src/utils/gtag.ts:1-15`, `packages/ui/src/renderer/src/features/RunningOverlay/index.vue:156-213`, `packages/ui/src/renderer/src/page/CookieAssistant/index.vue:220-243`

---

<a id="sec-13-7"></a>

### 13.7 逐行解读：src/renderer/src/router/index.ts

路由是“单构建、多窗口”架构的枢纽，值得逐段拆解。

**第 1–3 行 —— 依赖与静态首屏**

```typescript
1  import { createRouter, createWebHashHistory, RouteRecordRaw } from 'vue-router'
2  import BootstrapSplash from '@renderer/page/BootstrapSplash/index.vue'
3  import { gtagRenderer } from '@renderer/utils/gtag'
```

只有根组件 `BootstrapSplash` 被**静态**引入（第 2 行），其余页面都在下面用动态 `import()` 懒加载。这样首屏（闪屏）不必等待任何分包即可显示，其它路由则按需分包。`@renderer` 是构建期配置的路径别名（构建章节）。

**第 5–68 行 —— 一批独立页面路由**

```typescript
5   const routes: Array<RouteRecordRaw> = [
6     {
7       path: '/first-run-readme',
8       component: () => import('@renderer/page/FirstRunReadme/index.vue'),
9       meta: {
10        title: '初次使用必读'
11      }
12    },
...
```

从 `/first-run-readme` 到 `/commonJobConditionConfig` 的每条路由都遵循同一模式：动态 `import` + `meta.title`。这些页面各自被一个专属 `BrowserWindow` 以 `#/<path>` 装载（见 [13.2](#sec-13-2) 表），彼此独立、不共享导航。

**第 69–131 行 —— 主壳与嵌套子路由**

```typescript
69    {
70      path: '/main-layout',
71      component: () => import('@renderer/page/MainLayout/index.vue'),
72      redirect: '/main-layout/GeekAutoStartChatWithBoss',
73      children: [
...
```

`/main-layout` 是唯一带 `children` 与 `redirect` 的主路由：进入即重定向到“自动开聊”子页，子路由填入 `MainLayout` 的 `<RouterView>`（并被 `KeepAlive` 缓存）。`taskManager`、两大配置子页、以及五个记录/库子页都挂在这里 `packages/ui/src/renderer/src/router/index.ts:73-130`。

**第 132–169 行 —— 独立运行窗与根路由**

```typescript
132    {
133      path: '/geekAutoStartChatWithBoss',
134      component: () => import('@renderer/page/GeekAutoStartChatWithBoss/index.vue'),
135      children: [ ... ]
136    },
...
162    {
163      path: '/',
164      component: BootstrapSplash,
165      meta: { title: '你的职场大机密' }
166    }
```

`/geekAutoStartChatWithBoss` 及其 children 即 [13.2](#sec-13-2) 注中判定为“当前未接线”的遗留全屏运行流程。根路由 `/` 用静态的 `BootstrapSplash`，且**故意不设 `meta.title`**（下一段的 `afterEach` 会因此落到兜底标题）。

**第 171–190 行 —— 实例化与全局后置守卫**

```typescript
171  const router = createRouter({
172    history: createWebHashHistory(),
173    routes
174  })
175
176  router.afterEach((to, from) => {
177    if (to.meta?.title) {
178      document.title = `${to.meta.title} - GeekGeekRun 牛人快跑`
179    } else {
180      document.title = `GeekGeekRun 牛人快跑`
181    }
182    gtagRenderer('router_path_changed', {
183      from_path: from.fullPath,
184      to_path: to.fullPath
185    })
186    gtagRenderer('page_view', {
187      page_location: location.href,
188      page_title: document.title
189    })
190  })
```

`createWebHashHistory()`（第 172 行）是多窗口定位得以工作的关键——URL 用 `#/xxx` 表达路由，`file://` 打包产物与 dev server 都能直接命中。`afterEach`（第 176–190 行）承担两个横切职责：其一，按 `to.meta.title` 拼出窗口标题，无 title（如根路由）时回退到应用名（第 177–181 行）；其二，每次导航连打两个埋点 `router_path_changed`（带来去路径）与 `page_view`（带 `location.href` 与标题），构成渲染进程的页面浏览统计。

**整体脉络**：这个文件用“静态首屏 + 其余懒加载 + hash 历史 + 后置守卫统一改标题与埋点”四招，支撑了“同一份构建被多个 Electron 窗口按 hash 复用”的整体设计——每个窗口只是同一路由表在不同 `#/path` 上的实例，而 `KeepAlive` 仅作用于主壳内部的高频切换子页。

**Sources:** `packages/ui/src/renderer/src/router/index.ts:1-192`

---

<a id="sec-14"></a>

## 14 开发与构建指南（Development & Build Guide）

<details>
<summary>相关源文件</summary>

本页内容基于以下源文件生成：

- [package.json](package.json)
- [packages/ui/package.json](packages/ui/package.json)
- [packages/ui/electron.vite.config.ts](packages/ui/electron.vite.config.ts)
- [packages/ui/scripts/run-build-sqlite-plugin.mjs](packages/ui/scripts/run-build-sqlite-plugin.mjs)
- [packages/ui/scripts/steps/build-sqlite-plugin.mjs](packages/ui/scripts/steps/build-sqlite-plugin.mjs)
- [packages/ui/scripts/make-dist-for-current-platform.mjs](packages/ui/scripts/make-dist-for-current-platform.mjs)
- [packages/ui/scripts/release-new-version.mjs](packages/ui/scripts/release-new-version.mjs)
- [packages/ui/scripts/steps/increase-package-version.mjs](packages/ui/scripts/steps/increase-package-version.mjs)
- [packages/ui/scripts/steps/release-version.mjs](packages/ui/scripts/steps/release-version.mjs)
- [packages/ui/scripts/vars/os.mjs](packages/ui/scripts/vars/os.mjs)
- [packages/sqlite-plugin/package.json](packages/sqlite-plugin/package.json)
- [packages/sqlite-plugin/tsconfig.json](packages/sqlite-plugin/tsconfig.json)
- [.github/workflows/release-ui.yml](.github/workflows/release-ui.yml)

</details>

本节面向开发者，讲清楚如何在本地搭建环境、运行两种形态、类型检查/格式化、把 TypeScript 的 `sqlite-plugin` 编译进来、打包桌面安装包，以及版本发布与 CI 流水线。运行时用户目录与配置初始化见 [9 配置系统](#sec-9)；仓库整体结构见 [1.3](#sec-1)。

**Sources:** `package.json:8-10`, `packages/ui/package.json:9-25`

---

<a id="sec-14-1"></a>

### 14.1 环境要求与依赖安装

- **Node.js 20.16.0**：由 Volta 锁定 `package.json:29-31`。
- **pnpm 8.x**：`engines` 限制 `>=8.15.9 <9.0.0`，CI 也固定装 `pnpm@8.15.9` `package.json:32-34`、`.github/workflows/release-ui.yml:24-26`。**必须用 pnpm**（workspace 与 lockfile 依赖它），不要用 npm/yarn 安装依赖。
- **`.npmrc`：`node-linker=hoisted`** `.npmrc:1` —— 覆盖 pnpm 默认的隔离式（symlink）`node_modules` 布局，改为扁平提升式；这对 Puppeteer / Electron / better-sqlite3 等对 `node_modules` 物理布局敏感的原生依赖能否被正确解析至关重要。此外 `packages/ui/.npmrc` 另配了两条 npmmirror 镜像 `electron_mirror` 与 `electron_builder_binaries_mirror` `packages/ui/.npmrc:1-2`，令国内网络下 `pnpm install` 与打包能拉到 Electron 运行时及 electron-builder 所需二进制（该文件第 3 行也重复了一份 `node-linker=hoisted` `packages/ui/.npmrc:3`）。
- **依赖补丁**：根 `package.json` 通过 `pnpm.patchedDependencies` 给 `find-chrome-bin@2.0.4` 与 `puppeteer-extra-plugin-anonymize-ua@2.4.6` 打补丁，文件在 `patches/` `package.json:35-40`（细节见 [7 浏览器自动化与反检测](#sec-7)）。

安装：在仓库根执行 `pnpm install`。注意两处 `postinstall` 副作用：`sqlite-plugin` 安装后会自动 `npm run build || exit 0`（即尝试 `tsc` 编译，失败也不阻断）`packages/sqlite-plugin/package.json:22`；`ui` 安装后会 `electron-builder install-app-deps`（为 Electron 重建原生模块，如 `better-sqlite3`）`packages/ui/package.json:18`。

**Sources:** `package.json:29-40`, `.npmrc:1`, `packages/sqlite-plugin/package.json:19-23`, `packages/ui/package.json:18`, `.github/workflows/release-ui.yml:24-26`

---

<a id="sec-14-2"></a>

### 14.2 常用命令

| 目的 | 命令 | 说明与引用 |
| :--- | :--- | :--- |
| 运行 CLI 主程序（守护模式） | `pnpm start` | = `node ./packages/run-core.../daemon-main.mjs` `package.json:8-10`（见 [3](#sec-3)） |
| 编译 sqlite-plugin（TS→dist） | `pnpm --filter @geekgeekrun/sqlite-plugin build` | `rimraf dist && tsc --outDir dist` `packages/sqlite-plugin/package.json:20-21` |
| 监听编译 sqlite-plugin | `pnpm --filter @geekgeekrun/sqlite-plugin dev` | `tsc --watch` `packages/sqlite-plugin/package.json:20` |
| UI 开发 | `pnpm --filter geekgeekrun-ui dev` | 先构建 sqlite-plugin 再 `electron-vite dev` `packages/ui/package.json:11` |
| UI 构建 | `pnpm --filter geekgeekrun-ui build` | 先构建 sqlite-plugin 再 `electron-vite build` `packages/ui/package.json:12` |
| UI 预览 | `pnpm --filter geekgeekrun-ui start` | `electron-vite preview` `packages/ui/package.json:10` |
| 类型检查 | `pnpm --filter geekgeekrun-ui typecheck` | `tsc`(node) + `vue-tsc`(web) 两段 `packages/ui/package.json:15-17` |
| 代码风格 | `pnpm --filter geekgeekrun-ui lint` / `format` | eslint `--fix` / prettier `--write` `packages/ui/package.json:13-14` |
| 打 Windows 安装包 | `pnpm --filter geekgeekrun-ui build:win` | `build && electron-builder --win` `packages/ui/package.json:20` |

> **注 —— UI 的 `dev`/`build`/`start` 都强制先编译 sqlite-plugin**：三个脚本均以 `node scripts/run-build-sqlite-plugin.mjs && ...` 开头 `packages/ui/package.json:10-12`。该脚本 `chdir` 到 `packages/sqlite-plugin` 并 `spawnSync('pnpm run build', { shell: true })` `packages/ui/scripts/steps/build-sqlite-plugin.mjs:9-16`。因此改动 `sqlite-plugin/src/*.ts` 后无需手动编译，跑一次 UI 命令即可；但纯 CLI 形态（`pnpm start`）**不会**自动编译它，需先手动 build（否则 `dist/` 过期）。

仓库还自带 VSCode 调试配置 `packages/ui/.vscode/launch.json`：**Debug Main Process**（`type: node`，`runtimeExecutable` 指向 `electron-vite`、`runtimeArgs: ["--sourcemap"]`，并注入 `env.REMOTE_DEBUGGING_PORT=9222`）`packages/ui/.vscode/launch.json:4-17`、**Debug Renderer Process**（`type: chrome`、`request: attach`，attach 到端口 `9222`、`webRoot` 为 `src/renderer`）`packages/ui/.vscode/launch.json:18-28`，以及复合项 **Debug All** 同时启动前两者 `packages/ui/.vscode/launch.json:30-38`。机制上即主进程以 `REMOTE_DEBUGGING_PORT=9222` 暴露 CDP 端口、渲染进程 Chrome 调试器再 attach 同一端口，一键同时断点主进程与渲染进程。

**Sources:** `package.json:8-10`, `packages/ui/package.json:9-25`, `packages/sqlite-plugin/package.json:19-23`, `packages/ui/scripts/run-build-sqlite-plugin.mjs:1-2`, `packages/ui/scripts/steps/build-sqlite-plugin.mjs:1-26`

---

<a id="sec-14-3"></a>

### 14.3 electron-vite 构建配置

`packages/ui/electron.vite.config.ts` 为 Electron 的三个目标各配一套构建 `electron.vite.config.ts:60-88`：

- **main**（主进程）：`externalizeDepsPlugin` 把依赖外部化，但显式 `exclude` 三个 workspace/本地包（`@geekgeekrun/utils`、`find-chrome-bin`、`@geekgeekrun/launch-bosszhipin-login-page-with-preload-extension`）使其被打进产物 `electron.vite.config.ts:10-17`；生产环境用 `terser` 压缩、开发环境开 `watch` `electron.vite.config.ts:61-70`。
- **preload**（预加载）：仅 `externalizeDepsPlugin()` `electron.vite.config.ts:34`、`71-77`。
- **renderer**（渲染进程）：`@vitejs/plugin-vue` + `UnoCSS`（预设 `presetUno`/`presetAttributify`/`presetIcons` + 指令转换器），别名 `@renderer → src/renderer/src` `electron.vite.config.ts:35-41`、`78-87`。

两处 `unplugin-replace` 值得注意 `electron.vite.config.ts:18-32`、`42-58`：

1. **埋点密钥注入**：仅对 `src/main/utils/gtag/Analytics.ts` 生效，把源码里的占位符 `<measurement_id>`、`<api_secret>` 替换为环境变量 `VITE_APP_GTAG_MEASUREMENT_ID`、`VITE_APP_GTAG_API_SECRET` `electron.vite.config.ts:18-32`（GA 埋点见 [12 Electron 主进程](#sec-12)）。
2. **`NODE_ENV` 内联**：当 `process.env.NODE_ENV` 存在时，对三套目标把源码中的 `process.env.NODE_ENV` 字面替换为其值 `electron.vite.config.ts:42-58`。

**Sources:** `packages/ui/electron.vite.config.ts:1-89`

---

<a id="sec-14-4"></a>

### 14.4 打包与跨平台产物

打包用 **electron-builder**。`make-dist-for-current-platform.mjs` 按当前平台选择产物类型：从 `packages/ui/electron-builder.yml` 加载配置 `make-dist-for-current-platform.mjs:10-12`，再按 `vars/os.mjs` 的映射决定构建目标与命令键 `make-dist-for-current-platform.mjs:14-26`：

| `process.platform` | 命令键 | 产物类型 |
| :--- | :--- | :--- |
| `darwin` | `mac` | `dmg` |
| `linux` | `linux` | `deb` |
| `win32` | `win` | `nsis`（`.exe` 安装包） |

构建目标最终拼成 `<target>:<process.arch>` 传给 `builder.build()` `make-dist-for-current-platform.mjs:24-26`、`vars/os.mjs:4-13`。对应的 `package.json` 脚本有 `build:win` / `build:mac` / `build:linux`（直接调 `electron-builder --<平台>`）与 `build:make-dist-for-current-platform`（走上述脚本）`packages/ui/package.json:19-23`。

`electron-builder.yml` 的关键配置：`appId: com.geekgeekrun.ui`、`productName: GeekGeekRun` `packages/ui/electron-builder.yml:1-2`；`files` 用一串 `!` 规则排除源码、`electron.vite.config.*`、`tsconfig.*`、`scripts/`、`*.ts/map/scss` 与 `dev-app-update.yml` 等以压小产物 `packages/ui/electron-builder.yml:6-17`；`asarUnpack: resources/**` 把图标等资源解包到 asar 之外 `packages/ui/electron-builder.yml:18-19`；Windows 侧 `executableName: geekgeekrun` 且 NSIS 始终建桌面快捷方式 `packages/ui/electron-builder.yml:20-26`，macOS 侧注入相机/麦克风/文档/下载目录用途说明并 `notarize: false` `packages/ui/electron-builder.yml:27-34`，Linux 分类 `Utility` `packages/ui/electron-builder.yml:37-40`；下载源 `electronDownload.mirror` 同样指向 npmmirror `packages/ui/electron-builder.yml:45-46`。

> **注 —— `npmRebuild: false` 与占位自更新地址**：`npmRebuild: false` 关闭了 electron-builder 打包期的原生模块自动重建 `packages/ui/electron-builder.yml:41`——原生模块（如 `better-sqlite3`）改由安装期 `postinstall` 的 `electron-builder install-app-deps` 按 Electron ABI 重建（见 [14.1](#sec-14-1)）。此外 `publish` 声明为 `provider: generic`、`url: https://example.com/auto-updates`（占位地址）`packages/ui/electron-builder.yml:42-44`，仓库里的 `dev-app-update.yml` 也只是脚手架残留（已被 `files` 排除）——即打包产物内嵌了 generic 自更新配置、但从未接真实服务端；应用真正的「检查更新」是自研的 GitHub Releases API 查询器（见 [12.3](#sec-12-3)），既不下载也不安装。

**Sources:** `packages/ui/scripts/make-dist-for-current-platform.mjs:1-29`, `packages/ui/scripts/vars/os.mjs:1-13`, `packages/ui/package.json:19-23`

---

<a id="sec-14-5"></a>

### 14.5 版本发布流程

`pnpm --filter geekgeekrun-ui release` 触发 `scripts/release-new-version.mjs`：用 `@inquirer/prompts` 的 `select` 让开发者选 semver 发布类型（`prerelease`/`patch`/`minor`/`major` 等），然后依次 `increasePackageVersion(type)` → `releaseVersion()` `release-new-version.mjs:5-25`。

- `increasePackageVersion`：`semver.inc` 递增 `packages/ui/package.json` 的 `version`，并写回；同时更新 `src/common/build-info.json` 的 `name`/`version`/`buildVersion`(自增)/`buildTime`(当前时间戳)/`buildHash`(`git rev-parse HEAD`) `increase-package-version.mjs:18-32`。该 `build-info.json` 即渲染进程 `useBuildInfo` 展示的构建元数据（见 [13 渲染进程界面](#sec-13)）。
- `releaseVersion`：`git add -A` → 以 `ui-v<version>` 为消息 commit → 打同名 tag → `git push origin <tag>` `release-version.mjs:4-11`。

```mermaid
flowchart TD
    A["pnpm run release"] --> B["select 发布类型<br/>@inquirer/prompts"]
    B --> C["increasePackageVersion()<br/>semver.inc + 写 build-info.json"]
    C --> D["releaseVersion()<br/>git add/commit/tag ui-vX.Y.Z/push tag"]
    D --> E["推送 tag ui-v* 触发 CI"]
    E --> F[".github/workflows/release-ui.yml"]
```

> **注 —— 只推 tag、不推分支**：`releaseVersion` 只 `git push origin <tag>`，不推送当前分支 `release-version.mjs:10`；版本号提交留在本地分支，需要开发者另行推分支。commit 消息 `git commit -m ${tagName}` 未加引号，因 `ui-vX.Y.Z` 不含空格而无碍 `release-version.mjs:8`。

**Sources:** `packages/ui/scripts/release-new-version.mjs:1-25`, `packages/ui/scripts/steps/increase-package-version.mjs:18-32`, `packages/ui/scripts/steps/release-version.mjs:4-11`

---

<a id="sec-14-6"></a>

### 14.6 CI：GitHub Actions 发布流水线

`.github/workflows/release-ui.yml` 在推送匹配 `ui-v*` 的 tag 时触发 `.github/workflows/release-ui.yml:3-7`。四个 job：

| Job | Runner | 产物 |
| :--- | :--- | :--- |
| `build_on_windows` | `windows-2022` | `dist/*.exe` `.github/workflows/release-ui.yml:51-57` |
| `build_on_macos` | `macos-15-intel`(x64) + `macos-15`(arm64) 矩阵 | `dist/*.dmg` `.github/workflows/release-ui.yml:59-97` |
| `build_on_linux` | `ubuntu-22.04` | `dist/*.deb`、`dist/*.rpm` `.github/workflows/release-ui.yml:99-131` |
| `release` | `ubuntu-latest`（`needs` 前三者） | 下载全部 artifact，用 `ncipollo/release-action` 建 **prerelease** `.github/workflows/release-ui.yml:133-161` |

三个构建 job 均设 `PUPPETEER_SKIP_DOWNLOAD=true`（不在 CI 下载 Chrome，运行时再由应用按需下载，见 [7](#sec-7)），并从 GitHub Secrets 注入 `VITE_APP_GTAG_*` 埋点密钥 `.github/workflows/release-ui.yml:11-14`、`67-70`、`100-103`。构建统一走 `pnpm run build:make-dist-for-current-platform` `.github/workflows/release-ui.yml:46-49`。

> **注 —— Windows 上给 pnpm 打补丁**：CI 有一步 `Patch pnpm`，把全局 `pnpm.cjs` 的 shebang 从 `#!/usr/bin/env node` 改成 `#!node`，以规避 pnpm 在 Windows 的一个已知问题（附注了 issue 链接）`.github/workflows/release-ui.yml:28-39`。

> **注 —— 发布说明是静态占位、产物按模式合并下载**：`release` job 先用 `actions/download-artifact` 以 `pattern: binary-geekgeekrun-ui-*` + `merge-multiple: true` 把三平台产物合并进一个目录（各构建 job 的 artifact 名形如 `binary-geekgeekrun-ui-<平台>-<arch>-<sha>`）`.github/workflows/release-ui.yml:142-147`；再用 `ncipollo/release-action@v1` 建 release，除 `prerelease: true` 外还设 `allowUpdates: true`（允许覆盖同名 tag 已存在的 release），且 `body: TODO New Release.` 是**写死的占位文案**——流水线不生成任何发布说明 `.github/workflows/release-ui.yml:152-161`。

**Sources:** `.github/workflows/release-ui.yml:1-161`

---

<a id="sec-14-7"></a>

### 14.7 目录结构与工程约定

- **一律 ESM**：新文件用 `.mjs`（`sqlite-plugin` 与 `ui` 部分为 `.ts`）；JSON 通过 `assert { type: 'json' }` 导入。`sqlite-plugin` 用 `tsconfig.json` 开启装饰器（`experimentalDecorators`/`emitDecoratorMetadata`，供 TypeORM 用），`module`/`moduleResolution` 为 `Node16` `packages/sqlite-plugin/tsconfig.json:1-12`。
- **workspace 内部依赖**用 `workspace:*`，跨包引用走包名（如 `@geekgeekrun/utils/sleep.mjs`）`packages/ui/package.json:29-33`。
- **平台**：主要在 Windows 上开发运行，平台相关代码集中在 `packages/utils/windows-only/`。
- **默认 PR/开发主分支**是 `feature/ui`（`origin/HEAD` 指向它）。
- **规范驱动开发**：仓库用 OpenSpec，工作区在 `openspec/`，项目上下文见 `openspec/config.yaml`。

**Sources:** `packages/sqlite-plugin/tsconfig.json:1-12`, `packages/ui/package.json:26-46`, `CLAUDE.md`

---

<a id="sec-15"></a>

## 15 术语表（Glossary）

<details>
<summary>相关源文件</summary>

本节整合全文出现的项目专有名词、领域概念与代码实体的对应关系，代码指针分散引用自以下核心文件：

- [packages/geek-auto-start-chat-with-boss/index.mjs](packages/geek-auto-start-chat-with-boss/index.mjs)
- [packages/geek-auto-start-chat-with-boss/combineCalculator.mjs](packages/geek-auto-start-chat-with-boss/combineCalculator.mjs)
- [packages/geek-auto-start-chat-with-boss/sage-time.mjs](packages/geek-auto-start-chat-with-boss/sage-time.mjs)
- [packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts](packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts)
- [packages/sqlite-plugin/src/handlers.ts](packages/sqlite-plugin/src/handlers.ts)
- [packages/sqlite-plugin/src/enums.ts](packages/sqlite-plugin/src/enums.ts)
- [packages/pm/daemon.js](packages/pm/daemon.js)
- [packages/laodeng/index.js](packages/laodeng/index.js)

</details>

本节是全文的「领域语言 ↔ 代码实体」索引。每个条目至少带一个代码指针，便于从概念反查实现、或用项目原生用语（多为中文产品词）grep 代码。术语的详细展开见其所属章节。

### 1. 领域概念（Domain concepts）

#### 牛人 / BOSS
项目与 BOSS直聘的核心角色用语：「BOSS」指招聘方 / HR，「牛人」指求职者。本工具站在牛人一侧，自动向匹配的 BOSS 发起沟通。
- **体现**：README 定位 `README.md:1-14`；BOSS 信息落库 `packages/sqlite-plugin/src/entity/BossInfo.ts`。

#### 自动开聊（Auto Start Chat）
按求职偏好自动遍历职位、匹配后点击「开聊」的核心能力。
- **主循环**：`mainLoop()` `packages/geek-auto-start-chat-with-boss/index.mjs:1697-1742`；推荐页遍历 `toRecommendPage()` `packages/geek-auto-start-chat-with-boss/index.mjs:674`。
- **章节**：[4 自动开聊核心](#sec-4)。

#### 已读不回自动复聊（Read-No-Reply Auto Reminder）
对「已读你消息但未回复」的 BOSS 再次发消息催促的能力。
- **主流程**：`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:293-680`；已读状态判定 `MsgStatus.HAS_READ`(=2) `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/types.ts:5-10`。
- **章节**：[5 已读不回自动复聊](#sec-5)。

#### 职位来源（Job Source）
职位的三类来源：推荐列表（recommend）、按求职期望推荐（expect）、按关键词搜索（search）；可拖拽自定义遍历顺序。
- **枚举**：`JobSource` `packages/sqlite-plugin/src/enums.ts:33-37`；来源切换 `packages/geek-auto-start-chat-with-boss/index.mjs:236-279`。

#### 筛选条件组合（Filter Condition Combination）
把多个筛选维度组合成一系列查询条件的机制，分「任意组合（ANY_COMBINE）」与「静态组合（STATIC_COMBINE）」两型。
- **生成器**：`combineFiltersWithConstraintsGenerator()` `packages/geek-auto-start-chat-with-boss/combineCalculator.mjs:61-94`；类型枚举 `CombineRecommendJobFilterType` `packages/sqlite-plugin/src/enums.ts:39-42`。

#### 标记不合适（Mark as Not Suit）
对不匹配职位执行的「清理」动作，三级操作（op）× 七种原因（reason）。
- **判定与执行**：`packages/geek-auto-start-chat-with-boss/index.mjs:1456-1475`；枚举 `MarkAsNotSuitReason` / `MarkAsNotSuitOp` `packages/sqlite-plugin/src/enums.ts:1-16`；落库 `packages/sqlite-plugin/src/handlers.ts:271-298`。
- **三级 op**：`NO_OP`（仅本次运行跳过）/ `ON_LOCAL`（本地库标记，7 天跳过）/ `ON_BOSS`（在 BOSS直聘上标记不合适）。作用域 `StrategyScopeOptionWhenMarkJobNotMatch` `packages/sqlite-plugin/src/enums.ts:18-21`。

#### 贤者时间 / 休整期（Sage Time）
为规避风控在若干次操作后主动进入的等待期。
- **实现**：`waitForSageTimeOrJustContinue()` `packages/geek-auto-start-chat-with-boss/sage-time.mjs:25-54`；钩子 `sageTimeEnter` / `sageTimeExit`。

#### BOSS 活跃度（Boss Activeness）
职位详情中 BOSS 的活跃时间描述，用于过滤「僵尸」职位。
- **文案表**：`activeDescList` `packages/geek-auto-start-chat-with-boss/constant.mjs:1-3`；匹配 `packages/geek-auto-start-chat-with-boss/index.mjs:1420-1432`；时序落库 `BossActiveStatusRecord` `packages/sqlite-plugin/src/handlers.ts:216-240`。

#### 跟进时限 / 跟进间隔（Rechat Limit Day / Throttle Interval）
复聊的两个节流参数：早于「跟进时限」活跃的聊天不检查；距上次提醒不足「跟进间隔」的暂不跟进。
- **实现**：`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:51-53`、`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:507-509,624-626`。

#### 盼回复表情（Look-Forward-Reply Emotion）
复聊内容的两个来源之一（另一为 LLM 生成）：发送 `[盼回复]` 表情。
- **实现**：`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:15-28`；来源枚举 `RECHAT_CONTENT_SOURCE` `packages/ui/src/common/enums/auto-start-chat.ts:11-14`。

#### 登录凭据（Cookie 与 localStorage）
模拟用户身份所需的登录态，本地存储、访问 BOSS直聘时注入。
- **存储**：`boss-cookies.json` / `boss-local-storage.json`，读写见 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs`；结构校验 `checkCookieListFormat` `packages/ui/src/common/utils/cookie.ts:1-27`。
- **章节**：[6 会话管理与登录鉴权](#sec-6)。

#### 变更日志（ChangeLog，快照 + 历史双写）
对公司/职位/BOSS 信息，既 upsert 最新快照表、又追加历史变更表，并去重。
- **实现**：`packages/sqlite-plugin/src/handlers.ts:108-135`；实体如 `JobInfoChangeLog` / `CompanyInfoChangeLog` / `BossInfoChangeLog`。
- **章节**：[10 数据模型与持久化](#sec-10)。

#### 屏蔽集合 / 跨轮次记忆（Block Set）
把「已聊过的 BOSS」「已标记不合适的职位」读入内存 `Set`，跨运行轮次去重避让。
- **回读**：`mainFlowWillLaunch` handler `packages/sqlite-plugin/src/index.ts:143-211`；内存集合 `packages/geek-auto-start-chat-with-boss/index.mjs:313-315`。

#### 运行时目录与配置初始化（Runtime Directory & Seeding）
首次运行把 `default-config-file/` 与 `default-storage-file/` 模板拷入用户目录 `~/.geekgeekrun/`。
- **实现**：`ensureConfigFileExist` / `ensureStorageFileExist` `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:136-203`；DB 文件 `getPublicDbFilePath()` → `public.db` `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:253-254`。
- **章节**：[9 配置系统](#sec-9)。

### 2. 技术术语与代码实体（Technical terms & code entities）

#### tapable 钩子与插件（Hooks & Plugins）
用 `SyncHook` / `AsyncSeriesHook` 把自动化核心与周边功能解耦；插件通过 `apply(hooks)` 在钩子上 `tap`。
- **钩子注册表**：CLI `packages/run-core-of-geek-auto-start-chat-with-boss/main.mjs:48-64`；worker `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:104-121`。
- **插件**：`SqlitePlugin` `packages/sqlite-plugin/src/index.ts:86-251`、`DingtalkPlugin` `packages/dingtalk-plugin/index.mjs:7-72`、`GtagPlugin` `packages/ui/src/main/utils/gtag/GtagPlugin.ts:3-40`、`CookieInvalidHandlePlugin` `packages/ui/src/main/features/cookie-invalid-handle-plugin.ts:12-135`。
- **章节**：[2.2](#sec-2)。

#### 三进程模型（UI / 守护进程 / worker）
Electron 形态下同一可执行文件按 `--mode` 自我分裂成三种角色。
- **分发**：`packages/ui/src/main/index.ts:26-94`；守护进程 `packages/pm/daemon.js:52-102`；worker 承载 `packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts`。
- **章节**：[2.3](#sec-2)、[11 进程管理与 IPC](#sec-11)。

#### 守护进程 IPC（JSONL over 命名管道 / Unix socket）
worker/GUI 与守护进程间的行分隔 JSON 消息协议，`_callbackUuid` 配对请求与响应。
- **传输**：`packages/pm/daemon.js:35-102`；客户端与回调 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:99-125`；`stoppedWorkers` 竞态防护 `packages/pm/daemon.js:366-402`。

#### initPuppeteer 与反检测插件栈
装配 puppeteer-extra 与三插件（Stealth、laodeng、AnonymizeUa）。
- **装配**：`initPuppeteer()` `packages/geek-auto-start-chat-with-boss/index.mjs:91-114`；自研插件 `stealthScript` / `stealthify` `packages/laodeng/index.js:6-121`。
- **章节**：[7 浏览器自动化与反检测](#sec-7)。

#### DataSource / 迁移 / 视图实体
TypeORM 的数据源初始化、迁移运行与 `@ViewEntity` 只读视图。
- **初始化**：`packages/sqlite-plugin/src/index.ts:44-84`；视图 `VJobLibrary` `packages/sqlite-plugin/src/entity/VJobLibrary.ts:3-14`；解析工具 `parseSalary` / `parseCompanyScale` `packages/sqlite-plugin/src/utils/parser.ts`。

#### worker_threads 只读数据库通道
UI 主进程用工作线程 + better-sqlite3 查询库以驱动「岗位库/公司库/BOSS 库」等页面。
- **实现**：`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/index.ts`、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/worker/index.ts`。

#### LLM 请求封装与多模型加权回退
`completes()` 封装大模型请求；`pickLlmConfigFromList()` 按 `serveWeight` 加权随机选模，失败则拉黑重选。
- **实现**：`packages/utils/gpt-request.mjs:3-25`、`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:30-58`。
- **章节**：[8 外部集成：LLM 与钉钉通知](#sec-8)。

#### Pinia store 与 vue-router 多窗口路由
渲染进程状态管理与「一个 BrowserWindow 装一条路由」的多窗口模型。
- **实现**：`packages/ui/src/renderer/src/store/index.ts`、`packages/ui/src/renderer/src/router/index.ts`。
- **章节**：[13 渲染进程界面](#sec-13)。

#### electron-vite 三目标构建与埋点注入
main/preload/renderer 三套构建；用 `unplugin-replace` 注入 GA 密钥与内联 `NODE_ENV`。
- **实现**：`packages/ui/electron.vite.config.ts:10-58`。
- **章节**：[14 开发与构建指南](#sec-14)。

#### 进程退出码（AUTO_CHAT_ERROR_EXIT_CODE）
用退出码表达失败原因，守护/守护层据此决定是否重启。
- **CLI 枚举**：`packages/run-core-of-geek-auto-start-chat-with-boss/enums.mjs:1-17`；**UI 枚举**（多 `LLM_UNAVAILABLE=86`）`packages/ui/src/common/enums/auto-start-chat.ts:1-9`。

### 3. 概念—代码映射图（Concept → code mapping diagrams）

#### 从自然语言到代码实体（自动开聊）

```mermaid
graph TD
    subgraph NL["自然语言空间"]
        A["开始自动开聊"]
        B["匹配职位"]
        C["标记不合适"]
        D["点击开聊"]
        E["进入休整期"]
    end
    subgraph CODE["代码实体空间"]
        A1["mainLoop() / toRecommendPage()"]
        B1["testIfJobTitleOrDescriptionSuit()"]
        C1["markJobAsNotSuitInRecommendPage()"]
        C2["hooks.jobMarkedAsNotSuit"]
        D1["hooks.newChatStartup"]
        E1["waitForSageTimeOrJustContinue()"]
    end
    A --- A1
    B --- B1
    C --- C1
    C --- C2
    D --- D1
    E --- E1
```
**Sources:** `packages/geek-auto-start-chat-with-boss/index.mjs:452-483`, `packages/geek-auto-start-chat-with-boss/index.mjs:1456-1475`, `packages/geek-auto-start-chat-with-boss/index.mjs:1697`, `packages/geek-auto-start-chat-with-boss/sage-time.mjs:25-54`

#### 从自然语言到代码实体（已读不回复聊）

```mermaid
graph TD
    subgraph NL2["自然语言空间"]
        F["查找已读不回的 BOSS"]
        G["生成复聊内容"]
        H["发送提醒"]
    end
    subgraph CODE2["代码实体空间"]
        F1["MsgStatus.HAS_READ 判定"]
        G1["requestNewMessageContent() / getGptContent()"]
        G2["pickLlmConfigFromList()"]
        H1["盼回复表情 / LLM 文本"]
    end
    F --- F1
    G --- G1
    G --- G2
    H --- H1
```
**Sources:** `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/types.ts:5-10`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:30-58`, `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts:137-278`

#### 从自然语言到代码实体（数据落库）

```mermaid
graph TD
    subgraph NL3["自然语言空间"]
        I["开聊成功"]
        J["标记不合适"]
        K["抓到职位/公司/BOSS 信息"]
    end
    subgraph CODE3["代码实体空间"]
        I1["hooks.newChatStartup → ChatStartupLog"]
        J1["hooks.jobMarkedAsNotSuit → MarkAsNotSuitLog"]
        K1["快照表 upsert + ChangeLog 追加"]
    end
    I --- I1
    J --- J1
    K --- K1
```
**Sources:** `packages/sqlite-plugin/src/handlers.ts:108-135`, `packages/sqlite-plugin/src/handlers.ts:245-298`

### 4. 缩写对照表（Abbreviations）

| 缩写 | 全称 | 项目内含义 | 代码位置 |
| :--- | :--- | :--- | :--- |
| **BOSS** | — | BOSS直聘中的招聘方 / HR | `packages/sqlite-plugin/src/entity/BossInfo.ts` |
| **IPC** | Inter-Process Communication | UI ⇄ 守护进程 ⇄ worker 通信 | `packages/pm/daemon.js:52-102` |
| **LLM** | Large Language Model | 复聊内容生成的大语言模型 | `packages/utils/gpt-request.mjs:3-25` |
| **UA** | User Agent | 反检测中改写/保留的浏览器标识 | `packages/geek-auto-start-chat-with-boss/index.mjs:107` |
| **ORM** | Object-Relational Mapping | TypeORM 实体映射 | `packages/sqlite-plugin/src/index.ts:44-84` |
| **GA** | Google Analytics（GA4） | Measurement Protocol 埋点 | `packages/ui/src/main/utils/gtag/Analytics.ts:19-101` |
| **ANY/STATIC_COMBINE** | — | 筛选条件组合的两种类型 | `packages/sqlite-plugin/src/enums.ts:39-42` |
| **NO_OP / ON_LOCAL / ON_BOSS** | — | 标记不合适的三级操作 | `packages/sqlite-plugin/src/enums.ts:12-16` |
| **rnrr** | read-no-reply-reminder | 复聊功能的埋点事件前缀 | `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:635` |
| **ka** | — | BOSS直聘页面选项的 data 属性前缀 | `packages/geek-auto-start-chat-with-boss/index.mjs:496` |

---

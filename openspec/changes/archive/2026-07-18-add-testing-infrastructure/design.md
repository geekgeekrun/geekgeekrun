## Context

pnpm monorepo，11 包约 170 源文件，全 ESM（`.mjs`），`ui` 为 electron-vite + Vue 3（TS/Vue），`sqlite-plugin` 为 TS（TypeORM）。当前零测试。目标：Vitest 单测（严格覆盖率门槛）+ Playwright/Electron E2E（非 BOSS 流程）。

关键约束与坑（实现前须知）：
- `runtime-file-utils.mjs` 有**模块级副作用**：import 即 `ensureRuntimeFolderPathExist()` 并可能触发一次性迁移，写 `os.homedir()/.geekgeekrun`。任何 import 它的测试若不隔离 HOME 会污染真实用户目录。
- 运行时目录路径**硬编码** `path.join(os.homedir(), '.geekgeekrun')`，无 env 覆盖开关。
- `ui` 主进程窗口代码深度依赖 Electron API；renderer 依赖 Element Plus。
- 排除的三个 BOSS 主脚本直接 puppeteer 真实 zhipin，无法脱站测试。

## Goals / Non-Goals

**Goals:**
- Vitest workspace 覆盖所有非排除文件，全局行覆盖率 ≥80% 且可 gate。
- Playwright 经 Electron 启动应用，覆盖非 BOSS 的 UI 流程，运行时目录隔离。
- 测试零出网、不碰真实 BOSS、不写真实 `~/.geekgeekrun`。

**Non-Goals:**
- 不测三个 BOSS 依赖主脚本。
- 不改产品运行逻辑（仅允许为可测性做**纯函数抽取**，不改行为）。
- 不接入 CI 流水线（可另起变更）；本变更只保证脚本可本地/CI 调用。
- 不与 `pilot-playwright-migration`（运行时浏览器迁移）耦合。

## Decisions

**D1 · Vitest workspace + 多环境 project。**
- 根 `vitest.workspace.ts` 定义两类 project：
  - `node`：`packages/{utils,sqlite-plugin,dingtalk-plugin,laodeng,geek-auto-start-chat-with-boss,run-core-*}` 及 `ui` 的 `src/{main,preload,common}` 纯逻辑，`environment: 'node'`。
  - `web`：`ui/src/renderer/**` 的 `.vue`/store，`environment: 'happy-dom'` + `@vue/test-utils`（Element Plus 按需全局 stub/插件注入）。
- 备选（放弃）：每包独立 config——放弃，monorepo 下 workspace 统一入口/覆盖率汇总更简单。

**D2 · 覆盖率：v8 provider，全局 lines ≥80%，排除清单显式化。**
- `coverage.exclude` 至少含：三个 BOSS 主脚本；`**/*.d.ts`、`**/types.ts`（纯类型）；electron 主入口与纯 Electron API 装配的窗口引导（`ui/src/main/index.ts` 等，交 E2E 覆盖）；构建/配置文件（`*.config.*`、`electron.vite.config.ts`、`scripts/**`）；空包。
- **每个排除项在配置中注释理由**（规范要求）。门槛只针对排除清单之外的分母。
- 备选（放弃）：把 E2E 覆盖并入统一覆盖率——放弃，unit+e2e 覆盖率合并复杂且脆，E2E 以流程通过/失败为准，不进覆盖率分母。

**D3 · 运行时目录隔离——注入 HOME/USERPROFILE，不改产品代码。**
- 因路径取自 `os.homedir()`（Windows 读 `USERPROFILE`，*nix 读 `HOME`），测试通过设置这两个 env 指向临时目录来重定向，无需给产品加 env 开关。
  - 单测：在 setup 文件里于 **import 被测模块之前** 设置 `process.env.USERPROFILE/HOME` 为临时目录（规避 `runtime-file-utils` 模块级副作用）；或对 `node:os` 的 `homedir` 用 `vi.mock`。
  - E2E：`_electron.launch({ env: { ...process.env, USERPROFILE: tmp, HOME: tmp } })`。
- 备选（放弃）：给 `runtime-file-utils` 加 `GEEKGEEKRUN_HOME` 覆盖——更干净但属产品改动，超出「不改运行逻辑」；如将来需要可另提。

**D4 · 外部依赖 mock。**
- 网络：`openai`（LLM）、钉钉 webhook（`node-fetch`/fetch）、GitHub Releases 轮询——用 `vi.mock` 替身，断言基于替身。
- DB：`better-sqlite3` 用内存/临时文件数据源，`initDb` 指向临时路径，用例后清理。
- Electron：main/preload 单测以替身注入 `electron` 模块（`vi.mock('electron', ...)`）。

**D5 · 为可测性的最小重构（按需、不改行为）。**
- 若某文件逻辑与 Electron/浏览器强耦合导致无法达门槛，优先**抽取纯函数**到独立模块再测；仅当抽取不合理时才将该文件计入 coverage 排除并注明。CLI `run-core` 的 spawn/循环用 `child_process` mock 覆盖可测分支（退出码映射、rerunInterval 解析、hooks 组装）。

## Risks / Trade-offs

- [80% 全局门槛 + `ui` 117 文件（大量 Vue/Electron）成本高、部分测试价值低] → 用排除清单作为压力阀（每项须justify），Vue 组件以浅挂载测行为而非快照；把重 Electron 装配交 E2E。首轮达门槛后再增量提质。
- [模块级副作用污染真实用户目录] → setup 中先置 HOME/USERPROFILE 再 import；code review 关注新测试是否遵循。
- [happy-dom 与 Element Plus 兼容性个别组件报错] → 必要时 per-file 切 jsdom 或对特定组件 stub；不达标者进排除并注明。
- [E2E 依赖构建产物] → `test:e2e` 前置 `build`（或 `build:unpack`），文档写明；Playwright Electron 为其支持范围内能力。

## Migration Plan

- 纯新增，无数据迁移。分步落地：先根配置与依赖 → node 项目纯逻辑单测 → web 项目 Vue/store 单测 → 覆盖率补齐达门槛 → Playwright E2E。
- 回滚：删除测试配置/用例与新增 devDependencies 即可，无运行时影响。
- 验证：`pnpm test:unit` 全绿、`pnpm test:coverage` ≥80% 通过、`pnpm test:e2e` 能启动应用并跑通非 BOSS 用例。

## Open Questions

- CI 接入（GitHub Actions 跑 test gate）本变更暂不含，是否随后另提变更？
- 是否将 `openspec/KNOWN-ISSUES.md` 的 KI-2~5 补为回归测试用例纳入本变更的覆盖（建议：KI-5/KI-4 等可低成本加断言）。

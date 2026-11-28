## 1. 守护进程端点

- [x] 1.1 新增 `POST /api/filters/configure`：`regex` 复用 `filter-rule-generator.mjs`（提示词/重试/规范化与界面一致），`ai` 写 `jobFilterLlmPrompt`；`llm.json` 不可用时返回 409 + `LLM_CONFIG_MISSING`。
      —— `packages/daemon/src/filters/filter-configure.controller.ts`；写入走 `ConfigService.set` 并广播 `config-updated`。
- [x] 1.2 新增字段收尾纯函数：表单形状 → `boss.json` 形状（`expectCompanies` 字符串转数组），并按匹配方式合并。
      —— `packages/daemon/src/filters/filter-configure.ts`。
- [x] 1.3 注册控制器、注入广播；`packages/daemon/package.json` 增加对 `@geekgeekrun/geek-auto-start-chat-with-boss` 的 workspace 依赖（`pnpm-lock.yaml` 同步）。

## 2. 测试（daemon）

- [x] 2.1 纯函数测试：公司名单字符串/数组/空值、其它字段原样、AI 与 regex 两种合并。
- [x] 2.2 端点 e2e：401、缺参 400、无模型 409、AI 模式写入并保留原有字段；regex 生成路径不触网（由生成器既有测试与纯函数测试覆盖）。

## 3. 启动状态摘要

- [x] 3.1 `/api/startup-state` 增加 `llmConfigured` 与 `filters.matchType`；单测与 e2e 覆盖。
      —— `startup-state.ts` / `startup-state.controller.ts`。

## 4. MCP

- [x] 4.1 客户端 `configureFilters(prompt, matchType)`；写类工具 `configure_filters`（默认不注册，`--write` 才出现）。
- [x] 4.2 契约测试：播种可用 `llm.json`，`update_config` 改写到其它文件，避免覆盖它；写权限清单与入口工具清单更新（7 只读 + 5 写）；README 工具表更新。

## 5. Skill

- [x] 5.1 `geekgeekrun`：先问匹配方式；`llmConfigured` 为 false 时打开 `--mode=llmConfig` 并复查（最多 3 次）；调用 `configure_filters`；写后复查摘要。
- [x] 5.2 `geekgeekrun-launch`：筛选条件一步改为引用上述流程。

## 6. 验收

- [x] 6.1 定向测试（daemon startup/filters + mcp 全部）：14 文件 / 97 例通过。
- [x] 6.2 `@geekgeekrun/daemon` 与 `@geekgeekrun/mcp-server` 构建通过。
- [x] 6.3 全量 `pnpm test:unit`（228 文件 / 2397 例）、`pnpm verify`、`verify:typecheck-ratchet`（94 / 基线 100）、`test:coverage`（行 86.15%，门槛 80%）通过。
- [x] 6.4 `openspec validate configure-filters-from-prompt --strict` 通过。

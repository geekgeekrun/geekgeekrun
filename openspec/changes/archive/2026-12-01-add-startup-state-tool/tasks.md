## 1. 守护进程端点

- [x] 1.1 新增纯函数 `summarizeStartupState`（`packages/daemon/src/startup/startup-state.ts`）：输入 `agreementAccepted` 与 `boss.json` 的 `data`，输出 D2 约定的摘要；字段口径集中在常量里。
      —— 薪资区间键、其它计薪方式键、计薪方式枚举都集中在文件顶部；Prompt 只返回 `promptConfigured`。
- [x] 1.2 新增 `StartupStateController`（`GET /api/startup-state`）：按 D3 检查 `<运行时目录>/storage/ui-first-launch-notice-flag`，经 `ConfigService` 读 `boss.json`，返回摘要。
- [x] 1.3 在 `app.module.ts` 注册控制器；不标 `@Public()`，沿用全局令牌守卫。

## 2. 测试（daemon）

- [x] 2.1 `startup-state.test.ts`：空配置、城市/经验、薪资两种计算方式与其它计薪方式、正则/Prompt/排除公司/期望公司/组合筛选、非法输入。
      —— 13 例。
- [x] 2.2 `startup-state.controller.e2e.test.ts`：无令牌 401；标记与配置缺失时 `false/false`；写入标记与 `boss.json` 后返回摘要。
      —— 4 例；另含「响应不含 cookie / 简历哨兵值」。

## 3. MCP 工具

- [x] 3.1 `DaemonClient.getStartupState()` 调用 `GET /api/startup-state`。
- [x] 3.2 `tools/index.ts` 注册只读工具 `get_startup_state`，加入 `READ_TOOL_NAMES`；描述写明「只返回摘要，不含凭据」。
- [x] 3.3 `tool-contract.test.ts` 的 `ARGS` 与 `ORDER` 补齐新工具；`entrypoint.e2e.test.ts` 的工具清单更新为 7 个只读。

## 4. 文档与 Skill

- [x] 4.1 `packages/mcp-server/README.md` 工具表新增 `get_startup_state`。
- [x] 4.2 `skills/geekgeekrun/SKILL.md`：两项检查优先用 `get_startup_state`，旧版 MCP 保留文件读取回退。
- [x] 4.3 `skills/geekgeekrun-launch/SKILL.md` 第 3 步指向该工具。

## 5. 验收

- [x] 5.1 `openspec validate add-startup-state-tool --strict` 通过。
- [x] 5.2 定向 vitest（daemon 摘要/端点、mcp 全部）通过：12 个文件 / 83 例。
- [x] 5.3 `pnpm --filter @geekgeekrun/daemon build` 与 `pnpm --filter @geekgeekrun/mcp-server build` 通过。
- [x] 5.4 `pnpm test:unit` 全量通过：226 文件 / 2383 例通过、11 例跳过。
- [x] 5.5 `pnpm verify`（modules + worker-clean）、`pnpm verify:typecheck-ratchet`（94 ≤ 基线 100）、`pnpm test:coverage`（行 86.2%，门槛 80%）通过。

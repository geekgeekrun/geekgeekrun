## 1. 会话缓存

- [x] 1.1 `session.ts` 在 `session-established` 后继续消费 `worker-exited`，按 workerId 缓存最近一次 `reason`，带 10 分钟 TTL 与 100 条上限；新任务启动时可清除同键旧记录。
      —— `createExitCache` + `parseExitRecord`；TTL/上限/覆盖见 `session.test.ts`。
- [x] 1.2 提供只读的缓存查询接口（`getLastExit(workerId)`），不把缓存暴露给工具层以外的调用方。
      —— `McpDaemonSession.getLastExit` / `clearLastExit`；工具层只拿到这两个方法。

## 2. 状态回退

- [x] 2.1 `get_task_status` 在 daemon 404 时回退读取缓存，返回 `status: "exited"` 与 `lastExit`；无缓存时保持原有错误。
      —— `tools/index.ts` 的 `isTaskNotFound` 分支；`tools-exit-cache.test.ts` 覆盖 404 回退、运行中优先、无缓存报错、start 清理。
- [x] 2.2 更新工具描述与 `skills/geekgeekrun/SKILL.md`：任务结束后可读最近一次退出原因；缓存只覆盖本次 MCP 进程生命周期。
      —— 工具描述、`packages/mcp-server/README.md`、`skills/geekgeekrun/SKILL.md` 已同步。

## 3. 凭据边界审计

- [x] 3.1 审计 MCP 注册工具调用的全部端点，确认没有工具返回 cookie、本地存储会话信息或简历正文；把 `/api/config/:name` 的已知缺口写进 `packages/mcp-server/README.md` 与 SKILL。
      —— `get_config` 只列清单；无配置正文/凭据工具；`/api/config/:name` 标记为界面专用已知缺口。
- [x] 3.2 新增回归测试：在隔离运行时放入带敏感值的 `resumes.json` / cookie storage，遍历 `ALL_TOOL_NAMES` 真调一次，断言输出与错误信息都不含敏感值；新增工具若引入凭据出口必须让测试失败。
      —— `tool-contract.test.ts` 写入 `GGR_SENSITIVE_MARKER_7f3a9c`，对每个工具输出断言不含哨兵值；工具清单断言不含 config_file/read_file 等名称。

## 4. 测试与收尾

- [x] 4.1 `session.test.ts` 覆盖 `worker-exited` 缓存、TTL/上限、同键覆盖。
- [x] 4.2 `entrypoint.e2e.test.ts` 或 `mcp-integration.test.ts` 覆盖「短命任务退出后 `get_task_status` 能读到退出原因」。
      —— `entrypoint.e2e.test.ts` 用 150ms 短命任务真实走 start → exit → status 回退，断言 `lastExit.code = NORMAL`。
- [x] 4.3 运行定向 vitest、`openspec validate harden-mcp-boundary-and-exit-visibility --strict`。
      —— 定向 48 例通过（28 纯单测 + 20 集成/E2E）；`openspec validate` 通过。
- [x] 4.4 更新 `openspec/KNOWN-ISSUES.md`：KI-48 FIXED；在 `mcp-server-and-skill` 的 0.1 / 5.2 补复核记录。
      —— KI-48 已标 FIXED；归档 tasks 5.2 已勾选，0.1 补记「测试已补、服务端分级仍缺口」。

## Why

MCP 的使用说明要求 Agent「失败时读 `detail` 再决定是否重试」，但任务结束后 MCP 读不到退出原因：守护进程只广播一次 `worker-exited`，随后就从内存删除，`get_task_status` 在任务退出后返回 404（KI-48）。

同时，`mcp-server-and-skill` 的第一条边界核查从未完成：MCP 注册工具本身不返回凭据，但守护进程的 `/api/config/:name` 仍可返回 `resumes.json` 正文，服务端没有做「可信客户端 / 外部客户端」分级。这个缺口不能再靠「目前没有对应工具」口头约定。

## What Changes

- MCP 会话订阅守护进程的 `worker-exited` 事件，按 workerId 缓存最近一次退出原因（code / message / detail / 时间），带 TTL 与条数上限。
- `get_task_status` 在守护进程返回 404 时回退读取该缓存，返回 `status: "exited"` 与 `lastExit`；运行中状态仍以守护进程为准，缓存不覆盖。
- 新增一条边界审计：枚举 MCP 可调用工具与守护进程端点，确认工具输出不包含 cookie、本地存储会话信息或简历正文；用测试固定「新增工具不会无意带上凭据」。
- 审计结论与 `/api/config/:name` 的已知缺口写入 MCP Skill 与 README：MCP 没有配置文件内容工具，通用配置读取端点仍是界面专用；若将来新增相关工具，必须先做端点分级或内容脱敏。
- 修复后关闭 KI-48；`mcp-server-and-skill` 的 0.1 / 5.2 可据此勾选。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `mcp-integration`: 新增「任务结束后的退出原因可读」与「凭据边界覆盖全部可调用端点」两条行为约束。

## Impact

- `packages/mcp-server/src/session.ts`：从 `/events` 消费 `worker-exited` 并缓存。
- `packages/mcp-server/src/tools/index.ts`：`get_task_status` 的 404 回退与返回结构。
- `packages/mcp-server/src/*.test.ts`：会话缓存、工具回退、凭据边界回归。
- `skills/geekgeekrun/SKILL.md`、`packages/mcp-server/README.md`：审计结论与已知缺口。
- `openspec/KNOWN-ISSUES.md`：KI-48 状态更新。

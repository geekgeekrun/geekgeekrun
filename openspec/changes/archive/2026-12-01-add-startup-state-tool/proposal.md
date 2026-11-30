## Why

Agent 在开始求职前要先判断两件事：**用户是否已同意用户协议**、**筛选条件是否已配置**。现在 MCP 没有对应的查询能力：

- `get_config` 只返回文件名与修改时间，读不到 `boss.json` 的筛选字段；
- 协议标记 `<运行时目录>/storage/ui-first-launch-notice-flag` 位于 `storage/`，不在配置白名单内，任何工具都读不到。

结果是纯 MCP 客户端只能反复追问用户（无法验证），有本地 shell 的客户端则各自读文件（口径不一致）。这两种做法都绕过了工具层，也让凭据边界失去可测试性。

## What Changes

- 守护进程新增只读端点 `GET /api/startup-state`，返回：
  - `agreementAccepted`：协议标记文件是否存在；
  - `filters`：`boss.json` 的筛选摘要（城市、经验、薪资、三个职位正则、AI Prompt、排除公司正则、期望公司、组合筛选）与 `configured` 判定。
- 摘要**只含判断所需字段**：不返回配置全文、不返回 token、不返回 cookie 或简历正文。
- MCP 新增只读工具 `get_startup_state`，默认注册（与其它只读工具一致），失败时如实返回错误。
- 更新 `skills/geekgeekrun/SKILL.md` 的两项启动前检查：优先用工具查询，旧版 MCP 或纯 shell 场景保留文件读取作为回退。
- 更新 `packages/mcp-server/README.md` 的工具表。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `mcp-integration`: 新增「启动前置状态可查询（只读、不含凭据）」的要求与验收场景。

## Impact

- `packages/daemon/src/startup/`：新增摘要纯函数、控制器与测试；`app.module.ts` 注册控制器。
- `packages/mcp-server/src/`：`DaemonClient` 增加方法；`tools/index.ts` 注册工具；契约测试补齐入参与顺序。
- `skills/geekgeekrun/SKILL.md`、`skills/geekgeekrun-launch/SKILL.md`、`packages/mcp-server/README.md`：文档同步。
- 不改数据库 schema、不改 UI、不改现有配置读写语义。

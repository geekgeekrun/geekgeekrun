## Context

当前 MCP 会话只消费 `session-established`（`session.ts`），`worker-exited` 由守护进程在 `task-manager.service.ts` 的 exit handler 中广播一次，随后从 `workers` 与 `exitReports` 删除。`get_task_status` 直接调 `GET /api/tasks/:workerId`，任务退出后 404。

`mcp-server-and-skill` 的 0.1 要求审计 P1/P4 端点响应体；实际审计发现 `/api/config/:name` 可返回 `resumes.json` 正文。MCP 没有配置文件内容工具（`get_config` 只列清单），因此当前 MCP 可达面不包含它，但服务端没有做端点分级。

## Goals / Non-Goals

**Goals:**
- Agent 在任务结束后仍能读到最近一次退出原因。
- 退出原因缓存不改变运行中状态、不引入数据库 schema。
- 凭据边界有一条可执行的回归测试，而不是只靠文档承诺。

**Non-Goals:**
- 不把退出原因持久化到数据库；不新增 daemon 端点。
- 不重构 MCP 与 UI 共用的令牌体系；不引入客户端身份认证。
- 不把 `/api/config/:name` 改造成分级端点（当前 MCP 没有对应工具，先记录缺口）。

## Decisions

### D1：缓存放在 MCP 会话内存，而不是 daemon

`worker-exited` 已经携带完整 `reason`。MCP 在会话期间订阅并保存最近 N 条即可（按 workerId 覆盖、TTL 10 分钟、上限 100 条）。放在 daemon 会增加内存常驻与清理策略，而只有 Agent 需要「任务结束后还能查一次」。

备选：daemon 保留 `exitReports` 直到 TTL 过期——会扩大 daemon 状态面，且 MCP 仍需要读取路径。

### D2：`get_task_status` 的 404 回退形状

daemon 返回 404 时，若缓存里有该 workerId 的退出记录，返回：
`{ workerId, status: "exited", lastExit: { code, message, detail, at }, source: "session-cache" }`。
若没有缓存，保持现有错误。运行中的查询永远不读缓存，避免旧退出原因覆盖新任务。

### D3：凭据边界用「工具输出 + 端点审计」两层

- 测试遍历 `ALL_TOOL_NAMES`，在隔离运行时里放入带敏感内容的 `resumes.json` / cookie storage，断言任何工具输出都不含这些内容。
- 端点审计记录在 Skill/README：MCP 不注册配置内容工具；`/api/config/:name` 仍是界面专用。若未来新增配置内容工具，本测试必须先失败，提醒实现者补服务端脱敏或分级。

## Risks / Trade-offs

- **[WS 断线时缓存为空]** → 任务退出后仍返回原有错误；Skill 已说明「事件通道不可用时只能看运行中状态」。
- **[缓存键冲突]** → 以 workerId 为键，新任务启动时清除同键旧记录；TTL 兜底。
- **[审计测试依赖真实 daemon]** → 放在 `mcp-server` 集成测试中，使用隔离运行时；不触达真实 `~/.geekgeekrun`。

## Migration Plan

无数据迁移。先接事件缓存与回退，再补审计测试；回滚只需删除缓存与回退分支，工具行为回到现状。

## Open Questions

（无）

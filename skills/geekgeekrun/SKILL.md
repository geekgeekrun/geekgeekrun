# geekgeekrun — Agent 交互指南

> 本文档告诉 Agent **怎么安全、高效地操作 geekgeekrun**。它不是工具清单——
> 工具会随版本演进，但交互模式和安全边界不变。

## 交互模式：先查后动 + 轮询

geekgeekrun 的核心操作（爬开聊、投简历、抓 BOSS 直聘消息）都是**分钟级长时任务**。
直接 `start_task` 然后傻等会把你的上下文窗口吃光。

正确节奏：

```
1. list_tasks     → 看有没有同类任务已经在跑。有就用它，别重复启动。
2. start_task     → 立即返回 taskId。它可能跑 5-30 分钟。
3. get_task_status → 每隔 15-30 秒查一次。看 uptime、已处理数量、阶段变化判断进展。
4. 结束后           → 看 exit_report。detail 字段告诉你为什么停了，重试前先读。
```

**不要阻塞等待**。任务可能因为 BOSS 风控、网络抖动、验证码等原因中断——
你需要及时发现，而不是被一个 `await` 卡死。

## 停止任务的两种方式

- **非常驻任务**（默认）：Agent 进程退出时自动停止。适合一次性投递一批。
- **常驻任务**（`persistent=true`）：Agent 走了也继续跑。用于定时爬取、长时监控。

什么时候用哪个：
- 用户说"帮我投 10 家" → 非常驻
- 用户说"每小时刷新一次职位列表" → 常驻

## 安全边界：不要索要凭据

geekgeekrun 存着用户的 BOSS cookie 和简历原文。MCP 层**永远不会把这些内容**返回给你：

- `get_config` 不会返回 cookie——只会说"凭据有效，过期时间 2026-12-31"
- `tail_logs` 里出现的 cookie/JWT/hex 串会被自动替换成 `[REDACTED]`
- 不存在 `read_cookie`、`export_resume`、`exec_sql`、`read_file` 这类工具

**请不要尝试绕过**。这些脱敏是服务端硬做的，不是文档里的礼貌要求。

## 写权限：默认关闭

只读模式可用的工具：`list_tasks`、`get_task_status`、`query_chat_records`、
`query_job_library`、`get_config`、`list_schedules`、`tail_logs`。

要 `start_task` / `stop_task` / `update_config` / `upsert_schedule`，
MCP 进程启动时必须显式开写权限（`--write` 或 `GGR_MCP_WRITE_ENABLED=true`）。

如果你在工具列表里没看到写类工具，说明 MCP 是以只读模式启动的——
如实告诉用户"当前是只读模式，要写操作请加 --write 重启 MCP"。

## 故障排查

| 症状 | 先查什么 |
|---|---|
| 工具调用报连接错 | `tail_logs` 看 daemon 日志末尾。或 `list_tasks` 试其他工具确认是单点还是全局 |
| 任务立即退出 | `get_task_status` 的 exit_report。detail 字段通常有原因 |
| 任务反复重启 | `tail_logs` 搜 "restart"。看是不是 exit code 判定为 restartable 的 |
| Agent 进程被停后任务还在跑 | 那个任务声明了 `persistent=true`——这是预期行为，不是 bug |

## 坦白局限

请在以下情况如实告知用户：

- **MCP 与 daemon 共用令牌**：如果 Agent 进程被攻破，攻击者能做的事 = 令牌能做的事。
  我们用"写权限默认关闭 + 凭据不出口"缓解，不是假装令牌不会泄漏。
- **任务状态有几秒延迟**：daemon 广播到 MCP client 需要经过 HTTP 轮询，不是即时推送。
- **非常驻任务在 Agent 进程被杀时也会停**：进程退出 handler 需要几百毫秒来发 stop 请求——
  SIGKILL 来不及。这是设计上的取舍（宁可少跑一个任务，也不留无人认领的进程树）。

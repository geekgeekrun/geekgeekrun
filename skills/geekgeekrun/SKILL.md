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
4. 结束后           → 再查一次 get_task_status。任务已退出时返回 status="exited" 与
                      lastExit（code/message/detail/at）；detail 告诉你为什么停了，重试前先读。
```

退出原因来自 MCP 在当前进程内缓存的 `worker-exited` 事件，只在本次 MCP 会话有效
（TTL 10 分钟）。如果事件通道曾经断开，任务退出后仍可能查不到原因——这时如实告诉
用户，不要编造退出原因或反复重试。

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

- `get_config` 只返回配置文件的**清单与修改时间**，不含文件内容，因此也不会带出 cookie
- MCP 目前**没有** `tail_logs` 工具（依赖的端点尚未实现），不要假装能读日志
- 不存在的工具一律不要尝试编造结果：`read_cookie`、`export_resume`、`exec_sql`、`read_file` 这类工具都没有
- 已知缺口：守护进程的 `GET /api/config/:name` 仍可返回 `resumes.json` 正文，MCP
  **没有**调用它的工具；在服务端脱敏/端点分级完成前，不要要求或假设 Agent 能读配置正文

**请不要尝试绕过**。脱敏与写权限边界做在工具层，不是文档里的礼貌要求。

## 写权限：默认关闭

只读模式可用的工具：`list_tasks`、`get_task_status`、`query_chat_records`、
`query_job_library`、`get_config`、`list_schedules`。

要 `start_task` / `stop_task` / `update_config` / `upsert_schedule`，
MCP 进程启动时必须显式开写权限（`--write` 或 `GGR_MCP_WRITE_ENABLED=true`）。

`start_task` 只接受已知 worker：`geekAutoStartWithBossMain`（自动开聊）、
`readNoReplyAutoReminderMain`（已读不回催单）。它**不接受** `command` / `args`——
这是安全边界，不要试图从别处找命令执行入口。

如果你在工具列表里没看到写类工具，说明 MCP 是以只读模式启动的——
如实告诉用户"当前是只读模式，要写操作请加 --write 重启 MCP"。

## 故障排查

| 症状 | 先查什么 |
|---|---|
| 工具调用报连接错 | 用 `list_tasks` 试一下确认是单点还是全局；再查守护进程是否在跑、`GEEKGEEKRUN_HOME` 是否与界面一致 |
| 任务立即退出 | 再查一次 `get_task_status` 的 `lastExit`；detail 字段通常有原因 |
| 任务反复重启 | 看守护进程日志（`~/.geekgeekrun/log/`）；MCP 目前没有 `tail_logs` 工具 |
| Agent 进程被停后任务还在跑 | 那个任务声明了 `persistent=true`——这是预期行为，不是 bug |

## 坦白局限

请在以下情况如实告知用户：

- **MCP 与 daemon 共用令牌**：如果 Agent 进程被攻破，攻击者能做的事 = 令牌能做的事。
  我们用"写权限默认关闭 + 凭据不出口"缓解，不是假装令牌不会泄漏。
- **任务状态有几秒延迟**：MCP 通过 HTTP 轮询守护进程，不是守护进程推送。
- **非常驻任务在 Agent 进程退出时会被回收**：MCP 以 WS 会话接入守护进程，
  `SIGTERM` 与 `SIGKILL` 都会让守护进程看到会话断开并停掉其名下任务。
  例外是事件通道建不起来时（stderr 会明确写「降级为客户端自清理」），
  此时 `SIGKILL` 可能留下任务——遇到这种情况要如实告诉用户，不要假装已清理。

## 职位筛选 Prompt / 正则辅助

配置页的 Prompt 生成、Prompt 润色、Prompt→正则都复用用户已配置的 `llm.json`，
不会新增一套模型密钥；渲染层不接触密钥，调用发生在 Electron 主进程。

- 本 SKILL 是 Agent 的使用说明，**不是运行时可调用的 API**；不要把“读 SKILL”当成生成规则的前置条件。
- 生成正则后必须先展示字段级预览，用户确认后才写入表单；非法正则/模型失败时保持原表单不变。
- 历史与收藏只保存用户写的筛选文字/正则，不保存 cookie、密钥、简历正文。

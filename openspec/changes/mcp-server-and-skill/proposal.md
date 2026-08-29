## Why

到 P4 为止，这个程序的全部能力已经躺在一组 HTTP 端点与一条 WebSocket 事件流后面：启动/停止任务、查任务状态与截图、读写配置、查开聊记录与职位库。**它已经具备被 Agent 操作的条件，只差一层协议适配。**

而这件事对本程序的用户是有实际意义的：找工作这件事本身是「调研 + 批量沟通 + 跟进」的循环，Agent 恰好擅长其中的调研与跟进——「今天开聊的 30 家里哪些回了」「把这几家公司的岗位记录汇总一下」「LLM 配置是不是失效了」。这些都不需要新功能，只需要让 Agent 能问得到。

本变更是 P7：提供一个 MCP server，并为它写一份 skill，让 Agent 可以安全地操作本程序。

**安全边界是本变更的主体，不是附属品**：这个程序里存着用户的 BOSS 登录凭据与简历原文。让 Agent 能操作它，就必须同时明确哪些东西**永远不出口**。

## What Changes

- **新增 `packages/mcp-server`**：stdio MCP server，纯粹是守护进程 API 的客户端。启动时若守护进程不在则拉起（复用与界面相同的拉起路径）。
- **它自身注册为一个会话**：进程退出 → 它启动的任务默认停止（P2 的 owner 模型），除非调用方显式声明常驻。这条让「Agent 跑完就走」不会留下一堆无人认领的任务。
- **工具集**：`list_tasks` / `start_task` / `stop_task` / `get_task_status`（含最新截图）/ `query_chat_records` / `query_job_library` / `get_config` / `update_config` / `list_schedules` / `upsert_schedule` / `tail_logs`。
- **凭据不出口**：BOSS cookie 与简历原文 **MUST NOT** 经 MCP 返回，只暴露「是否有效 / 何时过期」这类判断性信息。这条 SHALL 有回归测试，而不只是文档里的一句话。
- **写类工具默认关闭**：`update_config` / `start_task` / `stop_task` / `upsert_schedule` 需显式开启才可用。默认只读。
- **Skill**：`skills/geekgeekrun/SKILL.md`，讲清「先查状态再动作」「任务是长时运行的，用轮询而非阻塞等待」「不要把凭据读进上下文」。
- **不做**：不新增任何业务能力——MCP 只暴露已有端点；不实现 MCP 侧的鉴权体系（沿用守护进程的令牌）；不提供直接执行 SQL 或读写任意文件的逃生舱工具。

## Capabilities

### New Capabilities

- `mcp-integration`: 面向 Agent 的操作接口契约——工具集的能力边界、凭据不出口的硬约束、写权限的默认关闭与显式开启、以及 MCP 客户端作为会话的归属与回收语义。

## Impact

- **新增**：`packages/mcp-server/`、`skills/geekgeekrun/SKILL.md`。
- **改动**：无（不修改任何现有 capability——MCP 是纯客户端）。
- **前置**：P1（端点）、P2（会话与 owner 模型）、P4（数据查询端点）。
- **风险**：中。风险不在实现，在**边界**：一个能读开聊记录、能改配置、能起任务的接口，如果同时能读出 cookie，就等于把账号交出去了。因此凭据脱敏必须是**可测试的断言**，覆盖全部工具的输出。
- **一个必须承认的局限**：MCP server 与守护进程之间用的是同一个本地令牌。Agent 进程一旦被攻破，它能做的事就是这个令牌能做的事。缓解手段是写权限默认关闭 + 凭据不出口，而不是假装令牌不会泄漏。

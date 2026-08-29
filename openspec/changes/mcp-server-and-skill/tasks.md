## 0. 边界核查（先于实现）

- [ ] 0.1 逐个核查 P1/P4 已落地的端点响应体，确认**没有任何一个**会返回 cookie 值、本地存储会话信息或简历正文；若有，先在服务端修正（design D2：脱敏必须做在服务端，否则每个新客户端都要再实现一遍）
- [ ] 0.2 区分「面向可信客户端」与「面向外部客户端」的端点集合，明确 MCP 只能访问后者

## 1. MCP server 骨架

- [ ] 1.1 新建 `packages/mcp-server`：stdio MCP，纯守护进程 API 客户端，**不直连数据库、不直接派生进程**（design D1）
- [ ] 1.2 启动时若守护进程不在则拉起，复用与界面相同的拉起路径，不另起一套
- [ ] 1.3 注册为一个会话；进程退出时其名下非常驻任务被回收（依赖 P2 的 owner 模型）

## 2. 工具集

- [ ] 2.1 只读工具：`list_tasks` / `get_task_status`（含最新截图）/ `query_chat_records` / `query_job_library` / `get_config` / `list_schedules` / `tail_logs`
- [ ] 2.2 写类工具：`start_task` / `stop_task` / `update_config` / `upsert_schedule`
- [ ] 2.3 写权限默认关闭，未开启时写类工具**不出现在工具列表中**（design D3：列出但报错会诱导 Agent 反复尝试）
- [ ] 2.4 `start_task` 立即返回任务标识，**MUST NOT** 阻塞等待任务结束
- [ ] 2.5 `start_task` 支持显式声明常驻（默认归属当前会话）
- [ ] 2.6 **不提供**任意 SQL / 任意文件 / 任意命令一类的逃生舱工具（design D4）

## 3. 边界的可测试化（本变更核心交付物）

- [ ] 3.1 回归测试：遍历**全部**工具的输出，断言不含 cookie 值、本地存储会话信息与简历正文
- [ ] 3.2 回归测试：错误信息与 `tail_logs` 的输出同样不泄漏凭据
- [ ] 3.3 回归测试：未开启写权限时，工具列表中不含任何写类工具
- [ ] 3.4 集成测试：MCP 进程退出 → 它起的非常驻任务停止；声明常驻的任务存活
- [ ] 3.5 集成测试：守护进程未运行时启动 MCP → 能拉起并接入

## 4. Skill

- [ ] 4.1 写 `skills/geekgeekrun/SKILL.md`，重点讲**交互模式**而非罗列工具（design D5）：长时任务用轮询、动作前先查状态、不要把凭据读进上下文、失败时读 `detail` 再决定是否重试
- [ ] 4.2 在说明中如实写明局限：MCP 与守护进程共用本地令牌，Agent 进程被攻破即等同于该令牌的权限（design 风险项，不粉饰）

## 5. 验收

- [ ] 5.1 `pnpm test:unit` 全绿
- [ ] 5.2 手工跑通一条闭环：查状态 → 起任务 → 轮询进展 → 任务结束读退出原因 → 查开聊记录
- [ ] 5.3 手工验证：MCP 进程 kill 后，它起的任务确实停止

## 6. 收尾

- [ ] 6.1 `openspec validate mcp-server-and-skill --strict` 通过
- [ ] 6.2 回答 design Open Question（写权限的开启方式）并记录实际选择
- [ ] 6.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P7 行标注对应的变更名

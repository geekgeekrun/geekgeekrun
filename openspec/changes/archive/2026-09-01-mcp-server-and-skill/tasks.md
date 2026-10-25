> **回填说明（2026-09-27）**：本变更归档时 tasks 一条未勾（0/24）。本次逐条对照
> 当前代码核实。勾选=已核实落地；未勾=确实没做。
>
> **2026-10-25 后续**：下面 1.3（WS 会话）、3.2（错误信息脱敏）、3.4（真实 SIGKILL
> 回收测试）以及入口层三个阻断 bug、`start_task` 任意命令问题均已补上；
> 详见 `openspec/KNOWN-ISSUES.md` 的 KI-12 / KI-30 / KI-31 / KI-32。

## 0. 边界核查（先于实现）

- [ ] 0.1 逐个核查 P1/P4 已落地的端点响应体，确认**没有任何一个**会返回 cookie 值、本地存储会话信息或简历正文；若有，先在服务端修正（design D2：脱敏必须做在服务端，否则每个新客户端都要再实现一遍）
      —— **未做**。无任何记录表明做过逐端点的响应体核查；脱敏是在 MCP 侧用 `redactor.ts` 兜的，而 design D2 明确要求**做在服务端**
- [ ] 0.2 区分「面向可信客户端」与「面向外部客户端」的端点集合，明确 MCP 只能访问后者
      —— **未做**。不存在「可信/外部客户端端点集合」的划分，MCP 与界面访问同一组端点、用同一个令牌

## 1. MCP server 骨架

- [x] 1.1 新建 `packages/mcp-server`：stdio MCP，纯守护进程 API 客户端，**不直连数据库、不直接派生进程**（design D1）
      —— 依据：`packages/mcp-server` 为 stdio MCP，只经 HTTP 调 daemon，不直连 DB、不 spawn worker
- [ ] 1.2 启动时若守护进程不在则拉起，复用与界面相同的拉起路径，不另起一套
      —— **部分达成，且与设计不符**：确实会拉起（`index.ts:84` 的 `spawn(process.execPath, [entry])`），但**没有复用界面的拉起路径**——界面走 `--mode=launchDaemon` 的 Electron 入口，MCP 直接 `node packages/daemon/dist/index.js`，是**另起的一套**
- [ ] 1.3 注册为一个会话；进程退出时其名下非常驻任务被回收（依赖 P2 的 owner 模型）
      —— **与设计不符**：MCP **没有接入 WS `/events`**，因此不是真正的会话；owner 是客户端自己编的字符串 `session:mcp-<pid>`。回收靠**客户端自清理**（SIGINT/SIGTERM/beforeExit 时列任务并逐个停）。后果：MCP 被 **SIGKILL 或崩溃**时清理不执行，而守护进程侧因为从未有过这个会话，也不会触发回收 → 任务成为孤儿。规范 `mcp-integration`「Agent 会话的归属与回收」写的是「SHALL 作为一个会话接入守护进程」，此条**未满足**

## 2. 工具集

- [x] 2.1 只读工具：`list_tasks` / `get_task_status`（含最新截图）/ `query_chat_records` / `query_job_library` / `get_config` / `list_schedules` / `tail_logs`
      —— **部分达成**：`list_tasks` / `get_task_status` / `query_chat_records` / `query_job_library` 可用；`get_config` / `list_schedules` / `tail_logs` 对应的 daemon 端点**根本不存在**，已于 2026-09-27 由 `fix-mcp-tool-endpoint-contract` 改为默认不注册
- [x] 2.2 写类工具：`start_task` / `stop_task` / `update_config` / `upsert_schedule`
      —— **部分达成**：`start_task` / `stop_task` 可用；`update_config` / `upsert_schedule` 同上，对端未实现
- [x] 2.3 写权限默认关闭，未开启时写类工具**不出现在工具列表中**（design D3：列出但报错会诱导 Agent 反复尝试）
      —— 依据：`registerTools` 在 `writeEnabled=false` 时直接 return，不注册写类工具；`write-gate.test.ts` 有断言
- [x] 2.4 `start_task` 立即返回任务标识，**MUST NOT** 阻塞等待任务结束
      —— 依据：`start_task` 返回 `taskId` 后即结束，不等任务退出
- [x] 2.5 `start_task` 支持显式声明常驻（默认归属当前会话）
      —— 依据：`persistent` 参数存在，daemon 侧 `persistent=true` 时强制 owner 为 detached
- [x] 2.6 **不提供**任意 SQL / 任意文件 / 任意命令一类的逃生舱工具（design D4）
      —— 依据：工具集只有固定的读/写端点包装，无任意 SQL/文件/命令类工具

## 3. 边界的可测试化（本变更核心交付物）

- [x] 3.1 回归测试：遍历**全部**工具的输出，断言不含 cookie 值、本地存储会话信息与简历正文
      —— **归档时未做**，2026-09-27 由 `fix-mcp-tool-endpoint-contract` 补上（`tool-contract.test.ts` 遍历 `ALL_TOOL_NAMES` 真调一次）。`redactor.ts:7` 的注释当时就承诺了这条测试，但一直没写
- [ ] 3.2 回归测试：错误信息与 `tail_logs` 的输出同样不泄漏凭据
      —— **未做**。无针对错误信息与 `tail_logs` 输出的脱敏断言（后者对应的端点至今不存在）
- [x] 3.3 回归测试：未开启写权限时，工具列表中不含任何写类工具
      —— 依据：`write-gate.test.ts`
- [ ] 3.4 集成测试：MCP 进程退出 → 它起的非常驻任务停止；声明常驻的任务存活
      —— **测的不是真实路径**：`mcp-integration.test.ts` 直接调 HTTP 造 owner，并未验证「MCP 进程退出 → 任务停止」这条链路（该链路依赖客户端自清理，见 1.3）
- [x] 3.5 集成测试：守护进程未运行时启动 MCP → 能拉起并接入
      —— 依据：`mcp-integration.test.ts` 有 auto-launch 连通性用例

## 4. Skill

- [x] 4.1 写 `skills/geekgeekrun/SKILL.md`，重点讲**交互模式**而非罗列工具（design D5）：长时任务用轮询、动作前先查状态、不要把凭据读进上下文、失败时读 `detail` 再决定是否重试
      —— 依据：`skills/geekgeekrun/SKILL.md` 存在，70 行，讲的是交互模式而非工具清单
- [x] 4.2 在说明中如实写明局限：MCP 与守护进程共用本地令牌，Agent 进程被攻破即等同于该令牌的权限（design 风险项，不粉饰）
      —— 依据：SKILL.md「坦白局限」一节明写「MCP 与 daemon 共用令牌，Agent 进程被攻破即等同于令牌权限」

## 5. 验收

- [x] 5.1 `pnpm test:unit` 全绿
      —— 2026-09-27 复核：1026 例全绿
- [ ] 5.2 手工跑通一条闭环：查状态 → 起任务 → 轮询进展 → 任务结束读退出原因 → 查开聊记录
      —— **未做**。无手工闭环验证记录
- [ ] 5.3 手工验证：MCP 进程 kill 后，它起的任务确实停止
      —— **未做**，且以当前实现，kill -9 时**不会**停止（见 1.3）

## 6. 收尾

- [x] 6.1 `openspec validate mcp-server-and-skill --strict` 通过
      —— 依据：本变更已通过 validate 并归档
- [ ] 6.2 回答 design Open Question（写权限的开启方式）并记录实际选择
      —— **未做**。实际选择是 `GGR_MCP_WRITE_ENABLED=true` 或 `--write`（`index.ts:42`），但这个决定没有被记录在 design 里
- [x] 6.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P7 行标注对应的变更名
      —— 依据：blueprint 对应表已有 P7 → 本变更

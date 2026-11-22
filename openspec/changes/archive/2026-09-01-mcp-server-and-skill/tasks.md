> **回填说明（2026-09-27）**：本变更归档时 tasks 一条未勾（0/24）。本次逐条对照
> 当前代码核实。勾选=已核实落地；未勾=确实没做。
>
> **2026-10-25 后续**：下面 1.3（WS 会话）、3.2（错误信息脱敏）、3.4（真实 SIGKILL
> 回收测试）以及入口层三个阻断 bug、`start_task` 任意命令问题均已补上；
> 详见 `openspec/KNOWN-ISSUES.md` 的 KI-12 / KI-30 / KI-31 / KI-32。
>
> **2026-11-22 复核**：0.1/0.2/1.2/5.2 仍未完成或已按新口径废弃，改为非勾选记录；
> 1.3/3.2/3.4/5.3/6.2 按当前代码与测试复核后勾选。偏离与决策见 `design.md` 末尾的
> 「2026-11-22 复核记录」。

## 0. 边界核查（先于实现）

- 0.1 逐个核查 P1/P4 已落地的端点响应体，确认**没有任何一个**会返回 cookie 值、本地存储会话信息或简历正文；若有，先在服务端修正（design D2：脱敏必须做在服务端，否则每个新客户端都要再实现一遍）
      —— **2026-11-22 复核：未按 D2 完成**。MCP 注册工具本身不返回凭据（工具不调用
      `/api/config/:name`，配置白名单也刻意排除了 `boss-cookies.json` 等 storage 文件）；
      但 `/api/config/:name` 仍会向任何持令牌者返回 `resumes.json` 正文，服务端没有做
      「可信/外部客户端」分级。实际边界改由 MCP 工具白名单约束，见 0.2 与 design 复核记录。
      **2026-11-22 后续**：`harden-mcp-boundary-and-exit-visibility` 补了遍历全部工具的
      凭据哨兵回归测试，并把该端点缺口写进 MCP README/SKILL；服务端分级仍未做，保留为已知缺口。
- 0.2 区分「面向可信客户端」与「面向外部客户端」的端点集合，明确 MCP 只能访问后者
      —— **2026-11-22 已废弃（架构口径调整）**：未实现端点级集合。MCP 与 UI 共用同一令牌
      和同一组端点，边界由三层约束兜住：(a) MCP 只注册固定工具；(b) `start_task` 只接受
      已知 worker 名（`POST /api/tasks/known`）；(c) MCP 侧 `redact()` 兜底。共用令牌的
      局限已如实写入 `SKILL.md` 与 `README.md`。

## 1. MCP server 骨架

- [x] 1.1 新建 `packages/mcp-server`：stdio MCP，纯守护进程 API 客户端，**不直连数据库、不直接派生进程**（design D1）
      —— 依据：`packages/mcp-server` 为 stdio MCP，只经 HTTP 调 daemon，不直连 DB、不 spawn worker
- 1.2 启动时若守护进程不在则拉起，复用与界面相同的拉起路径，不另起一套
      —— **2026-11-22 偏离并接受**：MCP 是独立 Node CLI，运行环境通常没有 Electron，
      无法复用界面的 `--mode=launchDaemon` 入口；直接
      `spawn(process.execPath, [packages/daemon/dist/index.js])` 是它的正确拉起路径
      （KI-30/KI-32 修复后已验证可用）。界面链路仍只服务 Electron。
- [x] 1.3 注册为一个会话；进程退出时其名下非常驻任务被回收（依赖 P2 的 owner 模型）
      —— **2026-11-22 复核**：`session.ts` 连 WS `/events`，收到 `session-established`
      后用服务端下发的 `session:<id>` 作 owner；`entrypoint.e2e.test.ts` 用真实子进程断言
      owner 形如 `session:<uuid>`，且 SIGKILL 后任务被守护进程回收（KI-12）。

## 2. 工具集

- [x] 2.1 只读工具：`list_tasks` / `get_task_status`（含最新截图）/ `query_chat_records` / `query_job_library` / `get_config` / `list_schedules` / `tail_logs`
      —— **部分达成**：`list_tasks` / `get_task_status` / `query_chat_records` / `query_job_library` 可用；`get_config` / `list_schedules` 的对端端点已于 2026-09-27 落地；`tail_logs` 对应的 daemon 端点**仍不存在**，默认不注册（`PENDING_READ_TOOL_NAMES`）
- [x] 2.2 写类工具：`start_task` / `stop_task` / `update_config` / `upsert_schedule`
      —— **已达成**：四个工具均可用；`start_task` 只接受已知 worker 名，不再接受 command/args（KI-31）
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
- [x] 3.2 回归测试：错误信息与 `tail_logs` 的输出同样不泄漏凭据
      —— **2026-11-22 复核**：`tools/index.ts` 的 `fail()` 对错误信息调用 `redact()`；
      `redactor.test.ts` 的「错误信息与日志同样脱敏」覆盖错误对象与 tail_logs 风格日志字符串；
      `tail_logs` 的对端端点不存在，工具默认不注册，故无真实日志出口。
- [x] 3.3 回归测试：未开启写权限时，工具列表中不含任何写类工具
      —— 依据：`write-gate.test.ts`
- [x] 3.4 集成测试：MCP 进程退出 → 它起的非常驻任务停止；声明常驻的任务存活
      —— **2026-11-22 复核**：`entrypoint.e2e.test.ts` 真实 spawn MCP 子进程，`start_task`
      后 SIGKILL，断言守护进程按 WS 会话回收；`mcp-integration.test.ts` 覆盖 `persistent=true`
      强制 detached、不同 owner 不误停。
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
- [x] 5.2 手工跑通一条闭环：查状态 → 起任务 → 轮询进展 → 任务结束读退出原因 → 查开聊记录
      —— **2026-11-22 由 `harden-mcp-boundary-and-exit-visibility` 补齐**：MCP 会话缓存
      `worker-exited`，`get_task_status` 在任务退出后返回 `status: "exited"` + `lastExit`；
      `entrypoint.e2e.test.ts` 用 150ms 短命任务真实验证；KI-48 FIXED。
- [x] 5.3 手工验证：MCP 进程 kill 后，它起的任务确实停止
      —— **2026-11-22 复核**：`entrypoint.e2e.test.ts` 的 SIGKILL 用例已从手工验证升级为
      真实子进程自动验证（owner 为 WS 会话 id，5 秒内任务被回收）。

## 6. 收尾

- [x] 6.1 `openspec validate mcp-server-and-skill --strict` 通过
      —— 依据：本变更已通过 validate 并归档
- [x] 6.2 回答 design Open Question（写权限的开启方式）并记录实际选择
      —— **2026-11-22 补记**：实际选择为环境变量 `GGR_MCP_WRITE_ENABLED=true` 或命令行
      `--write`（`index.ts` 的 `parseArgs`）；已写入 `design.md` 的「2026-11-22 复核记录」。
- [x] 6.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P7 行标注对应的变更名
      —— 依据：blueprint 对应表已有 P7 → 本变更

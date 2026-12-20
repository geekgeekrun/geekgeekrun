# @geekgeekrun/mcp-server

把 geekgeekrun 守护进程的能力暴露给 Agent 的 **stdio MCP server**。它不直连数据库、
不自己派生任务；所有操作都经守护进程的本地 HTTP 端点。

## 构建与启动

```bash
# 1. 构建（产物在 dist/index.js）
pnpm --filter @geekgeekrun/mcp-server build

# 2. 直接启动（默认只读）
node packages/mcp-server/dist/index.js

# 3. 开启写类工具（二选一）
node packages/mcp-server/dist/index.js --write
GGR_MCP_WRITE_ENABLED=true node packages/mcp-server/dist/index.js
```

MCP 是 stdio 服务，通常由 MCP 客户端（Claude Desktop、Cherry Studio 等）拉起，
不需要手工常驻。

## 客户端配置（mcpServers）

把 `<仓库绝对路径>` 换成你机器上的路径：

```json
{
  "mcpServers": {
    "geekgeekrun": {
      "command": "node",
      "args": ["<仓库绝对路径>/packages/mcp-server/dist/index.js"],
      "env": {
        "GEEKGEEKRUN_HOME": "<可选：自定义运行时目录>",
        "GGR_MCP_WRITE_ENABLED": "false"
      }
    }
  }
}
```

> Windows 上 `args` 里的路径同样用正斜杠或双反斜杠均可；`command` 建议写
> `node` 的绝对路径，避免 MCP 客户端继承到的 Node 版本与仓库不一致
> （`better-sqlite3` 的 ABI 跟 Node 版本走）。

## 它与守护进程的关系

- **发现**：从 `GEEKGEEKRUN_HOME/run/daemon.lock`（缺省
  `~/.geekgeekrun/run/daemon.lock`）读端口与令牌。守护进程重启换端口后，
  下一次连接会重新读锁文件。
- **拉起**：锁文件不存在时，MCP 会尝试 `node packages/daemon/dist/index.js`
  拉起守护进程（最多等 8 秒）。若找不到产物，先执行
  `pnpm --filter @geekgeekrun/daemon build`。
- **会话**：MCP 会连上守护进程的 `/events` 作为一个**真会话**。它启动的
  非 `persistent` 任务归属该会话——MCP 被 `SIGKILL` / 崩溃时，守护进程会回收
  这些任务。`persistent: true` 的任务保持常驻。
- **任务退出原因**：MCP 在会话期间缓存 `worker-exited`（按 workerId 覆盖，
  TTL 10 分钟）。任务退出后 `get_task_status` 会回退返回
  `status: "exited"` 与 `lastExit`（code / message / detail / at）。缓存只在
  当前 MCP 进程内有效；事件通道断开时读不到，工具会如实返回错误。
- **令牌**：MCP 与守护进程共用锁文件里的本地令牌。Agent 进程被攻破等同于
  该令牌的权限，这是已写入说明的局限。

## 工具

只读（默认可用）：

| 工具 | 作用 |
|---|---|
| `list_tasks` | 列出运行中的任务 |
| `get_task_status` | 查单个任务状态（含最新截图） |
| `query_chat_records` | 开聊记录分页 |
| `query_job_library` | 职位库分页 |
| `get_config` | 配置文件**清单**与修改时间（不含内容） |
| `get_startup_state` | 启动前置状态：协议是否已同意、筛选是否已配置（摘要，不含凭据） |
| `list_schedules` | 定时任务列表 |

写类（需 `--write` / `GGR_MCP_WRITE_ENABLED=true`）：

| 工具 | 作用 |
|---|---|
| `start_task` | 启动已知 worker（见下），立即返回 `taskId` |
| `stop_task` | 停止任务 |
| `update_config` | 整份覆盖写入白名单内的配置文件 |
| `configure_filters` | 把用户的一句话写成筛选条件：`regex` 走应用同款生成器，`ai` 写 AI 筛选 Prompt |
| `upsert_schedule` | 新增/更新一条固定间隔定时任务 |
| `ensure_skill_version` | Skill 启动前自检：只自动升级本程序安装且版本较低的副本，其余只报告 |
| `import_resumes` | 以本次上传为准导入 Agent 已解析的简历：命中已有简历则直接启用，其余历史停用保留，只返回元数据 |

`tail_logs` 依赖的 `/api/logs/tail` 端点尚未实现，因此**不会出现在工具列表里**。

### 凭据边界与已知缺口

MCP 没有读取配置文件正文的工具：`get_config` 只返回文件名与修改时间。
但守护进程的 `GET /api/config/:name` 本身仍可返回 `resumes.json` 正文，它是
**界面专用**的通用配置读取端点，服务端还没有做「可信客户端 / 外部客户端」分级。

在端点分级或服务端脱敏完成前，**不要给 MCP 新增读取配置文件正文的工具**。
`tool-contract.test.ts` 会在隔离运行时放入带哨兵值的 `resumes.json` 与 cookie
storage，遍历全部工具输出；新增工具若把内容带出来，测试会失败。

### start_task 只接受已知 worker

出于安全边界，`start_task` **不接受** `command` / `args`，只接受：

- `geekAutoStartWithBossMain` —— 自动开聊主任务
- `readNoReplyAutoReminderMain` —— 已读不回催单主任务

守护进程用与界面链路相同的约定拼出 Electron 入口参数
（`GEEKGEEKRUN_UI_ENTRY_ARGS`）。因此只有**由界面拉起的守护进程**才能派生
这些 worker；纯 CLI 拉起的守护进程会返回 409 并说明原因，而不是静默起错进程。

想新增可由 Agent 启动的任务：在
`packages/protocol/worker-modes.mjs` 的 `KNOWN_WORKER_MODES` 里登记，
并在 `main/index.ts` 里有对应 `--mode` 分支。

## 排查

| 症状 | 先查 |
|---|---|
| 工具调用报 `daemon not reachable` | 锁文件路径（`GEEKGEEKRUN_HOME` 是否与界面一致）；守护进程是否在跑 |
| 启动即 `fatal` | 先 `pnpm --filter @geekgeekrun/mcp-server build`；看 stderr 的首行错误 |
| `start_task` 返回 409 | 守护进程不是界面拉起的（缺 `GEEKGEEKRUN_UI_ENTRY_ARGS`），从界面启动应用后再试 |
| 任务在 MCP 退出后还在跑 | 它被声明为 `persistent: true`；用 `stop_task` 停 |

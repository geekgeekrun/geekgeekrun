## Why

> **回溯立项**：实现已先行落地（`9e5719c fix(mcp): 修掉工具契约`），此处补齐规范工件。

起真实守护进程逐端点探测的结果：MCP 暴露的 **11 个工具，只有 4 个真能用**。
两类不同的错：

**一、查询名写错（2 个）。** 工具层传 `chat_records` / `job_library`，
而守护进程 `data/queries.ts` 的 `QUERY_SPECS` 认的是
`autoStartChatRecord` / `jobLibrary`，一调就命中 `UNKNOWN_RECORD_QUERY` 404。
另有一条未被工具暴露但同样错：`getJobHistory` 用 `/api/records/job/:id`，
实际路由是 `job-history/:encryptJobId`。

**二、对端端点根本不存在（5 个）。**
`get_config` / `update_config` / `list_schedules` / `upsert_schedule` / `tail_logs`
依赖 `/api/config`、`/api/schedules`、`/api/logs/tail` —— 这三组要等
`daemon-config-api` 与 `schedules-engine` 落地。**MCP 这一阶段是先于它的依赖归档的。**

这两类都只在真正发出请求时才暴露，而 `mcp-integration.test.ts` 只覆盖 tasks 相关
端点，从未遍历工具清单。`redactor.ts` 的注释里写着「回归测试将遍历全部工具输出」
——那个测试一直没写。

这件事的危害比「工具不存在」更大：现有规范已经确立了原则——
「未开启时，这些工具 MUST NOT 出现在工具列表中（而非『列出但调用报错』）——
让 Agent 看见一个用不了的能力只会诱导它反复尝试」。
而这 7 个工具正是「列出但调用报错」。

## What Changes

- 修正 2 处查询名与 1 处路由；合法查询名集中声明为 `DaemonClient.RECORD_QUERY_NAMES`。
- 5 个依赖未落地端点的工具改为 `pendingEndpointsReady` 开关控制，**默认不注册**；
  名字单列 `PENDING_READ_TOOL_NAMES` / `PENDING_WRITE_TOOL_NAMES`，
  对端就绪时并回 `READ_TOOL_NAMES` / `WRITE_TOOL_NAMES` 即可。客户端方法保留。
- 新增 `tool-contract.test.ts`：起真实守护进程，把每个注册的 handler 真调一次。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
- `mcp-integration`: 新增一条 requirement——「工具只在其依赖的服务端能力就绪时注册」。
  这是把既有的「写类能力默认关闭」背后的原则（不要让 Agent 看见用不了的能力）
  推广到「对端端点尚未实现」这种情形。

## Impact

- **代码**：`mcp-server/src/{daemon-client,tools/index}.ts`、
  新增 `tool-contract.test.ts`、更新 `write-gate.test.ts`。
- **行为**：工具列表从 11 个（7 个报错）变为 4 个（全部可用）。
  这是**减少**暴露面，对已接入的客户端表现为若干工具消失——但那些工具本来就只会报错。
- **风险**：低。被摘掉的工具此前 100% 失败。
- **后续**：`daemon-config-api` 与 `schedules-engine` 落地时，把
  `PENDING_*_TOOL_NAMES` 并回主清单并打开开关。

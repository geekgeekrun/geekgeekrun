## Why

已读不回提醒从 Puppeteer 迁到 Playwright 后，`page.evaluate` 仍直接返回 `__vue__` 上的 Vue 实例/响应式对象（`userInfo`、`boss`、`records$`、`conversation$`、`selectedFriend$`）。Playwright 会按 JSON 序列化返回值，但迁移任务 5.2 要求的「实测返回值并收窄为 JSON 可序列化子集」从未做过，相关路径还留着 6 个 TS2339 类型错误。一旦某个对象带循环引用或函数，取值会变成 `undefined` 或直接抛错，表现为提醒逻辑静默失效。

## What Changes

- 在 `page.evaluate` 内部把需要的数据映射成**显式字段的普通对象/数组**再返回；MUST NOT 返回 Vue 实例、响应式对象、函数或 DOM 节点。
- 覆盖提醒流程用到的五类读取：当前用户信息、当前 BOSS、聊天消息列表、会话信息、选中好友信息。
- 为映射结果补 TypeScript 类型，清理这些路径上的 TS2339。
- 新增纯函数映射与单测；在本地 fixture 页上补一条 `page.evaluate` 序列化测试（不触达 BOSS）；真实 BOSS 多轮运行仍作为人工验收。
- 不改变业务判定字段与提醒行为；只改变跨进程传输的形状。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `read-no-reply-reminder`: 新增「Vue 内部状态跨 `page.evaluate` 只传 JSON 可序列化子集」的约束。

## Impact

- `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`：五处 `page.evaluate` 的返回值映射。
- 可能新增同目录的映射函数与类型文件，便于单测。
- `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN` 的测试：映射单测与本地 fixture 页测试。
- 不涉及配置、daemon 端点或数据库 schema。

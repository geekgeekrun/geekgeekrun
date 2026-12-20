## Why

> **回溯立项**：实现已先行落地（`9881c66 fix(daemon,ui): 打通会话归属`），
> 此处补齐规范工件。

三个问题连在一起，**单修任何一个都不产生用户可见变化**：

**一、点「运行」启动不了任何任务。**
`connect-to-daemon` 把 `user-process-register` 映射到 `POST /api/sessions`，
而守护进程的 `SessionsController` **只有 `@Get()`**，该请求恒 404。它带
`needCallback: true`，于是 `sendToDaemon` 抛错，其后的 `get-status` /
`createRunRecord` / `start-worker` 一步都执行不到。
逃逸原因：`run-common.test.ts` 把整个 `connect-to-daemon` 模块 `vi.mock` 掉了，
断言的是「用什么参数调了它」，而不是「对端存不存在」。

**二、归属不变式在生产里从不成立。**
`daemon-lifecycle` 早已写明「owner 消失 ⇒ 其名下 task 停止」，
`OwnershipRegistry` 也有完整实现与单测——但 `takeAllOwnedBy` / `tasksOwnedBy` /
`ownerOf` 全仓**只被单测调用**。`events-server` 的 `close` 只做 `sessions.remove`，
从不回收任务；心跳判死那条路径连 `close` 都不走。规范对、数据结构对、
就是没有执行点。

**三、界面启动的任务一律落到 `detached`。**
`start-worker` 映射不带 `owner`，`task-manager` 按 `owner ?? 'detached'` 处理。
即使修好（二），主路径也照不到。

根因是一处**缺失的协议**：sessionId 由服务端生成却从不下发，客户端无从声明归属。

## What Changes

- 守护进程在 WebSocket 建连后**主动下发** `session-established`（含 sessionId）。
- 客户端记住它，并在 `start-worker` 时带上 `owner: session:<id>` 与 `persistent`。
- `connectToDaemon()` 改为**等握手帧到手才算连上**（3s 兜底），
  否则调用方紧接着发 `start-worker` 时 sessionId 可能仍为 null。
- `events-server` 新增幂等的 `forget()`，`close` / `error` / **心跳判死**三条路径
  统一收口，经注入的 `onSessionGone` 回调触发回收。
- `TaskManagerService` 新增 `stopTasksOwnedBy(owner)`。
- **删除** `user-process-register` 这条映射与它的两个调用点。
- 补齐三处 unhandled rejection 的错误处理。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
- `daemon-service`: 新增一条 requirement——「会话身份 SHALL 在建连时下发给客户端」。
  这是归属模型能落地的前提；此前服务端自己生成 sessionId 却不告诉任何人，
  于是 `daemon-lifecycle` 里那条归属不变式在生产中无从成立。

> `daemon-lifecycle` 的「Session / Task / Owner 三个概念与归属不变式」与
> `daemon-service` 的「WebSocket 会话的建立与注销」**无需改动**——它们描述的意图
> 本来就是对的，本变更是让代码追上规范，不是改规范。

## Impact

- **代码**：`daemon/src/events/events-server.ts`、`daemon/src/index.ts`、
  `daemon/src/tasks/task-manager.service.ts`、
  `ui/src/main/flow/OPEN_SETTING_WINDOW/{connect-to-daemon,index}.ts`、
  `ui/src/main/features/run-common.ts`、`ui/src/main/index.ts`。
- **行为**：点「运行」能正常启动任务；关闭界面（或界面被强杀、心跳判死）时，
  其名下的非常驻任务会被回收，常驻任务与其它会话的任务不受影响。
- **归属语义并非新决定**：`c4ebdb0` 的 `pm/daemon.js:208` 每次 `start-worker`
  都无条件登记 `socket → workerId`，`:86` 的 socket close 里逐个 `stopWorker`。
  「谁启动的、谁断开就停」本来就是重构前的默认行为，旧实现里根本没有 `detached`
  这个概念。本变更是**恢复**它，不是引入它。
- **风险**：中。关闭界面会停掉任务是恢复旧行为，但若用户已习惯了重构期间
  「关窗口任务还在」的（错误）表现，会感知为行为变化。

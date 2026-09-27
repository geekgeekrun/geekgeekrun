## Context

归属模型的三个部件——登记表、回收触发点、归属声明——只有第一个是完整的。
规范把不变式写清楚了，单测也覆盖了数据结构，但两端之间少了一根线：
**客户端不知道自己的会话 id**。

## Goals / Non-Goals

**Goals**
- 让 `daemon-lifecycle` 已声明的归属不变式在生产中真正成立。
- 修掉主流程的 404 阻断。
- 补上能拦住同类问题的契约测试。

**Non-Goals**
- 不引入 HTTP 侧的会话概念。
- 不改变 `detached` / `schedule` 两类归属的语义。

## Decisions

### D1：删除 `user-process-register`，不补 `POST /api/sessions`

两条路可选：给 daemon 补一个 `@Post()`，或删掉这条映射。选后者。

会话身份在新架构里**本来就是 WebSocket 连接**——`events-server` 每条连接生成一个
sessionId 并登记。再加一个 HTTP 注册端点会造出**第二种**会话概念，且与 WS 的
生命周期脱钩：HTTP 注册的会话何时注销？断开哪条连接算它消失？这些问题没有好答案，
因为它本来就不该存在。

### D2：sessionId 由服务端在建连时下发

服务端生成 id 是对的（客户端自报 id 不可信）。缺的只是把它告诉客户端。
建连后立刻 `send({ type: 'session-established', sessionId })`，
这是现有单向广播通道上最小的增量。

### D3：`connectToDaemon()` 等握手帧，而不是 `open` 就 resolve

**这条是被压测逼出来的，不是设计时想到的。** 最初在 `open` 时 resolve，
契约测试偶发红：`session-established` 是 `open` 之后的一帧，调用方紧接着发
`start-worker` 时 sessionId 可能仍为 null——任务照样落到 `detached`，
正是本变更要修的那类问题，差点在修它的过程中重新引入。

兜底 3s：对端若是旧版守护进程（不发握手帧），不能把界面卡死，照常 resolve，
只是没有归属。

### D4：`forget()` 幂等收口三条路径

会话消失有三条路径：`close`、`error`、心跳判死。此前它们各自只做
`sessions.remove`，而心跳判死那条连对应的清理都没有。用一个幂等的 `forget()`
收口，避免「又漏掉一条」——这正是原实现犯的错。

### D5：回收逻辑经回调注入，事件通道不依赖 TaskManagerService

`events-server` 不该知道「任务」这件事，它只负责如实报告「这个会话没了」。
`onSessionGone` 由 `index.ts` 装配时注入。

### D6：`stopTasksOwnedBy` 按 taskId 反查 workerId，只停当前实例

同一个 `workerId` 可能已经重启成了新实例，那一次运行不属于这个 owner。
比对 `info.taskId === taskId` 才停，避免误杀。
`detached` 在登记表里本就不记账，`takeAllOwnedBy` 恒返回空——常驻任务不会被连坐。

### D7：拿不到 sessionId 时不带 owner

守护进程按 `detached` 处理。宁可任务多活着，也不要因为一个缺失的 id 把它莫名杀掉。

## Risks

- **关闭界面会停掉任务**：这是恢复重构前的行为（见 proposal 的佐证），
  但重构期间的错误表现可能已被当成预期。若确实需要「关窗口后继续跑」，
  正确做法是走 `persistent`，而不是让归属失效。
- **握手等待引入建连延迟**：正常情况下是一个 RTT；异常情况下最多 3s 兜底。

## Migration Plan

无数据迁移。`user-process-register` 的删除是纯删除——该端点从来就不存在，
不存在兼容性问题。

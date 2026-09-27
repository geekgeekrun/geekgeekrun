## 1. 会话身份下发（守护进程侧）

- [x] 1.1 `events-server` 建连后下发 `session-established`（含 sessionId）
- [x] 1.2 新增幂等 `forget()`，`close` / `error` / 心跳判死三条路径收口到它
- [x] 1.3 `attachEventsServer` 增加 `onSessionGone` 回调参数（不直接依赖 TaskManagerService）
- [x] 1.4 `TaskManagerService.stopTasksOwnedBy(owner)`：taskId → workerId 反查，
      只停当前实例；detached 恒为空
- [x] 1.5 `index.ts` 装配 `onSessionGone` → `stopTasksOwnedBy(sessionOwner(id))`

## 2. 归属声明（客户端侧）

- [x] 2.1 `connect-to-daemon` 捕获并保存 sessionId，导出 `getSessionId()`
- [x] 2.2 `connectToDaemon()` 改为等握手帧才 resolve，3s 兜底
- [x] 2.3 `start-worker` 映射带上 `owner: session:<id>` 与 `persistent`
- [x] 2.4 拿不到 sessionId 时不带 owner（按 detached 处理）

## 3. 删除 404 映射与补错误处理

- [x] 3.1 删除 `user-process-register` 映射
- [x] 3.2 删除 `run-common.ts` 与 `OPEN_SETTING_WINDOW/index.ts` 的两个调用点
- [x] 3.3 `main/index.ts` 的入口 async IIFE 补 `.catch`
- [x] 3.4 `OPEN_SETTING_WINDOW` 的 `whenReady.then` 补 `.catch`
- [x] 3.5 顺带：`connect-to-daemon` 的模块级 `wasConnected` 改为 handler 内局部量

## 4. 测试

- [x] 4.1 `session-ownership.test.ts`：真实 daemon + 真实 WS + 真实子进程，
      覆盖规范三个 Scenario（断开回收 / 常驻不受影响 / 不连坐其它会话）
- [x] 4.2 **验证能看见失败**：摘掉 `onSessionGone` 接线后 3 例转红
- [x] 4.3 `connect-to-daemon.contract.test.ts`：**不 mock 传输层**，
      起真实 daemon 逐条打通全部 7 条 type 映射
- [x] 4.4 断言 `start-worker` 起来的任务 owner 确为本会话
- [x] 4.5 导出 `MAPPED_MESSAGE_TYPES` 并断言「映射表每条都被覆盖」，防止新增映射漏测
- [x] 4.6 **验证能看见失败**：往映射表塞一条未验证的 type，该用例立刻红
- [x] 4.7 修 `service.test.ts`「广播只发给已建立的会话」——它用 `once('message')`
      取第一帧，与新增的握手帧抢跑（本变更引入，非既有 flake）
- [x] 4.8 契约测试独占运行时目录，消除与同 worker 内其它 daemon 用例的锁文件竞争

## 5. 验收

- [x] 5.1 `pnpm test:unit` 全绿
- [x] 5.2 `pnpm --filter geekgeekrun-ui build` 绿
- [x] 5.3 连续多轮压测无 flake

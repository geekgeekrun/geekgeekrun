## 1. 让覆盖率数字可信

- [x] 1.1 vitest 增加 alias：`@geekgeekrun/daemon` → `packages/daemon/src/index.ts`
- [x] 1.2 确认 task-manager.service.ts 从 8.69% 变为 71.85%（此前是被稀释的假数字）
- [x] 1.3 清掉 vitest.config 里 packages/pm 与 run-core-* 的 include/exclude 残留
- [x] 1.4 把「双模块实例稀释覆盖率」的经验从已删除的 pm 条目挪到 alias 处

## 2. 排除项跟随代码迁移

- [x] 2.1 `features/*/window.ts` 加入 coverage.exclude，写明是「把既有排除跟到新路径」
- [x] 2.2 确认 `main/window/**` 现仅剩 re-export 垫片，注释同步
- [x] 2.3 确认 ipc.ts / standalone.ts **不在**排除之列

## 3. 补测试（对应真实逻辑，不为凑数）

- [x] 3.1 features/assistant-ipc.test.ts：幂等注册、unregister、保存后关窗
- [x] 3.2 features/assistant-standalone.test.ts：三条取参路径、脏值收窄、两种 argv 偏移
- [x] 3.3 sqlite-plugin/daemon-client.test.ts：锁文件缺失/损坏、非 2xx、空响应体
- [x] 3.4 sqlite-plugin/handlers.test.ts：逐个断言端点路径与载荷
- [x] 3.5 daemon/runtime/process-identity.test.ts：用真实进程测存活判定与启动时刻
- [x] 3.6 ui/utils/relaunch-args.test.ts：开发/打包两条分支
- [x] 3.7 ui/utils/listen-stdin-focus.test.ts：多行/半行/空行/非法 JSON/未知类型

## 4. 修被暴露的既有缺陷

- [x] 4.1 renderer store 的 `getRunningTasks` 补 try/catch（相邻 checkUpdate 本就有）
- [x] 4.2 确认该文件非本轮改动引入（git log 佐证）

## 5. 验收

- [x] 5.1 `pnpm test:coverage` 退出码 0，Lines 80.6%（门槛 80% 未下调）
- [x] 5.2 把 test:coverage 接进 CI，替换原 test:unit 步骤
- [x] 5.3 六条门槛全绿

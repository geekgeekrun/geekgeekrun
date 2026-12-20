## 1. 写入路径的字段白名单（D2 / I1）

- [x] 1.1 `saveChatStartupRecord` 恢复逐字段枚举，去掉 `...opts`
- [x] 1.2 新增 `write-field-whitelist.test.ts`：多余字段不落实体
- [x] 1.3 新增用例：`opts.id` 不能改写既有行
- [x] 1.4 **验证能看见失败**：退回 `...opts` 后该用例立刻红

## 2. 信号致死的重启语义（D3 / I2）

- [x] 2.1 改为 `code === null || !noAutoRestartSet.has(code)`
- [x] 2.2 注释写明为何不能用 `?? 0`（它把「无退出码」与「退出码 0」混为一谈）

## 3. UserInfo 持久化（D4 / I3）

- [x] 3.1 `persistence-write.service.ts` 新增 `saveUserInfo`
- [x] 3.2 `records.controller.ts` 新增 `POST /api/records/user-info`
- [x] 3.3 `sqlite-plugin/handlers.ts` 新增包装
- [x] 3.4 `sqlite-plugin/index.ts` 的 `userInfoResponse` hook 接回去
- [x] 3.5 `user-info-persistence.test.ts`：断言**视图里真的读得到 userName**
      （而不是「函数没报错」）；另覆盖主键幂等与缺 id 的跳过

## 4. 守护进程信号处理（D5 / I4）

- [x] 4.1 挂 `SIGTERM` / `SIGINT` 处理器
- [x] 4.2 `TaskManagerService.stopAllReclaimableTasks()`：跳过 detached
- [x] 4.3 `close()` 里摘除信号监听，避免同进程多次启停累积

## 5. 未登记退出原因告警（D6 / I5）

- [x] 5.1 在 exit handler 中补回告警

## 6. 命名管道遗留（D12 / I6）

- [x] 6.1 删除 `ensureIpcPipeName` 与 `GEEKGEEKRUND_PIPE_NAME` / `ipc-pipe-name`
- [x] 6.2 重试改为清理陈旧锁文件后再起
- [x] 6.3 两次都失败时向调用方抛错（原实现只打日志然后正常返回）

## 7. 验收

- [x] 7.1 `pnpm test:unit` 全绿
- [x] 7.2 `pnpm --filter geekgeekrun-ui build` 绿
- [x] 7.3 `verify:modules` / `verify:worker-clean` / typecheck 棘轮 均绿

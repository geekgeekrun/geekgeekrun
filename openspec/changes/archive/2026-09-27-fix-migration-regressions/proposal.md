## Why

> **回溯立项**：实现已先行落地（`d8fe078 fix(daemon,ui): 修掉迁移期引入的六处行为回归`），
> 此处补齐规范工件。

对重构区间 `c4ebdb0..50c2910` 做逐文件 diff 审查，发现六处**「提交信息声称纯搬运、
实际改了语义」**的回归。它们的共同点是：都没有测试覆盖到，且都不会立刻报错。

1. **写入路径丢了字段白名单**。`saveChatStartupRecord` 从旧实现的「解构默认值列死
   字段」改成 `Object.assign(log, { ..., ...opts })`，而 `opts` 直接来自请求体
   （`@Body() body: any`，无校验）。任意键落到实体上，其中 `id` 会把 `save()`
   从 INSERT 变成对**既有行的 UPDATE**。
2. **信号致死的重启语义被收紧**。旧：`!set.has(code)`，`code === null` 时
   `has(null)` 为 false ⇒ 交给 `reason.restartable` 决定，可重启。
   新：`has(code ?? 0)`，null 折成 0 而 0 恒在集合里 ⇒ **永不重启**。
   最现实的场景是 Chromium 把 worker 拖到 OOM 被内核 SIGKILL。
3. **UserInfo 持久化被静默移除**，只留一句「暂未通过 daemon 端点暴露」。
   后果藏在视图里：两个 V\* 视图都 `LEFT JOIN user_info` 取 `userName`。
4. **守护进程没有任何信号处理器**。Node 在无监听时对 SIGTERM/SIGINT 的默认处理是
   直接终止进程，**不触发 `'exit'`** ⇒ 锁文件残留、运行中任务成孤儿。
5. **「上报了未登记的退出原因」告警丢失**。它专为拦截「拼错的 code 被当成可重启、
   进而反复重启」而存在。
6. **命名管道遗留让「换端口重试」变成确定性重复失败**。
   `GEEKGEEKRUND_PIPE_NAME` 在 P8 之后全仓只剩写入、无读取方；重试前重置它
   什么也没改变，第二次尝试与第一次输入完全相同。

## What Changes

- 恢复 `saveChatStartupRecord` 的逐字段枚举（与同文件的 `saveMarkAsNotSuitRecord` 对齐）。
- 恢复信号致死可重启的旧语义。
- 补 `POST /api/records/user-info` + service 函数 + plugin 侧包装，hook 接回去。
- 守护进程挂 `SIGTERM` / `SIGINT`：先停可回收任务，再 `close()` 清锁。
- 把「未登记退出原因」告警补回 exit handler。
- 删掉命名管道遗留；重试改为**清理陈旧锁文件**后再起；两次都失败向调用方抛错。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
- `data-persistence`: 新增一条 requirement——「持久化写入 SHALL 按字段白名单接受入参」。
  这条此前是**隐式**的（旧实现靠解构默认值天然限定），迁成 HTTP 端点后隐式约束消失
  却没人补上显式的。
- `daemon-lifecycle`: 新增一条 requirement——「守护进程自身退出时的清理」。
  既有规范只覆盖「owner 消失」与「空转退出」，没有覆盖「守护进程收到终止信号」。

## Impact

- **代码**：`daemon/src/data/{persistence-write.service,records.controller}.ts`、
  `daemon/src/tasks/task-manager.service.ts`、`daemon/src/index.ts`、
  `sqlite-plugin/src/{index,handlers}.ts`、
  `ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts`。
- **行为**：见上述六条各自的修复。其中 (2) 会让 OOM 致死的任务重新开始自动重启；
  (4) 会让 `kill <pid>` 变成优雅退出。
- **风险**：(2) 恢复重启意味着一个反复 OOM 的任务会反复重启——由既有的
  RestartPolicy 熔断状态机兜底，不会失控。

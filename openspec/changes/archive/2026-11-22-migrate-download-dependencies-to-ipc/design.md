## Context

`DOWNLOAD_DEPENDENCIES` 由 `browserDownloadProgressWindow.ts` 以 `stdio: [null, null, null, 'pipe', 'ipc']` 派生。子进程目前：
- 用 `fs.createWriteStream(null, { fd: 3 })` 写 JSONL；
- 父进程用 `stdio[3].pipe(JSONStream.parse())` 读；
- 失败时 `app.exit(80)`，成功时 `app.exit()`。

这条路径不是 daemon 任务，没有 `GEEKGEEKRUND_WORKER_ID`，因此不能直接复用 daemon 的退出原因上报端点；但父子进程本来就带 `ipc` 通道。

## Goals / Non-Goals

**Goals:**
- 去掉 fd 3 与 JSONL 解析，改用结构化 IPC。
- 失败原因可被父进程读取，不再只靠退出码 80。
- 保留进度节流、看门狗、成功/失败的用户可见行为。

**Non-Goals:**
- 不把依赖下载注册成 daemon 任务。
- 不改变浏览器下载源、版本或安装流程。
- 不改变进度窗口的 UI。

## Decisions

### D1：用 Electron IPC，而不是继续修 fd 3

子进程已经以 `ipc` 派生，`process.send` 是结构化通道，父进程无需再解析 JSONL、也不用处理半行/粘包。fd 3 是旧 JSONL 协议的遗留，继续保留只会让「全仓不再用 fd 3」的结论留下例外。

备选：继续用 fd 3 但改成结构化 JSON——仍要手工解析，且没有收益。

### D2：新增 `DEPENDENCY_DOWNLOAD_FAILED`，退出码统一为 1

依赖下载不是 daemon 任务，所以原因通过 IPC 回传给父进程，而不是 `exitWithReason` 上报 daemon；退出码只表达失败（1），原因由消息承载。父进程优先使用消息里的原因，只有子进程没发消息就退出时才回退为通用失败。

备选：给下载进程伪造一个 taskId 调 daemon 上报——会把 UI 子进程错误地登记成任务，收益不足。

### D3：消息类型保持兼容

保留 `NEED_RESETUP_DEPENDENCIES`、`PUPPETEER_DOWNLOAD_PROGRESS`、`PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR` 三个 type，只把传输从 JSONL 改为 IPC；`PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR` 增加 `reason` 字段。这样进度窗口的消费逻辑改动最小。

## Risks / Trade-offs

- **[子进程在发消息前崩溃]** → 父进程在 `exit` 时若没收到错误消息，按 `DEPENDENCY_DOWNLOAD_FAILED` 处理，不误判成功。
- **[IPC 消息与退出竞态]** → 发送最终消息后再 `app.exit(1)`；父进程以 `exit` 为最终信号，消息只用来补充原因。
- **[旧调用方仍期望退出码 80]** → 全仓搜索确认只有该窗口按 0/非 0 判断；统一失败码 1 不改变成功/失败语义。

## Migration Plan

先加协议 reason 与 IPC 消息，再切换父子进程，最后删除 fd 3/JSONStream 与 `DOWNLOAD_ERROR_EXIT_CODE`。回滚：恢复 fd 3 写读与 80 退出码即可，窗口侧行为不变。

## Open Questions

（无）

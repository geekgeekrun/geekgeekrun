## Why

`retire-legacy-jsonl-protocol` 要求把依赖下载子进程的 fd 3 协议与数字退出码 `80` 一并收编，但这一条一直没做（KI-15）。现在依赖下载仍是全仓唯一同时使用 fd 3 JSONL 和数字退出码的路径：进程间多一层手工解析，失败原因只以 `80` 表达，既不符合「退出原因取代退出码」的全局结论，也无法把具体错误传给界面。

## What Changes

- `DOWNLOAD_DEPENDENCIES` 子进程改用 Electron IPC（`process.send`）回传进度、错误与最终结果；父进程改用 `child.on('message')`，删除 fd 3 与 `JSONStream`。
- 协议注册新的退出原因 `DEPENDENCY_DOWNLOAD_FAILED`（不可重启），替代 `DOWNLOAD_ERROR = 80`。
- 子进程失败时先经 IPC 回传 `{ type: 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR', reason: 'DEPENDENCY_DOWNLOAD_FAILED', ... }`，再以统一失败退出码退出；父进程按 IPC 消息拒绝并保留可读原因。
- 保留现有 500ms 进度节流与 10 秒停滞看门狗；成功/失败的用户可见行为不变。
- 补依赖下载子进程的进程级测试与一条 E2E，覆盖「失败时父进程收到原因且不误判成功」。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `browser-automation`: 「浏览器可执行文件解析与下载」中依赖下载子进程的回传通道由 fd 3 改为 Electron IPC，失败以 `DEPENDENCY_DOWNLOAD_FAILED` 退出原因表达，不再使用退出码 `80`。

## Impact

- `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/index.ts`：消息发送与退出路径。
- `packages/ui/src/main/window/browserDownloadProgressWindow.ts`：子进程监听与错误处理。
- `packages/protocol/exit-reasons.mjs` 及其测试：新增 `DEPENDENCY_DOWNLOAD_FAILED`。
- `packages/ui/src/main/index.ts`：`downloadDependenciesForInit` 的启动方式如需调整随之同步。
- 测试：子进程 IPC 消息、失败原因、看门狗；E2E 覆盖下载失败路径。

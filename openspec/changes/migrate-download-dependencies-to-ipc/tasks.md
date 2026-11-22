## 1. 协议与消息

- [ ] 1.1 `packages/protocol/exit-reasons.mjs` 新增 `DEPENDENCY_DOWNLOAD_FAILED`（`restartable: false`，说明「浏览器依赖下载失败」），并补注册表测试。
- [ ] 1.2 `DOWNLOAD_DEPENDENCIES/index.ts` 改用 `process.send` 发送 `NEED_RESETUP_DEPENDENCIES`、`PUPPETEER_DOWNLOAD_PROGRESS`、`PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR`；错误消息增加 `reason` 字段。

## 2. 父子进程切换

- [ ] 2.1 `browserDownloadProgressWindow.ts` 改用 `child.on('message')` 消费进度/错误，删除 `stdio[3]` 与 `JSONStream`。
- [ ] 2.2 子进程成功 `app.exit(0)`；失败先发 `PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR`（含 `reason`）再 `app.exit(1)`；删除 `DOWNLOAD_ERROR_EXIT_CODE`。
- [ ] 2.3 父进程在子进程退出但未收到错误消息时，按 `DEPENDENCY_DOWNLOAD_FAILED` 拒绝；保留 500ms 进度节流与 10 秒看门狗。

## 3. 测试与收尾

- [ ] 3.1 单测：IPCs 消息序列、失败原因、看门狗、成功/失败退出码。
- [ ] 3.2 E2E：依赖下载失败时窗口收到错误且不误判成功；成功路径行为不变。
- [ ] 3.3 全仓确认无 `fd: 3` / `stdio[3]` 残留于依赖下载路径，无 `DOWNLOAD_ERROR_EXIT_CODE = 80`。
- [ ] 3.4 运行定向测试、`pnpm verify`、`openspec validate migrate-download-dependencies-to-ipc --strict`；更新 KI-15 为 FIXED。

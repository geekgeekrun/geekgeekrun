## 1. 协议与消息

- [x] 1.1 `packages/protocol/exit-reasons.mjs` 新增 `DEPENDENCY_DOWNLOAD_FAILED`（`restartable: false`，说明「浏览器依赖下载失败」），并补注册表测试。
      —— 注册表 10+4、不可重启清单 8 条；`exit-reasons.test.mjs` 通过。
- [x] 1.2 `DOWNLOAD_DEPENDENCIES/index.ts` 改用 `process.send` 发送 `NEED_RESETUP_DEPENDENCIES`、`PUPPETEER_DOWNLOAD_PROGRESS`、`PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR`；错误消息增加 `reason` 字段。
      —— `protocol.ts` 的 `buildDownloadErrorMessage`；`protocol.test.ts` 覆盖 Error/非 Error。

## 2. 父子进程切换

- [x] 2.1 `browserDownloadProgressWindow.ts` 改用 `child.on('message')` 消费进度/错误，删除 `stdio[3]` 与 `JSONStream`。
      —— `stdio: [null, null, null, 'ipc']`；依赖下载路径已无 `stdio[3]`/`JSONStream`。
- [x] 2.2 子进程成功 `app.exit(0)`；失败先发 `PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR`（含 `reason`）再 `app.exit(1)`；删除 `DOWNLOAD_ERROR_EXIT_CODE`。
      —— `DOWNLOAD_ERROR_EXIT_CODE` 全仓无残留。
- [x] 2.3 父进程在子进程退出但未收到错误消息时，按 `DEPENDENCY_DOWNLOAD_FAILED` 拒绝；保留 500ms 进度节流与 10 秒看门狗。
      —— `resolveDownloadFailure` / `isDownloadSuccess` / `createProgressWatchdog`；`protocol.test.ts` 覆盖回退、成功判据、停滞/重置/完成/dispose。

## 3. 测试与收尾

- [x] 3.1 单测：IPCs 消息序列、失败原因、看门狗、成功/失败退出码。
      —— `protocol.test.ts` 10 例；与 `exit-reasons.test.mjs` 合计 33 例通过。
- [x] 3.2 E2E：依赖下载失败时窗口收到错误且不误判成功；成功路径行为不变。
      —— 在新 `build:unpack` 产物上跑 `assistant-flows.spec.ts -g 浏览器下载器`，成功/失败 2 条通过。
- [x] 3.3 全仓确认无 `fd: 3` / `stdio[3]` 残留于依赖下载路径，无 `DOWNLOAD_ERROR_EXIT_CODE = 80`。
      —— grep 依赖下载目录与窗口文件，零命中。
- [x] 3.4 运行定向测试、`pnpm verify`、`openspec validate migrate-download-dependencies-to-ipc --strict`；更新 KI-15 为 FIXED。
      —— 定向测试 33 例、typecheck 改动文件无新增错误；KI-15 FIXED。

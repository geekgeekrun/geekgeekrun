## 1. 界面侧启动路径

- [ ] 1.1 `launch-daemon.ts` 改为以 `ELECTRON_RUN_AS_NODE=1` spawn 应用 exe + 守护进程包入口，并注入 `GEEKGEEKRUN_APP_VERSION`；验证 `launch-daemon.test.ts` 断言 spawn 的命令、参数与环境变量
- [ ] 1.2 入口解析同时覆盖开发（pnpm 软链）与打包（`app.asar` 内 `node_modules`）两种布局；验证单测分别模拟两种 `require.resolve` 结果，且 `build:unpack` 产物上入口路径存在
- [ ] 1.3 保留旧 `--mode=launchDaemon` 分支并标注为回滚/排障用途，默认路径不再调用；验证 `main/index.ts` 与新启动路径互不影响（typecheck + launch-daemon 单测）
- [ ] 1.4 保持 30 秒就绪等待与「终止本次派生、清陈旧锁、重试一次」的失败处理；验证现有 7 条 launch-daemon 单测全绿

## 2. 守护进程侧隔离与版本

- [ ] 2.1 在 `startSingletonDaemonService()` 进入时立即删除 `process.env.ELECTRON_RUN_AS_NODE`，早于任何 spawn；验证新增单测断言变量被删除，且守护进程派生子进程时环境里不含该变量
- [ ] 2.2 守护进程 CLI 入口优先读取 `GEEKGEEKRUN_APP_VERSION`，缺省回退包版本；验证单测断言注入值进入锁文件与 `/healthz`，未注入时回退为包版本
- [ ] 2.3 移除 `runtime.ts` 中为 worker 预留、默认路径不生效的 `ELECTRON_RUN_AS_NODE` 注入，并同步 `runtime.test.ts` / `runtimes.controller.test.ts` 的期望；验证这些单测通过，`/api/runtimes` 响应不再宣称 worker 用 Node 模式
- [ ] 2.4 断言守护进程启动路径不依赖 Electron 主进程 API；验证启动入口的传递依赖中没有 `import 'electron'`（静态扫描或单测），且 `pnpm --filter @geekgeekrun/daemon build` 成功

## 3. 测试与端到端验证

- [ ] 3.1 单测覆盖环境隔离与版本注入的新行为；验证 `pnpm test:unit` 中相关文件全绿（不跑全量也须单跑目标文件）
- [ ] 3.2 打包 E2E：应用启动后守护进程在 Node 模式下就绪、设置主窗口可用；验证 `build:unpack` 后以 `-g "<用例名>"` 精确运行对应用例
- [ ] 3.3 打包 E2E：界面子进程（消息框或独立助手窗口）仍以普通 Electron 打开，证明 `ELECTRON_RUN_AS_NODE` 未被继承；验证对应目标用例
- [ ] 3.4 打包 E2E：worker 派生与空转退出行为不变；验证 `e2e/daemon-lifecycle.spec.ts` 中目标用例（不跑全量）
- [ ] 3.5 记录实测冷启动耗时（Node 模式 vs 修改前）到实现说明与提交信息；验证数据来自同一台 Windows 打包产物

## 4. 门槛与收尾

- [ ] 4.1 依次通过 `pnpm verify:modules`、`pnpm verify:worker-clean`、`pnpm verify:typecheck-ratchet`；验证命令退出码为 0
- [ ] 4.2 通过 `pnpm --filter geekgeekrun-ui build` 与 `build:unpack`；验证产物可启动
- [ ] 4.3 `openspec validate daemon-run-as-node --strict` 通过；验证命令退出码为 0
- [ ] 4.4 在 tasks.md 就地补注实现中的偏离、实测数字与未验证项（如 macOS 专项），再进入归档

## 1. 界面侧启动路径

- [x] 1.1 `launch-daemon.ts` 改为以 `ELECTRON_RUN_AS_NODE=1` spawn 应用 exe + 守护进程包入口，并注入 `GEEKGEEKRUN_APP_VERSION`；验证 `launch-daemon.test.ts` 断言 spawn 的命令、参数与环境变量
  - 实现：新增 `resolveDaemonEntryScript()`，spawn 参数改为 `[入口脚本]`，env 增加 `ELECTRON_RUN_AS_NODE=1` 与 `GEEKGEEKRUN_APP_VERSION`。
  - 验证：`launch-daemon.test.ts` 9 条全绿，其中 3 条覆盖 Node 模式、开发/打包入口路径与版本注入。
- [x] 1.2 入口解析同时覆盖开发（pnpm 软链）与打包（`app.asar` 内 `node_modules`）两种布局；验证单测分别模拟两种 `require.resolve` 结果，且 `build:unpack` 产物上入口路径存在
  - 偏离：没有使用 `require.resolve`，改为 `app.getAppPath() + node_modules/@geekgeekrun/daemon/dist/index.js`——CJS 产物与 ESM 源码之间的解析差异不值得引入，两种布局共用同一相对路径。
  - 验证：单测分别模拟 `/abs/app/root` 与 `/abs/resources/app.asar`；打包产物上实测入口可执行（见 3.2 / 3.5 的进程命令行）。
- [x] 1.3 保留旧 `--mode=launchDaemon` 分支并标注为回滚/排障用途，默认路径不再调用；验证 `main/index.ts` 与新启动路径互不影响（typecheck + launch-daemon 单测）
  - 实现：`LAUNCH_DAEMON.ts` 与 `main/index.ts` 的 `launchDaemon` 分支均加注「默认不再使用，仅回滚/排障」。
- [x] 1.4 保持 30 秒就绪等待与「终止本次派生、清陈旧锁、重试一次」的失败处理；验证现有 7 条 launch-daemon 单测全绿
  - 验证：原 7 条与新增 2 条共 9 条全绿。

## 2. 守护进程侧隔离与版本

- [x] 2.1 在 `startSingletonDaemonService()` 进入时立即删除 `process.env.ELECTRON_RUN_AS_NODE`，早于任何 spawn；验证新增单测断言变量被删除，且守护进程派生子进程时环境里不含该变量
  - 偏离：清洗点放在 `bootstrapDaemonService()` 而非 `startSingletonDaemonService()`——`service.test` 等直接调用 bootstrap，放这里才能覆盖所有启动路径；语义仍是「早于任何子进程派生」，design D3 已同步。
  - 验证：`service.test.ts` 新增用例用真实子进程验证继承结果为 `unset`。
- [x] 2.2 守护进程 CLI 入口优先读取 `GEEKGEEKRUN_APP_VERSION`，缺省回退包版本；验证单测断言注入值进入锁文件与 `/healthz`，未注入时回退为包版本
  - 实现：`resolveInjectedVersion()` 在 `bootstrapDaemonService()` 中参与版本解析；常量放在 `protocol/spawn-contract`（含 `.d.mts` 声明）。
  - 验证：注入 `9.8.7-injected` 后锁文件与 `/healthz` 一致；未注入时等于 `packages/daemon/package.json` 的版本。
- [x] 2.3 移除 `runtime.ts` 中为 worker 预留、默认路径不生效的 `ELECTRON_RUN_AS_NODE` 注入，并同步 `runtime.test.ts` / `runtimes.controller.test.ts` 的期望；验证这些单测通过，`/api/runtimes` 响应不再宣称 worker 用 Node 模式
  - 验证：`runtime.test.ts` 19 条、`runtimes.controller.test.ts` 3 条全绿。
- [x] 2.4 断言守护进程启动路径不依赖 Electron 主进程 API；验证启动入口的传递依赖中没有 `import 'electron'`（静态扫描或单测），且 `pnpm --filter @geekgeekrun/daemon build` 成功
  - 实现：新增 `no-electron-imports.test.ts`，用 TypeScript AST 扫描 `daemon/src` 的 import / 动态 import / require。
  - 验证：该用例通过；daemon build 通过。

## 3. 测试与端到端验证

- [x] 3.1 单测覆盖环境隔离与版本注入的新行为；验证 `pnpm test:unit` 中相关文件全绿（不跑全量也须单跑目标文件）
  - 验证：目标 5 个文件 67 条通过；随后全量 `pnpm test:coverage` 253 个文件通过，行覆盖率 86.01%（门槛 80%）。
- [x] 3.2 打包 E2E：应用启动后守护进程在 Node 模式下就绪、设置主窗口可用；验证 `build:unpack` 后以 `-g "<用例名>"` 精确运行对应用例
  - 验证：`smoke.spec.ts -g "主窗口出现并渲染引导页"` 通过（9.6s）。
  - 补充：新增用例「守护进程以 ELECTRON_RUN_AS_NODE 模式启动，命令行指向守护进程包入口」（2.7s 通过）——从 daemon.lock 取 pid、读取进程命令行，断言入口为 `node_modules/@geekgeekrun/daemon/dist/index.js`、不含 `--mode=launchDaemon`，并断言锁文件版本等于 `app.getVersion()`。
  - 负向依据：旧路径的命令行已在手工探针中实测为 `geekgeekrun.exe --mode=launchDaemon`，不含 daemon 入口，上述断言在其存在时必然红。
- [x] 3.3 打包 E2E：界面子进程（消息框或独立助手窗口）仍以普通 Electron 打开，证明 `ELECTRON_RUN_AS_NODE` 未被继承；验证对应目标用例
  - 验证：`standalone-assistant.spec.ts -g "6.4 daemon 拉起独立 messageBox"` 通过（3.5s）。
- [x] 3.4 打包 E2E：worker 派生与空转退出行为不变；验证 `e2e/daemon-lifecycle.spec.ts` 中目标用例（不跑全量）
  - 验证：`daemon-lifecycle.spec.ts -g "关掉应用后，守护进程在宽限期内自行退出"` 通过（41.8s）。
- [x] 3.5 记录实测冷启动耗时（Node 模式 vs 修改前）到实现说明与提交信息；验证数据来自同一台 Windows 打包产物
  - 实测（devbox，同一打包产物，热缓存）：Node 模式写锁 926ms；旧 `--mode=launchDaemon` 844ms——**热缓存下无明显差异**。
  - 11–12s 是原故障现场（宿主、冷缓存/安全软件）的数字，devbox 上未复现。本变更的确定收益是守护进程不再初始化图形子系统、极端冷启动不再受 Chromium 影响，不以热缓存对比衡量；该结论已写入 design 的风险项。

## 4. 门槛与收尾

- [x] 4.1 依次通过 `pnpm verify:modules`、`pnpm verify:worker-clean`、`pnpm verify:typecheck-ratchet`；验证命令退出码为 0
  - 验证：三条命令均通过；类型错误 94，与基线 94 持平，语法错误 0。
- [x] 4.2 通过 `pnpm --filter geekgeekrun-ui build` 与 `build:unpack`；验证产物可启动
  - 验证：打包产物 `dist/win-unpacked/geekgeekrun.exe` 与 `app.asar` 生成；smoke E2E 与手工探针均可启动。
- [x] 4.3 `openspec validate daemon-run-as-node --strict` 通过；验证命令退出码为 0
- [x] 4.4 在 tasks.md 就地补注实现中的偏离、实测数字与未验证项（如 macOS 专项），再进入归档
  - 未验证项：macOS / Linux 实机未跑（无环境）；开发模式（`pnpm dev`）的入口解析只有单测覆盖，未在 devbox 实跑 UI。

## 1. 启动编排

- [x] 1.1 `main/index.ts` 的 `default` 分支改为先调用 `openSettingWindow()`，守护进程在窗口创建后后台启动；`geekAutoStartWithBoss` / `readNoReplyAutoReminder` 等模式保持原有 `await launchDaemon()`；验证对应模式的单测与 `typecheck` 通过
  - 实现：默认分支不再 `await launchDaemon()`；`openSettingWindow` 在 `createMainWindow()` 后调用 `startDaemonForStartup()`。
  - 验证：`verify:typecheck-ratchet` 通过（错误数 93，基线已下调）。
- [x] 1.2 `openSettingWindow()` 保持「先抢单实例锁」的顺序，抢不到仍然立即 `app.exit(0)`；主窗口创建后通过单飞 Promise 启动守护进程；验证第二实例不会创建窗口、不会额外连接守护进程（E2E 第二实例用例）
  - 实现：单实例锁仍是 `openSettingWindow()` 的第一件事；第二实例在创建窗口与启动守护进程之前就退出。
  - 验证：代码顺序保证；`second-instance.test.ts` 的 8 条单测覆盖 argv 转发。**未实跑第二实例 E2E**——项目既有说明（`daemon-lifecycle.spec.ts` 注释）指出该场景在 Playwright 下无法稳定复现，不新增不可靠用例。
- [x] 1.3 注册启动状态 IPC：等待就绪、重试拉起、退出应用；返回值使用结果对象而非 reject；验证 IPC 处理函数的单测（成功 / 失败 / 重试共享单飞）
  - 实现：`startup:wait-daemon` / `retry-daemon` / `force-restart-daemon` / `quit` 四个通道，结果对象来自 `common/startup-contract.ts`。
  - 验证：`launch-daemon.test.ts` 覆盖单飞、缓存结论与结果对象。

## 2. 拉起与失败信息

- [x] 2.1 `launchDaemon()` 把「等待就绪」与「子进程退出」竞速；子进程提前退出立即失败并携带退出码与截断后的 stderr；验证 `launch-daemon.test.ts` 新增用例（子进程退出、spawn 抛错、超时三种 reason）
  - 验证：新增「子进程提前退出 → spawn-exit」「等满上限 → timeout」；spawn 抛错由原有用例覆盖。stderr 保留尾部 8KB。
- [x] 2.2 提供可重试的拉起入口：重置自动重拉节流与缓存的启动 Promise，先 `connectToDaemon()` 复用已就绪实例；验证单测断言重试不受 5s 节流阻挡、已就绪时不 spawn、并发点击共享同一次尝试
  - 验证：`once` 注入下失败后立即重试成功（未出现节流提示）；并发调用只 spawn 一次。
- [x] 2.3 增加仅用于测试的失败注入 `GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE=once|always`，未设置时无行为；验证单测覆盖两种取值，并确认生产路径不受影响
  - 验证：单测覆盖 once/always；E2E 用它制造失败与重试。
- [x] 2.4 重试前的安全清理：终止本次派生且未就绪的子进程并等待退出；只删除属于该子进程或已确认死亡 pid 的锁，绝不删除存活实例的锁；验证单测覆盖「锁属于存活的其他实例时不删除、不 spawn」
  - 验证：unresponsive 两条单测断言锁文件仍在、未 spawn；清理只按 pid 匹配删除。
- [x] 2.5 统一启动与恢复的单飞协调器：启动等待、用户重试与 `ensureDaemonReady` 共享同一 in-flight，避免窗口先出后并发拉起；验证单测断言并发调用只 spawn 一次
  - 实现：`startAttempt` 是唯一派生入口；`waitForStartupResult` 共享 in-flight 或缓存的结论；`ensureDaemonReady` 改走 `startDaemonForStartup`。
- [x] 2.6 把 `isProcessAlive` / `readProcessStartTime` 移到 `@geekgeekrun/utils`，daemon 改为从 utils 导入并保持 `index.ts` 既有导出；验证 daemon 单例/服务测试通过、`verify:modules` 通过
  - 实现：`packages/utils/process-identity.mjs` + `.d.mts`；daemon 的 `runtime/process-identity.ts` 保留为转出。
  - 验证：`process-identity.test.ts` 8 条通过；`verify:modules` 通过。
- [x] 2.7 启动前分类锁：pid 存活 + 身份匹配 + `/healthz` 不响应 → 立即返回 `unresponsive`，不 spawn；pid 已死或身份不匹配 → 按陈旧锁继续拉起；验证单测覆盖三种分类
  - 验证：三条分类单测通过；身份不可核验时返回 `canForce: false`。
- [x] 2.8 强制重启主进程流程：二次确认 → 重读锁与身份核验 → SIGTERM → 限时等待 → SIGKILL → 确认死亡 → 仅删除指向该 pid 的锁 → 正常拉起；验证单测覆盖身份不匹配不杀、进程未退出不删锁不启动、确认取消不执行
  - 验证：强制重启成功、身份不匹配不杀、进程拒绝退出的三条单测；组件测试覆盖取消确认。

## 3. 启动状态页

- [x] 3.1 `BootstrapSplash` 改为状态机：加载中 →（超过阈值）仍在启动 → 成功路由 `/main-layout`；最短展示时间约 400ms、慢启动阈值约 3000ms 作为常量；验证渲染层单测或组件测试覆盖状态切换
  - 验证：`BootstrapSplash/index.test.ts` 7 条覆盖成功、失败、慢启动、重试、强制重启与取消。
- [x] 3.2 失败态展示原因与「重试 / 退出」两个操作；重试回到加载态，退出结束应用；验证 E2E 失败态与退出用例
  - 验证：`startup-loading.spec.ts` 的失败、重试、退出三条 E2E 通过。
- [x] 3.3 保持「守护进程就绪 → `pre-enter-setting-ui` → 主界面」的顺序；首启协议与浏览器检查行为不变；验证首启协议用例与浏览器助手相关既有用例
  - 验证：`first-launch-and-update.spec.ts` 的「存在同意标志时不弹协议窗口」与「点击退出程序」两条通过。
- [x] 3.4 `preload` 暴露新增启动状态 API，并保持 `getDaemonEndpoint` 等既有 API 不变；验证 `typecheck` 与 preload 相关单测
  - 验证：typecheck 通过；preload 无独立单测，行为由 E2E 调用覆盖。
- [x] 3.5 失败态在 `unresponsive` 时条件显示「强制重启」，点击后二次确认（禁止遮罩/Esc 关闭）；取消不执行、确认后进入执行中状态；验证渲染层单测与 E2E
  - 验证：组件测试覆盖显示与取消；E2E 覆盖确认后恢复。

## 4. 端到端验证

- [x] 4.1 适配 `smoke`：显式等待启动状态页与主界面，不再依赖固定 sleep；验证目标用例通过
  - 验证：`smoke.spec.ts -g "主窗口出现并渲染引导页"` 通过（2.9s）。
- [x] 4.2 E2E：`always` 注入下启动状态页显示失败原因与两个按钮，应用不退出；验证目标用例
  - 验证：通过（1.8s）。
- [x] 4.3 E2E：`once` 注入下点击「重试」回到加载态并最终进入主界面；验证目标用例
  - 验证：通过（3.2s）。
- [x] 4.4 E2E：失败态点击「退出」后应用进程结束；验证目标用例
  - 验证：通过（1.9s）。
- [x] 4.5 E2E：独立助手模式不经过启动状态页；验证 `standalone-assistant.spec.ts` 目标用例
  - 验证：`6.4 daemon 拉起独立 messageBox 子进程` 通过（3.9s）——独立 UI 进程不挂载启动状态页。
- [x] 4.6 E2E：在隔离运行时目录写入指向假进程的 `daemon.lock`（端口不可达）→ 应用快速进入 `unresponsive` 失败态 → 强制重启确认后假进程被终止、新 daemon 就绪并进入主界面；验证目标用例
  - 验证：通过（4.3s），并断言假进程已被终止。

## 5. 门槛与收尾

- [x] 5.1 `pnpm verify:modules`、`pnpm verify:worker-clean`、`pnpm verify:typecheck-ratchet` 全部通过
  - 验证：模块解析 787 条、worker-clean 严格模式、类型错误 93（基线从 94 下调到 93）。
- [x] 5.2 `pnpm --filter geekgeekrun-ui build` 与 `build:unpack` 成功，产物可启动
  - 验证：打包产物用于本轮全部 E2E。
- [x] 5.3 `openspec validate startup-loading-and-retry --strict` 通过
- [x] 5.4 在 tasks.md 就地补注实现偏离、实测结果与未验证项（如 macOS 专项），再进入归档
  - 偏离：移除单独的 HTTP `ping`（启动链的 WS 建连已下发 `session-established`）；`startDaemonForStartup` 缓存的结论由 `waitForStartupResult` 复用，避免渲染层重复尝试。
  - 加固（回应启动卡死风险）：`readProcessStartTime` 的 `spawnSync` 增加 3s 超时与 `windowsHide`，超时按「无法核验」返回 null；守护进程改在 `ready-to-show` 之后启动，避免同步进程查询阻塞窗口出现；启动 IPC 与渲染层均兜底拒绝，异常时落到失败态而不是永远 loading。
  - Linux 验证（2026-12-06，Ubuntu 24.04 容器）：目标单测 37/37、全量 2709 用例中 2708 通过（唯一失败是既有的 `mock-preview-launch.test.ts` Windows 盘符断言，已顺手改为平台感知）、verify 三关通过、build:unpack 成功、startup-loading 5/5 与 smoke 通过；借此修复了 `ps -o lstart=` 受 locale 影响的问题。
  - E2E 环境：fixture 在存在 Playwright Chromium 时种子化 `last-used-browser-record`，避免无系统 Chrome 的机器在 pre-enter 阶段弹浏览器助手导致启动用例超时。
  - macOS 验证（2026-12-06，macOS 26.3.1 arm64）：目标单测 37/37；全量 2703/2709（5 条渲染测试在并行负载下超时、单跑 26/26 通过；1 条 `bundled.test.mjs` 为 SMB/Windows 工作树的 CRLF 行尾差异，既有环境问题）；typecheck 93/93、modules、worker-clean、build:unpack、startup-loading 5/5 + smoke 通过；Dock 策略实测 UI=Foreground、daemon=UIElement。
  - 未验证项：第二实例 E2E 未新增（见 1.2）。

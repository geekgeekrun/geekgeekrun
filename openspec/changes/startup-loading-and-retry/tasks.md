## 1. 启动编排

- [ ] 1.1 `main/index.ts` 的 `default` 分支改为先调用 `openSettingWindow()`，守护进程在窗口创建后后台启动；`geekAutoStartWithBoss` / `readNoReplyAutoReminder` 等模式保持原有 `await launchDaemon()`；验证对应模式的单测与 `typecheck` 通过
- [ ] 1.2 `openSettingWindow()` 保持「先抢单实例锁」的顺序，抢不到仍然立即 `app.exit(0)`；主窗口创建后通过单飞 Promise 启动守护进程；验证第二实例不会创建窗口、不会额外连接守护进程（E2E 第二实例用例）
- [ ] 1.3 注册启动状态 IPC：等待就绪、重试拉起、退出应用；返回值使用结果对象而非 reject；验证 IPC 处理函数的单测（成功 / 失败 / 重试共享单飞）

## 2. 拉起与失败信息

- [ ] 2.1 `launchDaemon()` 把「等待就绪」与「子进程退出」竞速；子进程提前退出立即失败并携带退出码与截断后的 stderr；验证 `launch-daemon.test.ts` 新增用例（子进程退出、spawn 抛错、超时三种 reason）
- [ ] 2.2 提供可重试的拉起入口：重置自动重拉节流与缓存的启动 Promise，先 `connectToDaemon()` 复用已就绪实例；验证单测断言重试不受 5s 节流阻挡、已就绪时不 spawn、并发点击共享同一次尝试
- [ ] 2.3 增加仅用于测试的失败注入 `GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE=once|always`，未设置时无行为；验证单测覆盖两种取值，并确认生产路径不受影响
- [ ] 2.4 重试前的安全清理：终止本次派生且未就绪的子进程并等待退出；只删除属于该子进程或已确认死亡 pid 的锁，绝不删除存活实例的锁；验证单测覆盖「锁属于存活的其他实例时不删除、不 spawn」
- [ ] 2.5 统一启动与恢复的单飞协调器：启动等待、用户重试与 `ensureDaemonReady` 共享同一 in-flight，避免窗口先出后并发拉起；验证单测断言并发调用只 spawn 一次
- [ ] 2.6 把 `isProcessAlive` / `readProcessStartTime` 移到 `@geekgeekrun/utils`，daemon 改为从 utils 导入并保持 `index.ts` 既有导出；验证 daemon 单例/服务测试通过、`verify:modules` 通过
- [ ] 2.7 启动前分类锁：pid 存活 + 身份匹配 + `/healthz` 不响应 → 立即返回 `unresponsive`，不 spawn；pid 已死或身份不匹配 → 按陈旧锁继续拉起；验证单测覆盖三种分类
- [ ] 2.8 强制重启主进程流程：二次确认 → 重读锁与身份核验 → SIGTERM → 限时等待 → SIGKILL → 确认死亡 → 仅删除指向该 pid 的锁 → 正常拉起；验证单测覆盖身份不匹配不杀、进程未退出不删锁不启动、确认取消不执行

## 3. 启动状态页

- [ ] 3.1 `BootstrapSplash` 改为状态机：加载中 →（超过阈值）仍在启动 → 成功路由 `/main-layout`；最短展示时间约 400ms、慢启动阈值约 3000ms 作为常量；验证渲染层单测或组件测试覆盖状态切换
- [ ] 3.2 失败态展示原因与「重试 / 退出」两个操作；重试回到加载态，退出结束应用；验证 E2E 失败态与退出用例
- [ ] 3.3 保持「守护进程就绪 → `pre-enter-setting-ui` → 主界面」的顺序；首启协议与浏览器检查行为不变；验证首启协议用例与浏览器助手相关既有用例
- [ ] 3.4 `preload` 暴露新增启动状态 API，并保持 `getDaemonEndpoint` 等既有 API 不变；验证 `typecheck` 与 preload 相关单测
- [ ] 3.5 失败态在 `unresponsive` 时条件显示「强制重启」，点击后二次确认（禁止遮罩/Esc 关闭）；取消不执行、确认后进入执行中状态；验证渲染层单测与 E2E

## 4. 端到端验证

- [ ] 4.1 适配 `smoke`：显式等待启动状态页与主界面，不再依赖固定 sleep；验证目标用例通过
- [ ] 4.2 E2E：`always` 注入下启动状态页显示失败原因与两个按钮，应用不退出；验证目标用例
- [ ] 4.3 E2E：`once` 注入下点击「重试」回到加载态并最终进入主界面；验证目标用例
- [ ] 4.4 E2E：失败态点击「退出」后应用进程结束；验证目标用例
- [ ] 4.5 E2E：独立助手模式不经过启动状态页；验证 `standalone-assistant.spec.ts` 目标用例
- [ ] 4.6 E2E：在隔离运行时目录写入指向假进程的 `daemon.lock`（端口不可达）→ 应用快速进入 `unresponsive` 失败态 → 强制重启确认后假进程被终止、新 daemon 就绪并进入主界面；验证目标用例

## 5. 门槛与收尾

- [ ] 5.1 `pnpm verify:modules`、`pnpm verify:worker-clean`、`pnpm verify:typecheck-ratchet` 全部通过
- [ ] 5.2 `pnpm --filter geekgeekrun-ui build` 与 `build:unpack` 成功，产物可启动
- [ ] 5.3 `openspec validate startup-loading-and-retry --strict` 通过
- [ ] 5.4 在 tasks.md 就地补注实现偏离、实测结果与未验证项（如 macOS 专项），再进入归档

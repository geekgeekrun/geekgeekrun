## 1. 协议：新增熔断退出原因

- [x] 1.1 在 `packages/protocol/exit-reasons.mjs` 的 `EXIT_REASON` 注册 `RESTART_LIMIT_EXCEEDED`（`restartable: false`，说明文本：「任务在短时间内反复崩溃，已停止自动重启」）。验证：协议包单测断言该条目存在且 `isRestartable('RESTART_LIMIT_EXCEEDED') === false`。（已实现；合成原因注释由「四条」改为「五条」。）
- [x] 1.2 检查 `packages/protocol/exit-reasons.test.mjs` 是否有「注册表 code 集合等于两份枚举并集」的断言；如有，把它更新为并集 + 本新增原因。验证：`pnpm test:unit` 中协议包用例全绿。（已更新注册表清单与「不可重启恰好九条」的清单，并补一条显式用例。）

## 2. 界面请求：daemon 侧可选超时

- [x] 2.1 给 `UiRequestResult` 增加 `timedOut?: boolean`，给 `SpawnUiOptions` 增加 `timeoutMs?: number`；不传时行为与现在完全一致。验证：类型检查通过，既有 `ui-requests.service.test.ts` 不变绿→不改测试。（既有断言全部保持通过，未改动。）
- [x] 2.2 在 `spawnUiAndWait` 实现 **leader** 超时：定时器到点后先置 `pending.alive = false`、`SIGTERM` 子进程、`resolve({ exitCode: null, signal: 'SIGTERM', timedOut: true })` 并 `cleanup`；`exit` 事件先到则清掉定时器，保证「先到者为准」。验证：用 fake spawn + fake timers 补齐单测，覆盖正常退出、超时、超时与 exit 竞态。（用真实短定时器替代 fake timers——fake spawn 的 `kill()` 是同步 emit exit，配合 fake timers 反而更绕；覆盖了正常退出、超时、定时器被清掉三个用例。）
- [x] 2.3 follower 不单独计时：加入已有同 mode 进程的请求沿用原进程生命周期。验证：单测断言 follower 携带 `timeoutMs` 时不会单独触发 kill，且 leader 结束时 follower 收到同一结果。
- [x] 2.4 `POST /api/ui-requests` 接受并校验 `timeoutMs`（正整数，上限 24 小时；非法值返回 400），透传进 service。验证：控制器单测覆盖合法、缺失、非法三例。（非法值覆盖 0 / 负数 / 字符串 / 超上限；合法路径不单独测——会真的 spawn Electron。）
- [x] 2.5 `packages/ui/src/main/features/ui-request-client.ts` 的 `requestUi` 接受 `timeoutMs` 并写入请求体；`requestCookieAssistant` 透传该参数。验证：类型检查 + 现有调用方编译通过。

## 3. 登录助手接入等待上限

- [x] 3.1 `CookieInvalidHandlePlugin` 的两处登录助手调用都传 10 分钟上限常量；结果为 `timedOut` 时按 `USER_CANCELLED_LOGIN` 处理（上报步骤 `rejected`、抛 `LOGIN_STATUS_INVALID`）。验证：单测覆盖「超时 → 终态登录失效」与「正常关闭 → 原有行为」两条路径。
- [x] 3.2 确认两处 `timedOut` 分支都不会继续循环等待（`while (!isValid)` 必须退出）。验证：单测断言超时后循环不再次调用登录助手。（`toHaveBeenCalledTimes(1)` 钉住。）

## 4. 崩溃循环熔断

- [x] 4.1 daemon 在 spawn worker 时记录 `startedAt`，在 exit 时计算运行时长。验证：单测断言 workerInfo 上有开始时间、退出处理拿得到时长。（`WorkerInfo.startTime` 本来就有，复用，不新增字段。）
- [x] 4.2 抽出纯函数 `shouldTripRestartLimit({ recentShortRuns, now })`（短命 = 运行 < 60s；窗口 10 分钟；阈值 10 次）与 `recordRunOutcome`（≥60s 清零）。验证：单测覆盖触发、未达阈值、窗口滑出、健康运行清零四个用例。（实际签名为位置参数的 `restart-breaker.ts`；覆盖了边界值 59.999s/60s、窗口滑出、清零、不修改入参。）
- [x] 4.3 接入 `task-manager` 的 exit 处理器：判定熔断时不再重启，以 `RESTART_LIMIT_EXCEEDED` 作为退出原因广播（`restarting: false`）。验证：单测断言熔断后不调用 `_spawnAndRegister`。（用真实傀儡进程的集成用例验证：熔断后 2.6 秒内没有新进程。）
- [x] 4.4 保证不误伤：用户停止、正常退出、注册表不可重启原因都不进入熔断计数。验证：单测逐类断言。（exit 处理器只在 `!isStopped && reason.restartable` 时计数；另有「用户主动停止优先于熔断」集成用例。一次新的 `startTask` 也会清零历史。）

## 5. 终态通知

- [x] 5.1 新增 `packages/daemon/src/notifications/terminal-notifier.ts`：经既有 `ConfigService` 读取 `dingtalk.json`；无 token 静默返回；有 token 时用 `createTextMessage` + `requestDingtalkNotify` 发送，5 秒超时，失败只记日志。验证：mock fetch 单测覆盖「无 token 跳过」「发送成功」「发送失败」「网络超时」。（工厂接收 `readConfig`，由 `index.ts` 注入 `ConfigService.get`；另补了 `service.d.mts` 让 daemon 的 tsc 有类型。）
- [x] 5.2 接入 exit 处理器：`restartable === false` 且原因不是 `USER_STOPPED` / `NORMAL` 时 fire-and-forget 调用（内容含任务标识、原因 code 与说明、退出码或信号、重启次数）。验证：单测断言触发条件与不触发条件。
- [x] 5.3 `packages/daemon/package.json` 增加 workspace 依赖 `@geekgeekrun/dingtalk-plugin`。验证：`pnpm install` 后 `pnpm verify:modules` 通过。

## 6. 门槛与收尾

- [x] 6.1 在 devbox 上同步后跑 `pnpm verify`、`pnpm verify:typecheck-ratchet`、`pnpm test:coverage` 全绿（行覆盖率不低于 80%）。（verify 全过；棘轮 95/基线 100；218 个测试文件、2341 用例通过，行覆盖 85.65%。）
- [x] 6.2 `openspec validate harden-unattended-run --strict` 通过。
- [x] 6.3 手工核对一条完整链路（可用 mock 或单测替身）：登录助手超时 → 终态 `LOGIN_STATUS_INVALID` → 钉钉通知内容正确；崩溃循环 → `RESTART_LIMIT_EXCEEDED` → 不再重启。（由三段测试组合覆盖：插件超时→`LOGIN_STATUS_INVALID` 的单测；exit 处理器按不可重启原因触发通知的接线；熔断集成用例真实拉起傀儡进程并确认 2.6 秒内无新进程、原因为 `RESTART_LIMIT_EXCEEDED`。未做「真实 Electron 登录助手等满 10 分钟」的端到端实跑。）

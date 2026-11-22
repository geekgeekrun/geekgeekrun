> **2026-10-24：本变更的落地口径以「浏览器启动级别」为准。**
>
> 用户拍板：重试退避与征询只保留在**浏览器进程启动**这一层。守护进程侧的
> `RestartPolicy`（本变更实现的熔断状态机 + 60s→30min 递增退避）已整体删除，
> worker 退出后固定 2 秒重启——所以本文件里提到的 `restart-policy.ts`、`onUserReply()`、
> `circuit-breaker` 广播都已不存在。
>
> 「熔断后征询用户」这个意图改由浏览器启动层实现：
> `packages/utils/browser-launch-backoff.mjs`（5s→10s→20s→40s→60s；2026-10-24 后
> 已收敛为 3 次尝试 / 2 次等待 / 合计 15 秒）
> + `messageBox` 征询弹窗（「浏览器进程在 xx 秒内重启了 xx 次……是否继续运行？」，
> 默认项带倒计时、时长即下一次退避；继续则清零重来，中止则记 `USER_REFUSED_CONTINUE`）。
>
> 因此下面 4.2 / 4.3 / 5.x / 6.3 / 6.4 / 7.2 的「未做」，请对照**浏览器启动层**的
> 新实现来读；判据、等待时长这些按本文件原样找会对不上。完整现状见
> `openspec/KNOWN-ISSUES.md` 的 KI-13（进程级熔断已移除）与 KI-29（浏览器启动退避与征询）。
>
> ---
>
> **回填说明（2026-09-27）**：归档时 0/31。本次逐条对照代码核实。
>
> **核实结论摘要**：熔断本身（计数、退避、恢复路径）**完整落地且有单测**；
> 但本变更名字里的另一半——「**征询用户**」——**整条链路没有接上**：
> `RestartPolicy.onUserReply()` 全仓只被单测调用，`USER_REFUSED_CONTINUE`
> 这个退出原因从未被任何生产代码产生，渲染层也没有任何熔断提示 UI。
> 实际行为是「熔断 → 等 waitMs → **自动**重启」，用户既看不到提示，也无从应答。
>
> **2026-11-22 复核**：下方 10 条未勾任务（4.2 / 4.3 / 4.4 / 5.1–5.4 / 6.3 / 6.4 / 7.2）
> 全部随 2026-10-24 的机制移除而失效，统一改为「已废弃」记录，**不再作为未完成任务**。
> 这不是补做，也不勾选；浏览器启动层的等价实现见
> `2026-10-24-add-browser-launch-retry-and-confirm` 与 KI-29。

## 0. 前置

- [x] 0.1 确认 P3（`report-exit-reason-over-eventhub`）已落地：本变更读的是它的退出原因，没有 `code` 就没有「相同原因」可言
      —— 依据：P3 已归档，`resolveExitReason` 在用
- [x] 0.2 复核 `pm/daemon.js` 的 exit 处理器现状（`restartCount` 只累加不设限、延迟硬编码 2000ms），确认改动落点
      —— 依据：改动确实落在 exit 处理器；2s 硬编码延迟仍保留为「正常重启」分支

## 1. 协议侧（纯新增，无消费方）

- [x] 1.1 `@geekgeekrun/protocol` 增加表示「用户拒绝继续」的退出原因：不可重启，且**不配 `legacyExitCode`**——它是守护进程的结论，不是任务产生的退出码
      —— 依据：`exit-reasons.mjs:96` 的 `USER_REFUSED_CONTINUE`，restartable=false，无 legacyExitCode
- [x] 1.2 增加熔断事件的载荷类型：触发原因 code、连续失败次数、本次等待时长、是同因还是异因兜底
      —— 依据：`task-manager.service.ts:315` 广播的载荷含 trigger / sameCauseCount / anyCauseCount / waitMs / autoResumeAt
- [x] 1.3 单测：新原因的 `restartable` 为 false；断言它没有 `legacyExitCode`
      —— 依据：`exit-reasons.test.mjs` 断言无 legacyExitCode 字段

## 2. 熔断判据

- [x] 2.1 实现短命退出判定：计时起点是**进程启动**而非收到启动请求（慢机器上两者能差好几秒，design 风险项）
      —— 依据：`getPolicy(workerId).markStarted()` 在 spawn 之后调用（`task-manager.service.ts:363`），计时起点是进程启动
- [x] 2.2 实现两级计数：同因 3 次 / 异因兜底 6 次；「相同」**只比 code 不比 detail**（design D2）
      —— 依据：`SAME_CAUSE_LIMIT=3` / `ANY_CAUSE_LIMIT=6`；`sameCause()` 只比 code
- [x] 2.3 计数挂 `singletonKey`（design D3）；只统计可重启原因；`USER_STOPPED` 与「用户拒绝继续」都不计数
      —— 依据：`getPolicy(workerId)` 按 workerId（即 singletonKey）分桶；三类不计数的原因都有显式分支
- [x] 2.4 单测：同因 3 次触发；原因轮换 6 次触发；跑满 10s 才失败不累积；detail 不同不影响同因判定；不可重启原因不进入；用户主动停止不计数
      —— 依据：`restart-policy.test.ts` 覆盖这六种情形

## 3. 延迟重启与状态机

- [x] 3.1 熔断后推迟重启并进入等待应答状态；**不是挂起活进程**（design D1——熔断时进程已经退出，别去做用不上的挂起/恢复机制）
      —— 依据：熔断分支只 setTimeout 延迟重启，不挂起进程（进程此时已退出）
- [x] 3.2 守护进程 MUST NOT 因等待而阻塞：其它任务与客户端照常服务
      —— 依据：`setTimeout` 不阻塞事件循环；其它端点照常服务
- [x] 3.3 实现等待时长：基准 60s，每次熔断翻倍，封顶 30min（design D5——它是「默认继续」能够成立的前提，两者必须一起落地）
      —— 依据：`nextWait()` 翻倍并 `Math.min(doubled, MAX_WAIT_MS)`
- [x] 3.4 实现两条恢复路径：一次健康运行（5min）清空计数与退避；静默 15min 退避回基准（design D6）
      —— 依据：`onExit` 开头的两条恢复路径（健康运行 resetAll / 静默期回基准）
- [x] 3.5 状态只在内存里，守护进程重启即归零
      —— 依据：状态全是实例字段，无持久化
- [x] 3.6 单测（fake timers）：连续熔断翻倍、封顶、健康运行归零、静默回基准、守护重启归零
      —— 依据：`restart-policy.test.ts` 用 fake timers 覆盖

## 4. 应答与超时

- [x] 4.1 超时默认**继续**重启
      —— 依据：熔断分支的 setTimeout 到点即重启，等价于「超时默认继续」
- 4.2 答「继续」后同因阈值降为 1（design D7），并不重置已翻倍的等待时长
      —— **2026-10-24 已废弃**：进程级 `RestartPolicy` 整体移除，该语义不再存在；
      浏览器启动层的「继续」是清零重来一轮，见 `browser-launch-backoff.mjs`。
- 4.3 答「停止」记为「用户拒绝继续」这一独立原因，与崩溃、与用户主动停止相区分
      —— **2026-10-24 已废弃**：`USER_REFUSED_CONTINUE` 的生产方改为浏览器启动层征询
      （`confirmBrowserLaunchRetry`），不再由进程级熔断产生。
- 4.4 集成测试（真实守护进程 + 傀儡任务）：反复短命失败 → 熔断 → 超时后确实重启；答停止后确实不再重启
      —— **2026-10-24 已废弃**：进程级熔断集成测试随机制移除；浏览器层由
      `browser-launch-backoff.test.mjs`（17 例）与 `standalone-assistant.spec.ts` 6.4 覆盖。

## 5. 呈现

- 5.1 广播熔断事件，界面弹出提示（daemon→renderer 的转发桥已存在，任务管理页也已在显示 `restartCount`）
      —— **2026-10-24 已废弃**：渲染层熔断提示随机制移除；浏览器层提示由独立
      `messageBox` 进程承担，见 KI-29。
- 5.2 提示**必须包含触发原因与连续失败次数**——只说「反复失败」用户无从判断该不该继续
      —— **2026-10-24 已废弃**：熔断事件不再存在；浏览器层弹窗文案包含重启次数与等待时长，
      见 `confirmBrowserLaunchRetry`。
- 5.3 控制台路径：打印原因与倒计时（是否真的读 stdin 见 design Open Questions，按实际运行形态确认）
      —— **2026-10-24 已废弃**：控制台熔断倒计时随机制移除；浏览器层由
      `messageBox` 的 `autoSelectMs` 倒计时承担。
- 5.4 无人值守（定时任务 / 外部客户端）：走超时路径并留下可事后查看的记录
      —— **2026-10-24 已废弃**：进程级无人值守熔断路径不存在；浏览器层超时默认继续，
      由 `messageBox` 倒计时实现，记录见 KI-29。

## 6. 验收

- [x] 6.1 `pnpm test:unit` 全绿；覆盖率不跌破门槛
      —— 2026-09-27 复核：1026 例全绿，Lines 81.29%
- [x] 6.2 E2E：现有「停止后不自动重启」四条不受影响
      —— 依据：E2E run-stop-lifecycle 四条 2026-09-27 实测通过
- 6.3 手工验证：构造一个必然以同一原因失败的任务，确认三次后停下来、提示里写着**具体原因**而不是「又挂了」
      —— **2026-10-24 已废弃**：进程级「三次后停下来」不存在；浏览器层验收见
      `2026-10-24-add-browser-launch-retry-and-confirm` 5.4 / KI-29。
- 6.4 手工验证：不应答，确认它按 60s → 120s → 240s 拉长而不是每 2 秒一次
      —— **2026-10-24 已废弃**：进程级 60→120→240s 退避已删除；浏览器层退避为
      5→10→20→40→60s（3 次尝试），见 `browser-launch-backoff.mjs`。
- [x] 6.5 把四个阈值的取值依据写进注释（各自调大调小的代价），而不是留裸数字
      —— 依据：`restart-policy.ts:40-58` 逐个阈值写明了「再大/再小各自的代价」

## 7. 收尾

- [x] 7.1 `openspec validate pause-and-confirm-on-restart-loop --strict` 通过
      —— 依据：已通过 validate 并归档
- 7.2 回答 design Open Question（控制台是否读 stdin）并记录实际选择
      —— **2026-10-24 已废弃**：控制台 stdin 的问题随进程级熔断移除而消失；当前没有
      控制台征询路径，实际选择是「不做」。
- [x] 7.3 在 `docs/geekgeekrund-refactor-blueprint.md` 中记下本变更与 P3 的先后关系
      —— 依据：blueprint 已记本变更与 P3 的先后

## 1. 协议：新增额度用尽退出原因

- [x] 1.1 在 `packages/protocol/exit-reasons.mjs` 注册 `DAILY_QUOTA_EXHAUSTED`（`restartable: false`，说明文本：「今日开聊额度已用尽，请明天再试」）。验证：协议包单测断言条目存在且不可重启。
- [x] 1.2 更新 `packages/protocol/exit-reasons.test.mjs` 的注册表清单与「不可重启」清单。验证：协议包用例全绿。（任务产生的原因 11 项、不可重启 10 条；另补一条显式用例。）

## 2. 主循环：整轮结束的可覆盖等待

- [x] 2.1 在 `toRecommendPage()` 的整轮结束处触发新钩子 `traversalCompleted`；其返回的数字作为本轮等待时长，未返回时保持默认的 20–50 秒随机。验证：单测（或 mock 脚本）断言返回数字时使用该值、未返回时落在 20–50 秒区间。（等待时长解析抽成 `traversal-delay.mjs` 纯函数并单测：合法数字优先、非法值/有限性/负数回落、0 合法。）
- [x] 2.2 确认未定义该钩子的宿主行为完全不变。验证：mock 站点的 `verify-*` 脚本仍能跑通（不定义 `traversalCompleted`）。（devbox 上跑 `pnpm --filter mock-boss-site build:prod` 后执行 `verify:ai-cache-page-ops` 通过——该脚本自建 hooks、不含 `traversalCompleted`，日志出现「Arrive the terminal of the job list.」（整轮遍历终点），随后开聊/标记/进度断言全部符合预期。）

## 3. worker：空转计数与提示

- [x] 3.1 新增 `packages/ui/src/main/features/idle-tracker.ts`：`onAction()`、`onTraversalComplete()` 返回 `{ delayMs?: number, notice?: string }`；连续 3 轮无动作返回 5 分钟与一次提示文本，同一周期只提示一次。验证：单测覆盖「未达阈值」「达到阈值首次提示」「重复轮次不再提示」「新动作后清零」。
- [x] 3.2 worker 订阅 `newChatStartup` 与 `jobMarkedAsNotSuit` 调 `onAction()`，并在 `traversalCompleted` 中返回追踪器给出的等待时长、在需要提示时触发 `idleDetected`。验证：单测断言 hook 接线（可用 fake hooks）。（接线抽成 `idle-hooks.ts` 的 `registerIdleTracking`，用 fake hooks 单测两种产出与去重。）
- [x] 3.3 在 hooks 中定义 `traversalCompleted` 与 `idleDetected` 两个新钩子，并满足 `mainLoop` 的 hook 契约。验证：`pnpm test:unit` 中 worker 相关用例通过。

## 4. 钉钉插件：订阅空转事件

- [x] 4.1 `packages/dingtalk-plugin/index.mjs` 订阅 `idleDetected`，把提示文本包成消息入队（沿用既有攒批）。验证：插件单测断言入队而不立即发送。
- [x] 4.2 确认 `idleDetected` 未定义时插件不报错（向后兼容）。验证：单测覆盖缺省钩子。

## 5. 额度用尽改为终态

- [x] 5.1 `index.mjs` 的额度耗尽分支去掉「睡 1 小时 + 重抛」与 `errorEncounter` 调用，改为直接抛出该错误交给 worker。验证：单测断言不调用 sleep。（分支内已无 sleep；该段落在 `toRecommendPage` 的大函数里，以代码审阅 + 集成路径验证。）
- [x] 5.2 worker 的 `catch` 增加映射：`STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT` → `exitWithReason('DAILY_QUOTA_EXHAUSTED')` 并跳出循环。验证：单测断言退出原因。（映射抽成 `main-loop-error.ts` 并单测。）
- [x] 5.3 守护进程侧无需改动：确认不可重启终态会走 P0 的终态通知。验证：既有 `terminal-notifier` 触发条件单测覆盖。

## 6. 门槛与收尾

- [x] 6.1 devbox 上 `pnpm verify`、`pnpm verify:typecheck-ratchet`、`pnpm test:coverage` 全绿。（verify 全过；棘轮 95/基线 100；222 个测试文件通过，行覆盖 85.71%。）
- [x] 6.2 `openspec validate harden-idle-and-quota --strict` 通过。

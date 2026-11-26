## Why

P0（`harden-unattended-run`）解决了「整夜挂死」与「整夜重启风暴」，但无人值守还有两种**没有结论的漫长等待**：

1. 所有职位来源遍历完后，主循环每 20–50 秒重开一次推荐页、无限重扫。职位聊完了没有任何提示，用户早上无法区分「还在慢慢跑」和「早就没活了」。
2. BOSS 每日开聊额度用尽时，worker 睡 1 小时后重抛、由外层关掉浏览器再重开——一夜里每小时做一次无收益的浏览器启动，却始终不结束。

两者都不产生终态，用户早上只能看到一个「运行中」的任务。

## What Changes

- **空转提示与放慢重扫**：整轮遍历结束时统计「本轮是否有新的开聊或标记」；连续 3 轮都没有时，发**一次**钉钉通知（「当前没有更多可开聊的职位，任务继续运行」），并把整轮之间的等待从 20–50 秒放慢到 **5 分钟**。一旦出现新的开聊或标记，计数与「已通知」标记清零。
- **额度用尽改为终态**：命中「今日沟通人数已达上限」时不再睡 1 小时重试，而是以新退出原因 `DAILY_QUOTA_EXHAUSTED`（不可重启）结束任务；由 P0 已有的守护进程终态通知告知用户。
- **BREAKING（行为）**：额度用尽后不再自动在当夜恢复。需要次日继续的用户应配置定时任务，或次日手动启动。
- **不改**：空转时**不退出**（BOSS 会陆续推新职位，继续等待是有价值的）；遍历与筛选逻辑本身、sage time 休整、浏览器启动退避、P0 的熔断与登录超时。

## Capabilities

### New Capabilities

（无新增能力）

### Modified Capabilities

- `auto-chat-core`：新增「整轮遍历结束后的等待与空转提示」；「开聊触发」中额度耗尽的收场由「睡约一小时重抛、进程内软重启」改为终态退出。
- `shared-protocol`：退出原因注册表新增 `DAILY_QUOTA_EXHAUSTED`（不可重启）。
- `dingtalk-notification`：通知事件除开聊成功与错误外，新增「连续空转」候选；由 worker 在去重后触发。

## Impact

- **代码**：`packages/geek-auto-start-chat-with-boss/index.mjs`（整轮结束处的等待与额度分支）、`packages/ui/src/main/flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts`（空转计数、通知去重、额度错误的终态映射）、`packages/dingtalk-plugin/index.mjs`（订阅空转事件）、`packages/protocol/exit-reasons.mjs`
- **配置**：不新增配置项；阈值为常量（3 轮 / 5 分钟）
- **测试**：worker 与插件单测、协议包注册表用例；不触达真实 BOSS

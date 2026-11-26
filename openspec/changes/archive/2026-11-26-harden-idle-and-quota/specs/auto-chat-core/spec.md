## ADDED Requirements

### Requirement: 整轮遍历结束后的等待与空转提示

所有职位来源遍历完一轮后，系统 SHALL 等待后重开推荐页继续下一轮；等待时长的默认取值 MUST 在 20–50 秒之间随机。

宿主 SHALL 以「本轮是否发生过新的开聊或标记不合适」判定空转。连续 **3 轮**都没有发生时：

- 系统 MUST 通过通知通道发出一条「当前没有更多可开聊的职位，任务继续运行」的提示，且同一空转周期内 MUST 只发一次；
- 系统 MUST 把整轮之间的等待放慢到 **5 分钟**。

一旦出现新的开聊或标记不合适，空转计数与「已通知」标记 MUST 清零、等待时长恢复默认。系统 MUST NOT 因空转而退出任务——BOSS 会陆续推送新职位，继续等待是有价值的。

#### Scenario: 连续空转触发提示并放慢刷新

- **WHEN** 连续 3 轮遍历都没有新的开聊或标记不合适
- **THEN** 系统发出一条空转提示，并把后续整轮等待改为 5 分钟

#### Scenario: 同一空转周期只提示一次

- **WHEN** 空转提示已发出，后续轮次仍然没有新动作
- **THEN** 系统 MUST NOT 重复发送提示，等待时长保持 5 分钟

#### Scenario: 出现新动作后恢复

- **WHEN** 空转提示发出后某一轮出现了新的开聊或标记不合适
- **THEN** 空转计数与已通知标记清零，等待时长恢复为默认的 20–50 秒

## MODIFIED Requirements

### Requirement: 开聊触发

系统 SHALL 仅在候选职位六维全部匹配后触发开聊。点击前 MUST 再过两道放行闸：启用公司白名单时重测白名单与 block set，以及「立即沟通」按钮 `innerHTML` 必须恰为 `立即沟通`（否则说明已沟通过，加入 `blockBossNotNewChat` 跳过）。点击后 MUST 用 `waitForResponse` 精确匹配带对应 `jobId` 的 `friend/add.json`，并对二次确认弹窗（剩 N 次机会等）点确认后递归再等一次响应；命中「今日沟通人数已达上限」时 MUST 抛 `STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT`。

#### Scenario: 按钮文案非「立即沟通」时跳过
- **WHEN** 候选职位详情的沟通按钮 `innerHTML` 不等于 `立即沟通`
- **THEN** 系统判定已沟通过，将该 boss 加入 `blockBossNotNewChat` 并跳过，不点击

#### Scenario: 二次确认弹窗递归处理
- **WHEN** `friend/add.json` 返回 `bizCode === 1` 且提示剩余沟通机会
- **THEN** 系统点击确认按钮后重新等待一次加好友响应并递归处理

#### Scenario: 当日配额耗尽
- **WHEN** 加好友响应提示「今日沟通人数已达上限，请明天再试」
- **THEN** 系统抛出 `STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT`
- **AND** worker MUST 以 `DAILY_QUOTA_EXHAUSTED` 终态退出，MUST NOT 在当夜睡一小时后重试、也 MUST NOT 软重启浏览器
- **AND** 守护进程 SHALL 按不可重启的终态发出通知，供无人值守的用户次日处理

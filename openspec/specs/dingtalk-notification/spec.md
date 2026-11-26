# dingtalk-notification Specification

## Purpose
把自动开聊过程中的成功与错误事件攒批成一条消息，按 2 分钟合并推送到用户配置的钉钉
群机器人。插件只订阅自动开聊流程；未配置 access token 时保持无害空操作。

## Requirements

### Requirement: 钉钉群机器人通知插件挂载到核心 hooks

系统 SHALL 以 tapable 插件形式（`DingtalkPlugin`）挂载到自动开聊主流程，通过 `new DingtalkPlugin(accessToken).apply(hooks)` 装配。插件 SHALL 仅订阅自动开聊流程（CLI `main.mjs` 与 UI 的 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`）的钩子，MUST NOT 参与已读不回复聊等其他流程。装配时插件 MUST 先销毁再重建攒批计时器，以避免重复装配叠加多个计时器。

#### Scenario: 在自动开聊流程装配插件

- **WHEN** 自动开聊主流程启动并调用 `new DingtalkPlugin(token).apply(hooks)`
- **THEN** 插件订阅该流程的 `errorEncounter` 与 `newChatStartup` 两个钩子
- **AND** 插件先销毁已有的攒批计时器再重建一个新的计时器

#### Scenario: 插件不参与其他子系统

- **WHEN** 系统运行已读不回自动复聊等非开聊流程
- **THEN** `DingtalkPlugin` 不被装配、不订阅这些流程的任何钩子

### Requirement: 空 access token 时插件为无害空操作

当传入的钉钉 access token 为空时，插件的 `apply()` SHALL 打印一行提示日志后直接返回，不订阅任何钩子、不启动计时器、不发送任何通知。空 token MUST 使整个插件成为无害的空操作而非报错。

#### Scenario: token 为空

- **WHEN** 以空的 `dingtalkAccessToken` 调用 `apply(hooks)`
- **THEN** 插件打印一行说明「AccessToken 为空、插件不做任何事」的日志
- **AND** 插件立即返回，不订阅钩子、不推送任何消息

### Requirement: 在开聊成功与遇到错误事件时构造通知消息入队

插件 SHALL 订阅 `newChatStartup`、`errorEncounter` 与 `idleDetected` 三个钩子，并在触发时把对应消息推入待发队列。对于 `newChatStartup`，插件 SHALL 从第一实参 `targetJobData` 解构 `{ jobInfo, bossInfo }`，拼接品牌、BOSS、职位、薪资等信息并附带「Chat has startup!」标识入队。对于 `errorEncounter`，插件 SHALL 把错误文本 `errorInfo` 包成消息入队。对于 `idleDetected`，插件 SHALL 把宿主给出的提示文本包成消息入队——该事件由宿主去重，插件 MUST NOT 再做频率控制。消息 MUST 通过 `createTextMessage()` 构造为带 `insertedTime` 的文本消息，且入队 MUST NOT 立即触发网络推送。

#### Scenario: 开聊成功事件

- **WHEN** 核心流程触发 `newChatStartup` 钩子并传入 `targetJobData`
- **THEN** 插件从中解构 `jobInfo`/`bossInfo` 拼成含品牌/BOSS/职位/薪资与「Chat has startup!」的文本消息
- **AND** 该消息被推入待发队列而不立即发送

#### Scenario: 遇到错误事件

- **WHEN** 核心流程触发 `errorEncounter` 钩子并传入 `errorInfo`
- **THEN** 插件把错误文本包成文本消息推入待发队列
- **AND** 该消息被推入队列而不立即发送

#### Scenario: 连续空转提示

- **WHEN** 宿主判定连续多轮没有新职位并触发 `idleDetected`，传入提示文本
- **THEN** 插件把该文本包成文本消息推入待发队列
- **AND** 插件 MUST NOT 自行判断是否重复、也 MUST NOT 立即发送

### Requirement: 消息攒批并每 2 分钟合并推送到钉钉群机器人

插件 SHALL 使用 `setTimeout` 递归调度的自延续节流器，以 `2 * 60 * 1000` 毫秒（2 分钟）为间隔冲刷待发队列。冲刷时 SHALL 按队列长度分三种情形处理：队列为空则不发送；恰有一条时为内容追加时间戳与 `【geekgeekrun】` 落款后推送；多于一条时将每条各带其时间戳、用 `-----` 分隔行合并，并在合并文本末尾附 `【geekgeekrun】` 落款后作为一条推送。推送 SHALL 由 `requestDingtalkNotify()` 向 `https://oapi.dingtalk.com/robot/send` 拼上 `access_token` 查询参数并 POST JSON body 完成；每轮冲刷后 MUST 清空队列并重排下一次调度。

#### Scenario: 队列为空

- **WHEN** 2 分钟计时器触发且待发队列为空
- **THEN** 插件不发起任何钉钉推送
- **AND** 计时器重排下一次 2 分钟后的冲刷

#### Scenario: 队列仅有一条消息

- **WHEN** 2 分钟计时器触发且队列中恰有一条消息
- **THEN** 插件为该消息追加时间戳与 `【geekgeekrun】` 落款并 POST 到 `oapi.dingtalk.com/robot/send`
- **AND** 推送后清空队列并重排下一次调度

#### Scenario: 队列有多条消息

- **WHEN** 2 分钟计时器触发且队列中有多条消息
- **THEN** 插件把多条消息各带其时间戳、用 `-----` 分隔行合并、末尾附 `【geekgeekrun】` 落款为一条文本后 POST 到钉钉机器人接口
- **AND** 推送后清空队列并重排下一次调度

### Requirement: dingtalk.json 提供群机器人 access token 配置

系统 SHALL 从配置文件 `dingtalk.json` 读取钉钉群机器人凭据，其模板 SHALL 仅含单个字段 `groupRobotAccessToken`（字符串，默认 `""`）。该字段 SHALL 作为钉钉群机器人的 `access_token` 注入插件构造函数；当其为空时，插件整体 MUST 不工作（等价于空 token 守卫）。模板首次运行时 SHALL 从 `default-config-file/` 复制到用户配置目录。

#### Scenario: 读取并注入 token

- **WHEN** 自动开聊流程启动并读取 `dingtalk.json`
- **THEN** 系统取 `groupRobotAccessToken` 字段并以其构造 `DingtalkPlugin`
- **AND** 该 token 用于推送时拼接到钉钉接口的 `access_token` 查询参数

#### Scenario: token 字段为空字符串

- **WHEN** `dingtalk.json` 中 `groupRobotAccessToken` 为默认空字符串
- **THEN** 插件因空 token 守卫成为空操作，不推送任何通知

### Requirement: 守护进程侧的终态通知

守护进程 SHALL 在任务以**不可重启**原因结束时，额外发送一条钉钉文本通知，使无人值守的用户能在手机上看清「这一夜是怎么结束的」。用户主动停止与正常退出 MUST NOT 触发该通知。

通知内容 SHALL 至少包含：任务标识、退出原因 code 与其面向用户的说明、退出码或信号、累计重启次数。

未配置群机器人 access token（`dingtalk.json` 为空或缺失）时，守护进程 SHALL 静默跳过，MUST NOT 报错、MUST NOT 重试。通知发送失败（网络错误、非 2xx）MUST NOT 影响任务的收尾流程——它只是旁路信息，不是任务结束的一部分。

#### Scenario: 不可重启原因结束时发通知

- **WHEN** 任务以 `LOGIN_STATUS_INVALID`、`BROWSER_LAUNCH_FAILED`、`RESTART_LIMIT_EXCEEDED` 等不可重启原因结束
- **THEN** 守护进程 SHALL 向配置的钉钉群机器人发送一条包含原因与重启次数的文本通知

#### Scenario: 用户主动停止不发通知

- **WHEN** 任务以 `USER_STOPPED` 或 `NORMAL` 结束
- **THEN** 守护进程 MUST NOT 发送终态通知

#### Scenario: 未配置 token 时静默跳过

- **WHEN** `dingtalk.json` 中不存在可用的 access token
- **THEN** 守护进程 SHALL 跳过发送，MUST NOT 产生错误日志之外的副作用

#### Scenario: 通知失败不影响任务收尾

- **WHEN** 终态通知的请求失败或超时
- **THEN** 任务的退出处理 SHALL 照常完成，MUST NOT 因通知失败而改变退出原因或阻塞后续任务

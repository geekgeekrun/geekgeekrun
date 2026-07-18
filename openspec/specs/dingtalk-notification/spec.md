# dingtalk-notification Specification

## Purpose
TBD - created by archiving change baseline-project-state. Update Purpose after archive.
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

插件 SHALL 订阅 `newChatStartup` 与 `errorEncounter` 两个钩子，并在触发时把对应消息推入待发队列。对于 `newChatStartup`，插件 SHALL 从第一实参 `targetJobData` 解构 `{ jobInfo, bossInfo }`，拼接品牌、BOSS、职位、薪资等信息并附带「Chat has startup!」标识入队。对于 `errorEncounter`，插件 SHALL 把错误文本 `errorInfo` 包成消息入队。消息 MUST 通过 `createTextMessage()` 构造为带 `insertedTime` 的文本消息，且入队 MUST NOT 立即触发网络推送。

#### Scenario: 开聊成功事件

- **WHEN** 核心流程触发 `newChatStartup` 钩子并传入 `targetJobData`
- **THEN** 插件从中解构 `jobInfo`/`bossInfo` 拼成含品牌/BOSS/职位/薪资与「Chat has startup!」的文本消息
- **AND** 该消息被推入待发队列而不立即发送

#### Scenario: 遇到错误事件

- **WHEN** 核心流程触发 `errorEncounter` 钩子并传入 `errorInfo`
- **THEN** 插件把错误文本包成文本消息推入待发队列
- **AND** 该消息被推入队列而不立即发送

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


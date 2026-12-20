## MODIFIED Requirements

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

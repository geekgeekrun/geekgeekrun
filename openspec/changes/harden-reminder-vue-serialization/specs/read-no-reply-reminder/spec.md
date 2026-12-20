## ADDED Requirements

### Requirement: Vue 内部状态跨 page.evaluate 只传 JSON 可序列化子集

已读不回提醒通过 `page.evaluate` 读取 BOSS 页面的 Vue 内部状态时，页面函数 SHALL 返回显式字段的普通对象或数组（字符串、数字、布尔、null 及其组合）；MUST NOT 返回 Vue 实例、响应式对象、函数、DOM 节点或任何含循环引用的对象。

对每一类读取（当前用户、当前 BOSS、消息列表、会话信息、选中好友），实现 MUST 使用显式字段白名单，只返回业务判定实际消费的字段；未知字段 SHALL 被丢弃。字段缺失时 SHALL 返回 `null`、`undefined` 或空数组，由现有业务路径处理，MUST NOT 因序列化失败抛出未捕获异常。

#### Scenario: 读取当前用户信息

- **WHEN** 页面存在 `.main-wrap` 的 `__vue__.$store.state.userInfo`
- **THEN** `page.evaluate` SHALL 只返回用户信息白名单中的标量字段
- **AND** 返回值 MUST 可被 JSON 序列化，MUST NOT 包含函数、Vue 实例或 `__ob__`

#### Scenario: 读取消息列表

- **WHEN** 页面存在 `.message-content .chat-record` 的 `__vue__.records$` 或 `list$`
- **THEN** 每条消息 SHALL 只返回 `mid`、`style`、`type`、`time`、`text`、图片尺寸/URL、`isSelf`、`status` 等业务消费字段
- **AND** 消息对象上的 Vue 响应式内部字段 MUST NOT 出现在返回值中

#### Scenario: 字段缺失不导致序列化失败

- **WHEN** 某个 `__vue__` 节点不存在，或缺少白名单中的某个字段
- **THEN** 页面函数 SHALL 返回 `null`/`undefined`/空数组（按该读取的既有缺省语义）
- **AND** 调用方 SHALL 按原有的「没有候选/信息不足」路径处理，MUST NOT 因 `page.evaluate` 序列化抛错而中断整轮

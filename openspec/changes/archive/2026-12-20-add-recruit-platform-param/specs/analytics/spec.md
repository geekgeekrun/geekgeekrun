## ADDED Requirements

### Requirement: 求职平台标识参数

`new_chat_startup` 与 `job_marked_as_not_suit` SHALL 携带 `recruitPlatform` 参数，用于标识职位来源的求职平台。取值 MUST 限定为 `'boss' | 'liepin' | 'linkedin'`：`boss` 表示 BOSS 直聘，`liepin` 表示猎聘，`linkedin` 表示领英。当前 BOSS 直聘的自动开聊 worker（`GtagPlugin`）与手动逛页面（`LAUNCH_BOSS_SITE`）两条路径 MUST 上报 `'boss'`。该参数是既有事件的追加字段，MUST NOT 修改事件名、既有参数或触发语义；新增平台接入时 MUST 使用共享常量 `packages/utils/analytics/recruit-platform.mjs` 中的对应取值，不得自造字符串。

#### Scenario: 自动开聊与手动浏览上报平台标识

- **WHEN** 用户在 BOSS 直聘自动开聊或手动逛页面完成一次开聊或标记不合适
- **THEN** 对应的 `new_chat_startup` / `job_marked_as_not_suit` 事件携带 `recruitPlatform: 'boss'`
- **AND** 事件名称、触发时机与其它既有参数保持不变

#### Scenario: 其它平台取值约束

- **WHEN** 后续接入猎聘或领英平台
- **THEN** 对应开聊/标记不合适事件的 `recruitPlatform` 分别上报 `'liepin'` / `'linkedin'`
- **AND** 不得上报枚举之外的平台标识

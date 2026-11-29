## ADDED Requirements

### Requirement: AI 匹配简历开关

`boss.json` SHALL 新增布尔字段 `jobFilterUseResume`，作为自动开聊「AI 匹配」是否使用简历的总开关。默认模板 MUST 写入 `false`；字段缺失或不是布尔 `true` 时 MUST 按 `false` 处理，未勾选时 AI 匹配的行为与现状完全一致（不携带任何简历）。

该字段 SHALL 只经 UI 的「使用简历进行匹配」复选框维护，并随 `/api/config` 的其他 `boss.json` 字段一起保存；界面保存路径 MUST 保留该字段（不得因白名单遗漏而被丢弃）。开关只决定是否使用简历；具体使用哪些简历由 `resumes.json` 中每份简历的 `enabled` 开关决定，启用简历的拼接与校验见 `resume-library` 与 `auto-chat-core`。

#### Scenario: 默认未开启

- **WHEN** 用户使用默认模板或旧版 `boss.json` 启动 AI 匹配
- **THEN** 系统 MUST 视为未勾选「使用简历进行匹配」
- **AND** 请求中 MUST NOT 携带简历

#### Scenario: 界面勾选后持久化

- **WHEN** 用户在 AI 匹配页勾选「使用简历进行匹配」并保存配置
- **THEN** `boss.json.jobFilterUseResume` MUST 写入 `true`
- **AND** 下一次运行 MUST 按勾选状态使用启用简历

#### Scenario: 非布尔值不视为开启

- **WHEN** `jobFilterUseResume` 为 `"yes"`、`1` 或缺失
- **THEN** 系统 MUST 按 `false` 处理

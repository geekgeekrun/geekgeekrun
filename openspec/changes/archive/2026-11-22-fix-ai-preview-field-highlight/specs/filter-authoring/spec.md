## ADDED Requirements

### Requirement: AI 模式下的字段高亮以 AI 判定为准

AI 职位筛选（`jobFilterMatchType === 'ai'`）时，mock 预览页的城市、薪资、工作经验、BOSS 活跃度、
职位名称、职位类型与职位描述高亮 SHALL 由 AI 判定驱动，MUST NOT 使用 `boss.json` 的
`expectCityList` / `expectWorkExpList` / 薪资上下限 / 职位正则等结构化条件推断。公司白名单与
黑名单高亮 MAY 保持确定性，因为它与 AI Prompt 无关。

- 详情阶段 `match`：上述字段 SHALL 标为符合（淡绿）；职位描述 MAY 保持中性，避免整段长文本
  变绿。
- `mismatch`：只有 `reasonType` 指向的字段 SHALL 标为不符合（淡红），其余字段 MUST 保持中性。
- 列表阶段 `match`（仅表示「进入详情复核」）、`unknown` 或无判定：上述字段 MUST 全部保持中性。
- 字符串 / 正则模式：高亮行为 MUST 与本变更前一致。

#### Scenario: AI 通过时城市不再误标红

- **WHEN** AI Prompt 期望城市包含「杭州」，而 `boss.json.expectCityList` 不包含杭州，详情阶段
  判定为 `match`
- **THEN** 杭州字段 SHALL 标为符合（淡绿）
- **AND** MUST NOT 出现「AI 通过」与城市标红并存

#### Scenario: AI 不通过时只标原因字段

- **WHEN** 详情阶段判定为 `mismatch`、`reasonType` 为 `salary`
- **THEN** 薪资字段 SHALL 标为不符合（淡红）
- **AND** 城市、工作经验、活跃度等其它字段 MUST 保持中性

#### Scenario: 列表阶段通过不提前标绿

- **WHEN** 列表阶段判定为 `match`、尚未进入详情阶段
- **THEN** 各字段 MUST 保持中性
- **AND** 卡片 SHALL 继续显示「待详情评估」

#### Scenario: 未评估或信息不足保持中性

- **WHEN** 职位没有 AI 判定，或判定为 `unknown`
- **THEN** 所有 AI 相关字段 MUST 保持中性

#### Scenario: 公司高亮保持确定性

- **WHEN** 公司命中 `expectCompanies` 白名单或 `blockCompanyNameRegExpStr` 黑名单
- **THEN** 公司名 SHALL 按原有规则标绿 / 标红，不受 AI 判定影响

#### Scenario: 正则模式高亮不变

- **WHEN** `jobFilterMatchType` 为 `regex`
- **THEN** 城市、薪资、经验、职位名称/类型/描述等字段 SHALL 继续按结构化条件高亮
- **AND** MUST NOT 使用 AI 判定覆盖

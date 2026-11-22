## ADDED Requirements

### Requirement: AI 评估预检的缓存命中计数

AI 评估确认框中的「缓存命中数量」与「预计新增模型调用」SHALL 以每个目标职位的**所有已判定
阶段**是否命中缓存为准，MUST NOT 只查列表阶段。

- 列表阶段命中且决策为 `match` 的职位，系统 SHALL 继续用详情阶段缓存 key 查询；详情也命中时
  SHALL 计入缓存命中，MUST NOT 计入新增详情调用；详情未命中时才 SHALL 计入新增详情调用。
- 列表阶段命中且决策为非 `match`（mismatch / unknown）的职位没有详情阶段，SHALL 计入缓存
  命中。
- 列表阶段未命中的职位 SHALL 计入列表批次；其详情调用在列表判定前无法确定，MUST NOT 猜测。
- 「缓存命中数量」按职位数计：同一职位的列表与详情都命中时只算一次。
- 缓存查询失败 MUST 按未命中处理；预检失败只影响提示数字，MUST NOT 阻止评估。
- 用户未勾选「使用缓存结果」时，确认框 MUST NOT 展示缓存命中数量（此时恒为 0，没有信息量），
  详情调用也 MUST NOT 以固定数字展示（待列表判定后确定）；勾选时存在缓存则缓存命中数
  MUST NOT 为 0。

#### Scenario: 列表与详情都命中

- **WHEN** 同一 Prompt、同一组职位第二次发起评估，列表与详情阶段都已有缓存结果
- **THEN** 确认框的缓存命中数 SHALL 等于职位数
- **AND** 预计新增详情调用 SHALL 为 0
- **AND** 预计新增列表批次 SHALL 为 0

#### Scenario: 列表命中通过但详情未命中

- **WHEN** 列表阶段命中且决策为 `match`，详情阶段没有缓存
- **THEN** 该职位 MUST NOT 计入缓存命中
- **AND** 预计新增详情调用 SHALL 加 1

#### Scenario: 列表命中不通过或信息不足

- **WHEN** 列表阶段命中且决策为 `mismatch` 或 `unknown`
- **THEN** 该职位 SHALL 计入缓存命中
- **AND** MUST NOT 产生新的详情调用

#### Scenario: 列表未命中

- **WHEN** 列表阶段没有缓存
- **THEN** 该职位 SHALL 计入列表批次
- **AND** 预检 MUST NOT 猜测它的详情调用次数

#### Scenario: 缓存读取失败

- **WHEN** 预检读取缓存失败
- **THEN** 系统 MUST 按未命中处理并继续展示确认框
- **AND** MUST NOT 阻止用户发起评估

#### Scenario: 未勾选使用缓存结果不展示缓存命中

- **WHEN** 用户未勾选「使用缓存结果」并发起评估
- **THEN** 确认框 MUST NOT 展示「缓存命中 0 个」
- **AND** SHALL 继续展示本次评估职位数与预计列表批次
- **AND** 详情调用 MUST NOT 以固定的 0 次展示，应说明待列表判定后确定

#### Scenario: 勾选使用缓存结果展示真实命中数

- **WHEN** 用户勾选「使用缓存结果」，且列表与详情阶段已有缓存
- **THEN** 确认框的缓存命中数 SHALL 等于实际命中的职位数
- **AND** MUST NOT 显示 0

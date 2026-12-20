## ADDED Requirements

### Requirement: 组合推荐遍历方式的选项顺序与新用户默认值

配置页「筛选条件遍历方式」下拉 MUST 把「使用固定组合条件进行遍历」（`CombineRecommendJobFilterType.STATIC_COMBINE = 2`）放在第一项，「使用自由组合条件进行遍历」（`ANY_COMBINE = 1`）放在其后。选项顺序 MUST NOT 改变两个枚举的数值含义，已有配置的 `combineRecommendJobFilterType` MUST 按原值回显并在保存时原样写回。

新用户的 boss.json MUST 以固定组合（2）为默认值：首次初始化写入 `default-config-file/boss.json` 模板，OOBE 向导整体覆盖时同样以模板为底；`staticCombineRecommendJobFilterConditions` 默认 MUST 为空数组，其运行时行为 MUST 与自由组合空条件一致（只按基础条件遍历一次）。配置页加载与运行时对「字段缺失」的兜底 MUST 仍为自由组合（1），MUST NOT 改变旧配置的遍历行为。

#### Scenario: 新用户默认使用固定组合遍历

- **WHEN** 全新安装首次初始化 `boss.json`，或用户完成 OOBE 配置向导
- **THEN** `combineRecommendJobFilterType` 为 2（固定组合），`staticCombineRecommendJobFilterConditions` 为空数组
- **AND** 配置页下拉第一项为「使用固定组合条件进行遍历」，且默认选中该项

#### Scenario: 旧配置回显不受选项顺序影响

- **WHEN** 已有 `boss.json` 的 `combineRecommendJobFilterType` 为 1，用户打开配置页
- **THEN** 下拉仍选中「使用自由组合条件进行遍历」，保存时该值原样写回

#### Scenario: 旧配置缺字段时兜底仍为自由组合

- **WHEN** `boss.json` 缺少 `combineRecommendJobFilterType` 字段
- **THEN** 配置页与运行时均按自由组合（1）处理，与本次变更前行为一致

### Requirement: AI 列表筛选的每次分析职位数

`boss.json` SHALL 新增 `jobFilterListBatchSize` 字段（正整数，默认 15），控制 AI 职位筛选列表阶段单次发给大模型的职位数量。

- 配置页 AI 匹配标签页、AI 筛选 Prompt 输入框下方 MUST 提供「每次分析职位数」输入；留空或无效值（0、负数、小数、非数字）时 MUST 回落到 15。
- 取值归一化 MUST 集中在无 Node 专属依赖的 `job-filter-batch-size.mjs`，配置页加载、保存（`buildBossConfigFromPayload`）与 worker 启动读取三处 MUST 共用同一实现，MUST NOT 各写一份「无效按 15」。
- worker 列表判定 MUST 按该值分批请求模型；字段缺失或无效时 MUST 按 15 处理，行为与本次变更前一致。

#### Scenario: 配置每次分析职位数并生效

- **WHEN** 用户在配置页把「每次分析职位数」设为 10 并保存
- **THEN** `boss.json.jobFilterListBatchSize` 为 10，worker 列表判定按每次 10 个职位分批

#### Scenario: 无效值回落 15

- **WHEN** 输入被清空或 `boss.json` 里该字段为 0/负数/小数/缺失
- **THEN** 输入框显示 15、保存写回 15，worker 按 15 分批

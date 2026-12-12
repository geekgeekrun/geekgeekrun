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

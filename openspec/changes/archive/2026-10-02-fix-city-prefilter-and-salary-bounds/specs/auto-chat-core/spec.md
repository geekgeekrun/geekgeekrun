## MODIFIED Requirements

### Requirement: 职位列表级预筛

系统 SHALL 在每次刷新职位列表数据后立即做列表级预筛，凡能在列表淘汰的职位 MUST 加入 `blockJobNotSuit` 而不进入详情。薪资文案 `parseSalary` 解析不出 `low` 或 `high`（如面议/日结/兼职/实习）的职位 MUST 被拉黑；当城市/经验/薪资任一维度策略为 `NO_OP` 且该维度启用时，城市不在 `expectCityList` 的职位 MUST 被提前拉黑。

**按城市提前拉黑的前提，是用户确实配置了城市清单**——无论触发它的是城市、经验还是薪资哪一个维度。`expectCityList` 为空时 MUST NOT 执行该动作：空清单下「城市不在清单内」对每个职位都成立，等于无条件拉黑整页，而用户并没有表达过任何城市偏好。

该约束不是边角情形：模板中 `expectCityList` 默认为空、薪资不匹配策略默认为 `NO_OP`，因此「只配置了薪资下限、未配置城市」是**默认可达**的组合。缺少该约束时其表现为一轮下来一个职位都投不出去，且与「当前筛选条件下确实没有职位」无法区分。

#### Scenario: 无结构化薪资的职位被预淘汰
- **WHEN** 列表中某职位的 `salaryDesc` 无法解析出薪资区间
- **THEN** 系统将其 `encryptJobId` 加入 `blockJobNotSuit`，该职位不再进入详情

#### Scenario: NO_OP 策略下城市不符预淘汰
- **WHEN** 城市维度策略为 `NO_OP`、`expectCityList` 非空，且列表职位城市不在 `expectCityList`
- **THEN** 系统将该职位加入 `blockJobNotSuit` 直接跳过

#### Scenario: 未配置城市时不按城市预淘汰
- **WHEN** `expectCityList` 为空，而薪资或经验维度启用且其策略为 `NO_OP`
- **THEN** 系统 MUST NOT 因城市不符而拉黑任何职位，列表中的职位 SHALL 照常进入后续判定

### Requirement: 职位详情级六维判定

系统 SHALL 对进入详情的候选职位按六个维度（公司名黑名单、BOSS 活跃度、工作地、工作经验、职位名/类型/描述、薪资）判定，并将每个命中的维度以「原因 → 策略」登记进 `notSuitReasonIdToStrategyMap`。职位名/类型/描述 MUST 用三条正则按 `matchLogic`（SOME 取或、EVERY 取与）合并，三条正则全空时 MUST 恒判为匹配（不误判为不合适）。薪资 MUST 按 `expectSalaryCalculateWay` 以月薪或年包口径用区间相交判定，期望上下界皆空时 MUST 恒相交。活跃度缺失（`activeTimeDesc` 为空）MUST 被视为「半年前活跃」参与不活跃判定。

薪资相交的边界语义 SHALL 明确为：

- **闭区间**：两区间仅在端点相等时也算相交；
- **单侧留空即该侧不设限**，MUST NOT 因另一侧已填就把留空那侧当作 0 或当作已填值；
- **未配置的表达**：空值、非数字、负数与 `0` 一律视为「该侧未配置」。把 `0` 当作真实上界会拦下全部职位，而用户填 0 的本意是「没有设置」；
- 期望上下界填反（下界大于上界）时 SHALL 按区间处理，MUST NOT 因填写顺序导致恒不相交；
- 职位薪资文案解析不出区间时 MUST NOT 据此判为不合适——信息不足不等于不匹配。

#### Scenario: 三条正则全空不误判
- **WHEN** 职位名/类型/描述三条期望正则全为空且 matchLogic 为 EVERY
- **THEN** 系统对该维度恒判为匹配，不把职位标记为职位描述不合适

#### Scenario: 薪资区间相交判定
- **WHEN** 职位薪资区间与期望薪资区间存在交集
- **THEN** 系统判定薪资维度匹配，不登记薪资不合适原因
- **AND** 期望上下界均未配置时视为 `[-Infinity, Infinity]`，与任意职位区间相交

#### Scenario: 仅端点相碰也算相交
- **WHEN** 职位薪资为 10-20K，期望下界与上界均为 20K
- **THEN** 系统判定薪资维度匹配

#### Scenario: 单侧留空按不设限处理
- **WHEN** 职位薪资为 10-20K，期望下界为 7K 而上界留空
- **THEN** 系统判定匹配
- **WHEN** 期望上界为 20K 而下界留空
- **THEN** 系统同样判定匹配

#### Scenario: 整段落在职位区间之外则不匹配
- **WHEN** 职位薪资为 10-20K，期望上界为 7K 且下界留空
- **THEN** 系统判定薪资维度不匹配，登记薪资不合适原因

#### Scenario: 活跃度缺失按不活跃处理
- **WHEN** 职位的 `activeTimeDesc` 为空字符串且活跃度维度启用
- **THEN** 系统将其视为「半年前活跃」，其索引落入阈值内即登记为 BOSS 不活跃

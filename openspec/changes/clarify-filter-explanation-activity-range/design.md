## Context

活跃度筛选的真实语义在 `boss-activeness.mjs`：

- `activeDescList`：`1=半年前活跃`、`2=近半年活跃`、`3=5月内活跃`、`4=4月内活跃`、`5=3月内活跃`、`6=2月内活跃`、`7=本月活跃`、`8=2周内活跃`、`9=本周活跃`、`10=3日内活跃`，另有 `11=昨日活跃`、`12=今日活跃`、`13=刚刚活跃`。
- `isBossNotActive` 返回 `index <= markAsNotActiveSelectedTimeRange`；`<= 0` 时关闭该项筛选。
- 配置页滑块只提供 `0`（不筛选）到 `10`（3日内活跃），`ACTIVE_TIME_RANGE_LABELS` 与滑块一一对应。
- 解析不出活跃度的职位按最不活跃（半年前活跃）处理。

解读功能把 `markAsNotActiveSelectedTimeRange` 的数值发给模型，档位名称由提示词里的映射表提供。本次只改提示词语义，不改载荷、不新增派生字段、不改 UI。

## Goals / Non-Goals

- Goals：让模型的解读方向与 `isBossNotActive` 完全一致；明确「选中的每一档（含末端）都不匹配」；让示例用项目表达（档位名），不用内部编号。
- Non-Goals：不改活跃度判定逻辑、滑块 UI、配置读写；不扩大解读载荷白名单。

## Decisions

### D1 · 保持载荷不变，档位映射写在提示词里

仍然只发送 `markAsNotActiveSelectedTimeRange` 数值。档位名称来自 `ACTIVE_TIME_RANGE_LABELS`，滑块之外的档位从 `activeDescList` 尾部派生（`slice(ACTIVE_TIME_RANGE_LABELS.length)`），避免两处硬编码漂移，也不扩大白名单。

### D2 · 用「选中区间（含末端）」替代「低于门槛」

不使用「低/高于门槛」这类方向容易混淆的词。直接写：从「半年前活跃」到所选档位（含所选档位本身）都不匹配；比所选档位更新的档位才匹配。方向与 `index <= selected` 严格一致，并给出一个具体例子（选 6=2月内活跃）。

### D3 · 明说滑块之外的更高档位

滑块最大档是「3日内活跃」，但 BOSS 页面还会给出「昨日活跃」「今日活跃」「刚刚活跃」。提示词说明这些总是匹配，防止模型举出「刚刚活跃也不匹配」这类反例。

### D4 · 输出要求约束活跃度段落

要求模型在【逐字段解读】中先写所选档位名称与蓝色高亮区间，再列出区间内不匹配的档位、以及至少哪一档才匹配；禁止写「低于第 N 档」这类内部编号。这样即使模型没完全遵循，用户也能一眼对照滑块。

## Risks / Trade-offs

- 模型仍可能不完全遵循提示词；通过具体例子与输出要求降低概率，示例本身仍是说明性内容。
- 档位映射依赖 `ACTIVE_TIME_RANGE_LABELS` 与 `activeDescList` 的一致性；若 UI 档位调整，需同步 `filter-rule-generator.mjs` 并跑 `filter-explainer.test.mjs`。

## Migration Plan

无数据迁移。回滚只需回退提示词与测试。

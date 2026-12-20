## Why

活跃度滑块表达的是「认为职位不活跃的时间范围」：从「半年前活跃」到滑块所选位置（含末端）全部判为不活跃。实际判定见 `boss-activeness.mjs` 的 `isBossNotActive`：`activeDescList` 下标 `<= markAsNotActiveSelectedTimeRange` 即不活跃，因此选中的每一档（含所选末端）都不匹配。

现有解读提示词写成「活跃度低于门槛（含门槛档）的职位不匹配」，容易被模型理解成「低于某一档」而不是「选中区间含末端都不匹配」，解读方向可能与程序实际判定相反或含糊。此外 `0=不筛选` 在提示词里重复出现了一次。

## What Changes

- 活跃度字段说明改为「滑块蓝色高亮区间（含所选末端）内所有档位都判为不活跃、不匹配；比所选档位更新的档位才匹配」，并给出具体例子：选 6（2月内活跃）时，半年前活跃、近半年活跃、5月内活跃、4月内活跃、3月内活跃、2月内活跃都不匹配，至少「本月活跃」才匹配。
- 补充滑块之外的档位：BOSS 原文案还有「昨日活跃」「今日活跃」「刚刚活跃」，都比滑块最大档「3日内活跃」更新，因此总是匹配。
- 匹配过程第 7 步同步改为「选中区间（含末端）不匹配」的表述，方向与 `isBossNotActive` 的 `index <= 所选档位` 保持一致。
- 输出要求增加：解读活跃度时先写明所选档位名称与高亮区间，再列出区间内不匹配的档位、以及至少哪一档才匹配；不要用「低于第 N 档」这类内部编号。
- 修复提示词中重复的「0=不筛选，0=不筛选」。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 明确活跃度筛选在解读中的语义——滑块选中区间（含末端）均判为不匹配。

## Impact

- `packages/geek-auto-start-chat-with-boss/filter-explainer.mjs`：活跃度字段说明、匹配过程、输出要求。
- `packages/geek-auto-start-chat-with-boss/filter-explainer.test.mjs`：断言活跃度语义与档位覆盖。
- 载荷字段不变，UI 交互与落盘行为不变。

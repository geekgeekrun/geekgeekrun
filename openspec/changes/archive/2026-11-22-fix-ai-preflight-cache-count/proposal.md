## Why

AI 评估确认框里的「缓存命中数量」只查列表阶段缓存：列表命中且决策为 `match` 的职位被直接
算成「详情要新调一次」，不再用详情缓存 key 查询。结果是列表里明明标着「AI 评估结果来自缓存」
的职位，确认框却显示「缓存命中 0 个；预计新增：列表 8 批、详情 3 次」，用户无法据此判断真实
消耗。该缺陷已记录为 `KNOWN-ISSUES.md` 的 KI-43。

## What Changes

- 预检对列表阶段命中且决策为 `match` 的职位，继续用**详情阶段缓存 key** 查询：
  - 详情也命中 → 计入缓存命中，MUST NOT 计入新增详情调用；
  - 详情未命中 → 才计入新增详情调用。
- 列表阶段命中且决策为非 `match`（mismatch / unknown）→ 计入缓存命中（没有详情阶段）。
- 列表阶段未命中 → 计入列表批次；其详情调用在列表判定前无法确定，MUST NOT 猜测。
- 「缓存命中数量」按职位数计：同一职位的列表与详情都命中只算一次。
- 缓存查询失败按未命中处理，预检失败只影响提示数字，不阻止评估。
- 确认框按「使用缓存结果」开关区分文案：未勾选时 MUST NOT 展示「缓存命中 0 个」，详情调用
  改为「待列表判定后确定」；勾选时展示真实命中数。
- 更新 KI-43 为 FIXED，补覆盖上述组合的单测。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `filter-authoring`: 新增「AI 评估预检的缓存命中计数」要求——确认框的缓存命中与预计详情调用
  MUST 同时考虑列表与详情两个阶段，MUST NOT 把详情已缓存的职位算成新增调用。

## Impact

- `packages/mock-boss-site/server/ai-filter-verification.mjs`（`preflight()`）
- `packages/mock-boss-site/server/ai-filter-verification.test.mjs`（新增用例）
- `openspec/KNOWN-ISSUES.md`（KI-43 状态与验证记录）
- 不改实际缓存读写、评估执行、卡片 / 详情展示或模型调用逻辑；只影响确认框里的数字。

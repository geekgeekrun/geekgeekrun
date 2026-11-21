## Why

> **回溯立项**：实现已先行落地，此处补齐规范工件。缺陷记录见 `openspec/KNOWN-ISSUES.md` KI-35。

AI 职位筛选（`jobFilterMatchType === 'ai'`）把「用户要求月薪 40K以上、职位标注 20-40K」判成薪资不符合，
而确定性筛选（`salary-filter.mjs`）按**区间相交、端点闭合**判定，20-40K 与 `[40, +∞)` 在 40K 相交，
属于符合。同一份配置在 AI 模式下比正则模式更严，配置页写下的规则与页面上的判定结果对不上。

根因是列表 / 详情两阶段的 system 只把用户 Prompt 原样转给模型，没有写薪资区间语义，模型按字面把
「上限 40K」读成「没到 40K」。附带问题是验证缓存 key 只含用户 Prompt：只修正 system 口径时，
旧判定会一直被命中（页面上显示「AI 评估结果来自缓存」的旧结论）。

## What Changes

- 列表与详情两阶段 system 共用同一段薪资口径（`SALARY_MATCH_RULE_TEXT`）：
  - 区间相交、边界含端点；「N以上」= `[N, +∞)`，「N以下」= `[0, N]`，「A-B」= `[A, B]`；
  - 明确示例：要求「月薪 40K以上」、职位「20-40K」→ 薪资符合；
  - 只有职位上限低于期望下限、或职位下限高于期望上限时才判不符合；
  - 年包按「月薪 × 发薪月数 ÷ 10」折算成万元/年；不同计薪方式之间不直接比数字；
  - 薪资文案解析不出区间时不据此判不符合。
- 验证缓存 key 加入 `LLM_FILTER_PROMPT_VERSION`，system 口径变化后旧缓存自然失效。
- 补单测：断言两个阶段的 system 都带该口径，且示例覆盖 20-40K / 端点 / 年包。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `auto-chat-core`: 新增「AI 筛选的薪资判定口径」要求——AI 模式下的薪资判断 MUST 与确定性筛选的
  区间相交语义一致，不得因「职位上限未超过期望下限」之类的字面理解把端点相等的职位判为不符合。
- `data-persistence`: 新增「AI 验证缓存的判定口径版本」要求——缓存 key MUST 包含筛选提示词的判定
  口径版本，口径变化后按旧口径写入的记录 MUST NOT 再被命中；容量、过期与 LRU 规则不变。

## Impact

- `packages/geek-auto-start-chat-with-boss/llm-job-filter.mjs`
  （`SALARY_MATCH_RULE_TEXT`、`LLM_FILTER_PROMPT_VERSION`、两阶段 system 正文）
- `packages/geek-auto-start-chat-with-boss/ai-filter-verification-cache.mjs`（缓存 key 的组成）
- `packages/geek-auto-start-chat-with-boss/llm-job-filter.test.mjs`（新增断言）
- `openspec/KNOWN-ISSUES.md`（KI-35 记录）
- 影响 AI 模式下的判定结果与缓存命中；不改用户 Prompt、不改确定性筛选、不改正则模式行为。

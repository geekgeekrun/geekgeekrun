## Why

真实求职运行（2026-11-22，AI 模式）出现两类误判：

1. **误杀**：用户要求「2-10 年」，职位标注「1-3 年」，两者在 2-3 年区间相交，却被标为不合适。
   列表 / 详情两阶段的 system 只写了薪资的区间相交口径，没有写工作经验的口径，模型按字面把
   「1-3 年」读成「低于 2-10 年」，于是比确定性筛选更严。
2. **误投**：职位名称与 BOSS 职位类型都写作「前端开发工程师」，但职位描述的实际工作内容
   是游戏客户端（与 Web 前端无关），仍被开聊。详情阶段没有规定「职位描述与职位类型/名称冲突时
   以谁为准」，模型看到类型/名称匹配就放行，没有发现招聘者疑似选错了职位类型。

两者都发生在判定口径层面，不是模型能力问题：把口径写进两阶段共用 system 即可约束，且与
KI-35（薪资区间语义）是同一类缺陷。

## What Changes

- 新增 `EXPERIENCE_MATCH_RULE_TEXT`，列表 / 详情两阶段 system 共用：
  - 「A-B 年」= `[A, B]`、「N 年以上」= `[N, +∞)`、「N 年以内」= `[0, N]`；
  - 区间相交（含端点相等）即判符合，只有完全不相交才判不符合；
  - 明确示例：要求「2-10 年」、职位「1-3 年」→ 符合；
  - 「经验不限」「在校/应届」等非年数文案视为不设限制；解析不出年数区间时不据此淘汰。
- 新增 `JOB_DIRECTION_RULE_TEXT`（详情阶段）：
  - 职位类型（BOSS 分类）与职位名称只是线索，招聘者可能选错或笼统填写；
  - 以职位描述的实际职责、工作内容与所需技能为准（不限行业：研发看具体技术方向，销售看业务
    方向与客户，行政看职能范围，产品看产品领域）；类型/名称匹配但描述明显指向另一职业方向时
    判为 `mismatch`（`reasonType=jobDetail`）；
  - 描述里偶然出现一次关键词不算方向匹配；描述信息不足、无法判断方向时不要据此淘汰。
- 详情 system 显式映射字段（`jobName` / `positionName` / `postDescription`），避免模型把
  「职位名称」和「职位类型」混用。
- `LLM_FILTER_PROMPT_VERSION` 2 → 3，旧口径的 AI 验证缓存自然失效。
- 补单测：断言两阶段 system 都带经验口径、详情 system 带方向口径，并覆盖 2-10 年 vs 1-3 年
  与「类型匹配、描述无关」两个场景的文案要素。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `auto-chat-core`: 新增「AI 筛选的工作经验与职位方向判定口径」要求——经验 MUST 按区间相交
  判定（与薪资口径同构），详情阶段 MUST 以职位描述的实际职责/工作内容/所需技能作为方向判定的
  主要依据（不限行业：研发看具体技术方向，销售看业务方向与客户，行政看职能范围，产品看产品
  领域），不得只凭职位类型/名称匹配就判为符合。

## Impact

- `packages/geek-auto-start-chat-with-boss/llm-job-filter.mjs`
  （`EXPERIENCE_MATCH_RULE_TEXT`、`JOB_DIRECTION_RULE_TEXT`、`LLM_FILTER_PROMPT_VERSION`、
  两阶段 system 正文）
- `packages/geek-auto-start-chat-with-boss/llm-job-filter.test.mjs`（新增断言）
- `openspec/KNOWN-ISSUES.md`（记录 KI-45、KI-46）
- `packages/mock-boss-site` 的 AI 验证复用同一套 prompt 构造器，自动跟随
- 影响 AI 模式下的判定结果与验证缓存命中；不改用户 Prompt、不改确定性筛选、不改正则模式行为

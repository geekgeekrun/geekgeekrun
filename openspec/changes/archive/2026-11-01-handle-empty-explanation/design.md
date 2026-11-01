## Context

`onExplainFilters` 目前：

```ts
const completion = await completes(llmConfig, buildFilterExplanationMessages(config), {
  maxTokens: 2400,
  temperature: 0.3
})
const explanation = completion?.choices?.[0]?.message?.content?.trim()
if (!explanation) throw new Error('EMPTY_EXPLANATION')
```

推理模型的思考 token 与最终回答共用输出预算（OpenAI `max_completion_tokens`），DeepSeek 等也可能在长提示下返回空 `content`。当前没有重试，错误码也不说明原因。

## Goals / Non-Goals

- Goals：空最终回答时自动补救一次；错误信息能指导用户；不误把思考内容当答案。
- Non-Goals：不自动切换模型；不把 `reasoning_content` 作为解读展示；不改变 JSON 白名单与只读语义。

## Decisions

### D1 · 两档预算重试

第一次 `maxTokens: 6000`，若 `content` 为空等 400ms 后用 `maxTokens: 8000` 再请求一次。两个值都高于原 2400，给推理过程和长解读留出空间；不无限重试，避免持续消耗额度。

### D2 · 错误分类，不把思考当答案

重试后仍为空时：

- `finish_reason === 'length'` → `EMPTY_EXPLANATION_LENGTH`；
- `extractReasoningContent(completion)` 非空 → `EMPTY_EXPLANATION_REASONING_ONLY`；
- 否则 → `EMPTY_EXPLANATION`。

渲染层把这三个码映射为中文提示：输出被截断 / 只返回了思考内容 / 返回空内容，均提示“重试或换用非推理模型”。思考内容仅供「查看深度思考」展示，不写入解读正文。

### D3 · 保留既有失败/只读语义

网络错误、未配置模型、解析失败仍走原路径；本变更只处理“请求成功但最终回答为空”。表单、`boss.json`、历史与收藏仍不写。

## Risks / Trade-offs

- 8000 输出上限在极端情况下会增加可用额度，但只有第一次为空才触发，且不会强制消耗。
- 若服务商确实只回 `reasoning_content`，重试也无法解决；错误提示会引导换用非推理模型。

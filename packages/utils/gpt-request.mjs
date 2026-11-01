import OpenAI from "openai";

/** OpenAI 推理模型：o1/o3/o4、GPT-5（也匹配 openai/o3-mini 这类代理写法）。 */
const OPENAI_REASONING_MODEL_RE =
  /(?:^|[/:_-])(?:o[1-9](?:$|[-:._])|gpt-5(?:$|[-._]))/i;
/** 其他服务商的推理模型：它们用 max_tokens 限制最终回答，思考过程另算。 */
const OTHER_REASONING_MODEL_RE = /(?:deepseek-r1|deepseek-reasoner|\bqwq\b)/i;

/** 思考 token 也计入 OpenAI 的 max_completion_tokens，100 往往只够“想”。 */
const OPENAI_REASONING_MIN_COMPLETION_TOKENS = 4096;
/** DeepSeek/QwQ 的 max_tokens 只约束最终回答；100 容易在 JSON 闭合前截断。 */
const OTHER_REASONING_MIN_TOKENS = 512;

function isOpenAiReasoningModel(model) {
  return OPENAI_REASONING_MODEL_RE.test(String(model ?? ""));
}

function isOtherReasoningModel(model) {
  return OTHER_REASONING_MODEL_RE.test(String(model ?? ""));
}

/**
 * 唯一的 LLM 出口。
 *
 * 普通模型保持原有采样参数；推理模型自动换用服务商接受的参数——
 * OpenAI o 系列拒绝 temperature/frequency_penalty，要求 max_completion_tokens；
 * DeepSeek-R1/QwQ 仍用 max_tokens。`reasoningEffort` 来自 llm.json，
 * 配置后按 OpenAI 推理模型处理并发送 reasoning_effort。
 */
export async function completes(
  {
    baseURL,
    apiKey,
    model,
    // llm.json 的历史字段名；早于本适配层，不能要求所有调用方自己改名。
    providerCompleteApiUrl,
    providerApiSecret,
    reasoningEffort: configReasoningEffort,
    _extra
  },
  messages,
  /**
   * 可选采样参数。默认值保持原行为（100 tokens）——现有调用方（已读不回、LLM 测试）
   * 依赖这个上限；职位筛选需要更长的结构化输出，由调用方显式传入。
   */
  { maxTokens = 100, temperature = 0.1, reasoningEffort } = {}
) {
  const openai = new OpenAI({
    baseURL: baseURL ?? providerCompleteApiUrl,
    apiKey: apiKey ?? providerApiSecret,
  });

  const effort = String(reasoningEffort ?? configReasoningEffort ?? "").trim();
  const openAiReasoning = isOpenAiReasoningModel(model);
  const reasoning = Boolean(effort) || openAiReasoning || isOtherReasoningModel(model);

  const params = { messages, model };
  if (reasoning) {
    // 显式配置思考强度时按 OpenAI 推理模型处理，便于自定义/代理服务商复用
    const useCompletionTokens = openAiReasoning || Boolean(effort);
    if (useCompletionTokens) {
      params.max_completion_tokens = Math.max(
        maxTokens,
        OPENAI_REASONING_MIN_COMPLETION_TOKENS
      );
    } else {
      params.max_tokens = Math.max(maxTokens, OTHER_REASONING_MIN_TOKENS);
    }
    if (effort) params.reasoning_effort = effort;
  } else {
    params.frequency_penalty = 0;
    params.max_tokens = maxTokens;
    params.temperature = temperature;
  }
  if (_extra && typeof _extra === "object" && !Array.isArray(_extra)) {
    Object.assign(params, _extra);
  }

  const completion = await openai.chat.completions.create(params);

  console.log(completion.choices[0].message.content);
  return completion;
}

/**
 * 取出服务商返回的推理过程。DeepSeek/Qwen 用 reasoning_content，
 * OpenRouter 常见 reasoning，部分网关用 reasoning_details。
 * 只作为展示内容，不参与业务判定。
 */
export function extractReasoningContent(completion) {
  const message = completion?.choices?.[0]?.message;
  if (!message || typeof message !== "object") return "";

  for (const candidate of [message.reasoning_content, message.reasoning]) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  if (Array.isArray(message.reasoning_details)) {
    const text = message.reasoning_details
      .map((item) => (typeof item?.text === "string" ? item.text : ""))
      .filter(Boolean)
      .join("\n")
      .trim();
    if (text) return text;
  }
  return "";
}

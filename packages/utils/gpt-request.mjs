import OpenAI from "openai";
import { getDefaultAnalyticsClient, recordLlmRequestStat } from "./analytics/default-client.mjs";
import { classifyError } from "./analytics/error-classify.mjs";

function trackLlmRequest({ purpose, ok, startedAt, stream, completion, error }) {
  try {
    const client = getDefaultAnalyticsClient();
    if (!client?.enabled) return;
    recordLlmRequestStat({ cacheHit: false });
    const params = {
      purpose: typeof purpose === "string" && purpose ? purpose : "other",
      ok: Boolean(ok),
      duration_ms: Math.max(0, Date.now() - startedAt),
      stream: Boolean(stream),
      cache_hit: false
    };
    const usage = completion?.usage;
    if (usage && typeof usage === "object") {
      if (Number.isFinite(Number(usage.prompt_tokens))) params.prompt_tokens = Number(usage.prompt_tokens);
      if (Number.isFinite(Number(usage.completion_tokens))) params.completion_tokens = Number(usage.completion_tokens);
      if (Number.isFinite(Number(usage.total_tokens))) params.total_tokens = Number(usage.total_tokens);
    }
    if (!ok) params.error_code = classifyError(error);
    client.track("llm_request_finished", params);
  } catch {
    // 埋点失败不影响模型请求
  }
}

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

function createClient({
  baseURL,
  apiKey,
  // llm.json 的历史字段名；早于本适配层，不能要求所有调用方自己改名。
  providerCompleteApiUrl,
  providerApiSecret,
}) {
  return new OpenAI({
    baseURL: baseURL ?? providerCompleteApiUrl,
    apiKey: apiKey ?? providerApiSecret,
  });
}

/**
 * 普通模型保持原有采样参数；推理模型自动换用服务商接受的参数——
 * OpenAI o 系列拒绝 temperature/frequency_penalty，要求 max_completion_tokens；
 * DeepSeek-R1/QwQ 仍用 max_tokens。`reasoningEffort` 来自 llm.json，
 * 配置后按 OpenAI 推理模型处理并发送 reasoning_effort。
 */
function buildChatParams(
  { model, reasoningEffort: configReasoningEffort, _extra },
  messages,
  { maxTokens = 100, temperature = 0.1, reasoningEffort } = {}
) {
  const effort = String(reasoningEffort ?? configReasoningEffort ?? "").trim();
  const openAiReasoning = isOpenAiReasoningModel(model);
  const reasoning =
    Boolean(effort) || openAiReasoning || isOtherReasoningModel(model);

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
  return params;
}

/**
 * 唯一的 LLM 出口。
 */
export async function completes(config, messages, options = {}) {
  const startedAt = Date.now();
  const purpose = options.purpose;
  try {
    const openai = createClient(config);
    const params = buildChatParams(config, messages, options);
    // OpenAI SDK 的请求级取消：只有确实传了 signal 才加第二个参数，
    // 保持其它调用方的调用形态不变。
    const completion = options.signal
      ? await openai.chat.completions.create(params, { signal: options.signal })
      : await openai.chat.completions.create(params);

    console.log(completion.choices[0].message.content);
    trackLlmRequest({ purpose, ok: true, startedAt, stream: false, completion });
    return completion;
  } catch (err) {
    trackLlmRequest({ purpose, ok: false, startedAt, stream: false, error: err });
    throw err;
  }
}

/**
 * 流式版本：逐块回调 reasoning/content，最终返回拼接结果与 finish_reason。
 * 参数适配与 `completes` 共用 buildChatParams，避免两套预算逻辑漂移。
 */
export async function completesStream(
  config,
  messages,
  options = {},
  onDelta = () => {}
) {
  const startedAt = Date.now();
  const purpose = options.purpose;
  try {
    const openai = createClient(config);
    const stream = await openai.chat.completions.create({
      ...buildChatParams(config, messages, options),
      stream: true,
    });

    let content = "";
    let reasoning = "";
    let finishReason = null;
    for await (const chunk of stream) {
      const choice = chunk?.choices?.[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;
      const delta = choice.delta;
      if (!delta) continue;

      const reasoningDelta =
        typeof delta.reasoning_content === "string"
          ? delta.reasoning_content
          : typeof delta.reasoning === "string"
            ? delta.reasoning
            : "";
      if (reasoningDelta) {
        reasoning += reasoningDelta;
        onDelta({ type: "reasoning", delta: reasoningDelta });
      }
      if (typeof delta.content === "string" && delta.content) {
        content += delta.content;
        onDelta({ type: "content", delta: delta.content });
      }
    }
    trackLlmRequest({ purpose, ok: true, startedAt, stream: true });
    return { content, reasoning, finishReason };
  } catch (err) {
    trackLlmRequest({ purpose, ok: false, startedAt, stream: true, error: err });
    throw err;
  }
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

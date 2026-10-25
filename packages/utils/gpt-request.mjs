import OpenAI from "openai";

export async function completes(
  {
    baseURL,
    apiKey,
    model
  },
  messages,
  /**
   * 可选采样参数。默认值保持原行为（100 tokens）——现有调用方（已读不回、LLM 测试）
   * 依赖这个上限；职位筛选需要更长的结构化输出，由调用方显式传入。
   */
  { maxTokens = 100, temperature = 0.1 } = {}
) {
  const openai = new OpenAI({
    baseURL,
    apiKey,
  });

  const completion = await openai.chat.completions.create({
    messages,
    model,
    frequency_penalty: 0,
    max_tokens: maxTokens,
    temperature
  });

  console.log(completion.choices[0].message.content);
  return completion;
}
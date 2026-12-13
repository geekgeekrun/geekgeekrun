/**
 * 大模型服务商预设。
 *
 * 主配置页（`page/LlmConfig`）与 OOBE 的大模型步骤共用同一份，避免两处 URL / 模型名 /
 * token 预算漂移。`friendlyName` / `_extra` 不在预设里，应用预设时由调用方保留原值。
 */
export type LlmPresetConfig = {
  model: string
  providerApiSecret: string
  providerCompleteApiUrl: string
  reasoningEffort?: string
  explanationMaxTokens?: number
  serveWeight: number
  enabled: true
}

export type LlmPreset = {
  name: string
  config: LlmPresetConfig
}

export const LLM_PRESET_LIST: LlmPreset[] = [
  {
    name: '由 DeepSeek 提供的 DeepSeek-R1 模型（深度思考）',
    config: {
      model: 'deepseek-reasoner',
      providerApiSecret: '',
      providerCompleteApiUrl: 'https://api.deepseek.com/v1',
      reasoningEffort: '',
      // 推理模型的思考也计入 max_tokens，8192 会让列表判定输出中途截断；
      // 直接给足上限（与「解读最大输出 token」的最大值一致）。
      explanationMaxTokens: 32768,
      serveWeight: 100,
      enabled: true
    }
  },
  {
    name: '由 DeepSeek 提供的 DeepSeek-V3 模型',
    config: {
      model: 'deepseek-chat',
      providerApiSecret: '',
      providerCompleteApiUrl: 'https://api.deepseek.com/v1',
      explanationMaxTokens: 8192,
      serveWeight: 100,
      enabled: true
    }
  },
  {
    name: '由 火山引擎 提供的 DeepSeek-V3 模型',
    config: {
      model: 'deepseek-v3-250324',
      providerApiSecret: '',
      providerCompleteApiUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      explanationMaxTokens: 4096,
      serveWeight: 100,
      enabled: true
    }
  },
  {
    name: '由 阿里云百炼 提供的 DeepSeek-V3 模型',
    config: {
      model: 'deepseek-v3',
      providerApiSecret: '',
      providerCompleteApiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      explanationMaxTokens: 4096,
      serveWeight: 100,
      enabled: true
    }
  },
  {
    name: '由 free.v36.cm 提供的 GPT-4o mini 模型',
    config: {
      model: 'gpt-4o-mini',
      providerApiSecret: 'sk-P3kvkV6UZ9WMy6AH792480Fc5e1c4dAb8aE17b20FcAc4eC3',
      providerCompleteApiUrl: 'https://free.v36.cm/v1',
      explanationMaxTokens: 4096,
      serveWeight: 20,
      enabled: true
    }
  },
  {
    name: '通过 Ollama 部署的 Qwen2.5（7B）模型',
    config: {
      model: 'qwen2.5:7b',
      providerApiSecret: 'ollama',
      providerCompleteApiUrl: 'http://127.0.0.1:11434/v1',
      explanationMaxTokens: 4096,
      serveWeight: 10,
      enabled: true
    }
  }
]

export const LLM_PROVIDER_LIST: Array<{ name: string; url: string }> = [
  {
    name: 'DeepSeek',
    url: 'https://platform.deepseek.com/'
  },
  {
    name: '火山引擎 - 火山方舟',
    url: 'https://console.volcengine.com/ark'
  },
  {
    name: '阿里云百炼',
    url: 'https://bailian.console.aliyun.com/?tab=model#/api-key'
  },
  {
    name: 'OpenAI (国内可能不可用)',
    url: 'https://platform.openai.com/api-keys'
  },
  {
    name: 'FREE-CHATGPT-API (免费)',
    url: 'https://github.com/popjane/free_chatgpt_api'
  }
]

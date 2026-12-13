import { completes, extractReasoningContent } from '@geekgeekrun/utils/gpt-request.mjs'

/**
 * 大模型连接测试。
 *
 * OOBE 的「测试连接」与主配置窗口每个条目后的测试按钮共用这一份逻辑，
 * 避免两边对 URL / model / 超时 / 推理模型的判断慢慢分叉。
 */
const TEST_TIMEOUT_MS = 30_000

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function createTestMessages() {
  return [
    {
      role: 'system',
      content: '你是一个连接测试助手，只按用户要求回复，不要解释。'
    },
    {
      role: 'user',
      content: '请只回复四个字：连接成功'
    }
  ]
}

export async function testLlmConnection(input: unknown): Promise<{ ok: boolean; message: string }> {
  const source = toRecord(input)
  const providerCompleteApiUrl = toText(source.providerCompleteApiUrl)
  const model = toText(source.model)

  if (!/^https?:\/\//i.test(providerCompleteApiUrl)) {
    return { ok: false, message: '请填写以 http:// 或 https:// 开头的 Base URL' }
  }
  if (!model) {
    return { ok: false, message: '请填写要使用的模型（model 参数）' }
  }

  const config = { ...source, providerCompleteApiUrl, model }
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('测试超时（30 秒），请检查网络或服务商地址')),
      TEST_TIMEOUT_MS
    )
  })

  try {
    const completion = await Promise.race([
      completes(config, createTestMessages(), { maxTokens: 256, temperature: 0 }),
      timeout
    ])
    const content = toText(completion?.choices?.[0]?.message?.content)
    if (!content) {
      const reasoning = extractReasoningContent(completion)
      return {
        ok: false,
        message: reasoning
          ? '模型只返回了思考过程，没有最终回答；可尝试调大「解读最大输出 token」'
          : '模型返回为空，请检查模型名与服务商地址'
      }
    }
    return { ok: true, message: `连接成功：${content}` }
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err)
    }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

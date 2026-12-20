import { BadRequestException, Body, Controller, HttpException, HttpStatus, Inject, Post } from '@nestjs/common'
import {
  buildRuleGenerationMessages,
  parseAndNormalizeRuleGeneration
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-rule-generator.mjs'
import { pickUsableLlmConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs'
import { completes } from '@geekgeekrun/utils/gpt-request.mjs'
import { ConfigService } from '../config/config.service.js'
import {
  buildConfiguredBossConfig,
  type ConfigureFiltersResult,
  type FilterMatchType
} from './filter-configure.js'

interface ConfigureFiltersBody {
  prompt?: unknown
  matchType?: unknown
}

/**
 * `POST /api/filters/configure` —— 把用户的一句话写成筛选条件。
 *
 * 两条路径与配置页同源：
 * - `regex`：调用 `filter-rule-generator.mjs` 的生成器（与界面
 *   「使用大模型生成筛选条件」完全同一套提示词、字段规范化与 BOSS 枚举约束）；
 * - `ai`：用户的话就是 `jobFilterLlmPrompt`。
 *
 * 没有可用的大模型配置时返回 409 + `code: LLM_CONFIG_MISSING`，由调用方引导用户
 * 打开大模型配置窗口（`geekgeekrun.exe --mode=llmConfig`）后再重试。
 *
 * 写操作与 `PUT /api/config/boss.json` 共用 `ConfigService`（原子写）并广播
 * `config-updated`，界面与 worker 都能感知。
 */
@Controller('api/filters')
export class FilterConfigureController {
  private broadcast: (msg: unknown) => void = () => {}

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  setBroadcast(fn: (msg: unknown) => void): void {
    this.broadcast = fn
  }

  @Post('configure')
  async configure(@Body() body: ConfigureFiltersBody = {}): Promise<ConfigureFiltersResult> {
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
    if (!prompt) {
      throw new BadRequestException('prompt is required')
    }
    const matchType = body.matchType
    if (matchType !== 'regex' && matchType !== 'ai') {
      throw new BadRequestException("matchType must be 'regex' or 'ai'")
    }

    const llmConfig = pickUsableLlmConfig(this.config.get('llm.json').data)
    if (!llmConfig) {
      throw new HttpException(
        {
          code: 'LLM_CONFIG_MISSING',
          message: '没有可用的大模型配置，请先在 GeekGeekRun 里完成大模型配置'
        },
        HttpStatus.CONFLICT
      )
    }

    const result: ConfigureFiltersResult =
      matchType === 'ai'
        ? { matchType }
        : { matchType, ...(await generateRuleFields(llmConfig, prompt)) }

    const merged = buildConfiguredBossConfig({
      bossConfig: this.config.get('boss.json').data,
      matchType: matchType as FilterMatchType,
      prompt,
      fields: result.fields
    })
    const { mtime } = this.config.set('boss.json', merged)
    this.broadcast({ type: 'config-updated', name: 'boss.json', mtime })
    return result
  }
}

/**
 * 与界面 `filter-authoring` 的生成入口一致：最多 3 次尝试，失败如实上报。
 * 生成器的返回值是 `{ fields, errors }`，字段形状由 `normalizeRuleFieldsForBoss` 收尾。
 */
type LlmConfig = Parameters<typeof completes>[0]

async function generateRuleFields(
  llmConfig: LlmConfig,
  prompt: string
): Promise<{ fields: Record<string, unknown>; errors: string[] }> {
  let lastError: unknown = null
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    try {
      const completion = await completes(llmConfig, buildRuleGenerationMessages(prompt), {
        maxTokens: 2048,
        temperature: 0.1,
        purpose: 'rules_generate'
      })
      const content = completion?.choices?.[0]?.message?.content
      return parseAndNormalizeRuleGeneration(content, { prompt }) as {
        fields: Record<string, unknown>
        errors: string[]
      }
    } catch (err) {
      lastError = err
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
    }
  }
  throw new HttpException(
    `生成筛选条件失败（已重试 2 次）：${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
    HttpStatus.BAD_GATEWAY
  )
}

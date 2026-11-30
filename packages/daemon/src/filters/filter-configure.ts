/**
 * 把「用户的一句话」落到 boss.json 的两条路径：
 *
 * - `regex`：与配置页「使用大模型生成筛选条件」同源——同一个生成器、
 *   同一套字段规范化与 BOSS 枚举约束；
 * - `ai`：用户的话原样成为 `jobFilterLlmPrompt`，运行期由大模型逐条判定。
 *
 * 这里只做字段形状的收尾（表单字段 → boss.json 字段），生成与校验都在
 * `filter-rule-generator.mjs` 里，避免出现第二套口径。
 */

export type FilterMatchType = 'regex' | 'ai'

export interface ConfigureFiltersResult {
  matchType: FilterMatchType
  fields?: Record<string, unknown>
  errors?: string[]
}

export function asConfigRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/**
 * 生成器返回的是**配置页表单字段**：`expectCompanies` 是逗号/换行分隔的字符串。
 * boss.json 里它是字符串数组——直接写字符串会让运行时把公司名单当成一个公司。
 */
export function normalizeRuleFieldsForBoss(
  fields: Record<string, unknown>
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...fields }
  if ('expectCompanies' in next) {
    const raw = next.expectCompanies
    next.expectCompanies = Array.isArray(raw)
      ? raw
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter((item) => item !== '')
      : typeof raw === 'string'
        ? raw
            .split(/[,，\n]/)
            .map((item) => item.trim())
            .filter((item) => item !== '')
        : []
  }
  return next
}

/**
 * 合并进现有 boss.json。
 *
 * regex 模式写入生成器给出的完整字段集合（与配置页「应用」的行为一致：模型漏掉的
 * 字段用默认值覆盖，而不是保留旧值）；ai 模式只切换匹配方式并把用户的话写进 Prompt，
 * 不动正则字段（切回 regex 时它们还在）。
 */
export function buildConfiguredBossConfig(input: {
  bossConfig: unknown
  matchType: FilterMatchType
  prompt: string
  fields?: Record<string, unknown>
}): Record<string, unknown> {
  const boss = asConfigRecord(input.bossConfig)
  if (input.matchType === 'ai') {
    return {
      ...boss,
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: input.prompt
    }
  }
  return {
    ...boss,
    ...normalizeRuleFieldsForBoss(input.fields ?? {}),
    jobFilterMatchType: 'regex'
  }
}

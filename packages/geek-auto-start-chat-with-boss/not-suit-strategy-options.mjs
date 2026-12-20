/**
 * “职位不合适时怎么处理”的唯一选项来源。
 *
 * 配置页的 NotSuitStrategyCard、Prompt 向导和规则预览都从这里取，避免三处文案/取值漂移。
 * 数值与 `sqlite-plugin/src/enums.ts` 的 MarkAsNotSuitOp / StrategyScopeOptionWhenMarkJobNotMatch 一致。
 */

export const NOT_SUIT_STRATEGY_OPTIONS = Object.freeze([
  {
    value: 1,
    name: '在 BOSS 直聘上标记不合适（推荐，这确保 BOSS 直聘推荐新职位来置换不合适职位）',
    shortName: '在 BOSS 上标记不合适'
  },
  {
    value: 2,
    name: '在本地数据库中标记不合适，且 7 天内再遇到这个职位时直接跳过',
    shortName: '在本地标记不合适'
  },
  {
    value: 3,
    name: '仅在本次运行中记录不合适，且本次运行再遇到这个职位时直接跳过',
    shortName: '仅本次运行跳过，不标记'
  }
])

export const NOT_SUIT_SCOPE_OPTIONS = Object.freeze([
  { value: 1, name: '所有职位', shortName: '所有职位' },
  { value: 2, name: '仅和“期望投递公司”匹配的职位', shortName: '仅期望公司匹配的职位' }
])

export const NOT_SUIT_CONFIG_FIELD_KEYS = Object.freeze([
  'jobNotMatchStrategy',
  'jobNotActiveStrategy',
  'expectCityNotMatchStrategy',
  'strategyScopeOptionWhenMarkJobCityNotMatch',
  'expectSalaryNotMatchStrategy',
  'strategyScopeOptionWhenMarkSalaryNotMatch',
  'expectWorkExpNotMatchStrategy',
  'strategyScopeOptionWhenMarkJobWorkExpNotMatch',
  'blockCompanyNameRegMatchStrategy'
])

/** 与配置页表单默认值一致：职位/活跃默认走 BOSS 标记，其余默认只记录跳过。 */
export const NOT_SUIT_CONFIG_DEFAULTS = Object.freeze({
  jobNotMatchStrategy: 1,
  jobNotActiveStrategy: 1,
  expectCityNotMatchStrategy: 3,
  strategyScopeOptionWhenMarkJobCityNotMatch: 2,
  expectSalaryNotMatchStrategy: 3,
  strategyScopeOptionWhenMarkSalaryNotMatch: 2,
  expectWorkExpNotMatchStrategy: 3,
  strategyScopeOptionWhenMarkJobWorkExpNotMatch: 2,
  blockCompanyNameRegMatchStrategy: 3
})

const STRATEGY_VALUES = new Set([1, 2, 3])
const SCOPE_VALUES = new Set([1, 2])
const SCOPE_FIELD_KEYS = new Set(
  NOT_SUIT_CONFIG_FIELD_KEYS.filter((key) => key.startsWith('strategyScopeOption'))
)

export function isMarkStrategy(value) {
  return value === 1 || value === 2
}

/** 只接受合法枚举值；缺失或非法时回落到配置页默认值。 */
export function normalizeNotSuitConfig(source = {}) {
  const result = { ...NOT_SUIT_CONFIG_DEFAULTS }
  for (const key of NOT_SUIT_CONFIG_FIELD_KEYS) {
    const value = Number(source?.[key])
    const allowed = SCOPE_FIELD_KEYS.has(key) ? SCOPE_VALUES : STRATEGY_VALUES
    if (allowed.has(value)) result[key] = value
  }
  return result
}

/** 从表单当前值提取；与 normalize 相同，保留独立名字让调用方语义清晰。 */
export function pickNotSuitConfig(form = {}) {
  return normalizeNotSuitConfig(form)
}

export function getNotSuitStrategyOption(value) {
  return NOT_SUIT_STRATEGY_OPTIONS.find((it) => it.value === Number(value)) ?? null
}

export function getNotSuitScopeOption(value) {
  return NOT_SUIT_SCOPE_OPTIONS.find((it) => it.value === Number(value)) ?? null
}

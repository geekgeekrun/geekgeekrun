/**
 * 职位来源列表（你想投递BOSS直聘上哪些列表里的职位）的表单 ↔ 配置转换。
 *
 * 从主配置页抽取的纯函数：JobSourceDragOrderer 编辑的是表单形态（带 label、
 * 搜索关键词 children），boss.json 里存的是配置形态（无 label）。配置向导
 * 的搜索条件步骤复用同一套转换，避免两处各写一份类型与标签映射。
 */

export const JOB_SOURCE_TYPE_LABELS = {
  recommend: '推荐列表中的职位',
  expect: '根据设置的求职期望推荐的职位',
  search: '通过搜索找到的职位'
} as const

export type JobSourceType = keyof typeof JOB_SOURCE_TYPE_LABELS

export type JobSourceSearchKeyword = {
  type: 'search-kw'
  enabled: boolean
  keyword: string
}

export type JobSourceFormItem = {
  type: JobSourceType
  enabled: boolean
  label: string
  children?: JobSourceSearchKeyword[]
}

type JobSourceConfigItem = {
  type?: unknown
  enabled?: boolean
  label?: unknown
  children?: JobSourceSearchKeyword[]
  [key: string]: unknown
}

/**
 * boss.json 的 jobSourceList → 表单形态。
 *
 * 只保留已知类型的条目，再按「推荐 → 期望 → 搜索」补上缺失的类型；
 * 配置为空（首次初始化）时只有「期望」默认启用。
 */
export function formatJobSourceConfigToFormValue(
  config: JobSourceConfigItem[] = []
): JobSourceFormItem[] {
  const typeToNameKey: Record<JobSourceType, string> = JOB_SOURCE_TYPE_LABELS
  const isInitEmpty = !config?.length
  const filtered = config.filter((it) => Object.hasOwn(typeToNameKey, it.type as PropertyKey))

  const addedSet = new Set<string>()
  const tempArr: JobSourceConfigItem[] = []
  filtered.forEach((it) => {
    if (!Object.hasOwn(typeToNameKey, it.type)) {
      return
    }
    tempArr.push(it)
    addedSet.add(it.type as string)
  })
  Object.keys(typeToNameKey).forEach((k) => {
    if (addedSet.has(k)) {
      return
    }
    // handle init value
    tempArr.push({
      type: k,
      enabled: isInitEmpty && k === 'expect'
    })
    addedSet.add(k)
  })

  return tempArr.map((outerItem) => {
    return {
      ...outerItem,
      type: outerItem.type as JobSourceType,
      label: typeToNameKey[outerItem.type as JobSourceType]
    }
  })
}

/** 表单形态 → boss.json 的 jobSourceList：去掉 label，children（搜索关键词）原样保留。 */
export function formatJobSourceFormValueToConfig(
  formValue: JobSourceFormItem[]
): JobSourceConfigItem[] {
  return formValue.map((it) => {
    const next = { ...it } as JobSourceConfigItem
    delete next.label
    return next
  })
}

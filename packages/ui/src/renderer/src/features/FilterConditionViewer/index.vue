<template>
  <div class="filter-condition-viewer">
    <template v-if="parsed">
      <section v-for="section in sections" :key="section.title" class="section">
        <h4>{{ section.title }}</h4>
        <dl>
          <template v-for="item in section.items" :key="item.label">
            <dt>{{ item.label }}</dt>
            <dd>{{ item.value }}</dd>
          </template>
        </dl>
      </section>

      <details class="raw">
        <summary>原始 JSON</summary>
        <pre>{{ prettyJson }}</pre>
      </details>
    </template>
    <pre v-else class="raw-fallback">{{ content }}</pre>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ content: string }>()

const parsed = computed<Record<string, any> | null>(() => {
  try {
    const value = JSON.parse(props.content)
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
})

const prettyJson = computed(() => JSON.stringify(parsed.value, null, 2))

function strategyText(value: unknown): string {
  switch (value) {
    case 1:
      return '在 BOSS 标记不合适'
    case 2:
      return '仅记录到本地'
    case 3:
      return '不操作'
    default:
      return value === null || value === undefined ? '未设置' : `未知(${String(value)})`
  }
}

function scopeText(value: unknown): string {
  switch (value) {
    case 1:
      return '全部职位'
    case 2:
      return '仅公司匹配的职位'
    default:
      return value === null || value === undefined ? '未设置' : `未知(${String(value)})`
  }
}

function matchLogicText(value: unknown): string {
  switch (value) {
    case 1:
      return '全部满足（AND）'
    case 2:
      return '任一满足（OR）'
    default:
      return '未设置'
  }
}

function salaryWayText(value: unknown): string {
  switch (value) {
    case 1:
      return '月薪'
    case 2:
      return '年包'
    default:
      return '未设置'
  }
}

const SALARY_TYPE_LABELS: Record<number, string> = {
  1: '月薪 K',
  2: '元/月',
  3: '元/周',
  4: '元/天',
  5: '元/时'
}

function salaryTypesText(value: unknown): string {
  if (!Array.isArray(value) || !value.length) return '未设置'
  return value.map((it) => SALARY_TYPE_LABELS[Number(it)] ?? String(it)).join('、')
}

function salaryRangeText(range: any, unit: string): string {
  const low = range?.low
  const high = range?.high
  const hasLow = low !== null && low !== undefined && low !== ''
  const hasHigh = high !== null && high !== undefined && high !== ''
  if (!hasLow && !hasHigh) return '不限'
  if (hasLow && hasHigh) return `${low}-${high}${unit}`
  if (hasLow) return `${low}${unit}以上`
  return `${high}${unit}以下`
}

function combineTypeText(value: unknown): string {
  switch (value) {
    case 1:
      return '任意组合'
    case 2:
      return '静态组合'
    default:
      return '未设置'
  }
}

function listText(value: unknown): string {
  return Array.isArray(value) && value.length ? value.join('、') : '不限'
}

function regexText(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value : '不限'
}

/** 实际生效的匹配方式：只有「AI 模式 + Prompt 非空」才走 AI，其余都是字符串/正则 */
const isAiMode = computed(() => parsed.value?.llmFilter?.enabled === true)

const sections = computed(() => {
  const data = parsed.value!
  const sources = Array.isArray(data.sources)
    ? data.sources
        .map((it: any) => (it?.keyword ? `${it.type}: ${it.keyword}` : it?.type))
        .filter(Boolean)
        .join('、')
    : ''

  const aiSection = {
    title: 'AI 筛选',
    items: [
      { label: '匹配方式', value: 'AI 匹配' },
      { label: '状态', value: '启用' },
      { label: 'Prompt', value: data.llmFilter?.prompt || '' }
    ]
  }
  // AI 模式与字符串/正则模式二选一展示：UI 里两套字段不会同时生效，
  // 并排展示只会让人误以为本地城市/薪资/正则也参与了判定。
  const regexSections = [
    {
      title: '职位详情',
      items: [
        { label: '职位名称正则', value: regexText(data.jobDetail?.nameRegExp) },
        { label: '职位分类正则', value: regexText(data.jobDetail?.typeRegExp) },
        { label: '职位描述正则', value: regexText(data.jobDetail?.descRegExp) },
        ...(data.jobDetail?.legacyRegExp
          ? [{ label: '旧版统一正则', value: regexText(data.jobDetail.legacyRegExp) }]
          : []),
        { label: '匹配逻辑', value: matchLogicText(data.jobDetail?.matchLogic) },
        { label: '不匹配时', value: strategyText(data.jobDetail?.notMatchStrategy) }
      ]
    },
    {
      title: '城市',
      items: [
        { label: '期望城市', value: listText(data.city?.values) },
        { label: '不匹配时', value: strategyText(data.city?.notMatchStrategy) },
        { label: '作用范围', value: scopeText(data.city?.scope) }
      ]
    },
    {
      title: '薪资',
      items: [
        { label: '是否启用', value: data.salary?.enabled ? '是' : '否' },
        { label: '计薪方式', value: salaryTypesText(data.salary?.allowedTypes) },
        {
          label: '月薪 K / 年包',
          value: `${salaryRangeText(
            { low: data.salary?.low, high: data.salary?.high },
            data.salary?.calculateWay === 2 ? '万' : 'K'
          )}（${salaryWayText(data.salary?.calculateWay)}）`
        },
        { label: '元/月', value: salaryRangeText(data.salary?.monthYuan, '元/月') },
        { label: '元/周', value: salaryRangeText(data.salary?.weekYuan, '元/周') },
        { label: '元/天', value: salaryRangeText(data.salary?.dayYuan, '元/天') },
        { label: '元/时', value: salaryRangeText(data.salary?.hourYuan, '元/时') },
        { label: '不匹配时', value: strategyText(data.salary?.notMatchStrategy) },
        { label: '作用范围', value: scopeText(data.salary?.scope) }
      ]
    },
    {
      title: '工作经验',
      items: [
        { label: '期望经验', value: listText(data.workExp?.values) },
        { label: '不匹配时', value: strategyText(data.workExp?.notMatchStrategy) },
        { label: '作用范围', value: scopeText(data.workExp?.scope) }
      ]
    },
    {
      title: '公司',
      items: [
        { label: '公司白名单', value: listText(data.company?.allowList) },
        { label: '公司名黑名单正则', value: regexText(data.company?.blockNameRegExp) },
        { label: '黑名单命中时', value: strategyText(data.company?.blockStrategy) }
      ]
    },
    {
      title: 'BOSS 活跃度',
      items: [
        {
          label: '活跃度门槛',
          value:
            data.active?.rangeText ??
            (data.active?.rangeIndex === null || data.active?.rangeIndex === undefined
              ? '未设置'
              : `索引 ${data.active.rangeIndex}`)
        },
        { label: '不活跃时', value: strategyText(data.active?.strategy) }
      ]
    }
  ]

  return [
    ...(isAiMode.value ? [aiSection] : []),
    {
      title: '数据来源',
      items: [{ label: '职位来源', value: sources || '不限' }]
    },
    ...(isAiMode.value ? [] : regexSections),
    {
      title: '组合筛选',
      items: [
        { label: '组合方式', value: combineTypeText(data.combine?.type) },
        { label: '跳过空条件', value: data.combine?.skipEmpty ? '是' : '否' },
        {
          label: '任意组合条件',
          value: data.combine?.any ? JSON.stringify(data.combine.any) : '未配置'
        },
        {
          label: '静态组合条件',
          value:
            Array.isArray(data.combine?.static) && data.combine.static.length
              ? JSON.stringify(data.combine.static)
              : '未配置'
        }
      ]
    }
  ]
})
</script>

<style scoped lang="scss">
.filter-condition-viewer {
  font-size: 13px;

  .section {
    margin-bottom: 16px;

    h4 {
      margin: 0 0 8px;
      padding-left: 8px;
      border-left: 3px solid var(--el-color-primary);
      font-size: 13px;
      line-height: 1.4;
    }

    dl {
      display: grid;
      grid-template-columns: 150px 1fr;
      gap: 6px 12px;
      margin: 0;

      dt {
        color: var(--el-text-color-secondary);
      }

      dd {
        margin: 0;
        word-break: break-word;
      }
    }
  }

  .raw {
    margin-top: 8px;

    summary {
      cursor: pointer;
      color: var(--el-color-primary);
    }

    pre {
      max-height: 320px;
      overflow: auto;
      padding: 8px;
      background: var(--el-fill-color-light);
      font-size: 12px;
    }
  }

  .raw-fallback {
    max-height: 320px;
    overflow: auto;
    padding: 8px;
    background: var(--el-fill-color-light);
  }
}
</style>

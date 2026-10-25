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

const sections = computed(() => {
  const data = parsed.value!
  const sources = Array.isArray(data.sources)
    ? data.sources
        .map((it: any) => (it?.keyword ? `${it.type}: ${it.keyword}` : it?.type))
        .filter(Boolean)
        .join('、')
    : ''

  return [
    {
      title: 'AI 筛选',
      items: [
        {
          label: '匹配方式',
          value:
            data.llmFilter?.matchType === 'ai' ||
            (!data.llmFilter?.matchType && data.llmFilter?.enabled)
              ? 'AI 匹配'
              : '字符串/正则匹配'
        },
        { label: '状态', value: data.llmFilter?.enabled ? '启用' : '未启用' },
        ...(data.llmFilter?.enabled
          ? [{ label: 'Prompt', value: data.llmFilter.prompt || '' }]
          : [])
      ]
    },
    {
      title: '数据来源',
      items: [{ label: '职位来源', value: sources || '不限' }]
    },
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
        {
          label: '期望薪资',
          value:
            data.salary?.low === null || data.salary?.low === undefined
              ? '不限'
              : `${data.salary.low}-${data.salary.high}（${salaryWayText(data.salary.calculateWay)}）`
        },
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
    },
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
    },
    {
      title: '共用字段来源',
      items: [
        {
          label: '哪些字段用共用配置',
          value: JSON.stringify(data.fieldsForUseCommonConfig ?? {})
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
        color: #999;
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
      background: #f5f7fa;
      font-size: 12px;
    }
  }

  .raw-fallback {
    max-height: 320px;
    overflow: auto;
    padding: 8px;
    background: #f5f7fa;
  }
}
</style>

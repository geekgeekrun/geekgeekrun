<template>
  <div class="not-suit-strategy-section">
    <el-form-item mb0>
      <div font-size-16px>不合适职位处理方式</div>
    </el-form-item>

    <div class="not-suit-strategy-grid">
      <template v-for="(row, index) in rows" :key="row.key">
        <div v-if="index > 0" class="h-1px bg-#f0f0f0 mt16px mb16px" />
        <div
          class="not-suit-strategy-item"
          :class="{ 'not-suit-strategy-item--single': hideScope }"
        >
          <div class="not-suit-strategy-cell">
            <div class="not-suit-strategy-label">{{ row.label }}</div>
            <el-select
              :model-value="row.conditionSet ? form[row.strategyField] : undefined"
              :disabled="!row.conditionSet"
              :placeholder="row.conditionSet ? '' : row.disabledReason"
              class="w100%"
              @update:model-value="(value) => setField(row.strategyField, value)"
            >
              <el-option
                v-for="op in strategyOptions"
                :key="op.value"
                :label="op.name"
                :value="op.value"
              />
            </el-select>
          </div>
          <div v-if="!hideScope" class="not-suit-strategy-cell">
            <template v-if="row.scopeField">
              <div class="not-suit-strategy-label">标记不合适针对的职位范围：</div>
              <el-select
                :model-value="scopeEnabled(row) ? form[row.scopeField] : undefined"
                :disabled="!scopeEnabled(row)"
                :placeholder="scopePlaceholder(row)"
                class="w100%"
                aria-label="标记不合适针对的职位范围"
                @update:model-value="(value) => setField(row.scopeField, value)"
              >
                <el-option
                  v-for="op in scopeOptions"
                  :key="op.value"
                  :label="op.name"
                  :value="op.value"
                />
              </el-select>
            </template>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  NOT_SUIT_SCOPE_OPTIONS,
  NOT_SUIT_STRATEGY_OPTIONS,
  isMarkStrategy
} from '@geekgeekrun/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs'
import {
  ALL_SALARY_TYPES,
  isAnySalaryRangeConfigured,
  normalizeAllowedSalaryTypes
} from '@geekgeekrun/geek-auto-start-chat-with-boss/salary-filter.mjs'

type StrategyRow = {
  key: string
  label: string
  strategyField: string
  scopeField: string
  conditionSet: boolean
  /** 条件未设置时说明为什么这行不能点，替掉空着的下拉 */
  disabledReason: string
}

const props = withDefaults(
  defineProps<{
    form: Record<string, any>
    /** 只展示指定的行（按给定顺序）；为空时展示全部，主配置页行为不变。 */
    only?: string[]
    /** 隐藏「标记不合适针对的职位范围」列；范围仍由 form 中的默认值决定。 */
    hideScope?: boolean
  }>(),
  { only: () => [], hideScope: false }
)

const strategyOptions = NOT_SUIT_STRATEGY_OPTIONS
const scopeOptions = NOT_SUIT_SCOPE_OPTIONS

const isSalaryFilterEnabled = computed(() => {
  const allowedTypes = normalizeAllowedSalaryTypes(props.form.expectSalaryTypeList)
  if (allowedTypes.length === 0) return true
  if (allowedTypes.length < ALL_SALARY_TYPES.length) return true
  return isAnySalaryRangeConfigured({ ...props.form, allowedTypes })
})

const hasJobDetailCondition = computed(
  () =>
    Boolean(props.form.expectJobNameRegExpStr?.trim?.()) ||
    Boolean(props.form.expectJobTypeRegExpStr?.trim?.()) ||
    Boolean(props.form.expectJobDescRegExpStr?.trim?.())
)

const allRows = computed<StrategyRow[]>(() => [
  {
    key: 'blockCompany',
    label: '当前职位公司名命中屏蔽公司正则时：',
    strategyField: 'blockCompanyNameRegMatchStrategy',
    scopeField: '',
    conditionSet: Boolean(props.form.blockCompanyNameRegExpStr?.trim?.()),
    disabledReason: '填写上方“不期望投递公司正则”后可设置'
  },
  {
    key: 'city',
    label: '当前职位工作地与选择的工作地不匹配时：',
    strategyField: 'expectCityNotMatchStrategy',
    scopeField: 'strategyScopeOptionWhenMarkJobCityNotMatch',
    conditionSet: Boolean(props.form.expectCityList?.length),
    disabledReason: '选择工作地后可设置'
  },
  {
    key: 'salary',
    label: '当前职位薪资与期望薪资不匹配时：',
    strategyField: 'expectSalaryNotMatchStrategy',
    scopeField: 'strategyScopeOptionWhenMarkSalaryNotMatch',
    conditionSet: isSalaryFilterEnabled.value,
    disabledReason: '设置薪资条件后可设置'
  },
  {
    key: 'workExp',
    label: '当前职位工作经验与期望经验不匹配时：',
    strategyField: 'expectWorkExpNotMatchStrategy',
    scopeField: 'strategyScopeOptionWhenMarkJobWorkExpNotMatch',
    conditionSet: Boolean(props.form.expectWorkExpList?.length),
    disabledReason: '选择工作经验后可设置'
  },
  {
    key: 'jobDetail',
    label: '当前职位名称/类型/描述不符合投递条件时：',
    strategyField: 'jobNotMatchStrategy',
    scopeField: '',
    conditionSet: hasJobDetailCondition.value,
    disabledReason: '填写职位名称/类型/描述正则后可设置'
  },
  {
    key: 'active',
    label: '当前职位活跃度在所选范围内（即不活跃）时：',
    strategyField: 'jobNotActiveStrategy',
    scopeField: '',
    conditionSet: Number(props.form.markAsNotActiveSelectedTimeRange) > 0,
    disabledReason: '活跃度选择“不筛选”以外的档位后可设置'
  }
])

const rows = computed<StrategyRow[]>(() => {
  if (!props.only?.length) return allRows.value
  return props.only
    .map((key) => allRows.value.find((row) => row.key === key))
    .filter((row): row is StrategyRow => Boolean(row))
})

function scopeEnabled(row: StrategyRow) {
  return row.conditionSet && isMarkStrategy(props.form[row.strategyField])
}

function scopePlaceholder(row: StrategyRow) {
  if (!row.conditionSet) return row.disabledReason
  return scopeEnabled(row) ? '' : '选择会“标记不合适”的策略后可设置'
}

function setField(field: string, value: number) {
  props.form[field] = value
}
</script>

<style scoped>
.not-suit-strategy-section {
  min-width: 0;
}
.not-suit-strategy-grid {
  display: flex;
  flex-direction: column;
  margin-top: 8px;
}
.not-suit-strategy-item {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.not-suit-strategy-item--single {
  grid-template-columns: minmax(0, 1fr);
}
.not-suit-strategy-cell {
  min-width: 0;
}
.not-suit-strategy-label {
  font-size: 12px;
  line-height: 1.5;
  margin-bottom: 6px;
}
@media (max-width: 760px) {
  .not-suit-strategy-item {
    grid-template-columns: 1fr;
  }
}
</style>

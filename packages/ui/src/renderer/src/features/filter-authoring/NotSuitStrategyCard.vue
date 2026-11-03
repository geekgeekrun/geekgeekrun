<template>
  <div class="not-suit-strategy-section">
    <el-form-item mb0>
      <div font-size-16px>不合适职位处理方式</div>
      <div font-size-12px class="color-#999" line-height-1.6em>
        这些策略只影响“判定不匹配后做什么”，不影响筛选条件本身。
      </div>
    </el-form-item>

    <div class="not-suit-strategy-grid">
      <div class="not-suit-strategy-head-row">
        <div class="not-suit-strategy-head">不合适时怎么办</div>
        <div class="not-suit-strategy-head">标记不合适针对的职位范围</div>
      </div>
      <div v-for="row in rows" :key="row.key" class="not-suit-strategy-item">
        <div class="not-suit-strategy-cell">
          <div class="not-suit-strategy-label">{{ row.label }}</div>
          <el-select v-model="form[row.strategyField]" class="w100%">
            <el-option
              v-for="op in strategyOptions"
              :key="op.value"
              :label="op.name"
              :value="op.value"
            />
          </el-select>
        </div>
        <div class="not-suit-strategy-cell">
          <el-select
            v-if="row.scopeField && isMarkStrategy(form[row.strategyField])"
            v-model="form[row.scopeField]"
            class="w100%"
            aria-label="标记不合适针对的职位范围"
          >
            <el-option
              v-for="op in scopeOptions"
              :key="op.value"
              :label="op.name"
              :value="op.value"
            />
          </el-select>
        </div>
      </div>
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

type StrategyRow = {
  key: string
  label: string
  strategyField: string
  scopeField: string
  visible: boolean
}

const props = defineProps<{ form: Record<string, any> }>()

const strategyOptions = NOT_SUIT_STRATEGY_OPTIONS
const scopeOptions = NOT_SUIT_SCOPE_OPTIONS

const isSalaryFilterEnabled = computed(() => {
  const low = Number(props.form.expectSalaryLow)
  const high = Number(props.form.expectSalaryHigh)
  return (Number.isFinite(low) && low > 0) || (Number.isFinite(high) && high > 0)
})

const hasJobDetailCondition = computed(
  () =>
    Boolean(props.form.expectJobNameRegExpStr?.trim?.()) ||
    Boolean(props.form.expectJobTypeRegExpStr?.trim?.()) ||
    Boolean(props.form.expectJobDescRegExpStr?.trim?.())
)

const rows = computed<StrategyRow[]>(() =>
  [
    {
      key: 'blockCompany',
      label: '当前职位公司名命中屏蔽公司正则时：',
      strategyField: 'blockCompanyNameRegMatchStrategy',
      scopeField: '',
      visible: Boolean(props.form.blockCompanyNameRegExpStr?.trim?.())
    },
    {
      key: 'city',
      label: '当前职位工作地与选择的工作地不匹配时：',
      strategyField: 'expectCityNotMatchStrategy',
      scopeField: 'strategyScopeOptionWhenMarkJobCityNotMatch',
      visible: Boolean(props.form.expectCityList?.length)
    },
    {
      key: 'salary',
      label: '当前职位薪资与期望薪资不匹配时：',
      strategyField: 'expectSalaryNotMatchStrategy',
      scopeField: 'strategyScopeOptionWhenMarkSalaryNotMatch',
      visible: isSalaryFilterEnabled.value
    },
    {
      key: 'workExp',
      label: '当前职位工作经验与期望经验不匹配时：',
      strategyField: 'expectWorkExpNotMatchStrategy',
      scopeField: 'strategyScopeOptionWhenMarkJobWorkExpNotMatch',
      visible: Boolean(props.form.expectWorkExpList?.length)
    },
    {
      key: 'jobDetail',
      label: '当前职位名称/类型/描述不符合投递条件时：',
      strategyField: 'jobNotMatchStrategy',
      scopeField: '',
      visible: hasJobDetailCondition.value
    },
    {
      key: 'active',
      label: '当前职位活跃度在所选范围内（即不活跃）时：',
      strategyField: 'jobNotActiveStrategy',
      scopeField: '',
      visible: Number(props.form.markAsNotActiveSelectedTimeRange) > 0
    }
  ].filter((row) => row.visible)
)
</script>

<style scoped>
.not-suit-strategy-section {
  min-width: 0;
}
.not-suit-strategy-grid {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.not-suit-strategy-head-row,
.not-suit-strategy-item {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.not-suit-strategy-item {
  align-items: end;
}
.not-suit-strategy-head {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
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
  .not-suit-strategy-head-row,
  .not-suit-strategy-item {
    grid-template-columns: 1fr;
  }
}
</style>

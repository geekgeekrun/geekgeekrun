<template>
  <el-card class="config-section not-suit-strategy-card">
    <el-form-item mb0>
      <div font-size-16px>不合适标注</div>
      <div font-size-12px class="color-#999" line-height-1.6em>
        这些策略只影响“判定不匹配后做什么”，与筛选条件本身分开配置。
      </div>
    </el-form-item>

    <div class="not-suit-strategy-grid">
      <div v-if="effective('expectCityList')?.length" class="not-suit-strategy-item">
        <div font-size-12px>当前职位工作地与选择的工作地不匹配时：</div>
        <el-select v-model="form.expectCityNotMatchStrategy" class="w100%">
          <el-option
            v-for="op in strategyOptions"
            :key="op.value"
            :label="op.name"
            :value="op.value"
          />
        </el-select>
        <el-form-item
          v-if="isMarkStrategy(form.expectCityNotMatchStrategy)"
          mb0
          mt6px
        >
          <div font-size-12px>标记不合适针对的职位范围：</div>
          <el-select v-model="form.strategyScopeOptionWhenMarkJobCityNotMatch" class="w100%">
            <el-option
              v-for="op in scopeOptions"
              :key="op.value"
              :label="op.name"
              :value="op.value"
            />
          </el-select>
        </el-form-item>
      </div>

      <div v-if="isSalaryFilterEnabled" class="not-suit-strategy-item">
        <div font-size-12px>当前职位薪资与期望薪资不匹配时：</div>
        <el-select v-model="form.expectSalaryNotMatchStrategy" class="w100%">
          <el-option
            v-for="op in strategyOptions"
            :key="op.value"
            :label="op.name"
            :value="op.value"
          />
        </el-select>
        <el-form-item
          v-if="isMarkStrategy(form.expectSalaryNotMatchStrategy)"
          mb0
          mt6px
        >
          <div font-size-12px>标记不合适针对的职位范围：</div>
          <el-select v-model="form.strategyScopeOptionWhenMarkSalaryNotMatch" class="w100%">
            <el-option
              v-for="op in scopeOptions"
              :key="op.value"
              :label="op.name"
              :value="op.value"
            />
          </el-select>
        </el-form-item>
      </div>

      <div v-if="effective('expectWorkExpList')?.length" class="not-suit-strategy-item">
        <div font-size-12px>当前职位工作经验与期望经验不匹配时：</div>
        <el-select v-model="form.expectWorkExpNotMatchStrategy" class="w100%">
          <el-option
            v-for="op in strategyOptions"
            :key="op.value"
            :label="op.name"
            :value="op.value"
          />
        </el-select>
        <el-form-item
          v-if="isMarkStrategy(form.expectWorkExpNotMatchStrategy)"
          mb0
          mt6px
        >
          <div font-size-12px>标记不合适针对的职位范围：</div>
          <el-select v-model="form.strategyScopeOptionWhenMarkJobWorkExpNotMatch" class="w100%">
            <el-option
              v-for="op in scopeOptions"
              :key="op.value"
              :label="op.name"
              :value="op.value"
            />
          </el-select>
        </el-form-item>
      </div>

      <div v-if="effective('blockCompanyNameRegExpStr')?.trim?.()" class="not-suit-strategy-item">
        <div font-size-12px>当前职位公司名命中屏蔽公司正则时：</div>
        <el-select v-model="form.blockCompanyNameRegMatchStrategy" class="w100%">
          <el-option
            v-for="op in strategyOptions"
            :key="op.value"
            :label="op.name"
            :value="op.value"
          />
        </el-select>
      </div>

      <div class="not-suit-strategy-item">
        <div font-size-12px>当前职位名称/类型/描述不符合投递条件时：</div>
        <el-select v-model="form.jobNotMatchStrategy" class="w100%">
          <el-option
            v-for="op in strategyOptions"
            :key="op.value"
            :label="op.name"
            :value="op.value"
          />
        </el-select>
      </div>

      <div v-if="form.markAsNotActiveSelectedTimeRange > 0" class="not-suit-strategy-item">
        <div font-size-12px>当前职位活跃度在所选范围内（即不活跃）时：</div>
        <el-select v-model="form.jobNotActiveStrategy" class="w100%">
          <el-option
            v-for="op in strategyOptions"
            :key="op.value"
            :label="op.name"
            :value="op.value"
          />
        </el-select>
      </div>
    </div>
  </el-card>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MarkAsNotSuitOp, StrategyScopeOptionWhenMarkJobNotMatch } from '@geekgeekrun/sqlite-plugin/src/enums'

const props = defineProps<{ form: Record<string, any>; commonConfig?: Record<string, any> }>()

const strategyOptions = [
  {
    name: '在 BOSS 直聘上标记不合适（推荐，这确保 BOSS 直聘推荐新职位来置换不合适职位）',
    value: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS
  },
  {
    name: '在本地数据库中标记不合适，且 7 天内再遇到这个职位时直接跳过',
    value: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
  },
  {
    name: '仅在本次运行中记录不合适，且本次运行再遇到这个职位时直接跳过',
    value: MarkAsNotSuitOp.NO_OP
  }
]

const scopeOptions = [
  { name: '所有职位', value: StrategyScopeOptionWhenMarkJobNotMatch.ALL_JOB },
  {
    name: '仅和“期望投递公司”匹配的职位',
    value: StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB
  }
]

const COMMON_SWITCH_KEYS: Record<string, string> = {
  expectCityList: 'city',
  expectSalaryLow: 'salary',
  expectSalaryHigh: 'salary',
  expectWorkExpList: 'workExp',
  blockCompanyNameRegExpStr: 'blockCompanyNameRegExpStr'
}

function effective(key: string) {
  const switchKey = COMMON_SWITCH_KEYS[key] ?? key
  if (props.form.fieldsForUseCommonConfig?.[switchKey]) return props.commonConfig?.[key]
  return props.form[key]
}

const isSalaryFilterEnabled = computed(() => {
  const low = Number(effective('expectSalaryLow'))
  const high = Number(effective('expectSalaryHigh'))
  return (Number.isFinite(low) && low > 0) || (Number.isFinite(high) && high > 0)
})

function isMarkStrategy(value: unknown) {
  return [MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS, MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL].includes(
    Number(value)
  )
}
</script>

<style scoped>
.not-suit-strategy-card {
  margin-top: 12px;
}
.not-suit-strategy-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 20px;
}
.not-suit-strategy-item {
  min-width: 0;
}
@media (max-width: 760px) {
  .not-suit-strategy-grid {
    grid-template-columns: 1fr;
  }
}
</style>

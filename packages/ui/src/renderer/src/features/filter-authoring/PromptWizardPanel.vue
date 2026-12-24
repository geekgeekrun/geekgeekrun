<template>
  <div class="prompt-wizard">
    <div class="prompt-wizard__main">
      <el-steps
        :active="step"
        direction="vertical"
        finish-status="success"
        class="prompt-wizard__steps"
      >
        <el-step
          v-for="it in steps"
          :key="it.title"
          :title="it.title"
          :description="it.description"
        />
      </el-steps>

      <div class="prompt-wizard__body">
        <!-- 1 · 工作地 -->
        <template v-if="step === 0">
          <section class="wizard-field">
            <div class="wizard-field__label">工作地</div>
            <div class="wizard-field__hint">可多选；不选表示不限工作地。</div>
            <city-chooser v-model="state.cities" multiple>
              <template #default="{ modelValue: selected, showDialog, clearValue }">
                <div v-if="selected?.length" class="wizard-cities">
                  <el-tag v-for="it in selected" :key="it">{{ it }}</el-tag>
                </div>
                <div v-else class="wizard-field__empty">尚未选择工作地，将不限工作地</div>
                <div class="wizard-cities__actions">
                  <el-button size="small" type="primary" @click="showDialog()">选择城市</el-button>
                  <el-button v-if="selected?.length" size="small" type="danger" @click="clearValue"
                    >清空</el-button
                  >
                </div>
              </template>
            </city-chooser>
          </section>
        </template>

        <!-- 2 · 工作经验 -->
        <template v-else-if="step === 1">
          <section class="wizard-field">
            <div class="wizard-field__label">想找要求几年工作经验的职位？</div>
            <div class="wizard-field__hint">
              可多选；勾选「不筛选」后不再限制经验。选「输入年限」时直接填年数，只填「最少」表示 N
              年以上，只填「最多」表示 N 年以内。
            </div>
            <el-checkbox v-model="state.expNoFilter" class="wizard-exp__nofilter"
              >不筛选，无论标什么经验都可以</el-checkbox
            >
            <!-- 下方没有可选内容时（勾选不筛选），分割线也一起隐藏 -->
            <div v-if="!state.expNoFilter" class="wizard-exp__divider"></div>
            <template v-if="!state.expNoFilter">
              <el-checkbox-group v-model="state.expKinds" class="wizard-exp__kinds">
                <div v-for="kind in EXP_KINDS" :key="kind.value" class="wizard-exp__option">
                  <el-checkbox :value="kind.value">{{ kind.label }}</el-checkbox>
                  <div v-if="kind.value === 'custom'" class="wizard-exp__range">
                    <!-- el-input-number 只在挂载时写 aria-disabled，切换勾选要重建节点才不会留下旧状态 -->
                    <el-input-number
                      :key="`wizard-exp-min-${customExpEnabled}`"
                      v-model="state.expMin"
                      controls-position="right"
                      :min="0"
                      :max="50"
                      :step="1"
                      :precision="0"
                      :value-on-clear="0"
                      :disabled="!customExpEnabled"
                      @change="handleExpValueChange('expMin')"
                    >
                      <template #prefix>最少</template>
                      <template #suffix>年</template>
                    </el-input-number>
                    <span>-</span>
                    <!-- el-input-number 只在挂载时写 aria-disabled，切换勾选要重建节点才不会留下旧状态 -->
                    <el-input-number
                      :key="`wizard-exp-max-${customExpEnabled}`"
                      v-model="state.expMax"
                      controls-position="right"
                      :min="0"
                      :max="50"
                      :step="1"
                      :precision="0"
                      :value-on-clear="0"
                      :disabled="!customExpEnabled"
                      @change="handleExpValueChange('expMax')"
                    >
                      <template #prefix>最多</template>
                      <template #suffix>年</template>
                    </el-input-number>
                  </div>
                </div>
              </el-checkbox-group>
              <div class="wizard-exp__presets">
                <span class="wizard-field__hint">快速填入：</span>
                <el-tag
                  v-for="preset in EXP_PRESETS"
                  :key="preset.label"
                  class="wizard-chip"
                  :effect="isExpPresetActive(preset) ? 'dark' : 'plain'"
                  @click="applyExpPreset(preset)"
                  >{{ preset.label }}</el-tag
                >
              </div>
            </template>
            <div v-if="!state.expNoFilter" class="wizard-field__summary">
              将描述为：{{ expSummary }}
            </div>
          </section>
        </template>

        <!-- 3 · 薪资 -->
        <template v-else-if="step === 2">
          <section class="wizard-field">
            <div class="wizard-field__label">薪资</div>
            <div class="wizard-field__hint">
              按页面薪酬文案的计时方式分别设置；未勾选的计薪方式不会投递。每种方式独立比较，不跨单位换算。
            </div>
            <div v-if="internshipSelected" class="wizard-field__hint wizard-salary__forced">
              经验里勾选了「实习」，按日计薪方式为必选项，不能取消。
            </div>
            <div class="wizard-salary__title">要投递的计薪方式（至少选择一项）</div>
            <el-checkbox-group v-model="state.salaryTypeList" class="flex flex-col gap-6px w400px">
              <div
                v-for="group in SALARY_TYPE_GROUPS"
                :key="group.type"
                :data-salary-type="group.type"
                class="flex flex-col gap-6px"
              >
                <el-checkbox
                  :value="group.type"
                  :disabled="group.type === 4 && internshipSelected"
                  >{{ group.label }}</el-checkbox
                >
                <template v-if="group.type === 1">
                  <el-radio-group
                    v-model="state.salaryCalculateWay"
                    class="ml24px leading-normal"
                    :disabled="!state.salaryTypeList.includes(group.type)"
                    @change="handleSalaryWayChange"
                  >
                    <el-radio-button
                      v-for="op in SALARY_CALCULATE_WAY_OPTIONS"
                      :key="op.value"
                      :value="op.value"
                    >
                      {{ op.shortName }}
                    </el-radio-button>
                  </el-radio-group>
                </template>
                <div
                  class="ml-24px flex flex-wrap items-center gap-8px w-full"
                  :class="{ 'opacity-55': !state.salaryTypeList.includes(group.type) }"
                >
                  <el-input-number
                    class="flex-1"
                    :key="`wizard-salary-low-${group.type}-${state.salaryTypeList.includes(group.type)}`"
                    v-model="state[group.lowKey]"
                    controls-position="right"
                    :min="0"
                    :max="salaryMax(group)"
                    :step="group.step"
                    :disabled="!state.salaryTypeList.includes(group.type)"
                    placeholder="不限"
                    @change="handleSalaryValueChange(group.lowKey)"
                  >
                    <template #prefix>下限</template>
                    <template #suffix>
                      <template v-if="state[group.lowKey]">{{
                        salaryUnitForGroup(group)
                      }}</template>
                    </template>
                  </el-input-number>
                  <i class="font-size-14px">-</i>
                  <el-input-number
                    class="flex-1"
                    :key="`wizard-salary-high-${group.type}-${state.salaryTypeList.includes(group.type)}`"
                    v-model="state[group.highKey]"
                    controls-position="right"
                    :min="0"
                    :max="salaryMax(group)"
                    :step="group.step"
                    :disabled="!state.salaryTypeList.includes(group.type)"
                    placeholder="不限"
                    @change="handleSalaryValueChange(group.highKey)"
                  >
                    <template #prefix>上限</template>
                    <template #suffix>
                      <template v-if="state[group.highKey]">{{
                        salaryUnitForGroup(group)
                      }}</template>
                    </template>
                  </el-input-number>
                </div>
              </div>
            </el-checkbox-group>
            <div v-if="salarySummary" class="wizard-field__summary">
              将描述为：{{ salarySummary }}
            </div>
          </section>
        </template>

        <!-- 4 · 公司与关键词 -->
        <template v-else-if="step === 3">
          <section v-if="showCompanyDescription" class="wizard-field">
            <div class="wizard-field__label">期望公司描述</div>
            <div class="wizard-field__hint">
              描述你想去（或不想去）什么样的公司即可，不必是精确的公司名。AI
              会结合对公司的了解来判断，拿不准的会跳过。
            </div>
            <el-input
              v-model="state.companyDescription"
              type="textarea"
              :autosize="{ minRows: 3 }"
              maxlength="200"
              show-word-limit
              placeholder="例如：世界500强、行业头部的互联网公司；不要外包、人力资源和劳务派遣公司"
            />
            <div class="wizard-exp__presets">
              <span class="wizard-field__hint">常用描述：</span>
              <el-tag
                v-for="it in COMPANY_EXAMPLES"
                :key="it"
                class="wizard-chip"
                effect="plain"
                @click="appendCompanyExample(it)"
                >{{ it }}</el-tag
              >
            </div>
          </section>

          <section class="wizard-field">
            <div class="wizard-field__label">职位关键词</div>
            <div class="wizard-field__hint">多个关键词用逗号或顿号隔开；留空表示不限。</div>
            <el-input
              v-model="state.keywordsText"
              clearable
              class="wizard-keywords"
              placeholder="例如：前端、Vue、TypeScript"
            />
          </section>
        </template>

        <!-- 5 · 活跃度 -->
        <template v-else-if="step === 4">
          <section class="wizard-field">
            <div class="wizard-field__label">活跃度</div>
            <div class="wizard-field__hint">
              认为 BOSS 不活跃的时间范围：蓝色部分视为不活跃；拖到最左边表示不按活跃度筛选。
            </div>
            <div class="wizard-active-wrap">
              <el-slider
                v-model="state.activeRange"
                :marks="activeMarks"
                :max="10"
                :step="1"
                class="wizard-active-slider"
                :format-tooltip="formatActiveTooltip"
              />
            </div>
            <div class="wizard-field__summary">
              将描述为：{{ activeSummary || '不筛选活跃度' }}
            </div>
          </section>
        </template>

        <!-- 6 · 不合适处理（没有任何筛选条件时跳过） -->
        <template v-else-if="step === 5 && hasAnyFilterCondition">
          <section class="wizard-field">
            <div class="wizard-field__label">不合适处理</div>
            <div class="wizard-not-suit-grid">
              <template v-for="(row, index) in notSuitRows" :key="row.key">
                <div v-if="index > 0" class="h-1px bg-#f0f0f0 mt16px mb16px" />
                <div class="wizard-not-suit-item">
                  <div class="wizard-not-suit-cell">
                    <div class="wizard-field__label">{{ row.label }}</div>
                    <el-select
                      :model-value="row.conditionSet ? state.notSuit[row.strategyField] : undefined"
                      :disabled="!row.conditionSet"
                      placeholder=""
                      class="w100%"
                      @update:model-value="(value) => setNotSuitField(row.strategyField, value)"
                    >
                      <el-option
                        v-for="op in NOT_SUIT_STRATEGY_OPTIONS"
                        :key="op.value"
                        :label="op.name"
                        :value="op.value"
                      />
                    </el-select>
                  </div>
                  <div class="wizard-not-suit-cell">
                    <template v-if="row.scopeField">
                      <div class="wizard-field__label">标记不合适针对的职位范围：</div>
                      <el-select
                        :model-value="scopeEnabled(row) ? state.notSuit[row.scopeField] : undefined"
                        :disabled="!scopeEnabled(row)"
                        placeholder=""
                        class="w100%"
                        aria-label="标记不合适针对的职位范围"
                        @update:model-value="(value) => setNotSuitField(row.scopeField, value)"
                      >
                        <el-option
                          v-for="op in NOT_SUIT_SCOPE_OPTIONS"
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
          </section>
        </template>

        <!-- 7 · 查看生成结果（无筛选条件时为第 6 步） -->
        <template v-else>
          <section class="wizard-field">
            <div class="wizard-field__label">生成结果</div>
            <div class="wizard-field__hint">确认无误后点「完成」；想改条件可以点「上一步」。</div>
            <el-input
              :model-value="reviewPrompt"
              type="textarea"
              :autosize="{ minRows: 10, maxRows: 16 }"
              readonly
              class="wizard-review"
            />
          </section>
        </template>
      </div>
    </div>

    <div class="prompt-wizard__footer">
      <el-button v-if="step > 0" @click="step -= 1">上一步</el-button>
      <el-button v-if="step < steps.length - 1" type="primary" @click="next">下一步</el-button>
      <el-button v-else type="primary" @click="finish">完成</el-button>
      <el-button @click="emit('cancel')">取消</el-button>
    </div>
  </div>
</template>

<script lang="ts">
/** 向导完成时抛出的结构化条件，字段名与 filter-prompt-builder 的向导入参一致。 */
export type WizardWorkExpKind = 'intern' | 'fresh' | 'any' | 'custom'

export interface WizardConditions {
  cities: string[]
  salaryTypeList?: number[]
  salaryLow: number | null
  salaryHigh: number | null
  salaryCalculateWay: number
  salaryMonthYuanLow?: number | null
  salaryMonthYuanHigh?: number | null
  salaryWeekYuanLow?: number | null
  salaryWeekYuanHigh?: number | null
  salaryDayYuanLow?: number | null
  salaryDayYuanHigh?: number | null
  salaryHourYuanLow?: number | null
  salaryHourYuanHigh?: number | null
  workExpKinds: WizardWorkExpKind[]
  workExpYears: { min: number | null; max: number | null }
  companyDescription: string
  keywords: string[]
  activeRange: number
  notSuit: Record<string, number>
}
</script>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { activeDescList } from '@geekgeekrun/geek-auto-start-chat-with-boss/constant.mjs'
import {
  buildPromptDraftFromWizard,
  formatActiveRangeText,
  formatSalaryTypesSentence,
  formatWizardWorkExpText,
  formatWorkExpYearsText
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-prompt-builder.mjs'
import {
  NOT_SUIT_SCOPE_OPTIONS,
  NOT_SUIT_STRATEGY_OPTIONS,
  isMarkStrategy,
  normalizeNotSuitConfig
} from '@geekgeekrun/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs'
import { SALARY_MAGNITUDE_LIMITS } from '@geekgeekrun/geek-auto-start-chat-with-boss/salary-filter.mjs'
import { expectSalaryCalculateWayOption } from '@renderer/page/MainLayout/GeekAutoStartChatWithBoss/common'
import CityChooser from '@renderer/page/MainLayout/GeekAutoStartChatWithBoss/components/CityChooser.vue'

/**
 * Prompt 生成向导的面板内容（独立 Electron 窗口里使用，不再是页面内弹窗）。
 * 负责收集条件并在「完成」时抛出结构化条件，由调用方生成草稿——自己不写配置、不调模型。
 *
 * 刻意不用 el-form / el-form-item：嵌套的表单项会触发 Element Plus 的
 * updateLabelWidth 循环（见 CLAUDE.md），这里只需要「标题 + 说明 + 控件」的布局。
 */
const props = withDefaults(
  defineProps<{
    showCompanyDescription?: boolean
    initialNotSuitConfig?: Record<string, number>
    /** 配置页当前的「不活跃时间」档位，向导沿用而不是从「不筛选」开始 */
    initialActiveRange?: number
  }>(),
  { showCompanyDescription: true, initialNotSuitConfig: () => ({}), initialActiveRange: 0 }
)
const emit = defineEmits<{
  finish: [conditions: WizardConditions]
  cancel: []
}>()

const BASE_STEPS = [
  { title: '工作地', description: '去哪里' },
  { title: '工作经验', description: '要几年经验' },
  { title: '薪资', description: '拿多少' },
  { title: '公司与关键词', description: '想去什么公司' },
  { title: '活跃度', description: '多久没上线算不活跃' },
  { title: '不合适处理', description: '不符合时怎么办' },
  { title: '查看生成结果', description: '确认后生成' }
]

const EXP_KINDS: Array<{ value: WizardWorkExpKind; label: string }> = [
  { value: 'intern', label: '实习' },
  { value: 'fresh', label: '应届' },
  { value: 'any', label: '经验不限' },
  { value: 'custom', label: '输入年限' }
]

/** 快捷填入只服务「输入年限」；null 表示该侧不设限（界面上显示 0）。 */
const EXP_PRESETS: Array<{ label: string; min: number | null; max: number | null }> = [
  { label: '1年以内', min: null, max: 1 },
  { label: '1-3年', min: 1, max: 3 },
  { label: '3-5年', min: 3, max: 5 },
  { label: '5-10年', min: 5, max: 10 },
  { label: '10年以上', min: 10, max: null }
]

const COMPANY_EXAMPLES = [
  '世界500强',
  '上市公司',
  '行业头部公司',
  '不要外包',
  '不要人力资源 / 劳务派遣公司'
]

type SalaryRangeKey =
  | 'salaryLow'
  | 'salaryHigh'
  | 'salaryMonthYuanLow'
  | 'salaryMonthYuanHigh'
  | 'salaryWeekYuanLow'
  | 'salaryWeekYuanHigh'
  | 'salaryDayYuanLow'
  | 'salaryDayYuanHigh'
  | 'salaryHourYuanLow'
  | 'salaryHourYuanHigh'

const SALARY_TYPE_GROUPS: Array<{
  type: number
  label: string
  lowKey: SalaryRangeKey
  highKey: SalaryRangeKey
  unit: string
  step: number
  max: number
}> = [
  {
    type: 1,
    label: '全职 - 月薪（k / 千元）或 总包（万元）',
    lowKey: 'salaryLow',
    highKey: 'salaryHigh',
    unit: 'K',
    step: 0.25,
    // 类型 1 的上限随月薪 / 总包切换，见 salaryMax()
    max: SALARY_MAGNITUDE_LIMITS.month
  },
  {
    type: 2,
    label: '兼职 - 按月计薪（元/月）',
    lowKey: 'salaryMonthYuanLow',
    highKey: 'salaryMonthYuanHigh',
    unit: '元/月',
    step: 1,
    max: SALARY_MAGNITUDE_LIMITS.monthYuan
  },
  {
    type: 3,
    label: '兼职 - 按周计薪（元/周）',
    lowKey: 'salaryWeekYuanLow',
    highKey: 'salaryWeekYuanHigh',
    unit: '元/周',
    step: 1,
    max: SALARY_MAGNITUDE_LIMITS.weekYuan
  },
  {
    type: 4,
    label: '实习 / 兼职 - 按日计薪（元/天）',
    lowKey: 'salaryDayYuanLow',
    highKey: 'salaryDayYuanHigh',
    unit: '元/天',
    step: 1,
    max: SALARY_MAGNITUDE_LIMITS.dayYuan
  },
  {
    type: 5,
    label: '兼职 - 按小时计薪（元/时）',
    lowKey: 'salaryHourYuanLow',
    highKey: 'salaryHourYuanHigh',
    unit: '元/时',
    step: 1,
    max: SALARY_MAGNITUDE_LIMITS.hourYuan
  }
]

/** 与配置页共用同一份月薪 / 总包文案。 */
const SALARY_CALCULATE_WAY_OPTIONS = expectSalaryCalculateWayOption

const step = ref(0)
const state = reactive({
  cities: [] as string[],
  // 计薪方式是运行时不变式，与配置页一致：默认勾选全职（月薪），不指定范围
  salaryTypeList: [1] as number[],
  salaryCalculateWay: 1,
  salaryLow: undefined as number | undefined,
  salaryHigh: undefined as number | undefined,
  salaryMonthYuanLow: undefined as number | undefined,
  salaryMonthYuanHigh: undefined as number | undefined,
  salaryWeekYuanLow: undefined as number | undefined,
  salaryWeekYuanHigh: undefined as number | undefined,
  salaryDayYuanLow: undefined as number | undefined,
  salaryDayYuanHigh: undefined as number | undefined,
  salaryHourYuanLow: undefined as number | undefined,
  salaryHourYuanHigh: undefined as number | undefined,
  // 「不筛选」默认不勾选；勾选后隐藏并忽略其余经验选项
  expNoFilter: false,
  expKinds: [] as WizardWorkExpKind[],
  expMin: 0 as number | undefined,
  expMax: 0 as number | undefined,
  companyDescription: '',
  keywordsText: '',
  activeRange: Number(props.initialActiveRange) || 0,
  notSuit: normalizeNotSuitConfig(props.initialNotSuitConfig)
})

// ---- 薪资：单位随计算方式切换（与配置页同口径） ----
/** 类型 1 的上限随月薪 / 总包切换；其余类型固定。 */
function salaryMax(group: (typeof SALARY_TYPE_GROUPS)[number]) {
  if (group.type !== 1) return group.max
  return state.salaryCalculateWay === 2
    ? SALARY_MAGNITUDE_LIMITS.annual
    : SALARY_MAGNITUDE_LIMITS.month
}

/** 与配置页 salaryUnitForGroup 一致：类型 1 显示千元 / 万元，其余显示各自单位。 */
function salaryUnitForGroup(group: (typeof SALARY_TYPE_GROUPS)[number]) {
  if (group.type !== 1) return group.unit
  return state.salaryCalculateWay === 2 ? '万元' : '千元'
}
const salaryPromptForm = computed(() => ({
  expectSalaryTypeList: state.salaryTypeList,
  expectSalaryLow: state.salaryLow,
  expectSalaryHigh: state.salaryHigh,
  expectSalaryCalculateWay: state.salaryCalculateWay,
  expectSalaryMonthYuanLow: state.salaryMonthYuanLow,
  expectSalaryMonthYuanHigh: state.salaryMonthYuanHigh,
  expectSalaryWeekYuanLow: state.salaryWeekYuanLow,
  expectSalaryWeekYuanHigh: state.salaryWeekYuanHigh,
  expectSalaryDayYuanLow: state.salaryDayYuanLow,
  expectSalaryDayYuanHigh: state.salaryDayYuanHigh,
  expectSalaryHourYuanLow: state.salaryHourYuanLow,
  expectSalaryHourYuanHigh: state.salaryHourYuanHigh
}))

const salarySummary = computed(() => {
  // 计薪方式必选，空数组只在用户刚清空、尚未被拦截的瞬间出现
  if (!state.salaryTypeList.length) return ''
  return formatSalaryTypesSentence(salaryPromptForm.value)
})

function convertSalary(value: number | undefined, toWay: number) {
  if (!value) return value
  // 与配置页一致：总包(万) = 月薪(K) × 12 ÷ 10
  const converted = toWay === 2 ? (value / 10) * 12 : (value * 10) / 12
  return Number(converted.toFixed(2))
}

/** 月薪换成总包后旧值可能超过新年包的上限，需要一起钳制。 */
function clampSalary(value: number | undefined, max: number) {
  if (value === undefined || value === null) return value
  return Math.min(Math.max(value, 0), max)
}

/** 不做强制格式化（避免整数值显示成 30.00），只在失焦/步进后收敛到两位小数。 */
function handleSalaryValueChange(key: SalaryRangeKey) {
  const value = state[key]
  if (typeof value === 'number') state[key] = Math.round(value * 100) / 100
}

function handleSalaryWayChange(way: string | number | boolean | undefined) {
  const toWay = Number(way)
  const max = toWay === 2 ? SALARY_MAGNITUDE_LIMITS.annual : SALARY_MAGNITUDE_LIMITS.month
  state.salaryLow = clampSalary(convertSalary(state.salaryLow, toWay), max)
  state.salaryHigh = clampSalary(convertSalary(state.salaryHigh, toWay), max)
}

/** 已勾选的计薪方式里，下限大于上限的项；未勾选的数字不参与。 */
function invalidSalaryGroups() {
  return SALARY_TYPE_GROUPS.filter(({ type, lowKey, highKey }) => {
    if (!state.salaryTypeList.includes(type)) return false
    const low = state[lowKey]
    const high = state[highKey]
    return typeof low === 'number' && typeof high === 'number' && low > high
  })
}

// ---- 工作经验：多选；「输入年限」里 0 表示该侧不设限 ----
/** 界面上 0 就是「不设限」，不要传给 Prompt 渲染成真实年数。 */
function toExpBound(value: number | undefined) {
  return typeof value === 'number' && value > 0 ? value : null
}

const expYears = computed(() => ({
  min: toExpBound(state.expMin),
  max: toExpBound(state.expMax)
}))

const customExpEnabled = computed(() => state.expKinds.includes('custom'))
const customExpYearsText = computed(() =>
  formatWorkExpYearsText(expYears.value.min, expYears.value.max)
)

/** 勾选「不筛选」时全部忽略；「输入年限」填 0-0 视为无效值，不进入描述。 */
const effectiveExpKinds = computed(() => {
  if (state.expNoFilter) return []
  return state.expKinds.filter(
    (kind) => kind !== 'custom' || Boolean(customExpYearsText.value)
  )
})

const expText = computed(() =>
  formatWizardWorkExpText(effectiveExpKinds.value, expYears.value.min, expYears.value.max)
)
/** 什么都没选、或「输入年限」填成 0-0 时也等于不筛选，摘要要如实展示。 */
const expSummary = computed(() => expText.value || '不筛选，无论标什么经验都可以')

/** 输入框不允许为空：清空后回落成 0（该侧不设限）。 */
function handleExpValueChange(key: 'expMin' | 'expMax') {
  if (state[key] === undefined || state[key] === null) state[key] = 0
}

function applyExpPreset(preset: (typeof EXP_PRESETS)[number]) {
  if (!state.expKinds.includes('custom')) state.expKinds.push('custom')
  state.expMin = preset.min ?? 0
  state.expMax = preset.max ?? 0
}

function isExpPresetActive(preset: (typeof EXP_PRESETS)[number]) {
  return (
    customExpEnabled.value &&
    (preset.min ?? 0) === (state.expMin ?? 0) &&
    (preset.max ?? 0) === (state.expMax ?? 0)
  )
}

/** 勾选了「实习」时，薪资里的按日计薪必须勾选且不可取消。 */
const internshipSelected = computed(
  () => !state.expNoFilter && state.expKinds.includes('intern')
)
watch(internshipSelected, (selected) => {
  if (!selected) return
  if (!state.salaryTypeList.includes(4)) {
    state.salaryTypeList = [...state.salaryTypeList, 4].sort((a, b) => a - b)
  }
})

// ---- 公司描述 ----
function appendCompanyExample(text: string) {
  const current = state.companyDescription.trim()
  if (current.includes(text)) return
  state.companyDescription = current ? `${current}；${text}` : text
}

// ---- 职位关键词：普通输入框，逗号 / 顿号 / 分号 / 换行分隔；怎么理解交给模型 ----
const keywordList = computed(() => [
  ...new Set(
    state.keywordsText
      .split(/[,，、;；\n]+/)
      .map((it) => it.trim())
      .filter(Boolean)
  )
])

// ---- 条件是否已填写：决定「不合适处理」步骤是否出现 ----
// 勾选任意计薪方式即算薪资条件：预览本来就会输出「只投递：…」，两处口径必须一致。
// 范围只是进一步收窄，没填不代表没有条件。
const hasSalaryCondition = computed(() => state.salaryTypeList.length > 0)
const hasWorkExpCondition = computed(() => effectiveExpKinds.value.length > 0)
const hasAnyFilterCondition = computed(
  () =>
    state.cities.length > 0 ||
    hasSalaryCondition.value ||
    hasWorkExpCondition.value ||
    Boolean(props.showCompanyDescription && state.companyDescription.trim()) ||
    keywordList.value.length > 0 ||
    state.activeRange > 0
)

type NotSuitRow = {
  key: string
  label: string
  strategyField: string
  scopeField: string
  conditionSet: boolean
}

const notSuitRows = computed<NotSuitRow[]>(() =>
  [
    {
      key: 'city',
      label: '当前职位工作地与选择的工作地不匹配时：',
      strategyField: 'expectCityNotMatchStrategy',
      scopeField: 'strategyScopeOptionWhenMarkJobCityNotMatch',
      conditionSet: state.cities.length > 0
    },
    {
      key: 'salary',
      label: '当前职位薪资与期望薪资不匹配时：',
      strategyField: 'expectSalaryNotMatchStrategy',
      scopeField: 'strategyScopeOptionWhenMarkSalaryNotMatch',
      conditionSet: hasSalaryCondition.value
    },
    {
      key: 'workExp',
      label: '当前职位工作经验与期望经验不匹配时：',
      strategyField: 'expectWorkExpNotMatchStrategy',
      scopeField: 'strategyScopeOptionWhenMarkJobWorkExpNotMatch',
      conditionSet: hasWorkExpCondition.value
    },
    {
      key: 'jobDetail',
      label: '当前职位名称/类型/描述不符合投递条件时：',
      strategyField: 'jobNotMatchStrategy',
      scopeField: '',
      conditionSet: keywordList.value.length > 0
    },
    {
      key: 'active',
      label: '当前职位活跃度在所选范围内（即不活跃）时：',
      strategyField: 'jobNotActiveStrategy',
      scopeField: '',
      conditionSet: state.activeRange > 0
    }
  ].filter((row) => row.conditionSet)
)

function scopeEnabled(row: NotSuitRow) {
  return row.conditionSet && isMarkStrategy(state.notSuit[row.strategyField])
}

function setNotSuitField(field: string, value: number) {
  state.notSuit[field] = value
}

const steps = computed(() => {
  const visible = hasAnyFilterCondition.value
    ? BASE_STEPS
    : BASE_STEPS.filter((it) => it.title !== '不合适处理')
  return props.showCompanyDescription
    ? visible
    : visible.map((it) =>
        it.title === '公司与关键词'
          ? { ...it, title: '职位关键词', description: '想找什么岗位' }
          : it
      )
})

// ---- 活跃度拉杆：口径与配置页一致（蓝色 = 视为不活跃的范围） ----
const activeMarks = computed(() => {
  const labels = [...activeDescList]
  labels.shift()
  labels.unshift('不筛选')
  return Object.fromEntries(
    labels.slice(0, 11).map((label, index) => {
      const highlighted = index <= state.activeRange && !(state.activeRange > 0 && index === 0)
      return [index, highlighted ? { style: { color: '#1989FA', fontWeight: 700 }, label } : label]
    })
  )
})
const activeSummary = computed(() => formatActiveRangeText(state.activeRange))

function formatActiveTooltip(value: number) {
  return value === 0 ? '不筛选' : activeDescList[value] ?? ''
}

// ---- 步骤 ----
function hasInvalidExperience() {
  if (!customExpEnabled.value) return false
  const { min, max } = expYears.value
  return min !== null && max !== null && min > max
}

function salaryGroupUnit(group: (typeof SALARY_TYPE_GROUPS)[number]) {
  if (group.type !== 1) return group.unit
  return state.salaryCalculateWay === 2 ? '年包' : '月薪'
}

/** 进入下一步 / 完成前的校验；返回 false 时停留在当前步骤，不改动用户输入。 */
function validateCurrentStep() {
  if (step.value === 1 && hasInvalidExperience()) {
    ElMessage.warning('「最少」年限不能大于「最多」年限')
    return false
  }
  if (step.value === 2) {
    if (!state.salaryTypeList.length) {
      ElMessage.warning('请至少选择一种计薪方式')
      return false
    }
    const invalid = invalidSalaryGroups()
    if (invalid.length) {
      ElMessage.warning(`${invalid.map(salaryGroupUnit).join('、')}的下限不能大于上限`)
      return false
    }
  }
  return true
}

function next() {
  if (!validateCurrentStep()) return
  step.value += 1
}

function collectConditions(): WizardConditions {
  return {
    cities: [...state.cities],
    salaryTypeList: [...state.salaryTypeList],
    salaryLow: state.salaryLow ?? null,
    salaryHigh: state.salaryHigh ?? null,
    salaryCalculateWay: state.salaryCalculateWay,
    salaryMonthYuanLow: state.salaryMonthYuanLow ?? null,
    salaryMonthYuanHigh: state.salaryMonthYuanHigh ?? null,
    salaryWeekYuanLow: state.salaryWeekYuanLow ?? null,
    salaryWeekYuanHigh: state.salaryWeekYuanHigh ?? null,
    salaryDayYuanLow: state.salaryDayYuanLow ?? null,
    salaryDayYuanHigh: state.salaryDayYuanHigh ?? null,
    salaryHourYuanLow: state.salaryHourYuanLow ?? null,
    salaryHourYuanHigh: state.salaryHourYuanHigh ?? null,
    // 「输入年限」填成 0-0 时已被 effectiveExpKinds 过滤掉
    workExpKinds: [...effectiveExpKinds.value],
    workExpYears: { min: expYears.value.min, max: expYears.value.max },
    companyDescription: props.showCompanyDescription ? state.companyDescription.trim() : '',
    keywords: [...keywordList.value],
    activeRange: state.activeRange,
    notSuit: normalizeNotSuitConfig(state.notSuit)
  }
}

/** 结果页与最终生成共用同一份结构化条件，确保展示的就是将要交出去的。 */
const reviewPrompt = computed(() =>
  buildPromptDraftFromWizard(collectConditions() as unknown as Record<string, unknown>)
)

function finish() {
  if (!state.salaryTypeList.length) {
    ElMessage.warning('请至少选择一种计薪方式')
    return
  }
  const invalidSalary = invalidSalaryGroups()
  if (invalidSalary.length) {
    ElMessage.warning(`${invalidSalary.map(salaryGroupUnit).join('、')}的下限不能大于上限`)
    return
  }
  if (hasInvalidExperience()) {
    ElMessage.warning('「最少」年限不能大于「最多」年限')
    return
  }
  emit('finish', collectConditions())
}

defineExpose({ state, step, next, finish, reviewPrompt })
</script>

<style scoped lang="scss">
.prompt-wizard {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.prompt-wizard__main {
  display: flex;
  align-items: stretch;
  gap: 32px;
  flex: 1;
  min-height: 0;
}
.prompt-wizard__steps {
  flex: 0 0 210px;
  // el-steps 自带 height:100%，父级高度不固定时会让它退回内容高度，撑不满侧栏
  height: auto;
  align-self: stretch;
  :deep(.el-step) {
    flex: 1 1 0;
    min-height: 56px;
  }
  :deep(.el-step__title),
  :deep(.el-step__description) {
    white-space: nowrap;
  }
  :deep(.el-step__description) {
    padding-right: 0;
  }
  // 已完成的步骤保留对勾图标，但用主色而不是默认的绿色
  :deep(.el-step__head.is-success),
  :deep(.el-step__title.is-success),
  :deep(.el-step__description.is-success) {
    color: var(--el-color-primary);
    border-color: var(--el-color-primary);
  }
}
.prompt-wizard__body {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding-right: 6px;
}
.prompt-wizard__footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 16px;
  border-top: 1px solid var(--el-border-color-lighter);
  .el-button + .el-button {
    margin-left: 0;
  }
}
.wizard-field {
  margin-bottom: 22px;
  &__label {
    font-size: 14px;
    font-weight: 500;
    margin-bottom: 4px;
  }
  &__hint {
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
    margin-bottom: 8px;
  }
  &__empty {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    margin-top: 6px;
  }
  &__summary {
    margin-top: 8px;
    font-size: 12px;
    color: var(--el-text-color-regular);
    background: var(--el-fill-color-light);
    border-radius: 4px;
    padding: 6px 10px;
  }
  &__error {
    margin-top: 8px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-color-danger);
  }
}
.wizard-cities {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
  &__actions {
    margin-top: 8px;
  }
}
.wizard-salary__title {
  font-size: 12px;
  margin-bottom: 6px;
}
.wizard-salary__forced {
  color: var(--el-color-warning);
}
.wizard-exp__nofilter {
  margin-bottom: 8px;
}
.wizard-exp__divider {
  height: 1px;
  margin: 4px 0 12px;
  background: var(--el-border-color-lighter);
}
.wizard-exp__kinds {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  margin-top: 12px;
}
.wizard-exp__option {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 32px;
  :deep(.el-checkbox) {
    margin-right: 0;
  }
}
.wizard-exp__range {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  :deep(.el-input-number) {
    width: 200px;
  }
}
.wizard-exp__presets {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
  // 行内提示自带的下边距会把文字顶离中线，chip 行里要清掉
  .wizard-field__hint {
    margin-bottom: 0;
  }
}
.wizard-chip {
  cursor: pointer;
  user-select: none;
  // 选中态是深色底白字，悬停时不能再把文字染成主色，否则蓝底蓝字看不见
  &:not(.el-tag--dark):hover {
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
  }
}
.wizard-keywords {
  width: 100%;
}
.wizard-not-suit-grid {
  display: flex;
  flex-direction: column;
  margin-top: 16px;
}
.wizard-not-suit-item {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.wizard-not-suit-cell {
  min-width: 0;
}
@media (max-width: 760px) {
  .wizard-not-suit-item {
    grid-template-columns: 1fr;
  }
}

// 与配置页「活跃度」拉杆同款：刻度线 + 菱形把手
.wizard-active-wrap {
  padding: 0 40px 34px;
}
.wizard-active-slider {
  :deep(.el-slider__marks-text) {
    font-size: 12px;
    margin-top: 22px;
    &::before {
      content: '';
      bottom: calc(100% - 6px);
      z-index: -1;
      left: 50%;
      transform: translateX(-50%);
      position: absolute;
      display: block;
      width: 2px;
      height: 20px;
      background-image: linear-gradient(var(--el-slider-runway-bg-color), transparent);
    }
  }
  :deep(.el-slider__stop) {
    box-shadow: 0 0 0 2px rgba(52, 137, 255, 0.3);
  }
  :deep(.el-slider__button) {
    transform: rotate(45deg);
    border-radius: 10px 10px 0px 10px;
    --el-slider-button-size: 18px;
  }
}
</style>

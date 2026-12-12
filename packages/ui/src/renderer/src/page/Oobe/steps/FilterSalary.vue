<template>
  <div class="oobe-salary">
    <div class="oobe-card oobe-salary__intro">
      <div class="oobe-salary__intro-title">勾选你愿意投递的计薪方式</div>
      <div class="oobe-salary__intro-desc">
        至少选择一种。未勾选的计薪方式不会被投递；金额可以留空，表示不限。
      </div>
    </div>

    <div class="oobe-salary__list">
      <div
        v-for="option in salaryDefs"
        :key="option.type"
        class="oobe-salary__row"
        :class="{ 'is-selected': isSelected(option.type) }"
      >
        <el-checkbox
          :model-value="isSelected(option.type)"
          class="oobe-salary__check"
          @change="(value) => toggleSalaryType(state, option.type, value === true)"
        >
          <span class="oobe-salary__label">{{ option.label }}</span>
          <span class="oobe-salary__hint">{{ option.hint }}</span>
        </el-checkbox>

        <div class="oobe-salary__range">
          <el-radio-group
            v-if="option.type === 1"
            :model-value="state.salaryCalculateWay"
            size="small"
            class="oobe-salary__way"
            @update:model-value="handleWayChange"
          >
            <el-radio-button :value="1">月薪 K</el-radio-button>
            <el-radio-button :value="2">年包 W</el-radio-button>
          </el-radio-group>

          <div class="oobe-salary__inputs">
            <el-input-number
              :key="`salary-${option.type}-${isSelected(option.type)}`"
              v-model="state.salaryRanges[option.type].low"
              :min="0"
              :max="salaryMax(option.type)"
              :step="option.step"
              :precision="0"
              :disabled="!isSelected(option.type)"
              controls-position="right"
              placeholder="不限"
              class="oobe-salary__input"
              @change="normalizeRange(option.type)"
            >
              <template #prefix>至少</template>
              <template #suffix>{{ salaryUnit(option.type) }}</template>
            </el-input-number>
          </div>
        </div>
      </div>
    </div>

    <div v-if="!state.salaryTypeList.length" class="oobe-inline-error">
      请至少选择一种计薪方式，否则无法进入下一步。
    </div>
    <div v-else class="oobe-salary__summary">将投递：{{ summaryText }}</div>
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { computed } from 'vue'
import { SalaryCalculateWay } from '@geekgeekrun/sqlite-plugin/src/enums'
import {
  OOBE_SALARY_TYPE_DEFS,
  changeSalaryCalculateWay,
  formatSalaryRange,
  getSalaryMax,
  getSalaryUnit,
  isSalaryTypeSelected,
  normalizeSalaryRange,
  toggleSalaryType
} from '../model'
const store = useOobeStore()
const state = store.state!

const salaryDefs = OOBE_SALARY_TYPE_DEFS

const summaryText = computed(() => {
  return state.salaryTypeList
    .map((type) => {
      const def = salaryDefs.find((it) => it.type === type)
      if (!def) return ''
      return `${def.label} ${formatSalaryRange(
        state.salaryRanges[type],
        type,
        state.salaryCalculateWay
      )}`
    })
    .filter(Boolean)
    .join('；')
})

function isSelected(type: number): boolean {
  return isSalaryTypeSelected(state, type)
}

function salaryMax(type: number): number {
  return getSalaryMax(type, state.salaryCalculateWay)
}

function salaryUnit(type: number): string {
  return getSalaryUnit(type, state.salaryCalculateWay)
}

function normalizeRange(type: number): void {
  state.salaryRanges[type] = normalizeSalaryRange(state.salaryRanges[type])
}

function handleWayChange(value: string | number | boolean): void {
  const way =
    Number(value) === SalaryCalculateWay.ANNUAL_PACKAGE
      ? SalaryCalculateWay.ANNUAL_PACKAGE
      : SalaryCalculateWay.MONTH_SALARY
  changeSalaryCalculateWay(state, way)
}
</script>

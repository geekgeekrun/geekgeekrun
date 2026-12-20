<template>
  <div class="oobe-not-suit">
    <div class="oobe-card oobe-not-suit__legend">
      <div class="oobe-not-suit__legend-title">三种处理方式</div>
      <div class="oobe-not-suit__legend-grid">
        <div>
          <b>在 BOSS 上标记不合适</b>
          <span>推荐。BOSS 会推荐新职位来置换它，后续不会再看到。</span>
        </div>
        <div>
          <b>在本地标记</b>
          <span>7 天内再遇到这个职位时直接跳过，不改动 BOSS 上的状态。</span>
        </div>
        <div>
          <b>仅本次运行跳过</b>
          <span>只影响本次运行，不写 BOSS，也不写本地数据库。</span>
        </div>
      </div>
    </div>

    <el-form :model="state.notSuit" class="oobe-not-suit__form">
      <NotSuitStrategyCard :form="state.notSuit" :only="onlyKeys" hide-scope />
    </el-form>

    <div class="oobe-not-suit__note">
      <el-icon><InfoFilled /></el-icon>
      只有在前面的步骤设置过的条件才可配置处理方式；未设置的条件不会参与筛选。
    </div>
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { watchEffect } from 'vue'
import { ElIcon } from 'element-plus'
import { InfoFilled } from '@element-plus/icons-vue'
import { NOT_SUIT_CONFIG_DEFAULTS } from '@geekgeekrun/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs'
import NotSuitStrategyCard from '@renderer/features/filter-authoring/NotSuitStrategyCard.vue'
const store = useOobeStore()
const state = store.state!

/** 只展示手稿中的四类：城市、工作经验、薪资、职位类型。 */
const onlyKeys = ['city', 'workExp', 'salary', 'jobDetail']

watchEffect(() => {
  const form = state.notSuit
  const ranges = state.salaryRanges
  // NotSuitStrategyCard 需要这些条件字段来判断每一行是否可编辑；它们不进入保存载荷。
  form.expectCityList = state.cities
  form.expectWorkExpList = state.workExpList
  form.expectSalaryTypeList = state.salaryTypeList
  form.expectSalaryCalculateWay = state.salaryCalculateWay
  form.expectSalaryLow = ranges[1]?.low ?? null
  form.expectSalaryHigh = null
  form.expectSalaryMonthYuanLow = ranges[2]?.low ?? null
  form.expectSalaryMonthYuanHigh = null
  form.expectSalaryWeekYuanLow = ranges[3]?.low ?? null
  form.expectSalaryWeekYuanHigh = null
  form.expectSalaryDayYuanLow = ranges[4]?.low ?? null
  form.expectSalaryDayYuanHigh = null
  form.expectSalaryHourYuanLow = ranges[5]?.low ?? null
  form.expectSalaryHourYuanHigh = null
  form.expectJobTypeRegExpStr = state.jobTypeRegExp
  form.expectJobNameRegExpStr = ''
  form.expectJobDescRegExpStr = ''
  form.blockCompanyNameRegExpStr = ''
  form.markAsNotActiveSelectedTimeRange = 0
  // 向导不暴露「标记不合适针对的职位范围」，固定使用默认范围。
  form.strategyScopeOptionWhenMarkJobCityNotMatch =
    NOT_SUIT_CONFIG_DEFAULTS.strategyScopeOptionWhenMarkJobCityNotMatch
  form.strategyScopeOptionWhenMarkSalaryNotMatch =
    NOT_SUIT_CONFIG_DEFAULTS.strategyScopeOptionWhenMarkSalaryNotMatch
  form.strategyScopeOptionWhenMarkJobWorkExpNotMatch =
    NOT_SUIT_CONFIG_DEFAULTS.strategyScopeOptionWhenMarkJobWorkExpNotMatch
})
</script>

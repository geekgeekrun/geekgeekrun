<template>
  <div class="oobe-search">
    <template v-if="state.searchView === 'question'">
      <div class="oobe-search__choices">
        <button
          type="button"
          class="oobe-search__choice-button"
          data-testid="oobe-search-setup"
          :disabled="submitting"
          @click="selectYes"
        >
          <span class="oobe-search__choice-index">1</span>
          <span class="oobe-search__choice-text"
            >是的，BOSS直聘推荐的职位和我的求职期望无关，我期望设置搜索条件来更准确地搜索职位</span
          >
          <el-icon class="oobe-search__choice-arrow"><ArrowRight /></el-icon>
        </button>
        <button
          type="button"
          class="oobe-search__choice-button"
          data-testid="oobe-search-skip"
          :disabled="submitting"
          @click="selectNo"
        >
          <span class="oobe-search__choice-index">2</span>
          <span class="oobe-search__choice-text"
            >我暂时没有遇上这种情况，目前推荐的职位依然正常符合我的求职期望</span
          >
          <el-icon v-if="submitting" class="is-loading oobe-search__choice-arrow"
            ><Loading
          /></el-icon>
          <el-icon v-else class="oobe-search__choice-arrow"><ArrowRight /></el-icon>
        </button>
      </div>
    </template>

    <template v-else>
      <div class="oobe-search__toolbar">
        <el-tooltip
          :disabled="canUseLlm"
          content="需要先选择使用大模型并完成配置"
          placement="top"
        >
          <span>
            <el-button
              class="oobe-btn oobe-btn--soft"
              :disabled="!canUseLlm || generatingSearchConditions"
              :loading="generatingSearchConditions"
              data-testid="oobe-generate-search-conditions"
              @click="generateSearchConditions"
            >
              <el-icon v-if="!generatingSearchConditions"><MagicStick /></el-icon>
              通过筛选条件生成搜索条件
            </el-button>
          </span>
        </el-tooltip>
      </div>
      <div class="oobe-card oobe-search__form">
        <div class="oobe-search__form-head">
          <span>你想投递BOSS直聘上哪些列表里的职位？</span>
          <el-tooltip effect="light" placement="bottom-start" popper-class="oobe-help-popper">
            <template #content>
              <img class="oobe-help-image" :src="introOfJobSourceUrl" alt="" />
            </template>
            <el-button
              link
              type="primary"
              class="oobe-search__help"
              data-testid="oobe-job-source-help"
            >
              <el-icon><QuestionFilled /></el-icon>
              下方展示的各条目与BOSS直聘界面对应关系是怎样的？
            </el-button>
          </el-tooltip>
        </div>
        <div class="oobe-search__form-hint">
          拖放条目前方的手柄以调整职位列表查找顺序；点击条目前方的开关以启用/禁用对应的职位列表
        </div>
        <JobSourceDragOrderer v-model="state.jobSourceList" />
        <div class="oobe-search__form-note">
          「通过搜索找到的职位」需要先添加关键词才能启用；不设置任何条目时只投递「根据设置的求职期望推荐的职位」。
        </div>
      </div>

      <div class="oobe-card oobe-search__static">
        <div class="oobe-search__static-head">
          <span>你希望BOSS直聘为你筛选出什么样的职位？</span>
          <el-tooltip effect="light" placement="bottom-start" popper-class="oobe-help-popper">
            <template #content>
              <ul class="oobe-help-list">
                <li>
                  这个配置决定了下面列表中会展示哪些职位。查找职位时，会在BOSS直聘页面上自动组合下方设置的筛选条件。对应UI：<br />
                  <img
                    class="oobe-help-image oobe-help-image--static"
                    :src="introOfJobFilterAutoChangeUrl"
                    alt=""
                  />
                </li>
                <li class="oobe-help-warning">
                  建议不要筛选过多条件，否则最终组合数会成为一个很大的数字。这将在当前职位中尝试太多筛选条件，不能及时进入下一个职位，且会增加命中风控的概率
                </li>
              </ul>
            </template>
            <el-button
              link
              type="primary"
              class="oobe-search__help"
              data-testid="oobe-static-combine-help"
            >
              <el-icon><QuestionFilled /></el-icon>
              这个配置是如何工作的？
            </el-button>
          </el-tooltip>
        </div>
        <div class="oobe-search__static-mode">筛选条件遍历方式：使用固定组合条件进行遍历</div>
        <StaticCombineBossRecommendFilter
          v-model="state.staticCombineRecommendJobFilterConditions"
          class="oobe-search__static-filter"
        />
        <div class="oobe-search__static-count">
          当前组合条件数：{{ staticCombineCount.toLocaleString() }}
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useOobeStore } from '../store'
import { ElIcon, ElMessage } from 'element-plus'
import { ArrowRight, Loading, MagicStick, QuestionFilled } from '@element-plus/icons-vue'
import JobSourceDragOrderer from '@renderer/features/JobSourceDragOrderer/index.vue'
import StaticCombineBossRecommendFilter from '@renderer/features/StaticCombineBossRecommendFilter/index.vue'
import introOfJobSourceUrl from '@renderer/page/MainLayout/resources/intro-of-job-source.png'
import introOfJobFilterAutoChangeUrl from '@renderer/page/MainLayout/resources/intro-of-job-filter-auto-change.png'
import { formatStaticCombineFilters } from '@geekgeekrun/geek-auto-start-chat-with-boss/combineCalculator.mjs'
import { formatJobSourceConfigToFormValue } from '@renderer/features/JobSourceDragOrderer/job-source-model'
import { isSameSearchConditions } from '@renderer/features/JobSourceDragOrderer/search-conditions'
import { saveSearchHistorySnapshot } from '@renderer/features/filter-authoring/filter-assets'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import { classifySearchConditionsGenerateError } from '@renderer/features/filter-authoring/explanation-error'
import { summarizeSearchConditionGeneration } from '@renderer/features/filter-authoring/search-condition-analytics'
import {
  ANALYTICS_SCENES,
  SEARCH_AUTHORING_ANALYTICS_EVENTS
} from '../../../../../common/analyticsEvents'
import {
  buildOobeFilterPayload,
  buildOobePromptForm,
  buildOobeSearchConditionsSnapshot,
  setSearchIntent,
  syncStaticConditionsFromCities,
  toIpcPlain
} from '../model'
import { oobeGtag } from '../analytics'
const store = useOobeStore()
const state = store.state!
const emit = defineEmits<{ advance: [] }>()

const submitting = ref(false)
const generatingSearchConditions = ref(false)
const canUseLlm = computed(() => state.llmIntent === 'yes' && state.llmConfigured)

function reportSearchConditionGeneration(name: string, params: Record<string, unknown> = {}) {
  return baseGtagRenderer(name, {
    scene: ANALYTICS_SCENES.filterAuthoring,
    surface: 'oobe_search',
    ...params
  })
}

type SearchConditionGenerationResult = {
  jobSourceList: Record<string, unknown>[]
  staticCombineRecommendJobFilterConditions: Record<string, unknown>[]
  combineRecommendJobFilterType: number
  errors: string[]
}

function applyGeneratedSearchConditions(result: SearchConditionGenerationResult): void {
  state.jobSourceList = formatJobSourceConfigToFormValue(
    result.jobSourceList as Parameters<typeof formatJobSourceConfigToFormValue>[0]
  )
  state.staticCombineRecommendJobFilterConditions = (
    result.staticCombineRecommendJobFilterConditions ?? []
  ).map((row) => {
    const source = (row ?? {}) as Record<string, unknown>
    const toNumberOrNull = (value: unknown) =>
      typeof value === 'number' && Number.isFinite(value) ? value : null
    return {
      city: typeof source.city === 'string' && source.city ? source.city : null,
      salary: toNumberOrNull(source.salary),
      experience: toNumberOrNull(source.experience),
      degree: toNumberOrNull(source.degree),
      industry: toNumberOrNull(source.industry),
      scale: toNumberOrNull(source.scale)
    }
  })
  // 生成结果视为用户已编辑，避免返回再进入时被按城市自动生成的条件覆盖。
  state.staticConditionsSourceCities = []
}

async function generateSearchConditions(): Promise<void> {
  if (!canUseLlm.value || generatingSearchConditions.value) return
  reportSearchConditionGeneration(
    SEARCH_AUTHORING_ANALYTICS_EVENTS.searchConditionsGenerateRequested
  )
  generatingSearchConditions.value = true
  const startedAt = Date.now()
  try {
    const form = toIpcPlain(buildOobePromptForm(state))
    const result = await window.api.filterAuthoring.generateSearchConditions({ form })
    applyGeneratedSearchConditions(result)
    reportSearchConditionGeneration(
      SEARCH_AUTHORING_ANALYTICS_EVENTS.searchConditionsGenerateFinished,
      {
        duration_ms: Math.max(0, Date.now() - startedAt),
        ...summarizeSearchConditionGeneration(result)
      }
    )
    if (result.errors?.length) {
      const detail =
        result.errors.length > 3
          ? `${result.errors.slice(0, 3).join('；')} 等 ${result.errors.length} 项`
          : result.errors.join('；')
      ElMessage.warning({
        message: `已生成搜索条件，部分内容被忽略：${detail}`,
        duration: 8000,
        grouping: true
      })
    } else {
      ElMessage.success({ message: '已生成搜索条件', grouping: true })
    }
  } catch (err) {
    reportSearchConditionGeneration(
      SEARCH_AUTHORING_ANALYTICS_EVENTS.searchConditionsGenerateFailed,
      {
        duration_ms: Math.max(0, Date.now() - startedAt),
        error_code: classifySearchConditionsGenerateError(err)
      }
    )
    ElMessage.error({
      message: `生成搜索条件失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true,
      duration: 8000
    })
  } finally {
    generatingSearchConditions.value = false
  }
}

/**
 * 搜索条件收尾：最终生效的搜索条件与覆盖前旧快照不同时，把旧快照写入历史。
 * 写入失败只记日志（saveSearchHistorySnapshot 内部吞掉），不阻断保存/完成。
 */
async function savePreviousSearchHistoryIfChanged(): Promise<void> {
  const previous = state.previousSearchConditions
  if (!previous) return
  const finalSnapshot = buildOobeSearchConditionsSnapshot(state)
  if (isSameSearchConditions(previous, finalSnapshot)) return
  await saveSearchHistorySnapshot(previous)
}

const staticCombineCount = computed(
  () =>
    formatStaticCombineFilters(state.staticCombineRecommendJobFilterConditions).filter(Boolean)
      .length
)

/** 选项 1：切到职位来源列表视图，不保存、不前进；按已选城市预填固定组合条件。 */
function selectYes(): void {
  if (submitting.value) return
  setSearchIntent(state, 'yes')
  oobeGtag('oobe_search_intent_selected', { intent: 'setup' })
  syncStaticConditionsFromCities(state)
  state.searchView = 'form'
}

/** 选项 2：不设置搜索条件，写入完成标志后直接进入完成页。 */
async function selectNo(): Promise<void> {
  if (submitting.value) return
  setSearchIntent(state, 'no')
  oobeGtag('oobe_search_intent_selected', { intent: 'skip' })
  submitting.value = true
  try {
    await savePreviousSearchHistoryIfChanged()
    await window.api.oobe.complete()
    emit('advance')
  } catch (err) {
    ElMessage.error({
      message: `完成向导失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true
    })
  } finally {
    submitting.value = false
  }
}

async function beforeNext(): Promise<boolean> {
  try {
    // 列表视图：把职位来源列表与其余配置一起整体保存，再写完成标志。
    const payload = toIpcPlain(buildOobeFilterPayload(state))
    await savePreviousSearchHistoryIfChanged()
    await window.api.oobe.saveCompleteConfig(payload)
    oobeGtag('oobe_config_saved', {
      screen_key: 'search',
      match_type: state.matchType,
      llm_intent: state.llmIntent ?? 'unset'
    })
    await window.api.oobe.complete()
    ElMessage.success({ message: '配置已保存，祝你求职顺利！', grouping: true })
    return true
  } catch (err) {
    oobeGtag('oobe_config_save_failed', {
      screen_key: 'search',
      error_code: 'write_failed'
    })
    ElMessage.error({
      message: `保存配置失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true,
      duration: 8000
    })
    return false
  }
}

defineExpose({ beforeNext })
</script>

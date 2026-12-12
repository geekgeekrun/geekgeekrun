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
import { ArrowRight, Loading, QuestionFilled } from '@element-plus/icons-vue'
import JobSourceDragOrderer from '@renderer/features/JobSourceDragOrderer/index.vue'
import StaticCombineBossRecommendFilter from '@renderer/features/StaticCombineBossRecommendFilter/index.vue'
import introOfJobSourceUrl from '@renderer/page/MainLayout/resources/intro-of-job-source.png'
import introOfJobFilterAutoChangeUrl from '@renderer/page/MainLayout/resources/intro-of-job-filter-auto-change.png'
import { formatStaticCombineFilters } from '@geekgeekrun/geek-auto-start-chat-with-boss/combineCalculator.mjs'
import {
  buildOobeFilterPayload,
  setSearchIntent,
  syncStaticConditionsFromCities,
  toIpcPlain
} from '../model'
const store = useOobeStore()
const state = store.state!
const emit = defineEmits<{ advance: [] }>()

const submitting = ref(false)

const staticCombineCount = computed(
  () =>
    formatStaticCombineFilters(state.staticCombineRecommendJobFilterConditions).filter(Boolean)
      .length
)

/** 选项 1：切到职位来源列表视图，不保存、不前进；按已选城市预填固定组合条件。 */
function selectYes(): void {
  if (submitting.value) return
  setSearchIntent(state, 'yes')
  syncStaticConditionsFromCities(state)
  state.searchView = 'form'
}

/** 选项 2：不设置搜索条件，写入完成标志后直接进入完成页。 */
async function selectNo(): Promise<void> {
  if (submitting.value) return
  setSearchIntent(state, 'no')
  submitting.value = true
  try {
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
    await window.api.oobe.saveCompleteConfig(payload)
    await window.api.oobe.complete()
    ElMessage.success({ message: '配置已保存，祝你求职顺利！', grouping: true })
    return true
  } catch (err) {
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

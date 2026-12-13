<template>
  <div class="oobe-match-mode">
    <div class="oobe-match-mode__choices">
      <OobeChoiceCard
        title="字符串 / 正则表达式匹配"
        description="按职位名称、类型、描述的正则条件判断。速度快、不消耗模型额度，适合条件明确的求职方向。"
        :selected="state.matchType === 'regex'"
        @select="select('regex')"
      >
        <template #icon
          ><el-icon><Search /></el-icon
        ></template>
      </OobeChoiceCard>

      <OobeChoiceCard
        title="使用大模型匹配"
        description="把职位内容交给大模型判断，更懂语义，能减少“抠字眼”造成的误判。需要已配置模型，并会消耗模型额度。"
        :selected="state.matchType === 'ai'"
        :disabled="!llmAvailable"
        :badge="!llmAvailable ? '需先配置大模型' : 'AI'"
        @select="select('ai')"
      >
        <template #icon
          ><el-icon><MagicStick /></el-icon
        ></template>
      </OobeChoiceCard>
    </div>

    <div class="oobe-card oobe-match-mode__detail">
      <template v-if="state.matchType === 'ai'">
        <div class="oobe-match-mode__detail-title">
          <el-icon><MagicStick /></el-icon>
          AI 匹配会怎样工作？
        </div>
        <ul>
          <li>确认页会根据你的城市、经验、薪资、职位类型与不合适处理，生成一份筛选 Prompt。</li>
          <li>你可以在确认页检查、修改 Prompt，再保存。</li>
          <li>运行时由大模型逐条判断职位是否匹配，并给出理由。</li>
        </ul>
      </template>
      <template v-else>
        <div class="oobe-match-mode__detail-title">
          <el-icon><Search /></el-icon>
          字符串 / 正则匹配会怎样工作？
        </div>
        <ul>
          <li>按照职位名称、类型、描述的正则条件判断，速度快，不依赖网络与模型。</li>
          <li>条件越精确，越不容易误投；但写得太窄也可能错过合适的职位。</li>
          <li>保存后仍可在主面板中切换到 AI 匹配。</li>
        </ul>
      </template>
    </div>

    <div v-if="!llmAvailable" class="oobe-match-mode__hint">
      目前没有可用的大模型配置，所以「使用大模型匹配」不可选。你可以返回第 5
      步选择使用大模型并完成配置。
    </div>
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { computed } from 'vue'
import { ElIcon } from 'element-plus'
import { MagicStick, Search } from '@element-plus/icons-vue'
import OobeChoiceCard from '../components/OobeChoiceCard.vue'
import { setMatchType, type OobeMatchType } from '../model'
const store = useOobeStore()
const state = store.state!

const llmAvailable = computed(() => state.llmIntent === 'yes' && state.llmConfigured)

function select(matchType: OobeMatchType): void {
  setMatchType(state, matchType)
}
</script>

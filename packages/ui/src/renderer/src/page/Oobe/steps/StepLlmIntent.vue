<template>
  <div class="oobe-llm-intent">
    <div class="oobe-card oobe-llm-intent__benefits">
      <div class="oobe-llm-intent__benefits-title">开启大模型后，本程序可以：</div>
      <div class="oobe-llm-intent__benefit">
        <span class="oobe-llm-intent__num">1</span>
        <span>
          <b>充分理解职位内容，给出 AI 见解</b>
          <small>不再只靠字面匹配，减少“抠字眼”造成的误判。</small>
        </span>
      </div>
      <div class="oobe-llm-intent__benefit">
        <span class="oobe-llm-intent__num">2</span>
        <span>
          <b>解读筛选条件，排查运行问题</b>
          <small>配置完成后，可以让 AI 复核你的条件是否合理。</small>
        </span>
      </div>
      <div class="oobe-llm-intent__benefit">
        <span class="oobe-llm-intent__num">3</span>
        <span>
          <b>在沟通中生成更自然的内容</b>
          <small>已读不回自动复聊等功能，也可以借助大模型生成消息。</small>
        </span>
      </div>
    </div>

    <div class="oobe-llm-intent__choices">
      <OobeChoiceCard
        title="暂不使用大模型"
        description="只使用字符串/正则匹配。速度快、不消耗模型额度，配置也更简单。"
        :selected="state.llmIntent === 'no'"
        @select="selectNo"
      >
        <template #icon
          ><el-icon><SwitchButton /></el-icon
        ></template>
      </OobeChoiceCard>
      <OobeChoiceCard
        title="是的，我要配置大模型"
        description="填写一个兼容 OpenAI SDK 的服务商即可。稍后也可以在主面板中调整。"
        :badge="state.llmConfigured ? '已检测到可用配置' : ''"
        :selected="state.llmIntent === 'yes'"
        @select="selectYes"
      >
        <template #icon
          ><el-icon><MagicStick /></el-icon
        ></template>
      </OobeChoiceCard>
    </div>

    <div class="oobe-llm-intent__note">
      暂不使用不会删除你已有的模型配置；之后可以在「全局设置 → 配置大语言模型」中随时开启。
    </div>
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { ElIcon } from 'element-plus'
import { MagicStick, SwitchButton } from '@element-plus/icons-vue'
import OobeChoiceCard from '../components/OobeChoiceCard.vue'
import { setLlmIntent } from '../model'
import { oobeGtag } from '../analytics'
const store = useOobeStore()
const state = store.state!

function selectNo(): void {
  setLlmIntent(state, 'no')
  oobeGtag('oobe_llm_intent_selected', { intent: 'no' })
}

function selectYes(): void {
  setLlmIntent(state, 'yes')
  oobeGtag('oobe_llm_intent_selected', { intent: 'yes' })
}
</script>

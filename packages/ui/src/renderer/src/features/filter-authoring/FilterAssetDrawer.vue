<template>
  <el-drawer
    :model-value="modelValue"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :title="drawerTitle"
    direction="rtl"
    size="560px"
    append-to-body
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
  >
    <!-- destroy-on-close：每次打开都重新挂载列表，由 FilterAssetList 的 onMounted 重新拉取最新数据 -->
    <!-- key：关闭动画期间内容还没销毁就换了 scope/kind 的话，也要重新挂载并重新拉取 -->
    <FilterAssetList
      :key="`${scope}:${kind}`"
      :scope="scope"
      :kind="kind"
      :title="listTitle"
      fill
      @use="handleUse"
    />
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import type { FilterAsset, FilterAssetKind, FilterLibraryScope } from '@geekgeekrun/client-sdk'
import FilterAssetList from './FilterAssetList.vue'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import {
  ANALYTICS_SCENES,
  FILTER_AUTHORING_ANALYTICS_EVENTS
} from '../../../../common/analyticsEvents'

/**
 * 历史记录 / 收藏的抽屉。
 *
 * 展示哪一类内容由调用方传入的 kind 决定：字符串/正则匹配 → 正则历史/收藏，
 * AI 匹配 → Prompt 历史/收藏，搜索条件 → 搜索条件历史/收藏。抽屉本身不判断模式，
 * 也不碰表单——回填交给 `use` 事件。
 */
const props = defineProps<{
  modelValue: boolean
  scope: FilterLibraryScope
  kind: FilterAssetKind
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  use: [asset: FilterAsset]
}>()

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    baseGtagRenderer(FILTER_AUTHORING_ANALYTICS_EVENTS.assetDrawerOpened, {
      scene: ANALYTICS_SCENES.filterAuthoring,
      scope: props.scope,
      kind: props.kind
    })
  },
  { immediate: true }
)

const LIST_TITLES: Record<FilterAssetKind, Record<FilterLibraryScope, string>> = {
  regex: { history: '历史字符串/正则', favorite: '收藏的字符串/正则' },
  prompt: { history: 'Prompt 历史', favorite: '收藏的 Prompt' },
  search: { history: '搜索条件历史', favorite: '收藏的搜索条件' }
}

const KIND_TITLES: Record<FilterAssetKind, string> = {
  regex: '字符串/正则匹配',
  prompt: 'AI匹配',
  search: '搜索条件'
}

const drawerTitle = computed(
  () => `${props.scope === 'history' ? '历史记录' : '收藏'} · ${KIND_TITLES[props.kind]}`
)
const listTitle = computed(() => LIST_TITLES[props.kind][props.scope])

/** 回填后表单在抽屉遮罩后面，关掉抽屉才看得见填进去了什么。 */
function handleUse(asset: FilterAsset) {
  emit('use', asset)
  emit('update:modelValue', false)
}
</script>

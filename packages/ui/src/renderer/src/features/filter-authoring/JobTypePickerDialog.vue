<template>
  <el-dialog
    :model-value="modelValue"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    title="从 BOSS 职位类型生成正则"
    width="760px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div font-size-12px class="color-#999" line-height-1.6em mb8px>
      选项来自 BOSS 官方职位类型枚举：勾选一级/二级分类会连同其下所有子类型一起生成；
      同名职位类型只保留一次。
    </div>
    <div flex gap8px mb8px>
      <el-input v-model="keyword" placeholder="搜索职位类型，如 Java、后端开发" clearable />
      <el-button :disabled="!selectedNames.length" @click="clearSelection">清空选择</el-button>
    </div>
    <div class="job-type-picker__tree">
      <el-tree
        ref="treeRef"
        :data="tree"
        node-key="__pickerKey"
        show-checkbox
        :props="treeProps"
        :default-expanded-keys="defaultExpandedKeys"
        :expand-on-click-node="false"
        :filter-node-method="filterNode"
        @check="refreshSelected"
      />
    </div>
    <div mt10px flex items-center gap8px font-size-12px>
      <span>
        已选 <b>{{ selectedNames.length }}</b> 个职位类型<span v-if="selectedNames.length"
          >（含子类型）</span
        >
      </span>
      <span class="color-#999">正则会在应用后写入“职位类型正则”输入框</span>
    </div>
    <el-input
      :model-value="previewPattern"
      type="textarea"
      readonly
      :autosize="{ minRows: 3, maxRows: 6 }"
      placeholder="勾选职位类型后在这里预览生成的正则"
      mt6px
    />
    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :disabled="!previewPattern" @click="apply">
        应用到职位类型正则
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ElTree } from 'element-plus'
import {
  BOSS_POSITION_TYPES,
  buildJobTypeRegExpFromNames
} from '@geekgeekrun/geek-auto-start-chat-with-boss/boss-position-types.mjs'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import {
  ANALYTICS_SCENES,
  FILTER_AUTHORING_ANALYTICS_EVENTS
} from '../../../../common/analyticsEvents'

function report(name: string, params: Record<string, unknown> = {}): void {
  baseGtagRenderer(name, { scene: ANALYTICS_SCENES.filterAuthoring, ...params })
}

interface BossPositionTypeNode {
  code: number
  name: string
  subLevelModelList?: BossPositionTypeNode[]
}

interface PickerNode {
  code: number
  name: string
  /** BOSS 数据里 code 会跨分类复用，el-tree 的 node-key 必须用这份唯一键。 */
  __pickerKey: number
  subLevelModelList?: PickerNode[]
}

let pickerKeySeed = 0

function nextPickerKey() {
  pickerKeySeed += 1
  return pickerKeySeed
}

function withPickerKeys(nodes: BossPositionTypeNode[]): PickerNode[] {
  return nodes.map((node) => {
    const pickerNode: PickerNode = {
      code: node.code,
      name: node.name,
      __pickerKey: nextPickerKey()
    }
    if (node.subLevelModelList) {
      pickerNode.subLevelModelList = withPickerKeys(node.subLevelModelList)
    }
    return pickerNode
  })
}

const props = withDefaults(
  defineProps<{ modelValue: boolean; surface?: 'config' | 'oobe' }>(),
  { modelValue: false, surface: 'config' }
)
const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  /** 第二个参数是所选名称（含展开的子类型），供 OOBE 展示；既有调用方忽略即可。 */
  (event: 'apply', pattern: string, names: string[]): void
}>()

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) {
      report(FILTER_AUTHORING_ANALYTICS_EVENTS.jobTypePickerOpened, { surface: props.surface })
    }
  },
  { immediate: true }
)

// el-tree 会给每个节点数据挂 `$treeNodeId` 等内部字段；枚举数据是冻结的，
// 必须传一份可写的副本，否则渲染时抛 “object is not extensible”。
const tree = withPickerKeys(
  JSON.parse(JSON.stringify(BOSS_POSITION_TYPES)) as BossPositionTypeNode[]
)
const treeProps = { label: 'name', children: 'subLevelModelList' }
const defaultExpandedKeys = tree.map((node) => node.__pickerKey)

const treeRef = ref<InstanceType<typeof ElTree>>()
const keyword = ref('')
const selectedNames = ref<string[]>([])

const previewPattern = computed(() => buildJobTypeRegExpFromNames(selectedNames.value))

function filterNode(value: string, data: BossPositionTypeNode) {
  const needle = String(value ?? '')
    .trim()
    .toLowerCase()
  if (!needle) return true
  return data.name.toLowerCase().includes(needle)
}

/**
 * el-tree 的 filter 只负责“可见”，不会自动展开到命中节点；
 * 这里按命中项把祖先链展开，避免用户搜到结果却仍要点很多次。
 */
function expandMatchingBranches(value: string) {
  const needle = String(value ?? '')
    .trim()
    .toLowerCase()
  if (!needle) return
  const keysToExpand = new Set<number>()
  const walk = (nodes: PickerNode[], ancestors: number[]) => {
    for (const node of nodes) {
      const matched = node.name.toLowerCase().includes(needle)
      if (matched) {
        for (const key of ancestors) keysToExpand.add(key)
        keysToExpand.add(node.__pickerKey)
      }
      if (node.subLevelModelList) {
        walk(node.subLevelModelList, [...ancestors, node.__pickerKey])
      }
    }
  }
  walk(tree, [])
  for (const key of keysToExpand) treeRef.value?.getNode(key)?.expand()
}

watch(keyword, (value) => {
  treeRef.value?.filter(value)
  void nextTick(() => expandMatchingBranches(value))
})

function namesFromNodes(nodes: unknown[]): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  const walk = (list: unknown[]) => {
    for (const raw of list) {
      const node = raw as { data?: unknown; name?: unknown; subLevelModelList?: unknown }
      const data = (node?.data ?? node) as BossPositionTypeNode | undefined
      if (!data) continue
      const name = typeof data.name === 'string' ? data.name.trim() : ''
      if (name) {
        const key = name.toLowerCase()
        if (!seen.has(key)) {
          seen.add(key)
          names.push(name)
        }
      }
      if (Array.isArray(data.subLevelModelList)) walk(data.subLevelModelList)
    }
  }
  walk(nodes)
  return names
}

function refreshSelected() {
  const checked = treeRef.value?.getCheckedNodes(false, false) ?? []
  selectedNames.value = namesFromNodes(checked)
}

function clearSelection() {
  treeRef.value?.setCheckedKeys([])
  selectedNames.value = []
  report(FILTER_AUTHORING_ANALYTICS_EVENTS.jobTypePickerCleared, { surface: props.surface })
}

function apply() {
  if (!previewPattern.value) return
  report(FILTER_AUTHORING_ANALYTICS_EVENTS.jobTypePickerApplied, {
    surface: props.surface,
    selected_count: selectedNames.value.length
  })
  emit('apply', previewPattern.value, [...selectedNames.value])
  emit('update:modelValue', false)
}

defineExpose({ selectedNames, previewPattern, refreshSelected, clearSelection, filterNode })
</script>

<style scoped>
.job-type-picker__tree {
  height: 340px;
  overflow: auto;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  padding: 4px;
}
</style>

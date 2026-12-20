<template>
  <div class="filter-asset-list" :class="{ 'is-fill': fill }" v-loading="loading">
    <div class="filter-asset-list__header">
      <span font-size-13px>{{ title }}</span>
      <el-button link size="small" @click="reload">刷新</el-button>
    </div>
    <div v-if="!loading && !assets.length" class="filter-asset-list__empty">暂无记录</div>
    <div v-for="asset in assets" :key="asset.id" class="filter-asset-list__item">
      <div class="filter-asset-list__content">
        <div v-if="kind === 'prompt'" class="filter-asset-list__summary">
          {{ String(asset.content) }}
        </div>
        <div v-else-if="kind === 'search'" class="filter-asset-list__summary">
          <span
            v-for="entry in searchSummary(asset)"
            :key="entry.label"
            class="filter-asset-list__field"
          >
            <b>{{ entry.label }}</b>：{{ entry.value }}
          </span>
        </div>
        <div v-else class="filter-asset-list__summary">
          <span v-for="(value, key) in summary(asset)" :key="key" class="filter-asset-list__field">
            <b>{{ fieldLabel(String(key)) }}</b>：{{ value }}
          </span>
        </div>
        <div class="filter-asset-list__time">{{ formatTime(asset.lastUsedAt) }}</div>
      </div>
      <div class="filter-asset-list__actions">
        <el-button link type="primary" size="small" @click="handleUse(asset)">回填</el-button>
        <el-button
          v-if="scope === 'history'"
          link
          type="primary"
          size="small"
          @click="handleFavorite(asset)"
          >收藏</el-button
        >
        <el-button link type="danger" size="small" @click="handleDelete(asset)">{{
          scope === 'history' ? '删除历史' : '取消收藏'
        }}</el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FilterAsset, FilterAssetKind, FilterLibraryScope } from '@geekgeekrun/client-sdk'
import {
  deleteFilterAsset,
  listFilterAssets,
  saveFilterAsset,
  useFilterAsset
} from './filter-assets'
import { describeSearchConditionsSnapshot } from '../JobSourceDragOrderer/search-conditions'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import {
  ANALYTICS_SCENES,
  FILTER_AUTHORING_ANALYTICS_EVENTS
} from '../../../../common/analyticsEvents'

function report(name: string, params: Record<string, unknown> = {}): void {
  baseGtagRenderer(name, { scene: ANALYTICS_SCENES.filterAuthoring, ...params })
}

const props = defineProps<{
  scope: FilterLibraryScope
  kind: FilterAssetKind
  title: string
  /** 放进抽屉这类自带滚动的容器时用：去掉边框与内部限高，由容器负责滚动 */
  fill?: boolean
}>()

const emit = defineEmits<{
  use: [asset: FilterAsset]
}>()

const FIELD_LABELS: Record<string, string> = {
  expectJobNameRegExpStr: '职位名称',
  expectJobTypeRegExpStr: '职位类型',
  expectJobDescRegExpStr: '职位描述',
  blockCompanyNameRegExpStr: '屏蔽公司',
  expectCityList: '城市',
  expectWorkExpList: '经验',
  expectSalaryLow: '薪资下限',
  expectSalaryHigh: '薪资上限'
}

const assets = ref<FilterAsset[]>([])
const loading = ref(false)

function fieldLabel(key: string) {
  return FIELD_LABELS[key] ?? key
}

function summary(asset: FilterAsset): Record<string, string> {
  const content =
    asset.content && typeof asset.content === 'object' && !Array.isArray(asset.content)
      ? (asset.content as Record<string, unknown>)
      : {}
  return Object.fromEntries(
    Object.entries(content).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.join('、') : String(value)
    ])
  )
}

function searchSummary(asset: FilterAsset) {
  return describeSearchConditionsSnapshot(asset.content)
}

function formatTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString()
}

async function reload() {
  loading.value = true
  try {
    assets.value = await listFilterAssets(props.scope, props.kind)
  } catch (err) {
    ElMessage.warning(err instanceof Error ? err.message : '历史记录加载失败')
  } finally {
    loading.value = false
  }
}

async function handleUse(asset: FilterAsset) {
  try {
    const updated = await useFilterAsset(props.scope, asset.id)
    emit('use', updated)
    report(FILTER_AUTHORING_ANALYTICS_EVENTS.assetUsed, {
      scope: props.scope,
      kind: props.kind
    })
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '回填失败')
  }
}

async function handleFavorite(asset: FilterAsset) {
  try {
    await saveFilterAsset('favorite', props.kind, asset.content)
    report(FILTER_AUTHORING_ANALYTICS_EVENTS.assetFavorited, { kind: props.kind })
    ElMessage.success('已收藏')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '收藏失败')
  }
}

async function handleDelete(asset: FilterAsset) {
  try {
    await ElMessageBox.confirm(
      props.scope === 'history' ? '删除这条历史记录？' : '取消收藏这条记录？',
      '确认',
      {
        type: 'warning',
        closeOnClickModal: false,
        closeOnPressEscape: false
      }
    )
  } catch {
    return
  }
  try {
    await deleteFilterAsset(props.scope, asset.id)
    await reload()
    report(FILTER_AUTHORING_ANALYTICS_EVENTS.assetDeleted, {
      scope: props.scope,
      kind: props.kind
    })
    ElMessage.success('已删除')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

onMounted(reload)
defineExpose({ reload })
</script>

<style scoped>
.filter-asset-list {
  border: 1px solid #ebeef5;
  border-radius: 6px;
  padding: 8px 10px;
  margin-top: 8px;
  max-height: 240px;
  overflow: auto;
}
.filter-asset-list.is-fill {
  max-height: none;
  overflow: visible;
  border: none;
  padding: 0;
  margin-top: 0;
}
.filter-asset-list__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}
.filter-asset-list__empty {
  color: #999;
  font-size: 12px;
  padding: 6px 0;
}
.filter-asset-list__item {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 0;
  border-top: 1px dashed #eee;
}
.filter-asset-list__content {
  min-width: 0;
  flex: 1;
}
.filter-asset-list__summary {
  font-size: 12px;
  white-space: pre-wrap;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
}
.filter-asset-list__field {
  margin-right: 10px;
}
.filter-asset-list__time {
  color: #999;
  font-size: 11px;
  margin-top: 2px;
}
.filter-asset-list__actions {
  flex-shrink: 0;
  display: flex;
  align-items: flex-start;
}
</style>

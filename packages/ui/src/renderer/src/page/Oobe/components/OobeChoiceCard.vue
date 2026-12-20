<template>
  <button
    type="button"
    class="oobe-choice"
    :class="{ 'is-selected': selected, 'is-disabled': disabled }"
    :disabled="disabled"
    :aria-pressed="selected"
    @click="emit('select')"
  >
    <span class="oobe-choice__icon">
      <slot name="icon" />
    </span>
    <span class="oobe-choice__content">
      <span class="oobe-choice__title">
        {{ title }}
        <span v-if="badge" class="oobe-choice__badge">{{ badge }}</span>
      </span>
      <span class="oobe-choice__desc">{{ description }}</span>
    </span>
    <span class="oobe-choice__check" aria-hidden="true">
      <el-icon v-if="selected"><Check /></el-icon>
    </span>
  </button>
</template>

<script setup lang="ts">
import { ElIcon } from 'element-plus'
import { Check } from '@element-plus/icons-vue'

defineProps<{
  title: string
  description: string
  selected?: boolean
  disabled?: boolean
  badge?: string
}>()

const emit = defineEmits<{ select: [] }>()
</script>

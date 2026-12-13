<template>
  <div class="oobe-filter">
    <section class="oobe-card">
      <div class="oobe-filter__head">
        <div>
          <h3>你期望在哪座城市工作？</h3>
          <p>可多选；不选择表示不限工作地。</p>
        </div>
      </div>
      <CityChooser v-model="state.cities">
        <template #default="{ modelValue, showDialog, clearValue }">
          <div v-if="modelValue?.length" class="oobe-tag-list">
            <el-tag v-for="city in modelValue" :key="city" effect="plain">{{ city }}</el-tag>
          </div>
          <div v-else class="oobe-filter__empty">当前未选择城市，将不限工作地</div>
          <div class="oobe-filter__actions">
            <el-button class="oobe-btn oobe-btn--primary" size="small" @click="showDialog()">
              选择城市
            </el-button>
            <el-button
              v-if="modelValue?.length"
              class="oobe-btn oobe-btn--soft"
              size="small"
              @click="clearValue"
            >
              清空
            </el-button>
          </div>
        </template>
      </CityChooser>
    </section>

    <section class="oobe-card">
      <div class="oobe-filter__head">
        <div>
          <h3>下面哪些工作适合你？</h3>
          <p>这些是 BOSS 直聘上职位标注的工作经验。可多选；不选择表示不限经验。</p>
        </div>
        <span v-if="state.workExpList.length" class="oobe-filter__count">
          已选 {{ state.workExpList.length }} 项
        </span>
      </div>
      <el-checkbox-group v-model="state.workExpList" class="oobe-exp-grid">
        <el-checkbox
          v-for="option in options"
          :key="option.value"
          :value="option.value"
          class="oobe-exp-item"
        >
          <span class="oobe-exp-item__label">{{ option.label }}</span>
          <span class="oobe-exp-item__hint">{{ option.hint }}</span>
        </el-checkbox>
      </el-checkbox-group>
    </section>
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import CityChooser from '@renderer/page/MainLayout/GeekAutoStartChatWithBoss/components/CityChooser.vue'
import { OOBE_WORK_EXP_OPTIONS } from '../model'
const store = useOobeStore()
const state = store.state!

const options = OOBE_WORK_EXP_OPTIONS
</script>

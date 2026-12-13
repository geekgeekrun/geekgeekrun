<template>
  <div class="oobe-done">
    <div class="oobe-done__badge">
      <el-icon><Select /></el-icon>
    </div>
    <div class="oobe-done__title">配置已完成</div>
    <div class="oobe-done__desc">
      本向导保存的筛选条件与不合适处理方式已经生效。接下来回到主面板，点击「保存配置，并开始求职」即可开始。
    </div>

    <div class="oobe-done__cards">
      <div class="oobe-card oobe-done__card">
        <div class="oobe-done__card-title">回到主面板</div>
        <div class="oobe-done__card-desc">点击「完成」后，你会回到自动开聊页面。</div>
      </div>
      <div class="oobe-card oobe-done__card">
        <div class="oobe-done__card-title">随时调整</div>
        <div class="oobe-done__card-desc">
          主面板中可以继续微调；也可以从左侧「配置向导」重新走一遍。
        </div>
      </div>
    </div>

    <div class="oobe-done__note">
      <el-icon><InfoFilled /></el-icon>
      祝你求职顺利，愿你薪想事成。
    </div>
  </div>
</template>

<script setup lang="ts">
import { ElIcon } from 'element-plus'
import { InfoFilled, Select } from '@element-plus/icons-vue'
</script>

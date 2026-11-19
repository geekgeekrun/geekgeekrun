<template>
  <div class="filter-status-row">
    <slot name="head" />
    <div class="filter-status-row__body"><slot /></div>
  </div>
</template>

<script setup lang="ts"></script>

<style scoped>
.filter-status-row {
  width: 100%;
}
/* 与标题文字左对齐：圆点 0.75em + 间距 0.5em */
.filter-status-row__body {
  padding-left: 1.25em;
}
</style>

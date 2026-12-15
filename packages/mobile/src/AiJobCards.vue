<script setup lang="ts">
import type { AiJobPreview } from "./services/models.ts";

defineProps<{ jobs: AiJobPreview[] }>();
</script>

<template>
  <div v-if="jobs.length" class="ai-job-cards" aria-label="AI 返回的岗位">
    <details v-for="(job, index) in jobs" :key="index" class="ai-job-card">
      <summary>
        <span class="ai-job-title">{{ job.title }}</span>
        <span v-if="job.salary" class="ai-job-salary">{{ job.salary }}</span>
        <span v-if="job.brand || job.city" class="ai-job-meta">
          {{ [job.brand, job.city].filter(Boolean).join(" · ") }}
        </span>
        <span class="ai-job-expand">查看详情</span>
      </summary>
      <div class="ai-job-detail">
        <div
          v-if="job.experience || job.degree || job.skills.length"
          class="ai-job-tags"
        >
          <span
            v-for="(item, i) in [
              job.experience,
              job.degree,
              ...job.skills,
            ].filter(Boolean)"
            :key="i"
            >{{ item }}</span
          >
        </div>
        <p v-if="job.description">{{ job.description }}</p>
        <p v-else class="ai-job-empty">暂无岗位介绍</p>
      </div>
    </details>
  </div>
</template>

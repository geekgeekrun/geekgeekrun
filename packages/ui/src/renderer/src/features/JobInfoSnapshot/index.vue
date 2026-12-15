<template>
  <el-form class="form" label-position="top" size="small">
    <p class="detail-note">
      {{
        scene === 'jobLibrary'
          ? '这里展示本机已保存的职位信息；当前岗位请通过“在BOSS查看”打开。'
          : '这里展示此记录关联的本地职位信息；后续采集可能更新内容，不保证完整还原操作发生时的详情。'
      }}
    </p>
    <el-form-item label="公司">{{ jobInfo.companyName }}</el-form-item>
    <el-form-item label="职位名称">{{ jobInfo.jobName }}</el-form-item>
    <el-form-item label="职位分类">{{ jobInfo.positionName }}</el-form-item>
    <el-form-item v-if="scene === 'startChatRecord'" label="开聊时间">
      {{
        jobInfo.date
          ? transformUtcDateToLocalDate(jobInfo.date).format('YYYY-MM-DD HH:mm:ss')
          : '无记录'
      }}
    </el-form-item>
    <el-form-item v-if="scene === 'markAsNotSuitRecord'" label="标记时间">
      {{
        jobInfo.date
          ? transformUtcDateToLocalDate(jobInfo.date).format('YYYY-MM-DD HH:mm:ss')
          : '无记录'
      }}
    </el-form-item>
    <el-form-item label="工作经验">{{ jobInfo.experienceName }}</el-form-item>
    <el-form-item v-if="jobInfo.degreeName" label="学历">{{ jobInfo.degreeName }}</el-form-item>
    <el-form-item v-if="jobInfo.jobNatureName" label="求职类型">{{ jobInfo.jobNatureName }}</el-form-item>
    <el-form-item v-if="jobInfo.address" label="工作地址">{{ jobInfo.address }}</el-form-item>
    <el-form-item label="薪资">{{ formatSalary(jobInfo) || '未提供' }}</el-form-item>
    <el-form-item label="职位描述">
      <pre class="of-auto">{{ jobInfo.description }}</pre>
    </el-form-item>
    <el-form-item label="BOSS"
      >{{ jobInfo.bossName
      }}<template v-if="'bossTitle' in jobInfo && jobInfo.bossTitle"> - {{ jobInfo.bossTitle }}</template
      ><template v-if="'bossActiveStatus' in jobInfo && jobInfo.bossActiveStatus">（{{ jobInfo.bossActiveStatus }}）</template></el-form-item
    >
    <el-form-item v-if="'importSkillTags' in jobInfo && jobInfo.importSkillTags" label="技能标签">{{ jobInfo.importSkillTags }}</el-form-item>
    <el-form-item v-if="'importWelfare' in jobInfo && jobInfo.importWelfare" label="福利待遇">{{ jobInfo.importWelfare }}</el-form-item>
  </el-form>
</template>

<script setup lang="ts">
import { PropType } from 'vue'
import { type VChatStartupLog } from '@geekgeekrun/sqlite-plugin/src/entity/VChatStartupLog'
import { type VMarkAsNotSuitLog } from '@geekgeekrun/sqlite-plugin/src/entity/VMarkAsNotSuitLog'
import { transformUtcDateToLocalDate } from '@geekgeekrun/utils/date.mjs'
import { formatSalary } from '../RunDataTable/format'

defineProps({
  jobInfo: {
    type: Object as PropType<VChatStartupLog | VMarkAsNotSuitLog>,
    required: true
  },
  scene: {
    type: String
  }
})
</script>

<style lang="scss" scoped>
.form {
  .detail-note {
    margin: 0 0 16px;
    color: #606266;
    line-height: 1.6;
  }
  :deep(.el-form-item__label) {
    color: #999;
  }
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
}
</style>
<style lang="scss"></style>

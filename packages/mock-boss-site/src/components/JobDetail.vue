<template>
  <div class="job-detail-box">
    <template v-if="data">
      <div class="job-detail-header">
        <div class="job-header-info">
          <div class="job-detail-info">
            <span class="job-name" v-html="highlightJobName()"></span>
            <span class="job-salary" v-html="highlightSalary()"></span>
          </div>
          <ul class="tag-list">
            <li><a href="javascript:;" @click.prevent v-html="highlightCity()"></a></li>
            <li><span v-html="highlightExperience()"></span></li>
            <li><span>{{ data.jobInfo.degreeName }}</span></li>
          </ul>
        </div>
        <div class="job-detail-op">
          <a href="javascript:;" class="op-btn op-btn-like" @click.prevent>收藏</a>
          <a href="javascript:;" class="op-btn op-btn-chat" @click.prevent="handleChat">立即沟通</a>
        </div>
      </div>

      <div v-if="aiVerification" class="ai-verification-detail">
        <div class="ai-verification-detail-head">
          <!-- 不通过时拆成「AI 不通过」+ 具体原因两个标签 -->
          <template v-if="aiVerification.decision?.status === 'mismatch'">
            <span class="mock-tag mock-tag-danger">AI 不通过</span>
            <span class="mock-tag mock-tag-mark">{{ aiMismatchReasonLabel }}</span>
          </template>
          <span v-else class="mock-tag" :class="aiVerificationClass">{{
            aiVerificationLabel
          }}</span>
          <span v-if="aiVerification.cached" class="mock-tag mock-tag-muted"
            >AI评估结果来自缓存</span
          >
        </div>
        <p v-if="aiVerification.decision?.explain">
          <strong>AI 见解：</strong>{{ aiVerification.decision.explain }}
        </p>
        <p v-if="aiVerification.decision?.reason">
          <strong>原因：</strong>{{ aiVerification.decision.reason }}
        </p>
        <p v-if="aiVerification.decision?.matchScore >= 0">
          <strong>AI匹配度：</strong>{{ aiVerification.decision.matchScore }}%
        </p>
        <details
          v-if="aiVerification.decision?.thinkingContent"
          class="ai-verification-thinking"
        >
          <summary>查看深度思考</summary>
          <pre>{{ aiVerification.decision.thinkingContent }}</pre>
        </details>
      </div>

      <div class="job-detail-body">
        <div class="job-detail-section-head">
          <h3 class="title">职位描述</h3>
          <div class="job-detail-operate">
            <a
              v-if="showNotSuitable"
              href="javascript:;"
              class="not-suitable"
              @click.prevent="$emit('not-suitable')"
            >
              <span class="not-suitable-icon" aria-hidden="true"></span>不合适
            </a>
            <div class="wechat-share">
              <a href="javascript:;" class="link-wechat-share" @click.prevent>微信扫码分享</a>
            </div>
            <a href="javascript:;" class="link-report-new" @click.prevent>举报</a>
          </div>
        </div>

        <p class="desc" v-html="highlightDescription()"></p>

        <div class="job-boss-info">
          <div class="detail-figure">
            <span class="avatar-letter">{{ initialOf(data.bossInfo.name) }}</span>
          </div>
          <div class="boss-info-main">
            <h2 class="name">
              {{ data.bossInfo.name }}
              <span class="boss-active-time" v-html="highlightActive()"></span>
            </h2>
            <div class="boss-info-attr">
              <span v-html="highlightCompany(data.brandComInfo.brandName)"></span> · 招聘者
            </div>
          </div>
          <div class="job-search-scan">去App<br />与BOSS随时沟通</div>
        </div>

        <div class="job-address">
          <span class="job-address-title">工作地址</span>
          <p class="job-address-desc">{{ data.jobInfo.address }}</p>
          <div class="map-box-wrapper">
            <div class="mock-map">地图占位（Mock 页面不加载地图服务）</div>
          </div>
        </div>

        <div class="job-detail-meta">
          <span>公司：<span v-html="highlightCompany(data.brandComInfo.brandName)"></span></span>
          <span>行业：{{ data.brandComInfo.industryName || '未提供' }}</span>
          <span>规模：{{ data.brandComInfo.scaleName || '未提供' }}</span>
          <span>融资：{{ data.brandComInfo.stageName || '未提供' }}</span>
        </div>
      </div>
    </template>

    <div v-else class="job-detail-empty">
      <p>{{ loading ? '正在加载职位详情…' : '从左侧选择一个职位查看详情' }}</p>
    </div>

  </div>
</template>

<script>
import {
  aiDecisionFieldMatches,
  highlightCompanyName,
  highlightRegex,
  highlightWhole
} from '../utils/filter-highlight.mjs'

/** AI 不通过时单独展示的原因标签。 */
const AI_MISMATCH_REASON_LABELS = {
  company: '公司不合适',
  experience: '经验不合适',
  education: '学历不合适',
  salary: '薪资不合适',
  city: '工作地不合适',
  jobDetail: '职位详情不合适',
  active: '活跃度不合适',
  other: '其他原因'
}

export default {
  name: 'JobDetail',
  props: {
    jobData: {
      type: Object,
      default: null
    },
    loading: {
      type: Boolean,
      default: false
    },
    showNotSuitable: {
      type: Boolean,
      default: false
    },
    filterPreview: {
      type: Object,
      default: null
    },
    filterFilters: {
      type: Object,
      default: () => ({})
    },
    aiVerification: {
      type: Object,
      default: null
    },
    aiMode: {
      type: Boolean,
      default: false
    }
  },
  data() {
    return {
      // 自动化脚本通过 .job-detail-box.__vue__.data 读取当前详情，字段名不能改
      data: null
    }
  },
  computed: {
    fieldMatches() {
      const base = this.filterPreview?.fieldMatches ?? {}
      if (!this.aiMode) return base
      // AI 模式下字段高亮由 AI 判定决定；公司白/黑名单仍沿用服务端的确定性结果
      return { ...base, ...aiDecisionFieldMatches(this.aiVerification) }
    },
    aiVerificationLabel() {
      const state = this.aiVerification
      if (!state) return ''
      if (state.status === 'needs-detail') return '待详情评估'
      const decision = state.decision
      if (!decision) return '待AI评估'
      if (state.stage === 'list' && decision.status === 'match') return '待详情评估'
      // 匹配度单独一行展示，标题里不再重复括号分数
      if (decision.status === 'match') return 'AI 通过'
      return '信息不足'
    },
    aiMismatchReasonLabel() {
      const reasonType = this.aiVerification?.decision?.reasonType
      return AI_MISMATCH_REASON_LABELS[reasonType] ?? '其他原因'
    },
    aiVerificationClass() {
      const status = this.aiVerification?.decision?.status
      return {
        'mock-tag-success': status === 'match',
        'mock-tag-danger': status === 'mismatch',
        'mock-tag-info': status === 'unknown' || this.aiVerification?.status === 'needs-detail',
        'mock-tag-muted': !status
      }
    },
  },
  watch: {
    jobData: {
      immediate: true,
      handler(value) {
        this.data = value
      }
    }
  },
  methods: {
    initialOf(name) {
      return typeof name === 'string' && name ? name.slice(0, 1) : '招'
    },
    handleChat() {
      this.$emit('chat', this.data)
    },
    highlightJobName() {
      if (this.aiMode) {
        return highlightWhole(this.data.jobInfo.jobName, this.fieldMatches.jobName)
      }
      return highlightRegex(
        this.data.jobInfo.jobName,
        this.filterFilters.expectJobNameRegExpStr,
        this.fieldMatches.jobName
      )
    },
    highlightSalary() {
      return highlightWhole(this.data.jobInfo.salaryDesc, this.fieldMatches.salary)
    },
    highlightCity() {
      return highlightWhole(this.data.jobInfo.locationName, this.fieldMatches.city)
    },
    highlightExperience() {
      return highlightWhole(this.data.jobInfo.experienceName, this.fieldMatches.experience)
    },
    highlightActive() {
      return highlightWhole(this.data.bossInfo.activeTimeDesc, this.fieldMatches.active)
    },
    highlightDescription() {
      if (this.aiMode) {
        // 通过时保持中性；jobDetail 不通过时整段标红
        return highlightWhole(this.data.jobInfo.postDescription, this.fieldMatches.jobDesc)
      }
      return highlightRegex(
        this.data.jobInfo.postDescription,
        this.filterFilters.expectJobDescRegExpStr,
        this.fieldMatches.jobDesc
      )
    },
    highlightCompany(name) {
      return highlightCompanyName(name, {
        ...this.filterFilters,
        allowMatched: this.fieldMatches.companyAllow ?? null,
        blockMatched: this.fieldMatches.companyBlock ?? null
      })
    },

  }
}
</script>

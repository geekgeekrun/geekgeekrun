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
          <span class="mock-tag" :class="aiVerificationClass">{{ aiVerificationLabel }}</span>
          <span v-if="aiVerification.cached" class="mock-tag mock-tag-muted">来自缓存</span>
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
              @click.prevent="openNotSuitableDialog"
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

    <div v-if="chatVisible" class="greet-boss-dialog" @click.self="$emit('close-chat')">
      <div class="greet-boss-dialog-content" role="dialog" aria-modal="true">
        <a
          class="greet-boss-dialog-close"
          href="javascript:;"
          aria-label="关闭"
          @click.prevent="$emit('close-chat')"
          >×</a
        >
        <h3 class="greet-boss-title">已向BOSS发送消息</h3>
        <div class="greet-boss-message">您好，非常喜欢贵公司，希望可以和您聊聊这个职位</div>
        <p class="greet-boss-desc">如需修改打招呼内容，请在【消息通知-设置招呼语】页面修改</p>
        <div class="greet-boss-footer">
          <a class="cancel-btn" href="javascript:;" @click.prevent="$emit('close-chat')">留在当前页</a>
          <a class="confirm-btn" href="javascript:;" @click.prevent="$emit('close-chat')">继续沟通</a>
        </div>
      </div>
    </div>

    <div
      v-if="notSuitableVisible"
      class="zp-dialog-wrap zp-feedback-dialog"
      @click.self="closeNotSuitableDialog"
    >
      <div class="zp-dialog">
        <a class="zp-close" href="javascript:;" aria-label="关闭" @click.prevent="closeNotSuitableDialog"
          >×</a
        >
        <h3 class="zp-dialog-title">选择原因，减少不合适职位推荐</h3>
        <div class="zp-feedback-content">
          <section v-if="interestReasons.length" class="zp-feedback-section">
            <h4 class="zp-type-title"><span class="zp-type-bar"></span>不太感兴趣</h4>
            <div class="zp-type-list">
              <a
                v-for="reason in interestReasons"
                :key="reason.code"
                class="zp-type-item"
                :class="{ 'zp-type-item-active': selectedReasonCode === reason.code }"
                :title="reason.label"
                href="javascript:;"
                @click.prevent="selectedReasonCode = reason.code"
                >{{ reason.label }}</a
              >
            </div>
          </section>
          <section v-if="efficiencyReasons.length" class="zp-feedback-section">
            <h4 class="zp-type-title"><span class="zp-type-bar"></span>效率反馈</h4>
            <div class="zp-type-list">
              <a
                v-for="reason in efficiencyReasons"
                :key="reason.code"
                class="zp-type-item"
                :class="{ 'zp-type-item-active': selectedReasonCode === reason.code }"
                :title="reason.label"
                href="javascript:;"
                @click.prevent="selectedReasonCode = reason.code"
                >{{ reason.label }}</a
              >
            </div>
          </section>
          <section class="zp-feedback-section">
            <h4 class="zp-type-title"><span class="zp-type-bar"></span>其他反馈</h4>
            <textarea
              v-model="feedbackReason"
              class="zp-feedback-textarea"
              placeholder="请填写其他反馈意见..."
            ></textarea>
          </section>
        </div>
        <div class="zp-dialog-footer">
          <a class="zp-btn" href="javascript:;" @click.prevent="closeNotSuitableDialog">取消</a>
          <a
            class="zp-btn zp-btn-sure"
            :class="{ 'zp-btn-disabled': !selectedReasonCode }"
            href="javascript:;"
            @click.prevent="confirmNotSuitable"
            >确定</a
          >
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import {
  highlightCompanyName,
  highlightRegex,
  highlightWhole
} from '../utils/filter-highlight.mjs'

const AI_REASON_LABELS = {
  company: '公司',
  experience: '经验',
  education: '学历',
  salary: '薪资',
  city: '工作地',
  jobDetail: '职位详情',
  active: '活跃度',
  other: '其他'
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
    chatVisible: {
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
    }
  },
  data() {
    return {
      // 自动化脚本通过 .job-detail-box.__vue__.data 读取当前详情，字段名不能改
      data: null,
      notSuitableVisible: false,
      reasons: [],
      selectedReasonCode: null,
      feedbackReason: ''
    }
  },
  computed: {
    fieldMatches() {
      return this.filterPreview?.fieldMatches ?? {}
    },
    aiVerificationLabel() {
      const state = this.aiVerification
      if (!state) return ''
      if (state.status === 'needs-detail') return '待详情验证'
      const decision = state.decision
      if (!decision) return '待验证'
      if (state.stage === 'list' && decision.status === 'match') return '待详情验证'
      if (decision.status === 'match') {
        return decision.matchScore >= 0
          ? `AI 通过（${decision.matchScore}）`
          : 'AI 通过'
      }
      if (decision.status === 'mismatch') {
        const reason = AI_REASON_LABELS[decision.reasonType] ?? '其他'
        return `AI 不通过（${reason}）`
      }
      return '信息不足'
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
    interestReasons() {
      return this.reasons
        .filter((reason) => reason.code >= 41 && reason.code <= 45)
        .map((reason) => ({ code: reason.code, label: this.reasonLabel(reason) }))
    },
    efficiencyReasons() {
      return this.reasons
        .filter((reason) => reason.code === 46 || reason.code === 47)
        .map((reason) => ({ code: reason.code, label: this.reasonLabel(reason) }))
    }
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
    reasonLabel(reason) {
      const content = reason?.text?.content ?? ''
      switch (reason.code) {
        case 44:
          return `“${this.data?.brandComInfo?.brandName ?? '该公司'}”公司`
        case 43:
          return `“${this.data?.jobInfo?.salaryDesc ?? ''}”薪资低`
        case 42:
          return `“${this.data?.jobInfo?.locationName ?? ''}”城市`
        case 41:
          return `“${this.data?.jobInfo?.jobName ?? ''}”职位`
        default:
          return content
      }
    },
    async openNotSuitableDialog() {
      this.selectedReasonCode = null
      this.feedbackReason = ''
      this.notSuitableVisible = true
      if (this.reasons.length) return
      try {
        const response = await fetch('/wapi/zpgeek/negativefeedback/reasons.json')
        const json = await response.json()
        if (json?.code === 0) {
          this.reasons = Array.isArray(json.zpData?.result) ? json.zpData.result : []
        }
      } catch (err) {
        console.error('[mock-boss] 不合适原因加载失败', err)
      }
    },
    closeNotSuitableDialog() {
      this.notSuitableVisible = false
    },
    async confirmNotSuitable() {
      if (!this.selectedReasonCode) return
      try {
        await fetch('/wapi/zpgeek/negativefeedback/save.json', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            scene: '4',
            code: String(this.selectedReasonCode),
            feedbackReason: this.feedbackReason,
            securityId: ''
          })
        })
      } catch (err) {
        console.error('[mock-boss] 标记不合适失败', err)
      }
      this.notSuitableVisible = false
    }
  }
}
</script>

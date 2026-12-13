<template>
  <div class="page-jobs-main">
    <div class="sticky-search-bar" ref="stickyBar">
      <div class="expect-and-search">
        <div class="expect-search-inner">
          <div class="c-expect-select">
            <a
              class="synthesis"
              :class="{ active: mode === 'recommend' }"
              ka="jobs_recommend_tab_click"
              href="javascript:;"
              @click.prevent="activateRecommend"
            >推荐</a>
            <span class="text-line"></span>
            <div class="expect-list">
              <a
                v-for="(name, index) in expectJobs"
                :key="name"
                class="expect-item"
                :class="{ active: mode === 'expect' && activeExpectIndex === index }"
                href="javascript:;"
                @click.prevent="activateExpect(index)"
              >{{ name }}</a>
            </div>
            <a class="add-expect-btn" href="javascript:;">+ 添加求职期望</a>
          </div>

          <div class="c-search-input clearfix">
            <div class="job-search-form">
              <span class="search-icon" aria-hidden="true">⌕</span>
              <div class="search-input-box">
                <div class="input-wrap">
                  <input
                    v-model="formData.query"
                    type="text"
                    class="input"
                    autocomplete="off"
                    spellcheck="false"
                    placeholder="搜索职位、公司"
                    @keydown.enter.prevent="handleSearch"
                  />
                </div>
                <a class="search-map-btn" href="javascript:;" @click.prevent>地图</a>
                <a class="search-btn" href="javascript:;" @click.prevent="handleSearch">搜索</a>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="filter-condition">
        <filter-bar ref="filterBar" @change="handleFilterChange" />
      </div>
    </div>

    <div class="job-recommend-result">
      <div class="recommend-result-inner">
        <div class="recommend-result-job">
          <div class="job-list-container">
            <ul class="rec-job-list">
              <div
                v-for="job in jobList"
                :key="job.encryptJobId"
                class="card-area"
              >
                <div
                  class="job-card-wrap"
                  :class="{ active: currentJob && currentJob.encryptJobId === job.encryptJobId }"
                  @click="selectJob(job)"
                >
                  <li class="job-card-box" :class="{ 'has-ai-select': aiMode }">
                    <label v-if="aiMode" class="ai-select-box" @click.stop>
                      <input
                        type="checkbox"
                        :checked="isSelected(job)"
                        @change="toggleSelect(job)"
                      />
                    </label>
                    <div class="job-info">
                      <div class="job-title">
                        <a
                          class="job-name"
                          href="javascript:;"
                          @click.prevent
                          v-html="highlightJobName(job)"
                        ></a>
                        <span class="job-salary" v-html="highlightSalary(job)"></span>
                      </div>
                      <ul class="tag-list">
                        <li class="job-type-tag" v-html="highlightJobType(job)"></li>
                        <li v-html="highlightExperience(job)"></li>
                        <li>{{ job.degreeName }}</li>
                        <li v-for="skill in job.skills" :key="skill">{{ skill }}</li>
                      </ul>
                    </div>
                    <div class="job-card-footer">
                      <a class="boss-info" href="javascript:;" @click.prevent>
                        <div class="boss-logo">
                          <span class="logo-letter">{{ initialOf(job.brandName) }}</span>
                        </div>
                        <span class="boss-name" v-html="highlightCompany(job.brandName, job)"></span>
                      </a>
                      <span class="company-location">
                        <span v-html="highlightCity(job)"></span><template v-if="job.businessDistrict">·{{ job.businessDistrict }}</template>
                      </span>
                    </div>
                    <div v-if="previewFor(job)" class="job-card-preview">
                      <template v-if="preview.mode === 'ai'">
                        <template v-if="aiStateFor(job)">
                          <span class="mock-tag" :class="aiScoreClass(aiStateFor(job))">
                            AI匹配度：{{ aiScoreText(aiStateFor(job)) }}
                          </span>
                          <span v-if="aiStateFor(job).cached" class="mock-tag mock-tag-muted"
                            >AI评估结果来自缓存</span
                          >
                          <span v-if="isEvaluating(job)" class="mock-tag mock-tag-info"
                            >AI正在评估</span
                          >
                          <template v-if="aiDispositionFor(job)">
                            <span
                              class="mock-tag"
                              :class="actionTagClass(aiDispositionFor(job))"
                            >
                              {{ actionTagText(aiDispositionFor(job)) }}
                            </span>
                            <span
                              v-if="aiDispositionFor(job).markConditionLabel"
                              class="mock-tag mock-tag-mark"
                            >
                              不合适依据：{{ aiDispositionFor(job).markConditionLabel }} → 记为：{{
                                aiDispositionFor(job).markReasonLabel
                              }}
                            </span>
                            <span
                              v-if="aiDispositionFor(job).markOpLabel"
                              class="mock-tag mock-tag-mark"
                            >
                              不合适处置：{{ aiDispositionFor(job).markOpLabel }}
                            </span>
                            <span
                              v-if="aiDispositionFor(job).markOpFallbackNote"
                              class="mock-tag mock-tag-detail"
                            >
                              {{ aiDispositionFor(job).markOpFallbackNote }}
                            </span>
                          </template>
                          <span
                            v-else-if="aiPendingText(job) && !isEvaluating(job)"
                            class="mock-tag mock-tag-info"
                            >{{ aiPendingText(job) }}</span
                          >
                        </template>
                        <span
                          v-else-if="isEvaluating(job)"
                          class="mock-tag mock-tag-info"
                          >AI正在评估</span
                        >
                        <span v-else class="mock-tag mock-tag-muted">待AI评估</span>
                      </template>
                      <template v-else>
                        <span class="mock-tag" :class="actionTagClass(previewFor(job))">
                          {{ actionTagText(previewFor(job)) }}
                        </span>
                        <span
                          v-if="previewFor(job).markConditionLabel"
                          class="mock-tag mock-tag-mark"
                        >
                          不合适依据：{{ previewFor(job).markConditionLabel }} → 记为：{{
                            previewFor(job).markReasonLabel
                          }}
                        </span>
                        <span
                          v-if="previewFor(job).markOpLabel"
                          class="mock-tag mock-tag-mark"
                        >
                          不合适处置：{{ previewFor(job).markOpLabel }}
                        </span>
                        <span
                          v-if="previewFor(job).markOpFallbackNote"
                          class="mock-tag mock-tag-detail"
                        >
                          {{ previewFor(job).markOpFallbackNote }}
                        </span>
                        <span
                          v-for="reason in previewFor(job).reasons"
                          :key="reason.code"
                          class="mock-tag mock-tag-reason"
                          >{{ reason.label }}</span
                        >
                      </template>
                    </div>
                  </li>
                </div>
              </div>
            </ul>

            <div v-if="loading" class="loading-wait">
              <span></span><span></span><span></span><span></span>
            </div>
            <div v-else-if="!jobList.length" class="job-empty-wrapper">
              <p>没有找到符合条件的职位</p>
              <p class="job-empty-tip">试试换一个关键词，或清空搜索</p>
            </div>
            <div v-else-if="!hasMore" class="list-end">已经到底了 · 共 {{ jobList.length }} 个职位</div>
          </div>

          <div class="job-detail-container" ref="detailContainer">
            <job-detail
              :key="detailJobKey"
              :job-data="detailData"
              :loading="detailLoading"
              :show-not-suitable="mode === 'expect'"
              :filter-preview="previewFor(currentJob)"
              :filter-filters="preview.filters"
              :ai-verification="aiMode ? aiStateFor(currentJob) : null"
              :ai-mode="aiMode"
              @chat="handleChat"
              @not-suitable="openNotSuitableDialog"
            />
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="aiMode && !preview.simulationRunning"
      class="ai-verify-toolbar"
      :class="{ 'is-collapsed': verifyPanelCollapsed }"
    >
      <div class="ai-verify-head">
        <span class="ai-verify-title">AI 评估</span>
        <span class="ai-verify-selected">已选 {{ selectedCount }} 个</span>
        <span v-if="verificationRunning" class="ai-verify-progress">
          评估中 {{ verificationTask.counts.done }}/{{ verificationTask.counts.total }}
        </span>
        <button
          type="button"
          class="ai-verify-toggle"
          :aria-expanded="String(!verifyPanelCollapsed)"
          @click="verifyPanelCollapsed = !verifyPanelCollapsed"
        >
          {{ verifyPanelCollapsed ? '展开' : '收起' }}
        </button>
      </div>
      <div v-show="!verifyPanelCollapsed" class="ai-verify-body">
        <div class="ai-verify-actions">
          <a class="ai-verify-link" href="javascript:;" @click.prevent="selectAllVisible"
            >全选当前列表</a
          >
          <a class="ai-verify-link" href="javascript:;" @click.prevent="clearSelection">清空</a>
          <button
            class="ai-verify-button"
            :disabled="!selectedCount || verificationRunning"
            @click.prevent="openVerificationConfirm"
          >
            AI 评估所选
          </button>
          <a
            v-if="verificationRunning"
            class="ai-verify-link"
            href="javascript:;"
            @click.prevent="cancelVerification"
            >取消</a
          >
        </div>
        <label class="ai-verify-cache-option">
          <input v-model="useCacheForVerification" type="checkbox" />
          <span>使用缓存结果</span>
        </label>
        <div v-if="promptChanged" class="ai-verify-banner">
          Prompt 已变更，之前的评估结果需要重新评估
        </div>
        <div v-if="verificationError" class="ai-verify-banner ai-verify-error">
          {{ verificationError }}
        </div>
      </div>
    </div>

    <!-- 模拟运行期间只读：不渲染任何交互控件，点击穿透，避免挡住脚本自己的操作 -->
    <div
      v-if="aiMode && preview.simulationRunning"
      class="ai-run-progress"
      aria-live="polite"
    >
      <div class="ai-run-progress-title">AI评估</div>
      <div class="ai-run-progress-grid">
        <span>正在评估 {{ progressCounts.evaluating }} 个</span>
        <span>待评估 {{ progressCounts.pending }} 个</span>
        <span>已完成 {{ progressCounts.completed }} 个</span>
        <span>共 {{ progressCounts.total }} 个</span>
      </div>
      <div class="ai-run-progress-divider"></div>
      <div class="ai-run-progress-grid">
        <span>来自缓存 {{ progressCounts.cached }} 个</span>
        <span>全新评估 {{ progressCounts.fresh }} 个</span>
      </div>
    </div>

    <div
      v-if="chatVisible"
      class="greet-boss-dialog zp-start-chat-greet-dialog"
      @click.self="chatVisible = false"
    >
      <div
        class="greet-boss-dialog-content zp-start-chat-greet-container"
        role="dialog"
        aria-modal="true"
      >
        <a
          class="greet-boss-dialog-close zp-start-chat-greet-close"
          href="javascript:;"
          aria-label="关闭"
          @click.prevent="chatVisible = false"
          >×</a
        >
        <h3 class="greet-boss-title">已向BOSS发送消息</h3>
        <div class="greet-boss-message">您好，非常喜欢贵公司，希望可以和您聊聊这个职位</div>
        <p class="greet-boss-desc">如需修改打招呼内容，请在【消息通知-设置招呼语】页面修改</p>
        <div class="greet-boss-footer zp-start-chat-greet-footer">
          <a
            class="cancel-btn zp-start-chat-greet-btn"
            href="javascript:;"
            @click.prevent="chatVisible = false"
            >留在当前页</a
          >
          <a
            class="confirm-btn zp-start-chat-greet-btn zp-start-chat-greet-btn-primary"
            href="javascript:;"
            @click.prevent="chatVisible = false"
            >继续沟通</a
          >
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

    <div v-if="confirmVisible" class="ai-confirm-mask">
      <div class="ai-confirm-dialog" role="dialog" aria-modal="true">
        <h3>AI 评估所选职位</h3>
        <p>本次将评估 {{ confirmPlan.total }} 个职位，会消耗模型额度。</p>
        <p v-if="useCacheForVerification">
          缓存命中 {{ confirmPlan.cachedCount }} 个；预计新增模型调用：列表
          {{ confirmPlan.requestPlan.listBatches }} 批、详情
          {{ confirmPlan.requestPlan.detailCalls }} 次。
        </p>
        <p v-else>
          预计新增模型调用：列表 {{ confirmPlan.requestPlan.listBatches }} 批；详情调用待列表判定后确定。
        </p>
        <p v-if="verificationError" class="ai-confirm-error">{{ verificationError }}</p>
        <div class="ai-confirm-actions">
          <button class="ai-confirm-cancel" @click="closeConfirm">取消</button>
          <button
            class="ai-confirm-start"
            :disabled="confirmLoading"
            @click="startVerification"
          >
            开始评估
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import FilterBar from './FilterBar.vue'
import JobDetail from './JobDetail.vue'
import {
  aiDecisionFieldMatches,
  highlightCompanyName,
  highlightRegex,
  highlightWhole
} from '../utils/filter-highlight.mjs'

const PAGE_ENDPOINT = '/wapi/zpgeek/pc/recommend/job/list.json'
const SEARCH_ENDPOINT = '/wapi/zpgeek/search/joblist.json'
const DETAIL_ENDPOINT = '/wapi/zpgeek/job/detail.json'
const ADD_FRIEND_ENDPOINT = '/wapi/zpgeek/friend/add.json'
async function requestJson(url, options) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options
  })
  if (!response.ok) {
    throw new Error(`请求失败：${response.status}`)
  }
  const json = await response.json()
  if (!json || json.code !== 0) {
    throw new Error(json?.message || 'mock 接口返回异常')
  }
  return json.zpData
}

export default {
  name: 'PageJobsMain',
  components: { FilterBar, JobDetail },
  data() {
    return {
      jobList: [],
      currentJob: null,
      hasMore: false,
      formData: {
        query: ''
      },
      expectJobs: ['前端开发工程师(北京)', '前端开发工程师(天津)'],
      activeExpectIndex: 0,
      mode: 'expect',
      page: 0,
      loading: false,
      listRequestSeq: 0,
      detailLoading: false,
      detailData: null,
      chatVisible: false,
      notSuitableVisible: false,
      reasons: [],
      selectedReasonCode: null,
      feedbackReason: '',
      previewTimer: null,
      preview: {
        mode: 'regex',
        filters: { expectCompanies: [], blockCompanyNameRegExpStr: '' },
        previews: {},
        aiVerification: null,
        simulationRunning: false,
        simulationProgress: null
      },
      /** URL 带 simulate=1：首屏按运行中渲染，避免先闪一下可交互浮窗 */
      simulateRequested: false,
      simulationSeenRunning: false,
      simulateStartTimer: null,
      selectedJobIds: [],
      verifyPanelCollapsed: false,
      useCacheForVerification: true,
      confirmVisible: false,
      confirmLoading: false,
      confirmPlan: {
        total: 0,
        cachedCount: 0,
        requestPlan: { listBatches: 0, detailCalls: 0 }
      },
      verificationError: '',
      promptChanged: false,
      lastPromptHash: '',
      lastAiStateCount: 0
    }
  },
  computed: {
    // 让右侧详情组件随职位重建，和真实页面的切换行为一致
    detailJobKey() {
      return this.currentJob ? this.currentJob.encryptJobId : 'empty'
    },
    aiMode() {
      return this.preview.mode === 'ai'
    },
    progressCounts() {
      const progress = this.preview.simulationProgress ?? {}
      return {
        evaluating: Number(progress.evaluating) || 0,
        pending: Number(progress.pending) || 0,
        completed: Number(progress.completed) || 0,
        total: Number(progress.total) || 0,
        cached: Number(progress.cached) || 0,
        fresh: Number(progress.fresh) || 0
      }
    },
    selectedCount() {
      return this.selectedJobIds.length
    },
    verificationTask() {
      return this.preview.aiVerification?.task ?? null
    },
    verificationRunning() {
      return this.verificationTask?.status === 'running'
    },
    /** 当前任务里尚在判定的职位（服务端按任务进度给出） */
    pendingJobIds() {
      return this.verificationTask?.pendingJobIds ?? []
    },
    /** 本次评估是否跳过了缓存读取（未勾选「使用缓存结果」） */
    taskBypassesCache() {
      return this.verificationTask?.useCache === false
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
  mounted() {
    window.addEventListener('scroll', this.handleWindowScroll, { passive: true })
    this.$nextTick(this.setupStickyBarObserver)
    this.loadUserInfo()
    this.loadList({ reset: true })
    const params = new URLSearchParams(window.location.search)
    // 模拟运行窗口带 ?simulate=1：主进程置运行态前先按运行中渲染，避免闪一下工具栏。
    // 10 秒内仍未看到服务端运行态（启动失败等）就放弃，避免永远停在进度视图。
    if (params.get('simulate') === '1') {
      this.simulateRequested = true
      this.preview.simulationRunning = true
      this.simulateStartTimer = window.setTimeout(() => {
        this.simulateStartTimer = null
        if (!this.simulationSeenRunning) {
          this.simulateRequested = false
          this.loadPreview()
        }
      }, 10_000)
    }
    // 配置页打开的预览窗口带 ?live=1：轮询筛选预览，表单改动无需手动刷新
    if (params.get('live') === '1') {
      this.loadPreview()
      this.previewTimer = window.setInterval(() => this.loadPreview(), 1000)
    }
  },
  beforeDestroy() {
    window.removeEventListener('scroll', this.handleWindowScroll)
    this.stickyBarObserver?.disconnect()
    this.stickyBarObserver = null
    if (this.previewTimer) {
      window.clearInterval(this.previewTimer)
      this.previewTimer = null
    }
    if (this.simulateStartTimer) {
      window.clearTimeout(this.simulateStartTimer)
      this.simulateStartTimer = null
    }
  },
  methods: {
    setupStickyBarObserver() {
      const bar = this.$refs.stickyBar
      if (!bar) return
      this.updateStickyBarHeight()
      this.stickyBarObserver = new ResizeObserver(() => this.updateStickyBarHeight())
      this.stickyBarObserver.observe(bar)
    },
    resetDetailScroll() {
      const container = this.$refs.detailContainer
      if (container) container.scrollTop = 0
    },
    // 详情面板吸顶在搜索/筛选条下方，偏移量随筛选条换行变化，实测而非写死
    updateStickyBarHeight() {
      const bar = this.$refs.stickyBar
      if (!bar) return
      this.$el.style.setProperty(
        '--sticky-bar-height',
        `${Math.round(bar.getBoundingClientRect().height)}px`
      )
    },
    initialOf(name) {
      return typeof name === 'string' && name ? name.slice(0, 1) : '企'
    },
    loadUserInfo() {
      // 脚本打开页面后会等这个响应判断登录态；mock 里固定返回已登录。
      requestJson('/wapi/zpuser/wap/getUserInfo.json').catch(() => {})
    },
    async loadPreview() {
      try {
        // 处置方式取决于当前列表：推荐 / 搜索没有「不合适」入口，BOSS 标记会降级
        const data = await requestJson(
          `/mock/filter-preview?mode=${encodeURIComponent(this.mode)}`
        )
        const aiVerification = data?.aiVerification ?? null
        const nextPromptHash = aiVerification?.promptHash ?? ''
        const nextAiStateCount = aiVerification
          ? Object.keys(aiVerification.jobs ?? {}).length
          : 0
        if (
          this.lastPromptHash &&
          nextPromptHash &&
          nextPromptHash !== this.lastPromptHash &&
          this.lastAiStateCount > 0
        ) {
          this.promptChanged = true
        }
        this.lastPromptHash = nextPromptHash
        this.lastAiStateCount = nextAiStateCount
        const serverRunning = data?.simulationRunning === true
        if (serverRunning) this.simulationSeenRunning = true
        // 一旦服务端确认运行态，就把 URL 的一次性启动标记去掉：
        // 之后刷新页面若运行已结束，不会又把进度视图当成「即将启动」。
        if (serverRunning && this.simulateRequested) {
          this.simulateRequested = false
          if (this.simulateStartTimer) {
            window.clearTimeout(this.simulateStartTimer)
            this.simulateStartTimer = null
          }
          try {
            const nextUrl = new URL(window.location.href)
            nextUrl.searchParams.delete('simulate')
            window.history.replaceState(null, '', nextUrl.toString())
          } catch {
            // 仅影响刷新后的初始形态，忽略即可
          }
        }
        this.preview = {
          mode: data?.mode === 'ai' ? 'ai' : 'regex',
          filters: data?.filters ?? { expectCompanies: [], blockCompanyNameRegExpStr: '' },
          previews: data?.previews ?? {},
          aiVerification,
          // 服务端还没置运行态时，保留 URL 的「即将运行」判断；一旦看到过运行态，
          // 后续 false 就是真的结束，恢复可交互浮窗。
          simulationRunning:
            serverRunning || (this.simulateRequested && !this.simulationSeenRunning),
          simulationProgress: data?.simulationProgress ?? null
        }
      } catch (err) {
        console.error('[mock-boss] 筛选预览加载失败', err)
      }
    },
    previewFor(job) {
      return job ? this.preview.previews[job.encryptJobId] ?? null : null
    },
    isSelected(job) {
      return this.selectedJobIds.indexOf(job.encryptJobId) !== -1
    },
    toggleSelect(job) {
      const index = this.selectedJobIds.indexOf(job.encryptJobId)
      if (index === -1) this.selectedJobIds.push(job.encryptJobId)
      else this.selectedJobIds.splice(index, 1)
    },
    selectAllVisible() {
      this.selectedJobIds = this.jobList.map((job) => job.encryptJobId)
    },
    clearSelection() {
      this.selectedJobIds = []
    },
    aiStateFor(job) {
      if (!job) return null
      return this.preview.aiVerification?.jobs?.[job.encryptJobId] ?? null
    },
    // 与列表页「AI匹配度：N%」保持同一口径：0-100 按百分比，-1 视为未知
    aiScoreText(state) {
      const score = state?.decision?.matchScore
      return typeof score === 'number' && score >= 0 ? `${score}%` : '未知'
    },
    aiScoreClass(state) {
      const status = state?.decision?.status
      return {
        'mock-tag-success': status === 'match',
        'mock-tag-danger': status === 'mismatch',
        'mock-tag-muted': status !== 'match' && status !== 'mismatch'
      }
    },
    isEvaluating(job) {
      if (!job || !this.verificationRunning) return false
      if (!this.pendingJobIds.includes(job.encryptJobId)) return false
      // 未勾选「使用缓存结果」：一律显示正在评估
      if (this.taskBypassesCache) return true
      // 勾选缓存且该职位已有缓存结果：只是在复用缓存，不显示「正在评估」
      return !this.aiStateFor(job)?.cached
    },
    aiDispositionFor(job) {
      if (!job) return null
      return this.preview.aiVerification?.jobs?.[job.encryptJobId]?.disposition ?? null
    },
    aiPendingText(job) {
      const state = this.aiStateFor(job)
      if (!state) return ''
      if (!state.decision) return state.status === 'needs-detail' ? '待详情评估' : '待AI评估'
      if (state.stage === 'list' && state.decision.status === 'match') {
        return this.verificationRunning ? '详情评估中' : '待详情评估'
      }
      return ''
    },
    async openVerificationConfirm() {
      if (!this.selectedCount) return
      this.verificationError = ''
      this.confirmVisible = true
      this.confirmLoading = true
      try {
        const data = await requestJson('/mock/ai-filter-verification/preflight', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jobIds: this.selectedJobIds,
            useCache: this.useCacheForVerification
          })
        })
        this.confirmPlan = {
          total: data?.total ?? this.selectedCount,
          cachedCount: data?.cachedCount ?? 0,
          requestPlan: data?.requestPlan ?? { listBatches: 0, detailCalls: 0 }
        }
      } catch (err) {
        this.verificationError = err instanceof Error ? err.message : String(err)
      } finally {
        this.confirmLoading = false
      }
    },
    closeConfirm() {
      this.confirmVisible = false
    },
    async startVerification() {
      this.confirmLoading = true
      this.verificationError = ''
      try {
        await requestJson('/mock/ai-filter-verification', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jobIds: this.selectedJobIds,
            scope: 'full',
            useCache: this.useCacheForVerification
          })
        })
        this.confirmVisible = false
        this.promptChanged = false
        await this.loadPreview()
      } catch (err) {
        this.verificationError = err instanceof Error ? err.message : String(err)
      } finally {
        this.confirmLoading = false
      }
    },
    async cancelVerification() {
      const taskId = this.verificationTask?.taskId
      if (!taskId) return
      try {
        await requestJson('/mock/ai-filter-verification/cancel', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ taskId })
        })
        await this.loadPreview()
      } catch (err) {
        this.verificationError = err instanceof Error ? err.message : String(err)
      }
    },
    fieldMatchesOf(job) {
      if (!job) return {}
      const base = this.previewFor(job)?.fieldMatches ?? {}
      if (this.preview.mode !== 'ai') return base
      // AI 模式下字段高亮由 AI 判定决定；公司白/黑名单仍沿用服务端的确定性结果
      return { ...base, ...aiDecisionFieldMatches(this.aiStateFor(job)) }
    },
    highlightJobName(job) {
      if (this.preview.mode === 'ai') {
        return highlightWhole(job.jobName, this.fieldMatchesOf(job).jobName)
      }
      return highlightRegex(
        job.jobName,
        this.preview.filters.expectJobNameRegExpStr,
        this.fieldMatchesOf(job).jobName
      )
    },
    highlightJobType(job) {
      if (this.preview.mode === 'ai') {
        return highlightWhole(job.positionName, this.fieldMatchesOf(job).jobType)
      }
      return highlightRegex(
        job.positionName,
        this.preview.filters.expectJobTypeRegExpStr,
        this.fieldMatchesOf(job).jobType
      )
    },
    highlightSalary(job) {
      return highlightWhole(job.salaryDesc, this.fieldMatchesOf(job).salary)
    },
    highlightExperience(job) {
      return highlightWhole(job.jobExperience, this.fieldMatchesOf(job).experience)
    },
    highlightCity(job) {
      return highlightWhole(job.areaDistrict, this.fieldMatchesOf(job).city)
    },
    highlightCompany(name, job) {
      const matches = this.fieldMatchesOf(job)
      return highlightCompanyName(name, {
        ...this.preview.filters,
        allowMatched: matches.companyAllow ?? null,
        blockMatched: matches.companyBlock ?? null
      })
    },
    actionTagText(preview) {
      if (!preview) return ''
      if (preview.action === 'chat') return '🍀 开聊'
      if (preview.action === 'mark') return '❌ 标注不合适'
      if (preview.action === 'skip') {
        return preview.willOpenDetail
          ? '⭕️ 跳过 - 查看详情后，不做任何事情'
          : '⭕️ 跳过 - 不查看详情'
      }
      return 'AI 判定'
    },
    actionTagClass(preview) {
      if (!preview) return {}
      return {
        'mock-tag-success': preview.action === 'chat',
        'mock-tag-danger': preview.action === 'mark',
        'mock-tag-info': preview.action === 'skip',
        'mock-tag-ai': preview.action === 'unknown'
      }
    },
    buildListUrl(page) {
      if (this.mode === 'search') {
        const query = encodeURIComponent(this.formData.query.trim())
        return `${SEARCH_ENDPOINT}?query=${query}&page=${page}`
      }
      return `${PAGE_ENDPOINT}?page=${page}`
    },
    async loadList({ reset = false } = {}) {
      if (!reset && (this.loading || !this.hasMore)) return
      let nextPage = this.page + 1
      if (reset) {
        // 重置必须真正发一次请求：自动化脚本切换来源后会等这个响应
        this.page = 0
        this.jobList = []
        this.currentJob = null
        this.detailData = null
        this.hasMore = true
        nextPage = 1
        this.loadPreview()
      }

      const seq = ++this.listRequestSeq
      this.loading = true
      try {
        const data = await requestJson(this.buildListUrl(nextPage))
        if (seq !== this.listRequestSeq) return
        const list = Array.isArray(data.jobList) ? data.jobList : []
        this.page = nextPage
        this.jobList = reset ? list : this.jobList.concat(list)
        const visibleJobIds = new Set(this.jobList.map((job) => job.encryptJobId))
        this.selectedJobIds = this.selectedJobIds.filter((id) => visibleJobIds.has(id))
        this.hasMore = Boolean(data.hasMore)
        if ((reset || !this.currentJob) && this.jobList.length) {
          this.selectJob(this.jobList[0])
        }
      } catch (err) {
        if (seq === this.listRequestSeq) {
          console.error('[mock-boss] 列表加载失败', err)
          this.hasMore = false
        }
      } finally {
        if (seq === this.listRequestSeq) {
          this.loading = false
          this.$nextTick(this.autoFillIfNeeded)
        }
      }
    },
    autoFillIfNeeded() {
      if (!this.hasMore || this.loading) return
      const doc = document.documentElement
      if (doc.scrollHeight <= window.innerHeight + 100) {
        this.loadList()
      }
    },
    handleWindowScroll() {
      if (!this.hasMore || this.loading) return
      const doc = document.documentElement
      if (window.innerHeight + window.scrollY >= doc.scrollHeight - 300) {
        this.loadList()
      }
    },
    selectJob(job) {
      this.currentJob = job
      this.chatVisible = false
      this.detailLoading = true
      // 切换职位后详情面板回到顶部，避免沿用上一个职位的内部滚动位置
      this.resetDetailScroll()
      requestJson(`${DETAIL_ENDPOINT}?jobId=${encodeURIComponent(job.encryptJobId)}`)
        .then((data) => {
          this.detailData = data
          this.$nextTick(this.resetDetailScroll)
        })
        .catch((err) => {
          console.error('[mock-boss] 职位详情加载失败', err)
        })
        .finally(() => {
          this.detailLoading = false
        })
    },
    // 「不合适」弹窗放在列表页根节点：职位详情容器是 sticky 滚动区，会形成
    // stacking context，弹窗留在里面会被吸顶的搜索条压住、拿不到全屏遮罩。
    reasonLabel(reason) {
      const content = reason?.text?.content ?? ''
      switch (reason.code) {
        case 44:
          return `“${this.detailData?.brandComInfo?.brandName ?? '该公司'}”公司`
        case 43:
          return `“${this.detailData?.jobInfo?.salaryDesc ?? ''}”薪资低`
        case 42:
          return `“${this.detailData?.jobInfo?.locationName ?? ''}”城市`
        case 41:
          // 引号里写职位类型（positionName），不是带公司/工作地后缀的职位名称
          return `“${
            this.detailData?.jobInfo?.positionName ?? this.detailData?.jobInfo?.jobName ?? ''
          }”职位`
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
    },
    async handleChat(detail) {
      const jobId = detail?.jobInfo?.encryptId
      if (!jobId) return
      try {
        await requestJson(`${ADD_FRIEND_ENDPOINT}?jobId=${encodeURIComponent(jobId)}`)
        this.chatVisible = true
      } catch (err) {
        console.error('[mock-boss] 立即沟通失败', err)
      }
    },
    handleSearch() {
      this.mode = 'search'
      this.loadList({ reset: true })
    },
    // 筛选条件变化后刷新一次列表，对齐真实站点的行为；mock 不做真实过滤
    handleFilterChange() {
      this.loadList({ reset: true })
    },
    activateRecommend() {
      this.mode = 'recommend'
      this.loadList({ reset: true })
    },
    activateExpect(index) {
      this.mode = 'expect'
      this.activeExpectIndex = index
      this.loadList({ reset: true })
    }
  }
}
</script>

<template>
  <div class="page-jobs-main">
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
      <filter-bar ref="filterBar" />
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
                  <li class="job-card-box">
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
                        <span class="mock-tag mock-tag-ai">AI 判定</span>
                        <span class="mock-tag mock-tag-muted">需运行脚本</span>
                        <span class="mock-tag mock-tag-detail">详情：AI 列表判定</span>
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

          <div class="job-detail-container">
            <job-detail
              :key="detailJobKey"
              :job-data="detailData"
              :loading="detailLoading"
              :chat-visible="chatVisible"
              :show-not-suitable="mode === 'expect'"
              :filter-preview="previewFor(currentJob)"
              :filter-filters="preview.filters"
              @chat="handleChat"
              @close-chat="chatVisible = false"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import FilterBar from './FilterBar.vue'
import JobDetail from './JobDetail.vue'
import {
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
      previewTimer: null,
      preview: {
        mode: 'regex',
        filters: { expectCompanies: [], blockCompanyNameRegExpStr: '' },
        previews: {}
      }
    }
  },
  computed: {
    // 让右侧详情组件随职位重建，和真实页面的切换行为一致
    detailJobKey() {
      return this.currentJob ? this.currentJob.encryptJobId : 'empty'
    }
  },
  mounted() {
    window.addEventListener('scroll', this.handleWindowScroll, { passive: true })
    this.loadUserInfo()
    this.loadList({ reset: true })
    // 配置页打开的预览窗口带 ?live=1：轮询筛选预览，表单改动无需手动刷新
    if (new URLSearchParams(window.location.search).get('live') === '1') {
      this.previewTimer = window.setInterval(() => this.loadPreview(), 1000)
    }
  },
  beforeDestroy() {
    window.removeEventListener('scroll', this.handleWindowScroll)
    if (this.previewTimer) {
      window.clearInterval(this.previewTimer)
      this.previewTimer = null
    }
  },
  methods: {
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
        this.preview = {
          mode: data?.mode === 'ai' ? 'ai' : 'regex',
          filters: data?.filters ?? { expectCompanies: [], blockCompanyNameRegExpStr: '' },
          previews: data?.previews ?? {}
        }
      } catch (err) {
        console.error('[mock-boss] 筛选预览加载失败', err)
      }
    },
    previewFor(job) {
      return this.preview.previews[job.encryptJobId] ?? null
    },
    fieldMatchesOf(job) {
      return job ? this.previewFor(job)?.fieldMatches ?? {} : {}
    },
    highlightJobName(job) {
      return highlightRegex(
        job.jobName,
        this.preview.filters.expectJobNameRegExpStr,
        this.fieldMatchesOf(job).jobName
      )
    },
    highlightJobType(job) {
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
      requestJson(`${DETAIL_ENDPOINT}?jobId=${encodeURIComponent(job.encryptJobId)}`)
        .then((data) => {
          this.detailData = data
        })
        .catch((err) => {
          console.error('[mock-boss] 职位详情加载失败', err)
        })
        .finally(() => {
          this.detailLoading = false
        })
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

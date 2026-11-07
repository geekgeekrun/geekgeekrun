#!/usr/bin/env node
/**
 * Mock 页面与自动开聊脚本之间的契约冒烟测试。
 *
 * 只做浏览器侧验证：页面能渲染、Vue 实例暴露的 data 结构正确、
 * 点卡片会请求详情、点立即沟通会请求 friend/add、滚动会翻页、搜索会过滤。
 * 不启动 daemon，也不写数据库。
 *
 * 用法（先另开一个终端跑 `pnpm dev`）：
 *   node scripts/smoke-contract.mjs
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..')
const repoRoot = path.resolve(packageRoot, '..', '..')

// 复用仓库根 node_modules 里的 puppeteer（mock 包本身不重复安装）
const requireFromRepo = createRequire(path.join(repoRoot, 'package.json'))
const puppeteer = requireFromRepo('puppeteer')

const BASE_URL = process.env.MOCK_SITE_URL || 'http://127.0.0.1:5180'
const PAGE_URL = `${BASE_URL}/web/geek/jobs`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function main() {
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 900 })

  const seen = { userInfo: false, detail: false, addFriend: false, list: 0 }
  page.on('response', (response) => {
    const url = response.url()
    if (url.includes('/wapi/zpuser/wap/getUserInfo.json')) seen.userInfo = true
    if (url.includes('/wapi/zpgeek/job/detail.json')) seen.detail = true
    if (url.includes('/wapi/zpgeek/friend/add.json')) seen.addFriend = true
    if (
      url.includes('/wapi/zpgeek/pc/recommend/job/list.json') ||
      url.includes('/wapi/zpgeek/search/joblist.json')
    ) {
      seen.list += 1
    }
  })

  try {
    await page.goto(PAGE_URL, { waitUntil: 'networkidle2', timeout: 30000 })
    await page.waitForSelector('.job-list-container .rec-job-list li.job-card-box')

    const initial = await page.evaluate(() => {
      const main = document.querySelector('.page-jobs-main')?.__vue__
      const detail = document.querySelector('.job-detail-box')?.__vue__
      return {
        jobCount: main?.jobList?.length ?? 0,
        hasMore: main?.hasMore,
        query: main?.formData?.query,
        currentJobId: main?.currentJob?.encryptJobId ?? '',
        detailId: detail?.data?.jobInfo?.encryptId ?? '',
        detailCompany: detail?.data?.brandComInfo?.brandName ?? '',
        chatText: document.querySelector('.job-detail-box .op-btn.op-btn-chat')?.innerHTML.trim(),
        hasNotSuitable: Boolean(document.querySelector('.job-detail-box .job-detail-operate .not-suitable')),
        cards: document.querySelectorAll('ul.rec-job-list li.job-card-box').length,
        expectLabels: [...document.querySelectorAll('.expect-item')].map((el) => el.textContent.trim())
      }
    })

    assert(seen.userInfo, '页面没有请求 getUserInfo.json')
    assert(initial.jobCount > 0, 'jobList 为空')
    assert(initial.hasMore === true, 'hasMore 初始应为 true')
    assert(initial.query === '', 'formData.query 初始应为空字符串')
    assert(initial.currentJobId, 'currentJob 为空')
    assert(initial.detailId === initial.currentJobId, '详情 data 与 currentJob 不一致')
    assert(initial.detailCompany, '详情缺少公司名')
    assert(initial.chatText === '立即沟通', `沟通按钮文本不对：${initial.chatText}`)
    assert(initial.hasNotSuitable, '期望推荐详情应渲染「不合适」入口')
    assert(
      initial.expectLabels.includes('前端开发工程师(天津)'),
      `期望标签没有天津：${initial.expectLabels.join(' / ')}`
    )
    assert(
      !initial.expectLabels.some((label) => label.includes('杭州')),
      `期望标签仍在显示杭州：${initial.expectLabels.join(' / ')}`
    )

    if (process.env.MOCK_SCREENSHOT_PATH) {
      await page.screenshot({ path: process.env.MOCK_SCREENSHOT_PATH })
    }

    // 筛选条：脚本会 hover 下拉项再点选项；这里走一遍同样的操作
    await page.hover('[data-placeholder="工作经验"]')
    await new Promise((resolve) => setTimeout(resolve, 200))
    await page.click('[ka="sel-job-rec-exp-104"]')
    const experienceSelected = await page.evaluate(() =>
      document.querySelector('[data-placeholder="工作经验"]').classList.contains('is-select')
    )
    assert(experienceSelected, '工作经验下拉没有进入选中态')

    await page.click('[ka="switch_city_dialog_open"]')
    await page.waitForSelector('.city-select-dialog .city-select-wrapper', { timeout: 5000 })
    await page.evaluate(() => {
      const city = [...document.querySelectorAll('.city-list-hot li')].find(
        (el) => el.textContent.trim() === '北京'
      )
      city.click()
    })
    const cityLabel = await page.evaluate(() => {
      const el = document.querySelector('[ka="switch_city_dialog_open"]')
      return { text: el.textContent.trim(), active: el.classList.contains('active') }
    })
    assert(cityLabel.active && cityLabel.text === '北京', '城市筛选没有写入选中城市')

    // 点第二个职位：脚本在这里会等 detail.json
    const secondJobId = await page.evaluate(() => {
      return document.querySelector('.page-jobs-main').__vue__.jobList[1].encryptJobId
    })
    const firstDetailUid = await page.evaluate(() => {
      return document.querySelector('.job-detail-box')?.__vue__?._uid ?? null
    })
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/wapi/zpgeek/job/detail.json') && res.status() === 200,
        { timeout: 10000 }
      ),
      page.evaluate(() => {
        document.querySelectorAll('ul.rec-job-list li.job-card-box')[1].click()
      })
    ])
    await new Promise((resolve) => setTimeout(resolve, 300))

    const afterClick = await page.evaluate(() => {
      const detail = document.querySelector('.job-detail-box')?.__vue__
      return {
        detailId: detail?.data?.jobInfo?.encryptId ?? '',
        detailUid: detail?._uid ?? null,
        chatText: document.querySelector('.job-detail-box .op-btn.op-btn-chat')?.innerHTML.trim()
      }
    })
    assert(seen.detail, '点击卡片没有触发 detail.json')
    assert(afterClick.detailId === secondJobId, '点击后详情没有切到目标职位')
    assert(
      afterClick.detailUid !== null && afterClick.detailUid !== firstDetailUid,
      '右侧详情组件没有按 jobId 重建'
    )
    assert(afterClick.chatText === '立即沟通', '切换后沟通按钮文本不对')

    // 立即沟通：成功后应展示全局遮罩，结构对齐真实站点
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/wapi/zpgeek/friend/add.json') && res.status() === 200,
        { timeout: 10000 }
      ),
      page.click('.job-detail-box .op-btn.op-btn-chat')
    ])
    await page.waitForSelector('.greet-boss-dialog .greet-boss-footer .cancel-btn', { timeout: 5000 })
    assert(seen.addFriend, '没有请求 friend/add.json')
    const greet = await page.evaluate(() => {
      const dialog = document.querySelector('.greet-boss-dialog')
      return {
        position: getComputedStyle(dialog).position,
        title: dialog.querySelector('.greet-boss-title')?.textContent.trim() ?? '',
        message: dialog.querySelector('.greet-boss-message')?.textContent.trim() ?? '',
        cancel: dialog.querySelector('.greet-boss-footer .cancel-btn')?.textContent.trim() ?? '',
        confirm: dialog.querySelector('.greet-boss-footer .confirm-btn')?.textContent.trim() ?? ''
      }
    })
    assert(greet.position === 'fixed', `遮罩没有铺满视口：position=${greet.position}`)
    assert(greet.title === '已向BOSS发送消息', `遮罩标题不对：${greet.title}`)
    assert(greet.message.length > 0, '遮罩没有展示打招呼内容')
    assert(greet.cancel === '留在页', `取消按钮文本不对：${greet.cancel}`)
    assert(greet.confirm === '继续沟通', `确认按钮文本不对：${greet.confirm}`)
    await page.click('.greet-boss-dialog .greet-boss-footer .cancel-btn')
    await page.waitForFunction(() => !document.querySelector('.greet-boss-dialog'), { timeout: 5000 })

    // 标记不合适：入口只在期望推荐页出现
    const notSuitableEntry = await page.$('.job-detail-box .job-detail-operate .not-suitable')
    assert(notSuitableEntry, '期望推荐详情没有「不合适」入口')
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/wapi/zpgeek/negativefeedback/reasons.json'),
        { timeout: 10000 }
      ),
      page.click('.job-detail-box .job-detail-operate .not-suitable')
    ])
    await page.waitForSelector('.zp-dialog-wrap.zp-feedback-dialog .zp-type-item', { timeout: 5000 })
    const feedback = await page.evaluate(() => {
      const dialog = document.querySelector('.zp-dialog-wrap.zp-feedback-dialog')
      return {
        title: dialog.querySelector('.zp-dialog-title')?.textContent.trim() ?? '',
        sections: [...dialog.querySelectorAll('.zp-type-title')].map((el) => el.textContent.trim()),
        items: [...dialog.querySelectorAll('.zp-type-item')].map((el) =>
          el.getAttribute('title')
        )
      }
    })
    assert(feedback.title === '选择原因，减少不合适职位推荐', `不合适弹窗标题不对：${feedback.title}`)
    for (const section of ['不太感兴趣', '效率反馈', '其他反馈']) {
      assert(feedback.sections.includes(section), `不合适弹窗缺少分区：${section}`)
    }
    const companyReasonTitle = feedback.items.find((title) => title?.includes('公司'))
    assert(companyReasonTitle, '不合适弹窗缺少公司原因')
    assert(
      feedback.items.some((title) => title?.includes('薪资')),
      '不合适弹窗缺少薪资原因'
    )
    await page.evaluate((title) => {
      const item = [...document.querySelectorAll('.zp-dialog-wrap.zp-feedback-dialog .zp-type-item')].find(
        (el) => el.getAttribute('title') === title
      )
      item.click()
    }, companyReasonTitle)
    await page.waitForFunction(
      () =>
        !document
          .querySelector('.zp-dialog-wrap.zp-feedback-dialog .zp-btn-sure')
          ?.classList.contains('zp-btn-disabled'),
      { timeout: 5000 }
    )
    const saveResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/wapi/zpgeek/negativefeedback/save.json'),
      { timeout: 10000 }
    )
    await page.click('.zp-dialog-wrap.zp-feedback-dialog .zp-dialog-footer .zp-btn.zp-btn-sure')
    const saveResponse = await saveResponsePromise
    assert(
      /(?:^|&)code=\d+/.test(saveResponse.request().postData() ?? ''),
      '标记不合适没有提交原因 code'
    )
    await page.waitForFunction(
      () => !document.querySelector('.zp-dialog-wrap.zp-feedback-dialog'),
      { timeout: 5000 }
    )

    // 滚动翻页
    const listBefore = await page.evaluate(
      () => document.querySelector('.page-jobs-main').__vue__.jobList.length
    )
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    for (let i = 0; i < 20; i += 1) {
      const grew = await page.evaluate(
        (before) => document.querySelector('.page-jobs-main').__vue__.jobList.length > before,
        listBefore
      )
      if (grew) break
      await new Promise((resolve) => setTimeout(resolve, 200))
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    }
    const listAfter = await page.evaluate(
      () => document.querySelector('.page-jobs-main').__vue__.jobList.length
    )
    assert(listAfter > listBefore, `滚动后列表没有增长：${listBefore} → ${listAfter}`)

    // 假搜索
    const searchResponse = page.waitForResponse(
      (res) => res.url().includes('/wapi/zpgeek/search/joblist.json') && res.status() === 200,
      { timeout: 10000 }
    )
    await page.click('.c-search-input .search-input-box input')
    await page.evaluate(() => {
      const input = document.querySelector('.c-search-input .search-input-box input')
      input.value = ''
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await page.type('.c-search-input .search-input-box input', '前端', { delay: 30 })
    await page.keyboard.press('Enter')
    await searchResponse
    await new Promise((resolve) => setTimeout(resolve, 400))

    const searched = await page.evaluate(() => {
      const main = document.querySelector('.page-jobs-main')?.__vue__
      return {
        count: main?.jobList?.length ?? 0,
        hasMore: main?.hasMore,
        query: main?.formData?.query,
        firstDetailId: document.querySelector('.job-detail-box')?.__vue__?.data?.jobInfo?.encryptId ?? ''
      }
    })
    assert(searched.query === '前端', `搜索关键词没有同步到 formData：${searched.query}`)
    assert(searched.count > 0, '搜索结果为空')
    assert(searched.firstDetailId, '搜索后没有自动选中详情')
    const searchEntry = await page.$('.job-detail-box .job-detail-operate .not-suitable')
    assert(!searchEntry, '搜索模式下不应出现「不合适」入口')

    console.log('mock 站点契约冒烟通过')
    console.log(
      JSON.stringify(
        {
          initialJobs: initial.jobCount,
          afterScroll: listAfter,
          searchJobs: searched.count,
          requests: seen
        },
        null,
        2
      )
    )
  } finally {
    await browser.close()
  }
}

main().catch((err) => {
  console.error('[smoke] 失败：', err instanceof Error ? err.message : err)
  process.exitCode = 1
})

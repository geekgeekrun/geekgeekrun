import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  createIsolatedRuntimeDir,
  launchApp,
  closeApp,
  findWindow,
  waitForDaemonReady
} from './fixtures/electron-app'
import { waitForGtagEvent, readGtagEventsForRuntime } from './fixtures/analytics-events'

/**
 * 自动开聊配置页（GeekAutoStartChatWithBoss）E2E —— 纯本地，不触发 BOSS 站内交互。
 * 覆盖 XMind「Boss炸弹」里非 BOSS 的场景：页面渲染、字段回显、仅保存配置写盘、
 * v0.14.0 的城市选择器（自由组合多选 / 确定回显 / 取消不变 / 写入 boss.json）。
 *
 * 隔离：GEEKGEEKRUN_HOME 临时目录；测试前把 boss.json 种子写入 config/，页面挂载经
 * fetch-config-file-content 回显；仅保存配置经 save-config-file-from-ui 写回，断言读盘内容。
 */

// 与 default-config-file/boss.json 对齐的最小基线（combineRecommendJobFilterType=2 固定组合）
const DEFAULT_BOSS = {
  configVersion: 1,
  expectCompanies: [],
  combineRecommendJobFilterType: 2,
  anyCombineRecommendJobFilter: {
    cityList: [],
    salaryList: [],
    experienceList: [],
    degreeList: [],
    scaleList: [],
    industryList: []
  },
  staticCombineRecommendJobFilterConditions: [],
  isSkipEmptyConditionForCombineRecommendJobFilter: false,
  expectJobRegExpStr: '',
  expectJobNameRegExpStr: '',
  expectJobTypeRegExpStr: '',
  expectJobDescRegExpStr: '',
  jobNotMatchStrategy: 1,
  jobNotActiveStrategy: 1,
  markAsNotActiveSelectedTimeRange: 7,
  expectCityList: [],
  expectCityNotMatchStrategy: 3,
  strategyScopeOptionWhenMarkJobCityNotMatch: 2,
  jobDetailRegExpMatchLogic: 1,
  autoReminder: {
    throttleIntervalMinutes: 10,
    rechatLimitDay: 21,
    geminiApiKey: '',
    rechatContentSource: 1,
    recentMessageQuantityForLlm: 8,
    rechatLlmFallback: 1,
    onlyRemindBossWithExpectJobType: true
  },
  jobSourceList: [{ type: 'expect', enabled: true }],
  isSageTimeEnabled: true,
  sageTimeOpTimes: 100,
  sageTimePauseMinute: 15,
  blockCompanyNameRegExpStr: ''
}

const CONFIG_HASH = '#/main-layout/GeekAutoStartChatWithBoss'

test.describe('自动开聊配置页（非 BOSS）', () => {
  test.describe.configure({ mode: 'serial' })

  let runtimeDir: string
  let app: ElectronApplication
  let page: Page

  async function launchWithBoss(
    override: Record<string, unknown> = {},
    extraConfig: Record<string, unknown> = {}
  ) {
    runtimeDir = createIsolatedRuntimeDir()
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'boss.json'),
      JSON.stringify({ ...DEFAULT_BOSS, ...override })
    )
    for (const [name, content] of Object.entries(extraConfig)) {
      fs.writeFileSync(
        path.join(runtimeDir, 'config', name),
        JSON.stringify(content)
      )
    }
    app = await launchApp(runtimeDir)
    page = await app.firstWindow()
    // 强制路由到配置页（对抗 BootstrapSplash 自动跳转），等“仅保存配置”出现即渲染完成
    await expect
      .poll(
        async () => {
          await page.evaluate((h) => {
            if (window.location.hash !== h) window.location.hash = h
          }, CONFIG_HASH)
          return page.getByRole('button', { name: '仅保存配置' }).count()
        },
        { timeout: 30_000, intervals: [400], message: '等待配置页渲染' }
      )
      .toBeGreaterThan(0)
  }

  function readSavedBoss() {
    return JSON.parse(fs.readFileSync(path.join(runtimeDir, 'config', 'boss.json'), 'utf-8'))
  }

  function readTargetCompanyList() {
    return JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'target-company-list.json'), 'utf-8')
    )
  }

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // 后台进程可能短暂占用
    }
  })

  test('外部（Agent / MCP）启动的任务：配置页接管弹出运行遮罩，结束后呈现终态', async () => {
    await launchWithBoss()
    const daemon = await waitForDaemonReady(runtimeDir)

    // 用一个「只会挂住」的假 worker 冒充自动开聊：本用例只验证界面链路，
    // 不触发 BOSS 站内交互、也不启动真实浏览器。
    const startRes = await fetch(`${daemon.endpoint}/api/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${daemon.token}`
      },
      body: JSON.stringify({
        workerId: 'geekAutoStartWithBossMain',
        command: process.execPath,
        args: ['-e', 'setInterval(() => {}, 1000)'],
        // 守护进程默认会按 Electron 运行时拉起 worker；显式要求 Node 模式，
        // 否则该假 worker 会以 GUI 进程启动并受默认 userData 单实例锁影响。
        env: { ELECTRON_RUN_AS_NODE: '1' }
      })
    })
    expect(startRes.status).toBe(202)

    // 不是本页点「开始」启动的，也要在 2 秒一次的任务轮询里被接管
    await expect(page.locator('.el-overlay.running-overlay__modal')).toBeVisible({
      timeout: 15_000
    })
    await expect(page.getByRole('button', { name: '结束任务' })).toBeVisible()

    // 外部结束任务后，界面应收到 worker-exited 并切到终态（不是永远「运行中」）
    const stopRes = await fetch(
      `${daemon.endpoint}/api/tasks/geekAutoStartWithBossMain/stop`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${daemon.token}` }
      }
    )
    expect(stopRes.status).toBe(200)
    await expect(page.getByRole('button', { name: '关闭' })).toBeVisible({ timeout: 15_000 })
  })

  test('摸鱼模式：进度/倒计时展示，「立即结束」送达守护进程，运行结束后消失', async () => {
    await launchWithBoss()
    const daemon = await waitForDaemonReady(runtimeDir)
    const auth = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${daemon.token}`
    }

    const startRes = await fetch(`${daemon.endpoint}/api/tasks`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        workerId: 'geekAutoStartWithBossMain',
        command: process.execPath,
        args: ['-e', 'setInterval(() => {}, 1000)'],
        env: { ELECTRON_RUN_AS_NODE: '1' }
      })
    })
    expect(startRes.status).toBe(202)
    await expect(page.locator('.el-overlay.running-overlay__modal')).toBeVisible({
      timeout: 15_000
    })

    // worker 直接推状态（真实运行时由 SageTimeGuiPlugin 推同样形状的消息）
    const sendSageState = (state: unknown) =>
      fetch(`${daemon.endpoint}/api/tasks/geekAutoStartWithBossMain/gui-message`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ data: { type: 'sage-time-state', state } })
      })

    // 未启用：不展示
    await sendSageState({
      enabled: false,
      opTimes: 100,
      pauseMinute: 15,
      recordedOpCount: 0,
      totalEnabledTimes: 0,
      phase: 'counting',
      sageTimeEndAt: null
    })
    await expect(page.getByText(/次请求后进入摸鱼模式/)).toHaveCount(0)

    // 计数阶段：还剩多少次请求
    await sendSageState({
      enabled: true,
      opTimes: 100,
      pauseMinute: 15,
      recordedOpCount: 40,
      totalEnabledTimes: 0,
      phase: 'counting',
      sageTimeEndAt: null
    })
    await expect(page.getByText('60次请求后进入摸鱼模式')).toBeVisible({ timeout: 10_000 })

    // 摸鱼阶段：倒计时 + 「立即结束」
    await sendSageState({
      enabled: true,
      opTimes: 100,
      pauseMinute: 15,
      recordedOpCount: 101,
      totalEnabledTimes: 1,
      phase: 'saging',
      pauseMs: 900_000,
      sageTimeEndAt: Date.now() + 90_000
    })
    await expect(page.getByText(/\d+秒后结束摸鱼模式/)).toBeVisible({ timeout: 10_000 })

    // 版面：进度条左端与「运行自动开聊」文字对齐、4px 高、上方紧凑、下方留出更大间距
    const stepBox = await page.getByText('运行自动开聊', { exact: true }).boundingBox()
    const barBox = await page.locator('.sage-time-progress').boundingBox()
    expect(stepBox && barBox).toBeTruthy()
    expect(Math.abs(barBox!.x - stepBox!.x)).toBeLessThanOrEqual(2)
    expect(barBox!.height).toBeLessThanOrEqual(5)
    expect(barBox!.y - (stepBox!.y + stepBox!.height)).toBeLessThan(10)
    const stopBox = await page.getByRole('button', { name: '结束任务' }).boundingBox()
    expect(stopBox!.y - (barBox!.y + barBox!.height)).toBeGreaterThan(12)

    await page.getByRole('button', { name: '立即结束' }).click()

    // 点击只放一个标记，读取即清除
    await expect
      .poll(
        async () => {
          const res = await fetch(
            `${daemon.endpoint}/api/tasks/geekAutoStartWithBossMain/sage-time/skip-requested`,
            { headers: { Authorization: `Bearer ${daemon.token}` } }
          )
          return ((await res.json()) as { skipRequested?: boolean }).skipRequested
        },
        { timeout: 10_000 }
      )
      .toBe(true)

    // 运行结束后直接消失（遮罩保留以呈现退出态）
    await fetch(`${daemon.endpoint}/api/tasks/geekAutoStartWithBossMain/stop`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${daemon.token}` }
    })
    await expect(page.getByRole('button', { name: '关闭' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/秒后结束摸鱼模式|次请求后进入摸鱼模式/)).toHaveCount(0)
  })

  test('摸鱼状态跨 worker 自动重启保留（内存，不落盘）', async () => {
    await launchWithBoss()
    const daemon = await waitForDaemonReady(runtimeDir)
    const auth = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${daemon.token}`
    }

    // 假 worker：2.5s 后以非 0 退出 → 守护进程按可重启原因自动拉起新进程
    const startRes = await fetch(`${daemon.endpoint}/api/tasks`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        workerId: 'geekAutoStartWithBossMain',
        command: process.execPath,
        args: ['-e', 'setTimeout(() => process.exit(1), 2500)'],
        env: { ELECTRON_RUN_AS_NODE: '1' }
      })
    })
    expect(startRes.status).toBe(202)
    await expect(page.locator('.el-overlay.running-overlay__modal')).toBeVisible({
      timeout: 15_000
    })

    const sageUrl = `${daemon.endpoint}/api/tasks/geekAutoStartWithBossMain`
    const sendState = await fetch(`${sageUrl}/gui-message`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        data: {
          type: 'sage-time-state',
          state: {
            enabled: true,
            opTimes: 100,
            pauseMinute: 15,
            recordedOpCount: 40,
            totalEnabledTimes: 1,
            phase: 'counting',
            sageTimeEndAt: null
          }
        }
      })
    })
    expect(sendState.status).toBe(202)
    await expect(page.getByText('60次请求后进入摸鱼模式')).toBeVisible({ timeout: 10_000 })

    // 等第一次自动重启完成：新任务的登记里应带着上一份快照
    await expect
      .poll(
        async () => {
          const res = await fetch(`${sageUrl}/sage-time/state`, {
            headers: { Authorization: `Bearer ${daemon.token}` }
          })
          const body = (await res.json()) as { state?: { recordedOpCount?: number } | null }
          return body?.state?.recordedOpCount
        },
        { timeout: 15_000 }
      )
      .toBe(40)

    // 界面仍应显示重启前的计数，而不是跳回满阈值
    await page.waitForTimeout(2500)
    await expect(page.getByText('60次请求后进入摸鱼模式')).toBeVisible()

    await fetch(`${sageUrl}/stop`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${daemon.token}` }
    })
    await expect(page.getByRole('button', { name: '关闭' })).toBeVisible({ timeout: 15_000 })
  })

  test('渲染 + 点击“仅保存配置”写回 boss.json', async () => {
    await launchWithBoss()
    await expect(page.getByRole('button', { name: '仅保存配置' })).toBeVisible()
    await expect(page.getByRole('button', { name: /保存配置，并开始求职/ })).toBeVisible()
    await expect(page.getByText('筛选条件遍历方式')).toBeVisible()
    // 公共职位筛选条件入口与字段级开关已整体退役
    await expect(page.getByText('公共职位筛选条件')).toHaveCount(0)
    await expect(page.getByText('使用在“公共职位筛选条件”中设置的值')).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: '填入公共职位筛选条件的值' })
    ).toHaveCount(0)

    // 固定组合的静态条件表是异步挂载的，先等它稳定再点保存，避免点击落空
    await expect(page.getByText('当前组合条件数：1')).toBeVisible()
    // 保存按钮存在渲染层竞态：第一次点击偶发不触发 handler，失败后重试点击
    await expect(async () => {
      await page.getByRole('button', { name: '仅保存配置' }).click()
      await expect(page.locator('.el-message', { hasText: '配置保存成功' }).first()).toBeVisible({
        timeout: 3_000
      })
    }).toPass({ timeout: 20_000 })
    // boss.json 已写回，遍历方式仍为固定组合（新用户默认）
    expect(readSavedBoss().combineRecommendJobFilterType).toBe(2)

    // 埋点：保存点击（已脱敏）与保存成功/配置快照
    const saveClicked = await waitForGtagEvent(runtimeDir, 'save_config_clicked')
    expect(saveClicked.params).not.toHaveProperty('expect_job_name_reg_exp_str')
    expect(saveClicked.params).not.toHaveProperty('expect_job_type_reg_exp_str')
    expect(saveClicked.params).not.toHaveProperty('expect_job_desc_reg_exp_str')
    expect(saveClicked.params).toHaveProperty('has_expect_job_name_regex')
    expect(saveClicked.params).toHaveProperty('expect_companies_count')
    await waitForGtagEvent(runtimeDir, 'config_saved')
    await waitForGtagEvent(runtimeDir, 'app_state_snapshot')
  })

  test('遗留公共配置：打开时回填，保存时完成迁移', async () => {
    const switches = {
      city: true,
      salary: true,
      jobDetail: true,
      blockCompanyNameRegExpStr: true,
      expectCompanies: true
    }
    const shared = {
      expectCityList: ['北京', '上海'],
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 30,
      expectSalaryHigh: 50,
      jobDetailRegExpMatchLogic: 2,
      expectJobNameRegExpStr: 'Java',
      expectJobTypeRegExpStr: '后端开发',
      expectJobDescRegExpStr: '微服务',
      blockCompanyNameRegExpStr: '外包',
      expectCompanies: ['新公司A', '新公司B']
    }
    await launchWithBoss(
      {
        configVersion: 0,
        fieldsForUseCommonConfig: switches,
        expectCityList: ['旧城市'],
        expectSalaryCalculateWay: 1,
        expectSalaryLow: 10,
        expectJobNameRegExpStr: '旧名称',
        blockCompanyNameRegExpStr: '旧屏蔽'
      },
      {
        'common-job-condition-config.json': shared,
        'target-company-list.json': ['旧公司']
      }
    )

    // 打开页面只回填，不改磁盘
    expect(readSavedBoss().fieldsForUseCommonConfig).toEqual(switches)
    expect(readSavedBoss().configVersion).toBe(0)
    expect(readTargetCompanyList()).toEqual(['旧公司'])

    await expect(page.getByPlaceholder('置空表示“不限公司，任意公司都可以投递”')).toHaveValue(
      '新公司A,新公司B'
    )
    await expect(page.locator('.el-tag').filter({ hasText: '北京' })).toBeVisible()
    await expect(
      page
        .locator('.el-form-item')
        .filter({ hasText: '职位名称正则（不区分大小写）' })
        .locator('textarea')
    ).toHaveValue('Java')
    await expect(
      page
        .locator('.el-form-item')
        .filter({ hasText: '职位类型正则（推荐填写，不区分大小写）' })
        .locator('textarea')
    ).toHaveValue('后端开发')
    await expect(
      page
        .locator('.el-form-item')
        .filter({ hasText: '职位描述正则（不区分大小写）' })
        .locator('textarea')
    ).toHaveValue('微服务')
    await expect(
      page.locator('[data-salary-type="1"] .el-input-number input').first()
    ).toHaveValue('30')
    await expect(page.getByPlaceholder(/不会被标记为不合适/)).toHaveValue('外包')

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })

    const saved = readSavedBoss()
    expect(saved).not.toHaveProperty('fieldsForUseCommonConfig')
    expect(saved.configVersion).toBe(1)
    expect(saved.expectCityList).toEqual(['北京', '上海'])
    expect(saved.expectSalaryCalculateWay).toBe(2)
    expect(saved.expectSalaryLow).toBe(30)
    expect(saved.expectSalaryHigh).toBe(50)
    expect(saved.jobDetailRegExpMatchLogic).toBe(2)
    expect(saved.expectJobNameRegExpStr).toBe('Java')
    expect(saved.expectJobTypeRegExpStr).toBe('后端开发')
    expect(saved.expectJobDescRegExpStr).toBe('微服务')
    expect(saved.blockCompanyNameRegExpStr).toBe('外包')
    expect(saved.expectCompanies).toEqual(['新公司A', '新公司B'])
    // target 只作为备份，保存不再写它
    expect(readTargetCompanyList()).toEqual(['旧公司'])
  })

  test('多计薪方式：默认只勾月薪 K，可切换日薪并校验至少一项', async () => {
    await launchWithBoss()
    await expect(page.getByRole('button', { name: '仅保存配置' })).toBeVisible()

    const expectedLabels = [
      '全职 - 月薪（k / 千元）或 总包（万元）',
      '兼职 - 按月计薪（元/月）',
      '兼职 - 按周计薪（元/周）',
      '实习 / 兼职 - 按日计薪（元/天）',
      '兼职 - 按小时计薪（元/时）'
    ]
    for (const [index, label] of expectedLabels.entries()) {
      const type = index + 1
      await expect(page.locator(`[data-salary-type="${type}"]`)).toBeVisible()
      await expect(page.locator(`[data-salary-type="${type}"] .el-checkbox`)).toContainText(
        label
      )
    }

    const typeCheckbox = (type: number) =>
      page.locator(`[data-salary-type="${type}"] input[type="checkbox"]`)
    const typeInput = (type: number) =>
      page.locator(`[data-salary-type="${type}"] .el-input-number input`)

    // 默认只勾月薪 K；其余四组未勾且输入禁用
    await expect(typeCheckbox(1)).toBeChecked()
    for (const type of [2, 3, 4, 5]) {
      await expect(typeCheckbox(type)).not.toBeChecked()
      await expect(typeInput(type).first()).toBeDisabled()
    }

    // 勾选日薪并填写范围；取消勾选月薪 K 后，月薪组置灰、日薪组可用
    await page.locator('[data-salary-type="4"] .el-checkbox').click()
    await expect(typeCheckbox(4)).toBeChecked()
    await typeInput(4).nth(0).fill('1000')
    await typeInput(4).nth(0).press('Tab')
    await typeInput(4).nth(1).fill('1200')
    await typeInput(4).nth(1).press('Tab')

    await page.locator('[data-salary-type="1"] .el-checkbox').click()
    await expect(typeCheckbox(1)).not.toBeChecked()
    await expect(typeInput(1).first()).toBeDisabled()
    await expect(typeInput(4).nth(0)).toBeEnabled()

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })

    const saved = readSavedBoss()
    expect(saved.expectSalaryTypeList).toEqual([4])
    expect(saved.expectSalaryDayYuanLow).toBe(1000)
    expect(saved.expectSalaryDayYuanHigh).toBe(1200)
    expect(saved.configVersion).toBe(1)

    // 一个都不勾选时保存被拦住
    await page.locator('[data-salary-type="4"] .el-checkbox').click()
    await expect(typeCheckbox(4)).not.toBeChecked()
    await page.getByRole('button', { name: '仅保存配置' }).click()
    const salaryTypeError = page.locator('.el-form-item__error', {
      hasText: '至少选择一种计薪方式'
    })
    await expect(salaryTypeError).toBeVisible()
    // 提示参与文档流（不带绝对定位压住输入行），并与上方内容留 10px 间距
    const salaryTypeErrorStyle = await salaryTypeError.evaluate((el) => {
      const style = getComputedStyle(el)
      return { position: style.position, marginTop: style.marginTop }
    })
    expect(salaryTypeErrorStyle.position).toBe('static')
    expect(salaryTypeErrorStyle.marginTop).toBe('10px')
    // 保存被拦住，落盘内容仍是上一次成功的 [4]
    expect(readSavedBoss().expectSalaryTypeList).toEqual([4])

    await waitForGtagEvent(
      runtimeDir,
      'expect_salary_type_toggled',
      (e) => e.params.type === 4 && e.params.checked === true
    )
    await waitForGtagEvent(
      runtimeDir,
      'expect_salary_type_toggled',
      (e) => e.params.type === 1 && e.params.checked === false
    )
  })

  test('多计薪方式：总包换算表紧跟在月薪输入框下方', async () => {
    await launchWithBoss({
      expectSalaryTypeList: [1],
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 30,
      expectSalaryHigh: 50
    })
    await expect(page.getByRole('button', { name: '仅保存配置' })).toBeVisible()

    const monthKGroup = page.locator('[data-salary-type="1"]')
    await expect(monthKGroup).toContainText('薪资范围满足以下条件的职位将会被匹配')
    const table = monthKGroup.locator('table').first()
    await expect(table).toBeVisible()
    await expect(table).toContainText('月薪下限')
    await expect(table).toContainText('12薪')
    // 表格是 flex 子项，必须保持内容宽度/行高，不能被压成一条线
    const tableBox = await table.boundingBox()
    expect(tableBox?.width ?? 0).toBeGreaterThan(100)
    expect(tableBox?.height ?? 0).toBeGreaterThan(100)
    // 表格不在另外的组里，而是紧跟在月薪 K 组的输入框下方
    await expect(page.locator('[data-salary-type="2"]')).not.toContainText(
      '薪资范围满足以下条件的职位将会被匹配'
    )
  })

  test('多计薪方式：类型 1 的筛选方式独占一行，占位与单位正确', async () => {
    await launchWithBoss({ expectSalaryLow: 20 })
    await expect(page.getByRole('button', { name: '仅保存配置' })).toBeVisible()

    const group = page.locator('[data-salary-type="1"]')
    const checkbox = group.locator('.el-checkbox').first()
    const radios = group.locator('.el-radio-button')
    const rangeInputs = group.locator('.el-input-number input')

    // 月薪 / 总包不再用下拉，两个分段按钮同时可见
    await expect(group.locator('.el-select')).toHaveCount(0)
    await expect(radios).toHaveCount(2)
    await expect(radios.nth(0)).toContainText('月薪（K）')
    await expect(radios.nth(1)).toContainText('总包（万元/年）')
    await expect(rangeInputs).toHaveCount(2)
    await expect(rangeInputs.nth(0)).toHaveAttribute('placeholder', '不限')
    await expect(rangeInputs.nth(1)).toHaveAttribute('placeholder', '不限')
    // 单位只在该侧有值时出现；预置了月薪下限 20
    await expect(group.locator('.el-input__suffix').first()).toContainText('千元')

    const groupBox = await group.boundingBox()
    const checkboxBox = await checkbox.boundingBox()
    const radioBox = await radios.first().boundingBox()
    expect(groupBox?.width ?? 0).toBeGreaterThan(350)
    expect(groupBox?.width ?? 0).toBeLessThanOrEqual(410)
    expect(radioBox?.y ?? 0).toBeGreaterThan(
      (checkboxBox?.y ?? 0) + (checkboxBox?.height ?? 0) - 1
    )

    await radios.nth(1).click()
    await expect(group.locator('.el-input__suffix').first()).toContainText('万元')
  })

  test('多计薪方式：保存后回填勾选与日薪范围', async () => {
    await launchWithBoss({
      expectSalaryTypeList: [1, 4],
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200
    })
    await expect(page.getByRole('button', { name: '仅保存配置' })).toBeVisible()

    await expect(
      page.locator('[data-salary-type="1"] input[type="checkbox"]')
    ).toBeChecked()
    await expect(
      page.locator('[data-salary-type="4"] input[type="checkbox"]')
    ).toBeChecked()
    await expect(
      page.locator('[data-salary-type="4"] .el-input-number input').nth(0)
    ).toHaveValue('1000')
    await expect(
      page.locator('[data-salary-type="4"] .el-input-number input').nth(1)
    ).toHaveValue('1200')
    // 未勾选类型仍然禁用
    await expect(
      page.locator('[data-salary-type="5"] .el-input-number input').first()
    ).toBeDisabled()
  })

  test('多计薪方式：五种类型都能保存并回填', async () => {
    const savedSalary = {
      expectSalaryTypeList: [1, 2, 3, 4, 5],
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      expectSalaryMonthYuanLow: 10000,
      expectSalaryMonthYuanHigh: 15000,
      expectSalaryWeekYuanLow: 1000,
      expectSalaryWeekYuanHigh: 1200,
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200,
      expectSalaryHourYuanLow: 100,
      expectSalaryHourYuanHigh: 500
    }
    await launchWithBoss(savedSalary)
    await expect(page.getByRole('button', { name: '仅保存配置' })).toBeVisible()

    const expectedValues = [
      [1, '20', '35'],
      [2, '10000', '15000'],
      [3, '1000', '1200'],
      [4, '1000', '1200'],
      [5, '100', '500']
    ] as const

    for (const [type, low, high] of expectedValues) {
      await expect(
        page.locator(`[data-salary-type="${type}"] input[type="checkbox"]`)
      ).toBeChecked()
      const inputs = page.locator(`[data-salary-type="${type}"] .el-input-number input`)
      await expect(inputs.nth(0)).toHaveValue(low)
      await expect(inputs.nth(1)).toHaveValue(high)
      await expect(inputs.nth(0)).toHaveAttribute('placeholder', '不限')
      await expect(inputs.nth(1)).toHaveAttribute('placeholder', '不限')
    }

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })

    const saved = readSavedBoss()
    for (const [key, value] of Object.entries(savedSalary)) {
      expect(saved[key]).toEqual(value)
    }
  })

  test('多计薪方式：配置页月薪切总包按 12 个月换算', async () => {
    await launchWithBoss({
      expectSalaryTypeList: [1],
      expectSalaryCalculateWay: 1,
      expectSalaryLow: 20,
      expectSalaryHigh: 35
    })
    await expect(page.getByRole('button', { name: '仅保存配置' })).toBeVisible()
    const group = page.locator('[data-salary-type="1"]')
    const inputs = group.locator('.el-input-number input')
    await group.locator('.el-radio-button', { hasText: '总包' }).click()
    await expect(inputs.nth(0)).toHaveValue('24')
    await expect(inputs.nth(1)).toHaveValue('42')
  })

  test('旧公司名单文件迁移进 boss.json 并写入配置版本', async () => {
    await launchWithBoss(
      { configVersion: 0 },
      { 'target-company-list.json': ['公司A', '公司B'] }
    )

    // 打开页面只回填，不写盘
    expect(readSavedBoss().configVersion).toBe(0)
    await expect(page.getByPlaceholder('置空表示“不限公司，任意公司都可以投递”')).toHaveValue(
      '公司A,公司B'
    )

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })

    const saved = readSavedBoss()
    expect(saved.configVersion).toBe(1)
    expect(saved.expectCompanies).toEqual(['公司A', '公司B'])
    expect(readTargetCompanyList()).toEqual(['公司A', '公司B'])
  })

  test('使用大模型解读筛选条件：弹窗展示解读且载荷不含凭据', async () => {
    await launchWithBoss(
      {
        expectCityList: ['北京'],
        expectSalaryCalculateWay: 1,
        expectSalaryLow: 20,
        expectJobNameRegExpStr: '前端'
      },
      { 'dingtalk.json': { groupRobotAccessToken: 'secret-dingtalk-token' } }
    )
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:explain-filters')
      ipcMain.handle('filter-authoring:explain-filters', async (event, payload) => {
        const requestId = payload?.requestId
        event.sender.send('filter-authoring:explain-filters-chunk', {
          requestId,
          type: 'reasoning',
          delta: '先看城市。'
        })
        event.sender.send('filter-authoring:explain-filters-chunk', {
          requestId,
          type: 'content',
          delta: '流式片段。'
        })
        await new Promise((resolve) => setTimeout(resolve, 4000))
        return {
          explanation: `【当前条件总览】\n${JSON.stringify(payload.config)}`,
          reasoning: '先看城市。'
        }
      })
    })

    await page.getByRole('button', { name: '使用大模型解读筛选条件' }).click()
    const dialog = page.getByRole('dialog', { name: '筛选条件解读' })
    await expect(dialog).toBeVisible()
    const reasoningBlock = dialog.locator('.filter-explanation__reasoning')
    const reasoningBody = reasoningBlock.locator('.filter-explanation__reasoning-body')
    await expect(reasoningBody).toBeVisible()
    // 标记用户已操作，避免自动折叠影响后续手动折叠断言
    await reasoningBody.evaluate((el) => el.dispatchEvent(new Event('wheel')))
    // 最终结果返回前，打字队列先按每秒一批上屏
    await expect(dialog).toContainText('流式片段。')
    await expect(reasoningBlock.locator('summary')).toHaveText('深度思考')
    await expect(reasoningBlock).toContainText('先看城市。')
    await expect(reasoningBody).toBeVisible()
    // 正文正在输出：光标在正文末尾，思考区不显示
    const caret = dialog.locator('.filter-explanation__text .filter-explanation__caret')
    await expect(caret).toHaveCount(1)
    const caretStyle = await caret.evaluate((el) => {
      const style = getComputedStyle(el)
      return { background: style.backgroundColor, iteration: style.animationIterationCount }
    })
    expect(caretStyle.background).toBe('rgb(102, 197, 172)')
    expect(caretStyle.iteration).toBe('infinite')
    await expect(reasoningBlock.locator('.filter-explanation__caret')).toHaveCount(0)
    await reasoningBlock.locator('summary').click()
    await expect(reasoningBody).toBeHidden()
    await reasoningBlock.locator('summary').click()
    await expect(reasoningBody).toBeVisible()
    await expect(dialog).toContainText('当前条件总览')
    await expect(dialog).toContainText('"expectCityList":["北京"]')
    await expect(dialog).toContainText('"expectJobNameRegExpStr":"前端"')
    // 输出结束后光标隐藏
    await expect(dialog.locator('.filter-explanation__caret')).toHaveCount(0)
    await expect(dialog).not.toContainText('secret-dingtalk-token')
    await expect(dialog).not.toContainText('dingtalkRobotAccessToken')
    await expect(dialog).not.toContainText('jobFilterMatchType')
    await expect(dialog).not.toContainText('jobFilterLlmPrompt')

    // 没有推理内容时，整块不渲染
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(dialog).toBeHidden()
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:explain-filters')
      ipcMain.handle('filter-authoring:explain-filters', async () => ({
        explanation: '没有深度思考的解读',
        reasoning: ''
      }))
    })
    await page.getByRole('button', { name: '使用大模型解读筛选条件' }).click()
    const plainDialog = page.getByRole('dialog', { name: '筛选条件解读' })
    await expect(plainDialog).toContainText('没有深度思考的解读')
    await expect(plainDialog.locator('.filter-explanation__reasoning')).toHaveCount(0)

    await waitForGtagEvent(runtimeDir, 'filter_explanation_requested', (e) => e.params.surface === 'config')
    const explainSuccess = readGtagEventsForRuntime(runtimeDir).filter(
      (e) => e.name === 'filter_explanation_success' && e.params.surface === 'config'
    )
    expect(explainSuccess.length).toBeGreaterThanOrEqual(2)
    expect(explainSuccess[0].params).toEqual(
      expect.objectContaining({ duration_ms: expect.any(Number), has_reasoning: expect.any(Boolean) })
    )
  })

  test('解读流式正文自动跟随；用户上滚暂停，回到底部附近恢复', async () => {
    await launchWithBoss()
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:explain-filters')
      ipcMain.handle('filter-authoring:explain-filters', async (event, payload) => {
        const requestId = payload?.requestId
        const lines = Array.from({ length: 200 }, (_, index) => `第${index + 1}行`)
        for (const line of lines) {
          event.sender.send('filter-authoring:explain-filters-chunk', {
            requestId,
            type: 'content',
            delta: `${line}\n`
          })
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        return { explanation: lines.join('\n'), reasoning: '' }
      })
    })
    // 缩小正文可视高度，让少量打字即可产生滚动，避免等待整段长文
    await page.addStyleTag({
      content: '.filter-explanation__text { max-height: 80px !important; }'
    })

    await page.getByRole('button', { name: '使用大模型解读筛选条件' }).click()
    const dialog = page.getByRole('dialog', { name: '筛选条件解读' })
    const pre = dialog.locator('.filter-explanation__text')
    await expect(pre).toBeVisible()

    // 内容溢出后自动跟随到底部
    await expect.poll(async () => pre.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    const metrics = await pre.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight
    }))
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight)
    // 等内容明显超过可视高度，确保滚到顶部后距底部大于 40px
    await expect
      .poll(async () =>
        pre.evaluate((el) => el.scrollHeight - el.clientHeight)
      )
      .toBeGreaterThan(100)

    // 用户上滚到顶部后，后续打字不再改变滚动位置（等待至少一个打字周期）
    await pre.evaluate((el) => {
      el.scrollTop = 0
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(1500)
    expect(await pre.evaluate((el) => el.scrollTop)).toBe(0)

    // 滚回距底部 40px 内后恢复自动跟随
    await pre.evaluate((el) => {
      el.scrollTop = el.scrollHeight - el.clientHeight - 20
      el.dispatchEvent(new Event('scroll'))
    })
    await expect
      .poll(async () =>
        pre.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)
      )
      .toBe(0)
  })

  test('解读空最终回答时给出可操作提示', async () => {
    await launchWithBoss()
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:explain-filters')
      ipcMain.handle('filter-authoring:explain-filters', async () => {
        throw new Error('EMPTY_EXPLANATION_REASONING_ONLY')
      })
    })

    await page.getByRole('button', { name: '使用大模型解读筛选条件' }).click()
    const dialog = page.getByRole('dialog', { name: '筛选条件解读' })
    await expect(dialog).toContainText('模型只返回了思考内容')
    await expect(dialog).toContainText('换用非推理模型')
    await expect(dialog.getByRole('button', { name: '重试' })).toBeVisible()
  })

  test('Prompt 生成工具在 AI匹配，Prompt→正则工具在字符串/正则', async () => {
    await launchWithBoss()
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    await expect(
      page.getByRole('button', { name: '从当前字符串/正则匹配规则生成 Prompt' })
    ).toBeVisible()
    await expect(page.getByText('生成方式')).toHaveCount(0)
    // 工具栏在选项卡之后、标题之前；Prompt 输入仍在自己的表单项里
    const promptFormItem = page.locator('.el-form-item', {
      has: page.locator('textarea[placeholder^="例如：只要北京"]')
    })
    await expect(promptFormItem).toHaveCount(1)
    await expect(promptFormItem.getByText('AI 筛选 Prompt')).toBeVisible()
    // 两处说明文字已删除
    await expect(page.getByText('本地模板生成不依赖模型')).toHaveCount(0)
    await expect(page.getByText('选择“AI 匹配”时生效且必须填写')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '使用大模型生成筛选条件' })).not.toBeVisible()

    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await expect(
      page.getByRole('button', { name: '从当前字符串/正则匹配规则生成 Prompt' })
    ).not.toBeVisible()
    await expect(page.getByRole('button', { name: '使用大模型生成筛选条件' })).toBeVisible()
    // 直接基于表单 Prompt 生成的入口已删除，只剩对话框入口
    await expect(page.getByRole('button', { name: '从 Prompt 生成正则' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '手动输入 Prompt 生成正则' })).toHaveCount(0)
    // 工具下方的说明文字已删除
    await expect(
      page.getByText('从当前 Prompt 或手动输入的 Prompt 生成正则/字符串')
    ).toHaveCount(0)
  })

  test('筛选方式标签带 radio：选中态跟随标签，并写回 jobFilterMatchType', async () => {
    await launchWithBoss()
    const regexRadio = page.getByTestId('job-filter-mode-radio-regex')
    const aiRadio = page.getByTestId('job-filter-mode-radio-ai')
    const regexTab = page.getByRole('tab', { name: '字符串/正则匹配' })
    const aiTab = page.getByRole('tab', { name: 'AI匹配' })

    // 默认是字符串/正则：该 radio 选中、AI 的未选中
    await expect(regexTab).toBeVisible()
    await expect(aiTab).toBeVisible()
    await expect(regexRadio).toHaveClass(/is-checked/)
    await expect(aiRadio).not.toHaveClass(/is-checked/)

    // 点另一个标签 = 改选：选中态互换，且不是只切了视图
    await aiTab.click()
    await expect(aiRadio).toHaveClass(/is-checked/)
    await expect(regexRadio).not.toHaveClass(/is-checked/)
    await expect(aiTab).toHaveAttribute('aria-selected', 'true')

    // 写回配置：AI 模式须填 Prompt 才能保存
    await page
      .locator('textarea[placeholder^="例如：只要北京"]')
      .fill('只要北京的前端岗位')
    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    await expect.poll(() => readSavedBoss().jobFilterMatchType, { timeout: 10_000 }).toBe('ai')

    // 切回去再存：回到 regex
    await regexTab.click()
    await expect(regexRadio).toHaveClass(/is-checked/)
    await expect(aiRadio).not.toHaveClass(/is-checked/)
    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' }).last()).toBeVisible({
      timeout: 10_000
    })
    // 上一次的成功提示可能还没消失，不能只看提示——以读盘轮询为准
    await expect.poll(() => readSavedBoss().jobFilterMatchType, { timeout: 10_000 }).toBe('regex')

    await waitForGtagEvent(runtimeDir, 'job_filter_match_type_changed', (e) => e.params.value === 'ai')
    await waitForGtagEvent(runtimeDir, 'job_filter_match_type_changed', (e) => e.params.value === 'regex')
  })

  test('AI 匹配：勾选使用简历后写回 boss.json，可用简历时不显示提示', async () => {
    await launchWithBoss(
      { jobFilterMatchType: 'ai', jobFilterLlmPrompt: '只要北京的前端岗位' },
      {
        'resumes.json': [
          {
            schemaVersion: 2,
            id: 'rs_seed',
            alias: '简历1',
            name: '简历1',
                enabled: true,
            createdAt: 1,
            updatedAt: 1,
            source: 'manual',
            content: {
              name: '张三',
              expectJob: '前端工程师',
              geekWorkExpList: [{ company: 'ACME', positionName: '前端' }],
              geekProjExpList: [{ name: '项目 A' }]
            }
          }
        ]
      }
    )
    await page.getByRole('tab', { name: 'AI匹配' }).click()

    const checkbox = page.locator('label.el-checkbox', { hasText: '使用简历进行匹配' })
    await expect(checkbox).toBeVisible()
    await expect(
      page.getByText('把简历里的一部分内容将作为筛选条件发给AI大模型')
    ).toBeVisible()
    await checkbox.click()
    await expect(checkbox).toHaveClass(/is-checked/)
    // 有可用简历：不出现「没有可用简历」提示
    await expect(page.getByText(/没有可用简历/)).toHaveCount(0)
    // 等勾选动画结束再截图
    await page.waitForTimeout(300)
    await page.screenshot({ path: 'test-results/auto-chat-resume-checkbox.png' })

    // 保存按钮存在渲染层竞态：第一次点击偶发不触发 handler，失败后重试点击
    await expect(async () => {
      await page.getByRole('button', { name: '仅保存配置' }).click()
      await expect(page.locator('.el-message', { hasText: '配置保存成功' }).first()).toBeVisible({
        timeout: 3_000
      })
    }).toPass({ timeout: 20_000 })
    await expect.poll(() => readSavedBoss().jobFilterUseResume, { timeout: 10_000 }).toBe(true)
    await waitForGtagEvent(runtimeDir, 'job_filter_use_resume_toggled', (e) => e.params.enabled === true)
  })

  test('AI 匹配：每次分析职位数可配置，无效值回落 15', async () => {
    await launchWithBoss({
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '只要北京的前端岗位',
      jobFilterListBatchSize: 0
    })
    await page.getByRole('tab', { name: 'AI匹配' }).click()

    const batchInput = page.getByTestId('job-filter-list-batch-size').locator('input')
    // 种子为 0（无效）：加载时回落默认 15
    await expect(batchInput).toHaveValue('15')

    // 改成 10 并保存：boss.json 写回 10
    await batchInput.fill('10')
    await batchInput.blur()
    await expect(async () => {
      await page.getByRole('button', { name: '仅保存配置' }).click()
      await expect(page.locator('.el-message', { hasText: '配置保存成功' }).first()).toBeVisible({
        timeout: 3_000
      })
    }).toPass({ timeout: 20_000 })
    await expect
      .poll(() => readSavedBoss().jobFilterListBatchSize, { timeout: 10_000 })
      .toBe(10)

    // 清空（无效）→ 输入框回落 15，保存后 boss.json 也是 15
    await batchInput.fill('')
    await batchInput.blur()
    await expect(batchInput).toHaveValue('15')
    await expect(async () => {
      await page.getByRole('button', { name: '仅保存配置' }).click()
      await expect(page.locator('.el-message', { hasText: '配置保存成功' }).first()).toBeVisible({
        timeout: 3_000
      })
    }).toPass({ timeout: 20_000 })
    await expect
      .poll(() => readSavedBoss().jobFilterListBatchSize, { timeout: 10_000 })
      .toBe(15)
  })

  test('AI 匹配：勾选但没有可用简历时显示维护入口并阻止开始求职', async () => {
    await launchWithBoss(
      { jobFilterMatchType: 'ai', jobFilterLlmPrompt: '只要北京的前端岗位' },
      {
        'resumes.json': [
          {
            schemaVersion: 2,
            id: 'rs_disabled',
            alias: '简历1',
            name: '简历1',
                enabled: false,
            createdAt: 1,
            updatedAt: 1,
            source: 'manual',
            content: {
              name: '张三',
              geekWorkExpList: [{ company: 'ACME' }],
              geekProjExpList: [{ name: '项目 A' }]
            }
          }
        ]
      }
    )
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const checkbox = page.locator('label.el-checkbox', { hasText: '使用简历进行匹配' })
    await expect(
      page.getByText('把简历里的一部分内容将作为筛选条件发给AI大模型')
    ).toBeVisible()
    await checkbox.click()
    await expect(checkbox).toHaveClass(/is-checked/)

    await expect(page.getByText(/没有可用简历/)).toBeVisible()
    await expect(page.getByRole('button', { name: '去维护简历' })).toBeVisible()
    // 等勾选动画结束再截图
    await page.waitForTimeout(300)
    await page.screenshot({ path: 'test-results/auto-chat-resume-no-usable.png' })

    await page.getByRole('button', { name: /保存配置，并开始求职/ }).click()
    const gate = page.locator('.resume-gate-dialog')
    await expect(gate).toBeVisible({ timeout: 10_000 })
    await expect(gate).toContainText('你选择了使用简历进行匹配')
    await expect(gate).toContainText(
      '但目前没有启用任何简历；您需要在简历维护中启用至少一份简历'
    )
    const continueBtn = gate.locator('.resume-gate-continue')
    await expect(continueBtn).toHaveText(/继续运行，但不使用简历进行匹配\(\d+\)/)
    await expect(continueBtn).toHaveClass(/el-button--primary/)
    await page.waitForTimeout(300)
    await page.screenshot({ path: 'test-results/auto-chat-resume-modal.png' })
    // 点击按钮外区域：倒计时停止并消失
    await gate.locator('.resume-gate-message').click()
    await expect(continueBtn).not.toHaveText(/\(\d+\)/)
    await page.waitForTimeout(1200)
    await expect(continueBtn).not.toHaveText(/\(\d+\)/)
    await gate.getByRole('button', { name: '取消' }).click()
    await expect(gate).toBeHidden()
    await waitForGtagEvent(
      runtimeDir,
      'save_config_and_launch_clicked',
      (e) => e.params.has_custom_search_conditions === false
    )
  })

  test('AI 匹配：简历维护修改后自动刷新可用状态', async () => {
    test.setTimeout(60_000)
    await launchWithBoss(
      { jobFilterMatchType: 'ai', jobFilterLlmPrompt: '只要北京的前端岗位' },
      {
        'resumes.json': [
          {
            schemaVersion: 2,
            id: 'rs_refresh',
            alias: '简历1',
            name: '简历1',
            enabled: false,
            createdAt: 1,
            updatedAt: 1,
            source: 'manual',
            content: {
              name: '张三',
              geekWorkExpList: [{ company: 'ACME' }],
              geekProjExpList: [{ name: '项目 A' }]
            }
          }
        ]
      }
    )
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const checkbox = page.locator('label.el-checkbox', { hasText: '使用简历进行匹配' })
    await checkbox.click()
    await expect(page.getByText(/没有可用简历/)).toBeVisible()

    await page.getByText('简历维护', { exact: true }).click()
    const editor = await findWindow(app, async (w) => w.url().includes('resumeEditor'), {
      message: '等待简历维护窗口'
    })
    const switchEl = editor.locator('.resume-sidebar__item').first().locator('.el-switch')
    await expect(switchEl).not.toHaveClass(/is-checked/)
    await switchEl.click()
    await expect(switchEl).toHaveClass(/is-checked/)

    // 主窗收到 resume-library:updated 后自动刷新，无需重新进入页面
    await expect(page.getByText(/没有可用简历/)).toHaveCount(0, { timeout: 10_000 })

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((win) => win.webContents.getURL().includes('resumeEditor'))
        ?.close()
    })
  })

  test('AI 匹配：10 秒倒计时结束自动继续（不使用简历）', async () => {
    test.setTimeout(60_000)
    await launchWithBoss(
      { jobFilterMatchType: 'ai', jobFilterLlmPrompt: '只要北京的前端岗位' },
      {
        'resumes.json': [
          {
            schemaVersion: 2,
            id: 'rs_disabled_auto',
            alias: '简历1',
            name: '简历1',
            enabled: false,
            createdAt: 1,
            updatedAt: 1,
            source: 'manual',
            content: {
              name: '张三',
              geekWorkExpList: [{ company: 'ACME' }],
              geekProjExpList: [{ name: '项目 A' }]
            }
          }
        ]
      }
    )
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const checkbox = page.locator('label.el-checkbox', { hasText: '使用简历进行匹配' })
    await checkbox.click()
    await expect(checkbox).toHaveClass(/is-checked/)

    await page.getByRole('button', { name: '用当前配置模拟运行' }).click()
    const gate = page.locator('.resume-gate-dialog')
    await expect(gate).toBeVisible({ timeout: 10_000 })
    await expect(gate.locator('.resume-gate-continue')).toHaveText(
      /继续运行，但不使用简历进行匹配\(\d+\)/
    )

    // 不做任何点击：10 秒后应自动选择「继续运行，但不使用简历进行匹配」
    await expect(gate).toBeHidden({ timeout: 20_000 })
    // 继续运行不会取消勾选：本次 worker 自动按不带简历匹配；
    // 下次启动若仍无有效简历，提示还会再次出现
    await expect(checkbox).toHaveClass(/is-checked/)
  })

  test('AI 匹配：勾选但启用简历无效时显示维护入口并阻止开始求职', async () => {
    await launchWithBoss(
      { jobFilterMatchType: 'ai', jobFilterLlmPrompt: '只要北京的前端岗位' },
      {
        'resumes.json': [
          {
            schemaVersion: 2,
            id: 'rs_bad',
            alias: '简历1',
            name: '简历1',
                enabled: true,
            createdAt: 1,
            updatedAt: 1,
            source: 'manual',
            content: {
              name: '',
              geekWorkExpList: [{ company: '' }],
              geekProjExpList: [{ name: '' }]
            }
          }
        ]
      }
    )
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    await page.locator('label.el-checkbox', { hasText: '使用简历进行匹配' }).click()

    await expect(page.getByText(/没有可用简历/)).toBeVisible()
    await expect(page.getByRole('button', { name: '去维护简历' })).toBeVisible()

    await page.getByRole('button', { name: /保存配置，并开始求职/ }).click()
    const gate = page.locator('.resume-gate-dialog')
    await expect(gate).toBeVisible({ timeout: 10_000 })
    await expect(gate).toContainText('你选择了使用简历进行匹配')
    await expect(gate).toContainText('但目前简历内容无效；您需要编辑一下您的简历')
    await expect(gate.getByRole('button', { name: '好的，去编辑我的简历' })).toBeVisible()
    await gate.getByRole('button', { name: '取消' }).click()
    await expect(gate).toBeHidden()
  })

  test('AI 匹配：未勾选时不显示简历提示', async () => {
    await launchWithBoss(
      { jobFilterMatchType: 'ai', jobFilterLlmPrompt: '只要北京的前端岗位' },
      {
        'resumes.json': [
          {
            schemaVersion: 2,
            id: 'rs_bad_unused',
            alias: '简历1',
            name: '简历1',
                enabled: true,
            createdAt: 1,
            updatedAt: 1,
            source: 'manual',
            content: {
              name: '',
              geekWorkExpList: [{ company: '' }],
              geekProjExpList: [{ name: '' }]
            }
          }
        ]
      }
    )
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const checkbox = page.locator('label.el-checkbox', { hasText: '使用简历进行匹配' })
    await expect(checkbox).not.toHaveClass(/is-checked/)
    await expect(
      page.getByText('把简历里的一部分内容将作为筛选条件发给AI大模型')
    ).toBeVisible()
    await expect(page.getByText(/没有可用简历/)).toHaveCount(0)

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    await expect.poll(() => readSavedBoss().jobFilterUseResume, { timeout: 10_000 }).toBe(false)
  })

  test('页面布局：卡片按筛选→搜索→摸鱼排列，选项卡与工具按钮在筛选卡片顶部，不合适处理合并进筛选卡片', async () => {
    await launchWithBoss({
      blockCompanyNameRegExpStr: '外包',
      expectCityList: ['北京'],
      expectSalaryLow: 20,
      expectWorkExpList: ['3-5年'],
      expectJobNameRegExpStr: '前端',
      markAsNotActiveSelectedTimeRange: 7,
      expectCityNotMatchStrategy: 1,
      strategyScopeOptionWhenMarkJobCityNotMatch: 1
    })

    // 卡片顺序：筛选条件 → 搜索条件 → 摸鱼模式
    const cardTexts = await page
      .locator('.el-card')
      .evaluateAll((els) => els.map((el) => el.textContent ?? ''))
    const filterIndex = cardTexts.findIndex((text) => text.includes('职位列表筛选条件'))
    const sourceIndex = cardTexts.findIndex((text) =>
      text.includes('你想投递BOSS直聘上哪些列表里的职位？')
    )
    const sageTimeIndex = cardTexts.findIndex((text) => text.includes('启用摸鱼模式'))
    expect(filterIndex).toBeGreaterThanOrEqual(0)
    expect(sourceIndex).toBeGreaterThan(filterIndex)
    expect(sageTimeIndex).toBeGreaterThan(sourceIndex)

    // 卡片内部（视觉顺序）：选项卡 → 工具按钮 → 标题 → 筛选字段
    const tops = await page.evaluate(() => {
      const tab = document.querySelector('.job-filter-mode-wrap .el-tabs__item')
      const toolbar = [...document.querySelectorAll('button')].find(
        (el) => el.textContent?.trim() === '使用大模型生成筛选条件'
      )
      const title = [...document.querySelectorAll('div')].find(
        (el) => el.textContent?.trim() === '职位列表筛选条件'
      )
      const field = document.querySelector('textarea[placeholder^="置空表示"]')
      const top = (el: Element | null | undefined) => el?.getBoundingClientRect().top ?? null
      return { tab: top(tab), toolbar: top(toolbar), title: top(title), field: top(field) }
    })
    expect(tops.tab).not.toBeNull()
    expect(tops.toolbar).not.toBeNull()
    expect(tops.title).not.toBeNull()
    expect(tops.field).not.toBeNull()
    expect(tops.tab!).toBeLessThan(tops.toolbar!)
    expect(tops.toolbar!).toBeLessThan(tops.title!)
    expect(tops.title!).toBeLessThan(tops.field!)

    // 不合适处理是筛选卡片内的区块，不再渲染为独立 Card
    const section = page.locator('.not-suit-strategy-section')
    await expect(section).toBeVisible()
    await expect(section.getByText('不合适职位处理方式')).toBeVisible()
    await expect(section.locator('.el-card')).toHaveCount(0)
    await expect(page.locator('.el-card .not-suit-strategy-section')).toHaveCount(1)

    // 每类条件一行、左右两列，行顺序固定
    await expect(section).toContainText('标记不合适针对的职位范围：')
    await expect(section).not.toContainText('不合适时怎么办')
    const rows = section.locator('.not-suit-strategy-item')
    await expect(rows).toHaveCount(6)
    const rowTexts = await rows.allTextContents()
    expect(rowTexts[0]).toContain('当前职位公司名命中屏蔽公司正则时')
    expect(rowTexts[1]).toContain('当前职位工作地与选择的工作地不匹配时')
    expect(rowTexts[2]).toContain('当前职位薪资与期望薪资不匹配时')
    expect(rowTexts[3]).toContain('当前职位工作经验与期望经验不匹配时')
    expect(rowTexts[4]).toContain('当前职位名称/类型/描述不符合投递条件时')
    expect(rowTexts[5]).toContain('当前职位活跃度在所选范围内')
    // 标记类策略才出现右侧范围；没有范围字段的行只有左侧一个下拉
    await expect(rows.filter({ hasText: '当前职位工作地' }).locator('.el-select')).toHaveCount(2)
    await expect(
      rows.filter({ hasText: '当前职位公司名命中屏蔽公司正则时' }).locator('.el-select')
    ).toHaveCount(1)

    // 右侧策略列移除后，城市、薪资、工作经验、职位详情的控件铺满卡片宽度
    const filterCard = page.locator('.el-card', { hasText: '职位列表筛选条件' }).first()
    const cardBox = await filterCard.boundingBox()
    const cityItem = page
      .locator('.el-form-item', { hasText: '当前已选择城市' })
      .first()
    const monthKGroup = page.locator('[data-salary-type="1"]')
    await expect(monthKGroup.locator('.el-select')).toHaveCount(0)
    await expect(monthKGroup.locator('.el-radio-group')).toHaveCount(1)
    await expect(monthKGroup.locator('.el-input-number')).toHaveCount(2)
    const workExpSelect = page
      .locator('.el-form-item', { hasText: '认为匹配的工作经验' })
      .locator('.el-select')
      .first()
    const jobLogicSelect = page
      .locator('.el-form-item', { hasText: '职位名称/类型/描述 正则匹配筛选逻辑' })
      .locator('.el-select')
      .first()
    for (const locator of [cityItem, jobLogicSelect]) {
      const box = await locator.boundingBox()
      expect(box?.width ?? 0).toBeGreaterThan((cardBox?.width ?? 0) * 0.7)
    }
    // 工作经验下拉固定为容器宽度的一半
    {
      const box = await workExpSelect.boundingBox()
      expect(box?.width ?? 0).toBeGreaterThan((cardBox?.width ?? 0) * 0.4)
      expect(box?.width ?? 0).toBeLessThan((cardBox?.width ?? 0) * 0.6)
    }

    // AI 页签不展示这个区块
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    await expect(section).not.toBeVisible()
  })

  test('工作经验：在校生可选并保存', async () => {
    await launchWithBoss()
    await expect(page.getByRole('button', { name: '仅保存配置' })).toBeVisible()
    const workExpSelect = page
      .locator('.el-form-item', { hasText: '认为匹配的工作经验' })
      .locator('.el-select')
      .first()
    await workExpSelect.click()
    const option = page.locator('.el-select-dropdown__item:visible', { hasText: '在校生' }).first()
    await expect(option).not.toHaveClass(/is-disabled/)
    await option.click()
    await page.keyboard.press('Escape')

    // 保存按钮存在渲染层竞态：第一次点击偶发不触发 handler，失败后重试点击
    await expect(async () => {
      await page.getByRole('button', { name: '仅保存配置' }).click()
      await expect(page.locator('.el-message', { hasText: '配置保存成功' }).first()).toBeVisible({
        timeout: 3_000
      })
    }).toPass({ timeout: 20_000 })
    expect(readSavedBoss().expectWorkExpList).toContain('在校生')
  })

  test('未设置条件时策略行仍展示，下拉禁用', async () => {
    await launchWithBoss()
    const section = page.locator('.not-suit-strategy-section')
    const blockRow = section
      .locator('.not-suit-strategy-item')
      .filter({ hasText: '当前职位公司名命中屏蔽公司正则时' })
    await expect(blockRow).toBeVisible()
    await expect(blockRow.locator('.el-select')).toHaveCount(1)
    await expect(blockRow.locator('.el-select__wrapper')).toHaveClass(/is-disabled/)

    const cityRow = section
      .locator('.not-suit-strategy-item')
      .filter({ hasText: '当前职位工作地与选择的工作地不匹配时' })
    await expect(cityRow.locator('.el-select')).toHaveCount(2)
    await expect(cityRow.locator('.el-select__wrapper').nth(1)).toHaveClass(/is-disabled/)

    // 置灰必须说明原因，否则用户只看到一排空框
    await expect(blockRow.locator('.el-select__placeholder')).toHaveText(
      '填写上方“不期望投递公司正则”后可设置'
    )
    await expect(cityRow.locator('.el-select__placeholder').first()).toHaveText('选择工作地后可设置')
  })

  test('已保存为 AI 匹配时重新打开，radio 回显在 AI 上', async () => {
    await launchWithBoss({ jobFilterMatchType: 'ai', jobFilterLlmPrompt: '只要北京的前端岗位' })
    await expect(page.getByTestId('job-filter-mode-radio-ai')).toHaveClass(/is-checked/)
    await expect(page.getByTestId('job-filter-mode-radio-regex')).not.toHaveClass(/is-checked/)
    await expect(page.getByRole('tab', { name: 'AI匹配' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
  })

  test('AI 匹配模式下，隐藏 tab 里的非法正则不再拦住保存；切回正则 tab 仍会拦住', async () => {
    await launchWithBoss({
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '只要北京的前端岗位。',
      expectJobNameRegExpStr: '(' // 非法正则，位于当前不可见的「字符串/正则匹配」tab
    })
    await expect(page.getByTestId('job-filter-mode-radio-ai')).toHaveClass(/is-checked/)

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    expect(readSavedBoss().expectJobNameRegExpStr).toBe('(')

    // 切回「字符串/正则匹配」后，同一份非法正则照旧拦住保存，并给出行内错误
    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '表单校验失败' })).toBeVisible({
      timeout: 10_000
    })
    await expect(page.locator('.el-form-item__error').first()).toContainText('正则无效')
  })

  test('「不考虑外包、兼职」模板：带否定识别的正则能通过配置页校验并写盘', async () => {
    await launchWithBoss()
    await page.getByRole('button', { name: '职位详情筛选模板（按职类区分）' }).click()
    await page.getByRole('menuitem', { name: '前端开发工程师（不考虑外包、兼职）' }).click()
    // 模板里的排除词是识别「非外包 / 不接受外包」的断言（含 lookbehind），不是朴素的字面排除
    // （textarea 的内容是 value 而不是文本节点，hasText 看不到，所以直接读 value）
    await expect
      .poll(() =>
        page.locator('textarea').evaluateAll((els) =>
          els.some((el) => (el as HTMLTextAreaElement).value.includes('(?<!'))
        )
      )
      .toBe(true)

    await page.getByRole('button', { name: '仅保存配置' }).click()
    // 能保存 = 配置页自己的 new RegExp(value, 'ig') 校验通过了 lookbehind
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    await expect
      .poll(() => readSavedBoss().expectJobDescRegExpStr, { timeout: 10_000 })
      .toContain('(?<!')

    // 写盘的正则在运行时语义下真的生效：说自己不是外包的放行，真外包被排除
    const saved = readSavedBoss()
    const reg = new RegExp(saved.expectJobDescRegExpStr, 'im')
    expect(reg.test('前端开发，公司自研产品，非外包，不驻场。')).toBe(true)
    expect(reg.test('前端开发，外包项目，需要驻场。')).toBe(false)
  })

  /** 向导现在是独立 Electron 窗口：打开后返回窗口与页面对象。 */
  async function openPromptWizardWindow(trigger: () => Promise<void>) {
    const [wizardWindow] = await Promise.all([app.waitForEvent('window'), trigger()])
    await wizardWindow.waitForLoadState('domcontentloaded')
    const wizard = wizardWindow.locator('.prompt-wizard')
    await expect(wizard).toBeVisible({ timeout: 30_000 })
    return { wizardWindow, wizard }
  }

  test('Prompt 生成向导：五种计薪方式可选，元/周范围进入 Prompt', async () => {
    await launchWithBoss()
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const { wizardWindow, wizard } = await openPromptWizardWindow(() =>
      page.getByRole('button', { name: '用向导生成 Prompt' }).click()
    )

    // 第 1 步工作地 → 第 2 步工作经验 → 第 3 步薪资
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('想找要求几年工作经验的职位')
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('要投递的计薪方式')

    const types = wizard.locator('[data-salary-type]')
    await expect(types).toHaveCount(5)
    const labels = [
      '全职 - 月薪（k / 千元）或 总包（万元）',
      '兼职 - 按月计薪（元/月）',
      '兼职 - 按周计薪（元/周）',
      '实习 / 兼职 - 按日计薪（元/天）',
      '兼职 - 按小时计薪（元/时）'
    ]
    for (const [index, label] of labels.entries()) {
      await expect(types.nth(index)).toContainText(label)
    }

    // 默认勾选全职（月薪），未指定范围
    const summary = wizard.locator('.wizard-field__summary')
    await expect(summary).toHaveText('将描述为：只投递计薪方式为「月薪 K」的职位')

    const weekType = types.nth(2)
    const range = weekType.getByRole('spinbutton')
    // 未勾选时范围禁用，勾选后启用
    await expect(range.nth(0)).toBeDisabled()
    await weekType.locator('.el-checkbox').click()
    await expect(range.nth(0)).toBeEnabled()
    await expect(range.nth(1)).toBeEnabled()
    await range.nth(0).fill('1000')
    await range.nth(0).press('Tab')
    await range.nth(1).fill('1200')
    await range.nth(1).press('Tab')
    await expect(wizard).toContainText('将描述为：只投递计薪方式为「月薪 K、元/周」的职位；薪资范围：1000-1200元/周')

    // 多选：再勾选元/月（类型 2）并填范围，摘要按固定顺序拼接三类计薪方式
    const monthType = types.nth(1)
    const monthRange = monthType.getByRole('spinbutton')
    await monthType.locator('.el-checkbox').click()
    await monthRange.nth(0).fill('10000')
    await monthRange.nth(0).press('Tab')
    await monthRange.nth(1).fill('15000')
    await monthRange.nth(1).press('Tab')
    await expect(wizard).toContainText(
      '将描述为：只投递计薪方式为「月薪 K、元/月、元/周」的职位；薪资范围：10000-15000元/月、1000-1200元/周'
    )
    await monthType.locator('.el-checkbox').click()
    await expect(wizard).toContainText('将描述为：只投递计薪方式为「月薪 K、元/周」的职位；薪资范围：1000-1200元/周')

    // 取消勾选后范围重新禁用，摘要回到默认的月薪 K；重新勾选恢复
    await weekType.locator('.el-checkbox').click()
    await expect(range.nth(0)).toBeDisabled()
    await expect(summary).toHaveText('将描述为：只投递计薪方式为「月薪 K」的职位')
    await weekType.locator('.el-checkbox').click()
    await expect(range.nth(0)).toBeEnabled()
    await expect(wizard).toContainText('将描述为：只投递计薪方式为「月薪 K、元/周」的职位；薪资范围：1000-1200元/周')

    for (let i = 0; i < 4; i += 1) {
      await wizard.getByRole('button', { name: '下一步' }).click()
    }
    const review = wizard.locator('.wizard-review textarea')
    await expect(review).toHaveValue(/元\/周/)
    await expect(review).toHaveValue(/1000-1200元\/周/)

    const closed = wizardWindow.waitForEvent('close')
    await wizard.getByRole('button', { name: '取消' }).click()
    await closed
  })

  test('Prompt 生成向导：独立窗口高度固定 640px，取消后关闭且不生成 Prompt', async () => {
    await launchWithBoss()
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const { wizardWindow } = await openPromptWizardWindow(() =>
      page.getByRole('button', { name: '用向导生成 Prompt' }).click()
    )

    // useContentSize 下内容高度固定 640px；Windows 缩放可能有 1px 取整误差
    const contentHeight = await wizardWindow.evaluate(() => window.innerHeight)
    expect(Math.abs(contentHeight - 640)).toBeLessThanOrEqual(1)
    // 模态窗口：不可缩放，展示期间主窗口被禁用
    const wizardHandle = await app.browserWindow(wizardWindow)
    expect(await wizardHandle.evaluate((win) => win.isResizable())).toBe(false)
    expect(await wizardHandle.evaluate((win) => win.isModal())).toBe(true)
    await expect(page.getByRole('dialog', { name: 'Prompt 预览' })).toHaveCount(0)

    const closed = wizardWindow.waitForEvent('close')
    await wizardWindow.getByRole('button', { name: '取消' }).click()
    await closed
    await expect(page.getByRole('dialog', { name: 'Prompt 预览' })).toHaveCount(0)
  })

  test('Prompt 生成向导：薪资钳到量级上限、下限大于上限拦住、经验类型控制输入', async () => {
    await launchWithBoss()
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const { wizardWindow, wizard } = await openPromptWizardWindow(() =>
      page.getByRole('button', { name: '用向导生成 Prompt' }).click()
    )

    // 第 1 步工作地 → 第 2 步工作经验
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('想找要求几年工作经验的职位')

    // 默认「不筛选」未勾选、没有选中任何类型：输入框置灰、摘要写明不筛选
    await expect(wizard.locator('.wizard-exp__nofilter input')).not.toBeChecked()
    const expInputs = wizard.locator('.wizard-exp__range').getByRole('spinbutton')
    await expect(expInputs.nth(0)).toBeDisabled()
    await expect(expInputs.nth(1)).toBeDisabled()
    await expect(wizard).toContainText('将描述为：不筛选，无论标什么经验都可以')
    // 勾选「输入年限」后可编辑
    await wizard
      .locator('.wizard-exp__option', { hasText: '输入年限' })
      .locator('.el-checkbox')
      .click()
    await expect(expInputs.nth(0)).toBeEnabled()

    // 第 3 步薪资
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('要投递的计薪方式')

    // 全职（月薪）默认已勾选
    const monthType = wizard.locator('[data-salary-type="1"]')
    const range = monthType.getByRole('spinbutton')

    // 月薪 K 的量级上限是 300，超出后控件钳制
    await range.nth(0).fill('500')
    await range.nth(0).press('Tab')
    await expect(range.nth(0)).toHaveValue(/^300(\.00)?$/)

    // 下限大于上限：停留在当前步骤并提示，不改动输入
    await range.nth(0).fill('30')
    await range.nth(0).press('Tab')
    await range.nth(1).fill('20')
    await range.nth(1).press('Tab')
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('要投递的计薪方式')
    await expect(wizardWindow.locator('.el-message', { hasText: '下限不能大于上限' })).toBeVisible()

    // 修好后进入下一步 → 公司与关键词
    await range.nth(1).fill('40')
    await range.nth(1).press('Tab')
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('职位关键词')

    // 关键词页不再识别数量，由模型自行理解
    const keywordInput = wizard.getByPlaceholder('例如：前端、Vue、TypeScript')
    await keywordInput.fill(Array.from({ length: 11 }, (_, i) => `词${i}`).join('、'))
    await expect(wizard).not.toContainText('将识别为')
    await wizard.getByRole('button', { name: '下一步' }).click()
    // 活跃度沿用配置页默认值（7 = 本月活跃），不是「不筛选」
    await expect(wizard).toContainText('半年前活跃～本月活跃')

    const closed = wizardWindow.waitForEvent('close')
    await wizard.getByRole('button', { name: '取消' }).click()
    await closed
  })

  test('Prompt 生成向导：工作经验多选，勾选实习后按日计薪强制勾选和禁用', async () => {
    await launchWithBoss()
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const { wizardWindow, wizard } = await openPromptWizardWindow(() =>
      page.getByRole('button', { name: '用向导生成 Prompt' }).click()
    )

    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('想找要求几年工作经验的职位')

    // 多选：实习 + 应届
    await wizard.locator('.wizard-exp__option', { hasText: '实习' }).locator('.el-checkbox').click()
    await wizard.locator('.wizard-exp__option', { hasText: '应届' }).locator('.el-checkbox').click()
    await expect(wizard).toContainText('将描述为：在校生（实习岗位）、应届生')

    // 勾选「不筛选」后隐藏其余内容，取消后恢复
    const noFilterCheckbox = wizard.locator('.wizard-exp__nofilter')
    await expect(wizard.locator('.wizard-exp__divider')).toHaveCount(1)
    await noFilterCheckbox.click()
    await expect(wizard).not.toContainText('快速填入：')
    await expect(wizard).not.toContainText('将描述为：')
    // 下方没有内容时分割线也隐藏
    await expect(wizard.locator('.wizard-exp__divider')).toHaveCount(0)
    await noFilterCheckbox.click()
    await expect(wizard).toContainText('快速填入：')
    await expect(wizard).toContainText('将描述为：在校生（实习岗位）、应届生')
    await expect(wizard.locator('.wizard-exp__divider')).toHaveCount(1)

    // 勾了实习 → 薪资的按日计薪自动勾选且不可取消
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('要投递的计薪方式')
    const dayType = wizard.locator('[data-salary-type="4"]')
    await expect(dayType.locator('input[type="checkbox"]')).toBeChecked()
    await expect(dayType.locator('.el-checkbox')).toHaveClass(/is-disabled/)
    await expect(wizard).toContainText('按日计薪方式为必选项')

    const closed = wizardWindow.waitForEvent('close')
    await wizard.getByRole('button', { name: '取消' }).click()
    await closed
  })

  test('Prompt 生成向导：七步走完，含不合适处理与结果页确认', async () => {
    // 预置正则表单的城市条件，应用后才能在“不合适职位处理方式”里看到工作地策略
    await launchWithBoss({ expectCityList: ['北京'] })
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const { wizardWindow, wizard } = await openPromptWizardWindow(() =>
      page.getByRole('button', { name: '用向导生成 Prompt' }).click()
    )
    for (const title of ['工作地', '工作经验', '薪资', '公司与关键词', '活跃度']) {
      await expect(wizard).toContainText(title)
    }
    await expect(wizard).not.toContainText('学历')

    // 1 · 城市：用配置页同一个城市选择器，多选
    await wizard.getByRole('button', { name: '选择城市' }).click()
    const cityDialog = wizardWindow.locator('.el-dialog', { hasText: '请选择城市' })
    await expect(cityDialog).toBeVisible()
    // Element Plus 复选框的原生 input 视觉隐藏，点 label 触发（与其它城市选择器用例一致）
    await cityDialog.locator('label.el-checkbox', { hasText: '北京' }).first().click()
    await cityDialog.locator('label.el-checkbox', { hasText: '上海' }).first().click()
    await cityDialog.getByRole('button', { name: '确定' }).click()
    await expect(cityDialog).toBeHidden()
    await expect(wizard.locator('.el-tag', { hasText: '北京' })).toBeVisible()
    await expect(wizard.locator('.el-tag', { hasText: '上海' })).toBeVisible()

    // 2 · 工作经验：勾选「输入年限」后填 3~5 年
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('想找要求几年工作经验的职位')
    const exp = wizard.locator('.wizard-exp__range').getByRole('spinbutton')
    await expect(exp.nth(0)).toBeDisabled()
    await wizard
      .locator('.wizard-exp__option', { hasText: '输入年限' })
      .locator('.el-checkbox')
      .click()
    await expect(exp.nth(0)).toBeEnabled()
    await exp.nth(0).fill('3')
    await exp.nth(0).press('Tab')
    await exp.nth(1).fill('5')
    await exp.nth(1).press('Tab')
    await expect(wizard).toContainText('将描述为：3-5 年')

    // 3 · 薪资：全职（月薪）默认已勾选，填 25~40K；切到总包后按 12 个月折算成 30~48 万
    await wizard.getByRole('button', { name: '下一步' }).click()
    const monthType = wizard.locator('[data-salary-type="1"]')
    const salary = monthType.getByRole('spinbutton')
    await salary.nth(0).fill('25')
    await salary.nth(0).press('Tab')
    await salary.nth(1).fill('40')
    await salary.nth(1).press('Tab')
    await expect(wizard).toContainText('将描述为：只投递计薪方式为「月薪 K」的职位；薪资范围：月薪 25K-40K')
    await monthType.getByText('总包（万元/年）').click()
    await expect(monthType.locator('.el-radio-button', { hasText: '总包' })).toHaveClass(/is-active/)
    await expect(salary.nth(0)).toHaveValue('30')
    await expect(salary.nth(1)).toHaveValue('48')
    await expect(wizard).toContainText('将描述为：只投递计薪方式为「月薪 K」的职位；薪资范围：年包 30万-48万')

    // 4 · 公司描述 + 关键词
    await wizard.getByRole('button', { name: '下一步' }).click()
    await wizard.getByPlaceholder(/^例如：世界500强/).fill('世界500强')
    await wizard.locator('.wizard-chip', { hasText: '不要外包' }).click()
    await expect(wizard.getByPlaceholder(/^例如：世界500强/)).toHaveValue('世界500强；不要外包')
    // 关键词是普通输入框（不是下拉），数量与含义都交给模型
    const keywordInput = wizard.getByPlaceholder('例如：前端、Vue、TypeScript')
    await keywordInput.fill('前端、Vue')
    await expect(wizard).not.toContainText('将识别为')
    await expect(wizard.locator('.wizard-keywords .el-select')).toHaveCount(0)

    // 5 · 活跃度：沿用配置页默认值（7 = 本月活跃）；拉杆仍可拖动
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('半年前活跃～本月活跃')
    await expect(wizard).toContainText('至少「2周内活跃」才算活跃')
    const slider = wizard.getByRole('slider')
    await slider.focus()
    for (let i = 0; i < 7; i += 1) await slider.press('ArrowLeft')
    await expect(wizard).toContainText('将描述为：不筛选活跃度')
    for (let i = 0; i < 7; i += 1) await slider.press('ArrowRight')
    await expect(wizard).toContainText('半年前活跃～本月活跃')

    // 6 · 不合适处理：选项与配置页同源；每类条件一行，右侧范围仅在标记策略时出现
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('不合适处理')
    await expect(wizard).toContainText('标记不合适针对的职位范围：')
    const strategyRows = wizard.locator('.wizard-not-suit-item')
    await expect(strategyRows).toHaveCount(5)
    const strategyRowTexts = await strategyRows.allTextContents()
    expect(strategyRowTexts[0]).toContain('当前职位工作地')
    expect(strategyRowTexts[1]).toContain('当前职位薪资')
    expect(strategyRowTexts[2]).toContain('当前职位工作经验')
    expect(strategyRowTexts[3]).toContain('当前职位名称/类型/描述')
    expect(strategyRowTexts[4]).toContain('当前职位活跃度')
    const cityStrategyItem = strategyRows.filter({
      hasText: '当前职位工作地与选择的工作地不匹配时'
    })
    await expect(cityStrategyItem).toBeVisible()
    // 默认城市策略是“仅本次运行跳过”，右侧范围禁用且为空
    await expect(cityStrategyItem.locator('.el-select')).toHaveCount(2)
    const cityScopeSelect = cityStrategyItem.locator('.el-select').nth(1)
    await expect(cityScopeSelect.locator('.el-select__wrapper')).toHaveClass(/is-disabled/)
    await cityStrategyItem.locator('.el-select').first().click()
    await wizardWindow
      .locator('.el-select-dropdown__item:visible', { hasText: '在 BOSS 直聘上标记不合适' })
      .first()
      .click()
    await expect(cityScopeSelect.locator('.el-select__wrapper')).not.toHaveClass(/is-disabled/)
    await cityScopeSelect.click()
    await wizardWindow
      .locator('.el-select-dropdown__item:visible', { hasText: '所有职位' })
      .first()
      .click()

    // 7 · 查看生成结果：先展示草稿，可返回上一步修改
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('生成结果')
    const review = wizard.locator('.wizard-review textarea')
    await expect(review).toHaveValue(/工作城市：北京、上海/)
    await expect(review).toHaveValue(/年包 30万-48万/)
    await expect(review).toHaveValue(/半年前活跃～本月活跃/)
    await expect(review).toHaveValue(/工作地不符合时：在 BOSS 上标记不合适（所有职位）/)
    await expect(review).toHaveValue(/薪资不符合时：仅本次运行跳过，不标记/)
    await expect(review).toHaveValue(/职位名称\/类型\/描述不符合时：在 BOSS 上标记不合适/)
    await wizard.getByRole('button', { name: '上一步' }).click()
    await expect(wizard).toContainText('不合适处理')
    await wizard.getByRole('button', { name: '上一步' }).click()
    await expect(wizard).toContainText('活跃度')
    await wizard.getByRole('button', { name: '下一步' }).click()
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(review).toHaveValue(/半年前活跃～本月活跃/)

    // 只有点「完成」才出现 Prompt 预览
    await wizard.getByRole('button', { name: '完成' }).click()
    const preview = page.getByRole('dialog', { name: 'Prompt 预览' })
    await expect(preview).toBeVisible()
    const draft = preview.locator('textarea')
    for (const text of [
      /工作城市：北京、上海/,
      /年包 30万-48万/,
      /岗位要求的经验为 3-5 年/,
      /期望的公司：世界500强；不要外包/,
      /职位关键词：前端、Vue/,
      /半年前活跃～本月活跃/
    ]) {
      await expect(draft).toHaveValue(text)
    }
    await expect(draft).not.toHaveValue(/学历/)
    await expect(draft).not.toHaveValue(/档/)
    await expect(draft).toHaveValue(/工作地不符合时：在 BOSS 上标记不合适（所有职位）/)
    await expect(draft).toHaveValue(/薪资不符合时：仅本次运行跳过，不标记/)
    await expect(draft).toHaveValue(/职位名称\/类型\/描述不符合时：在 BOSS 上标记不合适/)

    const aiPrompt = page.locator('textarea[placeholder^="例如：只要北京"]')
    await expect(aiPrompt).toHaveValue('')
    await preview.getByRole('button', { name: '应用到 Prompt' }).click()
    await expect(preview).toBeHidden()
    await expect(aiPrompt).toHaveValue(/年包 30万-48万/)
    await expect(aiPrompt).toHaveValue(/工作地不符合时：在 BOSS 上标记不合适（所有职位）/)

    // 应用后配置页「不合适职位处理方式」（字符串/正则页签）回显向导选择
    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    const card = page.locator('.not-suit-strategy-section')
    const cardCityItem = card
      .locator('.not-suit-strategy-item')
      .filter({ hasText: '当前职位工作地与选择的工作地不匹配时' })
    await expect(cardCityItem).toContainText('在 BOSS 直聘上标记不合适')
    await expect(cardCityItem).toContainText('所有职位')
    await expect(card).toContainText('标记不合适针对的职位范围：')
    await expect(card).not.toContainText('不合适时怎么办')
    await expect(cardCityItem.locator('.el-select')).toHaveCount(2)
  })

  test('Prompt 生成向导：默认勾选全职计薪方式，清空后不能继续', async () => {
    await launchWithBoss()

    // 字符串/正则场景：从对话框打开向导，完成后填入对话框
    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
    const manual = page.getByRole('dialog', { name: '输入 Prompt 生成正则' })
    const { wizardWindow, wizard } = await openPromptWizardWindow(() =>
      manual.getByRole('button', { name: '用向导生成Prompt' }).click()
    )

    // 工作地 → 工作经验 → 薪资
    await wizard.getByRole('button', { name: '下一步' }).click()
    await wizard.getByRole('button', { name: '下一步' }).click()
    // 默认勾选全职；计薪方式本身就是筛选条件，所以「不合适处理」步骤会出现
    const monthType = wizard.locator('[data-salary-type="1"]')
    await expect(monthType.locator('input[type="checkbox"]')).toBeChecked()
    await expect(wizard).toContainText('不合适处理')

    // 取消唯一的计薪方式：停留在薪资这一步并提示
    await monthType.locator('.el-checkbox').click()
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('要投递的计薪方式')
    await expect(
      wizardWindow.locator('.el-message', { hasText: '请至少选择一种计薪方式' })
    ).toBeVisible()
    await monthType.locator('.el-checkbox').click()

    for (let i = 0; i < 4; i += 1) {
      await wizard.getByRole('button', { name: '下一步' }).click()
    }
    const review = wizard.locator('.wizard-review textarea')
    await expect(review).toHaveValue(/只投递计薪方式为「月薪 K」的职位/)
    await expect(review).toHaveValue(/薪资不符合时：仅本次运行跳过，不标记/)
    const closedFirst = wizardWindow.waitForEvent('close')
    await wizard.getByRole('button', { name: '完成' }).click()
    await closedFirst
    await expect(manual.locator('textarea')).toHaveValue(/只投递计薪方式为「月薪 K」的职位/)
    await manual.getByRole('button', { name: '取消' }).click()
    await expect(manual).toBeHidden()

    // AI 匹配场景：同一份默认条件进入 Prompt 预览
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const { wizardWindow: aiWizardWindow, wizard: aiWizard } = await openPromptWizardWindow(() =>
      page.getByRole('button', { name: '用向导生成 Prompt' }).click()
    )
    for (let i = 0; i < 6; i += 1) {
      await aiWizard.getByRole('button', { name: '下一步' }).click()
    }
    await expect(aiWizard.locator('.wizard-review textarea')).toHaveValue(/只投递计薪方式为「月薪 K」的职位/)
    const closedSecond = aiWizardWindow.waitForEvent('close')
    await aiWizard.getByRole('button', { name: '完成' }).click()
    await closedSecond
    const preview = page.getByRole('dialog', { name: 'Prompt 预览' })
    await expect(preview).toBeVisible()
    await expect(preview.locator('textarea')).toHaveValue(/只投递计薪方式为「月薪 K」的职位/)
    await preview.getByRole('button', { name: '取消' }).click()
    await expect(preview).toBeHidden()
  })

  test('从当前字符串/正则匹配规则生成 Prompt：预览确认后才回填', async () => {
    await launchWithBoss({ expectJobNameRegExpStr: '前端', expectCityList: ['北京'] })
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const aiPrompt = page.locator('textarea[placeholder^="例如：只要北京"]')
    await expect(aiPrompt).toHaveValue('')

    await page.getByRole('button', { name: '从当前字符串/正则匹配规则生成 Prompt' }).click()
    const preview = page.getByRole('dialog', { name: 'Prompt 预览' })
    await expect(preview).toBeVisible()
    // 简单正则改写成意图描述，预览里不再出现 /正则/
    await expect(preview.locator('textarea')).toHaveValue(/职位名称包含「前端」/)
    await expect(preview.locator('textarea')).not.toHaveValue(/\/前端\//)
    await expect(aiPrompt).toHaveValue('')

    // AI 润色在预览弹窗里；E2E 的隔离 HOME 没有可用模型，只能验证「保留草稿 + 提示」
    await preview.getByRole('button', { name: 'AI 润色' }).click()
    await expect(preview.getByText('没有可用的大语言模型配置，已保留本地草稿')).toBeVisible()
    await expect(preview.locator('textarea')).toHaveValue(/前端/)

    await preview.getByRole('button', { name: '应用到 Prompt' }).click()
    await expect(preview).toBeHidden()
    await expect(aiPrompt).toHaveValue(/前端/)
    await waitForGtagEvent(runtimeDir, 'filter_prompt_generate_finished', (e) => e.params.source === 'form')
    await waitForGtagEvent(runtimeDir, 'filter_prompt_polish_finished')
    await waitForGtagEvent(runtimeDir, 'filter_prompt_preview_applied', (e) => e.params.source === 'form')
  })

  test('使用大模型生成筛选条件：草稿回显并应用', async () => {
    await launchWithBoss({
      expectCityList: ['北京'],
      expectJobTypeRegExpStr: '旧类型',
      expectSalaryLow: 99,
      expectSalaryCalculateWay: 2,
      jobDetailRegExpMatchLogic: 2,
      markAsNotActiveSelectedTimeRange: 3,
      jobNotMatchStrategy: 2,
      jobNotActiveStrategy: 2,
      expectSalaryNotMatchStrategy: 1,
      strategyScopeOptionWhenMarkSalaryNotMatch: 1
    })
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:generate-rules')
      ipcMain.handle('filter-authoring:generate-rules', async (_event, payload: { prompt?: string }) => ({
        fields: {
          // 模拟 normalizeRuleGenerationResult 的完整字段输出：缺失字段由主进程补默认值
          expectCompanies: '',
          blockCompanyNameRegExpStr: '',
          expectCityList: [],
          expectSalaryLow: 30,
          expectSalaryHigh: 50,
          expectSalaryCalculateWay: 2,
          expectWorkExpList: [],
          jobDetailRegExpMatchLogic: 1,
          expectJobNameRegExpStr: String(payload?.prompt ?? '').includes('Java') ? 'Java' : '前端',
          expectJobTypeRegExpStr: '',
          expectJobDescRegExpStr: '',
          markAsNotActiveSelectedTimeRange: 7
        },
        errors: [],
        reasoning: '先解析城市与薪资，再生成正则。'
      }))
    })

    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await page
      .getByPlaceholder('置空表示“不限公司，任意公司都可以投递”')
      .fill('旧公司')
    await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
    const manual = page.getByRole('dialog', { name: '输入 Prompt 生成正则' })
    await expect(manual).toBeVisible()
    await manual.locator('textarea').fill('Java 后端')
    await manual.getByRole('button', { name: '生成规则' }).click()

    const rules = page.getByRole('dialog', { name: '生成的正则/字符串预览' })
    await expect(rules).toBeVisible()
    // 预览打开时输入框仍在下面；取消预览后可以继续改 Prompt 再生成
    await expect(manual).toBeVisible()
    await expect(manual.locator('textarea')).toHaveValue('Java 后端')
    await rules.getByRole('button', { name: '取消' }).click()
    await expect(rules).toBeHidden()
    await expect(manual).toBeVisible()
    await manual.getByRole('button', { name: '生成规则' }).click()
    await expect(rules).toBeVisible()

    await expect(rules.getByText('查看深度思考')).toBeVisible()
    // Element Plus tooltip 监听 mouseenter；在 dialog footer 这个布局下 Playwright 的
    // hover 不总能触发，直接派发事件，断言仍落在真实 tooltip 内容上。
    await rules.getByText('查看深度思考').dispatchEvent('mouseenter')
    await expect(page.getByText('先解析城市与薪资，再生成正则。')).toBeVisible()
    await expect(rules).toContainText('Java')
    await expect(rules).toContainText('本月活跃')
    // 公司数据不足：两个公司字段保持空，原因用橙色说明
    for (const label of ['期望投递公司', '不希望投递公司正则']) {
      const row = rules.locator('.el-table__body tr', { hasText: label })
      await expect(row).toContainText(
        '未生成（部分公司注册的主体较多，不便枚举；请手动维护）'
      )
      await expect(row.locator('.rule-preview__unavailable')).toHaveCSS(
        'color',
        'rgb(230, 162, 60)'
      )
    }
    // 年包按万元展示，不能只显示裸数字
    await expect(rules).toContainText('30万')
    await expect(rules).toContainText('50万')
    // 新增两列：处理方式与标注范围取当前表单配置
    await expect(rules.getByText('不合适时怎么处理')).toBeVisible()
    await expect(rules.getByText('不合适标注范围')).toBeVisible()
    await expect(rules).toContainText('在本地标记不合适')
    await expect(rules).toContainText('在 BOSS 上标记不合适')
    await expect(rules).toContainText('所有职位')
    // 未设置筛选条件的字段：处理方式与范围都显示灰色「不适用」
    const cityRow = rules.locator('.el-table__body tr', { hasText: '工作地' })
    await expect(cityRow).toContainText('不适用')
    const blockRow = rules.locator('.el-table__body tr', { hasText: '不希望投递公司正则' })
    await expect(blockRow).toContainText('不适用')
    const jobTypeRow = rules.locator('.el-table__body tr', { hasText: '职位类型正则' })
    await expect(jobTypeRow).toContainText('未设置')
    // 处理方式/标注范围按组纵向合并：薪资三行 3 行、职位四行 4 行
    const bodyRows = rules.locator('.el-table__body tr')
    await expect(bodyRows.nth(3)).toContainText('薪资计算方式')
    await expect(bodyRows.nth(3).locator('td')).toHaveCount(4)
    await expect(bodyRows.nth(3).locator('td').nth(2)).toHaveAttribute('rowspan', '3')
    await expect(bodyRows.nth(4).locator('td')).toHaveCount(2)
    await expect(bodyRows.nth(5).locator('td')).toHaveCount(2)
    await expect(bodyRows.nth(7).locator('td').nth(2)).toHaveAttribute('rowspan', '4')
    await expect(bodyRows.nth(8).locator('td')).toHaveCount(2)
    await rules.getByRole('button', { name: '应用到表单' }).click()
    // 应用后输入框一起关闭
    await expect(manual).toBeHidden()

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    const saved = readSavedBoss()
    expect(saved.expectJobNameRegExpStr).toBe('Java')
    // 模型没返回的字段必须重置为默认值，而不是保留旧值
    expect(saved.expectCompanies).toEqual([])
    expect(saved.expectCityList).toEqual([])
    expect(saved.expectJobTypeRegExpStr).toBe('')
    expect(saved.expectSalaryLow).toBe(30)
    expect(saved.expectSalaryHigh).toBe(50)
    expect(saved.expectSalaryCalculateWay).toBe(2)
    expect(saved.jobDetailRegExpMatchLogic).toBe(1)
    expect(saved.markAsNotActiveSelectedTimeRange).toBe(7)
    await waitForGtagEvent(runtimeDir, 'filter_rules_generate_finished')
    await waitForGtagEvent(runtimeDir, 'filter_rules_applied')
    // 应用规则时一并回填不合适处理配置
    expect(saved.jobNotMatchStrategy).toBe(2)
    expect(saved.jobNotActiveStrategy).toBe(2)
    expect(saved.expectSalaryNotMatchStrategy).toBe(1)
    expect(saved.strategyScopeOptionWhenMarkSalaryNotMatch).toBe(1)

    await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
    await expect(
      page.getByRole('dialog', { name: '输入 Prompt 生成正则' }).locator('textarea')
    ).toHaveValue('Java 后端')
  })

  test('使用大模型生成筛选条件：元/周类型可预览并回填', async () => {
    await launchWithBoss()
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:generate-rules')
      ipcMain.handle('filter-authoring:generate-rules', async () => ({
        fields: {
          expectCompanies: '',
          blockCompanyNameRegExpStr: '',
          expectCityList: [],
          expectSalaryTypeList: [3],
          expectSalaryLow: null,
          expectSalaryHigh: null,
          expectSalaryCalculateWay: 1,
          expectSalaryMonthYuanLow: null,
          expectSalaryMonthYuanHigh: null,
          expectSalaryWeekYuanLow: 1000,
          expectSalaryWeekYuanHigh: 1200,
          expectSalaryDayYuanLow: null,
          expectSalaryDayYuanHigh: null,
          expectSalaryHourYuanLow: null,
          expectSalaryHourYuanHigh: null,
          expectWorkExpList: [],
          jobDetailRegExpMatchLogic: 1,
          expectJobNameRegExpStr: '',
          expectJobTypeRegExpStr: '',
          expectJobDescRegExpStr: '',
          markAsNotActiveSelectedTimeRange: 0
        },
        errors: [],
        reasoning: '按元/周计薪方式生成范围'
      }))
    })

    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
    const manual = page.getByRole('dialog', { name: '输入 Prompt 生成正则' })
    await manual.locator('textarea').fill('找元/周的兼职，1000-1200元/周')
    await manual.getByRole('button', { name: '生成规则' }).click()

    const rules = page.getByRole('dialog', { name: '生成的正则/字符串预览' })
    await expect(rules).toBeVisible()
    await expect(rules).toContainText('元/周')
    const weekLowRow = rules.locator('.el-table__body tr', { hasText: '元/周薪资下限' })
    const weekHighRow = rules.locator('.el-table__body tr', { hasText: '元/周薪资上限' })
    await expect(weekLowRow).toContainText('1000')
    await expect(weekHighRow).toContainText('1200')

    await rules.getByRole('button', { name: '应用到表单' }).click()
    await expect(page.locator('[data-salary-type="3"] input[type="checkbox"]')).toBeChecked()
    await expect(page.locator('[data-salary-type="1"] input[type="checkbox"]')).not.toBeChecked()
    await expect(
      page.locator('[data-salary-type="3"] .el-input-number input').nth(0)
    ).toHaveValue('1000')
    await expect(
      page.locator('[data-salary-type="3"] .el-input-number input').nth(1)
    ).toHaveValue('1200')

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    const saved = readSavedBoss()
    expect(saved.expectSalaryTypeList).toEqual([3])
    expect(saved.expectSalaryWeekYuanLow).toBe(1000)
    expect(saved.expectSalaryWeekYuanHigh).toBe(1200)
  })

  test('使用大模型生成筛选条件：五种计薪方式可预览并回填', async () => {
    await launchWithBoss()
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:generate-rules')
      ipcMain.handle('filter-authoring:generate-rules', async () => ({
        fields: {
          expectCompanies: '',
          blockCompanyNameRegExpStr: '',
          expectCityList: [],
          expectSalaryTypeList: [1, 2, 3, 4, 5],
          expectSalaryLow: 20,
          expectSalaryHigh: 35,
          expectSalaryCalculateWay: 1,
          expectSalaryMonthYuanLow: 10000,
          expectSalaryMonthYuanHigh: 15000,
          expectSalaryWeekYuanLow: 1000,
          expectSalaryWeekYuanHigh: 1200,
          expectSalaryDayYuanLow: 1000,
          expectSalaryDayYuanHigh: 1200,
          expectSalaryHourYuanLow: 100,
          expectSalaryHourYuanHigh: 500,
          expectWorkExpList: [],
          jobDetailRegExpMatchLogic: 1,
          expectJobNameRegExpStr: '',
          expectJobTypeRegExpStr: '',
          expectJobDescRegExpStr: '',
          markAsNotActiveSelectedTimeRange: 0
        },
        errors: [],
        reasoning: '五种计薪方式全部生成'
      }))
    })

    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
    const manual = page.getByRole('dialog', { name: '输入 Prompt 生成正则' })
    await manual.locator('textarea').fill('五种计薪方式都要')
    await manual.getByRole('button', { name: '生成规则' }).click()

    const rules = page.getByRole('dialog', { name: '生成的正则/字符串预览' })
    await expect(rules).toBeVisible()
    await expect(rules).toContainText('月薪 K、元/月、元/周、元/天、元/时')
    for (const label of ['元/月薪资下限', '元/周薪资下限', '元/天薪资下限', '元/时薪资下限']) {
      await expect(rules.locator('.el-table__body tr', { hasText: label })).toBeVisible()
    }
    await rules.getByRole('button', { name: '应用到表单' }).click()

    for (const type of [1, 2, 3, 4, 5]) {
      await expect(
        page.locator(`[data-salary-type="${type}"] input[type="checkbox"]`)
      ).toBeChecked()
    }
    await expect(
      page.locator('[data-salary-type="2"] .el-input-number input').nth(0)
    ).toHaveValue('10000')
    await expect(
      page.locator('[data-salary-type="3"] .el-input-number input').nth(1)
    ).toHaveValue('1200')
    await expect(
      page.locator('[data-salary-type="5"] .el-input-number input').nth(1)
    ).toHaveValue('500')

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    const saved = readSavedBoss()
    expect(saved.expectSalaryTypeList).toEqual([1, 2, 3, 4, 5])
    expect(saved.expectSalaryHourYuanHigh).toBe(500)
  })

  test('生成规则预览：只展示已勾选计薪方式对应的薪资行', async () => {
    await launchWithBoss()
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:generate-rules')
      ipcMain.handle('filter-authoring:generate-rules', async () => ({
        fields: {
          expectCompanies: '',
          blockCompanyNameRegExpStr: '',
          expectCityList: [],
          expectSalaryTypeList: [4],
          expectSalaryCalculateWay: 1,
          expectSalaryLow: 20,
          expectSalaryHigh: 30,
          expectSalaryMonthYuanLow: 10000,
          expectSalaryMonthYuanHigh: 15000,
          expectSalaryWeekYuanLow: 1000,
          expectSalaryWeekYuanHigh: 1200,
          expectSalaryDayYuanLow: 1000,
          expectSalaryDayYuanHigh: 1200,
          expectSalaryHourYuanLow: 100,
          expectSalaryHourYuanHigh: 500,
          expectWorkExpList: [],
          jobDetailRegExpMatchLogic: 1,
          expectJobNameRegExpStr: '',
          expectJobTypeRegExpStr: '',
          expectJobDescRegExpStr: '',
          markAsNotActiveSelectedTimeRange: 0
        },
        errors: [],
        reasoning: '只勾了日薪'
      }))
    })

    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
    const manual = page.getByRole('dialog', { name: '输入 Prompt 生成正则' })
    await manual.locator('textarea').fill('只要日薪')
    await manual.getByRole('button', { name: '生成规则' }).click()

    const rules = page.getByRole('dialog', { name: '生成的正则/字符串预览' })
    await expect(rules).toBeVisible()
    await expect(rules).toContainText('元/天')
    // 已勾选的类型带工作类型前缀展示
    await expect(
      rules.locator('.el-table__body tr', { hasText: '兼职/实习工作元/天薪资下限' })
    ).toBeVisible()
    // 未勾选的计薪方式不出现
    await expect(rules.locator('.el-table__body tr', { hasText: '全职工作薪资下限' })).toHaveCount(0)
    await expect(
      rules.locator('.el-table__body tr', { hasText: '兼职工作元/月薪资下限' })
    ).toHaveCount(0)
    await expect(
      rules.locator('.el-table__body tr', { hasText: '兼职工作元/时薪资下限' })
    ).toHaveCount(0)
    await rules.getByRole('button', { name: '取消' }).click()
  })

  test('使用大模型生成筛选条件：对话框内用向导生成 Prompt', async () => {
    await launchWithBoss()
    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
    const manual = page.getByRole('dialog', { name: '输入 Prompt 生成正则' })
    await expect(manual).toBeVisible()
    const promptInput = manual.locator('textarea')
    await expect(promptInput).toHaveAttribute(
      'placeholder',
      '这里不知道怎么填？试试下方 用向导生成Prompt 按钮'
    )
    await expect(promptInput).toHaveValue('')

    const { wizardWindow, wizard } = await openPromptWizardWindow(() =>
      manual.getByRole('button', { name: '用向导生成Prompt' }).click()
    )
    // 字符串/正则场景不收集公司描述；公司与关键词步骤只留职位关键词
    await expect(wizard).not.toContainText('期望公司描述')
    await expect(wizard).toContainText('职位关键词')
    // 工作地 → 工作经验 → 薪资 → 关键词，只填一个职位关键词就满足「至少一个条件」
    await wizard.getByRole('button', { name: '下一步' }).click()
    await wizard.getByRole('button', { name: '下一步' }).click()
    await wizard.getByRole('button', { name: '下一步' }).click()
    await wizard.getByPlaceholder('例如：前端、Vue、TypeScript').fill('前端')
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('半年前活跃～本月活跃')
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard).toContainText('不合适处理')
    await expect(wizard).toContainText('当前职位名称/类型/描述不符合投递条件时')
    await wizard.getByRole('button', { name: '下一步' }).click()
    await expect(wizard.locator('.wizard-review textarea')).toHaveValue(/职位关键词：前端/)
    await expect(wizard.locator('.wizard-review textarea')).toHaveValue(
      /职位名称\/类型\/描述不符合时：在 BOSS 上标记不合适/
    )
    const closed = wizardWindow.waitForEvent('close')
    await wizard.getByRole('button', { name: '完成' }).click()
    await closed

    await expect(promptInput).toHaveValue(/职位关键词：前端/)
    await expect(promptInput).toHaveValue(/职位名称\/类型\/描述不符合时：在 BOSS 上标记不合适/)

    // 草稿持久化：关闭再打开仍回显
    await manual.getByRole('button', { name: '取消' }).click()
    await expect(manual).toBeHidden()
    await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
    await expect(
      page.getByRole('dialog', { name: '输入 Prompt 生成正则' }).locator('textarea')
    ).toHaveValue(/职位关键词：前端/)
    await page.getByRole('dialog', { name: '输入 Prompt 生成正则' }).getByRole('button', { name: '取消' }).click()

    // 只填对话框草稿，不覆盖 AI 筛选 Prompt
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    await expect(page.locator('textarea[placeholder^="例如：只要北京"]')).toHaveValue('')
  })

  test('模态框：点击遮罩或按 Esc 都不会关闭，点取消才关闭', async () => {
    await launchWithBoss()
    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()

    // 职位类型选择仍是 el-dialog，且不依赖模型/网络，适合作为关闭行为的代表链路
    await page.getByRole('button', { name: '从 BOSS 职位类型生成' }).click()
    const dialog = page.getByRole('dialog', { name: '从 BOSS 职位类型生成正则' })
    await expect(dialog).toBeVisible()

    // getByRole('dialog') 解析到遮罩容器；点左上角（对话框居中，那里一定是遮罩）
    await dialog.click({ position: { x: 5, y: 5 } })
    await expect(dialog).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()

    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
  })

  test('职位类型正则：从 BOSS 枚举勾选二级分类并写回', async () => {
    await launchWithBoss({ expectJobTypeRegExpStr: '旧类型' })
    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()

    await page.getByRole('button', { name: '从 BOSS 职位类型生成' }).click()
    const dialog = page.getByRole('dialog', { name: '从 BOSS 职位类型生成正则' })
    await expect(dialog).toBeVisible()

    // 一级分类默认展开，“后端开发”作为二级分类可见；勾选后应包含 Java/Golang 等叶子
    const backendNode = dialog
      .locator('.el-tree-node__content')
      .filter({ hasText: /^后端开发$/ })
      .first()
    await expect(backendNode).toBeVisible()
    await backendNode.locator('label.el-checkbox').click()
    await expect(dialog.locator('textarea')).toHaveValue(/Java/)
    await expect(dialog.locator('textarea')).toHaveValue(/Golang/)

    await dialog.getByRole('button', { name: '应用到职位类型正则' }).click()
    await expect(dialog).toBeHidden()

    const typeField = page
      .locator('.el-form-item')
      .filter({ hasText: '职位类型正则（推荐填写，不区分大小写）' })
      .locator('textarea')
    await expect(typeField).toHaveValue(/Java/)

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    const saved = readSavedBoss()
    expect(saved.expectJobTypeRegExpStr).toContain('Java')
    expect(saved.expectJobTypeRegExpStr).toContain('Golang')
    expect(saved.expectJobTypeRegExpStr.startsWith('^(?:')).toBe(true)
    expect(() => new RegExp(saved.expectJobTypeRegExpStr, 'im')).not.toThrow()
    // 正则只能来自 BOSS 枚举：不会把旧表单里的自由文本带进来
    expect(saved.expectJobTypeRegExpStr).not.toContain('旧类型')
  })

  // 历史记录 / 收藏在右上角的入口里，点开是抽屉；抽屉标题带当前筛选方式，列表随单选切换
  async function openAssetDrawer(entry: 'history' | 'favorite', title: string) {
    await page.getByTestId(`open-filter-${entry}`).click()
    const drawer = page.getByRole('dialog', { name: title })
    await expect(drawer).toBeVisible()
    return drawer
  }
  async function closeAssetDrawer(title: string) {
    // 抽屉已声明 :close-on-press-escape="false"（按 Esc 不关闭），只能点标题栏关闭按钮
    const drawer = page.getByRole('dialog', { name: title })
    await drawer.locator('.el-drawer__close-btn').click()
    await expect(drawer).toBeHidden()
  }
  async function saveWithPrompt(prompt: string) {
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    await page.locator('textarea[placeholder^="例如：只要北京"]').fill(prompt)
    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
  }

  test('历史记录/收藏入口在右上角，抽屉内容随单选的筛选方式切换', async () => {
    await launchWithBoss()
    // 入口不在选项卡面板里：切到哪个标签都在
    await expect(page.getByTestId('open-filter-history')).toBeVisible()
    await expect(page.getByTestId('open-filter-favorite')).toBeVisible()
    // 原先内联在面板里的列表不再直接出现
    await expect(page.locator('.filter-asset-list')).toHaveCount(0)

    // 字符串/正则匹配（默认）→ 正则的历史 / 收藏
    let drawer = await openAssetDrawer('history', '历史记录 · 字符串/正则匹配')
    // 抽屉同样禁止 Esc 关闭（close-on-press-escape=false）
    await page.keyboard.press('Escape')
    await expect(drawer).toBeVisible()
    await expect(drawer).toContainText('历史字符串/正则')
    await closeAssetDrawer('历史记录 · 字符串/正则匹配')
    drawer = await openAssetDrawer('favorite', '收藏 · 字符串/正则匹配')
    await expect(drawer).toContainText('收藏的字符串/正则')
    await closeAssetDrawer('收藏 · 字符串/正则匹配')

    // 改选 AI匹配 → 同一个入口，打开的是 Prompt 的历史 / 收藏
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    drawer = await openAssetDrawer('history', '历史记录 · AI匹配')
    await expect(drawer).toContainText('Prompt 历史')
    await expect(drawer).not.toContainText('历史字符串/正则')
    await closeAssetDrawer('历史记录 · AI匹配')
    drawer = await openAssetDrawer('favorite', '收藏 · AI匹配')
    await expect(drawer).toContainText('收藏的 Prompt')
    await closeAssetDrawer('收藏 · AI匹配')
  })

  test('保存后 Prompt 进入历史，可收藏，回填会关闭抽屉并写入输入框', async () => {
    await launchWithBoss()
    await saveWithPrompt('只看北京的正式前端岗位')

    let drawer = await openAssetDrawer('history', '历史记录 · AI匹配')
    await expect(drawer).toContainText('只看北京的正式前端岗位', { timeout: 10_000 })
    await drawer.getByRole('button', { name: '收藏', exact: true }).click()
    await expect(page.locator('.el-message', { hasText: '已收藏' })).toBeVisible()
    await closeAssetDrawer('历史记录 · AI匹配')

    drawer = await openAssetDrawer('favorite', '收藏 · AI匹配')
    await expect(drawer).toContainText('只看北京的正式前端岗位', { timeout: 10_000 })
    await closeAssetDrawer('收藏 · AI匹配')

    // 回填：先把输入框改掉，再从历史里回填——抽屉应随之关闭，输入框回到历史内容
    const aiPrompt = page.locator('textarea[placeholder^="例如：只要北京"]')
    await aiPrompt.fill('另一段不相干的 Prompt')
    drawer = await openAssetDrawer('history', '历史记录 · AI匹配')
    await drawer.getByRole('button', { name: '回填' }).first().click()
    await expect(page.getByRole('dialog', { name: '历史记录 · AI匹配' })).toBeHidden()
    await expect(aiPrompt).toHaveValue('只看北京的正式前端岗位')
  })

  // 历史写入必须发生在「配置保存成功」提示之前。抽屉只在挂载时拉一次列表，
  // 曾经用 `void recordFilterHistory()` 让两者赛跑：只要写入慢一点，保存后立刻打开历史
  // 就看到「暂无记录」，且不点「刷新」就一直空着（本机与测试机都稳定偶发过）。
  //
  // 这里不靠碰运气的时序，而是**人为把写历史的 POST 拖慢 1.5s**：
  //   - 旧实现：提示立刻出现 → 抽屉的 GET 先于 POST 落地 → 空列表 → 用例红；
  //   - 现实现：提示等 POST 返回后才出现 → 抽屉读到的就是刚写的记录 → 用例绿。
  // 注意不能用 `page.route`：Electron 页面里的这些请求拦不到（实测 delayedPosts 恒为 0），
  // 所以直接在渲染进程里给 window.fetch 打补丁；client-sdk 每次调用都现取 `globalThis.fetch`，
  // 补丁对保存路径有效。同样断言补丁确实命中，否则用例会「假绿」。
  test('保存提示不早于历史写入：拖慢写入后，提示出现时历史已可查', async () => {
    await launchWithBoss()

    await page.evaluate(() => {
      const w = window as unknown as {
        fetch: typeof fetch
        __delayedFilterHistoryPosts?: number
      }
      const original = w.fetch
      w.__delayedFilterHistoryPosts = 0
      w.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const method = String(init?.method ?? 'GET').toUpperCase()
        if (method === 'POST' && /\/api\/filter\/history(\?|$)/.test(url)) {
          w.__delayedFilterHistoryPosts = (w.__delayedFilterHistoryPosts ?? 0) + 1
          await new Promise((resolve) => setTimeout(resolve, 1_500))
        }
        return original(input, init)
      }
    })

    await page.getByRole('tab', { name: 'AI匹配' }).click()
    await page.locator('textarea[placeholder^="例如：只要北京"]').fill('只看广州的数据岗位')
    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })

    const delayedPosts = await page.evaluate(
      () => (window as unknown as { __delayedFilterHistoryPosts?: number }).__delayedFilterHistoryPosts
    )
    expect(delayedPosts, '写历史的补丁应确实命中，否则该用例失去意义').toBeGreaterThan(0)

    const drawer = await openAssetDrawer('history', '历史记录 · AI匹配')
    await expect(drawer).toContainText('只看广州的数据岗位', { timeout: 3_000 })
  })

  // 注意：这条守不住 CORS——打包产物页面是 file:// 来源，Chromium 对它不拦 DELETE 的 preflight，
  // 修复前它也是绿的（实测）。CORS 由 packages/daemon/src/service.test.ts 的 preflight 用例把关；
  // 这里补的是「删除历史 / 取消收藏」这两个按钮此前从未被真实点击过。
  test('历史可删除、收藏可取消', async () => {
    await launchWithBoss()
    await saveWithPrompt('只看北京的正式前端岗位')

    // 先收藏，再取消收藏
    let drawer = await openAssetDrawer('history', '历史记录 · AI匹配')
    await expect(drawer).toContainText('只看北京的正式前端岗位', { timeout: 10_000 })
    await drawer.getByRole('button', { name: '收藏', exact: true }).click()
    await closeAssetDrawer('历史记录 · AI匹配')

    drawer = await openAssetDrawer('favorite', '收藏 · AI匹配')
    await expect(drawer).toContainText('只看北京的正式前端岗位', { timeout: 10_000 })
    await drawer.getByRole('button', { name: '取消收藏' }).click()
    await page.locator('.el-message-box').getByRole('button', { name: '确定' }).click()
    await expect(page.locator('.el-message', { hasText: '已删除' }).first()).toBeVisible({
      timeout: 10_000
    })
    await expect(drawer).not.toContainText('只看北京的正式前端岗位')
    await closeAssetDrawer('收藏 · AI匹配')

    // 删除历史：不得只是弹了确认框——记录要真的消失，且不弹「删除失败」
    drawer = await openAssetDrawer('history', '历史记录 · AI匹配')
    await drawer.getByRole('button', { name: '删除历史' }).click()
    await page.locator('.el-message-box').getByRole('button', { name: '确定' }).click()
    await expect(drawer).not.toContainText('只看北京的正式前端岗位', { timeout: 10_000 })
    await expect(page.locator('.el-message', { hasText: '删除失败' })).toHaveCount(0)
  })

  test('字段回显：固定组合遍历方式', async () => {
    await launchWithBoss({ combineRecommendJobFilterType: 2 })
    await expect(page.getByText('使用固定组合条件进行遍历').first()).toBeVisible()
  })

  test('Prompt 工具链：取消与生成失败不写配置、不写历史', async () => {
    await launchWithBoss({ expectJobNameRegExpStr: '前端', expectCityList: ['北京'] })
    const before = readSavedBoss()

    // 1) 正则→Prompt：取消预览，不改 Prompt、不写配置
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const aiPrompt = page.locator('textarea[placeholder^="例如：只要北京"]')
    await expect(aiPrompt).toHaveValue('')
    await page.getByRole('button', { name: '从当前字符串/正则匹配规则生成 Prompt' }).click()
    const preview = page.getByRole('dialog', { name: 'Prompt 预览' })
    await expect(preview).toBeVisible()
    await preview.getByRole('button', { name: '取消' }).click()
    await expect(preview).toBeHidden()
    await expect(aiPrompt).toHaveValue('')
    expect(readSavedBoss()).toEqual(before)

    // 2) 反向生成失败：只提示错误，表单与配置都不变
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:generate-rules')
      ipcMain.handle('filter-authoring:generate-rules', async () => {
        throw new Error('stub generation failed')
      })
    })
    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await page.getByRole('button', { name: '使用大模型生成筛选条件' }).click()
    const manual = page.getByRole('dialog', { name: '输入 Prompt 生成正则' })
    await expect(manual).toBeVisible()
    await manual.locator('textarea').fill('随便一段 Prompt')
    await manual.getByRole('button', { name: '生成规则' }).click()
    await expect(
      page.locator('.el-message', { hasText: 'stub generation failed' }).first()
    ).toBeVisible({ timeout: 10_000 })
    await manual.getByRole('button', { name: '取消' }).click()
    expect(readSavedBoss()).toEqual(before)

    // 3) 取消/失败都不应写入 Prompt 历史
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    const drawer = await openAssetDrawer('history', '历史记录 · AI匹配')
    await expect(drawer.locator('.filter-asset-list__empty')).toHaveText('暂无记录')
    await closeAssetDrawer('历史记录 · AI匹配')
  })

  test('表单校验不通过时拦截提交：非法正则 → 提示且不调用保存', async () => {
    // 种子一个语法非法的职位名称正则（未闭合括号）
    await launchWithBoss({ expectJobNameRegExpStr: '(' })

    // 计数 save-config-file-from-ui 是否被调用（校验失败应为 0）
    await app.evaluate(({ ipcMain }) => {
      globalThis.__saveCalls = 0
      try {
        ipcMain.removeHandler('save-config-file-from-ui')
      } catch {
        // ignore
      }
      ipcMain.handle('save-config-file-from-ui', async () => {
        globalThis.__saveCalls = (globalThis.__saveCalls ?? 0) + 1
      })
    })

    await page.getByRole('button', { name: '仅保存配置' }).click()
    // 出现“表单校验失败”提示
    await expect(
      page.locator('.el-message', { hasText: '表单校验失败' })
    ).toBeVisible({ timeout: 10_000 })
    // 提交被拦截：保存 IPC 未被调用
    expect(await app.evaluate(() => (globalThis as { __saveCalls?: number }).__saveCalls ?? 0)).toBe(
      0
    )
  })

  test('城市选择器（自由组合，多选）：确定后回显并写入 boss.json', async () => {
    await launchWithBoss({ combineRecommendJobFilterType: 1 })
    // 初始未选择城市
    await expect(page.getByText('未选择城市').first()).toBeVisible()

    await page.getByRole('button', { name: '选择', exact: true }).first().click()
    const dialog = page.locator('.el-dialog', { hasText: '请选择城市' })
    await expect(dialog).toBeVisible()
    // 热门城市里勾选“北京”（Element Plus 复选框原生 input 视觉隐藏，点 label 触发）
    await dialog.locator('label.el-checkbox', { hasText: '北京' }).first().click()
    await dialog.getByRole('button', { name: '确定' }).click()
    await expect(dialog).toBeHidden()

    // 表单项展示“已选择 1 个城市”
    await expect(page.getByText(/已选择\s*1\s*个城市/)).toBeVisible()

    // 仅保存 → boss.json.anyCombineRecommendJobFilter.cityList 含北京
    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    const saved = readSavedBoss()
    expect(saved.combineRecommendJobFilterType).toBe(1)
    expect(saved.anyCombineRecommendJobFilter.cityList).toContain('北京')
  })

  test('值链路一致：默认 / 输入 / 提交保存 / 回显 / 运行时读取 全部对应', async () => {
    // (1) 默认值：默认 boss.json 的 cityList 为空 → 展示“未选择城市”
    await launchWithBoss({ combineRecommendJobFilterType: 1 })
    expect(readSavedBoss().anyCombineRecommendJobFilter.cityList).toEqual([])
    await expect(page.getByText('未选择城市').first()).toBeVisible()

    // (2) 用户输入值：城市选择器里勾选“北京”
    await page.getByRole('button', { name: '选择', exact: true }).first().click()
    const dialog = page.locator('.el-dialog', { hasText: '请选择城市' })
    await dialog.locator('label.el-checkbox', { hasText: '北京' }).first().click()
    await dialog.getByRole('button', { name: '确定' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText(/已选择\s*1\s*个城市/)).toBeVisible()

    // (3)(4) 提交值 = 保存值：仅保存配置 → 写回 boss.json
    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    expect(readSavedBoss().anyCombineRecommendJobFilter.cityList).toEqual(['北京'])

    // (5) 回显值：reload 后重新从盘读取 → 仍“已选择 1 个城市”
    await page.reload()
    await expect
      .poll(
        async () => {
          await page.evaluate((h) => {
            if (window.location.hash !== h) window.location.hash = h
          }, CONFIG_HASH)
          return page.getByText(/已选择\s*1\s*个城市/).count()
        },
        { timeout: 30_000, intervals: [400], message: '等待回显已选城市' }
      )
      .toBeGreaterThan(0)

    // (6) 运行时使用的值：用核心的 readConfigFile 读取（worker 运行时就是这样读 boss.json 的）
    process.env.GEEKGEEKRUN_HOME = runtimeDir
    const rfuUrl = pathToFileURL(
      path.resolve(
        process.cwd(),
        'packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
      )
    ).href
    const { readConfigFile } = await import(rfuUrl)
    expect(readConfigFile('boss.json').anyCombineRecommendJobFilter.cityList).toEqual(['北京'])
  })

  test('城市选择器：点击取消不改变已选', async () => {
    await launchWithBoss({ combineRecommendJobFilterType: 1 })
    await page.getByRole('button', { name: '选择', exact: true }).first().click()
    const dialog = page.locator('.el-dialog', { hasText: '请选择城市' })
    await expect(dialog).toBeVisible()
    await dialog.locator('label.el-checkbox', { hasText: '北京' }).first().click()
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
    // 取消不 emit，表单项仍为未选择城市
    await expect(page.getByText('未选择城市').first()).toBeVisible()
  })

  const BLOCK_COMPANY_PH = /不会被标记为不合适/

  test('屏蔽公司正则 + 摸鱼模式开关：仅保存写盘并回显', async () => {
    await launchWithBoss({ isSageTimeEnabled: true })

    // 填屏蔽公司正则
    await page.getByPlaceholder(BLOCK_COMPANY_PH).fill('外包|派遣')
    // 关闭“摸鱼模式”（isSageTimeEnabled → false），贤者时间输入随之禁用
    await page.locator('label.el-checkbox', { hasText: '启用摸鱼模式' }).first().click()

    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    const saved = readSavedBoss()
    expect(saved.blockCompanyNameRegExpStr).toBe('外包|派遣')
    expect(saved.isSageTimeEnabled).toBe(false)

    // reload 后从盘回显
    await page.reload()
    await expect
      .poll(
        async () => {
          await page.evaluate((h) => {
            if (window.location.hash !== h) window.location.hash = h
          }, CONFIG_HASH)
          return page.getByPlaceholder(BLOCK_COMPANY_PH).count()
        },
        { timeout: 30_000, intervals: [400], message: '等待配置页回显' }
      )
      .toBeGreaterThan(0)
    await expect(page.getByPlaceholder(BLOCK_COMPANY_PH)).toHaveValue('外包|派遣')
    await expect(
      page.locator('label.el-checkbox', { hasText: '启用摸鱼模式' }).locator('input')
    ).not.toBeChecked()
  })

  test('筛选项状态圆点：空为灰、有效为绿、有误为红，双击清空期望投递公司', async () => {
    await launchWithBoss({ expectCompanies: ['字节跳动', '腾讯'] })
    const dot = (key: string) => page.getByTestId(`filter-status-${key}`)
    const companyInput = page.getByPlaceholder('置空表示“不限公司，任意公司都可以投递”')
    const blockInput = page.getByPlaceholder('置空表示“不限公司，任意公司都不会被标记为不合适”')

    // 初始：期望投递公司回显名单为绿；空条件为灰，默认勾选了月薪 K 的薪资为绿
    await expect(companyInput).toHaveValue('字节跳动,腾讯')
    await expect(dot('expectCompanies')).toHaveAttribute('data-status', 'active')
    await expect(dot('expectCompanies')).toHaveAttribute('title', '生效中（双击清空）')
    await expect(dot('expectCityList')).toHaveAttribute('data-status', 'idle')
    await expect(dot('expectJobInfo')).toHaveAttribute('data-status', 'idle')
    await expect(dot('expectSalaryTypeList')).toHaveAttribute('data-status', 'active')

    // 双击圆点清空为空值并变回灰；不写盘，配置文件里的名单保持原样
    await dot('expectCompanies').dblclick()
    await expect(companyInput).toHaveValue('')
    await expect(dot('expectCompanies')).toHaveAttribute('data-status', 'idle')
    expect(readSavedBoss().expectCompanies).toEqual(['字节跳动', '腾讯'])

    // 非法正则：编辑期间显示为灰，失焦后变红
    await blockInput.click()
    await blockInput.fill('(')
    await expect(dot('blockCompanyNameRegExpStr')).toHaveAttribute('data-status', 'idle')
    await blockInput.blur()
    await expect(dot('blockCompanyNameRegExpStr')).toHaveAttribute('data-status', 'error')

    // 未勾选任何计薪方式属于「有误」，不是「未设置」
    await page.locator('[data-salary-type="1"] .el-checkbox').click()
    await expect(dot('expectSalaryTypeList')).toHaveAttribute('data-status', 'error')
  })

  test('状态圆点与标题文字同一中线：七个条目的偏差与间距一致', async () => {
    await launchWithBoss()
    // 各条目标题所在行盒高度并不一致（flex 居中行 / 2em 行高 / 普通行），
    // 圆点必须由行盒决定纵向位置，否则会出现「有的靠上、有的靠下」。
    const rows = await page.evaluate(() => {
      const measure = (dot: Element) => {
        const parent = dot.parentElement!
        const walker = document.createTreeWalker(parent, NodeFilter.SHOW_TEXT)
        let node: Node | null
        let textRect: DOMRect | null = null
        while ((node = walker.nextNode())) {
          if (!node.textContent?.trim()) continue
          // 跳过圆点之前的内容，取标题行第一段文字
          if (dot.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          const rect = range.getBoundingClientRect()
          if (rect.height > 0) {
            textRect = rect
            break
          }
        }
        const dotRect = dot.getBoundingClientRect()
        return {
          key: dot.getAttribute('data-testid'),
          deltaY: textRect
            ? dotRect.top + dotRect.height / 2 - (textRect.top + textRect.bottom) / 2
            : Number.NaN,
          gap: textRect ? textRect.left - dotRect.right : Number.NaN
        }
      }
      return [...document.querySelectorAll('.filter-status-dot')].map(measure)
    })

    expect(rows).toHaveLength(7)
    for (const row of rows) {
      expect(Math.abs(row.deltaY), `${row.key} 圆点与文字中线偏差`).toBeLessThan(1)
      // 0.5em @14px = 7px
      expect(Math.abs(row.gap - 7), `${row.key} 圆点与文字间距`).toBeLessThan(0.6)
    }
  })

  test('切换筛选方式不触发全表单校验：非法正则只在保存时暴露', async () => {
    await launchWithBoss({ expectJobNameRegExpStr: '(' })
    // 打开页面时不主动校验
    await expect(page.locator('.el-form-item__error')).toHaveCount(0)

    // 在两种筛选方式之间来回切换，规则随之增删，但不应因此校验整张表单
    await page.getByRole('tab', { name: 'AI匹配' }).click()
    await page.getByRole('tab', { name: '字符串/正则匹配' }).click()
    await page.waitForTimeout(300)
    await expect(page.locator('.el-form-item__error')).toHaveCount(0)

    // 点保存才校验，并在字段处给出行内错误
    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-form-item__error').first()).toContainText('正则无效')
  })

  test('双击圆点恢复工作地：清空为不限城市（产品默认值）', async () => {
    await launchWithBoss({ expectCityList: ['北京'] })
    const dot = page.getByTestId('filter-status-expectCityList')
    await expect(dot).toHaveAttribute('data-status', 'active')
    await expect(page.locator('.el-tag', { hasText: '北京' })).toBeVisible()

    // 模板里的默认工作地为空：双击后清空，而不是恢复加载时的北京
    await dot.dblclick()
    await expect(page.locator('.el-tag', { hasText: '北京' })).toHaveCount(0)
    await expect(dot).toHaveAttribute('data-status', 'idle')
    // 只改表单内存值，不写盘
    expect(readSavedBoss().expectCityList).toEqual(['北京'])
  })

  test('双击圆点恢复产品默认值：薪资/工作经验/期望职位/活跃度', async () => {
    await launchWithBoss({
      expectSalaryTypeList: [1, 2],
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 40,
      expectSalaryHigh: 60,
      expectWorkExpList: ['3-5年'],
      blockCompanyNameRegExpStr: '外包',
      expectJobNameRegExpStr: 'Java',
      expectJobTypeRegExpStr: '后端开发',
      jobDetailRegExpMatchLogic: 2,
      markAsNotActiveSelectedTimeRange: 3
    })
    const dot = (key: string) => page.getByTestId(`filter-status-${key}`)

    const workExpSection = page
      .locator('.el-form-item')
      .filter({ hasText: '认为匹配的工作经验' })
    const salaryTypeInput = (type: number) =>
      page.locator(`[data-salary-type="${type}"] .el-checkbox input`)
    const jobNameInput = page
      .locator('.el-form-item')
      .filter({ hasText: '职位名称正则（不区分大小写）' })
      .locator('textarea')
    const matchLogicItem = page
      .locator('.el-form-item')
      .filter({ hasText: '职位名称/类型/描述 正则匹配筛选逻辑' })
    const activitySlider = page.locator('.no-active-definition-text-slider').getByRole('slider')

    // 初始是用户值，不是默认值
    await expect(workExpSection.locator('.el-tag', { hasText: '3-5年' })).toBeVisible()
    await expect(salaryTypeInput(2)).toBeChecked()
    await expect(
      page.locator('[data-salary-type="1"] .el-input-number input').first()
    ).toHaveValue('40')
    await expect(jobNameInput).toHaveValue('Java')
    await expect(matchLogicItem.locator('.el-select')).toContainText('“或”模式')
    await expect(activitySlider).toHaveAttribute('aria-valuenow', '3')

    // 逐项双击圆点，全部回到 default-config-file/boss.json 的默认值
    await dot('expectSalaryTypeList').dblclick()
    await expect(salaryTypeInput(1)).toBeChecked()
    await expect(salaryTypeInput(2)).not.toBeChecked()
    await expect(
      page.locator('[data-salary-type="1"] .el-input-number input').first()
    ).toHaveValue('')
    await expect(
      page.locator('.el-radio-button', { hasText: '月薪（K）' }).locator('input')
    ).toBeChecked()
    await expect(dot('expectSalaryTypeList')).toHaveAttribute('data-status', 'active')

    await dot('expectWorkExpList').dblclick()
    await expect(workExpSection.locator('.el-tag')).toHaveCount(0)
    await expect(workExpSection.getByText('不限制，都匹配')).toBeVisible()
    await expect(dot('expectWorkExpList')).toHaveAttribute('data-status', 'idle')

    await dot('blockCompanyNameRegExpStr').dblclick()
    await expect(page.getByPlaceholder(/不会被标记为不合适/)).toHaveValue('')
    await expect(dot('blockCompanyNameRegExpStr')).toHaveAttribute('data-status', 'idle')

    await dot('expectJobInfo').dblclick()
    await expect(jobNameInput).toHaveValue('')
    await expect(
      page
        .locator('.el-form-item')
        .filter({ hasText: '职位类型正则（推荐填写，不区分大小写）' })
        .locator('textarea')
    ).toHaveValue('')
    await expect(matchLogicItem.locator('.el-select')).toContainText('“且”模式')
    await expect(dot('expectJobInfo')).toHaveAttribute('data-status', 'idle')

    await dot('markAsNotActiveSelectedTimeRange').dblclick()
    await expect(activitySlider).toHaveAttribute('aria-valuenow', '7')

    // 双击只改表单内存值，用户磁盘上的配置保持原样
    const saved = readSavedBoss()
    expect(saved.expectSalaryTypeList).toEqual([1, 2])
    expect(saved.expectSalaryLow).toBe(40)
    expect(saved.expectWorkExpList).toEqual(['3-5年'])
    expect(saved.expectJobNameRegExpStr).toBe('Java')
    expect(saved.markAsNotActiveSelectedTimeRange).toBe(3)
  })

  test('遍历方式：自由组合 → 切换到固定组合 → 仅保存写盘并回显', async () => {
    await launchWithBoss({ combineRecommendJobFilterType: 1 })

    // 打开“筛选条件遍历方式”下拉并选择“使用固定组合条件进行遍历”
    await page.locator('.el-select', { hasText: '使用自由组合条件进行遍历' }).first().click()
    // 「使用固定组合条件进行遍历」必须是下拉的第一项
    await expect(
      page.locator('.el-select-dropdown:visible .el-select-dropdown__item').first()
    ).toHaveText('使用固定组合条件进行遍历')
    await page
      .locator('.el-select-dropdown__item', { hasText: '使用固定组合条件进行遍历' })
      .click()
    await expect(page.getByText('使用固定组合条件进行遍历').first()).toBeVisible()

    // 保存按钮存在渲染层竞态：第一次点击偶发不触发 handler，失败后重试点击
    await expect(async () => {
      await page.getByRole('button', { name: '仅保存配置' }).click()
      await expect(page.locator('.el-message', { hasText: '配置保存成功' }).first()).toBeVisible({
        timeout: 3_000
      })
    }).toPass({ timeout: 20_000 })
    expect(readSavedBoss().combineRecommendJobFilterType).toBe(2)

    // reload 回显：仍为固定组合
    await page.reload()
    await expect
      .poll(
        async () => {
          await page.evaluate((h) => {
            if (window.location.hash !== h) window.location.hash = h
          }, CONFIG_HASH)
          return page.getByText('使用固定组合条件进行遍历').count()
        },
        { timeout: 30_000, intervals: [400], message: '等待回显固定组合' }
      )
      .toBeGreaterThan(0)
  })

  test('正式包中预览入口可见，AI 模式可多选并打开评估确认', async () => {
    await launchWithBoss(
      {
        jobFilterMatchType: 'ai',
        jobFilterLlmPrompt: '只看前端开发，工作地北京'
      },
      {
        'llm.json': [
          {
            providerCompleteApiUrl: 'http://127.0.0.1:9/v1/chat/completions',
            providerApiSecret: 'test-secret',
            model: 'test-model'
          }
        ]
      }
    )

    await expect(page.getByRole('button', { name: '测试筛选条件' })).toBeVisible()
    await expect(page.getByRole('button', { name: '用当前配置模拟运行' })).toBeVisible()

    const [previewWindow] = await Promise.all([
      app.waitForEvent('window'),
      page.getByRole('button', { name: '测试筛选条件' }).click()
    ])
    await previewWindow.waitForLoadState('domcontentloaded')
    await expect(previewWindow.locator('.ai-verify-toolbar')).toBeVisible({
      timeout: 30_000
    })

    // AI 评估工具条固定在左下角，支持折叠与展开
    const aiToolbar = previewWindow.locator('.ai-verify-toolbar')
    await expect(aiToolbar).toHaveCSS('position', 'fixed')
    const toolbarMetrics = await previewWindow.evaluate(() => {
      const el = document.querySelector('.ai-verify-toolbar') as HTMLElement
      const rect = el.getBoundingClientRect()
      return {
        left: Math.round(rect.left),
        bottomGap: Math.round(window.innerHeight - rect.bottom)
      }
    })
    expect(toolbarMetrics.left).toBeLessThan(80)
    expect(toolbarMetrics.bottomGap).toBeLessThan(80)
    await expect(aiToolbar.locator('.ai-verify-cache-option input')).toBeChecked()
    await expect(aiToolbar.locator('.ai-verify-cache-option')).toContainText('使用缓存结果')
    await aiToolbar.getByRole('button', { name: '收起' }).click()
    await expect(aiToolbar.locator('.ai-verify-body')).toBeHidden()
    await aiToolbar.getByRole('button', { name: '展开' }).click()
    await expect(aiToolbar.locator('.ai-verify-body')).toBeVisible()

    // 预览窗口默认隐藏菜单栏，页头换成本地 Mock 品牌并去掉 BOSS 导航与说明条。
    // macOS 的菜单栏是全局的、不能按窗口隐藏（autoHideMenuBar 只对 Windows/Linux 生效），
    // 因此只在 Windows/Linux 断言 isMenuBarVisible。
    if (process.platform !== 'darwin') {
      const previewWindowHandle = await app.browserWindow(previewWindow)
      expect(await previewWindowHandle.evaluate((win) => win.isMenuBarVisible())).toBe(false)
    }
    await expect(previewWindow.locator('.logo')).toHaveText('Mock BOSS')
    await expect(previewWindow.locator('.main-nav a')).toHaveCount(2)
    await expect(previewWindow.locator('.header-tip')).toHaveCount(0)
    await expect(previewWindow.locator('.c-expect-select')).toBeVisible()

    // 等职位列表与详情渲染完，页面才有可滚动高度
    await expect(previewWindow.locator('.job-card-box').first()).toBeVisible({ timeout: 30_000 })
    await expect
      .poll(
        () =>
          previewWindow
            .locator('.job-detail-container')
            .evaluate((el) => el.scrollHeight > el.clientHeight),
        { timeout: 30_000 }
      )
      .toBe(true)

    // 搜索框与筛选条整组吸顶；详情吸在其正下方、高度固定并内部滚动
    const layoutAt = (scrollY: number) =>
      previewWindow.evaluate((y) => {
        window.scrollTo(0, y)
        const rect = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect()
        const bar = rect('.sticky-search-bar')
        const detail = rect('.job-detail-container')
        const detailEl = document.querySelector('.job-detail-container')!
        return {
          searchBarTop: Math.round(rect('.expect-and-search').top),
          gapToDetail: Math.round(detail.top - bar.bottom),
          detailTop: Math.round(detail.top),
          detailScrollsInternally: detailEl.scrollHeight > detailEl.clientHeight
        }
      }, scrollY)

    const layoutMid = await layoutAt(900)
    expect(layoutMid.searchBarTop).toBe(16)
    expect(layoutMid.gapToDetail).toBe(0)
    expect(layoutMid.detailScrollsInternally).toBe(true)
    await previewWindow.evaluate(() => window.scrollTo(0, 0))

    const checkboxes = previewWindow.locator('.ai-select-box input')
    await expect(checkboxes.first()).toBeVisible({ timeout: 15_000 })
    await checkboxes.nth(0).click()
    await checkboxes.nth(1).click()
    await expect(previewWindow.locator('.ai-verify-selected')).toHaveText('已选 2 个')

    await previewWindow.getByRole('button', { name: 'AI 评估所选' }).click()
    const confirm = previewWindow.locator('.ai-confirm-dialog')
    await expect(confirm).toBeVisible({ timeout: 15_000 })
    await expect(confirm).toContainText('会消耗模型额度')
    await expect(confirm).toContainText('缓存命中')
    await expect(confirm).toContainText('预计新增模型调用')

    await previewWindow.getByRole('button', { name: '取消' }).click()
    await expect(confirm).toHaveCount(0)
    await expect(previewWindow.locator('.ai-verify-selected')).toHaveText('已选 2 个')

    // 切换职位后详情面板内部滚动回到顶部
    const detailContainer = previewWindow.locator('.job-detail-container')
    await previewWindow.evaluate(() => {
      const el = document.querySelector('.job-detail-container') as HTMLElement
      el.scrollTop = el.scrollHeight
    })
    await expect
      .poll(() => detailContainer.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(50)
    await previewWindow.locator('.job-card-wrap').nth(2).click()
    await expect.poll(() => detailContainer.evaluate((el) => el.scrollTop)).toBe(0)

    // 筛选下拉：鼠标穿过按钮与菜单的间隙时不收起；选中后触发一次列表刷新
    const salarySelect = previewWindow.locator('.condition-filter-select').first()
    await salarySelect.hover()
    const salaryDropdown = salarySelect.locator('.filter-select-dropdown')
    await expect(salaryDropdown).toBeVisible()
    const salaryBox = (await salarySelect.boundingBox())!
    await previewWindow.mouse.move(salaryBox.x + 20, salaryBox.y + salaryBox.height + 3)
    await expect(salaryDropdown).toBeVisible()

    const listRefresh = previewWindow.waitForRequest((req) =>
      req.url().includes('/wapi/zpgeek/pc/recommend/job/list.json')
    )
    await salaryDropdown.locator('li').nth(1).click()
    await listRefresh
  })

  test('模拟运行：模型配置无效时引导配置，且不自动启动', async () => {
    await launchWithBoss({
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '只看前端开发，工作地北京'
    })

    await page.getByRole('button', { name: '用当前配置模拟运行' }).click()
    const dialog = page.locator('.el-message-box')
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await expect(dialog).toContainText('大模型配置不存在或者包含无效配置')

    const [llmWindow] = await Promise.all([
      app.waitForEvent('window'),
      dialog.getByRole('button', { name: '是' }).click()
    ])
    await llmWindow.waitForLoadState('domcontentloaded')
    // 关闭配置窗口后本次模拟不继续，用户需要重新点击入口
    await llmWindow.close()
    await page.waitForTimeout(1500)
    const titles = await Promise.all(
      app.windows().map((win) => win.title().catch(() => ''))
    )
    expect(titles.some((title) => title.includes('Mock BOSS'))).toBe(false)
  })

  test('模拟运行：额度确认可取消；确认后启动但不自动打开预览', async () => {
    await launchWithBoss(
      {
        jobFilterMatchType: 'ai',
        jobFilterLlmPrompt: '只看前端开发，工作地北京'
      },
      {
        'llm.json': [
          {
            providerCompleteApiUrl: 'http://127.0.0.1:9/v1/chat/completions',
            providerApiSecret: 'test-secret',
            model: 'test-model'
          }
        ]
      }
    )

    await page.getByRole('button', { name: '用当前配置模拟运行' }).click()
    const dialog = page.locator('.el-message-box')
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await expect(dialog).toContainText('消耗您的模型额度')
    await expect(
      dialog.getByRole('button', { name: '我已了解额度会被消耗，请继续运行' })
    ).toBeVisible()
    await dialog.getByRole('button', { name: '取消运行' }).click()
    await expect(dialog).toHaveCount(0)
    await page.waitForTimeout(1000)
    let titles = await Promise.all(app.windows().map((win) => win.title().catch(() => '')))
    expect(titles.some((title) => title.includes('Mock BOSS'))).toBe(false)

    // 再次点击并确认额度：启动 worker，但不自动打开 Electron 预览
    await page.getByRole('button', { name: '用当前配置模拟运行' }).click()
    const quotaDialog = page.locator('.el-message-box')
    await expect(quotaDialog).toBeVisible({ timeout: 10_000 })
    await quotaDialog
      .getByRole('button', { name: '我已了解额度会被消耗，请继续运行' })
      .click()
    await expect(page.locator('.el-overlay.running-overlay__modal')).toBeVisible({
      timeout: 10_000
    })
    await page.waitForTimeout(1500)
    const titlesAfterConfirm = await Promise.all(
      app.windows().map((win) => win.title().catch(() => ''))
    )
    expect(titlesAfterConfirm.some((title) => title.includes('Mock BOSS'))).toBe(false)
  })

  test('搜索条件：顶部工具区入口与历史/收藏抽屉', async () => {
    await launchWithBoss()

    const toolbar = page.locator('.search-conditions-toolbar')
    await expect(toolbar).toBeVisible()
    await expect(toolbar).toHaveCSS('justify-content', 'flex-end')
    await expect(
      toolbar.getByRole('button', { name: '通过筛选条件生成搜索条件' })
    ).toBeVisible()
    await expect(toolbar.locator('.search-conditions-toolbar__divider')).toHaveCount(1)
    await expect(toolbar.getByRole('button', { name: '历史记录', exact: true })).toBeVisible()
    await expect(toolbar.getByRole('button', { name: '收藏', exact: true })).toBeVisible()

    await page.getByTestId('open-search-history').click()
    const drawer = page.getByRole('dialog', { name: '历史记录 · 搜索条件' })
    await expect(drawer).toBeVisible()
    await expect(drawer).toContainText('搜索条件历史')
    await expect(drawer).toContainText('暂无记录')
    // 抽屉禁止 Esc 与点遮罩关闭
    await page.keyboard.press('Escape')
    await expect(drawer).toBeVisible()
    await drawer.locator('.el-drawer__close-btn').click()
    await expect(drawer).toBeHidden()

    await page.getByTestId('open-search-favorite').click()
    const favoriteDrawer = page.getByRole('dialog', { name: '收藏 · 搜索条件' })
    await expect(favoriteDrawer).toBeVisible()
    await expect(favoriteDrawer).toContainText('收藏的搜索条件')
    await favoriteDrawer.locator('.el-drawer__close-btn').click()
    await expect(favoriteDrawer).toBeHidden()
  })

  test('搜索条件：未配置大模型时生成入口弹窗引导配置', async () => {
    await launchWithBoss({ expectCityList: ['杭州'], expectJobNameRegExpStr: '前端' })

    await page.getByTestId('generate-search-conditions').click()
    const dialog = page.locator('.el-message-box')
    await expect(dialog).toBeVisible({ timeout: 10_000 })
    await expect(dialog).toContainText('大模型配置不存在或者包含无效配置')
    // 禁止点遮罩 / Esc 关闭
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: '否', exact: true }).click()
    await expect(dialog).toHaveCount(0)

    // 未发起生成，搜索条件保持原样
    const searchRow = page
      .locator('.job-source-drag-orderer .list-group-item')
      .filter({ hasText: '通过搜索找到的职位' })
      .first()
    await expect(searchRow.locator('.el-switch').first()).not.toHaveClass(/is-checked/)

    // 埋点：点击被大模型配置校验拦截
    await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_requested',
      (e) => e.params.surface === 'config' && e.params.scene === 'filter-authoring'
    )
    await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_blocked',
      (e) =>
        e.params.surface === 'config' &&
        e.params.scene === 'filter-authoring' &&
        e.params.reason === 'llm_config_invalid'
    )
    const blockedEvents = readGtagEventsForRuntime(runtimeDir)
    expect(
      blockedEvents.some((e) => e.name === 'filter_search_conditions_generate_finished')
    ).toBe(false)
    expect(blockedEvents.some((e) => e.name === 'filter_search_conditions_generate_failed')).toBe(
      false
    )
  })

  test('搜索条件：按筛选条件生成、进入历史/收藏并可回填', async () => {
    await launchWithBoss(
      {
        expectCityList: ['杭州'],
        expectWorkExpList: ['3-5年'],
        expectJobNameRegExpStr: '前端',
        expectSalaryTypeList: [1],
        expectSalaryLow: 20,
        expectSalaryHigh: 50,
        combineRecommendJobFilterType: 1
      },
      {
        'llm.json': [
          {
            providerCompleteApiUrl: 'http://127.0.0.1:9/v1/chat/completions',
            providerApiSecret: 'test-secret',
            model: 'test-model'
          }
        ]
      }
    )

    await app.evaluate(({ ipcMain }) => {
      ;(globalThis as any).__searchGeneratePayload = null
      ipcMain.removeHandler('filter-authoring:generate-search-conditions')
      ipcMain.handle('filter-authoring:generate-search-conditions', async (_event, payload) => {
        ;(globalThis as any).__searchGeneratePayload = payload
        return {
          jobSourceList: [
            { type: 'expect', enabled: true },
            {
              type: 'search',
              enabled: true,
              children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
            },
            { type: 'recommend', enabled: false }
          ],
          staticCombineRecommendJobFilterConditions: [
            {
              city: null,
              salary: null,
              experience: null,
              degree: null,
              industry: null,
              scale: null
            },
            {
              city: '杭州',
              salary: 406,
              experience: 105,
              degree: null,
              industry: null,
              scale: null
            }
          ],
          combineRecommendJobFilterType: 2,
          errors: [],
          reasoning: ''
        }
      })
    })

    await page.getByTestId('generate-search-conditions').click()
    await expect(page.locator('.el-message', { hasText: '已生成搜索条件' })).toBeVisible({
      timeout: 10_000
    })

    // 埋点：配置页生成成功，只含计数/耗时/布尔，不含城市、关键词等内容
    await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_requested',
      (e) => e.params.surface === 'config' && e.params.scene === 'filter-authoring'
    )
    const searchGenerated = await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_finished',
      (e) => e.params.surface === 'config'
    )
    expect(searchGenerated.params).toEqual(
      expect.objectContaining({
        scene: 'filter-authoring',
        duration_ms: expect.any(Number),
        job_source_enabled_count: 2,
        search_keyword_count: 1,
        static_condition_count: 2,
        error_count: 0,
        has_reasoning: false
      })
    )
    expect(JSON.stringify(searchGenerated.params)).not.toContain('杭州')
    expect(JSON.stringify(searchGenerated.params)).not.toContain('前端')

    // 请求携带当前筛选条件（普通对象，而非 Vue Proxy）
    const payload = await app.evaluate(
      () => (globalThis as any).__searchGeneratePayload as Record<string, any> | null
    )
    expect(payload?.form?.expectCityList).toEqual(['杭州'])
    expect(payload?.form?.expectJobNameRegExpStr).toBe('前端')
    expect(payload?.form?.expectWorkExpList).toEqual(['3-5年'])

    // 生成结果回填表单
    const searchRow = page
      .locator('.job-source-drag-orderer .list-group-item')
      .filter({ hasText: '通过搜索找到的职位' })
      .first()
    await expect(searchRow.locator('.el-switch').first()).toHaveClass(/is-checked/)
    const keywordInput = searchRow.locator('input.el-input__inner')
    await expect(keywordInput).toHaveValue('前端')
    await expect(page.getByText('使用固定组合条件进行遍历').first()).toBeVisible()
    await expect(page.getByText('当前组合条件数：2')).toBeVisible()
    const staticRows = page.locator('.job-combo-filter .el-table__body tbody tr')
    await expect(staticRows).toHaveCount(2)
    await expect(staticRows.nth(0)).toContainText('未选择城市')
    await expect(staticRows.nth(1)).toContainText('杭州')

    // 历史抽屉：展示摘要，可收藏
    await page.getByTestId('open-search-history').click()
    let drawer = page.getByRole('dialog', { name: '历史记录 · 搜索条件' })
    await expect(drawer).toContainText('关键词：前端', { timeout: 10_000 })
    await expect(drawer).toContainText('杭州 / 薪资：20-50K / 经验：3-5年')
    await waitForGtagEvent(
      runtimeDir,
      'filter_asset_drawer_opened',
      (e) => e.params.kind === 'search' && e.params.scope === 'history'
    )
    await drawer.getByRole('button', { name: '收藏', exact: true }).click()
    await expect(page.locator('.el-message', { hasText: '已收藏' })).toBeVisible()
    await waitForGtagEvent(
      runtimeDir,
      'filter_asset_favorited',
      (e) => e.params.kind === 'search' && e.params.scene === 'filter-authoring'
    )
    await drawer.locator('.el-drawer__close-btn').click()
    await expect(drawer).toBeHidden()

    await page.getByTestId('open-search-favorite').click()
    const favoriteDrawer = page.getByRole('dialog', { name: '收藏 · 搜索条件' })
    await expect(favoriteDrawer).toContainText('关键词：前端', { timeout: 10_000 })
    await waitForGtagEvent(
      runtimeDir,
      'filter_asset_drawer_opened',
      (e) => e.params.kind === 'search' && e.params.scope === 'favorite'
    )
    // 取消收藏 → filter_asset_deleted kind=search scope=favorite
    await favoriteDrawer.getByRole('button', { name: '取消收藏' }).click()
    await page.locator('.el-message-box').getByRole('button', { name: '确定' }).click()
    await expect(page.locator('.el-message', { hasText: '已删除' }).first()).toBeVisible({
      timeout: 10_000
    })
    await waitForGtagEvent(
      runtimeDir,
      'filter_asset_deleted',
      (e) =>
        e.params.kind === 'search' &&
        e.params.scope === 'favorite' &&
        e.params.scene === 'filter-authoring'
    )
    await favoriteDrawer.locator('.el-drawer__close-btn').click()
    await expect(favoriteDrawer).toBeHidden()

    // 改动关键词后从历史回填：抽屉关闭且表单恢复
    await keywordInput.fill('被改掉')
    await keywordInput.blur()
    await page.getByTestId('open-search-history').click()
    drawer = page.getByRole('dialog', { name: '历史记录 · 搜索条件' })
    await drawer.getByRole('button', { name: '回填' }).first().click()
    await expect(page.getByRole('dialog', { name: '历史记录 · 搜索条件' })).toBeHidden()
    await waitForGtagEvent(
      runtimeDir,
      'filter_asset_used',
      (e) => e.params.kind === 'search' && e.params.scope === 'history'
    )
    await expect(searchRow.locator('.el-switch').first()).toHaveClass(/is-checked/)
    await expect(searchRow.locator('input.el-input__inner')).toHaveValue('前端')

    // 删除历史 → filter_asset_deleted kind=search scope=history（保存会重新写入历史）
    await page.getByTestId('open-search-history').click()
    drawer = page.getByRole('dialog', { name: '历史记录 · 搜索条件' })
    await expect(drawer.getByRole('button', { name: '删除历史' }).first()).toBeVisible({
      timeout: 10_000
    })
    await drawer.getByRole('button', { name: '删除历史' }).first().click()
    await page.locator('.el-message-box').getByRole('button', { name: '确定' }).click()
    await waitForGtagEvent(
      runtimeDir,
      'filter_asset_deleted',
      (e) => e.params.kind === 'search' && e.params.scope === 'history'
    )
    await drawer.locator('.el-drawer__close-btn').click()
    await expect(drawer).toBeHidden()

    // 保存写盘：职位来源、遍历方式与固定组合条件同时落盘
    await page.getByRole('button', { name: '仅保存配置' }).click()
    await expect(page.locator('.el-message', { hasText: '配置保存成功' })).toBeVisible({
      timeout: 10_000
    })
    await waitForGtagEvent(
      runtimeDir,
      'save_config_clicked',
      (e) => e.params.has_custom_search_conditions === true
    )
    const saved = readSavedBoss()
    const savedExpect = saved.jobSourceList.find((it: { type: string }) => it.type === 'expect')
    const savedSearch = saved.jobSourceList.find((it: { type: string }) => it.type === 'search')
    expect(savedExpect.enabled).toBe(true)
    expect(savedSearch.enabled).toBe(true)
    expect(savedSearch.children).toEqual([
      { type: 'search-kw', enabled: true, keyword: '前端' }
    ])
    expect(saved.combineRecommendJobFilterType).toBe(2)
    expect(saved.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: null,
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      },
      {
        city: '杭州',
        salary: 406,
        experience: 105,
        degree: null,
        industry: null,
        scale: null
      }
    ])
  })

  test('搜索条件：生成失败时提示错误且表单保持原样', async () => {
    await launchWithBoss(
      { expectCityList: ['杭州'] },
      {
        'llm.json': [
          {
            providerCompleteApiUrl: 'http://127.0.0.1:9/v1/chat/completions',
            providerApiSecret: 'test-secret',
            model: 'test-model'
          }
        ]
      }
    )
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:generate-search-conditions')
      ipcMain.handle('filter-authoring:generate-search-conditions', async () => {
        throw new Error('模型不可用')
      })
    })

    await page.getByTestId('generate-search-conditions').click()
    const failureMessage = page.locator('.el-message', { hasText: '生成搜索条件失败' })
    await expect(failureMessage).toBeVisible({ timeout: 10_000 })
    await expect(failureMessage).toContainText('模型不可用')
    const searchRow = page
      .locator('.job-source-drag-orderer .list-group-item')
      .filter({ hasText: '通过搜索找到的职位' })
      .first()
    await expect(searchRow.locator('.el-switch').first()).not.toHaveClass(/is-checked/)
    await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_requested',
      (e) => e.params.surface === 'config'
    )
    const searchGenerateFailed = await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_failed',
      (e) => e.params.surface === 'config'
    )
    expect(searchGenerateFailed.params).toEqual(
      expect.objectContaining({
        scene: 'filter-authoring',
        duration_ms: expect.any(Number),
        error_code: 'llm_error'
      })
    )
    expect(searchGenerateFailed.params).not.toHaveProperty('message')
  })

  test('搜索条件：大模型配置检查失败时提示并上报 check_failed', async () => {
    await launchWithBoss({ expectCityList: ['杭州'] })
    await app.evaluate(({ ipcMain }) => {
      try {
        ipcMain.removeHandler('check-if-llm-config-list-valid')
      } catch {
        // ignore
      }
      ipcMain.handle('check-if-llm-config-list-valid', async () => {
        throw new Error('BOOM')
      })
    })

    await page.getByTestId('generate-search-conditions').click()
    await expect(page.locator('.el-message', { hasText: '大模型配置检查未通过' })).toBeVisible({
      timeout: 10_000
    })
    await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_requested',
      (e) => e.params.surface === 'config'
    )
    await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_blocked',
      (e) => e.params.surface === 'config' && e.params.reason === 'check_failed'
    )
  })

  test('搜索条件：生成结果含规范化错误项时上报计数且不泄露文本', async () => {
    await launchWithBoss(
      { expectCityList: ['杭州'] },
      {
        'llm.json': [
          {
            providerCompleteApiUrl: 'http://127.0.0.1:9/v1/chat/completions',
            providerApiSecret: 'test-secret',
            model: 'test-model'
          }
        ]
      }
    )
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:generate-search-conditions')
      ipcMain.handle('filter-authoring:generate-search-conditions', async () => ({
        jobSourceList: [{ type: 'expect', enabled: true }],
        staticCombineRecommendJobFilterConditions: [
          { city: null, salary: null, experience: null, degree: null, industry: null, scale: null }
        ],
        combineRecommendJobFilterType: 2,
        errors: ['未知职位来源类型「foo」，已忽略', '城市「上海」不在用户设置的期望城市中，已忽略'],
        reasoning: '先解析筛选条件，再生成来源与组合条件'
      }))
    })

    await page.getByTestId('generate-search-conditions').click()
    await expect(
      page.locator('.el-message', { hasText: '已生成搜索条件，部分内容被忽略' })
    ).toBeVisible({ timeout: 10_000 })
    const generatedWithErrors = await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_finished',
      (e) => e.params.surface === 'config' && e.params.error_count === 2
    )
    expect(generatedWithErrors.params).toEqual(
      expect.objectContaining({
        scene: 'filter-authoring',
        job_source_enabled_count: 1,
        search_keyword_count: 0,
        static_condition_count: 1,
        error_count: 2,
        has_reasoning: true,
        duration_ms: expect.any(Number)
      })
    )
    const generatedPayload = JSON.stringify(generatedWithErrors.params)
    expect(generatedPayload).not.toContain('foo')
    expect(generatedPayload).not.toContain('上海')
    expect(generatedPayload).not.toContain('先解析筛选条件')
  })

  test('搜索条件：生成失败按错误码归类上报且不泄露原始错误', async () => {
    await launchWithBoss(
      { expectCityList: ['杭州'] },
      {
        'llm.json': [
          {
            providerCompleteApiUrl: 'http://127.0.0.1:9/v1/chat/completions',
            providerApiSecret: 'test-secret',
            model: 'test-model'
          }
        ]
      }
    )
    const failureEvents = () =>
      readGtagEventsForRuntime(runtimeDir).filter(
        (e) => e.name === 'filter_search_conditions_generate_failed' && e.params.surface === 'config'
      )
    const cases: Array<[string, string]> = [
      ['LLM_CONFIG_MISSING', 'llm_config_missing'],
      ['EMPTY_SEARCH_CONDITION_RESPONSE', 'empty_response'],
      ['SEARCH_CONDITION_RESPONSE_NOT_JSON', 'invalid_response'],
      ['SEARCH_CONDITIONS_PAYLOAD_NOT_OBJECT', 'invalid_response'],
      ['upstream network failed with secret-token', 'llm_error']
    ]
    for (const [message, expectedCode] of cases) {
      await app.evaluate(
        ({ ipcMain }, errorMessage) => {
          ipcMain.removeHandler('filter-authoring:generate-search-conditions')
          ipcMain.handle('filter-authoring:generate-search-conditions', async () => {
            throw new Error(errorMessage)
          })
        },
        message
      )
      const before = failureEvents().length
      await expect(page.getByTestId('generate-search-conditions')).toBeEnabled()
      await page.getByTestId('generate-search-conditions').click()
      await expect
        .poll(() => failureEvents().length, { timeout: 10_000 })
        .toBe(before + 1)
      const latest = failureEvents().at(-1)!
      expect(latest.params).toEqual(
        expect.objectContaining({
          scene: 'filter-authoring',
          surface: 'config',
          duration_ms: expect.any(Number),
          error_code: expectedCode
        })
      )
      expect(latest.params).not.toHaveProperty('message')
      expect(JSON.stringify(latest.params)).not.toContain('secret-token')
    }
  })

  test('搜索条件：保存并开始求职上报 has_custom_search_conditions=true', async () => {
    await launchWithBoss({
      combineRecommendJobFilterType: 2,
      jobSourceList: [
        { type: 'expect', enabled: true },
        {
          type: 'search',
          enabled: true,
          children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
        }
      ],
      staticCombineRecommendJobFilterConditions: [
        { city: null, salary: null, experience: null, degree: null, industry: null, scale: null }
      ]
    })
    await app.evaluate(({ ipcMain }) => {
      try {
        ipcMain.removeHandler('run-geek-auto-start-chat-with-boss')
      } catch {
        // ignore
      }
      ipcMain.handle('run-geek-auto-start-chat-with-boss', async () => ({
        runRecordId: 0,
        isAlreadyRunning: true
      }))
    })
    await page.getByRole('button', { name: /保存配置，并开始求职/ }).click()
    const launchClicked = await waitForGtagEvent(
      runtimeDir,
      'save_config_and_launch_clicked',
      (e) => e.params.has_custom_search_conditions === true
    )
    expect(launchClicked.params).not.toHaveProperty('expect_job_name_reg_exp_str')
    expect(JSON.stringify(launchClicked.params)).not.toContain('前端')
  })
})

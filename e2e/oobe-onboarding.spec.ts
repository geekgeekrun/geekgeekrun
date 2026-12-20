import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import {
  createIsolatedRuntimeDir,
  findWindow,
  launchApp,
  closeApp,
  waitForDaemonReady
} from './fixtures/electron-app'
import {
  PROVIDED_BOSS_COOKIES,
  resolveTestChromiumPath,
  seedLastUsedBrowserRecord
} from './fixtures/browser-runtime'
import { waitForGtagEvent, readGtagEventsForRuntime } from './fixtures/analytics-events'

/**
 * OOBE 配置向导 E2E（独立窗口版）。
 *
 * 覆盖：首启自动弹出独立的配置向导窗口、协议 iframe 校验与标志写入、
 * 浏览器/登录复用、大模型步骤跳过、筛选条件与不合适处理保存、
 * 完成时整体覆盖旧配置、已同意协议时跳过协议步骤、重新检测浏览器不丢结果、
 * 左侧导航重新打开向导。
 *
 * 浏览器与 Cookie 都用种子数据：浏览器记录指向 Playwright 自带 Chromium（不需真实检测/登录），
 * Cookie 满足 checkCookieListFormat（登录步骤直接显示已登录）。要验证协议勾选，必须删除
 * 首启协议标志；要验证首启向导，只需删除 fixture 默认写入的 OOBE 完成标志——老用户
 * 升级后也会被引导一次，没有「有 Cookie 即静默跳过」的迁移。
 */
const chromePath = resolveTestChromiumPath()

/** 多模型场景的种子配置（窗口/选择页/跳过用例共用）。 */
const MULTI_LLM_CONFIG = [
  {
    providerCompleteApiUrl: 'https://api.deepseek.com/v1',
    providerApiSecret: 'sk-a',
    model: 'deepseek-chat',
    friendlyName: 'A',
    reasoningEffort: '',
    explanationMaxTokens: 4096,
    enabled: true,
    serveWeight: 100,
    _extra: {}
  },
  {
    providerCompleteApiUrl: 'https://api.openai.com/v1',
    providerApiSecret: 'sk-b',
    model: 'gpt-4o-mini',
    friendlyName: 'B',
    reasoningEffort: '',
    explanationMaxTokens: 4096,
    enabled: true,
    serveWeight: 100,
    _extra: {}
  }
]

type OobeSetupOptions = {
  /** 是否预置“已同意协议”标志。true 时向导应跳过协议步骤。 */
  agreementAccepted?: boolean
  /** 预置旧 boss.json，用于验证完成时整体覆盖。 */
  bossConfig?: Record<string, unknown>
  /** 预置 llm.json，用于验证多模型时的选择/重置/配置窗口路径。 */
  llmConfigList?: Record<string, unknown>[]
  /** 是否预置 BOSS Cookie；false 时验证未登录仍可跳过登录步骤。 */
  withBossCookies?: boolean
}

let runtimeDir: string
let app: ElectronApplication
let mainWindow: Page
let oobe: Page

async function launchOobeWindow(options: OobeSetupOptions = {}): Promise<void> {
  runtimeDir = createIsolatedRuntimeDir()
  const storageDir = path.join(runtimeDir, 'storage')
  // 首启向导：删掉完成标志，按需保留/删除协议标志。老用户升级后同样会展示，
  // 不需要强制开关。
  fs.rmSync(path.join(storageDir, 'ui-oobe-complete-flag'), { force: true })
  if (options.agreementAccepted) {
    fs.writeFileSync(path.join(storageDir, 'ui-first-launch-notice-flag'), 'e2e')
  } else {
    fs.rmSync(path.join(storageDir, 'ui-first-launch-notice-flag'), { force: true })
  }
  if (options.withBossCookies === false) {
    fs.rmSync(path.join(storageDir, 'boss-cookies.json'), { force: true })
  } else {
    fs.writeFileSync(
      path.join(storageDir, 'boss-cookies.json'),
      JSON.stringify(PROVIDED_BOSS_COOKIES)
    )
  }
  seedLastUsedBrowserRecord(runtimeDir, chromePath!, 'Test Chromium')
  if (options.bossConfig) {
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'boss.json'),
      JSON.stringify(options.bossConfig)
    )
  }
  if (options.llmConfigList) {
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'llm.json'),
      JSON.stringify(options.llmConfigList)
    )
  }

  app = await launchApp(runtimeDir)
  mainWindow = await app.firstWindow()
  await mainWindow.waitForLoadState('domcontentloaded')
  oobe = await findWindow(app, async (window) => window.url().includes('#/oobe'), {
    message: '等待首启配置向导窗口出现'
  })
  await expect(oobe.getByRole('heading', { name: '欢迎使用牛人快跑' })).toBeVisible({
    timeout: 20_000
  })
  // 向导必须是独立窗口：主窗口仍停在启动页，没有跳到 /oobe。
  expect(mainWindow.url()).not.toContain('#/oobe')
  expect(app.windows().filter((window) => window.url().includes('#/oobe'))).toHaveLength(1)

  const windowState = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((it) =>
      it.webContents.getURL().includes('#/oobe')
    )
    return {
      title: win?.getTitle() ?? '',
      modal: win?.isModal() ?? null,
      hasParent: Boolean(win?.getParentWindow()),
      parentEnabled: win?.getParentWindow()?.isEnabled() ?? null,
      parentFocusable: win?.getParentWindow()?.isFocusable() ?? null
    }
  })
  expect(windowState.title).toContain('配置向导')
  expect(windowState.hasParent).toBe(true)
  if (process.platform === 'darwin') {
    // macOS 的 modal 子窗口是没有标题栏的 sheet；向导必须是非 modal 子窗口。
    expect(windowState.modal).toBe(false)
    // 不能用 parent.setEnabled(false)：Electron 会附一张 alpha=0.5 的假 sheet，窗口会变半透明。
    expect(windowState.parentEnabled).toBe(true)
    expect(windowState.parentFocusable).toBe(false)
    // 父窗口用透明遮罩挡住交互，点击应回到向导而不是穿透到后方窗口。
    await expect(mainWindow.getByTestId('modal-parent-blocker')).toBeVisible({
      timeout: 15_000
    })
  } else {
    // Windows/Linux 用 Electron 原生 modal：父窗口由窗口系统管理（Windows 上会被
    // 置为 disabled），但应用不应手动 setFocusable(false)，也不该渲染 macOS 的遮罩。
    expect(windowState.modal).toBe(true)
    expect(windowState.parentFocusable).toBe(true)
    await expect(mainWindow.getByTestId('modal-parent-blocker')).toHaveCount(0)
  }
  fs.mkdirSync(path.join('test-results', 'oobe'), { recursive: true })
  await oobe.screenshot({
    path: path.join('test-results', 'oobe', '01-welcome.png')
  })
}

/**
 * 通过主进程关闭向导窗口；用户直接关窗（不点完成）时 completed=false。
 * 仅用于非欢迎页；欢迎页会弹出关闭确认，改用 closeOobeWindowWithConfirm。
 */
async function closeOobeWindow(target: Page): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.webContents.getURL().includes('#/oobe')) win.close()
    }
  })
  await expect.poll(() => target.isClosed(), { timeout: 10_000 }).toBe(true)
}

/** 欢迎页关闭确认框：校验文案与 primary 确认按钮后点击确认。 */
async function confirmOobeClose(page: Page): Promise<void> {
  const dialog = page.locator('.el-message-box')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('你确认要关闭此向导吗？')
  await expect(dialog).toContainText(
    '关闭此向导将会到主界面，之后你可以通过主界面左侧导航“配置向导”重新打开本向导。'
  )
  const confirm = dialog.getByRole('button', { name: '确认', exact: true })
  await expect(confirm).toHaveClass(/el-button--primary/)
  await confirm.click()
}

/** 欢迎页走系统关闭按钮：先触发确认框，再点确认并等待窗口关闭。 */
async function closeOobeWindowWithConfirm(target: Page): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.webContents.getURL().includes('#/oobe')) win.close()
    }
  })
  await confirmOobeClose(target)
  await expect.poll(() => target.isClosed(), { timeout: 10_000 }).toBe(true)
}

/**
 * 等待协议 iframe 真正 load 完成。
 *
 * 只在 DOM 里看到复选框并不等于 iframe 的 `load` 已经触发：向导的
 * `iframeReady` 由 iframe 的 `load` 事件置位，未置位时点「下一步」会走
 * 「协议正在加载」分支，而不是向 iframe 发 check-agreement。Linux 上
 * 子资源加载较慢，这个窗口比 macOS 明显，必须在点下一步前等 load。
 */
async function waitForAgreementFrameReady(page: Page): Promise<void> {
  await expect
    .poll(
      () => page.frames().some((frame) => frame.url().includes('landing-page/page.html')),
      { timeout: 15_000 }
    )
    .toBe(true)
  const frame = page.frames().find((it) => it.url().includes('landing-page/page.html'))
  await frame?.waitForLoadState('load')
  await expect
    .poll(() => page.frameLocator('iframe').locator('label.el-checkbox').count(), {
      timeout: 15_000
    })
    .toBeGreaterThan(0)
}

async function acceptAllAgreementTerms(page: Page): Promise<void> {
  await waitForAgreementFrameReady(page)
  const frameBoxes = page.frameLocator('iframe').locator('label.el-checkbox')
  const count = await frameBoxes.count()
  for (let i = 0; i < count; i += 1) {
    await frameBoxes.nth(i).click()
  }
}

/** 已同意协议的前提下，从欢迎页走到「配置大模型」步骤。 */
async function goToLlmConfigStep(): Promise<void> {
  const next = oobe.getByTestId('oobe-next')
  await next.click()
  await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
  await next.click()
  await expect(oobe.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()
  await next.click()
  await expect(oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })).toBeVisible()
  await oobe.getByRole('button', { name: /是的，我要配置大模型/ }).click()
  await next.click()
}

test.describe('OOBE 配置向导（非 BOSS 站内）', () => {
  test.skip(!chromePath, '需要 Playwright Chromium 来种子化浏览器记录')

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // 后台进程可能短暂占用
    }
  })

  test('首次启动走完独立向导，并整体覆盖旧筛选/搜索配置', async () => {
    await launchOobeWindow({
      bossConfig: {
        configVersion: 1,
        expectCompanies: ['旧公司'],
        expectCityList: ['北京'],
        expectJobNameRegExpStr: '旧名称',
        expectJobDescRegExpStr: '旧描述',
        jobFilterMatchType: 'regex',
        jobFilterLlmPrompt: '旧 Prompt',
        jobNotActiveStrategy: 3,
        markAsNotActiveSelectedTimeRange: 3,
        expectSalaryHigh: 99,
        jobSourceList: [{ type: 'search', enabled: true }]
      }
    })
    // 欢迎页不出现“中途退出 / 下次启动继续”文案
    await expect(oobe.getByText('中途退出', { exact: false })).toHaveCount(0)
    // 新用户在欢迎页也能跳过；未同意协议时关闭向导后会补一次协议窗口
    await expect(oobe.getByTestId('oobe-skip-onboarding')).toBeVisible()

    if (process.platform === 'darwin') {
      // macOS：点击父窗口内容区由遮罩接住，焦点回到向导，而不是穿透到后方窗口
      await mainWindow.getByTestId('modal-parent-blocker').click()
      await expect
        .poll(() =>
          app.evaluate(({ BrowserWindow }) => {
            const focused = BrowserWindow.getFocusedWindow()
            return focused?.webContents.getURL().includes('#/oobe') ?? false
          })
        )
        .toBe(true)
    } else {
      // Windows/Linux：原生 modal 由窗口系统拦截父窗口交互，不渲染遮罩；
      // 焦点应保持在向导窗口。
      await expect(mainWindow.getByTestId('modal-parent-blocker')).toHaveCount(0)
      await expect
        .poll(() =>
          app.evaluate(({ BrowserWindow }) => {
            const focused = BrowserWindow.getFocusedWindow()
            return focused?.webContents.getURL().includes('#/oobe') ?? false
          })
        )
        .toBe(true)
    }

    const next = oobe.getByTestId('oobe-next')

    await next.click()
    // ---- 协议：先不勾选点同意，应停留在协议页 ----
    await expect(oobe.getByRole('heading', { name: '用户协议' })).toBeVisible()
    // 等 iframe 的 load 完成，否则点下一步会走“协议正在加载”分支。
    await waitForAgreementFrameReady(oobe)
    await next.click()
    await expect(oobe.getByRole('heading', { name: '用户协议' })).toBeVisible()
    await expect(
      oobe.frameLocator('iframe').locator('.el-message', { hasText: /没有读完|打勾/ })
    ).toBeVisible({ timeout: 10_000 })

    // 勾选全部条款后同意
    await acceptAllAgreementTerms(oobe)
    await next.click()
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await expect
      .poll(() => fs.existsSync(path.join(runtimeDir, 'storage', 'ui-first-launch-notice-flag')), {
        timeout: 10_000
      })
      .toBe(true)
    await expect(oobe.getByText('Test Chromium')).toBeVisible()
    await expect(oobe.locator('.oobe-browser-logo')).toHaveCount(0)
    await expect(oobe.locator('.el-message')).toHaveCount(0, {
      timeout: 8_000
    })
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '02-browser.png')
    })

    // ---- 浏览器：使用种子记录 ----
    await next.click()
    await expect(oobe.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()
    await expect(oobe.getByText('已登录 BOSS 直聘')).toBeVisible()
    // 「重新登录」应靠卡片右侧，而不是夹在文案与图标之间
    const loginCard = await oobe.locator('.oobe-login__success').boundingBox()
    const reloginButton = await oobe.getByRole('button', { name: '重新登录' }).boundingBox()
    expect(loginCard).not.toBeNull()
    expect(reloginButton).not.toBeNull()
    expect(reloginButton!.x).toBeGreaterThan(loginCard!.x + loginCard!.width * 0.7)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '02b-login.png')
    })

    // ---- 登录：种子 Cookie 已通过 ----
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    await oobe.getByRole('button', { name: /暂不使用大模型/ }).click()
    await next.click()

    // ---- 求职期望：城市与经验 ----
    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()
    // 旧配置里的城市不应回填；向导从空白开始
    await expect(oobe.locator('.oobe-tag-list').getByText('北京')).toHaveCount(0)
    await oobe.getByRole('button', { name: '选择城市' }).click()
    const cityDialog = oobe.getByRole('dialog', { name: '请选择城市' })
    await cityDialog.getByText('杭州', { exact: true }).first().click()
    await cityDialog.getByRole('button', { name: '确定' }).click()
    await expect(oobe.locator('.oobe-tag-list').getByText('杭州')).toBeVisible()
    await oobe.locator('.oobe-exp-item').filter({ hasText: '1-3 年经验' }).click()
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '03-filters-city-exp.png')
    })
    await next.click()

    // ---- 薪资：从空白开始，先勾选全职并填一个下限 ----
    await expect(oobe.getByRole('heading', { name: '你想获得怎样的薪资？' })).toBeVisible()
    const fullTimeSalaryRow = oobe.locator('.oobe-salary__row').first()
    const salaryUnit = fullTimeSalaryRow.getByTestId('oobe-salary-unit')
    // 未勾选时输入框禁用，「千元」保持普通样式
    await expect(salaryUnit).not.toHaveClass(/oobe-salary__unit--strong/)
    await fullTimeSalaryRow.locator('.el-checkbox').click()
    await expect(fullTimeSalaryRow).toHaveClass(/is-selected/)
    await expect(salaryUnit).toHaveClass(/oobe-salary__unit--strong/)
    const salaryInput = fullTimeSalaryRow.locator('.oobe-salary__input input')
    await salaryInput.fill('20')
    await salaryInput.blur()
    // 月薪 K 下方提示换算成元，带千分位；切到年包时不显示
    await expect(oobe.getByTestId('oobe-salary-monthly-yuan')).toHaveText('即 20,000 元')
    // 「千元」单位加粗、黑色，换算备注与输入框右边缘对齐
    await expect(salaryUnit).toHaveText('千元')
    await expect(salaryUnit).toHaveCSS('font-weight', '700')
    await expect(salaryUnit).toHaveCSS('color', 'rgb(23, 63, 58)')
    const salaryInputBox = await fullTimeSalaryRow.locator('.oobe-salary__input').boundingBox()
    const salaryNoteBox = await oobe.getByTestId('oobe-salary-monthly-yuan').boundingBox()
    const salaryWayBox = await fullTimeSalaryRow.locator('.oobe-salary__way').boundingBox()
    expect(salaryInputBox).not.toBeNull()
    expect(salaryNoteBox).not.toBeNull()
    expect(salaryWayBox).not.toBeNull()
    const noteRight = salaryNoteBox!.x + salaryNoteBox!.width
    const inputRight = salaryInputBox!.x + salaryInputBox!.width
    expect(Math.abs(noteRight - inputRight)).toBeLessThanOrEqual(1)
    // 输入框与前面的月薪/年包单选按钮垂直居中对齐
    const inputCenterY = salaryInputBox!.y + salaryInputBox!.height / 2
    const wayCenterY = salaryWayBox!.y + salaryWayBox!.height / 2
    expect(Math.abs(inputCenterY - wayCenterY)).toBeLessThanOrEqual(1)

    await fullTimeSalaryRow.getByText('年包 W', { exact: true }).click()
    await expect(oobe.getByTestId('oobe-salary-monthly-yuan')).toHaveCount(0)
    await expect(salaryUnit).toHaveText('万元')
    await expect(salaryUnit).not.toHaveClass(/oobe-salary__unit--strong/)
    await fullTimeSalaryRow.getByText('月薪 K', { exact: true }).click()
    await expect(oobe.getByTestId('oobe-salary-monthly-yuan')).toHaveText('即 20,000 元')
    await expect(salaryUnit).toHaveClass(/oobe-salary__unit--strong/)
    // 年包上限同样为 10000，超过时由控件钳制
    await fullTimeSalaryRow.getByText('年包 W', { exact: true }).click()
    await salaryInput.fill('10001')
    await salaryInput.blur()
    await expect(salaryInput).toHaveValue('10000')
    // 年包 200 万切回月薪得到 166.67，输入框显示 167，备注必须按 167 换算
    await salaryInput.fill('200')
    await salaryInput.blur()
    await fullTimeSalaryRow.getByText('月薪 K', { exact: true }).click()
    await expect(salaryInput).toHaveValue('167')
    await expect(oobe.getByTestId('oobe-salary-monthly-yuan')).toHaveText('即 167,000 元')
    // 月薪 K 的上限放宽到 10000，超过时由控件钳制
    await salaryInput.fill('10001')
    await salaryInput.blur()
    await expect(salaryInput).toHaveValue('10000')
    await expect(oobe.getByTestId('oobe-salary-monthly-yuan')).toHaveText('即 10,000,000 元')
    await salaryInput.fill('20')
    await salaryInput.blur()
    await expect(oobe.getByTestId('oobe-salary-monthly-yuan')).toHaveText('即 20,000 元')
    // 计薪方式列表下方不展示汇总文案
    await expect(oobe.locator('.oobe-salary__summary')).toHaveCount(0)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '04-filters-salary.png')
    })
    await next.click()

    // ---- 职位类型：不选，表示不限 ----
    await expect(
      oobe.getByRole('heading', { name: '请选择一些契合你求职期望的职位类型' })
    ).toBeVisible()
    await next.click()

    // ---- 不合适处理 ----
    await expect(
      oobe.getByRole('heading', { name: '以上条件不适合，你想如何处理？' })
    ).toBeVisible()
    await expect(oobe.getByText('不合适职位处理方式')).toBeVisible()
    // 向导不展示「标记不合适针对的职位范围」，范围使用默认值
    await expect(oobe.getByText('标记不合适针对的职位范围：')).toHaveCount(0)
    await expect(oobe.locator('.not-suit-strategy-item .el-select')).toHaveCount(4)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '04b-not-suit.png')
    })
    await next.click()

    // ---- 匹配方式：独立步骤，默认字符串/正则 ----
    await expect(oobe.getByRole('heading', { name: '你倾向于如何筛选职位？' })).toBeVisible()
    await expect(oobe.locator('.oobe-rail__count')).toHaveText('第 9 步 / 共 12 步')
    await expect(oobe.locator('.oobe-step-item.is-current .oobe-step-item__name')).toHaveText(
      '匹配方式'
    )
    await expect(oobe.locator('.oobe-match-mode')).toBeVisible()
    // 等上一步的淡出过渡结束，避免截图里同时出现不合适处理的内容
    await oobe.waitForTimeout(350)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '04c-match-mode.png')
    })
    await next.click()

    // ---- 确认 ----
    await expect(
      oobe.getByRole('heading', {
        name: '好的，如下是你设置的筛选，检查一下看是否有问题'
      })
    ).toBeVisible()
    await expect(oobe.getByText('杭州')).toBeVisible()
    await expect(oobe.getByText('1-3年')).toBeVisible()
    await expect(oobe.getByText('全职工作', { exact: false })).toBeVisible()
    // 匹配方式占满整行；筛选值与不合适处理合并为同一张表
    await expect(oobe.locator('.oobe-review__grid > .oobe-card').first()).toHaveClass(
      /oobe-review__wide/
    )
    const reviewTable = oobe.locator('.oobe-review__table')
    await expect(reviewTable).toBeVisible()
    await expect(reviewTable.getByText('筛选值', { exact: true })).toBeVisible()
    await expect(reviewTable.locator('.oobe-review__table-row')).toHaveCount(4)
    await expect(reviewTable).toContainText('不合适处理')
    // 正则模式展示筛选条件、不合适处理与 AI 复核入口；未配置模型时按钮禁用
    await expect(oobe.locator('.oobe-review__ai')).toBeVisible()
    await expect(oobe.getByTestId('oobe-ai-review')).toBeDisabled()
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '05-review.png')
    })
    await next.click()

    // ---- 搜索条件：询问视图没有「下一步」，点击第二个选项直接完成 ----
    await expect(
      oobe.getByRole('heading', {
        name: 'BOSS直聘是否总在给你推荐与你的求职期望无关的职位？'
      })
    ).toBeVisible()
    // 底部保留禁用的「下一步」占位，实际动作由上方选项直接执行
    const searchPlaceholder = oobe.getByTestId('oobe-next')
    await expect(searchPlaceholder).toBeVisible()
    await expect(searchPlaceholder).toBeDisabled()
    await expect(searchPlaceholder).toHaveText('请从上方选项进行选择')
    // 等询问内容完成进入动画（0.18s）再截图，避免截到空白/半透明过渡帧
    await expect(oobe.getByTestId('oobe-search-setup')).toBeVisible()
    await oobe.waitForTimeout(350)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '05b-search-question.png')
    })
    await oobe.getByTestId('oobe-search-skip').click()

    // ---- 完成：保存配置 + 完成标志 ----
    await expect(oobe.getByRole('heading', { name: '你已完成配置向导，祝你成功！' })).toBeVisible()
    await oobe.waitForTimeout(350)
    const doneCards = oobe.locator('.oobe-done__card')
    await expect(doneCards).toHaveCount(2)
    const [leftDoneCard, rightDoneCard] = await Promise.all([
      doneCards.nth(0).boundingBox(),
      doneCards.nth(1).boundingBox()
    ])
    expect(leftDoneCard).not.toBeNull()
    expect(rightDoneCard).not.toBeNull()
    expect(Math.abs(leftDoneCard!.y - rightDoneCard!.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(leftDoneCard!.height - rightDoneCard!.height)).toBeLessThanOrEqual(1)
    expect(Math.abs(leftDoneCard!.width - rightDoneCard!.width)).toBeLessThanOrEqual(1)
    await expect(oobe.locator('.oobe-done__title')).toBeVisible()
    await oobe.waitForTimeout(350)
    await expect
      .poll(() => fs.existsSync(path.join(runtimeDir, 'storage', 'ui-oobe-complete-flag')), {
        timeout: 15_000
      })
      .toBe(true)

    const savedBoss = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'boss.json'), 'utf-8')
    )
    expect(savedBoss.expectCityList).toEqual(['杭州'])
    expect(savedBoss.expectWorkExpList).toContain('1-3年')
    expect(savedBoss.expectSalaryTypeList).toEqual([1])
    expect(savedBoss.expectSalaryLow).toBe(20)
    // 向导只采集下限，上限必须被显式清空
    expect(savedBoss.expectSalaryHigh).toBeNull()
    expect(savedBoss.expectSalaryMonthYuanHigh).toBeNull()
    expect(savedBoss.jobFilterMatchType).toBe('regex')
    // 旧配置里向导没出现的字段全部覆盖为模板默认值
    expect(savedBoss.expectCompanies).toEqual([])
    expect(savedBoss.expectJobNameRegExpStr).toBe('')
    expect(savedBoss.expectJobDescRegExpStr).toBe('')
    expect(savedBoss.jobFilterLlmPrompt).toBe('')
    expect(savedBoss.jobNotActiveStrategy).toBe(1)
    expect(savedBoss.jobNotMatchStrategy).toBe(1)
    expect(savedBoss.expectCityNotMatchStrategy).toBe(3)
    expect(savedBoss.expectSalaryNotMatchStrategy).toBe(3)
    expect(savedBoss.expectWorkExpNotMatchStrategy).toBe(3)
    expect(savedBoss.blockCompanyNameRegMatchStrategy).toBe(3)
    // 向导隐藏范围选择，三个范围字段都写入默认值 2（仅期望公司匹配的职位）
    expect(savedBoss.strategyScopeOptionWhenMarkJobCityNotMatch).toBe(2)
    expect(savedBoss.strategyScopeOptionWhenMarkSalaryNotMatch).toBe(2)
    expect(savedBoss.strategyScopeOptionWhenMarkJobWorkExpNotMatch).toBe(2)
    expect(savedBoss.markAsNotActiveSelectedTimeRange).toBe(7)
    expect(savedBoss.jobSourceList).toEqual([{ type: 'expect', enabled: true }])
    expect(savedBoss.configVersion).toBe(1)
    // 新用户默认使用固定组合条件遍历，静态条件列表为空
    expect(savedBoss.combineRecommendJobFilterType).toBe(2)
    expect(savedBoss.staticCombineRecommendJobFilterConditions).toEqual([])

    // 覆盖旧配置前，应把旧筛选条件与旧 Prompt 快照进筛选历史
    const daemon = await waitForDaemonReady(runtimeDir)
    const auth = { Authorization: `Bearer ${daemon.token}` }
    const regexHistoryRes = await fetch(`${daemon.endpoint}/api/filter/history?kind=regex`, {
      headers: auth
    })
    if (!regexHistoryRes.ok) {
      console.log(
        `[OOBE-E2E] filter/history regex 失败: status=${regexHistoryRes.status} endpoint=${daemon.endpoint} body=${await regexHistoryRes.text().catch(() => '')}`
      )
    }
    expect(regexHistoryRes.ok).toBe(true)
    const regexHistory = (await regexHistoryRes.json()) as {
      content: Record<string, unknown>
    }[]
    const oldRegexEntry = regexHistory.find(
      (it) =>
        Array.isArray(it.content.expectCityList) && it.content.expectCityList.includes('北京')
    )
    expect(oldRegexEntry).toBeTruthy()
    expect(oldRegexEntry?.content.expectCompanies).toEqual(['旧公司'])
    expect(oldRegexEntry?.content.expectJobNameRegExpStr).toBe('旧名称')
    expect(oldRegexEntry?.content.expectSalaryHigh).toBe(99)
    expect(oldRegexEntry?.content.markAsNotActiveSelectedTimeRange).toBe(3)

    const promptHistoryRes = await fetch(`${daemon.endpoint}/api/filter/history?kind=prompt`, {
      headers: auth
    })
    expect(promptHistoryRes.ok).toBe(true)
    const promptHistory = (await promptHistoryRes.json()) as { content: string }[]
    expect(promptHistory.some((it) => it.content === '旧 Prompt')).toBe(true)

    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '06-done.png')
    })

    // ---- 完成按钮关闭独立向导窗口，主窗口进入主面板 ----
    await next.click()
    await expect.poll(() => oobe.isClosed(), { timeout: 20_000 }).toBe(true)
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })
    await expect(mainWindow.getByTestId('modal-parent-blocker')).toHaveCount(0)

    // ---- 左侧导航可重新打开向导（新的独立窗口） ----
    await expect(mainWindow.getByTestId('open-oobe-wizard')).toBeVisible({ timeout: 20_000 })
    const reopenedPromise = app.waitForEvent('window')
    await mainWindow.getByTestId('open-oobe-wizard').click()
    const reopened = await reopenedPromise
    await reopened.waitForLoadState('domcontentloaded')
    await expect(reopened.getByRole('heading', { name: '欢迎使用牛人快跑' })).toBeVisible({
      timeout: 20_000
    })
    if (process.platform === 'darwin') {
      await expect(mainWindow.getByTestId('modal-parent-blocker')).toBeVisible({
        timeout: 15_000
      })
    } else {
      // Windows/Linux 原生 modal：重新打开向导也不应出现遮罩。
      await expect(mainWindow.getByTestId('modal-parent-blocker')).toHaveCount(0)
    }
    await closeOobeWindowWithConfirm(reopened)
    await expect(mainWindow.getByTestId('modal-parent-blocker')).toHaveCount(0)

    // 埋点：向导打开、屏幕浏览、保存与完成均写入 JSONL
    await waitForGtagEvent(runtimeDir, 'oobe_wizard_opened', (e) => e.params.source === 'startup')
    await waitForGtagEvent(runtimeDir, 'oobe_wizard_completed', (e) => e.params.match_type === 'regex')
    await waitForGtagEvent(runtimeDir, 'oobe_config_saved')
    const oobeEvents = readGtagEventsForRuntime(runtimeDir).filter((e) => e.name === 'oobe_screen_viewed')
    expect(oobeEvents.length).toBeGreaterThanOrEqual(3)
    expect(oobeEvents.every((e) => typeof e.params.screen_key === 'string')).toBe(true)
    await waitForGtagEvent(runtimeDir, 'oobe_wizard_opened', (e) => e.params.source === 'restart')
  })

  test('AI 复核携带隐含活跃度与全部不合适策略', async () => {
    // 预置一份可用模型：正则模式的确认页会启用 AI 复核入口。
    await launchOobeWindow({
      agreementAccepted: true,
      llmConfigList: [MULTI_LLM_CONFIG[0]]
    })

    const next = oobe.getByTestId('oobe-next')
    await next.click()
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()
    await next.click()

    // 已有一份配置，llmIntent 初始为 yes；走一遍配置表单但保留正则匹配。
    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '配置大模型' })).toBeVisible()
    await next.click()

    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你想获得怎样的薪资？' })).toBeVisible()
    await oobe.locator('.oobe-salary__row').first().locator('.el-checkbox').click()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '请选择一些契合你求职期望的职位类型' })
    ).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '以上条件不适合，你想如何处理？' })
    ).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你倾向于如何筛选职位？' })).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '好的，如下是你设置的筛选，检查一下看是否有问题' })
    ).toBeVisible()

    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:explain-filters')
      ipcMain.handle('filter-authoring:explain-filters', async (event, payload) => {
        ;(globalThis as any).__oobeExplainPayload = payload
        event.sender.send('filter-authoring:explain-filters-chunk', {
          requestId: payload?.requestId ?? '',
          type: 'content',
          delta: '这是一段 AI 复核结果。'
        })
        return { explanation: '这是一段 AI 复核结果。', reasoning: '' }
      })
    })

    const reviewButton = oobe.getByTestId('oobe-ai-review')
    await expect(reviewButton).toBeEnabled()
    await reviewButton.click()
    const dialog = oobe.getByRole('dialog', { name: '筛选条件解读' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(/解读范围：.*处理策略/)).toBeVisible()

    await expect
      .poll(() => app.evaluate(() => (globalThis as any).__oobeExplainPayload?.config ?? null))
      .not.toBeNull()
    const config = await app.evaluate(
      () => (globalThis as any).__oobeExplainPayload.config as Record<string, unknown>
    )
    // 向导隐藏范围选择，复核需要知道范围不是界面可选项
    expect(
      await app.evaluate(() => (globalThis as any).__oobeExplainPayload?.scopeSelectionHidden)
    ).toBe(true)
    // 向导没有活跃度步骤，但保存时会落 7；复核必须按同一语义解释。
    expect(config.markAsNotActiveSelectedTimeRange).toBe(7)
    expect(config.jobNotActiveStrategy).toBe(1)
    expect(config.jobNotMatchStrategy).toBe(1)
    expect(config.expectSalaryNotMatchStrategy).toBe(3)
    expect(config.strategyScopeOptionWhenMarkSalaryNotMatch).toBe(2)
    expect(config.expectCityNotMatchStrategy).toBe(3)
    expect(config.blockCompanyNameRegMatchStrategy).toBe(3)
  })

  test('确认页生成 Prompt 时禁用下一步与输入框，返回上一步会取消请求', async () => {
    await launchOobeWindow({
      agreementAccepted: true,
      llmConfigList: [MULTI_LLM_CONFIG[0]]
    })

    // 让润色请求挂起，验证 loading 与取消链路。
    await app.evaluate(({ ipcMain }) => {
      ;(globalThis as any).__promptBuildRequestId = ''
      ;(globalThis as any).__cancelledPromptRequestId = ''
      let rejectPending: ((reason: Error) => void) | null = null
      ipcMain.removeHandler('filter-authoring:build-prompt')
      ipcMain.handle('filter-authoring:build-prompt', async (_event, payload) => {
        if (payload?.mode !== 'llm') return { prompt: '本地草稿', warning: null }
        ;(globalThis as any).__promptBuildRequestId = payload?.requestId ?? ''
        return await new Promise((_resolve, reject) => {
          rejectPending = reject
        })
      })
      ipcMain.removeHandler('filter-authoring:cancel-build-prompt')
      ipcMain.handle('filter-authoring:cancel-build-prompt', async (_event, requestId) => {
        ;(globalThis as any).__cancelledPromptRequestId = requestId
        rejectPending?.(new Error('ABORTED'))
        return true
      })
    })

    const next = oobe.getByTestId('oobe-next')
    await next.click()
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '配置大模型' })).toBeVisible()
    await next.click()

    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你想获得怎样的薪资？' })).toBeVisible()
    await oobe.locator('.oobe-salary__row').first().locator('.el-checkbox').click()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '请选择一些契合你求职期望的职位类型' })
    ).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '以上条件不适合，你想如何处理？' })
    ).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你倾向于如何筛选职位？' })).toBeVisible()
    await oobe.getByRole('button', { name: /使用大模型匹配/ }).click()
    await next.click()

    await expect(
      oobe.getByRole('heading', { name: '好的，如下是你设置的筛选，检查一下看是否有问题' })
    ).toBeVisible()
    const promptTextarea = oobe.locator('.oobe-review__prompt textarea')
    await expect(promptTextarea).toBeDisabled()
    await expect(next).toBeDisabled()
    await expect(next).toHaveClass(/is-loading/)
    await expect(oobe.getByText('正在让大模型润色 Prompt…')).toBeVisible()
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '09-review-ai-loading.png')
    })

    await oobe.getByRole('button', { name: '上一步' }).click()
    await expect(oobe.getByRole('heading', { name: '你倾向于如何筛选职位？' })).toBeVisible()
    await expect
      .poll(() => app.evaluate(() => (globalThis as any).__cancelledPromptRequestId))
      .toBeTruthy()
    const requestedId = await app.evaluate(
      () => (globalThis as any).__promptBuildRequestId as string
    )
    const cancelledId = await app.evaluate(
      () => (globalThis as any).__cancelledPromptRequestId as string
    )
    expect(requestedId).not.toBe('')
    expect(cancelledId).toBe(requestedId)
    await expect(next).toBeEnabled()
    await expect(next).not.toHaveClass(/is-loading/)
  })

  test('重新打开向导选择 AI 后，主窗口匹配方式同步', async () => {
    runtimeDir = createIsolatedRuntimeDir()
    const storageDir = path.join(runtimeDir, 'storage')
    fs.writeFileSync(path.join(storageDir, 'ui-oobe-complete-flag'), 'e2e')
    fs.writeFileSync(path.join(storageDir, 'ui-first-launch-notice-flag'), 'e2e')
    fs.writeFileSync(
      path.join(storageDir, 'boss-cookies.json'),
      JSON.stringify(PROVIDED_BOSS_COOKIES)
    )
    seedLastUsedBrowserRecord(runtimeDir, chromePath!, 'Test Chromium')
    const defaultBoss = JSON.parse(
      fs.readFileSync(
        path.resolve(
          'packages/geek-auto-start-chat-with-boss/default-config-file/boss.json'
        ),
        'utf-8'
      )
    )
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'boss.json'),
      JSON.stringify({ ...defaultBoss, jobFilterMatchType: 'regex' })
    )
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'llm.json'),
      JSON.stringify([MULTI_LLM_CONFIG[0]])
    )

    app = await launchApp(runtimeDir)
    mainWindow = await app.firstWindow()
    await mainWindow.waitForLoadState('domcontentloaded')
    // 等主面板配置页挂载，并确认初始是正则匹配
    await expect
      .poll(
        async () => {
          await mainWindow.evaluate(() => {
            if (!window.location.hash.includes('GeekAutoStartChatWithBoss')) {
              window.location.hash = '#/main-layout/GeekAutoStartChatWithBoss'
            }
          })
          return mainWindow.getByTestId('job-filter-mode-radio-regex').count()
        },
        { timeout: 30_000, intervals: [400] }
      )
      .toBeGreaterThan(0)
    await expect(mainWindow.getByTestId('job-filter-mode-radio-regex')).toHaveClass(/is-checked/)

    // 避免访问真实模型：向导生成 Prompt 直接返回本地内容
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:build-prompt')
      ipcMain.handle('filter-authoring:build-prompt', async () => ({
        prompt: '请用中文回应。\n按 AI 条件筛选。',
        warning: null
      }))
    })

    const wizardPromise = app.waitForEvent('window')
    await mainWindow.getByTestId('open-oobe-wizard').click()
    const wizard = await wizardPromise
    await wizard.waitForLoadState('domcontentloaded')
    await expect(wizard.getByRole('heading', { name: '欢迎使用牛人快跑' })).toBeVisible({
      timeout: 20_000
    })
    oobe = wizard

    const next = wizard.getByTestId('oobe-next')
    await next.click()
    await expect(wizard.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await next.click()
    await expect(wizard.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()
    await next.click()
    await expect(
      wizard.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    await next.click()
    await expect(wizard.getByRole('heading', { name: '配置大模型' })).toBeVisible()
    await next.click()

    await expect(wizard.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()
    await next.click()
    await expect(wizard.getByRole('heading', { name: '你想获得怎样的薪资？' })).toBeVisible()
    await wizard.locator('.oobe-salary__row').first().locator('.el-checkbox').click()
    await next.click()
    await expect(
      wizard.getByRole('heading', { name: '请选择一些契合你求职期望的职位类型' })
    ).toBeVisible()
    await next.click()
    await expect(
      wizard.getByRole('heading', { name: '以上条件不适合，你想如何处理？' })
    ).toBeVisible()
    await next.click()
    await expect(wizard.getByRole('heading', { name: '你倾向于如何筛选职位？' })).toBeVisible()
    await wizard.getByRole('button', { name: /使用大模型匹配/ }).click()
    await next.click()

    await expect(
      wizard.getByRole('heading', { name: '好的，如下是你设置的筛选，检查一下看是否有问题' })
    ).toBeVisible()
    await expect(wizard.locator('.oobe-review__prompt textarea')).toHaveValue(/按 AI 条件筛选/)
    await next.click()

    await expect(
      wizard.getByRole('heading', {
        name: 'BOSS直聘是否总在给你推荐与你的求职期望无关的职位？'
      })
    ).toBeVisible()
    await wizard.getByTestId('oobe-search-skip').click()
    await expect(
      wizard.getByRole('heading', { name: '你已完成配置向导，祝你成功！' })
    ).toBeVisible()
    await next.click()
    await expect.poll(() => wizard.isClosed(), { timeout: 20_000 }).toBe(true)

    // 关闭向导后主面板应重读 boss.json，切到 AI 匹配
    await expect(mainWindow.getByTestId('job-filter-mode-radio-ai')).toHaveClass(/is-checked/, {
      timeout: 15_000
    })
    const savedBoss = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'boss.json'), 'utf-8')
    )
    expect(savedBoss.jobFilterMatchType).toBe('ai')
  })

  test('未登录时可以跳过登录步骤，稍后再登录', async () => {
    await launchOobeWindow({ agreementAccepted: true, withBossCookies: false })
    await expect(oobe.getByTestId('oobe-skip-onboarding')).toBeVisible()
    const next = oobe.getByTestId('oobe-next')

    await next.click()
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()

    // 未登录时仍可前进：底栏没有强制登录提示，按钮直接允许跳过
    await expect(oobe.getByText('完成登录后才能继续')).toHaveCount(0)
    await expect(next).toBeEnabled()
    await expect(next).toHaveText('跳过，稍后登录')
    // 等登录卡片完成进入动画再截图，避免截到上一步的过渡帧
    await expect(oobe.getByRole('button', { name: '打开 BOSS 直聘网站' })).toBeVisible()
    await oobe.waitForTimeout(350)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '02c-login-skip.png')
    })
    await next.click()

    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
  })

  test('搜索条件：选择设置后添加关键词并整体保存', async () => {
    await launchOobeWindow({ agreementAccepted: true })

    const next = oobe.getByTestId('oobe-next')

    await next.click()
    // 已同意协议 → 直接到浏览器
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    await oobe.getByRole('button', { name: /暂不使用大模型/ }).click()
    await next.click()

    // 求职期望四屏：选择杭州、北京，薪资只勾必选项
    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()
    await oobe.getByRole('button', { name: '选择城市' }).click()
    const cityDialog = oobe.getByRole('dialog', { name: '请选择城市' })
    await cityDialog.getByText('杭州', { exact: true }).first().click()
    await cityDialog.getByText('北京', { exact: true }).first().click()
    await cityDialog.getByRole('button', { name: '确定' }).click()
    await expect(oobe.locator('.oobe-tag-list').getByText('杭州')).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你想获得怎样的薪资？' })).toBeVisible()
    await oobe.locator('.oobe-salary__row').first().locator('.el-checkbox').click()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '请选择一些契合你求职期望的职位类型' })
    ).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '以上条件不适合，你想如何处理？' })
    ).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你倾向于如何筛选职位？' })).toBeVisible()
    await next.click()

    await expect(
      oobe.getByRole('heading', {
        name: '好的，如下是你设置的筛选，检查一下看是否有问题'
      })
    ).toBeVisible()
    await next.click()

    // ---- 搜索条件：点击第一个选项直接进入职位来源列表 ----
    await expect(
      oobe.getByRole('heading', {
        name: 'BOSS直聘是否总在给你推荐与你的求职期望无关的职位？'
      })
    ).toBeVisible()
    // 左侧步骤轨中「搜索条件」是独立阶段，与开始/准备/智能能力/求职期望/完成并列
    await expect(oobe.locator('.oobe-rail__phase', { hasText: '搜索条件' })).toBeVisible()
    await expect(oobe.getByTestId('oobe-next')).toBeDisabled()
    await expect(oobe.getByTestId('oobe-next')).toHaveText('请从上方选项进行选择')

    // 「点击此处」与主面板「手动逛」同款：带 BOSS cookie 打开直聘首页
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('open-site-with-boss-cookie')
      ;(globalThis as any).__openedBossSiteUrls = []
      ipcMain.handle('open-site-with-boss-cookie', async (_event, data) => {
        ;(globalThis as any).__openedBossSiteUrls.push(
          (data as { url?: string } | undefined)?.url
        )
      })
    })
    await oobe.getByTestId('oobe-open-boss-site').click()
    await expect
      .poll(() => app.evaluate(() => (globalThis as any).__openedBossSiteUrls as string[]))
      .toEqual(['https://www.zhipin.com/web/geek/jobs'])

    await oobe.getByTestId('oobe-search-setup').click()
    await expect(
      oobe.getByRole('heading', { name: '你想投递BOSS直聘上哪些列表里的职位？' })
    ).toBeVisible()
    // 底栏提示已移到该列表页
    await expect(oobe.locator('.oobe-footer__left')).toContainText(
      '之后可以在主面板的「你想投递BOSS直聘上哪些列表里的职位？」中随时调整。'
    )
    // 拖拽手柄在主配置页依赖 el-card 的 CSS 变量；向导里必须同样可见
    const dragHandle = oobe.locator('.drag-handle').first()
    await expect(dragHandle).toBeVisible()
    await expect(dragHandle).toHaveCSS('background-image', /linear-gradient/)

    // 默认只有「根据设置的求职期望推荐的职位」启用
    const expectRow = oobe
      .locator('.list-group-item')
      .filter({ hasText: '根据设置的求职期望推荐的职位' })
      .first()
    await expect(expectRow.locator('.el-switch').first()).toHaveClass(/is-checked/)

    // 固定组合条件：按上一步选择的城市自动生成，每城一条且仅城市有值
    await expect(
      oobe.getByText('你希望BOSS直聘为你筛选出什么样的职位？', { exact: true })
    ).toBeVisible()
    await expect(oobe.getByText('筛选条件遍历方式：使用固定组合条件进行遍历')).toBeVisible()
    const staticRows = oobe.locator('.oobe-search__static .el-table__body tbody tr')
    await expect(staticRows).toHaveCount(2)
    await expect(staticRows.nth(0)).toContainText('杭州')
    await expect(staticRows.nth(1)).toContainText('北京')
    await expect(oobe.getByText('当前组合条件数：2')).toBeVisible()

    // 为「通过搜索找到的职位」添加关键词 → 搜索来源随之启用
    const searchRow = oobe
      .locator('.list-group-item')
      .filter({ hasText: '通过搜索找到的职位' })
      .first()
    await expect(searchRow.locator('.el-switch').first()).not.toHaveClass(/is-checked/)
    await searchRow.getByRole('button', { name: '添加关键词' }).click()
    await expect(searchRow.locator('.el-input__inner')).toBeVisible()
    await searchRow.locator('.el-input__inner').fill('前端')
    await searchRow.locator('.el-input__inner').blur()
    await expect(searchRow.locator('.el-switch').first()).toHaveClass(/is-checked/)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '05c-search-form.png')
    })

    // 两处帮助入口与主配置页一致；「添加条件」上方间距与下方一致
    await expect(oobe.getByTestId('oobe-job-source-help')).toBeVisible()
    await expect(oobe.getByTestId('oobe-static-combine-help')).toBeVisible()
    await expect(oobe.locator('.oobe-search__static-filter')).toHaveCSS('margin-top', '8px')
    await oobe.getByTestId('oobe-static-combine-help').hover()
    await expect(oobe.locator('.oobe-help-warning')).toBeVisible({ timeout: 5_000 })

    // 后退回到询问视图（保留「是」），再点第一个选项回到列表，关键词不丢
    await oobe.getByRole('button', { name: '上一步' }).click()
    await expect(
      oobe.getByRole('heading', {
        name: 'BOSS直聘是否总在给你推荐与你的求职期望无关的职位？'
      })
    ).toBeVisible()
    await oobe.getByTestId('oobe-search-setup').click()
    await expect(
      oobe.getByRole('heading', { name: '你想投递BOSS直聘上哪些列表里的职位？' })
    ).toBeVisible()
    await expect(searchRow.locator('.el-input__inner')).toHaveValue('前端')

    // ---- 保存并完成：搜索关键词写入 boss.json ----
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你已完成配置向导，祝你成功！' })).toBeVisible()
    await expect
      .poll(() => fs.existsSync(path.join(runtimeDir, 'storage', 'ui-oobe-complete-flag')), {
        timeout: 15_000
      })
      .toBe(true)

    const savedBoss = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'boss.json'), 'utf-8')
    )
    expect(savedBoss.jobSourceList.map((it: { type: string }) => it.type)).toEqual([
      'expect',
      'recommend',
      'search'
    ])
    expect(
      savedBoss.jobSourceList.find((it: { type: string }) => it.type === 'expect').enabled
    ).toBe(true)
    expect(
      savedBoss.jobSourceList.find((it: { type: string }) => it.type === 'recommend').enabled
    ).toBe(false)
    const savedSearch = savedBoss.jobSourceList.find(
      (it: { type: string }) => it.type === 'search'
    )
    expect(savedSearch.enabled).toBe(true)
    expect(savedSearch.children).toEqual([{ type: 'search-kw', enabled: true, keyword: '前端' }])
    // 固定组合遍历 + 按城市自动生成的条件也一并写入
    expect(savedBoss.combineRecommendJobFilterType).toBe(2)
    expect(savedBoss.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: '杭州',
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      },
      {
        city: '北京',
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      }
    ])
  })

  test('选择大模型并走 AI 匹配，保存 Prompt 且空字段回默认', async () => {
    await launchOobeWindow()

    // 拦截润色请求：不访问真实服务商，只验证 OOBE 的接线与保存。
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:build-prompt')
      ipcMain.handle('filter-authoring:build-prompt', async () => ({
        prompt: '请用中文回应。\n只要前端岗位，外包不考虑。',
        warning: null
      }))
      ipcMain.removeHandler('filter-authoring:explain-filters')
      ipcMain.handle('filter-authoring:explain-filters', async (event, payload) => {
        event.sender.send('filter-authoring:explain-filters-chunk', {
          requestId: payload?.requestId ?? '',
          type: 'content',
          delta: '这是一段 AI 复核结果。'
        })
        return { explanation: '这是一段 AI 复核结果。', reasoning: '' }
      })
    })

    const next = oobe.getByTestId('oobe-next')
    await next.click()
    await acceptAllAgreementTerms(oobe)
    await next.click()
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()
    await next.click()

    // ---- 大模型：选择使用并填写第一个提供商 ----
    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    await oobe.getByRole('button', { name: /是的，我要配置大模型/ }).click()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '加入第一个大模型提供商' })).toBeVisible()
    await oobe.getByTestId('oobe-llm-base-url').fill('https://api.deepseek.com/v1')
    await oobe.getByTestId('oobe-llm-model').fill('deepseek-chat')
    await oobe.getByTestId('oobe-llm-secret').fill('sk-test')
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '07-llm-config.png')
    })
    await next.click()

    // ---- 求职期望：不填条件，先经过不合适处理，再选择匹配方式 ----
    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你想获得怎样的薪资？' })).toBeVisible()
    // 薪资从空白开始，需要先选一种计薪方式
    await oobe.locator('.oobe-salary__row').first().locator('.el-checkbox').click()
    await next.click()
    await expect(
      oobe.getByRole('heading', {
        name: '请选择一些契合你求职期望的职位类型'
      })
    ).toBeVisible()
    await next.click()

    await expect(
      oobe.getByRole('heading', { name: '以上条件不适合，你想如何处理？' })
    ).toBeVisible()
    await next.click()

    await expect(oobe.getByRole('heading', { name: '你倾向于如何筛选职位？' })).toBeVisible()
    const aiChoice = oobe.getByRole('button', { name: /使用大模型匹配/ })
    await expect(aiChoice).toBeEnabled()
    await aiChoice.click()
    await next.click()

    // ---- 确认：Prompt 已由（被替换的）构建器生成 ----
    await expect(
      oobe.getByRole('heading', {
        name: '好的，如下是你设置的筛选，检查一下看是否有问题'
      })
    ).toBeVisible()
    const promptTextarea = oobe.locator('.oobe-review__prompt textarea')
    await expect(promptTextarea).toHaveValue(/测试 Prompt|只要前端岗位/)
    // AI 模式只展示匹配方式与 Prompt；筛选条件、不合适处理、AI 复核与大模型
    // 配置状态都不展示。
    await expect(oobe.locator('.oobe-review__card-title')).toHaveText([
      '匹配方式',
      'AI 筛选 Prompt'
    ])
    await expect(
      oobe.locator('.oobe-review__grid').getByText('不合适处理', { exact: true })
    ).toHaveCount(0)
    await expect(oobe.locator('.oobe-review__table')).toHaveCount(0)
    await expect(oobe.locator('.oobe-review__ai')).toHaveCount(0)
    await expect(oobe.getByText('已配置')).toHaveCount(0)
    await expect(oobe.locator('.oobe-footer__left')).toContainText('保存后继续配置搜索条件')
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '08-review-ai.png')
    })
    await next.click()

    // ---- 搜索条件：点击第二个选项直接完成向导 ----
    await expect(
      oobe.getByRole('heading', {
        name: 'BOSS直聘是否总在给你推荐与你的求职期望无关的职位？'
      })
    ).toBeVisible()
    await oobe.getByTestId('oobe-search-skip').click()

    await expect(oobe.getByRole('heading', { name: '你已完成配置向导，祝你成功！' })).toBeVisible()
    await expect(oobe.locator('.oobe-done__title')).toBeVisible()

    const savedBoss = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'boss.json'), 'utf-8')
    )
    expect(savedBoss.jobFilterMatchType).toBe('ai')
    expect(savedBoss.jobFilterLlmPrompt).toContain('只要前端岗位')
    // 向导里没填的字段按默认值覆盖，而不是保留旧配置
    expect(savedBoss.expectCityList).toEqual([])
    expect(savedBoss.expectWorkExpList).toEqual([])
    expect(savedBoss.expectJobTypeRegExpStr).toBe('')
    expect(savedBoss.expectCompanies).toEqual([])
    expect(savedBoss.expectSalaryTypeList).toEqual([1])
    expect(savedBoss.expectSalaryHigh).toBeNull()
    expect(savedBoss.jobNotActiveStrategy).toBe(1)
    expect(savedBoss.configVersion).toBe(1)
    const savedLlm = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'llm.json'), 'utf-8')
    )
    expect(Array.isArray(savedLlm)).toBe(true)
    expect(savedLlm[0].model).toBe('deepseek-chat')
    expect(savedLlm[0].providerApiSecret).toBe('sk-test')

    // 旧配置只有模板默认值：覆盖前不应制造空的历史记录
    const daemon = await waitForDaemonReady(runtimeDir)
    const auth = { Authorization: `Bearer ${daemon.token}` }
    for (const kind of ['regex', 'prompt'] as const) {
      const historyRes = await fetch(`${daemon.endpoint}/api/filter/history?kind=${kind}`, {
        headers: auth
      })
      expect(historyRes.ok).toBe(true)
      expect(await historyRes.json()).toEqual([])
    }

    await next.click()
    await expect.poll(() => oobe.isClosed(), { timeout: 20_000 }).toBe(true)
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })
  })

  test('配置过多个大模型时先选择：窗口确定进下一步、取消停留', async () => {
    const multiLlmConfig = MULTI_LLM_CONFIG
    await launchOobeWindow({ agreementAccepted: true, llmConfigList: multiLlmConfig })
    await goToLlmConfigStep()

    await expect(oobe.getByRole('heading', { name: '配置大模型' })).toBeVisible()
    await expect(oobe.getByTestId('oobe-reset-llm-config')).toBeVisible()
    // 多模型时不直接展示内联表单
    await expect(oobe.getByTestId('oobe-llm-base-url')).toHaveCount(0)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '10-llm-choice.png')
    })
    // 主按钮必须使用主色（白字），不能被 Element Plus 默认样式或禁用态覆盖
    await expect(oobe.getByTestId('oobe-open-llm-config-window')).toHaveCSS(
      'color',
      'rgb(255, 255, 255)'
    )

    // ---- 使用「配置大模型」窗口，点确定后进入下一步 ----
    await oobe.getByTestId('oobe-open-llm-config-window').click()
    const llmWindow = await findWindow(app, (window) => window.url().includes('#/llmConfig'), {
      message: '等待配置大模型窗口出现'
    })
    const confirmButton = llmWindow.getByRole('button', { name: '确定', exact: true })
    await expect(confirmButton).toBeVisible({ timeout: 15_000 })
    await confirmButton.click()
    await expect.poll(() => llmWindow.isClosed(), { timeout: 20_000 }).toBe(true)
    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()

    // ---- 返回后再次打开窗口并取消，同样进入下一步，且配置不变 ----
    await oobe.getByRole('button', { name: '上一步' }).click()
    await expect(oobe.getByTestId('oobe-open-llm-config-window')).toBeVisible()
    await oobe.getByTestId('oobe-open-llm-config-window').click()
    const llmWindowAgain = await findWindow(app, (window) => window.url().includes('#/llmConfig'), {
      message: '等待配置大模型窗口再次出现'
    })
    const cancelButton = llmWindowAgain.getByRole('button', { name: '取消', exact: true })
    await expect(cancelButton).toBeVisible({ timeout: 15_000 })
    await cancelButton.click()
    await expect.poll(() => llmWindowAgain.isClosed(), { timeout: 20_000 }).toBe(true)
    // 取消不应前进：仍停留在选择页
    await expect(oobe.getByTestId('oobe-open-llm-config-window')).toBeVisible()
    await expect(oobe.getByTestId('oobe-llm-base-url')).toHaveCount(0)

    let savedLlm = JSON.parse(fs.readFileSync(path.join(runtimeDir, 'config', 'llm.json'), 'utf-8'))
    expect(savedLlm).toHaveLength(2)

    // ---- 重置后只保留表单里这一份配置 ----
    await oobe.getByTestId('oobe-reset-llm-config').click()
    await expect(oobe.getByTestId('oobe-llm-base-url')).toBeVisible()
    await expect(oobe.getByText('保存后只会保留这一份配置')).toBeVisible()
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '11-llm-reset-form.png')
    })

    // 先填一部分内容，验证后退再前进不会丢
    await oobe.getByTestId('oobe-llm-base-url').fill('https://keep.example/v1')
    await oobe.getByTestId('oobe-llm-model').fill('keep-model')

    // ---- 从表单后退应回到选择页，而不是直接跳到大模型意愿 ----
    await oobe.getByRole('button', { name: '上一步' }).click()
    await expect(oobe.getByTestId('oobe-open-llm-config-window')).toBeVisible()
    await expect(oobe.getByTestId('oobe-llm-base-url')).toHaveCount(0)
    // 再从选择页后退才回到大模型意愿
    await oobe.getByRole('button', { name: '上一步' }).click()
    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    // 再前进应回到选择页，不能直接进入表单
    await oobe.getByTestId('oobe-next').click()
    await expect(oobe.getByTestId('oobe-open-llm-config-window')).toBeVisible()
    await expect(oobe.getByTestId('oobe-llm-base-url')).toHaveCount(0)

    // 再次点击重置应回到表单，并保留刚才填写的内容
    await oobe.getByTestId('oobe-reset-llm-config').click()
    await expect(oobe.getByTestId('oobe-llm-base-url')).toHaveValue('https://keep.example/v1')
    await expect(oobe.getByTestId('oobe-llm-model')).toHaveValue('keep-model')
    await oobe.getByTestId('oobe-llm-base-url').fill('https://api.deepseek.com/v1')
    await oobe.getByTestId('oobe-llm-model').fill('deepseek-chat')
    await oobe.getByTestId('oobe-llm-secret').fill('sk-test')
    await oobe.getByTestId('oobe-next').click()
    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()

    savedLlm = JSON.parse(fs.readFileSync(path.join(runtimeDir, 'config', 'llm.json'), 'utf-8'))
    // 点「保存并继续」立即写盘；只剩一份后选择页消失
    expect(savedLlm).toHaveLength(1)
    expect(savedLlm[0].model).toBe('deepseek-chat')
    expect(savedLlm[0].providerApiSecret).toBe('sk-test')

    await oobe.getByRole('button', { name: '上一步' }).click()
    await expect(oobe.getByTestId('oobe-llm-base-url')).toHaveValue('https://api.deepseek.com/v1')
    await expect(oobe.getByTestId('oobe-open-llm-config-window')).toHaveCount(0)
    await expect(oobe.locator('.oobe-header__subtitle')).toContainText('当前只保留一份')
    // 只有一份配置时，表单再后退直接回大模型意愿；前进仍回表单
    await oobe.getByRole('button', { name: '上一步' }).click()
    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    await oobe.getByTestId('oobe-next').click()
    await expect(oobe.getByTestId('oobe-llm-base-url')).toHaveValue('https://api.deepseek.com/v1')

    await closeOobeWindow(oobe)
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })
  })

  test('多模型选择页可跳过并保留现有配置', async () => {
    await launchOobeWindow({ agreementAccepted: true, llmConfigList: MULTI_LLM_CONFIG })
    await goToLlmConfigStep()

    await expect(oobe.getByTestId('oobe-skip-llm-config')).toBeVisible()
    // 选择页不应再出现禁用的「请选择一种方式」下一步按钮
    await expect(oobe.getByTestId('oobe-next')).toHaveCount(0)
    // 等步骤过渡动画结束，避免截到上一步的残影
    await oobe.waitForTimeout(500)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '12-llm-choice-skip.png')
    })
    const before = fs.readFileSync(path.join(runtimeDir, 'config', 'llm.json'), 'utf-8')

    await oobe.getByTestId('oobe-skip-llm-config').click()
    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()
    // 跳过 = 保留现有 llm.json，不改配置
    expect(fs.readFileSync(path.join(runtimeDir, 'config', 'llm.json'), 'utf-8')).toBe(before)

    // 后退仍能回到选择页
    await oobe.getByRole('button', { name: '上一步' }).click()
    await expect(oobe.getByTestId('oobe-open-llm-config-window')).toBeVisible()

    await closeOobeWindow(oobe)
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })
  })

  test('向导内联大模型配置点击保存并继续立即写盘', async () => {
    await launchOobeWindow({ agreementAccepted: true, llmConfigList: MULTI_LLM_CONFIG })
    await goToLlmConfigStep()

    await oobe.getByTestId('oobe-reset-llm-config').click()
    await expect(oobe.getByTestId('oobe-next')).toContainText('保存并继续')
    await expect(oobe.getByText('保存后只会保留这一份大模型配置')).toBeVisible()
    await oobe.getByTestId('oobe-llm-base-url').fill('https://api.deepseek.com/v1')
    await oobe.getByTestId('oobe-llm-model').fill('deepseek-chat')
    await oobe.getByTestId('oobe-llm-secret').fill('sk-test')
    await oobe.getByTestId('oobe-next').click()
    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()

    const savedLlm = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'llm.json'), 'utf-8')
    )
    expect(savedLlm).toHaveLength(1)
    expect(savedLlm[0].model).toBe('deepseek-chat')
    expect(savedLlm[0].providerApiSecret).toBe('sk-test')

    await closeOobeWindow(oobe)
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })
  })

  test('欢迎页点系统关闭按钮先确认，取消后保留向导', async () => {
    await launchOobeWindow({ agreementAccepted: true })
    const requestSystemClose = async () => {
      await app.evaluate(({ BrowserWindow }) => {
        for (const win of BrowserWindow.getAllWindows()) {
          if (win.webContents.getURL().includes('#/oobe')) win.close()
        }
      })
    }

    const dialog = oobe.locator('.el-message-box')
    await requestSystemClose()
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('你确认要关闭此向导吗？')
    await expect(dialog).toContainText(
      '关闭此向导将会到主界面，之后你可以通过主界面左侧导航“配置向导”重新打开本向导。'
    )
    await expect(dialog.getByRole('button', { name: '确认', exact: true })).toHaveClass(
      /el-button--primary/
    )
    // 等 MessageBox 淡入结束再截图，避免截到半透明的过渡帧
    await oobe.waitForTimeout(400)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '13-close-confirm.png')
    })
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    expect(oobe.isClosed()).toBe(false)

    await requestSystemClose()
    await confirmOobeClose(oobe)
    await expect.poll(() => oobe.isClosed(), { timeout: 10_000 }).toBe(true)
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })
    await expect
      .poll(() => fs.existsSync(path.join(runtimeDir, 'storage', 'ui-oobe-complete-flag')))
      .toBe(true)

    await waitForGtagEvent(runtimeDir, 'oobe_close_confirm_cancelled', (e) => e.params.source === 'window_close')
    await waitForGtagEvent(runtimeDir, 'oobe_skipped', (e) => e.params.source === 'window_close')
    await waitForGtagEvent(runtimeDir, 'oobe_window_closed', (e) => e.params.completed === true)
  })

  test('新用户跳过向导后仍需同意协议', async () => {
    await launchOobeWindow({ withBossCookies: false })
    await expect(oobe.getByTestId('oobe-skip-onboarding')).toBeVisible()

    await oobe.getByTestId('oobe-skip-onboarding').click()
    await confirmOobeClose(oobe)
    await expect.poll(() => oobe.isClosed(), { timeout: 10_000 }).toBe(true)
    await expect
      .poll(() => fs.existsSync(path.join(runtimeDir, 'storage', 'ui-oobe-complete-flag')))
      .toBe(true)

    // 协议没有在向导中同意过：向导关闭后补弹首启协议窗口。
    const notice = await findWindow(
      app,
      async (window) =>
        (await window.getByRole('button', { name: /决定继续使用本程序/ }).count()) > 0,
      { message: '等待跳过向导后的首启协议窗口' }
    )
    await acceptAllAgreementTerms(notice)
    const noticeClosed = notice.waitForEvent('close', { timeout: 15_000 })
    await notice.getByRole('button', { name: /决定继续使用本程序/ }).click()
    await noticeClosed

    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })
    await expect
      .poll(() => fs.existsSync(path.join(runtimeDir, 'storage', 'ui-first-launch-notice-flag')))
      .toBe(true)
  })

  test('老用户升级后仍展示一次向导，可暂不配置直接进入主面板', async () => {
    await launchOobeWindow({
      agreementAccepted: true,
      bossConfig: { configVersion: 1, expectCityList: ['北京'] }
    })

    // 老用户有有效 Cookie 与协议标志：向导仍展示，跳过入口对所有用户可见。
    const bossConfigPath = path.join(runtimeDir, 'config', 'boss.json')
    const bossConfigBeforeSkip = fs.readFileSync(bossConfigPath, 'utf-8')
    const skip = oobe.getByTestId('oobe-skip-onboarding')
    await expect(skip).toBeVisible()
    await expect(skip).toHaveText('暂不配置，直接进入主界面')
    await expect(skip).toBeEnabled()

    // 跳过按钮位于主按钮左侧
    const next = oobe.getByTestId('oobe-next')
    const skipBox = await skip.boundingBox()
    const nextBox = await next.boundingBox()
    expect(skipBox).not.toBeNull()
    expect(nextBox).not.toBeNull()
    expect(skipBox!.x + skipBox!.width).toBeLessThanOrEqual(nextBox!.x)

    await skip.click()
    await confirmOobeClose(oobe)
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })

    // 跳过会写完成标志，下次启动不会自动展示；没有经过任何步骤，配置文件保持原样。
    await expect
      .poll(() => fs.existsSync(path.join(runtimeDir, 'storage', 'ui-oobe-complete-flag')))
      .toBe(true)
    expect(fs.readFileSync(bossConfigPath, 'utf-8')).toBe(bossConfigBeforeSkip)
  })

  test('已同意协议时跳过协议步骤，关闭向导后进入主面板', async () => {
    await launchOobeWindow({ agreementAccepted: true })

    // 协议步骤不出现，也不显示“不同意并退出”
    await expect(oobe.getByRole('heading', { name: '用户协议' })).toHaveCount(0)
    await expect(oobe.getByText('不同意并退出')).toHaveCount(0)
    await expect(oobe.locator('.oobe-step-item', { hasText: '用户协议' })).toContainText('已跳过')

    await oobe.getByTestId('oobe-next').click()
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()

    // 用户直接关窗（未完成）：协议已同意，所以主窗口继续进入主面板而不是退出应用
    await closeOobeWindow(oobe)
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })
  })

  test('重新检测浏览器不会把已可用浏览器判成未找到', async () => {
    await launchOobeWindow({ agreementAccepted: true })

    await oobe.getByTestId('oobe-next').click()
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await expect(oobe.getByText('Test Chromium')).toBeVisible({ timeout: 15_000 })
    await expect(oobe.locator('.oobe-browser-logo')).toHaveCount(0)

    await oobe.getByRole('button', { name: '重新检测' }).click()
    await expect(oobe.getByRole('button', { name: '重新检测' })).toBeEnabled({
      timeout: 15_000
    })
    // 重新检测后仍展示同一个可用浏览器，而不是切回“未找到”
    await expect(oobe.getByText('Test Chromium')).toBeVisible()
    await expect(oobe.getByText('未在你电脑上找到所需浏览器')).toHaveCount(0)
    await expect(oobe.locator('.oobe-inline-warning')).toHaveCount(0)
    await oobe.screenshot({
      path: path.join('test-results', 'oobe', '09-browser-redetect.png')
    })
  })

  test('搜索条件：未配置大模型时生成按钮禁用', async () => {
    await launchOobeWindow({ agreementAccepted: true })
    const next = oobe.getByTestId('oobe-next')

    await next.click()
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    await oobe.getByRole('button', { name: /暂不使用大模型/ }).click()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你想获得怎样的薪资？' })).toBeVisible()
    await oobe.locator('.oobe-salary__row').first().locator('.el-checkbox').click()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '请选择一些契合你求职期望的职位类型' })
    ).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '以上条件不适合，你想如何处理？' })
    ).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你倾向于如何筛选职位？' })).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '好的，如下是你设置的筛选，检查一下看是否有问题' })
    ).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', {
        name: 'BOSS直聘是否总在给你推荐与你的求职期望无关的职位？'
      })
    ).toBeVisible()
    await oobe.getByTestId('oobe-search-setup').click()

    const generateButton = oobe.getByTestId('oobe-generate-search-conditions')
    await expect(generateButton).toBeVisible()
    await expect(generateButton).toBeDisabled()
    await expect(generateButton).toContainText('通过筛选条件生成搜索条件')
    await expect
      .poll(
        () =>
          readGtagEventsForRuntime(runtimeDir).filter((e) =>
            e.name.startsWith('filter_search_conditions_generate_')
          ).length
      )
      .toBe(0)
  })

  test('搜索条件：向导生成搜索条件并在完成时保存旧搜索条件历史', async () => {
    await launchOobeWindow({
      agreementAccepted: true,
      llmConfigList: [MULTI_LLM_CONFIG[0]],
      bossConfig: {
        configVersion: 1,
        expectCityList: ['北京'],
        jobSourceList: [
          { type: 'expect', enabled: true },
          {
            type: 'search',
            enabled: true,
            children: [{ type: 'search-kw', enabled: true, keyword: '旧关键词' }]
          }
        ],
        combineRecommendJobFilterType: 2,
        staticCombineRecommendJobFilterConditions: [
          {
            city: '北京',
            salary: null,
            experience: null,
            degree: null,
            industry: null,
            scale: null
          }
        ]
      }
    })
    // 等守护进程就绪后再走流程：历史写入经守护进程，冷启动竞态不属于本用例关注点。
    await waitForDaemonReady(runtimeDir)

    await app.evaluate(({ ipcMain }) => {
      ;(globalThis as any).__oobeSearchPayload = null
      ipcMain.removeHandler('filter-authoring:generate-search-conditions')
      ipcMain.handle('filter-authoring:generate-search-conditions', async (_event, payload) => {
        ;(globalThis as any).__oobeSearchPayload = payload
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

    const next = oobe.getByTestId('oobe-next')
    await next.click()
    await expect(oobe.getByRole('heading', { name: '选择浏览器' })).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '登录 BOSS 直聘' })).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '你期望在本程序中使用大模型吗？' })
    ).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '配置大模型' })).toBeVisible()
    await next.click()

    await expect(oobe.getByRole('heading', { name: '我先了解一下你的求职期望' })).toBeVisible()
    await oobe.getByRole('button', { name: '选择城市' }).click()
    const cityDialog = oobe.getByRole('dialog', { name: '请选择城市' })
    await cityDialog.getByText('杭州', { exact: true }).first().click()
    await cityDialog.getByRole('button', { name: '确定' }).click()
    await expect(oobe.locator('.oobe-tag-list').getByText('杭州')).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你想获得怎样的薪资？' })).toBeVisible()
    await oobe.locator('.oobe-salary__row').first().locator('.el-checkbox').click()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '请选择一些契合你求职期望的职位类型' })
    ).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '以上条件不适合，你想如何处理？' })
    ).toBeVisible()
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你倾向于如何筛选职位？' })).toBeVisible()
    await next.click()
    await expect(
      oobe.getByRole('heading', { name: '好的，如下是你设置的筛选，检查一下看是否有问题' })
    ).toBeVisible()
    // 等步骤进入过渡完成，确保确认页组件已挂载（beforeNext 才会被调用）
    await oobe.waitForTimeout(400)
    await next.click()
    await expect(
      oobe.getByRole('heading', {
        name: 'BOSS直聘是否总在给你推荐与你的求职期望无关的职位？'
      })
    ).toBeVisible()
    await oobe.getByTestId('oobe-search-setup').click()

    const generateButton = oobe.getByTestId('oobe-generate-search-conditions')
    await expect(generateButton).toBeEnabled()
    await generateButton.click()
    await expect(oobe.locator('.el-message', { hasText: '已生成搜索条件' })).toBeVisible({
      timeout: 10_000
    })
    await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_requested',
      (e) => e.params.surface === 'oobe_search' && e.params.scene === 'filter-authoring'
    )
    const oobeSearchGenerated = await waitForGtagEvent(
      runtimeDir,
      'filter_search_conditions_generate_finished',
      (e) => e.params.surface === 'oobe_search'
    )
    expect(oobeSearchGenerated.params).toEqual(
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

    const payload = await app.evaluate(
      () => (globalThis as any).__oobeSearchPayload as Record<string, any> | null
    )
    expect(payload?.form?.expectCityList).toEqual(['杭州'])

    const searchRow = oobe
      .locator('.list-group-item')
      .filter({ hasText: '通过搜索找到的职位' })
      .first()
    await expect(searchRow.locator('.el-switch').first()).toHaveClass(/is-checked/)
    await expect(searchRow.locator('input.el-input__inner')).toHaveValue('前端')
    const staticRows = oobe.locator('.oobe-search__static .el-table__body tbody tr')
    await expect(staticRows).toHaveCount(2)
    await expect(staticRows.nth(0)).toContainText('未选择城市')
    await expect(staticRows.nth(1)).toContainText('杭州')
    await expect(staticRows.nth(1)).toContainText('20-50K')
    await expect(oobe.getByText('当前组合条件数：2')).toBeVisible()

    // 生成失败：上报归类错误码，保留当前已生成的搜索条件
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('filter-authoring:generate-search-conditions')
      ipcMain.handle('filter-authoring:generate-search-conditions', async () => {
        throw new Error('EMPTY_SEARCH_CONDITION_RESPONSE')
      })
    })
    const oobeFailureBefore = readGtagEventsForRuntime(runtimeDir).filter(
      (e) => e.name === 'filter_search_conditions_generate_failed'
    ).length
    await generateButton.click()
    await expect(oobe.locator('.el-message', { hasText: '生成搜索条件失败' })).toBeVisible({
      timeout: 10_000
    })
    await expect
      .poll(
        () =>
          readGtagEventsForRuntime(runtimeDir).filter(
            (e) => e.name === 'filter_search_conditions_generate_failed'
          ).length,
        { timeout: 10_000 }
      )
      .toBe(oobeFailureBefore + 1)
    const oobeSearchFailed = readGtagEventsForRuntime(runtimeDir)
      .filter((e) => e.name === 'filter_search_conditions_generate_failed')
      .at(-1)!
    expect(oobeSearchFailed.params).toEqual(
      expect.objectContaining({
        scene: 'filter-authoring',
        surface: 'oobe_search',
        duration_ms: expect.any(Number),
        error_code: 'empty_response'
      })
    )
    expect(oobeSearchFailed.params).not.toHaveProperty('message')
    await expect(searchRow.locator('.el-switch').first()).toHaveClass(/is-checked/)
    await expect(searchRow.locator('input.el-input__inner')).toHaveValue('前端')
    await expect(staticRows.nth(1)).toContainText('杭州')

    // 后退再进入：生成结果不被按城市自动生成的条件覆盖
    await oobe.getByRole('button', { name: '上一步' }).click()
    await expect(
      oobe.getByRole('heading', {
        name: 'BOSS直聘是否总在给你推荐与你的求职期望无关的职位？'
      })
    ).toBeVisible()
    await oobe.getByTestId('oobe-search-setup').click()
    await expect(searchRow.locator('input.el-input__inner')).toHaveValue('前端')
    await expect(staticRows.nth(0)).toContainText('未选择城市')
    await expect(staticRows.nth(1)).toContainText('20-50K')

    // 保存并完成
    await next.click()
    await expect(oobe.getByRole('heading', { name: '你已完成配置向导，祝你成功！' })).toBeVisible()
    await expect
      .poll(() => fs.existsSync(path.join(runtimeDir, 'storage', 'ui-oobe-complete-flag')), {
        timeout: 15_000
      })
      .toBe(true)

    const savedBoss = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'config', 'boss.json'), 'utf-8')
    )
    expect(savedBoss.jobSourceList.map((it: { type: string }) => it.type)).toEqual([
      'expect',
      'search',
      'recommend'
    ])
    expect(
      savedBoss.jobSourceList.find((it: { type: string }) => it.type === 'search')
    ).toMatchObject({
      enabled: true,
      children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
    })
    expect(savedBoss.combineRecommendJobFilterType).toBe(2)
    expect(savedBoss.staticCombineRecommendJobFilterConditions).toEqual([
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

    // 旧搜索条件写入历史，新生成的搜索条件不因保存动作入历史
    const daemon = await waitForDaemonReady(runtimeDir)
    const auth = { Authorization: `Bearer ${daemon.token}` }
    const historyRes = await fetch(`${daemon.endpoint}/api/filter/history?kind=search`, {
      headers: auth
    })
    expect(historyRes.ok).toBe(true)
    const history = (await historyRes.json()) as { content: Record<string, unknown> }[]
    const oldEntry = history.find((it) => JSON.stringify(it.content).includes('旧关键词'))
    expect(oldEntry).toBeTruthy()
    expect(JSON.stringify(oldEntry?.content)).not.toContain('前端')
    expect(JSON.stringify(oldEntry?.content)).toContain('北京')
    expect(history.some((it) => JSON.stringify(it.content).includes('前端'))).toBe(false)
  })
})

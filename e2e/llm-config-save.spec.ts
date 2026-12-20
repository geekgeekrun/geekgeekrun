import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp, findWindow } from './fixtures/electron-app'

/**
 * 大语言模型（LLM）配置窗口 —— 保存/回显/校验，纯本地、不联网。
 *
 * 经 llm-config IPC 打开独立窗口（同时动态注册 save-llm-config）；onMounted 经
 * fetch-config-file-content 回显 llm.json；点“确定”校验通过后 save-llm-config 写入
 * config/llm.json。校验规则：服务提供商 Base URL 必填且须为合法 http(s) URL。
 *
 * 覆盖：填写并保存 → 写盘 → 重开回显；Base URL 非法 → 拦截、不写盘、窗口不关闭。
 */

const HASH = '#/llmConfig'

async function openLlmConfig(app: ElectronApplication, main: Page): Promise<Page> {
  await main.evaluate(() => {
    window.electron.ipcRenderer.invoke('llm-config').catch(() => {})
  })
  return findWindow(
    app,
    async (w) => (await w.evaluate(() => window.location.hash).catch(() => '')) === HASH,
    { message: '等待 LLM 配置窗口出现' }
  )
}

/** 按 el-form-item 内的文案定位其输入框。 */
function fieldByText(win: Page, labelText: string) {
  return win.locator('.el-form-item', { hasText: labelText }).locator('input').first()
}

test.describe('LLM 配置窗口·保存/校验（非 BOSS）', () => {
  test.describe.configure({ mode: 'serial' })

  let runtimeDir: string
  let app: ElectronApplication
  let main: Page

  test.beforeEach(async () => {
    runtimeDir = createIsolatedRuntimeDir()
    app = await launchApp(runtimeDir)
    main = await app.firstWindow()
    await main.waitForLoadState('domcontentloaded')
  })

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // 后台进程可能短暂占用
    }
  })

  function readLlm() {
    return JSON.parse(fs.readFileSync(path.join(runtimeDir, 'config', 'llm.json'), 'utf-8'))
  }

  test('填写 Base URL/模型/密钥 → 保存写入 llm.json → 重开回显', async () => {
    const win = await openLlmConfig(app, main)

    await fieldByText(win, '服务提供商 Base URL').fill('https://api.example.com/v1')
    await fieldByText(win, '要使用的模型（model参数）').fill('o3-mini')
    await fieldByText(win, '从服务提供商处获取的 API Secret').fill('sk-e2e-test')

    // 推理模型：选择深度思考强度
    const effortItem = win.locator('.el-form-item', { hasText: '深度思考强度' })
    await effortItem.locator('.el-select').click()
    await win.locator('.el-select-dropdown__item', { hasText: '高' }).click()
    await expect(win.getByText('支持推理模型').first()).toBeVisible()
    await expect(win.getByText('暂不支持推理模型')).toHaveCount(0)

    // 解读最大输出 token 默认 4096
    const tokenItem = win.locator('.el-form-item', { hasText: '解读最大输出 token' })
    await expect(tokenItem.locator('input')).toHaveValue('4096')

    const closed = win.waitForEvent('close', { timeout: 15_000 })
    await win.getByRole('button', { name: '确定' }).click()
    await closed

    const saved = readLlm()
    expect(Array.isArray(saved)).toBe(true)
    expect(saved[0].providerCompleteApiUrl).toBe('https://api.example.com/v1')
    expect(saved[0].model).toBe('o3-mini')
    expect(saved[0].providerApiSecret).toBe('sk-e2e-test')
    expect(saved[0].reasoningEffort).toBe('high')
    expect(saved[0].explanationMaxTokens).toBe(4096)

    // 重开回显
    const win2 = await openLlmConfig(app, main)
    await expect(fieldByText(win2, '服务提供商 Base URL')).toHaveValue('https://api.example.com/v1')
    await expect(fieldByText(win2, '要使用的模型（model参数）')).toHaveValue('o3-mini')
    await expect(win2.locator('.el-form-item', { hasText: '深度思考强度' })).toContainText('高')
    await expect(
      win2.locator('.el-form-item', { hasText: '解读最大输出 token' }).locator('input')
    ).toHaveValue('4096')
  })

  test('DeepSeek-R1 官网预设把解读预算设为 32768', async () => {
    const win = await openLlmConfig(app, main)
    await win
      .getByRole('button', { name: /配置模板/ })
      .first()
      .click()
    await win.locator('.el-dropdown-menu__item', { hasText: 'DeepSeek-R1' }).click()
    await expect(
      win.locator('.el-form-item', { hasText: '解读最大输出 token' }).locator('input')
    ).toHaveValue('32768')
  })

  test('每条配置的测试按钮调用测试通道并展示结果（不联网）', async () => {
    const win = await openLlmConfig(app, main)
    // 窗口打开时 registerLlmConfigIpc 已注册真实测试通道；这里替换成不联网的桩。
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('llm-config:test')
      ipcMain.handle('llm-config:test', async (_event, config) => ({
        ok: true,
        message: `连接成功：${config.model}`
      }))
    })

    await fieldByText(win, '服务提供商 Base URL').fill('https://api.example.com/v1')
    await fieldByText(win, '要使用的模型（model参数）').fill('o3-mini')

    const testButton = win.getByRole('button', { name: '测试连接' }).first()
    await expect(testButton).toBeVisible()
    await testButton.click()
    await expect(win.locator('.llm-config-test-result')).toContainText('连接成功：o3-mini', {
      timeout: 10_000
    })
    await expect(win.locator('.el-message', { hasText: '连接成功：o3-mini' })).toBeVisible()
    await win.waitForTimeout(600)

    fs.mkdirSync(path.join('test-results', 'llm-config'), { recursive: true })
    await win.screenshot({
      path: path.join('test-results', 'llm-config', 'test-button.png')
    })
  })

  test('Base URL 非法 → 校验拦截、不关闭窗口', async () => {
    const win = await openLlmConfig(app, main)

    await fieldByText(win, '服务提供商 Base URL').fill('not-a-valid-url')

    await win.getByRole('button', { name: '确定' }).click()
    // 校验错误提示出现（URL 非法）
    await expect(win.locator('.el-form-item__error').first()).toBeVisible({ timeout: 10_000 })
    // 窗口未关闭（未保存）
    await win.waitForTimeout(1000)
    expect(win.isClosed()).toBe(false)
  })
})

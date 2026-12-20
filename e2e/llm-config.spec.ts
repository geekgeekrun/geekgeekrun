import { test, expect } from './fixtures/electron-app'

/**
 * 非 BOSS 用例：大语言模型（LLM）配置页的渲染与交互。
 * 该页面仅读写本地 llm.json 配置，不涉及任何 BOSS 直聘登录/开聊/联网抓取。
 *
 * 说明：主窗口使用 hash 路由；BootstrapSplash 会在挂载约 2s 后自动 replace 到
 * /main-layout。为避免与该自动跳转竞态，这里用 expect.poll 反复强制设置 hash，
 * 直到 LLM 配置页渲染出来为止。
 */
test.describe('LLM 配置页（非 BOSS）', () => {
  test('可打开 LLM 配置页并新增备用模型', async ({ mainWindow }) => {
    const pageErrors: string[] = []
    mainWindow.on('pageerror', (err) => pageErrors.push(String(err)))

    // 稳定地进入 #/llmConfig（应对启动页的自动跳转竞态）
    await expect
      .poll(
        async () => {
          await mainWindow.evaluate(() => {
            if (window.location.hash !== '#/llmConfig') {
              window.location.hash = '#/llmConfig'
            }
          })
          return mainWindow.getByText('大语言模型设置').count()
        },
        { timeout: 25_000, intervals: [500] }
      )
      .toBeGreaterThan(0)

    // 页面标题可见
    await expect(mainWindow.getByText('大语言模型设置').first()).toBeVisible()

    // 交互：新增一个备用模型，"服务提供商 Base URL" 分组数量应 +1
    const baseUrlLabel = mainWindow.getByText('服务提供商 Base URL')
    const before = await baseUrlLabel.count()
    expect(before).toBeGreaterThanOrEqual(1)

    await mainWindow.getByRole('button', { name: /添加备用模型/ }).click()

    await expect(baseUrlLabel).toHaveCount(before + 1)

    // 底部操作按钮存在（纯本地交互，不提交到 BOSS）
    await expect(mainWindow.getByRole('button', { name: '确定' })).toBeVisible()
    await expect(mainWindow.getByRole('button', { name: '取消' })).toBeVisible()

    expect(pageErrors, `渲染进程存在未捕获异常：\n${pageErrors.join('\n')}`).toEqual([])
  })
})

import {
  test,
  expect,
  readProcessCommandLine,
  waitForDaemonReady
} from './fixtures/electron-app'

/**
 * 冒烟测试：应用能启动、主窗口出现并完成渲染、主进程无致命错误。
 * 不触发任何 BOSS 直聘登录 / 开聊逻辑。
 */
test.describe('应用启动冒烟', () => {
  test('主窗口出现并渲染引导页，主进程存活', async ({ electronApp, mainWindow }) => {
    // 收集渲染进程未捕获异常，用于断言无致命错误
    const pageErrors: string[] = []
    mainWindow.on('pageerror', (err) => pageErrors.push(String(err)))

    // 主进程存活：能取到 app 版本号
    const appVersion = await electronApp.evaluate(async ({ app }) => app.getVersion())
    expect(appVersion, 'app.getVersion() 应返回版本号').toBeTruthy()

    // 渲染进程：Vue 应用根节点存在
    await expect(mainWindow.locator('#app')).toBeAttached()

    // 引导启动页文案可见（BootstrapSplash），代表渲染完成
    await expect(mainWindow.getByText('愿你薪想事成')).toBeVisible()
    // 启动状态页会等守护进程真实就绪后再进入主界面
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })

    // 主窗口在主进程侧确实创建且可见。
    // 窗口以 show:false 创建、在 ready-to-show 时才 show，故用 poll 等待其变为可见。
    await expect
      .poll(
        async () =>
          electronApp.evaluate(async ({ BrowserWindow }) =>
            BrowserWindow.getAllWindows().some((w) => w.isVisible())
          ),
        { message: '应至少有一个可见窗口', timeout: 15_000 }
      )
      .toBe(true)

    // 无渲染进程未捕获异常
    expect(pageErrors, `渲染进程存在未捕获异常：\n${pageErrors.join('\n')}`).toEqual([])
  })

  test('守护进程以 ELECTRON_RUN_AS_NODE 模式启动，命令行指向守护进程包入口', async ({
    runtimeDir,
    electronApp
  }) => {
    const lock = await waitForDaemonReady(runtimeDir)
    const commandLine = readProcessCommandLine(lock.pid)
    expect(commandLine, '应能读到守护进程命令行').toBeTruthy()

    const normalized = commandLine!.replace(/\\/g, '/').toLowerCase()
    // Node 模式：应用 exe + 守护进程入口脚本；若退回 Electron 主进程则会出现
    // --mode=launchDaemon，且没有这个入口路径
    expect(normalized).toContain('node_modules/@geekgeekrun/daemon/dist/index.js')
    expect(normalized).not.toContain('--mode=launchdaemon')

    // 版本号由界面注入：锁文件与 app.getVersion() 必须一致
    const appVersion = await electronApp.evaluate(async ({ app }) => app.getVersion())
    expect(lock.version).toBe(appVersion)
  })
})

import { isUiAssistantMode } from '@geekgeekrun/protocol/ui-modes.mjs'
import { parseModeFromArgv } from '../features/second-instance'

/**
 * macOS 上哪些进程该有 Dock 图标。
 *
 * 规则（用户拍板）：**没有界面的进程不应出现在 Dock 里；一旦它创建了窗口或对话框，才展示图标，
 * 窗口都关了再藏起来。**
 *
 * 此前只有两个「用户入口」模式和依赖下载流程各自调了一次 `app.dock?.hide()`；
 * 守护进程、两个任务 worker、登录页 / 手动逛的外壳进程都没处理——于是每起一个就在 Dock 里冒一个
 * Electron 图标。而且是零散的、靠记性的：新增一个无界面的 mode，就会再冒一个。
 *
 * ## 哪些算「有界面」
 *
 * - 没有 `--mode`：设置主窗口；
 * - `UI_ASSISTANT_MODES` 里的：五个助手 + 消息框，由守护进程按需派生的**独立进程**。
 *
 * **其余一律无界面。** 判据与守护进程校验界面请求用的是同一份清单（protocol 包），
 * 不另立一份——新增一个无界面的 mode 自动被藏起来，新增一个界面 mode 本来就必须登记在那份清单里。
 *
 * ## 为什么还要「创建窗口时再显示」
 *
 * 这条是兜底，保证上面的清单即使判错，用户也不会遇到「有窗口却没有图标」。
 * 目前所有无界面流程都不自己建窗：需要界面时它们请守护进程另起一个独立的界面进程，
 * 那个进程自带 Dock 图标——所以 worker 在等助手时**不该**自己也显示图标（旧代码里
 * `cookie-invalid-handle-plugin` 就这么做了，那是助手还在 worker 进程内建窗时代的遗留）。
 *
 * ## 实测过的几件事（macOS，Electron）
 *
 * 用 `lsappinfo` 每 15ms 取一次该进程的 ApplicationType（Foreground = 有 Dock 图标，
 * UIElement = 没有）：
 *
 * | 做法 | 图标存在的时间 |
 * |---|---|
 * | 不处理 | 一直在 |
 * | `app.dock.hide()` 放在脚本最顶部 | 约 65–95ms 后消失 |
 * | `app.setActivationPolicy('accessory')` 最顶部 | 约 60ms 后消失 |
 * | `app.dock.hide()` 放在 `ready` 之后 | 约 130ms 后消失 |
 *
 * 在**真实构建产物**上（`--mode=launchDaemon`，隔离的运行时目录）复测：
`Foreground@101ms → UIElement@230ms`，之后一直是 UIElement——图标存在约 130ms，比最小脚本长，
因为主 bundle 的加载在它之前。

所以：（1）必须尽早，越晚闪得越久，入口里把它作为**最先**执行的模块之一；
 * （2）**无法完全消除那一下闪烁**——进程在 JS 跑起来之前就已向系统登记为前台应用。
 * 要彻底没有，得在 Info.plist 里设 `LSUIElement`，但那对整个应用生效，界面进程就得反过来
 * 自己 `dock.show()`，是打包层面的改动，这里不做。
 *
 * 「`hide` → 创建窗口时 `show` → 最后一个窗口关闭后再 `hide`」整套流程也实测走通了
 * （UIElement → Foreground → UIElement）。
 */

/** 该 mode 对应的进程是否没有界面。`null` = 没有 `--mode` = 设置主窗口 */
export function isHeadlessMode(mode: string | null): boolean {
  if (mode === null) {
    return false
  }
  return !isUiAssistantMode(mode)
}

/** 只用到 Electron `app` / `BrowserWindow` 的这几个方面，便于测试时换成替身 */
export interface DockWindow {
  once(event: 'closed', listener: () => void): unknown
}

export interface DockApp {
  dock?: {
    hide(): void
    show(): Promise<void> | void
  }
  on(
    event: 'browser-window-created',
    listener: (event: unknown, window: DockWindow) => void
  ): unknown
}

export interface ApplyDockPolicyOptions {
  app: DockApp
  argv: string[]
  /** 当前还开着几个窗口 */
  countWindows: () => number
  platform?: NodeJS.Platform
}

/**
 * 按进程类型处置 Dock 图标。
 *
 * @returns 是否把它当作无界面进程处理了（非 macOS 或有界面的进程返回 false）
 */
export function applyDockPolicy(options: ApplyDockPolicyOptions): boolean {
  const { app, argv, countWindows, platform = process.platform } = options
  if (platform !== 'darwin') {
    return false
  }
  if (!isHeadlessMode(parseModeFromArgv(argv))) {
    return false
  }

  app.dock?.hide()

  // 兜底：无界面的进程一旦建了窗口，就必须让用户看得见它——先显示图标，窗口都关了再藏起来
  app.on('browser-window-created', (_event, window) => {
    void Promise.resolve(app.dock?.show()).catch(() => {
      // 显示失败不该影响窗口本身
    })
    window.once('closed', () => {
      if (countWindows() === 0) {
        app.dock?.hide()
      }
    })
  })
  return true
}

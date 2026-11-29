import { ipcMain, shell, app, dialog, BrowserWindow } from 'electron'
import { getReLaunchEntryArgs } from '../../../utils/relaunch-args'
import path from 'path'
import * as childProcess from 'node:child_process'
import {
  readConfigFile,
  readStorageFile,
  storageFilePath
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { ChildProcess } from 'child_process'
import * as JSONStream from 'JSONStream'
import { checkCookieListFormat } from '../../../../common/utils/cookie'
import {
  getAnyAvailablePuppeteerExecutable,
  resolveChromiumBrowser
} from '../../DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index'
import { mainWindow } from '../../../window/mainWindow'
import { pipeWriteRegardlessError } from '../../utils/pipe'
import { WriteStream } from 'node:fs'
// eslint-disable-next-line vue/prefer-import-from-vue
import { hasOwn } from '@vue/shared'
import { createLlmConfigWindow, llmConfigWindow } from '../../../window/llmConfigWindow'
import { createResumeEditorWindow, resumeEditorWindow } from '../../../window/resumeEditorWindow'
import { registerResumeEditorFetchIpc } from '../../../features/resumeEditor/ipc'
import { getValidTemplate } from '../../READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation'
import {
  defaultPromptMap,
  writeDefaultAutoRemindPrompt
} from '../../READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation'
import {
  checkIsResumeContentValid,
  resumeContentEnoughDetect
} from '../../../../common/utils/resume'
import { createReadNoReplyReminderLlmMockWindow } from '../../../window/readNoReplyReminderLlmMockWindow'
import { checkUpdateForUi } from '../../../features/updater'
import { daemonEE, sendToDaemon } from '../connect-to-daemon'
import { ensureDaemonReady } from '../launch-daemon'
import { runCommon } from '../../../features/run-common'
import { readDaemonEndpoint } from '../../../features/daemon-endpoint'
import { loginWithCookieAssistant } from '../../../features/login-with-cookie-assistant'
import { configWithBrowserAssistant } from '../../../features/config-with-browser-assistant'
import {
  createFirstLaunchNoticeApproveFlag,
  isFirstLaunchNoticeApproveFlagExist,
  waitForUserApproveAgreement
} from '../../../features/first-launch-notice-window'
import { getLastUsedAndAvailableBrowser } from '../../DOWNLOAD_DEPENDENCIES/utils/browser-history'
import { writeConfig } from '../../../features/config-store'
import { buildBossConfigFromPayload } from '../../../features/boss-config-from-ui'
import {
  clearSimulationRunState,
  isMockPreviewSupported,
  isSimulationWorkerRunning,
  notifySimulationWorkerExited,
  openMockPreviewWindow,
  startMockSimulation,
  updateMockPreviewConfig
} from '../../../features/mock-preview'

export default function initIpc() {
  ipcMain.handle('save-config-file-from-ui', async (ev, payload) => {
    payload = JSON.parse(payload)

    const promiseArr: Array<Promise<unknown>> = []

    const dingtalkConfig = readConfigFile('dingtalk.json')
    if (hasOwn(payload, 'dingtalkRobotAccessToken')) {
      dingtalkConfig.groupRobotAccessToken = payload.dingtalkRobotAccessToken
    }
    promiseArr.push(writeConfig('dingtalk.json', dingtalkConfig))

    const bossConfig = buildBossConfigFromPayload(payload)

    promiseArr.push(writeConfig('boss.json', bossConfig))

    return await Promise.all(promiseArr)
  })

  ipcMain.handle('run-geek-auto-start-chat-with-boss', async (ev) => {
    const mode = 'geekAutoStartWithBossMain'
    // `isAlreadyRunning` 必须一路带到渲染层。此前它在这里被丢掉：
    // 已有同名任务在跑时 runCommon **什么也不启动**就返回，而界面照旧弹出
    // 「正在运行中」的遮罩、步骤停在第一步——用户看到的是「点了没反应」。
    const { runRecordId, isAlreadyRunning } = await runCommon({ mode })
    // 真正启动了真实开聊：这次运行与模拟运行无关，清掉可能残留的模拟运行状态。
    // 已有同名任务在跑时不能清——那个任务可能正是模拟运行。
    if (!isAlreadyRunning) clearSimulationRunState()
    daemonEE.on('message', function handler(message) {
      if (message.workerId !== mode) {
        return
      }
      if (message.type === 'worker-exited') {
        mainWindow?.webContents.send('worker-exited', message)
      }
    })
    return { runRecordId, isAlreadyRunning: !!isAlreadyRunning }
  })

  ipcMain.handle('mock-preview:supported', () => isMockPreviewSupported())

  ipcMain.handle('mock-preview:open', async (_ev, payload, options) => {
    await openMockPreviewWindow(JSON.parse(payload), options ?? {})
  })

  ipcMain.handle('mock-preview:update-config', async (_ev, payload) => {
    return updateMockPreviewConfig(JSON.parse(payload))
  })

  ipcMain.handle('simulate-geek-auto-start-chat-with-boss', async (_ev, payload) => {
    const mode = 'geekAutoStartWithBossMain'
    const { runRecordId, isAlreadyRunning } = await startMockSimulation(JSON.parse(payload))
    daemonEE.on('message', function handler(message) {
      if (message.workerId !== mode) {
        return
      }
      if (message.type === 'worker-exited') {
        // 真实开聊与模拟运行共用同一个 workerId，只有这里知道退出的是不是
        // 模拟运行。先把结论带上再清状态，否则渲染层会把真实运行的结束也
        // 当成「模拟运行结束」来提示。
        const isSimulation = isSimulationWorkerRunning()
        notifySimulationWorkerExited(message)
        mainWindow?.webContents.send('worker-exited', { ...message, isSimulation })
      }
    })
    return { runRecordId, isAlreadyRunning: !!isAlreadyRunning }
  })

  ipcMain.handle('run-read-no-reply-auto-reminder', async () => {
    const mode = 'readNoReplyAutoReminderMain'
    // `isAlreadyRunning` 必须一路带到渲染层。此前它在这里被丢掉：
    // 已有同名任务在跑时 runCommon **什么也不启动**就返回，而界面照旧弹出
    // 「正在运行中」的遮罩、步骤停在第一步——用户看到的是「点了没反应」。
    const { runRecordId, isAlreadyRunning } = await runCommon({ mode })
    daemonEE.on('message', function handler(message) {
      if (message.workerId !== mode) {
        return
      }
      if (message.type === 'worker-exited') {
        mainWindow?.webContents.send('worker-exited', message)
      }
    })
    return { runRecordId, isAlreadyRunning: !!isAlreadyRunning }
  })

  ipcMain.handle('stop-geek-auto-start-chat-with-boss', async () => {
    mainWindow?.webContents.send('geek-auto-start-chat-with-boss-stopping')
    const p = new Promise((resolve) => {
      daemonEE.on('message', function handler(message) {
        if (message.workerId !== 'geekAutoStartWithBossMain') {
          return
        }
        if (message.type === 'worker-exited') {
          daemonEE.off('message', handler)
          resolve(undefined)
        }
      })
    })
    await sendToDaemon(
      {
        type: 'stop-worker',
        workerId: 'geekAutoStartWithBossMain'
      },
      {
        needCallback: true
      }
    )

    await p
    mainWindow?.webContents.send('geek-auto-start-chat-with-boss-stopped')
  })

  ipcMain.handle('stop-read-no-reply-auto-reminder', async () => {
    mainWindow?.webContents.send('read-no-reply-auto-reminder-stopping')
    const p = new Promise((resolve) => {
      daemonEE.on('message', function handler(message) {
        if (message.workerId !== 'readNoReplyAutoReminderMain') {
          return
        }
        if (message.type === 'worker-exited') {
          daemonEE.off('message', handler)
          resolve(undefined)
        }
      })
    })
    await sendToDaemon(
      {
        type: 'stop-worker',
        workerId: 'readNoReplyAutoReminderMain'
      },
      {
        needCallback: true
      }
    )

    await p
    mainWindow?.webContents.send('read-no-reply-auto-reminder-stopped')
  })

  ipcMain.handle('get-task-manager-list', async () => {
    // 渲染层每 2s 轮询一次：顺带当作守护进程心跳，崩了就在后台重新拉起
    try {
      await ensureDaemonReady()
    } catch (err) {
      console.error('[get-task-manager-list] 守护进程不可用：', err)
      return { workers: [] }
    }
    const result = await sendToDaemon(
      {
        type: 'get-status'
      },
      {
        needCallback: true
      }
    )
    return result
  })

  // IPC处理：停止工具进程
  ipcMain.handle('stop-task', async (_, workerId) => {
    await sendToDaemon(
      {
        type: 'stop-worker',
        workerId
      },
      {
        needCallback: true
      }
    )
  })

  ipcMain.handle('check-boss-zhipin-cookie-file', () => {
    const cookies = readStorageFile('boss-cookies.json')
    return checkCookieListFormat(cookies)
  })

  /**
   * 读取守护进程锁文件，返回 endpoint + token。
   *
   * 渲染层**不自己读锁文件**（浏览器里根本没有），由主进程代为读取——
   * 这是 design D2 的核心约束。渲染层每次需要发请求时调用一次，
   * 因为守护进程重启后端口和令牌都会变，preload 的一次性注入会拿到旧值。
   *
   * 返回 null 表示守护进程不可用（锁文件不存在 / 损坏，或探活与重新拉起都失败）。
   */
  ipcMain.handle('get-daemon-endpoint', async () => {
    try {
      // 守护进程可能已被强杀 / 崩溃，锁文件却还在：先探活，必要时重新拉起
      await ensureDaemonReady()
    } catch (err) {
      console.error('[get-daemon-endpoint] 守护进程不可用：', err)
      return null
    }
    return readDaemonEndpoint()
  })

  let subProcessOfOpenBossSiteDefer: null | PromiseWithResolvers<ChildProcess> = null
  let subProcessOfOpenBossSite: null | ChildProcess = null
  ipcMain.handle('open-site-with-boss-cookie', async (ev, data) => {
    const url = data.url
    if (
      !subProcessOfOpenBossSiteDefer ||
      !subProcessOfOpenBossSite ||
      subProcessOfOpenBossSite.killed
    ) {
      subProcessOfOpenBossSiteDefer = Promise.withResolvers()
      let puppeteerExecutable = await resolveChromiumBrowser()
      if (!puppeteerExecutable) {
        try {
          const parent = BrowserWindow.fromWebContents(ev.sender) || undefined
          await configWithBrowserAssistant({
            autoFind: true,
            windowOption: {
              parent,
              modal: !!parent,
              show: true
            }
          })
          puppeteerExecutable = await resolveChromiumBrowser()
        } catch (error) {
          //
        }
      }
      if (!puppeteerExecutable) {
        await dialog.showMessageBox({
          type: `error`,
          message: `未找到可用的浏览器`,
          detail: `请重新运行本程序，按照提示安装、配置浏览器`
        })
        return
      }
      // 子进程（launchBossSite）已迁到 Playwright，它自己经 getLastUsedAndAvailableBrowser()
      // 取 executablePath —— Playwright 不读 PUPPETEER_EXECUTABLE_PATH，故不再注入该环境变量。
      // 上面的解析仍需保留：它负责在记录缺失时拉起浏览器助手并落盘，子进程据此读到路径。
      const subProcessEnv = {
        ...process.env
      }
      subProcessOfOpenBossSite = childProcess.spawn(
        process.argv[0],
        [...getReLaunchEntryArgs(), `--mode=launchBossSite`],
        {
          env: subProcessEnv,
          stdio: ['inherit', 'inherit', 'inherit', 'pipe']
        }
      )
      subProcessOfOpenBossSite.once('exit', () => {
        subProcessOfOpenBossSiteDefer = null
      })
      subProcessOfOpenBossSite.stdio[3]!.pipe(JSONStream.parse()).on(
        'data',
        async function handler(data) {
          switch (data?.type) {
            case 'SUB_PROCESS_OF_OPEN_BOSS_SITE_READY': {
              subProcessOfOpenBossSiteDefer!.resolve(subProcessOfOpenBossSite as ChildProcess)
              break
            }
            case 'SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED': {
              try {
                subProcessOfOpenBossSite &&
                  !subProcessOfOpenBossSite.killed &&
                  subProcessOfOpenBossSite.pid &&
                  process.kill(subProcessOfOpenBossSite.pid)
              } catch {
                //
              } finally {
                subProcessOfOpenBossSiteDefer = null
                subProcessOfOpenBossSite = null
              }
              break
            }
          }
        }
      )
    }

    await subProcessOfOpenBossSiteDefer.promise

    pipeWriteRegardlessError(
      subProcessOfOpenBossSite!.stdio[3]! as WriteStream,
      JSON.stringify({
        type: 'NEW_WINDOW',
        url: url ?? 'about:blank'
      })
    )
  })

  ipcMain.handle('llm-config', async () => {
    // save-llm-config / close-llm-config 由 createLlmConfigWindow 内部幂等注册。
    const defer = Promise.withResolvers()
    let saved = false
    createLlmConfigWindow({
      parent: mainWindow!,
      modal: true,
      show: true,
      onSaved: () => {
        saved = true
        defer.resolve()
      }
    })
    llmConfigWindow?.once('closed', () => {
      if (!saved) defer.reject(new Error('cancel'))
    })
    return defer.promise
  })

  // 「已读不回」页挂载时就要读简历，此时编辑器窗口可能从未打开过。
  // 该通道必须与窗口生命周期解耦，在设置窗口启动注册阶段就挂上。
  registerResumeEditorFetchIpc()

  ipcMain.handle('resume-edit', async () => {
    // save-resume-content / close-resume-editor 由 createResumeEditorWindow 内部幂等注册；
    // fetch-resume-content 已在上面按进程级通道注册。
    const defer = Promise.withResolvers()
    let saved = false
    createResumeEditorWindow({
      parent: mainWindow!,
      modal: true,
      show: true,
      onSaved: () => {
        saved = true
        defer.resolve()
      }
    })
    resumeEditorWindow?.once('closed', () => {
      if (!saved) defer.reject(new Error('cancel'))
    })

    return defer.promise
  })
  ipcMain.on('no-reply-reminder-prompt-edit', async (_, { type }) => {
    const template = await readStorageFile(defaultPromptMap[type].fileName, {
      isJson: false
    })
    if (!template) {
      await writeDefaultAutoRemindPrompt({ type })
    }
    const filePath = path.join(storageFilePath, defaultPromptMap[type].fileName)
    shell.openPath(filePath)
  })
  ipcMain.handle('check-if-auto-remind-prompt-valid', async (_, { type }) => {
    await getValidTemplate({ type })
  })
  ipcMain.handle('check-is-resume-content-valid', async () => {
    const res = (await readConfigFile('resumes.json'))?.[0]
    return checkIsResumeContentValid(res)
  })
  ipcMain.handle('resume-content-enough-detect', async () => {
    const res = (await readConfigFile('resumes.json'))?.[0]
    return resumeContentEnoughDetect(res)
  })
  ipcMain.handle('overwrite-auto-remind-prompt-with-default', async (_, { type }) => {
    await writeDefaultAutoRemindPrompt({ type })
  })
  ipcMain.handle('check-if-llm-config-list-valid', async () => {
    const llmConfigList = await readConfigFile('llm.json')
    if (!Array.isArray(llmConfigList) || !llmConfigList?.length) {
      throw new Error('CANNOT_FIND_VALID_CONFIG')
    }
    if (llmConfigList.some((it) => !/^http(s)?:\/\//.test(it.providerCompleteApiUrl))) {
      throw new Error('CANNOT_FIND_VALID_CONFIG')
    }
    if (llmConfigList.length > 1) {
      const firstEnabledModel = llmConfigList.find((it) => it.enabled)
      if (!firstEnabledModel) {
        throw new Error('CANNOT_FIND_VALID_CONFIG')
      }
    }
  })
  ipcMain.on('test-llm-config-effect', (_, { autoReminderConfig } = {}) => {
    // request-llm-for-test / get-llm-config-for-test / close-read-no-reply-reminder-llm-mock-window
    // 由 createReadNoReplyReminderLlmMockWindow 内部幂等注册。
    createReadNoReplyReminderLlmMockWindow(
      {
        parent: mainWindow!,
        modal: true,
        show: true
      },
      {
        autoReminderConfig
      }
    )
  })
  ipcMain.handle('check-update', async () => {
    const newRelease = await checkUpdateForUi()
    return newRelease
  })
  ipcMain.handle('login-with-cookie-assistant', async () => {
    return await loginWithCookieAssistant({
      windowOption: {
        parent: mainWindow!,
        modal: true,
        show: true
      }
    })
  })
  ipcMain.handle('config-with-browser-assistant', async () => {
    return await configWithBrowserAssistant({
      windowOption: {
        parent: mainWindow!,
        modal: true,
        show: true
      }
    })
  })

  ipcMain.handle('pre-enter-setting-ui', async () => {
    if (!isFirstLaunchNoticeApproveFlagExist()) {
      try {
        await waitForUserApproveAgreement({
          windowOption: {
            parent: mainWindow!,
            modal: true,
            show: true
          }
        })
        createFirstLaunchNoticeApproveFlag()
      } catch {
        app.exit(0)
        return
      }
    }
    const puppeteerExecutable = await getAnyAvailablePuppeteerExecutable()
    if (!puppeteerExecutable) {
      const lastBrowser = await getLastUsedAndAvailableBrowser()
      if (!lastBrowser) {
        try {
          await configWithBrowserAssistant({
            windowOption: {
              parent: mainWindow!,
              modal: true,
              show: true
            },
            autoFind: true
          })
        } catch (err) {
          void err
        }
      }
    }
  })
  ipcMain.handle('exit-app-immediately', () => {
    app.exit(0)
  })
}

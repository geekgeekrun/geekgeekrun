import { deferred, type Deferred } from '../../../../common/utils/deferred'
import { sendToast } from '../../../utils/toast'
import { ipcMain, shell, app, dialog, BrowserWindow } from 'electron'
import { initUxIpc } from '../../../features/ux-config'
import {
  keepAutoReminderSecrets,
  redactLlmConfigList,
  restoreLlmSecrets
} from '../../../features/config-secrets'
import { modelPair, validModels } from '../../../../common/model-config.mjs'
import { startJobStatusPoll, JOB_STATUS_POLL_MODE } from '../../../features/job-status-poll'
import { JOB_STATUS_POLL_LAST_RUN_FILE } from '../../../features/job-hire-status'
import { checkBossLoginStatus } from '../../../features/boss-login-check'
import { readGlobalRunPolicy, saveGlobalRunPolicy, dailyQuotaInfo, addDailyQuota, acknowledgeDailyPending } from '../../../features/run-policy'
import { listScheduledRuns, scheduleJobRun, cancelScheduledRun } from '../../../features/scheduled-runs'
import { cleanupLogs, logDirPath } from '../../../utils/overrideConsole'
import {
  LOG_LEVELS,
  LOG_LEVEL_LABELS,
  LOG_RETENTION_RANGE,
  LOG_SETTINGS_FILE,
  readLogSettings
} from '../../../../common/log-settings.mjs'
import {
  changeDataLocation,
  getDataLocationInfo,
  relaunchApp
} from '../../../features/data-location'
import {
  getDbBackupInfo,
  runDbBackup,
  saveDbBackupSettings,
  scheduleDbRestore
} from '../../../features/db-backup'
import {
  JOB_STATUS_POLL_INTERVAL_HOURS,
  JOB_STATUS_POLL_SETTINGS_FILE,
  readJobStatusPollSettings,
  RUN_PACE_FILE,
  readRunPace,
  runPaceFromBossConfig
} from '@geekgeekrun/geek-auto-start-chat-with-boss/run-settings.mjs'
import path from 'path'
import * as childProcess from 'node:child_process'
import {
  readConfigFile,
  writeConfigFile,
  readStorageFile,
  writeStorageFile,
  storageFilePath
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { ChildProcess } from 'child_process'
import * as JSONStream from 'JSONStream'
import { checkCookieListFormat } from '../../../../common/utils/cookie'
import { getAnyAvailablePuppeteerExecutable } from '../../DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index'
import { mainWindow } from '../../../window/mainWindow'
import { openZhijueAiWindow } from '../../../window/zhijueAiWindow'
import {
  getJobHistoryByEncryptId,
  queryRunData,
  queryAllRunData,
  getRunDataDistinctValues,
  getRunDataStats,
  getJobSummary,
  getJobRunComparison,
  listComparableBaselineRuns,
  deleteRunData,
  importRunData,
  listFavoriteFolders,
  createFavoriteFolder,
  renameFavoriteFolder,
  deleteFavoriteFolder,
  addFavoriteJobs,
  saveRunConfigSnapshot,
  getRunConfigSnapshot
} from '../utils/db/index'
import { pipeWriteRegardlessError } from '../../utils/pipe'
import fs, { WriteStream } from 'node:fs'
import { writeFileAtomic } from '@geekgeekrun/utils/atomic-json.mjs'
import { randomUUID } from 'node:crypto'
import {
  discardAutoChatResume,
  markAutoChatRunTerminated,
  readAutoChatResume
} from '../../../features/task-resume'
// eslint-disable-next-line vue/prefer-import-from-vue
import { hasOwn } from '@vue/shared'
import { createLlmConfigWindow, llmConfigWindow } from '../../../window/llmConfigWindow'
import { createResumeEditorWindow, resumeEditorWindow } from '../../../window/resumeEditorWindow'
import {
  getValidTemplate,
  requestNewMessageContent
} from '../../READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation'
import {
  defaultPromptMap,
  writeDefaultAutoRemindPrompt
} from '../../READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation'
import {
  checkIsResumeContentValid,
  resumeContentEnoughDetect
} from '../../../../common/utils/resume'
import {
  createReadNoReplyReminderLlmMockWindow,
  readNoReplyReminderLlmMockWindow
} from '../../../window/readNoReplyReminderLlmMockWindow'
import { RequestSceneEnum } from '../../../features/llm-request-log'
import { initUpdateIpc } from '../../../features/updater'
import { daemonEE, sendToDaemon } from '../connect-to-daemon'
import { runCommon } from '../../../features/run-common'
import { loginWithCookieAssistant } from '../../../features/login-with-cookie-assistant'
import { configWithBrowserAssistant } from '../../../features/config-with-browser-assistant'
import {
  createFirstLaunchNoticeApproveFlag,
  isFirstLaunchNoticeApproveFlagExist,
  waitForUserApproveAgreement
} from '../../../features/first-launch-notice-window'
import { getLastUsedAndAvailableBrowser } from '../../DOWNLOAD_DEPENDENCIES/utils/browser-history'
import { waitForCommonJobConditionDone } from '../../../features/common-job-condition'
import { ensureConfigFileExist } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'

export default function initIpc() {
  initUxIpc()
  ipcMain.handle('open-zhijue-ai', async event => {
    if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
      throw new Error('无权打开职决 AI')
    }
    await openZhijueAiWindow()
  })
  ipcMain.handle('save-config-file-from-ui', async (_ev, payload) => {
    payload = JSON.parse(payload)
    ensureConfigFileExist()

    const promiseArr: Array<Promise<unknown>> = []

    const dingtalkConfig = readConfigFile('dingtalk.json')
    // the token is never sent to the page, so a blank value means "unchanged"
    if (hasOwn(payload, 'dingtalkRobotAccessToken') && payload.dingtalkRobotAccessToken) {
      dingtalkConfig.groupRobotAccessToken = payload.dingtalkRobotAccessToken
    }
    promiseArr.push(writeConfigFile('dingtalk.json', dingtalkConfig))

    const bossConfig = readConfigFile('boss.json')
    if (hasOwn(payload, 'anyCombineRecommendJobFilter')) {
      bossConfig.anyCombineRecommendJobFilter = payload.anyCombineRecommendJobFilter
    }
    delete bossConfig.expectJobRegExpStr
    if (hasOwn(payload, 'expectJobNameRegExpStr')) {
      bossConfig.expectJobNameRegExpStr = payload.expectJobNameRegExpStr
    }
    if (hasOwn(payload, 'expectJobTypeRegExpStr')) {
      bossConfig.expectJobTypeRegExpStr = payload.expectJobTypeRegExpStr
    }
    if (hasOwn(payload, 'expectJobDescRegExpStr')) {
      bossConfig.expectJobDescRegExpStr = payload.expectJobDescRegExpStr
    }
    if (hasOwn(payload, 'isPosterHrFilterEnabled')) {
      bossConfig.isPosterHrFilterEnabled = payload.isPosterHrFilterEnabled
    }
    if (hasOwn(payload, 'posterHrTitleRegExpStr')) {
      bossConfig.posterHrTitleRegExpStr = payload.posterHrTitleRegExpStr
    }
    if (hasOwn(payload, 'posterHrNotMatchStrategy')) {
      bossConfig.posterHrNotMatchStrategy = payload.posterHrNotMatchStrategy
    }
    if (hasOwn(payload, 'jobNotMatchStrategy')) {
      bossConfig.jobNotMatchStrategy = payload.jobNotMatchStrategy
    }
    if (hasOwn(payload, 'markAsNotActiveSelectedTimeRange')) {
      bossConfig.markAsNotActiveSelectedTimeRange = payload.markAsNotActiveSelectedTimeRange
    }
    if (hasOwn(payload, 'jobNotActiveStrategy')) {
      bossConfig.jobNotActiveStrategy = payload.jobNotActiveStrategy
    }
    if (hasOwn(payload, 'autoReminder')) {
      bossConfig.autoReminder = keepAutoReminderSecrets(
        payload.autoReminder,
        bossConfig.autoReminder
      )
    }

    // city
    if (hasOwn(payload, 'expectCityList')) {
      bossConfig.expectCityList = payload.expectCityList
    }
    if (hasOwn(payload, 'expectCityNotMatchStrategy')) {
      bossConfig.expectCityNotMatchStrategy = payload.expectCityNotMatchStrategy
    }
    if (hasOwn(payload, 'strategyScopeOptionWhenMarkJobCityNotMatch')) {
      bossConfig.strategyScopeOptionWhenMarkJobCityNotMatch =
        payload.strategyScopeOptionWhenMarkJobCityNotMatch
    }

    // salary
    if (hasOwn(payload, 'expectSalaryCalculateWay')) {
      bossConfig.expectSalaryCalculateWay = payload.expectSalaryCalculateWay
    }
    if (hasOwn(payload, 'expectSalaryNotMatchStrategy')) {
      bossConfig.expectSalaryNotMatchStrategy = payload.expectSalaryNotMatchStrategy
    }
    if (hasOwn(payload, 'strategyScopeOptionWhenMarkSalaryNotMatch')) {
      bossConfig.strategyScopeOptionWhenMarkSalaryNotMatch =
        payload.strategyScopeOptionWhenMarkSalaryNotMatch
    }
    if (hasOwn(payload, 'expectSalaryLow')) {
      bossConfig.expectSalaryLow = payload.expectSalaryLow
    }
    if (hasOwn(payload, 'expectSalaryHigh')) {
      bossConfig.expectSalaryHigh = payload.expectSalaryHigh
    }

    // work exp
    if (hasOwn(payload, 'expectWorkExpList')) {
      bossConfig.expectWorkExpList = payload.expectWorkExpList
    }
    if (hasOwn(payload, 'expectWorkExpNotMatchStrategy')) {
      bossConfig.expectWorkExpNotMatchStrategy = payload.expectWorkExpNotMatchStrategy
    }
    if (hasOwn(payload, 'strategyScopeOptionWhenMarkJobWorkExpNotMatch')) {
      bossConfig.strategyScopeOptionWhenMarkJobWorkExpNotMatch =
        payload.strategyScopeOptionWhenMarkJobWorkExpNotMatch
    }
    if (hasOwn(payload, 'jobDetailRegExpMatchLogic')) {
      bossConfig.jobDetailRegExpMatchLogic = payload.jobDetailRegExpMatchLogic
    }
    if (hasOwn(payload, 'isSkipEmptyConditionForCombineRecommendJobFilter')) {
      bossConfig.isSkipEmptyConditionForCombineRecommendJobFilter =
        payload.isSkipEmptyConditionForCombineRecommendJobFilter
    }
    if (hasOwn(payload, 'jobSourceList')) {
      bossConfig.jobSourceList = payload.jobSourceList
    }
    if (hasOwn(payload, 'combineRecommendJobFilterType')) {
      bossConfig.combineRecommendJobFilterType = payload.combineRecommendJobFilterType
    }
    if (hasOwn(payload, 'staticCombineRecommendJobFilterConditions')) {
      bossConfig.staticCombineRecommendJobFilterConditions =
        payload.staticCombineRecommendJobFilterConditions
    }
    if (hasOwn(payload, 'isSageTimeEnabled')) {
      bossConfig.isSageTimeEnabled = payload.isSageTimeEnabled
    }
    if (hasOwn(payload, 'sageTimeOpTimes')) {
      bossConfig.sageTimeOpTimes = payload.sageTimeOpTimes
    }
    if (hasOwn(payload, 'sageTimePauseMinute')) {
      bossConfig.sageTimePauseMinute = payload.sageTimePauseMinute
    }
    if (hasOwn(payload, 'blockCompanyNameRegExpStr')) {
      bossConfig.blockCompanyNameRegExpStr = payload.blockCompanyNameRegExpStr
    }
    if (hasOwn(payload, 'blockCompanyNameRegMatchStrategy')) {
      bossConfig.blockCompanyNameRegMatchStrategy = payload.blockCompanyNameRegMatchStrategy
    }
    if (hasOwn(payload, 'fieldsForUseCommonConfig')) {
      bossConfig.fieldsForUseCommonConfig = payload.fieldsForUseCommonConfig
    }

    promiseArr.push(writeConfigFile('boss.json', bossConfig))

    if (hasOwn(payload, 'expectCompanies')) {
      promiseArr.push(
        writeConfigFile('target-company-list.json', payload.expectCompanies?.split(',') ?? [])
      )
    }

    return await Promise.all(promiseArr)
  })

  // the paused 找岗位 run that 任务列表 → 恢复 goes on with (its progress feeds the dashboard)
  ipcMain.handle('get-auto-chat-resume', () => {
    const state = readAutoChatResume({ strict: true })
    if (!state) return null
    return {
      runRecordId: state.runRecordId,
      runMode: state.runMode,
      savedAt: state.savedAt,
      exitCode: state.exitCode,
      messageSendPending: state.messageSendPending,
      recoveryReason: state.recoveryReason,
      progress: state.progress ?? {}
    }
  })
  // 终止: stop the run for good; it then shows in the task history and can't be resumed
  ipcMain.handle('terminate-auto-chat', async () => {
    const workerId = 'geekAutoStartWithBossMain'
    const status = (await sendToDaemon({ type: 'get-status' }, { needCallback: true })) as
      | {
          workers?: { workerId: string; args?: string[] }[]
          queue?: { workerId: string; args?: string[] }[]
        }
      | undefined
    const running = status?.workers?.find((it) => it.workerId === workerId)
    const queued = status?.queue?.find((it) => it.workerId === workerId)
    // the run being terminated: the one running or queued, else the paused one
    const runRecordId =
      Number(
        (running ?? queued)?.args
          ?.find((a) => String(a).startsWith('--run-record-id='))
          ?.split('=')[1]
      ) || readAutoChatResume({ strict: true })?.runRecordId
    // first, so nothing written while the task exits can bring the run back
    markAutoChatRunTerminated(runRecordId)
    if (running || queued) {
      // the worker saves its state on exit, so remove it only after the exit
      const exited = running
        ? new Promise<void>((resolve) => {
            const timer = setTimeout(done, 20 * 1000)
            function done() {
              clearTimeout(timer)
              daemonEE.off('message', handler)
              resolve()
            }
            function handler(message) {
              if (message.workerId === workerId && message.type === 'worker-exited') done()
            }
            daemonEE.on('message', handler)
          })
        : Promise.resolve()
      await sendToDaemon({ type: 'stop-worker', workerId }, { needCallback: true })
      await exited
    }
    discardAutoChatResume()
  })
  ipcMain.handle(
    'run-geek-auto-start-chat-with-boss',
    async (_ev, options?: { resume?: boolean; runRecordId?: number }) => {
      const mode = 'geekAutoStartWithBossMain'
      let resumeRunRecordId: number | null = null
      const checkpoint = readAutoChatResume({ strict: true })
      if (options?.resume) {
        resumeRunRecordId = Number(checkpoint?.runRecordId) || null
        if (!resumeRunRecordId) throw new Error('没有可以恢复的找岗位任务')
        if (!Number.isSafeInteger(options.runRecordId) || options.runRecordId !== resumeRunRecordId)
          throw new Error('任务信息已更新，请重新加载后再继续。')
      }
      // runCommon validates account and quota before initializing a new checkpoint.
      // A failed preflight must leave the paused run available.
      const result = await runCommon({ mode, resumeRunRecordId })
      daemonEE.on('message', function handler(message) {
        if (message.workerId !== mode) {
          return
        }
        if (message.type === 'worker-exited') {
          daemonEE.off('message', handler)
          mainWindow?.webContents.send('worker-exited', message)
        }
      })
      // runRecordId plus whether it had to wait in the task queue
      return result
    }
  )

  // 任务详情 → 任务配置: the settings a run started with, saved by the renderer when the run begins
  ipcMain.handle(
    'save-run-config-snapshot',
    async (_ev, payload: { runRecordId: number; config: Record<string, unknown> }) => {
      const saved = await getRunConfigSnapshot({ runRecordId: payload.runRecordId }) as { actualConfig?: unknown } | null
      return saveRunConfigSnapshot({ ...payload, config: { ...payload.config, ...(saved?.actualConfig ? { actualConfig: saved.actualConfig } : {}) } })
    }
  )
  ipcMain.handle('get-run-config-snapshot', (_ev, payload: { runRecordId: number }) =>
    getRunConfigSnapshot(payload)
  )

  ipcMain.handle('run-read-no-reply-auto-reminder', async () => {
    const mode = 'readNoReplyAutoReminderMain'
    const result = await runCommon({ mode })
    daemonEE.on('message', function handler(message) {
      if (message.workerId !== mode) {
        return
      }
      if (message.type === 'worker-exited') {
        daemonEE.off('message', handler)
        mainWindow?.webContents.send('worker-exited', message)
      }
    })
    // runRecordId plus whether it had to wait in the task queue
    return result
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

  // ---- favourites ----
  ipcMain.handle('favorite-folders', () => listFavoriteFolders())
  ipcMain.handle('favorite-folder-create', (_, payload) => createFavoriteFolder(payload))
  ipcMain.handle('favorite-folder-rename', (_, payload) => renameFavoriteFolder(payload))
  ipcMain.handle('favorite-folder-delete', (_, payload) => deleteFavoriteFolder(payload))
  ipcMain.handle('favorite-jobs-add', (_, payload) => addFavoriteJobs(payload))

  // ---- job status polling ----
  ipcMain.handle('job-status-poll-info', () => ({
    settings: readJobStatusPollSettings(readStorageFile(JOB_STATUS_POLL_SETTINGS_FILE)),
    intervalOptions: JOB_STATUS_POLL_INTERVAL_HOURS,
    lastRun: readStorageFile(JOB_STATUS_POLL_LAST_RUN_FILE) || null
  }))
  ipcMain.handle('job-status-poll-save-settings', async (_, payload) => {
    const settings = readJobStatusPollSettings(payload)
    await writeStorageFile(JOB_STATUS_POLL_SETTINGS_FILE, settings)
    return settings
  })
  ipcMain.handle('run-job-status-poll', async () => {
    const result = await startJobStatusPoll()
    daemonEE.on('message', function handler(message) {
      if (message.workerId !== JOB_STATUS_POLL_MODE) return
      if (message.type === 'worker-exited') {
        daemonEE.off('message', handler)
        mainWindow?.webContents.send('worker-exited', message)
      }
    })
    return result
  })

  // ---- BOSS login check at start ----
  ipcMain.handle('boss-login-status', () => checkBossLoginStatus())

  // ---- data folder & database backups ----
  ipcMain.handle('choose-directory', async (_, { title, defaultPath } = {}) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title,
      defaultPath,
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle('open-folder', async (_, dir: string) => {
    const fs = await import('node:fs')
    // only folders; never launches files
    if (typeof dir !== 'string' || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory())
      throw new Error('文件夹不存在')
    const error = await shell.openPath(dir)
    if (error) throw new Error(error)
  })
  ipcMain.handle('data-location-info', () => getDataLocationInfo())
  ipcMain.handle('data-location-change', (_, payload) => changeDataLocation(payload))
  ipcMain.handle('app-relaunch', () => relaunchApp())
  // ---- 运行节奏 (设置 → 运行节奏), the single pace every 找岗位 run uses ----
  ipcMain.handle('run-pace-info', () => {
    const saved = readConfigFile(RUN_PACE_FILE)
    // until it is saved once, start from the pace boss.json already uses
    return saved ? readRunPace(saved) : runPaceFromBossConfig(readConfigFile('boss.json') ?? {})
  })
  ipcMain.handle('run-policy-info', () => readGlobalRunPolicy())
  ipcMain.handle('run-policy-save', (_, payload) => saveGlobalRunPolicy(payload))
  ipcMain.handle('daily-quota-info', () => dailyQuotaInfo())
  ipcMain.handle('daily-quota-add', (_, { amount, accountId, day }) => addDailyQuota(amount, accountId, day))
  ipcMain.handle('daily-quota-acknowledge', (_, { accountId, day, pendingCount }) => acknowledgeDailyPending(accountId, day, pendingCount))
  ipcMain.handle('scheduled-runs-list', () => listScheduledRuns())
  ipcMain.handle('scheduled-runs-create', (_, { at }) => scheduleJobRun(at))
  ipcMain.handle('scheduled-runs-cancel', (_, { id }) => cancelScheduledRun(id))
  ipcMain.handle('run-pace-save', async (_, payload) => {
    const pace = readRunPace(payload)
    await writeConfigFile(RUN_PACE_FILE, pace)
    return pace
  })
  ipcMain.handle('db-backup-info', () => getDbBackupInfo())
  // ---- log storage ----
  ipcMain.handle('log-settings-info', () => {
    fs.mkdirSync(logDirPath, { recursive: true })
    return {
      settings: readLogSettings(readConfigFile(LOG_SETTINGS_FILE)),
      levels: LOG_LEVELS.map((value) => ({ value, label: LOG_LEVEL_LABELS[value] })),
      dir: logDirPath,
      retentionRange: LOG_RETENTION_RANGE
    }
  })
  ipcMain.handle('log-settings-save', async (_, payload) => {
    const settings = readLogSettings(payload)
    // every process picks the change up within a few seconds
    await writeConfigFile(LOG_SETTINGS_FILE, settings)
    // a shorter retention applies right away
    cleanupLogs(settings.retentionDays)
    return settings
  })
  ipcMain.handle('db-backup-save-settings', (_, payload) => saveDbBackupSettings(payload))
  ipcMain.handle('db-backup-run', () => runDbBackup('manual'))
  ipcMain.handle('db-backup-restore', (_, { name }) => scheduleDbRestore(name))

  // the 任务列表 table (dataset taskRuns) is built from the daemon's current state
  const withTaskContext = async (payload) => {
    if (payload?.dataset !== 'taskRuns') return payload
    const status = (await sendToDaemon({ type: 'get-status' }, { needCallback: true })) as
      | {
          workers?: Record<string, unknown>[]
          queue?: Record<string, unknown>[]
          history?: object[]
        }
      | undefined
    // only what the table needs (no screenshots or runtime storage)
    const keep = ({
      workerId,
      args,
      uptime,
      yielding,
      position,
      queuedAt,
      reason
    }: Record<string, unknown>) => ({
      workerId,
      args,
      uptime,
      yielding,
      position,
      queuedAt,
      reason
    })
    return {
      ...payload,
      context: {
        workers: (status?.workers ?? []).map(keep),
        queue: (status?.queue ?? []).map(keep),
        history: status?.history ?? []
      }
    }
  }
  ipcMain.handle('run-data-query', async (_, payload) =>
    queryRunData(await withTaskContext(payload))
  )
  ipcMain.handle('run-data-query-all', async (_, payload) =>
    queryAllRunData(await withTaskContext(payload))
  )
  ipcMain.handle('run-data-distinct-values', async (_, payload) =>
    getRunDataDistinctValues(await withTaskContext(payload))
  )
  ipcMain.handle('run-data-stats', async (_, payload) =>
    getRunDataStats(await withTaskContext(payload))
  )
  ipcMain.handle('run-data-job-summary', (_, payload) => getJobSummary(payload))
  ipcMain.handle('run-data-job-comparison', (_, payload) => getJobRunComparison(payload))
  ipcMain.handle('run-data-job-comparison-baselines', (_, payload) => listComparableBaselineRuns(payload))
  ipcMain.handle('run-data-delete', (_, payload) => deleteRunData(payload))
  ipcMain.handle('run-data-import', (_, payload) => importRunData(payload))
  ipcMain.handle(
    'save-file-with-dialog',
    async (
      ev,
      {
        defaultPath,
        filters,
        content
      }: {
        defaultPath?: string
        filters?: Electron.FileFilter[]
        content: string | Uint8Array
      }
    ) => {
      const win = BrowserWindow.fromWebContents(ev.sender)
      const options = {
        defaultPath: path.join(app.getPath('downloads'), defaultPath ?? ''),
        filters
      }
      const { canceled, filePath } = win
        ? await dialog.showSaveDialog(win, options)
        : await dialog.showSaveDialog(options)
      if (canceled || !filePath) {
        return { canceled: true }
      }
      await writeFileAtomic(filePath, content)
      return { canceled: false, filePath }
    }
  )
  ipcMain.handle('show-item-in-folder', (_, filePath: string) => shell.showItemInFolder(filePath))

  let subProcessOfOpenBossSiteDefer: null | Deferred<ChildProcess> = null
  let subProcessOfOpenBossSite: null | ChildProcess = null
  // replies of the BOSS site process to GREET_JOB, by request id
  const greetJobResolvers = new Map<string, (result: Record<string, unknown>) => void>()
  // starts the BOSS site process (the 自己逛 browser) when needed; false = no usable browser
  async function ensureBossSite(ev: Electron.IpcMainInvokeEvent) {
    if (
      !subProcessOfOpenBossSiteDefer ||
      !subProcessOfOpenBossSite ||
      subProcessOfOpenBossSite.killed
    ) {
      subProcessOfOpenBossSiteDefer = deferred<ChildProcess>()
      let puppeteerExecutable = await getLastUsedAndAvailableBrowser()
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
          puppeteerExecutable = await getLastUsedAndAvailableBrowser()
        } catch (error) {
          //
        }
      }
      if (!puppeteerExecutable) {
        sendToast({
          type: 'error',
          title: '未找到可用的浏览器',
          message: '请在“设置 → 浏览器”中配置浏览器后重试'
        })
        return false
      }
      const subProcessEnv = {
        ...process.env,
        PUPPETEER_EXECUTABLE_PATH: puppeteerExecutable!.executablePath
      }
      subProcessOfOpenBossSite = childProcess.spawn(
        process.argv[0],
        process.env.NODE_ENV === 'development'
          ? [process.argv[1], `--mode=launchBossSite`]
          : [`--mode=launchBossSite`],
        {
          env: subProcessEnv,
          stdio: ['inherit', 'inherit', 'inherit', 'pipe']
        }
      )
      subProcessOfOpenBossSite.once('exit', () => {
        subProcessOfOpenBossSiteDefer = null
        for (const resolve of greetJobResolvers.values())
          resolve({ status: 'unconfirmed', message: '浏览器已关闭，请先在BOSS会话中核对' })
        greetJobResolvers.clear()
      })
      subProcessOfOpenBossSite.stdio[3]!.pipe(JSONStream.parse()).on(
        'data',
        async function handler(data) {
          switch (data?.type) {
            case 'GREET_JOB_RESULT': {
              greetJobResolvers.get(data.requestId)?.(data)
              greetJobResolvers.delete(data.requestId)
              break
            }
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

    await subProcessOfOpenBossSiteDefer!.promise
    return true
  }
  ipcMain.handle('open-site-with-boss-cookie', async (ev, data) => {
    if (!(await ensureBossSite(ev))) return
    pipeWriteRegardlessError(
      subProcessOfOpenBossSite!.stdio[3]! as WriteStream,
      JSON.stringify({
        type: 'NEW_WINDOW',
        url: data.url ?? 'about:blank'
      })
    )
  })
  // 资料库 → 打招呼: press 立即沟通 on the job page in the BOSS browser (see LAUNCH_BOSS_SITE)
  ipcMain.handle('greet-job-manually', async (ev, { encryptJobId }: { encryptJobId: string }) => {
    if (!encryptJobId) return { status: 'failed', message: '缺少职位ID' }
    if (!(await ensureBossSite(ev))) return { status: 'failed', message: '未找到可用的浏览器' }
    const requestId = randomUUID()
    const result = new Promise<Record<string, unknown>>((resolve) => {
      greetJobResolvers.set(requestId, resolve)
      setTimeout(() => {
        if (greetJobResolvers.delete(requestId))
          resolve({ status: 'unconfirmed', message: '等待BOSS页面超时，请先在会话中核对' })
      }, 90 * 1000)
    })
    pipeWriteRegardlessError(
      subProcessOfOpenBossSite!.stdio[3]! as WriteStream,
      JSON.stringify({ type: 'GREET_JOB', encryptJobId, requestId })
    )
    return await result
  })

  ipcMain.handle('get-job-history-by-encrypt-id', async (_, encryptJobId) => {
    return await getJobHistoryByEncryptId(encryptJobId)
  })

  ipcMain.handle('llm-config', async () => {
    createLlmConfigWindow({
      parent: mainWindow!,
      modal: true,
      show: true
    })
    const defer = deferred<void>()
    async function saveLlmConfigHandler(_, configToSave) {
      // the page only sees blanked keys; keep the saved ones it didn't replace
      await writeConfigFile('llm.json', restoreLlmSecrets(configToSave, readConfigFile('llm.json')))
      defer.resolve()
      ipcMain.removeHandler('save-llm-config')
      llmConfigWindow?.close()
    }
    ipcMain.handle('save-llm-config', saveLlmConfigHandler)
    llmConfigWindow?.once('closed', () => {
      ipcMain.removeHandler('save-llm-config')
      defer.reject(new Error('cancel'))
    })
    return defer.promise
  })
  ipcMain.on('close-llm-config', () => llmConfigWindow?.close())

  ipcMain.handle('resume-edit', async () => {
    createResumeEditorWindow({
      parent: mainWindow!,
      modal: true,
      show: true
    })
    const defer = deferred<void>()
    async function saveResumeHandler(_, resumeContent) {
      await writeConfigFile('resumes.json', [
        {
          name: '默认简历',
          updateTime: Number(new Date()),
          content: resumeContent
        }
      ])
      defer.resolve()
      resumeEditorWindow?.close()
    }
    ipcMain.removeHandler('save-resume-content')
    ipcMain.handle('save-resume-content', saveResumeHandler)
    resumeEditorWindow?.once('closed', () => {
      ipcMain.removeHandler('save-resume-content')
      defer.reject(new Error('cancel'))
    })

    return defer.promise
  })
  ipcMain.handle('fetch-resume-content', async () => {
    const res = (await readConfigFile('resumes.json'))?.[0]
    return res?.content ?? null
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
  ipcMain.on('close-resume-editor', () => resumeEditorWindow?.close())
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
    const error = validModels(modelPair(llmConfigList))
    if (error) throw new Error(error)
  })
  ipcMain.on('test-llm-config-effect', (_, { autoReminderConfig } = {}) => {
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
    async function requestLlm(_, requestPayload) {
      return await requestNewMessageContent(requestPayload.messageList, {
        requestScene: RequestSceneEnum.testing,
        llmConfigIdForPick: requestPayload.llmConfigIdForPick ?? null
      })
    }
    ipcMain.handle('request-llm-for-test', requestLlm)
    readNoReplyReminderLlmMockWindow?.once('closed', () => {
      ipcMain.removeHandler('request-llm-for-test')
    })
    async function getLlmConfigList() {
      return redactLlmConfigList(await readConfigFile('llm.json'))
    }
    ipcMain.handle('get-llm-config-for-test', getLlmConfigList)
    readNoReplyReminderLlmMockWindow?.once('closed', () => {
      ipcMain.removeHandler('get-llm-config-for-test')
    })
  })
  ipcMain.on('close-read-no-reply-reminder-llm-mock-window', () => {
    readNoReplyReminderLlmMockWindow?.close()
  })
  initUpdateIpc()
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
  ipcMain.handle('common-job-condition-config', async () => {
    await waitForCommonJobConditionDone()
    mainWindow?.webContents.send('common-job-condition-config-updated', {
      config: await readConfigFile('common-job-condition-config.json')
    })
  })

  ipcMain.handle('exit-app-immediately', () => {
    app.exit(0)
  })
}

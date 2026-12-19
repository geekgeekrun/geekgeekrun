import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { app, BrowserWindow, ipcMain } from 'electron'
import type { BrowserInfo } from '../../flow/DOWNLOAD_DEPENDENCIES/utils/browser-history'
import {
  getLastUsedAndAvailableBrowser,
  saveLastUsedAndAvailableBrowserInfo
} from '../../flow/DOWNLOAD_DEPENDENCIES/utils/browser-history'
import { resolveChromiumBrowser } from '../../flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable'
import { openBrowserDownloadWindow } from '../open-browser-download-window'
import { loginWithCookieAssistant } from '../login-with-cookie-assistant'
import { createLlmConfigWindow } from '../llmConfig/window'
import { testLlmConnection } from '../llmConfig/test-connection'
import { readConfig, writeConfig } from '../config-store'
import { buildCompleteBossConfigFromPayload } from '../boss-config-from-ui'
import { pickUsableLlmConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs'
import {
  createFirstLaunchNoticeApproveFlag,
  isFirstLaunchNoticeApproveFlagExist
} from '../first-launch-flag'
import { hasValidBossCookie, isOobeComplete, markOobeComplete } from './state'
import { getOobeLastScreenSnapshot, openOobeWindow } from './window'
import gtag from '../../utils/gtag'

async function flushAnalyticsWithTimeout(ms: number, work: Promise<unknown>): Promise<void> {
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    work.then(done, done)
  })
}

export const OOBE_CHANNELS = {
  getInitialState: 'oobe:get-initial-state',
  detectBrowser: 'oobe:detect-browser',
  getLastBrowser: 'oobe:get-last-browser',
  saveBrowser: 'oobe:save-browser',
  downloadBrowser: 'oobe:download-browser',
  acceptAgreement: 'oobe:accept-agreement',
  startLogin: 'oobe:start-login',
  saveLlmConfig: 'oobe:save-llm-config',
  overwriteLlmConfig: 'oobe:overwrite-llm-config',
  openLlmConfigWindow: 'oobe:open-llm-config-window',
  testLlmConfig: 'oobe:test-llm-config',
  getPreviousBossConfig: 'oobe:get-previous-boss-config',
  saveCompleteConfig: 'oobe:save-complete-config',
  complete: 'oobe:complete',
  exitApp: 'oobe:exit-app',
  openWizard: 'oobe:open-wizard'
} as const

const LLM_MAX_TOKENS_MIN = 256
const LLM_MAX_TOKENS_MAX = 32768
const DEFAULT_EXPLANATION_MAX_TOKENS = 4096
const REASONING_EFFORT_VALUES = new Set(['', 'low', 'medium', 'high'])

type OobeLlmConfig = {
  id?: string
  providerCompleteApiUrl: string
  providerApiSecret: string
  model: string
  reasoningEffort: string
  explanationMaxTokens: number
  serveWeight: number
  enabled: boolean
  friendlyName?: string
  _extra?: Record<string, unknown>
}

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function toPositiveInt(value: unknown, fallback: number, min: number, max: number): number {
  const number = Number(value)
  if (!Number.isFinite(number) || number < min) return fallback
  return Math.min(max, Math.round(number))
}

/**
 * 把渲染层提交的模型配置收敛成 llm.json 的形状。
 *
 * 只读渲染层传进来的值，API Secret 不在这里打日志；`_extra` 原样保留，方便
 * 用户在主配置页为服务商写特殊参数。
 */
export function normalizeOobeLlmConfig(input: unknown, existing?: unknown): OobeLlmConfig {
  const source = toRecord(input)
  const old = toRecord(existing)
  const existingId = toText(old.id)
  const sourceId = toText(source.id)
  const reasoningEffort = toText(source.reasoningEffort ?? old.reasoningEffort)
  const extra = Object.hasOwn(source, '_extra') ? source._extra : old._extra
  return {
    ...(existingId ? { id: existingId } : {}),
    ...(sourceId ? { id: sourceId } : {}),
    providerCompleteApiUrl: toText(source.providerCompleteApiUrl ?? old.providerCompleteApiUrl),
    providerApiSecret:
      typeof source.providerApiSecret === 'string'
        ? source.providerApiSecret
        : typeof old.providerApiSecret === 'string'
          ? old.providerApiSecret
          : '',
    model: toText(source.model ?? old.model),
    reasoningEffort: REASONING_EFFORT_VALUES.has(reasoningEffort) ? reasoningEffort : '',
    explanationMaxTokens: toPositiveInt(
      source.explanationMaxTokens ?? old.explanationMaxTokens,
      DEFAULT_EXPLANATION_MAX_TOKENS,
      LLM_MAX_TOKENS_MIN,
      LLM_MAX_TOKENS_MAX
    ),
    serveWeight: toPositiveInt(source.serveWeight ?? old.serveWeight, 100, 1, 100),
    enabled: source.enabled === false ? false : true,
    friendlyName: toText(source.friendlyName ?? old.friendlyName),
    ...(extra && typeof extra === 'object' && !Array.isArray(extra)
      ? { _extra: extra as Record<string, unknown> }
      : { _extra: {} })
  }
}

function isUsableBrowserInfo(input: unknown): input is BrowserInfo {
  const record = toRecord(input)
  const executablePath = toText(record.executablePath)
  if (!executablePath) return false
  try {
    return fs.statSync(executablePath).isFile()
  } catch {
    return false
  }
}

function normalizeBrowserInfo(input: BrowserInfo): BrowserInfo {
  return {
    executablePath: input.executablePath,
    browser: toText(input.browser) || 'Chromium',
    engine: 'chromium',
    compatibility: input.compatibility ?? 'user-specified'
  }
}

async function readLlmConfigList(): Promise<unknown[]> {
  const list = await readConfig<unknown>('llm.json')
  return Array.isArray(list) ? list : []
}

/** OOBE 只需要编辑第一份厂商配置；合并时保留用户已有的多模型列表。 */
export async function mergeOobeLlmConfig(input: unknown): Promise<{
  llmConfigList: OobeLlmConfig[]
  llmConfigured: boolean
}> {
  const list = (await readLlmConfigList()).map((it) => toRecord(it))
  const source = toRecord(input)
  const sourceId = toText(source.id)
  let targetIndex = -1

  if (sourceId) {
    targetIndex = list.findIndex((it) => toText(it.id) === sourceId)
  }
  if (targetIndex === -1 && list.length) {
    // 没有 id（首次填写）时优先填掉第一份「明显是模板」的配置，避免把空模板留下。
    targetIndex = list.findIndex((it) => !toText(it.providerCompleteApiUrl) && !toText(it.model))
  }
  // 老版本的 llm.json 可能只有一份、且没有 id：OOBE 预填时也拿不到 id。
  // 这种情况下更新那一份，而不是追加出第二份。
  if (targetIndex === -1 && !sourceId && list.length === 1) {
    targetIndex = 0
  }
  if (targetIndex === -1 && list.length === 0) {
    targetIndex = 0
  }

  const existing = targetIndex >= 0 ? list[targetIndex] : undefined
  const normalized = normalizeOobeLlmConfig(input, existing)
  // 默认模板没有 id。没有 id 的条目在第二次保存时无法被认成「同一条」，
  // 会被当成新模型追加，最终留下两份。这里在同一处补上稳定 id。
  if (!normalized.id) {
    normalized.id = randomUUID()
  }
  const nextList = list.slice()
  if (targetIndex >= 0) {
    nextList[targetIndex] = { ...existing, ...normalized }
  } else {
    nextList.push(normalized)
  }

  await writeConfig('llm.json', nextList)
  return {
    llmConfigList: nextList as OobeLlmConfig[],
    llmConfigured: pickUsableLlmConfig(nextList) !== null
  }
}

/**
 * 重置后重新配置：用当前表单覆盖整份 llm.json。
 *
 * 与 `mergeOobeLlmConfig` 不同，这里不保留用户已有的多份配置——这是
 * 「重置所有大模型配置以重新配置」的明确语义。
 */
export async function overwriteOobeLlmConfig(input: unknown): Promise<{
  llmConfigList: OobeLlmConfig[]
  llmConfigured: boolean
}> {
  const normalized = normalizeOobeLlmConfig(input)
  if (!normalized.id) normalized.id = randomUUID()
  const nextList = [normalized]
  await writeConfig('llm.json', nextList)
  return {
    llmConfigList: nextList,
    llmConfigured: pickUsableLlmConfig(nextList) !== null
  }
}

/**
 * 注册 OOBE 所需的全部 IPC。
 *
 * 这些 handler 只在主设置窗口使用；与浏览器/LLM 助手窗口的 handler 分开命名，
 * 避免与 `browserAssistant/ipc.ts`、`llmConfig/ipc.ts` 的全局 handle 互相覆盖。
 */
export function registerOobeIpc(): void {
  for (const channel of Object.values(OOBE_CHANNELS)) {
    ipcMain.removeHandler(channel)
  }

  ipcMain.handle(OOBE_CHANNELS.getInitialState, async () => {
    const llmConfigList = await readLlmConfigList()
    return {
      cookieValid: hasValidBossCookie(),
      lastBrowser: await getLastUsedAndAvailableBrowser(),
      llmConfigList,
      llmConfigured: pickUsableLlmConfig(llmConfigList) !== null,
      agreementAccepted: isFirstLaunchNoticeApproveFlagExist(),
      oobeCompleted: isOobeComplete()
    }
  })

  ipcMain.handle(OOBE_CHANNELS.detectBrowser, async () => {
    // 重新检测时不能忽略已有的浏览器记录：否则「重新检测」会把当前可用浏览器
    // 判成「未找到」。真正的失效记录会由 getLastUsedAndAvailableBrowser 自行清理。
    return await resolveChromiumBrowser({ ignoreCached: false, noSave: true })
  })

  ipcMain.handle(OOBE_CHANNELS.getLastBrowser, async () => {
    return await getLastUsedAndAvailableBrowser()
  })

  ipcMain.handle(OOBE_CHANNELS.saveBrowser, async (_event, input: unknown) => {
    if (!isUsableBrowserInfo(input)) {
      throw new Error('浏览器可执行文件不存在或不是文件')
    }
    const normalized = normalizeBrowserInfo(input)
    await saveLastUsedAndAvailableBrowserInfo(normalized)
    return normalized
  })

  ipcMain.handle(OOBE_CHANNELS.downloadBrowser, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender) || undefined
    const downloadedPath = await openBrowserDownloadWindow({
      windowOption: parent ? { parent, modal: true, show: true } : { modal: false, show: true }
    })
    if (typeof downloadedPath !== 'string' || !downloadedPath.trim()) {
      return null
    }
    return {
      executablePath: downloadedPath,
      browser: 'Google Chrome for Testing',
      engine: 'chromium',
      compatibility: 'managed'
    } as BrowserInfo
  })

  ipcMain.handle(OOBE_CHANNELS.acceptAgreement, () => {
    createFirstLaunchNoticeApproveFlag()
  })

  ipcMain.handle(OOBE_CHANNELS.startLogin, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender) || undefined
    try {
      await loginWithCookieAssistant({
        windowOption: parent ? { parent, modal: true, show: true } : { modal: false, show: true },
        autoLaunch: true,
        autoSaveOnCookieCollected: true
      })
      return { ok: true, cookieValid: hasValidBossCookie() }
    } catch (err) {
      return {
        ok: false,
        cookieValid: hasValidBossCookie(),
        message: err instanceof Error ? err.message : String(err)
      }
    }
  })

  ipcMain.handle(OOBE_CHANNELS.saveLlmConfig, async (_event, input: unknown) => {
    return await mergeOobeLlmConfig(input)
  })

  ipcMain.handle(OOBE_CHANNELS.overwriteLlmConfig, async (_event, input: unknown) => {
    return await overwriteOobeLlmConfig(input)
  })

  /**
   * 多模型用户从向导打开完整的大模型配置窗口。
   *
   * 窗口以向导为 parent；保存或取消关闭后都返回，向导据此进入下一步
   * （取消不应阻止用户继续，只是不修改配置）。
   */
  ipcMain.handle(OOBE_CHANNELS.openLlmConfigWindow, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender) || undefined
    let saved = false
    const win = createLlmConfigWindow({
      parent,
      modal: Boolean(parent),
      show: true,
      onSaved: () => {
        saved = true
      }
    })
    if (!win.isDestroyed()) {
      await new Promise<void>((resolve) => {
        win.once('closed', () => resolve())
      })
    }
    const llmConfigList = await readLlmConfigList()
    return {
      saved,
      llmConfigList,
      llmConfigured: pickUsableLlmConfig(llmConfigList) !== null
    }
  })

  ipcMain.handle(OOBE_CHANNELS.testLlmConfig, async (_event, input: unknown) => {
    return await testLlmConnection(normalizeOobeLlmConfig(input))
  })

  /**
   * 覆盖前读取旧的 boss.json，供渲染层把旧筛选条件写入历史记录。
   *
   * 返回普通对象；文件不存在或不是对象时返回空对象，由调用方决定是否值得记录。
   */
  ipcMain.handle(OOBE_CHANNELS.getPreviousBossConfig, async () => {
    const config = await readConfig<unknown>('boss.json')
    return config && typeof config === 'object' && !Array.isArray(config)
      ? (config as Record<string, unknown>)
      : {}
  })

  /**
   * OOBE 完成时整体覆盖筛选/搜索配置。
   *
   * boss.json 从模板默认值重建，未在向导中出现的字段（期望公司、活跃度、职位来源、
   * 组合推荐筛选条件等）一律回默认。旧的 `target-company-list.json` 与
   * `common-job-condition-config.json` 是已退役文件，只有 boss.json 缺少
   * `configVersion`/仍带 `fieldsForUseCommonConfig` 时才会被迁移合并；这里写入的
   * 完整配置带最新版本号，因此不需要（也不应该）改写这些遗留文件。
   */
  ipcMain.handle(OOBE_CHANNELS.saveCompleteConfig, async (_event, payload: unknown) => {
    const completeConfig = buildCompleteBossConfigFromPayload(toRecord(payload))
    await writeConfig('boss.json', completeConfig)
    return completeConfig
  })

  ipcMain.handle(OOBE_CHANNELS.openWizard, async (event) => {
    const parent = BrowserWindow.fromWebContents(event.sender) || undefined
    return await openOobeWindow({ parent, modal: Boolean(parent), source: 'restart' })
  })

  ipcMain.handle(OOBE_CHANNELS.complete, () => {
    markOobeComplete({ acceptedAgreement: isFirstLaunchNoticeApproveFlagExist() })
  })

  ipcMain.handle(OOBE_CHANNELS.exitApp, async () => {
    // 协议页「不同意并退出」会立刻结束进程；先等待埋点发出（带短超时兜底）再退出。
    await flushAnalyticsWithTimeout(
      300,
      gtag('oobe_close_clicked', {
        source: 'cancel_button',
        ...getOobeLastScreenSnapshot()
      })
    )
    app.exit(0)
  })
}

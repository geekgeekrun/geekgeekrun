import * as fs from 'node:fs'
import * as fsPromise from 'node:fs/promises'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  getLastUsedAndAvailableBrowser,
  lastUsedBrowserRecordFilePath,
  removeLastUsedAndAvailableBrowserPath,
  saveLastUsedAndAvailableBrowserInfo
} from './browser-history'

const executablePath = process.execPath

const writeRecord = async (lines: string[]) => {
  await fsPromise.mkdir(path.dirname(lastUsedBrowserRecordFilePath), { recursive: true })
  await fsPromise.writeFile(lastUsedBrowserRecordFilePath, lines.join('\n'))
}

beforeEach(() => {
  fs.rmSync(lastUsedBrowserRecordFilePath, { force: true })
})

afterEach(() => {
  fs.rmSync(lastUsedBrowserRecordFilePath, { force: true })
})

describe('last-used-browser-record', () => {
  it('保存并读回 5 行 v3 记录', async () => {
    await saveLastUsedAndAvailableBrowserInfo({
      browser: 'Google Chrome 158.0.8127.88',
      executablePath,
      engine: 'chromium',
      compatibility: 'verified'
    })

    const lines = fs
      .readFileSync(lastUsedBrowserRecordFilePath, 'utf-8')
      .split('\n')
      .map((line) => line.trim())
    expect(lines).toEqual([
      executablePath,
      'Google Chrome 158.0.8127.88',
      '3',
      'chromium',
      'verified'
    ])

    await expect(getLastUsedAndAvailableBrowser()).resolves.toEqual({
      executablePath,
      browser: 'Google Chrome 158.0.8127.88',
      engine: 'chromium',
      compatibility: 'verified'
    })
  })

  it('旧调用方未传引擎/等级时写入 chromium + user-specified', async () => {
    await saveLastUsedAndAvailableBrowserInfo({ browser: '', executablePath })

    const record = await getLastUsedAndAvailableBrowser()
    expect(record).toEqual({
      executablePath,
      browser: '',
      engine: 'chromium',
      compatibility: 'user-specified'
    })
  })

  it('v2 记录失效并删除', async () => {
    await writeRecord([executablePath, 'Old Browser', '2', 'chromium', 'verified'])

    await expect(getLastUsedAndAvailableBrowser()).resolves.toBeNull()
    expect(fs.existsSync(lastUsedBrowserRecordFilePath)).toBe(false)
  })

  it('非 chromium 引擎失效并删除', async () => {
    await writeRecord([executablePath, 'Firefox', '3', 'firefox', 'verified'])

    await expect(getLastUsedAndAvailableBrowser()).resolves.toBeNull()
    expect(fs.existsSync(lastUsedBrowserRecordFilePath)).toBe(false)
  })

  it('路径不存在时失效并删除', async () => {
    await writeRecord([
      'C:\\definitely-missing\\chrome.exe',
      'Missing',
      '3',
      'chromium',
      'verified'
    ])

    await expect(getLastUsedAndAvailableBrowser()).resolves.toBeNull()
    expect(fs.existsSync(lastUsedBrowserRecordFilePath)).toBe(false)
  })

  it('损坏内容失效并删除', async () => {
    await writeRecord(['garbage'])

    await expect(getLastUsedAndAvailableBrowser()).resolves.toBeNull()
    expect(fs.existsSync(lastUsedBrowserRecordFilePath)).toBe(false)
  })

  it('缺少等级时回落 user-specified', async () => {
    await writeRecord([executablePath, 'Chrome', '3', 'chromium'])

    await expect(getLastUsedAndAvailableBrowser()).resolves.toEqual({
      executablePath,
      browser: 'Chrome',
      engine: 'chromium',
      compatibility: 'user-specified'
    })
  })

  it('删除记录后读取返回 null', async () => {
    await saveLastUsedAndAvailableBrowserInfo({ browser: 'Chrome', executablePath })
    await removeLastUsedAndAvailableBrowserPath()

    await expect(getLastUsedAndAvailableBrowser()).resolves.toBeNull()
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import path from 'node:path'
import os from 'node:os'

// —— 替身化所有副作用依赖，绝不触碰真实文件系统 / 解压 / Electron ——
const fsMock = vi.hoisted(() => ({
  existsSync: vi.fn(() => false),
  mkdirSync: vi.fn(),
  readFileSync: vi.fn(),
  rmSync: vi.fn(),
  writeFile: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('node:fs', () => ({
  default: {
    existsSync: fsMock.existsSync,
    mkdirSync: fsMock.mkdirSync,
    readFileSync: fsMock.readFileSync,
    rmSync: fsMock.rmSync,
    promises: { writeFile: fsMock.writeFile }
  }
}))

const extractZipMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
vi.mock('extract-zip', () => ({ default: extractZipMock }))

vi.mock('electron', () => ({
  app: { getAppPath: () => path.join('/app', 'root') }
}))

// 模块加载期即执行 mkdir 副作用（existsSync 默认返回 false）；
// 在此处先记录加载期的调用次数，供后续断言。
const utils = await import('./utils.mjs')
const mkdirCallsAtLoad = fsMock.mkdirSync.mock.calls.length

const {
  runtimeFolderPath,
  editThisCookieExtensionPath,
  ensureEditThisCookie
} = utils

const extensionDir = path.join(runtimeFolderPath, 'chrome-extensions')
const versionFilePath = path.join(editThisCookieExtensionPath, 'GEEKGEEKRUN_EDIT_VERSION')
const extractDoneFlagPath = path.join(editThisCookieExtensionPath, 'EXTRACT_DONE')

beforeEach(() => {
  fsMock.existsSync.mockReset().mockReturnValue(false)
  fsMock.mkdirSync.mockReset()
  fsMock.readFileSync.mockReset()
  fsMock.rmSync.mockReset()
  fsMock.writeFile.mockReset().mockResolvedValue(undefined)
  extractZipMock.mockReset().mockResolvedValue(undefined)
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('路径常量拼接', () => {
  it('runtimeFolderPath 指向 homedir 下的 .geekgeekrun', () => {
    expect(runtimeFolderPath).toBe(path.join(os.homedir(), '.geekgeekrun'))
    expect(runtimeFolderPath.endsWith('.geekgeekrun')).toBe(true)
  })

  it('editThisCookieExtensionPath 位于 chrome-extensions/EditThisCookie', () => {
    expect(editThisCookieExtensionPath).toBe(
      path.join(runtimeFolderPath, 'chrome-extensions', 'EditThisCookie')
    )
  })

  it('模块加载期为运行时目录与扩展目录创建目录（existsSync=false 时）', () => {
    // 运行时目录 + 扩展目录，共两次 mkdir
    expect(mkdirCallsAtLoad).toBeGreaterThanOrEqual(2)
  })
})

describe('ensureEditThisCookie —— 版本 / 完成标记判定', () => {
  it('版本文件缺失（读取抛错→版本视为 0）时触发解压', async () => {
    fsMock.readFileSync.mockImplementation(() => {
      throw new Error('ENOENT')
    })
    // 扩展目录不存在 → 不需 rm；解压后写入完成标记
    fsMock.existsSync.mockReturnValue(false)

    await ensureEditThisCookie()

    expect(extractZipMock).toHaveBeenCalledTimes(1)
    const [zipArg, optsArg] = extractZipMock.mock.calls[0]
    expect(String(zipArg).endsWith('EditThisCookie.zip')).toBe(true)
    expect(optsArg).toEqual({ dir: extensionDir })
    // 写入 EXTRACT_DONE 标记
    expect(fsMock.writeFile).toHaveBeenCalledWith(extractDoneFlagPath, '')
    // 目录不存在时不应尝试删除
    expect(fsMock.rmSync).not.toHaveBeenCalled()
  })

  it('版本文件低于当前版本（0 < 1）时触发解压', async () => {
    fsMock.readFileSync.mockReturnValue('0')
    fsMock.existsSync.mockReturnValue(false)

    await ensureEditThisCookie()

    expect(extractZipMock).toHaveBeenCalledTimes(1)
  })

  it('版本达标且 EXTRACT_DONE 存在时跳过解压', async () => {
    fsMock.readFileSync.mockReturnValue('1')
    // 任何 existsSync 查询都返回 true（含 EXTRACT_DONE 标记）
    fsMock.existsSync.mockReturnValue(true)

    await ensureEditThisCookie()

    expect(extractZipMock).not.toHaveBeenCalled()
    expect(fsMock.writeFile).not.toHaveBeenCalled()
  })

  it('版本达标但 EXTRACT_DONE 缺失时仍触发解压', async () => {
    fsMock.readFileSync.mockReturnValue('1')
    // 仅 EXTRACT_DONE 标记不存在，其余存在
    fsMock.existsSync.mockImplementation((p) => p !== extractDoneFlagPath)

    await ensureEditThisCookie()

    expect(extractZipMock).toHaveBeenCalledTimes(1)
    // 扩展目录存在 → 解压前先删除旧目录
    expect(fsMock.rmSync).toHaveBeenCalledWith(
      editThisCookieExtensionPath,
      { recursive: true, force: true }
    )
  })

  it('非数字版本内容（Number(x)||0 → 0）时触发解压', async () => {
    fsMock.readFileSync.mockReturnValue('not-a-number')
    fsMock.existsSync.mockReturnValue(false)

    await ensureEditThisCookie()

    expect(extractZipMock).toHaveBeenCalledTimes(1)
  })

  it('读取版本文件时使用 utf-8 编码', async () => {
    fsMock.readFileSync.mockReturnValue('1')
    fsMock.existsSync.mockReturnValue(true)

    await ensureEditThisCookie()

    expect(fsMock.readFileSync).toHaveBeenCalledWith(
      versionFilePath,
      { encoding: 'utf-8' }
    )
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import path from 'node:path'
import os from 'node:os'

// —— 替身化 node:fs：拦截目录创建与写入流，绝不触碰真实文件系统 ——
const fsMock = vi.hoisted(() => ({
  existsSync: vi.fn(() => true),
  mkdirSync: vi.fn(),
  createWriteStream: vi.fn()
}))

vi.mock('node:fs', () => ({
  default: {
    existsSync: fsMock.existsSync,
    mkdirSync: fsMock.mkdirSync,
    createWriteStream: fsMock.createWriteStream
  }
}))

import overrideConsole from './overrideConsole'

const logDirPath = path.join(os.homedir(), '.geekgeekrun', 'log')

// 保存原始 console 方法，测试后恢复，避免污染后续测试的 console
let originalLog: typeof console.log
let originalWarn: typeof console.warn
let originalError: typeof console.error

// 按文件名返回不同的写入流替身，便于分别断言
function makeStreams() {
  const streams: Record<string, { write: ReturnType<typeof vi.fn> }> = {
    'log.log': { write: vi.fn() },
    'warn.log': { write: vi.fn() },
    'error.log': { write: vi.fn() }
  }
  fsMock.createWriteStream.mockImplementation((p: string) => {
    const name = path.basename(p)
    return streams[name]
  })
  return streams
}

beforeEach(() => {
  originalLog = console.log
  originalWarn = console.warn
  originalError = console.error
  fsMock.existsSync.mockReset().mockReturnValue(true)
  fsMock.mkdirSync.mockReset()
  fsMock.createWriteStream.mockReset()
  // 让被 override 前捕获的 origin console 静默，避免测试输出噪声
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  console.log = originalLog
  console.warn = originalWarn
  console.error = originalError
  vi.restoreAllMocks()
})

describe('overrideConsole —— 日志目录与写入流初始化', () => {
  it('日志目录不存在时递归创建', () => {
    makeStreams()
    fsMock.existsSync.mockReturnValue(false)
    overrideConsole()
    expect(fsMock.mkdirSync).toHaveBeenCalledWith(logDirPath, { recursive: true })
  })

  it('日志目录已存在时不创建', () => {
    makeStreams()
    fsMock.existsSync.mockReturnValue(true)
    overrideConsole()
    expect(fsMock.mkdirSync).not.toHaveBeenCalled()
  })

  it('以追加模式为 log/warn/error 各建一个写入流', () => {
    makeStreams()
    overrideConsole()
    expect(fsMock.createWriteStream).toHaveBeenCalledTimes(3)
    const calls = fsMock.createWriteStream.mock.calls
    const names = calls.map((c) => path.basename(c[0] as string))
    expect(names).toEqual(['log.log', 'warn.log', 'error.log'])
    for (const c of calls) {
      expect(c[1]).toEqual({ flags: 'a' })
    }
  })
})

describe('overrideConsole —— 各级 console 覆写行为', () => {
  it('console.log 以 [log] 标签写入 log.log', () => {
    const streams = makeStreams()
    overrideConsole()
    console.log('hello')
    expect(streams['log.log'].write).toHaveBeenCalledTimes(1)
    const line = streams['log.log'].write.mock.calls[0][0] as string
    expect(line).toContain(`[log][PID=${process.pid}]`)
    expect(line).toContain('"hello"')
    expect(line.endsWith('\n')).toBe(true)
    // 不应写到其它流
    expect(streams['warn.log'].write).not.toHaveBeenCalled()
    expect(streams['error.log'].write).not.toHaveBeenCalled()
  })

  it('console.warn 以 [warn] 标签写入 warn.log', () => {
    const streams = makeStreams()
    overrideConsole()
    console.warn('be careful')
    expect(streams['warn.log'].write).toHaveBeenCalledTimes(1)
    const line = streams['warn.log'].write.mock.calls[0][0] as string
    expect(line).toContain(`[warn][PID=${process.pid}]`)
    expect(line).toContain('"be careful"')
  })

  it('console.error 以 [error] 标签写入 error.log（KI-5 已修：此前误用 [warn]）', () => {
    const streams = makeStreams()
    overrideConsole()
    console.error('boom')
    expect(streams['error.log'].write).toHaveBeenCalledTimes(1)
    const line = streams['error.log'].write.mock.calls[0][0] as string
    expect(line).toContain(`[error][PID=${process.pid}]`)
    expect(line, 'error.log 里不该再出现 [warn] 标签').not.toContain(`[warn][PID=`)
    expect(line).toContain('"boom"')
  })

  it('对无法 JSON 序列化的参数不抛出，写入占位内容', () => {
    const streams = makeStreams()
    overrideConsole()
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => console.log(circular)).not.toThrow()
    expect(streams['log.log'].write).toHaveBeenCalledTimes(1)
    const line = streams['log.log'].write.mock.calls[0][0] as string
    expect(line).toContain(`[log][PID=${process.pid}]`)
  })
})

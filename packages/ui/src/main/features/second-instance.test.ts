import { describe, it, expect, vi } from 'vitest'
import { handleSecondInstanceArgv, parseModeFromArgv } from './second-instance'

describe('从第二实例的 argv 解出 mode', () => {
  it('生产下切掉 argv[0]（应用可执行文件）', () => {
    expect(parseModeFromArgv(['/path/to/GeekGeekRun', '--mode=cookieAssistant'], false)).toBe(
      'cookieAssistant'
    )
  })

  it('开发下还要多切掉一个入口脚本路径', () => {
    expect(
      parseModeFromArgv(['/path/to/electron', '/path/to/out/main/index.js', '--mode=llmConfig'], true)
    ).toBe('llmConfig')
  })

  it('没有 --mode 时为 null', () => {
    expect(parseModeFromArgv(['/path/to/GeekGeekRun'], false)).toBeNull()
  })

  it('--mode 空值视为没有', () => {
    expect(parseModeFromArgv(['/app', '--mode='], false)).toBeNull()
  })

  it('--mode 不带值（被解析成布尔）时视为没有', () => {
    expect(parseModeFromArgv(['/app', '--mode'], false)).toBeNull()
  })
})

describe('第二实例的处置', () => {
  it('带 mode 且调用方认这个能力时，交给它打开', () => {
    const focusExistingWindow = vi.fn()
    const openMode = vi.fn()
    const outcome = handleSecondInstanceArgv(
      ['/app', '--mode=resumeEditor'],
      { focusExistingWindow, openMode },
      false
    )
    expect(outcome).toBe('mode')
    expect(openMode).toHaveBeenCalledWith('resumeEditor')
    expect(focusExistingWindow).not.toHaveBeenCalled()
  })

  // P2 阶段还没有 openMode —— 但也绝不能什么都不做，那是「点了图标没反应」
  it('没有 mode 时聚焦既有窗口', () => {
    const focusExistingWindow = vi.fn()
    const outcome = handleSecondInstanceArgv(['/app'], { focusExistingWindow }, false)
    expect(outcome).toBe('focused')
    expect(focusExistingWindow).toHaveBeenCalledTimes(1)
  })

  it('有 mode 但调用方还不认这个能力时，退回聚焦而不是静默丢弃', () => {
    const focusExistingWindow = vi.fn()
    const outcome = handleSecondInstanceArgv(['/app', '--mode=cookieAssistant'], {
      focusExistingWindow
    }, false)
    expect(outcome).toBe('focused')
    expect(focusExistingWindow).toHaveBeenCalledTimes(1)
  })
})

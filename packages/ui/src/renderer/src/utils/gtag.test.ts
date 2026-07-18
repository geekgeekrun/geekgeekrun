import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { gtagRenderer } from './gtag'

describe('gtagRenderer', () => {
  const send = vi.fn()

  beforeEach(() => {
    send.mockReset()
    vi.stubGlobal('electron', { ipcRenderer: { send } })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('通过 electron.ipcRenderer.send 以 "gtag" 通道发送事件', () => {
    gtagRenderer('my_event')
    expect(send).toHaveBeenCalledTimes(1)
    const [channel, payload] = send.mock.calls[0]
    expect(channel).toBe('gtag')
    expect(payload.name).toBe('my_event')
  })

  it('合并自定义 params 并附加屏幕信息', () => {
    vi.stubGlobal('window', {
      ...window,
      screen: { width: 1920, height: 1080 },
      devicePixelRatio: 2
    })
    gtagRenderer('evt', { custom: 'x' })
    const payload = send.mock.calls[0][1]
    expect(payload.params).toMatchObject({
      custom: 'x',
      screen_w: 1920,
      screen_h: 1080,
      screen_dpr: 2
    })
  })

  it('params 缺省时使用空对象且仍附带屏幕字段', () => {
    gtagRenderer('evt')
    const payload = send.mock.calls[0][1]
    expect(payload.params).toHaveProperty('screen_w')
    expect(payload.params).toHaveProperty('screen_h')
    expect(payload.params).toHaveProperty('screen_dpr')
  })

  it('send 抛错时被捕获，不向外抛出', () => {
    const errSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    send.mockImplementation(() => {
      throw new Error('ipc failed')
    })
    expect(() => gtagRenderer('boom')).not.toThrow()
    expect(errSpy).toHaveBeenCalledWith('gtag error', expect.any(Error))
  })

  it('electron 未定义时被捕获，不向外抛出', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.stubGlobal('electron', undefined)
    expect(() => gtagRenderer('evt')).not.toThrow()
  })
})

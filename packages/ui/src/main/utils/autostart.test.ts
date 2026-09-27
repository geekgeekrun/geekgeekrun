import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 开机自启。
 *
 * 两条关键性质：
 *  - **开发态显式不可用**：`setLoginItemSettings` 注册的是当前可执行文件路径，
 *    未打包时那是 Electron 自己的二进制，注册进去只会在开机拉起一个空壳。
 *    与其"设置成功但行为莫名其妙"，不如明说设不了、并给出原因。
 *  - **以系统实际状态为准**：设置后回读，不回显入参。受管设备可能拒绝，
 *    界面不该显示"已开启"而实际没有。
 */

const appMock = vi.hoisted(() => ({
  isPackaged: true,
  getLoginItemSettings: vi.fn(() => ({ openAtLogin: false })),
  setLoginItemSettings: vi.fn()
}))
vi.mock('electron', () => ({ app: appMock }))

import { getAutostart, setAutostart } from './autostart'

beforeEach(() => {
  vi.clearAllMocks()
  appMock.isPackaged = true
  appMock.getLoginItemSettings.mockReturnValue({ openAtLogin: false })
})

describe('开发态', () => {
  it('未打包时报告不可用，并给出原因', () => {
    appMock.isPackaged = false
    const s = getAutostart()
    expect(s.available).toBe(false)
    expect(s.enabled).toBe(false)
    expect(s.unavailableReason).toMatch(/开发模式/)
  })

  it('未打包时 set 不会真的去调系统 API', () => {
    appMock.isPackaged = false
    setAutostart(true)
    expect(appMock.setLoginItemSettings).not.toHaveBeenCalled()
  })
})

describe('打包态', () => {
  it('读取当前系统设置', () => {
    appMock.getLoginItemSettings.mockReturnValue({ openAtLogin: true })
    expect(getAutostart()).toEqual({ enabled: true, available: true, unavailableReason: null })
  })

  it('设置后以回读结果为准，而不是回显入参', () => {
    // 系统"接受了但没生效"——受管设备上会这样
    appMock.getLoginItemSettings.mockReturnValue({ openAtLogin: false })
    const s = setAutostart(true)
    expect(appMock.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true })
    expect(s.enabled, '必须反映系统实际状态').toBe(false)
  })

  it('设置成功时返回新状态', () => {
    appMock.getLoginItemSettings.mockReturnValue({ openAtLogin: true })
    expect(setAutostart(true).enabled).toBe(true)
  })

  it('系统拒绝设置 → 如实报告不可用与原因', () => {
    appMock.setLoginItemSettings.mockImplementation(() => {
      throw new Error('policy forbids')
    })
    const s = setAutostart(true)
    expect(s.available).toBe(false)
    expect(s.unavailableReason).toMatch(/policy forbids/)
  })

  it('系统拒绝查询 → 不抛错，报告不可用', () => {
    appMock.getLoginItemSettings.mockImplementation(() => {
      throw new Error('nope')
    })
    const s = getAutostart()
    expect(s.available).toBe(false)
    expect(s.unavailableReason).toMatch(/nope/)
  })
})

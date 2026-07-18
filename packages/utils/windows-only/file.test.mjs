import { describe, it, expect, vi, beforeEach } from 'vitest'

// 替身化 child_process，绝不真实执行 wmic。
vi.mock('node:child_process', () => ({
  exec: vi.fn()
}))

const childProcess = await import('node:child_process')
const { getExecutableFileVersion } = await import('./file.mjs')

beforeEach(() => {
  childProcess.exec.mockReset()
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('getExecutableFileVersion', () => {
  it('构造 wmic datafile 查询命令（win32 路径、双反斜杠转义）', async () => {
    childProcess.exec.mockImplementation((cmd, cb) => {
      cb(null, 'Version=1.2.3.4\n')
    })

    await getExecutableFileVersion('C:\\Program Files\\App\\app.exe')

    expect(childProcess.exec).toHaveBeenCalledTimes(1)
    const cmd = childProcess.exec.mock.calls[0][0]
    expect(cmd).toContain('wmic datafile where Name="')
    expect(cmd).toContain('get Version /format:list')
    // 反斜杠应被加倍转义
    expect(cmd).toContain('C:\\\\Program Files\\\\App\\\\app.exe')
  })

  it('从 stdout 的 Version 行解析出版本号', async () => {
    childProcess.exec.mockImplementation((cmd, cb) => {
      cb(null, '\nVersion=10.0.19041.1\n')
    })

    const version = await getExecutableFileVersion('C:\\a\\b.exe')
    expect(version).toBe('10.0.19041.1')
  })

  it('stdout 无 Version 行时解析为 undefined', async () => {
    childProcess.exec.mockImplementation((cmd, cb) => {
      cb(null, 'SomethingElse=foo\n')
    })

    const version = await getExecutableFileVersion('C:\\a\\b.exe')
    expect(version).toBeUndefined()
  })

  it('exec 报错时 reject', async () => {
    const err = new Error('wmic failed')
    childProcess.exec.mockImplementation((cmd, cb) => {
      cb(err, '')
    })

    await expect(getExecutableFileVersion('C:\\a\\b.exe')).rejects.toBe(err)
  })
})

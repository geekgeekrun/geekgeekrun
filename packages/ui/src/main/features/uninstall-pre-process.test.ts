import { describe, expect, it, vi } from 'vitest'
import {
  UNINSTALL_GRACE_MS,
  UNINSTALL_PROCESS_IMAGE,
  isUninstallRequested,
  runUninstallPreProcess
} from './uninstall-pre-process'

function createHarness(platform: NodeJS.Platform = 'win32') {
  const commands: string[][] = []
  const delays: number[] = []
  const exits: number[] = []
  const runTaskkill = vi.fn((args: string[]) => {
    commands.push(args)
    return { status: 0 }
  })
  const delay = vi.fn(async (ms: number) => {
    delays.push(ms)
  })
  const exit = vi.fn((code?: number) => {
    exits.push(code ?? 0)
  })
  return {
    platform,
    pid: 4242,
    runTaskkill,
    delay,
    exit,
    log: vi.fn(),
    commands,
    delays,
    exits
  }
}

describe('从入口 argv 识别 --uninstall', () => {
  it('生产下切掉 argv[0] 后识别无值开关', () => {
    expect(isUninstallRequested(['/path/to/geekgeekrun.exe', '--uninstall'], false)).toBe(true)
  })

  it('开发下切掉两个前缀后仍识别', () => {
    expect(
      isUninstallRequested(['/path/to/electron', '/path/to/out/main/index.js', '--uninstall'], true)
    ).toBe(true)
  })

  it('普通启动与 --uninstall=false 都不触发', () => {
    expect(isUninstallRequested(['/app/geekgeekrun.exe', '--mode=llmConfig'], false)).toBe(false)
    expect(isUninstallRequested(['/app/geekgeekrun.exe', '--uninstall=false'], false)).toBe(false)
  })
})

describe('Windows 预卸载停止序列', () => {
  it('先优雅停止，等待 5 秒，再强制结束，最后退出 0', async () => {
    const h = createHarness()
    await runUninstallPreProcess(h)
    expect(h.commands).toEqual([
      ['/IM', UNINSTALL_PROCESS_IMAGE, '/FI', 'PID ne 4242'],
      ['/F', '/IM', UNINSTALL_PROCESS_IMAGE]
    ])
    expect(h.delays).toEqual([UNINSTALL_GRACE_MS])
    expect(h.exits).toEqual([0])
  })

  it('允许覆盖映像名', async () => {
    const h = createHarness()
    await runUninstallPreProcess({ ...h, imageName: 'geekgeekrun-dev.exe' })
    expect(h.commands).toEqual([
      ['/IM', 'geekgeekrun-dev.exe', '/FI', 'PID ne 4242'],
      ['/F', '/IM', 'geekgeekrun-dev.exe']
    ])
  })

  it('优雅阶段失败时仍然等待并强制结束', async () => {
    const h = createHarness()
    h.runTaskkill.mockImplementationOnce((args: string[]) => {
      h.commands.push(args)
      return { status: 1 }
    })
    await runUninstallPreProcess(h)
    expect(h.commands).toEqual([
      ['/IM', UNINSTALL_PROCESS_IMAGE, '/FI', 'PID ne 4242'],
      ['/F', '/IM', UNINSTALL_PROCESS_IMAGE]
    ])
    expect(h.delays).toEqual([UNINSTALL_GRACE_MS])
    expect(h.exits).toEqual([0])
  })

  it('taskkill 抛错也不阻止强制阶段', async () => {
    const h = createHarness()
    h.runTaskkill.mockImplementationOnce((args: string[]) => {
      h.commands.push(args)
      throw new Error('taskkill unavailable')
    })
    await runUninstallPreProcess(h)
    expect(h.commands).toEqual([
      ['/IM', UNINSTALL_PROCESS_IMAGE, '/FI', 'PID ne 4242'],
      ['/F', '/IM', UNINSTALL_PROCESS_IMAGE]
    ])
    expect(h.exits).toEqual([0])
  })

  it('非 Windows 不执行 taskkill，直接退出 0', async () => {
    const h = createHarness('darwin')
    await runUninstallPreProcess(h)
    expect(h.commands).toEqual([])
    expect(h.delays).toEqual([])
    expect(h.exits).toEqual([0])
  })
})

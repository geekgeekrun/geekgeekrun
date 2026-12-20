import { describe, expect, it, vi } from 'vitest'
import {
  UNINSTALL_GRACE_MS,
  UNINSTALL_PROCESS_IMAGE,
  isUninstallRequested,
  normalizeExecutablePath,
  runUninstallPreProcess
} from './uninstall-pre-process'

const EXE_PATH = 'C:\\Program Files\\GeekGeekRun\\geekgeekrun.exe'

function createHarness(platform: NodeJS.Platform = 'win32') {
  const commands: string[][] = []
  const delays: number[] = []
  const exits: number[] = []
  const processes = [
    { pid: 4242, path: EXE_PATH },
    { pid: 1111, path: EXE_PATH.toUpperCase().replace(/\\/g, '/') },
    { pid: 2222, path: EXE_PATH },
    { pid: 3333, path: 'C:\\OtherInstall\\geekgeekrun.exe' }
  ]
  const listProcesses = vi.fn(() => processes)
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
    executablePath: EXE_PATH,
    listProcesses,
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

describe('按可执行文件路径筛选进程', () => {
  it('路径比较忽略大小写、斜杠方向与引号', () => {
    expect(normalizeExecutablePath('"C:\\Apps\\GeekGeekRun\\geekgeekrun.exe"')).toBe(
      normalizeExecutablePath('c:/apps/geekgeekrun/geekgeekrun.exe')
    )
    expect(normalizeExecutablePath(EXE_PATH)).not.toBe(normalizeExecutablePath('C:\\Other\\geekgeekrun.exe'))
  })
})

describe('Windows 预卸载停止序列', () => {
  it('只按 PID 结束当前安装路径下的进程，排除自身和其他路径，等待 5 秒后强制结束', async () => {
    const h = createHarness()
    await runUninstallPreProcess(h)
    expect(h.commands).toEqual([
      ['/PID', '1111'],
      ['/PID', '2222'],
      ['/F', '/PID', '1111'],
      ['/F', '/PID', '2222']
    ])
    expect(h.delays).toEqual([UNINSTALL_GRACE_MS])
    expect(h.exits).toEqual([0])
  })

  it('允许覆盖映像名', async () => {
    const h = createHarness()
    await runUninstallPreProcess({ ...h, imageName: 'geekgeekrun-dev.exe' })
    expect(h.listProcesses).toHaveBeenCalledTimes(2)
    expect(h.commands).toEqual([
      ['/PID', '1111'],
      ['/PID', '2222'],
      ['/F', '/PID', '1111'],
      ['/F', '/PID', '2222']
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
      ['/PID', '1111'],
      ['/PID', '2222'],
      ['/F', '/PID', '1111'],
      ['/F', '/PID', '2222']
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
      ['/PID', '1111'],
      ['/PID', '2222'],
      ['/F', '/PID', '1111'],
      ['/F', '/PID', '2222']
    ])
    expect(h.exits).toEqual([0])
  })

  it('枚举进程抛错时保持退出码 0', async () => {
    const h = createHarness()
    h.listProcesses.mockImplementation(() => {
      throw new Error('cim unavailable')
    })
    await runUninstallPreProcess(h)
    expect(h.commands).toEqual([])
    expect(h.exits).toEqual([0])
  })

  it('非 Windows 不执行 taskkill，直接退出 0', async () => {
    const h = createHarness('darwin')
    await runUninstallPreProcess(h)
    expect(h.commands).toEqual([])
    expect(h.delays).toEqual([])
    expect(h.exits).toEqual([0])
  })

  it('映像名默认值为 geekgeekrun.exe', () => {
    expect(UNINSTALL_PROCESS_IMAGE).toBe('geekgeekrun.exe')
  })
})

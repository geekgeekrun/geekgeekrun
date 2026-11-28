import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { SkillOpenDirResult } from '../../../common/skillInstaller'
import { registerSkillInstallerIpc, SKILL_INSTALLER_CHANNELS } from './ipc'

const state = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  openPath: vi.fn(async (_dir: string) => '')
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => {
      state.handlers.set(channel, fn)
    },
    on: vi.fn(),
    removeHandler: (channel: string) => state.handlers.delete(channel),
    removeAllListeners: vi.fn()
  },
  shell: { openPath: state.openPath }
}))

let home = ''
const prevSkillHome = process.env.GEEKGEEKRUN_SKILL_HOME

function openDir(toolId: unknown): Promise<SkillOpenDirResult> {
  const handler = state.handlers.get(SKILL_INSTALLER_CHANNELS.openDir)
  if (!handler) throw new Error('open-dir handler not registered')
  return handler({}, toolId) as Promise<SkillOpenDirResult>
}

beforeAll(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-skill-ipc-'))
  process.env.GEEKGEEKRUN_SKILL_HOME = home
  registerSkillInstallerIpc()
})

beforeEach(() => {
  state.openPath.mockClear()
  state.openPath.mockImplementation(async () => '')
})

afterAll(() => {
  if (prevSkillHome === undefined) delete process.env.GEEKGEEKRUN_SKILL_HOME
  else process.env.GEEKGEEKRUN_SKILL_HOME = prevSkillHome
  fs.rmSync(home, { recursive: true, force: true })
})

describe('skill-installer:open-dir', () => {
  it('打开白名单工具的 Skill 目录', async () => {
    const dir = path.join(home, '.trae-cn', 'skills', 'geekgeekrun')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'SKILL.md'), '# x', 'utf8')

    await expect(openDir('trae-cn')).resolves.toEqual({ ok: true })
    expect(state.openPath).toHaveBeenCalledWith(path.join(home, '.trae-cn', 'skills'))
  })

  it('无效工具 id 直接拒绝，不碰文件系统', async () => {
    await expect(openDir('../../etc')).resolves.toMatchObject({ ok: false })
    expect(state.openPath).not.toHaveBeenCalled()
  })

  it('目录不存在时返回错误，不创建目录', async () => {
    const result = await openDir('qoder')
    expect(result.ok).toBe(false)
    expect(result.error).toContain('不存在')
    expect(fs.existsSync(path.join(home, '.qoder', 'skills'))).toBe(false)
    expect(state.openPath).not.toHaveBeenCalled()
  })

  it('shell.openPath 返回错误时原样上报', async () => {
    fs.mkdirSync(path.join(home, '.claude', 'skills'), { recursive: true })
    state.openPath.mockImplementation(async () => '没有默认文件管理器')

    await expect(openDir('claude')).resolves.toEqual({
      ok: false,
      error: '没有默认文件管理器'
    })
  })
})

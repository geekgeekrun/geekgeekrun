import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveDaemonEntry } from './index.js'

const saved = { ...process.env }
let tempDir: string | null = null

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in saved)) delete process.env[key]
  }
  Object.assign(process.env, saved)
  if (tempDir) {
    fs.rmSync(tempDir, { recursive: true, force: true })
    tempDir = null
  }
})

describe('resolveDaemonEntry', () => {
  it('支持 GEEKGEEKRUN_DAEMON_ENTRY 覆盖（打包/测试用）', () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mcp-entry-resolve-'))
    const entry = path.join(tempDir, 'daemon.js')
    fs.writeFileSync(entry, '// fake')
    process.env.GEEKGEEKRUN_DAEMON_ENTRY = entry

    expect(resolveDaemonEntry()).toBe(entry)
  })

  it('覆盖路径不存在时继续找仓库内的默认位置，而不是直接返回坏路径', () => {
    process.env.GEEKGEEKRUN_DAEMON_ENTRY = '/definitely/not/here/daemon.js'
    const resolved = resolveDaemonEntry()
    expect(resolved).not.toBe('/definitely/not/here/daemon.js')
    if (resolved) {
      expect(fs.existsSync(resolved)).toBe(true)
      expect(resolved.endsWith(path.join('daemon', 'dist', 'index.js'))).toBe(true)
    }
  })

  it('找不到入口时返回空串（调用方据此给出可操作的报错）', () => {
    process.env.GEEKGEEKRUN_DAEMON_ENTRY = ''
    // 仓库里 daemon 产物可能不存在；无论存在与否，都不应返回不存在的路径
    const resolved = resolveDaemonEntry()
    if (resolved) expect(fs.existsSync(resolved)).toBe(true)
    else expect(resolved).toBe('')
  })
})

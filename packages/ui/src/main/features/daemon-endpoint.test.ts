import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readDaemonEndpoint } from './daemon-endpoint'

// 锁文件路径由 GEEKGEEKRUN_HOME 指向临时目录，避免碰真实运行时目录。
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-daemon-endpoint-'))
const lockPath = path.join(tmpDir, 'run', 'daemon.lock')
const origEnv = process.env.GEEKGEEKRUN_HOME

beforeEach(() => {
  process.env.GEEKGEEKRUN_HOME = tmpDir
  fs.rmSync(path.join(tmpDir, 'run'), { recursive: true, force: true })
})

afterEach(() => {
  if (origEnv === undefined) {
    delete process.env.GEEKGEEKRUN_HOME
  } else {
    process.env.GEEKGEEKRUN_HOME = origEnv
  }
})

function writeLock(content: string) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true })
  fs.writeFileSync(lockPath, content, 'utf-8')
}

describe('readDaemonEndpoint', () => {
  it('解析合法锁文件为 endpoint + token', () => {
    writeLock(JSON.stringify({ port: 54321, token: 'a'.repeat(16), pid: 1234, version: '1.2.3' }))
    expect(readDaemonEndpoint()).toEqual({
      endpoint: 'http://127.0.0.1:54321',
      token: 'a'.repeat(16),
      pid: 1234,
      version: '1.2.3'
    })
  })

  it('pid / version 缺失或类型不对时置 null，其余照常解析', () => {
    writeLock(JSON.stringify({ port: 54321, token: 'a'.repeat(16) }))
    expect(readDaemonEndpoint()).toEqual({
      endpoint: 'http://127.0.0.1:54321',
      token: 'a'.repeat(16),
      pid: null,
      version: null
    })
  })

  it('锁文件不存在返回 null', () => {
    expect(readDaemonEndpoint()).toBeNull()
  })

  it('损坏 JSON 返回 null', () => {
    writeLock('{not-valid-json')
    expect(readDaemonEndpoint()).toBeNull()
  })

  it('port 非法（非正数 / 非数字）返回 null', () => {
    writeLock(JSON.stringify({ port: 0, token: 'a'.repeat(16) }))
    expect(readDaemonEndpoint()).toBeNull()
    writeLock(JSON.stringify({ port: '54321', token: 'a'.repeat(16) }))
    expect(readDaemonEndpoint()).toBeNull()
  })

  it('token 过短（<10 字符）返回 null', () => {
    writeLock(JSON.stringify({ port: 54321, token: 'short' }))
    expect(readDaemonEndpoint()).toBeNull()
  })
})

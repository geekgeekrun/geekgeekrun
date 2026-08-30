import { describe, it, expect, beforeEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {
  resolveRuntimeSync,
  readRuntimeConfig,
  defaultRuntimeSpec,
  getRuntimeConfigFilePath,
  probeRuntime,
  clearProbeCache
} from './runtime'

// 把 runtime-dir 指到临时目录，避免污染真实配置
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-runtime-test-'))
const runtimeConfigDir = path.join(tmpDir, 'config')
const runtimeConfigFile = path.join(runtimeConfigDir, 'runtime.json')

vi.mock('@geekgeekrun/utils/runtime-dir.mjs', () => ({
  getRuntimeFolderPath: () => tmpDir
}))

function writeConfig(obj: Record<string, unknown>): void {
  fs.mkdirSync(runtimeConfigDir, { recursive: true })
  fs.writeFileSync(runtimeConfigFile, JSON.stringify(obj))
}

// ─── 1.3-1.4 配置缺省回退 ──────────────────────────────────────────────────

describe('runtime 配置回退', () => {
  beforeEach(() => {
    clearProbeCache()
    if (fs.existsSync(runtimeConfigFile)) {
      fs.unlinkSync(runtimeConfigFile)
    }
  })

  it('1.3.1 配置文件不存在 → 回退默认（electron + process.argv[0]）', () => {
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('electron')
    expect(spec.execPath).toBe(process.argv[0])
    expect(spec.env?.ELECTRON_RUN_AS_NODE).toBe('1')
  })

  it('1.3.2 空对象 {} → 缺省 kind=electron → 回退默认', () => {
    writeConfig({})
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('electron')
    expect(spec.execPath).toBe(process.argv[0])
  })

  it('1.3.3 kind 无法识别 → 回退默认', () => {
    writeConfig({ kind: 'unknown-runtime' })
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('electron')
  })

  it('1.3.4 非法 JSON → readRuntimeConfig 返回 null → 回退默认', () => {
    fs.mkdirSync(runtimeConfigDir, { recursive: true })
    fs.writeFileSync(runtimeConfigFile, '{not valid json')
    const cfg = readRuntimeConfig()
    expect(cfg).toBeNull()
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('electron')
  })

  it('1.4.1 node kind + 路径不存在 → 回退默认', () => {
    writeConfig({ kind: 'node', path: '/nonexistent/node' })
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('electron')
  })

  it('1.4.2 custom kind + 无 path → 回退默认', () => {
    writeConfig({ kind: 'custom' })
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('electron')
  })
})

// ─── 非默认 kind 正常解析 ──────────────────────────────────────────────────

describe('runtime 正常解析', () => {
  beforeEach(() => {
    clearProbeCache()
    if (fs.existsSync(runtimeConfigFile)) {
      fs.unlinkSync(runtimeConfigFile)
    }
  })

  it('electron kind → 返回默认 spec', () => {
    writeConfig({ kind: 'electron' })
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('electron')
    expect(spec.execPath).toBe(process.argv[0])
    expect(spec.env?.ELECTRON_RUN_AS_NODE).toBe('1')
  })

  it('node kind + 有效路径 → 返回 node spec，无额外 env', () => {
    // 用当前 node 二进制
    const nodePath = process.execPath
    writeConfig({ kind: 'node', path: nodePath })
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('node')
    expect(spec.execPath).toBe(nodePath)
    expect(spec.args).toEqual([])
    expect(spec.env).toBeUndefined()
  })

  it('deno kind + 有效路径 → args 带 run --allow-all', () => {
    const nodePath = process.execPath
    writeConfig({ kind: 'deno', path: nodePath })
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('deno')
    expect(spec.args).toEqual(['run', '--allow-all'])
  })
})

// ─── 2.3-2.4 探测 ──────────────────────────────────────────────────────────

describe('runtime 探测', () => {
  beforeEach(() => clearProbeCache())

  it('2.3.1 探测当前 node → ok=true，返回版本串', async () => {
    const result = await probeRuntime(process.execPath)
    expect(result.ok).toBe(true)
    expect(result.version).toMatch(/\d+\.\d+\.\d+/)
    expect(result.kind).toBe('node')
  })

  it('2.3.2 探测不存在的路径 → ok=false，reason=executable not found', async () => {
    const result = await probeRuntime('/definitely/not/here/node')
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('executable not found')
  })

  it('2.3.3 同一可执行文件探测结果缓存', async () => {
    const r1 = await probeRuntime(process.execPath)
    const r2 = await probeRuntime(process.execPath)
    // 同一对象引用
    expect(r1).toBe(r2)
  })

  it('2.3.4 clearProbeCache 后重新探测', async () => {
    const r1 = await probeRuntime(process.execPath)
    clearProbeCache()
    const r2 = await probeRuntime(process.execPath)
    expect(r1).not.toBe(r2)
    expect(r1.ok).toBe(true)
    expect(r2.ok).toBe(true)
  })
})

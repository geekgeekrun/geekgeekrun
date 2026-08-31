import { describe, it, expect, beforeEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import {
  resolveRuntimeSync,
  readRuntimeConfig,
  defaultRuntimeSpec,
  getRuntimeConfigFilePath,
  probeRuntime,
  clearProbeCache,
  deriveSpawnArgs,
  buildNonElectronSpec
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


// ─── 3.5 参数等价性 ──────────────────────────────────────────────────────

describe('3.5 参数等价性——跨 runtime spawn 行为对齐', () => {
  // 固定测试值：一个假想入口脚本 + 固定业务参数
  const ENTRY = '/path/to/worker-entry.mjs'
  const BIZ_ARGS = ['--task=abc', '--session=xyz', 'extra-arg']

  const specs = {
    electron: defaultRuntimeSpec(),
    node: buildNonElectronSpec('node', process.execPath),
    bun: buildNonElectronSpec('bun', process.execPath),
    deno: buildNonElectronSpec('deno', process.execPath),
    custom: buildNonElectronSpec('custom', process.execPath)
  }

  it('3.5.1 纯函数：各 runtime 入口脚本在 processArgv 中位于 execPath+spec.args 之后', () => {
    for (const [kind, spec] of Object.entries(specs)) {
      const derived = deriveSpawnArgs(spec, ENTRY, BIZ_ARGS)

      // process.argv[0] = execPath, [1..spec.args.length] = spec.args
      // entryScript 正好接在 spec.args 之后
      expect(derived.entryScriptIndex, " entryScriptIndex").toBe(spec.args.length + 1)
      expect(derived.processArgv[derived.entryScriptIndex], " entry at index").toBe(ENTRY)

      // 业务参数接在入口脚本之后
      expect(derived.bizArgsStartIndex, " bizArgsStartIndex").toBe(spec.args.length + 2)
      expect(
        derived.processArgv.slice(derived.bizArgsStartIndex),
        " bizArgs slice"
      ).toEqual(BIZ_ARGS)
    }
  })

  it('3.5.2 任务代码用 indexOf 定位入口脚本再 slice——跨 runtime 拿到相同 bizArgs', () => {
    function readBizArgs(argv: string[], entry: string): string[] {
      const idx = argv.indexOf(entry)
      expect(idx, "entry must be in argv").not.toBe(-1)
      return argv.slice(idx + 1)
    }

    for (const [kind, spec] of Object.entries(specs)) {
      const derived = deriveSpawnArgs(spec, ENTRY, BIZ_ARGS)
      const read = readBizArgs(derived.processArgv, ENTRY)
      expect(read, " readBizArgs").toEqual(BIZ_ARGS)
    }
  })

  it('3.5.3 spec.args 前缀长度：electron/node/bun/custom 都是 0，只有 deno 有 2 个', () => {
    expect(specs.electron.args.length).toBe(0)
    expect(specs.node.args.length).toBe(0)
    expect(specs.bun.args.length).toBe(0)
    expect(specs.custom.args.length).toBe(0)
    expect(specs.deno.args.length).toBe(2)
    expect(specs.deno.args).toEqual(['run', '--allow-all'])
  })

  it('3.5.4 env 差异：只有 electron 注入 ELECTRON_RUN_AS_NODE', () => {
    expect(specs.electron.env).toEqual({ ELECTRON_RUN_AS_NODE: '1' })
    expect(specs.node.env).toBeUndefined()
    expect(specs.bun.env).toBeUndefined()
    expect(specs.deno.env).toBeUndefined()
    expect(specs.custom.env).toBeUndefined()
  })

  it('3.5.5 实际 spawn：electron spec 和 node spec 的子进程 argv 布局一致', async () => {
    // 测试环境没有 electron.exe——defaultRuntimeSpec() 在 vitest 里 execPath=node.exe
    // electron spec args=[], node spec args=[]，args 前缀相同。
    // env 不同（ELECTRON_RUN_AS_NODE 有无）但不影响 argv 布局。
    const entryScript = path.join(tmpDir, 'echo-entry.mjs')
    // 让子进程直接把完整 argv 打印出来，父进程从 argv 里定位 entry 再 slice
    fs.writeFileSync(
      entryScript,
      'process.stdout.write(JSON.stringify({ argv: process.argv })); process.exit(0);'
    )

    async function runWithSpec(spec: typeof specs.electron): Promise<string[]> {
      const derived = deriveSpawnArgs(spec, entryScript, BIZ_ARGS)
      return new Promise((resolve, reject) => {
        const child = spawn(spec.execPath, derived.spawnArgs, {
          env: { ...process.env, ...(spec.env ?? {}) },
          stdio: ['ignore', 'pipe', 'pipe']
        })
        let stdout = ''
        child.stdout.on('data', d => (stdout += d.toString()))
        child.once('error', reject)
        child.once('close', code => {
          if (code !== 0) { reject(new Error("exit " + code + ": " + stdout)); return }
          try { resolve((JSON.parse(stdout) as { argv: string[] }).argv) }
          catch { reject(new Error("bad json: " + stdout)) }
        })
      })
    }

    const eArgv = await runWithSpec(specs.electron)
    const nArgv = await runWithSpec(specs.node)

    // 子进程 argv[0] 都是 node.exe（测试环境）
    expect(eArgv[0]).toBe(nArgv[0])
    // argv[1] 应该是入口脚本（因为 args 前缀都是 0 → entry 在 execPath 后即位置 1）
    expect(eArgv[1]).toBe(entryScript)
    expect(nArgv[1]).toBe(entryScript)
    // 业务参数完全一致
    expect(eArgv.slice(2)).toEqual(BIZ_ARGS)
    expect(nArgv.slice(2)).toEqual(BIZ_ARGS)
    expect(eArgv.slice(2)).toEqual(nArgv.slice(2))
  })
})
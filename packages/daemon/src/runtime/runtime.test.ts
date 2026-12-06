import { describe, it, expect, beforeEach, vi } from 'vitest'
import minimist from 'minimist'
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
  getRuntimeIncompatibility,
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
    // 只有守护进程自身用 Node 模式；任务 worker 的默认 spec 不带这个开关
    expect(spec.env).toBeUndefined()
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
    expect(spec.env).toBeUndefined()
  })

  it('node kind + 有效路径 → **回退 electron**（当前 worker 入口跑不起非 Electron 运行时）', () => {
    // 行为在 2026-09-27 变更：此前这里返回 node spec，于是 worker 被 `node out/main/index.js`
    // 拉起——实测立刻 ERR_REQUIRE_ESM（CJS 产物 + 依赖链里有 ESM 包），
    // 表现为反复短命退出、每 2 秒重启一次，用户无从归因。规范 runner-runtime
    // 「运行时能力的如实告知」要求这种不兼容在**选择时**就说清楚，
    // 所以现在一律回退默认，并由 /api/runtimes 的 candidates 告知原因。
    const nodePath = process.execPath
    writeConfig({ kind: 'node', path: nodePath })
    const spec = resolveRuntimeSync()
    expect(spec.kind).toBe('electron')
    expect(getRuntimeIncompatibility('node')).toMatch(/ERR_REQUIRE_ESM/)
  })

  it('deno kind + 有效路径 → 同样回退 electron；但 spec 构造本身仍保留正确形态', () => {
    const nodePath = process.execPath
    writeConfig({ kind: 'deno', path: nodePath })
    expect(resolveRuntimeSync().kind).toBe('electron')
    // 解析逻辑本身没删——worker 入口与 Electron 解耦之后放开即可
    expect(buildNonElectronSpec('deno', nodePath).args).toEqual(['run', '--allow-all'])
  })

  it('所有非 electron kind 都给出同一条、可读的不可用原因', () => {
    for (const kind of ['node', 'bun', 'deno', 'custom'] as const) {
      const reason = getRuntimeIncompatibility(kind)
      expect(reason, kind).toBeTruthy()
      expect(reason, kind).toMatch(/Electron/)
    }
    expect(getRuntimeIncompatibility('electron')).toBeNull()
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
  const BIZ_ARGS = ['--mode=geekAutoStartWithBossMain', '--run-record-id=7']

  const specs = {
    electron: defaultRuntimeSpec(),
    node: buildNonElectronSpec('node', process.execPath),
    bun: buildNonElectronSpec('bun', process.execPath),
    deno: buildNonElectronSpec('deno', process.execPath),
    custom: buildNonElectronSpec('custom', process.execPath)
  }

  it('3.5.1 各 runtime 下 worker 都能从 argv 解析出 --mode（这才是真正承载的性质）', () => {
    // 原用例断言 `entryScriptIndex === spec.args.length + 1`——那是 deriveSpawnArgs
    // 自己的公式，测的是它跟自己一致，与生产行为无关；该函数也从未被生产代码调用，
    // 已随本次清理删除。
    //
    // 真正承载的性质是：不管用哪个 runtime spawn，worker 侧那句
    // `minimist(process.argv.slice(1))` 都要能解析出 --mode 与 --run-record-id。
    // minimist 对具名 flag 与位置无关，所以它成立——但这要由测试钉住，
    // 而不是靠"恰好如此"。
    for (const [kind, spec] of Object.entries(specs)) {
      const spawnArgs = [...spec.args, ENTRY, ...BIZ_ARGS]
      const processArgv = [spec.execPath, ...spawnArgs]
      const parsed = minimist(processArgv.slice(1))
      expect(parsed.mode, `${kind}: --mode`).toBe('geekAutoStartWithBossMain')
      expect(String(parsed['run-record-id']), `${kind}: --run-record-id`).toBe('7')
    }
  })

  it('3.5.2 任务代码用 indexOf 定位入口脚本再 slice——跨 runtime 拿到相同 bizArgs', () => {
    function readBizArgs(argv: string[], entry: string): string[] {
      const idx = argv.indexOf(entry)
      expect(idx, 'entry must be in argv').not.toBe(-1)
      return argv.slice(idx + 1)
    }

    for (const [kind, spec] of Object.entries(specs)) {
      const processArgv = [spec.execPath, ...spec.args, ENTRY, ...BIZ_ARGS]
      expect(readBizArgs(processArgv, ENTRY), kind).toEqual(BIZ_ARGS)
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

  it('3.5.4 env：默认与内建运行时都不注入 Node 模式', () => {
    // 只有守护进程自身由界面以 ELECTRON_RUN_AS_NODE=1 拉起；任务派生路径
    // 不再保留任何隐式的 Node 模式开关。
    expect(specs.electron.env).toBeUndefined()
    expect(specs.node.env).toBeUndefined()
    expect(specs.bun.env).toBeUndefined()
    expect(specs.deno.env).toBeUndefined()
    expect(specs.custom.env).toBeUndefined()
  })

  it('3.5.5 实际 spawn：electron spec 和 node spec 的子进程 argv 布局一致', async () => {
    // 测试环境没有 electron.exe——defaultRuntimeSpec() 在 vitest 里 execPath=node.exe
    // electron spec args=[], node spec args=[]，args 前缀相同，env 都不注入额外变量。
    const entryScript = path.join(tmpDir, 'echo-entry.mjs')
    // 让子进程直接把完整 argv 打印出来，父进程从 argv 里定位 entry 再 slice
    fs.writeFileSync(
      entryScript,
      'process.stdout.write(JSON.stringify({ argv: process.argv })); process.exit(0);'
    )

    async function runWithSpec(spec: typeof specs.electron): Promise<string[]> {
      const spawnArgs = [...spec.args, entryScript, ...BIZ_ARGS]
      return new Promise((resolve, reject) => {
        const child = spawn(spec.execPath, spawnArgs, {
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
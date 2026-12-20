import { Controller, Get } from '@nestjs/common'
import {
  readRuntimeConfig,
  resolveRuntimeSync,
  probeRuntime,
  defaultRuntimeSpec,
  getRuntimeConfigFilePath,
  getRuntimeIncompatibility,
  type ProbeResult,
  type RuntimeKind
} from './runtime.js'

/**
 * `/api/runtimes` — 返回"当前生效运行时 + 探测结论"。
 *
 * D5 设计原则：返回探测结论，不是配置回显。
 *   - `config` 仅用于诊断"用户写了什么"（缺省文件不存在时为 null）
 *   - `resolved` 是 daemon 实际用于 spawn 的 RuntimeSpec（可能因回退而 ≠ config）
 *   - `activeProbe` 是对 resolved.execPath 的实时探测结论（ok/version/reason）
 *   - `defaultProbe` 是对默认 Electron runtime 的探测（用来对比"如果不用配置会怎样"）
 *
 * 全部在 handler 里同步构造 + 一次 await——探测结果有 5min 进程内缓存，
 * 频繁调用也不会重复 spawn。
 */
@Controller('api/runtimes')
export class RuntimesController {
  @Get()
  async getRuntimes(): Promise<RuntimesResponse> {
    const config = readRuntimeConfig()
    const resolved = resolveRuntimeSync(config)
    const def = defaultRuntimeSpec()

    const [activeProbe, defaultProbe] = await Promise.all([
      probeRuntime(resolved.execPath),
      probeRuntime(def.execPath)
    ])

    // 候选运行时及各自能不能用——规范「运行时能力的如实告知」要求列出
    // 候选与**不可用原因**，让界面能在用户选择时就说清楚，而不是等任务崩了才知道
    const candidates: RuntimeCandidate[] = (
      ['electron', 'node', 'bun', 'deno', 'custom'] as RuntimeKind[]
    ).map((kind) => {
      const reason = getRuntimeIncompatibility(kind)
      return { kind, compatible: reason === null, incompatibleReason: reason }
    })

    return {
      configFilePath: getRuntimeConfigFilePath(),
      candidates,
      config,
      resolved: {
        kind: resolved.kind,
        execPath: resolved.execPath,
        args: resolved.args,
        env: resolved.env ?? null
      },
      activeProbe,
      defaultProbe,
      // 便捷字段：daemon 里的 worker 用什么 spawn
      activeKind: resolved.kind,
      usingDefault: resolved.kind === 'electron' && !config
    }
  }
}

/** `/api/runtimes` 的响应 shape——类型内联到此文件，避免 runtime.ts 依赖 Nest */
export interface ResolvedRuntimeView {
  kind: string
  execPath: string
  args: string[]
  env: Record<string, string> | null
}

/** 一个候选运行时及其可用性判断 */
export interface RuntimeCandidate {
  kind: string
  compatible: boolean
  /** 不可用时的原因；可用时为 null */
  incompatibleReason: string | null
}

export interface RuntimesResponse {
  /** runtime.json 的绝对路径（诊断用） */
  configFilePath: string
  /** 候选运行时及其可用性——供界面在**选择时**就告知限制 */
  candidates: RuntimeCandidate[]
  /** runtime.json 的原始解析结果；文件不存在或非法时为 null */
  config: ReturnType<typeof readRuntimeConfig>
  /** daemon 实际会用的 spawn 规格（经过回退） */
  resolved: ResolvedRuntimeView
  /** 对 resolved.execPath 的探测结论 */
  activeProbe: ProbeResult
  /** 对默认 Electron runtime 的探测结论 */
  defaultProbe: ProbeResult
  /** 实际生效的 kind */
  activeKind: string
  /** 是否完全没走任何非默认配置（config=null + kind=electron） */
  usingDefault: boolean
}

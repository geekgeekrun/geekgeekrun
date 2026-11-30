/**
 * write-gate.test.ts —— 写权限默认关闭回归测试
 *
 * spec 3.3：未开启写权限时，工具列表中不含任何写类工具。
 * 测试用 Mock McpServer 验证 registerTools 行为。
 */
import { describe, it, expect } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  registerTools,
  READ_TOOL_NAMES,
  WRITE_TOOL_NAMES,
  ALL_TOOL_NAMES,
  PENDING_WRITE_TOOL_NAMES,
  ALL_PENDING_TOOL_NAMES
} from './tools/index.js'
import { DaemonClient } from './daemon-client.js'

/** Mock McpServer 只记录被注册的工具名 */
function createMockMcp(): McpServer & { _registered: string[] } {
  const registered: string[] = []
  const mock: any = {
    _registered: registered,
    tool: (name: string, ..._args: unknown[]) => {
      registered.push(name)
      return {}
    }
  }
  return mock
}

function createMockClient(): DaemonClient {
  // 纯占位，handler 不被真正调用
  return new DaemonClient({ baseUrl: 'http://127.0.0.1:1', token: 'test' })
}

describe('write-gate', () => {
  it('writeEnabled=false 时只注册只读工具，不含写类', () => {
    const mcp = createMockMcp()
    registerTools({ mcp, client: createMockClient(), writeEnabled: false })

    // 注册的工具数 === 只读工具数
    expect(mcp._registered.length).toBe(READ_TOOL_NAMES.length)

    // 每个只读工具都注册了
    for (const name of READ_TOOL_NAMES) {
      expect(mcp._registered).toContain(name)
    }

    // 没有任何写类工具
    for (const name of WRITE_TOOL_NAMES) {
      expect(mcp._registered).not.toContain(name)
    }
  })

  it('writeEnabled=true 时注册全部工具', () => {
    const mcp = createMockMcp()
    registerTools({ mcp, client: createMockClient(), writeEnabled: true })

    expect(mcp._registered.length).toBe(ALL_TOOL_NAMES.length)
    for (const name of ALL_TOOL_NAMES) {
      expect(mcp._registered).toContain(name)
    }
  })

  it('写类工具名清单固定不变（避免未来偷偷加新的写类工具却忘了 gate）', () => {
    // 这是一个保护性测试：如果有人加了新的写类工具，
    // 必须同时更新 WRITE_TOOL_NAMES 数组——否则 writeEnabled=false 时它也会被注册
    expect(WRITE_TOOL_NAMES).toEqual([
      'start_task',
      'stop_task',
      // 2026-09-27 并回：对端已由 daemon-config-api / schedules-engine 落地
      'update_config',
      // 2026-11-28：把用户的一句话写成筛选条件（写入 boss.json）
      'configure_filters',
      'upsert_schedule',
      // 2026-11-29：Skill 启动前自检（只会升级本程序安装且较低的副本）
      'ensure_skill_version',
      // 2026-11-29：以本次 Agent 上传为准导入简历（历史停用、不回读正文）
      'import_resumes'
    ])
    // 只剩 tail_logs 仍无对端（/api/logs/tail 未实现）
    expect(PENDING_WRITE_TOOL_NAMES).toEqual([])
  })

  it('默认不注册依赖未落地端点的工具——宁可少一个，也不要留一个会骗人的', () => {
    const mcp = createMockMcp()
    registerTools({ mcp, client: createMockClient(), writeEnabled: true })
    for (const name of ALL_PENDING_TOOL_NAMES) {
      expect(mcp._registered).not.toContain(name)
    }
  })

  it('打开开关后，待落地工具才注册', () => {
    const mcp = createMockMcp()
    registerTools({
      mcp,
      client: createMockClient(),
      writeEnabled: true,
      pendingEndpointsReady: true
    })
    for (const name of [...ALL_TOOL_NAMES, ...ALL_PENDING_TOOL_NAMES]) {
      expect(mcp._registered).toContain(name)
    }
  })

  it('只读工具名清单与写类不重叠', () => {
    const overlap = ALL_TOOL_NAMES.filter((n) => WRITE_TOOL_NAMES.includes(n as any))
    // 任何写类工具都不应出现在只读列表
    for (const wn of WRITE_TOOL_NAMES) {
      expect(READ_TOOL_NAMES).not.toContain(wn)
    }
    expect(overlap.length).toBeGreaterThanOrEqual(WRITE_TOOL_NAMES.length)
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'

const track = vi.hoisted(() => vi.fn())
vi.mock('../analytics.js', () => ({ getMcpAnalytics: () => ({ track }) }))

import { registerTools } from './index.js'

type Handler = (args: Record<string, unknown>) => Promise<{ content: Array<{ type: string; text: string }> }>

function setup(mcpClient: Record<string, unknown>, writeEnabled = true) {
  const handlers = new Map<string, Handler>()
  const mcp = {
    tool(name: string, _desc: string, _schema: unknown, handler: Handler) {
      handlers.set(name, handler)
    }
  }
  registerTools({ mcp: mcp as never, client: mcpClient as never, writeEnabled })
  return handlers
}

beforeEach(() => {
  track.mockClear()
})

describe('MCP 工具埋点', () => {
  it('成功与错误输出都上报 mcp_tool_called 且不含工具返回内容', async () => {
    const handlers = setup({
      listTasks: vi.fn(async () => [{ workerId: 'w1', note: 'VISIBLE_VALUE' }]),
      getTask: vi.fn(async () => {
        throw new Error('not found')
      })
    })
    const res = await handlers.get('list_tasks')!({})
    expect(res.content[0].text).toContain('VISIBLE_VALUE')
    expect(track).toHaveBeenCalledWith('mcp_tool_called', {
      tool_name: 'list_tasks',
      ok: true,
      duration_ms: expect.any(Number),
      write_enabled: true
    })
    const payload = JSON.stringify(track.mock.calls[0][1])
    expect(payload).not.toContain('VISIBLE_VALUE')

    track.mockClear()
    const failed = await handlers.get('get_task_status')!({ workerId: 'missing' })
    expect(failed.content[0].text).toMatch(/^Error:/)
    expect(track).toHaveBeenCalledWith(
      'mcp_tool_called',
      expect.objectContaining({ tool_name: 'get_task_status', ok: false, write_enabled: true })
    )
  })
})

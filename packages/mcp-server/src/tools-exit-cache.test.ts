/**
 * get_task_status 的退出原因回退。
 *
 * 守护进程在任务退出后把 worker 从表里删掉，状态查询变成 404；MCP 会话缓存了
 * `worker-exited`，此时应回退返回 lastExit，而不是让 Agent 只看到「任务没了」。
 */
import { describe, expect, it, vi } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { DaemonClient } from './daemon-client.js'
import { registerTools } from './tools/index.js'

type Handler = (args: Record<string, unknown>) => Promise<{
  content: Array<{ type: string; text: string }>
}>

const lastExit = {
  workerId: 'geekAutoStartWithBossMain',
  taskId: 'task-1',
  code: 'BROWSER_LAUNCH_FAILED',
  message: '浏览器初始化反复失败',
  detail: { attempts: 3 },
  at: 1_700_000_000_000
}

function setup(options: {
  getTask: () => Promise<unknown>
  session?: { getLastExit: (workerId: string) => unknown; clearLastExit: (workerId: string) => void }
}) {
  const handlers = new Map<string, Handler>()
  const mcp = {
    tool: (name: string, _desc: string, _schema: unknown, handler: Handler) => {
      handlers.set(name, handler)
      return {}
    }
  } as unknown as McpServer
  const client = {
    getTask: vi.fn(options.getTask),
    startKnownTask: vi.fn(async ({ workerId }: { workerId: string }) => ({
      success: true,
      workerId,
      taskId: 'task-new'
    }))
  } as unknown as DaemonClient

  registerTools({ mcp, client, writeEnabled: true, session: options.session })

  return { handlers, client }
}

function textOf(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content.map((item) => item.text).join('\n')
}

describe('get_task_status 的退出原因回退', () => {
  it('daemon 404 且会话缓存有记录时返回 status=exited', async () => {
    const session = {
      getLastExit: vi.fn(() => lastExit),
      clearLastExit: vi.fn()
    }
    const { handlers } = setup({
      getTask: async () => {
        throw new Error('daemon GET /api/tasks/w -> 404: worker not found')
      },
      session
    })

    const text = textOf(await handlers.get('get_task_status')!({ workerId: 'geekAutoStartWithBossMain' }))
    expect(JSON.parse(text)).toEqual({
      workerId: 'geekAutoStartWithBossMain',
      status: 'exited',
      lastExit,
      source: 'session-cache'
    })
  })

  it('运行中状态优先，不读缓存', async () => {
    const session = {
      getLastExit: vi.fn(() => lastExit),
      clearLastExit: vi.fn()
    }
    const { handlers } = setup({
      getTask: async () => ({ workerId: 'w', status: 'running', uptime: 1 }),
      session
    })

    const text = textOf(await handlers.get('get_task_status')!({ workerId: 'w' }))
    expect(JSON.parse(text)).toMatchObject({ status: 'running' })
    expect(session.getLastExit).not.toHaveBeenCalled()
  })

  it('404 但没有缓存时保持原有错误，不伪造退出原因', async () => {
    const { handlers } = setup({
      getTask: async () => {
        throw new Error('daemon GET /api/tasks/w -> 404: worker not found')
      },
      session: { getLastExit: () => null, clearLastExit: () => {} }
    })

    const text = textOf(await handlers.get('get_task_status')!({ workerId: 'w' }))
    expect(text).toMatch(/^Error:/)
    expect(text).toMatch(/404/)
  })

  it('start_task 成功后清掉同 workerId 的旧退出原因', async () => {
    const session = {
      getLastExit: () => lastExit,
      clearLastExit: vi.fn()
    }
    const { handlers } = setup({ getTask: async () => ({}), session })

    await handlers.get('start_task')!({ workerId: 'geekAutoStartWithBossMain', persistent: false })
    expect(session.clearLastExit).toHaveBeenCalledWith('geekAutoStartWithBossMain')
  })
})

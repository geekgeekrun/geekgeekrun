import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bootstrapDaemonService, type DaemonServiceHandle } from '@geekgeekrun/daemon'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'
import { DaemonClient } from './daemon-client.js'
import { registerTools, ALL_TOOL_NAMES } from './tools/index.js'

/**
 * 工具契约：**每一个被注册的工具，都要能打通真实守护进程**。
 *
 * `redactor.ts` 的注释里写着「回归测试将遍历全部工具输出」——那个测试一直没写。
 * 代价是 11 个工具里 7 个打不通，而且是两类不同的错：
 *   - 5 个指向压根不存在的端点（/api/config、/api/schedules、/api/logs/tail）
 *   - 2 个查询名写错（chat_records / job_library，daemon 认的是
 *     autoStartChatRecord / jobLibrary）
 * 两类都只在真正发出请求时才暴露，mock 掉 client 的测试永远看不见。
 *
 * 所以这里起真实 daemon，逐个工具真调一次，断言输出不是 `Error:` 开头。
 */

let daemon: DaemonServiceHandle
let tempDir: string
let prevRuntimeDir: string | undefined
let prevEntryArgs: string | undefined
let prevWorkerCommand: string | undefined
let prevSkillHome: string | undefined
let client: DaemonClient
/** name -> handler，由 registerTools 经 mock McpServer 收集 */
const handlers = new Map<string, (args: Record<string, unknown>) => Promise<ToolResult>>()

type ToolResult = { content: Array<{ type: string; text: string }> }

/**
 * 凭据边界回归用的哨兵值。
 *
 * 放进 `resumes.json` 与 cookie storage——如果哪个工具（现在或将来）把文件内容
 * 带出来，下面的遍历会直接失败。值本身没有意义，只要够独特。
 */
const SENSITIVE_MARKER = 'GGR_SENSITIVE_MARKER_7f3a9c'

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mcp-contract-'))
  // 本文件独占运行时目录：这里的 update_config / upsert_schedule 会**真的写文件**，
  // 只隔离锁文件路径不够——配置与 schedules 走的是 getRuntimeFolderPath()。
  // 不隔离的话会把 schedules.json 落进共享测试 HOME，导致别的用例里
  // readScheduleCount() > 0、守护进程不再空转退出（实际踩过）。
  prevRuntimeDir = process.env[RUNTIME_DIR_ENV_KEY]
  process.env[RUNTIME_DIR_ENV_KEY] = tempDir
  // ensure_skill_version 会扫描/可能写入技能目录：绝不能碰真实用户 HOME
  prevSkillHome = process.env.GEEKGEEKRUN_SKILL_HOME
  process.env.GEEKGEEKRUN_SKILL_HOME = path.join(tempDir, 'skill-home')

  // 写入带哨兵值的配置文件与凭据样例。它们只用于断言「工具输出不含内容」，
  // 不会被任何工具读取；get_config 只应返回文件名与 mtime。
  fs.mkdirSync(path.join(tempDir, 'config'), { recursive: true })
  fs.writeFileSync(
    path.join(tempDir, 'config', 'resumes.json'),
    JSON.stringify([{ content: `${SENSITIVE_MARKER}_RESUME` }])
  )
  // configure_filters 的 ai 模式只校验 llm.json 是否可用，不会真的请求模型
  fs.writeFileSync(
    path.join(tempDir, 'config', 'llm.json'),
    JSON.stringify([
      {
        providerCompleteApiUrl: 'https://example.invalid/v1',
        providerApiSecret: 'test-secret',
        model: 'test-model',
        enabled: true
      }
    ])
  )
  fs.mkdirSync(path.join(tempDir, 'storage'), { recursive: true })
  fs.writeFileSync(
    path.join(tempDir, 'storage', 'boss-cookies.json'),
    JSON.stringify([{ name: 'sessionid', value: `${SENSITIVE_MARKER}_COOKIE` }])
  )

  // 已知 worker 的启动参数由「界面链路」提供。测试里没有 Electron，
  // 用 test-only 覆盖把入口参数换成一段会常驻的 node 脚本——这样 start_task
  // 仍然走**真实的 /api/tasks/known → spawn** 路径，而不是被 mock 掉。
  prevEntryArgs = process.env.GEEKGEEKRUN_UI_ENTRY_ARGS
  prevWorkerCommand = process.env.GEEKGEEKRUN_KNOWN_WORKER_COMMAND
  process.env.GEEKGEEKRUN_UI_ENTRY_ARGS = JSON.stringify(['-e', 'setInterval(() => {}, 1000)', '--'])
  process.env.GEEKGEEKRUN_KNOWN_WORKER_COMMAND = process.execPath

  const lockFilePath = path.join(tempDir, 'run', 'daemon.lock')
  daemon = await bootstrapDaemonService({
    version: '0.0.0-tool-contract',
    lockFilePath,
    keepAlive: true
  })
  client = new DaemonClient({ lockFilePath })

  const mcp = {
    tool: (
      name: string,
      _desc: string,
      _schema: unknown,
      handler: (args: Record<string, unknown>) => Promise<ToolResult>
    ) => {
      handlers.set(name, handler)
      return {}
    }
  } as never
  registerTools({ mcp, client, writeEnabled: true })
})

afterAll(async () => {
  try {
    await daemon.close()
  } catch {
    /* 已关 */
  }
  if (prevRuntimeDir === undefined) delete process.env[RUNTIME_DIR_ENV_KEY]
  else process.env[RUNTIME_DIR_ENV_KEY] = prevRuntimeDir
  if (prevEntryArgs === undefined) delete process.env.GEEKGEEKRUN_UI_ENTRY_ARGS
  else process.env.GEEKGEEKRUN_UI_ENTRY_ARGS = prevEntryArgs
  if (prevWorkerCommand === undefined) delete process.env.GEEKGEEKRUN_KNOWN_WORKER_COMMAND
  else process.env.GEEKGEEKRUN_KNOWN_WORKER_COMMAND = prevWorkerCommand
  if (prevSkillHome === undefined) delete process.env.GEEKGEEKRUN_SKILL_HOME
  else process.env.GEEKGEEKRUN_SKILL_HOME = prevSkillHome
  fs.rmSync(tempDir, { recursive: true, force: true })
})

const textOf = (r: ToolResult) => r.content.map((c) => c.text).join('\n')

describe('注册清单', () => {
  it('registerTools 注册的就是 ALL_TOOL_NAMES，不多不少', () => {
    expect([...handlers.keys()].sort()).toEqual([...ALL_TOOL_NAMES].sort())
  })

  it('不注册读取配置文件正文/凭据文件/简历正文的工具', () => {
    for (const name of ALL_TOOL_NAMES) {
      // import_resumes 是只写的导入工具，不读取已有简历正文；读取/导出类仍然禁止
      expect(name).not.toMatch(/config_file|read_file|read_cookie|read_resume|export/i)
    }
  })
})

describe('每个已注册工具都打得通真实 daemon', () => {
  /** 各工具的最小可用入参 */
  const ARGS: Record<string, Record<string, unknown>> = {
    list_tasks: {},
    get_task_status: { workerId: 'geekAutoStartWithBossMain' },
    query_chat_records: { pageNo: 1, pageSize: 5 },
    query_job_library: { pageNo: 1, pageSize: 5 },
    start_task: {
      // 只报 worker 名——工具层不再接受 command/args（规范禁止任意命令逃生舱）
      workerId: 'geekAutoStartWithBossMain',
      persistent: true
    },
    stop_task: { workerId: 'geekAutoStartWithBossMain' },
    get_config: {},
    get_startup_state: {},
    list_schedules: {},
    // 不要写 llm.json：下面的 configure_filters 依赖 beforeAll 里写入的可用配置
    update_config: { name: 'dingtalk.json', data: { webhook: 'https://example.invalid' } },
    configure_filters: { prompt: '杭州 前端 25-40K', matchType: 'ai' },
    upsert_schedule: { id: 'contract-sched', taskName: 'contract-task', intervalMinutes: 60, enabled: true },
    // 技能根目录在 beforeAll 里指向临时目录，这里只会扫描空目录
    ensure_skill_version: {},
    import_resumes: {
      resumes: [
        {
          alias: '合同测试简历',
          enabled: false,
          content: {
            name: '合同测试候选人',
            expectJob: '前端工程师',
            geekWorkExpList: [
              {
                company: '示例公司',
                positionName: '前端',
                startYearMon: '2021-01',
                endYearMon: '2023-01',
                performance: '',
                workDescription: '- 前端开发'
              }
            ]
          }
        }
      ]
    }
  }

  // start_task 要先跑，stop_task 最后跑；其余顺序无所谓
  const ORDER = [
    'start_task',
    'list_tasks',
    'get_task_status',
    'query_chat_records',
    'query_job_library',
    'get_config',
    'get_startup_state',
    'update_config',
    'configure_filters',
    'list_schedules',
    'upsert_schedule',
    'ensure_skill_version',
    'import_resumes',
    'stop_task'
  ]

  it('ORDER 覆盖了全部已注册工具（新增工具不会被漏掉）', () => {
    expect([...ORDER].sort()).toEqual([...ALL_TOOL_NAMES].sort())
  })

  for (const name of ORDER) {
    it(`${name} 不返回 Error`, async () => {
      const handler = handlers.get(name)
      expect(handler, `${name} 应当已注册`).toBeDefined()
      const out = textOf(await handler!(ARGS[name] ?? {}))
      expect(out.startsWith('Error:'), `${name} 返回了错误：${out.slice(0, 200)}`).toBe(false)
      // 凭据边界：任何工具的输出（含错误信息）都不得带出哨兵值
      expect(out, `${name} 输出了敏感样例`).not.toContain(SENSITIVE_MARKER)
    })
  }
})

describe('记录查询名与 daemon 侧一致', () => {
  it('DaemonClient.RECORD_QUERY_NAMES 里的每个名字都被 daemon 接受', async () => {
    for (const name of DaemonClient.RECORD_QUERY_NAMES) {
      const res = await fetch(
        `http://127.0.0.1:${daemon.port}/api/records/${name}?pageNo=1&pageSize=1`,
        { headers: { authorization: `Bearer ${daemon.token}` } }
      )
      expect(res.status, `查询名 ${name} 应当被 daemon 接受`).not.toBe(404)
    }
  })

  it('写错的查询名会被 daemon 拒绝——证明上面那条断言是有效的', async () => {
    const res = await fetch(`http://127.0.0.1:${daemon.port}/api/records/chat_records`, {
      headers: { authorization: `Bearer ${daemon.token}` }
    })
    expect(res.status).toBe(404)
  })
})

describe('已知 worker 端点拒绝白名单之外的入口', () => {
  it('launchBossSite 是内部辅助进程，不能由 Agent 启动', async () => {
    const res = await fetch(`http://127.0.0.1:${daemon.port}/api/tasks/known`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${daemon.token}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ workerId: 'launchBossSite', persistent: false })
    })
    expect(res.status).toBe(400)
    const body = (await res.json()) as { message?: string }
    expect(body.message).toContain('未知的 worker')
  })
})

/**
 * tools/index.ts —— MCP 工具集（McpServer 高层 API）
 *
 * 只读 7 个 + 写类 7 个，另有 1 个 `tail_logs` 因对端端点尚未实现而不注册。
 * 写类工具通过 `writeEnabled` 开关控制：
 * - 默认关闭：工具不注册，listTools 时不会出现（design D3）
 * - 开启后才注册
 *
 * paramsSchema 用 zod 定义，McpServer 会自动转 JSON Schema 暴露给客户端。
 * 所有 handler 的**成功输出与错误信息**都经 `redact()` 脱敏后返回。
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { KNOWN_WORKER_MODES } from '@geekgeekrun/protocol/worker-modes.mjs'
import { DaemonClient } from '../daemon-client.js'
import { redact } from '../redactor.js'
import type { McpDaemonSession } from '../session.js'
import { getMcpAnalytics } from '../analytics.js'
import { classifyError } from '@geekgeekrun/utils/analytics/error-classify.mjs'

// ─── zod params schema ────────────────────────────────────────────────────

const listTasksSchema = z.object({})

const getTaskStatusSchema = z.object({
  workerId: z.string().describe('worker 标识')
})

const queryChatRecordsSchema = z.object({
  pageNo: z.number().int().positive().optional().default(1),
  pageSize: z.number().int().positive().max(500).optional().default(50)
})

const queryJobLibrarySchema = z.object({
  pageNo: z.number().int().positive().optional().default(1),
  pageSize: z.number().int().positive().max(500).optional().default(50)
})

/**
 * daemon 认识的查询名。**必须**与 `daemon/src/data/queries.ts` 的 QUERY_SPECS 一致。
 *
 * 曾经这里传的是 `chat_records` / `job_library`，daemon 侧压根没有这两个名字，
 * 一调就 404（UNKNOWN_RECORD_QUERY）。名字写死在这里并由集成测试覆盖。
 */
const RECORD_QUERY = {
  chatStartup: 'autoStartChatRecord',
  jobLibrary: 'jobLibrary'
} as const

const getConfigSchema = z.object({})

const getStartupStateSchema = z.object({})

const listSchedulesSchema = z.object({})

const tailLogsSchema = z.object({
  lines: z.number().int().positive().max(2000).optional().default(100)
})

const startTaskSchema = z.object({
  workerId: z
    .enum([...KNOWN_WORKER_MODES] as [string, ...string[]])
    .describe(`要启动的已知 worker：${KNOWN_WORKER_MODES.join(' / ')}`),
  persistent: z.boolean().optional().default(false).describe('是否常驻（不随 MCP 退出停止）')
})

const stopTaskSchema = z.object({
  workerId: z.string().describe('worker 标识')
})

const updateConfigSchema = z.object({
  name: z.string().describe('配置文件名，如 llm.json（须在守护进程白名单内）'),
  data: z.unknown().describe('整份写入的内容——端点语义是覆盖，不是合并')
})

const configureFiltersSchema = z.object({
  prompt: z.string().describe('用户描述的职位筛选条件（原文）'),
  matchType: z
    .enum(['regex', 'ai'])
    .describe('regex = 按“使用大模型生成筛选条件”生成字符串/正则规则；ai = 把这句话原样写成 AI 筛选 Prompt')
})

const ensureSkillVersionSchema = z.object({
  downgradeToolIds: z
    .array(z.string())
    .optional()
    .default([])
    .describe('仅在用户明确选择「降级覆盖」后填入对应工具 id；默认空数组，不会覆盖较新的本地 Skill')
})

const importResumesSchema = z.object({
  resumes: z
    .array(
      z.object({
        content: z
          .record(z.unknown())
          .describe(
            '已解析的结构化简历（字段与应用「从文件解析简历内容」一致：name/expectJob/geekWorkExpList/geekProjExpList/educationList 等）'
          ),
        alias: z.string().max(30).optional().describe('简历别名；缺省为「简历N」'),
        enabled: z.boolean().optional().default(true).describe('是否参与 AI 匹配与已读不回生成')
      })
    )
    .min(1)
    .describe('本次用户上传并已解析的全部简历；一次调用原子写入')
})

/**
 * 定时任务的形状**是固定间隔，不是 cron**。
 *
 * 原 schema 写的是 `{ id, name, cron }`——那是提案初稿的设想。实际拍板时明确
 * 「固定间隔（小时/天），不做 cron 表达式（对普通用户太复杂，且要引依赖）」，
 * 守护进程实现的也是 `{ taskName, intervalMinutes }`。两者错配会让每次调用都 400，
 * 契约测试正是在此处发现的。
 */
const upsertScheduleSchema = z.object({
  id: z.string().describe('定时任务标识，已存在则更新'),
  taskName: z.string().describe('要启动的任务名，如 geekAutoStartWithBossMain'),
  intervalMinutes: z.number().int().positive().describe('间隔分钟数'),
  enabled: z.boolean().optional().default(true)
})

// ─── 类型导出 ─────────────────────────────────────────────────────────────

export interface RegisterOptions {
  mcp: McpServer
  client: DaemonClient
  writeEnabled: boolean
  /**
   * 是否注册依赖「尚未落地端点」的工具。
   *
   * 目前只剩 `tail_logs`（`/api/logs/tail` 不存在）。默认 false：
   * listTools 里看得见、一调就报错，会诱导 LLM 客户端反复重试并据此编造结论。
   * 宁可少一个工具，不要留一个会骗人的工具。
   */
  pendingEndpointsReady?: boolean
  /**
   * 当前 MCP 会话。用于两件事：
   *  - `get_task_status` 在 daemon 404 时回退读取最近一次 `worker-exited`；
   *  - `start_task` 成功时清掉同 workerId 的旧退出原因。
   * 测试可省略。
   */
  session?: Pick<McpDaemonSession, 'getLastExit' | 'clearLastExit'>
}

// 用于测试：列出所有工具名
export const READ_TOOL_NAMES = [
  'list_tasks',
  'get_task_status',
  'query_chat_records',
  'query_job_library',
  // 2026-09-27 解封：对端已由 daemon-config-api / schedules-engine 落地
  'get_config',
  // 2026-11-28：启动前检查（协议 / 筛选摘要），对端为 /api/startup-state
  'get_startup_state',
  'list_schedules'
] as const

export const WRITE_TOOL_NAMES = [
  'start_task',
  'stop_task',
  'update_config',
  'configure_filters',
  'upsert_schedule',
  'ensure_skill_version',
  'import_resumes'
] as const

/** 对端端点尚未实现，默认不注册（见 RegisterOptions.pendingEndpointsReady） */
export const PENDING_READ_TOOL_NAMES = ['tail_logs'] as const
export const PENDING_WRITE_TOOL_NAMES = [] as const

export const ALL_TOOL_NAMES = [...READ_TOOL_NAMES, ...WRITE_TOOL_NAMES] as const
export const ALL_PENDING_TOOL_NAMES = [
  ...PENDING_READ_TOOL_NAMES,
  ...PENDING_WRITE_TOOL_NAMES
] as const

// ─── Handler 注册 ──────────────────────────────────────────────────────────

type ToolResult = { content: Array<{ type: 'text'; text: string }> }

function ok(data: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(redact(data), null, 2) }] }
}

function fail(message: string): ToolResult {
  // 错误信息同样要脱敏：daemon 的 4xx/5xx body 可能回显调用方刚写入的内容
  // （例如 update_config 的校验错误），规范要求「日志与错误信息同样不泄漏凭据」。
  return { content: [{ type: 'text', text: `Error: ${redact(message)}` }] }
}

/** daemon 的「worker 不在表里」在 HTTP 层是 404；错误文本见 daemon-client。 */
function isTaskNotFound(message: string): boolean {
  return /\b404\b/.test(message) || /not found/i.test(message)
}

export function registerTools({
  mcp: rawMcp,
  client,
  writeEnabled,
  pendingEndpointsReady = false,
  session
}: RegisterOptions): void {
  const mcp = new Proxy(rawMcp as McpServer, {
    get(target, prop, receiver) {
      if (prop === 'tool') {
        return (
          name: string,
          description: string,
          paramsSchema: unknown,
          handler: (...args: any[]) => Promise<any>
        ) =>
          (target.tool as any)(name, description, paramsSchema, async (...args: any[]) => {
            const startedAt = Date.now()
            try {
              const result = await handler(...args)
              const text = result?.content?.[0]?.text
              const isErrorText = typeof text === 'string' && text.startsWith('Error:')
              getMcpAnalytics().track('mcp_tool_called', {
                tool_name: name,
                ok: !isErrorText,
                duration_ms: Math.max(0, Date.now() - startedAt),
                ...(isErrorText ? { error_code: 'tool_error' } : {}),
                write_enabled: Boolean(writeEnabled)
              })
              return result
            } catch (err) {
              getMcpAnalytics().track('mcp_tool_called', {
                tool_name: name,
                ok: false,
                duration_ms: Math.max(0, Date.now() - startedAt),
                error_code: classifyError(err),
                write_enabled: Boolean(writeEnabled)
              })
              throw err
            }
          })
      }
      return Reflect.get(target, prop, receiver)
    }
  })
  // ─── 只读工具（恒注册） ──────────────────────────────────────────────

  mcp.tool('list_tasks', '列出所有运行中的 worker 及其状态（uptime、重启次数、最新截图时间）', listTasksSchema.shape, async () => {
    try {
      return ok(await client.listTasks())
    } catch (e) { return fail((e as Error).message) }
  })

  mcp.tool(
    'get_task_status',
    '查询单个 worker 的状态，返回当前阶段、已运行时长、重启次数与最新截图（base64）。任务已退出时，若本次 MCP 会话收到过 worker-exited，会返回 status="exited" 与 lastExit（code/message/detail/at）。',
    getTaskStatusSchema.shape,
    async ({ workerId }) => {
      try {
        return ok(await client.getTask(workerId))
      } catch (e) {
        const message = (e as Error).message
        if (isTaskNotFound(message)) {
          const lastExit = session?.getLastExit(workerId)
          if (lastExit) {
            return ok({
              workerId,
              status: 'exited',
              lastExit,
              source: 'session-cache'
            })
          }
        }
        return fail(message)
      }
    }
  )

  mcp.tool('query_chat_records', '按分页查询开聊记录列表。返回字段不含 cookie 等凭据内容。', queryChatRecordsSchema.shape, async ({ pageNo, pageSize }) => {
    try {
      return ok(await client.queryRecords(RECORD_QUERY.chatStartup, pageNo, pageSize))
    } catch (e) { return fail((e as Error).message) }
  })

  mcp.tool('query_job_library', '按分页查询职位库。可按公司名或状态过滤。', queryJobLibrarySchema.shape, async ({ pageNo, pageSize }) => {
    try {
      return ok(await client.queryRecords(RECORD_QUERY.jobLibrary, pageNo, pageSize))
    } catch (e) { return fail((e as Error).message) }
  })

  mcp.tool('get_config', '列出配置文件及其修改时间。只返回清单，不含文件内容，因此不会带出凭据。', getConfigSchema.shape, async () => {
    try {
      return ok(await client.getConfig())
    } catch (e) { return fail((e as Error).message) }
  })

  mcp.tool('get_startup_state', '返回启动前置状态：用户协议是否已同意（agreementAccepted）、筛选条件是否已配置（filters.configured）及筛选摘要。只返回摘要，不含 cookie、简历或配置全文。', getStartupStateSchema.shape, async () => {
    try {
      return ok(await client.getStartupState())
    } catch (e) { return fail((e as Error).message) }
  })

  mcp.tool('list_schedules', '列出所有定时任务及其执行状态（含 nextRunAt / lastRunAt / lastError）。', listSchedulesSchema.shape, async () => {
    try {
      return ok(await client.listSchedules())
    } catch (e) { return fail((e as Error).message) }
  })

  // —— 依赖尚未落地的 /api/logs/tail，默认不注册 ——
  if (pendingEndpointsReady) {
    mcp.tool('tail_logs', '读取守护进程日志尾部。返回内容已脱敏，不含凭据片段。', tailLogsSchema.shape, async ({ lines }) => {
      try {
        return ok(await client.tailLogs(lines))
      } catch (e) { return fail((e as Error).message) }
    })
  }

  // ─── 写类工具（按需注册） ─────────────────────────────────────────────

  if (!writeEnabled) return

  mcp.tool(
    'start_task',
    `启动一个已知 worker 任务（${KNOWN_WORKER_MODES.join(' / ')}）。立即返回 taskId——任务长时运行，用轮询 get_task_status 跟进进展。默认归属当前 MCP 会话（进程退出时自动停止）；设 persistent=true 声明常驻。`,
    startTaskSchema.shape,
    async ({ workerId, persistent }) => {
      try {
        const result = await client.startKnownTask({ workerId, persistent })
        // 新任务可能复用同一个 workerId；旧退出原因不能留给这次任务
        session?.clearLastExit(workerId)
        return ok(result)
      } catch (e) { return fail((e as Error).message) }
    }
  )

  mcp.tool(
    'stop_task',
    '停止一个运行中的 worker。先 SIGTERM 优雅退出，8 秒后强杀进程树。',
    stopTaskSchema.shape,
    async ({ workerId }) => {
      try {
        return ok(await client.stopTask(workerId))
      } catch (e) { return fail((e as Error).message) }
    }
  )

  mcp.tool(
    'update_config',
    '整份覆盖写入一个配置文件。name 必须是守护进程白名单内的配置文件；凭据类文件不在白名单内，会被拒绝。',
    updateConfigSchema.shape,
    async ({ name, data }) => {
      try {
        return ok(await client.updateConfig(name, data))
      } catch (e) { return fail((e as Error).message) }
    }
  )

  mcp.tool(
    'configure_filters',
    '把用户的一句话写成筛选条件：matchType=regex 时按「使用大模型生成筛选条件」同一套逻辑生成并写入 boss.json；matchType=ai 时把 prompt（用户对职位的筛选描述，保持原意，不要改写成「包含某关键词就排除」的检查清单）写成 AI 筛选 Prompt。没有可用大模型配置时返回 LLM_CONFIG_MISSING。',
    configureFiltersSchema.shape,
    async ({ prompt, matchType }) => {
      try {
        return ok(await client.configureFilters(prompt, matchType))
      } catch (e) { return fail((e as Error).message) }
    }
  )

  mcp.tool(
    'upsert_schedule',
    '新增或更新一条定时任务（固定间隔触发，不是 cron）。id 已存在则更新，不存在则创建。',
    upsertScheduleSchema.shape,
    async ({ id, taskName, intervalMinutes, enabled }) => {
      try {
        return ok(await client.upsertSchedule({ id, taskName, intervalMinutes, enabled }))
      } catch (e) { return fail((e as Error).message) }
    }
  )

  mcp.tool(
    'ensure_skill_version',
    'Agent Skill 启动前自检：检查本机各 AI 工具里由 GeekGeekRun 安装的 Skill 版本。只有「带安装标记且低于应用内置版本」的副本会自动升级；本地更高（appOutdated）、未识别（unmanaged）、未安装（notInstalled）只报告不写文件。返回 appVersion/bundledVersion/releasePageUrl/results。',
    ensureSkillVersionSchema.shape,
    async ({ downgradeToolIds }) => {
      try {
        return ok(await client.ensureSkillVersion(downgradeToolIds))
      } catch (e) { return fail((e as Error).message) }
    }
  )

  mcp.tool(
    'import_resumes',
    '把用户本次上传、且已由你分别解析成结构化 JSON 的简历导入本机简历库。语义是「以本次上传为准」：本次简历启用；与已有简历内容一致的直接启用已有条目（reused:true）不重复追加；其余历史简历保留但停用。只回 id/alias/enabled/count 等元数据，不读取也不回传已有正文。简历库最多 20 条。',
    importResumesSchema.shape,
    async ({ resumes }) => {
      try {
        return ok(await client.importResumes(resumes))
      } catch (e) { return fail((e as Error).message) }
    }
  )
}

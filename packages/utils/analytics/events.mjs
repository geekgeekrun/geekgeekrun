/**
 * 跨进程埋点事件注册表。
 *
 * - 新事件（含跨进程事件与桌面端新事件）在此声明参数白名单与必填字段；
 * - 既有 UI 事件登记在 legacy-events.mjs 中（参数保持既有约定，敏感参数在调用点清理）。
 */
import { LEGACY_UI_EVENTS } from './legacy-events.mjs'

export const ANALYTICS_SCHEMA_VERSION = '2'

/** @type {Record<string, { required: string[]; allowed: Set<string> }>} */
export const EVENT_SCHEMAS = {
  // 会话与进程生命周期
  app_session_started: {
    required: ['process_role', 'is_first_launch', 'first_seen_version'],
    allowed: new Set(['process_role', 'is_first_launch', 'first_seen_version', 'ui_mode'])
  },
  process_started: {
    required: ['process_role'],
    allowed: new Set(['process_role', 'ui_mode', 'worker_mode', 'parent_role'])
  },
  process_exited: {
    required: ['process_role', 'uptime_ms', 'exit_reason'],
    allowed: new Set([
      'process_role',
      'uptime_ms',
      'exit_reason',
      'ui_mode',
      'worker_mode'
    ])
  },
  window_opened: {
    required: ['window_type'],
    allowed: new Set(['window_type', 'ui_mode', 'process_role'])
  },
  window_closed: {
    required: ['window_type', 'duration_ms'],
    allowed: new Set(['window_type', 'duration_ms', 'ui_mode', 'process_role'])
  },
  // 运行结果
  run_started: {
    required: ['run_id', 'worker_id', 'worker_mode', 'trigger', 'restart_count'],
    allowed: new Set([
      'run_id',
      'worker_id',
      'worker_mode',
      'worker_kind',
      'trigger',
      'restart_count'
    ])
  },
  run_ended: {
    required: ['run_id', 'worker_id', 'worker_mode', 'status', 'duration_ms', 'restart_count'],
    allowed: new Set([
      'run_id',
      'worker_id',
      'worker_mode',
      'status',
      'exit_reason_code',
      'duration_ms',
      'restart_count'
    ])
  },
  worker_restart_scheduled: {
    required: ['run_id', 'worker_id', 'worker_mode', 'restart_count', 'delay_ms'],
    allowed: new Set(['run_id', 'worker_id', 'worker_mode', 'restart_count', 'delay_ms'])
  },
  run_summary: {
    required: ['worker_mode'],
    allowed: new Set([
      'run_id',
      'worker_mode',
      'jobs_scanned',
      'jobs_matched',
      'jobs_mismatched',
      'jobs_unknown',
      'chat_attempted',
      'chat_started',
      'chat_failed',
      'marked_not_suit',
      'llm_requests',
      'llm_cache_hits'
    ])
  },
  llm_request_finished: {
    required: ['purpose', 'ok', 'duration_ms'],
    allowed: new Set([
      'purpose',
      'ok',
      'duration_ms',
      'prompt_tokens',
      'completion_tokens',
      'total_tokens',
      'cache_hit',
      'error_code',
      'stream'
    ])
  },
  mcp_tool_called: {
    required: ['tool_name', 'ok', 'duration_ms', 'write_enabled'],
    allowed: new Set(['tool_name', 'ok', 'duration_ms', 'error_code', 'write_enabled'])
  },
  schedule_changed: {
    required: ['action', 'worker_mode', 'interval_minutes', 'enabled'],
    allowed: new Set(['action', 'worker_mode', 'interval_minutes', 'enabled'])
  },
  schedule_triggered: {
    required: ['worker_mode', 'interval_minutes', 'ok'],
    allowed: new Set(['worker_mode', 'interval_minutes', 'ok', 'error_code'])
  },
  // 全局错误
  client_error: {
    required: ['process_role', 'error_source', 'error_code', 'fatal'],
    allowed: new Set([
      'process_role',
      'error_source',
      'error_code',
      'fatal',
      'worker_mode',
      'ui_mode',
      'run_id'
    ])
  },
  // 配置快照
  app_state_snapshot: {
    required: [],
    allowed: new Set([
      'match_type',
      'llm_configured',
      'llm_model_count',
      'enabled_resume_count',
      'job_source_enabled_count',
      'salary_type_count',
      'work_exp_count',
      'city_count',
      'active_time_range',
      'use_resume_for_ai',
      'job_filter_list_batch_size',
      'sage_time_enabled',
      'dingtalk_enabled',
      'schedule_count',
      'oobe_completed',
      'has_expect_company',
      'has_expect_job_name_regex',
      'has_expect_job_type_regex',
      'has_expect_job_desc_regex',
      'has_block_company_regex'
    ])
  }
}

export const LEGACY_EVENT_SET = new Set(LEGACY_UI_EVENTS)
export const REGISTERED_EVENT_NAMES = Object.freeze([
  ...new Set([...LEGACY_UI_EVENTS, ...Object.keys(EVENT_SCHEMAS)])
])

export function isRegisteredEvent(name) {
  return Boolean(EVENT_SCHEMAS[name]) || LEGACY_EVENT_SET.has(name)
}

/**
 * 校验事件名与参数。
 * - 未登记事件名：strict 抛错，非 strict 返回 invalid；
 * - 新事件 schema：剔除未登记参数并检查必填字段；strict 下未登记参数/缺必填抛错；
 * - 既有 UI 事件：保留参数（调用点已按需清理敏感字段）。
 */
export function validateEvent(name, params = {}, { strict = false } = {}) {
  if (typeof name !== 'string' || !isRegisteredEvent(name)) {
    const message = `[analytics] unregistered event: ${String(name)}`
    if (strict) throw new Error(message)
    return { valid: false, reason: 'unregistered_event', params: {} }
  }
  const schema = EVENT_SCHEMAS[name]
  if (!schema) {
    return { valid: true, params: { ...(params ?? {}) } }
  }
  const input = params && typeof params === 'object' && !Array.isArray(params) ? params : {}
  const cleaned = {}
  const unknown = []
  for (const [key, value] of Object.entries(input)) {
    if (schema.allowed.has(key)) {
      if (value !== undefined && value !== null) cleaned[key] = value
    } else {
      unknown.push(key)
    }
  }
  const missing = schema.required.filter((key) => cleaned[key] === undefined)
  if (unknown.length || missing.length) {
    const reason = `invalid_params:${name}` + (unknown.length ? ` unknown=${unknown.join(',')}` : '') + (missing.length ? ` missing=${missing.join(',')}` : '')
    if (strict) throw new Error(`[analytics] ${reason}`)
    if (missing.length) return { valid: false, reason, params: cleaned }
    return { valid: true, params: cleaned }
  }
  return { valid: true, params: cleaned }
}

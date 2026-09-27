import { z } from 'zod';
import { redact } from '../redactor.js';
// ─── zod params schema ────────────────────────────────────────────────────
const listTasksSchema = z.object({});
const getTaskStatusSchema = z.object({
    workerId: z.string().describe('worker 标识')
});
const queryChatRecordsSchema = z.object({
    pageNo: z.number().int().positive().optional().default(1),
    pageSize: z.number().int().positive().max(500).optional().default(50)
});
const queryJobLibrarySchema = z.object({
    pageNo: z.number().int().positive().optional().default(1),
    pageSize: z.number().int().positive().max(500).optional().default(50)
});
/**
 * daemon 认识的查询名。**必须**与 `daemon/src/data/queries.ts` 的 QUERY_SPECS 一致。
 *
 * 曾经这里传的是 `chat_records` / `job_library`，daemon 侧压根没有这两个名字，
 * 一调就 404（UNKNOWN_RECORD_QUERY）。名字写死在这里并由集成测试覆盖。
 */
const RECORD_QUERY = {
    chatStartup: 'autoStartChatRecord',
    jobLibrary: 'jobLibrary'
};
const getConfigSchema = z.object({});
const listSchedulesSchema = z.object({});
const tailLogsSchema = z.object({
    lines: z.number().int().positive().max(2000).optional().default(100)
});
const startTaskSchema = z.object({
    workerId: z.string().describe('worker 标识'),
    command: z.string().describe('可执行文件路径'),
    args: z.array(z.string()).describe('命令参数'),
    persistent: z.boolean().optional().default(false).describe('是否常驻（不随 MCP 退出停止）')
});
const stopTaskSchema = z.object({
    workerId: z.string().describe('worker 标识')
});
const updateConfigSchema = z.object({
    patch: z.record(z.unknown()).describe('要合并写入的配置项（凭据字段被守护进程拒绝）')
});
const upsertScheduleSchema = z.object({
    id: z.string(),
    name: z.string(),
    cron: z.string().describe('cron 表达式，如 "0 9 * * 1-5"'),
    enabled: z.boolean().optional().default(true)
});
// 用于测试：列出所有工具名
export const READ_TOOL_NAMES = [
    'list_tasks',
    'get_task_status',
    'query_chat_records',
    'query_job_library'
];
export const WRITE_TOOL_NAMES = ['start_task', 'stop_task'];
/** 对端端点尚未实现，默认不注册（见 RegisterOptions.pendingEndpointsReady） */
export const PENDING_READ_TOOL_NAMES = ['get_config', 'list_schedules', 'tail_logs'];
export const PENDING_WRITE_TOOL_NAMES = ['update_config', 'upsert_schedule'];
export const ALL_TOOL_NAMES = [...READ_TOOL_NAMES, ...WRITE_TOOL_NAMES];
export const ALL_PENDING_TOOL_NAMES = [
    ...PENDING_READ_TOOL_NAMES,
    ...PENDING_WRITE_TOOL_NAMES
];
function ok(data) {
    return { content: [{ type: 'text', text: JSON.stringify(redact(data), null, 2) }] };
}
function fail(message) {
    return { content: [{ type: 'text', text: `Error: ${message}` }] };
}
export function registerTools({ mcp, client, writeEnabled, pendingEndpointsReady = false }) {
    // ─── 只读工具（恒注册） ──────────────────────────────────────────────
    mcp.tool('list_tasks', '列出所有运行中的 worker 及其状态（uptime、重启次数、最新截图时间）', listTasksSchema.shape, async () => {
        try {
            return ok(await client.listTasks());
        }
        catch (e) {
            return fail(e.message);
        }
    });
    mcp.tool('get_task_status', '查询单个 worker 的状态，返回当前阶段、已运行时长、重启次数与最新截图（base64）', getTaskStatusSchema.shape, async ({ workerId }) => {
        try {
            return ok(await client.getTask(workerId));
        }
        catch (e) {
            return fail(e.message);
        }
    });
    mcp.tool('query_chat_records', '按分页查询开聊记录列表。返回字段不含 cookie 等凭据内容。', queryChatRecordsSchema.shape, async ({ pageNo, pageSize }) => {
        try {
            return ok(await client.queryRecords(RECORD_QUERY.chatStartup, pageNo, pageSize));
        }
        catch (e) {
            return fail(e.message);
        }
    });
    mcp.tool('query_job_library', '按分页查询职位库。可按公司名或状态过滤。', queryJobLibrarySchema.shape, async ({ pageNo, pageSize }) => {
        try {
            return ok(await client.queryRecords(RECORD_QUERY.jobLibrary, pageNo, pageSize));
        }
        catch (e) {
            return fail(e.message);
        }
    });
    // —— 以下三个依赖尚未落地的 daemon 端点（/api/config、/api/schedules、
    //    /api/logs/tail），默认不注册 ——
    if (pendingEndpointsReady) {
        mcp.tool('get_config', '读取当前配置摘要。返回值不含凭据内容（cookie、简历原文等字段已被脱敏）。', getConfigSchema.shape, async () => {
            try {
                return ok(await client.getConfig());
            }
            catch (e) {
                return fail(e.message);
            }
        });
        mcp.tool('list_schedules', '列出所有定时任务及其执行状态。', listSchedulesSchema.shape, async () => {
            try {
                return ok(await client.listSchedules());
            }
            catch (e) {
                return fail(e.message);
            }
        });
        mcp.tool('tail_logs', '读取守护进程日志尾部。返回内容已脱敏，不含凭据片段。', tailLogsSchema.shape, async ({ lines }) => {
            try {
                return ok(await client.tailLogs(lines));
            }
            catch (e) {
                return fail(e.message);
            }
        });
    }
    // ─── 写类工具（按需注册） ─────────────────────────────────────────────
    if (!writeEnabled)
        return;
    mcp.tool('start_task', '启动一个 worker 任务。立即返回 taskId——任务长时运行，用轮询 get_task_status 跟进进展。默认归属当前 MCP 会话（进程退出时自动停止）；设 persistent=true 声明常驻。', startTaskSchema.shape, async ({ workerId, command, args, persistent }) => {
        try {
            return ok(await client.startTask({ workerId, command, args, persistent }));
        }
        catch (e) {
            return fail(e.message);
        }
    });
    mcp.tool('stop_task', '停止一个运行中的 worker。先 SIGTERM 优雅退出，8 秒后强杀进程树。', stopTaskSchema.shape, async ({ workerId }) => {
        try {
            return ok(await client.stopTask(workerId));
        }
        catch (e) {
            return fail(e.message);
        }
    });
    if (!pendingEndpointsReady) {
        return;
    }
    mcp.tool('update_config', '修改配置。patch 只包含允许写入的字段，凭据字段（cookie、简历原文等）被守护进程拒绝。', updateConfigSchema.shape, async ({ patch }) => {
        try {
            return ok(await client.updateConfig(patch));
        }
        catch (e) {
            return fail(e.message);
        }
    });
    mcp.tool('upsert_schedule', '新增或更新一条定时任务。id 已存在则更新，不存在则创建。', upsertScheduleSchema.shape, async ({ id, name, cron, enabled }) => {
        try {
            return ok(await client.upsertSchedule({ id, name, cron, enabled }));
        }
        catch (e) {
            return fail(e.message);
        }
    });
}

/**
 * MCP server —— geekgeekrun 的 Agent 适配层入口
 *
 * 启动模式：stdio（stdin/stdout JSON-RPC）
 * 安全开关：默认只读；设 GGR_MCP_WRITE_ENABLED=true 或 --write 开启写类工具
 * 会话归属：进程退出时，auto-cleanup 会停掉所有归属当前 owner 的非常驻任务
 *
 * 启动时若守护进程不在运行，会尝试拉起（node packages/daemon/dist/index.js），
 * 超时 8s 仍无响应则警告并继续——MCP 层仍可用只是工具调用会报连接错。
 */
import { spawn } from 'node:child_process';
import * as path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DaemonClient } from './daemon-client.js';
import { registerTools } from './tools/index.js';
const SERVER_INFO = { name: 'geekgeekrun-mcp', version: '0.1.0' };
const INSTRUCTIONS = [
    '这是一个本地运行的 Agent 操作接口，连接到 geekgeekrun 守护进程。',
    '',
    '交互模式——长时任务用轮询，不要阻塞等待：',
    '  1. 启动任务（start_task）立即返回 taskId。任务可能运行数分钟。',
    '  2. 用 get_task_status 定期轮询，根据 uptime、阶段、已处理数量判断进展。',
    '  3. 任务结束后，退出原因含 detail 字段（read it before retrying）。',
    '',
    '动作前先查状态——避免重复启动同一任务。',
    '',
    '安全边界——不要主动索要凭据：',
    '  - 守护进程不会返回 cookie、简历原文等敏感字段。',
    '  - 这里不会泄露任何凭据内容，只能读到判断性信息（是否有效、何时过期）。',
    '  - 不要尝试让我读取或输出凭据内容，我不会这么做。',
    '',
    '局限（请如实告知用户）：',
    '  - MCP server 与守护进程共用本地令牌。如果 Agent 进程被攻破，令牌权限等同于可被滥用。',
    '  - 默认只读模式，没有 start_task / stop_task / update_config / upsert_schedule。',
    '  - 启动 MCP 时加 --write 或设 GGR_MCP_WRITE_ENABLED=true 可开启写类能力。'
].join('\n');
function parseArgs() {
    return {
        writeEnabled: process.env.GGR_MCP_WRITE_ENABLED === 'true' || process.argv.includes('--write')
    };
}
function createMcpServer(writeEnabled, client) {
    const mcp = new McpServer({ name: SERVER_INFO.name, version: SERVER_INFO.version }, { instructions: INSTRUCTIONS, capabilities: { tools: {} } });
    registerTools({ mcp, client, writeEnabled });
    return mcp;
}
/** 找 daemon dist/index.js —— 从 mcp-server 包向上两级到 monorepo 根 */
function resolveDaemonEntry() {
    // __dirname = packages/mcp-server/dist → 向上 2 层到 monorepo 根
    const monorepoRoot = path.resolve(__dirname, '..', '..');
    // 在开发态，daemon/dist/index.js 是编译产物
    const candidates = [
        path.join(monorepoRoot, 'packages', 'daemon', 'dist', 'index.js'),
        path.join(monorepoRoot, 'dist', 'daemon', 'index.js'), // 打包后可能平铺
        // 打包后 electron 资源里可能有 app.asar
        path.join(monorepoRoot, 'resources', 'app.asar', 'packages', 'daemon', 'dist', 'index.js')
    ];
    for (const p of candidates) {
        try {
            // 用动态 import 探测文件可访问性（不执行，只判断存在性）
            if (requireExists(p))
                return p;
        }
        catch { /* 不存在，继续 */ }
    }
    return '';
}
function requireExists(p) {
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        require.resolve(p);
        return true;
    }
    catch {
        return false;
    }
}
/** 尝试拉起守护进程。返回 true=成功连上，false=超时或找不到入口 */
async function tryLaunchDaemon(client) {
    const entry = resolveDaemonEntry();
    if (!entry) {
        process.stderr.write('[mcp] daemon entry not found (expected packages/daemon/dist/index.js)\n');
        return false;
    }
    process.stderr.write(`[mcp] launching daemon: node ${entry}\n`);
    const child = spawn(process.execPath, [entry], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env }
    });
    child.stdout?.on('data', (d) => process.stderr.write(`[daemon] ${d.toString().trim()}\n`));
    child.stderr?.on('data', (d) => process.stderr.write(`[daemon-err] ${d.toString().trim()}\n`));
    // 等最多 8 秒让 daemon 启动并写锁文件
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 300));
        if (client.connect() && await client.ping()) {
            process.stderr.write(`[mcp] daemon ready (pid=${child.pid})\n`);
            // 别等 child 退出——daemon 应该自己常驻。解引用让它继续跑
            child.unref();
            return true;
        }
        if (child.exitCode !== null) {
            process.stderr.write(`[mcp] daemon exited immediately (code=${child.exitCode})\n`);
            return false;
        }
    }
    process.stderr.write('[mcp] daemon launch timed out after 8s — starting MCP anyway\n');
    child.unref();
    return false;
}
/** 进程退出时清理：停掉归属当前 owner 的非常驻任务 */
function installExitHandler(client) {
    const cleanup = async () => {
        try {
            if (!client.ping())
                return;
            const owner = client.getOwner();
            const { workers } = await client.listTasks();
            const mine = workers.filter(w => w.owner === owner && !w.persistent);
            if (mine.length === 0)
                return;
            process.stderr.write(`[mcp] cleaning up ${mine.length} task(s) for owner=${owner}\n`);
            for (const w of mine) {
                try {
                    await client.stopTask(w.workerId);
                    process.stderr.write(`[mcp]   stopped ${w.workerId} (${w.taskId})\n`);
                }
                catch (e) {
                    process.stderr.write(`[mcp]   failed to stop ${w.workerId}: ${e.message}\n`);
                }
            }
        }
        catch { /* 守护进程可能已关 */ }
    };
    for (const sig of ['SIGINT', 'SIGTERM']) {
        process.on(sig, async () => { await cleanup(); process.exit(0); });
    }
    // 进程被 Node 正常退出（不是被信号杀）时也清理
    process.on('beforeExit', () => { void cleanup(); });
}
export async function main() {
    const { writeEnabled } = parseArgs();
    const client = new DaemonClient();
    // 先 connect——锁文件存在就用，不存在则尝试拉起
    let daemonConnected = client.connect() && await client.ping();
    if (!daemonConnected) {
        daemonConnected = await tryLaunchDaemon(client);
    }
    const mcp = createMcpServer(writeEnabled, client);
    const transport = new StdioServerTransport();
    await mcp.connect(transport);
    process.stderr.write(`[mcp] ready | owner=${client.getOwner()} | write=${writeEnabled ? 'on' : 'off'} | daemon=${daemonConnected ? 'ok' : 'unreachable'}\n`);
    installExitHandler(client);
}
main().catch((err) => {
    process.stderr.write(`[mcp] fatal: ${err}\n`);
    process.exit(1);
});

/**
 * DaemonClient —— 与 geekgeekrun 守护进程的 HTTP 通信层
 *
 * MCP server 不直连数据库、不派生 Electron 进程，所有能力通过
 * 这层走守护进程已有的本地 HTTP 端点（design D1）。
 *
 * 令牌与端口从守护进程的锁文件读取——与 UI 同一条路径，不另起一套。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
function defaultLockFilePath() {
    return path.join(os.tmpdir(), 'geekgeekrun-daemon.lock');
}
export class DaemonClient {
    baseUrl = null;
    token = null;
    owner;
    lockFilePath;
    connected = false;
    constructor(opts = {}) {
        this.lockFilePath = opts.lockFilePath ?? defaultLockFilePath();
        this.owner = opts.owner ?? `session:mcp-${process.pid}`;
        if (opts.baseUrl && opts.token) {
            this.baseUrl = opts.baseUrl;
            this.token = opts.token;
            this.connected = true;
        }
    }
    /** 从锁文件读取连接参数 */
    getOwner() { return this.owner; }
    /** 从锁文件读取连接参数 */
    connect() {
        if (this.connected)
            return true;
        try {
            const raw = fs.readFileSync(this.lockFilePath, 'utf-8');
            const lock = JSON.parse(raw);
            if (lock.pid && lock.port && lock.token) {
                this.baseUrl = `http://127.0.0.1:${lock.port}`;
                this.token = lock.token;
                this.connected = true;
                return true;
            }
        }
        catch {
            // 锁文件不存在或损坏
        }
        return false;
    }
    /** 守护进程是否可达 */
    async ping() {
        if (!this.connect())
            return false;
        try {
            const res = await fetch(`${this.baseUrl}/healthz`);
            return res.ok;
        }
        catch {
            return false;
        }
    }
    // ─── Tasks（对应刚补的 4 个端点） ──────────────────────────────────
    async listTasks() {
        return this._fetch('GET', '/api/tasks');
    }
    async getTask(workerId) {
        return this._fetch('GET', `/api/tasks/${encodeURIComponent(workerId)}`);
    }
    async startTask(req) {
        // owner 自动注入——让 MCP 启动的任务归属当前会话，便于进程退出时回收
        const owner = req.persistent ? 'detached' : this.owner;
        return this._fetch('POST', '/api/tasks', {
            workerId: req.workerId,
            command: req.command,
            args: req.args,
            env: req.env,
            owner,
            persistent: req.persistent ?? false
        });
    }
    async stopTask(workerId) {
        return this._fetch('POST', `/api/tasks/${encodeURIComponent(workerId)}/stop`);
    }
    // ─── Records ───────────────────────────────────────────────────────
    /**
     * 合法的查询名 —— 必须与 daemon 侧 `data/queries.ts` 的 `QUERY_SPECS` 键一致。
     *
     * 此前工具层传的是 `chat_records` / `job_library`，而 daemon 认的是
     * `autoStartChatRecord` / `jobLibrary`，一调就 404（UNKNOWN_RECORD_QUERY）。
     */
    static RECORD_QUERY_NAMES = [
        'autoStartChatRecord',
        'markAsNotSuitRecord',
        'jobLibrary',
        'companyLibrary',
        'bossLibrary'
    ];
    async queryRecords(name, pageNo = 1, pageSize = 50) {
        return this._fetch('GET', `/api/records/${encodeURIComponent(name)}?pageNo=${pageNo}&pageSize=${pageSize}`);
    }
    /** daemon 侧路由是 `job-history/:encryptJobId`，不是 `job/:id` */
    async getJobHistory(encryptJobId) {
        return this._fetch('GET', `/api/records/job-history/${encodeURIComponent(encryptJobId)}`);
    }
    // ─── Config / Schedule ─────────────────────────────────────────────
    //
    // 这两组的对端已于 2026-09-27 落地（daemon-config-api / schedules-engine）。
    // `tail_logs` 仍无对端，见下。
    /** 配置文件清单及其修改时间——不含文件内容，故天然不带凭据 */
    async getConfig() {
        return this._fetch('GET', '/api/config');
    }
    /** 读单个配置文件的内容 */
    async getConfigFile(name) {
        return this._fetch('GET', `/api/config/${encodeURIComponent(name)}`);
    }
    /** 整份覆盖写入某个配置文件（端点语义即 PUT，不是 patch 合并） */
    async updateConfig(name, data) {
        return this._fetch('PUT', `/api/config/${encodeURIComponent(name)}`, { data });
    }
    async listSchedules() {
        return this._fetch('GET', '/api/schedules');
    }
    async upsertSchedule(schedule) {
        return this._fetch('POST', '/api/schedules', schedule);
    }
    // ⚠️ 守护进程侧**尚无** /api/logs/tail，对应工具仍不注册
    async tailLogs(lines = 100) {
        return this._fetch('GET', `/api/logs/tail?lines=${lines}`);
    }
    // ─── 内部 ───────────────────────────────────────────────────────────
    async _fetch(method, path, body) {
        if (!this.connect()) {
            throw new Error(`daemon not reachable (lock file ${this.lockFilePath} not found)`);
        }
        const url = `${this.baseUrl}${path}`;
        const headers = {
            Authorization: `Bearer ${this.token}`
        };
        let bodyStr;
        if (body !== undefined) {
            headers['Content-Type'] = 'application/json';
            bodyStr = JSON.stringify(body);
        }
        const res = await fetch(url, { method, headers, body: bodyStr });
        if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(`daemon ${method} ${path} -> ${res.status}: ${errText}`);
        }
        // 空响应处理
        const text = await res.text();
        if (!text)
            return {};
        return JSON.parse(text);
    }
}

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
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs';
function defaultLockFilePath() {
    // 必须与守护进程的 getLockFilePath() 同一条路径。
    //
    // 曾经这里写的是 `os.tmpdir()/geekgeekrun-daemon.lock`——那是旧实现的遗留，
    // 而守护进程早已把锁文件放到运行时目录（`GEEKGEEKRUN_HOME/run/daemon.lock`，
    // 缺省 `~/.geekgeekrun/run/daemon.lock`）。两边不一致的后果是：MCP 永远认为
    // daemon 不在运行，所有工具调用都报 "daemon not reachable"。
    // 单测全都注入了 lockFilePath，所以这个生产路径的问题一直没被发现。
    return path.join(getRuntimeFolderPath(), 'run', 'daemon.lock');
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
    /** 当前 owner。接上 WS 会话后由 session-established 下发的 sessionId 覆盖 */
    getOwner() { return this.owner; }
    /**
     * 切换 owner。
     *
     * 用途：MCP 连上守护进程的 `/events` 后，真正的事件会话 id 才由服务端下发；
     * 之后启动的任务必须归属这个 id，守护进程才能在进程被 SIGKILL 时回收它们。
     */
    setOwner(owner) {
        this.owner = owner;
    }
    /** 已连接时返回 HTTP 端点与令牌，供 WS 会话复用同一份发现结果 */
    getConnectionInfo() {
        if (!this.connected || !this.baseUrl || !this.token)
            return null;
        return { endpoint: this.baseUrl, token: this.token };
    }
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
    /**
     * 启动一个**已知 worker**。
     *
     * 与 startTask 的差别是调用方不传 command/args：守护进程按界面链路同一套
     * 约定拼出 Electron 入口参数。MCP 只用这一条，避免把「任意命令执行」暴露给 Agent。
     */
    async startKnownTask(req) {
        return this._fetch('POST', '/api/tasks/known', {
            workerId: req.workerId,
            owner: req.persistent ? 'detached' : this.owner,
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

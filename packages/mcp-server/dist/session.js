import { WebSocket } from 'ws';
const DEFAULT_EXIT_TTL_MS = 10 * 60 * 1000;
const DEFAULT_EXIT_CACHE_MAX = 100;
/**
 * 有界、带 TTL 的退出原因缓存。
 *
 * 单独抽出来是为了能直接用假时钟测 TTL 与上限，不必真的等 10 分钟或发 101 个 WebSocket 帧。
 */
export function createExitCache(options = {}) {
    const ttlMs = options.ttlMs ?? DEFAULT_EXIT_TTL_MS;
    const maxEntries = options.maxEntries ?? DEFAULT_EXIT_CACHE_MAX;
    const now = options.now ?? Date.now;
    const entries = new Map();
    function prune() {
        const cutoff = now() - ttlMs;
        for (const [workerId, entry] of entries) {
            if (entry.at < cutoff)
                entries.delete(workerId);
        }
        while (entries.size > maxEntries) {
            const oldest = entries.keys().next().value;
            if (oldest === undefined)
                break;
            entries.delete(oldest);
        }
    }
    return {
        record(entry) {
            // delete + set 让最近一次覆盖同时把键移到 Map 尾部（LRU 顺序）
            entries.delete(entry.workerId);
            entries.set(entry.workerId, entry);
            prune();
        },
        get(workerId) {
            prune();
            return entries.get(workerId) ?? null;
        },
        clear(workerId) {
            entries.delete(workerId);
        },
        get size() {
            prune();
            return entries.size;
        }
    };
}
function toWsUrl(endpoint) {
    if (endpoint.startsWith('https://')) {
        return `wss://${endpoint.slice('https://'.length)}/events`;
    }
    if (endpoint.startsWith('http://')) {
        return `ws://${endpoint.slice('http://'.length)}/events`;
    }
    // 已经是 ws(s):// 的调用方（测试）也接受
    return endpoint.endsWith('/events') ? endpoint : `${endpoint}/events`;
}
function parseExitRecord(message) {
    const workerId = message.workerId;
    if (typeof workerId !== 'string' || workerId === '')
        return null;
    const reason = message.reason && typeof message.reason === 'object'
        ? message.reason
        : null;
    const code = typeof reason?.code === 'string'
        ? reason.code
        : typeof message.code === 'number'
            ? `EXIT_CODE_${message.code}`
            : 'UNKNOWN';
    return {
        workerId,
        taskId: typeof message.taskId === 'string' ? message.taskId : undefined,
        code,
        message: typeof reason?.message === 'string' ? reason.message : undefined,
        detail: reason?.detail && typeof reason.detail === 'object' && !Array.isArray(reason.detail)
            ? reason.detail
            : undefined,
        at: Date.now(),
        restarting: message.restarting === true
    };
}
/**
 * 建立会话；收到 session-established 才 resolve。
 *
 * 不接受「open 就算连上」：sessionId 是 open 之后的一帧，提前 resolve 会让
 * 紧接着的 start_task 落到 detached——那正是要修的归属缺口。
 */
export function connectDaemonSession(opts) {
    const { endpoint, token, timeoutMs = 5000 } = opts;
    const url = toWsUrl(endpoint);
    const exitCache = createExitCache();
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(url, {
            headers: { Authorization: `Bearer ${token}` }
        });
        let settled = false;
        const timer = setTimeout(() => {
            finish(new Error(`连接守护进程事件通道超时（${timeoutMs}ms）`));
        }, timeoutMs);
        function finish(err, session) {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            if (err || !session) {
                try {
                    ws.terminate();
                }
                catch {
                    // 已断开即可
                }
                reject(err ?? new Error('未收到 session-established'));
                return;
            }
            // 连上之后仍要吞掉后续错误，否则 EventEmitter 的 'error' 会掀翻进程
            ws.on('error', () => { });
            resolve(session);
        }
        ws.on('message', (data) => {
            let message;
            try {
                message = JSON.parse(String(data));
            }
            catch {
                return;
            }
            // 退出事件可能在握手前后到达；先缓存，不依赖握手是否已完成
            if (message.type === 'worker-exited') {
                const entry = parseExitRecord(message);
                if (entry)
                    exitCache.record(entry);
                return;
            }
            if (message.type !== 'session-established' || typeof message.sessionId !== 'string') {
                return;
            }
            const sessionId = message.sessionId;
            finish(undefined, {
                sessionId,
                owner: `session:${sessionId}`,
                close: () => {
                    try {
                        ws.close();
                    }
                    catch {
                        // 已关闭
                    }
                },
                getLastExit: (workerId) => exitCache.get(workerId),
                clearLastExit: (workerId) => exitCache.clear(workerId)
            });
        });
        ws.on('error', (err) => {
            finish(err instanceof Error ? err : new Error(String(err)));
        });
        ws.on('close', () => {
            finish(new Error('事件通道在 session-established 之前关闭'));
        });
    });
}

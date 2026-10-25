import { WebSocket } from 'ws';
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
/**
 * 建立会话；收到 session-established 才 resolve。
 *
 * 不接受「open 就算连上」：sessionId 是 open 之后的一帧，提前 resolve 会让
 * 紧接着的 start_task 落到 detached——那正是要修的归属缺口。
 */
export function connectDaemonSession(opts) {
    const { endpoint, token, timeoutMs = 5000 } = opts;
    const url = toWsUrl(endpoint);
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
                }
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

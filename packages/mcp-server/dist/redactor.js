/**
 * redactor.ts —— 凭据脱敏拦截层
 *
 * 虽然设计 D2 要求服务端脱敏（daemon 端点不返回凭据），这里再做一层
 * MCP 侧的防线加固——万一某个新端点漏了，MCP 输出也不会直接泄漏。
 *
 * 回归测试将遍历全部工具输出，断言 cookie/resume/password 字段
 * 被替换为 `[REDACTED]`。
 */
/** 敏感字段名（大小写不敏感匹配） */
const SENSITIVE_KEYS = new Set([
    'cookie', 'cookies',
    'resume', 'resume_content', 'resumecontent', 'resumeText', 'resume_text',
    'password', 'passwd', 'passwords',
    'secret', 'secrets',
    'credential', 'credentials',
    'access_token', 'refresh_token', 'accesstoken', 'refreshtoken',
    'private_key', 'privatekey',
    'api_key', 'apikey', 'api_keys', 'apikeys',
    'session_id', 'sessionid',
    'user_agent', 'useragent'
]);
/** 常见敏感模式（用于字符串内部扫描 + 整串匹配） */
const COOKIE_KEY_VALUE = /(?:cookie|session|token|password|credential|secret)[=\s:]+([a-zA-Z0-9._\-]{8,})/gi;
const COOKIE_KNOWN_KEYS = /(?:sessionid|passport_csrf_token|passport_mfa_token|passport_mfa_token|uid_ticket|sessionid_ss)=([a-zA-Z0-9._\-]{8,})/gi;
const JWT_EMBEDDED = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{3,}/g;
const HEX_LONG = /\b[a-fA-F0-9]{16,}\b/g; // 纯 hex 长串（16+ 字符，刚好覆盖 sessionid 等）
const REDACTED = '[REDACTED]';
/**
 * 深度遍历对象，把敏感字段的值替换为 `[REDACTED]`。
 * 同时扫描所有字符串值，匹配 cookie/JWT 特征的也脱敏。
 */
export function redact(input) {
    if (input === null || input === undefined)
        return input;
    if (typeof input === 'string') {
        return redactString(input);
    }
    if (typeof input !== 'object')
        return input;
    if (Array.isArray(input)) {
        return input.map(redact);
    }
    const out = {};
    for (const [key, value] of Object.entries(input)) {
        if (SENSITIVE_KEYS.has(key.toLowerCase())) {
            out[key] = REDACTED;
        }
        else {
            out[key] = redact(value);
        }
    }
    return out;
}
function redactString(s) {
    if (s.length < 8)
        return s;
    let out = s;
    // 已知 cookie key=value 对（最精确）
    out = out.replace(COOKIE_KNOWN_KEYS, (_m, val) => {
        return val ? `[REDACTED](len=${val.length})` : _m;
    });
    // JWT（无论嵌在哪）
    out = out.replace(JWT_EMBEDDED, `[REDACTED]`);
    // 泛 cookie/session/token/password key=value
    out = out.replace(COOKIE_KEY_VALUE, (_m, val) => {
        return val ? `[REDACTED](len=${val.length})` : _m;
    });
    // 纯 hex 长串（可能是 session ID）
    out = out.replace(HEX_LONG, `[REDACTED](hex)`);
    return out;
}
/** 测试入口：返回脱敏后的值，供断言 */
export const __test__ = { redact, REDACTED };

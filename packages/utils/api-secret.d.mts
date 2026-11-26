/**
 * 把 API-KEY 脱敏成可持久化/可展示的形式。
 *
 * `ollama` 原样保留；长度 ≥ 8 时保留首尾各 4 位（`abcd***wxyz`）；否则 `***`；
 * 空值或非字符串返回空串。
 */
export function maskApiSecret(text: unknown): string

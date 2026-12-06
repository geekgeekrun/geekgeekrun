/**
 * 进程身份核验的实现已移到 `@geekgeekrun/utils`。
 *
 * UI 的启动失败处理（强制重启）也要用同一套平台差异逻辑：不能按 pid 盲杀，
 * 必须先核验启动时刻。这里保留转出，既有的 daemon 导入与测试不需要改动。
 */
export { isProcessAlive, readProcessStartTime } from '@geekgeekrun/utils/process-identity.mjs'

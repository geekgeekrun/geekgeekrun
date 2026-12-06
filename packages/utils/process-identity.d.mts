/** 进程是否存活（信号 0 探活；EPERM 视为存在）。 */
export declare function isProcessAlive(pid: number): boolean

/**
 * 读取进程启动时刻（Unix 毫秒）。读不到时为 null。
 * 用于识别锁文件里的进程号是否已被复用。
 */
export declare function readProcessStartTime(pid: number): number | null

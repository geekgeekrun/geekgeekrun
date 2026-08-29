/** 运行时根目录的环境变量键。 */
export declare const RUNTIME_DIR_ENV_KEY: 'GEEKGEEKRUN_HOME'

/** 解析运行时根目录（纯函数，无副作用）。 */
export declare function getRuntimeFolderPath(): string

/** 在进程入口调用一次：解析出绝对运行时根目录并写回环境变量，返回该路径。 */
export declare function normalizeRuntimeDirEnv(): string

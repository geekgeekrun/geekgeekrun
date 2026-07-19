import { normalizeRuntimeDirEnv } from '@geekgeekrun/utils/runtime-dir.mjs'

// 副作用模块：必须作为主进程入口（index.ts）的**首个 import**，以便早于任何
// 会在模块加载期计算/建立运行时目录的模块（overrideConsole、runtime-file-utils、
// 登录扩展 utils 等）。此处把解析出的绝对运行时根目录写回
// process.env.GEEKGEEKRUN_HOME，使后续 spawn 的守护/worker/登录子进程继承同一目录。
normalizeRuntimeDirEnv()

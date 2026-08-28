import { killProcessesByRuntimeDir } from './electron-app'

/**
 * 全局收尾：兜底清掉本轮 E2E 遗留的应用进程。
 *
 * 单用例的 closeApp 已经会按自己的 GEEKGEEKRUN_HOME 清扫，但守护进程是 detached spawn 的，
 * 出现在进程表里有延迟——若恰好在清扫之后才出现，就会成为孤儿（PPID=1）留在机器上。
 * 这里按临时目录前缀 `ggr-e2e-runtime-` 再统扫一次，覆盖所有用例。
 *
 * 匹配的是环境变量里的隔离运行时目录，故只会命中 E2E 起的进程；
 * 用户自己开着的应用用的是 ~/.geekgeekrun，不受影响。Windows 由 taskkill /T 覆盖。
 */
export default function globalTeardown(): void {
  killProcessesByRuntimeDir('ggr-e2e-runtime-')
}

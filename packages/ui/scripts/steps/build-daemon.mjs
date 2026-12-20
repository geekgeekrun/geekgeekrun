import childProcess from 'node:child_process'
import path from 'node:path'
import url from 'node:url'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))
const daemonDirPath = path.join(__dirname, '../../../daemon')

/**
 * 编译 @geekgeekrun/daemon（tsc -> dist/）。
 *
 * 它以 `dist/` 为入口且走 externalize（不打进 bundle），因此 `pnpm dev` 靠 workspace
 * symlink 一切正常，而**打包产物只在编译过之后才可用**——漏掉这一步的表现是
 * 「开发环境好好的、打完包起不来」，属最难查的那一类。
 *
 * 与 sqlite-plugin 不同，这里**不容忍非零退出**：该包没有已知的编译期噪声，
 * 报错就是真的坏了。
 */
export default function buildDaemon() {
  const result = childProcess.spawnSync('pnpm run build', {
    cwd: daemonDirPath,
    stdio: ['inherit', 'inherit', 'inherit'],
    shell: true
  })
  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(`build @geekgeekrun/daemon failed (exit ${result.status})`)
  }
}

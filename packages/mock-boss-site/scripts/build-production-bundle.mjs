/**
 * 把本地预览服务打成单文件，随安装包分发。
 *
 * 产物不依赖 Vite / better-sqlite3 / sqlite3 CLI，运行时用
 * `ELECTRON_RUN_AS_NODE=1` 启动即可。
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = path.dirname(fileURLToPath(import.meta.url))
const packageRoot = path.resolve(here, '..')

await build({
  entryPoints: [path.join(packageRoot, 'server', 'production-server.mjs')],
  outfile: path.join(packageRoot, 'server-dist', 'production-server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  external: ['node:*'],
  legalComments: 'none',
  logLevel: 'info'
})

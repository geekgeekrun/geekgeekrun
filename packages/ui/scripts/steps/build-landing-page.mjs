import childProcess from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))
const landingPageDir = path.join(__dirname, '../../../landing-page')
const publicDir = path.join(__dirname, '../../src/renderer/public/landing-page')

/**
 * 构建 @geekgeekrun/landing-page，并把整个 dist/ 拷到 renderer 的 public 目录。
 *
 * dev server 与打包产物都从 `landing-page/` 这个相对路径加载协议页：
 *  - dev：Vite 直接服务 public/；
 *  - 打包：public/ 被复制到 out/renderer/，iframe 用相对地址即可。
 *
 * 页面改动后需要重启 `pnpm dev`（public 目录的内容不会触发热更新）。
 */
export default function buildLandingPage() {
  const result = childProcess.spawnSync('pnpm run build', {
    cwd: landingPageDir,
    stdio: ['inherit', 'inherit', 'inherit'],
    shell: true
  })
  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(`build @geekgeekrun/landing-page failed (exit ${result.status})`)
  }

  fs.rmSync(publicDir, { recursive: true, force: true })
  fs.mkdirSync(publicDir, { recursive: true })
  fs.cpSync(path.join(landingPageDir, 'dist'), publicDir, { recursive: true })
}

import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')

/** 正式包需要的 mock 预览静态产物与本地服务 bundle */
export default function buildMockPreview() {
  console.log('[build-mock-preview] 构建 mock 预览页与本地服务…')
  execSync('pnpm --filter mock-boss-site build:prod', {
    cwd: repoRoot,
    stdio: 'inherit'
  })
}

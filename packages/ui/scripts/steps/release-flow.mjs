import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import * as url from 'node:url'
import {
  compareVersions,
  computeNextVersion,
  getReleaseComponent,
  isReleaseVersion,
  normalizeReleaseTarget,
  parseReleaseBranchName,
  releaseBranchName,
  releaseTagName
} from '../../../../scripts/release-components.mjs'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))

export const REPO_ROOT = path.resolve(__dirname, '../../../..')
export const DEFAULT_COMPONENT = 'ui'

export {
  normalizeReleaseTarget,
  parseReleaseBranchName,
  releaseBranchName,
  releaseTagName
} from '../../../../scripts/release-components.mjs'

/**
 * `git merge` 输出是否表示「已经是最新，无需合并」。
 * @param {string} output
 */
export function isAlreadyUpToDateMerge(output) {
  return /Already up[- ]?to[- ]?date/i.test(output ?? '')
}

/**
 * 读取组件的版本源 package.json 的 version。
 * @param {string} repoRoot
 * @param {string} component
 */
export function readPackageVersion(repoRoot = REPO_ROOT, component = DEFAULT_COMPONENT) {
  const entry = getReleaseComponent(component)
  const packageJson = JSON.parse(fs.readFileSync(path.join(repoRoot, entry.packageJson), 'utf-8'))
  return packageJson.version
}

/**
 * 默认 git runner：execFile 参数数组，避免 shell 拼接。
 * @param {string} cwd
 */
export function createGitRunner(cwd = REPO_ROOT) {
  return (args, { allowFailure = false } = {}) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf-8' })
    if (result.error) {
      throw result.error
    }
    const status = result.status ?? 1
    const stdout = result.stdout ?? ''
    const stderr = result.stderr ?? ''
    if (status !== 0 && !allowFailure) {
      const detail = (stderr || stdout).trim()
      throw new Error(`git ${args.join(' ')} failed (exit ${status})${detail ? `: ${detail}` : ''}`)
    }
    return { status, stdout, stderr }
  }
}

function refExists(git, fullRef) {
  return git(['show-ref', '--verify', '--quiet', fullRef], { allowFailure: true }).status === 0
}

function remoteRefExists(git, remoteArgs, fullRef) {
  return git(['ls-remote', ...remoteArgs, 'origin', fullRef]).stdout.trim() !== ''
}

/**
 * 执行发布前准备：从干净且最新的 dev 建 releasing/<component>-vX.Y.Z，合入 origin/master，
 * 并推送发布分支触发 Release Bump。本命令不修改任何版本文件、不产生本地提交；
 * 目标版本通过分支名传给远端，由 Release Bump 工作流完成版本号升级与提交。
 *
 * @param {{
 *   target: string,
 *   component?: string,
 *   repoRoot?: string,
 *   git?: (args: string[], options?: { allowFailure?: boolean }) => { status: number, stdout: string, stderr: string },
 *   log?: (...args: any[]) => void,
 *   readPackageVersion?: (repoRoot: string, component: string) => string
 * }} options
 */
export async function prepareRelease({
  target: rawTarget,
  component = DEFAULT_COMPONENT,
  repoRoot = REPO_ROOT,
  git,
  log = console.log,
  readPackageVersion: readVersion = readPackageVersion
}) {
  const target = normalizeReleaseTarget(rawTarget)
  const entry = getReleaseComponent(component)
  const runGit = git ?? createGitRunner(repoRoot)

  // 1) 必须从干净的 dev 分支执行
  const currentBranch = runGit(['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim()
  if (currentBranch !== 'dev') {
    throw new Error(`Release must be created from the 'dev' branch (current: '${currentBranch}')`)
  }
  const dirty = runGit(['status', '--porcelain']).stdout.trim()
  if (dirty) {
    throw new Error('Working tree is not clean: commit or stash changes before releasing.')
  }

  // 2) 拉取远端并保证本地 dev 是最新 origin/dev（只允许快进）
  runGit(['fetch', 'origin', '--tags'])
  const ffDev = runGit(['merge', '--ff-only', 'origin/dev'], { allowFailure: true })
  if (ffDev.status !== 0) {
    const detail = (ffDev.stderr || ffDev.stdout).trim()
    throw new Error(
      `Local dev cannot fast-forward to origin/dev (diverged or unpushed commits)${detail ? `: ${detail}` : ''}`
    )
  }

  // 3) 只读计算目标版本，并在创建分支前检查同名分支/tag 是否已存在
  const devVersion = readVersion(repoRoot, component)
  let masterVersion
  try {
    const masterPackageJson = JSON.parse(
      runGit(['show', `origin/master:${entry.packageJson}`]).stdout
    )
    masterVersion = masterPackageJson.version
  } catch (error) {
    throw new Error(`Could not read version from origin/master:${entry.packageJson}: ${error.message}`)
  }
  if (!isReleaseVersion(devVersion) || !isReleaseVersion(masterVersion)) {
    throw new Error(
      `Versions must be strict x.y.z (dev: '${devVersion}', master: '${masterVersion}')`
    )
  }
  const baseVersion = compareVersions(masterVersion, devVersion) > 0 ? masterVersion : devVersion
  const candidateVersion = computeNextVersion(baseVersion, target)
  const branch = releaseBranchName(component, candidateVersion)
  const tag = releaseTagName(component, candidateVersion)

  if (refExists(runGit, `refs/heads/${branch}`)) {
    throw new Error(`Local branch already exists: ${branch}`)
  }
  if (remoteRefExists(runGit, ['--heads'], `refs/heads/${branch}`)) {
    throw new Error(`Remote branch already exists: ${branch}`)
  }
  if (refExists(runGit, `refs/tags/${tag}`)) {
    throw new Error(`Local tag already exists: ${tag}`)
  }
  if (remoteRefExists(runGit, ['--tags'], `refs/tags/${tag}`)) {
    throw new Error(`Remote tag already exists: ${tag}`)
  }

  // 4) 创建发布分支并合入最新 master；冲突则中止并清理
  const cleanupReleaseBranch = () => {
    runGit(['merge', '--abort'], { allowFailure: true })
    runGit(['reset', '--hard', 'HEAD'], { allowFailure: true })
    runGit(['switch', 'dev'], { allowFailure: true })
    runGit(['branch', '-D', branch], { allowFailure: true })
  }

  runGit(['switch', '-c', branch])
  const mergeResult = runGit(['merge', '--no-edit', 'origin/master'], { allowFailure: true })
  if (mergeResult.status !== 0) {
    const detail = (mergeResult.stderr || mergeResult.stdout).trim()
    cleanupReleaseBranch()
    throw new Error(
      `Merging origin/master into ${branch} failed (conflict?). Aborted and cleaned up ${branch}.${detail ? `\n${detail}` : ''}`
    )
  }
  if (isAlreadyUpToDateMerge(`${mergeResult.stdout}\n${mergeResult.stderr}`)) {
    log(`origin/master is already included in ${branch}; skipping merge.`)
  } else {
    log(`Merged origin/master into ${branch}.`)
  }

  // 5) 合入后再确认一次版本计算一致；不修改文件、不产生本地提交
  const currentVersion = readVersion(repoRoot, component)
  const nextVersion = computeNextVersion(currentVersion, target)
  if (nextVersion !== candidateVersion) {
    cleanupReleaseBranch()
    throw new Error(
      `Computed version ${nextVersion} after merging origin/master does not match branch version ${candidateVersion}`
    )
  }

  // 6) 推送发布分支触发 release-ci；远端 bump job 会升级版本文件并提交
  runGit(['push', '-u', 'origin', branch])

  log(`Component:      ${component}`)
  log(`Version:        ${candidateVersion}`)
  log(`Release branch: ${branch}`)
  log('Release branch pushed. Release Bump will bump the version files remotely and trigger Release Publish.')

  return { component, branch, tag, version: candidateVersion }
}

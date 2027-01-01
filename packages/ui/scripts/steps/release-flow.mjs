import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import * as url from 'node:url'
import semver from 'semver'
import increasePackageVersion, { computeNextVersion, isReleaseVersion } from './increase-package-version.mjs'
import { RELEASE_BUMP_TYPES } from './increase-package-version.mjs'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))

export const REPO_ROOT = path.resolve(__dirname, '../../../..')
export const PACKAGE_JSON_REL = 'packages/ui/package.json'
export const BUILD_INFO_REL = 'packages/ui/src/common/build-info.json'
export const RELEASE_BRANCH_PREFIX = 'releasing/'
export const RELEASE_TAG_PREFIX = 'ui-v'
export const RELEASE_BRANCH_RE = /^releasing\/ui-v(\d+\.\d+\.\d+)$/

/**
 * 把命令行/交互输入收敛为 patch | minor | major | x.y.z。
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeReleaseTarget(raw) {
  if (typeof raw !== 'string') {
    throw new Error(`Release target must be a string (got ${typeof raw})`)
  }
  const value = raw.trim()
  if (RELEASE_BUMP_TYPES.includes(value) || isReleaseVersion(value)) {
    return value
  }
  throw new Error(
    `Release target must be one of ${RELEASE_BUMP_TYPES.join('/')} or a strict x.y.z version (got '${raw}')`
  )
}

/** @param {string} version */
export function releaseBranchName(version) {
  if (!isReleaseVersion(version)) {
    throw new Error(`Release version is not strict x.y.z: ${version}`)
  }
  return `${RELEASE_BRANCH_PREFIX}${RELEASE_TAG_PREFIX}${version}`
}

/** @param {string} version */
export function releaseTagName(version) {
  if (!isReleaseVersion(version)) {
    throw new Error(`Release version is not strict x.y.z: ${version}`)
  }
  return `${RELEASE_TAG_PREFIX}${version}`
}

/**
 * 从发布分支名解析版本；不匹配返回 null。
 * @param {string} branchName
 * @returns {string | null}
 */
export function parseReleaseBranchName(branchName) {
  const match = RELEASE_BRANCH_RE.exec(branchName ?? '')
  return match ? match[1] : null
}

/**
 * `git merge` 输出是否表示「已经是最新，无需合并」。
 * @param {string} output
 */
export function isAlreadyUpToDateMerge(output) {
  return /Already up[- ]?to[- ]?date/i.test(output ?? '')
}

/** @param {string} repoRoot */
export function readPackageVersion(repoRoot = REPO_ROOT) {
  const packageJson = JSON.parse(fs.readFileSync(path.join(repoRoot, PACKAGE_JSON_REL), 'utf-8'))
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
 * 执行发布前准备：从干净且最新的 dev 建 releasing/ui-vX.Y.Z，合入 origin/master，
 * 升版本一次提交，并推送发布分支触发 release-ci。
 *
 * @param {{
 *   target: string,
 *   repoRoot?: string,
 *   git?: (args: string[], options?: { allowFailure?: boolean }) => { status: number, stdout: string, stderr: string },
 *   bumpVersion?: (target: string, options?: any) => Promise<{ version: string }>,
 *   log?: (...args: any[]) => void,
 *   readPackageVersion?: (repoRoot: string) => string
 * }} options
 */
export async function prepareRelease({
  target: rawTarget,
  repoRoot = REPO_ROOT,
  git,
  bumpVersion = increasePackageVersion,
  log = console.log,
  readPackageVersion: readVersion = readPackageVersion
}) {
  const target = normalizeReleaseTarget(rawTarget)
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

  // 3) 预计算目标版本并在创建分支前检查同名分支/tag 是否已存在
  const devVersion = readVersion(repoRoot)
  let masterVersion
  try {
    const masterPackageJson = JSON.parse(
      runGit(['show', `origin/master:${PACKAGE_JSON_REL}`]).stdout
    )
    masterVersion = masterPackageJson.version
  } catch (error) {
    throw new Error(`Could not read version from origin/master:${PACKAGE_JSON_REL}: ${error.message}`)
  }
  if (!isReleaseVersion(devVersion) || !isReleaseVersion(masterVersion)) {
    throw new Error(
      `Versions must be strict x.y.z (dev: '${devVersion}', master: '${masterVersion}')`
    )
  }
  const baseVersion = semver.gt(masterVersion, devVersion) ? masterVersion : devVersion
  const candidateVersion = computeNextVersion(baseVersion, target)
  const branch = releaseBranchName(candidateVersion)
  const tag = releaseTagName(candidateVersion)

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

  // 5) 以合入后的版本为准计算目标版本，并升版本（只写两个文件）
  const currentVersion = readVersion(repoRoot)
  const nextVersion = computeNextVersion(currentVersion, target)
  if (nextVersion !== candidateVersion) {
    cleanupReleaseBranch()
    throw new Error(
      `Computed version ${nextVersion} after merging origin/master does not match branch version ${candidateVersion}`
    )
  }

  const bumpResult = await bumpVersion(nextVersion, {
    readHeadHash: () => runGit(['rev-parse', 'HEAD']).stdout.trim()
  })
  if (!bumpResult || bumpResult.version !== candidateVersion) {
    cleanupReleaseBranch()
    throw new Error(
      `Version bump produced '${bumpResult?.version}', expected '${candidateVersion}'`
    )
  }

  runGit(['add', '--', PACKAGE_JSON_REL, BUILD_INFO_REL])
  const stagedFiles = runGit(['diff', '--cached', '--name-only'])
    .stdout.split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .sort()
  const expectedStaged = [PACKAGE_JSON_REL, BUILD_INFO_REL].sort()
  if (JSON.stringify(stagedFiles) !== JSON.stringify(expectedStaged)) {
    cleanupReleaseBranch()
    throw new Error(
      `Unexpected staged files for release commit: ${JSON.stringify(stagedFiles)} (expected ${JSON.stringify(expectedStaged)})`
    )
  }

  const commitMessage = `chore(release): ${tag}`
  runGit(['commit', '-m', commitMessage])

  // 6) 推送发布分支触发 release-ci；不推 master、不建 tag
  runGit(['push', '-u', 'origin', branch])

  log(`Version:        ${candidateVersion}`)
  log(`Release branch: ${branch}`)
  log(`Commit:         ${commitMessage}`)
  log('Release branch pushed. GitHub Actions release-ci will run tests and builds before merging into master.')

  return { branch, tag, version: candidateVersion, commitMessage }
}

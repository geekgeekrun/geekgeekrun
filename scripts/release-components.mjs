import fs from 'node:fs'
import path from 'node:path'

/**
 * 发布组件注册表：本地发布命令、Release Bump / Release Publish 工作流与构建脚本共用这一份定义。
 * 组件名允许 kebab-case（含连字符，如 lib-a-b-c）。
 * 注意：本模块会被未安装依赖的 validate job 直接用 node 执行，不能 import 第三方包。
 */
export const RELEASE_COMPONENTS = Object.freeze({
  ui: Object.freeze({
    packageJson: 'packages/ui/package.json',
    buildInfo: 'packages/ui/src/common/build-info.json'
  })
})

export const RELEASE_BUMP_TYPES = Object.freeze(['patch', 'minor', 'major'])
export const RELEASE_BRANCH_PREFIX = 'releasing/'

const STRICT_VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const COMPONENT_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
// 结尾锚定 + `-v` 分隔符：`lib-a-b-c-v1.2.3` → component=lib-a-b-c, version=1.2.3。
export const RELEASE_BRANCH_RE = /^releasing\/([a-z0-9]+(?:-[a-z0-9]+)*)-v(\d+\.\d+\.\d+)$/

/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isReleaseVersion(value) {
  return typeof value === 'string' && STRICT_VERSION_RE.test(value)
}

/** @param {unknown} value */
export function isReleaseComponentName(value) {
  return typeof value === 'string' && COMPONENT_NAME_RE.test(value)
}

export function listReleaseComponents() {
  return Object.keys(RELEASE_COMPONENTS)
}

/**
 * 精确查表（支持 lib-a-b-c 这类含连字符的组件名），未注册即抛错。
 * @param {string} name
 */
export function getReleaseComponent(name) {
  if (
    !isReleaseComponentName(name) ||
    !Object.prototype.hasOwnProperty.call(RELEASE_COMPONENTS, name)
  ) {
    throw new Error(
      `Unknown release component '${name}'. Registered components: ${listReleaseComponents().join(', ')}`
    )
  }
  return RELEASE_COMPONENTS[name]
}

/** @param {string} value */
function parseVersionTuple(value) {
  if (!isReleaseVersion(value)) {
    throw new Error(`Version is not a strict x.y.z release version: ${value}`)
  }
  const [major, minor, patch] = value.split('.').map(Number)
  return { major, minor, patch }
}

/**
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
export function compareVersions(a, b) {
  const va = parseVersionTuple(a)
  const vb = parseVersionTuple(b)
  for (const key of ['major', 'minor', 'patch']) {
    if (va[key] !== vb[key]) {
      return va[key] > vb[key] ? 1 : -1
    }
  }
  return 0
}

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

/**
 * @param {string} currentVersion
 * @param {string} target
 * @returns {string}
 */
export function computeNextVersion(currentVersion, target) {
  if (!isReleaseVersion(currentVersion)) {
    throw new Error(`Current version is not a strict x.y.z release version: ${currentVersion}`)
  }
  let nextVersion
  if (RELEASE_BUMP_TYPES.includes(target)) {
    const { major, minor, patch } = parseVersionTuple(currentVersion)
    if (target === 'patch') nextVersion = `${major}.${minor}.${patch + 1}`
    else if (target === 'minor') nextVersion = `${major}.${minor + 1}.0`
    else nextVersion = `${major + 1}.0.0`
  } else if (isReleaseVersion(target)) {
    nextVersion = target
  } else {
    throw new Error(
      `Target version must be one of ${RELEASE_BUMP_TYPES.join('/')} or a strict x.y.z version (got '${target}')`
    )
  }
  if (!isReleaseVersion(nextVersion)) {
    throw new Error(`Computed version is not a strict x.y.z release version: ${nextVersion}`)
  }
  if (compareVersions(nextVersion, currentVersion) <= 0) {
    throw new Error(`Target version ${nextVersion} must be greater than current version ${currentVersion}`)
  }
  return nextVersion
}

/**
 * 解析发布分支名；不匹配返回 null。
 * @param {string} branchName
 * @returns {{ component: string, version: string } | null}
 */
export function parseReleaseBranchName(branchName) {
  const match = RELEASE_BRANCH_RE.exec(branchName ?? '')
  if (!match) return null
  return { component: match[1], version: match[2] }
}

/** @param {string} component @param {string} version */
export function releaseBranchName(component, version) {
  if (!isReleaseComponentName(component)) {
    throw new Error(`Invalid release component name: '${component}'`)
  }
  if (!isReleaseVersion(version)) {
    throw new Error(`Release version is not strict x.y.z: ${version}`)
  }
  return `${RELEASE_BRANCH_PREFIX}${component}-v${version}`
}

/** @param {string} component @param {string} version */
export function releaseTagName(component, version) {
  if (!isReleaseComponentName(component)) {
    throw new Error(`Invalid release component name: '${component}'`)
  }
  if (!isReleaseVersion(version)) {
    throw new Error(`Release version is not strict x.y.z: ${version}`)
  }
  return `${component}-v${version}`
}

/**
 * 计算升版本后需要写回的两个 JSON 内容（不触碰文件系统，便于单测）。
 * @param {{ packageInfo: Record<string, any>, buildInfo: Record<string, any>, nextVersion: string, now?: number, headHash: string }} input
 */
export function buildBumpedArtifacts({ packageInfo, buildInfo, nextVersion, now = Date.now(), headHash }) {
  if (!isReleaseVersion(nextVersion)) {
    throw new Error(`Next version is not a strict x.y.z release version: ${nextVersion}`)
  }
  const nextPackageInfo = { ...packageInfo, version: nextVersion }
  const nextBuildInfo = {
    ...buildInfo,
    name: nextPackageInfo.name,
    version: nextVersion,
    buildVersion: typeof buildInfo.buildVersion === 'number' ? buildInfo.buildVersion + 1 : 1,
    buildTime: now,
    buildHash: headHash
  }
  return { packageInfo: nextPackageInfo, buildInfo: nextBuildInfo }
}

/**
 * 根据分支名判定发布状态：needs-bump（分支版本 > package.json 版本）、bumped（相等）或抛错（回退/非法/未注册）。
 * @param {{ branchName: string, repoRoot?: string }} input
 */
export function classifyReleaseBranch({ branchName, repoRoot = process.cwd() }) {
  const parsed = parseReleaseBranchName(branchName)
  if (!parsed) {
    throw new Error(
      `Release branch must match releasing/<component>-v<X.Y.Z> (got '${branchName}')`
    )
  }
  const { component, version } = parsed
  const entry = getReleaseComponent(component)
  const packagePath = path.join(repoRoot, entry.packageJson)
  const packageInfo = JSON.parse(fs.readFileSync(packagePath, 'utf-8'))
  const currentVersion = packageInfo.version
  if (!isReleaseVersion(currentVersion)) {
    throw new Error(
      `Component '${component}' package.json version is not a strict x.y.z release version: ${currentVersion}`
    )
  }
  const cmp = compareVersions(version, currentVersion)
  let state
  if (cmp > 0) {
    state = 'needs-bump'
  } else if (cmp === 0) {
    state = 'bumped'
  } else {
    throw new Error(
      `Branch version ${version} is lower than ${entry.packageJson} version ${currentVersion}`
    )
  }
  return {
    component,
    version,
    tag: releaseTagName(component, version),
    state,
    packageJson: entry.packageJson,
    buildInfo: entry.buildInfo ?? '',
    currentVersion
  }
}

/**
 * 升级指定组件的版本文件：写 package.json 的 version，以及（注册了的话）build-info.json 的对应字段。
 * @param {{ component: string, version: string, repoRoot?: string, headHash?: string, now?: number }} input
 */
export function bumpComponentVersion({
  component,
  version,
  repoRoot = process.cwd(),
  headHash,
  now = Date.now()
}) {
  const entry = getReleaseComponent(component)
  const target = normalizeReleaseTarget(version)
  const packagePath = path.join(repoRoot, entry.packageJson)
  const packageInfo = JSON.parse(fs.readFileSync(packagePath, 'utf-8'))
  const nextVersion = computeNextVersion(packageInfo.version, target)
  const files = [entry.packageJson]
  let nextBuildInfo = null

  if (entry.buildInfo) {
    if (typeof headHash !== 'string' || !headHash) {
      throw new Error('headHash is required to bump build-info.json')
    }
    const buildInfoPath = path.join(repoRoot, entry.buildInfo)
    const buildInfo = JSON.parse(fs.readFileSync(buildInfoPath, 'utf-8'))
    nextBuildInfo = buildBumpedArtifacts({
      packageInfo,
      buildInfo,
      nextVersion,
      now,
      headHash
    }).buildInfo
    files.push(entry.buildInfo)
  }

  fs.writeFileSync(packagePath, JSON.stringify({ ...packageInfo, version: nextVersion }, null, 2))
  if (nextBuildInfo) {
    fs.writeFileSync(
      path.join(repoRoot, entry.buildInfo),
      JSON.stringify(nextBuildInfo, null, 2)
    )
  }
  return { component, previousVersion: packageInfo.version, version: nextVersion, files }
}

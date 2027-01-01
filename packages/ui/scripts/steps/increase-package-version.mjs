import path from 'path'
import fs from 'fs'
import { execFileSync } from 'child_process'
import * as url from 'url'
import semver from 'semver'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))

export const PATH_TO_PACKAGE_JSON = path.join(__dirname, '../../package.json')
export const PATH_TO_BUILD_INFO_JSON = path.join(__dirname, '../../src/common/build-info.json')

export const RELEASE_BUMP_TYPES = ['patch', 'minor', 'major']
const STRICT_VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export const getPackageInfo = () => fs.readFileSync(PATH_TO_PACKAGE_JSON)
export const getRuntimeConfig = () => fs.readFileSync(PATH_TO_BUILD_INFO_JSON)

/**
 * 发布版本号必须是严格 x.y.z（NSIS 安装器与 App 内更新器都不接受 prerelease 后缀）。
 * @param {unknown} value
 * @returns {value is string}
 */
export function isReleaseVersion(value) {
  return typeof value === 'string' && STRICT_VERSION_RE.test(value)
}

/**
 * 根据当前版本与目标（patch/minor/major 或精确 x.y.z）计算下一个发布版本。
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
    nextVersion = semver.inc(currentVersion, target)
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
  if (!semver.gt(nextVersion, currentVersion)) {
    throw new Error(`Target version ${nextVersion} must be greater than current version ${currentVersion}`)
  }
  return nextVersion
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
 * 升级 UI 版本号，只写 packages/ui/package.json 与 src/common/build-info.json。
 * @param {string} target patch | minor | major | x.y.z
 * @param {{ now?: number, readHeadHash?: () => string }} [options]
 * @returns {{ previousVersion: string, version: string }}
 */
export default async function increasePackageVersion(target, options = {}) {
  const packageInfo = JSON.parse(getPackageInfo().toString('utf-8'))
  const buildInfo = JSON.parse(getRuntimeConfig().toString('utf-8'))
  const previousVersion = packageInfo.version
  const nextVersion = computeNextVersion(previousVersion, target)
  const headHash =
    typeof options.readHeadHash === 'function'
      ? options.readHeadHash()
      : execFileSync('git', ['rev-parse', 'HEAD']).toString().trim()
  const bumped = buildBumpedArtifacts({
    packageInfo,
    buildInfo,
    nextVersion,
    now: options.now ?? Date.now(),
    headHash
  })

  fs.writeFileSync(PATH_TO_PACKAGE_JSON, JSON.stringify(bumped.packageInfo, null, 2))
  fs.writeFileSync(PATH_TO_BUILD_INFO_JSON, JSON.stringify(bumped.buildInfo, null, 2))
  return { previousVersion, version: nextVersion }
}

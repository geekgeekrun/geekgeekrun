import path from 'path'
import fs from 'fs'
import { execFileSync } from 'child_process'
import * as url from 'url'
import {
  bumpComponentVersion,
  normalizeReleaseTarget
} from '../../../../scripts/release-components.mjs'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))

export const PATH_TO_PACKAGE_JSON = path.join(__dirname, '../../package.json')
export const PATH_TO_BUILD_INFO_JSON = path.join(__dirname, '../../src/common/build-info.json')

export {
  RELEASE_BUMP_TYPES,
  buildBumpedArtifacts,
  computeNextVersion,
  isReleaseVersion
} from '../../../../scripts/release-components.mjs'

export const getPackageInfo = () => fs.readFileSync(PATH_TO_PACKAGE_JSON)
export const getRuntimeConfig = () => fs.readFileSync(PATH_TO_BUILD_INFO_JSON)

/**
 * 升级组件版本号，只写该组件注册的版本文件（UI 为 package.json 与 build-info.json）。
 * @param {string} target patch | minor | major | x.y.z
 * @param {{ component?: string, now?: number, readHeadHash?: () => string }} [options]
 * @returns {Promise<{ previousVersion: string, version: string }>}
 */
export default async function increasePackageVersion(target, options = {}) {
  const normalizedTarget = normalizeReleaseTarget(target)
  const headHash =
    typeof options.readHeadHash === 'function'
      ? options.readHeadHash()
      : execFileSync('git', ['rev-parse', 'HEAD']).toString().trim()
  const result = bumpComponentVersion({
    component: options.component ?? 'ui',
    version: normalizedTarget,
    repoRoot: path.resolve(__dirname, '../../../..'),
    headHash,
    now: options.now
  })
  return { previousVersion: result.previousVersion, version: result.version }
}

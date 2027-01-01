import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { bumpComponentVersion, classifyReleaseBranch } from './release-components.mjs'

/**
 * 供 release-ci workflow 的 validate job 调用：解析 GITHUB_REF_NAME 并判定发布状态。
 * @param {{ branchName?: string, repoRoot?: string }} [options]
 */
export function runValidate({
  branchName = process.env.GITHUB_REF_NAME,
  repoRoot = process.cwd()
} = {}) {
  const result = classifyReleaseBranch({ branchName, repoRoot })
  return {
    component: result.component,
    version: result.version,
    tag: result.tag,
    state: result.state,
    package_json: result.packageJson,
    build_info: result.buildInfo,
    current_version: result.currentVersion
  }
}

/**
 * 供 release-ci workflow 的 bump job 调用：在远端仓库写入目标组件的版本文件。
 * @param {{ component: string, version: string, repoRoot?: string, headHash?: string, now?: number }} options
 */
export function runBump({
  component,
  version,
  repoRoot = process.cwd(),
  headHash,
  now
}) {
  const resolvedHeadHash =
    headHash ??
    execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf-8' }).trim()
  return bumpComponentVersion({
    component,
    version,
    repoRoot,
    headHash: resolvedHeadHash,
    now
  })
}

/** 输出 GITHUB_OUTPUT 用的 key=value 行。 */
export function formatValidateOutputs(result) {
  return [
    `component=${result.component}`,
    `version=${result.version}`,
    `tag=${result.tag}`,
    `state=${result.state}`,
    `package_json=${result.package_json}`,
    `build_info=${result.build_info}`,
    `current_version=${result.current_version}`
  ].join('\n')
}

function main(argv) {
  const [command, ...rest] = argv
  try {
    if (command === 'validate') {
      process.stdout.write(`${formatValidateOutputs(runValidate())}\n`)
      return
    }
    if (command === 'bump') {
      const [component, version] = rest
      if (!component || !version) {
        throw new Error('Usage: node scripts/release-ci.mjs bump <component> <version>')
      }
      const result = runBump({ component, version })
      console.log(
        `Bumped ${result.component} ${result.previousVersion} -> ${result.version} (${result.files.join(', ')})`
      )
      return
    }
    throw new Error(
      'Usage: node scripts/release-ci.mjs <validate|bump [component] [version]>'
    )
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
}

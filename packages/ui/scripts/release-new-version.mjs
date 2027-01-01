import { select } from '@inquirer/prompts'
import { RELEASE_BUMP_TYPES } from './steps/increase-package-version.mjs'
import { normalizeReleaseTarget, prepareRelease } from './steps/release-flow.mjs'

/**
 * 用法：pnpm --filter geekgeekrun-ui release -- [patch|minor|major|x.y.z]
 * 不带参数时交互选择 patch / minor / major。
 */
async function main() {
  const rawArg = process.argv.slice(2).find((arg) => !arg.startsWith('-'))
  const target = rawArg
    ? normalizeReleaseTarget(rawArg)
    : await select({
        message: 'Select the release type',
        default: 'patch',
        choices: RELEASE_BUMP_TYPES.map((value) => ({ name: value, value }))
      })
  await prepareRelease({ target })
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})

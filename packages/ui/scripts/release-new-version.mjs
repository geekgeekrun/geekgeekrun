import { select } from '@inquirer/prompts'
import { RELEASE_BUMP_TYPES } from './steps/increase-package-version.mjs'
import { normalizeReleaseTarget, prepareRelease } from './steps/release-flow.mjs'

/**
 * 用法：pnpm --filter geekgeekrun-ui release -- [--component <name>] [patch|minor|major|x.y.z]
 * 不带目标版本时交互选择 patch / minor / major；component 默认 ui。
 */
function parseCliArgs(argv) {
  let component = 'ui'
  const positionals = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--component') {
      const value = argv[i + 1]
      if (!value || value.startsWith('-')) {
        throw new Error('--component requires a value')
      }
      component = value
      i += 1
    } else if (arg.startsWith('--component=')) {
      component = arg.slice('--component='.length)
      if (!component) {
        throw new Error('--component requires a value')
      }
    } else if (!arg.startsWith('-')) {
      positionals.push(arg)
    }
  }
  return { component, rawTarget: positionals[0] }
}

async function main() {
  const { component, rawTarget } = parseCliArgs(process.argv.slice(2))
  const target = rawTarget
    ? normalizeReleaseTarget(rawTarget)
    : await select({
        message: 'Select the release type',
        default: 'patch',
        choices: RELEASE_BUMP_TYPES.map((value) => ({ name: value, value }))
      })
  await prepareRelease({ component, target })
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})

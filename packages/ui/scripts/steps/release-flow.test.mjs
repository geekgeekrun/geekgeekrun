import { describe, expect, it, vi } from 'vitest'
import {
  isAlreadyUpToDateMerge,
  normalizeReleaseTarget,
  parseReleaseBranchName,
  prepareRelease,
  releaseBranchName,
  releaseTagName
} from './release-flow.mjs'

const PACKAGE_JSON_REL = 'packages/ui/package.json'
const BUILD_INFO_REL = 'packages/ui/src/common/build-info.json'

function ok(stdout = '') {
  return { status: 0, stdout, stderr: '' }
}

function fail(stderr = '') {
  return { status: 1, stdout: '', stderr }
}

/**
 * 用脚本化的响应模拟 git，并记录所有调用。
 * @param {Record<string, ReturnType<typeof ok> | ((args: string[]) => ReturnType<typeof ok> | undefined)>} overrides
 */
function createFakeGit(overrides = {}) {
  const calls = []
  const git = (args, options = {}) => {
    const key = args.join(' ')
    calls.push({ args, options })
    const override = overrides[key]
    if (typeof override === 'function') {
      const result = override(args)
      if (result) return result
    } else if (override) {
      return override
    }
    // show-ref --verify --quiet 默认按「ref 不存在」处理
    if (key.startsWith('show-ref --verify --quiet ')) {
      return fail()
    }
    throw new Error(`Unexpected git call in test: git ${key}`)
  }
  return { git, calls, keys: () => calls.map((c) => c.args.join(' ')) }
}

function baseOverrides(version = '0.18.0', { masterVersion = version, mergeStdout = 'Already up to date.\n' } = {}) {
  return {
    'rev-parse --abbrev-ref HEAD': ok('dev\n'),
    'status --porcelain': ok(''),
    'fetch origin --tags': ok(''),
    'merge --ff-only origin/dev': ok(),
    [`show origin/master:${PACKAGE_JSON_REL}`]: ok(JSON.stringify({ version: masterVersion })),
    'ls-remote --heads origin refs/heads/releasing/ui-v0.19.0': ok(''),
    'ls-remote --tags origin refs/tags/ui-v0.19.0': ok(''),
    'ls-remote --heads origin refs/heads/releasing/ui-v0.20.0': ok(''),
    'ls-remote --tags origin refs/tags/ui-v0.20.0': ok(''),
    'switch -c releasing/ui-v0.19.0': ok(),
    'switch -c releasing/ui-v0.20.0': ok(),
    'merge --no-edit origin/master': ok(mergeStdout),
    'rev-parse HEAD': ok('parent-sha\n'),
    [`add -- ${PACKAGE_JSON_REL} ${BUILD_INFO_REL}`]: ok(),
    'diff --cached --name-only': ok(`${PACKAGE_JSON_REL}\n${BUILD_INFO_REL}\n`),
    'commit -m chore(release): ui-v0.19.0': ok(),
    'commit -m chore(release): ui-v0.20.0': ok(),
    'push -u origin releasing/ui-v0.19.0': ok(),
    'push -u origin releasing/ui-v0.20.0': ok(),
    'merge --abort': ok(),
    'reset --hard HEAD': ok(),
    'switch dev': ok(),
    'branch -D releasing/ui-v0.19.0': ok()
  }
}

describe('纯函数', () => {
  it('normalizeReleaseTarget 接受递增类型与精确 x.y.z，拒绝其他输入', () => {
    expect(normalizeReleaseTarget('minor')).toBe('minor')
    expect(normalizeReleaseTarget(' 0.19.0 ')).toBe('0.19.0')
    expect(() => normalizeReleaseTarget('prerelease')).toThrow(/Release target must be/)
    expect(() => normalizeReleaseTarget('0.19')).toThrow(/Release target must be/)
    expect(() => normalizeReleaseTarget(undefined)).toThrow(/must be a string/)
  })

  it('releaseBranchName / releaseTagName 拒绝非严格版本', () => {
    expect(releaseBranchName('0.19.0')).toBe('releasing/ui-v0.19.0')
    expect(releaseTagName('0.19.0')).toBe('ui-v0.19.0')
    expect(() => releaseBranchName('0.19.0-rc.1')).toThrow(/strict x\.y\.z/)
    expect(() => releaseTagName('0.19')).toThrow(/strict x\.y\.z/)
  })

  it('parseReleaseBranchName 只认 releasing/ui-vX.Y.Z', () => {
    expect(parseReleaseBranchName('releasing/ui-v0.19.0')).toBe('0.19.0')
    expect(parseReleaseBranchName('releasing/ui-vtest')).toBeNull()
    expect(parseReleaseBranchName('refs/heads/releasing/ui-v0.19.0')).toBeNull()
    expect(parseReleaseBranchName(null)).toBeNull()
  })

  it('isAlreadyUpToDateMerge 识别 git 的 Already up to date 输出', () => {
    expect(isAlreadyUpToDateMerge('Already up to date.\n')).toBe(true)
    expect(isAlreadyUpToDateMerge('Already up-to-date.')).toBe(true)
    expect(isAlreadyUpToDateMerge('Merge made by the "ort" strategy.')).toBe(false)
    expect(isAlreadyUpToDateMerge('')).toBe(false)
  })
})

describe('prepareRelease', () => {
  it('从最新 dev 建分支、合入 master（已最新跳过）、升版本提交并只推发布分支', async () => {
    const { git, keys } = createFakeGit({
      ...baseOverrides('0.18.0'),
      [`show-ref --verify --quiet refs/heads/releasing/ui-v0.19.0`]: fail(),
      [`show-ref --verify --quiet refs/tags/ui-v0.19.0`]: fail()
    })
    const bumpVersion = vi.fn(async (target) => ({ version: target }))
    const logs = []
    const result = await prepareRelease({
      target: 'minor',
      git,
      bumpVersion,
      log: (...args) => logs.push(args.join(' ')),
      readPackageVersion: () => '0.18.0'
    })

    expect(result).toEqual({
      branch: 'releasing/ui-v0.19.0',
      tag: 'ui-v0.19.0',
      version: '0.19.0',
      commitMessage: 'chore(release): ui-v0.19.0'
    })
    expect(bumpVersion).toHaveBeenCalledWith('0.19.0', expect.any(Object))
    expect(logs.some((line) => line.includes('skipping merge'))).toBe(true)

    const callKeys = keys()
    expect(callKeys).toContain('switch -c releasing/ui-v0.19.0')
    expect(callKeys).toContain(
      `add -- ${PACKAGE_JSON_REL} ${BUILD_INFO_REL}`
    )
    expect(callKeys).toContain('commit -m chore(release): ui-v0.19.0')
    expect(callKeys).toContain('push -u origin releasing/ui-v0.19.0')
    // 本地命令不得直接推 master、建 tag 或发布
    expect(callKeys.some((k) => k.startsWith('tag'))).toBe(false)
    expect(callKeys.some((k) => k.startsWith('push') && k.includes('master'))).toBe(false)
  })

  it('dev 落后于 master 时合入 master 的版本并在其上递增', async () => {
    const { git, keys } = createFakeGit({
      ...baseOverrides('0.18.0', { masterVersion: '0.18.2', mergeStdout: 'Fast-forward\n' }),
      [`show-ref --verify --quiet refs/heads/releasing/ui-v0.19.0`]: fail(),
      [`show-ref --verify --quiet refs/tags/ui-v0.19.0`]: fail()
    })
    const bumpVersion = vi.fn(async (target) => ({ version: target }))
    const logs = []
    const result = await prepareRelease({
      target: 'minor',
      git,
      bumpVersion,
      log: (...args) => logs.push(args.join(' ')),
      // 第一次读 dev（0.18.0），第二次读合入 master 后的版本（0.18.2）
      readPackageVersion: vi.fn().mockReturnValueOnce('0.18.0').mockReturnValueOnce('0.18.2')
    })

    expect(result.version).toBe('0.19.0')
    expect(bumpVersion).toHaveBeenCalledWith('0.19.0', expect.any(Object))
    expect(keys()).toContain('merge --no-edit origin/master')
    expect(logs.some((line) => line.includes('Merged origin/master'))).toBe(true)
  })

  it('支持显式目标版本', async () => {
    const { git } = createFakeGit({
      ...baseOverrides('0.18.0'),
      [`show-ref --verify --quiet refs/heads/releasing/ui-v0.20.0`]: fail(),
      [`show-ref --verify --quiet refs/tags/ui-v0.20.0`]: fail()
    })
    const result = await prepareRelease({
      target: '0.20.0',
      git,
      bumpVersion: async (target) => ({ version: target }),
      log: () => {},
      readPackageVersion: () => '0.18.0'
    })
    expect(result.branch).toBe('releasing/ui-v0.20.0')
    expect(result.tag).toBe('ui-v0.20.0')
  })

  it('合入 master 冲突时中止合并、切回 dev、删除发布分支并报错', async () => {
    const { git, keys } = createFakeGit({
      ...baseOverrides('0.18.0', { mergeStdout: '' }),
      [`show-ref --verify --quiet refs/heads/releasing/ui-v0.19.0`]: fail(),
      [`show-ref --verify --quiet refs/tags/ui-v0.19.0`]: fail(),
      'merge --no-edit origin/master': fail('CONFLICT (content): Merge conflict in packages/ui/package.json\n')
    })
    const bumpVersion = vi.fn()

    await expect(
      prepareRelease({
        target: 'minor',
        git,
        bumpVersion,
        log: () => {},
        readPackageVersion: () => '0.18.0'
      })
    ).rejects.toThrow(/Merging origin\/master/)

    expect(bumpVersion).not.toHaveBeenCalled()
    const callKeys = keys()
    expect(callKeys).toContain('merge --abort')
    expect(callKeys).toContain('switch dev')
    expect(callKeys).toContain('branch -D releasing/ui-v0.19.0')
    expect(callKeys.some((k) => k.startsWith('commit'))).toBe(false)
    expect(callKeys.some((k) => k.startsWith('push'))).toBe(false)
  })

  it('工作区不干净时直接失败，不创建分支', async () => {
    const { git, keys } = createFakeGit({
      'rev-parse --abbrev-ref HEAD': ok('dev\n'),
      'status --porcelain': ok(' M packages/ui/package.json\n')
    })
    await expect(
      prepareRelease({ target: 'minor', git, bumpVersion: vi.fn(), log: () => {} })
    ).rejects.toThrow(/not clean/)
    expect(keys()).not.toContain('switch -c releasing/ui-v0.19.0')
  })

  it('当前不在 dev 分支时直接失败', async () => {
    const { git } = createFakeGit({
      'rev-parse --abbrev-ref HEAD': ok('feature/x\n')
    })
    await expect(
      prepareRelease({ target: 'minor', git, bumpVersion: vi.fn(), log: () => {} })
    ).rejects.toThrow(/must be created from the 'dev' branch/)
  })

  it('本地 dev 无法快进到 origin/dev 时失败', async () => {
    const { git, keys } = createFakeGit({
      'rev-parse --abbrev-ref HEAD': ok('dev\n'),
      'status --porcelain': ok(''),
      'fetch origin --tags': ok(),
      'merge --ff-only origin/dev': fail('fatal: Not possible to fast-forward, aborting.\n')
    })
    await expect(
      prepareRelease({ target: 'minor', git, bumpVersion: vi.fn(), log: () => {} })
    ).rejects.toThrow(/cannot fast-forward/)
    expect(keys()).not.toContain('switch -c releasing/ui-v0.19.0')
  })

  it('同名 tag 已存在时在创建分支前失败', async () => {
    const { git, keys } = createFakeGit({
      'rev-parse --abbrev-ref HEAD': ok('dev\n'),
      'status --porcelain': ok(''),
      'fetch origin --tags': ok(),
      'merge --ff-only origin/dev': ok(),
      [`show origin/master:${PACKAGE_JSON_REL}`]: ok(JSON.stringify({ version: '0.18.0' })),
      'ls-remote --heads origin refs/heads/releasing/ui-v0.19.0': ok(''),
      'ls-remote --tags origin refs/tags/ui-v0.19.0': ok('aaaa\trefs/tags/ui-v0.19.0\n')
    })
    await expect(
      prepareRelease({
        target: 'minor',
        git,
        bumpVersion: vi.fn(),
        log: () => {},
        readPackageVersion: () => '0.18.0'
      })
    ).rejects.toThrow(/Remote tag already exists/)
    expect(keys()).not.toContain('switch -c releasing/ui-v0.19.0')
  })

  it('同名发布分支本地已存在时在创建分支前失败', async () => {
    const { git, keys } = createFakeGit({
      'rev-parse --abbrev-ref HEAD': ok('dev\n'),
      'status --porcelain': ok(''),
      'fetch origin --tags': ok(),
      'merge --ff-only origin/dev': ok(),
      [`show origin/master:${PACKAGE_JSON_REL}`]: ok(JSON.stringify({ version: '0.18.0' })),
      'show-ref --verify --quiet refs/heads/releasing/ui-v0.19.0': ok()
    })
    await expect(
      prepareRelease({
        target: 'minor',
        git,
        bumpVersion: vi.fn(),
        log: () => {},
        readPackageVersion: () => '0.18.0'
      })
    ).rejects.toThrow(/Local branch already exists/)
    expect(keys()).not.toContain('switch -c releasing/ui-v0.19.0')
  })

  it('暂存区出现预期之外的文件时拒绝提交并清理分支', async () => {
    const { git, keys } = createFakeGit({
      ...baseOverrides('0.18.0'),
      [`show-ref --verify --quiet refs/heads/releasing/ui-v0.19.0`]: fail(),
      [`show-ref --verify --quiet refs/tags/ui-v0.19.0`]: fail(),
      'diff --cached --name-only': ok(`${PACKAGE_JSON_REL}\n${BUILD_INFO_REL}\nsecrets.env\n`)
    })
    await expect(
      prepareRelease({
        target: 'minor',
        git,
        bumpVersion: async (target) => ({ version: target }),
        log: () => {},
        readPackageVersion: () => '0.18.0'
      })
    ).rejects.toThrow(/Unexpected staged files/)
    const callKeys = keys()
    expect(callKeys).toContain('switch dev')
    expect(callKeys).toContain('branch -D releasing/ui-v0.19.0')
    expect(callKeys.some((k) => k.startsWith('commit'))).toBe(false)
  })
})

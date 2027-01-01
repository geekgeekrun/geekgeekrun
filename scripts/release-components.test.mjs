import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  RELEASE_COMPONENTS,
  bumpComponentVersion,
  classifyReleaseBranch,
  compareVersions,
  computeNextVersion,
  getReleaseComponent,
  isReleaseVersion,
  normalizeReleaseTarget,
  parseReleaseBranchName,
  releaseBranchName,
  releaseTagName
} from './release-components.mjs'
import { formatValidateOutputs, runBump, runValidate } from './release-ci.mjs'

const tempDirs = []

function makeFixtureRepo({ uiVersion = '0.18.1', buildVersion = 43 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-release-components-'))
  tempDirs.push(root)
  const uiDir = path.join(root, 'packages/ui')
  fs.mkdirSync(path.join(uiDir, 'src/common'), { recursive: true })
  fs.writeFileSync(
    path.join(uiDir, 'package.json'),
    JSON.stringify({ name: 'geekgeekrun-ui', version: uiVersion }, null, 2)
  )
  fs.writeFileSync(
    path.join(uiDir, 'src/common/build-info.json'),
    JSON.stringify(
      {
        name: 'geekgeekrun-ui',
        version: uiVersion,
        buildVersion,
        buildTime: 1,
        buildHash: 'oldhash'
      },
      null,
      2
    )
  )
  return root
}

afterEach(() => {
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

describe('发布组件注册表与版本工具', () => {
  it('当前只注册 ui，支持含连字符的组件名查表规则', () => {
    expect(Object.keys(RELEASE_COMPONENTS)).toEqual(['ui'])
    expect(getReleaseComponent('ui')).toEqual({
      packageJson: 'packages/ui/package.json',
      buildInfo: 'packages/ui/src/common/build-info.json'
    })
    expect(() => getReleaseComponent('cli')).toThrow(/Unknown release component/)
    expect(() => getReleaseComponent('lib-a-b-c')).toThrow(/Unknown release component/)
    expect(() => getReleaseComponent('UI')).toThrow(/Unknown release component/)
  })

  it('strict x.y.z 校验与比较/递增', () => {
    expect(isReleaseVersion('0.18.1')).toBe(true)
    expect(isReleaseVersion('0.18.1-beta.0')).toBe(false)
    expect(compareVersions('0.18.1', '0.18.1')).toBe(0)
    expect(compareVersions('0.19.0', '0.18.9')).toBe(1)
    expect(compareVersions('0.18.0', '0.18.1')).toBe(-1)
    expect(computeNextVersion('0.18.1', 'patch')).toBe('0.18.2')
    expect(computeNextVersion('0.18.1', 'minor')).toBe('0.19.0')
    expect(computeNextVersion('0.18.1', 'major')).toBe('1.0.0')
    expect(computeNextVersion('0.18.1', '0.20.0')).toBe('0.20.0')
    expect(() => computeNextVersion('0.18.1', '0.18.1')).toThrow(/greater than current/)
  })

  it('normalizeReleaseTarget 接受递增类型与精确 x.y.z', () => {
    expect(normalizeReleaseTarget('minor')).toBe('minor')
    expect(normalizeReleaseTarget(' 0.19.0 ')).toBe('0.19.0')
    expect(() => normalizeReleaseTarget('prerelease')).toThrow(/Release target must be/)
    expect(() => normalizeReleaseTarget(undefined)).toThrow(/must be a string/)
  })

  it.each([
    ['releasing/ui-v0.19.0', { component: 'ui', version: '0.19.0' }],
    ['releasing/cli-v1.0.0', { component: 'cli', version: '1.0.0' }],
    ['releasing/lib-v1.2.3', { component: 'lib', version: '1.2.3' }],
    ['releasing/lib-a-b-c-v1.2.3', { component: 'lib-a-b-c', version: '1.2.3' }],
    ['releasing/lib-v-v2.0.0', { component: 'lib-v', version: '2.0.0' }]
  ])('parseReleaseBranchName 解析 %s', (branchName, expected) => {
    expect(parseReleaseBranchName(branchName)).toEqual(expected)
  })

  it.each([
    'releasing/ui-vtest',
    'releasing/ui-v0.19',
    'releasing/ui-v0.19.0-rc.1',
    'releasing/Ui-v0.19.0',
    'releasing/-ui-v0.19.0',
    'releasing/ui--v0.19.0',
    'refs/heads/releasing/ui-v0.19.0',
    'releasing/ui-v0.19.0/extra',
    ''
  ])('parseReleaseBranchName 拒绝 %s', (branchName) => {
    expect(parseReleaseBranchName(branchName)).toBeNull()
  })

  it('releaseBranchName / releaseTagName 拒绝非法组件名或非严格版本', () => {
    expect(releaseBranchName('ui', '0.19.0')).toBe('releasing/ui-v0.19.0')
    expect(releaseBranchName('lib-a-b-c', '1.2.3')).toBe('releasing/lib-a-b-c-v1.2.3')
    expect(releaseTagName('ui', '0.19.0')).toBe('ui-v0.19.0')
    expect(releaseTagName('lib-a-b-c', '1.2.3')).toBe('lib-a-b-c-v1.2.3')
    expect(() => releaseBranchName('UI', '0.19.0')).toThrow(/Invalid release component name/)
    expect(() => releaseBranchName('ui', '0.19')).toThrow(/strict x\.y\.z/)
  })
})

describe('classifyReleaseBranch / runValidate', () => {
  it('分支版本大于 package.json 版本 → needs-bump', () => {
    const repoRoot = makeFixtureRepo({ uiVersion: '0.18.1' })
    const result = classifyReleaseBranch({ branchName: 'releasing/ui-v0.19.0', repoRoot })
    expect(result).toMatchObject({
      component: 'ui',
      version: '0.19.0',
      tag: 'ui-v0.19.0',
      state: 'needs-bump',
      packageJson: 'packages/ui/package.json',
      buildInfo: 'packages/ui/src/common/build-info.json',
      currentVersion: '0.18.1'
    })
  })

  it('分支版本等于 package.json 版本 → bumped', () => {
    const repoRoot = makeFixtureRepo({ uiVersion: '0.19.0' })
    expect(
      classifyReleaseBranch({ branchName: 'releasing/ui-v0.19.0', repoRoot }).state
    ).toBe('bumped')
  })

  it('分支版本小于 package.json 版本 → 报错', () => {
    const repoRoot = makeFixtureRepo({ uiVersion: '0.19.0' })
    expect(() =>
      classifyReleaseBranch({ branchName: 'releasing/ui-v0.18.2', repoRoot })
    ).toThrow(/lower than/)
  })

  it('非法分支名 / 未注册组件 → 报错', () => {
    const repoRoot = makeFixtureRepo()
    expect(() =>
      classifyReleaseBranch({ branchName: 'releasing/ui-vtest', repoRoot })
    ).toThrow(/must match releasing/)
    expect(() =>
      classifyReleaseBranch({ branchName: 'releasing/lib-a-b-c-v1.2.3', repoRoot })
    ).toThrow(/Unknown release component/)
    expect(() =>
      classifyReleaseBranch({ branchName: 'releasing/foo-v1.0.0', repoRoot })
    ).toThrow(/Unknown release component/)
  })

  it('runValidate 输出 GITHUB_OUTPUT 键值', () => {
    const repoRoot = makeFixtureRepo({ uiVersion: '0.18.1' })
    const result = runValidate({ branchName: 'releasing/ui-v0.19.0', repoRoot })
    const output = formatValidateOutputs(result)
    expect(output).toContain('component=ui')
    expect(output).toContain('version=0.19.0')
    expect(output).toContain('tag=ui-v0.19.0')
    expect(output).toContain('state=needs-bump')
    expect(output).toContain('package_json=packages/ui/package.json')
    expect(output).toContain('build_info=packages/ui/src/common/build-info.json')
  })
})

describe('bumpComponentVersion / runBump', () => {
  it('只写 package.json 与 build-info.json，并更新 buildVersion/buildTime/buildHash', () => {
    const repoRoot = makeFixtureRepo({ uiVersion: '0.18.1', buildVersion: 43 })
    const result = bumpComponentVersion({
      component: 'ui',
      version: '0.19.0',
      repoRoot,
      headHash: 'abc123',
      now: 123456
    })
    expect(result).toEqual({
      component: 'ui',
      previousVersion: '0.18.1',
      version: '0.19.0',
      files: ['packages/ui/package.json', 'packages/ui/src/common/build-info.json']
    })
    const packageInfo = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'packages/ui/package.json'), 'utf-8')
    )
    const buildInfo = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'packages/ui/src/common/build-info.json'), 'utf-8')
    )
    expect(packageInfo).toEqual({ name: 'geekgeekrun-ui', version: '0.19.0' })
    expect(buildInfo).toEqual({
      name: 'geekgeekrun-ui',
      version: '0.19.0',
      buildVersion: 44,
      buildTime: 123456,
      buildHash: 'abc123'
    })
  })

  it('拒绝版本回退与未注册组件', () => {
    const repoRoot = makeFixtureRepo({ uiVersion: '0.19.0' })
    expect(() =>
      bumpComponentVersion({
        component: 'ui',
        version: '0.18.2',
        repoRoot,
        headHash: 'abc'
      })
    ).toThrow(/greater than current/)
    expect(() =>
      bumpComponentVersion({
        component: 'foo',
        version: '1.0.0',
        repoRoot,
        headHash: 'abc'
      })
    ).toThrow(/Unknown release component/)
  })

  it('runBump 使用传入的 headHash，不触碰仓库状态', () => {
    const repoRoot = makeFixtureRepo({ uiVersion: '0.18.1' })
    const result = runBump({
      component: 'ui',
      version: '0.18.2',
      repoRoot,
      headHash: 'deadbeef',
      now: 42
    })
    expect(result.version).toBe('0.18.2')
    const buildInfo = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'packages/ui/src/common/build-info.json'), 'utf-8')
    )
    expect(buildInfo.buildHash).toBe('deadbeef')
    expect(buildInfo.buildVersion).toBe(44)
  })
})

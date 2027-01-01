import { describe, expect, it } from 'vitest'
import {
  buildBumpedArtifacts,
  computeNextVersion,
  isReleaseVersion
} from './increase-package-version.mjs'

describe('isReleaseVersion', () => {
  it('接受严格三段数字版本', () => {
    expect(isReleaseVersion('0.18.0')).toBe(true)
    expect(isReleaseVersion('10.20.30')).toBe(true)
  })

  it.each(['v0.18.0', '0.18', '0.18.0-beta.1', '0.18.0-0', '01.2.3', '', null, undefined, 18])(
    '拒绝非法版本 %s',
    (value) => {
      expect(isReleaseVersion(value)).toBe(false)
    }
  )
})

describe('computeNextVersion', () => {
  it('支持 patch / minor / major 递增', () => {
    expect(computeNextVersion('0.18.0', 'patch')).toBe('0.18.1')
    expect(computeNextVersion('0.18.0', 'minor')).toBe('0.19.0')
    expect(computeNextVersion('0.18.0', 'major')).toBe('1.0.0')
  })

  it('支持精确版本且要求大于当前版本', () => {
    expect(computeNextVersion('0.18.0', '0.20.1')).toBe('0.20.1')
    expect(() => computeNextVersion('0.18.0', '0.18.0')).toThrow(/greater than current/)
    expect(() => computeNextVersion('0.18.0', '0.17.9')).toThrow(/greater than current/)
  })

  it.each(['prerelease', 'prepatch', '0.19', 'v0.19.0', '0.19.0-beta.0', ''])(
    '拒绝非法目标 %s',
    (target) => {
      expect(() => computeNextVersion('0.18.0', target)).toThrow(/Target version must be/)
    }
  )

  it('拒绝当前版本不是严格 x.y.z', () => {
    expect(() => computeNextVersion('0.18.0-beta.0', 'patch')).toThrow(
      /Current version is not a strict/
    )
  })
})

describe('buildBumpedArtifacts', () => {
  it('同步 version / name / buildVersion / buildTime / buildHash，且不修改入参', () => {
    const packageInfo = { name: 'geekgeekrun-ui', version: '0.18.0', description: 'x' }
    const buildInfo = {
      name: 'geekgeekrun-ui',
      version: '0.18.0',
      buildVersion: 43,
      buildTime: 1,
      buildHash: 'old'
    }
    const result = buildBumpedArtifacts({
      packageInfo,
      buildInfo,
      nextVersion: '0.19.0',
      now: 123456,
      headHash: 'abc123'
    })

    expect(result.packageInfo).toEqual({ name: 'geekgeekrun-ui', version: '0.19.0', description: 'x' })
    expect(result.buildInfo).toEqual({
      name: 'geekgeekrun-ui',
      version: '0.19.0',
      buildVersion: 44,
      buildTime: 123456,
      buildHash: 'abc123'
    })
    expect(packageInfo.version).toBe('0.18.0')
    expect(buildInfo.buildVersion).toBe(43)
  })

  it('buildVersion 缺失时从 1 开始', () => {
    const result = buildBumpedArtifacts({
      packageInfo: { name: 'geekgeekrun-ui', version: '0.18.0' },
      buildInfo: { name: 'geekgeekrun-ui', version: '0.18.0' },
      nextVersion: '0.18.1',
      now: 1,
      headHash: 'deadbeef'
    })
    expect(result.buildInfo.buildVersion).toBe(1)
  })

  it('拒绝非严格版本号', () => {
    expect(() =>
      buildBumpedArtifacts({
        packageInfo: { name: 'geekgeekrun-ui', version: '0.18.0' },
        buildInfo: {},
        nextVersion: '0.19.0-rc.1',
        headHash: 'x'
      })
    ).toThrow(/not a strict/)
  })
})

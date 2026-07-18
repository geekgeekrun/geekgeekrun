import { describe, it, expect } from 'vitest'
import { isRef } from 'vue'
import useBuildInfo from './useBuildInfo'
import buildInfoJson from '../../../common/build-info.json'

describe('useBuildInfo', () => {
  it('返回一个包含 buildInfo ref 的对象', () => {
    const { buildInfo } = useBuildInfo()
    expect(isRef(buildInfo)).toBe(true)
  })

  it('buildInfo 的值与 build-info.json 内容一致', () => {
    const { buildInfo } = useBuildInfo()
    expect(buildInfo.value).toEqual(buildInfoJson)
    expect(buildInfo.value.name).toBe(buildInfoJson.name)
    expect(buildInfo.value.version).toBe(buildInfoJson.version)
  })

  it('返回的是 JSON 深拷贝，非原对象引用', () => {
    const { buildInfo } = useBuildInfo()
    // 深拷贝：值相等但引用不同
    expect(buildInfo.value).not.toBe(buildInfoJson)
  })

  it('多次调用互相独立（修改一个不影响另一个）', () => {
    const a = useBuildInfo()
    const b = useBuildInfo()
    a.buildInfo.value = { ...a.buildInfo.value, version: 'mutated' }
    expect(b.buildInfo.value.version).toBe(buildInfoJson.version)
  })
})

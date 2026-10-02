import { describe, it, expect } from 'vitest'
import { pickCityMismatchJobIds, shouldPreBlockByCity } from './job-prefilter.mjs'
import { MarkAsNotSuitOp } from '@geekgeekrun/sqlite-plugin/dist/enums.js'

const NO_OP = MarkAsNotSuitOp.NO_OP
const MARK_ON_BOSS = MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS

const JOBS = [
  { encryptJobId: 'j-bj', cityName: '北京' },
  { encryptJobId: 'j-sh', cityName: '上海' },
  { encryptJobId: 'j-cd', cityName: '成都' }
]

const base = {
  expectCityList: [],
  expectCityNotMatchStrategy: NO_OP,
  expectWorkExpList: undefined,
  expectWorkExpNotMatchStrategy: undefined,
  isSalaryFilterEnabled: false,
  salaryNotMatchStrategyScope: NO_OP
}

describe('按城市预屏蔽的触发条件', () => {
  it('用户填了城市且城市策略是「只跳过」→ 预屏蔽', () => {
    expect(
      shouldPreBlockByCity({ ...base, expectCityList: ['北京'] })
    ).toBe(true)
  })

  it('**没填城市时一律不预屏蔽**——这是本模块存在的理由', () => {
    expect(shouldPreBlockByCity({ ...base, expectCityList: [] })).toBe(false)
    expect(shouldPreBlockByCity({ ...base, expectCityList: undefined })).toBe(false)
  })

  it('城市策略是「标记不合适」时不预屏蔽——预屏蔽会让它失去被标记的机会', () => {
    expect(
      shouldPreBlockByCity({
        ...base,
        expectCityList: ['北京'],
        expectCityNotMatchStrategy: MARK_ON_BOSS
      })
    ).toBe(false)
  })

  it('工作经验 / 薪资处于「只跳过」时，也会带动城市预屏蔽（保留原行为）', () => {
    expect(
      shouldPreBlockByCity({
        ...base,
        expectCityList: ['北京'],
        expectCityNotMatchStrategy: MARK_ON_BOSS,
        expectWorkExpNotMatchStrategy: NO_OP,
        expectWorkExpList: ['3-5年']
      })
    ).toBe(true)
    expect(
      shouldPreBlockByCity({
        ...base,
        expectCityList: ['北京'],
        expectCityNotMatchStrategy: MARK_ON_BOSS,
        isSalaryFilterEnabled: true,
        salaryNotMatchStrategyScope: NO_OP
      })
    ).toBe(true)
  })
})

describe('pickCityMismatchJobIds', () => {
  it('只屏蔽城市不在清单里的', () => {
    expect(
      pickCityMismatchJobIds(JOBS, { ...base, expectCityList: ['北京', '上海'] })
    ).toEqual(['j-cd'])
  })

  /**
   * 这条是回归断言。原实现的循环体不检查城市清单是否为空，
   * 而触发它的可以是薪资那一条——于是「只设了薪资下限、没填城市」的用户
   * 会被屏蔽掉**列表里的每一个岗位**，最后报「当前筛选条件下找不到岗位」。
   * 默认模板正好就是这个组合（城市 []、薪资策略缺省为 NO_OP）。
   */
  it('**只设薪资、没填城市 → 一个都不屏蔽**（原实现在这里会屏蔽全部）', () => {
    const ids = pickCityMismatchJobIds(JOBS, {
      ...base,
      expectCityList: [],
      isSalaryFilterEnabled: true,
      salaryNotMatchStrategyScope: NO_OP
    })
    expect(ids).toEqual([])
  })

  it('只设工作经验、没填城市 → 同样一个都不屏蔽', () => {
    expect(
      pickCityMismatchJobIds(JOBS, {
        ...base,
        expectCityList: [],
        expectWorkExpNotMatchStrategy: NO_OP,
        expectWorkExpList: ['3-5年']
      })
    ).toEqual([])
  })

  it('城市全都在清单里 → 空', () => {
    expect(
      pickCityMismatchJobIds(JOBS, { ...base, expectCityList: ['北京', '上海', '成都'] })
    ).toEqual([])
  })

  it.each([undefined, null, []])('岗位列表为 %s 时不抛错', (list) => {
    expect(pickCityMismatchJobIds(list, { ...base, expectCityList: ['北京'] })).toEqual([])
  })

  it('缺 encryptJobId 的脏数据被跳过，不会把 undefined 塞进屏蔽集合', () => {
    expect(
      pickCityMismatchJobIds([{ cityName: '成都' }, { encryptJobId: '', cityName: '成都' }], {
        ...base,
        expectCityList: ['北京']
      })
    ).toEqual([])
  })
})

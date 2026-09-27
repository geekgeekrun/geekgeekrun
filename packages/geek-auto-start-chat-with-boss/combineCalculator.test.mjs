import { describe, it, expect } from 'vitest'
import {
  combineFiltersWithConstraintsGenerator,
  calculateTotalCombinations,
  checkAnyCombineBossRecommendFilterHasCondition,
  getStaticCombineFilterKey,
  formatStaticCombineFilters
} from './combineCalculator.mjs'

const emptyFilters = {
  cityList: [],
  salaryList: [],
  experienceList: [],
  degreeList: [],
  scaleList: [],
  industryList: []
}

describe('calculateTotalCombinations', () => {
  it('全空条件：includeEmpty=true 得 1（仅空组合），false 得 0', () => {
    expect(calculateTotalCombinations({ ...emptyFilters }, true)).toBe(1)
    expect(calculateTotalCombinations({ ...emptyFilters }, false)).toBe(0)
  })

  it('city 0-1 个：两个城市产生 [[],[c1],[c2]] 共 3 种', () => {
    const filters = { ...emptyFilters, cityList: [101, 102] }
    // 其它维度均为空 → 长度 1；总数 = 3 * 1^5 = 3
    expect(calculateTotalCombinations(filters, true)).toBe(3)
    expect(calculateTotalCombinations(filters, false)).toBe(2)
  })

  it('experience 为幂集：n 项无 0 → 2^n（含空集）', () => {
    const filters = { ...emptyFilters, experienceList: [1, 2, 3] }
    expect(calculateTotalCombinations(filters, true)).toBe(8) // 2^3
    expect(calculateTotalCombinations(filters, false)).toBe(7)
  })

  it('0（不限）不与其它值叠加：会被剔除后再组合', () => {
    // [0, 101, 102] → 过滤 0 → [101,102] → 0-1 个 → [[],[101],[102]] = 3
    const withZero = { ...emptyFilters, cityList: [0, 101, 102] }
    expect(calculateTotalCombinations(withZero, true)).toBe(3)
    // 仅含 0 等价于空 → 只有空组合
    const onlyZero = { ...emptyFilters, cityList: [0] }
    expect(calculateTotalCombinations(onlyZero, true)).toBe(1)
  })

  it('industry 上限 3 个：4 项时长度 = C(4,0..3) = 1+4+6+4 = 15', () => {
    const filters = { ...emptyFilters, industryList: [1, 2, 3, 4] }
    expect(calculateTotalCombinations(filters, true)).toBe(15)
  })

  it('多维度相乘：city(3) * experience(2^1=2) = 6', () => {
    const filters = { ...emptyFilters, cityList: [1, 2], experienceList: [9] }
    expect(calculateTotalCombinations(filters, true)).toBe(6)
    expect(calculateTotalCombinations(filters, false)).toBe(5)
  })

  it('缺省字段（未提供）走解构默认值 []，不抛错', () => {
    expect(calculateTotalCombinations({}, true)).toBe(1)
    expect(calculateTotalCombinations({ cityList: [1, 2] }, true)).toBe(3)
  })
})

describe('combineFiltersWithConstraintsGenerator', () => {
  it('产出数量等于 includeEmpty=true 的组合总数', () => {
    const filters = { ...emptyFilters, cityList: [1, 2], experienceList: [9] }
    const yielded = [...combineFiltersWithConstraintsGenerator(filters)]
    expect(yielded.length).toBe(calculateTotalCombinations(filters, true))
    expect(yielded.length).toBe(6)
  })

  it('每个产出对象含全部 6 个维度键', () => {
    const filters = { ...emptyFilters, cityList: [1] }
    const [first] = [...combineFiltersWithConstraintsGenerator(filters)]
    expect(Object.keys(first).sort()).toEqual(
      ['cityList', 'degreeList', 'experienceList', 'industryList', 'salaryList', 'scaleList']
    )
  })

  it('全空时只产出一个全空组合', () => {
    const yielded = [...combineFiltersWithConstraintsGenerator({ ...emptyFilters })]
    expect(yielded).toEqual([
      {
        cityList: [],
        salaryList: [],
        experienceList: [],
        degreeList: [],
        scaleList: [],
        industryList: []
      }
    ])
  })

  it('0（不限）被剔除后再枚举城市', () => {
    const filters = { ...emptyFilters, cityList: [0, 101] }
    const cities = [...combineFiltersWithConstraintsGenerator(filters)].map((x) => x.cityList)
    expect(cities).toEqual([[], [101]])
  })
})

// —— v0.14.0「自由组合条件遍历」XMind 用例（以当前代码为准）——
// 说明：城市/薪资各取 0-1 个、公司行业取 0-3 个；空条件在最前、城市为最外层循环，
// 因此城市按传入列表顺序枚举（旧 XMind 里“厦门先于北京”取决于当时城市列表的内部顺序，
// 这里以传入顺序为准，仅校验组合数与当前遍历顺序结构）。
describe('自由组合遍历 v0.14.0（XMind 用例）', () => {
  it('用例1/2：城市×2 + 薪资×1 → 跳过空条件=5，含空条件=6', () => {
    const filters = { ...emptyFilters, cityList: ['北京', '厦门'], salaryList: ['3k以下'] }
    // 3(城市:空/北京/厦门) × 2(薪资:空/3k以下) = 6
    expect(calculateTotalCombinations(filters, true)).toBe(6)
    expect(calculateTotalCombinations(filters, false)).toBe(5)
  })

  it('用例3：城市×2 + 薪资×2（含空条件）→ 9', () => {
    const filters = {
      ...emptyFilters,
      cityList: ['伊犁哈萨克自治州', '厦门'],
      salaryList: ['3k以下', '3-5k']
    }
    // 3 × 3 = 9
    expect(calculateTotalCombinations(filters, true)).toBe(9)
  })

  it('用例4：城市×2 + 公司行业×2（含空条件）→ 12（行业上限 3 → 2 项得 4 种）', () => {
    const filters = {
      ...emptyFilters,
      cityList: ['伊犁哈萨克自治州', '厦门'],
      industryList: ['社交网络与媒体', '人工智能']
    }
    // 城市 3 × 行业 4(空/社交/AI/社交+AI) = 12
    expect(calculateTotalCombinations(filters, true)).toBe(12)
  })

  it('遍历顺序：空条件最前、城市为最外层且按列表顺序、内层维度先变', () => {
    const filters = { ...emptyFilters, cityList: ['北京', '厦门'], salaryList: ['3k以下'] }
    const seq = [...combineFiltersWithConstraintsGenerator(filters)].map((c) => ({
      city: c.cityList,
      salary: c.salaryList
    }))
    expect(seq).toEqual([
      { city: [], salary: [] }, // 空条件
      { city: [], salary: ['3k以下'] }, // 仅薪资
      { city: ['北京'], salary: [] },
      { city: ['北京'], salary: ['3k以下'] },
      { city: ['厦门'], salary: [] },
      { city: ['厦门'], salary: ['3k以下'] }
    ])
  })

  it('遍历产出：首个恒为空条件、全部唯一、总数等于含空组合数', () => {
    const filters = {
      ...emptyFilters,
      cityList: ['伊犁哈萨克自治州', '厦门'],
      salaryList: ['3k以下', '3-5k']
    }
    const all = [...combineFiltersWithConstraintsGenerator(filters)]
    expect(all[0]).toEqual(emptyFilters) // 空条件在最前
    const keys = all.map((c) => JSON.stringify(c))
    expect(new Set(keys).size).toBe(all.length) // 无重复
    expect(all.length).toBe(calculateTotalCombinations(filters, true)) // 9
  })
})

describe('checkAnyCombineBossRecommendFilterHasCondition', () => {
  it('空对象 / undefined / null 均返回 false', () => {
    expect(checkAnyCombineBossRecommendFilterHasCondition({})).toBe(false)
    expect(checkAnyCombineBossRecommendFilterHasCondition(undefined)).toBe(false)
    expect(checkAnyCombineBossRecommendFilterHasCondition(null)).toBe(false)
  })

  it('所有值均为空数组时返回 false', () => {
    expect(
      checkAnyCombineBossRecommendFilterHasCondition({ cityList: [], salaryList: [] })
    ).toBe(false)
  })

  it('任一维度非空即返回 true', () => {
    expect(
      checkAnyCombineBossRecommendFilterHasCondition({ cityList: [], salaryList: [5] })
    ).toBe(true)
  })
})

describe('getStaticCombineFilterKey', () => {
  it('键按字母序排列，忽略 null/undefined 值', () => {
    const key = getStaticCombineFilterKey({ salary: 5, city: 101, degree: null, scale: undefined })
    expect(key).toBe('{"city":101,"salary":5}')
  })

  it('键顺序不影响结果（稳定 key）', () => {
    const a = getStaticCombineFilterKey({ city: 1, salary: 2 })
    const b = getStaticCombineFilterKey({ salary: 2, city: 1 })
    expect(a).toBe(b)
  })

  it('undefined / null 输入得到 "{}"', () => {
    expect(getStaticCombineFilterKey(undefined)).toBe('{}')
    expect(getStaticCombineFilterKey(null)).toBe('{}')
  })
})

describe('formatStaticCombineFilters', () => {
  it('将单值条件展开为对应列表', () => {
    const result = formatStaticCombineFilters([{ city: 101, salary: 5 }])
    expect(result).toEqual([
      {
        cityList: [101],
        salaryList: [5],
        experienceList: [],
        degreeList: [],
        scaleList: [],
        industryList: []
      }
    ])
  })

  it('按 key 去重相同条件', () => {
    const result = formatStaticCombineFilters([{ city: 101 }, { city: 101 }])
    expect(result).toHaveLength(1)
    expect(result[0].cityList).toEqual([101])
  })

  it('空数组返回单个全空条件', () => {
    expect(formatStaticCombineFilters([])).toEqual([
      {
        cityList: [],
        salaryList: [],
        experienceList: [],
        degreeList: [],
        scaleList: [],
        industryList: []
      }
    ])
  })

  it('null 输入返回单个全空条件（JSON.stringify(null)="null" 可解析）', () => {
    expect(formatStaticCombineFilters(null)).toHaveLength(1)
    expect(formatStaticCombineFilters(null)[0].cityList).toEqual([])
  })

  it('undefined 输入与 null 一致地返回单个全空条件（KI-8 已修）', () => {
    // 此前实现先 JSON.parse(JSON.stringify(x))，x=undefined 时抛 SyntaxError——
    // 而 null 却正常返回。这种不对称没有道理，现已统一按空集合处理。
    expect(() => formatStaticCombineFilters(undefined)).not.toThrow()
    expect(formatStaticCombineFilters(undefined)).toEqual(formatStaticCombineFilters(null))
  })

  it('不传参数时同样不抛错', () => {
    expect(() => formatStaticCombineFilters()).not.toThrow()
  })

  it('不修改入参（内部深拷贝）', () => {
    const input = [{ city: 101 }]
    const snapshot = JSON.parse(JSON.stringify(input))
    formatStaticCombineFilters(input)
    expect(input).toEqual(snapshot)
  })
})

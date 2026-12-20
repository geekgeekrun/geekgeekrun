import { describe, expect, it } from 'vitest'
import {
  BOSS_POSITION_TYPES,
  BOSS_POSITION_TYPE_STATS,
  buildBossJobTypeCatalogText,
  buildJobTypeRegExpFromNames,
  buildJobTypeRegExpFromSelection,
  collectBossPositionTypeNames,
  collectBossPositionTypeNamesByCodes,
  escapeRegExpLiteral,
  findBossPositionTypeNodeByCode,
  findBossPositionTypeNodesByName,
  flattenBossPositionTypes,
  normalizeBossPositionTypes
} from './boss-position-types.mjs'

describe('boss-position-types', () => {
  it('数据只保留 code/name/subLevelModelList，且层级/名称可用', () => {
    const allowed = new Set(['code', 'name', 'subLevelModelList'])
    const walk = (nodes) => {
      for (const node of nodes) {
        expect(Object.keys(node).every((key) => allowed.has(key))).toBe(true)
        expect(typeof node.code).toBe('number')
        expect(typeof node.name).toBe('string')
        expect(node.name.trim()).toBe(node.name)
        if (node.subLevelModelList) walk(node.subLevelModelList)
      }
    }
    walk(BOSS_POSITION_TYPES)

    expect(BOSS_POSITION_TYPE_STATS.topLevel).toBe(BOSS_POSITION_TYPES.length)
    expect(BOSS_POSITION_TYPE_STATS.total).toBeGreaterThan(BOSS_POSITION_TYPE_STATS.topLevel)
    expect(BOSS_POSITION_TYPE_STATS.maxDepth).toBe(3)
    expect(BOSS_POSITION_TYPE_STATS.uniqueNames).toBeLessThanOrEqual(BOSS_POSITION_TYPE_STATS.total)

    const flat = flattenBossPositionTypes()
    expect(flat).toHaveLength(BOSS_POSITION_TYPE_STATS.total)
    expect(flat.filter((item) => item.depth === 1)).toHaveLength(BOSS_POSITION_TYPE_STATS.topLevel)
    expect(
      flat.some((item) => item.name === 'Java' && item.path.join(' > ').includes('后端开发'))
    ).toBe(true)
    expect(flat.some((item) => item.name === 'C/C++')).toBe(true)
    expect(flat.some((item) => item.name === '工业工程师(IE)')).toBe(true)
  })

  it('规范化：去掉额外字段与非法节点，保留子节点', () => {
    const tree = normalizeBossPositionTypes([
      {
        code: 1,
        name: ' 一级 ',
        tip: null,
        pinyin: 'yiji',
        subLevelModelList: [
          { code: 2, name: '二级', rank: 0, subLevelModelList: [] },
          { code: 'x', name: '坏节点' },
          null
        ]
      },
      { name: '缺 code' },
      { code: 3, name: '' }
    ])
    expect(tree).toEqual([
      {
        code: 1,
        name: '一级',
        subLevelModelList: [{ code: 2, name: '二级' }]
      }
    ])
  })

  it('按名称/代码查节点，找不到返回空', () => {
    expect(findBossPositionTypeNodesByName(' java ').map((it) => it.name)).toEqual(['Java'])
    expect(findBossPositionTypeNodesByName('javascript').map((it) => it.name)).toEqual([
      'JavaScript'
    ])
    expect(findBossPositionTypeNodesByName('不存在的职位类型')).toEqual([])
    expect(findBossPositionTypeNodesByName('')).toEqual([])

    const java = findBossPositionTypeNodesByName('Java')[0]
    expect(findBossPositionTypeNodeByCode(java.code)).toBe(java)
    expect(findBossPositionTypeNodeByCode(99999999)).toBeNull()
  })

  it('收集节点自身与所有后代名称', () => {
    const backend = findBossPositionTypeNodesByName('后端开发')[0]
    const names = collectBossPositionTypeNames([backend])
    expect(names[0]).toBe('后端开发')
    expect(names).toContain('Java')
    expect(names).toContain('Golang')
    expect(names).toContain('C/C++')

    const all = collectBossPositionTypeNames(BOSS_POSITION_TYPES)
    expect(all.length).toBe(BOSS_POSITION_TYPE_STATS.total)
  })

  it('按勾选 code 收集并生成精确正则', () => {
    const backend = findBossPositionTypeNodesByName('后端开发')[0]
    const names = collectBossPositionTypeNamesByCodes([backend.code])
    expect(names).toContain('Java')

    const pattern = buildJobTypeRegExpFromSelection([backend.code])
    const regExp = new RegExp(pattern, 'im')
    expect(regExp.test('Java')).toBe(true)
    expect(regExp.test('Golang')).toBe(true)
    expect(regExp.test('前端开发工程师')).toBe(false)
    expect(pattern.startsWith('^(?:')).toBe(true)

    expect(collectBossPositionTypeNamesByCodes([99999999])).toEqual([])
    expect(buildJobTypeRegExpFromSelection([99999999])).toBe('')
  })

  it('正则按名称长度倒序、去重并转义元字符', () => {
    expect(buildJobTypeRegExpFromNames([])).toBe('')
    expect(buildJobTypeRegExpFromNames([' ', ''])).toBe('')
    expect(buildJobTypeRegExpFromNames(['Java', 'JavaScript', 'java'])).toBe(
      '^(?:JavaScript|Java)$'
    )

    const regExp = new RegExp(
      buildJobTypeRegExpFromNames(['C/C++', '.NET', 'Node.js', '工业工程师(IE)']),
      'im'
    )
    expect(regExp.test('C/C++')).toBe(true)
    expect(regExp.test('.NET')).toBe(true)
    expect(regExp.test('Node.js')).toBe(true)
    expect(regExp.test('工业工程师(IE)')).toBe(true)
    expect(regExp.test('C/C')).toBe(false)
    expect(regExp.test('NodeXjs')).toBe(false)

    expect(escapeRegExpLiteral('C/C++')).toBe('C/C\\+\\+')
    expect(escapeRegExpLiteral('Node.js')).toBe('Node\\.js')
  })

  it('精确正则不会让 Java 命中 JavaScript', () => {
    const javaOnly = new RegExp(buildJobTypeRegExpFromNames(['Java']), 'im')
    expect(javaOnly.test('Java')).toBe(true)
    expect(javaOnly.test('JavaScript')).toBe(false)
    expect(javaOnly.test('高级 Java 工程师')).toBe(false)
  })

  it('目录文本覆盖一级与叶子名称，供模型选择', () => {
    const text = buildBossJobTypeCatalogText()
    expect(text).toContain('互联网/AI：')
    expect(text).toContain('后端开发')
    expect(text).toContain('Java')
    expect(text).toContain('电子/电气/通信')
    expect(text.split('\n')).toHaveLength(BOSS_POSITION_TYPES.length)
    expect(text.length).toBeLessThan(10_000)
    // 同一个名称只出现一次（全局去重）
    const names = text.split('\n').flatMap((line) => line.split('：')[1]?.split('、') ?? [])
    expect(names.filter((name) => name === 'Java')).toHaveLength(1)
    expect(names.filter((name) => name === '技术项目管理')).toHaveLength(1)
  })
})

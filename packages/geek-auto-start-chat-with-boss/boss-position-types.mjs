/**
 * BOSS 官方职位类型枚举（一级 / 二级 / 三级）。
 *
 * 数据来源：https://www.zhipin.com/wapi/zpCommon/data/getCityShowPosition
 * 同步脚本：scripts/sync-boss-position-types.mjs（手工执行，不在测试/运行时联网）
 *
 * 只保留 `code` / `name` / `subLevelModelList`：`tip`、`pinyin`、`rank`、
 * `positionType` 等字段对生成筛选规则没有价值。
 *
 * 职位类型正则的唯一来源就是本文件的 `name`：
 * - 选中一个节点时，连同它下面每一层的子节点名称一起进入正则；
 * - 正则按名称长度倒序、用 `^(?:...)$` 包裹，避免 `Java` 抢先匹配 `JavaScript`；
 * - 名称里的 `.`、`+`、`(`、`)` 等正则元字符会被转义。
 */

import rawBossPositionTypes from './boss-position-types.json' with { type: 'json' }

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

function normalizeNode(node) {
  if (!node || typeof node !== 'object') return null
  const code = Number(node.code)
  const name = typeof node.name === 'string' ? node.name.trim() : ''
  if (!Number.isFinite(code) || !name) return null
  const normalized = { code, name }
  if (Array.isArray(node.subLevelModelList) && node.subLevelModelList.length) {
    const children = node.subLevelModelList.map(normalizeNode).filter(Boolean)
    if (children.length) normalized.subLevelModelList = children
  }
  return normalized
}

/** 只保留 code/name/subLevelModelList，并丢掉缺字段的节点。 */
export function normalizeBossPositionTypes(nodes) {
  if (!Array.isArray(nodes)) return []
  return nodes.map(normalizeNode).filter(Boolean)
}

export const BOSS_POSITION_TYPES = deepFreeze(normalizeBossPositionTypes(rawBossPositionTypes))

/**
 * 深度优先展开，返回每个节点的路径与层级（从 1 开始）。
 * @returns {Array<{code:number,name:string,path:string[],depth:number,node:object}>}
 */
export function flattenBossPositionTypes(tree = BOSS_POSITION_TYPES) {
  const result = []
  const walk = (nodes, path) => {
    for (const node of nodes) {
      const nodePath = [...path, node.name]
      result.push({
        code: node.code,
        name: node.name,
        path: nodePath,
        depth: nodePath.length,
        node
      })
      if (node.subLevelModelList) walk(node.subLevelModelList, nodePath)
    }
  }
  walk(tree, [])
  return result
}

const FLAT_POSITION_TYPES = deepFreeze(flattenBossPositionTypes())

/** 扁平索引：code -> 节点（用于按勾选结果收集名称）。 */
const POSITION_TYPE_NODE_BY_CODE = new Map(
  FLAT_POSITION_TYPES.map((item) => [item.code, item.node])
)

/** 名称索引：小写 name -> 同名的所有节点。 */
const POSITION_TYPE_NODES_BY_NAME = new Map()
for (const item of FLAT_POSITION_TYPES) {
  const key = item.name.toLowerCase()
  const list = POSITION_TYPE_NODES_BY_NAME.get(key) ?? []
  list.push(item.node)
  POSITION_TYPE_NODES_BY_NAME.set(key, list)
}

export const BOSS_POSITION_TYPE_STATS = Object.freeze({
  total: FLAT_POSITION_TYPES.length,
  topLevel: BOSS_POSITION_TYPES.length,
  uniqueNames: POSITION_TYPE_NODES_BY_NAME.size,
  maxDepth: FLAT_POSITION_TYPES.reduce((max, item) => Math.max(max, item.depth), 0)
})

/** 收集节点自身及其所有后代（每一层）的 name，保持数据顺序。 */
export function collectBossPositionTypeNames(nodes = BOSS_POSITION_TYPES) {
  const names = []
  const walk = (list) => {
    for (const node of list ?? []) {
      if (node && typeof node.name === 'string') names.push(node.name)
      if (node?.subLevelModelList) walk(node.subLevelModelList)
    }
  }
  walk(Array.isArray(nodes) ? nodes : [nodes])
  return names
}

/** 按名称（不区分大小写）找节点；同名节点会全部返回。 */
export function findBossPositionTypeNodesByName(name) {
  const key = String(name ?? '')
    .trim()
    .toLowerCase()
  if (!key) return []
  return POSITION_TYPE_NODES_BY_NAME.get(key) ?? []
}

/**
 * 一组枚举名称的最近共同祖分类名称（不含名称自身所在的节点）。
 * 例如 [招聘, HRBP, 猎头顾问] → 人力资源；跨分类时返回空串。
 */
export function findCommonBossPositionTypeAncestorName(names = []) {
  const wanted = new Set(
    (Array.isArray(names) ? names : [])
      .map((it) => String(it ?? '').trim().toLowerCase())
      .filter(Boolean)
  )
  // 只有一种类型时，“方向”就是它自己，不概括
  if (wanted.size < 2) return ''
  const pathsByName = new Map()
  for (const item of FLAT_POSITION_TYPES) {
    const key = item.name.toLowerCase()
    if (!wanted.has(key)) continue
    const list = pathsByName.get(key) ?? []
    list.push(item.path)
    pathsByName.set(key, list)
  }
  // 同一名称挂在多个分类下（如猎头顾问同时在人力资源与咨询）时无法确定方向，跳过它
  const paths = [...pathsByName.values()].filter((list) => list.length === 1).map((list) => list[0])
  if (paths.length < 2) return ''
  let prefix = paths[0]
  for (const path of paths.slice(1)) {
    let index = 0
    while (index < prefix.length && index < path.length && prefix[index] === path[index]) {
      index += 1
    }
    prefix = prefix.slice(0, index)
  }
  // 只剩一级分类时过于宽泛，不当作方向
  return prefix.length > 1 ? prefix[prefix.length - 1] : ''
}

export function findBossPositionTypeNodeByCode(code) {
  return POSITION_TYPE_NODE_BY_CODE.get(Number(code)) ?? null
}

/** 按勾选的 code 收集名称：每个被选节点连同其全部子类型。 */
export function collectBossPositionTypeNamesByCodes(codes = []) {
  const names = []
  const seen = new Set()
  for (const code of new Set(Array.from(codes, (it) => Number(it)))) {
    const node = findBossPositionTypeNodeByCode(code)
    if (!node) continue
    for (const name of collectBossPositionTypeNames([node])) {
      const key = name.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      names.push(name)
    }
  }
  return names
}

const REGEXP_SPECIAL_CHARS = /[.*+?^${}()|[\]\\]/g

export function escapeRegExpLiteral(value) {
  return String(value ?? '').replace(REGEXP_SPECIAL_CHARS, '\\$&')
}

/**
 * 用枚举名称拼一个精确匹配的正则。
 * 排序：名称长的在前（`JavaScript` 先于 `Java`），同长度按字典序，保证输出稳定。
 */
export function buildJobTypeRegExpFromNames(names = []) {
  const unique = []
  const seen = new Set()
  for (const value of names) {
    const name = String(value ?? '').trim()
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(name)
  }
  if (!unique.length) return ''
  unique.sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0))
  return `^(?:${unique.map(escapeRegExpLiteral).join('|')})$`
}

/** 按勾选的职位类型 code 生成正则。 */
export function buildJobTypeRegExpFromSelection(codes = []) {
  return buildJobTypeRegExpFromNames(collectBossPositionTypeNamesByCodes(codes))
}

let catalogTextCache = null

/**
 * 给 Prompt→正则的模型提示词用的紧凑目录。
 * 每个一级分类一行，列出它下面所有层级的名称（全局去重，减少重复）。
 */
export function buildBossJobTypeCatalogText() {
  if (catalogTextCache) return catalogTextCache
  const seen = new Set()
  const lines = []
  for (const top of BOSS_POSITION_TYPES) {
    const names = []
    for (const name of collectBossPositionTypeNames([top])) {
      const key = name.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      names.push(name)
    }
    if (names.length) lines.push(`${top.name}：${names.join('、')}`)
  }
  catalogTextCache = lines.join('\n')
  return catalogTextCache
}

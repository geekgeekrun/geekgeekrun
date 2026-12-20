/**
 * 从用户 Prompt 匹配 BOSS 职位类型枚举。
 *
 * 模型可能漏掉 `expectJobTypeRegExpStr`，但用户写了“前端/后端/Java”时
 * 意图是明确的。这里用确定性的文本匹配补上：先找枚举里的官方名称，再按
 * 常见短称呼做前缀/后缀匹配，最后用 `buildJobTypeRegExpFromNames` 拼正则。
 *
 * 运行时/测试不联网：默认使用打包的 `boss-position-types.json`（由
 * `pnpm run sync:boss-position-types` 手工同步最新线上枚举）；调用方也可以通过
 * `types` 传入一份更新后的枚举树，实现“线上列表优先、本地兜底”。
 */

import {
  BOSS_POSITION_TYPES,
  buildJobTypeRegExpFromNames,
  collectBossPositionTypeNames,
  escapeRegExpLiteral,
  findBossPositionTypeNodesByName,
  flattenBossPositionTypes
} from './boss-position-types.mjs'

/** 常见短称呼 → 枚举里的搜索词。只做同义词归一，不做业务猜测。 */
export const JOB_TYPE_TEXT_ALIASES = Object.freeze({
  前端: '前端',
  后端: '后端',
  全栈: '全栈',
  测试: '测试',
  qa: '测试',
  产品: '产品',
  运营: '运营',
  设计: '设计',
  销售: '销售',
  客服: '客服',
  财务: '财务',
  会计: '会计',
  人事: '人力资源',
  hr: '人力资源',
  人才引进: '人力资源',
  行政: '行政',
  法务: '法务',
  律师: '律师',
  市场: '市场',
  公关: '公关',
  广告: '广告',
  算法: '算法',
  数据: '数据',
  运维: '运维',
  安全: '安全',
  硬件: '硬件',
  嵌入式: '嵌入式',
  驱动: '驱动',
  视觉: '视觉',
  交互: '交互设计',
  游戏: '游戏',
  直播: '直播',
  电商: '电商',
  内容: '内容',
  新媒体: '新媒体',
  短视频: '短视频',
  剪辑: '剪辑',
  摄影: '摄影',
  教师: '教师',
  培训: '培训',
  翻译: '翻译',
  采购: '采购',
  物流: '物流',
  仓储: '仓储',
  司机: '司机',
  餐饮: '餐饮',
  酒店: '酒店',
  旅游: '旅游',
  零售: '零售',
  医疗: '医疗',
  金融: '金融',
  风控: '风控',
  审计: '审计',
  税务: '税务',
  项目管理: '项目管理',
  架构: '架构',
  安卓: 'Android',
  android: 'Android',
  ios: 'iOS',
  go: 'Golang',
  golang: 'Golang',
  python: 'Python',
  java: 'Java',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  'c++': 'C/C++',
  'c#': 'C#',
  php: 'PHP',
  ruby: 'Ruby',
  swift: 'Swift',
  kotlin: 'Kotlin',
  ui: 'UI',
  ux: '交互设计',
  ai: '人工智能',
  nlp: '自然语言处理',
  大模型: '大模型算法',
  机器学习: '机器学习',
  深度学习: '深度学习'
})

/** 通用方向别名：紧跟在另一个方向词后面时，通常只是复合词的后半截（“招聘运营”）。 */
const ALIAS_KEYS = new Set(Object.keys(JOB_TYPE_TEXT_ALIASES).map((it) => it.toLowerCase()))

/** 编程语言/技术名：它们后面的方向词要保留（“Python数据分析”）。 */
const TECHNOLOGY_SEARCH_KEYS = new Set([
  'Android',
  'iOS',
  'Golang',
  'Python',
  'Java',
  'JavaScript',
  'TypeScript',
  'C/C++',
  'C#',
  'PHP',
  'Ruby',
  'Swift',
  'Kotlin'
])

/**
 * 找出一个词在文本里的全部出现位置。
 * 英文词按单词边界匹配，避免 Java 命中 JavaScript；中文直接按子串查找。
 */
function findOccurrences(text, term, meta) {
  const source = String(text ?? '')
  const keyword = String(term ?? '').trim()
  if (!source || !keyword) return []
  const occurrences = []
  if (/^[a-z0-9]/i.test(keyword) || /[a-z0-9]$/i.test(keyword)) {
    const pattern = new RegExp(
      `(?<![a-z0-9])${escapeRegExpLiteral(keyword)}(?![a-z0-9])`,
      'gi'
    )
    for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
      occurrences.push({ ...meta, start: match.index, end: match.index + match[0].length, text: match[0] })
      if (pattern.lastIndex === match.index) pattern.lastIndex += 1
    }
    return occurrences
  }
  const haystack = source.toLowerCase()
  const needle = keyword.toLowerCase()
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    occurrences.push({ ...meta, start: at, end: at + keyword.length, text: source.slice(at, at + keyword.length) })
  }
  return occurrences
}

function collectMatchedTerms(text, flat) {
  const occurrences = []
  for (const item of flat) {
    occurrences.push(...findOccurrences(text, item.name, { key: item.name, searchKey: item.name, origin: 'name' }))
  }
  for (const [alias, searchKey] of Object.entries(JOB_TYPE_TEXT_ALIASES)) {
    occurrences.push(...findOccurrences(text, alias, { key: alias, searchKey, origin: 'alias' }))
  }

  // 长匹配优先：“内容运营”“电商运营”本身就是完整名称，不能拆出独立的“运营”。
  const kept = occurrences.filter(
    (occ) =>
      !occurrences.some(
        (other) =>
          other !== occ &&
          other.start <= occ.start &&
          other.end >= occ.end &&
          other.end - other.start > occ.end - occ.start
      )
  )

  // 复合词头：“招聘运营”里的“运营”是招聘流程，不是运营职业方向。
  // 只有中文通用别名、且前一个匹配确实是方向词时才丢弃；技术语言后的方向词保留。
  const withoutCompoundTail = kept.filter((occ) => {
    if (!/[㐀-鿿]/.test(occ.text) || !ALIAS_KEYS.has(occ.text.toLowerCase())) return true
    const previous = kept.find((other) => other !== occ && other.end === occ.start)
    if (!previous) return true
    const previousIsDirection =
      !TECHNOLOGY_SEARCH_KEYS.has(previous.searchKey) &&
      (/[㐀-鿿]/.test(previous.text) || previous.searchKey === '人力资源')
    return !previousIsDirection
  })

  const terms = []
  const seen = new Set()
  for (const occ of withoutCompoundTail) {
    const id = `${occ.key}\u0000${occ.searchKey}`.toLowerCase()
    if (seen.has(id)) continue
    seen.add(id)
    terms.push({ key: occ.key, searchKey: occ.searchKey })
  }
  return terms
}

function buildCodePathMap(types) {
  const pathByCode = new Map()
  const walk = (nodes, path) => {
    for (const node of nodes) {
      const nodePath = [...path, node.code]
      pathByCode.set(node.code, nodePath)
      if (node.subLevelModelList) walk(node.subLevelModelList, nodePath)
    }
  }
  walk(types, [])
  return pathByCode
}

function dedupeNodes(nodes) {
  const unique = []
  const seen = new Set()
  for (const node of nodes) {
    if (!node || seen.has(node.code)) continue
    seen.add(node.code)
    unique.push(node)
  }
  return unique
}

/** 同一批候选里保留最具体的节点：有子孙命中时，丢掉作为祖先的父分类。 */
function shrinkToMostSpecific(nodes, pathByCode) {
  const unique = dedupeNodes(nodes)
  return unique.filter((candidate) => {
    const candidatePath = pathByCode.get(candidate.code) ?? []
    return !unique.some((other) => {
      if (other === candidate) return false
      const otherPath = pathByCode.get(other.code) ?? []
      return (
        otherPath.length > candidatePath.length &&
        candidatePath.every((code, index) => otherPath[index] === code)
      )
    })
  })
}

/**
 * 按一个搜索词找枚举节点：
 * - 官方名称精确命中，直接返回该节点（父分类会展开全部子类型）；
 * - 否则按“名称以它开头”匹配；中文搜索词再允许“名称以它结尾”，
 *   覆盖“内容运营/电商运营”这类不以“运营”开头的岗位；
 * - 同一批结果里只留最具体的节点，避免“前端”同时带出“前端/移动开发”
 *   分类里的 Android / iOS。
 */
function matchNodesForTerm(searchKey, flat, pathByCode) {
  const exact = findBossPositionTypeNodesByName(searchKey)
  if (exact.length) return exact
  const key = String(searchKey ?? '').toLowerCase()
  if (!key) return []
  const candidates = flat
    .filter((item) => {
      const name = item.name.toLowerCase()
      return name.startsWith(key) || (/\P{ASCII}/u.test(key) && name.endsWith(key))
    })
    .map((item) => item.node)
  return shrinkToMostSpecific(candidates, pathByCode)
}

function emptyResult() {
  return { pattern: '', names: [], terms: [], nodes: [] }
}

/**
 * @param {string} text 用户 Prompt
 * @param {{ hintText?: string, types?: object[] }} [options]
 *   `hintText` 通常是模型给出的职位名称正则：提示里出现过的方向才采纳，
 *   可以挡掉“前端，不要 Java”这类否定语境里的词。`types` 可传入更新后的枚举树。
 * @returns {{ pattern: string, names: string[], terms: string[], nodes: object[] }}
 */
export function resolveJobTypeRegExpFromText(text, options = {}) {
  const types = options.types ?? BOSS_POSITION_TYPES
  const flat = flattenBossPositionTypes(types)
  const source = String(text ?? '').trim()
  if (!source) return emptyResult()

  const promptTerms = collectMatchedTerms(source, flat)
  if (!promptTerms.length) return emptyResult()

  let terms = promptTerms
  const hint = String(options.hintText ?? '').trim()
  if (hint) {
    const hintTerms = collectMatchedTerms(hint, flat)
    if (hintTerms.length) {
      const allowed = new Set(hintTerms.map((item) => item.searchKey.toLowerCase()))
      terms = promptTerms.filter((item) => allowed.has(item.searchKey.toLowerCase()))
    }
  }
  if (!terms.length) return emptyResult()

  const pathByCode = buildCodePathMap(types)
  const nodes = dedupeNodes(
    terms.flatMap((term) => matchNodesForTerm(term.searchKey, flat, pathByCode))
  )
  if (!nodes.length) return emptyResult()

  const names = collectBossPositionTypeNames(nodes)
  return {
    pattern: buildJobTypeRegExpFromNames(names),
    names,
    terms: terms.map((term) => term.key),
    nodes
  }
}

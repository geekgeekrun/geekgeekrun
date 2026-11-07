const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

const HIT_CLASS = 'filter-hl-hit'
const MISS_CLASS = 'filter-hl-miss'

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])
}

function wrapWhole(text, className) {
  return `<span class="${className}">${escapeHtml(text)}</span>`
}

function compileRegExp(pattern, flags) {
  if (typeof pattern !== 'string' || !pattern.trim()) return null
  try {
    return new RegExp(pattern, flags)
  } catch {
    return null
  }
}

function findMatchRanges(text, regExp) {
  const ranges = []
  let match
  regExp.lastIndex = 0
  while ((match = regExp.exec(text)) !== null) {
    if (match[0].length === 0) {
      regExp.lastIndex += 1
      continue
    }
    ranges.push([match.index, match.index + match[0].length])
  }
  return ranges
}

function wrapRanges(text, ranges, className) {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const merged = []
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end)
    } else {
      merged.push([start, end])
    }
  }

  let html = ''
  let cursor = 0
  for (const [start, end] of merged) {
    html += escapeHtml(text.slice(cursor, start))
    html += `<span class="${className}">${escapeHtml(text.slice(start, end))}</span>`
    cursor = end
  }
  html += escapeHtml(text.slice(cursor))
  return html
}

/**
 * 正则字段高亮：命中处淡绿，未命中时整段淡红。
 *
 * `matched` 来自服务端评估器（如职位名称/描述），保证与脚本判定一致；
 * 命中但本地找不到文本片段（例如脚本先去掉换行再匹配）时退回整段淡绿。
 */
export function highlightRegex(text, pattern, matched) {
  const value = String(text ?? '')
  const source = typeof pattern === 'string' ? pattern.trim() : ''
  if (!source) return escapeHtml(value)

  const regExp = compileRegExp(source, 'gim')
  const ranges = regExp ? findMatchRanges(value, regExp) : []
  if (ranges.length) return wrapRanges(value, ranges, HIT_CLASS)
  if (matched === true) return wrapWhole(value, HIT_CLASS)
  return wrapWhole(value, MISS_CLASS)
}

/** 非正则字段：命中整段淡绿，不命中整段淡红，未配置则原样输出 */
export function highlightWhole(text, matched) {
  const value = String(text ?? '')
  if (matched === null || matched === undefined) return escapeHtml(value)
  return wrapWhole(value, matched ? HIT_CLASS : MISS_CLASS)
}

function isAllowedCompany(name, expectCompanies) {
  const lower = name.toLowerCase()
  return expectCompanies.some((company) =>
    lower.includes(String(company).toLowerCase())
  )
}

/**
 * 公司名高亮：白名单命中的片段淡绿、黑名单命中的片段淡红；
 * 配置了白名单但整家公司不在清单内时整段淡红。只改背景，不改字体颜色。
 */
export function highlightCompanyName(
  name,
  {
    expectCompanies = [],
    blockCompanyNameRegExpStr = '',
    allowMatched = null,
    blockMatched = null
  } = {}
) {
  const text = typeof name === 'string' ? name : ''
  if (!text) return ''

  const companies = Array.isArray(expectCompanies)
    ? expectCompanies.filter((it) => typeof it === 'string' && it.trim())
    : []
  const blockRegExp = compileRegExp(blockCompanyNameRegExpStr, 'gim')

  const allowMatchedValue =
    allowMatched === null && companies.length ? isAllowedCompany(text, companies) : allowMatched
  const blockMatchedValue =
    blockMatched === null && blockRegExp ? blockRegExp.test(text) : blockMatched

  if (!companies.length && !blockRegExp) return escapeHtml(text)
  if (allowMatchedValue === false) return wrapWhole(text, MISS_CLASS)

  const kinds = new Array(text.length).fill('')
  const lowerText = text.toLowerCase()
  for (const company of companies) {
    const needle = company.toLowerCase()
    let index = lowerText.indexOf(needle)
    while (index !== -1) {
      for (let i = index; i < index + needle.length; i += 1) {
        if (!kinds[i]) kinds[i] = 'allow'
      }
      index = lowerText.indexOf(needle, index + needle.length)
    }
  }

  if (blockRegExp) {
    for (const [start, end] of findMatchRanges(text, blockRegExp)) {
      for (let i = start; i < end; i += 1) kinds[i] = 'block'
    }
  }

  if (!kinds.some(Boolean)) {
    if (blockMatchedValue === true) return wrapWhole(text, MISS_CLASS)
    if (allowMatchedValue === true) return wrapWhole(text, HIT_CLASS)
    return escapeHtml(text)
  }

  let html = ''
  let index = 0
  while (index < text.length) {
    const kind = kinds[index]
    let end = index + 1
    while (end < text.length && kinds[end] === kind) end += 1
    const segment = escapeHtml(text.slice(index, end))
    if (kind === 'allow') {
      html += `<span class="${HIT_CLASS}">${segment}</span>`
    } else if (kind === 'block') {
      html += `<span class="${MISS_CLASS}">${segment}</span>`
    } else {
      html += segment
    }
    index = end
  }
  return html
}

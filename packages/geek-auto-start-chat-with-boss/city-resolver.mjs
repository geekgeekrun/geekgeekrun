import cityGroupData from './cityGroup.mjs'
import jobFilterConditions from './internal-config/job-filter-conditions-20241002.json' with { type: 'json' }

export const NATIONAL_CITY_NAME = '全国'
export const NATIONAL_CITY_CODE = '100010000'
export const HOT_CITY_URL = 'https://www.zhipin.com/wapi/zpgeek/search/job/hot/city.json'
export const CITY_GROUP_URL = 'https://www.zhipin.com/wapi/zpCommon/data/cityGroup.json'

export class CityResolutionError extends Error {
  constructor(message) {
    super(message)
    this.name = 'CityResolutionError'
  }
}

export class CityAPIResponseError extends Error {
  constructor(message) {
    super(message)
    this.name = 'CityAPIResponseError'
  }
}

// Aligned with BOSS search/condition.json codes (including financing stage 801-808).
export const FILTER_CODE_CATALOG = Object.freeze({
  scale: Object.freeze(
    Object.fromEntries(jobFilterConditions.scaleList.filter(it => it.code !== 0).map(it => [it.name, String(it.code)]))
  ),
  stage: Object.freeze({
    未融资: '801',
    天使轮: '802',
    A轮: '803',
    B轮: '804',
    C轮: '805',
    D轮及以上: '806',
    已上市: '807',
    不需要融资: '808',
  }),
  salary: Object.freeze(
    Object.fromEntries(jobFilterConditions.salaryList.filter(it => it.code !== 0).map(it => [it.name, String(it.code)]))
  ),
  experience: Object.freeze(
    Object.fromEntries(jobFilterConditions.experienceList.filter(it => it.code !== 0).map(it => [it.name, String(it.code)]))
  ),
  degree: Object.freeze(
    Object.fromEntries(jobFilterConditions.degreeList.filter(it => it.code !== 0).map(it => [it.name, String(it.code)]))
  ),
  jobType: Object.freeze(
    Object.fromEntries(jobFilterConditions.jobTypeList.filter(it => it.code !== 0).map(it => [it.name, String(it.code)]))
  ),
})

let localCityMapsCache = null
let liveCityMapsCache = null

export function loadLocalCityMaps() {
  if (localCityMapsCache) return localCityMapsCache
  const nameToCode = new Map([[NATIONAL_CITY_NAME, NATIONAL_CITY_CODE]])
  const codeToName = new Map([[NATIONAL_CITY_CODE, NATIONAL_CITY_NAME]])
  for (const group of cityGroupData?.zpData?.cityGroup ?? []) {
    for (const city of group?.cityList ?? []) {
      const name = String(city?.name ?? '').trim()
      const code = city?.code != null ? String(city.code).trim() : ''
      if (!name || !code) continue
      nameToCode.set(name, code)
      if (!codeToName.has(code)) codeToName.set(code, name)
    }
  }
  localCityMapsCache = { nameToCode, codeToName }
  return localCityMapsCache
}

function lookupCityInMaps(input, { nameToCode, codeToName }) {
  if (nameToCode.has(input)) return { name: input, code: nameToCode.get(input) }
  if (codeToName.has(input)) return { name: codeToName.get(input), code: input }
  // Common Chinese suffix alias: "上海市" -> "上海", "北京市" -> "北京".
  if (input.length >= 3 && input.endsWith('市')) {
    const stripped = input.slice(0, -1)
    if (nameToCode.has(stripped)) return { name: stripped, code: nameToCode.get(stripped) }
  }
  return null
}

async function fetchBossCityJson(url, { fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  if (typeof fetchImpl !== 'function') throw new CityAPIResponseError('当前运行时不支持在线请求')
  const response = await fetchImpl(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new CityAPIResponseError(`BOSS 城市接口返回 HTTP ${response.status}: ${url}`)
  const data = await response.json()
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new CityAPIResponseError(`BOSS 城市接口返回非对象响应: ${url}`)
  }
  if (data.code !== 0) {
    throw new CityAPIResponseError(`BOSS 城市接口返回业务错误 code=${data.code}, message=${data.message || '未知错误'}: ${url}`)
  }
  if (!data.zpData || typeof data.zpData !== 'object' || Array.isArray(data.zpData)) {
    throw new CityAPIResponseError(`BOSS 城市接口响应缺少有效 zpData: ${url}`)
  }
  return data
}

export async function loadLiveCityMaps({ fetchImpl = globalThis.fetch, timeoutMs = 10000, forceRefresh = false } = {}) {
  if (liveCityMapsCache && !forceRefresh) return liveCityMapsCache
  const nameToCode = new Map()
  const codeToName = new Map()
  const hot = await fetchBossCityJson(HOT_CITY_URL, { fetchImpl, timeoutMs })
  for (const item of hot.zpData.hotCityList ?? []) {
    const name = String(item?.name ?? '').trim()
    const code = item?.code != null ? String(item.code).trim() : ''
    if (name && code) {
      nameToCode.set(name, code)
      if (!codeToName.has(code)) codeToName.set(code, name)
    }
  }
  const group = await fetchBossCityJson(CITY_GROUP_URL, { fetchImpl, timeoutMs })
  for (const bucket of group.zpData.cityGroup ?? []) {
    for (const item of bucket?.cityList ?? []) {
      const name = String(item?.name ?? '').trim()
      const code = item?.code != null ? String(item.code).trim() : ''
      if (name && code) {
        if (!nameToCode.has(name)) nameToCode.set(name, code)
        if (!codeToName.has(code)) codeToName.set(code, name)
      }
    }
  }
  const maps = { nameToCode, codeToName }
  if (!forceRefresh) liveCityMapsCache = maps
  return maps
}

export function clearLiveCityMapsCache() {
  liveCityMapsCache = null
}

/**
 * Resolve a Chinese city name (with optional "市" suffix) or 9-digit BOSS city code.
 * Offline-first against local 374-city table; optional live fallback; bare 9-digit fallback.
 */
export function resolveCitySync(cityInput) {
  const value = String(cityInput ?? '').trim()
  if (!value) throw new CityResolutionError('城市参数不能为空')
  const local = lookupCityInMaps(value, loadLocalCityMaps())
  if (local) return local
  if (/^\d{9}$/.test(value)) return { name: value, code: value }
  throw new CityResolutionError(
    `无法解析城市 '${value}'：本地城市码表未命中。请传入受支持的中文城市名（如 上海、杭州、赣州、全国）或 9 位 city code。`
  )
}

export async function resolveCity(cityInput, { useLive = false, fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  const value = String(cityInput ?? '').trim()
  if (!value) throw new CityResolutionError('城市参数不能为空')
  const local = lookupCityInMaps(value, loadLocalCityMaps())
  if (local) return local
  if (useLive) {
    try {
      const liveMaps = await loadLiveCityMaps({ fetchImpl, timeoutMs })
      const live = lookupCityInMaps(value, liveMaps)
      if (live) return live
    } catch {
      // Fall through to 9-digit bare code or explicit resolution error.
    }
  }
  if (/^\d{9}$/.test(value)) return { name: value, code: value }
  throw new CityResolutionError(
    `无法解析城市 '${value}'：本地城市码表${useLive ? '和 BOSS 在线城市接口' : ''}均未命中。请传入受支持的中文城市名或 9 位 city code。`
  )
}

export function listCities(keyword = '', maps = loadLocalCityMaps()) {
  const needle = String(keyword ?? '').trim().toLowerCase()
  const entries = [...maps.nameToCode.entries()].map(([name, code]) => ({ name, code }))
  entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  if (!needle) return entries
  return entries.filter(item => item.name.toLowerCase().includes(needle) || item.code.includes(needle))
}

export function resolveFilterCode(kind, rawValue) {
  const table = FILTER_CODE_CATALOG[kind]
  if (!table) throw new Error(`未知筛选类型: ${kind}`)
  const value = String(rawValue ?? '').trim()
  if (!value) return null
  if (Object.hasOwn(table, value)) return { name: value, code: table[value] }
  const reverse = Object.entries(table).find(([, code]) => code === value)
  if (reverse) return { name: reverse[0], code: reverse[1] }
  const normalized = value.replace(/[–—－~～至]/g, '-').toLowerCase()
  const fuzzy = Object.entries(table).find(([name]) => name.toLowerCase() === normalized)
  if (fuzzy) return { name: fuzzy[0], code: fuzzy[1] }
  throw new Error(`无法识别 ${kind} 筛选值 '${value}'，可选值：${Object.entries(table).map(([k, v]) => `${k}(${v})`).join('、')}`)
}

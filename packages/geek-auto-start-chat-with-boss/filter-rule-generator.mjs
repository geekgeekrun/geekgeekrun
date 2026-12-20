/**
 * Prompt → 正则/字符串规则。
 *
 * 只负责构造提示词、解析/校验模型输出；请求重试与模型配置由调用方负责。
 * 生成结果始终包含完整字段集合：模型漏掉的字段用表单默认值补齐，UI 应用时
 * 会把这些选项显式重置，而不是保留旧值。
 *
 * 职位类型字段是唯一不按“自由正则”处理的字段：BOSS 职位类型是固定枚举，
 * 模型只能从 `boss-position-types.mjs` 的目录里挑名称，最终正则由枚举名称
 * 确定性地拼出来（一级/二级名称会展开为它下面的全部子类型）。
 */

import {
  buildBossJobTypeCatalogText,
  buildJobTypeRegExpFromNames,
  collectBossPositionTypeNames,
  findBossPositionTypeNodesByName
} from './boss-position-types.mjs'
import { upgradeExcludeLookaheads } from './exclude-keyword-regexp.mjs'
import { resolveJobTypeRegExpFromText } from './job-type-text-resolver.mjs'
import { parseLlmJson } from './llm-json.mjs'
import { SALARY_MAGNITUDE_LIMITS } from './salary-filter.mjs'
import cityGroupData from './cityGroup.mjs'
import jobFilterConditions from './internal-config/job-filter-conditions-20241002.json' with { type: 'json' }

export const RULE_FIELD_DEFAULTS = Object.freeze({
  expectCompanies: '',
  blockCompanyNameRegExpStr: '',
  expectCityList: [],
  expectSalaryTypeList: [1],
  expectSalaryLow: null,
  expectSalaryHigh: null,
  expectSalaryCalculateWay: 1,
  expectSalaryMonthYuanLow: null,
  expectSalaryMonthYuanHigh: null,
  expectSalaryWeekYuanLow: null,
  expectSalaryWeekYuanHigh: null,
  expectSalaryDayYuanLow: null,
  expectSalaryDayYuanHigh: null,
  expectSalaryHourYuanLow: null,
  expectSalaryHourYuanHigh: null,
  expectWorkExpList: [],
  jobDetailRegExpMatchLogic: 1,
  expectJobNameRegExpStr: '',
  expectJobTypeRegExpStr: '',
  expectJobDescRegExpStr: '',
  markAsNotActiveSelectedTimeRange: 7
})

/** 与配置页活跃度滑块一致：下标即 markAsNotActiveSelectedTimeRange。 */
export const ACTIVE_TIME_RANGE_LABELS = [
  '不筛选',
  '半年前活跃',
  '近半年活跃',
  '5月内活跃',
  '4月内活跃',
  '3月内活跃',
  '2月内活跃',
  '本月活跃',
  '2周内活跃',
  '本周活跃',
  '3日内活跃'
]

export const RULE_FIELD_LABELS = {
  expectCompanies: '期望投递公司',
  blockCompanyNameRegExpStr: '不希望投递公司正则',
  expectCityList: '工作地',
  expectSalaryTypeList: '计薪方式',
  expectSalaryLow: '薪资下限',
  expectSalaryHigh: '薪资上限',
  expectSalaryCalculateWay: '薪资计算方式',
  expectSalaryMonthYuanLow: '元/月薪资下限',
  expectSalaryMonthYuanHigh: '元/月薪资上限',
  expectSalaryWeekYuanLow: '元/周薪资下限',
  expectSalaryWeekYuanHigh: '元/周薪资上限',
  expectSalaryDayYuanLow: '元/天薪资下限',
  expectSalaryDayYuanHigh: '元/天薪资上限',
  expectSalaryHourYuanLow: '元/时薪资下限',
  expectSalaryHourYuanHigh: '元/时薪资上限',
  expectWorkExpList: '工作经验',
  jobDetailRegExpMatchLogic: '职位详情正则匹配逻辑',
  expectJobNameRegExpStr: '职位名称正则',
  expectJobTypeRegExpStr: '职位类型/分类正则',
  expectJobDescRegExpStr: '职位描述正则',
  markAsNotActiveSelectedTimeRange: '不活跃时间'
}

/**
 * 这些字段依赖公司库数据；当前版本没有足够数据，生成与规范化都一律留空。
 * 预览用这里的原因替代笼统的「未设置」，让用户知道不是漏生成。
 */
export const RULE_FIELD_UNAVAILABLE_REASONS = Object.freeze({
  expectCompanies: '未生成（部分公司注册的主体较多，不便枚举；请手动维护）',
  blockCompanyNameRegExpStr: '未生成（部分公司注册的主体较多，不便枚举；请手动维护）'
})

const GENERATION_DISABLED_FIELDS = new Set(Object.keys(RULE_FIELD_UNAVAILABLE_REASONS))

/**
 * 配置页「认为匹配的工作经验」下拉里**真能选**的选项。
 * 过滤条件与 GeekAutoStartChatWithBoss/index.vue 的 `<el-option>` 一致：
 * 只去掉「不限」（code 0）；「在校生」已放开，不再排除。
 */
export const WORK_EXP_OPTIONS = Object.freeze(
  jobFilterConditions.experienceList
    .filter((op) => !!op.code)
    .map((op) => op.name)
)

/**
 * 配置页城市选择器（CityChooser）里的全部城市名，存进 boss.json 的就是这个 name。
 * 热门城市里的「全国」（code 100010000）选择器本身就过滤掉，这里同样不收。
 */
export const BOSS_CITY_NAMES = Object.freeze(
  [
    ...new Set(
      [
        ...cityGroupData.zpData.cityGroup.flatMap((group) => group.cityList),
        ...cityGroupData.zpData.hotCityList.filter((city) => city.code !== 100010000)
      ].map((city) => city.name)
    )
  ]
)
const BOSS_CITY_NAME_SET = new Set(BOSS_CITY_NAMES)

const RULE_FIELD_KEYS = Object.keys(RULE_FIELD_LABELS)
const REGEX_FIELDS = new Set([
  'expectJobNameRegExpStr',
  'expectJobTypeRegExpStr',
  'expectJobDescRegExpStr',
  'blockCompanyNameRegExpStr'
])
const ARRAY_FIELDS = new Set(['expectCityList', 'expectWorkExpList'])
const NEGATION_AWARE_FIELDS = new Set(['expectJobNameRegExpStr', 'expectJobDescRegExpStr'])
const NUMBER_FIELDS = new Set([
  'expectSalaryLow',
  'expectSalaryHigh',
  'expectSalaryMonthYuanLow',
  'expectSalaryMonthYuanHigh',
  'expectSalaryWeekYuanLow',
  'expectSalaryWeekYuanHigh',
  'expectSalaryDayYuanLow',
  'expectSalaryDayYuanHigh',
  'expectSalaryHourYuanLow',
  'expectSalaryHourYuanHigh'
])

function defaultFields() {
  return {
    ...RULE_FIELD_DEFAULTS,
    expectCityList: [...RULE_FIELD_DEFAULTS.expectCityList],
    expectSalaryTypeList: [...RULE_FIELD_DEFAULTS.expectSalaryTypeList],
    expectWorkExpList: [...RULE_FIELD_DEFAULTS.expectWorkExpList]
  }
}

const CITY_NO_LIMIT_RE = /^(全国|不限|不限城市|城市不限)$/

/** 配置页的城市存的是不带“市”的 name；模型常写成“杭州市”，只做这一种宽容。 */
function resolveCityName(raw) {
  if (BOSS_CITY_NAME_SET.has(raw)) return raw
  if (raw.endsWith('市') && BOSS_CITY_NAME_SET.has(raw.slice(0, -1))) return raw.slice(0, -1)
  return null
}

/**
 * 工作地收敛到城市选择器里的城市名：不在目录里的名称忽略并报告，
 * 而不是原样回填——回填了选择器也认不出，运行时则永远匹配不上。
 *
 * @returns {{ names: string[], errors: string[] }}
 */
function normalizeCityListValue(list) {
  const names = []
  const errors = []
  for (const item of list) {
    const raw = item.trim()
    if (!raw || CITY_NO_LIMIT_RE.test(raw)) continue
    const name = resolveCityName(raw)
    if (!name) {
      errors.push(`城市“${raw}”不在 BOSS 城市目录中，已忽略`)
      continue
    }
    if (!names.includes(name)) names.push(name)
  }
  return { names, errors }
}

/**
 * 工作经验收敛到配置页下拉里能选的选项，并按下拉的顺序排列。
 * “不限”表示不限制（空数组），“在校生”在配置页被禁用，其余不在选项里的忽略并报告。
 *
 * @returns {{ names: string[], errors: string[] }}
 */
function normalizeWorkExpListValue(list) {
  const picked = new Set()
  const errors = []
  for (const item of list) {
    const raw = item.trim()
    if (!raw || raw === '不限') continue
    if (!WORK_EXP_OPTIONS.includes(raw)) {
      errors.push(`工作经验“${raw}”不在可选项（${WORK_EXP_OPTIONS.join('/')}）中，已忽略`)
      continue
    }
    picked.add(raw)
  }
  return { names: WORK_EXP_OPTIONS.filter((name) => picked.has(name)), errors }
}

/** 模型提示词里的职位类型目录；模块加载时算一次。 */
const BOSS_JOB_TYPE_CATALOG_TEXT = buildBossJobTypeCatalogText()

const JOB_TYPE_ESCAPE_RE = /\\([.*+?^${}()|[\]\\/])/g
const JOB_TYPE_GROUP_WRAPPERS = [/^\(\?:([\s\S]*)\)$/, /^\(([\s\S]*)\)$/]

/** 去掉锚点/词边界/外层分组，并还原 `C\+\+`、`Node\.js` 这类转义。 */
function stripJobTypeAlternative(value) {
  let text = String(value ?? '').trim()
  if (text.startsWith('^')) text = text.slice(1)
  if (text.endsWith('$')) text = text.slice(0, -1)
  text = text.replace(/\\b/g, '')
  for (let i = 0; i < 2; i += 1) {
    let matched = false
    for (const wrapper of JOB_TYPE_GROUP_WRAPPERS) {
      const result = text.match(wrapper)
      if (result) {
        text = result[1].trim()
        matched = true
        break
      }
    }
    if (!matched) break
  }
  return text.replace(JOB_TYPE_ESCAPE_RE, '$1').trim()
}

/** 按顶层 `|` 切分，跳过字符类与括号内部的 `|`。 */
function splitTopLevelAlternatives(value) {
  const text = String(value ?? '')
  const parts = []
  let current = ''
  let depth = 0
  let inCharacterClass = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '\\') {
      current += char
      if (i + 1 < text.length) {
        current += text[i + 1]
        i += 1
      }
      continue
    }
    if (inCharacterClass) {
      current += char
      if (char === ']') inCharacterClass = false
      continue
    }
    if (char === '[') {
      inCharacterClass = true
      current += char
      continue
    }
    if (char === '(') {
      depth += 1
      current += char
      continue
    }
    if (char === ')') {
      depth -= 1
      current += char
      continue
    }
    if (char === '|' && depth === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return parts
}

/**
 * 把模型给的正则拆成“职位类型名称”候选。
 * 支持 `Java|Python`、`^(?:Java|Python)$`、`后端开发`、`C\+\+`、`Java、Python`。
 */
function expandJobTypeAlternatives(value) {
  const source = String(value ?? '')
  // 枚举名称里没有顿号/逗号，统一当作分隔符，兼容模型混用 `|`、`、`、`,` 的写法。
  const normalized = source.replace(/[、,，]/g, '|')
  const result = []
  const visit = (chunk) => {
    for (const part of splitTopLevelAlternatives(chunk)) {
      const stripped = stripJobTypeAlternative(part)
      if (!stripped) continue
      if (stripped.includes('|') || /[、,，]/.test(stripped)) {
        const nested = stripped.includes('|') ? stripped : stripped.replace(/[、,，]/g, '|')
        const nestedParts = splitTopLevelAlternatives(nested)
        if (nestedParts.length > 1) {
          for (const nestedPart of nestedParts) visit(nestedPart)
          continue
        }
      }
      result.push(stripped)
    }
  }
  visit(normalized)
  return result
}

/**
 * 把模型返回的职位类型正则收敛到 BOSS 官方枚举：
 * - 每个候选必须是枚举里的 name（不区分大小写）；
 * - 一级/二级名称会展开为它下面所有层级的子类型；
 * - 无法识别的名称被忽略并记入 errors，最终正则由枚举名称重新拼装。
 *
 * @returns {{ pattern: string, names: string[], errors: string[] }}
 */
export function normalizeJobTypeRegExpValue(value) {
  if (Array.isArray(value)) value = value.join('|')
  if (typeof value !== 'string') {
    return { pattern: '', names: [], errors: ['职位类型正则必须是字符串，已重置默认值'] }
  }
  const source = value.trim()
  if (!source) return { pattern: '', names: [], errors: [] }

  const names = []
  const seen = new Set()
  const errors = []
  for (const alternative of expandJobTypeAlternatives(source)) {
    const nodes = findBossPositionTypeNodesByName(alternative)
    if (!nodes.length) {
      errors.push(`职位类型“${alternative}”不在 BOSS 职位类型枚举中，已忽略`)
      continue
    }
    for (const node of nodes) {
      for (const name of collectBossPositionTypeNames([node])) {
        const key = name.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        names.push(name)
      }
    }
  }

  if (!names.length) {
    return {
      pattern: '',
      names: [],
      errors: errors.length ? errors : ['没有匹配到 BOSS 职位类型，已重置默认值']
    }
  }
  return { pattern: buildJobTypeRegExpFromNames(names), names, errors }
}

/**
 * 给模型看的示例。它们同时是回归样本：测试会让每条「输出」走一遍
 * `normalizeRuleGenerationResult` 并要求零错误——示例本身写错（取值不在
 * 配置页的可选项里、正则语义反了）就会红，不会悄悄教坏模型。
 */
export const RULE_GENERATION_EXAMPLES = Object.freeze([
  {
    用户要求: '只要北京/上海的前端岗位，月薪 20K 以上，3 年以上经验；外包、驻场、需要频繁出差的不考虑。',
    输出: {
      expectCityList: ['北京', '上海'],
      expectSalaryCalculateWay: 1,
      expectSalaryLow: 20,
      expectWorkExpList: ['3-5年', '5-10年', '10年以上'],
      expectJobTypeRegExpStr: '前端开发工程师',
      expectJobDescRegExpStr: '^(?!.*(外包|驻场|出差))'
    }
  },
  {
    用户要求: '杭州的 HR、招聘、招聘运营、人才引进岗位。',
    输出: {
      expectCityList: ['杭州'],
      expectJobNameRegExpStr: 'HR|招聘|人才|人力资源',
      expectJobTypeRegExpStr: '招聘|HRBP|人力资源|猎头顾问'
    }
  },
  {
    用户要求: '杭州的应届生岗位，年薪 30 万到 50 万。',
    输出: {
      expectCityList: ['杭州'],
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 30,
      expectSalaryHigh: 50,
      expectWorkExpList: ['应届生']
    }
  },
  {
    用户要求: '做 Java 或 Golang 后端，北上广深都行，15K 到 30K，没做过的 1 年以内不要；描述里要提到微服务，但别要外包公司。',
    输出: {
      expectCityList: ['北京', '上海', '广州', '深圳'],
      expectSalaryCalculateWay: 1,
      expectSalaryLow: 15,
      expectSalaryHigh: 30,
      expectWorkExpList: ['1-3年', '3-5年', '5-10年', '10年以上'],
      expectJobNameRegExpStr: 'java|golang',
      expectJobDescRegExpStr: '微服务',
      jobDetailRegExpMatchLogic: 1
    }
  },
  {
    用户要求: '杭州的前端实习，日薪 1000-1200，在校生。',
    输出: {
      expectCityList: ['杭州'],
      expectSalaryTypeList: [4],
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200,
      expectWorkExpList: ['在校生'],
      expectJobTypeRegExpStr: '前端开发工程师'
    }
  },
  {
    用户要求: '杭州的兼职，月薪 10000-15000 元/月。',
    输出: {
      expectCityList: ['杭州'],
      expectSalaryTypeList: [2],
      expectSalaryMonthYuanLow: 10000,
      expectSalaryMonthYuanHigh: 15000
    }
  },
  {
    用户要求: '深圳的兼职，周薪 1000-1200 元/周。',
    输出: {
      expectCityList: ['深圳'],
      expectSalaryTypeList: [3],
      expectSalaryWeekYuanLow: 1000,
      expectSalaryWeekYuanHigh: 1200
    }
  },
  {
    用户要求: '上海的兼职，时薪 100-500 元/时。',
    输出: {
      expectCityList: ['上海'],
      expectSalaryTypeList: [5],
      expectSalaryHourYuanLow: 100,
      expectSalaryHourYuanHigh: 500
    }
  }
])

function buildRuleGenerationSystemPrompt() {
  const examples = RULE_GENERATION_EXAMPLES.map(
    (it, index) =>
      `示例 ${index + 1}\n用户要求：${it.用户要求}\n输出：${JSON.stringify(it.输出)}`
  ).join('\n')
  return [
    '你是职位筛选规则生成器。根据用户的自然语言要求，只输出严格 JSON 对象，不要 Markdown，不要解释。',
    '只允许这些键：expectCompanies、blockCompanyNameRegExpStr、expectCityList、expectSalaryTypeList、' +
      'expectSalaryLow、expectSalaryHigh、expectSalaryCalculateWay、expectSalaryMonthYuanLow、' +
      'expectSalaryMonthYuanHigh、expectSalaryWeekYuanLow、expectSalaryWeekYuanHigh、' +
      'expectSalaryDayYuanLow、expectSalaryDayYuanHigh、expectSalaryHourYuanLow、' +
      'expectSalaryHourYuanHigh、expectWorkExpList、jobDetailRegExpMatchLogic、' +
      'expectJobNameRegExpStr、expectJobTypeRegExpStr、expectJobDescRegExpStr、' +
      'markAsNotActiveSelectedTimeRange。',
    '',
    '【字段含义与取值】',
    '- expectCompanies：期望投递的公司（白名单）。**当前版本没有可用的公司库数据，必须省略该键或留空**，不要根据用户描述编造公司名单。',
    '- blockCompanyNameRegExpStr：不希望投递的公司**名称**正则。**当前版本没有可用的公司库数据，必须省略该键或留空**；' +
      '用户说“不要外包 / 不要某类公司”时忽略这项公司条件，不要编造公司名或外包关键词正则。',
    '- expectCityList：工作地，字符串数组。必须取自下面的「城市目录」，用不带“市”的简称（杭州，不是杭州市）。' +
      '用户没限定城市、或说“全国”，就省略。',
    '- expectSalaryTypeList：要投递的计薪方式数组，1=月薪 K、2=元/月、3=元/周、4=元/天、5=元/时。' +
      '用户说“日薪/周薪/时薪/元每月”时加入对应类型；没提薪资格式就写 [1]。至少一项。',
    '- expectSalaryCalculateWay：1=月薪，2=年包（总包）。只作用于类型 1；用户没说明且给的是 K 数就取 1。',
    '- expectSalaryLow / expectSalaryHigh：类型 1 的数字，**单位随计算方式变**——月薪(1)是 K（千元）：“月薪 20K”写 20；' +
      '年包(2)是万元：“年薪 30 万”写 30，不要写成 300。只给一侧就只写那一侧，另一侧省略；上限不得小于下限。',
    '- expectSalaryMonthYuanLow/High、expectSalaryWeekYuanLow/High、expectSalaryDayYuanLow/High、' +
      'expectSalaryHourYuanLow/High：类型 2-5 的期望范围，单位分别是元/月、元/周、元/天、元/时。' +
      'BOSS 薪酬都是双端区间；用户说“日薪 1000-1200”就写 expectSalaryDayYuanLow=1000、High=1200，' +
      '不要把元/天写成 K。单值或“以上/以下”也只填已知的一侧。',
    '- expectWorkExpList：只能从下面的「工作经验可选项」里原样挑选，不要写“3年以上”“应届”这类自己的说法。' +
      '用户说的是区间或“以上/以下”，就把被覆盖到的所有选项都列出来（“3 年以上”→ 3-5年、5-10年、10年以上）。' +
      '“在校生”对应页面 `x天/周 x个月`，“应届生”对应 `在校/应届`，其它选项按文案精确匹配。' +
      '“经验不限”是岗位自己标注无经验要求，只有用户明确接受这类岗位时才选。不限制经验就省略。',
    '- jobDetailRegExpMatchLogic：只在同时给了多个职位详情正则（名称/类型/描述）时有意义；' +
      '1=这几个正则要全部命中，2=任一命中即可。默认 1，只有用户明确说“或”才写 2。',
    '- markAsNotActiveSelectedTimeRange 用项目表达：不筛选、半年前活跃、近半年活跃、5月内活跃、4月内活跃、' +
      '3月内活跃、2月内活跃、本月活跃、2周内活跃、本周活跃、3日内活跃（也接受 0-10 数字）。',
    '',
    '【职位关键词怎么变成职位类型——先定方向，再看相似度】',
    '- 职位关键词描述的是求职方向，不是字符串。先判断每个关键词属于哪个职业族（人力资源/招聘、运营、' +
      '产品、研发-后端、设计…），再决定职位名称/类型/描述条件。',
    '- 只有与关键词同属一个职业族、且日常工作内容高度重合（求职者可以用同一份简历互相投递，约 90% 以上' +
      '相似）的类型才算相似，可以一起投递；跨职业族的类型一条都不要写。',
    '- 判断依据是工作内容，不是名称里有没有相同的字：',
    '  - 「HR」「招聘」「招聘运营」「人才引进」都属于人力资源/招聘方向。「招聘运营」里的「运营」指招聘' +
      '流程运营，不能因此写「运营」「用户运营」「产品运营」「商家运营」「电商运营」等类型。',
    '  - 「产品运营」属于运营方向，不能因此写「产品经理」；「Java 开发」不等于「JavaScript 开发」；' +
      '「数据分析」不等于「数据标注」。',
    '- 一个关键词无法判断职业族时忽略它，不要用其中某个宽泛的词（如「运营」）兜底，也不要把多个关键词' +
      '共同包含的字当成方向。',
    '- 多个关键词分别判断；只有同属一个职业族时才合并。',
    '- expectJobNameRegExpStr / expectJobDescRegExpStr 表达的是推断出的职业族，可以写同族词（例如 ' +
      'HR|招聘|人才|人力资源），必要时用负向先行断言排除同字不同族的岗位。',
    '- expectJobTypeRegExpStr 只能从「BOSS 职位类型目录」里挑与职业族一致的名称；同族内可以按上面的' +
      '相似度展开，跨族名称一条都不要写。',
    '',
    '【职位名称 / 描述正则怎么写——最容易写反】',
    '- expectJobNameRegExpStr（对岗位名称）、expectJobDescRegExpStr（对职位描述全文）都是**命中才通过**，不是黑名单。' +
      '匹配时不区分大小写，文本里的换行已被去掉，所以 .* 可以跨整段文本。',
    '- 表达“必须包含 A 或 B”：写 A|B。',
    '- 表达“不能包含 C 或 D”（排除）：**不能**单独写 C|D——那会变成只保留含 C/D 的职位，和用户意思相反。' +
      '必须用负向先行断言：^(?!.*(C|D))。',
    '- 同时要求“包含 A 或 B 且不含 C 或 D”：^(?=.*(A|B))(?!.*(C|D))。',
    '- 排除词只管按朴素写法输出（如 ^(?!.*(外包|驻场))）。系统会自动把它升级成能识别否定说法的版本——' +
      '职位描述里常写“非外包”“不是外包”“不接受外包”“无需出差”，这些说的是“不是外包/不出差”，不会被误排除；' +
      '所以不要自己写 lookbehind 之类的否定处理。',
    '- “外包、驻场、出差、兼职、短期”这类**职位描述**里的词用描述正则的负向断言排除；' +
      '“某类公司不要”属于公司条件，当前版本不生成（公司库数据不足），忽略即可。',
    '- expectJobTypeRegExpStr 是固定枚举字段，不能自造正则：只能用下面「BOSS 职位类型目录」里出现过的名称（不区分层级），' +
      '多个名称用 | 连接；系统会把一级/二级名称展开为它下面的全部子类型。用户没有提到职位类型时省略该字段。',
    '',
    '【可选取值】',
    `工作经验可选项：${WORK_EXP_OPTIONS.join('、')}`,
    `城市目录：${BOSS_CITY_NAMES.join('、')}`,
    'BOSS 职位类型目录：\n' + BOSS_JOB_TYPE_CATALOG_TEXT,
    '',
    '【示例】',
    examples,
    '',
    '配置页里没有的条件（学历、公司规模、行业等）直接忽略。' +
      '无法确定的字段直接省略，不要编造；系统会用默认值补齐缺失字段。' +
      'expectCompanies 与 blockCompanyNameRegExpStr 当前版本不生成，始终留空。'
  ].join('\n')
}

const RULE_GENERATION_SYSTEM_PROMPT = buildRuleGenerationSystemPrompt()

export function buildRuleGenerationMessages(prompt) {
  return [
    {
      role: 'system',
      content: RULE_GENERATION_SYSTEM_PROMPT
    },
    {
      role: 'user',
      content: JSON.stringify({ 用户要求: String(prompt ?? '') })
    }
  ]
}

export function parseRuleGenerationJson(content) {
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('EMPTY_RULE_RESPONSE')
  }
  try {
    return parseLlmJson(content)
  } catch {
    throw new Error('RULE_RESPONSE_NOT_JSON')
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @returns {{ fields: Record<string, unknown>, errors: string[] }}
 * fields 始终包含完整字段集合；缺失/非法值回落到 RULE_FIELD_DEFAULTS。
 */
export function normalizeRuleGenerationResult(payload, options = {}) {
  if (!isPlainObject(payload)) throw new Error('RULE_PAYLOAD_NOT_OBJECT')
  const fields = defaultFields()
  const errors = []

  for (const key of RULE_FIELD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) continue
    const value = payload[key]
    if (value === null || value === undefined) continue
    // 公司数据不足：模型就算返回了也不采用，保持默认空值
    if (GENERATION_DISABLED_FIELDS.has(key)) continue

    if (key === 'expectJobTypeRegExpStr') {
      const normalized = normalizeJobTypeRegExpValue(value)
      fields[key] = normalized.pattern
      errors.push(...normalized.errors)
      continue
    }

    if (REGEX_FIELDS.has(key)) {
      if (typeof value !== 'string') {
        errors.push(`${RULE_FIELD_LABELS[key]}不是字符串，已重置默认值`)
        continue
      }
      const pattern = value.trim()
      if (!pattern) continue
      try {
        new RegExp(pattern, 'im')
        // 只有名称/描述是“命中才通过”，排除写成负向断言；把朴素写法升级成识别否定说法的版本
        const upgraded = NEGATION_AWARE_FIELDS.has(key) ? upgradeExcludeLookaheads(pattern) : pattern
        new RegExp(upgraded, 'im')
        fields[key] = upgraded
      } catch (err) {
        errors.push(`${RULE_FIELD_LABELS[key]}不是合法正则，已重置默认值：${err?.message ?? err}`)
      }
      continue
    }

    if (key === 'expectSalaryTypeList') {
      if (!Array.isArray(value)) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是数组，已重置默认值`)
        continue
      }
      const normalized = [
        ...new Set(
          value
            .map(Number)
            .filter((it) => Number.isInteger(it) && it >= 1 && it <= 5)
        )
      ].sort((a, b) => a - b)
      if (!normalized.length) {
        errors.push(`${RULE_FIELD_LABELS[key]}至少选择一项，已重置默认值`)
        continue
      }
      fields[key] = normalized
      continue
    }

    if (ARRAY_FIELDS.has(key)) {
      if (!Array.isArray(value) || !value.every((it) => typeof it === 'string')) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是字符串数组，已重置默认值`)
        continue
      }
      const normalized =
        key === 'expectCityList'
          ? normalizeCityListValue(value)
          : normalizeWorkExpListValue(value)
      fields[key] = normalized.names
      errors.push(...normalized.errors)
      continue
    }

    if (NUMBER_FIELDS.has(key)) {
      const number = Number(value)
      if (!Number.isFinite(number) || number <= 0) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是正数，已重置默认值`)
        continue
      }
      fields[key] = number
      continue
    }

    if (key === 'expectSalaryCalculateWay') {
      const number = Number(value)
      if (number !== 1 && number !== 2) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是 1（月薪）或 2（年包），已重置默认值`)
        continue
      }
      fields[key] = number
      continue
    }

    if (key === 'jobDetailRegExpMatchLogic') {
      const number = Number(value)
      if (number !== 1 && number !== 2) {
        errors.push(`${RULE_FIELD_LABELS[key]}必须是 1（全部匹配）或 2（任一匹配），已重置默认值`)
        continue
      }
      fields[key] = number
      continue
    }

    if (key === 'markAsNotActiveSelectedTimeRange') {
      const numeric = Number(value)
      let index = null
      if (Number.isInteger(numeric) && numeric >= 0 && numeric <= 10) {
        index = numeric
      } else if (typeof value === 'string') {
        const found = ACTIVE_TIME_RANGE_LABELS.indexOf(value.trim())
        if (found >= 0) index = found
      }
      if (index === null) {
        errors.push(
          `${RULE_FIELD_LABELS[key]}必须是项目表达之一（不筛选/半年前活跃/…/3日内活跃），已重置默认值`
        )
        continue
      }
      fields[key] = index
    }
  }

  normalizeSalaryRange(fields, errors)
  fillJobTypeFromPrompt(fields, errors, options)
  return { fields, errors }
}

/**
 * 模型漏掉或写错职位类型时，用用户 Prompt 从 BOSS 枚举里兜底匹配。
 * 已有合法类型时不覆盖；匹配不上保持空串。`options.types` 可传入更新后的枚举树。
 */
function fillJobTypeFromPrompt(fields, errors, options) {
  if (fields.expectJobTypeRegExpStr) return
  const prompt = String(options.prompt ?? '').trim()
  if (!prompt) return
  const resolved = resolveJobTypeRegExpFromText(prompt, {
    hintText: fields.expectJobNameRegExpStr,
    types: options.types
  })
  if (!resolved.pattern) return
  fields.expectJobTypeRegExpStr = resolved.pattern
  // 模型给的类型名被忽略时，兜底已经补上了真实类型，不再报“已忽略”
  for (let index = errors.length - 1; index >= 0; index -= 1) {
    if (String(errors[index]).startsWith('职位类型')) errors.splice(index, 1)
  }
}

/** 模型原始文本 → 解析 + 规范化；生成入口统一走这里，保证 Prompt 兜底一致。 */
export function parseAndNormalizeRuleGeneration(content, options = {}) {
  return normalizeRuleGenerationResult(parseRuleGenerationJson(content), options)
}

/**
 * 薪资上下限的收尾，口径对齐配置页：保留两位小数（ensureSalaryRangeCorrect）；
 * 上下限颠倒时互换（运行时 normalizeExpectInterval 也是互换）。
 * 另外给“单位可能写错”报个警——月薪是 K、年包是万，模型最容易把年包按 K 写（30 万写成 300）。
 * 只报告、不改值：改了就等于替用户猜数字。
 */
const SALARY_RANGE_PAIRS = Object.freeze([
  {
    low: 'expectSalaryLow',
    high: 'expectSalaryHigh',
    unit: 'K/万',
    limit: (fields) =>
      fields.expectSalaryCalculateWay === 2
        ? SALARY_SUSPICIOUS_ABOVE.annual
        : SALARY_SUSPICIOUS_ABOVE.month
  },
  {
    low: 'expectSalaryMonthYuanLow',
    high: 'expectSalaryMonthYuanHigh',
    unit: '元/月',
    limit: () => SALARY_SUSPICIOUS_ABOVE.monthYuan
  },
  {
    low: 'expectSalaryWeekYuanLow',
    high: 'expectSalaryWeekYuanHigh',
    unit: '元/周',
    limit: () => SALARY_SUSPICIOUS_ABOVE.weekYuan
  },
  {
    low: 'expectSalaryDayYuanLow',
    high: 'expectSalaryDayYuanHigh',
    unit: '元/天',
    limit: () => SALARY_SUSPICIOUS_ABOVE.dayYuan
  },
  {
    low: 'expectSalaryHourYuanLow',
    high: 'expectSalaryHourYuanHigh',
    unit: '元/时',
    limit: () => SALARY_SUSPICIOUS_ABOVE.hourYuan
  }
])

function normalizeSalaryRange(fields, errors) {
  for (const pair of SALARY_RANGE_PAIRS) {
    for (const key of [pair.low, pair.high]) {
      if (typeof fields[key] === 'number') fields[key] = Math.round(fields[key] * 100) / 100
    }
    const low = fields[pair.low]
    const high = fields[pair.high]
    if (typeof low === 'number' && typeof high === 'number' && low > high) {
      fields[pair.low] = high
      fields[pair.high] = low
      errors.push(
        pair.unit === 'K/万'
          ? '薪资下限大于上限，已互换'
          : `${pair.unit} 薪资下限大于上限，已互换`
      )
    }
    const limit = typeof pair.limit === 'function' ? pair.limit(fields) : pair.limit
    for (const key of [pair.low, pair.high]) {
      const value = fields[key]
      if (typeof value === 'number' && value > limit) {
        errors.push(
          `${RULE_FIELD_LABELS[key]} ${value} 偏大，请确认单位：${pair.unit === 'K/万' ? (fields.expectSalaryCalculateWay === 2 ? '年包按万元(W)' : '月薪按 K') : `按 ${pair.unit}`}填写`
        )
      }
    }
  }
}

/** 现实里很少出现的量级；超过就提醒一下单位，不当成错误。与向导的输入上限同源。 */
const SALARY_SUSPICIOUS_ABOVE = SALARY_MAGNITUDE_LIMITS

const SALARY_TYPE_LABELS = {
  1: '月薪 K',
  2: '元/月',
  3: '元/周',
  4: '元/天',
  5: '元/时'
}

/** 预览：把完整字段值转成可读文本，供 UI 展示。 */
export function describeRuleFields(fields = {}) {
  const salaryUnit = Number(fields.expectSalaryCalculateWay) === 2 ? '万' : 'K'
  return Object.entries(fields).map(([key, value]) => {
    let display
    const unavailableReason = RULE_FIELD_UNAVAILABLE_REASONS[key]
    if (value === null || value === undefined || value === '') {
      display = unavailableReason ?? '未设置'
    } else if (Array.isArray(value)) {
      display = value.length
        ? key === 'expectSalaryTypeList'
          ? value.map((it) => SALARY_TYPE_LABELS[it] ?? String(it)).join('、')
          : value.join('、')
        : (unavailableReason ?? '未设置')
    } else if (key === 'expectSalaryCalculateWay') {
      display = Number(value) === 2 ? '年包' : '月薪'
    } else if (key === 'jobDetailRegExpMatchLogic') {
      display = Number(value) === 2 ? '任一匹配' : '全部匹配'
    } else if (key === 'markAsNotActiveSelectedTimeRange') {
      display = ACTIVE_TIME_RANGE_LABELS[Number(value)] ?? String(value)
    } else {
      display = String(value)
    }
    const isLegacySalaryBound = key === 'expectSalaryLow' || key === 'expectSalaryHigh'
    const label = isLegacySalaryBound
      ? `${RULE_FIELD_LABELS[key]}（${salaryUnit}）`
      : (RULE_FIELD_LABELS[key] ?? key)
    return { key, label, value: display }
  })
}

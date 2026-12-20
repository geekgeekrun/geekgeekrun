/**
 * 「描述里出现某些词就排除」的正则写法，并且**不把被否定的说法算进去**。
 *
 * 职位名称/描述正则在运行时是「命中才通过」，所以排除只能写成负向先行断言
 * `^(?!.*(外包|驻场))`。但它是纯字面匹配：描述里写「非外包」「不是外包」「不接受外包」
 * 「无需驻场」，一样含有「外包」「驻场」，职位就被误拦了——而这些恰恰是在说
 * 「这个职位不是外包 / 不驻场」。
 *
 * 做法：关键词前面（同一个分句内、至多 4 个字之内）有否定词，或后面紧跟「勿扰/不…」
 * 这类否定，这一处出现就不算命中；描述里**还有**别处没被否定的出现，职位照样被排除。
 * 它是启发式，不是语义理解——遇到的取舍见下面各常量的注释与测试里的「已知局限」。
 *
 * 用到正则的 lookbehind（`(?<!…)`），Node / Electron(V8) 支持，运行时与配置页的
 * `new RegExp(value, 'ig')` 校验都能编译。
 */

/** 否定词；`不`/`无` 带排除项，避开「不论/不管/不仅/不限/不止/不只」「无论」这类并非否定的用法。 */
const NEGATION_BEFORE =
  '(?:不(?![论管仅限止只])|无(?!论)|非|没|免|勿|拒绝|谢绝|杜绝)'

/** 关键词后紧跟这些，说明在表达「（这类）勿扰/不要」：外包勿扰、驻场不需要。 */
const NEGATION_AFTER = '(?:勿|请勿|免谈|请绕行|绕行|谢绝|拒绝|不)'

/**
 * 否定词与关键词之间允许隔的字数，且不得跨标点/空白：
 * 「不是外包」「不接受外包」「不需要频繁出差」都在 4 字内；
 * 「不要求学历，接受驻场」被逗号隔开，不算被否定。
 */
const NEGATION_GAP = '[^，。；;,.、！!？?\\s]{0,4}'

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 「描述里有这些词就排除」的负向先行断言片段（不含 `^`，可直接拼在别的条件后面）。
 *
 * @param {string[]} keywords 纯文字关键词，如 ['外包', '驻场']
 * @returns {string}
 */
export function buildExcludeKeywordsLookahead(keywords) {
  const words = [...new Set((keywords ?? []).map((it) => String(it).trim()).filter(Boolean))]
  if (!words.length) return ''
  const alternatives = words.map(escapeRegExp).join('|')
  return `(?!.*(?<!${NEGATION_BEFORE}${NEGATION_GAP})(?:${alternatives})(?!${NEGATION_AFTER}))`
}

// `(?!.*(?:A|B))` / `(?!.*(A|B))` / `(?!.*A)`，且 A、B 只由普通文字构成（没有正则元字符、转义）。
// 已经升级过的写法里有 `(?<!`，`?` 不在普通文字里，所以不会被再次匹配——升级是幂等的。
const WORD = '[^()\\\\[\\]{}^$.*+?|\\s]+'
const PLAIN_EXCLUDE_LOOKAHEAD = new RegExp(
  `\\(\\?!\\.\\*(?:\\((?:\\?:)?(${WORD}(?:\\|${WORD})*)\\)|(${WORD}))\\)`,
  'g'
)

/**
 * 把正则里**写法最朴素**的排除断言升级为识别否定说法的版本。
 *
 * 模型/用户最自然的写法是 `^(?!.*(外包|驻场))`；这里不要求它们自己去写那串
 * lookbehind，而是确定性地改写：只改「括号里全是普通文字」的排除断言，
 * 带正则语法（`\b`、`[…]`、嵌套括号等）的一律原样不动。
 *
 * @param {string} pattern
 * @returns {string}
 */
export function upgradeExcludeLookaheads(pattern) {
  if (typeof pattern !== 'string' || !pattern) return pattern
  return pattern.replace(PLAIN_EXCLUDE_LOOKAHEAD, (_, grouped, single) =>
    buildExcludeKeywordsLookahead((grouped ?? single).split('|'))
  )
}

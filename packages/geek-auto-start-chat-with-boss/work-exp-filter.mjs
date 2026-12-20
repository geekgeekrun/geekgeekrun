/**
 * 工作经验文案匹配。
 *
 * BOSS 页面有两个非字面选项：
 * - 「在校生」对应 `x天/周 x个月`（如 `4天/周 3个月`）；
 * - 「应届生」对应 `在校/应届`。
 * 其余配置项按页面文案精确匹配。
 */
export const WORK_EXP_IN_SCHOOL = '在校生'
export const WORK_EXP_FRESH_GRADUATE = '应届生'

const IN_SCHOOL_JOB_EXP_RE = /^\d+\s*天\s*\/\s*周\s*\d+\s*个月$/
const FRESH_GRADUATE_JOB_EXP = '在校/应届'

export function matchesWorkExperience(jobExperience, expectWorkExpList) {
  const expected = Array.isArray(expectWorkExpList) ? expectWorkExpList : []
  const jobText = typeof jobExperience === 'string' ? jobExperience.trim() : ''
  if (expected.length === 0) return true

  return expected.some((value) => {
    const expectedText = typeof value === 'string' ? value.trim() : ''
    if (!expectedText) return false
    if (expectedText === jobText) return true
    if (expectedText === WORK_EXP_IN_SCHOOL) return IN_SCHOOL_JOB_EXP_RE.test(jobText)
    if (expectedText === WORK_EXP_FRESH_GRADUATE) return jobText === FRESH_GRADUATE_JOB_EXP
    return false
  })
}

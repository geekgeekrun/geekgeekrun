/** 条款数量，与 TermOfUse.vue 的 clauses 列表同源。 */
export const CLAUSE_COUNT = 10

/** 协议页路由：安装器与首启 iframe 都以这个 hash 打开。 */
export const AGREEMENT_ROUTE = '/term-of-use'

/** 相对渲染页的地址，应用首启 iframe 直接用它。 */
export const AGREEMENT_PAGE_RELATIVE_PATH = 'landing-page/page.html#/term-of-use'

export const MESSAGE_CHECK_AGREEMENT = 'geekgeekrun:check-agreement'
export const MESSAGE_AGREEMENT_RESULT = 'geekgeekrun:agreement-result'
export const MESSAGE_OPEN_EXTERNAL = 'geekgeekrun:open-external'
/** 宿主 -> iframe：主题切换（{ type, scheme: 'light' | 'dark' }）。 */
export const MESSAGE_THEME = 'geekgeekrun:theme'

/** index -> true：需要高亮的未勾选条款。 */
export type UnreadMap = Record<number, true>

export type AgreementCheckResult = {
  ok: boolean
  unreadIndexes: number[]
}

/** 返回所有未勾选条款的下标；空数组表示全部勾选。 */
export function getUnreadIndexes(checked: readonly boolean[]): number[] {
  const unread: number[] = []
  for (let i = 0; i < checked.length; i++) {
    if (!checked[i]) unread.push(i)
  }
  return unread
}

/** 纯函数版校验：宿主调用时据此决定是否放行。 */
export function evaluateAgreement(checked: readonly boolean[]): AgreementCheckResult {
  const unreadIndexes = getUnreadIndexes(checked)
  return { ok: unreadIndexes.length === 0, unreadIndexes }
}

export function markUnread(unreadIndexes: readonly number[]): UnreadMap {
  const unread: UnreadMap = {}
  for (let i = 0; i < unreadIndexes.length; i++) unread[unreadIndexes[i]] = true
  return unread
}

export function clearUnread(unread: UnreadMap, index: number): UnreadMap {
  if (!unread[index]) return unread
  const next: UnreadMap = {}
  for (const key in unread) {
    if (Object.prototype.hasOwnProperty.call(unread, key) && Number(key) !== index) {
      next[key as unknown as number] = true
    }
  }
  return next
}

export function agreementToastText(unreadCount: number): string {
  return `您还有${unreadCount}条没有读完，读完就打勾标记一下吧`
}

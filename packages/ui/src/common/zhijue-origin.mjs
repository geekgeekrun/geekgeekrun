export const ZHIJUE_AI_URL = 'https://www.deephire.cn/'

// Only the official origin may run in the isolated window or its child windows.
export function isZhijueNavigation(value) {
  try {
    const url = new URL(value)
    return url.origin === 'https://www.deephire.cn' && !url.username && !url.password
  } catch {
    return false
  }
}

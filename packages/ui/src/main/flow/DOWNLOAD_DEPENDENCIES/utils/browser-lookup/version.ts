export function parseVersion(value: string | null | undefined): number[] | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d+(?:\.\d+)*)/)
  if (!match) return null
  return match[1].split('.').map((segment) => Number(segment))
}

export function compareVersions(actual: string, minimum: string): -1 | 0 | 1 | null {
  const actualParts = parseVersion(actual)
  const minimumParts = parseVersion(minimum)
  if (!actualParts || !minimumParts) return null

  const length = Math.max(actualParts.length, minimumParts.length)
  for (let index = 0; index < length; index += 1) {
    const left = actualParts[index] ?? 0
    const right = minimumParts[index] ?? 0
    if (left !== right) return left > right ? 1 : -1
  }
  return 0
}

export function isVersionAtLeast(actual: string | null | undefined, minimum: string): boolean {
  if (!actual) return false
  const comparison = compareVersions(actual, minimum)
  return comparison !== null && comparison >= 0
}

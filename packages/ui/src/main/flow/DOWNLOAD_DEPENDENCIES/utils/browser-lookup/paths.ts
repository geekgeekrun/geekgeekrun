import * as fs from 'node:fs'
import { BROWSER_CANDIDATES } from './registry'
import { readWindowsAppPaths, readWindowsProductVersions } from './probe'
import type { BrowserCandidate, CandidatePath, EnvLike, ProbeExec, UsableBrowser } from './types'
import { isVersionAtLeast } from './version'

const normalizePathKey = (value: string): string => value.replace(/\//g, '\\').toLowerCase()

export function enumerateStaticCandidatePaths(
  candidates: BrowserCandidate[],
  options: { env?: EnvLike } = {}
): CandidatePath[] {
  const env = options.env ?? process.env
  const seen = new Set<string>()
  const result: CandidatePath[] = []

  const push = (candidate: BrowserCandidate, path: string, level: CandidatePath['level']) => {
    const key = normalizePathKey(path)
    if (seen.has(key)) return
    seen.add(key)
    result.push({ candidate, path, level })
  }

  for (const candidate of candidates) {
    for (const path of candidate.userPaths(env)) push(candidate, path, 'user')
    for (const path of candidate.systemPaths(env)) push(candidate, path, 'system')
  }
  return result
}

export function appendRegistryCandidatePaths(
  base: CandidatePath[],
  candidates: BrowserCandidate[],
  appPathsByKey: Map<string, string[]>
): CandidatePath[] {
  const seen = new Set(base.map((entry) => normalizePathKey(entry.path)))
  const result = [...base]

  for (const candidate of candidates) {
    for (const key of candidate.registryKeys) {
      for (const path of appPathsByKey.get(key) ?? []) {
        const normalized = normalizePathKey(path)
        if (seen.has(normalized)) continue
        seen.add(normalized)
        result.push({ candidate, path, level: 'registry' })
      }
    }
  }
  return result
}

export function filterUsableCandidatePaths(
  candidatePaths: CandidatePath[],
  versions: Map<string, string | null>
): UsableBrowser[] {
  const result: UsableBrowser[] = []
  const usedCandidates = new Set<string>()

  for (const entry of candidatePaths) {
    if (usedCandidates.has(entry.candidate.id)) continue
    const version = versions.get(entry.path) ?? null
    if (!isVersionAtLeast(version, entry.candidate.minVersion)) continue

    usedCandidates.add(entry.candidate.id)
    result.push({
      candidate: entry.candidate,
      executablePath: entry.path,
      version: version as string
    })
  }
  return result
}

export interface FindUsableWindowsBrowsersOptions {
  candidates?: BrowserCandidate[]
  env?: EnvLike
  platform?: NodeJS.Platform
  exists?: (path: string) => boolean
  exec?: ProbeExec
  timeoutMs?: number
}

export async function findUsableWindowsBrowsers(
  options: FindUsableWindowsBrowsersOptions = {}
): Promise<UsableBrowser[]> {
  const candidates = options.candidates ?? BROWSER_CANDIDATES
  const staticPaths = enumerateStaticCandidatePaths(candidates, { env: options.env })
  const exists = options.exists ?? fs.existsSync
  const existingPaths = staticPaths.filter((entry) => exists(entry.path))

  const registryKeys = [...new Set(candidates.flatMap((candidate) => candidate.registryKeys))]
  const appPaths = await readWindowsAppPaths(registryKeys, options)
  const candidatePaths = appendRegistryCandidatePaths(existingPaths, candidates, appPaths)

  const versions = await readWindowsProductVersions(
    candidatePaths.map((entry) => entry.path),
    options
  )
  return filterUsableCandidatePaths(candidatePaths, versions)
}

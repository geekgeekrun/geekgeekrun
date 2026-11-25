export type BrowserEngine = 'chromium' | 'firefox' | 'webkit'
export type BrowserTier = 'verified' | 'degraded'
export type CandidatePathLevel = 'user' | 'system' | 'registry'
export type BrowserCompatibility = 'verified' | 'degraded' | 'managed' | 'user-specified'

export interface EnvLike {
  [key: string]: string | undefined
}

export interface BrowserCandidate {
  id: string
  displayName: string
  engine: 'chromium'
  tier: BrowserTier
  minVersion: string
  exeName: string
  registryKeys: string[]
  userPaths: (env: EnvLike) => string[]
  systemPaths: (env: EnvLike) => string[]
}

export interface CandidatePath {
  candidate: BrowserCandidate
  path: string
  level: CandidatePathLevel
}

export interface UsableBrowser {
  candidate: BrowserCandidate
  executablePath: string
  version: string
}

export interface ResolvedBrowser {
  engine: BrowserEngine
  executablePath: string
  displayName: string
  version?: string
  tier: BrowserCompatibility
}

export interface ProbeExecResult {
  stdout: string
}

export interface ProbeExecOptions {
  env: NodeJS.ProcessEnv
  timeout: number
}

export type ProbeExec = (
  file: string,
  args: string[],
  options: ProbeExecOptions
) => Promise<ProbeExecResult>

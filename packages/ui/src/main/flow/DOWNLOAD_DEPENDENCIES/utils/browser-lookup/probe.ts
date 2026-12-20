import { execFile } from 'node:child_process'
import type { EnvLike, ProbeExec } from './types'

const DEFAULT_TIMEOUT_MS = 5000
const MAX_BUFFER = 4 * 1024 * 1024

const defaultExec: ProbeExec = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { ...options, windowsHide: true, maxBuffer: MAX_BUFFER },
      (error, stdout) => {
        if (error) {
          reject(error)
          return
        }
        resolve({ stdout: stdout.toString() })
      }
    )
  })

interface ProbeOptions {
  exec?: ProbeExec
  env?: EnvLike
  timeoutMs?: number
  platform?: NodeJS.Platform
}

const runPowerShell = async (
  script: string,
  envKey: string,
  payload: string,
  options: ProbeOptions
): Promise<unknown> => {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') return null

  const env = options.env ?? process.env
  const exec = options.exec ?? defaultExec

  try {
    const { stdout } = await exec(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        env: { ...env, [envKey]: payload } as NodeJS.ProcessEnv,
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS
      }
    )
    const withoutBom = stdout.charCodeAt(0) === 0xfeff ? stdout.slice(1) : stdout
    return JSON.parse(withoutBom.trim())
  } catch {
    // A probe failure must not abort the lookup: callers fall through to the next stage.
    return null
  }
}

// PowerShell 5.1 的 ConvertFrom-Json 会把单元素数组返回成集合对象；不强制
// [string[]] 时，foreach 变量会变成 {value, Count} 而不是字符串。
const VERSION_PROBE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$paths = [string[]]($env:GGR_BROWSER_PROBE_PATHS | ConvertFrom-Json)
$result = foreach ($path in $paths) {
  $version = $null
  try { $version = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($path).ProductVersion } catch { }
  [pscustomobject]@{ path = $path; version = $version }
}
ConvertTo-Json -InputObject @($result) -Compress
`.trim()

const APP_PATH_PROBE_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$keys = [string[]]($env:GGR_APP_PATH_KEYS | ConvertFrom-Json)
$roots = @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths'
)
$result = foreach ($key in $keys) {
  foreach ($root in $roots) {
    $entry = Join-Path $root $key
    if (Test-Path -LiteralPath $entry) {
      $path = (Get-ItemProperty -LiteralPath $entry).'(default)'
      if ($path) { [pscustomobject]@{ key = $key; path = $path } }
    }
  }
}
ConvertTo-Json -InputObject @($result) -Compress
`.trim()

const normalizeRegistryPath = (value: string): string =>
  value
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .trim()

export async function readWindowsProductVersions(
  paths: string[],
  options: ProbeOptions = {}
): Promise<Map<string, string | null>> {
  const versions = new Map<string, string | null>(paths.map((path) => [path, null]))
  if (paths.length === 0) return versions

  const parsed = await runPowerShell(
    VERSION_PROBE_SCRIPT,
    'GGR_BROWSER_PROBE_PATHS',
    JSON.stringify(paths),
    options
  )
  if (!parsed) return versions

  const rows = Array.isArray(parsed) ? parsed : [parsed]
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const { path, version } = row as { path?: unknown; version?: unknown }
    if (typeof path !== 'string') continue
    versions.set(path, typeof version === 'string' && version.trim() ? version.trim() : null)
  }
  return versions
}

export async function readWindowsAppPaths(
  keys: string[],
  options: ProbeOptions = {}
): Promise<Map<string, string[]>> {
  const paths = new Map<string, string[]>()
  if (keys.length === 0) return paths

  const parsed = await runPowerShell(
    APP_PATH_PROBE_SCRIPT,
    'GGR_APP_PATH_KEYS',
    JSON.stringify(keys),
    options
  )
  if (!parsed) return paths

  const rows = Array.isArray(parsed) ? parsed : [parsed]
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const { key, path } = row as { key?: unknown; path?: unknown }
    if (typeof key !== 'string' || typeof path !== 'string') continue

    const normalized = normalizeRegistryPath(path)
    if (!normalized) continue

    const list = paths.get(key) ?? []
    if (!list.includes(normalized)) list.push(normalized)
    paths.set(key, list)
  }
  return paths
}

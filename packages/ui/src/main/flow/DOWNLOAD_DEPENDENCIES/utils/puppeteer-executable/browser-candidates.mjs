import fs from 'node:fs'
import path from 'node:path'

// Cross-platform fallback probe for Chrome, Chromium, and Microsoft Edge when find-chrome-bin
// misses an installed browser (for example Chromium.app on macOS or Edge-only environments).
export function browserExecutableCandidates({ platform = process.platform, env = process.env } = {}) {
  if (platform === 'darwin') {
    return [
      { browser: 'Google Chrome', executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
      { browser: 'Chromium', executablePath: '/Applications/Chromium.app/Contents/MacOS/Chromium' },
      { browser: 'Microsoft Edge', executablePath: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' }
    ]
  }
  if (platform === 'win32') {
    const roots = [env.LOCALAPPDATA, env.PROGRAMFILES, env['PROGRAMFILES(X86)']].filter(Boolean)
    const joinWin = (...parts) => path.win32.join(...parts)
    const result = []
    for (const root of roots) {
      result.push({ browser: 'Google Chrome', executablePath: joinWin(root, 'Google', 'Chrome', 'Application', 'chrome.exe') })
    }
    for (const root of roots) {
      result.push({ browser: 'Microsoft Edge', executablePath: joinWin(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe') })
    }
    return result
  }
  return [
    { browser: 'Google Chrome', executablePath: '/usr/bin/google-chrome' },
    { browser: 'Google Chrome', executablePath: '/usr/bin/google-chrome-stable' },
    { browser: 'Chromium', executablePath: '/usr/bin/chromium-browser' },
    { browser: 'Chromium', executablePath: '/usr/bin/chromium' },
    { browser: 'Chromium', executablePath: '/snap/bin/chromium' },
    { browser: 'Microsoft Edge', executablePath: '/usr/bin/microsoft-edge' },
    { browser: 'Microsoft Edge', executablePath: '/usr/bin/microsoft-edge-stable' }
  ]
}

export function findFallbackChromiumExecutable({
  platform = process.platform,
  env = process.env,
  existsSync = fs.existsSync
} = {}) {
  for (const candidate of browserExecutableCandidates({ platform, env })) {
    try {
      if (existsSync(candidate.executablePath)) return candidate
    } catch {
      // Keep scanning remaining candidates on permission errors.
    }
  }
  return null
}

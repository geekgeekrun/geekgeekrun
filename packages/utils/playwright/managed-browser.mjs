import fs from 'node:fs'
import { firefox, webkit } from 'playwright'

export function getManagedBrowserExecutablePath(engine) {
  if (engine !== 'firefox' && engine !== 'webkit') return null
  try {
    const executablePath = engine === 'firefox' ? firefox.executablePath() : webkit.executablePath()
    return fs.existsSync(executablePath) ? executablePath : null
  } catch {
    return null
  }
}

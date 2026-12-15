import test from 'node:test'
import assert from 'node:assert/strict'
import {
  browserExecutableCandidates,
  findFallbackChromiumExecutable
} from '../src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/browser-candidates.mjs'

test('fallback browser discovery supports Chrome, Chromium and Microsoft Edge across platforms', () => {
  const macEdge = findFallbackChromiumExecutable({
    platform: 'darwin',
    existsSync: p => p.includes('Microsoft Edge.app')
  })
  assert.equal(macEdge?.browser, 'Microsoft Edge')

  const macChromium = findFallbackChromiumExecutable({
    platform: 'darwin',
    existsSync: p => p.includes('Chromium.app')
  })
  assert.equal(macChromium?.browser, 'Chromium')

  const winEdge = findFallbackChromiumExecutable({
    platform: 'win32',
    env: { LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local', PROGRAMFILES: 'C:\\Program Files' },
    existsSync: p => p.endsWith('msedge.exe') && p.startsWith('C:\\Program Files')
  })
  assert.equal(winEdge?.browser, 'Microsoft Edge')
  assert.equal(winEdge?.executablePath, 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe')

  const linuxCandidates = browserExecutableCandidates({ platform: 'linux' })
  assert.ok(linuxCandidates.some(c => c.browser === 'Chromium' && c.executablePath === '/snap/bin/chromium'))
  assert.ok(linuxCandidates.some(c => c.browser === 'Microsoft Edge' && c.executablePath === '/usr/bin/microsoft-edge'))
  assert.equal(findFallbackChromiumExecutable({ platform: 'linux', existsSync: () => false }), null)
})

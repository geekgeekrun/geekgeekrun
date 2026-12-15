import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const exec = promisify(execFile)
const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))

test('Zhijue AI window enforces sandboxed persist session, permission denials, and origin guard', async () => {
  const compiled = await require('esbuild').build({
    entryPoints: [path.join(here, '../src/main/window/zhijueAiWindow.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    write: false,
    logLevel: 'silent'
  })

  const created = []
  class FakeBrowserWindow {
    constructor(options) {
      this.options = options
      this.destroyed = false
      this.shown = false
      this.focused = false
      this.loadedUrl = null
      this.closedHandlers = []
      const listeners = new Map()
      let windowOpenHandler = null
      let permReqHandler = null
      let permCheckHandler = null
      this.webContents = {
        listeners,
        on: (event, fn) => {
          if (!listeners.has(event)) listeners.set(event, [])
          listeners.get(event).push(fn)
        },
        setWindowOpenHandler: fn => { windowOpenHandler = fn },
        getWindowOpenHandler: () => windowOpenHandler,
        session: {
          setPermissionRequestHandler: fn => { permReqHandler = fn },
          setPermissionCheckHandler: fn => { permCheckHandler = fn },
          getPermReqHandler: () => permReqHandler,
          getPermCheckHandler: () => permCheckHandler
        }
      }
      created.push(this)
    }
    isDestroyed() { return this.destroyed }
    isMinimized() { return false }
    restore() {}
    show() { this.shown = true }
    focus() { this.focused = true }
    close() { this.destroyed = true }
    once(event, fn) { if (event === 'closed') this.closedHandlers.push(fn) }
    async loadURL(url) { this.loadedUrl = url }
  }

  const mod = { exports: {} }
  const fn = new Function('exports', 'require', 'module', compiled.outputFiles[0].text)
  fn(mod.exports, id => (id === 'electron' ? { BrowserWindow: FakeBrowserWindow } : require(id)), mod)

  await mod.exports.openZhijueAiWindow()
  assert.equal(created.length, 1)
  const win = created[0]
  assert.equal(win.loadedUrl, 'https://www.deephire.cn/')
  assert.equal(win.shown, true)
  assert.deepEqual(win.options.webPreferences, {
    partition: 'persist:zhijue-ai',
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
    webviewTag: false
  })

  let allowed = true
  win.webContents.session.getPermReqHandler()(null, 'media', value => { allowed = value })
  assert.equal(allowed, false)
  assert.equal(win.webContents.session.getPermCheckHandler()(), false)

  for (const eventName of ['will-navigate', 'will-redirect']) {
    let blocked = false
    for (const listener of win.webContents.listeners.get(eventName)) {
      listener({ preventDefault: () => { blocked = true } }, 'https://attacker.invalid/')
    }
    assert.equal(blocked, true, eventName)
  }

  const openHandler = win.webContents.getWindowOpenHandler()
  assert.deepEqual(openHandler({ url: 'https://attacker.invalid/' }), { action: 'deny' })
  const okOpen = openHandler({ url: 'https://www.deephire.cn/agreement' })
  assert.equal(okOpen.action, 'allow')
  assert.equal(okOpen.overrideBrowserWindowOptions.webPreferences.sandbox, true)
  assert.equal(okOpen.overrideBrowserWindowOptions.webPreferences.partition, 'persist:zhijue-ai')

  // Re-opening focuses the existing window instead of spawning a second one.
  await mod.exports.openZhijueAiWindow()
  assert.equal(created.length, 1)
  assert.equal(win.focused, true)
})

if (process.env.GEEKGEEKRUN_ELECTRON_TESTS === '1') {
  test('isolated Electron window protects navigation and keeps its session across restarts', async () => {
    const temp = await mkdtemp(path.join(os.tmpdir(), 'ggr-zhijue-test-'))
    const bundle = path.join(temp, 'window.cjs')
    try {
      await require('esbuild').build({
        entryPoints: [path.join(here, '../src/main/window/zhijueAiWindow.ts')],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        external: ['electron'],
        outfile: bundle,
        logLevel: 'silent'
      })
      const env = { ...process.env, GGR_ZHIJUE_TEST_DIR: temp, GGR_ZHIJUE_TEST_BUNDLE: bundle }
      delete env.ELECTRON_RUN_AS_NODE
      for (const phase of ['write', 'read']) {
        const { stdout } = await exec(require('electron'), [path.join(here, 'zhijue-window-electron.cjs')], {
          env: { ...env, GGR_ZHIJUE_TEST_PHASE: phase }, timeout: 30000
        })
        assert.match(stdout, /ZHIJUE_WINDOW_OK/)
      }
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  })
}

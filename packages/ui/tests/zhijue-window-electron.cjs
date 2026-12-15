// Offline integration fixture. All HTTPS requests are intercepted by this session.
const assert = require('node:assert/strict')
const { app, BrowserWindow, session } = require('electron')

app.setPath('userData', process.env.GGR_ZHIJUE_TEST_DIR)
let report = null
const unexpected = []

app.whenReady().then(async () => {
  const ses = session.fromPartition('persist:zhijue-ai')
  ses.protocol.handle('https', async request => {
    const url = new URL(request.url)
    if (url.origin !== 'https://www.deephire.cn') {
      unexpected.push(url.origin)
      return new Response('', { status: 403 })
    }
    if (url.pathname === '/__report') {
      report = JSON.parse(await request.text())
      return new Response('', { status: 200 })
    }
    if (url.pathname === '/agreement') {
      return new Response('<!doctype html><title>Agreement</title>', { headers: { 'content-type': 'text/html' } })
    }
    return new Response(`<!doctype html><title>Test</title><script>
      const bad = window.open('https://attacker.invalid/');
      const good = window.open('https://www.deephire.cn/agreement');
      fetch('/__report', {method:'POST', body:JSON.stringify({
        require:typeof require, process:typeof process, electron:typeof window.electron,
        bad:bad !== null, good:good !== null
      })});
      setTimeout(() => { location.href = 'https://attacker.invalid/'; }, 150);
    </script>`, { headers: { 'content-type': 'text/html' } })
  })

  // Exercise the real BrowserWindow without taking focus from the user.
  BrowserWindow.prototype.show = function () {}
  try {
    const { openZhijueAiWindow } = require(process.env.GGR_ZHIJUE_TEST_BUNDLE)
    await openZhijueAiWindow()
    const main = BrowserWindow.getAllWindows().find(win => win.webContents.getURL() === 'https://www.deephire.cn/')
    assert.ok(main)
    const prefs = main.webContents.getLastWebPreferences()
    assert.equal(prefs.sandbox, true)
    assert.equal(prefs.contextIsolation, true)
    assert.equal(prefs.nodeIntegration, false)
    assert.equal(prefs.webviewTag, false)
    assert.equal(Boolean(prefs.preload), false)
    await openZhijueAiWindow()
    await new Promise(resolve => setTimeout(resolve, 1200))
    assert.deepEqual(report, { require: 'undefined', process: 'undefined', electron: 'undefined', bad: false, good: true })
    assert.equal(main.webContents.getURL(), 'https://www.deephire.cn/')
    assert.equal(BrowserWindow.getAllWindows().length, 2)
    assert.deepEqual(unexpected, [])
    if (process.env.GGR_ZHIJUE_TEST_PHASE === 'write') {
      await ses.cookies.set({
        url: 'https://www.deephire.cn/', name: 'fixture', value: 'session-test',
        secure: true, httpOnly: true, expirationDate: Date.now() / 1000 + 3600
      })
      await ses.cookies.flushStore()
    } else if (process.env.GGR_ZHIJUE_TEST_PHASE === 'read') {
      const cookies = await ses.cookies.get({ url: 'https://www.deephire.cn/', name: 'fixture' })
      assert.equal(cookies[0]?.value, 'session-test')
    } else {
      throw new Error('missing test phase')
    }
    console.log('ZHIJUE_WINDOW_OK')
    app.quit()
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})

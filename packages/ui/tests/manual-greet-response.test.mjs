import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { transform } from 'esbuild'
import { classifyManualGreet, createGreetRecordOnce, friendAddJobId, readManualGreetResponse, verifiedPageAccountId } from '../src/common/manual-greet-result.mjs'

const url = 'https://www.zhipin.com/wapi/zpgeek/friend/add.json?jobId=job-a'
const response = (body, status = 200) => ({ url: () => url, status: () => status, json: async () => body })

test('manual greeting requires a confirmed response and keeps confirmation dialogs separate', async () => {
  assert.equal(classifyManualGreet(200, { code: 0 }).status, 'sent')
  assert.equal(classifyManualGreet(200, { code: 0, zpData: { bizCode: 0 } }).status, 'sent')
  for (const code of [0, 1]) {
    assert.equal(classifyManualGreet(200, { code, zpData: { bizCode: 1, bizData: { chatRemindDialog: { content: '请确认' } } } }).status, 'confirm-in-browser')
  }
  assert.equal(classifyManualGreet(200, { code: 0, zpData: { bizCode: 1 } }).status, 'unconfirmed')
  assert.equal(classifyManualGreet(200, { code: 1, message: '未通过' }).status, 'failed')
  assert.equal(classifyManualGreet(503, { code: 0 }).status, 'unconfirmed')
  assert.equal(classifyManualGreet(200, { code: '0' }).status, 'unconfirmed')
  assert.equal((await readManualGreetResponse({ status: () => 200, json: async () => { throw Error('unreadable') } })).status, 'unconfirmed')
})

test('only the exact BOSS endpoint and selected job can match a response', () => {
  assert.equal(friendAddJobId(url), 'job-a')
  for (const candidate of [
    'https://www.zhipin.com.evil.example/wapi/zpgeek/friend/add.json?jobId=job-a',
    'https://www.zhipin.com/wapi/zpgeek/friend/add.json-other?jobId=job-a',
    'https://www.zhipin.com/wapi/zpgeek/friend/add.json?jobId=job-a&jobId=job-b',
    'https://www.zhipin.com/wapi/zpgeek/friend/add.json', 'not a URL'
  ]) assert.equal(friendAddJobId(candidate), null)
})

test('one confirmed response creates at most one record, even when action and observer race', async () => {
  const record = createGreetRecordOnce(), accepted = response({ code: 0 })
  let writes = 0, release
  const gate = new Promise(resolve => { release = resolve })
  const first = record(accepted, async () => { writes++; await gate; return true })
  const second = record(accepted, async () => { writes++; return true })
  release()
  assert.deepEqual(await Promise.all([first, second]), [true, true])
  assert.equal(writes, 1)
  assert.equal(await record(response({ code: 0, zpData: { bizData: { chatRemindDialog: {} } } }), async () => { writes++; return true }), false)
  assert.equal(await record(response({ code: 0 }), async () => { writes++; throw Error('disk error') }), false)
  assert.equal(writes, 2)
})

test('account identity comes from the active BOSS browser and is never guessed from old records', async () => {
  for (const [origin, body, expected, expectedRequests] of [
    ['https://www.zhipin.com', { code: 0, zpData: { encryptUserId: ' fixture-user ' } }, 'fixture-user', 1],
    ['https://www.zhipin.com', { code: 0, zpData: {} }, null, 1],
    ['https://www.zhipin.com', { code: 1, zpData: { encryptUserId: 'other' } }, null, 1],
    ['https://unrelated.example', { code: 0, zpData: { encryptUserId: 'other' } }, null, 0]
  ]) {
    let calls = 0
    const browser = vm.createContext({
      location: { origin }, AbortController, setTimeout, clearTimeout,
      fetch: async (path, options) => {
        calls++
        assert.equal(path, '/wapi/zpuser/wap/getUserInfo.json')
        assert.equal(options.credentials, 'same-origin')
        return { ok: true, json: async () => body }
      }
    })
    const id = await verifiedPageAccountId({ evaluate: fn => vm.runInContext(`(${fn.toString()})()`, browser) })
    assert.equal(id, expected)
    assert.equal(calls, expectedRequests)
  }
  assert.equal(await verifiedPageAccountId({ evaluate: async () => { throw Error('page closed') } }), null)
})

const source = fs.readFileSync(new URL('../src/main/flow/LAUNCH_BOSS_SITE/index.ts', import.meta.url), 'utf8')
const start = source.indexOf('async function greetJob('), end = source.indexOf('export async function launchBossSite()', start)
assert.ok(start >= 0 && end > start)
const { code } = await transform(source.slice(start, end), { loader: 'ts' })
const context = vm.createContext({
  isAddFriendResponse: (candidate, id) => friendAddJobId(candidate) === id,
  readManualGreetResponse, recordConfirmedDetailGreeting: async () => true
})
vm.runInContext(code, context)

function fakeBrowser({ outcome = response({ code: 0 }), button = true, clickError = false, timeout = false } = {}) {
  let waitCalls = 0, clicks = 0
  const page = {
    goto: async () => {},
    waitForFunction: async () => ({ jsonValue: async () => 'start' }),
    evaluateHandle: async () => ({ asElement: () => button ? { click: async () => { clicks++; if (clickError) throw Error('disconnected') } } : null }),
    waitForResponse: async () => { waitCalls++; if (timeout) throw Error('timeout'); return outcome }
  }
  return { browser: { newPage: async () => page }, counts: () => ({ waitCalls, clicks }) }
}

test('the actual manual action reports success, confirmation and uncertain outcomes accurately', async () => {
  for (const [fixture, expected] of [
    [{ outcome: response({ code: 0 }) }, 'sent'],
    [{ outcome: response({ code: 0, zpData: { bizData: { chatRemindDialog: { content: '请确认' } } } }) }, 'confirm-in-browser'],
    [{ outcome: { status: () => 200, json: async () => { throw Error('navigation') } } }, 'unconfirmed'],
    [{ timeout: true }, 'unconfirmed'],
    [{ clickError: true }, 'unconfirmed']
  ]) {
    const f = fakeBrowser(fixture)
    assert.equal((await context.greetJob(f.browser, 'job-a')).status, expected)
    assert.deepEqual(f.counts(), { waitCalls: 1, clicks: 1 })
  }
  const missing = fakeBrowser({ button: false })
  assert.equal((await context.greetJob(missing.browser, 'job-a')).status, 'failed')
  assert.deepEqual(missing.counts(), { waitCalls: 0, clicks: 0 })
  context.recordConfirmedDetailGreeting = async () => false
  const withoutRecord = await context.greetJob(fakeBrowser().browser, 'job-a')
  assert.equal(withoutRecord.status, 'sent')
  assert.equal(withoutRecord.recorded, false, 'a confirmed chat does not imply that its local record was saved')
})

const listenerStart = source.indexOf('const attachRequestsListener ='), listenerEnd = source.indexOf('export type GreetJobStatus', listenerStart)
assert.ok(listenerStart >= 0 && listenerEnd > listenerStart)
const helperStart = source.indexOf('const greetRecordOnce =')
assert.ok(helperStart >= 0 && listenerStart > helperStart)
const helperCode = await transform(source.slice(helperStart, listenerStart), { loader: 'ts' })
const listenerSource = source.slice(listenerStart, listenerEnd).replace('const attachRequestsListener =', 'globalThis.attachRequestsListener =')
const listenerCode = await transform(listenerSource, { loader: 'ts' })

test('the actual desktop browser listener records only a confirmed response on both page types', async () => {
  for (const pageType of ['detail', 'list']) {
    for (const [body, expected] of [
      [{ code: 0 }, 1],
      [{ code: 0, zpData: { bizData: { chatRemindDialog: { content: '请确认' } } } }, 0],
      [{ code: 1, message: '未通过' }, 0],
      [null, 0]
    ]) {
      let handler, pageUrl = 'about:blank', saves = 0
      const page = {
        url: () => pageUrl,
        on: (name, fn) => { if (name === 'response') handler = fn },
        waitForResponse: async () => null,
        evaluate: async (script) => typeof script === 'string'
          ? script.endsWith('.data') ? { jobInfo: { encryptId: 'job-a' } } : { encryptUserId: 'fixture-user' }
          : false,
        $: async () => null
      }
      const listenerContext = vm.createContext({
        JOB_DETAIL_URL_RE: /^https:\/\/www\.zhipin\.com\/job_detail\/([^/?#]+)\.html/,
        isAddFriendResponse: (candidate, id) => friendAddJobId(candidate) === id,
        createGreetRecordOnce, friendAddJobId, readManualGreetResponse,
        verifiedPageAccountId: async () => 'fixture-user', dbInitPromise: Promise.resolve({}),
        saveChatStartupRecord: async () => { saves++ },
        ChatStartupFrom: { ManuallyFromRecommendList: 1 }, JobSource: {},
        RECOMMEND_JOB_ENTRY_SELECTOR: 'fixture', USER_SET_EXPECT_JOB_ENTRIES_SELECTOR: 'fixture',
        console
      })
      vm.runInContext(helperCode.code, listenerContext)
      vm.runInContext(listenerCode.code, listenerContext)
      await listenerContext.attachRequestsListener({ page: async () => page })
      pageUrl = pageType === 'detail' ? 'https://www.zhipin.com/job_detail/job-a.html' : 'https://www.zhipin.com/web/geek/jobs'
      const candidate = body === null ? { url: () => url, status: () => 200, json: async () => { throw Error('unreadable') } } : response(body)
      if (pageType === 'detail' && expected === 1) {
        const [, recorded] = await Promise.all([handler(candidate), listenerContext.recordConfirmedDetailGreeting(candidate, page, 'job-a')])
        assert.equal(recorded, true)
      } else await handler(candidate)
      assert.equal(saves, expected, `${pageType}: ${JSON.stringify(body)}`)
    }
  }
})

test('a successful response without a verified current account does not create a record', async () => {
  let handler, pageUrl = 'about:blank', saves = 0
  const page = { url: () => pageUrl, on: (name, fn) => { if (name === 'response') handler = fn }, waitForResponse: async () => null }
  const listenerContext = vm.createContext({
    JOB_DETAIL_URL_RE: /^https:\/\/www\.zhipin\.com\/job_detail\/([^/?#]+)\.html/,
    isAddFriendResponse: (candidate, id) => friendAddJobId(candidate) === id,
    createGreetRecordOnce, friendAddJobId, readManualGreetResponse, verifiedPageAccountId: async () => null,
    dbInitPromise: Promise.resolve({}), saveChatStartupRecord: async () => { saves++ },
    ChatStartupFrom: { ManuallyFromRecommendList: 1 }, console: { warn() {} }
  })
  vm.runInContext(helperCode.code, listenerContext)
  vm.runInContext(listenerCode.code, listenerContext)
  await listenerContext.attachRequestsListener({ page: async () => page })
  pageUrl = 'https://www.zhipin.com/job_detail/job-a.html'
  await handler(response({ code: 0 }))
  assert.equal(saves, 0)
})

test('desktop feedback distinguishes confirmed chat, saved record and an unknown outcome', async () => {
  const file = fs.readFileSync(new URL('../src/renderer/src/features/greet-job.ts', import.meta.url), 'utf8')
  const body = file.slice(file.indexOf('export async function greetJobManually(')).replace('export async function', 'async function')
  const transformed = await transform(body, { loader: 'ts' })
  for (const [result, kind, message] of [
    [{ status: 'sent', recorded: true }, 'success', /记录已保存/],
    [{ status: 'sent', recorded: false }, 'warning', /本地记录未能保存/],
    [{ status: 'unconfirmed' }, 'warning', /避免重复发送/],
    [{ status: 'confirm-in-browser' }, 'warning', /浏览器中确认/]
  ]) {
    const notices = []
    const toast = {
      info: () => ({ close() {} }),
      success: (value) => notices.push({ kind: 'success', ...value }),
      warning: (value) => notices.push({ kind: 'warning', ...value }),
      error: (value) => notices.push({ kind: 'error', ...value })
    }
    const render = vm.createContext({
      h: () => ({}), jobLabel: () => '示例岗位', toast, formatDbDate: () => '',
      ElMessageBox: { confirm: async () => {} },
      electron: { ipcRenderer: { invoke: async () => result } }
    })
    vm.runInContext(transformed.code, render)
    assert.equal(await render.greetJobManually({ encryptJobId: 'fixture' }), result.status === 'sent')
    assert.equal(notices.length, 1)
    assert.equal(notices[0].kind, kind)
    assert.match(`${notices[0].title} ${notices[0].message}`, message)
  }
})

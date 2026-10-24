import { describe, it, expect, vi, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BROWSER_INIT_TEST_FLAG,
  BROWSER_INIT_TEST_HTML,
  BROWSER_INIT_TEST_SELECTOR,
  BROWSER_INIT_TIMEOUT_MS,
  BrowserInitTimeoutError,
  launchBrowserWithInitTest,
  removeBrowserInitTestPage,
  runBrowserInitTest,
  runInitStageWithTimeout,
  writeBrowserInitTestPage
} from './browser-init-test.mjs'

/**
 * 浏览器初始化测试页。
 *
 * 三条约束：
 * 1. 页面内容只是这一段固定 HTML——**每次启动写一份到临时目录**，用完即删；
 * 2. 标记必须严格等值才算通过；
 * 3. 「启动 → 打开页面 → 读到标记」是一个整体，受 15 秒总时限约束；超时要关掉浏览器。
 */

function fakePage(text) {
  return {
    goto: vi.fn().mockResolvedValue(undefined),
    $eval: vi.fn().mockResolvedValue(text)
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('测试页内容与临时文件', () => {
  it('HTML 里带着约定的元素与标记', () => {
    expect(BROWSER_INIT_TEST_HTML).toContain(`id="${BROWSER_INIT_TEST_SELECTOR.slice(1)}"`)
    expect(BROWSER_INIT_TEST_HTML).toContain(BROWSER_INIT_TEST_FLAG)
    expect(BROWSER_INIT_TEST_HTML).toContain('GeekGeekRun测试页面')
  })

  it('总时限是 15 秒', () => {
    expect(BROWSER_INIT_TIMEOUT_MS).toBe(15_000)
  })

  it('每次写入都生成一个新的 html 文件，内容与常量一致', () => {
    const first = writeBrowserInitTestPage()
    const second = writeBrowserInitTestPage()
    try {
      expect(first).not.toBe(second)
      expect(first.endsWith('.html')).toBe(true)
      expect(path.dirname(first)).toBe(os.tmpdir())
      expect(fs.readFileSync(first, 'utf-8')).toBe(BROWSER_INIT_TEST_HTML)
    } finally {
      removeBrowserInitTestPage(first)
      removeBrowserInitTestPage(second)
    }
  })

  it('删除后文件不存在', () => {
    const pagePath = writeBrowserInitTestPage()
    expect(fs.existsSync(pagePath)).toBe(true)
    removeBrowserInitTestPage(pagePath)
    expect(fs.existsSync(pagePath)).toBe(false)
  })
})

describe('runBrowserInitTest', () => {
  const withPage = (text) => {
    const pagePath = writeBrowserInitTestPage()
    const page = fakePage(text)
    return { pagePath, page, cleanup: () => removeBrowserInitTestPage(pagePath) }
  }

  it('标记匹配 → true', async () => {
    const { page, pagePath, cleanup } = withPage(BROWSER_INIT_TEST_FLAG)
    try {
      await expect(runBrowserInitTest(page, pagePath)).resolves.toBe(true)
    } finally {
      cleanup()
    }
  })

  it('标记前后有空白也算匹配', async () => {
    const { page, pagePath, cleanup } = withPage(`\n  ${BROWSER_INIT_TEST_FLAG}  \n`)
    try {
      await expect(runBrowserInitTest(page, pagePath)).resolves.toBe(true)
    } finally {
      cleanup()
    }
  })

  it('标记不匹配 → false', async () => {
    const { page, pagePath, cleanup } = withPage('SOMETHING_ELSE')
    try {
      await expect(runBrowserInitTest(page, pagePath)).resolves.toBe(false)
    } finally {
      cleanup()
    }
  })

  it('元素不存在（null）→ false，不抛错', async () => {
    const { page, pagePath, cleanup } = withPage(null)
    try {
      await expect(runBrowserInitTest(page, pagePath)).resolves.toBe(false)
    } finally {
      cleanup()
    }
  })

  it('用 file:// 打开传进来的那份临时文件', async () => {
    const { page, pagePath, cleanup } = withPage(BROWSER_INIT_TEST_FLAG)
    try {
      await runBrowserInitTest(page, pagePath)
      const url = page.goto.mock.calls[0][0]
      expect(url.startsWith('file://')).toBe(true)
      expect(url).toContain(path.basename(pagePath))
    } finally {
      cleanup()
    }
  })
})

describe('runInitStageWithTimeout', () => {
  it('成功：返回句柄，不关闭', async () => {
    const handle = { id: 1 }
    const close = vi.fn(async () => {})
    const result = await runInitStageWithTimeout({
      start: async () => handle,
      verify: async () => true,
      close,
      timeoutMs: 1000
    })
    expect(result).toBe(handle)
    expect(close).not.toHaveBeenCalled()
  })

  it('标记不匹配：抛错并关闭句柄', async () => {
    const handle = { id: 2 }
    const close = vi.fn(async () => {})
    const error = await runInitStageWithTimeout({
      start: async () => handle,
      verify: async () => false,
      close,
      timeoutMs: 1000
    }).catch((err) => err)

    expect(error).toBeInstanceOf(Error)
    expect(error.message).toBe('BROWSER_INIT_TEST_FLAG_MISMATCH')
    expect(close).toHaveBeenCalledWith(handle)
  })

  it('校验阶段超时：抛 BrowserInitTimeoutError 并关闭句柄', async () => {
    const handle = { id: 3 }
    const close = vi.fn(async () => {})
    const promise = runInitStageWithTimeout({
      start: async () => handle,
      verify: () => new Promise(() => {}),
      close,
      timeoutMs: 40
    })

    await expect(promise).rejects.toBeInstanceOf(BrowserInitTimeoutError)
    expect(close).toHaveBeenCalledWith(handle)
  })

  it('启动还没返回就超时：迟到的句柄也会被关掉', async () => {
    let resolveStart
    const lateHandle = { id: 4 }
    const start = () => new Promise((resolve) => (resolveStart = resolve))
    const close = vi.fn(async () => {})

    const promise = runInitStageWithTimeout({
      start,
      verify: async () => true,
      close,
      timeoutMs: 40
    })

    await expect(promise).rejects.toBeInstanceOf(BrowserInitTimeoutError)
    expect(close).not.toHaveBeenCalled()

    resolveStart(lateHandle)
    await vi.waitFor(() => expect(close).toHaveBeenCalledWith(lateHandle))
  })
})

describe('launchBrowserWithInitTest（每个脚本的统一入口）', () => {
  it('启动 → 开页 → 读标记 → 关页 → onVerified；临时页用完即删', async () => {
    const handle = { id: 1 }
    const close = vi.fn(async () => {})
    let pageUrl = ''
    let fileExistedDuringVerify = false
    const page = {
      goto: vi.fn(async (url) => {
        pageUrl = url
        fileExistedDuringVerify = fs.existsSync(fileURLToPath(url))
      }),
      $eval: vi.fn(async () => BROWSER_INIT_TEST_FLAG),
      close: vi.fn(async () => {})
    }
    const onVerified = vi.fn()

    const result = await launchBrowserWithInitTest({
      start: async () => handle,
      openPage: async () => page,
      close,
      onVerified
    })

    expect(result).toBe(handle)
    expect(page.goto).toHaveBeenCalledTimes(1)
    expect(fileExistedDuringVerify, '校验时临时文件必须真的在磁盘上').toBe(true)
    expect(page.close).toHaveBeenCalledTimes(1)
    expect(onVerified).toHaveBeenCalledWith(handle)
    expect(close, '成功时不关浏览器').not.toHaveBeenCalled()
    expect(fs.existsSync(fileURLToPath(pageUrl)), '用完即删').toBe(false)
  })

  it('标记不匹配：关浏览器、删临时页、抛错', async () => {
    const handle = { id: 2 }
    const close = vi.fn(async () => {})
    let pageUrl = ''
    const page = {
      goto: async (url) => {
        pageUrl = url
      },
      $eval: async () => 'WRONG_FLAG',
      close: async () => {}
    }

    const error = await launchBrowserWithInitTest({
      start: async () => handle,
      openPage: async () => page,
      close
    }).catch((err) => err)

    expect(error.message).toBe('BROWSER_INIT_TEST_FLAG_MISMATCH')
    expect(close).toHaveBeenCalledWith(handle)
    expect(fs.existsSync(fileURLToPath(pageUrl))).toBe(false)
  })

  it('超时：关浏览器、删临时页、抛超时错误', async () => {
    const handle = { id: 3 }
    const close = vi.fn(async () => {})
    let pageUrl = ''
    const page = {
      goto: (url) => {
        pageUrl = url
        return new Promise(() => {})
      },
      $eval: async () => BROWSER_INIT_TEST_FLAG,
      close: async () => {}
    }

    const error = await launchBrowserWithInitTest({
      start: async () => handle,
      openPage: async () => page,
      close,
      timeoutMs: 40
    }).catch((err) => err)

    expect(error).toBeInstanceOf(BrowserInitTimeoutError)
    expect(close).toHaveBeenCalledWith(handle)
    expect(fs.existsSync(fileURLToPath(pageUrl))).toBe(false)
  })
})

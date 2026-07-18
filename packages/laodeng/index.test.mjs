import { describe, it, expect, vi, afterEach } from 'vitest'
import { createRequire } from 'node:module'

// index.js 是 CommonJS（module.exports = 工厂函数），用 createRequire 保证 interop 稳定
const require = createRequire(import.meta.url)
const createLaodengPlugin = require('./index.js')

// —— 替身工厂 ——
function makeFakePage(overrides = {}) {
  return {
    evaluate: vi.fn().mockResolvedValue(undefined),
    evaluateOnNewDocument: vi.fn().mockResolvedValue(undefined),
    ...overrides
  }
}

function makeFakeBrowser(pages = []) {
  return {
    pages: vi.fn().mockResolvedValue(pages)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('工厂与插件形态', () => {
  it('工厂是函数，返回带钩子的插件实例', () => {
    expect(typeof createLaodengPlugin).toBe('function')
    const plugin = createLaodengPlugin()
    expect(plugin).toBeTruthy()
    expect(typeof plugin.onBrowser).toBe('function')
    expect(typeof plugin.onPageCreated).toBe('function')
  })

  it('插件 name 为 "laodeng"', () => {
    const plugin = createLaodengPlugin()
    expect(plugin.name).toBe('laodeng')
  })

  it('每次调用工厂返回新的独立实例', () => {
    expect(createLaodengPlugin()).not.toBe(createLaodengPlugin())
  })
})

describe('onPageCreated', () => {
  it('对页面同时调用 evaluate 与 evaluateOnNewDocument 各一次', async () => {
    const plugin = createLaodengPlugin()
    const page = makeFakePage()

    await plugin.onPageCreated(page)

    expect(page.evaluate).toHaveBeenCalledTimes(1)
    expect(page.evaluateOnNewDocument).toHaveBeenCalledTimes(1)
  })

  it('传给 evaluate 与 evaluateOnNewDocument 的是同一个（stealth 脚本）函数', async () => {
    const plugin = createLaodengPlugin()
    const page = makeFakePage()

    await plugin.onPageCreated(page)

    const evalArg = page.evaluate.mock.calls[0][0]
    const onNewDocArg = page.evaluateOnNewDocument.mock.calls[0][0]
    expect(typeof evalArg).toBe('function')
    expect(onNewDocArg).toBe(evalArg)
  })

  it('evaluate 抛错被吞掉，仍会注册 evaluateOnNewDocument 且整体 resolve', async () => {
    const plugin = createLaodengPlugin()
    const page = makeFakePage({
      evaluate: vi.fn().mockRejectedValue(new Error('page not ready'))
    })

    await expect(plugin.onPageCreated(page)).resolves.toBeUndefined()
    expect(page.evaluate).toHaveBeenCalledTimes(1)
    expect(page.evaluateOnNewDocument).toHaveBeenCalledTimes(1)
  })

  it('evaluateOnNewDocument 抛错不会被吞（向上冒泡）', async () => {
    const plugin = createLaodengPlugin()
    const boom = new Error('onNewDocument failed')
    const page = makeFakePage({
      evaluateOnNewDocument: vi.fn().mockRejectedValue(boom)
    })

    await expect(plugin.onPageCreated(page)).rejects.toBe(boom)
  })
})

describe('onBrowser', () => {
  it('取出所有页面并逐一处理', async () => {
    const plugin = createLaodengPlugin()
    const pageA = makeFakePage()
    const pageB = makeFakePage()
    const browser = makeFakeBrowser([pageA, pageB])

    await plugin.onBrowser(browser)

    expect(browser.pages).toHaveBeenCalledTimes(1)
    for (const p of [pageA, pageB]) {
      expect(p.evaluate).toHaveBeenCalledTimes(1)
      expect(p.evaluateOnNewDocument).toHaveBeenCalledTimes(1)
    }
  })

  it('无页面时不抛错', async () => {
    const plugin = createLaodengPlugin()
    const browser = makeFakeBrowser([])

    await expect(plugin.onBrowser(browser)).resolves.toBeUndefined()
    expect(browser.pages).toHaveBeenCalledTimes(1)
  })

  it('单个页面 evaluate 抛错不影响后续页面被处理', async () => {
    const plugin = createLaodengPlugin()
    const bad = makeFakePage({
      evaluate: vi.fn().mockRejectedValue(new Error('boom'))
    })
    const good = makeFakePage()
    const browser = makeFakeBrowser([bad, good])

    await expect(plugin.onBrowser(browser)).resolves.toBeUndefined()
    // 出错页仍注册了 onNewDocument
    expect(bad.evaluateOnNewDocument).toHaveBeenCalledTimes(1)
    // 后续页正常处理
    expect(good.evaluate).toHaveBeenCalledTimes(1)
    expect(good.evaluateOnNewDocument).toHaveBeenCalledTimes(1)
  })
})

describe('注入的 stealth 脚本行为', () => {
  // 通过替身捕获注入到页面的脚本函数，再在受控环境里执行并断言其副作用。
  // 该脚本会改写全局 Function.prototype.toString 与 console 方法，
  // 故先快照相关全局，测试后完整还原，避免污染其它用例。
  async function captureStealthScript() {
    const plugin = createLaodengPlugin()
    const page = makeFakePage()
    await plugin.onPageCreated(page)
    return page.evaluate.mock.calls[0][0]
  }

  function withRestoredGlobals(run) {
    const toStringDesc = Object.getOwnPropertyDescriptor(Function.prototype, 'toString')
    const consoleMethodNames = ['log', 'debug', 'info', 'warn', 'error', 'dir', 'table']
    const savedConsole = {}
    for (const name of consoleMethodNames) {
      savedConsole[name] = Object.getOwnPropertyDescriptor(console, name)
    }
    try {
      run()
    } finally {
      Object.defineProperty(Function.prototype, 'toString', toStringDesc)
      for (const name of consoleMethodNames) {
        if (savedConsole[name]) {
          Object.defineProperty(console, name, savedConsole[name])
        }
      }
    }
  }

  it('捕获到的注入脚本是一个函数', async () => {
    const script = await captureStealthScript()
    expect(typeof script).toBe('function')
  })

  it('console 方法过滤对象参数（对象→空对象），保留原始类型参数', async () => {
    const script = await captureStealthScript()

    withRestoredGlobals(() => {
      // 在脚本执行前把 console.log 换成 mock，脚本会把它作为 original 包裹起来
      const inner = vi.fn()
      console.log = inner

      script()

      const bigObject = { secret: 'should-not-leak', nested: { a: 1 } }
      console.log('hello', 42, true, null, bigObject)

      expect(inner).toHaveBeenCalledTimes(1)
      const forwarded = inner.mock.calls[0]
      // 原始类型原样透传
      expect(forwarded[0]).toBe('hello')
      expect(forwarded[1]).toBe(42)
      expect(forwarded[2]).toBe(true)
      expect(forwarded[3]).toBe(null)
      // 对象被替换为全新空对象，不再引用原对象
      expect(forwarded[4]).not.toBe(bigObject)
      expect(forwarded[4]).toEqual({})
    })
  })

  it('被包裹的 console 方法 toString 复用原函数原生外观 [native code]', async () => {
    const script = await captureStealthScript()

    withRestoredGlobals(() => {
      // 用真正的原生函数作为 original，模拟真实浏览器里 console.log 为原生的情形；
      // stealthify 会用 nativeFunctionToString.call(original) 注册伪源码
      console.log = Math.max

      script()

      // console.log 已被包裹，其 toString 应复用原生函数的 [native code] 外观
      expect(String(console.log)).toContain('[native code]')
      // 包裹函数的 name 被重写为原属性名
      expect(console.log.name).toBe('log')
    })
  })

  it('对未注册的普通函数，toString 仍返回其真实源码（非 [native code]）', async () => {
    const script = await captureStealthScript()

    withRestoredGlobals(() => {
      script()

      function plainUserFn() {
        return 123
      }
      const src = plainUserFn.toString()
      expect(src).toContain('return 123')
      expect(src).not.toContain('[native code]')
    })
  })
})

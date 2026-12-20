// laodeng 反检测的 Playwright 变体（不改动原 CJS 插件 index.js）。
//
// 原 Puppeteer 插件经 `evaluateOnNewDocument` 注入；Playwright 的等价能力是
// `context.addInitScript`（对该 context 下所有当前/未来页面在文档创建前执行）。
// 注入脚本主体与 index.js 的 stealthScript 保持一致：劫持 Function.prototype.toString
// 以隐藏包装函数痕迹，并对 console.* 做参数过滤，避免 DevTools/CDP 展开对象。
//
// 用法：await applyLaodeng(context) —— 在 initBrowser 里对 newContext() 出的 context 调用。
// 也导出 laodengStealthScript 供 addInitScript / evaluate 复用与自检。

export const laodengStealthScript = () => {
  'use strict'
  /* 1. 保存原生 Function.prototype.toString */
  const nativeFunctionToString = Function.prototype.toString

  /* 2. WeakMap：函数 → 伪原生源码 */
  const nativeSourceMap = new WeakMap()

  /* 3. 注册伪原生源码 */
  const registerNativeSource = (fn, source) => {
    try {
      nativeSourceMap.set(fn, source)
    } catch (_) {}
  }

  /* 4. 劫持 Function.prototype.toString */
  Object.defineProperty(Function.prototype, 'toString', {
    configurable: true,
    writable: true,
    value: function toString() {
      if (nativeSourceMap.has(this)) {
        return nativeSourceMap.get(this)
      }
      return nativeFunctionToString.call(this)
    }
  })

  /* 5. 伪装 Function.prototype.toString 自身 */
  registerNativeSource(Function.prototype.toString, nativeFunctionToString.toString())

  /* 6. stealthify：包装函数但保持“原生外观” */
  const stealthify = (obj, prop, handler) => {
    const original = obj[prop]
    if (typeof original !== 'function') return

    const wrapped = function (...args) {
      return handler.call(this, original, args)
    }
    const namePropertyDescriptor = Object.getOwnPropertyDescriptor(wrapped, 'name')
    Object.defineProperty(wrapped, 'name', {
      ...namePropertyDescriptor,
      value: prop
    })
    try {
      Object.setPrototypeOf(wrapped, Object.getPrototypeOf(original))
    } catch (_) {}

    registerNativeSource(wrapped, nativeFunctionToString.call(original))

    const desc = Object.getOwnPropertyDescriptor(obj, prop)
    Object.defineProperty(obj, prop, {
      ...desc,
      value: wrapped
    })
  }

  /* 7. stealth console.* */
  const filterConsoleArgs = (args) =>
    args.map((arg) => {
      if (arg && typeof arg === 'object') {
        return {}
      }
      return arg
    })
  ;['log', 'debug', 'info', 'warn', 'error', 'dir', 'table', 'debug'].forEach((name) => {
    stealthify(console, name, (original, args) => {
      return original.apply(console, filterConsoleArgs(args))
    })
  })

  /* 8. 防御性补丁 */
  registerNativeSource(
    registerNativeSource,
    'function registerNativeSource() { [native code] }'
  )
}

/**
 * 把 laodeng 反检测应用到一个 Playwright BrowserContext。
 * - addInitScript：覆盖该 context 下所有未来页面（等价 evaluateOnNewDocument）。
 * - 对已存在页面立即执行一次，避免错过（等价 onBrowser 时对现有 pages 的处理）。
 */
export async function applyLaodeng(context) {
  await context.addInitScript(laodengStealthScript)
  for (const page of context.pages()) {
    try {
      await page.evaluate(laodengStealthScript)
    } catch (_) {
      // 页面尚未就绪则忽略
    }
  }
}

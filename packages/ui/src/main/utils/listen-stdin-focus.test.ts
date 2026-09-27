import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { listenStdinFocus } from './listen-stdin-focus'

/**
 * 跨进程 focus 的 stdin 信号解析（P5 6.3）。
 *
 * 此前**零覆盖**。它是一个按行分帧的解析器：daemon 向已有 UI 进程的 stdin 写
 * `{"type":"focus"}\n`，UI 侧据此把窗口带到前台。分帧逻辑有几处容易写错的地方——
 * 一个 chunk 里来多行、一行被拆成两个 chunk、空行、非法 JSON、不认识的信号类型——
 * 这些都必须**不**让进程崩，也不能漏掉真正的 focus。
 */

type FakeStdin = EventEmitter & { isTTY?: boolean; setEncoding: (e: string) => void }

let realStdin: PropertyDescriptor | undefined

function installStdin(isTTY: boolean): FakeStdin {
  const fake = new EventEmitter() as FakeStdin
  fake.isTTY = isTTY
  fake.setEncoding = vi.fn()
  Object.defineProperty(process, 'stdin', { value: fake, configurable: true })
  return fake
}

beforeEach(() => {
  realStdin = Object.getOwnPropertyDescriptor(process, 'stdin')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  if (realStdin) Object.defineProperty(process, 'stdin', realStdin)
  vi.restoreAllMocks()
})

describe('listenStdinFocus', () => {
  it('stdin 是 TTY（无 daemon）时直接跳过，不挂监听', () => {
    const stdin = installStdin(true)
    const onFocus = vi.fn()
    listenStdinFocus(onFocus)
    expect(stdin.listenerCount('data')).toBe(0)
    expect(stdin.setEncoding).not.toHaveBeenCalled()
  })

  it('收到 focus 信号时回调', () => {
    const stdin = installStdin(false)
    const onFocus = vi.fn()
    listenStdinFocus(onFocus)
    stdin.emit('data', '{"type":"focus"}\n')
    expect(onFocus).toHaveBeenCalledOnce()
  })

  it('一个 chunk 里来多行，逐条处理', () => {
    const stdin = installStdin(false)
    const onFocus = vi.fn()
    listenStdinFocus(onFocus)
    stdin.emit('data', '{"type":"focus"}\n{"type":"focus"}\n')
    expect(onFocus).toHaveBeenCalledTimes(2)
  })

  it('一行被拆成两个 chunk，拼起来之后才触发', () => {
    const stdin = installStdin(false)
    const onFocus = vi.fn()
    listenStdinFocus(onFocus)
    stdin.emit('data', '{"type":')
    expect(onFocus, '半行不应触发').not.toHaveBeenCalled()
    stdin.emit('data', '"focus"}\n')
    expect(onFocus).toHaveBeenCalledOnce()
  })

  it('没有换行符时不处理——避免把半行当成完整信号', () => {
    const stdin = installStdin(false)
    const onFocus = vi.fn()
    listenStdinFocus(onFocus)
    stdin.emit('data', '{"type":"focus"}')
    expect(onFocus).not.toHaveBeenCalled()
  })

  it('空行被跳过', () => {
    const stdin = installStdin(false)
    const onFocus = vi.fn()
    listenStdinFocus(onFocus)
    stdin.emit('data', '\n\n{"type":"focus"}\n')
    expect(onFocus).toHaveBeenCalledOnce()
  })

  it('非法 JSON 被忽略，且不影响后续合法信号', () => {
    const stdin = installStdin(false)
    const onFocus = vi.fn()
    listenStdinFocus(onFocus)
    expect(() => stdin.emit('data', 'not json\n')).not.toThrow()
    stdin.emit('data', '{"type":"focus"}\n')
    expect(onFocus).toHaveBeenCalledOnce()
  })

  it('不认识的信号类型被忽略', () => {
    const stdin = installStdin(false)
    const onFocus = vi.fn()
    listenStdinFocus(onFocus)
    stdin.emit('data', '{"type":"something-else"}\n')
    expect(onFocus).not.toHaveBeenCalled()
  })
})

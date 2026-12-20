import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import dayjs from 'dayjs'

// 拦截 service.mjs：requestDingtalkNotify 阻断出网并可断言，
// createTextMessage 仍还原真实结构（index.mjs 会读取 dingtalkRequestBody / insertedTime）。
const { requestDingtalkNotifyMock, createTextMessageMock } = vi.hoisted(() => ({
  requestDingtalkNotifyMock: vi.fn(),
  createTextMessageMock: vi.fn()
}))

vi.mock('./service.mjs', () => ({
  requestDingtalkNotify: requestDingtalkNotifyMock,
  createTextMessage: createTextMessageMock
}))

const FAKE_NOW = new Date('2024-06-15T10:20:30')
const TS = dayjs(FAKE_NOW).format('MM-DD HH:mm:ss')
const INTERVAL = 2 * 60 * 1000

function makeHooks () {
  const taps = {}
  return {
    errorEncounter: { tap: vi.fn((name, cb) => { taps.errorEncounter = cb }) },
    newChatStartup: { tap: vi.fn((name, cb) => { taps.newChatStartup = cb }) },
    idleDetected: { tap: vi.fn((name, cb) => { taps.idleDetected = cb }) },
    taps
  }
}

async function loadPlugin () {
  const mod = await import('./index.mjs')
  return mod.default
}

// 解析某次 requestDingtalkNotify 调用的 body 文本内容
function bodyContentOfCall (callIndex = 0) {
  const [, body] = requestDingtalkNotifyMock.mock.calls[callIndex]
  return JSON.parse(body).text.content
}

describe('DingtalkPlugin', () => {
  beforeEach(() => {
    // 模块级单例（sendQueueTimer / collectedMessageList）逐用例隔离
    vi.resetModules()
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(FAKE_NOW)

    createTextMessageMock.mockImplementation((text) => ({
      dingtalkRequestBody: { msgtype: 'text', text: { content: `${text}` } },
      insertedTime: new Date()
    }))
    requestDingtalkNotifyMock.mockResolvedValue({ json: () => Promise.resolve({ errcode: 0 }) })
  })

  afterEach(() => {
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    // apply() 会注册 SIGINT 监听，逐用例清理避免跨用例累积
    process.removeAllListeners('SIGINT')
  })

  describe('apply — 空 access token', () => {
    it('不订阅任何钩子且不设置定时器/发送', () => {
      const DingtalkPluginPromise = loadPlugin()
      return DingtalkPluginPromise.then((DingtalkPlugin) => {
        const plugin = new DingtalkPlugin('')
        const hooks = makeHooks()
        plugin.apply(hooks)

        expect(hooks.errorEncounter.tap).not.toHaveBeenCalled()
        expect(hooks.newChatStartup.tap).not.toHaveBeenCalled()
        expect(hooks.idleDetected.tap).not.toHaveBeenCalled()

        // 没有定时器被安排，推进时间也不会发送
        vi.advanceTimersByTime(INTERVAL * 3)
        expect(requestDingtalkNotifyMock).not.toHaveBeenCalled()
      })
    })
  })

  describe('apply — 有 access token', () => {
    it('挂载 errorEncounter 与 newChatStartup 两个钩子', async () => {
      const DingtalkPlugin = await loadPlugin()
      const plugin = new DingtalkPlugin('tok')
      const hooks = makeHooks()
      plugin.apply(hooks)

      expect(hooks.errorEncounter.tap).toHaveBeenCalledTimes(1)
      expect(hooks.errorEncounter.tap.mock.calls[0][0]).toBe('DingtalkPlugin')
      expect(hooks.newChatStartup.tap).toHaveBeenCalledTimes(1)
      expect(hooks.newChatStartup.tap.mock.calls[0][0]).toBe('DingtalkPlugin')
    })

    it('newChatStartup 钩子把 job/boss 信息拼成一条消息入队', async () => {
      const DingtalkPlugin = await loadPlugin()
      const plugin = new DingtalkPlugin('tok')
      const hooks = makeHooks()
      plugin.apply(hooks)

      hooks.taps.newChatStartup({
        jobInfo: { jobName: '前端工程师', salaryDesc: '20-40K' },
        bossInfo: { brandName: '某公司', name: '张三' }
      })

      expect(createTextMessageMock).toHaveBeenLastCalledWith(
        '某公司 张三\n前端工程师 20-40K\nChat has startup!'
      )
    })

    it('idleDetected 钩子把空转提示原样入队', async () => {
      const DingtalkPlugin = await loadPlugin()
      const plugin = new DingtalkPlugin('tok')
      const hooks = makeHooks()
      plugin.apply(hooks)

      hooks.taps.idleDetected('连续 3 轮没有新的可开聊职位')

      expect(createTextMessageMock).toHaveBeenLastCalledWith('连续 3 轮没有新的可开聊职位')
      // 入队但不立即推送：插件负责攒批，去重由宿主负责
      expect(requestDingtalkNotifyMock).not.toHaveBeenCalled()
    })

    it('老宿主没有 idleDetected 钩子时不报错（向后兼容）', async () => {
      const DingtalkPlugin = await loadPlugin()
      const plugin = new DingtalkPlugin('tok')
      const hooks = {
        errorEncounter: { tap: vi.fn() },
        newChatStartup: { tap: vi.fn() }
      }
      expect(() => plugin.apply(hooks)).not.toThrow()
    })
  })

  describe('攒批合并发送', () => {
    it('队列为空：定时触发不发送', async () => {
      const DingtalkPlugin = await loadPlugin()
      new DingtalkPlugin('tok').apply(makeHooks())

      vi.advanceTimersByTime(INTERVAL)
      expect(requestDingtalkNotifyMock).not.toHaveBeenCalled()
    })

    it('单条：追加时间戳与【geekgeekrun】落款后发送', async () => {
      const DingtalkPlugin = await loadPlugin()
      const plugin = new DingtalkPlugin('tok')
      const hooks = makeHooks()
      plugin.apply(hooks)

      hooks.taps.errorEncounter('boom')
      vi.advanceTimersByTime(INTERVAL)

      expect(requestDingtalkNotifyMock).toHaveBeenCalledTimes(1)
      expect(requestDingtalkNotifyMock.mock.calls[0][0]).toBe('tok')
      expect(bodyContentOfCall(0)).toBe(`boom\n${TS}\n\n【geekgeekrun】`)
    })

    it('多条：以 ----- 分隔、各带时间戳、末尾统一落款', async () => {
      const DingtalkPlugin = await loadPlugin()
      const plugin = new DingtalkPlugin('tok')
      const hooks = makeHooks()
      plugin.apply(hooks)

      hooks.taps.errorEncounter('e1')
      hooks.taps.errorEncounter('e2')
      vi.advanceTimersByTime(INTERVAL)

      const expected = `e1\n${TS}\n-----\ne2\n${TS}\n\n【geekgeekrun】`
      expect(requestDingtalkNotifyMock).toHaveBeenCalledTimes(1)
      expect(createTextMessageMock).toHaveBeenLastCalledWith(expected)
      expect(bodyContentOfCall(0)).toBe(expected)
    })

    it('发送后清空队列：下一周期无新消息则不再发送', async () => {
      const DingtalkPlugin = await loadPlugin()
      const plugin = new DingtalkPlugin('tok')
      const hooks = makeHooks()
      plugin.apply(hooks)

      hooks.taps.errorEncounter('once')
      vi.advanceTimersByTime(INTERVAL)
      expect(requestDingtalkNotifyMock).toHaveBeenCalledTimes(1)

      vi.advanceTimersByTime(INTERVAL)
      expect(requestDingtalkNotifyMock).toHaveBeenCalledTimes(1)
    })
  })

  describe('setSendQueueTimer 间隔', () => {
    it('恰好在 2*60*1000ms 触发，不早于此', async () => {
      const DingtalkPlugin = await loadPlugin()
      const plugin = new DingtalkPlugin('tok')
      const hooks = makeHooks()
      plugin.apply(hooks)

      hooks.taps.errorEncounter('boom')

      vi.advanceTimersByTime(INTERVAL - 1)
      expect(requestDingtalkNotifyMock).not.toHaveBeenCalled()

      vi.advanceTimersByTime(1)
      expect(requestDingtalkNotifyMock).toHaveBeenCalledTimes(1)
    })
  })
})

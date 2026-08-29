import { describe, it, expect } from 'vitest'
import { CLIENT_MESSAGE, DAEMON_BROADCAST } from './events.mjs'

/**
 * 这些常量本阶段还没有消费方——现有那 40 余处 `type: 'xxx'` 字面量刻意不改写
 * （旧 JSONL 协议将与新通道并存、最终整体移除）。
 *
 * 因此本文件的作用是**把常量钉在当前实际使用的字面量上**：将来新旧两侧一旦
 * 漂移，这里会先红。
 */
const EXPECTED_CLIENT = {
  PING: 'ping',
  USER_PROCESS_REGISTER: 'user-process-register',
  CHECK_SHOULD_EXIT: 'check-should-exit',
  START_WORKER: 'start-worker',
  STOP_WORKER: 'stop-worker',
  GET_STATUS: 'get-status',
  WORKER_TO_GUI_MESSAGE: 'worker-to-gui-message',
  WORKER_SCREENSHOT: 'worker-screenshot'
}

const EXPECTED_BROADCAST = {
  WORKER_EXITED: 'worker-exited',
  WORKER_DISCONNECTED: 'worker-disconnected'
}

describe('守护进程消息类型常量', () => {
  it.each(Object.entries(EXPECTED_CLIENT))('CLIENT_MESSAGE.%s === %s', (key, value) => {
    expect(CLIENT_MESSAGE[key]).toBe(value)
  })

  it.each(Object.entries(EXPECTED_BROADCAST))('DAEMON_BROADCAST.%s === %s', (key, value) => {
    expect(DAEMON_BROADCAST[key]).toBe(value)
  })

  it('恰好收录当前已存在的 10 个消息 type', () => {
    const all = [...Object.values(CLIENT_MESSAGE), ...Object.values(DAEMON_BROADCAST)]
    expect(all).toHaveLength(10)
    expect(new Set(all).size).toBe(10)
  })

  it('两组常量被冻结，运行期不可篡改', () => {
    expect(Object.isFrozen(CLIENT_MESSAGE)).toBe(true)
    expect(Object.isFrozen(DAEMON_BROADCAST)).toBe(true)
  })
})

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bootstrapDaemonService, type DaemonServiceHandle } from '../index.js'
import { UI_ASSISTANT_MODES } from '@geekgeekrun/protocol/ui-modes.mjs'

/**
 * 界面请求端点必须校验 mode 是否已登记。
 *
 * 只判「非空字符串」是不够的：界面进程入口的 `switch (runMode)` 有一个 default
 * 分支会打开**设置主窗**，所以拼错的 mode 不会报错，而是悄悄开出一个不相干的窗口；
 * 又因为本端点按设计**不设固定超时**（挂起到界面进程结束为止），调用方会永远挂着
 * ——违反 `daemon-service`「界面请求端点」里「MUST NOT 无限挂起」那一条。
 *
 * 这个缺陷此前被一个**无条件 skip** 的 E2E 用例盖着（注释把原因记成了沙箱问题）。
 */

let daemon: DaemonServiceHandle
let tempDir: string

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-uimode-'))
  daemon = await bootstrapDaemonService({
    version: '0.0.0-test',
    lockFilePath: path.join(tempDir, 'run', 'daemon.lock'),
    keepAlive: true
  })
})

afterAll(async () => {
  try {
    await daemon.close()
  } catch {
    /* 已关 */
  }
  fs.rmSync(tempDir, { recursive: true, force: true })
})

const post = (body: unknown) =>
  fetch(`http://127.0.0.1:${daemon.port}/api/ui-requests`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${daemon.token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(body)
  })

describe('POST /api/ui-requests 的 mode 校验', () => {
  it('缺 mode → 400', async () => {
    expect((await post({})).status).toBe(400)
  })

  it('mode 不是字符串 → 400', async () => {
    expect((await post({ mode: 123 })).status).toBe(400)
  })

  it('未登记的 mode → 400，且**立即**返回而不是挂起', async () => {
    const started = Date.now()
    const res = await post({ mode: 'nonexistentMode_xyz' })
    expect(res.status).toBe(400)
    expect(Date.now() - started, '必须立即失败——端点无超时，挂起就是永远挂起').toBeLessThan(5000)
    expect(await res.text()).toMatch(/unknown mode/)
  })

  it('错误信息里列出合法取值，便于调用方自查', async () => {
    const text = await (await post({ mode: 'typo' })).text()
    for (const mode of UI_ASSISTANT_MODES) {
      expect(text).toContain(mode)
    }
  })
})

describe('POST /api/ui-requests 的 timeoutMs 校验', () => {
  // 非法值必须 400，而不是被静默忽略——忽略会让调用方以为自己设了上限，
  // 实际仍在无限等待，这对无人值守是最坏的结果。
  it('0 → 400', async () => {
    expect((await post({ mode: 'cookieAssistant', timeoutMs: 0 })).status).toBe(400)
  })

  it('负数 → 400', async () => {
    expect((await post({ mode: 'cookieAssistant', timeoutMs: -1 })).status).toBe(400)
  })

  it('非数字 → 400', async () => {
    expect((await post({ mode: 'cookieAssistant', timeoutMs: '5000' })).status).toBe(400)
  })

  it('超过 24 小时 → 400', async () => {
    expect(
      (await post({ mode: 'cookieAssistant', timeoutMs: 24 * 60 * 60 * 1000 + 1 })).status
    ).toBe(400)
  })
})

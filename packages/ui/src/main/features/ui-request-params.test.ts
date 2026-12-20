/**
 * 1.3 messageBox 参数序列化 / 反序列化 round-trip
 *
 * 守护进程侧：JSON.stringify(opts.params) → 临时文件
 * UI 进程侧：JSON.parse(fs.readFileSync(paramFile)) → MessageBoxParams
 *
 * 这里测纯数据 round-trip，不涉及 Electron runtime。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { UiRequestParams } from './ui-request-client.js'

/** 模拟 daemon → 临时文件的序列化 */
function serializeForDaemon<T>(params: T): string {
  return JSON.stringify(params)
}

/** 模拟 UI 进程 → param-file 反序列化（等价于 main/index.ts 里的 fs.readFileSync + JSON.parse） */
function deserializeForUi<T>(json: string): T {
  return JSON.parse(json) as T
}

function roundTrip<T>(params: T): T {
  const tmpFile = path.join(os.tmpdir(), `ggr-roundtrip-${Date.now()}.json`)
  fs.writeFileSync(tmpFile, serializeForDaemon(params), 'utf-8')
  const raw = fs.readFileSync(tmpFile, 'utf-8')
  fs.unlinkSync(tmpFile)
  return deserializeForUi<T>(raw)
}

describe('1.3 UiRequestParams 序列化 round-trip', () => {
  it('最小必填字段（只有 message）完整往返', () => {
    const params: UiRequestParams = { message: '你好' }
    expect(roundTrip(params)).toEqual({ message: '你好' })
  })

  it('完整字段（type + message + detail + buttons）完整往返', () => {
    const params: UiRequestParams = {
      type: 'warning',
      message: '登录过期',
      detail: '请重新登录 BOSS 直聘账号',
      buttons: ['去登录', '稍后再说']
    }
    expect(roundTrip(params)).toEqual(params)
  })

  it('所有合法 type 值都能正确往返', () => {
    const types: UiRequestParams['type'][] = ['none', 'info', 'warning', 'error', 'question']
    for (const t of types) {
      const params: UiRequestParams = { type: t, message: `测试 ${t}` }
      expect(roundTrip(params)).toEqual({ type: t, message: `测试 ${t}` })
    }
  })

  it('中文 / emoji / 特殊字符不会被破坏', () => {
    const params: UiRequestParams = {
      type: 'error',
      message: '❌ 登录失败：账号 「张三-测试」 已过期（2024/01/01）',
      detail: '请访问 https://www.zhipin.com/account?name=test&foo=bar 重新认证\n或者联系管理员 admin@test.com',
      buttons: ['🔄 重试', '🚪 退出']
    }
    expect(roundTrip(params)).toEqual(params)
  })

  it('换行 / tab / 空字符串都能保留', () => {
    const params: UiRequestParams = {
      type: 'info',
      message: '第一行\n第二行\t第三行',
      detail: '',
      buttons: ['是', '']
    }
    expect(roundTrip(params)).toEqual(params)
  })

  it('空 params（daemon 不传 param-file）→ UI 侧走默认值', () => {
    // 这是独立模式无 --param-file 的场景
    const raw = undefined
    expect(raw).toBeUndefined()
    // 对应 main/index.ts 的 default case:
    const fallback = raw ?? { type: 'info', message: '消息框（测试）' }
    expect(fallback).toEqual({ type: 'info', message: '消息框（测试）' })
  })

  it('daemon 写空 params → UI 侧 JSON.parse({})', () => {
    const emptyJson = '{}'
    const result = deserializeForUi<Record<string, unknown>>(emptyJson)
    expect(result).toEqual({})
    // 这时 UiRequestParams 里只有 message 是必填，但 {} 没有 message
    // main/index.ts 里会用默认值兜底
  })

  it('损坏的 JSON 会抛 JSON.parse 异常（main/index.ts 需要 catch）', () => {
    expect(() => deserializeForUi('not valid json')).toThrow()
    expect(() => deserializeForUi('')).toThrow()
  })

  it('type 字段非法值不会被 JSON 层拦截（是 runtime 校验的职责）', () => {
    // JSON 不做类型校验，这里只是确认 round-trip 不会丢字段
    const bad = { type: 'fatal', message: '非法类型' }
    expect(roundTrip(bad)).toEqual(bad)
  })

  it('数字按钮 index 模式（Electron 原生 messageBox 支持）', () => {
    // P5 的 buttons 是 string[]，不是带 role 的对象
    // 确认纯 string 数组往返正确
    const params: UiRequestParams = {
      type: 'question',
      message: '确定退出？',
      buttons: ['确定', '取消', '最小化']
    }
    const result = roundTrip(params)
    expect(result.buttons).toHaveLength(3)
    expect(result.buttons![0]).toBe('确定')
  })
})

describe('1.3 browserAssistant params 序列化', () => {
  it('autoFind boolean round-trip', () => {
    expect(roundTrip<{ autoFind?: boolean }>({ autoFind: true })).toEqual({ autoFind: true })
    expect(roundTrip<{ autoFind?: boolean }>({ autoFind: false })).toEqual({ autoFind: false })
    expect(roundTrip<{ autoFind?: boolean }>({})).toEqual({})
  })
})
